"""Aggregates of a switch: members given by LibreNMS, or deduced only when nothing else fits.

micasama - GPL-3.0-or-later
"""

import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))

from librepulse.analysis.aggregates import aggregates_of, summary

GIGABIT = 1_000_000_000


def port(pid, name, alias='', speed=GIGABIT, state='up', kind='ethernetCsmacd', **more):
    row = dict(port_id=pid, ifName=name, ifDescr=name, ifAlias=alias, ifType=kind, ifSpeed=speed, ifOperStatus=state)
    return {**row, 'ifAdminStatus': 'up', **more}


def lag(pid, name, alias='', speed=2 * GIGABIT, state='up', **more):
    return port(pid, name, alias, speed, state, 'ieee8023adLag', **more)


def trunk(*vlans):
    return [(v, False) for v in vlans]


def read(rows, member_of=None, vlans=None, stp=None, os='', bundles=()):
    drawn = [r['port_id'] for r in rows if r['ifType'] == 'ethernetCsmacd']
    return aggregates_of(rows, drawn, member_of or {}, vlans or {}, stp or {}, os, bundles)


class FromLibreNMS(unittest.TestCase):
    def test_members_in_the_order_of_the_ports(self):
        rows = [port(1, 'GE1/0/1'), port(2, 'GE1/0/2', state='down'), lag(50, 'Bridge-Aggregation12', 'to core')]
        (found,) = read(rows, {2: 50, 1: 50}, stp={50: 'forwarding', 1: 'blocking'})
        self.assertEqual((found['source'], found['ports']), ('librenms', [1, 2]))
        self.assertEqual((found['description'], found['stp_state']), ('to core', 'forwarding'))
        self.assertEqual(summary(found, {1})['ports_up'], 1)

    def test_an_aggregate_without_port_is_empty_not_unknown(self):
        rows = [port(1, 'GE1/0/1', 'x'), port(2, 'GE1/0/2', 'x'), lag(50, 'Trk1'), lag(51, 'Trk2', 'x')]
        found = read(rows, {1: 50})
        self.assertEqual([(a['source'], a['ports']) for a in found], [('librenms', [1]), ('librenms', [])])

    def test_comware_only_reports_the_active_ports(self):
        rows = [
            port(1, 'XGE1/0/1', 'to core'),
            port(2, 'XGE2/0/1', 'to core', state='down'),
            port(3, 'XGE2/0/2', 'to core', state='down'),  # other VLANs: something else
            port(4, 'XGE2/0/3', 'to lab', state='down'),
            lag(50, 'Bridge-Aggregation1', 'to core', GIGABIT),
            lag(51, 'Bridge-Aggregation2', 'to lab', 0, 'down'),
        ]
        vlans = {50: trunk(10, 20), 1: trunk(10, 20), 3: trunk(30)}
        first, second = read(rows, {1: 50}, vlans, os='comware')
        self.assertEqual((first['source'], first['ports'], first['inactive_ports']), ('librenms', [1], [2]))
        self.assertEqual((second['source'], second['ports'], second['inactive_ports']), ('unknown', [], [4]))
        self.assertEqual((summary(first, {1})['ports'], summary(first, {1})['ports_up']), (2, 1))
        # elsewhere every member is reported: a port with the same description is not one
        self.assertEqual(read(rows, {1: 50}, vlans, os='procurve')[0]['inactive_ports'], [])

    def test_port_channel_of_cisco_ios(self):
        rows = [port(1, 'Gi0/1'), port(50, 'Po1', kind='propVirtual'), port(51, 'Vlan1', kind='propVirtual')]
        self.assertEqual([(a['name'], a['ports']) for a in read(rows, {1: 50})], [('Po1', [1])])


class Deduced(unittest.TestCase):
    def test_same_description_and_speeds_that_add_up(self):
        rows = [port(1, 'GE1/0/1', 'To Core'), port(2, 'GE1/0/2', 'to-core'), port(3, 'GE1/0/3', 'PC')]
        (found,) = read([*rows, lag(50, 'Bridge-Aggregation1', 'to core')])
        self.assertEqual((found['source'], found['ports']), ('deduced', [1, 2]))

    def test_a_cable_that_is_down_is_only_probable(self):
        rows = [port(1, 'GE1/0/1', 'core'), port(2, 'GE1/0/2', 'core', state='down')]
        (found,) = read([*rows, lag(50, 'Bridge-Aggregation1', 'core', GIGABIT)])
        self.assertEqual((found['ports'], found['inactive_ports']), ([1], [2]))

    def test_speeds_that_do_not_add_up_prove_nothing(self):
        rows = [port(1, 'GE1/0/1', 'core'), port(2, 'GE1/0/2', 'core'), port(3, 'GE1/0/3', 'core')]
        (found,) = read([*rows, lag(50, 'Bridge-Aggregation1', 'core')])
        self.assertEqual((found['source'], found['ports']), ('unknown', []))

    def test_vlans_of_a_trunk(self):
        rows = [port(1, 'GE1/0/1'), port(2, 'GE1/0/2'), port(3, 'GE1/0/3'), lag(50, 'Bridge-Aggregation1')]
        vlans = {1: trunk(10, 20), 2: trunk(10, 20), 3: trunk(10), 50: trunk(10, 20)}
        self.assertEqual(read(rows, vlans=vlans)[0]['ports'], [1, 2])

    def test_one_vlan_is_not_enough(self):  # two PCs of the same room are not an aggregate
        rows = [port(1, 'GE1/0/1'), port(2, 'GE1/0/2'), lag(50, 'Bridge-Aggregation1')]
        self.assertEqual(read(rows, vlans={p: trunk(10) for p in (1, 2, 50)})[0]['source'], 'unknown')

    def test_two_aggregates_that_look_the_same(self):
        rows = [port(n, f'GE1/0/{n}', 'core') for n in (1, 2)]
        found = read([*rows, lag(50, 'Bridge-Aggregation1', 'core'), lag(51, 'Bridge-Aggregation2', 'core')])
        self.assertEqual([a['source'] for a in found], ['unknown', 'unknown'])

    def test_cables_to_the_same_switch_that_carry_the_traffic_of_the_aggregate(self):
        def rate(way_in, way_out):
            return dict(ifInOctets_rate=way_in, ifOutOctets_rate=way_out)

        rows = [
            port(1, '45', **rate(60_000, 5_000)),
            port(2, '46', **rate(41_000, 4_900)),
            port(3, '47', **rate(100_000, 10_000)),
            port(4, '48', **rate(0, 0)),
        ]
        whole = lag(50, 'Trk1', **rate(100_000, 10_000))

        def ports(aggregate, *bundles):
            return read([*rows, aggregate], bundles=bundles)[0]['ports']

        self.assertEqual(ports(whole, [1, 2]), [1, 2])
        self.assertEqual(ports(whole, [1, 2, 3]), [])  # one of the cables is something else
        self.assertEqual(ports(whole, [3]), [])  # one cable is no aggregate, and no proof
        self.assertEqual(ports(whole, [1, 2], [3, 4]), [])  # two answers: none
        self.assertEqual(ports(whole), [])
        self.assertEqual(ports(lag(50, 'Trk1', **rate(300, 100)), [1, 2]), [])
        self.assertEqual(ports(lag(50, 'Trk1', **rate(10_000, 100_000)), [1, 2]), [])  # the other way round
        self.assertEqual(ports(lag(50, 'Trk1', speed=GIGABIT, **rate(100_000, 10_000)), [1, 2]), [])
        rows[2]['ifSpeed'] = 10 * GIGABIT  # another link to the same switch, at another speed
        self.assertEqual(ports(whole, [1, 2, 3]), [1, 2])

    def test_an_aggregate_that_is_down_has_unknown_ports(self):
        rows = [port(1, 'GE1/0/1', 'core', state='down'), lag(50, 'Trk1', 'core', 0, 'down')]
        self.assertEqual(read(rows)[0]['source'], 'unknown')


if __name__ == '__main__':
    unittest.main()
