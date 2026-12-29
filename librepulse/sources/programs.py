"""programs.py - the programs of a server, read by LibreNMS with its own SNMP settings (`lnms snmp:walk`, read-only), without any
agent to install:
    HOST-RESOURCES-MIB::hrSWRunName, hrSWRunPerfMem (RFC 2790)   processes and their memory, every system
    HOST-RESOURCES-MIB::hrSWInstalledName                        installed software
    LanMgr-Mib-II-MIB::svSvcOperatingState                       Windows services, indexed by their name

The list of each machine is a document of the data contract (programs/<device_id>.json), proposed when an administrator chooses
what to watch.

micasama - GPL-3.0-or-later
"""

from __future__ import annotations

import json
import os
import re
from collections.abc import Iterable
from typing import Any

from ..analysis import programs as P
from .snmp import Snmp, Walk

OID_RUN_NAME = '1.3.6.1.2.1.25.4.2.1.2'
OID_RUN_MEMORY = '1.3.6.1.2.1.25.5.1.1.2'
OID_INSTALLED = '1.3.6.1.2.1.25.6.3.1.2'
OID_SERVICES = '1.3.6.1.4.1.77.1.2.3.1.3'
FOLDER = 'programs'
MAX_ROWS = 3000
LIST_KEYS = ('services', 'processes', 'software')


def rows(text: str, oid: str) -> list[tuple[str, str]]:
    """[(index, value)] of the table printed by `lnms snmp:walk -i -o values`. A long value goes on over lines without OID."""
    start = re.compile(rf'^\|\s*\.?{re.escape(oid)}\.([\d.]+)\s*\|(.*)\|\s*$')
    more = re.compile(r'^\|\s+\|(.*)\|\s*$')
    out: list[list[str]] = []
    for line in text.splitlines():
        m = start.match(line)
        if m:
            out.append([m.group(1), m.group(2).strip()])
        elif out and (m := more.match(line)):
            out[-1][1] += ' ' + m.group(1).strip()
    return [(i, v) for i, v in out]


def _table(walk: Walk, oid: str) -> list[tuple[str, str]] | None:
    """None: not read (no answer, or cut in the middle); []: the machine answers, without this table."""
    if walk.status in ('ok', 'no_table'):
        return rows(walk.text, oid)
    return [] if walk.status == 'error' and 'Empty Output' in walk.text else None


def read(snmp: Snmp, device_id: int, kinds: Iterable[str]) -> tuple[bool, dict[str, list[dict[str, Any]] | None]]:
    """(answered, {kind: list or None}) for the kinds asked. The first question without an answer is the last one asked."""
    found: dict[str, list[dict[str, Any]] | None] = {}
    answered = False

    def ask(oid: str) -> list[tuple[str, str]] | None:
        nonlocal answered
        walk = snmp.walk(device_id, oid)
        if walk.status == 'timeout':
            raise TimeoutError
        table = _table(walk, oid)
        answered = answered or table is not None
        return table

    try:
        for kind in kinds:
            found[kind] = None
            if kind == 'process':
                names = ask(OID_RUN_NAME)
                found[kind] = names and P.processes(names, ask(OID_RUN_MEMORY) or [])
            elif kind == 'service':
                states = ask(OID_SERVICES)
                found[kind] = states and P.services(states)
            else:
                installed = ask(OID_INSTALLED)
                found[kind] = installed and P.software(installed)
    except TimeoutError:
        pass
    return answered, found


def kinds_of(family: str) -> tuple[str, ...]:
    """What a system can give: Linux has no list of its services in SNMP."""
    return ('process', 'service', 'software') if family == 'windows' else ('process', 'software')


# ---- the list of a machine


def path_of(device_id: int) -> str:
    return f'{FOLDER}/{int(device_id)}.json'


def load(data_dir: str, device_id: int) -> dict[str, Any] | None:
    """The list of the machine, None when there is none or when it is damaged (it is read again)."""
    try:
        with open(os.path.join(data_dir, path_of(device_id)), encoding='utf-8') as f:
            doc = json.load(f)
    except (OSError, ValueError):
        return None
    if not isinstance(doc, dict) or not all(isinstance(doc.get(k), int) for k in ('asked_at', 'read_at')):
        return None
    for k in LIST_KEYS:
        v = doc.get(k)
        if not isinstance(v, list) or not all(isinstance(r, dict) and isinstance(r.get('name'), str) for r in v):
            return None
    return doc


def refresh(snmp: Snmp, data_dir: str, device_id: int, family: str, now: int) -> dict[str, Any]:
    """Body of the document, read now. What does not answer this time keeps what was read before."""
    old = load(data_dir, device_id) or {}
    answered, found = read(snmp, device_id, kinds_of(family))
    body = dict(
        device_id=int(device_id),
        state='ok' if any(found.values()) else 'hidden' if answered else 'silent',
        asked_at=now,
        read_at=now if any(found.values()) else old.get('read_at', 0),
    )
    for name, kind in zip(LIST_KEYS, ('service', 'process', 'software'), strict=True):
        body[name] = (found.get(kind) or old.get(name) or [])[:MAX_ROWS]
    body['processes'] = P.proposed(body['processes'])
    return body


def remove_stale(data_dir: str, kept: set[int]) -> None:
    """The lists of the machines gone from LibreNMS are deleted."""
    folder = os.path.join(data_dir, FOLDER)
    try:
        names = os.listdir(folder)
    except FileNotFoundError:
        return
    for n in names:
        if re.fullmatch(r'\d+\.json', n) and int(n[:-5]) not in kept:
            os.remove(os.path.join(folder, n))
