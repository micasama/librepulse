"""printer_parts.py - wear parts of a printer: drums, fuser, transfer belt, developer, rollers, maintenance kit, waste box. Two
sources, compared: the levels LibreNMS keeps (table printer_supplies) and the alerts the printer shows on its own screen
(prtAlertTable of the Printer-MIB, RFC 3805). Pure functions.

The brands do not agree on what the level of a part means: what is left, or how worn it is. A part is said to be replaced only
when the printer says so, or when its level was seen going down to 0. A low level nothing explains is « check ».

micasama - GPL-3.0-or-later
"""

from __future__ import annotations

import re
from typing import Any

from . import printers as R

LOW = 10  # % left in a part
MAX_PARTS = 24
MAX_TEXT = 120
STATES = ('fault', 'replace', 'soon', 'check', 'unknown', 'ok')  # the worst first
BAD = ('fault', 'replace')
NO_LIMIT, SOME_LEFT = -1, -3  # raw levels of the Printer-MIB that LibreNMS writes 0 and 50

KINDS = (  # type of the Printer-MIB or words of the description, in this order
    ('waste', r'waste|receptacle|r[ée]ceptacle|r[ée]cup[ée]rat|\bused toner|toner usag|resttoner'),
    ('kit', r'maintenance|\bkit\b|entretien'),
    ('fuser', r'\bfus(er|ing|ion)|fixation|fixing|fixier'),
    ('transfer', r'transfer|\bbelt\b|courroie|\bitb\b'),
    ('roller', r'\broll(er|ers|s)?\b|rouleau|galet'),
    ('drum', r'\bopc\b|drum|tambour|photoconduct|imaging unit|trommel'),
    ('developer', r'd[ée]velop|entwickler'),
)
NOT_PARTS = re.compile(
    r'staple|agraf|heftklammer|stitch|punch|perfor|\bwrap|wax|insert|cover|water|glue|binding|banding', re.I
)

# What the codes of prtAlertCode (IANA-PRINTER-MIB) say of a part: {code: (state, kind)}.
CODES: dict[int, tuple[str, str]] = {
    817: ('soon', 'roller'), 818: ('replace', 'roller'), 819: ('fault', 'roller'),
    1001: ('fault', 'fuser'), 1002: ('fault', 'fuser'), 1003: ('fault', 'fuser'), 1004: ('fault', 'fuser'),
    1107: ('soon', 'waste'), 1108: ('soon', 'waste'), 1109: ('replace', 'waste'), 1110: ('replace', 'waste'),
    1111: ('soon', 'drum'), 1112: ('replace', 'drum'), 1113: ('soon', 'developer'), 1114: ('replace', 'developer'),
    1125: ('soon', 'waste'), 1126: ('replace', 'waste'),
    1331: ('soon', 'roller'), 1332: ('replace', 'roller'), 1333: ('fault', 'roller'),
}  # fmt: skip
# Codes any unit of the printer may use: they count only when the part is known, from its number or from the text.
ANY_UNIT = {
    10: 'soon', 11: 'replace', 12: 'soon', 13: 'replace', 14: 'soon', 15: 'replace', 16: 'soon', 17: 'replace',
    29: 'fault', 30: 'fault', 33: 'fault', 35: 'fault', 36: 'fault', 37: 'fault', 38: 'fault',
    1010: 'soon', 1011: 'replace', 1122: 'soon', 1123: 'replace', 1131: 'fault',
}  # fmt: skip
VAGUE = (1, 2)  # other, unknown: many brands say it all in the text
MARKER_SUPPLIES = 11  # prtAlertGroup: the alert carries the number of the supply
SOON = re.compile(r'\bsoon\b|\bnear|almost|\blow\b|bient[oô]t|presque|prochainement|pr[ée]par|prepare|\bbald\b', re.I)
REPLACE = re.compile(
    r'replac|remplac|chang(e|er|ez)\b|end of life|life (is )?(over|end)|fin de vie|worn|usée?\b|\bfull\b|plein|ersetz',
    re.I,
)
FAULT = re.compile(r'fail|fault|defect|d[ée]fect|d[ée]faut|d[ée]faill|\berr(or|eur)|panne', re.I)

Part = dict[str, Any]
Alert = dict[str, Any]  # {group, index, code, text}


def kind_of(*texts: str) -> str:
    return R._find(KINDS, *texts)


def _state_of_text(text: str) -> str:
    known = next((s for s, rx in (('fault', FAULT), ('replace', REPLACE)) if rx.search(text)), '')
    if known != 'fault' and SOON.search(text) and (known or re.search(r'\blife\b|\bvie\b', text, re.I)):
        return 'soon'
    return known


def _level(kind: str, percent: int, raw: int | None, box: dict[str, int], waste: int) -> tuple[int | None, str]:
    """(% left or None, state) of a part from its level alone."""
    if raw is not None and raw < 0:
        return None, 'ok' if raw in (NO_LIMIT, SOME_LEFT) else 'unknown'
    left = R.room_left(box)
    if left is None:
        return None, 'check' if percent == 0 and kind != 'waste' else 'unknown'
    if left > (waste if kind == 'waste' else LOW):
        return left, 'ok'
    # a waste box follows the standard until it shows the contrary (printers.py); the others must have been seen going down
    if kind != 'waste' and box['trend'] == 0:
        return None, 'check'
    return left, 'replace' if left == 0 else 'soon'


def parts(
    rows: list[dict[str, Any]],
    boxes: dict[str, dict[str, int]],
    levels: dict[str, int] | None = None,
    alerts: list[Alert] | None = None,
    waste: int = R.WASTE_LOW,
) -> list[Part]:
    """[{name, kind, colour, left_percent, percent, state, message}], the worst first. rows: printer_supplies; boxes: what is
    remembered of each part, brought up to date here (the waste boxes were by printers.consumables()); levels: raw levels
    {supply_index}; message: what the printer says, '' when it says nothing."""
    out: list[Part] = []
    by_index: dict[str, Part | None] = {}
    read: dict[str, int] = {}
    for r in rows:
        percent, kind_lnms = r.get('supply_current'), r.get('supply_type') or ''
        name = re.sub(r'\s+', ' ', r.get('supply_descr') or '').strip()[:MAX_TEXT]
        index = str(r.get('supply_index') or '')
        if re.fullmatch(r'input', kind_lnms, re.I):
            continue
        by_index[index] = None  # known, and not a part unless what follows says so
        in_toner = R._find(R.KINDS, kind_lnms) == 'toner'
        kind = kind_of(name) if in_toner else kind_of(kind_lnms, name)
        # « other » says nothing, a toner is no wear part, and staples are bought like paper
        if in_toner and kind not in ('waste', 'drum') or not kind and (R._find(R.KINDS, name) == 'toner' or not name):
            continue
        if not kind and NOT_PARTS.search(f'{kind_lnms} {name}') or percent is None or int(percent) < 0:
            continue
        percent, raw = min(100, int(percent)), (levels or {}).get(index)
        read[name] = read.get(name, 0) + 1
        key = name if read[name] == 1 else f'{name}#{read[name]}'
        if key not in boxes or (kind != 'waste' and (raw is None or raw >= 0)):
            boxes[key] = R.follow(boxes.get(key), percent)
        left, state = _level(kind, percent, raw, boxes[key], waste)
        part = dict(
            name=name, kind=kind or 'other', colour=R._find(R.COLOURS, name), left_percent=left,
            percent=None if raw is not None and raw < 0 else percent, state=state, message='',
        )  # fmt: skip
        by_index[index] = part
        out.append(part)
    for alert in alerts or []:
        _add_alert(out, by_index, alert)
    out.sort(key=lambda p: STATES.index(p['state']))
    return out[:MAX_PARTS]


def _add_alert(out: list[Part], by_index: dict[str, Part | None], alert: Alert) -> None:
    text = re.sub(r'\s+', ' ', alert['text']).strip()[:MAX_TEXT]
    code, index = alert['code'], str(alert['index'])
    numbered = alert['group'] == MARKER_SUPPLIES and index in by_index
    part = by_index[index] if numbered else None
    if numbered and part is None:
        return  # a toner, staples
    state, kind = CODES.get(code, ('', ''))
    if not state:
        kind = part['kind'] if part else kind_of(text)
        if not kind:
            return
        state = ANY_UNIT.get(code, '') or (_state_of_text(text) if code in VAGUE else '')
    if not state:
        return
    if part is None:
        colour = R._find(R.COLOURS, text)
        same = [p for p in out if p['kind'] == kind and (not colour or p['colour'] in ('', colour))]
        part = same[0] if len(same) == 1 else None
    if part is None:
        if any(p['message'] == text and p['kind'] == kind for p in out):
            return
        colour = R._find(R.COLOURS, text)
        part = dict(name='', kind=kind, colour=colour, left_percent=None, percent=None, state=state, message=text)
        out.append(part)
        return
    # what the printer says goes before a figure that needed to be explained
    if part['state'] in ('check', 'unknown') or STATES.index(state) < STATES.index(part['state']):
        part['state'] = state
    if not part['message'] or part['state'] == state:
        part['message'] = text


def reasons(found: list[Part], waste_told: bool) -> list[tuple[str, str, list[str]]]:
    """What the parts add to the reasons to look at the printer. waste_told: the reason « waste_toner » is already there."""
    names = [
        p['name'] or p['message'] for p in found if p['state'] in BAD and not (waste_told and p['kind'] == 'waste')
    ]
    return [('worn_part', 'warning', names)] if names else []
