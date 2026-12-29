"""test_loop_watch.py - the close readings of a loop: nothing without a loop, the counters of its ports turned into rates,
the calm once the cable is unplugged, the storm that comes back.

    python3 -m unittest tests/server/test_loop_watch.py

micasama - GPL-3.0-or-later
"""

import fcntl
import json
import os
import shutil
import sys
import tempfile
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.dont_write_bytecode = True
sys.path.insert(0, ROOT)

from librepulse import config  # noqa: E402
from librepulse.anomalies import AnomalyLog  # noqa: E402
from librepulse.server import loop_watch as LW  # noqa: E402
from librepulse.sources import snmp as S  # noqa: E402

CONTRACT = os.path.join(ROOT, 'contract')
START = 1_796_126_400
LOOP = 'port:63:1796121720'
INDEX = {63: 1, 86: 24, 24: 24}


class Switches:
    """Answers as the switches would: counters that grow with the clock. storm: packets per second on the source port."""

    def __init__(self, clock):
        self.clock, self.storm, self.up, self.silent, self.asked = clock, 18_400, True, set(), []
        self.count = {}
        self.at = clock.now
        self.narrow = False

    def broadcast(self, device, indexes, wide, timeout):
        self.asked.append((device, sorted(indexes), wide))
        self.count['n'] = self.count.get('n', 0) + self.storm * (self.clock.now - self.at)
        self.at = self.clock.now
        if device in self.silent:
            return None
        n = None if self.narrow and wide else int(self.count['n'])
        return {
            i: dict(status='up' if self.up or i != 1 else 'down', received=n, sent=None if n is None else 5)
            for i in indexes
        }


class Clock:
    def __init__(self):
        self.now = START

    def sleep(self, seconds):
        self.now += seconds


class Watch(unittest.TestCase):
    def setUp(self):
        self.root = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.root)
        self.conf = config.EngineConfig()
        for key in ('DATA_DIR', 'STATE_DIR'):
            self.conf.paths[key] = os.path.join(self.root, key)
            os.makedirs(self.conf.paths[key])
        self.clock = Clock()
        self.switches = Switches(self.clock)
        self.docs = {}
        for name in ('loops', 'loop-details'):
            with open(os.path.join(CONTRACT, 'examples', name + '.json'), encoding='utf-8') as f:
                self.docs[name] = json.load(f)
        self.put()

    def path(self, name):
        return os.path.join(self.conf.paths['DATA_DIR'], name)

    def put(self):
        for name, doc in self.docs.items():
            with open(self.path(name + '.json'), 'w', encoding='utf-8') as f:
                json.dump(doc, f)

    def run_(self, seconds=None):
        code = LW.run(
            LW.Context(
                self.conf,
                now=lambda: self.clock.now,
                sleep=self.clock.sleep,
                snmp=self.switches,
                indexes=lambda ports: INDEX,
            )
        )
        self.clock.now = START + 60 * (int(self.clock.now - START) // 60 + 1)
        return code

    def item(self):
        with open(self.path(LW.FILE), encoding='utf-8') as f:
            doc = json.load(f)
        self.assertEqual(doc['document'], 'loop_live')
        return next(i for i in doc['items'] if i['id'] == LOOP)

    def test_nothing_without_a_loop(self):
        self.docs['loops']['loops'] = []
        self.put()
        self.assertEqual(self.run_(), 0)
        self.assertEqual((self.switches.asked, os.path.exists(self.path(LW.FILE))), ([], False))
        os.remove(self.path('loops.json'))
        self.assertEqual(self.run_(), 0)

    def test_turned_off(self):
        self.conf.loop_watch = False
        self.assertEqual((self.run_(), self.switches.asked), (0, []))

    def test_every_15_seconds_on_the_ports_of_the_way(self):
        self.assertEqual(self.run_(), 0)
        item = self.item()
        self.assertEqual({(d, tuple(i)) for d, i, _ in self.switches.asked}, {(2, (1, 24)), (1, (24,))})
        self.assertEqual([r['at'] - START for r in item['readings']], [15, 30, 45], 'the first reading gives no rate')
        self.assertEqual({p['received_per_second'] for r in item['readings'] for p in r['ports']}, {18_400})
        self.assertEqual((item['state'], item['every_seconds'], item['calm_since']), ('running', 15, None))
        self.run_()  # the next minute goes on from the counters kept
        self.assertEqual([r['at'] - START for r in self.item()['readings']][3:], [60, 75, 90, 105])

    def test_unplugged_then_plugged_back(self):
        self.run_()
        self.switches.up, self.switches.storm = False, 0
        self.run_()
        item = self.item()
        self.assertEqual(
            (item['state'], item['calm_since']), ('calm', START + 60), 'a port that is off proves it at once'
        )
        self.assertEqual([e['kind'] for e in item['events']], ['port_down', 'calm'])
        self.switches.up, self.switches.storm = True, 18_400
        self.run_()
        item = self.item()
        self.assertEqual((item['state'], item['calm_since']), ('running', None))
        self.assertIn('again', [e['kind'] for e in item['events']])

    def test_calm_needs_two_readings_then_stops_after_ten_minutes(self):
        self.run_()
        self.switches.storm = 0
        self.run_()
        self.assertEqual((self.item()['state'], self.item()['calm_since']), ('calm', START + 75))
        for x in self.docs['loops']['loops']:
            x.update(state='ended', ended_at=START + 200)
        self.put()
        for _ in range(12):
            self.run_()
        self.assertEqual(self.item()['state'], 'stopped')
        asked = len(self.switches.asked)
        self.run_()
        self.assertEqual(len(self.switches.asked), asked)
        self.clock.now += LW.KEEP_SECONDS + 60
        self.run_()
        with open(self.path(LW.FILE), encoding='utf-8') as f:
            self.assertEqual(json.load(f)['items'], [])

    def test_a_silent_switch_proves_nothing(self):
        self.run_()
        self.switches.silent, self.switches.storm = {2}, 0
        self.run_()
        item = self.item()
        self.assertEqual((item['state'], [e['kind'] for e in item['events']]), ('running', ['silent']))
        self.assertEqual({s['device_id']: s['answers'] for s in item['switches']}, {2: False, 1: True})
        self.switches.silent = set()
        self.run_()
        self.assertEqual([e['kind'] for e in self.item()['events']], ['silent', 'answers', 'calm'])

    def test_switch_without_64_bit_counters(self):
        self.switches.narrow = True
        self.run_()
        self.assertEqual(self.item()['readings'][0]['ports'][0]['received_per_second'], 18_400)
        wide = [a for a in self.switches.asked if a[2]]
        self.assertEqual(len(wide), 2, 'asked once per switch')

    def test_once_a_minute_after_two_hours(self):
        self.clock.now += LW.LONG_SECONDS
        self.assertEqual(self.run_(), 0)
        self.assertEqual(len(self.switches.asked), 2)
        self.assertEqual(self.item()['every_seconds'], 60)

    def test_only_one_at_a_time(self):
        with open(os.path.join(self.conf.paths['STATE_DIR'], 'loop-watch.lock'), 'w') as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            self.assertEqual(self.run_(), 4)

    def test_document_follows_the_contract(self):
        try:
            import jsonschema
            from referencing import Registry, Resource
        except ImportError:
            self.skipTest('python3-jsonschema missing')
        self.run_()
        self.switches.up = False
        self.run_()
        schemas = {}
        for n in ('common', 'loop-live'):
            with open(os.path.join(CONTRACT, 'schemas', n + '.schema.json'), encoding='utf-8') as f:
                schemas[n] = json.load(f)
        registry = Registry().with_resources([(s['$id'], Resource.from_contents(s)) for s in schemas.values()])
        with open(self.path(LW.FILE), encoding='utf-8') as f:
            jsonschema.Draft202012Validator(schemas['loop-live'], registry=registry).validate(json.load(f))


class Reading(unittest.TestCase):
    TABLE = """switch-1:
+----------------------------+----------+
| OID                        | Value    |
+----------------------------+----------+
| .1.3.6.1.2.1.31.1.1.1.9.7  | 15272000 |
| .1.3.6.1.2.1.31.1.1.1.13.7 | 152 |
| .1.3.6.1.2.1.2.2.1.8.7     | up       |
| .1.3.6.1.2.1.2.2.1.8.8     | lowerLayerDown |
+----------------------------+----------+
"""

    def test_output_of_lnms(self):
        got = S.parse_counters(self.TABLE, [7, 8, 9], S.OID_BROADCAST)
        self.assertEqual(got[7], dict(status='up', received=15_272_000, sent=152))
        self.assertEqual(got[8], dict(status='down', received=None, sent=None))
        self.assertNotIn(9, got)
        one = S.parse_counters('sw:\n.1.3.6.1.2.1.2.2.1.8.7 = 2\n', [7], S.OID_BROADCAST)
        self.assertEqual(one[7]['status'], 'down')

    def test_command(self):
        folder = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, folder)
        lnms = os.path.join(folder, 'lnms')
        with open(lnms, 'w', encoding='utf-8') as f:
            f.write(f'#!/bin/sh\necho "$@" >> {folder}/asked\ncat <<T\n{self.TABLE}T\n')
        os.chmod(lnms, 0o755)
        got = S.Snmp(folder, AnomalyLog()).broadcast(3, [7], True, 5)
        self.assertEqual(got[7]['received'], 15_272_000)
        with open(os.path.join(folder, 'asked'), encoding='utf-8') as f:
            self.assertTrue(f.read().startswith('snmp:get -i -o values 3 .1.3.6.1.2.1.2.2.1.8.7 '))
        with open(lnms, 'w', encoding='utf-8') as f:
            f.write('#!/bin/sh\necho "SNMP command failed!"\nexit 1\n')
        self.assertIsNone(S.Snmp(folder, AnomalyLog()).broadcast(3, [7], True, 5))


if __name__ == '__main__':
    unittest.main()
