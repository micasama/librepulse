"""aggregates.py - aggregates of a switch (LACP, Bridge-Aggregation, Trk, Port-channel) and the ports they are made of.

LibreNMS gives the members in ports_stack. When it has nothing there for a switch, they are deduced, strictly: same
description or same VLANs as the aggregate, and the speeds of the active ones must add up to the speed of the
aggregate. A deduction is always marked as such, and an aggregate whose members are unknown says so.

HPE Comware only reports the active members: a cable that is down or disabled is no longer in ports_stack. The ports
that are down and carry the description (and VLANs) of the aggregate are kept apart in `inactive_ports`: probable, never
counted as members.

micasama - GPL-3.0-or-later
"""

from __future__ import annotations

import re
from collections import Counter
from collections.abc import Iterable
from typing import Any

from . import ports as P

LAST_NUMBER = re.compile(r'(\d+)$')
ACTIVE_MEMBERS_ONLY = ('comware',)  # `os` of LibreNMS


def _labels(names: dict[int, str]) -> dict[int, str]:
    """{port_id: what is written on the ports}: the number of the aggregate, with the first letter of its name when two
    aggregates of the switch have the same number (Bridge-Aggregation1 and Route-Aggregation1)."""
    numbers = {pid: m.group(1) if (m := LAST_NUMBER.search(name)) else name[:3] for pid, name in names.items()}
    count = Counter(numbers.values())
    return {pid: n if count[n] == 1 else names[pid][:1].upper() + n for pid, n in numbers.items()}


def _text(value: str) -> str:
    return re.sub(r'\W', '', value.lower())


def _same_label(aggregate: dict, ports: list, vlans: dict[int, frozenset]) -> list:
    """The ports with the description of the aggregate; not those whose VLANs say otherwise."""
    label, own = _text(P.description(aggregate)), vlans[aggregate['port_id']]
    return [
        r
        for r in ports
        if label and _text(P.description(r)) == label and (not own or vlans[r['port_id']] in (own, frozenset()))
    ]


def _active(rows: list) -> list[int]:
    return [r['port_id'] for r in rows if r.get('ifOperStatus') == 'up']


def _alone(found: dict[int, list[int]]) -> dict[int, list[int]]:
    """Without the aggregates that claim the same port."""
    claims = Counter(pid for ports in found.values() for pid in ports)
    return {a: ports for a, ports in found.items() if ports and all(claims[pid] == 1 for pid in ports)}


def _deduced(aggregates: list, ports: list, vlans: dict[int, frozenset]) -> dict[int, list[int]]:
    """{aggregate port_id: active member port_ids} for the aggregates whose members leave no doubt."""
    found = {}
    shared = Counter(vlans[a['port_id']] for a in aggregates)
    speeds = {r['port_id']: P.number(r.get('ifSpeed')) for r in ports}
    for a in aggregates:
        speed, own = P.number(a.get('ifSpeed')), vlans[a['port_id']]
        if a.get('ifOperStatus') != 'up' or not speed:
            continue
        # one VLAN is what every PC of a room has: only the VLANs of a trunk tell its cables from the other ports
        same_vlans = [r for r in ports if vlans[r['port_id']] == own] if len(own) > 1 and shared[own] == 1 else []
        for candidates in (_active(_same_label(a, ports, vlans)), _active(same_vlans)):
            if candidates and sum(speeds[pid] for pid in candidates) == speed:
                found[a['port_id']] = candidates
                break
    return _alone(found)


def _probable(aggregates: list, ports: list, vlans: dict[int, frozenset], taken: set[int]) -> dict[int, list[int]]:
    """{aggregate port_id: ports that are down and look like its other cables}."""
    down = [r for r in ports if r.get('ifOperStatus') != 'up' and r['port_id'] not in taken]
    return _alone({a['port_id']: [r['port_id'] for r in _same_label(a, down, vlans)] for a in aggregates})


def aggregates_of(
    rows: list[dict[str, Any]],
    faceplate: Iterable[int],
    member_of: dict[int, int],
    vlans: dict[int, list],
    stp: dict[int, str],
    os: str = '',
) -> list[dict[str, Any]]:
    """`aggregates` of a faceplate document. rows: LibreNMS.ports(); faceplate: port_id of the drawn ports, in their
    order; member_of: LibreNMS.aggregate_members(); vlans: vlans.membership(); os: `os` of the switch in LibreNMS."""
    aggregates = [r for r in rows if P.is_aggregate(r.get('ifType'), r.get('ifName'))]
    if not aggregates:
        return []
    by_id = {r['port_id']: r for r in rows}
    ports = [by_id[pid] for pid in faceplate]
    vlan_sets = {pid: frozenset(v for v, _ in vlans.get(pid, ())) for pid in by_id}
    # one member known on the switch: LibreNMS reads them there
    read = any(pid in by_id for pid in member_of)
    active_only = os in ACTIVE_MEMBERS_ONLY
    members: dict[int, list[int]] = {}
    if read:
        for r in ports:
            if r['port_id'] in member_of:
                members.setdefault(member_of[r['port_id']], []).append(r['port_id'])
    else:
        members = _deduced(aggregates, ports, vlan_sets)
    probable = {}
    if active_only or not read:
        probable = _probable(aggregates, ports, vlan_sets, {pid for found in members.values() for pid in found})
    labels = _labels({r['port_id']: P.short_name(r['ifName'] or '') for r in aggregates})

    def source(pid):
        if read and (pid in members or not active_only):
            return 'librenms'
        return 'deduced' if pid in members else 'unknown'

    return [
        dict(
            port_id=pid,
            label=labels[pid],
            name=r['ifName'] or '',
            description=P.description(r),
            speed_bps=P.number(r.get('ifSpeed')) or None,
            oper_status=r.get('ifOperStatus') or 'unknown',
            admin_status=r.get('ifAdminStatus') or 'unknown',
            stp_state=stp.get(pid),
            source=source(pid),
            ports=members.get(pid, []),
            inactive_ports=probable.get(pid, []),
        )
        for r in aggregates
        for pid in (r['port_id'],)
    ]


def summary(aggregate: dict[str, Any], ports_up: set[int]) -> dict[str, Any]:
    """`aggregate` of the end of a link (map)."""
    return dict(
        port_id=aggregate['port_id'],
        name=aggregate['name'],
        ports=len(aggregate['ports']) + len(aggregate['inactive_ports']),
        ports_up=sum(1 for pid in aggregate['ports'] if pid in ports_up),
    )
