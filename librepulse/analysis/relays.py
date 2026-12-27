"""relays.py - ports with several devices behind them and no known neighbour: a switch LibreNMS does not follow, a media
converter or a radio link stands between. Without this, the first device seen behind the port passes for the one on the cable.

Reasons, the first that fits:
  announced  at least 3 devices announce themselves (LLDP, CDP) on the same port: what is between does not speak LLDP
  optical    an optical port with at least 5 addresses of 2 brands or more
  count      more than 30 addresses on a copper port, that are not the clients of an access point
Left out: a known network neighbour, a suspected desk switch (desk_switches.py), a host of virtual machines, an access point.

micasama - GPL-3.0-or-later
"""

from __future__ import annotations

from typing import Any

from .desk_switches import EXCLUDED_DESCRIPTIONS
from .endpoints import MAX_DETAILED_MACS
from .recognition import is_vm_mac

MIN_ANNOUNCED = 3
MIN_OPTICAL_MACS = 5
MAX_SWITCHES = 5
WIRELESS = ('wifi_client', 'mobile')


def _reason(port: dict[str, Any], devices: list[dict[str, Any]]) -> str:
    if len({n['name'] or n['port'] for n in port['neighbours']}) >= MIN_ANNOUNCED:
        return 'announced'
    count = port['mac_count'] or 0
    points = [n for n in port['neighbours'] if n['access_point']]
    if points or sum(is_vm_mac(d['mac']) for d in devices) * 2 > len(devices):
        return ''
    if port['medium'] != 'rj45':
        brands = {d['vendor'].split(' ')[0].lower() for d in devices if d['vendor']}
        return 'optical' if count >= MIN_OPTICAL_MACS and len(brands) > 1 else ''
    wireless = any(d['type'] == 'access_point' for d in devices) or (
        sum(d['type'] in WIRELESS or d.get('wifi_client') for d in devices) * 3 > len(devices)
    )
    if count <= MAX_DETAILED_MACS or wireless or EXCLUDED_DESCRIPTIONS.search(port['description'] or ''):
        return ''
    return 'count'


def relay(port: dict[str, Any], devices: list[dict[str, Any]]) -> dict[str, Any] | None:
    """{reason, announced, switches: [{mac, ip, name, vendor}], switches_total} of a port of a faceplate, or None. `devices`: those
    seen on it or behind it. switches: the devices behind the port that look like a switch, which LibreNMS does not follow; one
    of them is most likely the one on the cable. Those with an address first: they are the ones that can be added to LibreNMS."""
    if port['desk_switch'] or any(n['network'] for n in port['neighbours']):
        return None
    reason = _reason(port, devices)
    if not reason:
        return None
    found = sorted((d for d in devices if d['type'] == 'switch'), key=lambda d: (not d['ip'], not d['name'], d['mac']))
    return dict(
        reason=reason,
        announced=len(port['neighbours']),
        switches=[dict(mac=d['mac'], ip=d['ip'], name=d['name'], vendor=d['vendor']) for d in found[:MAX_SWITCHES]],
        switches_total=len(found),
    )
