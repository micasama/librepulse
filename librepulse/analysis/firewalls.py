"""firewalls.py - the firewalls of the network, one entry per box, two boxes of a high-availability pair together.

Three sources, never one entry per address or per cable:
  - LibreNMS follows it (devices.type 'firewall', whatever the brand): certain, with its state, model, serial;
  - its network card is seen in the MAC or ARP tables (vendor that makes firewalls, or fixed by hand in the page), or
    it announces itself in LLDP: found, not followed;
  - the partner of a pair often stays silent (a passive box sends nothing): it is only added on proof, from the
    high-availability sensors of its partner, from the link between the two boxes, or from switch ports that are up and
    whose descriptions say the same thing as those of its partner except for the role (master / slave...).

A firewall seen only behind a link between switches is reported there with `direct` false: near, not plugged in.

micasama - GPL-3.0-or-later
"""

from __future__ import annotations

import dataclasses
import ipaddress
import re
from collections.abc import Callable, Iterable
from typing import Any

from . import health
from .endpoints import MAX_DETAILED_MACS
from .networks import ipv4
from .ports import number, short_name
from .recognition import PROBABLE_VENDORS, SURE_VENDORS, Context, bare_mac, colon_mac, vendor_of

MAX_ADDRESSES, MAX_ALERTS, MAX_INTERFACES = 20, 12, 80

# brand from the LibreNMS os, then from the vendor of the network card
BRANDS = (
    ('stormshield', 'Stormshield', re.compile(r'^(ns-bsd|stormshield)$'), re.compile(r'stormshield|netasq', re.I)),
    ('fortinet', 'Fortinet', re.compile(r'^forti'), re.compile(r'fortinet|fortigate', re.I)),
    ('paloalto', 'Palo Alto', re.compile(r'^panos$'), re.compile(r'palo ?alto', re.I)),
    ('sophos', 'Sophos', re.compile(r'^(sophos|cyberoam)'), re.compile(r'sophos|cyberoam|astaro', re.I)),
    ('pfsense', 'pfSense', re.compile(r'^pfsense$'), re.compile(r'pfsense|netgate|rubicon', re.I)),
    ('opnsense', 'OPNsense', re.compile(r'^opnsense$'), re.compile(r'opnsense|deciso', re.I)),
    ('watchguard', 'WatchGuard', re.compile(r'^(fireware|firebox|watchguard)'), re.compile(r'watchguard', re.I)),
    ('checkpoint', 'Check Point', re.compile(r'^(gaia|splat|ipso)'), re.compile(r'check ?point', re.I)),
    ('sonicwall', 'SonicWall', re.compile(r'^sonicwall'), re.compile(r'sonicwall', re.I)),
    ('cisco', 'Cisco', re.compile(r'^(asa|ftd|pixos|fwsm)'), re.compile(r'cisco', re.I)),
    ('juniper', 'Juniper', re.compile(r'^(screenos|junos)'), re.compile(r'juniper', re.I)),
)
FIREWALL_VENDORS = [(t, rx) for t, rx in SURE_VENDORS + PROBABLE_VENDORS if t == 'firewall']
# what an LLDP/CDP neighbour says of itself
ANNOUNCED = re.compile(
    r'fortigate|fortios|\bpan-os\b|palo alto networks pa-|pfsense|opnsense|stormshield|\bsophos (xgs?|firewall|utm)|'
    r'watchguard|sonicwall',
    re.I,
)
# same vendor, other product (Wi-Fi access point, switch)
NOT_A_FIREWALL = re.compile(r'fortiswitch|fortiap|fortiextender|fortiphone|sophos (ap|switch|cs)', re.I)
# a port description that talks about a firewall, the role it gives, the model it names
DESCRIBED = re.compile(
    r'(?<![a-z0-9])(fw|firewall|fire wall|pare ?feux?|stormshield|fortigate|fortinet|palo ?alto|sophos|pfsense|opnsense|'
    r'watchguard|sonicwall|check ?point)(?![a-z0-9])',
    re.I,
)
ROLE = re.compile(
    r'(master|primary|primaire|principal|active|actif|ma[iî]tre|nominal)|'
    r'(slave|secondary|secondaire|backup|passive|passif|standby|esclave|secours)',
    re.I,
)
MODEL = re.compile(
    r'(?<![a-z0-9])(sn-?(?:xs|s|m|l|xl)-?(?:series-)?\d{3,4}|sni\d{2}|sn\d{3,4}w?|(?:fg|fortigate)[ -]?\d{2,4}[a-g]?|'
    r'pa-?\d{3,4}|xgs? ?\d{2,4}|sg-?\d{4})(?![a-z0-9])',
    re.I,
)
# interfaces of a firewall that are not sockets of the box
VIRTUAL_TYPES = {
    'l2vlan', 'l3ipvlan', 'softwareloopback', 'tunnel', 'ppp', 'propvirtual', 'bridge', 'other', 'mplstunnel', 'gre',
    'wwanpp2', 'wwanpp', 'virtualipaddress',
}  # fmt: skip
VIRTUAL_NAMES = re.compile(
    r'^(agg|ae|lagg|bond|enc|gif|gre|pflog|pfsync|pfelog|vlan|lo|loopback|usbus|ipsec|sslvpn|tun|tap|ovpn|wg|bridge|br|'
    r'ssl|npu\d+_|vlink|naf|l2t|modem|fortilink|null|dialup|ipfw|plip|sl|ppp|mlan|any$)\d*',
    re.I,
)
ACTIVE = re.compile(r'^(active|active-primary|primary|master)$', re.I)
PASSIVE = re.compile(r'^(passive|active-secondary|secondary|slave|backup|standby|auxiliary)$', re.I)
# sensors that say in so many words that a box works alone: Stormshield, Fortinet, Sophos
ALONE = re.compile(r'^(none|standalone|disabled|notapplicable)$', re.I)
ASA_UNIT = re.compile(r'^(primary|secondary) unit\b', re.I)
HA_STATES = re.compile(r'^(ha mode|ha status|ha local appliance state|.*vdom ha state)$', re.I)
ROUTE = re.compile(r'\broute\b', re.I)  # state of a route: a backup one is inactive, as it should
SESSIONS = re.compile(r'^(active )?(sessions?|connections?)( count)?$', re.I)


@dataclasses.dataclass
class Sources:
    """Everything read about firewalls (LibreNMS queries) and what this run already knows."""

    devices: list  # LibreNMS.firewalls()
    ports: dict[int, list]  # device_id -> LibreNMS.ports()
    sensors: dict[int, list]  # device_id -> LibreNMS.sensors()
    cpu: dict[int, list]
    memory: dict[int, list]
    own_arp: list  # LibreNMS.arp_of_devices(): what the followed firewalls see
    addresses: dict[str, list]  # bare MAC -> IPs (ARP tables)
    sightings: list  # LibreNMS.mac_sightings(): switch ports where these MACs are seen
    neighbours: list  # LibreNMS.links_seen(): LLDP/CDP rows
    switches: list  # [{summary, ports}] of this run


@dataclasses.dataclass
class Box:
    id: str
    macs: set = dataclasses.field(default_factory=set)
    device: dict | None = None
    name: str = ''
    serial: str = ''
    model: str = ''
    brand: str = ''
    level: str = 'certain'
    role: str = ''
    links: dict = dataclasses.field(default_factory=dict)  # (device_id, port_id) -> link


def firewall_vendor(vendor: str, extra: Iterable[tuple[str, re.Pattern]] = ()) -> bool:
    """The vendor makes firewalls (configuration first: a vendor given another type there is not one)."""
    for t, rx in extra:
        if rx.search(vendor or ''):
            return t == 'firewall'
    return any(rx.search(vendor or '') for _, rx in FIREWALL_VENDORS)


def firewall_ouis(ouis: dict[str, str], extra: Iterable[tuple[str, re.Pattern]] = ()) -> list[str]:
    """First 6 hex digits of the address blocks of firewall vendors."""
    extra = tuple(extra)
    known = {v: firewall_vendor(v, extra) for v in set(ouis.values())}
    return sorted({oui[:6] for oui, v in ouis.items() if known[v] and len(oui) >= 6})


def brand_of(os_name: str, text: str) -> tuple[str, str]:
    """(family, name) of a firewall."""
    for family, name, rx, _ in BRANDS:
        if rx.search((os_name or '').lower()):
            return family, name
    for family, name, _, rx in BRANDS:
        if rx.search(text or ''):
            return family, name
    return 'generic', ''


def describe(text: str, peers: Iterable[tuple] = ()) -> tuple[str, tuple] | None:
    """(role, other words) of a port description about a firewall, None for any other one. role: 'first', 'second' or
    ''. `peers`: (words, place of the role word, role) of other descriptions of the switch: a description that says the
    same words except the role one is that of the partner, whatever word or language it uses (FW_LAN_MASTER and
    FW_LAN_ESCLAVE, FW_LAN_MASTER and FW_LAN_BIS)."""
    words = _words(text)
    if not words or not DESCRIBED.search(' '.join(words)):
        return None
    at, role = _role(words)
    if not role:
        for other, i, r in peers:
            if not i < len(words) <= len(other) or words[i] == other[i]:
                continue
            if words[:i] + words[i + 1 :] == other[:i] + other[i + 1 : len(words)]:
                at, role = i, 'second' if r == 'first' else 'first'
                break
    return role, tuple(w for i, w in enumerate(words) if i != at)


def _words(text: str) -> list[str]:
    return re.sub(r'[^a-z0-9à-ÿ]+', ' ', (text or '').lower()).split()


def _role(words: list[str]) -> tuple[int, str]:
    for i, w in enumerate(words):
        m = ROLE.fullmatch(w)
        if m:
            return i, 'first' if m.group(1) else 'second'
    return -1, ''


def model_in(text: str) -> str:
    m = MODEL.search(re.sub(r'_', ' ', text or ''))
    return m.group(1).upper() if m else ''


def high_availability(sensors: list[dict[str, Any]], device: dict[str, Any]) -> dict[str, Any] | None:
    """What the high-availability sensors of LibreNMS say: {role, sync, peer {role, name, serial}} or None (no HA).
    Stormshield (one 'Ha Mode' per member, its serial in the group), Palo Alto and Sophos (local and peer status),
    Fortinet (sync status per member name, 'vDom HA state'), Cisco ASA (one state per unit, 'this device' in its name)."""
    own = {str(device.get(k) or '').split('.')[0].lower() for k in ('sysName', 'serial', 'hostname')} - {''}
    role, sync, peer, found = '', 'unknown', {}, False
    states = [s for s in sensors if s['sensor_class'] == 'state']
    for s in states:
        descr, text = (s['sensor_descr'] or '').strip(), (s.get('state_descr') or '').strip()
        r = 'active' if ACTIVE.match(text) else 'passive' if PASSIVE.match(text) else ''
        low = descr.lower()
        if low == 'ha mode':
            if not r:
                continue
            found = True
            member = (s.get('sensor_group') or '').split(' ')[-1]
            if member.lower() in own or not member:
                role = r
            else:
                peer = dict(role=r, name=member.lower(), serial=member)
        elif low == 'ha link':
            bad = number(s.get('state_generic_value')) in (1.0, 2.0)
            sync = 'degraded' if bad or sync == 'degraded' else 'ok'
        elif low == 'high availability local status' and text:
            found = True
            role = r or role
            sync = 'ok' if r else 'degraded'
        elif low == 'high availability peer status' and text:
            found = True
            peer = dict(role=r, name='', serial='')
            sync = 'degraded' if not r else sync
        elif low.startswith('ha sync status'):
            found = True
            name = descr[len('ha sync status') :].strip()
            if text.lower() == 'out of sync':
                sync = 'degraded'
            elif sync == 'unknown':
                sync = 'ok'
            if name and name.lower() not in own:
                peer = dict(role='', name=name, serial='')
        elif low.endswith('vdom ha state') and r:
            found, role = True, role or r
        elif low == 'ha local appliance state' and not ALONE.match(text):
            found = True
            role = r or role
            sync = 'degraded' if text.lower() == 'faulty' else sync
        elif low == 'ha peer appliance state' and not ALONE.match(text):
            found = True
            peer = dict(role=r, name='', serial='')
            sync = 'degraded' if text.lower() == 'faulty' else sync
        elif ASA_UNIT.match(low):
            found = True
            if 'this device' in low:
                role = r or role
            else:
                peer = dict(role=r, name='', serial='')
            sync = 'ok' if r and sync != 'degraded' else 'degraded'
    if not found:
        return None
    if peer and not peer['role'] and role:
        peer['role'] = 'passive' if role == 'active' else 'active'
    return dict(role=role, sync=sync, peer=peer)


def works_alone(sensors: list[dict[str, Any]]) -> bool:
    """The sensors say that high availability is off (silence proves nothing)."""
    said = [
        (s.get('state_descr') or '').strip()
        for s in sensors
        if s['sensor_class'] == 'state' and HA_STATES.match((s['sensor_descr'] or '').strip())
    ]
    return bool(said) and all(ALONE.match(text) for text in said)


def partner_on_ha_link(device_id: int, own_macs: set, arp: list, is_firewall: Callable[[str], bool]) -> set:
    """Addresses of the other box: on an interface where the firewall sees nobody but itself and one other firewall,
    that one is its partner (dedicated high-availability link)."""
    seen: dict[Any, set] = {}
    for r in arp:
        if r['device_id'] == device_id and r['port_id']:
            seen.setdefault(r['port_id'], set()).add(bare_mac(r['mac_address']))
    out = set()
    for macs in seen.values():
        others = macs - own_macs
        if len(others) == 1 and macs & own_macs and all(is_firewall(m) for m in others):
            out |= others
    return out


def _same_subnet(a: Iterable[str], b: Iterable[str]) -> int | None:
    """Smallest distance between two addresses of the same /24, None when they share none."""
    best = None
    for x in a:
        for y in b:
            if x != y and x.rsplit('.', 1)[0] == y.rsplit('.', 1)[0]:
                d = abs(int(ipaddress.ip_address(x)) - int(ipaddress.ip_address(y)))
                best = d if best is None else min(best, d)
    return best


def _interfaces(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Sockets of a box, in the order of the box. An aggregate is not one: some systems (Stormshield) type its members
    « ieee8023adLag » and leave it as a plain Ethernet interface, with the MAC address of its members."""
    lag = 'ieee8023adlag'
    member_macs = {r.get('ifPhysAddress') for r in rows if (r.get('ifType') or '').lower() == lag} - {None, ''}
    out = []
    for r in sorted(rows, key=lambda r: number(r.get('ifIndex'))):
        name = r['ifName'] or r.get('ifDescr') or ''
        kind = (r.get('ifType') or '').lower()
        aggregate = kind != lag and r.get('ifPhysAddress') in member_macs
        if aggregate or kind in VIRTUAL_TYPES or VIRTUAL_NAMES.match(name):
            continue
        alias = (r.get('ifAlias') or '').strip('* ')
        out.append(
            dict(
                port_id=r['port_id'],
                name=name,
                description='' if alias == name else alias,
                oper_status=r.get('ifOperStatus') or 'unknown',
                admin_status=r.get('ifAdminStatus') or 'unknown',
                speed_bps=number(r.get('ifSpeed')) or None,
            )
        )
    return out[:MAX_INTERFACES]


def _alerts(src: Sources, dev: int) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    """(health, alerts). The memory of a firewall is shown, never an alert: LibreNMS counts its cache as used."""
    sensors = [s for s in src.sensors.get(dev, []) if s['sensor_class'] != 'count']
    hl = health.device_health(src.cpu.get(dev, []), [], sensors)
    out = []
    for c in hl['components']:
        if c['state'] not in ('warning', 'critical') or ROUTE.search(c['name']):
            continue
        # one of two power supplies without current: the box runs on the other one
        state = 'warning' if c['category'] == 'power_supply' and re.search('unpowered', c['text'], re.I) else c['state']
        out.append(dict(category=c['category'], name=c['name'], state=state, text=c['text']))
    return hl, out[:MAX_ALERTS]


class _Finder:
    def __init__(self, src: Sources, ctx: Context, ouis: dict[str, str], dns_name: Callable[[str], str]):
        self.src, self.ctx, self.ouis, self.dns_name = src, ctx, ouis, dns_name
        self.names = {sw['summary']['device_id']: sw['summary']['name'] for sw in src.switches}
        self.boxes: dict[str, Box] = {}
        self.owner: dict[str, str] = {}  # bare MAC -> box id
        self.pairs: list[dict[str, Any]] = []  # {a, b, proof, level, sync}
        # physical ports of the switches whose description is about a firewall and that are up
        self.described: list[dict[str, Any]] = []
        self.linked_ports = set()  # ports towards another network device
        self.roles_said: dict[int, list] = {}  # device_id -> descriptions that name a role (see describe())
        for sw in src.switches:
            dev = sw['summary']['device_id']
            for p in sw['ports']:
                if any(n['network'] and not ANNOUNCED.search(f'{n["name"]} {n["platform"]}') for n in p['neighbours']):
                    self.linked_ports.add(p['port_id'])
                words = _words(p['description'])
                at, role = _role(words)
                if role and DESCRIBED.search(' '.join(words)):
                    self.roles_said.setdefault(dev, []).append((words, at, role))
            for p in sw['ports']:
                d = self.say(dev, p['description'])
                if d and p['oper_status'] == 'up':
                    self.described.append(dict(device_id=dev, role=d[0], rest=d[1], port=p))

    # -- small questions
    def say(self, device_id: int, text: str) -> tuple[str, tuple] | None:
        return describe(text, self.roles_said.get(device_id, ()))

    def is_firewall(self, mac: str) -> bool:
        m = bare_mac(mac)
        man = self.ctx.manual.get(m) or {}
        if man.get('type'):
            return man['type'] == 'firewall'
        if not firewall_vendor(vendor_of(m, self.ouis), self.ctx.vendor_types):
            return False
        # LibreNMS follows it as something else (switch, access point of the same vendor)
        return not any(self.ctx.librenms.get(ip) not in (None, 'firewall') for ip in self.src.addresses.get(m, []))

    def paired(self, box_id: str) -> bool:
        return any(box_id in (p['a'], p['b']) for p in self.pairs)

    def pair(self, a: str, b: str, proof: str, level: str, sync: str = 'unknown') -> None:
        if a != b and not self.paired(a) and not self.paired(b):
            self.pairs.append(dict(a=a, b=b, proof=proof, level=level, sync=sync))

    def partner(self, box_id: str) -> str | None:
        for p in self.pairs:
            if box_id in (p['a'], p['b']):
                return p['b'] if p['a'] == box_id else p['a']
        return None

    # -- steps
    def followed(self) -> None:
        """Firewalls LibreNMS follows."""
        for d in self.src.devices:
            macs = {bare_mac(p.get('ifPhysAddress')) for p in self.src.ports.get(d['device_id'], [])}
            macs = {m for m in macs if len(m) == 12 and m != '0' * 12}
            box = Box(
                f'device:{d["device_id"]}',
                macs,
                d,
                name=d.get('sysName') or d.get('hostname') or '',
                serial=d.get('serial') or '',
                model=(d.get('hardware') or '').strip(),
                brand=brand_of(d.get('os') or '', ' '.join(str(d.get(k) or '') for k in ('hardware', 'sysDescr')))[0],
            )
            self.boxes[box.id] = box
        for box in list(self.boxes.values()):
            for m in box.macs:
                # two followed boxes with the same address: the pair shares it (virtual address of the cluster)
                if m in self.owner:
                    self.pair(self.owner[m], box.id, 'shared_mac', 'certain')
                else:
                    self.owner[m] = box.id

    def partners(self) -> None:
        """The other box of a pair, from what the followed one says."""
        for box in [b for b in self.boxes.values() if b.device]:
            dev = box.device['device_id']
            ha = high_availability(self.src.sensors.get(dev, []), box.device)
            macs = partner_on_ha_link(dev, box.macs, self.src.own_arp, self.is_firewall)
            if ha:
                box.role = ha['role']
            if not (ha and ha['peer']) and not macs:
                continue
            peer = ha['peer'] if ha else {}
            proof, level = ('ha_sensor', 'certain') if peer else ('ha_link', 'high')
            sync = ha['sync'] if ha else 'unknown'
            other = next(
                (
                    b
                    for b in self.boxes.values()
                    if b is not box
                    and b.device
                    and (
                        b.macs & macs
                        or {b.serial.lower(), b.name.split('.')[0].lower()}
                        & ({peer.get('serial', '').lower(), peer.get('name', '').lower()} - {''})
                    )
                ),
                None,
            )
            if other:
                known = next((p for p in self.pairs if {p['a'], p['b']} == {box.id, other.id}), None)
                if known:
                    known.update(proof=proof, level=level, sync=sync if known['sync'] == 'unknown' else known['sync'])
                else:
                    self.pair(box.id, other.id, proof, level, sync)
                continue
            if self.paired(box.id):
                continue
            silent = Box(
                f'peer:{dev}', set(macs), name=peer.get('name', ''), serial=peer.get('serial', ''), model=box.model,
                brand=box.brand, level=level, role=peer.get('role', ''),
            )  # fmt: skip
            self.boxes[silent.id] = silent
            for m in macs:
                self.owner.setdefault(m, silent.id)
            self.pair(box.id, silent.id, proof, level, sync)

    def places(self) -> dict[str, list[dict[str, Any]]]:
        """{MAC: ports where it is seen}: the ports it is plugged into, else the closest link it is seen behind."""
        by_mac: dict[str, list] = {}
        for s in self.src.sightings:
            if s['device_id'] in self.names:
                by_mac.setdefault(bare_mac(s['mac_address']), []).append(s)
        out = {}
        for mac, seen in by_mac.items():
            near = [s for s in seen if s['macs'] <= MAX_DETAILED_MACS]
            plugged = [s for s in near if s['port_id'] not in self.linked_ports]
            if plugged:
                out[mac] = [dict(s, direct=True) for s in plugged]
            else:
                out[mac] = [dict(min(seen, key=lambda s: (s['macs'], s['port_id'])), direct=False)]
        return out

    def found(self, places: dict[str, list]) -> None:
        """Firewalls seen in the MAC tables only: the addresses of one box are put together."""
        groups: list[dict[str, Any]] = []
        for mac in sorted(m for m in places if m not in self.owner and self.is_firewall(m)):
            ips = self.src.addresses.get(mac, [])
            keys = set()
            for s in places[mac]:
                d = self.say(s['device_id'], s['description'])
                if s['direct'] and d and d[0]:
                    keys.add((s['device_id'], d[0]))  # same switch, same role: one box, one port per zone
                keys.add(s['port_id'])
            same = [
                g for g in groups
                if g['keys'] & keys and _same_subnet(g['ips'], ips) is None
            ]  # fmt: skip
            # behind a link between switches, two addresses say nothing about being one box
            if same and all(s['direct'] for s in places[mac]):
                g = same[0]
                g['macs'].add(mac)
                g['keys'] |= keys
                g['ips'] += ips
            else:
                groups.append(dict(macs={mac}, keys=keys, ips=list(ips)))
        for g in groups:
            first = min(g['macs'])
            vendor = vendor_of(first, self.ouis)
            manual = next((self.ctx.manual[m] for m in sorted(g['macs']) if m in self.ctx.manual), {})
            sure = any(rx.search(vendor) for t, rx in SURE_VENDORS if t == 'firewall')
            box = Box(
                f'mac:{colon_mac(first)}',
                g['macs'],
                name=manual.get('name') or next((n for n in map(self.dns_name, g['ips']) if n), ''),
                brand=brand_of('', vendor)[0],
                level='manual' if manual.get('type') == 'firewall' else 'high' if sure else 'probable',
            )
            self.boxes[box.id] = box
            for m in g['macs']:
                self.owner[m] = box.id
        # two boxes with neighbouring addresses at the same place: probably a pair
        boxes = [b for b in self.boxes.values() if b.id.startswith('mac:')]
        for i, a in enumerate(boxes):
            for b in boxes[i + 1 :]:
                ia, ib = ([ip for m in x.macs for ip in self.src.addresses.get(m, [])] for x in (a, b))
                pa, pb = ({s['port_id'] for m in x.macs for s in places[m]} for x in (a, b))
                if a.brand == b.brand and pa & pb and _same_subnet(ia, ib) == 1:
                    self.pair(a.id, b.id, 'addresses', 'probable')

    def announced(self) -> None:
        """LLDP/CDP: links of the followed firewalls, and firewalls that only announce themselves."""
        ports = {p['port_id']: (sw['summary']['device_id'], p) for sw in self.src.switches for p in sw['ports']}
        for n in self.src.neighbours:
            if n['local_port_id'] not in ports:
                continue
            dev, p = ports[n['local_port_id']]
            text = f'{n.get("remote_hostname") or ""} {n.get("remote_platform") or ""}'
            target = f'device:{n.get("remote_device_id")}'
            if target not in self.boxes:
                if n.get('remote_device_id') or not ANNOUNCED.search(text) or NOT_A_FIREWALL.search(text):
                    continue
                host = (n.get('remote_hostname') or '').strip()
                mac = bare_mac(n.get('remote_port'))
                target = self.owner.get(mac) or next(
                    (b.id for b in self.boxes.values() if host and b.name.lower() == host.lower()), ''
                )
                if not target:
                    target = f'lldp:{host or n["local_port_id"]}'[:80]
                    self.boxes[target] = Box(
                        target, {mac} if len(mac) == 12 else set(), name=host, brand=brand_of('', text)[0],
                        model=model_in(text), level='certain',
                    )  # fmt: skip
                    if len(mac) == 12:
                        self.owner[mac] = target
            self.link(self.boxes[target], dev, p['port_id'], p['short_name'], p['description'], p, 'lldp', True)

    def link(self, box, dev, port_id, port, description, state, seen, direct, aggregate=False) -> None:
        key = (dev, port_id)
        if key in box.links:
            return
        box.links[key] = dict(
            switch=dict(device_id=dev, name=self.names[dev]),
            port_id=port_id,
            port=port,
            description=description,
            oper_status=state.get('oper_status') or 'unknown',
            speed_bps=state.get('speed_bps') or None,
            aggregate=aggregate,
            direct=direct,
            source=seen,
        )

    def cables(self, places: dict[str, list]) -> None:
        """Ports of each box: where its addresses are seen, then the ports whose description gives the same role on the
        same switch; the ports of the other role, with the same words, are those of its partner."""
        for mac, seen in sorted(places.items()):
            box = self.boxes.get(self.owner.get(mac, ''))
            if not box:
                continue
            for s in seen:
                if not s['direct'] and box.links:
                    continue
                self.link(
                    box, s['device_id'], s['port_id'], short_name(s['port'] or ''), (s['description'] or '').strip('* '),
                    dict(oper_status=s['oper_status'], speed_bps=number(s['speed'])), 'mac_table', s['direct'], s['aggregate'],
                )  # fmt: skip
        for box in list(self.boxes.values()):
            for link in [x for x in box.links.values() if x['direct'] and x['source'] != 'lldp']:
                dev = link['switch']['device_id']
                said = self.say(dev, link['description'])
                if not said or not said[0]:
                    continue
                near = [d for d in self.described if d['device_id'] == dev and d['role']]
                if link['aggregate']:  # the cables of the aggregate rather than the aggregate
                    near = [d for d in near if d['rest'][: len(said[1])] == said[1]]
                mine = [d for d in near if d['role'] == said[0]]
                for d in mine:
                    self.link(
                        box,
                        dev,
                        d['port']['port_id'],
                        d['port']['short_name'],
                        d['port']['description'],
                        d['port'],
                        'description',
                        True,
                    )
                if link['aggregate'] and mine:
                    box.links.pop((dev, link['port_id']), None)
                words = {d['rest'] for d in mine} | {said[1]}
                theirs = [d for d in near if d['role'] != said[0]]
                if not any(d['rest'] in words for d in theirs):
                    continue
                other = self.partner(box.id)
                if not other:
                    owners = {
                        b.id for b in self.boxes.values() for d in theirs
                        if b is not box and (dev, d['port']['port_id']) in b.links
                    }  # fmt: skip
                    if len(owners) > 1:
                        continue
                    other = next(iter(owners), '')
                    if not other:
                        other = f'peer:{box.id}'
                        self.boxes[other] = Box(other, brand=box.brand, level='probable')
                    self.pair(box.id, other, 'port_descriptions', 'probable')
                    if self.partner(box.id) != other:
                        continue
                for d in theirs:
                    self.link(
                        self.boxes[other],
                        dev,
                        d['port']['port_id'],
                        d['port']['short_name'],
                        d['port']['description'],
                        d['port'],
                        'description',
                        True,
                    )

    def roles(self) -> None:
        """Without a sensor: the box whose addresses are seen works, its partner with links up but silent waits."""
        for p in self.pairs:
            a, b = self.boxes[p['a']], self.boxes[p['b']]
            if a.role or b.role:
                for x, y in ((a, b), (b, a)):
                    if not x.role:
                        x.role = 'passive' if y.role == 'active' else 'active'
                continue
            seen = [any(x['source'] == 'mac_table' and x['direct'] for x in box.links.values()) for box in (a, b)]
            if seen[0] != seen[1]:
                a.role, b.role = ('active', 'passive') if seen[0] else ('passive', 'active')


def _member(finder: _Finder, box: Box) -> dict[str, Any]:
    src, d = finder.src, box.device
    links = sorted(box.links.values(), key=lambda x: (not x['direct'], x['switch']['name'].lower(), x['port_id']))
    ips = []
    if d and ipv4(d.get('hostname')):
        ips.append(d['hostname'])
    for m in sorted(box.macs):
        ips += [ip for ip in src.addresses.get(m, []) if ip not in ips]
    model = box.model or next((x for x in (model_in(link['description']) for link in links) if x), '')
    out = dict(
        id=box.id,
        name=box.name,
        followed=bool(d),
        device_id=d['device_id'] if d else None,
        hostname=(d.get('hostname') or '') if d else '',
        brand=box.brand or 'generic',
        model=model,
        os=(d.get('os') or '') if d else '',
        version=(d.get('version') or '') if d else '',
        serial=box.serial,
        proof_level=box.level,
        role=box.role or None,
        reachable=(d.get('status') in (1, '1', True)) if d else None,
        uptime_seconds=int(number(d.get('uptime'))) if d and d.get('uptime') is not None else None,
        cpu_percent=None,
        memory_percent=None,
        sessions=None,
        alerts=[],
        macs=[colon_mac(m) for m in sorted(box.macs)],
        addresses=ips[:MAX_ADDRESSES],
        address_count=len(ips),
        interfaces=[],
        links=links,
    )
    if d:
        dev = d['device_id']
        hl, out['alerts'] = _alerts(src, dev)
        out['cpu_percent'] = hl['cpu_percent']
        memory = [v for v in src.memory.get(dev, []) if v <= 100]
        out['memory_percent'] = float(round(memory[0])) if memory else None
        out['sessions'] = next(
            (
                int(number(s['sensor_current']))
                for s in src.sensors.get(dev, [])
                if s['sensor_class'] == 'count' and SESSIONS.match((s['sensor_descr'] or '').strip())
            ),
            None,
        )
        out['interfaces'] = _interfaces(src.ports.get(dev, []))
    return out


def _cluster_name(members: list[dict[str, Any]]) -> str:
    """Name of a pair: what the two names share (fw-core-a, fw-core-b -> fw-core), else the followed one."""
    names = [m['name'].split('.')[0] if not ipv4(m['name']) else m['name'] for m in members if m['name']]
    if len(names) == 2:
        i = 0
        while i < min(map(len, names)) and names[0][i].lower() == names[1][i].lower():
            i += 1
        common = names[0][:i].rstrip('-_. ')
        # a separator just after: the names differ by a suffix only
        if len(common) >= 3 and all(len(n) - len(common) <= 3 for n in names):
            return common
    return names[0] if names else ''


def firewalls(src: Sources, ctx: Context, ouis: dict[str, str], dns_name: Callable[[str], str]) -> list[dict[str, Any]]:
    """Body of the `firewalls` document: [{id, name, ha, pair {proof, level, sync} or null, members}], followed first."""
    f = _Finder(src, ctx, ouis, dns_name)
    f.followed()
    f.partners()
    places = f.places()
    f.found(places)
    f.announced()
    f.cables(places)
    f.roles()
    out, done = [], set()
    for box in f.boxes.values():
        if box.id in done:
            continue
        other = f.partner(box.id)
        members = [_member(f, f.boxes[i]) for i in (box.id, other) if i]
        members.sort(key=lambda m: m['role'] != 'active')
        done |= {m['id'] for m in members}
        pair = next((p for p in f.pairs if box.id in (p['a'], p['b'])), None)
        if pair:
            ha = 'on' if pair['level'] == 'certain' else 'deduced'
        else:
            ha = 'off' if box.device and works_alone(src.sensors.get(box.device['device_id'], [])) else 'unknown'
        out.append(
            dict(
                id=box.id,
                name=_cluster_name(members),
                ha=ha,
                pair=dict(proof=pair['proof'], level=pair['level'], sync=pair['sync']) if pair else None,
                members=members,
            )
        )
    out.sort(key=lambda c: (not any(m['followed'] for m in c['members']), c['name'].lower() or '~', c['id']))
    return out
