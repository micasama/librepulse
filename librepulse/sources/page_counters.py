"""page_counters.py - page counters of the printers, read by LibreNMS with its own SNMP settings (`lnms snmp:walk`, read-only), and
the document that keeps one reading a day (page-counters.json).

This document is the only memory of the past readings: nobody can read again what a printer said last month. A damaged one is
set aside, never written over.

micasama - GPL-3.0-or-later
"""

from __future__ import annotations

import json
import os
import re
from typing import Any

from ..analysis import page_counters as P
from ..anomalies import AnomalyLog
from .programs import rows
from .snmp import Snmp

FILE = 'page-counters.json'
TIMEOUT = 20  # a printer that sleeps, or is switched off, is asked again an hour later
TEXTS = ('name', 'model', 'serial', 'location')


class Unreadable(Exception):
    """The document exists but cannot be read now: it must not be written over."""


def _walk(snmp: Snmp, device_id: int, oid: str) -> dict[str, str] | None:
    """{OID: value}, None when the printer did not answer."""
    walk = snmp.walk(device_id, oid, TIMEOUT)
    if walk.status == 'timeout':
        return None
    found = {f'{oid}.{i}': v for i, v in rows(walk.text, oid)}
    # a table of one row is printed « OID = value »
    for m in re.finditer(rf'^\.?({re.escape(oid)}\.[\d.]+) = (.*)$', walk.text, re.M):
        found.setdefault(m[1], m[2].strip())
    return found


def read(snmp: Snmp, device_id: int, sys_object_id: str, only_black: bool) -> P.Counts | None:
    """The counters of one printer, None when it did not answer or does not count its pages."""
    totals = _walk(snmp, device_id, P.OID_TOTAL)
    if not totals:
        return None
    # one row per print engine: nearly always one; the first counts the pages
    numbers = [int(v) for v in totals.values() if v.isdigit()]
    brand, values = P.brand_number(sys_object_id), {}
    for oid in P.tables(brand):
        table = _walk(snmp, device_id, oid)
        if table is None:
            return None  # a reading without its colours would look like another printer
        values.update(table)
    return P.counters(brand, numbers[0] if numbers else None, values, only_black)


def columns(days: list[list[Any]]) -> dict[str, list[Any]]:
    """The readings as the document holds them: one list for each field, all of the same length."""
    return {k: [r[i] for r in days] for i, k in enumerate(P.FIELDS)}


def _rows(readings: Any) -> list[list[Any]] | None:
    lists = [readings.get(k) for k in P.FIELDS] if isinstance(readings, dict) else [None]
    if not all(isinstance(x, list) for x in lists) or len({len(x) for x in lists}) != 1:
        return None
    days = [list(r) for r in zip(*lists, strict=True)]
    return days if all(_row(r) for r in days) else None


def _row(v: list[Any]) -> bool:
    return (
        isinstance(v[0], str)
        and re.fullmatch(r'\d{4}-\d\d-\d\d', v[0]) is not None
        and type(v[1]) is int
        and all(x is None or type(x) is int for x in v[2:7])
        and v[7] in (0, 1)
    )


def _printer(p: Any) -> bool:
    return (
        isinstance(p, dict)
        and all(type(p.get(k)) is int for k in ('device_id', 'asked_at', 'read_at'))
        and all(isinstance(p.get(k), str) for k in TEXTS)
        and _rows(p.get('readings')) is not None
    )


def load(data_dir: str, now: int, log: AnomalyLog) -> dict[int, dict[str, Any]]:
    """{device_id: printer}. A damaged document is renamed, so that what it holds can still be saved by hand."""
    path = os.path.join(data_dir, FILE)
    try:
        with open(path, encoding='utf-8') as f:
            doc = json.load(f)
    except FileNotFoundError:
        return {}
    except OSError as err:
        raise Unreadable(err.strerror) from err
    except ValueError:
        doc = None
    printers = doc.get('printers') if isinstance(doc, dict) else None
    if isinstance(printers, list) and all(_printer(p) for p in printers):
        return {
            p['device_id']: {k: v for k, v in p.items() if k != 'readings'} | dict(days=_rows(p['readings']))
            for p in printers
        }
    aside = f'page-counters-damaged-{now}.json'
    try:
        os.replace(path, os.path.join(data_dir, aside))
    except OSError as err:
        raise Unreadable(err.strerror) from err
    log.error(
        'page_counters.damaged',
        f'{FILE} is damaged: kept as {aside}; the readings start again (the daily backup has the former ones)',
        source='page_counters',
        subject=FILE,
    )
    return {}


def body(printers: list[dict[str, Any]]) -> dict[str, Any]:
    return dict(
        printers=[{k: v for k, v in p.items() if k != 'days'} | dict(readings=columns(p['days'])) for p in printers]
    )
