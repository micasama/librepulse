"""relays.py - ports with several devices behind them and no known neighbour: a switch LibreNMS does not follow, a media
converter or a radio link stands between. Without this, the first device seen behind the port passes for the one on the cable.

Reasons, the first that fits:
  neighbour  the device on the cable announces itself, it says it is a switch, and LibreNMS does not follow it: to be added
  announced  at least 3 devices announce themselves (LLDP, CDP) on the same port: what is between does not speak LLDP
  optical    an optical port with at least 5 addresses of 2 brands or more, or at least 3 computers, phones, cameras... (whatever
             the brand: none of them has a fibre). Not when LibreNMS follows one physical server there, with no switch nor
             end devices beside it: the other addresses are its virtual machines
  copper_module  the same, on a port whose SFP cage holds a copper module
  described  the description of the port says it is a link (« interco », « uplink »...), with at least 3 addresses
  seen       at least 3 addresses, one of them being the one of a switch LibreNMS does not follow
  count      more than 30 addresses on a copper port, that are not the clients of an access point
Left out: a known network neighbour (followed, or not a switch), a suspected desk switch (desk_switches.py), a host of
virtual machines (or a port whose description names one), an access point.

micasama - GPL-3.0-or-later
"""

from __future__ import annotations

import re
from collections.abc import Set
from typing import Any

from . import ports as P
from .desk_switches import EXCLUDED_DESCRIPTIONS, machines
from .endpoints import MAX_DETAILED_MACS
from .recognition import bare_mac, is_factory_name, is_vm_mac, says_switch

Passing = Set[tuple[int, str, str]]

MIN_ANNOUNCED = 3
ONE_SWITCH = 255  # a switch has an address for itself, one per VLAN interface and one per port, in a row
MIN_OPTICAL_MACS = 5
MIN_BEHIND = 3
MAX_SWITCHES = 5
WIRELESS = ('wifi_client', 'mobile')
END_DEVICES = frozenset(
    ('workstation', 'laptop', 'phone', 'printer', 'camera', 'payment_terminal', 'access_control', 'audio_video')
    + ('building_automation', 'office_equipment', 'mini_pc', 'iot')
)
GUESSES = ('switch', 'server', 'virtual_host', 'network_device', 'wifi_client', 'unknown')
HOSTS = ('server', 'virtual_host')
LINK_DESCRIPTION = re.compile(r'interco|liaison|uplink|\btrk|\btrunk|\bswitch', re.I)
HOST_DESCRIPTION = re.compile(r'(?<![a-z])(esxi?(?![a-z])|hyper-?v(?![a-z])|proxmox|hypervis[eo]u?r|vmnic)', re.I)
WIFI_DESCRIPTION = re.compile(r'borne|wi-?fi', re.I)


def unfollowed_switches(devices: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Those that look like a switch, but not the ones LibreNMS already follows."""
    return [d for d in devices if d['type'] == 'switch' and d['proof']['source'] != 'librenms']


def _announced(port: dict[str, Any]) -> int:
    return len({n['name'] or n['port'] for n in port['neighbours']})


def _reason(port: dict[str, Any], devices: list[dict[str, Any]]) -> str:
    if _announced(port) >= MIN_ANNOUNCED:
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
            return 'copper_module' if port['copper_module'] else 'optical'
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


# makers of switches: words of the announced text -> beginning of the vendor of its addresses
MAKERS = (
    (
        re.compile(r'comware|procurve|hpe|hewlett|aruba|h3c', re.I),
        re.compile(r'hpe|hewlett|aruba|h3c|new h3c|3com', re.I),
    ),
    (re.compile(r'cisco|catalyst|nx-os|\bios\b', re.I), re.compile(r'cisco', re.I)),
    (re.compile(r'netgear|\b[gmx]s\d{3}', re.I), re.compile(r'netgear', re.I)),
    (re.compile(r'extreme', re.I), re.compile(r'extreme|avaya|enterasys', re.I)),
    (re.compile(r'juniper|\b(ex|qfx)\d{4}', re.I), re.compile(r'juniper', re.I)),
    (re.compile(r'edgeswitch|ubiquiti', re.I), re.compile(r'ubiquiti', re.I)),
    (re.compile(r'powerconnect|dell', re.I), re.compile(r'dell', re.I)),
    (re.compile(r'\bicx|ruckus|brocade', re.I), re.compile(r'ruckus|brocade|commscope', re.I)),
)


def echoes(switches: list[dict[str, Any]]) -> set[tuple[int, str, str]]:
    """{(port_id, name, port of the neighbour)} of the announcements that only pass through: the same port of the same unfollowed
    switch is heard on several ports, and this one leads to a switch LibreNMS follows, which lets the announcements of the
    others through (CDP across a switch that does not speak it). One cable has one other end: the port is not the place to
    look. Heard nowhere else, the first place is kept, so that the switch is still reported, once."""
    heard: dict[tuple[str, str], list[tuple[int, bool]]] = {}
    for sw in switches:
        for p in sw['ports']:
            followed = any(n['network'] and n['device_id'] for n in p['neighbours'])
            for n in p['neighbours']:
                if (
                    n['network']
                    and not n['device_id']
                    and n['name']
                    and not is_factory_name(n['name'], n.get('platform') or '')  # two « HPE » may be two switches
                ):
                    heard.setdefault((n['name'], n['port']), []).append((p['port_id'], followed))
    out = set()
    for (name, remote), places in heard.items():
        passing = [pid for pid, followed in places if followed]
        direct = len(passing) < len(places)
        out |= {(pid, name, remote) for pid in (passing if direct else passing[1:])}
    return out


def unfollowed_neighbour(port: dict[str, Any], passing: Passing = frozenset()) -> dict[str, Any] | None:
    """The switch that announces itself on the port and that LibreNMS does not follow. passing: see echoes()."""
    return next(
        (
            n
            for n in port['neighbours']
            if (port.get('port_id'), n['name'], n['port']) not in passing
            and not n.get('device_id')
            and not n['access_point']
            and says_switch(n.get('platform') or n['name'])
        ),
        None,
    )


def _addresses_of(neighbour: dict[str, Any], devices: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """The devices of a port that are the switch announced there: what LibreNMS keeps of LLDP does not hold its address. Those of
    its maker whose type was only a guess, when they belong to one machine; none when several could be it."""
    text = f"{neighbour['platform']} {neighbour['name']}"
    vendor = next((v for words, v in MAKERS if words.search(text)), None)
    alike = [
        d
        for d in devices
        if vendor
        and vendor.match(d['vendor'] or '')
        and d['type'] in GUESSES
        and d['proof']['source'] in ('vendor', 'vendor_main_product', 'wifi_client', 'none')
    ]
    if P.MAC_TEXT.match(neighbour['port'] or ''):  # the address of its port: its other ones are next to it
        return [d for d in alike if _spread([d['mac'], neighbour['port']]) <= ONE_SWITCH]
    return alike if alike and _spread([d['mac'] for d in alike]) <= ONE_SWITCH else []


def _spread(macs: list[str]) -> int:
    numbers = [int(bare_mac(m), 16) for m in macs]
    return max(numbers) - min(numbers)


def recognise_neighbour(
    port: dict[str, Any], devices: list[dict[str, Any]], passing: Passing = frozenset()
) -> dict[str, Any] | None:
    """Relay of a port whose neighbour is a switch LibreNMS does not follow; its addresses, taken for a server by their vendor,
    become the ones of a switch."""
    neighbour = unfollowed_neighbour(port, passing)
    if not neighbour:
        return None
    own = _addresses_of(neighbour, devices)
    for d in own:
        if d['type'] != 'switch':
            proof = dict(source='lldp', detail=neighbour['name'][:40])
            d.update(type='switch', proof_level='probable', proof=proof, wifi_client=False)
    own.sort(key=lambda d: (not d['ip'], not d['name'], d['mac']))
    return dict(
        # several devices announce themselves: something else, before that switch, joins them
        reason='announced' if _announced(port) >= MIN_ANNOUNCED else 'neighbour',
        announced=len(port['neighbours']),
        switches=[dict(mac=d['mac'], ip=d['ip'], name=d['name'], vendor=d['vendor']) for d in own[:MAX_SWITCHES]],
        switches_total=len(own),
        neighbour=dict(
            name=neighbour['name'],
            model=neighbour['platform'],
            factory_name=is_factory_name(neighbour['name'], neighbour['platform']),
        ),
    )


def relay(port: dict[str, Any], devices: list[dict[str, Any]], passing: Passing = frozenset()) -> dict[str, Any] | None:
    """{reason, announced, switches: [{mac, ip, name, vendor}], switches_total, neighbour} of a port of a faceplate, or None.
    `devices`: those seen on it or behind it. switches: the devices behind the port that look like a switch, which LibreNMS
    does not follow; one of them is most likely the one on the cable. Those with an address first: they are the ones that can
    be added to LibreNMS."""
    found = recognise_neighbour(port, devices, passing)
    if found:
        return found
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
        neighbour=None,
    )


def finding(port: dict[str, Any], connected_to: str) -> dict[str, Any]:
    """The line of the « switches not followed » of the home page, for a port that has a relay."""
    r = port['relay']
    seen = next((s['name'] or s['ip'] or s['vendor'] or s['mac'] for s in r['switches']), '')
    if r['neighbour']:
        ip = next((s['ip'] for s in r['switches'] if s['ip']), None)
        seen = f"{r['neighbour']['name']} ({ip})" if ip else r['neighbour']['name']
    return dict(
        kind='relay',
        port_id=port['port_id'],
        port=port['short_name'],
        description=port['description'],
        connected_to=connected_to,
        level='very_likely' if r['switches'] or r['reason'] in ('announced', 'described', 'neighbour') else 'likely',
        reason=r['reason'],
        switch=seen,
        mac_count=port['mac_count'] or 0,
    )
