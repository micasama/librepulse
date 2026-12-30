"""inputs.py - what people decide in the interface and the engine reads: manual corrections (`corrections` document
of the data contract, in the data folder) and the DNS server assigned to each network.

micasama - GPL-3.0-or-later
"""

from __future__ import annotations

import glob
import json
import os
import re
from typing import Any

from ..analysis import programs as P
from ..analysis import thresholds as TH
from ..analysis.networks import ipv4, network
from ..analysis.recognition import DEVICE_TYPES, bare_mac, valid_shape
from ..anomalies import AnomalyLog

MAX_DNS_SERVERS, MAX_REPLICAS, MAX_DNS_NETWORKS = 20, 3, 2000


def _read(path: str, log: AnomalyLog, code: str) -> Any:
    try:
        with open(path, encoding='utf-8') as f:
            return json.load(f)
    except FileNotFoundError:
        return None
    except (OSError, ValueError) as err:
        log.warning(code, f'{path}: {err}; ignored', source='inputs', subject=path)
        return None


def _object(v: Any) -> dict:
    return v if isinstance(v, dict) else {}


def corrections(path: str, log: AnomalyLog) -> tuple[dict[str, dict], dict[str, str]]:
    """({bare MAC: {name, type}}, {naming pattern: type}) from the corrections document; entries with an unknown type
    are ignored (and counted as an anomaly)."""
    data = _read(path, log, 'corrections.unreadable')
    if not isinstance(data, dict):
        return {}, {}
    devices, patterns, bad = {}, {}, 0
    for mac, v in _object(data.get('devices')).items():
        if (
            isinstance(v, dict)
            and len(bare_mac(mac)) == 12
            and (v.get('type') in DEVICE_TYPES or v.get('type') is None)
        ):
            devices[bare_mac(mac)] = dict(name=str(v.get('name') or '')[:80], type=v.get('type'))
        else:
            bad += 1
    for shape, t in _object(data.get('naming_patterns')).items():
        if t in DEVICE_TYPES and valid_shape(str(shape).lower()):
            patterns[str(shape).lower()] = t
        else:
            bad += 1
    if bad:
        log.warning(
            'corrections.invalid',
            f'{bad} entries of {path} ignored (unknown type or malformed)',
            source='inputs',
            subject=path,
        )
    return devices, patterns


def brands(path: str) -> set[str]:
    """Brands written by hand on devices (corrections document), whose logos are wanted too. The rest of what is written by
    hand on a device LibreNMS follows is applied by the interface, at once."""
    try:
        with open(path, encoding='utf-8') as f:
            data = _object(json.load(f))
    except (OSError, ValueError):  # already reported by corrections()
        return set()
    entries = [*_object(data.get('devices')).values(), *_object(data.get('followed')).values()]
    return {v['brand'] for v in entries if isinstance(v, dict) and isinstance(v.get('brand'), str)}


def dns_settings(path: str | None, log: AnomalyLog) -> tuple[list[dict[str, Any]], dict[str, str]]:
    """(servers [{ip, name, replicas}], {network: server ip}) from the DNS settings file
    {"servers": [{"ip", "name", "replicas": [ip]}], "networks": {"10.98.20.0/24": "10.98.0.53"}}."""
    data = _read(path, log, 'dns_settings.unreadable') if path else None
    if not isinstance(data, dict):
        return [], {}
    servers, seen = [], set()
    declared = data.get('servers')
    for s in declared[:MAX_DNS_SERVERS] if isinstance(declared, list) else []:
        ip = ipv4(s.get('ip')) if isinstance(s, dict) else ''
        if not ip or ip in seen:
            continue
        seen.add(ip)
        replicas = []
        for a in (s.get('replicas') or [])[:MAX_REPLICAS] if isinstance(s.get('replicas'), list) else []:
            if ipv4(a) and ipv4(a) != ip and ipv4(a) not in replicas:
                replicas.append(ipv4(a))
        servers.append(
            dict(ip=ip, name=re.sub(r'[\x00-\x1f\x7f]', ' ', str(s.get('name') or ''))[:40].strip(), replicas=replicas)
        )
    networks = {}
    for c, srv in (
        list((data.get('networks') or {}).items())[:MAX_DNS_NETWORKS] if isinstance(data.get('networks'), dict) else []
    ):
        if network(c) and ipv4(srv) in seen:
            networks[network(c)] = ipv4(srv)
    return servers, networks


MAX_MACHINES, MAX_PROGRAMS = 1000, 50  # as server/core.php


def _older(data: dict, version: tuple[int, int]) -> bool:
    m = re.match(r'(\d+)\.(\d+)\.', str(data.get('contract_version')))
    return bool(m) and (int(m.group(1)), int(m.group(2))) < version


def thresholds(path: str, base: dict[str, TH.Value], log: AnomalyLog) -> dict[str, TH.Value]:
    """Alert thresholds: those chosen in « Paramètres > Seuils d'alerte » (threshold-settings.json), `base` for the others."""
    chosen = _object(_object(_read(path, log, 'thresholds.unreadable')).get('values'))
    return {**base, **{k: tuple(v) for k, v in chosen.items() if TH.valid(k, v)}}


def programs(path: str, log: AnomalyLog, minutes: int = P.DEFAULT_MINUTES) -> dict[int, dict[str, Any]]:
    """{device_id: {minutes, common, items: [{kind, name, memory_limit_mb}]}} of the programs to watch (program-settings.json).
    minutes: for the machines that have no delay of their own. Before 1.9.0, a machine nobody had set was written with 10."""
    data = _object(_read(path, log, 'programs.unreadable'))
    out = {}
    for text, v in list(_object(data.get('machines')).items())[:MAX_MACHINES]:
        items, seen = [], set()
        chosen = _object(v).get('items')
        for i in chosen[:MAX_PROGRAMS] if isinstance(chosen, list) else []:
            i = _object(i)
            name, limit = i.get('name'), i.get('memory_limit_mb')
            if i.get('kind') not in P.KINDS or not isinstance(name, str) or not name or P.key(i) in seen:
                continue
            seen.add(P.key(i))
            good = isinstance(limit, int) and not isinstance(limit, bool) and limit > 0 and i['kind'] == 'process'
            items.append(dict(kind=i['kind'], name=name[: P.NAME_MAX], memory_limit_mb=limit if good else None))
        if re.fullmatch(r'[0-9]{1,9}', str(text)) and items:
            own = _object(v).get('minutes')
            common = own not in P.MINUTES or (own == P.DEFAULT_MINUTES and _older(data, (1, 9)))
            out[int(text)] = dict(minutes=minutes if common else own, common=common, items=items)
    return out


MAX_WATCHED = 200  # by account
MAX_WATCHED_PORTS = 500  # all accounts together: their traffic is kept in the history


def _page_setting(path: str, name: str, log: AnomalyLog) -> Any:
    """One value of the common settings of the page (settings.json); None when it is not there."""
    data = _read(path, log, 'settings.unreadable') if os.path.exists(path) else None
    values = data.get('values') if isinstance(data, dict) else None
    return values.get(name) if isinstance(values, dict) else None


def _port_key(text: Any) -> tuple[int, int] | None:
    """« deviceId|portId » -> (device_id, port_id)."""
    m = re.fullmatch(r'([0-9]{1,9})\|([0-9]{1,12})', text) if isinstance(text, str) else None
    return (int(m.group(1)), int(m.group(2))) if m else None


def watched_ports(path: str, log: AnomalyLog, users_dir: str | None = None) -> set[tuple[int, int]]:
    """{(device_id, port_id)} of the ports chosen for the « Ports surveillés » widget, in the common settings and by
    each account (3.2, server/accounts.php): their traffic is kept in the history."""
    lists = [_page_setting(path, 'watched_ports', log)]
    for file in sorted(glob.glob(os.path.join(glob.escape(users_dir), '*.json'))) if users_dir else []:
        lists.append(_object(_object(_read(file, log, 'account.unreadable')).get('prefs')).get('watched_ports'))
    keys = [_port_key(item) for items in lists if isinstance(items, list) for item in items[:MAX_WATCHED]]
    return set(list(dict.fromkeys(key for key in keys if key))[:MAX_WATCHED_PORTS])


def desk_verdicts(path: str, log: AnomalyLog) -> dict[tuple[int, int], dict[str, str]]:
    """{(device_id, port_id): {verdict, port}} of the desk switches confirmed on site or rejected as false positives
    in the interface."""
    items = _page_setting(path, 'desk_verdicts', log)
    out = {}
    for text, v in items.items() if isinstance(items, dict) else []:
        key = _port_key(text)
        if key and isinstance(v, dict) and v.get('verdict') in ('confirmed', 'rejected'):
            out[key] = {'verdict': v['verdict'], 'port': str(v.get('port') or '')}
    return out
