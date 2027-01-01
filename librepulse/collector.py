"""collector.py - one run of the engine: read (sources), understand (analysis), write (outputs).

    python3 -m librepulse collect --data <folder> --state <folder> [--config FILE] [--librenms-dir DIR] ...

Exit status: 0 done (anomalies, if any, are in anomalies.json), 2 the LibreNMS schema blocks the run,
3 the database is unreachable or its settings unreadable, 4 another run holds the lock.

micasama - GPL-3.0-or-later
"""

from __future__ import annotations

import concurrent.futures as cf
import dataclasses
import datetime
import fcntl
import os
import time
import traceback
from collections import Counter
from collections.abc import Callable, Iterable
from typing import Any

from . import GENERATOR, VERSION
from . import config as configuration
from .analysis import cabling as C
from .analysis import endpoints as E
from .analysis import equipment as Q
from .analysis import faceplate as F
from .analysis import firewalls as W
from .analysis import loop_path as LP
from .analysis import loops as L
from .analysis import network_health as H
from .analysis import networks as N
from .analysis import page_counters as PC
from .analysis import ports as P
from .analysis import printer_parts as PP
from .analysis import printers as R
from .analysis import programs as G
from .analysis import spanning_tree as ST
from .analysis import systems as S
from .analysis import thresholds as TH
from .analysis import topology as T
from .analysis import ups as U
from .analysis import vlans as V
from .analysis.chassis import has_combo_ports
from .analysis.recognition import LIBRENMS_TYPES, Context, bare_mac
from .analysis.relays import echoes, finding, relay
from .anomalies import AnomalyLog
from .librenms import LibreNMS, LibreNMSError, open_librenms
from .librenms import settings as db_settings
from .librenms.queries import MAC_MAX_AGE_DAYS
from .outputs.documents import Writer
from .sources import catalogue, inputs, librenms_config
from .sources import memory as M
from .sources import page_counters as page_reader
from .sources import printer_parts as parts_reader
from .sources import programs as reader
from .sources.brands import logos
from .sources.dns import ReverseDns
from .sources.snmp import OID_MAU, OID_POE, Snmp, parse_mau, parse_poe

ARP_MEMORY_DAYS = 30
ACTIVITY_MEMORY_DAYS = 60  # ports gone from LibreNMS for this long are forgotten
WASTE_MEMORY_DAYS = 60  # and the waste boxes of printers
DNS_BUDGET_SECONDS = 45
QUICK_DNS_SECONDS = 5
MAX_DESK_SWITCH_MACS = 60
PROGRESS_STEPS = 5
PROGRAM_LISTS_EVERY = 86400
PROGRAM_LISTS_PER_RUN = 6  # the servers are not all asked for their list by the same run
PROGRAM_READERS = 4
PAGES_EVERY = 3300  # a printer says its page counters about once an hour
PAGES_PER_RUN = 20
PAGE_READERS = 4
PARTS_KEPT = 2 * 86400  # what a printer said of its parts, when it does not answer any more
OUTAGE_DAYS = 30  # outages counted on the sheet of a server
SETTINGS_SECONDS = 86400  # settings of LibreNMS read again (health report)
GATEWAY_NETWORKS = 2  # an address of a network device that answers in several networks is a gateway


@dataclasses.dataclass
class Options:
    data_dir: str
    state_dir: str
    config_file: str | None = None
    librenms_dir: str | None = None
    account_file: str | None = None
    dns_settings_file: str | None = None
    users_dir: str | None = None  # dashboards of each LibreNMS user: the ports they watch
    db_options: dict = dataclasses.field(default_factory=dict)  # bench and tests: frozen clock of the session
    clock: Callable[[], float] = time.time
    dns_lookup: Callable | None = None  # bench and tests: no network
    dns_budget: float = DNS_BUDGET_SECONDS
    echo: bool = False
    quick: bool = False  # first run of an installation: no SNMP reading, few DNS questions (the next runs do them)
    progress: Callable[[str], None] = lambda text: None


def run(opt: Options) -> int:
    os.makedirs(opt.state_dir, exist_ok=True)
    lock = open(os.path.join(opt.state_dir, 'collect.lock'), 'a')
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        lock.close()
        return 4
    try:
        return _run(opt)
    finally:
        lock.close()


def _run(opt: Options) -> int:
    started = opt.clock()
    now = int(started)
    log = AnomalyLog(echo=opt.echo, clock=opt.clock)
    writer = Writer(opt.data_dir, now, log)
    conf = configuration.load(opt.config_file, log)
    librenms_dir = opt.librenms_dir or os.environ.get('LIBRENMS_DIR') or db_settings.DEFAULT_LIBRENMS_DIR
    try:
        lnms = open_librenms(db_settings.load(librenms_dir, opt.account_file), log, **opt.db_options)
    except LibreNMSError as err:
        log.fatal(err.code, str(err), source='librenms.db')
        _finish(writer, log, None, started, opt.clock)
        return 2 if err.code == 'schema.blocking' else 3
    try:
        _collect(lnms, conf, opt, log, writer, now, librenms_dir)
    except LibreNMSError as err:  # connection lost in the middle: what was written stays, and says so
        log.fatal(err.code, f'run interrupted: {err}', source='librenms.db')
        _finish(writer, log, lnms, started, opt.clock)
        return 3
    finally:
        lnms.db.close()
    _finish(writer, log, lnms, started, opt.clock)
    return 0


def _finish(writer: Writer, log: AnomalyLog, lnms: LibreNMS | None, started: float, clock) -> None:
    if lnms is not None:
        writer.write('schema', 'schema.json', lnms.schema.to_dict())
    writer.write('anomalies', 'anomalies.json', dict(items=log.to_list()))
    finished = clock()
    counts = {s: sum(1 for a in log if a.severity.value == s) for s in ('info', 'warning', 'error', 'fatal')}
    schema = lnms.schema if lnms is not None else None
    writer.write(
        'meta',
        'meta.json',
        dict(
            generator=dict(name=GENERATOR, version=VERSION),
            run=dict(
                started_at=int(started),
                finished_at=int(finished),
                duration_seconds=round(finished - started, 1),
                scope='full',
                database_queries=lnms.db.queries if lnms is not None else 0,
            ),
            librenms=dict(
                server_version=schema.server_version if schema else '',
                librenms_migration=schema.librenms_migration if schema else '',
                schema_status=schema.status if schema else 'blocking',
            ),
            documents=list(writer.written),
            anomalies=counts,
        ),
    )


# what a reading of a shape nobody expected raises
UNEXPECTED = (ArithmeticError, AttributeError, LookupError, TypeError, ValueError)


def _device_error(log: AnomalyLog, device_id: int, err: Exception) -> None:
    what = err if isinstance(err, LibreNMSError) else f'{type(err).__name__}: {err}'
    log.error('device.unreadable', f'device left out of this run: {what}', source='librenms.db', device_id=device_id)


def _one_by_one(devices: Iterable[dict[str, Any]], read: Callable, log: AnomalyLog) -> list[Any]:
    """read(device) of each one. A device whose readings nobody expected is left out, and said: it never costs the others, nor
    the rest of the page. A lost database still stops the run."""
    out = []
    for d in devices:
        try:
            out.append(read(d))
        except LibreNMSError:
            raise
        except UNEXPECTED as err:
            traceback.print_exc()
            _device_error(log, d['device_id'], err)
    return out


def _collect(lnms: LibreNMS, conf, opt: Options, log: AnomalyLog, writer: Writer, now: int, librenms_dir: str) -> None:
    mem = M.Memory(opt.state_dir, log)
    base = TH.RECOMMENDED | dict(broadcast_storm=(conf.broadcast_storm,))
    limits = inputs.thresholds(os.path.join(opt.data_dir, 'threshold-settings.json'), base, log)
    measures = TH.Measures()
    manual, patterns = inputs.corrections(os.path.join(opt.data_dir, 'corrections.json'), log)
    dns_servers, dns_networks = inputs.dns_settings(opt.dns_settings_file, log)
    dns = ReverseDns(
        mem.load(M.DNS_CACHE), N.Assignment(dns_servers, dns_networks), now=opt.clock, lookup=opt.dns_lookup
    )
    arp = _arp(lnms, mem, now)
    ip_to_mac = {e[0]: m for m, e in sorted(arp.items(), key=lambda x: x[1][1])}
    switch_rows = lnms.switches()
    opt.progress(f'{len(switch_rows)} switches, {len(arp)} addresses')
    poe, combo = _snmp(lnms, conf, mem, log, librenms_dir, switch_rows, now, opt.quick)
    wiring = _wiring(lnms, [r['device_id'] for r in switch_rows], ip_to_mac)

    types, ap_ids, ap_macs = _known_devices(lnms, ip_to_mac)
    ouis = lnms.vendor_ouis()
    if not ouis and lnms.schema.feature_on('vendors'):
        log.warning(
            'librenms.no_vendors',
            'vendor_ouis is empty, most devices cannot be recognised: lnms maintenance:fetch-ouis (user librenms)',
            source='librenms.db',
            subject='vendor_ouis',
        )
    _reading_ages(lnms, switch_rows, now, log)
    activity = mem.load(M.ACTIVITY)
    net = F.Network(
        config=conf,
        recognition=Context(
            manual=manual,
            librenms=types,
            naming_patterns={**conf.naming_patterns, **patterns},
            vendor_types=tuple(conf.vendor_types),
        ),
        ouis=ouis,
        arp_ip=lambda m: (arp.get(m) or [''])[0],
        dns_name=dns.name,
        access_point_macs=ap_macs,
        access_point_ids=ap_ids,
        activity=activity,
        previous_neighbours={int(k): v for k, v in mem.load(M.NEIGHBOURS).items() if k.isdigit()},
        deduced=wiring.neighbours(),
        aggregate_of=wiring.aggregate_of,
        temperature=limits['switch_temperature'],
        now=now,
    )
    switches, neighbour_counts, lldp = _switches(
        lnms, net, log, [r['device_id'] for r in switch_rows], poe, combo, measures, opt.progress
    )

    behind, random_addresses = _behind_shared_ports(lnms, net, switches, lldp)
    _relays(switches, behind)

    opt.progress('names of the devices (DNS)')
    dns_stats = dns.resolve_pending(min(opt.dns_budget, QUICK_DNS_SECONDS) if opt.quick else opt.dns_budget)
    opt.progress('writing the documents')
    if dns_stats['late']:
        log.info(
            'dns.budget',
            f"{dns_stats['late']} reverse DNS lookups did not finish in time: next run",
            source='dns',
            subject='reverse',
        )

    lldp_places, seen_places, port_poe = T.places(switches)
    ap_items, ap_memory, ap_summary = T.access_points(
        lnms.ping_access_points(),
        down_since=lnms.open_device_outages(),
        outages=lnms.device_outage_counts(),
        addresses=lnms.management_addresses(),
        ip_to_mac=ip_to_mac,
        lldp_places=lldp_places,
        seen_places=seen_places,
        memory=mem.load(M.AP_PLACES),
        port_poe=port_poe,
        dns_name=dns.name,
        manual=manual,
        now=now,
    )
    writer.write('access_points', 'access-points.json', dict(items=ap_items))
    T.attach_access_points(switches, ap_items)
    # drawn a first time for the way of the loops only: the map itself comes last, once the switches are sorted
    links = T.link_map(switches, wiring)['links']
    loops, details, loops_memory = _loops(lnms, limits, switches, links, mem.load(M.LOOPS), measures, now)
    writer.write('loops', 'loops.json', loops)
    writer.write('loop_details', 'loop-details.json', dict(items=details))
    for sw in switches:
        writer.write('faceplate', sw['summary']['path'], sw['faceplate'])
    writer.remove_stale_faceplates({f"{sw['summary']['device_id']}.json" for sw in switches})

    # home page: switches by entity, in configuration order
    order = [e.id for e in conf.entities]
    switches.sort(key=lambda sw: (order.index(sw['summary']['entity']), sw['summary']['name'].lower()))
    writer.write(
        'switches',
        'switches.json',
        dict(
            organisation=conf.organisation,
            entities=[dict(id=e.id, name=e.id, full_name=e.full_name, icon=e.icon) for e in conf.entities],
            switches=[sw['summary'] for sw in switches],
            access_points=ap_summary,
        ),
    )
    known = catalogue.load(opt.state_dir)
    firewalls = _firewalls(lnms, switches, net)
    for box in (box for pair in firewalls for box in pair['members']):
        box['catalogue'] = catalogue.find(known, box['brand'], box['model'], len(box['interfaces']))
    writer.write('firewalls', 'firewalls.json', dict(firewalls=firewalls))
    ups = _ups(lnms, limits, measures, log)
    drawn = [sw['summary']['device_id'] for sw in switches] + [u['device_id'] for u in ups]
    equipment = _equipment(lnms, drawn, limits, mem, measures, log, now)
    for m in equipment:  # servers, storage and printers have their own drawings
        unknown = m['kind'] in ('other', 'wifi_controller')
        m['catalogue'] = catalogue.find(known, m['brand'], m['model'], len(m['ports'])) if unknown else None
    if conf.programs:
        _programs(limits['program_stopped'][0], opt, mem, log, writer, equipment, measures, now, librenms_dir)
    if conf.page_counters:
        _page_counters(lnms, opt, mem, log, writer, equipment, now, librenms_dir)
    _printer_parts(lnms, mem, equipment, limits['waste_toner'][0], now)
    writer.write('ups', 'ups.json', dict(ups=ups))
    writer.write('equipment', 'equipment.json', dict(equipment=equipment))
    brands = {x['brand'] for x in ups + equipment} | inputs.brands(os.path.join(opt.data_dir, 'corrections.json'))
    writer.write('brands', 'brands.json', dict(brands=logos(librenms_dir, brands)))
    writer.write('links', 'links.json', T.link_map(switches, wiring))

    traffic = T.traffic_history(
        mem.load(M.TRAFFIC).get('points', []),
        T.traffic_totals(switches, lambda n: conf.entity_of(n).id),
        now,
        T.traffic_details(
            switches, inputs.watched_ports(os.path.join(opt.data_dir, 'settings.json'), log, opt.users_dir)
        ),
    )
    writer.write('traffic', 'traffic.json', dict(step_seconds=T.TRAFFIC_STEP, points=traffic))

    by_processing = sorted(switches, key=lambda sw: sw['summary']['device_id'])
    vlans, vlan_switches = V.vlan_view(
        [
            dict(
                device_id=sw['summary']['device_id'],
                name=sw['summary']['name'],
                ports=sw['ports'],
                membership=sw['membership'],
                aggregates=sw['trunks'],
            )
            for sw in by_processing
        ],
        V.vlan_names(lnms.vlan_names()),
        lambda n: conf.entity_of(n).id,
    )
    writer.write('vlans', 'vlans.json', dict(vlans=vlans, switches=vlan_switches))

    writer.write('endpoints', 'endpoints.json', _endpoints(by_processing, behind, random_addresses))

    # every address, not one per MAC address: a gateway or a server has one in several networks
    addresses = N.seen_addresses([e[0] for e in arp.values()] + [r['ipv4_address'] for r in lnms.arp_entries()])
    names = {ip: e[0] for ip, e in dns.cache.items()}
    writer.write(
        'networks',
        'networks.json',
        dict(
            networks=N.network_table(addresses, names, lnms.ipv4_networks(), dns_servers, dns_networks),
            dns_servers=[s['ip'] for s in dns_servers],
        ),
    )

    opt.progress('health of the network')
    health, health_memory = _network_health(
        lnms,
        mem.load(M.HEALTH),
        librenms_dir,
        now,
        switches,
        loops,
        arp,
        equipment,
        behind,
        bool(ouis),
        limits['slow_port_days'][0],
        measures,
    )
    writer.write('network_health', 'network-health.json', health)

    seen = TH.remember(mem.load(M.THRESHOLDS), measures, now)
    writer.write('thresholds', 'thresholds.json', TH.document(seen, measures, base, limits))

    mem.save(M.THRESHOLDS, seen)
    mem.save(M.HEALTH, health_memory)
    mem.save(M.ARP, arp)
    mem.save(M.DNS_CACHE, dns.cache)
    mem.save(M.ACTIVITY, {k: e for k, e in activity.items() if e[2] > now - ACTIVITY_MEMORY_DAYS * 86400})
    mem.save(M.AP_PLACES, ap_memory)
    mem.save(M.NEIGHBOURS, {str(k): v for k, v in sorted(neighbour_counts.items())})
    mem.save(M.TRAFFIC, dict(points=traffic))
    mem.save(M.LOOPS, loops_memory)


def _network_health(
    lnms: LibreNMS,
    memory: dict[str, Any],
    librenms_dir: str,
    now: int,
    switches: list,
    loops: dict[str, Any],
    arp: dict,
    equipment: list,
    behind: list,
    vendors: bool,
    slow_days: int,
    measures: TH.Measures,
) -> tuple[dict[str, Any], dict[str, Any]]:
    """(body of the `network_health` document, memory of the next run). The settings of LibreNMS are read once a day."""
    settings = memory.get('settings') or {}
    if not 0 <= now - settings.get('read_at', 0) < SETTINGS_SECONDS:
        settings = dict(read_at=now, values=librenms_config.read(librenms_dir))
    bridges, mac_tables = lnms.spanning_tree_roots(), lnms.fdb_last_update()
    slow = [p['port_id'] for sw in switches for p in sw['ports'] if p['slow_speed_mbps'] == H.STUCK_MBPS]
    seen = [d for sw in switches for p in sw['ports'] for d in p['devices']] + behind
    evidence = H.Evidence(
        topology=lnms.topology_change_days(H.TOPOLOGY_DAYS),
        bridges=bridges,
        speed_changed=lnms.ports_with_speed_change(slow, max(slow_days, H.SPEED_DAYS)),
        events_since=lnms.events_since(),
        settings=settings['values'],
        has_data={
            'discovery-protocols': any(
                n['protocol'] != P.DEDUCED for sw in switches for p in sw['ports'] for n in p['neighbours']
            ),
            'fdb-table': bool(mac_tables),
            'arp-table': bool(arp),
            'vlans': bool(lnms.vlan_names()) or any(p['vlans'] for sw in switches for p in sw['ports']),
            'stp': bool(bridges),
            'sensors': any(
                c['category'] not in ('processor', 'memory')
                for sw in switches
                for c in sw['faceplate']['health']['components']
            ),
            'printer-supplies': any(m['consumables'] for m in equipment),
        },
        mac_tables=mac_tables if lnms.schema.has('ports_fdb', 'updated_at') else None,
        syslog_at=lnms.syslog_last(),
        polling=lnms.polling_summary(),
        down_since=lnms.open_device_outages(),
        ping_only=lnms.ping_only_network_devices(),
        vendors=vendors,
        printers=len({d['mac'] for d in seen if d['type'] == 'printer'}),
        slow_days=slow_days,
    )
    body, kept = H.report(switches, loops, evidence, memory, now, measures)
    return body, dict(kept, settings=settings)


def _reading_ages(lnms: LibreNMS, switch_rows: list[dict[str, Any]], now: int, log: AnomalyLog) -> None:
    """Says when LibreNMS has not read any MAC table for so long that no connected device is counted any more."""
    read_at = lnms.fdb_last_update()
    newest = max((read_at.get(r['device_id'], 0) for r in switch_rows), default=0)
    if newest and now - newest > MAC_MAX_AGE_DAYS * 86400:
        log.warning(
            'librenms.mac_tables_old',
            f'no MAC table read for {(now - newest) // 86400} days: connected devices are only counted for '
            f'{MAC_MAX_AGE_DAYS} days, so none is; check the discovery of LibreNMS (module fdb-table)',
            source='librenms.db',
            subject='ports_fdb',
        )


def _arp(lnms: LibreNMS, mem: M.Memory, now: int) -> dict[str, list]:
    """ARP memory {MAC: [IP, last seen]}: LibreNMS only keeps the entries present at its last poll; a PC asleep then is
    no longer there."""
    arp = mem.load(M.ARP)
    for r in lnms.arp_entries():
        arp[r['mac_address'].lower()] = [r['ipv4_address'], now]
    return {m: e for m, e in arp.items() if e[1] > now - ARP_MEMORY_DAYS * 86400}


def _known_devices(lnms: LibreNMS, ip_to_mac: dict[str, str]) -> tuple[dict[str, str], frozenset, frozenset]:
    """({hostname and address: type} of the devices LibreNMS follows, device_id of its access points, MAC addresses of
    those it pings). The devices of the network are known by their address: one added by its DNS name has both."""
    controllers, addresses = lnms.wireless_controller_ids(), lnms.management_addresses()
    types, ap_ids, ap_hosts = {}, set(), set()
    for d in lnms.typed_devices():
        wireless = d['type'] == 'wireless'
        controller = d['device_id'] in controllers
        kind = 'wifi_controller' if wireless and controller else LIBRENMS_TYPES.get(d['type'], 'network_device')
        types[d['hostname']] = kind
        address = addresses.get(d['device_id']) or d['hostname']
        types.setdefault(address, kind)
        if wireless and not controller:
            ap_ids.add(d['device_id'])
        if wireless and d.get('os') == 'ping':
            ap_hosts.add(address)
    return types, frozenset(ap_ids), frozenset(bare_mac(ip_to_mac[h]) for h in ap_hosts if h in ip_to_mac)


def _wiring(lnms: LibreNMS, switch_ids: list[int], ip_to_mac: dict[str, str]) -> T.Wiring:
    """What the spanning tree, the MAC tables and ARP say of the links between switches, beside LLDP/CDP."""
    followed = set(switch_ids)
    port_macs, arp_macs, bridge_macs = {}, {}, {}
    for r in lnms.interface_macs():
        if r['device_id'] in followed:
            port_macs.setdefault(r['device_id'], set()).add(bare_mac(r['ifPhysAddress']))
    for dev, ip in lnms.management_addresses().items():
        if dev in followed and ip in ip_to_mac:
            arp_macs[dev] = {bare_mac(ip_to_mac[ip])}
    for r in lnms.bridge_addresses():
        address = C.bridge_address(r['bridgeAddress'])
        if r['device_id'] in followed and address:
            bridge_macs.setdefault(r['device_id'], set()).add(address)
    neighbours: dict[tuple[int, int], set[int]] = {}
    for dev in switch_ids:
        for link in lnms.links(dev):
            other = link['remote_device_id']
            if other in followed and other != dev:
                neighbours.setdefault((dev, link['local_port_id']), set()).add(other)
                if link['remote_port_id']:
                    neighbours.setdefault((other, link['remote_port_id']), set()).add(dev)
    evidence = C.Evidence(
        stp_ports=[r for r in lnms.stp_ports() if r['device_id'] in followed],
        bridge_macs=bridge_macs,
        port_macs=port_macs,
        arp_macs=arp_macs,
        seen={},
        neighbours=neighbours,
        aggregate_of=lnms.aggregate_members(),
    )
    addresses = [*C.own_bridges(evidence).values(), *port_macs.values(), *arp_macs.values()]
    places = lnms.mac_places(m for macs in addresses for m in macs)
    evidence.seen = {k: port for k, port in places.items() if k[0] in followed}
    cabling = C.cross_check(evidence)
    ends = {x.port_id for x in [*cabling.links, *cabling.doubts]} | {x.remote_port_id for x in cabling.links}
    return T.Wiring(cabling, lnms.ports_by_id(ends), lnms.device_names(switch_ids), evidence.aggregate_of)


def _switches(
    lnms: LibreNMS,
    net: F.Network,
    log: AnomalyLog,
    switch_ids: list[int],
    poe: dict,
    combo: dict,
    measures: TH.Measures,
    progress: Callable,
) -> tuple[list[dict[str, Any]], dict[int, int], tuple[dict, dict]]:
    """Reads and analyses each switch: ([{summary, faceplate, ports, membership}], {device_id: neighbour count},
    what the end devices of the network announce in LLDP: ({MAC: text}, {MAC: name}))."""
    # the newest address says when the table was read; a discovery may have run without it
    read_at = {**lnms.discovery_times(), **lnms.fdb_last_update()}
    switches, neighbour_counts, lldp_text, lldp_names = [], {}, {}, {}
    step = max(1, len(switch_ids) // PROGRESS_STEPS)
    for n, dev in enumerate(switch_ids, 1):
        if n % step == 0 or n == len(switch_ids):
            progress(f'switch {n} of {len(switch_ids)}')
        try:
            data = _read_switch(lnms, dev, net.activity, set(switch_ids))
        except LibreNMSError as err:
            _device_error(log, dev, err)
            continue
        if data is None:
            continue
        data.poe = poe.get(str(dev), {})
        data.combo_media = combo.get(str(dev), {})
        data.mac_table_read_at = read_at.get(dev)
        analysed = _one_by_one([data.device], lambda _, data=data: F.analyse(data, net), log)
        if not analysed:
            continue
        ((body, summary, extra),) = analysed
        neighbour_counts[dev] = extra['neighbour_count']
        if extra['judged_temperature']:
            measures.available.add('switch_temperature')
            if summary['reachable']:
                value, probe = extra['judged_temperature']
                measures.add('switch_temperature', dev, value, (summary['name'], probe))
        switches.append(
            dict(
                summary=summary,
                faceplate=body,
                ports=body['ports'],
                membership=extra['membership'],
                aggregates=body['aggregates'],
                trunks=extra['trunks'],
            )
        )
        lldp_text.update(extra['lldp'][0])
        lldp_names.update(extra['lldp'][1])
    return switches, neighbour_counts, (lldp_text, lldp_names)


def _loops(
    lnms: LibreNMS, limits: dict, switches: list, links: list, memory: dict[str, Any], measures: TH.Measures, now: int
) -> tuple[dict, list, dict]:
    """(body of the `loops` document, items of `loop_details`, memory of the next run); the faceplates receive the broadcast
    of their ports."""
    packets = lnms.broadcast_rates()
    blocked = [
        p['port_id']
        for sw in switches
        for p in sw['ports']
        if p['stp_state'] == 'blocking' and p['oper_status'] == 'up' and p['medium'] == 'rj45'
    ]
    readings = L.Readings(
        packets,
        lnms.topology_changes(),
        lnms.forward_transitions(),
        lnms.discovery_times(),
        lnms.ports_up_at(blocked, L.STP_FRESH_SECONDS),
    )
    trees = {dev: dict(tree, root=C.bridge_address(tree['root']) or '') for dev, tree in lnms.spanning_trees().items()}
    owners = {C.bridge_address(r['bridgeAddress']): r['device_id'] for r in lnms.bridge_addresses()}
    changing, hours = ST.watch(
        switches, trees, owners, memory.get('changes') or {}, now, limits['stp_changes'][0], measures
    )
    told = memory.get('details') or {}
    body, memory = L.detect(
        switches,
        readings,
        memory,
        limits['broadcast_storm'][0],
        now,
        links,
        jump_ratio=limits['unusual_broadcast'][0],
        flapping=limits['port_flapping'][0],
        measures=measures,
    )
    memory['details'] = told
    body['spanning_tree'] = changing
    memory['changes'] = hours
    for sw in switches:
        rates = L.received_by(packets, sw['ports'], now)
        for p in sw['ports']:
            p['broadcast_in_per_second'] = rates[p['port_id']]
    storms = [x for x in body['loops'] if x['reason'] == 'storm' and x['state'] == 'active' and x['port_id']]
    if storms:
        _strangers(lnms, storms)
    details = L.tell(body, switches, links, packets, memory, now)
    _loop_log(lnms, switches, body['loops'], details)
    return body, details, memory


def _loop_log(lnms: LibreNMS, switches: list, loops: list[dict[str, Any]], details: list[dict[str, Any]]) -> None:
    """Adds to the story of the loops going on what LibreNMS logged of their ports and switches."""
    names = {sw['summary']['device_id']: sw['summary']['name'] for sw in switches}
    ports = {p['port_id']: p['short_name'] for sw in switches for p in sw['ports']} if details else {}
    going_on = {x['id']: x for x in loops if x['state'] == 'active'}
    for item in details:
        x = going_on.get(item['id'])
        if x:
            ids = LP.ports_of(item, x)
            devices = {s['device_id'] for s in item['switches']} | set(ids.values())
            LP.add_log(item, lnms.loop_events(ids, devices, x['since'] - LP.BEFORE_SECONDS), names, ports)


def _strangers(lnms: LibreNMS, storms: list[dict[str, Any]]) -> None:
    """Fills `stranger`: a switch or a gateway of the network seen behind the port a storm comes in by."""
    types = {d['device_id']: d['type'] for d in lnms.typed_devices() if d['type'] in ('network', 'firewall')}
    names = lnms.device_names(types)
    owners = {
        bare_mac(r['ifPhysAddress']): dict(
            name=names.get(r['device_id']) or '', role='gateway' if types[r['device_id']] == 'firewall' else 'switch'
        )
        for r in lnms.interface_macs()
        if r['device_id'] in types
    }
    for x in storms:
        entries = lnms.fdb_entries(x['device_id'], [x['port_id']])
        macs = {e['mac_address'] for e in entries if e['mac_address'] in owners}
        if not macs:
            continue
        networks = {m: {ip.rsplit('.', 1)[0] for ip in ips} for m, ips in lnms.addresses_of_macs([], macs).items()}
        here = {
            m: dict(owners[m], role='gateway') if len(networks.get(m, ())) >= GATEWAY_NETWORKS else owners[m]
            for m in macs
        }
        elsewhere = {
            s['mac_address']
            for s in lnms.mac_sightings([], macs)
            if s['device_id'] == x['device_id'] and s['port_id'] != x['port_id']
        }
        x['stranger'] = L.stranger(x['since'], entries, elsewhere, here)


def _firewalls(lnms: LibreNMS, switches: list, net: F.Network) -> list[dict[str, Any]]:
    ctx = net.recognition
    devices = lnms.firewalls()
    ids = [d['device_id'] for d in devices]
    ports = {dev: lnms.ports(dev) for dev in ids}
    macs = {bare_mac(p.get('ifPhysAddress')) for rows in ports.values() for p in rows}
    macs |= {m for m, v in ctx.manual.items() if v.get('type') == 'firewall'}
    macs = {m for m in macs if len(m) == 12}
    prefixes = W.firewall_ouis(net.ouis, ctx.vendor_types)
    sources = W.Sources(
        devices=devices,
        ports=ports,
        sensors={dev: lnms.sensors(dev, (*F.health.SENSOR_CLASSES, 'count')) for dev in ids},
        cpu={dev: lnms.processor_usage(dev) for dev in ids},
        memory={dev: lnms.memory_usage(dev) for dev in ids},
        own_arp=lnms.arp_of_devices(ids),
        addresses=lnms.addresses_of_macs(prefixes, macs),
        sightings=lnms.mac_sightings(prefixes, macs),
        neighbours=lnms.links_seen(),
        switches=switches,
    )
    return W.firewalls(sources, ctx, net.ouis, net.dns_name)


def _ups(lnms: LibreNMS, limits: dict, measures: TH.Measures, log: AnomalyLog) -> list[dict[str, Any]]:
    devices = lnms.power_devices()
    if not devices:
        return []
    addresses, down = lnms.management_addresses(), lnms.open_device_outages()

    def read(d: dict[str, Any]) -> dict[str, Any] | None:
        return U.ups_of(
            d,
            lnms.sensors(d['device_id'], U.SENSOR_CLASSES, silenced=True),
            addresses.get(d['device_id'], ''),
            lnms.location(d.get('location_id')),
            down.get(d['device_id']),
            limits['ups_load'][0],
            limits['ups_battery'],
            measures,
        )

    found = _one_by_one(devices, read, log)
    return sorted((u for u in found if u), key=lambda u: (u['name'].lower(), u['device_id']))


def _equipment(
    lnms: LibreNMS, elsewhere: list[int], limits: dict, mem: M.Memory, measures: TH.Measures, log: AnomalyLog, now: int
) -> list[dict[str, Any]]:
    """Every device LibreNMS follows but those that have their own document: the firewalls and `elsewhere` (switches, UPSs). Of the
    « wireless » devices, most are access points followed by ping: they are in access-points.json."""
    devices = [
        d
        for d in lnms.devices_but(('firewall',), [*elsewhere, *(r['device_id'] for r in lnms.switches())])
        if d['type'] != 'wireless' or d.get('os') not in ('ping', '', None)
    ]
    if not devices:
        return []
    addresses, down, controllers = (
        lnms.management_addresses(),
        lnms.open_device_outages(),
        lnms.wireless_controller_ids(),
    )
    outages, activity = lnms.device_outage_counts(OUTAGE_DAYS * 86400), lnms.host_activity()
    counted = lnms.schema.feature_on('device_outages')
    waste = mem.load(M.WASTE)

    def supplies(dev: int) -> list[dict[str, Any]]:
        boxes = waste.get(str(dev), {}).get('boxes', {})
        out = R.consumables(lnms.printer_supplies(dev), limits['toner'][0], limits['waste_toner'][0], boxes)
        if boxes:
            waste[str(dev)] = dict(at=now, boxes=boxes)
        return out

    def read(d: dict[str, Any]) -> dict[str, Any]:
        dev = d['device_id']
        sensors = lnms.sensors(dev, Q.SENSOR_CLASSES, silenced=True)
        pools = lnms.memory_pools(dev)
        # the ports of a management card are its own, not those of the server
        ports = [] if d['type'] == 'management' else S.network(lnms.ports(dev))
        return dict(
            device=d,
            member=Q.member(d, addresses.get(dev, ''), down.get(dev)),
            parts=Q.parts(sensors),
            load=Q.load(lnms.processors(dev), pools),
            volumes=Q.volumes(lnms.volumes(dev)),
            wifi=Q.wifi(sensors, dev in controllers) if d['type'] == 'wireless' else None,
            location=lnms.location(d.get('location_id')),
            inner=dict(
                os=S.system(d, ports),
                memory_pools=S.memory(pools),
                ports=ports,
                outages_30d=outages.get(dev, 0) if counted else None,
                dhcp=S.dhcp(sensors),
                guests=S.guests(lnms.guests(dev)),
                consumables=supplies(dev) if d['type'] == 'printer' else [],
                **activity.get(dev, dict(sessions=None, processes=None)),
            ),
        )

    found = Q.machines(_one_by_one(devices, read, log), limits['volume'])
    mem.save(M.WASTE, {k: v for k, v in waste.items() if v['at'] > now - WASTE_MEMORY_DAYS * 86400})
    for m in found:
        toners = [(c['percent'], c['name']) for c in m['consumables'] if c['kind'] == 'toner']
        rooms = [(c['room_percent'], c['name']) for c in m['consumables'] if c['room_percent'] is not None]
        volumes = [(v['percent'], v['name']) for v in m['volumes']]
        for name, read_there, worst in (
            ('volume', volumes, max),
            ('toner', toners, min),
            ('waste_toner', rooms, min),
        ):
            if read_there:
                measures.available.add(name)
                if m['reachable']:
                    value, detail = worst(read_there)
                    measures.add(name, m['device_id'], value, (m['name'], detail))
    return found


def _programs(
    minutes: int,
    opt: Options,
    mem: M.Memory,
    log: AnomalyLog,
    writer: Writer,
    equipment: list,
    measures: TH.Measures,
    now: int,
    librenms_dir: str,
) -> None:
    """The programs watched on the servers (m['programs']), and the list of a few machines read again when a day old."""
    machines = {m['device_id']: m for m in equipment if G.eligible(m)}
    reader.remove_stale(opt.data_dir, set(machines))
    chosen = inputs.programs(os.path.join(opt.data_dir, 'program-settings.json'), log, minutes)
    chosen = {dev: c for dev, c in chosen.items() if dev in machines}
    past = mem.load(M.PROGRAMS)
    lists = {dev: reader.load(opt.data_dir, dev) for dev in machines}
    up = [dev for dev, m in machines.items() if m['reachable']]
    snmp = Snmp(librenms_dir, log)
    can_read = bool(up) and not opt.quick and snmp.available()

    def asked_at(dev: int) -> int:
        return (lists[dev] or {}).get('asked_at', 0)

    def fresh(dev: int) -> tuple[int, dict[str, Any]]:
        return dev, reader.refresh(snmp, opt.data_dir, dev, machines[dev]['os']['family'], now)

    def running(dev: int) -> tuple[int, dict[str, Any]]:
        kinds = sorted({i['kind'] for i in chosen[dev]['items']} - {'software'})
        return dev, reader.read(snmp, dev, kinds)[1] if kinds else {}

    found: dict[int, dict[str, Any]] = {}
    if can_read:
        due = sorted((d for d in up if now - asked_at(d) >= PROGRAM_LISTS_EVERY), key=lambda d: (asked_at(d), d))
        with cf.ThreadPoolExecutor(PROGRAM_READERS) as ex:
            for dev, body in ex.map(fresh, due[:PROGRAM_LISTS_PER_RUN]):
                lists[dev] = body
                writer.write('programs', reader.path_of(dev), body)
            found = dict(ex.map(running, [d for d in up if d in chosen]))

    memory = {}
    for dev, m in machines.items():
        known = lists[dev] or {}
        items: list[dict[str, Any]] = []
        if dev in chosen:
            was = past.get(str(dev), {})
            read = {k: v or None for k, v in found.get(dev, {}).items()}
            read['software'] = known.get('software') or None
            if not m['reachable']:
                was, read = G.silent(was), {}
            items, memory[str(dev)] = G.judge(chosen[dev], read, was, now)
            if chosen[dev]['common']:
                measures.available.add('program_stopped')
                for name, stopped in G.stopped_minutes(items, now):
                    measures.add('program_stopped', f'{dev}|{name}', stopped, (m['name'], name))
        Q.add_programs(
            m,
            dict(
                list=known.get('state', 'never'),
                list_read_at=known.get('read_at') or None,
                minutes=chosen[dev]['minutes'] if dev in chosen else minutes,
                items=items,
            ),
            G.reasons(items),
        )
    mem.save(M.PROGRAMS, memory)


def _page_counters(
    lnms: LibreNMS,
    opt: Options,
    mem: M.Memory,
    log: AnomalyLog,
    writer: Writer,
    equipment: list,
    now: int,
    librenms_dir: str,
) -> None:
    """The page counters of the printers (m['pages']): a few printers asked at each run, one reading a day kept. They say what
    they know of their parts at the same time (_printer_parts)."""
    try:
        known = page_reader.load(opt.data_dir, now, log)
    except page_reader.Unreadable as err:
        log.error(
            'page_counters.unreadable',
            f'{page_reader.FILE}: {err}; the printers are not read this time',
            source='page_counters',
            subject=page_reader.FILE,
        )
        return
    today = datetime.date.fromtimestamp(now).isoformat()
    ids = lnms.printer_object_ids()
    machines = {m['device_id']: m for m in equipment if m['kind'] == 'printer' and m['device_id'] in ids}
    snmp = Snmp(librenms_dir, log)

    def asked_at(dev: int) -> int:
        return known[dev]['asked_at'] if dev in known else 0

    def ask(dev: int) -> tuple[int, PC.Counts | None, dict[str, Any] | None]:
        said = parts_reader.read(snmp, dev)
        if said is None:
            return dev, None, None  # it does not answer: no other question
        return dev, page_reader.read(snmp, dev, ids[dev], PC.black_only(machines[dev]['consumables'])), said

    due = [d for d, m in machines.items() if m['reachable'] and not 0 <= now - asked_at(d) < PAGES_EVERY]
    if due and not opt.quick and snmp.available():
        due.sort(key=lambda d: (asked_at(d), d))
        parts = mem.load(M.PARTS)
        with cf.ThreadPoolExecutor(PAGE_READERS) as ex:
            for dev, found, said in ex.map(ask, due[:PAGES_PER_RUN]):
                if said:
                    parts[str(dev)] = dict(read_at=now, **said)
                m, was = machines[dev], known.get(dev)
                p = known[dev] = was or dict(device_id=dev, serial='', read_at=0, days=[])
                another = bool(p['serial'] and m['serial'] and p['serial'] != m['serial'])
                p['asked_at'] = now
                if found and PC.add_reading(p['days'], today, found, another):
                    p['read_at'] = now
                    p['serial'] = m['serial'] or p['serial']
        mem.save(M.PARTS, {k: v for k, v in parts.items() if now - v['read_at'] < PARTS_KEPT})
    for dev, p in known.items():
        if dev in machines:
            m = machines[dev]
            model = ' '.join(x for x in (m['brand'], m['model']) if x)
            p.update(name=m['name'], model=model, location=m['location'] or '')
            m['pages'] = PC.summary(p, today)
        p['days'] = PC.pruned(p['days'], today)
    # a printer taken out of LibreNMS stays as long as its readings: its last months may still have to be charged
    kept = [p for d, p in sorted(known.items()) if d in machines or (p['days'] and PC.recent(p['days'], today))]
    writer.write('page_counters', page_reader.FILE, page_reader.body(kept))


def _printer_parts(lnms: LibreNMS, mem: M.Memory, equipment: list, waste: int, now: int) -> None:
    """The wear parts of the printers (m['wear']) and the printers to be repaired. Without what the printers say themselves
    (PAGE_COUNTERS = no), the levels of LibreNMS alone."""
    said, memory = mem.load(M.PARTS), mem.load(M.WASTE)
    for m in (m for m in equipment if m['kind'] == 'printer'):
        key, rows = str(m['device_id']), lnms.printer_supplies(m['device_id'])
        known, boxes = said.get(key, {}), memory.get(key, {}).get('boxes', {})
        if known and now - known['read_at'] >= PARTS_KEPT:
            known = {}
        if not rows and not known:
            continue
        found = PP.parts(rows, boxes, known.get('levels'), known.get('alerts'), waste)
        if boxes:
            memory[key] = dict(at=now, boxes=boxes)
        m['wear'] = dict(read_at=known.get('read_at'), parts=found)
        if m['reachable']:
            Q.add_reasons(m, PP.reasons(found, any(r['code'] == 'waste_toner' for r in m['reasons'])))
    mem.save(M.WASTE, memory)


def _read_switch(lnms: LibreNMS, dev: int, activity: dict, followed: set[int]) -> F.SwitchData | None:
    device = lnms.device(dev)
    if device is None:
        return None
    ports = lnms.ports(dev)
    links = lnms.links(dev)
    counts = lnms.fdb_counts(dev)
    few = [pid for pid, n in counts.items() if n <= MAX_DESK_SWITCH_MACS]
    any_new = any(str(p['port_id']) not in activity for p in ports)
    return F.SwitchData(
        device=device,
        location=lnms.location(device.get('location_id')),
        ports=ports,
        links=links,
        neighbour_names=lnms.device_names(link['remote_device_id'] for link in links),
        # a server that writes the MAC address of its card keeps it: its line in the MAC table is found by it
        neighbour_ports=lnms.port_names(
            link['remote_port_id']
            for link in links
            if link['remote_device_id'] in followed or not P.MAC_TEXT.match(link['remote_port'] or '')
        ),
        mac_counts=counts,
        fdb=lnms.fdb_entries(dev, few),
        vlans=lnms.port_vlans(dev),
        stp=lnms.stp_states(dev),
        outages_24h=lnms.port_outages(dev),
        last_outages=lnms.port_outages(dev, None) if any_new else {},
        optical=lnms.optical_levels(dev),
        transceivers=lnms.transceivers(dev),
        cpu=lnms.processor_usage(dev),
        memory=lnms.memory_usage(dev),
        sensors=lnms.sensors(dev, F.health.SENSOR_CLASSES),
    )


def _snmp(
    lnms: LibreNMS, conf, mem: M.Memory, log: AnomalyLog, librenms_dir: str, switch_rows: list, now: int, quick: bool
) -> tuple[dict, dict]:
    """PoE and combo port media ({device_id: {ifIndex: state}}), read again when older than POE_MINUTES."""
    stored = mem.load(M.SNMP)
    poe = stored.get('poe') or dict(read_at=0, switches={})
    combo = stored.get('combo') or dict(read_at=0, switches={})
    if conf.poe and not quick and now - poe.get('read_at', 0) >= conf.poe_minutes * 60 - 30:
        snmp = Snmp(librenms_dir, log)
        if snmp.available():
            reachable = lnms.switches(reachable_only=True)
            for dev, table in snmp.read([r['device_id'] for r in reachable], OID_POE, parse_poe).items():
                if table:
                    poe['switches'][str(dev)] = table
                elif table is not None:
                    poe['switches'].pop(str(dev), None)
            poe['read_at'] = now
            combo_devices = [
                r['device_id'] for r in reachable if has_combo_ports(r.get('hardware') or '', F.brand(r)[1])
            ]
            for dev, table in snmp.read(combo_devices, OID_MAU, parse_mau).items():
                if table:  # a port that is down says nothing: the last medium seen is kept
                    combo['switches'].setdefault(str(dev), {}).update(table)
            combo['read_at'] = now
            mem.save(M.SNMP, dict(poe=poe, combo=combo))
    return (poe['switches'] if conf.poe else {}), (combo['switches'] if conf.poe else {})


def _relays(switches: list[dict[str, Any]], behind: list[dict[str, Any]]) -> None:
    """Marks the ports that lead to something LibreNMS does not follow (port['relay'])."""
    by_port: dict[int, list[dict[str, Any]]] = {}
    for d in behind:
        by_port.setdefault(d['port_id'], []).append(d)
    passing = echoes(switches)
    for sw in switches:
        for p in sw['ports']:
            p['relay'] = relay(p, p['devices'] or by_port.get(p['port_id'], []), passing)
            if p['relay'] and p['relay']['neighbour']:
                p['desk_switch'] = None  # it announces itself: nothing to suspect any more, one line is enough
        known = {p['port_id'] for p in sw['ports'] if p['relay'] and p['relay']['neighbour']}
        sw['summary']['findings'] = [
            f for f in sw['summary']['findings'] if f['kind'] != 'desk_switch' or f['port_id'] not in known
        ]
        sw['summary']['findings'] += [finding(p, P.connected_to(p)) for p in sw['ports'] if p['relay']]


def _behind_shared_ports(
    lnms: LibreNMS, net: F.Network, switches: list[dict[str, Any]], lldp: tuple[dict, dict]
) -> tuple[list[dict[str, Any]], int]:
    """Devices only seen on ports that lead to other equipment (more than MAX_DETAILED_MACS addresses, or an aggregate):
    behind a switch LibreNMS does not follow, on another site, or clients of a busy access point. The port sheet does not
    detail them, but they are on the network: they are counted and found by the search. Returns (candidates of the search
    index, number of random addresses only seen on links, which are not devices that can be counted)."""
    by_id = {sw['summary']['device_id']: sw for sw in switches}
    faceplate = {p['port_id']: p for sw in switches for p in sw['ports']}
    table = [(dev, port, mac) for dev, port, mac in lnms.mac_table() if dev in by_id]
    links = {port for _, port, _ in table if port not in faceplate}
    links |= {pid for pid, p in faceplate.items() if any(n['network'] for n in p['neighbours'])}
    own = {bare_mac(r['ifPhysAddress']) for r in lnms.interface_macs() if r['device_id'] in by_id}
    seen = Counter(port for _, port, _ in table)
    ctx = dataclasses.replace(net.recognition, lldp=lldp[0])
    out, random_addresses = [], 0
    for dev, ports in E.best_places(table, links).items():
        shared = {pid: macs for pid, macs in ports.items() if pid not in faceplate or seen[pid] > E.MAX_DETAILED_MACS}
        rows: dict[int, list] = {}
        for r in lnms.fdb_entries(dev, shared):
            if r['mac_address'] in shared[r['port_id']] and bare_mac(r['mac_address']) not in own:
                rows.setdefault(r['port_id'], []).append(r)
        aggregates = lnms.ports_by_id(pid for pid in rows if pid not in faceplate)
        for pid, entries in rows.items():
            if pid not in faceplate and pid not in aggregates:  # LibreNMS removed the port, not yet its addresses
                continue
            p = faceplate.get(pid) or _aggregate_port(aggregates[pid])
            points = {bare_mac(n['port']) for n in p['neighbours'] if n['access_point']}
            points |= {
                bare_mac(a['mac_address']) for a in entries if bare_mac(a['mac_address']) in net.access_point_macs
            }
            devices = E.port_endpoints(
                entries,
                ouis=net.ouis,
                arp_ip=net.arp_ip,
                dns_name=net.dns_name,
                ctx=ctx,
                wifi='proven' if any(n['access_point'] for n in p['neighbours']) else '',
                access_point_macs=frozenset(points),
                lldp_names=lldp[1],
                shared=True,
            )
            known = [d for d in devices if d['proof']['source'] != 'random_mac']
            random_addresses += len(devices) - len(known)
            out += [_candidate(by_id[dev], p, d, link=pid in links, macs=seen[pid], shared=True) for d in known]
    return out, random_addresses


def _aggregate_port(row: dict[str, Any]) -> dict[str, Any]:
    return dict(
        port_id=row.get('port_id'),
        short_name=P.short_name(row.get('ifName') or ''),
        description=P.description(row),
        neighbours=[],
    )


def _candidate(sw: dict, p: dict, d: dict, *, link: bool, macs: int, shared: bool = False) -> dict[str, Any]:
    return dict(
        mac=d['mac'],
        ip=d['ip'],
        name=d['name'],
        name_source=d['name_source'],
        vendor=d['vendor'],
        type=d['type'],
        proof_level=d['proof_level'],
        proof=d['proof'],
        wifi_client=d['wifi_client'],
        switch=dict(device_id=sw['summary']['device_id'], name=sw['summary']['name']),
        port_id=p['port_id'],
        port=p['short_name'],
        port_description=p['description'],
        port_devices=macs if shared else None,
        _link=link,
        _macs=macs,
    )


def _endpoints(switches: list[dict[str, Any]], behind: list[dict[str, Any]], random_addresses: int) -> dict[str, Any]:
    """Search index: every device of the network (once, on its access port when it is known), and the ports with a
    description."""
    candidates, descriptions = [], []
    for sw in switches:
        ref = dict(device_id=sw['summary']['device_id'], name=sw['summary']['name'])
        for p in sw['ports']:
            if p['description']:
                descriptions.append(
                    dict(
                        switch=ref,
                        port_id=p['port_id'],
                        port=p['short_name'],
                        description=p['description'][:120],
                        oper_status=p['oper_status'],
                    )
                )
            link = any(n['network'] for n in p['neighbours'])
            candidates += [_candidate(sw, p, d, link=link, macs=p['mac_count'] or 0) for d in p['devices']]
    items = E.without_second_addresses(E.search_index(candidates + behind))
    return dict(items=items, port_descriptions=descriptions, random_addresses=random_addresses)
