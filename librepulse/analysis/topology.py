"""topology.py - the map: switches (and other LibreNMS devices seen as neighbours) and the LLDP/CDP links between
them, each physical link once; the traffic history; the access points and where they hang from.

micasama - GPL-3.0-or-later
"""

from __future__ import annotations

import re
from collections.abc import Callable
from typing import Any

from .endpoints import MAX_DETAILED_MACS
from .networks import ipv4
from .recognition import colon_mac

TRAFFIC_DAYS = 7
DETAIL_HOURS = 24  # traffic by switch and by port: kept 24 h only (the history stays small)
TRAFFIC_STEP = 300
AP_MEMORY_DAYS = 90
MAC_TEXT = re.compile(r'^([0-9a-f]{2}[:-]){5}[0-9a-f]{2}$', re.I)


def node_id(device_id: int, external: bool = False) -> str:
    return f'{"external" if external else "device"}:{device_id}'


def link_map(switches: list[dict[str, Any]], ap_counts: dict[int, list[int]]) -> tuple[list, list]:
    """(nodes, links) of the links document. switches: [{summary (switches document entry), ports (faceplate)}]."""
    followed = {sw['summary']['device_id'] for sw in switches}
    short = {sw['summary']['device_id']: {p['name']: p['short_name'] for p in sw['ports']} for sw in switches}
    port_ids = {sw['summary']['device_id']: {p['name']: p['port_id'] for p in sw['ports']} for sw in switches}
    nodes: dict[str, dict[str, Any]] = {}
    for sw in switches:
        s = sw['summary']
        ap = ap_counts.get(s['device_id'])
        nodes[node_id(s['device_id'])] = dict(
            id=node_id(s['device_id']),
            device_id=s['device_id'],
            name=s['name'],
            entity=s['entity'],
            model=s['model'],
            reachable=s['reachable'],
            health_critical=s['health']['state'] == 'critical',
            external=False,
            access_points=dict(total=ap[0], offline=ap[1]) if ap else None,
            lost_neighbours=s['lost_neighbours'],
        )
    links, seen = [], set()
    for sw in switches:
        a = node_id(sw['summary']['device_id'])
        for p in sw['ports']:
            for n in p['neighbours']:
                if not n['network'] or not n['device_id']:
                    continue  # end device, or neighbour unknown to LibreNMS: not on the map
                b_dev = n['device_id']
                b = node_id(b_dev, external=b_dev not in followed)
                if b_dev not in followed:
                    nodes.setdefault(
                        b,
                        dict(
                            id=b,
                            device_id=b_dev,
                            name=n['name'],
                            entity='',
                            model=n['platform'][:60],
                            reachable=True,
                            health_critical=False,
                            external=True,
                            access_points=None,
                            lost_neighbours=0,
                        ),
                    )
                if b == a:
                    continue
                key = frozenset({(a, p['name']), (b, n['port'] or '?')})
                if key in seen:
                    continue
                seen.add(key)
                links.append(
                    dict(
                        a=dict(node=a, port=p['short_name'], port_id=p['port_id']),
                        b=dict(
                            node=b,
                            port=short.get(b_dev, {}).get(n['port'], n['port'] or ''),
                            port_id=port_ids.get(b_dev, {}).get(n['port']),
                        ),
                        speed_bps=p['speed_bps'] or 0,
                        oper_status=p['oper_status'],
                        utilisation_percent=p['utilisation_percent'],
                        has_errors=p['errors_in_per_second'] + p['errors_out_per_second'] > 0,
                        outages_24h=p['outages_24h'],
                    )
                )
    return list(nodes.values()), links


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
    of the links between devices (LLDP/CDP neighbour that is a device, or uplink) and the ports chosen by the users."""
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
            link = (p['watch'] or {}).get('reason') == 'uplink' or any(
                n.get('device_id') for n in p['neighbours'] or []
            )
            if link or (dev, p['port_id']) in watched:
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
    ip_to_mac: dict[str, str],
    lldp_places: dict[str, dict],
    seen_places: dict[str, dict],
    memory: dict[str, dict],
    port_poe: dict[tuple[int, int], str | None],
    dns_name: Callable[[str], str],
    manual: dict[str, dict],
    now: int,
) -> tuple[list, dict, dict, dict]:
    """(items, new memory, {switch device_id: [access points, offline]}, summary) for the access points LibreNMS pings.

    rows: LibreNMS.ping_access_points(); ip_to_mac: ARP memory; lldp_places: {bare MAC: place} of end devices announcing
    their MAC in LLDP (place: device_id, switch, port_id, port, name, others); seen_places: {bare MAC or IP: place}
    from the MAC tables of this run; memory: {ip: place + last_seen} of earlier runs (an access point switched off
    quickly vanishes from the MAC tables); port_poe: {(device_id, port_id): PoE state}."""
    memory = dict(memory)
    items, per_switch = [], {}
    for r in rows:
        host = r['hostname'] or ''
        name = next((x for x in (r.get('display'), r.get('sysName')) if x and '{{' not in x and x != host), '')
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
        if lldp and lldp.get('name') and not MAC_TEXT.match(lldp['name']) and not name:
            name = lldp['name']  # then the name the access point announces in LLDP
        name = name or (dns_name(host) if ipv4(host) else '')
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
            counts = per_switch.setdefault(known['device_id'], [0, 0])
            counts[0] += 1
            counts[1] += 0 if reachable else 1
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
    return items, kept, per_switch, summary
