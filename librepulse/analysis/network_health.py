"""network_health.py - report on the health of the network: what to fix, what to improve, what LibreNMS does not read.

One check per question, each with its answer: `ok`, `found` (with the places) or `unknown` when the data to answer is
missing: what is not read is never said to be fine. A check says what is seen; why it matters and how to improve it are
texts of the interface (health.<code>), and nothing is ever done on a switch.

Groups of what is found:
  fix      disturbs the network now
  improve  works, but fragile or slower than it should be
  missing  LibreNMS does not read it: a page stays empty, or a fault would not be seen

Pure functions: no database, no clock, no file.

micasama - GPL-3.0-or-later
"""

from __future__ import annotations

import dataclasses
from collections import Counter
from typing import Any

from . import ports as P
from . import thresholds as TH
from .cabling import bridge_address
from .relays import echoes

DAY = 86400
TOPOLOGY_DAYS = 14  # days shown; the last RECENT_DAYS whole ones decide
RECENT_DAYS = 2
TOPOLOGY_MANY, TOPOLOGY_SOME = 100, 20  # changes a day seen by one switch: to fix, to improve
NIGHT_SHARE = 0.15  # a quarter of the day is before 6 a.m.: from this share on, the nights are not quieter
STUCK_MBPS = 10
SPEED_DAYS = 30
SPEED_MIN_DAYS = 7  # a shorter event log cannot say that a port never changes speed
OUTAGES_PER_DAY = 10
MAC_TABLE_SECONDS = 2 * DAY
SYSLOG_SECONDS = 7 * DAY
ERRORS_GAP = DAY  # errors that stop and start again within a day are the same fault
DEFAULT_PRIORITY = 32768
PRIORITY_STEP = 4096  # the rest of the number is the VLAN (one spanning tree per VLAN)
MAX_PLACES = 500
MAX_DETAIL = 120

# discovery module of LibreNMS -> its check; none is reported when its data is there all the same (a module can be on
# for one system only)
MODULES = {
    'discovery-protocols': 'module_discovery_protocols',
    'fdb-table': 'module_fdb_table',
    'arp-table': 'module_arp_table',
    'vlans': 'module_vlans',
    'stp': 'module_stp',
    'sensors': 'module_sensors',
    'printer-supplies': 'module_printer_supplies',
}


@dataclasses.dataclass
class Evidence:
    """What LibreNMS says beside the faceplates. None: not known."""

    topology: dict[int, dict[int, tuple[int, int]]]  # {device_id: {days ago: (changes, those before 6 a.m.)}}
    bridges: list[dict[str, Any]]  # rows of the spanning tree: device_id, bridgeAddress, designatedRoot, priority
    speed_changed: dict[int, int]  # {port_id: last change of its speed in the event log}
    events_since: int | None  # oldest line of the event log
    settings: dict[str, bool]  # settings of LibreNMS (sources/librenms_config.py)
    has_data: dict[str, bool]  # {discovery module: LibreNMS has data of it}
    mac_tables: dict[int, int] | None  # {device_id: last reading of its MAC table}
    syslog_at: int | None  # last message received, 0 for none
    polling: dict[str, int | None]  # LibreNMS.polling_summary()
    down_since: dict[int, int]  # {device_id: when it stopped answering}
    ping_only: list[dict[str, Any]]  # network devices followed by ping: device_id, name
    vendors: bool  # LibreNMS knows the manufacturers of the MAC addresses
    printers: int  # printers seen on the network
    slow_days: int = SPEED_DAYS  # a port at 10 Mb/s for that long is reported


def place(sw: dict[str, Any] | None, p: dict[str, Any] | None = None, /, **more: Any) -> dict[str, Any]:
    summary = sw['summary'] if sw else {}
    out = dict(
        device_id=summary.get('device_id'),
        switch=summary.get('name', ''),
        port_id=p['port_id'] if p else None,
        port=p['short_name'] if p else '',
        description=p['description'] if p else '',
        detail='',
        since=None,
        value=None,
    )
    out.update(more)
    return dict(out, detail=' '.join(out['detail'].split())[:MAX_DETAIL])


def _check(code: str, area: str, places: list | None, group: str, values: dict[str, Any] | None = None) -> dict:
    """places None: the question cannot be answered."""
    state = 'unknown' if places is None else 'found' if places else 'ok'
    return dict(
        code=code,
        area=area,
        state=state,
        group=group if places else None,
        values=(values or {}) if places else {},
        places_total=len(places or []),
        places=(places or [])[:MAX_PLACES],
    )


def _up(sw: dict[str, Any]) -> bool:
    return sw['summary']['reachable']


def _daily(days: dict[int, tuple[int, int]]) -> float:
    return sum(days.get(n, (0, 0))[0] for n in range(1, RECENT_DAYS + 1)) / RECENT_DAYS


def root_of(bridges: list[dict[str, Any]]) -> tuple[int | None, int | None, int]:
    """(device_id of the switch at the root of most switches, its priority, switches under it). None: not followed."""
    roots = Counter(bridge_address(r['designatedRoot']) for r in bridges if bridge_address(r['designatedRoot']))
    if not roots:
        return None, None, 0
    root, _ = max(roots.items(), key=lambda x: (x[1], x[0]))
    under = len({r['device_id'] for r in bridges if bridge_address(r['designatedRoot']) == root})
    own = next((r for r in bridges if bridge_address(r['bridgeAddress']) == root), None)
    return (own['device_id'], own['priority'], under) if own else (None, None, under)


def _topology(switches: list, by_id: dict[int, Any], ev: Evidence) -> tuple[dict, dict | None]:
    """The check and the days drawn for the switch to begin with: the root when it sees the changes, else the one that
    sees the most. LibreNMS does not say which switch a change comes from."""
    if not ev.bridges and not ev.topology:
        return _check('stp_changes', 'stp', None, 'fix'), None
    rates = {dev: _daily(days) for dev, days in ev.topology.items() if dev in by_id}
    moving = {dev: rate for dev, rate in rates.items() if rate >= TOPOLOGY_SOME}
    if not moving:
        return _check('stp_changes', 'stp', [], 'fix'), None
    root = root_of(ev.bridges)[0]
    first = root if root in moving else max(moving, key=lambda dev: (moving[dev], -dev))
    days = ev.topology[first]
    whole = [days.get(n, (0, 0)) for n in range(1, TOPOLOGY_DAYS + 1)]
    changes, night = sum(n for n, _ in whole), sum(n for _, n in whole)
    values = dict(
        per_day=round(moving[first]),
        switches=len(moving),
        root=first == root,
        at_night=changes > 0 and night / changes >= NIGHT_SHARE,
    )
    group = 'fix' if moving[first] >= TOPOLOGY_MANY else 'improve'
    history = dict(
        device_id=first,
        switch=by_id[first]['summary']['name'],
        days=[days.get(n, (0, 0))[0] for n in range(TOPOLOGY_DAYS, 0, -1)],
        seen=[dict(device_id=dev, per_day=round(rate)) for dev, rate in sorted(moving.items())],
    )
    return _check('stp_changes', 'stp', [place(by_id[first], value=round(moving[first]))], group, values), history


def _loops(by_id: dict[int, Any], loops: dict[str, Any]) -> dict:
    found = [
        place(
            by_id[x['device_id']],
            **{k: x[k] for k in ('port_id', 'port', 'description', 'since')},
            detail=x['own_cable'],
        )
        for x in loops['loops']
        if x['state'] == 'active' and x['device_id'] in by_id and (x['level'] != 'held' or x['reason'] == 'own_cable')
    ]
    # the broadcast of the ports is not counted: a loop could go on unseen
    return _check('loop', 'links', found or ([] if loops['ports_counted'] else None), 'fix')


def _errors(switches: list, memory: dict[str, list[int]], now: int) -> tuple[dict, dict[str, list[int]]]:
    found, kept = [], {k: v for k, v in memory.items() if now - v[1] < ERRORS_GAP}
    for sw in switches:
        by_port = {p['port_id']: p for p in sw['ports']}
        for f in sw['summary']['findings']:
            if f['kind'] != 'errors' or not _up(sw):
                continue
            key = str(f['port_id'])
            kept[key] = [kept[key][0] if key in kept else now, now]
            found.append(
                place(
                    sw,
                    by_port[f['port_id']],
                    detail=f['connected_to'],
                    since=kept[key][0],
                    value=round(f['errors_per_second'], 2),
                )
            )
    found.sort(key=lambda x: -x['value'])
    return _check('port_errors', 'ports', found, 'fix'), kept


def _unfollowed(switches: list) -> dict:
    """Switches seen behind a port that LibreNMS does not follow: announced in LLDP or CDP, or given away by what is
    behind the port (relays.py)."""
    found, passing = [], echoes(switches)
    for sw in switches:
        for p in sw['ports']:
            names = [
                n['name'] or n['port']
                for n in p['neighbours']
                if n['network'] and n['device_id'] is None and (p['port_id'], n['name'], n['port']) not in passing
            ]
            seen = (p['relay'] or {}).get('switches') or []
            if names or p['relay']:
                names = names or [
                    s['name'] or s['ip'] or ' '.join(x for x in (s['vendor'], s['mac']) if x) for s in seen
                ]
                found.append(place(sw, p, detail=', '.join(dict.fromkeys(n for n in names[:3] if n))))
    return _check('unfollowed', 'links', found, 'improve')


def slow_since(slow: list, ev: Evidence, memory: dict[str, int], now: int) -> dict[str, int]:
    """{port_id: since when it is known to be at 10 Mb/s}. LibreNMS forgets its event log after a month, LibrePulse remembers."""
    start = min(ev.events_since or now, now)
    out = {}
    for _, p in slow:
        pid = p['port_id']
        out[str(pid)] = ev.speed_changed.get(pid) or min(memory.get(str(pid), now), start)
    return out


def _stuck(p: dict[str, Any], ev: Evidence, since: dict[str, int], now: int) -> int:
    """Number of days from which the port is reported. No change in the event log, once it is long enough, is worth SPEED_DAYS."""
    days = (now - since[str(p['port_id'])]) // DAY
    return days if p['port_id'] in ev.speed_changed else max(days, SPEED_DAYS)


def _ports(
    switches: list, ev: Evidence, memory: dict[str, int], now: int, measures: TH.Measures
) -> tuple[list[dict], dict[str, int]]:
    live = [(sw, p) for sw in switches if _up(sw) for p in sw['ports'] if p['oper_status'] == 'up']
    depth = (now - ev.events_since) // DAY if ev.events_since else 0
    slow = [(sw, p) for sw, p in live if p['slow_speed_mbps'] == STUCK_MBPS]
    # a computer asleep or switched off keeps its port at 10 Mb/s: its speed goes back up when it wakes
    since = slow_since(slow, ev, memory, now)
    days = {p['port_id']: _stuck(p, ev, since, now) for _, p in slow}
    stuck = [place(sw, p, detail=P.connected_to(p)) for sw, p in slow if days[p['port_id']] >= ev.slow_days]
    enough = depth >= SPEED_MIN_DAYS or not slow
    if depth >= SPEED_MIN_DAYS:
        measures.available.add('slow_port_days')
        for sw, p in slow:
            measures.add('slow_port_days', p['port_id'], days[p['port_id']], (sw['summary']['name'], p['short_name']))
    half = [
        place(sw, p, detail=P.connected_to(p), value=round((p['speed_bps'] or 0) / 1e6))
        for sw, p in live
        if p['duplex'] == 'half'
    ]
    flapping = [
        place(sw, p, detail=P.connected_to(p), value=p['outages_24h'])
        for sw in switches
        if _up(sw)
        for p in sw['ports']
        if (p['outages_24h'] or 0) >= OUTAGES_PER_DAY
    ]
    flapping.sort(key=lambda x: -x['value'])
    return [
        _check('port_outages', 'ports', flapping, 'improve'),
        _check(
            'stuck_slow',
            'ports',
            stuck if enough else None,
            'improve',
            dict(
                days=min(max(depth, max(days.values(), default=0) if ev.slow_days > SPEED_DAYS else 0), ev.slow_days),
                asleep=len(slow) - len(stuck),
            ),
        ),
        _check('half_duplex', 'ports', half, 'improve'),
    ], since


def _root(by_id: dict[int, Any], ev: Evidence) -> dict:
    root, priority, under = root_of(ev.bridges)
    if root not in by_id or priority is None:
        return _check('stp_root', 'stp', None, 'improve')
    chance = under > 1 and int(priority) // PRIORITY_STEP * PRIORITY_STEP == DEFAULT_PRIORITY
    return _check('stp_root', 'stp', [place(by_id[root])] if chance else [], 'improve', dict(switches=under))


def _hardware(switches: list, ev: Evidence) -> list[dict]:
    away = [
        place(sw, since=ev.down_since.get(sw['summary']['device_id']) or sw['summary']['last_polled_at'])
        for sw in switches
        if not _up(sw)
    ]
    broken = [
        place(sw, detail=c['name'], value=None if c['value'] is None else round(c['value']))
        for sw in switches
        if _up(sw)
        for c in sw['summary']['health_issues']
        if c['state'] == 'critical' and c['category'] not in ('processor', 'memory')  # busy, not broken
    ]
    return [_check('unreachable', 'readings', away, 'fix'), _check('hardware', 'hardware', broken, 'fix')]


def _missing(switches: list, ev: Evidence, now: int) -> list[dict]:
    live = [sw for sw in switches if _up(sw)]
    out = []
    for module, code in MODULES.items():
        on = ev.settings.get(f'discovery_modules.{module}')
        # pointless without any printer to read
        off = on is False and not ev.has_data.get(module) and (module != 'printer-supplies' or ev.printers > 0)
        values = dict(printers=ev.printers) if module == 'printer-supplies' else {}
        out.append(_check(code, 'network', None if on is None else [place(None)] if off else [], 'missing', values))

    silent = [sw for sw in live if not any(n['protocol'] != P.DEDUCED for p in sw['ports'] for n in p['neighbours'])]
    alone = len(live) < 2 or len(silent) == len(live)  # nothing to compare with: the module, or a lone switch
    out.append(_check('no_neighbours', 'links', None if alone else [place(sw) for sw in silent], 'missing'))

    tables = ev.mac_tables
    unread = [
        place(sw, since=tables.get(sw['summary']['device_id']))
        for sw in live
        if tables is not None
        and sw['summary']['ports_up']
        and now - tables.get(sw['summary']['device_id'], 0) > MAC_TABLE_SECONDS
    ]
    out.append(_check('no_mac_table', 'readings', None if tables is None else unread, 'missing'))

    with_stp = {r['device_id'] for r in ev.bridges}
    without = [place(sw) for sw in live if sw['summary']['device_id'] not in with_stp]
    out.append(_check('no_stp', 'stp', without if with_stp else None, 'missing'))

    late, stale = ev.polling.get('late_polls'), ev.polling.get('stale_discoveries')
    behind = None if late is None and stale is None else [place(None)] if late or stale else []
    out.append(_check('late_readings', 'network', behind, 'missing', dict(polls=late or 0, discoveries=stale or 0)))
    out.append(_check('no_vendors', 'network', [] if ev.vendors else [place(None)], 'missing'))

    # not received is said only to those who turned it on: the syslog of LibreNMS is optional
    listening = ev.settings.get('enable_syslog')
    if listening is not False:
        quiet = now - (ev.syslog_at or 0) > SYSLOG_SECONDS
        known = listening is not None and ev.syslog_at is not None
        silence = None if not known else [place(None, since=ev.syslog_at or None)] if quiet else []
        out.append(_check('no_syslog', 'network', silence, 'missing'))
    pinged = [place(None, device_id=d['device_id'], switch=d['name']) for d in ev.ping_only]
    out.append(_check('ping_only', 'network', pinged, 'missing'))
    nowhere = [place(sw) for sw in switches if not sw['summary']['location']]
    out.append(_check('no_location', 'network', nowhere, 'missing'))
    return out


def report(
    switches: list[dict[str, Any]],
    loops: dict[str, Any],
    ev: Evidence,
    memory: dict[str, dict],
    now: int,
    measures: TH.Measures | None = None,
) -> tuple[dict[str, Any], dict[str, dict]]:
    """(body of the `network_health` document, memory {errors: {port_id: [since, last seen]}, slow: {port_id: since}}).
    The checks come in the order in which to deal with them."""
    by_id = {sw['summary']['device_id']: sw for sw in switches}
    topology, history = _topology(switches, by_id, ev)
    errors, faults = _errors(switches, memory.get('errors') or {}, now)
    ports, slow = _ports(switches, ev, memory.get('slow') or {}, now, measures or TH.Measures())
    away, hardware = _hardware(switches, ev)
    checks = [
        _loops(by_id, loops),
        away,
        hardware,
        topology,
        errors,
        _unfollowed(switches),
        *ports,
        _root(by_id, ev),
        *_missing(switches, ev, now),
    ]
    return dict(checks=checks, topology_history=history), dict(errors=faults, slow=slow)
