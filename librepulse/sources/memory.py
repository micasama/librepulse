"""memory.py - what the engine remembers between runs, in a private folder (never served, not part of the contract).

    arp.json            {bare MAC: [IP, last seen]}            ARP tables only hold what was there at the last poll
    port-activity.json  {port_id: [last seen up, tracked since, updated]}
    ap-places.json      {IP: {device_id, switch, port_id, port, last_seen}}   where each access point hangs from
    dns-cache.json      {IP: [name, resolved at, DNS server asked]}
    neighbours.json     {device_id: LLDP/CDP neighbours at the last run}
    snmp.json           {poe: {read_at, switches: {device_id: {ifIndex: state}}}, combo: {...: 'fiber' | 'copper'}}
    traffic.json        {points: [...]}                         7 days of totals
    programs.json       {device_id: {"kind|name": {ok, gone, high}}}   since when each watched program runs, is missing...
    loops.json          {usual: {port_id: [rate, readings, at]}, topology, transitions, incidents,
                        changes, details}                        broadcast storms
    health.json         {errors: {port_id: [since, last seen]}, slow: {port_id: since}, settings: {read_at, values}}
    waste-boxes.json    {device_id: {at, boxes: {name: {percent, trend, moved}}}}   which way the level of a waste toner box goes
    thresholds.json     {since, places: {threshold: {place: {name, detail, days: {day: [value, reading, at]}}}}}   7 days

A missing file is an empty memory. A damaged file is recorded as an anomaly and the engine starts again from an empty
memory rather than stopping: memory only improves results, it never decides them.

micasama - GPL-3.0-or-later
"""

from __future__ import annotations

import json
import os
from collections.abc import Callable
from typing import Any

from ..anomalies import AnomalyLog

ARP, ACTIVITY, AP_PLACES, DNS_CACHE, NEIGHBOURS, SNMP, TRAFFIC, LOOPS, HEALTH, PROGRAMS, THRESHOLDS, WASTE, PARTS = (
    'arp.json',
    'port-activity.json',
    'ap-places.json',
    'dns-cache.json',
    'neighbours.json',
    'snmp.json',
    'traffic.json',
    'loops.json',
    'health.json',
    'programs.json',
    'thresholds.json',
    'waste-boxes.json',
    'printer-parts.json',
)


# what a loop remembered from an earlier run must have to be shown again
INCIDENT_KEYS = {'id', 'device_id', 'switch', 'port_id', 'level', 'reason', 'since', 'seen', 'ended_at'}
INCIDENT_KEYS |= {'broadcast_per_second', 'peak_broadcast_per_second'}
# and its way and story (analysis/loop_path.py)
DETAIL_KEYS = {'id', 'kind', 'switches', 'links', 'cut', 'cut_reason', 'spread', 'spread_count', 'readings', 'events'}


def _numbers(v: Any, n: int) -> bool:
    return isinstance(v, list) and len(v) == n and all(isinstance(x, (int, float)) for x in v)


def _list(v: Any) -> list:
    return v if isinstance(v, list) else []


def _points(v: Any) -> bool:
    return isinstance(v, list) and all(_numbers(p, 2) for p in v)


def _loops(d: dict[str, Any]) -> dict[str, dict]:
    parts = {
        k: d[k] if isinstance(d.get(k), dict) else {}
        for k in ('usual', 'topology', 'transitions', 'changes', 'incidents', 'details')
    }
    keep: dict[str, Callable[[Any], bool]] = dict(
        usual=lambda v: _numbers(v, 3),
        topology=lambda v: (
            isinstance(v, dict) and _points(v.get('points')) and (v.get('usual') is None or _numbers(v['usual'], 3))
        ),
        transitions=_points,
        changes=lambda v: (
            isinstance(v, dict)
            and all(isinstance(v.get(k), int) for k in ('at', 'total'))
            and isinstance(v.get('hours'), dict)
            and all(h.isdigit() and isinstance(n, int) for h, n in v['hours'].items())
        ),
        details=lambda v: isinstance(v, dict) and set(v) >= DETAIL_KEYS,
        incidents=lambda v: isinstance(v, dict) and set(v) >= INCIDENT_KEYS and isinstance(v['seen'], (int, float)),
    )
    return {name: {k: v for k, v in part.items() if keep[name](v)} for name, part in parts.items()}


def _programs(d: dict[str, Any]) -> dict[str, dict]:
    def times(v: Any) -> bool:
        return isinstance(v, dict) and all(isinstance(x, int) for x in v.values())

    return {k: {n: t for n, t in v.items() if times(t)} for k, v in d.items() if isinstance(v, dict)}


# validators: keep the entries that have the expected shape
def _health(d: dict[str, Any]) -> dict[str, dict]:
    errors = d['errors'] if isinstance(d.get('errors'), dict) else {}
    read = d['settings'] if isinstance(d.get('settings'), dict) else {}
    slow = d['slow'] if isinstance(d.get('slow'), dict) else {}
    good = isinstance(read.get('read_at'), int) and isinstance(read.get('values'), dict)
    return dict(
        errors={k: v for k, v in errors.items() if _numbers(v, 2)},
        slow={k: v for k, v in slow.items() if isinstance(v, int)},
        settings=dict(read_at=read['read_at'], values={k: v for k, v in read['values'].items() if isinstance(v, bool)})
        if good
        else {},
    )


def _thresholds(d: dict[str, Any]) -> dict[str, Any]:
    def day(v: Any) -> bool:
        numbers = isinstance(v, list) and len(v) == 3 and all(isinstance(v[i], (int, float)) for i in (0, 2))
        return numbers and (v[1] is None or isinstance(v[1], (int, float)))

    def place(v: Any) -> bool:
        texts = isinstance(v, dict) and isinstance(v.get('name'), str) and isinstance(v.get('detail'), str)
        return texts and isinstance(v.get('days'), dict) and all(day(x) for x in v['days'].values())

    places = d['places'] if isinstance(d.get('places'), dict) else {}
    return dict(
        since=d['since'] if isinstance(d.get('since'), int) else None,
        places={k: {n: p for n, p in v.items() if place(p)} for k, v in places.items() if isinstance(v, dict)},
    )


def _waste(d: dict[str, Any]) -> dict[str, Any]:
    def box(v: Any) -> bool:
        return isinstance(v, dict) and all(isinstance(v.get(k), int) for k in ('percent', 'trend', 'moved'))

    return {
        k: dict(at=v['at'], boxes={n: b for n, b in v['boxes'].items() if box(b)})
        for k, v in d.items()
        if isinstance(v, dict) and isinstance(v.get('at'), int) and isinstance(v.get('boxes'), dict)
    }


def _parts(d: dict[str, Any]) -> dict[str, Any]:
    def alert(v: Any) -> bool:
        return (
            isinstance(v, dict)
            and all(type(v.get(k)) is int for k in ('group', 'index', 'code'))
            and isinstance(v.get('text'), str)
        )

    return {
        k: dict(
            read_at=v['read_at'],
            levels={i: n for i, n in v['levels'].items() if type(n) is int},
            alerts=[a for a in v['alerts'] if alert(a)],
        )
        for k, v in d.items()
        if isinstance(v, dict)
        and type(v.get('read_at')) is int
        and isinstance(v.get('levels'), dict)
        and isinstance(v.get('alerts'), list)
    }


CLEAN: dict[str, Callable[[Any], Any]] = {
    ARP: lambda d: {
        k: v
        for k, v in d.items()
        if isinstance(v, list) and len(v) == 2 and isinstance(v[0], str) and isinstance(v[1], (int, float))
    },
    ACTIVITY: lambda d: {k: v for k, v in d.items() if _numbers(v, 3)},
    AP_PLACES: lambda d: {
        k: v
        for k, v in d.items()
        if isinstance(v, dict) and {'device_id', 'switch', 'port_id', 'port', 'last_seen'} <= set(v)
    },
    DNS_CACHE: lambda d: {
        k: v
        for k, v in d.items()
        if isinstance(v, list) and len(v) == 3 and isinstance(v[0], str) and isinstance(v[1], (int, float))
    },
    NEIGHBOURS: lambda d: {k: v for k, v in d.items() if isinstance(v, int)},
    SNMP: lambda d: {
        k: v
        for k, v in d.items()
        if k in ('poe', 'combo') and isinstance(v, dict) and isinstance(v.get('switches'), dict)
    },
    LOOPS: _loops,
    HEALTH: _health,
    PROGRAMS: _programs,
    THRESHOLDS: _thresholds,
    WASTE: _waste,
    PARTS: _parts,
    TRAFFIC: lambda d: {
        'points': [p for p in _list(d.get('points')) if isinstance(p, dict) and isinstance(p.get('t'), int)]
    },
}


class Memory:
    def __init__(self, folder: str, log: AnomalyLog):
        self.folder = folder
        self.log = log

    def path(self, name: str) -> str:
        return os.path.join(self.folder, name)

    def load(self, name: str) -> dict[str, Any]:
        try:
            with open(self.path(name), encoding='utf-8') as f:
                data = json.load(f)
        except FileNotFoundError:
            return {}
        except (OSError, ValueError) as err:
            self.log.warning(
                'memory.unreadable', f'{name}: {err}; starting from an empty memory', source='memory', subject=name
            )
            return {}
        if not isinstance(data, dict):
            self.log.warning(
                'memory.unreadable',
                f'{name}: not a JSON object; starting from an empty memory',
                source='memory',
                subject=name,
            )
            return {}
        return CLEAN[name](data)

    def save(self, name: str, data: dict[str, Any]) -> None:
        try:
            os.makedirs(self.folder, exist_ok=True)
            tmp = self.path(f'.{name}.tmp')
            with open(tmp, 'w', encoding='utf-8') as f:
                f.write(json.dumps(data, separators=(',', ':'), ensure_ascii=False))
            os.replace(tmp, self.path(name))
        except OSError as err:
            self.log.error(
                'memory.unwritable',
                f'{name}: {err.strerror}; the next run will not remember this one',
                source='memory',
                subject=name,
            )
