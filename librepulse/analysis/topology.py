"""topology.py - the map: switches (and other LibreNMS devices seen as neighbours) and the links between them (LLDP/CDP,
and those cabling.py deduces), each physical link once; the traffic history; the access points and where they hang from.

micasama - GPL-3.0-or-later
"""

from __future__ import annotations

import dataclasses
import re
from collections.abc import Callable
from typing import Any

from . import ports as P
from .aggregates import summary as aggregate_summary
from .cabling import Cabling
from .endpoints import MAX_DETAILED_MACS
from .networks import ipv4
from .recognition import bare_mac, colon_mac

TRAFFIC_DAYS = 7
DETAIL_HOURS = 24  # traffic by switch and by port: kept 24 h only (the history stays small)
TRAFFIC_STEP = 300
AP_MEMORY_DAYS = 90
DEDUCED = P.DEDUCED
MAC_TEXT = re.compile(r'^([0-9a-f]{2}[:-]){5}[0-9a-f]{2}$', re.I)


def node_id(device_id: int, external: bool = False) -> str:
    return f'{"external" if external else "device"}:{device_id}'


@dataclasses.dataclass
class Wiring:
    """Links deduced without LLDP/CDP, with what is needed to show them on the faceplates and on the map."""

    cabling: Cabling = dataclasses.field(default_factory=Cabling)
    ports: dict[int, dict[str, Any]] = dataclasses.field(default_factory=dict)  # {port_id: LibreNMS port row}
    names: dict[int, str] = dataclasses.field(default_factory=dict)  # {device_id: sysName}
    aggregate_of: dict[int, int] = dataclasses.field(default_factory=dict)  # {member port_id: aggregate port_id}

    def port_name(self, port_id: int | None) -> str:
        return (self.ports.get(port_id) or {}).get('ifName') or ''

    def neighbours(self) -> dict[int, list[dict[str, Any]]]:
        """{port_id: neighbours deduced there}, seen from both ends; an aggregate gives them to its members."""
        members: dict[int, list[int]] = {}
        for port_id, whole in self.aggregate_of.items():
            members.setdefault(whole, []).append(port_id)
        out: dict[int, list[dict[str, Any]]] = {}
        for x in self.cabling.links:
            for port_id, other, other_port in (
                (x.port_id, x.remote_id, x.remote_port_id),
                (x.remote_port_id, x.device_id, x.port_id),
            ):
                for p in members.get(port_id, [port_id]) if port_id else []:
                    out.setdefault(p, []).append(
                        dict(
                            name=self.names.get(other) or '?',
                            port=self.port_name(other_port),
                            protocol=DEDUCED,
                            device_id=other,
                            platform='',
                            network=True,
                            access_point=False,
                        )
                    )
        return out


def _port_figures(row: dict[str, Any]) -> dict[str, Any]:
    """Speed, state and load of a link from the LibreNMS row of one of its ports (an aggregate has no faceplate port)."""
    speed = P.number(row.get('ifSpeed')) or None
    figures = P.traffic_and_errors(row, speed)
    return dict(
        speed_bps=speed or 0,
        oper_status=row.get('ifOperStatus') or 'unknown',
        utilisation_percent=figures['utilisation_percent'],
        has_errors=figures['errors_in_per_second'] + figures['errors_out_per_second'] > 0,
        outages_24h=0,
    )


def _external_node(node: str, neighbour: dict[str, Any]) -> dict[str, Any]:
    """Device LibreNMS knows, seen as a neighbour, that is not one of the followed switches."""
    return dict(
        id=node,
        device_id=neighbour['device_id'],
        name=neighbour['name'],
        entity='',
        model=neighbour['platform'][:60],
        reachable=True,
        health_critical=False,
        external=True,
        access_points=None,
        lost_neighbours=0,
    )


def link_map(switches: list[dict[str, Any]], wiring: Wiring) -> dict[str, Any]:
    """Body of the links document. switches: [{summary (switches document entry), ports and
    aggregates (faceplate)}]."""
    followed = {sw['summary']['device_id'] for sw in switches}
    by_name = {sw['summary']['device_id']: {p['name']: p for p in sw['ports']} for sw in switches}
    nodes: dict[str, dict[str, Any]] = {}
    for sw in switches:
        s = sw['summary']
        nodes[node_id(s['device_id'])] = dict(
            id=node_id(s['device_id']),
            device_id=s['device_id'],
            name=s['name'],
            entity=s['entity'],
            model=s['model'],
            reachable=s['reachable'],
            health_critical=s['health']['state'] == 'critical',
            external=False,
            access_points=s['access_points'],
            lost_neighbours=s['lost_neighbours'],
        )
    aggregate_at: dict[int, dict[str, Any]] = {}  # {port_id of an aggregate or of one of its ports: its summary}
    for sw in switches:
        up = {p['port_id'] for p in sw['ports'] if p['oper_status'] == 'up'}
        for g in sw['aggregates']:
            aggregate_at.update(
                dict.fromkeys([g['port_id'], *g['ports'], *g['inactive_ports']], aggregate_summary(g, up))
            )

    def socket(node: str, port: str, port_id: int | None) -> dict[str, Any]:
        return dict(node=node, port=port, port_id=port_id, aggregate=aggregate_at.get(port_id))

    links, seen = [], set()
    for sw in switches:
        dev = sw['summary']['device_id']
        a = node_id(dev)
        for p in sw['ports']:
            for n in p['neighbours']:
                other = n['device_id']
                if not (n['network'] or n['access_point']) or not other or other == dev or n['protocol'] == DEDUCED:
                    continue  # end device, neighbour unknown to LibreNMS (not on the map), or added below
                b = node_id(other, external=other not in followed)
                if other not in followed:
                    nodes.setdefault(b, _external_node(b, n))
                key = frozenset({(a, p['name']), (b, n['port'] or '?')})
                if key in seen:
                    continue
                seen.add(key)
                far = by_name.get(other, {}).get(n['port'], {})
                links.append(
                    dict(
                        a=socket(a, p['short_name'], p['port_id']),
                        b=socket(b, far.get('short_name', n['port'] or ''), far.get('port_id')),
                        speed_bps=p['speed_bps'] or 0,
                        oper_status=p['oper_status'],
                        utilisation_percent=p['utilisation_percent'],
                        has_errors=p['errors_in_per_second'] + p['errors_out_per_second'] > 0,
                        outages_24h=p['outages_24h'],
                        deduced=False,
                        sources=[n['protocol'].lower(), *wiring.cabling.confirmed.get(frozenset((dev, other)), ())],
                    )
                )

    def end(device_id: int, port_id: int | None) -> dict[str, Any]:
        return socket(node_id(device_id), P.short_name(wiring.port_name(port_id)), port_id)

    for x in wiring.cabling.links:
        if {x.device_id, x.remote_id} <= followed:
            links.append(
                dict(
                    a=end(x.device_id, x.port_id),
                    b=end(x.remote_id, x.remote_port_id),
                    **_port_figures(wiring.ports.get(x.port_id) or {}),
                    deduced=True,
                    sources=list(x.sources),
                )
            )
    doubts = [
        dict(a=end(x.device_id, x.port_id), b=dict(node=node_id(x.remote_id)), reason=x.reason)
        for x in wiring.cabling.doubts
        if {x.device_id, x.remote_id} <= followed
    ]
    return dict(nodes=list(nodes.values()), links=links, doubts=doubts)


def places(
    switches: list[dict[str, Any]],
) -> tuple[dict[str, dict], dict[str, dict], dict[tuple[int, int], str | None]]:
    """Where devices hang from, for access_points(): (lldp_places, seen_places, port_poe)."""
    lldp, seen, port_poe = {}, {}, {}
    for sw in switches:
        s = sw['summary']
        for p in sw['ports']:
            place = dict(device_id=s['device_id'], switch=s['name'], port_id=p['port_id'], port=p['short_name'])
            port_poe[(s['device_id'], p['port_id'])] = p['poe']
            announcing = [n for n in p['neighbours'] if MAC_TEXT.match(n['port'])]
            for n in announcing:
                lldp[bare_mac(n['port'])] = dict(
                    place, name='' if n['name'] == '?' else n['name'], others=len(announcing)
                )
            for d in p['devices']:
                seen[bare_mac(d['mac'])] = place
                if d['ip']:
                    seen[d['ip']] = place
    return lldp, seen, port_poe


def traffic_totals(switches: list[dict[str, Any]], entity_of: Callable[[str], str]) -> dict[str, list[float]]:
    """{entity: [access in, access out, all in, all out]} in bit/s, ports that are up. Access ports only leave out the
    links between devices, so that traffic crossing several switches is not counted several times."""
    totals: dict[str, list[float]] = {}
    for sw in switches:
        t = totals.setdefault(entity_of(sw['summary']['name']), [0.0, 0.0, 0.0, 0.0])
        for p in sw['ports']:
            if p['oper_status'] != 'up':
                continue
            t[2] += p['traffic_in_bps']
            t[3] += p['traffic_out_bps']
            if (p['watch'] or {}).get('reason') != 'uplink' and (p['mac_count'] or 0) <= MAX_DETAILED_MACS:
                t[0] += p['traffic_in_bps']
                t[1] += p['traffic_out_bps']
    return totals


def traffic_details(
    switches: list[dict[str, Any]], watched: set[tuple[int, int]]
) -> tuple[dict[str, list[int]], dict[str, list[int]]]:
    """({device id: [in, out]}, {"device|port": [in, out]}) in bit/s: every switch (ports that are up), and the ports
    of the links between network devices and the ports chosen by the users."""
    devices: dict[str, list[int]] = {}
    ports: dict[str, list[int]] = {}
    for sw in switches:
        dev = sw['summary']['device_id']
        total = [0.0, 0.0]
        for p in sw['ports']:
            if p['oper_status'] != 'up':
                continue
            total[0] += p['traffic_in_bps']
            total[1] += p['traffic_out_bps']
            if (p['watch'] or {}).get('reason') == 'uplink' or (dev, p['port_id']) in watched:
                ports[f'{dev}|{p["port_id"]}'] = [round(p['traffic_in_bps']), round(p['traffic_out_bps'])]
        devices[str(dev)] = [round(total[0]), round(total[1])]
    return devices, ports


def traffic_history(
    previous: list[dict[str, Any]],
    totals: dict[str, list[float]],
    now: int,
    details: tuple[dict[str, list[int]], dict[str, list[int]]] | None = None,
) -> list[dict[str, Any]]:
    """Adds this run's point to the history (one point per run, TRAFFIC_DAYS days kept; the traffic by switch and by
    port, DETAIL_HOURS hours). A run just after another (less than 2 minutes) replaces the last point."""
    points = [p for p in previous if isinstance(p, dict) and isinstance(p.get('t'), int)]
    if points and now - points[-1]['t'] < 120:
        points.pop()
    total = [round(sum(v[i] for v in totals.values())) for i in range(4)]
    point = dict(
        t=now,
        all_in_bps=total[2],
        all_out_bps=total[3],
        access_in_bps=total[0],
        access_out_bps=total[1],
        by_entity={
            e: dict(
                access_in_bps=round(v[0]),
                access_out_bps=round(v[1]),
                all_in_bps=round(v[2]),
                all_out_bps=round(v[3]),
            )
            for e, v in totals.items()
        },
    )
    if details is not None:
        point['by_device'], point['by_port'] = details
    points.append(point)
    kept = []
    for p in points:
        if p['t'] <= now - TRAFFIC_DAYS * 86400:
            continue
        if p['t'] <= now - DETAIL_HOURS * 3600 and ('by_device' in p or 'by_port' in p):
            p = {k: v for k, v in p.items() if k not in ('by_device', 'by_port')}
        kept.append(p)
    return kept


def access_points(
    rows: list[dict[str, Any]],
    *,
    down_since: dict[int, int],
    outages: dict[int, int],
    addresses: dict[int, str],
    ip_to_mac: dict[str, str],
    lldp_places: dict[str, dict],
    seen_places: dict[str, dict],
    memory: dict[str, dict],
    port_poe: dict[tuple[int, int], str | None],
    dns_name: Callable[[str], str],
    manual: dict[str, dict],
    now: int,
) -> tuple[list, dict, dict]:
    """(items, new memory, summary) for the access points LibreNMS pings.

    rows: LibreNMS.ping_access_points(); addresses: LibreNMS.management_addresses(); ip_to_mac: ARP memory;
    lldp_places: {bare MAC: place} of end devices announcing their MAC in LLDP (place: device_id, switch, port_id, port,
    name, others); seen_places: {bare MAC or IP: place} from the MAC tables of this run; memory: {ip: place + last_seen}
    of earlier runs (an access point switched off quickly vanishes from the MAC tables); port_poe: {(device_id, port_id):
    PoE state}."""
    memory = dict(memory)
    items = []
    for r in rows:
        followed_as = r['hostname'] or ''
        host = addresses.get(r['device_id']) or followed_as
        name = next(
            (x for x in (r.get('display'), r.get('sysName')) if x and '{{' not in x and x not in (host, followed_as)),
            '',
        )
        if not name and not ipv4(followed_as):
            name = followed_as  # added to LibreNMS by its DNS name
        mac = ip_to_mac.get(host, '')
        lldp = lldp_places.get(mac) if mac else None
        place = lldp or (seen_places.get(mac) if mac else None) or seen_places.get(host)
        if place:
            memory[host] = dict(
                device_id=place['device_id'],
                switch=place['switch'],
                port_id=place['port_id'],
                port=place['port'],
                last_seen=now,
            )
        name = name or (dns_name(host) if ipv4(host) else '')
        if lldp and lldp.get('name') and not MAC_TEXT.match(lldp['name']) and not name:
            name = lldp['name']  # then the name the access point announces in LLDP
        name = (manual.get(mac) or {}).get('name') or name
        reachable = r['status'] in (1, '1', True)
        known = memory.get(host)
        location = None
        if known:
            location = dict(
                switch=dict(device_id=known['device_id'], name=known['switch']),
                port_id=known['port_id'],
                port=known['port'],
                source='lldp' if lldp else 'mac_table' if place else 'memory',
                last_seen=known['last_seen'],
                other_lldp_devices=lldp['others'] if lldp and lldp['others'] > 1 else 0,
            )
        items.append(
            dict(
                device_id=r['device_id'],
                name=(name or host)[:80],
                ip=host,
                mac=colon_mac(mac) or None,
                reachable=reachable,
                status_reason=(r.get('status_reason') or '')[:40],
                down_since=None if reachable else down_since.get(r['device_id']),
                outages_24h=outages.get(r['device_id'], 0),
                location=location,
                poe=port_poe.get((known['device_id'], known['port_id'])) if known else None,
            )
        )
    items.sort(key=lambda a: (a['reachable'], a['name'].lower()))
    kept = {ip: e for ip, e in memory.items() if e['last_seen'] > now - AP_MEMORY_DAYS * 86400}
    summary = dict(
        total=len(items),
        offline=sum(1 for a in items if not a['reachable']),
        unlocated=sum(1 for a in items if not a['location']),
    )
    return items, kept, summary


def attach_access_points(switches: list[dict[str, Any]], items: list[dict[str, Any]]) -> None:
    """Tells each port which access points are plugged into it, and each switch how many (None without any): those
    LibreNMS pings, where access_points() located them, and those only known by LLDP/CDP (reachable: None)."""
    located: dict[tuple[int, int], list] = {}
    for a in items:
        if a['location']:
            place = (a['location']['switch']['device_id'], a['location']['port_id'])
            located.setdefault(place, []).append(dict(name=a['name'], ip=a['ip'], reachable=a['reachable']))
    ids, macs = {a['device_id'] for a in items}, {bare_mac(a['mac']) for a in items if a['mac']}
    for sw in switches:
        s = sw['summary']
        for p in sw['ports']:
            announced = [
                dict(name=n['name'] if n['name'] != '?' else n['port'], ip=None, reachable=None)
                for n in p['neighbours']
                if n['access_point'] and n['device_id'] not in ids and bare_mac(n['port']) not in macs
            ]
            p['access_points'] = located.get((s['device_id'], p['port_id']), []) + announced
        plugged = [a for p in sw['ports'] for a in p['access_points']]
        offline = sum(1 for a in plugged if a['reachable'] is False)
        s['access_points'] = dict(total=len(plugged), offline=offline) if plugged else None
