"""chassis.py - what the front of a switch looks like: how many RJ45 ports, and which numbers are cages, for any model.

LibreNMS does not say what a port is physically. In order of trust:
1. the tables of models that hide something (combo ports, cages with their own numbers, names that tell a speed and not
   a socket);
2. the model name, which nearly always counts the ports ("48G CL4 PoE 4SFP56", "X440G2-48p-10G4");
3. the port names ("Ten-GigabitEthernet1/0/49"), and what is measured on the ports: PoE is always copper, an optical
   module is always in a cage, 25 Gb/s and more is always a cage;
4. the usual sizes: 8, 16, 24 or 48 copper ports, then cages.

A new model needs nothing here as long as 1 to 4 give the right answer (tests/engine/test_chassis.py).

micasama - GPL-3.0-or-later
"""

from __future__ import annotations

import re
from typing import Any, NamedTuple

# ProCurve/Aruba models whose names do not tell everything: (model, numbered copper ports, combo ports, separate cages).
# Combo port ("dual personality"): an RJ45 socket and an SFP cage under the same number, one of them in use at a time.
MODEL_LAYOUTS = [
    (r'2810-24G|J9021A', 24, range(21, 25), 0),
    (r'2810-48G|J9022A', 48, range(45, 49), 0),
    (r'2824|J4903A', 24, range(21, 25), 0),
    (r'2848|J4904A', 48, range(45, 49), 0),
    (r'2510G-24|J9279A', 24, range(21, 25), 0),
    (r'2510G-48|J9280A', 48, range(45, 49), 0),
    (r'2510-24|J9019[AB]', 26, range(25, 27), 0),
    (r'2520G-24|J9298A|J9299A', 24, range(21, 25), 0),
    (r'2520-24|J9138A', 26, range(25, 27), 0),
    (r'2520-8|J9137A', 10, range(9, 11), 0),
    (r'2530-8G|J9774A|J9777A', 10, range(9, 11), 0),
    (r'2626|J4900[ABC]|J8164A', 26, range(25, 27), 0),
    (r'2650|J4899[ABC]|J8165A', 50, range(49, 51), 0),
    (r'2910al-24G|J914[57]A', 24, range(21, 25), None),
    (r'2910al-48G|J914[68]A', 48, range(45, 49), None),
    (r'2920-24G|J972[68]A', 24, range(21, 25), None),
    (r'2920-48G|J972[79]A', 48, range(45, 49), None),
    (r'3500yl-24G|J8692A', 24, range(21, 25), None),
    (r'3500yl-48G|J8693A', 48, range(45, 49), None),
    (r'2900-24G|J9049A', 24, range(21, 25), None),
    (r'2900-48G|J9050A', 48, range(45, 49), None),
    (r'2610-24|J908[567]A', 26, (), 2),
    (r'2610-48|J908[89]A', 50, (), 2),
    (r'2620-24|J962[345]A', 26, (), 2),
    (r'2620-48|J962[67]A', 50, (), 2),
    (r'2530-24G|J9773A|J9776A|J9856A', 24, (), 4),
    (r'2530-48G|J9772A|J9775A|J9853A|J9855A', 48, (), 4),
    (r'2530-8|J9780A|J9783A', 10, range(9, 11), 0),
    (r'2530-24|J9779A|J9782A', 26, (), 2),
    (r'2530-48|J9778A|J9781A', 50, (), 2),
    (r'2930F-24G|JL253A|JL255A|JL259A|JL261A', 24, (), 4),
    (r'2930F-48G|JL254A|JL256A|JL260A|JL262A', 48, (), 4),
    (r'1920-8G|JG92[01]A|JG922A', 8, (), 2),
    (r'1920-16G|JG923A', 16, (), 4),
    (r'1920-24G|JG924A|JG925A', 24, (), 4),
    (r'1920-48G|JG927A|JG928A', 48, (), 4),
    (r'6[01]00 12G', 14, (), 2),  # Aruba CX: 12 PoE ports, 2 more copper ports, 2 cages
]
MODEL_LAYOUTS = [
    (re.compile(r'(?<![\w-])(' + m + r')(?![\w])', re.I), cu, frozenset(mx), cg) for m, cu, mx, cg in MODEL_LAYOUTS
]

# -- models of other brands whose name, or port names, say the wrong thing or nothing ------------------------------------
# (model, sockets in the order of the port numbers; {} = number captured in the model). Only what the general rule below
# gets wrong. Sources: data sheets and installation guides of each vendor, and the switches recorded in the tests of
# LibreNMS for the numbering.
MODEL_SOCKETS = {
    'cisco': [
        # ports named by their speed: TenGigabitEthernet1/0/1 is copper on multigigabit models
        (r'C9\d{3}[A-Z]*-(24|48)(?:[UH]XM?|UN|HXN|UXG|PXG)', '{} rj45'),  # C9300-48UXM, C9300X-48HX, C9200L-24PXG-4X
        (r'C3[68]50-(?:8X|12X)?(24|48)X?U', '{} rj45'),  # WS-C3850-24XU, WS-C3850-12X48U, WS-C3650-8X24UQ
        (r'CBS350-(24|48)XT(?!S)|SX[35]50X-(24|52)(?!F)', '{} rj45'),  # 10GBASE-T
        # fibre ports named GigabitEthernet
        (r'C(?:9300|3850|3750[GX]?|3560[EX]?)-(12|24|48)S(?![A-Z])', '{} sfp'),
        # Nexus: every port is Ethernet1/x
        (r'93180YC', '48 sfp28, 6 qsfp28'), (r'93240YC', '48 sfp28, 12 qsfp28'), (r'93360YC', '96 sfp28, 12 qsfp28'),
        (r'93108TC', '48 rj45, 6 qsfp28'), (r'93216TC', '96 rj45, 12 qsfp28'),
        (r'C9?(?:348|2348)GC', '48 rj45, 4 sfp28, 2 qsfp28'), (r'C9336C', '36 qsfp28'), (r'C9332C', '32 qsfp28, 2 sfp+'),
        (r'C9372PX|C3172PQ|C5672UP', '48 sfp+, 6 qsfp'), (r'C9372TX|C3172TQ', '48 rj45, 6 qsfp'),
        (r'C3048', '48 rj45, 4 sfp+'), (r'C3064PQ', '48 sfp+, 4 qsfp'),
    ],
    'netgear': [
        (r'M4300-28G', '26 rj45, 2 sfp+'), (r'M4300-52G', '50 rj45, 2 sfp+'),  # the last two copper ports: 10GBASE-T
        (r'M4350-24F4X', '24 sfp, 4 sfp+'),
    ],
    'dell': [
        (r'N4032(?!F)', '24 rj45'), (r'N4064(?!F)', '48 rj45'), (r'N3024E?F', '24 sfp'),  # Te1/0/1 is 10GBASE-T, Gi1/0/1 SFP
        (r'E3224F', '24 sfp, 4 sfp+, 2 qsfp28'), (r'[EN]3248(?:P|TE)-?ON|[EN]3248(?:P|TE)$', '48 rj45, 4 sfp+, 2 qsfp28'),
        (r'[EN]3248PXE', '48 rj45, 4 sfp28, 2 qsfp28'),
        (r'S4128F', '24 sfp+, 2 qsfp28, 4 sfp+'), (r'S4128T', '24 rj45, 2 qsfp28, 4 rj45'),
        (r'S4048T', '48 rj45, 6 qsfp'), (r'S3048', '48 rj45, 4 sfp+'),
        (r'S5212F', '12 sfp28, 3 qsfp28'), (r'S5224F', '24 sfp28, 4 qsfp28'), (r'S5248F', '48 sfp28, 8 qsfp28'),
        (r'S5232F', '32 qsfp28, 2 sfp+'), (r'S5296F', '96 sfp28, 8 qsfp28'),
    ],
    'juniper': [(r'EX4600', '24 sfp+, 4 qsfp'), (r'EX4400-48F', '36 sfp, 12 sfp+'), (r'EX45[05]0-(32|40)F', '{} sfp+')],
    'ubiquiti': [
        (r'(?:US|ES|EdgeSwitch)[- ]16[- ]?XG', '12 sfp+, 4 rj45'), (r'\bES-10XP?\b|EdgeSwitch 10XP?', '8 rj45, 2 sfp'),
        (r'USW[- ]Pro[- ]Aggregation', '28 sfp+, 4 sfp28'), (r'USW[- ]Aggregation', '8 sfp+'),
        (r'^(?:USW?|ES|EdgeSwitch)[- ].*?\b(8|16|24|48)\b', '{} rj45'),
    ],
    'allied': [
        (r'x950-28XTQ', '24 rj45, 4 qsfp'), (r'x950-52XTQ', '48 rj45, 4 qsfp'),
        (r'x950-28XSQ', '24 sfp+, 4 qsfp'), (r'x950-52XSQ', '48 sfp+, 4 qsfp'),
        (r'x550-18XTQ', '16 rj45, 2 qsfp'), (r'x550-18XSQ', '16 sfp+, 2 qsfp'), (r'x550-18XSPQ', '8 rj45, 8 sfp+, 2 qsfp'),
        (r'x930-28GSTX', '24 rj45, 4 sfp+'), (r'x220-28GS', '28 sfp'),
        (r'(?:x510|x530|x930|GS980MX?)L?-28[GD]', '24 rj45, 4 sfp+'), (r'(?:x510|x530|x930)L?-52[GD]', '48 rj45, 4 sfp+'),
        (r'x2[23]0L?-10G', '8 rj45, 2 sfp'), (r'x2[23]0L?-18G', '16 rj45, 2 sfp'),
        (r'x2[23]0L?-28G', '24 rj45, 4 sfp'), (r'x2[23]0L?-52G', '48 rj45, 4 sfp'),
    ],
}  # fmt: skip

# -- model names ------------------------------------------------------------------------------------------------------
Groups = list[tuple[int, str]]  # [(number of ports, medium)] in the order of the port numbers

# words that name a cage in a model or its description, most precise first
CAGE_WORDS = (
    (re.compile(r'qsfp(28|56|-dd)|qs28', re.I), 'qsfp28'),
    (re.compile(r'qsfp|qs\+', re.I), 'qsfp'),
    (re.compile(r'sfp56', re.I), 'sfp56'),
    (re.compile(r'sfp28', re.I), 'sfp28'),
    (re.compile(r'sfp\+|sfp/sfp\+|\bxg$', re.I), 'sfp+'),
    (re.compile(r'sfp', re.I), 'sfp'),
)
# "48-port 1GbE Class 4 PoE and 4-port SFP56", "48p 25G SFP/SFP+/SFP28 8p 100G QSFP+/QSFP28"
PORT_PHRASE = re.compile(r'\b(\d{1,3})(?:[- ]?ports?|p)\b(.*?)(?=\b\d{1,3}(?:[- ]?ports?|p)\b|$)', re.I)
# "JetStream 48-Port Gigabit L2 Managed Switch with 4 SFP Slots": copper ports, then cages
WITH_CAGES = re.compile(r'\b(\d{1,3})[- ]?ports?\b(.*?)\bwith (\d{1,2}) (?:[\w/]+ )?(Q?SFP\w*\+?)', re.I)
# "24G PoE+ 4SFP+", "48SR5 CL6 PoE 4SFP56", "40XG-2QSFP+": count and kind in one word
COUNTED = re.compile(
    r'(?<![\w.+])(8|10|12|16|24|32|40|48)(?:G|SR\d*|XGT?)(?![\w])|(?<![\w.])(\d{1,2})(Q?SFP\w*\+?|QS28|QS\+)', re.I
)
# letters after a number of ports, by family; any other letters (t, p, w, mw, fp...) are copper
LETTERS = {
    'extreme': {'x': 'sfp+', 'xe': 'sfp+', 's': 'sfp+', 'se': 'sfp+', 'sf': 'sfp+', 'f': 'sfp', 'fx': 'sfp',
                'y': 'sfp28', 'ye': 'sfp28', 'q': 'qsfp', 'c': 'qsfp28', 'ce': 'qsfp28'},
    'aruba': {'y': 'sfp28', 'c': 'qsfp28', 'xf': 'sfp+'},
    'juniper': {'cd': 'qsfp28', 'f': 'sfp', 'g': 'sfp', 's': 'sfp+', 'x': 'sfp+', 'y': 'sfp28', 'q': 'qsfp', 'c': 'qsfp28'},
    'netgear': {'f': 'sfp+', 'xf': 'sfp+', 'v': 'sfp28', 'c': 'qsfp28'},
    'netgear M42': {'f': 'sfp', 'xf': 'sfp+'},  # M4250-10G2F: same letter, slower cage
}  # fmt: skip
EXTREME_UPLINKS = re.compile(r'(10|25)?G(?:E|igE)?(\d)', re.I)  # -10G4, -GE4: speed, then number of cages
# number of copper ports only
COPPER_HINTS = (
    re.compile(r'-C?\d{3,4}[A-Z]*-(8|12|16|24|48)[A-Z]'),  # Cisco WS-C2960X-48FPD-L, C9300-24P
    re.compile(r'\b(8|12|16|24|48)[- ]?[Pp]ort'),  # "24-Port", "48 Port"
    re.compile(r'\d{3,4}[A-Za-z\d]*-(8|10|12|16|24|48)(?=[-A-Za-z]|$)'),  # ICX7150-48P, A3600-24-PoE+, M4250-10G2F...
)
TOTAL_HINT = re.compile(r'\d-(26|28|50|52|54)(?![\d.])')  # S5120-52C, SG350-28: every port, cages included


def _cage(text: str) -> str | None:
    return next((medium for rx, medium in CAGE_WORDS if rx.search(text)), None)


def _lettered(model: str, letters: dict[str, str], uplinks: re.Pattern | None) -> Groups:
    """Groups of a name such as X440G2-48p-10G4, 5520-12MW-36W or 8325-48Y8C: its parts after the first one."""
    out: Groups = []
    for part in re.split(r'[-\s]+', model.strip())[1:]:
        uplink = uplinks.fullmatch(part) if uplinks else None
        if uplink:
            medium = {'10': 'sfp+', '25': 'sfp28'}.get(uplink.group(1) or '', 'sfp')
            out.append((int(uplink.group(2)), medium))
        elif re.fullmatch(r'(\d{1,2}[A-Za-z]{1,3}\+?)+', part):
            for count, kind in re.findall(r'(\d{1,2})([A-Za-z]+)', part):
                out.append((int(count), letters.get(kind.lower(), 'rj45')))
        elif out:
            break  # the ports are named together
    return out


def _listed(model: str, family: str) -> Groups:
    """Sockets of a model of MODEL_SOCKETS, else []."""
    for rx, sockets in MODEL_SOCKETS.get(family, ()):
        m = re.search(rx, model or '', re.I)
        if m:
            count = next((x for x in m.groups() if x), '')
            groups = [group.split() for group in sockets.replace('{}', count).split(', ')]
            return [(int(n), medium) for n, medium in groups]
    return []


def model_groups(model: str, family: str = '') -> Groups:
    """What a model name says of its ports; [] when it says nothing."""
    out: Groups = _listed(model, family)
    if out:
        return out
    m = WITH_CAGES.search(model)
    if m and not _cage(m.group(2)):
        return [(int(m.group(1)), 'rj45'), (int(m.group(3)), _cage(m.group(4)) or 'sfp')]
    for m in PORT_PHRASE.finditer(model):
        out.append((int(m.group(1)), _cage(m.group(2)) or 'rj45'))
    if not any(medium != 'rj45' for _, medium in out):
        counted = [
            (int(m.group(1)), 'sfp+' if re.search(r'XG$', m.group(0), re.I) else 'rj45')
            if m.group(1)
            else (int(m.group(2)), _cage(m.group(3)) or 'sfp')
            for m in COUNTED.finditer(model)
        ]
        out = counted or out
    if family in LETTERS and not any(medium != 'rj45' for _, medium in out):
        letters = LETTERS.get(f'{family} {model[:3]}', LETTERS[family])
        out = _lettered(model, letters, EXTREME_UPLINKS if family == 'extreme' else None) or out
    if not out:
        out = next(([(int(m.group(1)), 'rj45')] for m in (rx.search(model) for rx in COPPER_HINTS) if m), [])
    total = None if out else TOTAL_HINT.search(model)
    if total:
        out = [(_usual_size(int(total.group(1))), 'rj45')]
    merged: Groups = []
    for count, medium in out:
        if merged and merged[-1][1] == medium:
            merged[-1] = (merged[-1][0] + count, medium)
        else:
            merged.append((count, medium))
    return merged


def model_layout(model: str, family: str = '') -> tuple[int, frozenset] | None:
    """(numbered copper ports, combo port numbers) of a known ProCurve/Aruba model, else None."""
    if family in MODEL_SOCKETS:  # PowerConnect 2824 is not ProCurve 2824
        return None
    for rx, copper, combo, _ in MODEL_LAYOUTS:
        if rx.search(model or ''):
            return copper, combo
    return None


def has_combo_ports(model: str, family: str = '') -> bool:
    layout = model_layout(model, family)
    return bool(layout and layout[1])


# -- layout of a switch ------------------------------------------------------------------------------------------------
SPEED_CAGES = ((1e11, 'qsfp28'), (4e10, 'qsfp'), (2.5e10, 'sfp28'), (1e10, 'sfp+'))
MODULE_PORTS = 8  # no stack member has fewer ports: 2/1 to 2/4 next to 1/1 to 1/48 is an uplink module
LINE_CARD_PORTS = 12  # a second slot with that many ports is a line card of a chassis, not an uplink module


class Layout(NamedTuple):
    members: dict[int, int]  # {member: copper ports}
    recognised: bool  # False when the usual sizes had to be used: the model is worth reporting


def _usual_size(highest: int) -> int:
    """Copper ports of a switch whose copper-looking names go up to `highest`, the last ones being cages."""
    for size, most in ((8, 10), (16, 18), (24, 30), (48, 56)):
        if size < highest <= most:
            return size
    return highest


def _line_cards(ports: list[dict[str, Any]]) -> None:
    """Chassis whose names are chassis/slot/port: each line card is drawn as a member."""
    if len({p['member'] for p in ports}) != 1:
        return
    sizes: dict[int, int] = {}
    for p in ports:
        sizes[p['slot']] = sizes.get(p['slot'], 0) + 1
    if sum(1 for n in sizes.values() if n >= LINE_CARD_PORTS) > 1:
        for p in ports:
            p['member'], p['slot'] = p['slot'], 0


def _uplink_modules(ports: list[dict[str, Any]]) -> None:
    """Extreme VOSS names slot/port: 1/x is the switch, 2/x its uplink module, not a second member."""
    first = [p for p in ports if p['member'] == 1]
    for member in {p['member'] for p in ports} - {1}:
        mine = [p for p in ports if p['member'] == member]
        if len(mine) < MODULE_PORTS <= len(first) and all(re.fullmatch(r'\d+/\d+', p['name']) for p in mine):
            for p in mine:
                p['member'], p['slot'] = 1, member


def _one_uplink_module(ports: list[dict[str, Any]]) -> None:
    """Cisco IOS-XE lists the ports of every module that fits in the uplink slot (Gi1/1/1-4, Te1/1/1-8, Fo1/1/1-2): only
    the module in place is drawn, told by its ports that are up or described, else the one with the most ports."""
    slots: dict[tuple[int, int], dict[str, list]] = {}
    for p in ports:
        if re.match(r'[a-z]+\d+/1/\d+$', p['name'], re.I):
            kind = re.match(r'[a-z]+', p['name'], re.I).group(0)
            slots.setdefault((p['member'], p['slot']), {}).setdefault(kind, []).append(p)
    for kinds in slots.values():
        numbers = [p['number'] for mine in kinds.values() for p in mine]
        if len(set(numbers)) == len(numbers):
            continue
        used = [k for k, mine in kinds.items() if any(p['oper_status'] == 'up' or p.get('description') for p in mine)]
        kept = used or [max(kinds, key=lambda k: len(kinds[k]))]
        absent = {p['port_id'] for k, mine in kinds.items() if k not in kept for p in mine}
        ports[:] = [p for p in ports if p['port_id'] not in absent]


def _as_listed(ports: list[dict[str, Any]], groups: Groups) -> bool:
    """Gives each port of the main slot the socket the table says, whatever its name; False when the numbers say that
    this member is another model."""
    slots = [p['slot'] for p in ports]
    mine = [p for p in ports if p['slot'] == max(set(slots), key=slots.count)]
    sockets = [medium for count, medium in groups for _ in range(count)]
    numbers = {p['number'] for p in mine}
    kinds = {(p['number'], re.match(r'[a-z]*', p['name'].lower()).group(0)) for p in mine}  # Gi1/0/1 and Te1/0/1
    if len(kinds) != len(numbers) or max(numbers) > len(sockets) or len(numbers) <= groups[0][0] * 0.6:
        return False
    for p in mine:
        p['medium'] = sockets[p['number'] - 1]
    return True


def _named_cages(ports: list[dict[str, Any]], groups: Groups) -> None:
    """Juniper names every cage above 10 Gb/s et-: its speed, or the model, tells a QSFP28 from a QSFP or an SFP28."""
    sockets = [medium for count, medium in groups for _ in range(count)]
    for p in ports:
        if p['medium'] == 'qsfp' and p['name'].startswith('et-'):
            by_model = sockets[p['number'] - 1] if p['slot'] == 0 and p['number'] <= len(sockets) else ''
            by_speed = {25e9: 'sfp28', 100e9: 'qsfp28'}.get(p['speed_bps'], 'qsfp')
            p['medium'] = by_model if by_model.startswith('qsfp') else by_speed


def _cage_from_speed(ports: list[dict[str, Any]], default: str) -> str:
    """Kind of a row of cages whose names say nothing: the fastest one that is up tells."""
    fastest = max((p['speed_bps'] or 0 for p in ports if p['oper_status'] == 'up'), default=0)
    return next((medium for speed, medium in SPEED_CAGES if fastest >= speed), default)


def _lanes(medium: str) -> int:
    """Extreme numbers each of the four lanes of a QSFP cage: X590-24x-1q-2c goes up to port 36."""
    return 4 if medium.startswith('qsfp') else 1


def _fits(groups: Groups, highest: int, alone: bool) -> bool:
    """A stack may mix models while LibreNMS only names one: does this model describe this member?"""
    if not groups:
        return False
    first, total = groups[0][0], sum(count for count, _ in groups)
    if len(groups) == 1:
        return highest <= total or not alone and highest <= total + 8 or alone and _usual_size(highest) == total
    return highest <= total + 8 and (alone or highest > first * 0.6)


def lay_out(
    ports: list[dict[str, Any]],
    model: str,
    family: str,
    combo_media: dict[str, str],
    caged: set[int],
    made_for: dict[int, float] | None = None,
) -> Layout:
    """Decides, member by member, how many copper ports the faceplate has, what each cage is, and the medium in use on
    combo ports. Changes `ports` in place (member, medium, mixed_medium; ports of an uplink module that is not there are
    removed).

    `combo_media`: {ifIndex: 'fiber' | 'copper'} read by SNMP (MAU-MIB); `caged`: port_id of the ports where LibreNMS
    reads an optical module; `made_for`: {port_id: speed the switch announces for the socket, up or not}."""
    made_for = made_for or {}
    if family == 'cisco':
        _one_uplink_module(ports)
    _line_cards(ports)
    _uplink_modules(ports)
    known, groups = model_layout(model, family), model_groups(model, family)
    listed = bool(_listed(model, family))
    if ports and max(p['number'] for p in ports) >= sum(n * _lanes(medium) for n, medium in groups) > 0:
        groups = [(n * _lanes(medium), medium) for n, medium in groups]
    members, recognised = {}, True
    numbers = sorted({p['member'] for p in ports})
    for member in numbers:
        mine = [p for p in ports if p['member'] == member]
        exact = listed and _as_listed(mine, groups)
        _named_cages(mine, groups)
        # copper ports of another slot than the main one (extension module, Cisco Gi1/1/x): drawn as cages
        slots = [p['slot'] for p in mine if p['medium'] == 'rj45']
        main = max(set(slots), key=slots.count) if slots else 0
        module = [p for p in mine if p['medium'] == 'rj45' and p['slot'] != main]
        kind = _cage_from_speed(module, 'sfp')
        for p in module:
            p['medium'] = kind
        plain = [p for p in mine if p['medium'] == 'rj45']  # their name says nothing of the socket
        highest = max((p['number'] for p in plain), default=0)
        combo = known[1] if known else frozenset()
        from_model = exact or bool(plain) and (known is not None or _fits(groups, highest, len(numbers) == 1))
        if known and plain:
            copper, cages = known[0], [medium for _, medium in groups if medium != 'rj45'][-1:]
        elif from_model:
            if exact:
                plain = [p for p in plain if p['port_id'] in caged]  # sockets already known, but for a module in copper
            copper = groups[0][0] if groups[0][1] == 'rj45' else 0
            cages = [medium for count, medium in groups if medium != 'rj45' for _ in range(count)]
        else:
            copper, cages = _guess(plain, highest, caged), []
            recognised = recognised and copper == highest
        beyond = [] if exact else [p for p in plain if p['number'] > copper]
        default = cages[-1] if cages else _cage_from_speed(beyond, 'sfp')
        for p in beyond:
            rank = p['number'] - copper - 1
            announced = _cage_from_speed([dict(speed_bps=made_for.get(p['port_id'], 0), oper_status='up')], default)
            p['medium'] = cages[rank] if rank < len(cages) else announced
        for p in plain:
            if p['medium'] != 'rj45':
                continue
            if p['number'] in combo:
                p['mixed_medium'] = combo_media.get(str(p['if_index'])) or ('fiber' if p['port_id'] in caged else None)
            elif p['port_id'] in caged and not p['poe']:
                if from_model:
                    p['mixed_medium'] = 'fiber'  # a module where the model announces copper: a combo port
                else:
                    p['medium'] = _cage_from_speed([p], 'sfp')
        members[member] = copper
    return Layout(members, recognised)


def _guess(plain: list[dict[str, Any]], highest: int, caged: set[int]) -> int:
    """Copper ports of a member whose model says nothing."""
    powered = max((p['number'] for p in plain if p['poe']), default=0)  # PoE: copper for sure
    copper = max(_usual_size(highest), powered)
    low_up = [p for p in plain if p['number'] <= copper and p['oper_status'] == 'up']
    modules = sum(1 for p in low_up if p['port_id'] in caged)
    if not powered and modules > 1 and modules == len(low_up):
        return 0  # nothing but optical modules: a fibre switch
    return copper
