"""test_cabling.py - links between switches crossed from LLDP/CDP, spanning tree, MAC tables and ARP: a link LLDP misses
is drawn only when the spanning tree and the MAC tables agree, and every disagreement is said, never drawn.

    python3 -m unittest tests/engine/test_cabling.py

micasama - GPL-3.0-or-later
"""

import os
import sys
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.dont_write_bytecode = True
sys.path.insert(0, ROOT)

from librepulse.analysis import cabling as C  # noqa: E402
from librepulse.analysis import topology as T  # noqa: E402
from librepulse.librenms.queries import LibreNMS  # noqa: E402

CORE, LEAF, OTHER = 1, 2, 3
BRIDGE = {CORE: '00163e000100', LEAF: '00163e000200', OTHER: '00163e000300'}
CORE_PORT, LEAF_PORT, OTHER_PORT = 101, 201, 301


def stp(dev, port_id, designated, state='forwarding', vlan=None):
    return dict(device_id=dev, port_id=port_id, designatedBridge=designated, state=state, vlan=vlan)


def tree(dev, first_port, uplink_to=None, state='forwarding'):
    """A switch designated on its 3 access ports, and its root port `first_port` if it hangs from another switch."""
    rows = [stp(dev, first_port + i, BRIDGE[dev]) for i in (1, 2, 3)]
    return rows + ([stp(dev, first_port, BRIDGE[uplink_to], state)] if uplink_to else [])


def evidence(**changes):
    """LEAF hangs from CORE, neither speaks LLDP; each sees the other in its MAC table."""
    base = dict(
        stp_ports=tree(CORE, 110) + tree(LEAF, LEAF_PORT, CORE),
        bridge_macs={},
        port_macs={},
        arp_macs={},
        seen={(CORE, BRIDGE[LEAF]): CORE_PORT, (LEAF, BRIDGE[CORE]): LEAF_PORT},
        neighbours={},
        aggregate_of={},
    )
    return C.Evidence(**{**base, **changes})


class CrossCheck(unittest.TestCase):
    def reasons(self, **changes):
        r = C.cross_check(evidence(**changes))
        self.assertEqual(r.links, [])
        return [d.reason for d in r.doubts]

    def test_spanning_tree_and_mac_tables_agree(self):
        r = C.cross_check(evidence())
        self.assertEqual(r.links, [C.Link(LEAF, LEAF_PORT, CORE, CORE_PORT, ('stp', 'mac'))])
        self.assertEqual(r.doubts, [])

    def test_one_side_is_enough_when_nothing_contradicts(self):
        r = C.cross_check(evidence(seen={(LEAF, BRIDGE[CORE]): LEAF_PORT}))
        self.assertEqual(r.links, [C.Link(LEAF, LEAF_PORT, CORE, None, ('stp', 'mac'))])

    def test_never_a_single_source(self):
        self.assertEqual(self.reasons(seen={}), [C.STP_ONLY])
        r = C.cross_check(evidence(stp_ports=[]))  # MAC tables alone: not even a doubt
        self.assertEqual((r.links, r.doubts), ([], []))
        arp = {LEAF: {'00163f000001'}}
        r = C.cross_check(evidence(stp_ports=[], arp_macs=arp, seen={(CORE, '00163f000001'): CORE_PORT}))
        self.assertEqual((r.links, r.doubts), ([], []))

    def test_disagreements_are_doubts(self):
        self.assertEqual(self.reasons(seen={(LEAF, BRIDGE[CORE]): 999}), [C.MAC_ELSEWHERE])
        two = {(CORE, BRIDGE[LEAF]): CORE_PORT, (CORE, '00163f0000aa'): 102}
        self.assertEqual(self.reasons(seen=two, port_macs={LEAF: {'00163f0000aa'}}), [C.SEVERAL_PORTS])
        blocked = tree(CORE, 110) + tree(LEAF, LEAF_PORT, CORE, 'blocking')
        self.assertEqual(self.reasons(stp_ports=blocked), [C.BLOCKED])
        self.assertEqual(self.reasons(neighbours={(CORE, CORE_PORT): {OTHER}}), [C.OTHER_NEIGHBOUR])
        self.assertEqual(self.reasons(neighbours={(LEAF, LEAF_PORT): {OTHER}}), [C.OTHER_NEIGHBOUR])

    def test_two_switches_behind_the_same_port(self):
        r = C.cross_check(
            evidence(
                stp_ports=tree(CORE, 110) + tree(LEAF, LEAF_PORT, CORE) + tree(OTHER, OTHER_PORT, CORE),
                seen={(CORE, BRIDGE[LEAF]): CORE_PORT, (CORE, BRIDGE[OTHER]): CORE_PORT},
            )
        )
        self.assertEqual((r.links, {d.reason for d in r.doubts}), ([], {C.SHARED_PORT}))

    def test_arp_confirms(self):
        arp = {LEAF: {'00163f000001'}}
        r = C.cross_check(evidence(arp_macs=arp, seen={(CORE, '00163f000001'): CORE_PORT}))
        self.assertEqual(r.links, [C.Link(LEAF, LEAF_PORT, CORE, CORE_PORT, ('stp', 'mac', 'arp'))])

    def test_reported_links_are_confirmed_not_repeated(self):
        r = C.cross_check(evidence(neighbours={(LEAF, LEAF_PORT): {CORE}, (CORE, CORE_PORT): {LEAF}}))
        self.assertEqual((r.links, r.doubts), ([], []))
        self.assertEqual(r.confirmed, {frozenset((CORE, LEAF)): ('stp', 'mac')})

    def test_aggregates(self):
        """LLDP is read on the members, the MAC table and the spanning tree on the aggregate: same link."""
        members = {LEAF_PORT + 50: LEAF_PORT}
        r = C.cross_check(evidence(aggregate_of=members, neighbours={(LEAF, LEAF_PORT + 50): {CORE}}))
        self.assertEqual(r.confirmed, {frozenset((CORE, LEAF)): ('stp', 'mac')})
        r = C.cross_check(evidence(aggregate_of=members, neighbours={(LEAF, LEAF_PORT + 50): {OTHER}}))
        self.assertEqual([d.reason for d in r.doubts], [C.OTHER_NEIGHBOUR])

    def test_bridge_of_each_switch(self):
        self.assertEqual(C.bridge_address('80:00:00:16:3e:00:01:00'), '00163e000100')
        self.assertEqual(C.bridge_address('0000000000000000'), '')
        # two ports only, both leading to the root: an address of the switch or the bridge LibreNMS recorded decides,
        # never the majority
        rows = [stp(LEAF, 1, BRIDGE[CORE]), stp(LEAF, 2, BRIDGE[CORE])]
        ev = evidence(stp_ports=rows, bridge_macs={LEAF: {BRIDGE[LEAF]}})
        self.assertEqual(C.own_bridges(ev), {LEAF: {BRIDGE[LEAF]}})
        rows.append(stp(LEAF, 3, BRIDGE[LEAF]))
        ev = evidence(stp_ports=rows, port_macs={LEAF: {BRIDGE[LEAF]}})
        self.assertEqual(C.own_bridges(ev), {LEAF: {BRIDGE[LEAF]}})
        self.assertEqual(C.own_bridges(evidence(stp_ports=rows[1:])), {LEAF: set()})  # one each: undecided
        # one instance per VLAN, each with its own address
        per_vlan = [stp(CORE, p, f'00163e00010{v}', vlan=v) for v in (1, 2) for p in (111, 112, 113)]
        self.assertEqual(C.own_bridges(evidence(stp_ports=per_vlan)), {CORE: {'00163e000101', '00163e000102'}})

    def test_a_shared_address_identifies_nobody(self):
        """Address of a virtual router, carried by several switches: it proves nothing."""
        shared = '00005e000101'
        r = C.cross_check(evidence(port_macs={CORE: {shared}, OTHER: {shared}}, seen={(LEAF, shared): LEAF_PORT}))
        self.assertEqual([d.reason for d in r.doubts], [C.STP_ONLY])


class Map(unittest.TestCase):
    def switch(self, dev, name, port_id, neighbours=()):
        port = dict(
            port_id=port_id, name=f'GigabitEthernet1/0/{dev}', short_name=f'GE1/0/{dev}', speed_bps=1e9,
            oper_status='up', utilisation_percent=0, errors_in_per_second=0, errors_out_per_second=0, outages_24h=0,
            neighbours=list(neighbours),
        )  # fmt: skip
        summary = dict(
            device_id=dev,
            name=name,
            entity='HQ',
            model='',
            reachable=True,
            health=dict(state='ok'),
            lost_neighbours=0,
            access_points=None,
        )
        return dict(summary=summary, ports=[port], aggregates=[])

    def test_deduced_links_on_the_map_and_the_faceplates(self):
        row = dict(ifSpeed=1e9, ifOperStatus='up')
        wiring = T.Wiring(
            C.cross_check(evidence()),
            {
                LEAF_PORT: dict(row, ifName='Bridge-Aggregation1'),
                CORE_PORT: dict(row, ifName='GigabitEthernet1/0/1'),
            },
            {CORE: 'core', LEAF: 'leaf'},
            {250: LEAF_PORT, 251: LEAF_PORT},
        )
        found = wiring.neighbours()
        self.assertEqual(sorted(found), [CORE_PORT, 250, 251])  # the aggregate gives its neighbour to its members
        self.assertEqual((found[250][0]['name'], found[250][0]['protocol']), ('core', 'STP'))
        switches = [
            self.switch(CORE, 'core', CORE_PORT, found[CORE_PORT]),
            self.switch(LEAF, 'leaf', 250, found[250]),
        ]
        body = T.link_map(switches, wiring)
        self.assertEqual(len(body['links']), 1)  # once, though both faceplates show it
        link = body['links'][0]
        self.assertEqual((link['deduced'], link['sources']), (True, ['stp', 'mac']))
        self.assertEqual((link['a']['port'], link['b']['port']), ('Bridge-Aggregation1', 'GE1/0/1'))

    def test_reported_link_says_what_confirms_it(self):
        lldp = dict(
            name='core',
            port='GigabitEthernet1/0/1',
            protocol='LLDP',
            device_id=CORE,
            platform='',
            network=True,
            access_point=False,
        )
        wiring = T.Wiring(C.cross_check(evidence(neighbours={(LEAF, LEAF_PORT): {CORE}})))
        body = T.link_map([self.switch(CORE, 'core', CORE_PORT), self.switch(LEAF, 'leaf', LEAF_PORT, [lldp])], wiring)
        self.assertEqual([(x['deduced'], x['sources']) for x in body['links']], [(False, ['lldp', 'stp', 'mac'])])


class Aggregates(unittest.TestCase):
    def test_members_of_an_aggregate_whatever_the_side(self):
        # LibreNMS keeps the upper layer (the aggregate) in low_port_id; it was read the other way round
        lag, port, vlan = 'ieee8023adLag', 'ethernetCsmacd', 'l3ipvlan'
        rows = [
            dict(a=50, a_type=lag, a_name='Bridge-Aggregation1', b=1, b_type=port, b_name='1'),
            dict(a=50, a_type=lag, a_name='Bridge-Aggregation1', b=2, b_type=port, b_name='2'),
            dict(a=3, a_type=port, a_name='3', b=51, b_type=lag, b_name='Trk1'),
            dict(a=52, a_type='propVirtual', a_name='Po1', b=4, b_type=port, b_name='Gi0/4'),  # Cisco IOS
            dict(a=53, a_type='propVirtual', a_name='Vlan1', b=5, b_type=port, b_name='Gi0/5'),
            dict(
                a=90, a_type=vlan, a_name='Vlan-interface1', b=50, b_type=lag, b_name='Bridge-Aggregation1'
            ),  # a VLAN interface carried by the aggregate: not a member
        ]

        class Fake:
            def rows(self, *_):
                return rows

            def feature_on(self, *_):
                return True

            has = feature_on

        self.assertEqual(LibreNMS(Fake(), Fake()).aggregate_members(), {1: 50, 2: 50, 3: 51, 4: 52})


if __name__ == '__main__':
    unittest.main()
