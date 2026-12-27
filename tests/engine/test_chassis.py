#!/usr/bin/env python3
"""test_chassis.py - faceplate of any switch: copper ports, cages and their kind, from the model and the ports.

micasama - GPL-3.0-or-later
"""

import os
import sys
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, ROOT)

from librepulse.analysis import chassis as C  # noqa: E402
from librepulse.analysis import ports as P  # noqa: E402


def switch(names, up=None, poe=(), speeds=None):
    """Ports as faceplate.analyse() gives them, from their names."""
    rows = [dict(port_id=i, ifName=n, ifType='ethernetCsmacd', ifIndex=i) for i, n in enumerate(names, 1)]
    return [
        dict(
            port_id=r['port_id'], if_index=r['ifIndex'], name=r['ifName'], member=member, slot=slot, number=number, medium=medium,
            mixed_medium=None, poe='searching' if number in poe else None, speed_bps=(speeds or {}).get(number, 1e9),
            oper_status='up' if up is None or number in up else 'down',
        )
        for r, (member, slot, number, medium) in P.faceplate_ports(rows)
    ]  # fmt: skip


def numbered(count, pattern='{}'):
    return [pattern.format(n) for n in range(1, count + 1)]


def described(ports):
    """'48 rj45, 4 sfp+': the kinds in the order of the ports."""
    out = []
    for p in ports:
        if out and out[-1][1] == p['medium']:
            out[-1][0] += 1
        else:
            out.append([1, p['medium']])
    return ', '.join(f'{n} {medium}' for n, medium in out)


class Models(unittest.TestCase):
    def check(self, family, pattern, models, first=1):
        for model, count, expected in models:
            ports = switch([pattern.format(n) for n in range(first, first + count)])
            layout = C.lay_out(ports, model, family, {}, set())
            self.assertEqual(described(ports), expected, model)
            self.assertTrue(layout.recognised, model)

    def test_extreme(self):
        # LibreNMS names the ports 1, 2... (1:1, 1:2... in a stack) and reads the model in sysDescr
        self.check('extreme', '{}', [
            ('X440G2-48p-10G4', 52, '48 rj45, 4 sfp+'),
            ('X440G2-24t-GE4', 28, '24 rj45, 4 sfp'),
            ('X440G2-12t8fx-GE4', 24, '12 rj45, 12 sfp'),
            ('X450G2-24p-G4', 28, '24 rj45, 4 sfp'),
            ('X460G2-48t-10G4', 52, '48 rj45, 4 sfp+'),
            ('X465-48W', 48, '48 rj45'),
            ('X590-24x-1q-2c', 27, '24 sfp+, 1 qsfp, 2 qsfp28'),
            ('X590-24t-1q-2c', 27, '24 rj45, 1 qsfp, 2 qsfp28'),
            ('X670G2-48x-4q', 52, '48 sfp+, 4 qsfp'),
            ('5420F-48P-4XE', 52, '48 rj45, 4 sfp+'),
            ('5420M-24W-4YE', 28, '24 rj45, 4 sfp28'),
            ('5320-16P-4XE', 20, '16 rj45, 4 sfp+'),
            ('5520-12MW-36W', 48, '48 rj45'),
            ('5520-48SE', 48, '48 sfp+'),
        ])  # fmt: skip

    def test_aruba_cx(self):
        self.check('aruba', '1/1/{}', [
            ('6300M 48G CL4 PoE 4SFP56', 52, '48 rj45, 4 sfp56'),
            ('6300M 48-port 1GbE Class 4 PoE and 4-port SFP56', 52, '48 rj45, 4 sfp56'),
            ('6300M 24SR5 CL6 PoE 4SFP56', 28, '24 rj45, 4 sfp56'),
            ('6200F 24G CL4 4SFP+ 370W', 28, '24 rj45, 4 sfp+'),
            ('6100 12G CL4 2SFP+ 139W', 16, '14 rj45, 2 sfp+'),
            ('8325-48Y8C 48p 25G SFP/SFP+/SFP28 8p 100G QSFP+/QSFP28', 56, '48 sfp28, 8 qsfp28'),
            ('8325-32C', 32, '32 qsfp28'),
            ('8360-16Y2C', 18, '16 sfp28, 2 qsfp28'),
        ])  # fmt: skip

    def test_with_cages(self):
        self.assertEqual(
            C.model_groups('JetStream 48-Port Gigabit L2 Managed Switch with 4 SFP Slots'), [(48, 'rj45'), (4, 'sfp')]
        )
        self.assertEqual(C.model_groups('24-Port Switch with 4 10GE SFP+ Slots'), [(24, 'rj45'), (4, 'sfp+')])

    def test_other_names(self):
        self.check('hpe', 'GigabitEthernet1/0/{}', [
            ('5130 24G 4SFP+', 28, '24 rj45, 4 sfp+'),
            ('5130-48G-PoE+-4SFP+ (370W) EI Switch', 48, '48 rj45'),
            ('S5120-52C-PWR-EI', 52, '48 rj45, 4 sfp'),
            ('A3600-24-PoE+ v2 EI Switch', 28, '24 rj45, 4 sfp'),
            ('A5120-48G-PoE+ EI Switch with 2 Interface Slots', 48, '48 rj45'),
        ])  # fmt: skip
        self.check('aruba', '{}', [('JL258A 2930F-8G-PoE+-2SFP+', 10, '8 rj45, 2 sfp+')])
        for family, model, copper in (
            ('ruckus', 'ICX7150-48P', 48),
            ('juniper', 'EX2300-24P', 24),
            ('netgear', 'M4250-10G2F-PoE+', 10),
            ('cisco', 'C9300-24P', 24),
            ('cisco', 'WS-C2960X-48FPD-L', 48),
        ):
            self.assertEqual(C.lay_out(switch(['1', '2']), model, family, {}, set()).members, {1: copper}, model)

    def test_cisco(self):
        # numbers and names as LibreNMS records them (tests/data of LibreNMS: ios, iosxe, ciscosb, nxos)
        self.check('cisco', 'Te1/0/{}', [
            ('C9300-24UX', 24, '24 rj45'), ('C9300X-48HX', 48, '48 rj45'), ('C3850-24XS', 24, '24 sfp+'),
            ('WS-C3850-24XU-S', 24, '24 rj45'), ('SX550X-24F V02', 24, '24 sfp+'),
            ('SX550X-24', 24, '24 rj45'), ('CBS350-24XT', 24, '24 rj45'),
        ])  # fmt: skip
        self.check('cisco', 'Gi1/0/{}', [
            ('C9300-24S', 24, '24 sfp'), ('WS-C3750X-24S-S', 24, '24 sfp'), ('C9300-48P', 48, '48 rj45'),
            ('WS-C2960X-48FPS-L', 52, '48 rj45, 4 sfp'), ('WS-C2960X-24TS-LL', 26, '24 rj45, 2 sfp'),
        ])  # fmt: skip
        self.check('cisco', 'gi{}', [
            ('CBS350-24P-4G', 28, '24 rj45, 4 sfp'), ('SG350-10', 10, '10 rj45'), ('C1200-8T-E-2G V04', 10, '8 rj45, 2 sfp'),
        ])  # fmt: skip
        self.check('cisco', 'Ethernet1/{}', [
            ('N9K-C93180YC-FX3', 54, '48 sfp28, 6 qsfp28'), ('N9K-C93108TC-FX', 54, '48 rj45, 6 qsfp28'),
            ('N9K-C9348GC-FXP', 54, '48 rj45, 4 sfp28, 2 qsfp28'), ('N3K-C3064PQ-10GX', 52, '48 sfp+, 4 qsfp'),
        ])  # fmt: skip

    def test_multigigabit_copper_has_two_names(self):
        """C9200L-24PXG-4X: Gi1/0/1 to 16, Te1/0/17 to 24 in copper too, then the uplinks Te1/1/1 to 4."""
        names = numbered(16, 'Gi1/0/{}') + [f'Te1/0/{n}' for n in range(17, 25)] + numbered(4, 'Te1/1/{}')
        ports = switch(names)
        C.lay_out(ports, 'C9200L-24PXG-4X', 'cisco', {}, set())
        self.assertEqual(described(ports), '24 rj45, 4 sfp+')

    def test_cisco_uplink_module(self):
        """IOS-XE lists the ports of every module that exists: only the one in place is drawn."""
        absent = numbered(4, 'Gi1/1/{}') + numbered(8, 'Te1/1/{}') + numbered(2, 'Fo1/1/{}')
        ports = switch(numbered(48, 'Gi1/0/{}') + absent)
        for p in ports:
            p['oper_status'] = 'down'
        C.lay_out(ports, 'C9300-48P', 'cisco', {}, set())
        self.assertEqual(described(ports), '48 rj45, 8 sfp+')
        ports = switch(numbered(48, 'Gi1/0/{}') + absent)
        for p in ports:
            p['oper_status'] = 'up' if p['name'] == 'Fo1/1/2' else 'down'
        C.lay_out(ports, 'C9300-48P', 'cisco', {}, set())
        self.assertEqual(described(ports), '48 rj45, 2 qsfp')

    def test_netgear(self):
        self.check('netgear', '1/0/{}', [
            ('M4300-28G', 28, '26 rj45, 2 sfp+'), ('M4300-52G-PoE+', 52, '50 rj45, 2 sfp+'),
            ('M4300-8X8F', 16, '8 rj45, 8 sfp+'), ('M4300-24X', 24, '24 rj45'), ('M4300-24X24F', 48, '24 rj45, 24 sfp+'),
            ('M4350-24X8F8V', 40, '24 rj45, 8 sfp+, 8 sfp28'), ('M4350-48G4XF', 52, '48 rj45, 4 sfp+'),
            ('M4350-44M4X4V', 52, '48 rj45, 4 sfp28'), ('M4350-16V4C', 20, '16 sfp28, 4 qsfp28'),
            ('M4350-24F4V', 28, '24 sfp+, 4 sfp28'),
        ])  # fmt: skip
        self.check('netgear', '0/{}', [
            ('M4250-10G2F-PoE+', 12, '10 rj45, 2 sfp'), ('M4250-26G4XF-PoE+', 30, '26 rj45, 4 sfp+'),
            ('M4250-40G8F-PoE+', 48, '40 rj45, 8 sfp'),
        ])  # fmt: skip

    def test_dell(self):
        self.check('dell', 'ethernet1/1/{}', [
            ('s4128Fon', 30, '24 sfp+, 2 qsfp28, 4 sfp+'), ('S5248F-ON', 56, '48 sfp28, 8 qsfp28'),
            ('S5224F-ON', 28, '24 sfp28, 4 qsfp28'), ('N3248TE-ON', 54, '48 rj45, 4 sfp+, 2 qsfp28'),
        ])  # fmt: skip
        self.check('dell', 'Te1/0/{}', [('N4032', 24, '24 rj45'), ('N4032F', 24, '24 sfp+')])
        self.check('dell', 'Gi1/0/{}', [('N3024EF-ON', 24, '24 sfp'), ('N1548P', 48, '48 rj45')])
        self.check('dell', 'TenGigabitEthernet 1/{}', [('S4048T-ON', 48, '48 rj45'), ('S4048-ON', 48, '48 sfp+')])
        self.check('dell', 'g{}', [('PowerConnect 2824', 24, '24 rj45')])

    def test_juniper(self):
        self.check('juniper', 'ge-0/0/{}', [
            ('EX2300-C-12P', 12, '12 rj45'), ('EX4300-32F', 32, '32 sfp'), ('EX4400-24X', 24, '24 sfp+'),
            ('EX4400-48F', 48, '36 sfp, 12 sfp+'), ('QFX5100-48S-6Q', 48, '48 sfp+'), ('EX4650-48Y-8C', 48, '48 sfp28'),
            ('EX4600-40F', 24, '24 sfp+'), ('EX2200-24T-4G', 24, '24 rj45'),
        ], first=0)  # fmt: skip
        ports = switch(
            [f'mge-0/0/{n}' for n in range(48)] + ['et-0/1/0', 'et-0/1/1', 'xe-0/2/0'], speeds={1: 25e9, 2: 1e11}
        )
        C.lay_out(ports, 'EX4100-48MP', 'juniper', {}, set())
        self.assertEqual(described(ports[48:]), '1 sfp28, 1 qsfp28, 1 sfp+')

    def test_ubiquiti(self):
        self.check('ubiquiti', '0/{}', [
            ('EdgeSwitch 24-Port 250W', 26, '24 rj45, 2 sfp'), ('US-8', 8, '8 rj45'), ('US-16-XG', 16, '12 sfp+, 4 rj45'),
            ('USW-Pro-48-PoE', 52, '48 rj45, 4 sfp'), ('USW Aggregation', 8, '8 sfp+'),
        ])  # fmt: skip
        self.check('ubiquiti', 'GigabitEthernet{}', [('ES-10X', 10, '8 rj45, 2 sfp')])

    def test_speed_announced_by_the_switch(self):
        """Netgear, Dell N-Series and EdgeSwitch say what a socket is made for, even when nothing is plugged in."""
        rows = [dict(port_id=n, ifName=f'0/{n}', ifType='ethernetCsmacd',
                     ifDescr=f'Slot: 0 Port: {n} {"10G" if n > 50 else "Gigabit"} - Level') for n in range(1, 53)]  # fmt: skip
        ports = switch([r['ifName'] for r in rows], up=())
        C.lay_out(
            ports,
            'EdgeSwitch 48-Port 500W',
            'ubiquiti',
            {},
            set(),
            {r['port_id']: s for r in rows if (s := P.made_for(r))},
        )
        self.assertEqual(described(ports), '48 rj45, 2 sfp, 2 sfp+')

    def test_allied_telesis(self):
        self.check('allied', 'port1.0.{}', [
            ('AT-x930-28GSTX', 28, '24 rj45, 4 sfp+'), ('x530-52GPXm', 52, '48 rj45, 4 sfp+'),
            ('x230-28GP', 28, '24 rj45, 4 sfp'), ('x230-10GP', 10, '8 rj45, 2 sfp'), ('x230-18GT', 18, '16 rj45, 2 sfp'),
            ('x550-18XTQ', 18, '16 rj45, 2 qsfp'), ('x950-28XSQ', 28, '24 sfp+, 4 qsfp'), ('x220-28GS', 28, '28 sfp'),
        ])  # fmt: skip


class Names(unittest.TestCase):
    """Interfaces that are not sockets, and sockets with unusual names, as LibreNMS records them."""

    def kept(self, names, **more):
        rows = [dict(port_id=i, ifName=n, ifType='ethernetCsmacd', **more) for i, n in enumerate(names)]
        return [(r['ifName'], *parts) for r, parts in P.faceplate_ports(rows)]

    def test_management_port_of_a_gigabit_switch(self):
        self.assertEqual(self.kept(['Gi1/0/1', 'Fa0', 'Nu0']), [('Gi1/0/1', 1, 0, 1, 'rj45')])  # copper, not a cage
        self.assertEqual([p[4] for p in self.kept(['Fa0/1', 'Gi0/1'])], ['rj45', 'sfp'])  # 2960-48TT: uplinks

    def test_services_of_juniper(self):
        names = ['vcp-255/1/0', 'gr-0/0/0', 'ip-0/0/0', 'lt-0/0/0', 'em1', 'st0', 'demux0', 'pip0', 'ge-0/0/0']
        self.assertEqual([p[0] for p in self.kept(names)], ['ge-0/0/0'])

    def test_unit_and_letter(self):
        self.assertEqual(self.kept(['1/g1', '2/xg3']), [('1/g1', 1, 0, 1, 'rj45'), ('2/xg3', 2, 0, 3, 'sfp+')])

    def test_pair_of_cisco_chassis(self):
        self.assertEqual([p[1:4] for p in self.kept(['Gi1/3/0/24', 'Gi2/3/0/24'])], [(13, 0, 24), (23, 0, 24)])

    def test_split_cage(self):
        kept = self.kept(['Ethernet1/14', 'Ethernet1/13', 'Ethernet1/15/1', 'Ethernet1/15/2'])
        self.assertEqual([p[3:] for p in kept], [(14, 'rj45'), (13, 'rj45'), (15, 'qsfp'), (15, 'qsfp')])
        self.assertEqual([p[3] for p in self.kept(['ethernet1/1/25:1', 'ethernet1/1/25:2'])], [25, 25])

    def test_aggregates_and_stacking_sockets(self):
        self.assertEqual(self.kept(['3/1'], ifDescr='Link Aggregate 1'), [])  # EdgeSwitch
        self.assertEqual(self.kept(['Tw1/0/1'], ifDescr='Unit: 1 Slot: 0 Port: 1 20G - Level'), [])  # Dell N2048


class AnyBrand(unittest.TestCase):
    """Models nobody knows: what the ports say."""

    def test_usual_sizes_are_reported(self):
        ports = switch(numbered(52), speeds={50: 1e10})
        layout = C.lay_out(ports, 'Unknown', 'generic', {}, set())
        self.assertEqual((described(ports), layout.recognised), ('48 rj45, 4 sfp+', False))  # one at 10 Gb/s tells
        ports = switch(numbered(24))
        self.assertTrue(C.lay_out(ports, 'Unknown', 'generic', {}, set()).recognised)

    def test_poe_is_copper(self):
        ports = switch(numbered(28), poe=range(1, 29))
        C.lay_out(ports, 'Unknown', 'generic', {}, set())
        self.assertEqual(described(ports), '28 rj45')

    def test_optical_modules_are_in_cages(self):
        ports = switch(numbered(24), up=[1, 2, 3], speeds={1: 1e10})
        C.lay_out(ports, 'Unknown', 'generic', {}, {1, 2, 3})
        self.assertEqual(described(ports), '24 sfp+')
        ports = switch(numbered(24))
        C.lay_out(ports, 'Unknown', 'generic', {}, {24})
        self.assertEqual(described(ports), '23 rj45, 1 sfp')

    def test_module_where_the_model_has_copper_is_a_combo_port(self):
        ports = switch(numbered(28))
        C.lay_out(ports, 'X440G2-24t-10G4', 'extreme', {}, {22, 25})
        self.assertEqual({p['number']: p['mixed_medium'] for p in ports if p['mixed_medium']}, {22: 'fiber'})
        ports = switch(['1', '21', '22'])
        C.lay_out(ports, '2920-24G-PoE+ Switch(J9727A)', 'procurve', {'2': 'fiber'}, set())
        self.assertEqual([p['mixed_medium'] for p in ports], [None, 'fiber', None])

    def test_stack_of_different_models(self):
        # LibreNMS names one model, the second member is a 24-port switch
        ports = switch(numbered(52, '1:{}') + numbered(28, '2:{}'))
        layout = C.lay_out(ports, 'X440G2-48p-10G4', 'extreme', {}, set())
        self.assertEqual(layout.members, {1: 48, 2: 24})
        ports = switch(numbered(52, '1:{}') + numbered(52, '2:{}'))
        self.assertEqual(C.lay_out(ports, 'Stack', 'extreme', {}, set()).members, {1: 48, 2: 48})

    def test_line_cards_and_uplink_modules(self):
        ports = switch(numbered(48, '1/3/{}') + numbered(48, '1/4/{}'))
        self.assertEqual(C.lay_out(ports, '6405', 'aruba', {}, set()).members, {3: 48, 4: 48})
        ports = switch(numbered(24, 'Gi1/0/{}') + numbered(4, 'Gi1/1/{}'))
        self.assertEqual(C.lay_out(ports, 'C9300-24P', 'cisco', {}, set()).members, {1: 24})
        self.assertEqual(sum(1 for p in ports if p['medium'] == 'sfp'), 4)

    def test_interface_that_only_looks_like_a_fast_ethernet_port(self):
        rows = [dict(ifName=n, ifType='ethernetCsmacd') for n in ('Fabric0', 'GigabitEthernet1/0/1')]
        self.assertEqual(P.faceplate_ports(rows)[-1][1][3], 'rj45')


if __name__ == '__main__':
    unittest.main()
