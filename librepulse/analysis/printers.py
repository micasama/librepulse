"""printers.py - toners, drums and paper trays of the printers LibreNMS follows (table printer_supplies). Pure functions; what is
not read is left out, never made up.

micasama - GPL-3.0-or-later
"""

from __future__ import annotations

import re
from typing import Any

LOW = 10  # % left in a toner or an ink cartridge
WASTE_LOW = 10  # % of room left in a waste toner box
STEP = 20  # points between two readings: a waste box fills little by little, a wider jump (new box) says nothing
SURE = 3  # steps the same way before a box is said to count the other way round
MAX_CONSUMABLES = 24
KINDS = (  # type of the Printer-MIB, or words of the description when the type is vague; the first one found wins
    ('paper', r'^input$'),
    ('waste', r'waste|receptacle|r[ée]ceptacle|r[ée]cup[ée]rat|\bused toner|toner usag|resttoner'),
    ('drum', r'\bopc\b|drum|tambour|photoconduct|imaging unit|trommel|d[ée]velop'),
    ('toner', r'toner|\bink|cartridge|cartouche|encre|ribbon'),
)
COLOURS = (
    ('cyan', r'cyan'),
    ('magenta', r'magenta'),
    ('yellow', r'yellow|jaune|gelb'),
    ('black', r'black|noire?\b|schwarz|\bbk\b'),
)
# fed by hand, sheet by sheet: it is empty nearly all the time
HAND_FED = re.compile(r'by-?pass|multi-?purpose|\bmp tray|manual|d[ée]rivation|multifonction', re.I)


def _find(table: tuple[tuple[str, str], ...], *texts: str) -> str:
    return next((name for text in texts for name, rx in table if re.search(rx, text, re.I)), '')


def follow(past: dict[str, int] | None, percent: int) -> dict[str, int]:
    """What is remembered of a waste box: {percent, trend, moved}. trend: above 0 the number rises as the box fills, under 0 it
    goes down (the standard); moved: 1 once something else than 0 was read."""
    if past is None:
        return dict(percent=percent, trend=0, moved=int(percent > 0))
    step, trend = percent - past['percent'], past['trend']
    if 0 < abs(step) <= STEP:
        trend += 1 if step > 0 else -1
    return dict(percent=percent, trend=max(-SURE, min(SURE, trend)), moved=int(past['moved'] or percent > 0))


def room_left(box: dict[str, int]) -> int | None:
    """% of room left in a waste box, None when it cannot be told. The Printer-MIB (RFC 3805) gives the room left, 0 being a full
    box; some printers give how full it is. A 0 that never moved may be a full box, an empty one, or one that is not measured."""
    if box['trend'] >= SURE:
        return 100 - box['percent']
    if box['trend'] > 0 or not box['moved']:
        return None
    return box['percent']


def consumables(
    rows: list[dict[str, Any]], toner: int = LOW, waste: int = WASTE_LOW, boxes: dict[str, dict[str, int]] | None = None
) -> list[dict[str, Any]]:
    """[{name, kind, colour, percent, room_percent, level}], toners first. A toner is judged by its level, a waste box by the room
    left in it, a tray when it is empty (not the one fed by hand). A drum is not: the brands do not agree on what 0 % means.
    boxes: what is remembered of the waste boxes of this printer {name: follow()}, brought up to date here."""
    out: list[dict[str, Any]] = []
    boxes = {} if boxes is None else boxes
    read: dict[str, int] = {}
    for r in rows:
        percent = r.get('supply_current')
        if percent is None or int(percent) < 0:  # Printer-MIB: -1 any, -2 unknown, -3 something is left
            continue
        percent = min(100, int(percent))
        name = re.sub(r'\s+', ' ', r.get('supply_descr') or '').strip()
        # a waste box says « wasteToner », and a drum is often of the type « other »: the description speaks when the type does not
        kind = _find(KINDS, r.get('supply_type') or '', name) or 'other'
        if kind == 'toner' and _find(KINDS, name) in ('waste', 'drum'):
            kind = _find(KINDS, name)
        room = None
        if kind == 'waste':
            read[name] = read.get(name, 0) + 1
            key = name if read[name] == 1 else f'{name}#{read[name]}'  # two boxes of the same name
            boxes[key] = follow(boxes.get(key), percent)
            room = room_left(boxes[key])
        judged = {
            'toner': percent <= toner,
            'waste': None if room is None else room <= waste,
            'paper': percent == 0 and not HAND_FED.search(name),
        }.get(kind)
        level = 'unknown' if judged is None else 'warning' if judged else 'ok'
        colour = _find(COLOURS, name) if kind in ('toner', 'drum') else ''
        out.append(dict(name=name, kind=kind, colour=colour, percent=percent, room_percent=room, level=level))
    order = ('toner', 'drum', 'waste', 'paper', 'other')
    colours = ('black', 'cyan', 'magenta', 'yellow', '')
    out.sort(key=lambda c: (order.index(c['kind']), colours.index(c['colour'])))
    return out[:MAX_CONSUMABLES]
