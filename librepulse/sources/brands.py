"""brands.py - logos of the makers, taken from the LibreNMS of the site (html/images/os), which has them for most brands. Nothing
is shipped with this software; a brand LibreNMS does not have is written in letters, or gets the picture an administrator chose
(« Paramètres > Apparence », brand_logos in settings.json).

micasama - GPL-3.0-or-later
"""

from __future__ import annotations

import base64
import os
import re
from collections.abc import Iterable

FILES = {  # brand -> names of the picture, when it is not the brand in lower case
    'HPE': ('hpe', 'hp'), 'Pure Storage': ('purestorage',), 'Schneider Electric': ('schneider', 'apc'),
    'IBM': ('ibm', 'ibmos'), 'Generex': ('generex-ups',), 'Konica Minolta': ('konica',), 'Samsung': ('samsungprinter',),
    'Toshiba': ('../logos/toshiba', 'toshiba'),  # the name in full, easier to read than the letter alone
}  # fmt: skip
TYPES = (('.svg', 'image/svg+xml'), ('.png', 'image/png'))
MAX_BYTES = 60_000
ACTIVE = re.compile(rb'<script|<foreignObject|javascript:|\son\w+\s*=', re.I)  # a logo has no reason to hold any


def logo(folder: str, brand: str) -> str:
    """The logo as a data address, '' when LibreNMS has none for this brand."""
    names = FILES.get(brand) or (re.sub(r'[^a-z0-9]', '', brand.lower()),)
    for name in names:
        for extension, kind in TYPES:
            path = os.path.join(folder, name + extension)
            try:
                with open(path, 'rb') as f:
                    data = f.read(MAX_BYTES + 1)
            except OSError:
                continue
            if data and len(data) <= MAX_BYTES and not (extension == '.svg' and ACTIVE.search(data)):
                return f'data:{kind};base64,{base64.b64encode(data).decode()}'
    return ''


def logos(librenms_dir: str, brands: Iterable[str]) -> list[dict[str, str]]:
    """[{brand, image}] of the brands in use, in alphabetical order; image is '' for those LibreNMS does not have."""
    folder = os.path.join(librenms_dir, 'html', 'images', 'os')
    return [dict(brand=b, image=logo(folder, b)) for b in sorted({b for b in brands if b}, key=str.lower)]
