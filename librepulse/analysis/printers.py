"""printers.py - toners, drums and paper trays of the printers LibreNMS follows (table printer_supplies). Pure functions; what is
not read is left out, never made up.

micasama - GPL-3.0-or-later
"""

from __future__ import annotations

import re
from typing import Any

LOW = 10  # % left in a toner or an ink cartridge
MAX_CONSUMABLES = 24
KINDS = (  # type of the Printer-MIB, or words of the description when the type is vague; the first one found wins
    ('paper', r'^input$'),
    ('waste', r'waste|receptacle|r[ée]cup[ée]rat|\bused toner'),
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


def consumables(rows: list[dict[str, Any]], toner: int = LOW) -> list[dict[str, Any]]:
    """[{name, kind, colour, percent, level}], toners first. Only a toner is judged by its level, and a tray when it is empty
    (not the one fed by hand): for a drum or a waste box, the brands do not agree on what 0 % means."""
    out = []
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
        judged = {'toner': percent <= toner, 'paper': percent == 0 and not HAND_FED.search(name)}.get(kind)
        level = 'unknown' if judged is None else 'warning' if judged else 'ok'
        colour = _find(COLOURS, name) if kind in ('toner', 'drum') else ''
        out.append(dict(name=name, kind=kind, colour=colour, percent=percent, level=level))
    order = ('toner', 'drum', 'waste', 'paper', 'other')
    colours = ('black', 'cyan', 'magenta', 'yellow', '')
    out.sort(key=lambda c: (order.index(c['kind']), colours.index(c['colour'])))
    return out[:MAX_CONSUMABLES]
