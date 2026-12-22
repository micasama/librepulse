"""vlans.py - VLANs of the ports (VLAN table of LibreNMS only) and the network-wide view per VLAN.

For each VLAN and switch: access ports (VLAN untagged, no tagged VLAN, no network neighbour), voice ports (VLAN tagged
on a phone's access port) and trunks (tagged, or native VLAN of a link). A port without VLAN rows has no known VLAN:
nothing is guessed from ifVlan.

micasama - GPL-3.0-or-later
"""

from __future__ import annotations

from collections import Counter
from typing import Any

from .recognition import announced_type

MAX_VLANS_PER_PORT = 30


def membership(rows: list[dict[str, Any]]) -> dict[int, list[tuple[int, bool | None]]]:
    """{port_id: [(vlan, untagged)]} from LibreNMS.port_vlans() rows (numeric VLANs only, in VLAN order).
    `untagged` is None when LibreNMS does not record it."""
    out: dict[int, list] = {}
    for r in rows:
        if str(r['vlan']).isdigit():
            u = r.get('untagged')
            out.setdefault(r['port_id'], []).append((int(r['vlan']), None if u is None else u in (1, '1', True)))
    return out


def port_vlans(members: list[tuple[int, bool | None]]) -> list[dict[str, Any]]:
    """`vlans` of a faceplate port."""
    return [dict(vlan=v, tagged=None if u is None else not u) for v, u in members[:MAX_VLANS_PER_PORT]]


def is_phone_port(port: dict[str, Any]) -> bool:
    """Access port of an IP phone (with a PC behind it, often): a phone among its devices or LLDP neighbours."""
    return any(d['type'] == 'phone' for d in port['devices']) or any(
        announced_type(f"{n['name']} {n['platform']}") == 'phone' for n in port['neighbours']
    )


def port_role(port: dict[str, Any], members: list[tuple[int, bool | None]]) -> dict[int, str]:
    """{vlan: 'access' | 'voice' | 'trunk'} of one port. An unknown tagging counts as untagged."""
    network = any(n['network'] for n in port['neighbours'])
    tagged = [v for v, u in members if u is False]
    untagged = [v for v, u in members if u is not False]
    if network:
        return {v: 'trunk' for v, _ in members}
    if not tagged:
        return {v: 'access' for v in untagged}
    if untagged and is_phone_port(port):
        return {**{v: 'voice' for v in tagged}, **{v: 'access' for v in untagged}}
    return {v: 'trunk' for v, _ in members}


def vlan_names(rows: list[dict[str, Any]]) -> dict[int, Counter]:
    """{vlan: Counter of the names devices give it} from LibreNMS.vlan_names()."""
    out: dict[int, Counter] = {}
    for r in rows:
        if str(r['vlan']).isdigit() and r['name']:
            out.setdefault(int(r['vlan']), Counter())[r['name'].strip()[:40]] += 1
    return out


def vlan_view(switches: list[dict[str, Any]], names: dict[int, Counter], entity_of) -> tuple[list, list]:
    """(vlans, switches) of the vlans document.

    switches: [{device_id, name, ports (faceplate ports), membership ({port_id: [(vlan, untagged)]}), aggregates (ports
    of the document, optional)}] in display order; entity_of(name) -> entity id."""
    per_vlan: dict[int, dict[int, dict[str, list]]] = {}
    out_switches = []
    for sw in switches:
        ports = []
        for p in sw['ports']:
            members = sw['membership'].get(p['port_id'], [])
            if not members:
                continue
            roles = port_role(p, members)
            network = next((n['name'] for n in p['neighbours'] if n['network']), '')
            link = any(r == 'trunk' for r in roles.values())
            state = 'admin_down' if p['admin_status'] == 'down' else 'up' if p['oper_status'] == 'up' else 'down'
            ports.append(
                dict(
                    port_id=p['port_id'],
                    port=p['short_name'],
                    state=state,
                    description=p['description'],
                    neighbour=network,
                    devices=len(p['devices']) or (0 if link else (p['mac_count'] or 0)),
                )
            )
            for vlan, role in roles.items():
                entry = per_vlan.setdefault(vlan, {}).setdefault(
                    sw['device_id'], dict(access_ports=[], voice_ports=[], trunk_ports=[])
                )
                entry[role + '_ports'].append(p['port_id'])
        # a VLAN only carried by an aggregate, whose member ports LibreNMS does not tie to it: the aggregate is the trunk
        for p in sw.get('aggregates', []):
            alone = [v for v, _ in sw['membership'].get(p['port_id'], []) if sw['device_id'] not in per_vlan.get(v, {})]
            if alone:
                ports.append(p)
            for vlan in alone:
                per_vlan.setdefault(vlan, {})[sw['device_id']] = dict(
                    access_ports=[], voice_ports=[], trunk_ports=[p['port_id']]
                )
        out_switches.append(dict(device_id=sw['device_id'], name=sw['name'], entity=entity_of(sw['name']), ports=ports))
    order = {sw['device_id']: i for i, sw in enumerate(switches)}
    vlans = []
    for vlan in sorted(per_vlan):
        c = names.get(vlan)
        vlans.append(
            dict(
                vlan=vlan,
                name=c.most_common(1)[0][0] if c else '',
                other_names=[n for n, _ in c.most_common(4)][1:] if c else [],
                switches=[dict(device_id=d, **e) for d, e in sorted(per_vlan[vlan].items(), key=lambda x: order[x[0]])],
            )
        )
    return vlans, out_switches
