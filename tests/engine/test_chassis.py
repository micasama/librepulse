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
            port_id=r['port_id'], if_index=r['ifIndex'], member=member, slot=slot, number=number, medium=medium,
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
    def check(self, family, pattern, models):
        for model, count, expected in models:
            ports = switch(numbered(count, pattern))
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
