"""test_loop_path.py - the way of a loop: from the core to the port to unplug, or round a ring of switches with the cable
to unplug first; the story that is kept when a switch no longer answers.

    python3 -m unittest tests/engine/test_loop_path.py

micasama - GPL-3.0-or-later
"""

import json
import os
import sys
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.dont_write_bytecode = True
sys.path.insert(0, ROOT)
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from test_loops import NOW, POLL, port, switch, to  # noqa: E402

from librepulse.analysis import loop_path as W  # noqa: E402
from librepulse.analysis import loops as L  # noqa: E402
from librepulse.sources import memory  # noqa: E402

LONG_AGO = NOW - 30 * 86400


def link(a, port_a, b, port_b, status='up', speed=1_000_000_000):
    return dict(
        a=dict(node=f'device:{a}', port_id=port_a),
        b=dict(node=f'device:{b}', port_id=port_b),
        oper_status=status,
        speed_bps=speed,
    )


def uplink(port_id, **changes):
    leads = {102: 2, 103: 3, 104: 4, 105: 4, 201: 1, 203: 3, 301: 1, 302: 2, 401: 1, 402: 1}[port_id]
    return port(port_id, **{**dict(neighbours=to(leads, f'sw-{leads}'), status_changed_at=LONG_AGO), **changes})


class Net:
    """core (1) with three switches; 2 and 3 are also linked together, a ring once nothing blocks it."""

    def __init__(self, **changes):
        def p(i, **more):
            return uplink(i, **{**more, **changes.get(f'p{i}', {})})

        self.switches = [
            switch(1, 'core', p(102), p(103), p(104)),
            switch(2, 'east', p(201), p(203), port(207)),
            switch(3, 'west', p(301), p(302)),
            switch(4, 'far', p(401)),
        ]
        self.links = [link(1, 102, 2, 201), link(1, 103, 3, 301), link(2, 203, 3, 302), link(1, 104, 4, 401)]

    def run(self, rates, known=None, at=NOW):
        """rates: {port_id: (received, sent)}, quiet elsewhere."""
        packets = {
            p['port_id']: dict(broadcast=r[0], broadcast_out=r[1], multicast=5, discards=0, polled_at=at - 60)
            for sw in self.switches
            for p in sw['ports']
            for r in [rates.get(p['port_id'], (10, 10))]
        }
        readings = L.Readings(packets, {}, {})
        told = (known or {}).get('details') or {}
        body, known = L.detect(self.switches, readings, known or {}, 1000, at, self.links)
        known['details'] = told  # as collector.py does
        items = L.tell(body, self.switches, self.links, packets, known, at)
        return body, items, json.loads(json.dumps(known))

    def learnt(self):
        known = {}
        for i in range(24):
            known = self.run({}, known, NOW - (24 - i) * POLL)[2]
        return known


BEHIND = {207: (18_000, 300), 102: (17_900, 200), 201: (15, 17_950), 103: (20, 17_800), 301: (17_800, 20)}
BEHIND |= {104: (20, 17_800), 401: (17_700, 20)}
RING = {
    102: (9000, 9100),
    201: (9100, 9000),
    203: (9000, 9000),
    302: (9000, 9000),
    301: (9050, 9000),
    103: (9000, 9050),
}


class Way(unittest.TestCase):
    def test_from_the_core_to_the_port(self):
        net = Net()
        body, (item,), _ = net.run(BEHIND, net.learnt())
        self.assertEqual([x['port_id'] for x in body['loops']], [207])
        self.assertEqual((item['kind'], [s['switch'] for s in item['switches']]), ('port', ['core', 'east']))
        self.assertEqual([[e['port_id'] for e in x['ends']] for x in item['links']], [[102, 201]])
        self.assertEqual([s['switch'] for s in item['spread']], ['west', 'far'])
        self.assertEqual(set(W.ports_of(item, body['loops'][0])), {102, 201, 207})
        self.assertIsNone(item['cut'])

    def test_a_silent_switch_is_seen_from_the_other_end(self):
        net = Net()
        rates = {**BEHIND, **{i: (None, None) for i in (201, 203, 207)}}
        body, (item,), _ = net.run(rates, net.learnt())
        self.assertEqual((body['loops'][0]['device_id'], body['loops'][0]['port_id']), (2, None))
        self.assertEqual([(s['switch'], s['answers']) for s in item['switches']], [('core', True), ('east', False)])

    def test_ring_between_switches(self):
        net = Net(p203=dict(status_changed_at=NOW - 400), p302=dict(status_changed_at=NOW - 400))
        body, (item,), _ = net.run(RING, net.learnt())
        (loop,) = body['loops']
        self.assertEqual((loop['level'], sorted(loop['ring'])), ('probable', ['core', 'east', 'west']))
        self.assertIn(loop['port_id'], (203, 302))
        self.assertEqual((item['kind'], len(item['links']), item['cut_reason']), ('ring', 3, 'latest'))
        self.assertEqual({e['port_id'] for e in item['links'][item['cut']]['ends']}, {203, 302})
        # each link goes from its switch to the next one, the last comes back
        ids = [s['device_id'] for s in item['switches']]
        self.assertEqual(
            [tuple(e['device_id'] for e in x['ends']) for x in item['links']], list(zip(ids, ids[1:] + ids[:1]))
        )

    def test_ring_without_a_new_cable(self):
        net = Net()
        net.links[2]['speed_bps'] = 100_000_000
        _, (item,), _ = net.run(RING, net.learnt())
        self.assertEqual((item['cut_reason'], item['links'][item['cut']]['speed_bps']), ('slowest', 100_000_000))

    def test_two_cables_between_two_switches(self):
        net = Net()
        net.switches[0]['ports'].append(uplink(105))
        net.switches[3]['ports'].append(uplink(402, status_changed_at=NOW - 60))
        net.links.append(link(1, 105, 4, 402))
        rates = {i: (9000, 9000) for i in (104, 105, 401, 402)}
        body, (item,), _ = net.run(rates, net.learnt())
        self.assertEqual((item['kind'], len(item['links']), len(item['switches'])), ('ring', 2, 2))
        self.assertEqual({e['port_id'] for e in item['links'][item['cut']]['ends']}, {105, 402})
        self.assertEqual(sorted(body['loops'][0]['ring']), ['core', 'far'])

    def test_no_ring_where_the_spanning_tree_blocks_or_in_an_aggregate(self):
        net = Net()
        # a blocked port receives the storm and sends nothing back
        rates = RING | {302: (9000, 0), 203: (12, 9000)}
        self.assertEqual({x['ring'] and True for x in net.run(rates, net.learnt())[0]['loops']}, {None})
        # its state, read every 6 hours, may be older than the loop: the rates have the last word
        late = Net(p302=dict(stp_state='blocking'))
        self.assertEqual(len(late.run(RING, late.learnt())[0]['loops'][0]['ring']), 3)
        pair = Net()
        pair.switches[0]['ports'] = [uplink(i, aggregate='BAGG1') for i in (104, 105)]
        pair.switches[3]['ports'] = [uplink(i, aggregate='BAGG1') for i in (401, 402)]
        for sw in (pair.switches[0], pair.switches[3]):
            for p in sw['ports']:
                p['aggregate'] = dict(name='BAGG1')
        links = [link(1, 104, 4, 401), link(1, 105, 4, 402)]
        for x in links:
            x['a']['aggregate'] = x['b']['aggregate'] = dict(name='BAGG1')
        rates = {i: (100.0, 50.0) for i in (104, 105, 401, 402)}
        (only,) = W.network(pair.switches, links, rates, {})
        self.assertEqual((only['ends'][1]['port'], only['ends'][1]['received']), ('BAGG1', 200))

    def test_a_link_that_is_down_carries_nothing(self):
        net = Net()
        net.links[2]['oper_status'] = 'down'
        self.assertEqual([x['ring'] for x in net.run(RING, net.learnt())[0]['loops']], [None])

    def test_story_and_end(self):
        net = Net()
        _, (first,), known = net.run(BEHIND, net.learnt())
        self.assertEqual([e['kind'] for e in first['events']], ['started', 'reached'])
        _, (second,), known = net.run(BEHIND, known, NOW + POLL)
        self.assertEqual((len(second['readings']), len(second['events'])), (2, 2), 'nothing new to tell')
        body, (over,), known = net.run({}, known, NOW + 2 * POLL)
        self.assertEqual(body['loops'][0]['state'], 'ended')
        self.assertEqual(over['events'][-1]['kind'], 'ended')
        self.assertEqual([s['switch'] for s in over['switches']], ['core', 'east'], 'its way is still known')
        _, items, known = net.run({}, known, NOW + 2 * POLL + L.ENDED_SECONDS + 1)
        self.assertEqual((items, known['details']), ([], {}))

    def test_ring_that_cannot_be_read_any_more_stays(self):
        net = Net()
        _, _, known = net.run(RING, net.learnt())
        for sw in net.switches:
            sw['summary']['reachable'] = False
        _, (item,), _ = net.run({i: (None, None) for i in RING}, known, NOW + POLL)
        self.assertEqual((item['kind'], len(item['links'])), ('ring', 3))

    def test_log_of_librenms(self):
        item = dict(events=[W.event('started', NOW)])
        log = [
            dict(at=NOW - 60, kind='port_up', device_id=2, port_id=207),
            dict(at=NOW - 60, kind='port_up', device_id=2, port_id=999),
            dict(at=NOW + 60, kind='switch_down', device_id=2, port_id=None),
        ]
        W.add_log(item, log, {2: 'east'}, {207: 'GE1/0/7'})
        self.assertEqual(
            [(e['kind'], e['port']) for e in item['events']],
            [('port_up', 'GE1/0/7'), ('started', ''), ('switch_down', '')],
        )
        W.add_log(item, log, {2: 'east'}, {207: 'GE1/0/7'})
        self.assertEqual(len(item['events']), 3, 'read again, not told twice')

    def test_damaged_memory(self):
        net = Net()
        _, _, known = net.run(BEHIND, net.learnt())
        clean = memory.CLEAN[memory.LOOPS]
        self.assertEqual(clean(known)['details'], known['details'])
        self.assertEqual(clean(dict(known, details={'x': {'id': 'x'}, 'y': 3}))['details'], {})


if __name__ == '__main__':
    unittest.main()
