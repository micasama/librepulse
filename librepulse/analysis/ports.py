"""ports.py - what a LibreNMS port row means on a faceplate: physical or not, member / slot / number, medium,
speed, errors, idle time, and why an outage there deserves an alert.

Port names of every brand are read: HPE Comware, Aruba, Cisco, Juniper, Extreme, Netgear, Ruckus, Huawei, MikroTik,
Dell, Allied Telesis, ProCurve...

micasama - GPL-3.0-or-later
"""

from __future__ import annotations

import re
from typing import Any

from .endpoints import device_label

# -- physical port or not ---------------------------------------------------------------------------------------------
# Interfaces that are not faceplate ports, from their SNMP type (ifType): VLAN interfaces, aggregates, loopbacks,
# tunnels... Essential on ProCurve/Aruba, where a VLAN interface carries the VLAN name: a VLAN named "402" or
# "SERVERS 2" would otherwise be taken for port 402 or port 2.
VIRTUAL_IF_TYPES = {
    'l3ipvlan',
    'l2vlan',
    'propvirtual',
    'ieee8023adlag',
    'softwareloopback',
    'tunnel',
    'mplstunnel',
    'ppp',
    'pppmultilinkbundle',
    'bridge',
    'ieee8021qbridge',
    'other-virtual',
    'ifpvc',
    'aal5',
    'atmsubinterface',
    'propmultiplexor',
    'l3ipxvlan',
    'virtualipaddress',
    'mpls',
    'gre',
    'ipoverclaw',
    'pip',
    'proppointtopointserial',  # internal ports of Cisco Business and Ubiquiti switches
    'otnotu',
    'ilan',
    'ifvfitype',
    'rs232',  # console port
}
NUMERIC_IF_TYPES = {
    '53': 'propvirtual',
    '24': 'softwareloopback',
    '131': 'tunnel',
    '135': 'l2vlan',
    '136': 'l3ipvlan',
    '161': 'ieee8023adlag',
}
NOT_FACEPLATE = re.compile(
    r'^(vlan|nu\d|null|inloop|loop|register|bridge|route-agg|trk|default_vlan|lo\d|lo$|cpu|stack|lag|ap\d|ve\d|ae\d|'
    r'port-channel|po\d|bond|tunnel|irb|vtep|vxlan|nve|mgmt|appgig|console|bluetooth|jsrv|pf[eh]|bme|cbp|dsc|esi|oob|'
    r'lsi|mtun|pi[mp]|pp0|pp[de]\d|tap|wlan|vcp|st\d|fab\d|swfab|demux|em\d|avs\d|reth|sa\d|of\d|'
    r'(gre|ipip|gr|ip|lc|lt|mt|pd|pe|sp|ud|vt|si|fti)(\d*$|-\d)|'  # Juniper: services, not sockets
    r'(fa|fastethernet|gi|gigabitethernet)0$)',  # Cisco: management port next to Gi1/0/1
    re.I,
)
# port name patterns, most precise first: (member, slot, number)
PORT3 = re.compile(r'^(.*?)(\d+)/(\d+)/(\d+)$')  # GigabitEthernet1/0/24, 1/1/24 (Aruba CX), ge-0/0/1 (Juniper)
PORT4 = re.compile(r'^([A-Za-z]+)(\d+)/(\d+)/\d+/(\d+)$')  # Gi1/3/0/24: Cisco chassis 1 of a pair, line card 3
PORT2 = re.compile(r'^(.*?)(\d+)/(\d+)$')  # FastEthernet0/1 (Cisco), 1/24 (ProCurve stack), 0/1 (Ubiquiti)
SLOT_PORT = re.compile(  # Extreme in a stack: 2:5 (EXOS), "Slot: 2 Port: 5" (BOSS)
    r'^(?:(?:slot|unit):? *)?(\d+)(?::| +port:? *)(\d+)$', re.I
)
DOTTED = re.compile(r'^port(\d+)\.(\d+)\.(\d+)$', re.I)  # port1.0.24 (AlliedWare Plus)
UNIT_PORT = re.compile(r'^(\d+)/(x?[eg])(\d+)$')  # 1/g5, 1/xg1 (Dell PowerConnect, older Cisco Business)
PORT1 = re.compile(r'^([A-Za-z][A-Za-z +_-]*?)[ -]?(\d+)$')  # ether1, sfp-sfpplus1, Port 1, Ethernet24

# Names written as a sentence, brought back to the usual form before anything else is read
SPELLED_NAMES = tuple(
    (re.compile(pattern, re.I), form)
    for pattern, form in (
        (r'^((?:[a-z]+ethernet|port) ?[\d/]+) ?: ?(?:.*\b)?(?:copper|fib(?:er|re))$', r'\1'),  # TP-Link
        (r'^(eth\d+/\d+(?:/\d+)?) ?\(port ?\d+\)$', r'\1'),  # SONiC: Eth6/3(Port1)
        (r'^eth-(\d+)-(\d+)$', r'Ethernet\1/\2'),  # FS, Centec: eth-0-1
        (r'^ethernet port (\d+)-(\d+)$', r'Ethernet\1/\2'),  # Moxa with modules
        (r'^slot:? (\d+),? port:? (\d+)$', r'\1:\2'),  # Extreme VOSS
        (r'^rmon port 0*(\d+) on unit (\d+)$', r'\2:\1'),  # 3Com
        (r'^p(\d+)\.(\d+)$', r'Port\1/\2'),  # Siemens Scalance
        (r'^port (\d+) on \S.*$', r'Port \1'),
        (r'^2\.5gigabitethernet ?', 'TwoGigabitEthernet'),
        (r'^([a-z]+ethernet)/(\d+)$', r'\1\2'),
    )
)
MODULE_GIGABIT = re.compile(r'^ethernet port g(\d+)$', re.I)  # Moxa: G1 to G4 next to the ports 1 to 24
FIBRE_NAME = re.compile(r': ?(?:.*\b)?fib(?:er|re)$', re.I)

MEDIA_PREFIXES = (
    ('100ge', 'qsfp28'),  # Huawei: 100GE1/0/1, 40GE..., 25GE..., 10GE..., XGigabitEthernet...
    ('40ge', 'qsfp'),
    ('25ge', 'sfp28'),
    ('10ge', 'sfp+'),
    ('xgigabitethernet', 'sfp+'),
    ('extreme-ethernet', 'sfp+'),  # Supermicro
    ('qx-ethernet', 'qsfp'),
    ('hundredgig', 'qsfp28'),
    ('hu', 'qsfp28'),
    ('twoh', 'qsfp28'),  # 200 and 400 Gb/s: same size of cage
    ('fou', 'qsfp28'),
    ('fif', 'sfp56'),
    ('fortygig', 'qsfp'),
    ('fo', 'qsfp'),
    ('twentyfivegig', 'sfp28'),
    ('twe', 'sfp28'),
    ('ten-gig', 'sfp+'),
    ('tengig', 'sfp+'),
    ('te', 'sfp+'),
    ('xg', 'sfp+'),
    ('xe-', 'sfp+'),
    ('et-', 'qsfp'),
    ('sfp-sfpplus', 'sfp+'),
    ('sfp28', 'sfp28'),
    ('qsfp', 'qsfp'),
    ('sfpplus', 'sfp+'),
    ('sfp', 'sfp'),
    ('m-gig', 'management'),
    ('mgmt', 'management'),
    ('meth', 'management'),
    ('oobm', 'management'),
    ('management', 'management'),
    ('me0', 'management'),
    ('em0', 'management'),
    ('fxp', 'management'),
    ('vme', 'management'),
)
SHORT_NAMES = (
    ('Ten-GigabitEthernet', 'XGE'),
    ('TwentyFiveGigE', 'WGE'),
    ('TwentyFiveGigabitEthernet', 'Twe'),
    ('FortyGigabitEthernet', 'Fo'),
    ('FortyGigE', 'FGE'),
    ('TwoHundredGigabitEthernet', 'TwoH'),
    ('TwoHundredGigE', 'TwoH'),
    ('FourHundredGigabitEthernet', 'FourH'),
    ('FourHundredGigE', 'FourH'),
    ('HundredGigabitEthernet', 'Hu'),
    ('HundredGigE', 'HGE'),
    ('TenGigabitEthernet', 'Te'),
    ('TwoGigabitEthernet', 'Tw'),
    ('FiveGigabitEthernet', 'Fi'),
    ('GigabitEthernet', 'GE'),
    ('FastEthernet', 'FE'),
    ('Ethernet', 'Eth'),
)


def is_virtual(if_type: Any) -> bool:
    t = str(if_type or '').strip().lower()
    return NUMERIC_IF_TYPES.get(t, t) in VIRTUAL_IF_TYPES


def is_aggregate(if_type: Any, name: Any) -> bool:
    """Aggregated link. Cisco IOS gives its Port-channel the type of any virtual interface: its name says it."""
    t = str(if_type or '').strip().lower()
    return t in ('ieee8023adlag', '161') or (t in ('propvirtual', '53') and bool(PORT_CHANNEL.match(name or '')))


def medium_from_name(name: str) -> str:
    """Physical kind of a port from its name: rj45, sfp, sfp+, sfp28, qsfp, qsfp28 or management."""
    t = name.lower()
    for prefix, medium in MEDIA_PREFIXES:
        if t.startswith(prefix) and not (prefix in ('te', 'hu', 'fo', 'twe') and not re.match(r'^[a-z]+\d', t)):
            return medium
    return 'rj45'


def plain_name(name: str) -> str:
    """« gigabitEthernet 1/0/1 : copper » -> « gigabitEthernet 1/0/1 »; a usual name is left as it is."""
    for pattern, form in SPELLED_NAMES:
        plain, found = pattern.subn(form, name.strip())
        if found:
            return plain
    return name


def short_name(name: str) -> str:
    plain = plain_name(name)
    if plain != name:  # « gigabitEthernet 1/0/1 » -> GigabitEthernet1/0/1
        name = re.sub(r'^gigabitethernet ', 'GigabitEthernet', plain, flags=re.I)
        name = re.sub(r'^ten-gigabitethernet ', 'Ten-GigabitEthernet', name, flags=re.I)
    for long_, short in SHORT_NAMES:
        name = name.replace(long_, short)
    return name


def _member_number(text: str) -> int:
    """Stack member as an integer: '2' -> 2; a module letter of a modular ProCurve ('B') -> its rank (2)."""
    return int(text) if text.isdigit() else ord(text.upper()) - 64


def split_name(name: str, fast_ethernet_switch: bool) -> tuple[int, int, int, str] | None:
    """(member, slot, number, medium) of a port name, or None when it is not a physical faceplate port."""
    fibre = bool(FIBRE_NAME.search(name))
    name = plain_name(name)
    t = name.lower()
    slot_port = SLOT_PORT.match(name)
    if slot_port:  # Extreme stack: the slot is the stack member
        return int(slot_port.group(1)), 0, int(slot_port.group(2)), 'rj45'
    dotted = DOTTED.match(name)
    if dotted:
        return int(dotted.group(1)), int(dotted.group(2)), int(dotted.group(3)), 'rj45'
    if '.' in name or ':' in name or NOT_FACEPLATE.match(t):
        return None
    gigabit = MODULE_GIGABIT.match(name)
    if gigabit:
        return 1, 1, int(gigabit.group(1)), 'rj45'
    unit = UNIT_PORT.match(t)
    if unit:
        return int(unit.group(1)), 0, int(unit.group(3)), medium_from_name(unit.group(2) + unit.group(3))
    pair = PORT4.match(name)
    if pair:  # each line card is drawn as a member: 13 = line card 3 of chassis 1
        return int(pair.group(2)) * 10 + int(pair.group(3)), 0, int(pair.group(4)), medium_from_name(name)
    m = PORT3.match(name)
    if m:
        member, slot, number = m.group(2), m.group(3), int(m.group(4))
        if m.group(1).lower().startswith(('ge-', 'xe-', 'et-', 'mge-')):  # Juniper: FPC/PIC/port, numbered from 0
            member, number = str(int(m.group(2)) + 1), number + 1
    elif PORT2.match(name):
        m = PORT2.match(name)
        member, slot, number = (
            ('1', m.group(2), int(m.group(3))) if m.group(1) else (str(max(1, int(m.group(2)))), '0', int(m.group(3)))
        )
    elif re.fullmatch(r'\d+', name):  # ProCurve: 1 to 24
        member, slot, number = '1', '0', int(name)
    elif re.fullmatch(r'[A-Z]\d+', name):  # modular ProCurve: A1, B12...
        member, slot, number = name[0], '0', int(name[1:])
    elif PORT1.match(name):
        member, slot, number = '1', '0', int(PORT1.match(name).group(2))
    else:
        return None
    medium = medium_from_name(name)
    # Cisco with FastEthernet ports: the GigabitEthernet ones are the uplinks (cages or combo)
    if fast_ethernet_switch and t.startswith(('gigabitethernet', 'gi')) and medium == 'rj45':
        medium = 'sfp'
    if fibre and medium == 'rj45':
        medium = 'sfp'
    return _member_number(member), int(slot), number, medium


PORT_CHANNEL = re.compile(r'^(port-channel|po) ?\d+$', re.I)
LINK_AGGREGATE = re.compile(r'^link aggregate', re.I)
# Netgear, Dell N-Series and EdgeSwitch say the speed a port is made for: "Slot: 0 Port: 25 10G - Level"
MADE_FOR = re.compile(r'port: *\d+ +(\d+)G - level', re.I)
STACKING_SPEEDS = {20e9, 21e9}  # Dell N-Series: sockets at the back, only for the stack
FAST_ETHERNET = re.compile(
    r'^fa(stethernet)? ?(\d+/\d|[1-9])', re.I
)  # not Fa0, the management port of a Gigabit switch


def made_for(row: dict[str, Any]) -> float | None:
    """Speed in b/s that the description of a port announces, whether it is up or not."""
    m = MADE_FOR.search(row.get('ifDescr') or '')
    return int(m.group(1)) * 1e9 if m else None


def _socket_name(name: str, depth: int) -> str:
    """Name of the socket of a port. A 40 or 100 Gb/s cage split in four gives four ports: 1/1/25:1 to 1/1/25:4, or one
    level more than the other names of the switch (Ethernet1/15/1 next to Ethernet1/14)."""
    if '/' in name and ':' in name:
        return name.split(':', 1)[0]
    if depth and name.count('/') == depth + 1:
        return name.rsplit('/', 1)[0]
    return name


def faceplate_ports(rows: list[dict[str, Any]]) -> list[tuple[dict[str, Any], tuple[int, int, int, str]]]:
    """The rows that are faceplate ports, with (member, slot, number, medium); management ports left out."""
    names = [plain_name(r.get('ifName') or '') for r in rows if not is_virtual(r.get('ifType'))]
    fast = any(FAST_ETHERNET.match(n) for n in names)
    # Cisco 9300 and others: GigabitEthernet0/0 is the management port when the faceplate ports are x/y/z
    three_levels = any(PORT3.match(n) for n in names)
    levels = [n.count('/') for n in names if '/' in n and not NOT_FACEPLATE.match(n)]
    depth = max(set(levels), key=levels.count) if levels else 0
    out = []
    for r in rows:
        n = r.get('ifName') or ''
        if not n or is_virtual(r.get('ifType')) or LINK_AGGREGATE.match(r.get('ifDescr') or ''):
            continue
        if made_for(r) in STACKING_SPEEDS:
            continue
        socket = _socket_name(n, depth) if plain_name(n) == n else n
        parts = split_name(socket, fast)
        if not parts or parts[3] == 'management':
            continue
        if socket != n and parts[3] in ('rj45', 'sfp+'):
            parts = (*parts[:3], 'qsfp')  # only a QSFP cage is split
        if three_levels and PORT2.match(n) and not PORT3.match(n) and n.lower().startswith(('gi', 'gigabit')):
            continue
        if n == 'eth0' and any(DOTTED.match(x) for x in names):  # AlliedWare Plus: management port
            continue
        out.append((r, parts))
    return out


# -- speed, errors, activity ------------------------------------------------------------------------------------------
# slow ports: 10 Mb/s always; 100 Mb/s only on a Gigabit-capable port (otherwise it is its normal speed).
# A discreet mark, never an alert: damaged cable (2 pairs of 4), failed negotiation, or old device.
MODELS_100M = re.compile(r'\b(2512|2524|2626|2650)\b|(?<![\d.])(2510|2520|2530|2610|2615|2620|2915)-\d+(?![\dG])', re.I)


def gigabit_capable(name: str, model: str) -> bool:
    n = (name or '').lower()
    if re.match(r'(gigabit|ten-gigabit|twenty|forty|hundred|xge|ge\d|te\d|gi\d|tw|fo|hu|mgig|multigig|1/1/|x\d)', n):
        return True
    if re.match(r'(fastethernet|fa\d|ethernet\d|eth\d)', n):
        return False  # Comware "Ethernet1/0/1", Cisco "Fa0/1": 10/100
    return not MODELS_100M.search(model or '')  # ProCurve (numbered ports): depends on the model


def slow_speed(port: dict[str, Any], model: str) -> int | None:
    """10 or 100 when the port runs slower than it should, else None."""
    if port['oper_status'] != 'up':
        return None
    mbps = round((port['speed_bps'] or 0) / 1e6)
    if mbps == 10:
        return 10
    if mbps == 100 and gigabit_capable(port['name'], model):
        return 100
    return None


def number(value: Any) -> float:
    """LibreNMS numeric column as float; None and unreadable values count as 0 (rates of a port never polled)."""
    try:
        return float(value)
    except (TypeError, ValueError):
        return 0.0


# LibreNMS divides what a counter gained by the time between two polls: when a counter starts again from 0 (switch or
# card restarted), it can write hundreds of Gbit/s. Above this share of the speed of the port, the figure is no traffic.
IMPOSSIBLE_RATE = 1.5


def bit_rate(octets: Any, speed_bps: float | None) -> float:
    """Bits per second of a port, 0 when the port could not have carried them."""
    bits = number(octets) * 8
    return 0.0 if speed_bps and bits > speed_bps * IMPOSSIBLE_RATE else bits


def traffic_and_errors(row: dict[str, Any], speed_bps: float | None) -> dict[str, Any]:
    """Traffic, utilisation and errors of a port row. Errors count only on a port that is up: on a port that is down,
    LibreNMS keeps the rate of its last active poll (frozen, sometimes huge), kept apart as stale errors."""
    up = row.get('ifOperStatus') == 'up'
    bits_in, bits_out = (bit_rate(row.get(f'if{way}Octets_rate'), speed_bps) for way in ('In', 'Out'))
    e_in, e_out = number(row.get('ifInErrors_rate')), number(row.get('ifOutErrors_rate'))
    packets = number(row.get('ifInUcastPkts_rate')) + number(row.get('ifOutUcastPkts_rate'))
    return dict(
        traffic_in_bps=bits_in,
        traffic_out_bps=bits_out,
        utilisation_percent=round(max(bits_in, bits_out) / speed_bps * 100, 1) if speed_bps and up else 0,
        errors_in_per_second=round(e_in, 2) if up else 0,
        errors_out_per_second=round(e_out, 2) if up else 0,
        error_ratio_percent=round((e_in + e_out) / (packets + e_in + e_out) * 100, 3)
        if up and packets > 0 and e_in + e_out > 0
        else None,
        stale_errors_per_second=0 if up else round(e_in + e_out, 2),
    )


def description(row: dict[str, Any]) -> str:
    """Description someone gave to the port ('' for the one the switch makes up from its name)."""
    alias, name = row.get('ifAlias'), row.get('ifName')
    return (alias or '').strip('* ') if alias not in (None, name, f'{name} Interface') else ''


def seconds_in_state(if_last_change: Any, uptime: int) -> int | None:
    """Seconds since the port took its state: ifLastChange (hundredths of a second since boot) against the uptime."""
    last_change = int(number(if_last_change) / 100)
    return uptime - last_change if uptime and last_change and last_change <= uptime else None


def inactivity(
    entry: list | None, up: bool, in_state: int | None, uptime: int, last_outage: int | None, now: int
) -> tuple[int, bool, list]:
    """(idle seconds, never seen up, new memory entry) of a port.

    Memory entry: [last seen up, tracked since, updated] (Unix seconds; 0 = never seen up). LibreNMS only knows the
    last change since the switch booted: a reboot erases it. The memory keeps, run after run, the last time each port
    was seen up. For a port that is down, the last time seen up is the latest of: the memory, its last change of state,
    its last outage in the LibreNMS event log. Never seen up: idle at least since tracking began (switch boot at the
    first run)."""
    seen, since = (entry[0], entry[1]) if entry else (0, now - uptime if uptime else now)
    if up:
        seen = now
    else:
        if in_state is not None:
            seen = max(seen, now - in_state)
        if last_outage:
            seen = max(seen, last_outage)
    new_entry = [round(seen), round(since), round(now)]
    if up:
        return 0, False, new_entry
    return round(now - (seen or since)), not seen, new_entry


# a down port whose last known activity is the restart of the switch (within this margin of the boot)
RESTART_MARGIN = 900


def idle_since_restart(up: bool, idle: int, uptime: int, now: int) -> bool:
    """Down port of which nothing older than the restart of the switch is known: a restart resets ifLastChange, and the
    memory did not know the port before it. idle_seconds then counts from the restart: the port may be idle for longer.
    """
    return not up and bool(uptime) and abs(idle - uptime) <= RESTART_MARGIN


DEDUCED = 'STP'  # protocol of a neighbour deduced from the spanning tree and the MAC tables (cabling.py)


def is_network_neighbour(neighbour: dict[str, Any], end_devices: re.Pattern) -> bool:
    """LLDP/CDP neighbour that is a network device (switch, router, server followed by LibreNMS). An end device (phone,
    access point, camera) usually announces its MAC address as port, or has a name of END_DEVICE_NEIGHBOURS."""
    return bool(neighbour.get('device_id')) or not (
        end_devices.match(neighbour.get('name') or '') or MAC_TEXT.match(neighbour.get('port') or '')
    )


MAC_TEXT = re.compile(r'^([0-9a-f]{2}[:-]){5}[0-9a-f]{2}$', re.I)


# type of a module LibreNMS read, when it does not say « Copper »: « 1000_BASE_T_AN_SFP », « 10GBASE-CR », « STACK_SFP_PLUS »
COPPER_MODULE = re.compile(r'base[-_ ]?(t|cr\d?)(?![a-z])|copper|twinax|\bdac\b|^stack_', re.I)


def is_copper_module(module: dict[str, Any]) -> bool:
    """Copper module or cable in an SFP cage: the port is not an optical one."""
    cable = module.get('cable') or ''
    return 'copper' in cable.lower() if cable else bool(COPPER_MODULE.search(module.get('type') or ''))


def watch_reason(port: dict[str, Any], keywords: re.Pattern) -> dict[str, str] | None:
    """Why an outage on this port deserves an alert; None for an ordinary access port."""
    uplink = next((n for n in port['neighbours'] if n['network']), None)
    if uplink:
        return dict(reason='uplink', detail=uplink['name'])
    access_point = next((n for n in port['neighbours'] if n['access_point']), None)
    if access_point:
        name = access_point['name']
        return dict(reason='access_point', detail=name if name != '?' else port['description'])
    if port['medium'] != 'rj45':
        return dict(reason='copper_module' if port['copper_module'] else 'optical', detail='')
    if (port['speed_bps'] or 0) >= 1e10:
        return dict(reason='high_speed', detail='')
    if keywords.search(port['description'] or ''):
        return dict(reason='flagged', detail=port['description'])
    return None


def connected_to(port: dict[str, Any]) -> str:
    """What is plugged into the port, in a few words: network neighbour, else first known device, else device count."""
    for n in port['neighbours']:
        if n['name']:
            return n['name'] + (f" ({n['port']})" if n['port'] else '')
    devices = port['devices']
    if devices:
        d = devices[0]
        return device_label(d) + (f' +{len(devices) - 1}' if len(devices) > 1 else '')
    return f"{port['mac_count']} devices" if (port['mac_count'] or 0) > 1 else ''


def unused(port: dict[str, Any], days: int) -> bool:
    """Faceplate port down (or disabled) for at least `days` days, without LLDP/CDP neighbour; or down since the restart
    of the switch at least (nothing older known), when the restart is at least a quarter of `days` old (7 days for 30):
    rather than not listed at all until the switch has run `days` days."""
    if port['oper_status'] == 'up' or port['neighbours']:
        return False
    idle = port['idle_seconds']
    return idle >= days * 86400 or (bool(port.get('idle_since_restart')) and idle >= days * 86400 // 4)
