"""test_analysis.py - the pure functions of the engine (librepulse/analysis, configuration, SNMP parsing, memory),
on a few lines of data each: no database, no network, no clock. A few seconds.

    python3 -m unittest tests/engine/test_analysis.py

micasama - GPL-3.0-or-later
"""

import contextlib
import io
import json
import os
import re
import sys
import tempfile
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.dont_write_bytecode = True
sys.path.insert(0, ROOT)

from librepulse import config  # noqa: E402
from librepulse.analysis import (  # noqa: E402
    desk_switches,
    endpoints,
    faceplate,
    health,
    networks,
    relays,
    topology,
    vlans,
)
from librepulse.analysis import ports as P  # noqa: E402
from librepulse.analysis.faceplate import brand  # noqa: E402
from librepulse.analysis.recognition import (  # noqa: E402
    RANDOM_VENDOR,
    Context,
    announced_type,
    classify,
    name_shape,
    valid_shape,
    vendor_of,
)
from librepulse.anomalies import AnomalyLog  # noqa: E402
from librepulse.sources import memory, snmp  # noqa: E402
from librepulse.sources.dns import ReverseDns  # noqa: E402

NOW = 1_796_126_400
OUIS = {
    '00163a': 'Mitel Networks Corporation',
    '00163c': 'HP Inc.',
    '00163d': 'TP-LINK TECHNOLOGIES CO.,LTD.',
    '001644': 'Hewlett Packard Enterprise',
    '001641': 'Canon Inc.',
    '0016480': 'Acme Imaging Systems',
}
END = re.compile('^(mitel|axis|snc-|sep|linux)', re.I)


class Configuration(unittest.TestCase):
    def test_parse(self):
        log = AnomalyLog()
        c = config.parse(
            '# comment\nORGANISATION = Example\nENTITY = HQ ; ^sw-hq ; Headquarters ; offices\n'
            'NAMING_PATTERN = pc-#### : workstation\nNAMING_PATTERN = x : nonexistent\n'
            'VENDOR_TYPE = Acme Imaging : printer\nPOE = no\nPOE_MINUTES = 2\nUNKNOWN = 1\nENTITY = bad ; (\n',
            log,
        )
        self.assertEqual(c.organisation, 'Example')
        self.assertEqual([e.id for e in c.entities], ['HQ', 'Others'])
        self.assertEqual(c.entity_of('sw-hq-3').id, 'HQ')
        self.assertEqual(c.entity_of('core-1').id, 'Others')
        self.assertEqual(c.naming_patterns, {'pc-####': 'workstation'})
        self.assertFalse(c.poe)
        self.assertEqual(c.poe_minutes, 5)
        self.assertEqual(sum(a.count for a in log), 3)  # bad type, unknown key, bad regex

    def test_defaults(self):
        c = config.EngineConfig()
        self.assertEqual(c.entity_of('anything').id, 'Network')
        self.assertTrue(c.watch_keywords.search('uplink to core'))


class Recognition(unittest.TestCase):
    ctx = Context(
        manual={'00163c000009': dict(name='lab-pc', type='printer')},
        librenms={'10.98.1.5': 'server'},
        naming_patterns={'pc-####': 'workstation'},
        vendor_types=tuple(config.parse('VENDOR_TYPE = Acme Imaging : printer', AnomalyLog()).vendor_types),
    )

    def v(self, mac, name='', ip='', wifi=''):
        vendor = vendor_of(mac, OUIS)
        r = classify('' if vendor == RANDOM_VENDOR else vendor, name, ip, mac, self.ctx, wifi)
        return r.type, r.level, r.source

    def test_rules_in_order(self):
        self.assertEqual(self.v('00163c000009', 'pc-0001'), ('printer', 'manual', 'manual'))
        self.assertEqual(self.v('00163c000001', 'whatever', '10.98.1.5'), ('server', 'certain', 'librenms'))
        self.assertEqual(self.v('00163c000002', 'pc-1234.example.net'), ('workstation', 'certain', 'naming_pattern'))
        self.assertEqual(self.v('00163c000003', 'mfp0042'), ('printer', 'certain', 'default_hostname'))
        self.assertEqual(self.v('00163a000004', 'pc-1234'), ('phone', 'to_check', 'vendor_main_product'))
        self.assertEqual(self.v('005056000001'), ('virtual_machine', 'certain', 'vendor_main_product'))
        self.assertEqual(self.v('00163a000005'), ('phone', 'high', 'vendor_main_product'))
        self.assertEqual(
            self.v('001648000001'), ('printer', 'high', 'vendor_main_product')
        )  # 7-hex prefix + VENDOR_TYPE
        self.assertEqual(self.v('da0000000001'), ('unknown', 'unknown', 'random_mac'))
        self.assertEqual(self.v('00163c000006'), ('workstation', 'probable', 'vendor'))
        self.assertEqual(self.v('00aa00000001'), ('unknown', 'unknown', 'none'))

    def test_wifi_clients(self):
        self.assertEqual(self.v('da0000000002', wifi='proven'), ('wifi_client', 'certain', 'wifi_client'))
        self.assertEqual(self.v('da0000000002', wifi='located'), ('wifi_client', 'high', 'wifi_client'))
        self.assertEqual(self.v('00163c000007', 'pc-0007', wifi='located')[0], 'workstation')  # a known name still wins

    def test_shape(self):
        self.assertEqual(name_shape('PC0042-B.example.net'), 'pc####-b')
        self.assertEqual(name_shape('10-98'), '')
        # names announced by LLDP or typed by people: what the page offers is accepted, and recognised
        for name, shape in (
            ('Mitel 6930w', 'mitel ####w'),
            (' Hall  2\t(RDC)', 'hall # (rdc)'),
            ("Accueil/Médiathèque n°3 + l'étage", "accueil/médiathèque n°# + l'étage"),
            ('x' * 39 + ' 12', 'x' * 39),
        ):
            self.assertEqual(name_shape(name), shape)
            self.assertTrue(valid_shape(shape), shape)
        r = classify('HP Inc.', 'Hall 12', '', '00163c000002', Context(naming_patterns={'hall ##': 'camera'}), '')
        self.assertEqual((r.type, r.level, r.source), ('camera', 'certain', 'naming_pattern'))
        for bad in ('', 'x', ' pc-#', 'pc\n#', '#' * 41):
            self.assertFalse(valid_shape(bad), bad)


class Ports(unittest.TestCase):
    def test_split_and_medium(self):
        self.assertEqual(P.split_name('GigabitEthernet1/0/24', False), (1, 0, 24, 'rj45'))
        self.assertEqual(P.split_name('Ten-GigabitEthernet2/0/49', False), (2, 0, 49, 'sfp+'))
        self.assertEqual(P.split_name('ge-0/0/1', False), (1, 0, 2, 'rj45'))
        self.assertEqual(P.split_name('B12', False), (2, 0, 12, 'rj45'))
        self.assertEqual(P.split_name('GigabitEthernet0/1', True), (1, 0, 1, 'sfp'))
        self.assertIsNone(P.split_name('Vlan10', False))
        self.assertIsNone(P.split_name('Gi1/0/1.100', False))
        self.assertTrue(P.is_virtual('136') and P.is_virtual('propVirtual') and not P.is_virtual('ethernetCsmacd'))
        self.assertEqual(P.short_name('Ten-GigabitEthernet1/0/25'), 'XGE1/0/25')

    def test_more_brands(self):
        self.assertEqual(P.split_name('2:5', False), (2, 0, 5, 'rj45'))  # Extreme EXOS stack: slot 2, port 5
        self.assertEqual(P.split_name('Slot: 2 Port: 5', False), (2, 0, 5, 'rj45'))  # Extreme BOSS stack
        self.assertEqual(P.split_name('17', False), (1, 0, 17, 'rj45'))  # Extreme EXOS alone, ProCurve
        self.assertEqual(P.split_name('0/12', False), (1, 0, 12, 'rj45'))  # Netgear alone
        self.assertEqual(P.split_name('2/0/12', False), (2, 0, 12, 'rj45'))  # Netgear stack
        self.assertEqual(P.split_name('1/2/1', False), (1, 2, 1, 'rj45'))  # Ruckus ICX: unit/module/port
        self.assertEqual(P.split_name('XGigabitEthernet0/0/2', False)[3], 'sfp+')  # Huawei
        self.assertEqual(P.split_name('40GE1/0/1', False)[3], 'qsfp')
        self.assertEqual(P.split_name('MEth0/0/1', False)[3], 'management')
        self.assertEqual(P.split_name('Tw1/0/3', False)[3], 'rj45')  # Cisco 2.5G copper
        for name in ('Ap1/0/1', 've10', 'lag 1', 'Port-channel1', 'ae0', 'irb'):
            self.assertIsNone(P.split_name(name, False), name)

    def test_names_written_as_a_sentence(self):
        for name, expected, short in (
            ('gigabitEthernet 1/0/3 : copper', (1, 0, 3, 'rj45'), 'GE1/0/3'),  # TP-Link
            ('gigabitEthernet 1/0/49 : fiber', (1, 0, 49, 'sfp'), 'GE1/0/49'),
            ('port 7: Gigabit Copper', (1, 0, 7, 'rj45'), 'port 7'),
            ('eth-0-12', (1, 0, 12, 'rj45'), 'Eth0/12'),  # FS
            ('Eth6/3(Port1)', (1, 6, 3, 'rj45'), 'Eth6/3'),  # SONiC
            ('Ethernet Port 1-4', (1, 1, 4, 'rj45'), 'Eth1/4'),  # Moxa
            ('Ethernet Port G2', (1, 1, 2, 'rj45'), 'Eth Port G2'),
            ('Slot 2, Port 5', (2, 0, 5, 'rj45'), '2:5'),  # Extreme VOSS
            ('RMON Port 09 on unit 1', (1, 0, 9, 'rj45'), '1:9'),  # 3Com
            ('P0.6', (1, 0, 6, 'rj45'), 'Port0/6'),  # Siemens
            ('2.5GigabitEthernet 1/3', (1, 1, 3, 'rj45'), 'Tw1/3'),
            ('extreme-ethernet 0/4', (1, 0, 4, 'sfp+'), 'extreme-ethernet 0/4'),  # Supermicro
        ):
            self.assertEqual((P.split_name(name, False), P.short_name(name)), (expected, short), name)
        for name in ('Console73', 'Vlan-interface10', 'port-channel 1'):
            self.assertIsNone(P.split_name(name, False), name)
        rows = [
            dict(port_id=i, ifName=f'gigabitEthernet 1/0/{i} : {kind}', ifType='ethernetCsmacd')
            for i, kind in ((1, 'copper'), (2, 'fiber'))
        ]
        self.assertEqual([parts[3] for _, parts in P.faceplate_ports(rows)], ['rj45', 'sfp'])

    def test_other_brands(self):
        for os_, text, expected in (
            ('arista_eos', 'Arista Networks EOS', 'Arista'),
            ('fs-switch', 'S3900-24T4S', 'FS'),
            ('cumulus', 'Linux x 4.19', 'NVIDIA'),
            ('moxa-etherdevice', 'IKS-6728A', 'Moxa'),
            ('generic', 'Linux 5.10', 'Switch'),  # a system is not a brand
            ('generic', 'MES2348P', 'Switch'),  # nor a model
            ('generic', 'Planet managed switch', 'Planet'),
        ):
            self.assertEqual(brand(dict(os=os_, sysDescr=text)), (expected, 'generic'), text)

    def test_brand_from_librenms_os(self):
        for os_, hardware, expected in (
            ('xos', 'X440G2-48p-10G4', ('Extreme', 'extreme')),
            ('netgear', 'M4300-52G-PoE+', ('Netgear', 'netgear')),
            ('iosxe', 'C9300-48P', ('Cisco', 'cisco')),
            ('ironware', 'ICX7150-48P', ('Ruckus', 'ruckus')),
            ('ironware', 'FCX648', ('Brocade', 'ruckus')),
            ('aos7', 'OS6860E-48', ('Alcatel-Lucent', 'alcatel')),
            ('arubaos', 'Aruba 7010', ('Aruba', 'aruba')),  # not taken for Alcatel-Lucent (aos)
            ('dlink', 'DGS-1210-28', ('D-Link', 'dlink')),
            ('vrp', 'S5735-L48P4X-A', ('Huawei', 'huawei')),
            ('fxos', 'FPR-1010', ('Fxos', 'generic')),  # not taken for Extreme (xos)
        ):
            self.assertEqual(brand(dict(os=os_, hardware=hardware, sysDescr=os_.capitalize())), expected, os_)

    def test_management_port_left_out(self):
        rows = [
            dict(port_id=i, ifName=n, ifType='ethernetCsmacd', ifIndex=i)
            for i, n in enumerate(['GigabitEthernet0/0', 'GigabitEthernet1/0/1', 'GigabitEthernet1/0/26', 'Vlan1'], 1)
        ]
        kept = P.faceplate_ports(rows)
        self.assertEqual([r['ifName'] for r, _ in kept], ['GigabitEthernet1/0/1', 'GigabitEthernet1/0/26'])

    def test_errors_only_when_up(self):
        row = dict(ifOperStatus='down', ifInErrors_rate=4321, ifOutErrors_rate=0, ifInOctets_rate=0, ifOutOctets_rate=0)
        t = P.traffic_and_errors(row, 1e9)
        self.assertEqual((t['errors_in_per_second'], t['stale_errors_per_second']), (0, 4321))
        row.update(ifOperStatus='up', ifInUcastPkts_rate=1000, ifOutUcastPkts_rate=0, ifInOctets_rate=1.25e6)
        t = P.traffic_and_errors(row, 1e9)
        self.assertEqual((t['errors_in_per_second'], t['utilisation_percent']), (4321, 1.0))
        self.assertEqual(t['error_ratio_percent'], round(4321 / 5321 * 100, 3))

    def test_impossible_rate_is_no_traffic(self):
        # a counter that started again from 0: LibreNMS wrote 240 Gbit/s on a gigabit port, a spike in the traffic
        row = dict(ifOperStatus='up', ifInOctets_rate=3e10, ifOutOctets_rate=1.25e7)
        t = P.traffic_and_errors(row, 1e9)
        self.assertEqual((t['traffic_in_bps'], t['traffic_out_bps'], t['utilisation_percent']), (0, 1e8, 10.0))
        self.assertEqual(P.traffic_and_errors(row, None)['traffic_in_bps'], 2.4e11)  # speed unknown: kept as is

    def test_inactivity(self):
        self.assertEqual(P.inactivity(None, True, 100, 1000, None, NOW), (0, False, [NOW, NOW - 1000, NOW]))
        idle, never, entry = P.inactivity(
            [NOW - 40 * 86400, NOW - 400 * 86400, NOW - 300], False, 10 * 86400, 20 * 86400, None, NOW
        )
        self.assertEqual((idle, never), (10 * 86400, False))  # last change more recent than the memory
        idle, never, _ = P.inactivity([0, NOW - 90 * 86400, NOW - 300], False, None, 0, None, NOW)
        self.assertEqual((idle, never), (90 * 86400, True))

    def test_free_since_restart(self):
        # switch restarted 28 days ago, port never seen up since (first run of the engine: nothing older known)
        uptime = 28 * 86400
        idle, never, _ = P.inactivity(None, False, None, uptime, None, NOW)
        self.assertEqual((idle, never), (uptime, True))
        self.assertTrue(P.idle_since_restart(False, idle, uptime, NOW))
        port = dict(oper_status='down', neighbours=[], idle_seconds=idle, idle_since_restart=True)
        self.assertTrue(P.unused(port, 30))  # listed « since the restart at least » instead of not at all
        self.assertFalse(P.unused(dict(port, idle_seconds=3 * 86400), 30))  # restart too recent: 7 days for 30
        self.assertFalse(P.unused(dict(port, idle_since_restart=False), 30))
        # the memory knows the port from before the restart: real idle time, not « since the restart »
        idle, _, _ = P.inactivity([NOW - 60 * 86400, NOW - 400 * 86400, NOW - 300], False, None, uptime, None, NOW)
        self.assertEqual(idle, 60 * 86400)
        self.assertFalse(P.idle_since_restart(False, idle, uptime, NOW))
        self.assertFalse(P.idle_since_restart(False, 2 * 86400, uptime, NOW))
        self.assertFalse(P.idle_since_restart(True, 0, uptime, NOW))

    def test_watch_and_slow(self):
        base = dict(
            neighbours=[], medium='rj45', speed_bps=1e8, description='', oper_status='up', name='GigabitEthernet1/0/3'
        )
        kw = config.EngineConfig().watch_keywords
        self.assertIsNone(P.watch_reason(base, kw))
        self.assertEqual(P.watch_reason(dict(base, description='uplink'), kw), dict(reason='flagged', detail='uplink'))
        self.assertEqual(
            P.watch_reason(dict(base, neighbours=[dict(name='core', network=True)]), kw)['reason'], 'uplink'
        )
        ap = dict(name='ap-hall', network=False, access_point=True)
        self.assertEqual(P.watch_reason(dict(base, neighbours=[ap]), kw), dict(reason='access_point', detail='ap-hall'))
        self.assertEqual(P.slow_speed(base, ''), 100)
        self.assertIsNone(P.slow_speed(dict(base, name='FastEthernet0/1'), ''))
        self.assertTrue(P.is_network_neighbour(dict(name='core-1', port='Gi1/0/1', device_id=1), END))
        self.assertFalse(P.is_network_neighbour(dict(name='SEP001122334455', port='x', device_id=None), END))
        self.assertFalse(P.is_network_neighbour(dict(name='ap', port='00:11:22:33:44:55', device_id=None), END))


class Traffic(unittest.TestCase):
    def test_details_by_switch_and_port(self):
        def port(pid, up=True, rate=(10.0, 20.0), neighbours=(), watch=None):
            return dict(
                port_id=pid,
                oper_status='up' if up else 'down',
                traffic_in_bps=rate[0],
                traffic_out_bps=rate[1],
                neighbours=list(neighbours),
                watch=watch,
            )

        sw = dict(
            summary=dict(device_id=3),
            ports=[
                port(1, watch=dict(reason='access_point')),
                port(2, watch=dict(reason='uplink')),
                port(3),
                port(4),
                port(5, up=False),
            ],
        )
        devices, ports = topology.traffic_details([sw], {(3, 4)})
        self.assertEqual(devices, {'3': [40, 80]})
        self.assertEqual(sorted(ports), ['3|2', '3|4'])  # uplink, chosen by a user; an access point is not a link

    def test_details_kept_24_hours(self):
        now = 1_000_000
        old = dict(t=now - 25 * 3600, all_in_bps=1, by_device={'1': [1, 1]}, by_port={})
        recent = dict(t=now - 3600, all_in_bps=1, by_device={'1': [1, 1]}, by_port={})
        points = topology.traffic_history([old, recent], {}, now, ({'1': [2, 2]}, {}))
        self.assertNotIn('by_device', points[0])
        self.assertIn('by_device', points[1])
        self.assertEqual(points[2]['by_device'], {'1': [2, 2]})


class DeskSwitches(unittest.TestCase):
    def test_levels(self):
        retail = [
            ('00163d000001', 'TP-LINK TECHNOLOGIES CO.,LTD.'),
            ('00163c000001', 'HP Inc.'),
            ('00163c000002', 'HP Inc.'),
        ]
        self.assertEqual(desk_switches.suspect('Gi1/0/5', '', retail, [])['level'], 'very_likely')
        phones = [('00163a000001', 'Mitel'), ('00163a000002', 'Mitel'), ('00163a000003', 'Mitel')]
        self.assertEqual(desk_switches.suspect('Gi1/0/6', '', phones, []), dict(level='very_likely', hint='3 phones'))
        two = [('00163c000001', 'HP Inc.'), ('00aa00000001', ''), ('00163c000003', 'HP Inc.')]
        self.assertEqual(desk_switches.suspect('Gi1/0/7', '', two, []), dict(level='possible', hint='2 vendors'))
        self.assertIsNone(desk_switches.suspect('Gi1/0/7', 'uplink', two, []))
        self.assertIsNone(desk_switches.suspect('Gi1/0/7', '', two, [], access_point=True))  # its Wi-Fi clients
        self.assertIsNone(desk_switches.suspect('Gi1/0/7', '', two, [dict(name='core', port='x', device_id=3)]))

    def test_fast_port_is_a_link_whatever_the_brand(self):
        two = [('00163c000001', 'HP Inc.'), ('00aa00000001', ''), ('00163c000003', 'HP Inc.')]
        for name in ('Ten-GigabitEthernet1/0/49', 'Te1/1/1', 'xe-0/1/0', '10GE1/0/1', 'sfp-sfpplus1', 'Hu1/0/1'):
            self.assertIsNone(desk_switches.suspect(name, '', two, []), name)
        self.assertIsNotNone(desk_switches.suspect('GigabitEthernet1/0/4', '', two, []))

    def test_identical_computers_behind_a_small_switch(self):
        room = [(f'10b67600{i:02x}00', 'HP Inc.') for i in range(4)]
        macs = [m for m, _ in room]
        found = desk_switches.suspect('Gi1/0/8', '', room, [], present=macs)
        self.assertEqual(found, dict(level='likely', hint='4 devices at once'))
        self.assertIsNone(desk_switches.suspect('Gi1/0/8', '', room, [], present=macs[:2]))  # one after the other
        cards = [(f'10b6760000{i:02x}', 'HP Inc.') for i in range(4)]  # one machine with four network cards
        self.assertIsNone(desk_switches.suspect('Gi1/0/8', '', cards, [], present=[m for m, _ in cards]))

    def test_virtual_machine_host_is_not_a_desk_switch(self):
        macs = [('001644000002', 'Hewlett Packard Enterprise')] + [(f'0050560000{i:02x}', '') for i in range(4)]
        self.assertIsNone(desk_switches.suspect('1/1/2', 'esx-01', macs, []))


class Relays(unittest.TestCase):
    """A port with several devices behind it and no neighbour: something LibreNMS does not follow stands between."""

    @staticmethod
    def port(**changes):
        return dict(
            dict(mac_count=30, medium='sfp+', copper_module=False, description='', neighbours=[], desk_switch=None),
            **changes,
        )

    @staticmethod
    def device(n, vendor='Example', kind='workstation', ip=None):
        proof = dict(source='vendor', detail=vendor)
        return dict(
            mac=f'3c:52:82:00:{n:02x}:00', vendor=vendor, type=kind, ip=ip, name='', wifi_client=False, proof=proof
        )

    ANNOUNCED = 'HPE Comware Platform Software, Release 1\r\nHPE 5130-24G-4SFP+ EI Switch\r\nCopyright (c) 2016'

    def neighbour(self, name='HPE', port='GigabitEthernet1/0/23', text=ANNOUNCED, device_id=None):
        links = [
            dict(local_port_id=1, protocol='lldp', remote_hostname=name, remote_port=port)
            | dict(remote_platform=None, remote_version=text, remote_device_id=device_id, remote_port_id=None)
        ]
        ends = config.EngineConfig().end_device_neighbours
        return faceplate._neighbours(links, {}, {}, ends, lambda _: False)[1]

    def test_copper_module_is_not_an_optical_port(self):
        devices = [self.device(1, 'ALE', 'phone'), self.device(2, 'Netgear', 'switch'), self.device(3)]
        self.assertEqual(relays.relay(self.port(copper_module=True), devices)['reason'], 'copper_module')
        for cable, kind, copper in (
            ('Copper', '1000_BASE_T_AN_SFP', True),
            ('SM', '1000_BASE_LX_SFP', False),
            (None, '10GBASE-CR', True),
            (None, '1000BASE-T', True),
            (None, '10GBASE-LR', False),
            (None, None, False),
        ):
            self.assertEqual(P.is_copper_module(dict(cable=cable, type=kind)), copper, (cable, kind))

    def test_announced_switch_that_is_not_followed(self):
        def hpe(end, ip=None):
            return dict(self.device(1, 'Hewlett Packard Enterprise', 'server', ip), mac=f'00:16:44:00:01:{end}')

        port = self.port(medium='rj45', neighbours=self.neighbour())
        devices = [hpe('10', '10.98.1.9'), hpe('27'), self.device(3, 'HP Inc.')]
        found = relays.relay(port, devices)
        self.assertEqual(found['reason'], 'neighbour')
        self.assertEqual(found['neighbour'], dict(name='HPE', model='HPE 5130-24G-4SFP+ EI Switch', factory_name=True))
        self.assertEqual([s['ip'] for s in found['switches']], ['10.98.1.9', None])
        self.assertEqual([d['type'] for d in devices], ['switch', 'switch', 'workstation'])
        port.update(relay=found, port_id=1, short_name='GE1/0/2')
        self.assertEqual(relays.finding(port, 'HPE')['switch'], 'HPE (10.98.1.9)')
        # a server of the same maker behind that switch: nobody knows which is which
        two = [hpe('10', '10.98.1.9'), dict(hpe('10'), mac='00:16:44:77:01:10')]
        self.assertEqual(relays.relay(port, two)['switches'], [])
        self.assertEqual({d['type'] for d in two}, {'server'})
        # the switch gives the address of its port: that tells them apart
        port = self.port(neighbours=self.neighbour('sw-9', '00:16:44:00:01:30'))
        found = relays.relay(port, two)
        self.assertEqual([s['ip'] for s in found['switches']], ['10.98.1.9'])
        self.assertFalse(found['neighbour']['factory_name'])

    def test_announced_switch_heard_through_a_followed_one(self):
        mixed = self.neighbour('old-sw', 'Gi0/1') + [dict(self.neighbour('core')[0], device_id=1)]
        ports = [self.port(medium='rj45', port_id=n, mac_count=0, neighbours=mixed) for n in (1, 2)]
        passing = relays.echoes([dict(ports=ports)])
        self.assertEqual(passing, {(2, 'old-sw', 'Gi0/1')})
        self.assertEqual(relays.relay(ports[0], [], passing)['neighbour']['name'], 'old-sw')
        self.assertIsNone(relays.relay(ports[1], [], passing))

    def test_neighbours_that_are_not_a_switch_to_add(self):
        for name, text in (
            ('storage', 'Dell EMC PowerStore'),
            ('SEP001', 'Mitel 6920 SIP 6.7'),
            ('hall', 'Ruckus R350 Multimedia Hotzone Wireless AP/SW Version: 7.2.0'),
            ('box', 'Linux 6.1'),
            ('esx', 'VMware virtual switch'),
        ):
            self.assertIsNone(relays.relay(self.port(neighbours=self.neighbour(name, text=text)), []), name)
        self.assertIsNone(relays.relay(self.port(neighbours=self.neighbour(device_id=7)), []))  # followed

    def test_optical_port_names_the_switch_behind(self):
        devices = [self.device(1, 'ALE', 'phone'), self.device(2, 'Netgear', 'switch'), self.device(3)]
        devices.append(self.device(4, 'Netgear', 'switch', ip='10.98.1.4'))
        found = relays.relay(self.port(), devices)
        self.assertEqual((found['reason'], found['switches_total']), ('optical', 2))
        self.assertEqual(found['switches'][0]['ip'], '10.98.1.4')  # the one that can be added to LibreNMS comes first

    def test_ports_that_are_explained_otherwise(self):
        devices = [self.device(1, 'A'), self.device(2, 'B')]
        near = dict(name='core', port='x', network=True, access_point=False)
        self.assertIsNone(relays.relay(self.port(neighbours=[near]), devices))
        self.assertIsNone(relays.relay(self.port(desk_switch=dict(level='likely', hint='')), devices))
        self.assertIsNone(relays.relay(self.port(mac_count=4), devices))  # a server with a few cards
        self.assertIsNone(relays.relay(self.port(), devices[:1]))  # one brand: one device
        machines = [dict(self.device(i, 'VMware'), mac=f'00:50:56:00:00:{i:02x}') for i in range(6)]
        self.assertIsNone(relays.relay(self.port(), [*machines, *devices]))  # a host of virtual machines
        for text in (
            'HOST-ESX7 card 2',
            'ESXi',
            'srv hyper-v 2',
            'Proxmox01',
        ):  # its machines are not the most numerous
            self.assertIsNone(relays.relay(self.port(description=text), devices), text)
        for text in ('Essex hall', 'servers'):
            self.assertIsNotNone(relays.relay(self.port(description=text), devices), text)

    def test_optical_port_of_a_followed_server(self):
        host = dict(self.device(1, 'Dell', 'server', ip='10.98.1.5'), proof=dict(source='librenms', detail='server'))
        guests = [self.device(2, 'A', 'server'), self.device(3, 'B', 'unknown')]
        guests += [dict(self.device(i, 'VMware'), mac=f'00:50:56:00:{i:02x}:00') for i in range(3)]
        self.assertIsNotNone(relays.relay(self.port(mac_count=70), guests[:2]))
        self.assertIsNone(relays.relay(self.port(mac_count=70), [host, *guests]))  # its virtual machines
        other = dict(host, mac='3c:52:82:00:20:00')  # two followed servers: a switch of the server room
        self.assertEqual(relays.relay(self.port(mac_count=70), [host, other, *guests])['reason'], 'optical')
        phones = [self.device(i, 'ALE', 'phone') for i in range(4, 7)]
        self.assertEqual(relays.relay(self.port(mac_count=70), [host, *guests, *phones])['reason'], 'optical')
        switch = self.device(8, 'Netgear', 'switch')
        self.assertEqual(relays.relay(self.port(mac_count=70), [host, *guests, switch])['reason'], 'optical')

    def test_copper_port_needs_many_addresses_and_no_wifi(self):
        devices = [self.device(1, 'A'), self.device(2, 'B')]
        self.assertIsNone(relays.relay(self.port(medium='rj45'), devices))
        self.assertEqual(relays.relay(self.port(medium='rj45', mac_count=80), devices)['reason'], 'count')
        self.assertIsNone(relays.relay(self.port(medium='rj45', mac_count=80, description='Borne Wifi hall'), devices))
        wireless = [self.device(3, kind='wifi_client')]
        self.assertIsNone(relays.relay(self.port(medium='rj45', mac_count=80), wireless))

    def test_optical_port_with_a_few_end_devices(self):
        phones = [self.device(i, 'ALE', 'phone') for i in range(3)]  # one brand, but none of them has a fibre
        self.assertEqual(relays.relay(self.port(mac_count=3), phones)['reason'], 'optical')
        self.assertIsNone(relays.relay(self.port(mac_count=2), phones[:2]))
        servers = [self.device(i, 'Example', 'server') for i in range(4)]
        self.assertIsNone(relays.relay(self.port(mac_count=4), servers))
        cards = [dict(self.device(0, 'ALE'), mac=f'3c:52:82:00:00:{i:02x}') for i in range(4)]
        self.assertIsNone(relays.relay(self.port(mac_count=4), cards))  # the cards of one machine

    def test_description_of_a_link_and_switch_seen(self):
        devices = [self.device(1, 'A'), self.device(2, 'B'), self.device(3, 'C')]
        port = self.port(medium='rj45', mac_count=3)
        self.assertIsNone(relays.relay(port, devices))
        self.assertEqual(
            relays.relay(dict(port, description='INTERCO vers batiment B'), devices)['reason'], 'described'
        )
        self.assertIsNone(relays.relay(dict(port, description='Interco firewall'), [self.device(4, 'X', 'firewall')]))
        switch = self.device(5, 'Netgear', 'switch')
        self.assertEqual(relays.relay(port, [*devices, switch])['reason'], 'seen')
        point = self.device(6, 'Ruckus', 'access_point')
        self.assertIsNone(relays.relay(port, [*devices, switch, point]))  # a client of the access point
        followed = dict(switch, proof=dict(source='librenms', detail=''))
        self.assertIsNone(relays.relay(port, [*devices, followed]))
        self.assertEqual(relays.relay(self.port(), [*devices, followed])['switches'], [])  # never « not followed »

    def test_line_of_the_home_page(self):
        port = self.port(port_id=7, short_name='XGE1/0/1')
        port['relay'] = relays.relay(port, [self.device(1, 'ALE', 'phone'), self.device(2, 'Netgear', 'switch')])
        line = relays.finding(port, 'phone')
        self.assertEqual((line['kind'], line['level'], line['switch']), ('relay', 'very_likely', 'Netgear'))

    def test_several_devices_announced_on_one_port(self):
        points = [dict(name=f'ap-{i}', port='', network=False, access_point=True) for i in range(3)]
        self.assertEqual(relays.relay(self.port(neighbours=points, medium='rj45'), [])['reason'], 'announced')
        self.assertIsNone(relays.relay(self.port(neighbours=points[:1]), []))


class Endpoints(unittest.TestCase):
    def test_virtual_host_and_names(self):
        rows = [
            dict(mac_address='001644000002', ipv4=[], last_seen=NOW),
            dict(mac_address='005056000010', ipv4=['10.98.1.10'], last_seen=NOW),
        ]
        out = endpoints.port_endpoints(rows, ouis=OUIS, arp_ip=lambda m: '', dns_name=lambda ip: 'vm-01', ctx=Context())
        self.assertEqual([(e['type'], e['name']) for e in out], [('virtual_host', ''), ('virtual_machine', 'vm-01')])
        self.assertEqual(out[0]['mac'], '00:16:44:00:00:02')

    def test_present_at_the_last_reading(self):
        rows = [dict(mac_address=f'00164400000{i}', ipv4=[], last_seen=t) for i, t in ((1, NOW - 86400), (2, NOW - 60))]

        def present(read_at, entries=rows):
            found = endpoints.port_endpoints(
                entries, ouis={}, arp_ip=lambda m: '', dns_name=lambda ip: '', ctx=Context(), read_at=read_at
            )
            return [(d['mac'][-1], d['present']) for d in found]

        self.assertEqual(present(NOW), [('2', True), ('1', False)])  # the ones still there come first
        self.assertEqual(present(None), [('1', False), ('2', False)])  # port down: nothing is there any more
        undated = [dict(mac_address='001644000001', ipv4=[], last_seen=None)]
        self.assertEqual(present(NOW, undated), [('1', None)])  # LibreNMS without date: not said to be gone

    def test_search_index_keeps_the_access_port(self):
        a = dict(mac='m', port='uplink', _link=True, _macs=40)
        b = dict(mac='m', port='access', _link=False, _macs=1)
        self.assertEqual(endpoints.search_index([a, b]), [dict(mac='m', port='access')])

    def test_each_address_counted_at_its_nearest_port(self):
        far, busy, access = 90, 20, 5  # an uplink, a port with an unsupervised switch behind, an access port
        crowd = [(2, busy, f'c{i}') for i in range(40)]
        sightings = [*crowd, (2, access, 'pc'), (1, far, 'pc'), (1, far, 'c0'), (1, far, 'only-there')]
        places = endpoints.best_places(sightings, {far})
        self.assertEqual(places[2][access], {'pc'})
        self.assertEqual(len(places[2][busy]), 40)  # rather than the uplink, although it has fewer addresses
        self.assertEqual(places[1], {far: {'only-there'}})

    def test_devices_behind_a_shared_port(self):
        ouis = {'00163c': 'Axis Communications AB', '00163f': 'Ruckus Wireless', '001640': 'HP Inc.'}
        macs = ('00163c000001', '00163f000001', '00163f000002', '001640000001', '005056000001')

        def types(points, shared=True):
            found = endpoints.port_endpoints(
                [dict(mac_address=m, ipv4=[], last_seen=NOW) for m in macs],
                ouis=ouis,
                arp_ip=lambda m: '',
                dns_name=lambda ip: '',
                ctx=Context(),
                wifi='proven',
                access_point_macs=frozenset(points),
                shared=shared,
            )
            return {d['mac'].replace(':', ''): d['type'] for d in found}

        one = types(['00163f000001'])
        self.assertEqual(one['00163f000002'], 'access_point')  # its second address, not a client
        self.assertEqual(one['00163c000001'], 'wifi_client')
        several = types(['00163f000001', '00163f000009'])  # a switch is behind the port
        self.assertEqual((several['00163c000001'], several['001640000001']), ('camera', 'wifi_client'))
        self.assertEqual(types([])['001640000001'], 'wifi_client')  # not the host of the virtual machine seen there

    def test_second_address_of_an_access_point(self):
        def item(port_id, ip=None, name='', port_devices=None, kind='access_point'):
            return dict(type=kind, port_id=port_id, ip=ip, name=name, port_devices=port_devices)

        kept = [item(1, ip='10.98.1.1'), item(3), item(1, kind='camera')]
        dropped = [item(1), item(4, port_devices=60)]
        self.assertEqual(endpoints.without_second_addresses(kept + dropped), kept)


class Vlans(unittest.TestCase):
    def port(self, **kw):
        return dict(
            dict(
                port_id=1,
                devices=[],
                neighbours=[],
                short_name='1',
                description='',
                admin_status='up',
                oper_status='up',
                mac_count=1,
            ),
            **kw,
        )

    def test_roles(self):
        members = vlans.membership([dict(port_id=1, vlan=10, untagged=1), dict(port_id=1, vlan=30, untagged=0)])
        self.assertEqual(vlans.port_vlans(members[1]), [dict(vlan=10, tagged=False), dict(vlan=30, tagged=True)])
        phone = self.port(devices=[dict(type='phone')])
        self.assertEqual(vlans.port_role(phone, members[1]), {10: 'access', 30: 'voice'})
        self.assertEqual(vlans.port_role(self.port(), members[1]), {10: 'trunk', 30: 'trunk'})
        self.assertEqual(vlans.port_role(self.port(), [(10, None)]), {10: 'access'})

    def test_no_rows_no_vlan(self):
        v, s = vlans.vlan_view([dict(device_id=1, name='sw', ports=[self.port()], membership={})], {}, lambda n: 'X')
        self.assertEqual((v, s[0]['ports']), ([], []))

    def test_vlan_only_on_an_aggregate(self):
        aggregate = dict(port_id=9, port='Trk1', state='up', description='', neighbour='', devices=0)
        sw = dict(
            device_id=1,
            name='sw',
            ports=[self.port()],
            aggregates=[aggregate],
            membership={1: [(10, True)], 9: [(10, False), (62, False)]},
        )
        v, s = vlans.vlan_view([sw], {}, lambda n: 'X')
        self.assertEqual([(x['vlan'], x['switches'][0]['trunk_ports']) for x in v], [(10, []), (62, [9])])
        self.assertEqual([p['port_id'] for p in s[0]['ports']], [1, 9])


class Health(unittest.TestCase):
    def test_components(self):
        sensors = [
            dict(sensor_class='temperature', sensor_descr='Chassis', sensor_current=70, sensor_limit=40),
            dict(sensor_class='fanspeed', sensor_descr='Fan 1', sensor_current=0, sensor_limit_low=1000),
            dict(
                sensor_class='state',
                sensor_descr='Power Supply 2',
                sensor_current=3,
                state_descr='deactivated',
                state_generic_value=2,
            ),
            dict(sensor_class='temperature', sensor_descr='Te1/0/28 Module', sensor_current=50),
            dict(sensor_class='temperature', sensor_descr='DOM Temperature Sensor for Ethernet49', sensor_current=80),
            dict(sensor_class='fanspeed', sensor_descr='Fan 2', sensor_current=None, sensor_limit_low=1000),  # not read
        ]
        h = health.device_health([92], [], sensors)
        states = {c['name']: c['state'] for c in h['components']}
        self.assertEqual(
            states, {'Processor': 'warning', 'Chassis': 'warning', 'Fan 1': 'critical', 'Power Supply 2': 'info'}
        )
        self.assertEqual(
            (h['temperature_c'], h['temperature_limit_c']), (70.0, 75.0)
        )  # implausible limit 40: default 75
        summary, issues = health.health_summary(h)
        self.assertEqual((summary['state'], summary['critical'], len(issues)), ('critical', 1, 4))


class Neighbours(unittest.TestCase):
    """The port of a neighbour has the name LibreNMS gives it, whatever the way the neighbour writes it."""

    @staticmethod
    def link(local, port, remote_port_id, protocol, remote_device=2):
        return dict(
            local_port_id=local,
            remote_device_id=remote_device,
            remote_port_id=remote_port_id,
            remote_hostname='core',
            remote_port=port,
            remote_platform='',
            protocol=protocol,
        )

    def neighbours(self, links, port_names):
        return faceplate._neighbours(links, {1: 'leaf', 2: 'core'}, port_names, re.compile('^sep'), lambda _: False)

    def test_one_neighbour_by_two_protocols(self):
        links = [
            self.link(10, 'GigabitEthernet1/0/1', 20, 'cdp'),
            self.link(10, 'Gi1/0/1', 20, 'lldp'),
            self.link(11, 'to the leaf', 21, 'lldp'),  # Juniper, Extreme... may announce the description of the port
            self.link(12, 'Eth9', None, 'lldp'),
        ]
        found = self.neighbours(links, {20: 'Gi1/0/1', 21: 'xe-0/0/1'})
        self.assertEqual(
            {k: [n['port'] for n in v] for k, v in found.items()}, {10: ['Gi1/0/1'], 11: ['xe-0/0/1'], 12: ['Eth9']}
        )

    def test_a_cable_is_drawn_once(self):
        def switch(dev, port_id, name, links):
            port = dict(
                port_id=port_id, name=name, short_name=name, oper_status='up', speed_bps=10**9, utilisation_percent=0,
                errors_in_per_second=0, errors_out_per_second=0, outages_24h=0,
                neighbours=self.neighbours(links, {10: 'Gi1/0/9', 20: 'Gi1/0/1'})[port_id],
            )  # fmt: skip
            summary = dict(
                device_id=dev, name=str(dev), entity='', model='', reachable=True, health=dict(state='ok'),
                access_points=None, lost_neighbours=0,
            )  # fmt: skip
            return dict(summary=summary, ports=[port], aggregates=[])

        leaf = switch(1, 10, 'Gi1/0/9', [self.link(10, 'GigabitEthernet1/0/1', 20, 'cdp')])
        core = switch(2, 20, 'Gi1/0/1', [self.link(20, 'GigabitEthernet1/0/9', 10, 'cdp', 1)])
        links = topology.link_map([leaf, core], topology.Wiring())['links']
        self.assertEqual([(x['a']['port_id'], x['b']['port_id']) for x in links], [(10, 20)])

    def test_light_level_of_the_right_port(self):
        self.assertTrue(faceplate.names_port('TenGigabitEthernet1/0/1 Receive Power', 'TenGigabitEthernet1/0/1'))
        self.assertTrue(faceplate.names_port('Te1/0/1: Rx', 'Te1/0/1'))
        self.assertTrue(faceplate.names_port('Port 1 Rx Power', '1'))
        for text, name in (
            ('Te1/0/10 Rx Power', 'Te1/0/1'), ('Port 12 Rx Power', '1'), ('Te1/0/1 Rx Power', '1'),
            ('xe-0/0/1 Rx lane 2', '2'), ('Eth1/1/2 Rx', 'Eth1/1'), (None, '1'),
        ):  # fmt: skip
            self.assertFalse(faceplate.names_port(text, name), (text, name))


class Networks(unittest.TestCase):
    def test_fabricated_names_and_table(self):
        self.assertTrue(networks.fabricated_name('syn-010-098-000-018', '10.98.0.18'))
        self.assertTrue(networks.fabricated_name('18.0.98.10.in-addr.arpa', '10.98.0.18'))
        self.assertFalse(networks.fabricated_name('pc-1001', '10.98.0.18'))
        rows = networks.network_table(
            ['10.98.20.5', '10.98.21.7'],
            {'10.98.20.5': 'pc-1'},
            ['10.98.20.0/24'],
            [dict(ip='10.98.0.53', name='', replicas=[])],
            {'10.98.0.0/16': '10.98.0.53'},
        )
        self.assertEqual(
            [(r['network'], r['source'], r['devices'], r['named'], r['inherited_dns_server']) for r in rows],
            [
                ('10.98.20.0/24', 'librenms', 1, 1, '10.98.0.53'),
                ('10.98.21.0/24', 'seen', 1, 0, '10.98.0.53'),
                ('10.98.0.0/16', 'configured', 0, 0, ''),
            ],
        )

    def test_reverse_dns_cache(self):
        cache = {'10.98.1.1': ['pc-1', NOW - 60, ''], '10.98.1.2': ['', NOW - 7 * 3600, '']}
        dns = ReverseDns(cache, networks.Assignment([], {}), now=lambda: NOW, lookup=lambda ip, s: 'new.example.net')
        self.assertEqual((dns.name('10.98.1.1'), dns.name('10.98.1.2'), dns.name('10.98.1.3')), ('pc-1', '', ''))
        self.assertEqual(dns.resolve_pending()['asked'], 2)  # stale absence and unknown address
        self.assertEqual(cache['10.98.1.3'][0], 'new')


class Topology(unittest.TestCase):
    def test_traffic_history(self):
        old = [dict(t=NOW - 8 * 86400), dict(t=NOW - 600), dict(t=NOW - 60)]
        pts = topology.traffic_history(old, {'HQ': [1, 2, 3, 4]}, NOW)
        self.assertEqual([p['t'] for p in pts], [NOW - 600, NOW])
        self.assertEqual(pts[-1]['by_entity']['HQ']['all_out_bps'], 4)

    def test_access_point_names(self):
        rows = [
            dict(device_id=9, hostname='10.98.1.9', sysName='', display='{{ $hostname }}', status=1, status_reason='')
        ]
        place = dict(device_id=1, switch='sw', port_id=5, port='5', name='', others=1)
        items, mem, summary = topology.access_points(
            rows,
            down_since={},
            outages={},
            addresses={},
            ip_to_mac={'10.98.1.9': '00163f000001'},
            lldp_places={'00163f000001': place},
            seen_places={},
            memory={},
            port_poe={(1, 5): 'delivering'},
            dns_name=lambda ip: '',
            manual={},
            now=NOW,
        )
        self.assertEqual(items[0]['name'], '10.98.1.9')  # no name announced, no DNS name: the IP, never '?'
        self.assertEqual((items[0]['location']['source'], items[0]['poe']), ('lldp', 'delivering'))
        self.assertEqual(summary['unlocated'], 0)
        self.assertEqual(mem['10.98.1.9']['last_seen'], NOW)

    def test_access_point_added_by_its_dns_name(self):
        rows = [dict(device_id=9, hostname='ap-hall.example', sysName='', display='', status=1, status_reason='')]
        place = dict(device_id=1, switch='sw', port_id=5, port='5', name='', others=1)
        items, _, _ = topology.access_points(
            rows,
            down_since={},
            outages={},
            addresses={9: '10.98.1.9'},
            ip_to_mac={'10.98.1.9': '00163f000001'},
            lldp_places={'00163f000001': place},
            seen_places={},
            memory={},
            port_poe={},
            dns_name=lambda ip: '',
            manual={},
            now=NOW,
        )
        self.assertEqual((items[0]['name'], items[0]['ip']), ('ap-hall.example', '10.98.1.9'))
        self.assertEqual(items[0]['location']['port'], '5')

    def test_access_points_of_ports_and_switches(self):
        def neighbour(name, port, device_id=None, access_point=True):
            return dict(name=name, port=port, device_id=device_id, access_point=access_point)

        def port(port_id, *neighbours):
            return dict(port_id=port_id, neighbours=list(neighbours))

        def item(device_id, port_id, reachable):
            where = dict(switch=dict(device_id=1), port_id=port_id) if port_id else None
            mac = f'00:16:3f:00:00:{device_id:02d}'
            return dict(
                device_id=device_id,
                name=f'ap-{device_id}',
                ip='10.98.1.9',
                mac=mac,
                reachable=reachable,
                location=where,
            )

        switches = [
            dict(
                summary=dict(device_id=1),
                ports=[
                    port(1, neighbour('10.98.1.9', 'eth0', device_id=8)),  # monitored, seen in LLDP
                    port(2),  # monitored, located by its MAC address
                    port(3, neighbour('ap-not-monitored', '00:16:3f:00:00:99')),
                    port(4, neighbour('core', 'Gi1/0/1', device_id=2, access_point=False)),
                    port(5, neighbour('?', '00:16:3f:00:00:98')),
                ],
            ),
            dict(summary=dict(device_id=2), ports=[port(9)]),
        ]
        topology.attach_access_points(switches, [item(8, 1, True), item(9, 2, False), item(10, None, False)])
        found = [[(a['name'], a['reachable']) for a in p['access_points']] for p in switches[0]['ports']]
        self.assertEqual(
            found,
            [[('ap-8', True)], [('ap-9', False)], [('ap-not-monitored', None)], [], [('00:16:3f:00:00:98', None)]],
        )
        self.assertEqual(switches[0]['summary']['access_points'], dict(total=4, offline=1))
        self.assertIsNone(switches[1]['summary']['access_points'])

    def test_access_point_announced_by_its_model(self):
        for text in (
            'ArubaOS (MODEL: 515), Version 8.10.0.4 SSR',
            'cisco AIR-AP2802I-E-K9',
            'cisco C9120AXI-E',
            'AP410C, HiveOS 10.6r1a',
        ):
            self.assertEqual(announced_type(text), 'access_point', text)
        for text in ('ArubaOS (MODEL: Aruba7010), Version 8.10', 'cisco WS-C2960X-48FPD-L', 'ExtremeXOS (X450G2-48p)'):
            self.assertEqual(announced_type(text), '', text)

    def test_names_of_devices(self):
        def named(mac='00163c000001', ips=('10.98.1.4',), dns=None, lldp=None, manual=None):
            rows = [dict(mac_address=mac, ipv4=list(ips), last_seen=NOW)]
            ctx = Context(manual=manual or {})
            found = endpoints.port_endpoints(
                rows,
                ouis={'00163c': 'HP Inc.'},
                arp_ip=lambda m: '',
                dns_name=lambda ip: (dns or {}).get(ip, ''),
                ctx=ctx,
                lldp_names=lldp,
            )[0]
            return found['name'], found['name_source'], endpoints.device_label(found)

        mac = '00163c000001'
        both = dict(dns={'10.98.1.4': 'pc-dns'}, lldp={mac: 'pc-lldp'})
        self.assertEqual(named(**both), ('pc-dns', 'dns', 'pc-dns'))  # reverse DNS first
        self.assertEqual(named(lldp={mac: 'pc-lldp'}), ('pc-lldp', 'lldp', 'pc-lldp'))
        self.assertEqual(named(**both, manual={mac: dict(name='Desk 4')})[:2], ('Desk 4', 'manual'))
        self.assertEqual(named(), ('', 'none', '00:16:3c:00:00:01 (HP Inc.)'))  # never an invented name
        # several addresses: the one that has a name
        self.assertEqual(named(ips=('10.98.1.4', '10.98.1.5'), dns={'10.98.1.5': 'pc-5'})[0], 'pc-5')


class Sources(unittest.TestCase):
    def test_snmp_parsing(self):
        poe = '| .1.3.6.1.2.1.105.1.1.1.6.1.3 | deliveringPower(3) |\n| 1.3.6.1.2.1.105.1.1.1.6.1.4 | 2 |\n'
        self.assertEqual(snmp.parse_poe(poe), {'3': 'delivering', '4': 'searching'})
        mau = (
            '| .1.3.6.1.2.1.26.2.1.1.3.21.1 | .1.3.6.1.2.1.26.4.30 |\n'
            '| .1.3.6.1.2.1.26.2.1.1.3.24.1 | dot3MauType1000BaseSXFD |\n'
        )
        self.assertEqual(snmp.parse_mau(mau), {'21': 'copper', '24': 'fiber'})

    def test_memory_damaged_file(self):
        with tempfile.TemporaryDirectory() as d:
            log = AnomalyLog()
            m = memory.Memory(d, log)
            self.assertEqual(m.load(memory.ARP), {})
            with open(os.path.join(d, memory.ARP), 'w') as f:
                f.write('{not json')
            self.assertEqual(m.load(memory.ARP), {})
            self.assertEqual(next(iter(log)).code, 'memory.unreadable')
            m.save(memory.ACTIVITY, {'1': [1, 2, 3], '2': 'bad'})
            self.assertEqual(m.load(memory.ACTIVITY), {'1': [1, 2, 3]})
            with open(m.path(memory.ACTIVITY)) as f:
                self.assertEqual(json.load(f)['2'], 'bad')  # saved as given; cleaned when read


class Run(unittest.TestCase):
    def test_one_unexpected_device_never_costs_the_others(self):
        from librepulse.collector import _one_by_one
        from librepulse.librenms import DatabaseUnavailable

        log = AnomalyLog()
        with contextlib.redirect_stderr(io.StringIO()):
            read = _one_by_one([dict(device_id=1, n=0), dict(device_id=2, n=4)], lambda d: 8 / d['n'], log)
        self.assertEqual((read, [(a.code, a.device_id) for a in log]), ([2.0], [('device.unreadable', 1)]))

        def lost(_):
            raise DatabaseUnavailable('gone')

        with self.assertRaises(DatabaseUnavailable):
            _one_by_one([dict(device_id=1)], lost, log)

    def test_old_mac_tables_are_said(self):
        from types import SimpleNamespace

        from librepulse.anomalies import AnomalyLog
        from librepulse.collector import _reading_ages

        now, day = 1796126400, 86400
        for read_at, said in (({1: now - 8 * day, 2: now - 9 * day}, 1), ({1: now - 8 * day, 2: now - 60}, 0), ({}, 0)):
            log = AnomalyLog()
            _reading_ages(
                SimpleNamespace(fdb_last_update=lambda r=read_at: r), [dict(device_id=1), dict(device_id=2)], now, log
            )
            self.assertEqual([a.code for a in log], ['librenms.mac_tables_old'] * said)

    def test_no_database_settings(self):
        import fcntl

        from librepulse.collector import Options, run

        with tempfile.TemporaryDirectory() as d:
            opt = Options(
                data_dir=os.path.join(d, 'data'),
                state_dir=os.path.join(d, 'state'),
                librenms_dir=os.path.join(d, 'nowhere'),
                clock=lambda: NOW,
            )
            self.assertEqual(run(opt), 3)
            with open(os.path.join(d, 'data', 'anomalies.json')) as f:
                self.assertEqual(json.load(f)['items'][0]['code'], 'librenms.config')
            with open(os.path.join(d, 'data', 'meta.json')) as f:
                meta = json.load(f)
            self.assertEqual((meta['librenms']['schema_status'], meta['anomalies']['fatal']), ('blocking', 1))
            with open(os.path.join(d, 'state', 'collect.lock'), 'a') as lock:  # another run holds the lock
                fcntl.flock(lock, fcntl.LOCK_EX)
                self.assertEqual(run(opt), 4)


class DeskMap(unittest.TestCase):
    """The LibreNMS "desk switches" map: layout from switches.json, and what is written (fake database)."""

    DOC = dict(
        generated_at=NOW,
        entities=[dict(id='B', name='Bravo'), dict(id='A', name='Alpha')],
        switches=[
            dict(
                name='sw-a',
                device_id=1,
                entity='A',
                location='Hangzhou, China',
                findings=[
                    dict(kind='desk_switch', port='9', port_id=19, mac_count=3, level='possible', hint='2 vendors'),
                    dict(kind='unused', port='3', port_id=13),
                ],
            ),
            dict(
                name='sw-b',
                device_id=2,
                entity='B',
                location='Room 1',
                findings=[
                    dict(kind='desk_switch', port='GE1/0/4', port_id=24, mac_count=6, level='likely', hint='4 vendors'),
                    dict(
                        kind='desk_switch',
                        port='GE1/0/2',
                        port_id=22,
                        mac_count=3,
                        level='very_likely',
                        hint='2 phones',
                    ),
                ],
            ),
        ],
    )

    class FakeDb:
        def __init__(self, maps):
            self.maps, self.calls, self.next_id, self.in_transaction = maps, [], 100, False

        def transaction(self):
            import contextlib

            @contextlib.contextmanager
            def block():
                self.in_transaction = True
                yield self
                self.in_transaction = False

            return block()

        def rows(self, sql, params=()):
            return [m for m in self.maps if m['name'] in params]

        def execute(self, sql, params=()):
            assert self.in_transaction
            words = [w for w in sql.split() if w not in ('FROM', 'INTO')]
            self.calls.append((words[0], words[1], params))
            self.next_id += 1
            return self.next_id

    def test_layout(self):
        from librepulse.outputs import librenms_map as M

        plan = M.layout(self.DOC, 'fr')
        labels = [b.label for b in plan.boxes if b.key.startswith(('site-', 'switch-', 'port-'))]
        self.assertEqual(
            labels,
            [
                'Bravo · 2 ports',
                'sw-b (Room 1)',
                'GE1/0/2 · 3 MAC · 2 téléphones',
                'GE1/0/4 · 6 MAC · 4 constructeurs',
                'Alpha · 1 port',
                'sw-a',
                'port 9 · 3 MAC · 2 constructeurs',
            ],
        )
        self.assertEqual([(e.port_id, e.x) for e in plan.links], [(22, 255), (24, 255), (19, 655)])
        self.assertEqual(plan.ports, 3)
        switch = next(b for b in plan.boxes if b.key == 'switch-0-0')
        self.assertEqual((switch.device_id, switch.y), (2, 267))
        en = M.layout(self.DOC, 'en')
        self.assertEqual(en.name, 'Desk switches - by site')
        self.assertIn('GE1/0/2 · 3 MAC · 2 phones', [b.label for b in en.boxes])

    def test_layout_follows_the_verdicts(self):
        from librepulse.outputs import librenms_map as M

        verdicts = {
            (2, 22): dict(verdict='rejected', port='GE1/0/2'),
            (2, 24): dict(verdict='confirmed', port='GE1/0/4'),
            (2, 25): dict(verdict='confirmed', port='GE1/0/5'),  # nothing betrays it any more
            (2, 26): dict(verdict='rejected', port='GE1/0/6'),
            (99, 1): dict(verdict='confirmed', port='1'),  # switch gone
        }
        plan = M.layout(self.DOC, 'fr', verdicts)
        ports = {b.key: (b.label, b.background) for b in plan.boxes if b.key.startswith('port-')}
        self.assertEqual(sorted(ports), ['port-19', 'port-24', 'port-25'])
        confirmed = M.COLOURS['confirmed'][0]
        self.assertEqual(ports['port-24'], ('GE1/0/4 · 6 MAC · 4 constructeurs', confirmed))
        self.assertEqual(ports['port-25'], ('GE1/0/5', confirmed))
        # « Confirmé » is in the legend only when a port is
        self.assertIn('legend-confirmed', [b.key for b in plan.boxes])
        self.assertNotIn('legend-confirmed', [b.key for b in M.layout(self.DOC, 'fr').boxes])

    def test_verdicts_read_from_the_common_settings(self):
        from librepulse.sources import inputs

        good = {
            '2|22': {'verdict': 'rejected', 'port': 'GE1/0/2', 'description': 'x'},
            '2|24': {'verdict': 'confirmed'},
        }
        bad = {'2|23': {'verdict': 'maybe'}, 'a|b': {'verdict': 'confirmed'}, '2|25': 'confirmed'}
        with tempfile.TemporaryDirectory() as folder:
            path = os.path.join(folder, 'settings.json')
            self.assertEqual(inputs.desk_verdicts(path, AnomalyLog()), {})
            for values, expected in (({'desk_verdicts': {**good, **bad}}, 2), ({'desk_verdicts': []}, 0), ([], 0)):
                with open(path, 'w', encoding='utf-8') as f:
                    json.dump({'values': values}, f)
                self.assertEqual(len(inputs.desk_verdicts(path, AnomalyLog())), expected)
            with open(path, 'w', encoding='utf-8') as f:
                json.dump({'values': {'desk_verdicts': good}}, f)
            self.assertEqual(
                inputs.desk_verdicts(path, AnomalyLog()),
                {(2, 22): dict(verdict='rejected', port='GE1/0/2'), (2, 24): dict(verdict='confirmed', port='')},
            )

    def test_publish_reuses_the_map(self):
        from librepulse.outputs import librenms_map as M

        db = self.FakeDb([dict(custom_map_id=7, name='Desk switches - by site')])
        done = M.publish(db, M.layout(self.DOC, 'fr'))
        self.assertEqual(done['map_id'], 7)
        verbs = [(v, t) for v, t, _ in db.calls]
        self.assertNotIn(('INSERT', 'custom_maps'), verbs)
        self.assertEqual(
            verbs[:3], [('UPDATE', 'custom_maps'), ('DELETE', 'custom_map_edges'), ('DELETE', 'custom_map_nodes')]
        )
        self.assertEqual(db.calls[0][2], ('Switchs de bureau - par site', 'Switchs de bureau', 7))
        self.assertEqual(verbs.count(('INSERT', 'custom_map_edges')), 3)
        self.assertTrue(all(p[0] == 7 for v, t, p in db.calls if v == 'INSERT'))

    def test_publish_creates_the_map(self):
        from librepulse.outputs import librenms_map as M

        db = self.FakeDb([])
        done = M.publish(db, M.layout(self.DOC, 'en'))
        self.assertEqual(db.calls[0][:2], ('INSERT', 'custom_maps'))
        self.assertEqual(done['map_id'], 101)

    def test_read_only_session_refuses_changes(self):
        from librepulse.librenms import Database
        from librepulse.librenms.errors import QueryError

        db = Database(settings=None)
        with self.assertRaises(QueryError):
            db.execute('DELETE FROM custom_maps')


if __name__ == '__main__':
    unittest.main()
