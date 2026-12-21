"""test_firewalls.py - firewalls: one entry per box, the two boxes of a pair together, never one entry per cable or per
address, whatever the brand; a silent partner is added on proof only.

    python3 -m unittest tests/engine/test_firewalls.py

micasama - GPL-3.0-or-later
"""

import os
import sys
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.dont_write_bytecode = True
sys.path.insert(0, ROOT)

from librepulse.analysis import firewalls as W  # noqa: E402
from librepulse.analysis.recognition import Context  # noqa: E402

OUIS = {'00163d': 'Stormshield', '00163e': 'Fortinet, Inc.', '00163f': 'HP Inc.', '001640': 'NETASQ'}
BOX_A, BOX_B, FORTI = '00163d000001', '00163d000002', '00163e000001'
SWITCH, ACCESS = 1, 2


def port(port_id, description='', status='up', neighbours=()):
    return dict(
        port_id=port_id, short_name=f'XGE1/0/{port_id % 100}', description=description, oper_status=status,
        speed_bps=1e10, neighbours=[dict(name=n, platform='', network=True) for n in neighbours],
    )  # fmt: skip


def switch(dev, *ports):
    return dict(summary=dict(device_id=dev, name=f'sw-{dev}'), ports=list(ports))


def seen(mac, port_id, dev=SWITCH, description='', macs=2, aggregate=False):
    return dict(
        mac_address=mac, device_id=dev, port_id=port_id, port=f'XGE1/0/{port_id % 100}', description=description,
        oper_status='up', speed=10**10, aggregate=aggregate, macs=macs,
    )  # fmt: skip


def device(device_id=11, os_name='ns-bsd', **more):
    row = dict(
        device_id=device_id, hostname=f'10.98.0.{device_id}', sysName=f'fw-{device_id}', os=os_name, status=1,
        hardware='', version='', serial=f'SERIAL{device_id}', uptime=86400, sysDescr='',
    )  # fmt: skip
    return {**row, **more}


def state(descr, text, generic=0, group=''):
    return dict(
        sensor_class='state', sensor_descr=descr, sensor_current=1, state_descr=text, state_generic_value=generic,
        sensor_group=group,
    )  # fmt: skip


def interface(port_id, mac='', name='ethernet0', **more):
    row = dict(port_id=port_id, ifIndex=port_id, ifName=name, ifPhysAddress=mac, ifType='ethernetCsmacd', ifSpeed=10**9)
    return {**row, **more}


def find(manual=None, librenms=None, vendor_types=(), **sources):
    base = dict(
        devices=[], ports={}, sensors={}, cpu={}, memory={}, own_arp=[], addresses={}, sightings=[], neighbours=[],
        switches=[switch(SWITCH, port(101))],
    )  # fmt: skip
    ctx = Context(manual=manual or {}, librenms=librenms or {}, naming_patterns={}, vendor_types=vendor_types)
    return W.firewalls(W.Sources(**{**base, **sources}), ctx, OUIS, lambda ip: '')


def cables(member):
    return sorted(x['port_id'] for x in member['links'])


class Found(unittest.TestCase):
    def test_followed_firewall_is_listed_whatever_its_place(self):
        """The one LibreNMS follows was missing: it only shows on an aggregate, never on a faceplate port."""
        found = find(
            devices=[device(hardware='SN2100')],
            ports={11: [interface(901, BOX_A)]},
            sightings=[seen(BOX_A, 150, aggregate=True)],
        )
        self.assertEqual([c['id'] for c in found], ['device:11'])
        box = found[0]['members'][0]
        self.assertEqual((box['followed'], box['model'], box['brand']), (True, 'SN2100', 'stormshield'))
        self.assertEqual([(x['port_id'], x['aggregate'], x['direct']) for x in box['links']], [(150, True, True)])

    def test_followed_firewall_never_seen_by_a_switch(self):
        self.assertEqual(len(find(devices=[device(os_name='panos'), device(12, 'sophos-xg')])), 2)

    def test_one_box_not_one_entry_per_address(self):
        """Four zones on four ports of a switch, one address each: one box, four cables."""
        zones = [(f'00163d00001{i}', 110 + i, f'FW_{z}_MASTER') for i, z in enumerate(('LAN', 'WAN', 'DMZ', 'VOICE'))]
        found = find(
            sightings=[seen(m, p, description=d) for m, p, d in zones],
            addresses={m: [f'10.98.{i}.254'] for i, (m, _, _) in enumerate(zones)},
            switches=[switch(SWITCH, *(port(p, d) for _, p, d in zones))],
        )
        self.assertEqual(len(found), 1)
        self.assertEqual(len(found[0]['members']), 1)
        self.assertEqual(cables(found[0]['members'][0]), [110, 111, 112, 113])
        self.assertEqual(found[0]['members'][0]['address_count'], 4)

    def test_seen_everywhere_counts_once_where_it_is_plugged(self):
        """Its address is in the MAC table of every switch on the way: only the port it is plugged into counts."""
        found = find(
            sightings=[seen(BOX_A, 101), seen(BOX_A, 201, ACCESS, macs=900)],
            switches=[switch(SWITCH, port(101)), switch(ACCESS, port(201, neighbours=['sw-1']))],
        )
        self.assertEqual([cables(c['members'][0]) for c in found], [[101]])

    def test_behind_an_unknown_switch_is_said(self):
        """Behind a link to another switch: near this port, not plugged into it."""
        found = find(
            sightings=[seen(BOX_A, 201, ACCESS)], switches=[switch(ACCESS, port(201, neighbours=['other switch']))]
        )
        self.assertFalse(found[0]['members'][0]['links'][0]['direct'])

    def test_other_products_of_the_vendor(self):
        """A FortiSwitch or a FortiAP LibreNMS follows, or a device corrected in the page, is not a firewall."""
        here = dict(sightings=[seen(FORTI, 101)], addresses={FORTI: ['10.98.0.9']})
        self.assertEqual(find(**here)[0]['members'][0]['proof_level'], 'probable')
        self.assertEqual(find(**here, librenms={'10.98.0.9': 'network_device'}), [])
        self.assertEqual(find(**here, manual={FORTI: dict(name='', type='access_point')}), [])
        said = find(
            sightings=[seen('00163f000001', 101)], manual={'00163f000001': dict(name='my box', type='firewall')}
        )
        self.assertEqual((said[0]['name'], said[0]['members'][0]['proof_level']), ('my box', 'manual'))

    def test_announces_itself_in_lldp(self):
        rows = [
            dict(local_port_id=101, remote_device_id=None, remote_hostname=h, remote_platform=p, remote_port='port1')
            for h, p in (('edge-1', 'FortiGate-100F v7.4'), ('edge-sw', 'FortiSwitch-124F'), ('pc', 'Linux'))
        ]
        found = find(neighbours=rows)
        self.assertEqual([(c['name'], c['members'][0]['brand']) for c in found], [('edge-1', 'fortinet')])
        self.assertEqual(found[0]['members'][0]['links'][0]['source'], 'lldp')

    def test_an_aggregate_typed_as_ethernet_is_not_a_socket(self):
        rows = [
            interface(1, name='port1', mac=BOX_A, ifType='ieee8023adLag'),
            interface(2, name='port2', mac=BOX_B, ifType='ieee8023adLag'),
            interface(3, name='port3', mac='00163d000003'),
            interface(4, name='inside', mac=BOX_A, ifSpeed=2 * 10**9),
        ]
        box = find(devices=[device()], ports={11: rows})[0]['members'][0]
        self.assertEqual([i['name'] for i in box['interfaces']], ['port1', 'port2', 'port3'])

    def test_interfaces_are_sockets_only(self):
        rows = [
            interface(1, name='ethernet0', ifAlias='wan'),
            interface(2, name='vlan10', ifType='l2vlan'),
            interface(3, name='enc0'),
            interface(4, name='igb1', ifAlias='igb1'),
        ]
        box = find(devices=[device()], ports={11: rows})[0]['members'][0]
        self.assertEqual(
            [(i['name'], i['description']) for i in box['interfaces']], [('ethernet0', 'wan'), ('igb1', '')]
        )

    def test_alerts(self):
        """Memory (cache included) and routes are never alerts; one supply without current of two is a warning."""
        box = find(
            devices=[device()],
            memory={11: [98.0]},
            sensors={11: [state('Power Supply 1', 'Unpowered', 2), state('Backup route', 'inactive', 1)]},
        )[0]['members'][0]
        self.assertEqual([(a['name'], a['state']) for a in box['alerts']], [('Power Supply 1', 'warning')])
        self.assertEqual(box['memory_percent'], 98.0)


class Pairs(unittest.TestCase):
    def one(self, found, proof):
        self.assertEqual(len(found), 1, [c['id'] for c in found])
        self.assertEqual(found[0]['pair']['proof'], proof)
        self.assertEqual(len(found[0]['members']), 2)
        return found[0]

    def test_stormshield_sensors(self):
        sensors = [
            state('Ha Mode', 'active', group='Health Firewall SERIAL11'),
            state('Ha Mode', 'passive', group='Health Firewall SN999'),
            state('Ha Link', 'ok'),
        ]
        pair = self.one(find(devices=[device()], sensors={11: sensors}), 'ha_sensor')
        self.assertEqual(
            [(m['role'], m['serial']) for m in pair['members']], [('active', 'SERIAL11'), ('passive', 'SN999')]
        )
        self.assertEqual((pair['pair']['level'], pair['pair']['sync']), ('certain', 'ok'))
        sensors[2] = state('Ha Link', 'down', 2)
        self.assertEqual(find(devices=[device()], sensors={11: sensors})[0]['pair']['sync'], 'degraded')

    def test_palo_alto_sensors(self):
        sensors = [state('High Availability Local Status', 'passive'), state('High Availability Peer Status', 'active')]
        pair = self.one(find(devices=[device(os_name='panos')], sensors={11: sensors}), 'ha_sensor')
        self.assertEqual([m['id'] for m in pair['members']], ['peer:11', 'device:11'])  # the active one first

    def test_fortinet_both_followed(self):
        """Both boxes followed: the sensor names the partner, one entry."""
        devices = [device(11, 'fortigate', sysName='fw-core-a'), device(12, 'fortigate', sysName='fw-core-b')]
        sensors = {
            11: [state('HA sync status fw-core-a', 'in sync'), state('HA sync status fw-core-b', 'out of sync', 2)],
        }
        pair = self.one(find(devices=devices, sensors=sensors), 'ha_sensor')
        self.assertEqual((pair['name'], pair['pair']['sync']), ('fw-core', 'degraded'))

    def test_no_high_availability(self):
        """No sensor of a pair, or a mode that is off: the box is alone."""
        for sensors in ([], [state('Ha Mode', 'none')], [state('High Availability Local Status', '')]):
            self.assertIsNone(find(devices=[device()], sensors={11: sensors})[0]['pair'])

    def test_high_availability_is_always_said(self):
        """Every firewall says it: proven, off, or no partner found (silence never means off)."""
        cases = (
            (
                'stormshield',
                [state('Ha Mode', 'active'), state('Ha Mode', 'passive', group='Health Firewall SN999')],
                'on',
            ),
            ('stormshield', [state('Ha Mode', 'None')], 'off'),
            ('fortigate', [state('root vDom HA state', 'Standalone')], 'off'),
            ('fortigate', [state('root vDom HA state', 'Primary'), state('HA sync status fw-b', 'In Sync')], 'on'),
            ('sophos-xg', [state('HA status', 'disabled'), state('HA local appliance state', 'notapplicable')], 'off'),
            ('panos', [], 'unknown'),
        )
        for os_name, sensors, expected in cases:
            found = find(devices=[device(os_name=os_name)], sensors={11: sensors})
            self.assertEqual(found[0]['ha'], expected, (os_name, sensors))
        self.assertEqual(self.described('FW_LAN_MASTER', 'FW_LAN_SLAVE')[0]['ha'], 'deduced')

    def test_sophos_sensors(self):
        sensors = [
            state('HA status', 'enabled'),
            state('HA local appliance state', 'auxiliary'),
            state('HA peer appliance state', 'primary'),
        ]
        pair = self.one(find(devices=[device(os_name='sophos-xg')], sensors={11: sensors}), 'ha_sensor')
        self.assertEqual([m['id'] for m in pair['members']], ['peer:11', 'device:11'])

    def test_cisco_asa_sensors(self):
        sensors = [state('Primary unit (this device)', 'active'), state('Secondary unit', 'standby')]
        pair = self.one(find(devices=[device(os_name='asa')], sensors={11: sensors}), 'ha_sensor')
        self.assertEqual(
            [(m['id'], m['role']) for m in pair['members']], [('device:11', 'active'), ('peer:11', 'passive')]
        )
        self.assertEqual(pair['pair']['sync'], 'ok')

    def test_dedicated_link(self):
        """On one interface the firewall sees itself and one other firewall: its partner."""
        arp = [
            dict(device_id=11, port_id=905, mac_address=m, ipv4_address=ip)
            for m, ip in ((BOX_A, '10.98.9.1'), (BOX_B, '10.98.9.2'))
        ]
        followed = dict(devices=[device()], ports={11: [interface(905, BOX_A)]})
        self.one(find(**followed, own_arp=arp), 'ha_link')
        # someone else there: an ordinary network, nothing is said
        crowd = arp + [dict(device_id=11, port_id=905, mac_address='00163f000005', ipv4_address='10.98.9.3')]
        self.assertIsNone(find(**followed, own_arp=crowd)[0]['pair'])

    def test_shared_address(self):
        ports = {11: [interface(901, BOX_A)], 12: [interface(902, BOX_A)]}
        self.one(find(devices=[device(11), device(12)], ports=ports), 'shared_mac')

    def described(self, first, second, status='up'):
        return find(
            sightings=[seen(BOX_A, 101, description=first)],
            switches=[switch(SWITCH, port(101, first), port(102, second, status))],
        )

    def test_port_descriptions(self):
        """The partner sends nothing: the port next door says the same thing, except the role."""
        for first, second in (
            ('FW_LAN_MASTER', 'FW_LAN_SLAVE'),
            ('Firewall LAN - Active', 'Firewall LAN - Passive'),
            ('pare-feu actif', 'pare-feu passif'),
            ('FW_LAN_MASTER', 'FW_LAN_BIS'),  # a word that is in no list
        ):
            pair = self.one(self.described(first, second), 'port_descriptions')
            self.assertEqual([cables(m) for m in pair['members']], [[101], [102]], first)
            self.assertEqual([m['role'] for m in pair['members']], ['active', 'passive'])

    def test_port_descriptions_that_prove_nothing(self):
        for first, second, status in (
            ('FW_LAN_MASTER', 'FW_LAN_SLAVE', 'down'),  # nobody there
            ('FW_LAN_MASTER', 'FW_DMZ_SLAVE', 'up'),  # another zone
            ('FW_LAN', 'FW_WAN', 'up'),  # no role
            ('uplink master', 'uplink slave', 'up'),  # not about a firewall
        ):
            self.assertIsNone(self.described(first, second, status)[0]['pair'], (first, second))

    def test_neighbouring_addresses(self):
        """Two boxes at the same place with consecutive addresses: probably a pair; further apart: two firewalls."""
        both = dict(sightings=[seen(BOX_A, 101), seen(BOX_B, 101)])
        pair = self.one(find(**both, addresses={BOX_A: ['10.98.0.40'], BOX_B: ['10.98.0.41']}), 'addresses')
        self.assertEqual(pair['pair']['level'], 'probable')
        apart = find(**both, addresses={BOX_A: ['10.98.0.40'], BOX_B: ['10.98.0.90']})
        self.assertEqual([c['pair'] for c in apart], [None, None])


class Words(unittest.TestCase):
    def test_brands(self):
        for os_name, text, brand in (
            ('ns-bsd', '', 'stormshield'), ('fortigate', '', 'fortinet'), ('panos', '', 'paloalto'),
            ('sophos-xg', '', 'sophos'), ('pfsense', '', 'pfsense'), ('opnsense', '', 'opnsense'), ('asa', '', 'cisco'),
            ('', 'NETASQ', 'stormshield'), ('', 'Deciso B.V.', 'opnsense'), ('ping', '', 'generic'),
        ):  # fmt: skip
            self.assertEqual(W.brand_of(os_name, text)[0], brand, (os_name, text))

    def test_model_in_a_description(self):
        for text, model in (
            ('to firewall SN2100 - LAN', 'SN2100'), ('FW FG-100F wan', 'FG-100F'), ('PA-440 zone A', 'PA-440'),
            ('XGS 2100', 'XGS 2100'), ('firewall lan', ''), ('isn300x', ''),
        ):  # fmt: skip
            self.assertEqual(W.model_in(text), model, text)

    def test_vendor_addresses(self):
        self.assertEqual(W.firewall_ouis(OUIS), ['00163d', '00163e', '001640'])


if __name__ == '__main__':
    unittest.main()
