"""networks.py - IP networks seen on the ports, reverse DNS coverage, and which DNS server answers for which network.

Some DNS servers only know the names of their own domain: they answer with a name made from the address
("ip-10-98-0-18") or nothing. A DNS server can be assigned to each network; the most precise network wins.

micasama - GPL-3.0-or-later
"""

from __future__ import annotations

import ipaddress
import re
from collections.abc import Iterable
from typing import Any

MAX_NETWORKS = 2000


def ipv4(value: Any) -> str:
    """Canonical IPv4 address, or '' when it is not one."""
    try:
        return str(ipaddress.IPv4Address(str(value).strip()))
    except ValueError:
        return ''


def network(value: Any) -> str:
    """Canonical IPv4 network ('10.98.10.0/24'), prefix /8 to /32, or ''."""
    try:
        n = ipaddress.IPv4Network(str(value).strip(), strict=False)
    except ValueError:
        return ''
    return str(n) if 8 <= n.prefixlen <= 32 else ''


def not_a_device(ip: str) -> bool:
    """True for addresses that are not a device: multicast, broadcast, loopback, link local, unspecified, reserved."""
    try:
        a = ipaddress.IPv4Address(ip)
    except ValueError:
        return True
    return (
        a.is_multicast
        or a.is_loopback
        or a.is_link_local
        or a.is_unspecified
        or a.is_reserved
        or str(a).endswith('.255')
    )


def fabricated_name(name: str, ip: str) -> bool:
    """True when the name only copies the IP address (in order or reversed, octets with or without zeros):
    "syn-010-098-000-018", "ip-10-98-0-1", "18.0.98.10.in-addr.arpa", "host192168001001"."""
    if not name or not ip:
        return False
    try:
        octets = [int(x) for x in ip.split('.')]
    except ValueError:
        return False
    numbers = [int(x) for x in re.findall(r'\d+', name)]
    for seq in (octets, octets[::-1]):
        for i in range(len(numbers) - 3):
            if numbers[i : i + 4] == seq:
                return True
    digits = re.sub(r'\D', '', name)
    return any(''.join(f'{x:03d}' for x in seq) in digits for seq in (octets, octets[::-1]))


def short_dns_name(name: str, ip: str) -> str:
    """Host part of a DNS answer; '' for a fabricated name."""
    return '' if not name or fabricated_name(name, ip) else name.split('.')[0]


class Assignment:
    """DNS server assigned to an address: the one of the most precise network containing it ('' = system resolver)."""

    def __init__(self, servers: list[dict[str, Any]], networks: dict[str, str]):
        self.servers = {s['ip']: s for s in servers}
        self.networks = sorted(
            ((ipaddress.IPv4Network(c), s) for c, s in networks.items()), key=lambda x: -x[0].prefixlen
        )

    def server(self, ip: str) -> str:
        try:
            a = ipaddress.IPv4Address(ip)
        except ValueError:
            return ''
        return next((s for n, s in self.networks if a in n), '')

    def entry(self, server_ip: str) -> dict[str, Any]:
        """The declared server (with its replicas) from its main address."""
        return self.servers.get(server_ip) or dict(ip=server_ip, name='', replicas=[])


def known_networks(cidrs: Iterable[str]) -> list[ipaddress.IPv4Network]:
    """Networks configured on monitored devices (LibreNMS ipv4_networks), most precise first."""
    out = set()
    for c in cidrs:
        n = network(c)
        if n and int(n.split('/')[1]) <= 30 and not not_a_device(n.split('/')[0].rsplit('.', 1)[0] + '.1'):
            out.add(ipaddress.IPv4Network(n))
    return sorted(out, key=lambda x: (-x.prefixlen, int(x.network_address)))


def most_precise(ip: str, networks: list[ipaddress.IPv4Network]) -> ipaddress.IPv4Network | None:
    a = ipaddress.IPv4Address(ip)
    return next((n for n in networks if a in n), None)


def seen_addresses(ips: Iterable[str]) -> list[str]:
    """Device addresses among `ips` (ARP memory), sorted."""
    return sorted(
        {ip for ip in ips if ipv4(ip) and not not_a_device(ip)}, key=lambda a: tuple(int(x) for x in a.split('.'))
    )


def network_table(
    addresses: list[str],
    names: dict[str, str],
    librenms_cidrs: Iterable[str],
    dns_servers: list[dict[str, Any]],
    dns_networks: dict[str, str],
) -> list[dict[str, Any]]:
    """`networks` of the networks document. names: {ip: reverse DNS name} ('' or fabricated: no name)."""
    known = known_networks(librenms_cidrs)
    stats: dict[str, dict[str, Any]] = {}
    for ip in addresses:
        n = most_precise(ip, known)
        key = str(n) if n else str(ipaddress.IPv4Network(ip + '/24', strict=False))
        s = stats.setdefault(key, dict(devices=0, named=0, example_name='', source='librenms' if n else 'seen'))
        s['devices'] += 1
        name = names.get(ip) or ''
        if name and not fabricated_name(name, ip):
            s['named'] += 1
            s['example_name'] = s['example_name'] or name
    for n in known:
        stats.setdefault(str(n), dict(devices=0, named=0, example_name='', source='librenms'))
    for c in dns_networks:
        stats.setdefault(c, dict(devices=0, named=0, example_name='', source='configured'))
    assignment = Assignment(dns_servers, dns_networks)
    rows = [
        dict(
            network=c,
            source=s['source'],
            devices=s['devices'],
            named=s['named'],
            example_name=s['example_name'],
            dns_server=dns_networks.get(c, ''),
            inherited_dns_server='' if c in dns_networks else assignment.server(c.split('/')[0]),
        )
        for c, s in stats.items()
    ]
    rows.sort(key=lambda x: (-x['devices'], tuple(int(v) for v in x['network'].split('/')[0].split('.'))))
    return rows[:MAX_NETWORKS]
