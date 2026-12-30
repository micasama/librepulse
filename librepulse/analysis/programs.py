"""programs.py - programs watched on the servers: Windows services, processes, installed software. Pure functions: the names as
SNMP gives them made readable, then the state of each chosen program from one reading to the next.

A program that is missing from one reading is only « waiting »: it is reported once it has been missing for the delay chosen
(10 minutes by default). A machine that does not answer, or an agent that hides its list, says nothing: nothing is judged.

micasama - GPL-3.0-or-later
"""

from __future__ import annotations

import re
from collections.abc import Iterable
from typing import Any

KINDS = ('service', 'process', 'software')
MINUTES = (5, 10, 15, 30, 60)
DEFAULT_MINUTES = 10  # when neither the machine nor « Seuils d'alerte » says otherwise
EARLY = 60  # s: a reading that comes a little early still counts
NAME_MAX = 200
NO_SYSTEM = ('vmware',)  # families whose programs are not those of a server one looks after
BYTES = re.compile(r'[0-9A-Fa-f]{2}(?: [0-9A-Fa-f]{2})*')
DEB = re.compile(r'^([a-z0-9][a-z0-9+.\-]*)_([^_\s]+)_([a-z0-9\-]+)$')
RPM = re.compile(r'^([A-Za-z0-9][\w+.\-]*?)-([^-\s]*\d[^-\s]*-[^-\s]+)$')
VERSION = re.compile(r'(?:\s*-)?\s+v?(\d+(?:\.\d+)+)\b')


def clean(text: str) -> str:
    return re.sub(r'\s+', ' ', re.sub(r'[\x00-\x1f\x7f]', ' ', text)).strip()[:NAME_MAX]


def decode(raw: bytes) -> str:
    """Windows gives its accents as UTF-8 or in its own code page."""
    try:
        return clean(raw.decode('utf-8'))
    except UnicodeDecodeError:
        return clean(raw.decode('cp1252', 'replace'))


def readable(value: str) -> str:
    """A text of SNMP: written in hexadecimal by the agent's tools as soon as it holds an accent."""
    text = value.strip()
    return decode(bytes.fromhex(text)) if len(text) >= 8 and BYTES.fullmatch(text) else clean(text)


def index_name(index: str) -> str:
    """The table of the Windows services is indexed by their name: length, then each byte."""
    numbers = [int(n) for n in index.split('.') if n]
    if len(numbers) < 2 or numbers[0] != len(numbers) - 1 or max(numbers[1:]) > 255:
        return ''
    return decode(bytes(numbers[1:]))


def number(value: str) -> int | None:
    m = re.search(r'(\d+)\D*$', value)
    return int(m.group(1)) if m else None


def services(states: list[tuple[str, str]]) -> list[dict[str, Any]]:
    """[{name, running}] from svSvcOperatingState: active, continue pending, pause pending, paused."""
    found = {index_name(i): number(v) in (1, 2) for i, v in states}
    return [dict(name=n, running=found[n]) for n in sorted(found, key=str.lower) if n]


def processes(names: list[tuple[str, str]], memory: list[tuple[str, str]]) -> list[dict[str, Any]]:
    """[{name, count, memory_bytes}]: the processes of one name together; memory null when the agent does not give it."""
    used = {i: number(v) for i, v in memory}
    out: dict[str, dict[str, Any]] = {}
    for index, value in names:
        name = readable(value)
        if not name:
            continue
        p = out.setdefault(name, dict(name=name, count=0, memory_bytes=None))
        p['count'] += 1
        if used.get(index) is not None:
            p['memory_bytes'] = (p['memory_bytes'] or 0) + used[index] * 1024
    return [out[n] for n in sorted(out, key=str.lower)]


def software_name(text: str) -> tuple[str, str]:
    """(name, version): the name must stay the same after an update. « 7-Zip 22.01 (x64) » -> « 7-Zip (x64) », 22.01."""
    package = DEB.match(text) or RPM.match(text)
    if package:
        return package.group(1), package.group(2)
    m = VERSION.search(text)
    if not m or not m.start():
        return text, ''
    return clean(text[: m.start()] + text[m.end() :]), m.group(1)


def software(rows: list[tuple[str, str]]) -> list[dict[str, Any]]:
    """[{name, version}] installed."""
    out: dict[str, str] = {}
    for _, value in rows:
        name, version = software_name(readable(value))
        if name:
            out[name] = out.get(name) or version
    return [dict(name=n, version=out[n]) for n in sorted(out, key=str.lower)]


def proposed(found: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """The processes worth proposing: those of the Linux kernel use no memory."""
    return [p for p in found if p['memory_bytes'] != 0]


# ---- state of the chosen programs


def eligible(m: dict[str, Any]) -> bool:
    """A machine of the `equipment` document whose programs can be asked."""
    main = m['members'][0]
    return m['kind'] == 'server' and main['role'] == 'system' and bool(m['os']) and m['os']['family'] not in NO_SYSTEM


def key(item: dict[str, Any]) -> str:
    return f'{item["kind"]}|{item["name"]}'


def _long(since: int, now: int, minutes: int) -> bool:
    return now - since >= minutes * 60 - EARLY


def judge(
    chosen: dict[str, Any], found: dict[str, list[dict[str, Any]] | None], past: dict[str, Any], now: int
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """(items, memory). chosen: {minutes, items: [{kind, name, memory_limit_mb}]}; found: {kind: list, or None when it was not
    read}; past and memory: {key: {ok, gone, high}}, when it began to run without a stop, to be missing, to use too much memory."""
    out, memory = [], {}
    for item in chosen['items']:
        k, kind = key(item), item['kind']
        limit = item.get('memory_limit_mb')
        was = {x: v for x, v in (past.get(k) or {}).items() if v}
        row = dict(
            kind=kind,
            name=item['name'],
            state='unknown',
            since=None,
            count=None,
            memory_bytes=None,
            memory_limit_bytes=limit * 1024**2 if limit else None,
            version='',
        )
        rows = found.get(kind)
        if rows is None:
            memory[k] = was
        else:
            seen = next((r for r in rows if r['name'] == item['name']), None)
            if seen and seen.get('running', True):
                memory[k] = now_ = dict(ok=was.get('ok') or now)
                row.update(state='present' if kind == 'software' else 'running', since=now_['ok'])
                row.update({x: seen[x] for x in ('count', 'memory_bytes', 'version') if x in seen})
                if limit and (seen.get('memory_bytes') or 0) > row['memory_limit_bytes']:
                    now_['high'] = was.get('high') or now
                    if _long(now_['high'], now, chosen['minutes']):
                        row.update(state='memory', since=now_['high'])
            else:
                memory[k] = now_ = dict(gone=was.get('gone') or now)
                # the list of the software is read once a day: missing from it is enough
                late = kind == 'software' or _long(now_['gone'], now, chosen['minutes'])
                absent = 'missing' if kind == 'software' else 'stopped'
                row.update(state=absent if late else 'waiting', since=now_['gone'])
        out.append(row)
    return out, memory


def stopped_minutes(items: Iterable[dict[str, Any]], now: int) -> list[tuple[str, int]]:
    """[(name, minutes)] of the programs that do not run, reported or not yet."""
    return [
        (i['name'], (now - i['since'] + EARLY) // 60)
        for i in items
        if i['kind'] != 'software' and i['state'] in ('waiting', 'stopped') and i['since']
    ]


def silent(past: dict[str, Any]) -> dict[str, Any]:
    """Memory of a machine that does not answer: when it comes back, its programs have the whole delay to start again."""
    return {k: {x: v for x, v in was.items() if x == 'ok'} for k, was in past.items()}


REASONS = (
    ('stopped', 'program', 'critical'),
    ('memory', 'program_memory', 'warning'),
    ('missing', 'software', 'warning'),
)


def reasons(items: Iterable[dict[str, Any]]) -> list[tuple[str, str, list[str]]]:
    """[(code, level, names)] of what is to be reported."""
    items = list(items)
    found = ((code, level, [i['name'] for i in items if i['state'] == state]) for state, code, level in REASONS)
    return [r for r in found if r[2]]
