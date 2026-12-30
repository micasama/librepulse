"""faceplate.py - one switch, from the raw LibreNMS rows to the faceplate document and the home page summary.

micasama - GPL-3.0-or-later
"""

from __future__ import annotations

import dataclasses
import re
from collections.abc import Callable
from typing import Any

from . import aggregates as A
from . import chassis, desk_switches, health
from . import ports as P
from . import vlans as V
from .endpoints import MAX_DETAILED_MACS, port_endpoints
from .networks import ipv4
from .recognition import Context, announced_type, bare_mac, classify, says_switch, switch_model, vendor_of

PROTOCOLS = ('LLDP', 'CDP', 'FDP', 'EDP')
PLACEHOLDER_LOCATION = 'Hangzhou, China'  # what LibreNMS shows for a device without location
MAX_STALE_FINDINGS, MAX_SLOW10, MAX_SLOW100 = 40, 200, 400
LOST_NEIGHBOURS_MIN = 3

# brand and faceplate style from what LibreNMS reports (os, then model and SNMP description)
BRANDS = (
    (r'arubaos-cx|aoscx', None, 'Aruba', 'aruba'),
    (r'comware', r'aruba', 'Aruba', 'aruba'),
    (r'comware', None, 'HPE', 'hpe'),
    (r'procurve|arubaos', r'aruba', 'Aruba', 'aruba'),
    (r'procurve|arubaos', None, 'HPE ProCurve', 'procurve'),
    (r'^ios|iosxe|iosxr|nxos|cisco|catos|ciscosb|ciscowlc', None, 'Cisco', 'cisco'),
    (r'junos', None, 'Juniper', 'juniper'),
    (r'routeros|swos', None, 'MikroTik', 'mikrotik'),
    (r'edgeswitch|unifi|edgeos|airos', None, 'Ubiquiti', 'ubiquiti'),
    (r'dnos|dell|powerconnect|ftos|os10', None, 'Dell', 'dell'),
    (r'fortiswitch|fortigate|fortios', None, 'Fortinet', 'fortinet'),
    (r'^(extremeware|xos|slxos|enterasys|boss|voss)$', None, 'Extreme', 'extreme'),
    (r'^(ironware|fastiron|icx)$', r'ruckus|icx', 'Ruckus', 'ruckus'),
    (r'^(ironware|fastiron|nos)$', None, 'Brocade', 'ruckus'),
    (r'zynos|zyxel', None, 'Zyxel', 'zyxel'),
    (r'netgear', None, 'Netgear', 'netgear'),
    (r'tplink|jetstream|omada', None, 'TP-Link', 'tplink'),
    (r'allied|awplus|alliedware', None, 'Allied Telesis', 'allied'),
    (r'huawei|vrp|yunshan', None, 'Huawei', 'huawei'),
    (r'^aos\d*$|omniswitch', None, 'Alcatel-Lucent', 'alcatel'),
    (r'^dlink', None, 'D-Link', 'dlink'),
)
# other brands: the os, then their name in the SNMP description; their faceplate is the neutral one
OTHER_BRANDS = (
    (r'^edgecos$', 'Edgecore'),
    (r'^fabos$', 'Brocade'),
    (r'^lcossx?$|^lancom', 'LANCOM'),
    (r'^arista', 'Arista'),
    (r'^(fs-|fsos)', 'FS'),
    (r'^(ruijie|reyee)', 'Ruijie'),
    (r'^planet', 'Planet'),
    (r'^(moxa|mx-nos)', 'Moxa'),
    (r'^hirschmann|^hios', 'Hirschmann'),
    (r'^linksys', 'Linksys'),
    (r'^grandstream', 'Grandstream'),
    (r'^cnmatrix|^cambium', 'Cambium'),
    (r'^supermicro', 'Supermicro'),
    (r'^engenius', 'EnGenius'),
    (r'^trendnet', 'TRENDnet'),
    (r'^advantech', 'Advantech'),
    (r'^zx(r10|a10|dsl)', 'ZTE'),
    (r'^eltex', 'Eltex'),
    (r'^scalance', 'Siemens'),
    (r'^cnos$', 'Lenovo'),
    (r'^3com$', '3Com'),
    (r'^foundryos$', 'Foundry'),
    (r'^timos|^nokia|^srlinux', 'Nokia'),
    (r'^draytek', 'DrayTek'),
    (r'^altalabs', 'Alta Labs'),
    (r'^netonix', 'Netonix'),
    (r'^westermo|^weos', 'Westermo'),
    (r'^meraki', 'Cisco Meraki'),
    (r'^cumulus|^mlnx|^onyx', 'NVIDIA'),
    (r'^picos$', 'Pica8'),
    (r'^bdcom', 'BDCOM'),
    (r'^datacom', 'Datacom'),
    (r'^fiberhome', 'FiberHome'),
    (r'^calix|^axos|^exa$', 'Calix'),
    (r'^ciena', 'Ciena'),
    (r'^adva', 'Adtran'),
    (r'^adtran', 'Adtran'),
    (r'^ntron|^red-?lion', 'N-Tron'),
    (r'^quanta', 'Quanta'),
    (r'^snr', 'SNR'),
    (r'^dasan', 'Dasan'),
    (r'^transition', 'Transition Networks'),
    (r'^etherwan', 'EtherWAN'),
    (r'^microsens', 'MICROSENS'),
    (r'^nexans', 'Nexans'),
    (r'^volius', 'Volius'),
    (r'^openwrt', 'OpenWrt'),
    (r'^vyos', 'VyOS'),
)
NOT_A_BRAND = re.compile(r'^(linux|switch|hardware|product|model|software|this|router|version|snmp|\W*)$|\d|^\W', re.I)


def brand(device: dict[str, Any]) -> tuple[str, str]:
    """(brand, family) of the switch: os first, then model and SNMP description."""
    os_ = (device.get('os') or '').lower()
    text = ' '.join(str(device.get(k) or '') for k in ('hardware', 'sysDescr')).lower()
    for rx_os, rx_text, name, family in BRANDS:
        if re.search(rx_os, os_) and (rx_text is None or re.search(rx_text, text)):
            return name, family
    for rx_os, name in OTHER_BRANDS:
        if re.search(rx_os, os_):
            return name, 'generic'
    for _, _, name, family in BRANDS:  # unknown os: the brand may be in the text
        if re.search(rf'\b{re.escape(name.split()[0].lower())}\b', text):
            return name, family
    for _, name in OTHER_BRANDS:
        if len(name) > 4 and re.search(rf'\b{re.escape(name.lower())}\b', text):
            return name, 'generic'
    first = next(iter(re.split(r'[\s,;]+', (device.get('sysDescr') or '').strip())), '')
    return ('Switch' if NOT_A_BRAND.search(first) else first[:14]), 'generic'


def model(device: dict[str, Any]) -> str:
    """LibreNMS "hardware", else taken from the SNMP description ("HP 1920-8G Switch Software..." -> 1920-8G Switch)."""
    hw = (device.get('hardware') or '').strip()
    if hw:
        return hw
    t = re.split(r'\s+(Software|Version|Copyright|Release)\b|,|\r|\n', device.get('sysDescr') or '')[0]
    return re.sub(r'^(HPE?|H3C|Hewlett[- ]Packard( Enterprise)?)\s+', '', t.strip(), flags=re.I)[:60]


@dataclasses.dataclass
class SwitchData:
    """Everything read about one switch (sources), before analysis."""

    device: dict[str, Any]
    location: str = ''
    ports: list = dataclasses.field(default_factory=list)  # LibreNMS.ports()
    links: list = dataclasses.field(default_factory=list)  # LibreNMS.links()
    neighbour_names: dict = dataclasses.field(default_factory=dict)  # {device_id: sysName}
    neighbour_ports: dict = dataclasses.field(
        default_factory=dict
    )  # {port_id: ifName} of the other ends LibreNMS knows
    mac_counts: dict = dataclasses.field(default_factory=dict)  # {port_id: distinct MACs, 7 days}
    fdb: list = dataclasses.field(default_factory=list)  # LibreNMS.fdb_entries() of ports with few MACs
    vlans: list = dataclasses.field(default_factory=list)  # LibreNMS.port_vlans(device)
    stp: dict = dataclasses.field(default_factory=dict)
    outages_24h: dict = dataclasses.field(default_factory=dict)  # {port_id: {count, last}}
    last_outages: dict = dataclasses.field(
        default_factory=dict
    )  # {port_id: {count, last}} whole log (ports new to memory)
    optical: list = dataclasses.field(default_factory=list)
    transceivers: list = dataclasses.field(default_factory=list)
    cpu: list = dataclasses.field(default_factory=list)
    memory: list = dataclasses.field(default_factory=list)
    sensors: list = dataclasses.field(default_factory=list)
    poe: dict = dataclasses.field(default_factory=dict)  # {ifIndex: PoE state} read by SNMP
    combo_media: dict = dataclasses.field(default_factory=dict)  # {ifIndex: 'fiber' | 'copper'}
    mac_table_read_at: int | None = None


@dataclasses.dataclass
class Network:
    """What the analysis of one switch needs to know about the rest of the network (once per run)."""

    config: Any  # EngineConfig
    recognition: Context
    ouis: dict
    arp_ip: Callable[[str], str]
    dns_name: Callable[[str], str]
    access_point_macs: frozenset  # bare MACs of the access points LibreNMS pings (ARP memory)
    access_point_ids: frozenset  # device_id of the access points LibreNMS follows
    activity: dict  # port memory {str(port_id): [seen up, since, updated]}, updated in place
    previous_neighbours: dict  # {device_id: LLDP/CDP neighbours at the previous run}
    deduced: dict  # {port_id: neighbours LLDP/CDP does not report}, topology.Wiring.neighbours()
    aggregate_of: dict  # {port_id: port_id of its aggregate}, LibreNMS.aggregate_members()
    now: int
    temperature: tuple[int, int] = health.DEFAULT_TEMPERATURE  # °C: warning, too hot


def _neighbours(
    links: list[dict[str, Any]],
    names: dict[int, str],
    port_names: dict[int, str],
    end_devices: re.Pattern,
    is_access_point: Callable[[dict[str, Any]], bool],
) -> dict[int, list]:
    """{port_id: LLDP/CDP neighbours}. An access point is never a network neighbour: its cable is not a link between
    switches. A neighbour writes its port its own way (« GigabitEthernet1/0/1 » by CDP, « Gi1/0/1 » by LLDP, or the
    description of the port): the name LibreNMS gives that port is taken instead, and a neighbour that announces itself by
    two protocols counts once."""
    out: dict[int, list] = {}
    for link in links:
        rid = link.get('remote_device_id') or None
        protocol = (link.get('protocol') or '').upper()
        known, announced = names.get(rid) or '', link.get('remote_hostname') or ''
        version = link.get('remote_version') or ''
        if announced and ipv4(known) and not P.MAC_TEXT.match(announced):
            known = ''  # device only pinged by LibreNMS, named by its address: what it announces says more
        n = dict(
            name=known or announced or '?',
            port=link.get('remote_port') or '',
            protocol=protocol if protocol in PROTOCOLS else 'OTHER',
            device_id=rid,
            platform=(link.get('remote_platform') or (switch_model(version) if says_switch(version) else ''))[:80],
        )
        n['access_point'] = is_access_point(link)
        n['network'] = not n['access_point'] and P.is_network_neighbour(n, end_devices)
        if not n['access_point']:
            n['port'] = port_names.get(link.get('remote_port_id')) or n['port']
        here = out.setdefault(link['local_port_id'], [])
        if not rid or not any((x['device_id'], x['port']) == (rid, n['port']) for x in here):
            here.append(n)
    return out


def names_port(text: str | None, *names: str) -> bool:
    """One of these port names is written in the text, whole: « Te1/0/1 » is not in « Te1/0/10 Rx Power », nor « 1 » in
    « Port 12 » or in « lane 1 »."""
    return any(
        re.search(rf'(?<![\w/.-])(?<!lane )(?<!channel ){re.escape(n)}(?![\w-]|[/.:]\d)', text or '', re.I)
        for n in names
        if n
    )


def _bundles(ports: list[dict[str, Any]], dev_id: int) -> list[list[int]]:
    """Ports that lead to the same equipment, by neighbour; not the cables of the switch to itself (stack)."""
    groups: dict[Any, list[int]] = {}
    for p in ports:
        for key in {n['device_id'] or n['name'] for n in p['neighbours']} - {dev_id}:
            groups.setdefault(key, []).append(p['port_id'])
    return list(groups.values())


def drop_unplugged_own_cables(ports: list[dict[str, Any]], dev_id: int) -> None:
    """A cable from the switch to itself disappears as soon as one of its two ports is down. LibreNMS reads the neighbours
    again only at its discovery, every 6 hours: until then the page would still tell to remove a cable that is no longer
    there. A cable between two members of the stack stays: when it fails, it has to be seen."""
    end_of = {name: p for p in ports for name in (p['name'], p['short_name'])}

    def unplugged(port: dict[str, Any], n: dict[str, Any]) -> bool:
        end = end_of.get(n['port'])
        if not n['network'] or n['device_id'] != dev_id or (end and end['member'] != port['member']):
            return False
        return port['oper_status'] != 'up' or bool(end and end['oper_status'] != 'up')

    for p in ports:
        p['neighbours'] = [n for n in p['neighbours'] if not unplugged(p, n)]


def analyse(sw: SwitchData, net: Network) -> tuple[dict[str, Any], dict[str, Any], dict[str, Any]]:
    """(faceplate body, switches entry, extras for the network-wide documents) of one switch."""
    conf, now, d = net.config, net.now, sw.device
    dev_id = d['device_id']
    uptime = int(P.number(d.get('uptime')))
    hw = model(d)

    # end devices announcing their MAC address in LLDP (phones, access points, cameras): what they say about themselves,
    # and the ports where an access point is proven (what else is seen there are its Wi-Fi clients)
    lldp_text, lldp_names, proven_ap_ports, ap_macs_on_port = {}, {}, set(), {}
    for link in sw.links:
        if P.MAC_TEXT.match(link.get('remote_port') or ''):
            m = bare_mac(link['remote_port'])
            announced = link.get('remote_hostname') or ''
            if not P.MAC_TEXT.match(announced):
                lldp_names[m] = announced
            lldp_text[m] = f"{link.get('remote_hostname') or ''} {link.get('remote_platform') or ''}".strip()
    for link in sw.links:
        if P.MAC_TEXT.match(link.get('remote_port') or ''):
            m = bare_mac(link['remote_port'])
            ctx = dataclasses.replace(net.recognition, lldp={m: lldp_text[m]})
            if m in net.access_point_macs or classify(vendor_of(m, net.ouis), '', '', m, ctx).type == 'access_point':
                proven_ap_ports.add(link['local_port_id'])
                ap_macs_on_port.setdefault(link['local_port_id'], set()).add(m)

    def is_access_point(link):
        if link.get('remote_device_id'):
            return link['remote_device_id'] in net.access_point_ids
        if P.MAC_TEXT.match(link.get('remote_port') or ''):
            return bare_mac(link['remote_port']) in ap_macs_on_port.get(link['local_port_id'], ())
        return announced_type(link.get('remote_platform') or '') == 'access_point'

    neighbours = _neighbours(
        sw.links, sw.neighbour_names, sw.neighbour_ports, conf.end_device_neighbours, is_access_point
    )
    ctx = dataclasses.replace(net.recognition, lldp=lldp_text)
    fdb_by_port: dict[int, list] = {}
    for r in sw.fdb:
        fdb_by_port.setdefault(r['port_id'], []).append(r)

    members_by_port = V.membership(sw.vlans)
    rows = P.faceplate_ports(sw.ports)
    ports = []
    for r, (member, slot, num, medium) in rows:
        pid, name, up = r['port_id'], r['ifName'], r.get('ifOperStatus') == 'up'
        speed = P.number(r.get('ifSpeed')) or None
        in_state = P.seconds_in_state(r.get('ifLastChange'), uptime)
        last_outage = (sw.last_outages.get(pid) or {}).get('last')
        idle, never, entry = P.inactivity(net.activity.get(str(pid)), up, in_state, uptime, last_outage, now)
        since_restart = P.idle_since_restart(up, idle, uptime, now)
        net.activity[str(pid)] = entry
        short = P.short_name(name)
        alias = r.get('ifAlias')
        mac_count = sw.mac_counts.get(pid)
        port_neighbours = neighbours.get(pid, []) + net.deduced.get(pid, [])
        # Wi-Fi clients: behind an access point proven by LLDP, or located by ARP + MAC table on this access port
        wifi = ''
        if pid in proven_ap_ports:
            wifi = 'proven'
        elif (
            (mac_count or 0) <= MAX_DETAILED_MACS
            and not any(n['network'] for n in port_neighbours)
            and any(bare_mac(x['mac_address']) in net.access_point_macs for x in fdb_by_port.get(pid, []))
        ):
            wifi = 'located'
        ap_here = ap_macs_on_port.get(pid, set()) | {
            bare_mac(x['mac_address'])
            for x in fdb_by_port.get(pid, [])
            if bare_mac(x['mac_address']) in net.access_point_macs
        }
        devices = (
            port_endpoints(
                fdb_by_port.get(pid, []),
                ouis=net.ouis,
                arp_ip=net.arp_ip,
                dns_name=net.dns_name,
                ctx=ctx,
                wifi=wifi,
                access_point_macs=frozenset(ap_here),
                lldp_names=lldp_names,
                read_at=sw.mac_table_read_at if up else None,
            )
            if mac_count is not None and mac_count <= MAX_DETAILED_MACS
            else []
        )
        outages = sw.outages_24h.get(pid) or {}
        port = dict(
            port_id=pid,
            if_index=int(P.number(r.get('ifIndex'))),
            name=name,
            short_name=short,
            member=member,
            slot=slot,
            number=num,
            medium=medium,
            mixed_medium=None,
            description=P.description(r),
            oper_status=r.get('ifOperStatus') or 'unknown',
            admin_status=r.get('ifAdminStatus') or 'unknown',
            status_changed_at=now - in_state if in_state is not None else None,
            speed_bps=speed,
            duplex={'fullDuplex': 'full', 'halfDuplex': 'half'}.get(r.get('ifDuplex') or ''),
            mtu=int(r['ifMtu']) if str(r.get('ifMtu') or '').isdigit() else None,
            vlans=V.port_vlans(members_by_port.get(pid, [])),
            trunk=r.get('ifTrunk') or None,
            **P.traffic_and_errors(r, speed),
            outages_24h=outages.get('count', 0),
            last_outage_at=outages.get('last'),
            idle_seconds=idle,
            never_up=never,
            idle_since_restart=since_restart,
            poe=sw.poe.get(str(r.get('ifIndex'))),
            mac_count=mac_count,
            devices=devices,
            neighbours=port_neighbours,
            access_points=[],  # topology.attach_access_points(), once every switch is read
            stp_state=sw.stp.get(pid),
            aggregate=None,
            optical_dbm=next((o['value'] for o in sw.optical if names_port(o['descr'], name, short)), None),
            transceiver=next(
                (
                    ' '.join(x for x in (t.get('vendor'), t.get('model')) if x)
                    for t in sw.transceivers
                    if t['port_id'] == pid
                ),
                '',
            ),
            copper_module=any(t['port_id'] == pid and P.is_copper_module(t) for t in sw.transceivers),
            mac_address=r.get('ifPhysAddress') or '',
            desk_switch=None,
            relay=None,
            watch=None,
            slow_speed_mbps=None,
        )
        if port['optical_dbm'] is not None:
            port['optical_dbm'] = float(port['optical_dbm'])
        if mac_count is not None and desk_switches.MIN_MACS <= mac_count <= desk_switches.MAX_MACS:
            macs = [(x['mac_address'], vendor_of(x['mac_address'], net.ouis)) for x in fdb_by_port.get(pid, [])]
            here = [d['mac'] for d in devices if d['present']]
            port['desk_switch'] = desk_switches.suspect(name, alias or '', macs, port_neighbours, bool(ap_here), here)
        ports.append(port)

    brand_name, family = brand(d)
    made_for = {r['port_id']: speed for r, _ in rows if (speed := P.made_for(r))}
    layout = chassis.lay_out(ports, hw, family, sw.combo_media, {t['port_id'] for t in sw.transceivers}, made_for)
    # neighbours LibreNMS knows, before those set aside: compared with the previous run
    count = sum(1 for p in ports for n in p['neighbours'] if n['protocol'] != P.DEDUCED)
    drop_unplugged_own_cables(ports, dev_id)
    for p in ports:
        p['watch'] = P.watch_reason(p, conf.watch_keywords)
        p['slow_speed_mbps'] = P.slow_speed(p, hw)
    ports.sort(key=lambda x: (x['member'], x['slot'], x['medium'] != 'rj45', x['number']))

    drawn = [p['port_id'] for p in ports]
    aggregates = A.aggregates_of(
        sw.ports, drawn, net.aggregate_of, members_by_port, sw.stp, d.get('os') or '', _bundles(ports, dev_id)
    )
    aggregate_of = {pid: a['port_id'] for a in aggregates for pid in (*a['ports'], *a['inactive_ports'])}
    for p in ports:
        p['aggregate'] = aggregate_of.get(p['port_id'])

    name = d.get('sysName') or d.get('hostname') or str(dev_id)
    location = sw.location if sw.location != PLACEHOLDER_LOCATION else ''
    hl = health.device_health(sw.cpu, sw.memory, sw.sensors, net.temperature)
    body = dict(
        device=dict(
            device_id=dev_id,
            name=name,
            hostname=d.get('hostname') or '',
            model=hw,
            brand=brand_name,
            family=family,
            os=d.get('os') or '',
            version=d.get('version') or '',
            serial=d.get('serial') or '',
            location=location,
            uptime_seconds=uptime if d.get('uptime') is not None else None,
            last_polled_at=d.get('last_polled_ts'),
            reachable=d.get('status') in (1, '1', True),
            status_reason=d.get('status_reason') or '',
            mac_table_read_at=sw.mac_table_read_at,
        ),
        members=[dict(member=m, copper_ports=n) for m, n in sorted(layout.members.items())],
        ports=ports,
        aggregates=aggregates,
        health=hl,
    )
    trunks = [
        dict(
            port_id=a['port_id'],
            port=P.short_name(a['name']),
            state='admin_down' if a['admin_status'] == 'down' else 'up' if a['oper_status'] == 'up' else 'down',
            description=a['description'],
            neighbour='',
            devices=0,
        )
        for a in aggregates
        if a['port_id'] in members_by_port
    ]
    summary_health, issues = health.health_summary(hl)
    before = net.previous_neighbours.get(dev_id)
    summary = dict(
        device_id=dev_id,
        name=name,
        hostname=body['device']['hostname'],
        path=f'devices/{dev_id}.json',
        entity=conf.entity_of(name).id,
        model=hw,
        brand=brand_name,
        family=family,
        layout_recognised=layout.recognised,
        os=body['device']['os'],
        version=body['device']['version'],
        serial=body['device']['serial'],
        location=location,
        reachable=body['device']['reachable'],
        mac_table_read_at=sw.mac_table_read_at,
        last_polled_at=body['device']['last_polled_at'],
        ports_total=len(ports),
        ports_up=sum(1 for p in ports if p['oper_status'] == 'up'),
        ports_with_errors=sum(1 for p in ports if p['errors_in_per_second'] + p['errors_out_per_second'] > 0),
        outages_24h=sum(p['outages_24h'] for p in ports),
        health=summary_health,
        health_issues=issues,
        findings=findings(ports, conf.unused_days),
        lost_neighbours=before
        if before and before >= LOST_NEIGHBOURS_MIN and not count and body['device']['reachable']
        else 0,
    )
    return (
        body,
        summary,
        dict(
            neighbour_count=count,
            membership=members_by_port,
            lldp=(lldp_text, lldp_names),
            trunks=trunks,
            judged_temperature=health.judged_temperature(sw.sensors),
        ),
    )


def findings(ports: list[dict[str, Any]], unused_days: int) -> list[dict[str, Any]]:
    """Notable ports for the home page tiles, one object per port and reason."""

    def base(kind, p):
        return dict(
            kind=kind,
            port_id=p['port_id'],
            port=p['short_name'],
            description=p['description'],
            connected_to=P.connected_to(p),
        )

    out = []
    for p in ports:
        errors = p['errors_in_per_second'] + p['errors_out_per_second']
        if errors > 0:
            out.append(
                dict(
                    base('errors', p),
                    errors_per_second=round(errors, 2),
                    in_per_second=p['errors_in_per_second'],
                    out_per_second=p['errors_out_per_second'],
                    error_ratio_percent=p['error_ratio_percent'],
                    speed_bps=p['speed_bps'],
                    duplex=p['duplex'],
                    medium=p['medium'],
                    copper_module=p['copper_module'],
                    optical_dbm=p['optical_dbm'],
                    oper_status=p['oper_status'],
                )
            )
    out += [
        dict(
            base('stale_errors', p),
            errors_per_second=p['stale_errors_per_second'],
            status_changed_at=p['status_changed_at'],
        )
        for p in ports
        if p['stale_errors_per_second'] > 0
    ][:MAX_STALE_FINDINGS]
    out += [
        dict(
            base('outages', p),
            outages_24h=p['outages_24h'],
            oper_status=p['oper_status'],
            last_outage_at=p['last_outage_at'],
            status_changed_at=p['status_changed_at'],
            watch=p['watch'],
            medium=p['medium'],
            copper_module=p['copper_module'],
        )
        for p in ports
        if p['outages_24h'] > 0
    ]
    out += [
        dict(
            base('unused', p),
            idle_days=p['idle_seconds'] // 86400,
            never_up=p['never_up'],
            medium=p['medium'],
            **({'since_restart': True} if p['idle_since_restart'] and p['idle_seconds'] < unused_days * 86400 else {}),
        )
        for p in ports
        if P.unused(p, unused_days)
    ]
    out += [
        dict(
            base('desk_switch', p),
            level=p['desk_switch']['level'],
            hint=p['desk_switch']['hint'],
            mac_count=p['mac_count'] or 0,
        )
        for p in ports
        if p['desk_switch']
    ]
    for speed, limit in ((10, MAX_SLOW10), (100, MAX_SLOW100)):
        out += [
            dict(
                base('slow', p),
                speed_mbps=speed,
                duplex=p['duplex'],
                medium=p['medium'],
                copper_module=p['copper_module'],
                device_type=p['devices'][0]['type'] if p['devices'] else None,
                vendor=p['devices'][0]['vendor'] if p['devices'] else '',
            )
            for p in ports
            if p['slow_speed_mbps'] == speed
        ][:limit]
    return out
