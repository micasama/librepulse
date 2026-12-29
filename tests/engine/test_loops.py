"""test_loops.py - loops and broadcast storms: the port to unplug is found, a link that only carries the storm is never
accused, and an ordinary network stays silent.

    python3 -m unittest tests/engine/test_loops.py

micasama - GPL-3.0-or-later
"""

import json
import os
import sys
import tempfile
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.dont_write_bytecode = True
sys.path.insert(0, ROOT)

from librepulse.analysis import loops as L  # noqa: E402
from librepulse.analysis import spanning_tree as ST  # noqa: E402
from librepulse.analysis.faceplate import drop_unplugged_own_cables  # noqa: E402
from librepulse.anomalies import AnomalyLog  # noqa: E402
from librepulse.config import EngineConfig  # noqa: E402
from librepulse.sources import memory  # noqa: E402

NOW = 1_796_126_400
POLL = 300


def port(port_id, **changes):
    return dict(
        dict(
            port_id=port_id,
            name=f'GigabitEthernet1/0/{port_id % 100}',
            short_name=f'GE1/0/{port_id % 100}',
            description='',
            member=1,
            medium='rj45',
            oper_status='up',
            speed_bps=1_000_000_000,
            stp_state='forwarding',
            neighbours=[],
            devices=[],
            aggregate=None,
            desk_switch=None,
            mac_count=1,
            access_points=[],
        ),
        **changes,
    )


def to(device_id, name, end='GE1/0/24'):
    return [dict(name=name, port=end, protocol='LLDP', device_id=device_id, platform='', network=True)]


def switch(device_id, name, *ports, reachable=True):
    return dict(summary=dict(device_id=device_id, name=name, reachable=reachable), ports=list(ports))


def network(reachable=True):
    """core (1) - access (2): port 101 is a desk socket of the core, 124 and 224 are the two ends of the link."""
    return [
        switch(1, 'core', port(101), port(124, neighbours=to(2, 'access'))),
        switch(
            2,
            'access',
            port(207, description='room 12'),
            port(208),
            port(224, neighbours=to(1, 'core')),
            reachable=reachable,
        ),
    ]


def readings(at=NOW, topology=None, transitions=None, **rates):
    packets = {int(k[1:]): dict(broadcast=v, multicast=0, discards=0, polled_at=at - 60) for k, v in rates.items()}
    return L.Readings(packets, topology or {}, transitions or {})


QUIET = dict(p101=5, p124=20, p207=40, p208=3, p224=20)


def run(switches=None, memory=None, now=NOW, **rates):
    return L.detect(switches or network(), readings(now, **{**QUIET, **rates}), memory or {}, 1000, now)


def learnt(switches=None):
    """Memory after two quiet hours."""
    known = {}
    for i in range(24):
        _, known = run(switches, known, NOW - (24 - i) * POLL)
    return known


class Loops(unittest.TestCase):
    def test_a_quiet_network_says_nothing(self):
        body, known = run(memory=learnt())
        self.assertEqual((body['loops'], body['transit'], body['ports_counted']), ([], [], 5))
        self.assertEqual(L.usual_of(known['usual']['207']), 40)

    def test_the_port_to_unplug_and_the_link_that_carries(self):
        body, _ = run(memory=learnt(), p207=18_400, p124=17_900)
        (loop,) = body['loops']
        self.assertEqual(
            (loop['port_id'], loop['level'], loop['reason'], loop['state']), (207, 'probable', 'storm', 'active')
        )
        self.assertEqual((loop['usual_broadcast_per_second'], loop['since']), (40, NOW))
        self.assertEqual([(t['port_id'], t['to']) for t in body['transit']], [(124, 'access')])

    def test_a_port_that_always_receives_a_lot_is_not_a_storm(self):
        known = {}
        for i in range(24):
            _, known = run(None, known, NOW - (24 - i) * POLL, p207=900)
        self.assertEqual(run(memory=known, p207=1500)[0]['loops'], [])

    def test_far_above_the_usual_rate_is_only_possible(self):
        body, _ = run(memory=learnt(), p208=250)
        self.assertEqual([(x['level'], x['reason']) for x in body['loops']], [('possible', 'jump')])

    def test_a_quiet_port_does_not_wait_for_the_threshold(self):
        body, known = run(memory=learnt(), p208=350, p124=370, p224=370)
        self.assertEqual([(x['port_id'], x['level'], x['reason']) for x in body['loops']], [(208, 'probable', 'storm')])
        self.assertEqual(L.usual_of(known['usual']['208']), 3, 'a storm is not learnt as usual')
        self.assertEqual(run(None, known, NOW + POLL, p208=200)[0]['loops'][0]['state'], 'active', 'it slows down')
        self.assertEqual(run(memory=learnt(), p207=700)[0]['loops'], [], 'not that far above its usual rate')
        self.assertEqual(run(p208=350)[0]['loops'], [], 'usual rate not known yet')

    def test_a_quiet_link_carries_it_too(self):
        (loop,) = run(memory=learnt(), p124=900)[0]['loops']
        self.assertEqual((loop['device_id'], loop['level'], loop['seen_on']['port_id']), (2, 'probable', 124))

    def test_counters_that_jump_together(self):
        fast = port(303, speed_bps=10_000_000_000)
        ports = [port(301), port(302), fast]
        body, _ = run([switch(3, 'edge', *ports)], p301=170e6, p302=150e6, p303=9e6)
        self.assertEqual((body['loops'], body['ports_counted']), ([], 0))
        body, _ = run([switch(3, 'edge', *ports)], p301=170e6, p302=5, p303=9e6)
        self.assertEqual([x['port_id'] for x in body['loops']], [303], 'one wrong port does not silence the switch')

    def test_a_storm_seen_only_on_a_link_is_followed_to_its_switch(self):
        body, _ = run(memory=learnt(), p124=17_900)
        (loop,) = body['loops']
        self.assertEqual((loop['device_id'], loop['port_id'], loop['level']), (2, None, 'probable'))
        self.assertEqual(loop['seen_on']['port_id'], 124)
        # on the first run, a busy link of a large network is no proof
        self.assertEqual(run(p124=1_900)[0]['loops'][0]['level'], 'possible')

    def test_the_same_loop_keeps_its_name_then_is_over_for_a_day(self):
        body, known = run(memory=learnt(), p207=18_400)
        first = body['loops'][0]
        body, known = run(None, known, NOW + POLL, p207=600)  # under the threshold, above its half: still going on
        self.assertEqual((body['loops'][0]['id'], body['loops'][0]['state']), (first['id'], 'active'))
        self.assertEqual(body['loops'][0]['peak_broadcast_per_second'], 18_400)
        body, known = run(None, known, NOW + 2 * POLL)
        self.assertEqual((body['loops'][0]['state'], body['loops'][0]['ended_at']), ('ended', NOW + 2 * POLL))
        body, known = run(None, known, NOW + 2 * POLL + L.ENDED_SECONDS + 1)
        self.assertEqual((body['loops'], known['incidents']), ([], {}))

    def test_a_switch_that_no_longer_answers_keeps_its_loop_an_hour(self):
        _, known = run(memory=learnt(), p207=18_400)
        old = readings(NOW, **{**QUIET, 'p207': 18_400})
        silent = network(reachable=False)
        body, known = L.detect(silent, old, known, 1000, NOW + 1200)
        self.assertEqual([(x['reading_lost'], x['state']) for x in body['loops']], [(True, 'active')])
        body, _ = L.detect(silent, old, known, 1000, NOW + L.LOST_SECONDS + 1200)
        self.assertEqual([x['state'] for x in body['loops']], ['ended'])

    def test_readings_that_mean_nothing(self):
        up, down = port(207), port(207, oper_status='down')
        reading = dict(broadcast=18_400, multicast=0, discards=0, polled_at=NOW - 60)
        self.assertEqual(L.received(reading, up, NOW), 18_400)
        self.assertIsNone(L.received(reading, down, NOW))
        self.assertIsNone(L.received(reading, up, NOW + 3600), 'too old')
        self.assertIsNone(L.received(dict(reading, broadcast=9e9), up, NOW), 'more than the port can carry')
        self.assertIsNone(L.received(dict(reading, broadcast=None), up, NOW), 'not counted')

    def test_blocked_port(self):
        def levels(**changes):
            return [
                (x['level'], x['port_id'])
                for x in run([switch(1, 'core', port(101, stp_state='blocking', **changes))])[0]['loops']
            ]

        self.assertEqual(levels(), [('held', 101)])
        self.assertEqual(levels(neighbours=to(2, 'access')), [], 'a spare link is blocked on purpose')
        self.assertEqual(levels(medium='sfp+'), [], 'a fibre uplink too')
        self.assertEqual(levels(aggregate='BAGG1'), [])
        self.assertEqual(levels(oper_status='down'), [])

    def test_blocked_before_it_was_plugged(self):
        def found(discovered, changed, up_at=None):
            sw = [switch(1, 'core', port(101, stp_state='blocking', status_changed_at=changed))]
            read = readings(NOW, **QUIET)
            read.discovered.update(discovered)
            read.up_at.update(up_at or {})
            return [x['level'] for x in L.detect(sw, read, {}, 1000, NOW)[0]['loops']]

        self.assertEqual(found({1: NOW - 3600}, NOW - 7200), ['held'])
        self.assertEqual(found({1: NOW - 3600}, None), ['held'])
        self.assertEqual(found({1: NOW - 7200}, NOW - 3600), [], 'the state is the one of the port when it was off')
        self.assertEqual(found({1: NOW - 7200}, None, {101: NOW - 3600}), [], 'known from the event log')
        self.assertEqual(found({1: NOW - 5 * 86400}, NOW - 9 * 86400), [], 'read too long ago')

    def test_cable_back_to_the_same_switch(self):
        looped = [switch(1, 'core', port(101, neighbours=to(1, 'core', 'GE1/0/2')), port(102))]
        body, _ = run(looped)
        self.assertEqual([(x['reason'], x['own_cable']) for x in body['loops']], [('own_cable', 'GE1/0/2')])
        looped[0]['ports'][1]['member'] = 2  # two members of a stack: its own cable
        self.assertEqual(run(looped)[0]['loops'], [])

    def test_own_cable_unplugged(self):
        """LibreNMS still knows the neighbour until its next discovery: the state of the two ports is enough."""

        def left(state_1, state_2, member=1, device=1):
            ports = [
                port(101, neighbours=to(device, 'core', 'GE1/0/2'), oper_status=state_1),
                port(102, neighbours=to(device, 'core', 'GE1/0/1'), oper_status=state_2, member=member),
            ]
            drop_unplugged_own_cables(ports, 1)
            return [len(p['neighbours']) for p in ports]

        self.assertEqual(left('up', 'up'), [1, 1])
        self.assertEqual(left('up', 'down'), [0, 0], 'both ends, even when the other port is used again')
        self.assertEqual(left('down', 'down'), [0, 0])
        self.assertEqual(left('down', 'down', member=2), [1, 1], 'a stack cable that fails is still shown')
        self.assertEqual(left('down', 'down', device=2), [1, 1], 'a lost link to another switch too')

    def test_counters(self):
        self.assertEqual(L.increase([], 50, NOW, 3600)[0], None)
        gained, points = L.increase([[NOW - 1800, 50]], 64, NOW, 3600)
        self.assertEqual(gained, 14)
        self.assertEqual(L.increase(points, 3, NOW + 300, 3600), (None, [[NOW + 300, 3]]), 'the switch restarted')

    def test_stranger_behind_the_port(self):
        owners = {'gw': dict(name='core', role='gateway'), 'sw': dict(name='access', role='switch')}
        entries = [dict(mac_address=m, last_seen=NOW) for m in ('sw', 'gw', 'pc')]
        self.assertEqual(L.stranger(NOW - 60, entries, {'gw', 'sw'}, owners), owners['gw'])
        self.assertIsNone(L.stranger(NOW + 60, entries, {'gw', 'sw'}, owners), 'seen before the storm')
        self.assertIsNone(L.stranger(NOW - 60, entries, set(), owners), 'it lives there')

    def test_memory_and_setting(self):
        _, known = run(memory=learnt(), p207=18_400)
        with tempfile.TemporaryDirectory() as folder:
            store = memory.Memory(folder, AnomalyLog())
            store.save(memory.LOOPS, known)
            self.assertEqual(store.load(memory.LOOPS)['incidents'], known['incidents'])
            store.save(memory.LOOPS, dict(known, incidents={'port:207': dict(level='probable')}, usual={'207': 'x'}))
            bad = store.load(memory.LOOPS)
            self.assertEqual((bad['incidents'], bad['usual']), ({}, {}))
        self.assertEqual(EngineConfig().broadcast_storm, L.DEFAULT_THRESHOLD)


class SpanningTree(unittest.TestCase):
    """A tree that changes all day and all night is reported, one that changes when people arrive is not."""

    def replay(self, changes, hours=26, switches=3, reachable=lambda dev, at: True, totals=None):
        """changes(second of the day) -> True at the minutes when the tree changes."""
        kept, total, found = {}, 1000, []
        start = NOW - NOW % 3600
        for at in range(start, start + hours * 3600, POLL):
            total += sum(1 for s in range(at - POLL, at, 60) if changes(s % 86400))
            sws = [switch(d, f'sw-{d}', reachable=reachable(d, at)) for d in range(1, switches + 1)]
            trees = {
                d: dict(changes=(totals or {}).get(d, lambda t, _: t)(total, at), root='0016440000aa')
                for d in range(1, switches + 1)
            }
            found, kept = ST.watch(sws, trees, {'0016440000aa': 1}, json.loads(json.dumps(kept)), at)
        return found

    def test_changes_day_and_night(self):
        (found,) = self.replay(lambda s: s % 180 == 0)
        self.assertEqual((found['root'], found['root_device_id'], found['switches']), ('sw-1', 1, 3))
        self.assertEqual((found['changes_24h'], found['every_seconds'], found['hours_moving']), (480, 180, 24))

    def test_working_hours_only(self):
        self.assertEqual(self.replay(lambda s: 7 * 3600 <= s < 19 * 3600), [])  # one a minute, but not at night
        self.assertEqual(self.replay(lambda s: s % 1200 == 0), [])  # 3 an hour: not worth a line

    def test_not_before_a_whole_night_was_read(self):
        self.assertEqual(self.replay(lambda s: s % 180 == 0, hours=19), [])

    def test_repaired(self):
        this = NOW // 3600
        hours = {this - n: 20 for n in range(1, 25)}
        self.assertIsNotNone(ST.restless(hours, NOW))
        self.assertIsNone(ST.restless(hours | {this - 1: 0, this - 2: 0}, NOW))  # quiet for two hours

    def test_one_switch_does_not_decide_for_the_tree(self):
        restarted = lambda total, at: total % 700  # noqa: E731
        (found,) = self.replay(lambda s: s % 180 == 0, totals={2: restarted})
        self.assertEqual(found['changes_24h'], 480)
        self.assertEqual(self.replay(lambda s: False, totals={2: lambda t, at: at // 60}), [])
        (found,) = self.replay(lambda s: s % 180 == 0, reachable=lambda dev, at: dev != 3)
        self.assertEqual(found['changes_24h'], 480)

    def test_memory_is_kept_by_its_validator(self):
        entry = ST.count(ST.count(None, 5, NOW), 9, NOW + POLL)
        self.assertEqual(memory.CLEAN[memory.LOOPS](dict(changes={'1': entry, '2': 'x'}))['changes'], {'1': entry})


if __name__ == '__main__':
    unittest.main()
