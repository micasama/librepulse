"""test_network_health.py - health report of the network: what is not read is never said to be fine, a computer asleep is not
a port stuck at 10 Mb/s, and nothing is reported missing when its data is there.

    python3 -m unittest tests/engine/test_network_health.py

micasama - GPL-3.0-or-later
"""

import json
import os
import re
import stat
import sys
import tempfile
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.dont_write_bytecode = True
sys.path.insert(0, ROOT)

from librepulse.analysis import network_health as H  # noqa: E402
from librepulse.anomalies import AnomalyLog  # noqa: E402
from librepulse.sources import librenms_config, memory  # noqa: E402

NOW = 1_796_126_400
ROOT_MAC, LEAF_MAC = '020000000001', '020000000002'
ALL_ON = {f'discovery_modules.{m}': True for m in H.MODULES} | {'enable_syslog': True}
NEIGHBOUR = dict(name='core-1', port='1', network=True, device_id=1, protocol='LLDP', access_point=False)


def port(port_id, **changes):
    base = dict(
        port_id=port_id, short_name=f'GE1/0/{port_id}', description='', oper_status='up', duplex='full', speed_bps=1e9
    )
    base |= dict(slow_speed_mbps=None, outages_24h=0, neighbours=[], devices=[], mac_count=1, relay=None)
    return base | changes


def switch(device_id, ports=(), **changes):
    summary = dict(
        device_id=device_id, name=f'sw-{device_id}', reachable=True, last_polled_at=NOW - 60, location='Room'
    )
    summary |= dict(ports_up=len(ports), health_issues=[], findings=[]) | changes
    return dict(summary=summary, ports=list(ports))


def loops(*found, counted=10):
    return dict(loops=list(found), ports_counted=counted)


def evidence(**changes):
    """A network where everything is read and nothing is wrong."""
    base = dict(
        topology={},
        bridges=[
            dict(device_id=1, bridgeAddress=ROOT_MAC, designatedRoot='1000' + ROOT_MAC, priority=4096),
            dict(device_id=2, bridgeAddress=LEAF_MAC, designatedRoot='1000' + ROOT_MAC, priority=32768),
        ],
        speed_changed={},
        events_since=NOW - 40 * 86400,
        settings=ALL_ON,
        has_data={m: True for m in H.MODULES},
        mac_tables={1: NOW - 3600, 2: NOW - 3600},
        syslog_at=NOW - 60,
        polling=dict(late_polls=0, stale_discoveries=0),
        down_since={},
        ping_only=[],
        vendors=True,
        printers=0,
    )
    return H.Evidence(**(base | changes))


def network(*ports, **changes):
    return [
        switch(1, [port(1, neighbours=[NEIGHBOUR]), *ports], **changes),
        switch(2, [port(20, neighbours=[NEIGHBOUR])]),
    ]


def checks(switches, ev=None, found=None, memory=None):
    body, kept = H.report(switches, found or loops(), ev or evidence(), memory or {}, NOW)
    return {c['code']: c for c in body['checks']}, body, kept


class Report(unittest.TestCase):
    def test_everything_in_order(self):
        by_code, body, _ = checks(network())
        self.assertEqual({c['state'] for c in body['checks']}, {'ok'})
        self.assertIsNone(body['topology_history'])
        with open(os.path.join(ROOT, 'contract', 'schemas', 'network-health.schema.json'), encoding='utf-8') as f:
            codes = json.load(f)['properties']['checks']['items']['properties']['code']['enum']
        self.assertEqual(sorted(by_code), sorted(codes))

    def test_not_read_is_never_in_order(self):
        ev = evidence(bridges=[], settings={}, events_since=None, mac_tables=None, syslog_at=None, polling={})
        by_code, _, _ = checks(network(port(3, slow_speed_mbps=10)), ev, loops(counted=0))
        for code in (
            'loop',
            'stp_changes',
            'stp_root',
            'stuck_slow',
            'no_mac_table',
            'no_stp',
            'late_readings',
            'no_syslog',
        ):
            self.assertEqual(by_code[code]['state'], 'unknown', code)
        for code in H.MODULES.values():
            self.assertEqual(by_code[code]['state'], 'unknown', code)
        alone, _, _ = checks([switch(1, [port(1)])])
        self.assertEqual(alone['no_neighbours']['state'], 'unknown')  # a lone switch has no neighbour

    def test_ports_asleep_are_not_stuck(self):
        slow = [port(3, slow_speed_mbps=10), port(4, slow_speed_mbps=10), port(5, slow_speed_mbps=100)]
        stuck = checks(network(*slow), evidence(speed_changed={3: NOW - 5 * 86400}))[0]['stuck_slow']
        self.assertEqual([p['port_id'] for p in stuck['places']], [4])
        self.assertEqual((stuck['group'], stuck['values']), ('improve', dict(days=30, asleep=1)))
        young = checks(network(*slow), evidence(events_since=NOW - 3 * 86400))[0]['stuck_slow']
        self.assertEqual(young['state'], 'unknown')

    def test_spanning_tree(self):
        day = {n: (200, 50) for n in range(15)}
        few = {n: (30, 0) for n in range(15)}
        by_code, body, _ = checks(network(), evidence(topology={1: day, 2: day}))
        found = by_code['stp_changes']
        self.assertEqual((found['group'], found['values']['per_day'], found['values']['switches']), ('fix', 200, 2))
        self.assertTrue(found['values']['root'] and found['values']['at_night'])
        self.assertEqual([p['switch'] for p in found['places']], ['sw-1'])  # the root: where to begin
        self.assertEqual((body['topology_history']['days'], len(body['topology_history']['seen'])), ([200] * 14, 2))
        by_code, body, _ = checks(network(), evidence(topology={2: few}))
        self.assertEqual((by_code['stp_changes']['group'], body['topology_history']['switch']), ('improve', 'sw-2'))
        self.assertFalse(by_code['stp_changes']['values']['at_night'] or by_code['stp_changes']['values']['root'])
        # over: the last two whole days decide
        calm = {n: (0 if n < 3 else 200, 0) for n in range(15)}
        self.assertEqual(checks(network(), evidence(topology={1: calm}))[0]['stp_changes']['state'], 'ok')

    def test_root_chosen_by_chance(self):
        bridges = [dict(r, priority=32769) for r in evidence().bridges]  # 32768 + VLAN 1
        by_code, _, _ = checks(network(), evidence(bridges=bridges))
        self.assertEqual((by_code['stp_root']['state'], by_code['stp_root']['values']), ('found', dict(switches=2)))
        foreign = [dict(r, designatedRoot='1000' + '0200000000ff') for r in evidence().bridges]
        self.assertEqual(checks(network(), evidence(bridges=foreign))[0]['stp_root']['state'], 'unknown')

    def test_errors_since(self):
        finding = dict(kind='errors', port_id=3, errors_per_second=14.0, connected_to='PC')
        sws = network(port(3), findings=[finding])
        first, _, kept = checks(sws)
        self.assertEqual((first['port_errors']['places'][0]['since'], kept['errors']), (NOW, {'3': [NOW, NOW]}))
        later, _, kept = checks(sws, memory=dict(errors={'3': [NOW - 6 * 86400, NOW - 300], '9': [0, NOW - 2 * 86400]}))
        self.assertEqual(later['port_errors']['places'][0]['since'], NOW - 6 * 86400)
        self.assertEqual(kept['errors'], {'3': [NOW - 6 * 86400, NOW]})

    def test_hardware_and_unreachable(self):
        issues = [
            dict(category='fan', name='Fan\n 1', state='critical', value=0.0),
            dict(category='processor', name='CPU', state='critical', value=99.0),
        ]
        sws = [*network(port(3), health_issues=issues), switch(3, [port(30, duplex='half')], reachable=False)]
        by_code, _, _ = checks(sws, evidence(down_since={3: NOW - 7200}))
        self.assertEqual(
            [p['detail'] for p in by_code['hardware']['places']], ['Fan 1']
        )  # a busy processor is not broken
        self.assertEqual([p['since'] for p in by_code['unreachable']['places']], [NOW - 7200])
        self.assertEqual(by_code['half_duplex']['state'], 'ok')  # last values of a silent switch: not reported again
        self.assertEqual(by_code['no_mac_table']['state'], 'ok')

    def test_missing_data(self):
        off = ALL_ON | {'discovery_modules.printer-supplies': False, 'discovery_modules.vlans': False}
        nothing = {m: m != 'printer-supplies' for m in H.MODULES}
        by_code, _, _ = checks(network(), evidence(settings=off, has_data=nothing, printers=14))
        self.assertEqual(by_code['module_printer_supplies']['values'], dict(printers=14))
        self.assertEqual(by_code['module_vlans']['state'], 'ok')  # off in general, on for a system: the data is there
        self.assertEqual(
            checks(network(), evidence(settings=off, has_data=nothing))[0]['module_printer_supplies']['state'], 'ok'
        )
        self.assertEqual(checks(network(), evidence(syslog_at=0))[0]['no_syslog']['state'], 'found')
        self.assertNotIn(
            'no_syslog', checks(network(), evidence(syslog_at=0, settings=ALL_ON | {'enable_syslog': False}))[0]
        )
        by_code, _, _ = checks([*network(), switch(3, [port(30)], location='')])
        for code in ('no_neighbours', 'no_mac_table', 'no_stp', 'no_location'):
            self.assertEqual([p['switch'] for p in by_code[code]['places']], ['sw-3'], code)

    def test_unfollowed_switches(self):
        unknown = dict(NEIGHBOUR, name='', port='Gi1', device_id=None)
        relay = dict(reason='seen', switches=[dict(mac='02:00:00:00:00:09', ip='', name='', vendor='Acme')])
        found = checks(network(port(3, neighbours=[unknown]), port(4, relay=relay)))[0]['unfollowed']
        self.assertEqual([p['detail'] for p in found['places']], ['Gi1', 'Acme 02:00:00:00:00:09'])

    def test_announcement_that_passes_through_a_followed_switch(self):
        old = dict(NEIGHBOUR, name='old-sw', port='Gi0/1', device_id=None)

        def places(*ports):
            return [p['port_id'] for p in checks(network(*ports))[0]['unfollowed']['places']]

        behind = [port(n, neighbours=[NEIGHBOUR, old]) for n in (3, 4, 5)]
        self.assertEqual(places(*behind), [3])  # one switch, one line
        self.assertEqual(places(*behind, port(6, neighbours=[old])), [6])  # the port where nobody else is
        other = dict(old, port='Gi0/2')  # another port of the same switch: another cable
        self.assertEqual(places(behind[0], port(7, neighbours=[NEIGHBOUR, other])), [3, 7])
        factory = [port(n, neighbours=[NEIGHBOUR, dict(old, name='HPE')]) for n in (3, 4)]
        self.assertEqual(places(*factory), [3, 4])  # maybe two switches

    def test_loop(self):
        x = dict(device_id=1, port_id=3, port='GE1/0/3', description='', since=NOW, own_cable='GE1/0/4', state='active')
        held, own = dict(x, level='held', reason='blocked'), dict(x, level='held', reason='own_cable')
        self.assertEqual(checks(network(), found=loops(held))[0]['loop']['state'], 'ok')
        self.assertEqual(checks(network(), found=loops(own, counted=0))[0]['loop']['state'], 'found')

    def test_no_switch_at_all(self):
        empty = evidence(bridges=[], mac_tables={}, topology={})
        self.assertTrue(checks([], empty)[1]['checks'])


class Sources(unittest.TestCase):
    def test_settings_of_librenms(self):
        with tempfile.TemporaryDirectory() as folder:
            self.assertEqual(librenms_config.read(folder), {})
            path = os.path.join(folder, 'lnms')
            with open(path, 'w', encoding='utf-8') as f:
                f.write(
                    '#!/bin/sh\ncase "$2" in *stp) echo true;; *vlans) echo false;; *sensors) exit 1;; *) echo null;; esac\n'
                )
            os.chmod(path, stat.S_IRWXU)
            self.assertEqual(
                librenms_config.read(folder), {'discovery_modules.stp': True, 'discovery_modules.vlans': False}
            )
        self.assertFalse([s for s in librenms_config.SETTINGS if re.search('pass|community|secret|token|auth', s)])

    def test_damaged_memory(self):
        with tempfile.TemporaryDirectory() as folder:
            mem = memory.Memory(folder, AnomalyLog())
            for wrong in (
                {'errors': 3, 'settings': []},
                {'errors': {'1': [1]}, 'settings': {'read_at': 'x', 'values': {}}},
            ):
                mem.save(memory.HEALTH, wrong)
                self.assertEqual(mem.load(memory.HEALTH), dict(errors={}, slow={}, settings={}))
            good = dict(errors={'1': [1, 2]}, slow={'4': 7}, settings=dict(read_at=5, values={'enable_syslog': True}))
            mem.save(memory.HEALTH, good)
            self.assertEqual(mem.load(memory.HEALTH), good)


if __name__ == '__main__':
    unittest.main()
