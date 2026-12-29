"""desk_switches.py - small switches (unmanaged or not monitored) suspected behind an access port, from the MAC tables
and LLDP neighbours LibreNMS already reads. A hint to check on site, never a certainty.

Levels:
  very_likely  a small retail switch's address seen on the port (TP-Link, Netgear, D-Link...), or at least two phones
               or cameras on the same port (LLDP or vendor)
  likely       at least 5 MAC addresses, or at least 4 different vendors
  possible     3 or 4 MAC addresses of at least 2 vendors
One vendor for all of them is most likely one device, unless at least 3 machines were there at the same reading of the MAC table:
a room of identical computers behind a small switch (likely).
Left out: links (network neighbour, aggregates, 10G ports, description "uplink / interco"), access points, ports with
more than 60 addresses (a link), and virtual machine hosts (virtual machine MAC prefixes). What stands behind the links that
LibreNMS does not explain is in relays.py.

micasama - GPL-3.0-or-later
"""

from __future__ import annotations

import re
from typing import Any

from .ports import medium_from_name
from .recognition import RANDOM_VENDOR, is_vm_mac

MAX_MACS = 60
MIN_MACS = 3
MIN_TOGETHER = 3  # machines of one vendor seen at the same reading
SAME_CARD = 16  # addresses this close to one another are those of one machine (its network cards)
PHONE_VENDORS = re.compile(
    r'mitel|alcatel|ale international|aastra|polycom|yealink|snom|avaya|grandstream|fanvil|gigaset|unify|spectralink',
    re.I,
)
CAMERA_VENDORS = re.compile(
    r'axis comm|hikvision|dahua|hanwha|bosch security|vivotek|mobotix|sony|uniview|avigilon|i-pro|milesight|reolink',
    re.I,
)
RETAIL_SWITCH_VENDORS = re.compile(
    r'tp-link|netgear|d-link|tenda|zyxel|edimax|trendnet|mercusys|cudy|level ?one|digitus|planet tech|netis', re.I
)
EXCLUDED_DESCRIPTIONS = re.compile(r'interco|liaison|uplink|borne|wifi|wi-fi|trk|lien ', re.I)
EXCLUDED_NAMES = re.compile(r'^(Bridge-Aggregation|Trk|Vlan|lo)', re.I)
FAST_MEDIA = ('sfp+', 'sfp28', 'sfp56', 'qsfp', 'qsfp28')  # 10 Gb/s and more, whatever the brand calls its ports
END_DEVICE_NAMES = re.compile(r'^(mitel|axis|snc-|sep)', re.I)
MAC_TEXT = re.compile(r'^([0-9a-f]{2}[:-]){5}[0-9a-f]{2}$', re.I)


def _vendor_family(vendor: str) -> str:
    """Vendors counted once whatever their prefixes: first word, letters and digits only."""
    return re.sub(r'[^a-z0-9]', '', vendor.lower().split(' ')[0])[:12]


def machines(macs: list[str]) -> int:
    """Number of machines behind these addresses: the cards of one machine have addresses that follow one another."""
    count, last = 0, None
    for value in sorted(int(re.sub(r'[^0-9a-f]', '', m.lower()) or '0', 16) for m in macs):
        if last is None or value - last > SAME_CARD:
            count += 1
        last = value
    return count


def suspect(
    port_name: str,
    alias: str,
    macs: list[tuple[str, str]],
    neighbours: list[dict[str, Any]],
    access_point: bool = False,
    present: list[str] | None = None,
) -> dict[str, str] | None:
    """{level, hint} when an unmanaged switch is suspected on this port, else None.

    port_name, alias: ifName and ifAlias; macs: [(MAC, vendor)] seen in the last days (vendor '' when unknown,
    RANDOM_VENDOR for a random address); neighbours: LLDP/CDP neighbours of the port (name, port, device_id);
    access_point: a known access point is on the port, announced or not, so the other addresses are its Wi-Fi clients;
    present: those of the addresses seen by the last reading of the table, all at once (None: LibreNMS gives no date)."""
    if access_point or EXCLUDED_NAMES.match(port_name or '') or any(n.get('device_id') for n in neighbours):
        return None
    if medium_from_name(port_name or '') in FAST_MEDIA:
        return None
    if not MIN_MACS <= len(macs) <= MAX_MACS or EXCLUDED_DESCRIPTIONS.search(alias or ''):
        return None
    if any(is_vm_mac(m) for m, _ in macs):
        return None  # virtual machine host, not a desk switch
    vendors = [v or 'unknown' for _, v in macs]
    families = {_vendor_family(v if v != RANDOM_VENDOR else 'random') for v in vendors}
    phones = sum(1 for v in vendors if PHONE_VENDORS.search(v))
    cameras = sum(1 for v in vendors if CAMERA_VENDORS.search(v))
    retail = [v for v in vendors if RETAIL_SWITCH_VENDORS.search(v)]
    ends = [
        (
            n.get('name') or '?',
            bool(MAC_TEXT.match(n.get('port') or '')) or bool(END_DEVICE_NAMES.match(n.get('name') or '')),
        )
        for n in neighbours
    ]
    lldp_ends = sum(1 for _, end in ends if end)
    together = machines(present or [])
    if len(families) < 2 and phones < 2 and cameras < 2 and not retail:
        if families == {'random'} or together < MIN_TOGETHER:
            return None  # one vendor: most likely one device
        return dict(level='likely', hint=f'{together} devices at once')
    if retail:
        level, hint = 'very_likely', retail[0].split(' ')[0][:14] + ' seen on the port'
    elif max(lldp_ends, phones, cameras) >= 2:
        level = 'very_likely'
        if cameras >= 2 or sum(1 for name, _ in ends if name.lower().startswith('axis')) >= 2:
            hint = f'{max(cameras, lldp_ends)} cameras'
        else:
            hint = f'{max(phones, lldp_ends)} phones'
    elif len(macs) >= 5 or len(families) >= 4:
        level, hint = 'likely', f'{len(families)} vendors'
    else:
        level, hint = 'possible', f'{len(families)} vendors'
    switches = [name for name, end in ends if not end and not re.match(r'linux', name, re.I)]
    if switches:
        hint = 'LLDP: ' + switches[0][:18]
    return dict(level=level, hint=hint)
