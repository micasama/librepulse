"""scenario_campus.py - regression bench - a second fictive network: the switches of other brands.

A hospital-like campus, mostly Extreme and Aruba CX, with one switch of each other large brand and a model that nobody
knows. Port names, system names and model names are written as LibreNMS stores them; names, addresses and serials are
invented. EXPECTED gives the sockets that each faceplate must show, member by member.

    python3 bench/run_engine.py --scenario campus --out /tmp/campus

micasama - GPL-3.0-or-later
"""

from scenario import Scenario, mac


def numbered(pattern, count, first=1):
    return [pattern.format(n) for n in range(first, first + count)]


# name -> os, model, port names, port numbers above 1 Gb/s with their speed, sockets of the faceplate by member
STACK_2X48 = numbered('1:{}', 52) + numbered('2:{}', 52)
SWITCHES = {
    'core-extreme': ('xos', 'X590-24x-1q-2c',
        numbered('{}', 36), {1: 10, 2: 10, 3: 10}, {1: '24 sfp+, 4 qsfp, 8 qsfp28'}),
    'edge-extreme-stack': ('xos', 'X440G2-48p-10G4',
        STACK_2X48, {49: 10, 101: 10}, {1: '48 rj45, 4 sfp+', 2: '48 rj45, 4 sfp+'}),
    'edge-extreme-460': ('xos', 'X460G2-24p-10G4', numbered('{}', 34), {}, {1: '24 rj45, 10 sfp+'}),
    'edge-extreme-5420': ('xos', '5420F-48P-4XE', numbered('{}', 54), {49: 10}, {1: '48 rj45, 6 sfp+'}),
    'edge-voss': ('voss', '5520-24W-VOSS',
        numbered('1/{}', 24) + numbered('2/{}', 4), {25: 10}, {1: '24 rj45, 4 sfp+'}),
    'edge-boss': ('boss', 'Ethernet Routing Switch 4950GTS-PWR+', numbered('{}', 50), {49: 10}, {1: '48 rj45, 2 sfp+'}),
    'core-aruba-cx': ('arubaos-cx', '8325-48Y8C 48p 25G SFP/SFP+/SFP28 8p 100G QSFP+/QSFP28',
        numbered('1/1/{}', 56), {1: 25, 2: 25, 3: 10}, {1: '48 sfp28, 8 qsfp28'}),
    'edge-aruba-cx-stack': ('arubaos-cx', '6300M 48G CL4 PoE 4SFP56',
        numbered('1/1/{}', 52) + numbered('2/1/{}', 52), {49: 25, 101: 25}, {1: '48 rj45, 4 sfp56', 2: '48 rj45, 4 sfp56'}),
    'edge-aruba-cx-6100': ('arubaos-cx', '6100 12G CL4 2SFP+ 139W',
        numbered('1/1/{}', 16), {15: 10}, {1: '14 rj45, 2 sfp+'}),
    'edge-aruba-2930': ('arubaos', 'Aruba JL258A 2930F-8G-PoE+-2SFP+ Switch',
        numbered('{}', 10), {}, {1: '8 rj45, 2 sfp+'}),
    'edge-cisco': ('iosxe', 'C9200L-48P-4X',
        numbered('GigabitEthernet1/0/{}', 48) + numbered('TenGigabitEthernet1/1/{}', 4), {49: 10}, {1: '48 rj45, 4 sfp+'}),
    'edge-juniper': ('junos', 'EX3400-24P',
        numbered('ge-0/0/{}', 24, 0) + numbered('xe-0/2/{}', 4, 0), {25: 10}, {1: '24 rj45, 4 sfp+'}),
    'edge-netgear': ('netgear', 'M4300-52G-PoE+', numbered('1/0/{}', 52), {49: 10}, {1: '50 rj45, 2 sfp+'}),
    'edge-dell': ('dnos', 'N2048P',
        numbered('Gi1/0/{}', 48) + numbered('Te1/0/{}', 2), {49: 10}, {1: '48 rj45, 2 sfp+'}),
    'edge-allied': ('awplus', 'x510-28GPX', numbered('port1.0.{}', 28), {25: 10}, {1: '24 rj45, 4 sfp+'}),
    'edge-cisco-multigig': ('iosxe', 'C9300-48UXM',  # every uplink module listed, whichever is in place
        numbered('TwoGigabitEthernet1/0/{}', 36) + [f'TenGigabitEthernet1/0/{n}' for n in range(37, 49)]
        + numbered('GigabitEthernet1/1/{}', 4) + numbered('TenGigabitEthernet1/1/{}', 8)
        + numbered('FortyGigabitEthernet1/1/{}', 2), {53: 10}, {1: '48 rj45, 8 sfp+'}),
    'edge-cisco-nexus': ('nxos', 'N9K-C93180YC-FX3', numbered('Ethernet1/{}', 54), {1: 25, 49: 100}, {1: '48 sfp28, 6 qsfp28'}),
    'edge-cisco-business': ('ciscosb', 'CBS350-24P-4X', numbered('gi{}', 28), {25: 10}, {1: '24 rj45, 4 sfp+'}),
    'edge-netgear-fibre': ('netgear', 'M4350-24X8F8V', numbered('1/0/{}', 40), {25: 10}, {1: '24 rj45, 8 sfp+, 8 sfp28'}),
    'edge-dell-os10': ('dell-os10', 'S5248F-ON', numbered('ethernet1/1/{}', 56), {1: 25, 49: 100}, {1: '48 sfp28, 8 qsfp28'}),
    'edge-juniper-stack': ('junos', 'EX4300-48P',
        numbered('ge-0/0/{}', 48, 0) + numbered('xe-0/2/{}', 4, 0) + numbered('ge-1/0/{}', 48, 0) + numbered('xe-1/2/{}', 4, 0),
        {49: 10}, {1: '48 rj45, 4 sfp+', 2: '48 rj45, 4 sfp+'}),
    'edge-ubiquiti': ('edgeswitch', 'USW-Pro-48-PoE', numbered('0/{}', 52), {49: 10}, {1: '48 rj45, 4 sfp+'}),
    'edge-allied-stack': ('awplus', 'x530-52GPXm',
        numbered('port1.0.{}', 52) + numbered('port2.0.{}', 52), {49: 10}, {1: '48 rj45, 4 sfp+', 2: '48 rj45, 4 sfp+'}),
    'edge-unknown': ('generic', 'ZZ-9000', numbered('Port {}', 28), {}, {1: '24 rj45, 4 sfp+'}),
}  # fmt: skip
CORES = {'core-extreme': 1, 'core-aruba-cx': 1}


class Campus(Scenario):
    """Two cores tied together, every other switch tied to one of them, a few devices on each."""

    def _build(self):
        db = self.db
        db.add('vendor_ouis', oui='00163c', vendor='HP Inc.')
        db.add('ipv4_networks', ipv4_network='10.99.0.0/24', context_name='')
        self.names = {}  # switch name -> (device_id, port names)
        for i, (name, (os_, model, ports, fast, _)) in enumerate(SWITCHES.items()):
            dev = self.device(f'10.99.0.{i + 10}', name, os=os_, hardware=model, sysDescr=f'{model} (fictive)')
            self.names[name] = dev, ports
            linked = min(fast) if fast else len(ports)
            for n, port in enumerate(ports, 1):
                up = n in fast or n in (linked, 2, 3)
                speed = fast.get(n, 1) * 1_000_000_000 if up else 0
                self.port(dev, n, port, alias='', ifOperStatus='up' if up else 'down', ifSpeed=speed, ifVlan='10')
            for n in (2, 3):
                if name not in CORES:
                    address, ip = mac('0c', i * 10 + n), f'10.99.0.{100 + i * 2 + n}'
                    self.fdb(dev, ports[n - 1], [address])
                    self.arp(dev, ports[n - 1], address, ip, f'pc-{i:02d}{n:02d}.example.net')
        self._link('core-extreme', 2, 'core-aruba-cx', 2)
        used = {core: 3 for core in CORES}
        for name, (os_, _, ports, fast, _) in SWITCHES.items():
            if name not in CORES:
                core = 'core-extreme' if os_ in ('xos', 'voss', 'boss') else 'core-aruba-cx'
                used[core] += 1
                self._link(name, min(fast) if fast else len(ports), core, used[core])

    def _link(self, a, na, b, nb):
        """Seen from both ends; Extreme switches also announce themselves with their own protocol (EDP)."""
        (da, pa), (db, pb) = self.names[a], self.names[b]
        for dev, port, far, far_name, far_port in (
            (da, pa[na - 1], db, b, pb[nb - 1]),
            (db, pb[nb - 1], da, a, pa[na - 1]),
        ):
            self.db.rows['ports'][self.pid(dev, port) - 1].update(ifOperStatus='up', ifSpeed=10_000_000_000)
            both = SWITCHES[a][0] == SWITCHES[b][0] == 'xos'
            for protocol in ('lldp', 'edp') if both else ('lldp',):
                self.link(dev, port, far_name, far_port, far, protocol=protocol, remote_platform=SWITCHES[far_name][1])

    def config(self):
        return (
            'ORGANISATION = Bench Campus\nLIBRENMS_URL = https://librenms.example.net\nPOE = non\n'
            'ENTITE = Core ; ^core ; Core network ; i_datacenter\nENTITE = Edge ; . ; Buildings ; i_bureaux\n'
        )

    def manual(self):
        return dict(appareils={}, motifs={})
