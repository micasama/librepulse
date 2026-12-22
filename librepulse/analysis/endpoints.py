"""endpoints.py - the devices seen on an access port (MAC table), with address, name, vendor and recognised type; and
the search index of every device of the network.

micasama - GPL-3.0-or-later
"""

from __future__ import annotations

from collections import Counter
from collections.abc import Callable, Container, Iterable
from typing import Any

from .recognition import (
    RANDOM_VENDOR,
    Context,
    bare_mac,
    classify,
    colon_mac,
    is_vm_mac,
    type_from_vendor,
    vendor_of,
)

SAME_READING_SECONDS = 15 * 60  # LibreNMS dates the addresses one by one while it reads the table of a switch
MAX_DETAILED_MACS = 30  # above, the port leads to other equipment: the port sheet only gives the number


def port_endpoints(
    fdb_rows: list[dict[str, Any]],
    *,
    ouis: dict[str, str],
    arp_ip: Callable[[str], str],
    dns_name: Callable[[str], str],
    ctx: Context,
    wifi: str = '',
    access_point_macs: frozenset = frozenset(),
    lldp_names: dict[str, str] | None = None,
    shared: bool = False,
    read_at: int | None = None,
) -> list[dict[str, Any]]:
    """Endpoints of one port, sorted for display.

    fdb_rows: rows of LibreNMS.fdb_entries() for this port; arp_ip(mac) -> IP from the ARP memory ('' if none);
    dns_name(ip) -> reverse DNS name ('' if none); wifi: '' / 'proven' / 'located' when an access point hangs from this
    port (the other devices are its Wi-Fi clients); access_point_macs: bare MACs of the access points on the port;
    lldp_names: {bare MAC: name the device announces in LLDP}; shared: the port leads to other equipment, so a virtual
    machine seen there says nothing of the other devices; read_at: when the MAC table of the switch was last read, None when
    the port is down (nothing is there any more). `present`: seen by that last reading; None when LibreNMS keeps no date.

    Name of a device: fixed by hand, else reverse DNS of its address (from ARP), else the one it announces in LLDP; else
    none, and the interface shows its MAC address and vendor."""
    out = []
    vm_host = not shared and any(is_vm_mac(r['mac_address']) for r in fdb_rows)
    for r in fdb_rows:
        mac = bare_mac(r['mac_address'])
        ip, dns = _address(r.get('ipv4') or [arp_ip(mac)], dns_name)
        vendor = vendor_of(mac, ouis)
        vendor = '' if vendor == RANDOM_VENDOR else vendor[:40]
        lldp = (lldp_names or {}).get(mac, '')
        name = dns or lldp
        client = wifi if wifi and mac not in access_point_macs else ''
        if len(access_point_macs) > 1 and type_from_vendor(vendor, ctx.vendor_types)[1] == 'high':
            client = ''  # several access points: a switch is behind the port, and its wired devices with it
        v = classify(vendor, name, ip, mac, ctx, client)
        level, source, detail, dtype = v.level, v.source, v.detail, v.type
        if (
            vm_host
            and not is_vm_mac(mac)
            and level in ('probable', 'unknown')
            and dtype in ('server', 'unknown', 'workstation')
        ):
            # the physical host of the virtual machines seen on the same port
            dtype, level, source, detail = 'virtual_host', 'probable', 'vendor', 'virtual machines on the same port'
        manual = (ctx.manual.get(mac) or {}).get('name') or ''
        out.append(
            dict(
                mac=colon_mac(mac),
                ip=ip or None,
                name=manual or name,
                name_source='manual' if manual else 'dns' if dns else 'lldp' if lldp else 'none',
                dns_name=dns,
                vendor=vendor,
                type=dtype,
                proof_level=level,
                proof=dict(source=source, detail=detail),
                wifi_client=bool(client),
                last_seen=r.get('last_seen'),
                present=_present(r.get('last_seen'), read_at),
            )
        )
    out.sort(
        key=lambda a: (
            a['present'] is False,
            a['type'] in ('mobile', 'virtual_machine'),
            not a['name'],
            a['name'] or a['ip'] or a['mac'],
        )
    )
    return out


def _present(last_seen: int | None, read_at: int | None) -> bool | None:
    if last_seen is None:
        return None
    return read_at is not None and last_seen >= read_at - SAME_READING_SECONDS


def _address(addresses: list[str], dns_name: Callable[[str], str]) -> tuple[str, str]:
    """(address, reverse DNS name) of a device seen with several addresses: the first one that has a name."""
    for ip in addresses:
        name = dns_name(ip) if ip else ''
        if name:
            return ip, name
    return addresses[0], ''


def device_label(device: dict[str, Any]) -> str:
    """Name of a device in a sentence: its name, else its MAC address and vendor, never an invented name."""
    return device['name'] or ' '.join(x for x in (device['mac'], device['vendor'] and f"({device['vendor']})") if x)


def search_index(candidates: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """A device (MAC address) seen on several ports is kept once: preferably on a port without network neighbour (not a
    link), then on the one with the fewest MAC addresses (the access port, not the uplink). `candidates`: endpoint
    items with the private keys _link (bool) and _macs (int), removed here."""
    best: dict[Any, dict[str, Any]] = {}
    for c in candidates:
        key = c['mac'] or id(c)
        if key not in best or (c['_link'], c['_macs']) < (best[key]['_link'], best[key]['_macs']):
            best[key] = c
    return [{k: v for k, v in c.items() if not k.startswith('_')} for c in best.values()]


def best_places(sightings: Iterable[tuple[int, int, str]], links: Container[int]) -> dict[int, dict[int, set[str]]]:
    """{device_id: {port_id: MAC addresses}}: the one port where each address is counted, chosen as in search_index().
    sightings: (device_id, port_id, MAC), once each; links: ports that lead to another switch."""
    sightings = list(sightings)
    seen = Counter(port for _, port, _ in sightings)
    best: dict[str, tuple] = {}
    for device, port, mac in sightings:
        place = (port in links, seen[port], device, port)
        if mac not in best or place < best[mac]:
            best[mac] = place
    out: dict[int, dict[int, set[str]]] = {}
    for mac, (_, _, device, port) in best.items():
        out.setdefault(device, {}).setdefault(port, set()).add(mac)
    return out


def without_second_addresses(items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """An access point uses several MAC addresses: the ones without address nor name, on the port of an access point that
    has one, or only seen on a link, are not other access points."""

    def known(d):
        return d['type'] == 'access_point' and bool(d['ip'] or d['name'])

    ports = {d['port_id'] for d in items if known(d)}
    return [
        d
        for d in items
        if d['type'] != 'access_point' or known(d) or not (d['port_id'] in ports or d.get('port_devices'))
    ]
