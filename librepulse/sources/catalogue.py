"""catalogue.py - the ports of the devices LibrePulse has no drawing for, from the NetBox device type library.

librepulse/device-catalogue.json.gz is made by tools/build-catalogue.py and comes with LibrePulse, for servers without
Internet. « Paramètres > Façades » may put a newer one in the state folder (downloaded or imported): the newest is used.
That file comes from outside: size limited, every value checked, what is wrong refuses the whole file.

It is only a fallback: the interface uses it when it has no drawing of its own and nobody chose one. The library says how
many ports a device has, their names and their kinds, never where they are.

micasama - GPL-3.0-or-later
"""

from __future__ import annotations

import dataclasses
import json
import os
import re
import zlib
from typing import Any

SHIPPED = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'device-catalogue.json.gz')
FILE = 'device-catalogue.json.gz'  # in the state folder
ADDRESS = 'https://raw.githubusercontent.com/micasama/librepulse/main/librepulse/device-catalogue.json.gz'
MAX_PACKED, MAX_BYTES = 1_500_000, 24_000_000
MAX_MODELS, MAX_SOCKETS = 60_000, 60  # a box with more ports is a chassis with line cards: not drawn
KINDS = ('rj45', 'sfp', 'sfp+', 'sfp28', 'qsfp', 'mgmt')

# brand of LibrePulse (firewalls.py, equipment.py) -> makers of the library, when the name is not the same
MAKERS = {
    'paloalto': ('Palo Alto Networks',),
    'pfsense': ('Netgate',),
    'opnsense': ('Deciso', 'OPNsense'),
    'checkpoint': ('Check Point',),
    'hpe': ('HPE', 'HP'),
    'hp': ('HP', 'HPE'),
    'aruba': ('HPE',),
    'junipernetworks': ('Juniper',),
    'extreme': ('Extreme Networks',),
    'alcatellucententerprise': ('Alcatel-Lucent',),
}


class CatalogueError(ValueError):
    """What is wrong with a file: too_large | format | older."""


@dataclasses.dataclass
class Catalogue:
    date: str
    makers: dict[
        str, list[list[Any]]
    ]  # {plain name of the maker: [[model, part number, units, supplies, radio, groups]]}
    imported: bool = False

    @property
    def count(self) -> int:
        return sum(len(models) for models in self.makers.values())


def plain(text: str) -> str:
    """« C9300-48P », « c9300 48p » -> c930048p; the + of PoE+ and SFP+ counts."""
    return re.sub(r'[^a-z0-9]', '', text.lower().replace('+', 'p'))


def read(packed: bytes) -> Catalogue:
    """The catalogue in the content of a file, or CatalogueError."""
    if len(packed) > MAX_PACKED:
        raise CatalogueError('too_large')
    unpack = zlib.decompressobj(31)
    try:
        raw = unpack.decompress(packed, MAX_BYTES + 1)
        if len(raw) > MAX_BYTES:
            raise CatalogueError('too_large')
        doc = json.loads(raw)
    except (zlib.error, ValueError, RecursionError) as err:
        raise err if isinstance(err, CatalogueError) else CatalogueError('format') from None
    if not isinstance(doc, dict) or doc.get('format') != 1 or not isinstance(doc.get('makers'), dict):
        raise CatalogueError('format')
    date = doc.get('date')
    if not isinstance(date, str) or not re.fullmatch(r'20\d\d-[01]\d-[0-3]\d', date):
        raise CatalogueError('format')
    makers: dict[str, list[list[Any]]] = {}
    for maker, models in doc['makers'].items():
        if not isinstance(models, list) or not all(_valid(m) for m in models):
            raise CatalogueError('format')
        makers.setdefault(plain(maker), []).extend(models)
    found = Catalogue(date, makers)
    if not 0 < found.count <= MAX_MODELS:
        raise CatalogueError('format')
    return found


def _valid(m: Any) -> bool:
    if not isinstance(m, list) or len(m) != 6:
        return False
    model, part, units, supplies, radio, groups = m
    return (
        isinstance(model, str) and 0 < len(model) <= 200 and isinstance(part, str) and len(part) <= 200
        and isinstance(units, (int, float)) and 0 <= units <= 60
        and isinstance(supplies, int) and 0 <= supplies <= 100 and radio in (0, 1)
        and isinstance(groups, list)
        and all(
            isinstance(g, list) and len(g) == 2 and g[0] in KINDS and isinstance(g[1], str) and len(g[1]) <= 60_000
            for g in groups
        )
    )  # fmt: skip


def load(state_dir: str) -> Catalogue | None:
    """The newest of the two files; None when neither can be read."""
    found = []
    for path, imported in ((SHIPPED, False), (os.path.join(state_dir, FILE), True)):
        try:
            with open(path, 'rb') as f:
                found.append(dataclasses.replace(read(f.read(MAX_PACKED + 1)), imported=imported))
        except (OSError, CatalogueError):
            continue
    return max(found, key=lambda c: (c.date, c.imported), default=None)


def save(state_dir: str, packed: bytes) -> Catalogue:
    """Checks the content of a file, then puts it in the state folder; CatalogueError when it is wrong or older than the
    file that comes with LibrePulse."""
    found = read(packed)
    with open(SHIPPED, 'rb') as f:
        if found.date < read(f.read()).date:
            raise CatalogueError('older')
    path = os.path.join(state_dir, FILE)
    with open(f'{path}.tmp', 'wb') as f:
        f.write(packed)
    os.replace(f'{path}.tmp', path)
    return found


# ------------------------------------------------------------------------------------------------ one model
def find(catalogue: Catalogue | None, brand: str, text: str, ports: int = 0) -> dict[str, Any] | None:
    """The box of a model named by LibreNMS, or None when it is not known for sure: {model, units, supplies, radio,
    sockets [{kind, names}]}. `ports`: physical ports LibreNMS reads; a definition with far fewer is not this device."""
    if not catalogue or not brand or len(plain(text)) < 3:
        return None
    makers = [plain(m) for m in MAKERS.get(plain(brand), (brand,))]
    models = [m for maker in makers for m in catalogue.makers.get(maker, ())]
    # versions at the end: « CBS220-48T-4X V03 », « DGS-3000-28X Rev. B1 »
    text = re.sub(r'\s+(V\d\d|Rev\.? ?\w+)$', '', text.strip(), flags=re.I)
    text = re.sub(r'^FGT[ _-]?(?=\d)', 'FG-', text)  # FortiGate, as the box writes it: « FGT_30E »
    for test in (_by_part, _by_name, _by_beginning):
        found = test(models, text)
        if found:
            break
    else:
        return None
    boxes = {json.dumps(m[2:]) for m in found}
    if len(boxes) > 1:  # several variants with other ports: nothing says which one it is
        return None
    model, _, units, supplies, radio, groups = found[0]
    count = sum(names.count(',') + 1 for _, names in groups)
    if not count or count > MAX_SOCKETS or ports > 2 * count:
        return None
    return dict(
        model=model, units=units, supplies=min(supplies, 4), radio=bool(radio),
        sockets=[dict(kind=kind, names=names.split(',')) for kind, names in groups],
    )  # fmt: skip


def _by_part(models: list, text: str) -> list:
    words = {plain(w) for w in re.split(r'[\s/()]+', text)}
    return [m for m in models if len(plain(m[1])) >= 5 and re.search(r'\d', m[1]) and plain(m[1]) in words]


def _names(m: list) -> set[str]:
    """The model as it is written, without the words before its first number (« Catalyst », « SG6200 » -> 6200)."""
    model = plain(m[0])
    short = re.sub(r'^sg(?=\d{4,5}r?$)', '', model)  # Check Point: LibreNMS says « Check Point 6200 »
    last = plain(m[0].split(' ', 1)[-1])
    return {model, short} | ({last} if re.search(r'\d{3}', last) else set())


def _asked(text: str) -> set[str]:
    words = re.sub(r'^(check point|cp|cisco|juniper|sonicwall|watchguard|fortinet|sophos)\s+', '', text, flags=re.I)
    return {plain(text), plain(words)}


def _by_name(models: list, text: str) -> list:
    asked = _asked(text)
    return [m for m in models if asked & _names(m)]


def _by_beginning(models: list, text: str) -> list:
    """« ISR4321/K9 », « SRX345-DUAL-AC », « ASA5516 »: the same name up to a separator, one longer than the other."""
    asked = [t.lower() for t in {text, re.sub(r'^\S+ ', '', text)}]

    def starts(long: str, short: str) -> bool:
        return len(plain(short)) >= 5 and re.search(r'\d{3}', short) is not None and long.startswith(short) and (
            not long[len(short) :][:1].isalnum()
        )  # fmt: skip

    def fits(m: list) -> bool:
        names = [n.lower() for n in (m[0], m[1]) if n]
        return any(starts(a, n) or starts(n, a) for a in asked for n in names)

    return [m for m in models if fits(m)]
