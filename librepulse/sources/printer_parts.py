"""printer_parts.py - what a printer says of its parts, read by LibreNMS with its own SNMP settings (`lnms snmp:walk`, read-only):
the alerts on its screen (prtAlertTable) and the raw level of its supplies. LibreNMS writes « no limit » as 0 % and « some is
left » as 50 %: only the raw level tells them from a real 0 or 50.

micasama - GPL-3.0-or-later
"""

from __future__ import annotations

import re
from typing import Any

from .programs import rows
from .snmp import Snmp

OID_ALERTS = '1.3.6.1.2.1.43.18.1.1'
OID_LEVELS = '1.3.6.1.2.1.43.11.1.1.9'
GROUP, INDEX, CODE, TEXT = '4', '5', '7', '8'
TIMEOUT = 20
MAX_ALERTS = 40


def number(text: str) -> int | None:
    """« 11 », « -3 » or « markerSupplies(11) »."""
    m = re.fullmatch(r'(?:[\w-]+\()?(-?\d{1,10})\)?', text.strip())
    return int(m[1]) if m else None


def words(text: str) -> str:
    """The text of an alert. Out of ASCII, it comes as hexadecimal: in UTF-8, or in Latin-1 on older printers."""
    text = text.strip().strip('"')
    if re.fullmatch(r'(?:[0-9A-Fa-f]{2} ){3,}[0-9A-Fa-f]{2} ?', text + ' '):
        data = bytes.fromhex(text)
        try:
            text = data.decode('utf-8')
        except UnicodeDecodeError:
            text = data.decode('latin-1')
    return re.sub(r'[\x00-\x1f\x7f-\x9f\s]+', ' ', text).strip()


def _table(snmp: Snmp, device_id: int, oid: str) -> dict[str, str] | None:
    """{index: value}, None when the printer did not answer."""
    walk = snmp.walk(device_id, oid, TIMEOUT)
    if walk.status == 'timeout':
        return None
    found = dict(rows(walk.text, oid))
    for m in re.finditer(rf'^\.?{re.escape(oid)}\.([\d.]+) = (.*)$', walk.text, re.M):  # a table of one row
        found.setdefault(m[1], m[2].strip())
    return found


def read(snmp: Snmp, device_id: int) -> dict[str, Any] | None:
    """{levels: {supply_index: raw level}, alerts: [{group, index, code, text}]}, None when the printer did not answer."""
    levels = _table(snmp, device_id, OID_LEVELS)
    cells = None if levels is None else _table(snmp, device_id, OID_ALERTS)
    if levels is None or cells is None:
        return None
    lines: dict[str, dict[str, str]] = {}
    for i, value in cells.items():
        column, _, line = i.partition('.')
        lines.setdefault(line, {})[column] = value
    alerts = [
        dict(
            group=number(line.get(GROUP, '')) or 0,
            index=number(line.get(INDEX, '')) or 0,
            code=number(line[CODE]) or 0,
            text=words(line.get(TEXT, '')),
        )
        for line in lines.values()
        if CODE in line
    ]
    return dict(
        levels={i.rpartition('.')[2]: n for i, v in levels.items() if (n := number(v)) is not None},
        alerts=alerts[:MAX_ALERTS],
    )
