"""relays.py - ports with several devices behind them and no known neighbour: a switch LibreNMS does not follow, a media
converter or a radio link stands between. Without this, the first device seen behind the port passes for the one on the cable.

Reasons, the first that fits:
  announced  at least 3 devices announce themselves (LLDP, CDP) on the same port: what is between does not speak LLDP
  optical    an optical port with at least 5 addresses of 2 brands or more, or at least 3 computers, phones, cameras... (whatever
             the brand: none of them has a fibre). Not when LibreNMS follows one physical server there, with no switch nor
             end devices beside it: the other addresses are its virtual machines
  described  the description of the port says it is a link (« interco », « uplink »...), with at least 3 addresses
  seen       at least 3 addresses, one of them being the one of a switch LibreNMS does not follow
  count      more than 30 addresses on a copper port, that are not the clients of an access point
Left out: a known network neighbour, a suspected desk switch (desk_switches.py), a host of virtual machines (or a port
whose description names one), an access point.

micasama - GPL-3.0-or-later
"""

from __future__ import annotations

import re
from typing import Any

from .desk_switches import EXCLUDED_DESCRIPTIONS, machines
from .endpoints import MAX_DETAILED_MACS
from .recognition import is_vm_mac

MIN_ANNOUNCED = 3
MIN_OPTICAL_MACS = 5
MIN_BEHIND = 3
MAX_SWITCHES = 5
WIRELESS = ('wifi_client', 'mobile')
END_DEVICES = frozenset(
    ('workstation', 'laptop', 'phone', 'printer', 'camera', 'payment_terminal', 'access_control', 'audio_video')
    + ('building_automation', 'office_equipment', 'mini_pc', 'iot')
)
HOSTS = ('server', 'virtual_host')
LINK_DESCRIPTION = re.compile(r'interco|liaison|uplink|\btrk|\btrunk|\bswitch', re.I)
HOST_DESCRIPTION = re.compile(r'(?<![a-z])(esxi?(?![a-z])|hyper-?v(?![a-z])|proxmox|hypervis[eo]u?r|vmnic)', re.I)
WIFI_DESCRIPTION = re.compile(r'borne|wi-?fi', re.I)


def unfollowed_switches(devices: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Those that look like a switch, but not the ones LibreNMS already follows."""
    return [d for d in devices if d['type'] == 'switch' and d['proof']['source'] != 'librenms']


def _reason(port: dict[str, Any], devices: list[dict[str, Any]]) -> str:
    if len({n['name'] or n['port'] for n in port['neighbours']}) >= MIN_ANNOUNCED:
        return 'announced'
    count = port['mac_count'] or 0
    points = [n for n in port['neighbours'] if n['access_point']]
    if HOST_DESCRIPTION.search(port['description'] or ''):
        return ''  # its virtual machines, and what a virtual router or Wi-Fi controller lets through
    if points or sum(is_vm_mac(d['mac']) for d in devices) * 2 > len(devices):
        return ''
    if port['medium'] != 'rj45':
        brands = {d['vendor'].split(' ')[0].lower() for d in devices if d['vendor']}
        ends = machines([d['mac'] for d in devices if d['type'] in END_DEVICES and not is_vm_mac(d['mac'])])
        hosts = [d['mac'] for d in devices if d['type'] in HOSTS and d['proof']['source'] == 'librenms']
        one_host = machines([m for m in hosts if not is_vm_mac(m)]) == 1 and not unfollowed_switches(devices)
        if (count >= MIN_OPTICAL_MACS and len(brands) > 1 and not one_host) or ends >= MIN_BEHIND:
            return 'optical'
    if any(d['type'] == 'firewall' for d in devices):
        return ''  # the addresses are its own
    description = port['description'] or ''
    if count >= MIN_BEHIND and LINK_DESCRIPTION.search(description) and not WIFI_DESCRIPTION.search(description):
        return 'described'
    aps = sum(d['type'] == 'access_point' for d in devices)
    if count >= MIN_BEHIND and unfollowed_switches(devices) and aps != 1:  # behind one access point: a client of it
        return 'seen'
    if port['medium'] != 'rj45':
        return ''
    wireless = aps or (sum(d['type'] in WIRELESS or d.get('wifi_client') for d in devices) * 3 > len(devices))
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
    found = sorted(unfollowed_switches(devices), key=lambda d: (not d['ip'], not d['name'], d['mac']))
    return dict(
        reason=reason,
        announced=len(port['neighbours']),
        switches=[dict(mac=d['mac'], ip=d['ip'], name=d['name'], vendor=d['vendor']) for d in found[:MAX_SWITCHES]],
        switches_total=len(found),
    )


def finding(port: dict[str, Any], connected_to: str) -> dict[str, Any]:
    """The line of the « switches not followed » of the home page, for a port that has a relay."""
    r = port['relay']
    return dict(
        kind='relay',
        port_id=port['port_id'],
        port=port['short_name'],
        description=port['description'],
        connected_to=connected_to,
        level='very_likely' if r['switches'] or r['reason'] in ('announced', 'described') else 'likely',
        reason=r['reason'],
        switch=next((s['name'] or s['ip'] or s['vendor'] or s['mac'] for s in r['switches']), ''),
        mac_count=port['mac_count'] or 0,
    )
