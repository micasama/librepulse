"""brands.py - brands seen on the network, and whether a security notice is about one of them. Pure functions.

A brand is seen through the vendor of a MAC address, or the brand LibreNMS gives to a switch or a firewall. That says
« this brand is here », never « this device is vulnerable »: the version still has to be checked on the device.

micasama - GPL-3.0-or-later
"""

from __future__ import annotations

import re
import unicodedata
from collections import Counter
from typing import Any

from .firewalls import BRANDS as FIREWALL_BRANDS

# Other names of a brand, at the start of the cleaned name: the first match wins. (words, brand)
ALIASES = (
    ('hewlett packard enterprise', 'HPE'),
    ('hpe', 'HPE'),
    ('aruba', 'HPE'),
    ('procurve', 'HPE'),
    ('hewlett packard', 'HP'),
    ('hp', 'HP'),
    ('ale', 'Alcatel-Lucent Enterprise'),
    ('alcatel lucent enterprise', 'Alcatel-Lucent Enterprise'),
    ('american power conversion', 'APC'),
    ('apc', 'APC'),
    ('cisco', 'Cisco'),
    ('meraki', 'Cisco'),
    ('routerboard', 'MikroTik'),
    ('mikrotik', 'MikroTik'),
    ('mitel', 'Mitel'),
    ('aastra', 'Mitel'),
    ('ruckus', 'Ruckus'),
    ('telemecanique', 'Schneider Electric'),
    ('schneider', 'Schneider Electric'),
    ('palo alto', 'Palo Alto Networks'),
    ('extreme', 'Extreme Networks'),
    ('juniper', 'Juniper Networks'),
    ('hangzhou hikvision', 'Hikvision'),
    ('zhejiang dahua', 'Dahua'),
    ('zhejiang uniview', 'Uniview'),
    ('new h3c', 'H3C'),
    ('synology', 'Synology'),
    ('qnap', 'QNAP'),
    ('ubiquiti', 'Ubiquiti'),
    ('vmware', 'VMware'),
    ('d link', 'D-Link'),
    ('tp link', 'TP-Link'),
    ('check point', 'Check Point'),
    ('netgear', 'NETGEAR'),
    ('samsung', 'Samsung'),
    ('intel', 'Intel'),
    ('dell', 'Dell'),
    ('axis', 'Axis'),
    ('f5', 'F5'),
)
# Words that end a company name and say nothing of the brand.
_ENDINGS = (
    'inc incorporated corp corporation corporate co company ltd limited llc plc gmbh ag ab sa sas srl spa nv bv oy uab '
    's a l the technologies technology networks networking network communications electronics systems international '
    'holdings group products wireless'
)
ENDINGS = frozenset(_ENDINGS.split())
FIREWALLS = {key: shown for key, shown, *_ in FIREWALL_BRANDS}  # firewalls.json gives the key
MAX_BRANDS = 200


def words(text: str) -> str:
    """Lower case words without accents nor punctuation: « Axis Communications AB » -> « axis communications ab »."""
    plain = unicodedata.normalize('NFKD', text).encode('ascii', 'ignore').decode()
    return ' '.join(re.findall(r'[a-z0-9]+', plain.lower()))


def brand(name: str) -> tuple[str, str]:
    """(key, name to show) of a company name; ('', '') when it says nothing."""
    clean = words(name)
    for start, shown in ALIASES:
        if clean == start or clean.startswith(start + ' '):
            return words(shown), shown
    parts = clean.split()
    while len(parts) > 1 and parts[-1] in ENDINGS:
        parts.pop()
    key = ' '.join(parts)
    if len(key) < 2 or key in ENDINGS:
        return '', ''
    shown = re.findall(r'[^\s,;()]+', name)[: len(parts)]
    return key, ' '.join(shown).strip(' .-') or key


def seen(endpoints: Any, switches: Any, firewalls: Any) -> list[dict[str, Any]]:
    """Brands of the network, most devices first, from the documents of the last collection (None: not there yet):
    [{key, name, search, devices, types: {device type: count}, versions: [{type, version, count}]}]; search: what finds
    its devices in the search page, '' when it is only on switches and firewalls."""
    names: dict[str, str] = {}
    types: dict[str, Counter] = {}
    versions: dict[str, Counter] = {}
    vendors: dict[str, Counter] = {}

    def add(vendor: Any, kind: Any, version: Any = '') -> None:
        key, shown = brand(vendor) if isinstance(vendor, str) else ('', '')
        if not key:
            return
        names.setdefault(key, shown)
        types.setdefault(key, Counter())[kind if isinstance(kind, str) and kind else 'unknown'] += 1
        if isinstance(version, str) and version.strip():
            versions.setdefault(key, Counter())[(kind, version.strip()[:40])] += 1

    for s in _rows(switches, 'switches'):
        add(s.get('brand'), 'switch', s.get('version'))
    for firewall in _rows(firewalls, 'firewalls'):
        for box in _rows(firewall, 'members'):
            add(FIREWALLS.get(box.get('brand')), 'firewall', box.get('version'))
    for device in _rows(endpoints, 'items'):
        if device.get('type') != 'firewall':  # already counted, once per box
            add(device.get('vendor'), device.get('type'))
            key = brand(device['vendor'])[0] if isinstance(device.get('vendor'), str) else ''
            if key:
                vendors.setdefault(key, Counter())[device['vendor']] += 1

    def search(key: str) -> str:
        known = vendors.get(key)
        if not known:
            return ''
        named = sum(n for v, n in known.items() if names[key].lower() in v.lower())
        return names[key] if 2 * named >= sum(known.values()) else known.most_common(1)[0][0]

    out = [
        dict(
            key=key,
            name=names[key],
            search=search(key),
            devices=sum(count.values()),
            types=dict(count.most_common()),
            versions=[dict(type=k, version=v, count=n) for (k, v), n in versions.get(key, Counter()).most_common(5)],
        )
        for key, count in types.items()
    ]
    return sorted(out, key=lambda b: (-b['devices'], b['key']))[:MAX_BRANDS]


def _rows(doc: Any, key: str) -> list[dict[str, Any]]:
    rows = doc.get(key) if isinstance(doc, dict) else None
    return [r for r in rows if isinstance(r, dict)] if isinstance(rows, list) else []


def match_brand(brands: dict[str, dict[str, Any]], vendors: list[str], title: str) -> dict[str, Any] | None:
    """Brand of the network a notice is about: by the vendors it names, else (none named) by the start of its title."""
    for v in vendors:
        found = brands.get(brand(v)[0])
        if found:
            return found
    if vendors:
        return None
    start = words(title)
    return next((b for k, b in brands.items() if len(k) > 2 and (start + ' ').startswith(k + ' ')), None)


def match_product(products: list[str], text: str) -> str:
    """First followed product whose words all are in the text, in order and side by side; '' when none is."""
    hay = f' {words(text)} '
    return next((p for p in products if words(p) and f' {words(p)} ' in hay), '')
