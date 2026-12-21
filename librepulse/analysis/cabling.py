"""cabling.py - which switch is wired to which: LLDP/CDP, spanning tree, MAC tables and ARP crossed.

LLDP/CDP says it outright, but some switches do not speak it, or have it off. A link LLDP does not report is deduced
only when two independent sources agree:
  spanning tree  the bridge designated on a port of D is the bridge of X: X is the next switch on that port;
  MAC tables     D sees an address of X on that very port, or X sees an address of D on a single port.
ARP adds the address of the management interface of a switch to the addresses looked for in the MAC tables: it
confirms, it never makes a link by itself. When the sources disagree or say too little nothing is drawn: the case is
returned as a doubt, with its reason, for the map to show.

micasama - GPL-3.0-or-later
"""

from __future__ import annotations

import collections
import dataclasses
from typing import Any

from .recognition import bare_mac

NO_ADDRESS = ('000000000000', 'ffffffffffff', '')

# reasons of a doubt (enumeration of the data contract, links document)
BLOCKED = 'blocked'  # port blocked by the spanning tree: no address is learnt there, MAC tables cannot confirm
STP_ONLY = 'stp_only'  # neither MAC table knows the other switch
MAC_ELSEWHERE = 'mac_elsewhere'  # the MAC tables place the other switch on another port
SEVERAL_PORTS = 'several_ports'  # the other switch sees this one on several ports
OTHER_NEIGHBOUR = 'other_neighbour'  # LLDP/CDP reports another switch on one of the two ports
SHARED_PORT = 'shared_port'  # several switches behind the same port: something unknown stands between


@dataclasses.dataclass
class Evidence:
    """What LibreNMS read, for the followed switches."""

    stp_ports: list[dict[str, Any]]  # LibreNMS.stp_ports()
    bridge_macs: dict[int, set[str]]  # {device_id: bridge addresses}, LibreNMS.bridge_addresses()
    port_macs: dict[int, set[str]]  # {device_id: addresses of its interfaces}
    arp_macs: dict[int, set[str]]  # {device_id: address of its management IP in the ARP tables}
    seen: dict[tuple[int, str], int]  # {(device_id, address): port_id where its MAC table saw it last}
    neighbours: dict[tuple[int, int], set[int]]  # {(device_id, port_id): devices LLDP/CDP reports there}
    aggregate_of: dict[int, int]  # {member port_id: port_id of its aggregate}


@dataclasses.dataclass(frozen=True)
class Link:
    """A link deduced without LLDP/CDP: `port_id` of `device_id` leads to `remote_id`."""

    device_id: int
    port_id: int
    remote_id: int
    remote_port_id: int | None
    sources: tuple[str, ...]


@dataclasses.dataclass(frozen=True)
class Doubt:
    device_id: int
    port_id: int
    remote_id: int
    reason: str


@dataclasses.dataclass
class Cabling:
    links: list[Link] = dataclasses.field(default_factory=list)
    doubts: list[Doubt] = dataclasses.field(default_factory=list)
    confirmed: dict[frozenset, tuple[str, ...]] = dataclasses.field(default_factory=dict)  # {pair: ('stp', 'mac'...)}


def bridge_address(text: str | None) -> str:
    """Address in a bridge identifier: LibreNMS stores it alone, or after the 2 bytes of the priority."""
    m = bare_mac(text)[-12:]
    return '' if len(m) != 12 or m in NO_ADDRESS else m


def own_bridges(ev: Evidence) -> dict[int, set[str]]:
    """{device_id: its bridge addresses}, one per spanning tree instance. In order of trust: what LibreNMS recorded for
    the switch, an address of the switch among those designated on its ports, the one designated on most of them (a
    switch is the designated bridge of every port that does not lead to the root)."""
    designated: dict[tuple[int, Any], collections.Counter] = {}
    for r in ev.stp_ports:
        b = bridge_address(r['designatedBridge'])
        if b:
            designated.setdefault((r['device_id'], r.get('vlan')), collections.Counter())[b] += 1
    out = {dev: set(macs) for dev, macs in ev.bridge_macs.items()}
    for (dev, _), counts in designated.items():
        mine = out.setdefault(dev, set())
        if dev in ev.bridge_macs or mine & counts.keys():
            continue
        known = counts.keys() & (ev.port_macs.get(dev, set()) | ev.arp_macs.get(dev, set()))
        top, n = counts.most_common(1)[0]
        if known:
            mine |= known
        elif n > 1 and n > sum(counts.values()) / 2:
            mine.add(top)
    return out


def _owners(addresses: dict[int, set[str]]) -> dict[str, int]:
    """{address: the only device that has it}; an address shared by several devices identifies none of them."""
    owners: dict[str, set[int]] = {}
    for dev, macs in addresses.items():
        for m in macs:
            owners.setdefault(m, set()).add(dev)
    return {m: next(iter(devs)) for m, devs in owners.items() if len(devs) == 1}


def cross_check(ev: Evidence) -> Cabling:
    """The links LLDP/CDP misses, the doubts, and what confirms the pairs of switches LLDP/CDP reports."""
    bridges = own_bridges(ev)
    bridge_owner = _owners(bridges)
    devices = bridges.keys() | ev.port_macs.keys() | ev.arp_macs.keys()
    every = {
        d: (bridges.get(d, set()) | ev.port_macs.get(d, set()) | ev.arp_macs.get(d, set())) - set(NO_ADDRESS)
        for d in devices
    }
    owner = _owners(every)

    def whole(port_id: int) -> int:
        return ev.aggregate_of.get(port_id, port_id)

    # {(switch, other switch): ports of the first where addresses of the second were seen}, and those known from ARP
    seen_on: dict[tuple[int, int], set[int]] = {}
    by_arp: set[tuple[int, int, int]] = set()
    for (dev, address), port_id in ev.seen.items():
        other = owner.get(address)
        if other is not None and other != dev:
            seen_on.setdefault((dev, other), set()).add(whole(port_id))
            if address in ev.arp_macs.get(other, ()):
                by_arp.add((dev, other, whole(port_id)))

    reported: dict[tuple[int, int], set[int]] = {}
    ports_to: dict[tuple[int, int], set[int]] = {}
    for (dev, port_id), others in ev.neighbours.items():
        reported.setdefault((dev, whole(port_id)), set()).update(others)
        for other in others:
            ports_to.setdefault((dev, other), set()).add(whole(port_id))

    out = Cabling()
    proofs: dict[frozenset, set[str]] = {}
    for (dev, other), ports in ports_to.items():  # what else says that this neighbour is there
        found = proofs.setdefault(frozenset((dev, other)), set())
        there = ports & seen_on.get((dev, other), set())
        if there:
            found.add('mac')
        if any((dev, other, p) in by_arp for p in there):
            found.add('arp')

    candidates: dict[tuple[int, int, int], str] = {}
    for r in ev.stp_ports:
        dev, other = r['device_id'], bridge_owner.get(bridge_address(r['designatedBridge']))
        if other is None or other == dev or r['state'] == 'disabled':
            continue
        pair = frozenset((dev, other))
        if pair in proofs:
            proofs[pair].add('stp')
            continue
        key = (dev, whole(r['port_id']), other)
        if candidates.get(key) != 'forwarding':  # several instances: one that forwards is enough
            candidates[key] = r['state']

    deduced = []
    for (dev, port_id, other), state in sorted(candidates.items()):
        near, far = seen_on.get((dev, other), set()), seen_on.get((other, dev), set())
        remote = next(iter(far)) if len(far) == 1 else None
        around = reported.get((dev, port_id), set()) | (reported.get((other, remote), set()) if remote else set())
        reason = (
            BLOCKED
            if state != 'forwarding'
            else OTHER_NEIGHBOUR
            if around - {dev, other}
            else MAC_ELSEWHERE
            if near and near != {port_id}
            else SEVERAL_PORTS
            if len(far) > 1
            else STP_ONLY
            if not near and not far
            else ''
        )
        if reason:
            out.doubts.append(Doubt(dev, port_id, other, reason))
            continue
        arp = (dev, other, port_id) in by_arp or (other, dev, remote) in by_arp
        deduced.append(Link(dev, port_id, other, remote, ('stp', 'mac', 'arp') if arp else ('stp', 'mac')))

    behind = collections.Counter((x.remote_id, x.remote_port_id) for x in deduced if x.remote_port_id)
    for x in deduced:
        if behind[(x.remote_id, x.remote_port_id)] > 1:
            out.doubts.append(Doubt(x.device_id, x.port_id, x.remote_id, SHARED_PORT))
        else:
            out.links.append(x)
    out.confirmed = {pair: tuple(s for s in ('stp', 'mac', 'arp') if s in found) for pair, found in proofs.items()}
    return out
