"""page_counters.py - pages printed and copied by each printer: what its brand counts, one reading kept per day, and the pages made
between two dates (to charge them to who made them). Pure functions; what is not proven by the printer itself is left out, never
made up.

Every printer gives its total (Printer-MIB, RFC 3805). Black and colour are counted by each brand in its own way; they are kept
only when they add up to the total. « low » is the light colour that some brands count, and charge, apart.

A reading is a list, in the order of FIELDS: ['2026-12-31', total, mono, low, colour, copies, prints, restart], None: not known.
restart: 1 when the counter does not go on from the reading before (another printer, a new controller board).

micasama - GPL-3.0-or-later
"""

from __future__ import annotations

import datetime
import re
from typing import Any

PRIVATE = '1.3.6.1.4.1.'
OID_TOTAL = '1.3.6.1.2.1.43.10.2.1.4'  # prtMarkerLifeCount
COUNTS = ('total', 'mono', 'low', 'colour', 'copies', 'prints')
FIELDS = ('day', *COUNTS, 'restart')
SPLIT = ('mono', 'low', 'colour')
DAILY = 400  # days kept one by one, more than a year; then the last reading of each month
MONTHLY = 3 * 366 + 31
SPLIT_LOST_DAYS = 3  # black and colour no longer given for this long: only the total is followed

TOSHIBA = PRIVATE + '1129.2.3.50.1.3.21.6.1'
CANON = PRIVATE + '1602.1.11.1.4.1.4'
KONICA = PRIVATE + '18334.1.1.1.5.7.2.2.1.5'
SHARP = PRIVATE + '2385.1.1.19.2.1.3'
LEXMARK_MONO, LEXMARK_COLOUR = PRIVATE + '641.6.4.2.2.1.4', PRIVATE + '641.6.4.2.2.1.5'
BROTHER = PRIVATE + '2435.2.3.9.4.2.1.5.5.10'
HP = PRIVATE + '11.2.3.9.4.2.1.4.1.2'
XEROX = PRIVATE + '253.8.53.13.2.1.6.1.20'

Values = dict[str, str]  # {OID: value}
Counts = dict[str, int | None]


def _number(values: Values, oid: str) -> int | None:
    v = values.get(oid, '').strip()
    return int(v) if v.isdigit() else None


def _sum(*numbers: int | None) -> int | None:
    known = [n for n in numbers if n is not None]
    return sum(known) if known else None


def _toshiba(v: Values) -> Counts:
    """Rows: 2 total, 3 prints, 4 copies. Columns: 1 full colour, 2 single or two colours, 3 black, 5 light colour."""

    def cell(row: int, col: int) -> int | None:
        return _number(v, f'{TOSHIBA}.{row}.1.{col}')

    return dict(
        mono=cell(2, 3), low=cell(2, 5), colour=_sum(cell(2, 1), cell(2, 2)), copies=cell(4, 4), prints=cell(3, 4)
    )


def _canon(v: Values) -> Counts:
    mono, one, full, copies, prints = (_number(v, f'{CANON}.{n}') for n in (108, 122, 123, 201, 301))
    return dict(mono=mono, colour=_sum(one, full), copies=copies, prints=prints)


def _konica(v: Values) -> Counts:
    """Index: colour mode (1 black), then 1 copies or 2 prints."""
    cells = {}
    for oid in v:
        m = re.fullmatch(re.escape(KONICA) + r'\.(\d+)\.([12])', oid)
        if m:
            cells[int(m[1]), int(m[2])] = _number(v, oid)

    def pages(keep) -> int | None:
        return _sum(*(n for (mode, use), n in cells.items() if keep(mode, use)))

    return dict(
        mono=pages(lambda mode, use: mode == 1),
        colour=pages(lambda mode, use: mode != 1),
        copies=pages(lambda mode, use: use == 1),
        prints=pages(lambda mode, use: use == 2),
    )


def _sharp(v: Values) -> Counts:
    mono, colour, copies, prints = (_number(v, f'{SHARP}.{n}') for n in ('5.4.61', '5.4.63', '4.4.60', '1.4.60'))
    return dict(mono=mono, colour=colour, copies=copies, prints=prints)


def _lexmark(v: Values) -> Counts:
    """One row per size of paper."""

    def column(oid: str) -> int | None:
        return _sum(*(_number(v, o) for o in v if o.startswith(oid + '.')))

    return dict(mono=column(LEXMARK_MONO), colour=column(LEXMARK_COLOUR))


def _brother(v: Values) -> Counts:
    """One value in hexadecimal: blocks of a code, « 01 04 » and four bytes. 00 total, 01 black, 02 colour."""
    text = v.get(f'{BROTHER}.0', '')
    data = bytes.fromhex(text) if re.fullmatch(r'\s*([0-9A-Fa-f]{2}\s*)+', text) else b''
    blocks = [data[i : i + 7] for i in range(0, len(data) - 6, 7)]
    found = {b[0]: int.from_bytes(b[3:], 'big') for b in blocks if b[1:3] == b'\x01\x04'}
    return dict(mono=found.get(1), colour=found.get(2))


def _pair(mono: str, colour: str):
    return lambda v: dict(mono=_number(v, mono), colour=_number(v, colour))


BRANDS = {  # number of the brand in sysObjectID: tables to read, what they say
    1129: ((TOSHIBA,), _toshiba),
    1602: ((CANON,), _canon),
    18334: ((KONICA,), _konica),
    2385: ((SHARP,), _sharp),
    641: ((LEXMARK_MONO, LEXMARK_COLOUR), _lexmark),
    2435: ((BROTHER,), _brother),
    11: ((HP,), _pair(f'{HP}.6.0', f'{HP}.7.0')),
    253: ((XEROX,), _pair(f'{XEROX}.34', f'{XEROX}.33')),
}


def brand_number(sys_object_id: str | None) -> int | None:
    m = re.match(r'\.?' + re.escape(PRIVATE) + r'(\d+)', sys_object_id or '')
    return int(m[1]) if m else None


def tables(brand: int | None) -> tuple[str, ...]:
    return BRANDS[brand][0] if brand in BRANDS else ()


def gap(total: int) -> int:
    """Pages by which two counters read one after the other may differ: the printer goes on meanwhile."""
    return max(20, total // 200)


def black_only(consumables: list[dict[str, Any]]) -> bool:
    """Its toners are known, and all black: every page is black."""
    toners = [c['colour'] for c in consumables if c['kind'] == 'toner']
    return bool(toners) and set(toners) == {'black'}


def counters(brand: int | None, total: int | None, values: Values, only_black: bool = False) -> Counts | None:
    """The counters of one printer, None without a total."""
    if total is None:
        return None
    out: Counts = dict.fromkeys(COUNTS)
    out.update(BRANDS[brand][1](values) if brand in BRANDS else {})
    out['total'] = total
    split = _sum(*(out[k] for k in SPLIT))
    if out['mono'] is not None and out['colour'] is None and not out['low'] and abs(out['mono'] - total) <= gap(total):
        out['colour'] = 0
    if out['mono'] is not None and out['colour'] is not None and split is not None and abs(split - total) <= gap(total):
        out['total'] = split
    else:
        out.update(mono=total if only_black else None, low=None, colour=0 if only_black else None)
    for k in ('copies', 'prints'):
        n = out[k]
        if n is not None and n > out['total'] + gap(total):
            out[k] = None
    return out


# ---- one reading a day


def add_reading(days: list[list[Any]], day: str, found: Counts, other_printer: bool = False) -> bool:
    """Writes a reading of today, in place of the one before if it is of the same day. A day without any page is not written: the
    counter has not moved. False when it is not kept."""
    now = [found[k] for k in COUNTS]
    if not days:
        days.append([day, *now, 0])
        return True
    last = days[-1]
    if day < last[0]:  # the clock of the server went back
        return False
    total, before = found['total'] or 0, last[1]
    if other_printer or total < before - gap(before):
        days.append([day, *now, 1])
        return True
    if total < before:
        return False
    if last[2] is not None and found['mono'] is None and _days(last[0], day) < SPLIT_LOST_DAYS:
        return False
    if now == last[1:7]:
        return True
    if last[0] == day:
        last[1:7] = now
    else:
        days.append([day, *now, 0])
    return True


def _days(a: str, b: str) -> int:
    return (datetime.date.fromisoformat(b) - datetime.date.fromisoformat(a)).days


def pruned(days: list[list[Any]], today: str) -> list[list[Any]]:
    """Every day for a year and a month, then the last reading of each month for three years: a period is counted from the last
    reading before it. A counter that starts again, and the reading before it, stay as long. The last reading is always kept."""
    out: list[list[Any]] = []
    for i, row in enumerate(days):
        age = _days(row[0], today)
        around = row[7] or (i + 1 < len(days) and days[i + 1][7])
        ends = i == len(days) - 1 or days[i + 1][0][:7] != row[0][:7]
        if age <= DAILY or i == len(days) - 1 or (age <= MONTHLY and (ends or around)):
            out.append(row)
    return out


def recent(days: list[list[Any]], today: str) -> bool:
    return _days(days[-1][0], today) <= MONTHLY


def pages_between(days: list[list[Any]], first: str, last: str) -> dict[str, Any] | None:
    """Pages made from the day `first` to the day `last`, both included; None without a reading to count from. since: day of the
    first reading when it is later than the start of the period. The interface counts the same way (ui/core/copies.js)."""
    end = max((i for i, r in enumerate(days) if r[0] <= last), default=-1)
    if end < 0:
        return None
    before = max((i for i, r in enumerate(days) if r[0] < first), default=-1)
    start = max(before, 0)
    out: dict[str, Any] = dict.fromkeys(COUNTS, 0)
    for a, b in zip(days[start:end], days[start + 1 : end + 1], strict=True):
        for n, k in enumerate(COUNTS, 1):
            if b[n] is None or (a[n] is None and not b[7]):
                out[k] = None
            elif out[k] is not None and not b[7]:
                out[k] += max(0, b[n] - a[n])
    if start == end:
        for n, k in enumerate(COUNTS, 1):
            out[k] = None if days[end][n] is None else 0
    out['since'] = days[start][0] if before < 0 else None
    return out


def summary(printer: dict[str, Any], today: str) -> dict[str, Any] | None:
    """What the page of the printer shows: its counters and the pages of this month."""
    days = printer['days']
    if not days:
        return None
    month = pages_between(days, today[:8] + '01', today)
    return dict(read_at=printer['read_at'], **dict(zip(COUNTS, days[-1][1:7], strict=True)), month=month)
