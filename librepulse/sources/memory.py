"""memory.py - what the engine remembers between runs, in a private folder (never served, not part of the contract).

    arp.json            {bare MAC: [IP, last seen]}            ARP tables only hold what was there at the last poll
    port-activity.json  {port_id: [last seen up, tracked since, updated]}
    ap-places.json      {IP: {device_id, switch, port_id, port, last_seen}}   where each access point hangs from
    dns-cache.json      {IP: [name, resolved at, DNS server asked]}
    neighbours.json     {device_id: LLDP/CDP neighbours at the last run}
    snmp.json           {poe: {read_at, switches: {device_id: {ifIndex: state}}}, combo: {...: 'fiber' | 'copper'}}
    traffic.json        {points: [...]}                         7 days of totals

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

ARP, ACTIVITY, AP_PLACES, DNS_CACHE, NEIGHBOURS, SNMP, TRAFFIC = (
    'arp.json',
    'port-activity.json',
    'ap-places.json',
    'dns-cache.json',
    'neighbours.json',
    'snmp.json',
    'traffic.json',
)


def _numbers(v: Any, n: int) -> bool:
    return isinstance(v, list) and len(v) == n and all(isinstance(x, (int, float)) for x in v)


def _list(v: Any) -> list:
    return v if isinstance(v, list) else []


# validators: keep the entries that have the expected shape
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
