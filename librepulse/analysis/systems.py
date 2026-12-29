"""systems.py - what a server says of itself through LibreNMS: its operating system, virtual or physical, its memory, its
network cards, the DHCP scopes it serves, the virtual machines it hosts. Pure functions over the rows of LibreNMS; what is
not read is '' or None or an empty list, never made up.

micasama - GPL-3.0-or-later
"""

from __future__ import annotations

import re
from collections.abc import Iterable
from typing import Any

MAX_PORTS, MAX_SCOPES, MAX_GUESTS = 32, 200, 500

FAMILIES = (  # distribution named by the system -> family; the first one found wins
    ('proxmox', r'proxmox'), ('raspberry', r'raspbian|raspberry'), ('debian', r'debian'), ('ubuntu', r'ubuntu'),
    ('almalinux', r'alma ?linux'), ('rocky', r'rocky'), ('centos', r'centos'), ('fedora', r'fedora'),
    ('redhat', r'red ?hat|rhel'), ('opensuse', r'suse|\bsles'), ('alpine', r'alpine'), ('oracle', r'oracle'),
)  # fmt: skip
FAMILIES_RE = tuple((family, re.compile(rx, re.I)) for family, rx in FAMILIES)
NAMES = {
    'vmware-esxi': ('vmware', 'VMware ESXi'), 'vmware-vcsa': ('vmware', 'VMware vCenter Server'),
    'proxmox': ('proxmox', 'Proxmox VE'), 'freebsd': ('freebsd', 'FreeBSD'), 'openbsd': ('openbsd', 'OpenBSD'),
    'netbsd': ('netbsd', 'NetBSD'), 'macosx': ('apple', 'macOS'), 'solaris': ('solaris', 'Solaris'),
    'aix': ('aix', 'AIX'),
}  # fmt: skip
HYPERVISORS = {  # MAC addresses each hypervisor gives to its virtual machines
    '00:50:56': 'vmware', '00:0c:29': 'vmware', '00:05:69': 'vmware', '00:15:5d': 'hyperv', '00:1d:d8': 'hyperv', '52:54:00': 'kvm',
    'bc:24:11': 'kvm', '00:16:3e': 'xen', '08:00:27': 'virtualbox',
}  # fmt: skip
HARDWARE_WORDS = (
    ('vmware', r'vmware'), ('hyperv', r'hyper-?v'), ('kvm', r'\b(kvm|qemu|bochs)\b'), ('xen', r'\bxen\b'),
    ('virtualbox', r'virtualbox'),
)  # fmt: skip
NOT_A_CARD = re.compile(  # filters of Windows, bridges, tunnels, containers: not a card, or the same card once more
    r'-\d{4}$|wfp|qos packet|npcap|native mac|filter driver|wan miniport|teredo|isatap|kernel debug|loopback|bluetooth'
    r'|^(lo|veth|br-|docker|virbr|tap|tun|vnet|fwbr|fwpr|fwln|cali|flannel|cni)\w*',
    re.I,
)
SLOT = re.compile(r'\bat ([0-9a-f]+):[0-9a-f]{2}\.\d', re.I)  # « Device vmnic0 at 129:00.0 »: bus of the PCI card


def _number(v: Any) -> float | None:
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def _mac(v: Any) -> str:
    return re.sub(r'[^0-9a-f]', '', str(v or '').lower())


# ---- operating system


def _family(text: str) -> str:
    return next((family for family, rx in FAMILIES_RE if rx.search(text)), '')


def system(device: dict[str, Any], ports: list[dict[str, Any]]) -> dict[str, str] | None:
    """{family, name, release, build, kernel, hypervisor} of a server; None: LibreNMS does not know its system.
    hypervisor: the one whose virtual machine it is, '' when it is a real machine or when nothing says so."""
    os = device.get('os') or ''
    if device.get('type') == 'management' or os in ('', 'ping', 'generic'):
        return None
    version, features = (device.get('version') or '').strip(), (device.get('features') or '').strip()
    description = device.get('sysDescr') or ''
    out = dict(family='', name='', release='', build='', kernel='')
    if os == 'windows':
        release = re.search(r'\(([^()]*)\)\s*$', version)
        edition = version[: release.start()].strip() if release else version
        build = re.search(r'\bBuild (\d+)', description)
        out.update(family='windows', name=f'Windows {edition}'.strip())
        out.update(release=release.group(1) if release else '', build=build.group(1) if build else '')
    elif os in NAMES:
        family, name = NAMES[os]
        out.update(family=family, name=name, release=version)
    elif os == 'linux':
        # « features » is the distribution when the SNMP agent gives it, the description names it otherwise
        family = _family(features) or _family(description)
        out.update(family=family or 'linux', name=features if _family(features) else '', kernel=version)
        out['name'] = out['name'] or {'debian': 'Debian', 'ubuntu': 'Ubuntu', 'proxmox': 'Proxmox VE'}.get(
            family, 'Linux'
        )
    else:
        return None
    out['hypervisor'] = hypervisor(device, ports)
    return out


def hypervisor(device: dict[str, Any], ports: list[dict[str, Any]]) -> str:
    hardware = device.get('hardware') or ''
    if device.get('os') != 'vmware-esxi':
        for name, rx in HARDWARE_WORDS:
            if re.search(rx, hardware, re.I):
                return name
    given = {HYPERVISORS.get(p['mac'][:8], '') for p in ports if p['mac']}
    return given.pop() if len(given) == 1 else ''  # one real card is enough: a host has virtual ones too


# ---- network cards


def network(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Network cards: [{name, description, slot, mac, up, speed_bps, in_bps, out_bps, errors_per_second}]; slot: number of the
    PCI bus when the system gives it (ports of one card have the same)."""
    out = []
    for p in rows:
        name, description = p.get('ifName') or p.get('ifDescr') or '', p.get('ifDescr') or ''
        if p.get('ifType') not in (None, 'ethernetCsmacd', 'ieee8023adLag', 'gigabitEthernet'):
            continue
        mac = _mac(p.get('ifPhysAddress'))
        if len(mac) != 12 or not mac.strip('0') or NOT_A_CARD.search(name) or NOT_A_CARD.search(description):
            continue
        slot = SLOT.search(description)
        received, sent = _number(p.get('ifInOctets_rate')), _number(p.get('ifOutOctets_rate'))
        errors = [e for e in (_number(p.get('ifInErrors_rate')), _number(p.get('ifOutErrors_rate'))) if e is not None]
        up = p.get('ifOperStatus') == 'up'
        out.append(
            dict(
                name=name,
                description=p.get('ifAlias') if p.get('ifAlias') not in (None, '', name) else '',
                slot=slot.group(1) if slot else '',
                aggregate=p.get('ifType') == 'ieee8023adLag',
                mac=':'.join(re.findall('..', mac)),
                up=up,
                speed_bps=int(p['ifSpeed']) if up and p.get('ifSpeed') else None,
                in_bps=None if received is None else int(received * 8),
                out_bps=None if sent is None else int(sent * 8),
                errors_per_second=round(sum(errors), 2) if errors else None,
            )
        )
    # a system that says where its cards are: the others are not cards (port groups of ESXi, given as aggregates)
    if any(p['slot'] for p in out):
        out = [p for p in out if p['slot']]
    return out[:MAX_PORTS]


# ---- memory


def memory(pools: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Every kind of memory but the system one, once each: [{kind, percent, used_bytes, total_bytes}]."""
    out: dict[str, dict[str, Any]] = {}
    for p in pools:
        kind, total = p.get('mempool_class') or 'system', _number(p.get('mempool_total'))
        if kind == 'system' or kind in out or not total:
            continue
        used, percent = _number(p.get('mempool_used')), _number(p.get('mempool_perc'))
        out[kind] = dict(
            kind=kind,
            percent=None if percent is None else round(percent),
            used_bytes=None if used is None else int(used),
            total_bytes=int(total),
        )
    return sorted(out.values(), key=lambda p: p['kind'])


# ---- DHCP scopes of a Windows server

DHCP = (('noAddInUse', 'used'), ('noAddFree', 'free'), ('noPendingOffers', 'pending'))


def dhcp(sensors: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """[{network, used, free, pending}], the busiest first."""
    out: dict[str, dict[str, Any]] = {}
    for s in sensors:
        index, value = str(s.get('sensor_index') or ''), _number(s.get('sensor_current'))
        field = next((f for word, f in DHCP if index.startswith(word + '.')), None)
        if field and value is not None:
            scope = index.partition('.')[2]
            out.setdefault(scope, dict(network=scope, used=None, free=None, pending=None))[field] = int(value)
    return sorted(out.values(), key=lambda s: (-(s['used'] or 0), s['network']))[:MAX_SCOPES]


# ---- virtual machines of a host

STATES = {'0': 'off', '1': 'on', '2': 'suspended', 'powered off': 'off', 'powered on': 'on', 'suspended': 'suspended'}
WINDOWS_GUESTS = {  # names VMware gives to the guests that LibreNMS keeps as they are
    'windows7Server': '2008 R2', 'windows8Server': '2012', 'windows9Server': '2016', 'windows2019srv': '2019',
    'windows2019srvNext': '2022', 'windows2022srvNext': '2025',
}  # fmt: skip
LINUX_GUESTS = {
    'rhel': 'Red Hat', 'centos': 'CentOS', 'debian': 'Debian', 'ubuntu': 'Ubuntu', 'sles': 'SUSE', 'rockylinux': 'Rocky Linux',
    'almalinux': 'AlmaLinux', 'fedora': 'Fedora', 'oracleLinux': 'Oracle Linux', 'opensuse': 'openSUSE', 'freebsd': 'FreeBSD',
}  # fmt: skip


def guest_system(text: str | None) -> tuple[str, str]:
    """(family, name) of the system of a guest, ('', '') when the host does not say."""
    text = (text or '').strip()
    if not text or 'tools not' in text.lower():
        return '', ''
    code = re.fullmatch(r'([A-Za-z0-9]+?)_?(?:64)?Guest', text)
    if code:
        word = code.group(1)
        if word in WINDOWS_GUESTS:
            return 'windows', f'Windows Server {WINDOWS_GUESTS[word]}'
        client = re.fullmatch(r'windows(\d+)', word)
        if client:
            return 'windows', 'Windows 10 / 11' if client.group(1) == '9' else f'Windows {client.group(1)}'
        linux = re.fullmatch(r'([A-Za-z]+)(\d*)', word)
        if linux and linux.group(1) in LINUX_GUESTS:
            name = f'{LINUX_GUESTS[linux.group(1)]} {linux.group(2)}'.strip()
            return _family(name) or ('freebsd' if 'BSD' in name else 'linux'), name
        text = word
    name = re.sub(r'^Microsoft\s+|\s*\((32|64)[- ]bit\)|\s*\(\d{2}\.\d{2}.*\)$', '', text)
    if re.search(r'windows', name, re.I):
        return 'windows', name
    family = _family(name) or ('freebsd' if re.search('freebsd', name, re.I) else '')
    return family or ('linux' if re.search('linux', name, re.I) else ''), name


def guests(rows: Iterable[dict[str, Any]]) -> list[dict[str, Any]]:
    """Virtual machines of a host: [{name, family, system, cpus, memory_bytes, state}], those running first."""
    out = []
    for r in rows:
        family, name = guest_system(r.get('vmwVmGuestOS'))
        cpus, megabytes = _number(r.get('vmwVmCpus')), _number(r.get('vmwVmMemSize'))
        out.append(
            dict(
                name=r.get('vmwVmDisplayName') or '',
                family=family,
                system=name,
                cpus=int(cpus) if cpus and cpus > 0 else None,
                memory_bytes=int(megabytes * 1024**2) if megabytes and megabytes > 0 else None,
                state=STATES.get(str(r.get('vmwVmState')).lower(), 'unknown'),
            )
        )
    order = ('on', 'suspended', 'unknown', 'off')
    return sorted(out, key=lambda g: (order.index(g['state']), g['name'].lower()))[:MAX_GUESTS]
