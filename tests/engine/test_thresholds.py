"""test_thresholds.py - alert thresholds that an administrator moves: the values accepted, what the preview counts, and the
same answer from the preview and from the alerts.

    python3 -m unittest tests/engine/test_thresholds.py

micasama - GPL-3.0-or-later
"""

import json
import os
import re
import sys
import tempfile
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.dont_write_bytecode = True
sys.path[:0] = [ROOT, os.path.join(ROOT, 'tests', 'engine')]

from test_network_health import NOW, checks, evidence, network, port  # noqa: E402
from test_ups import device, three_phases  # noqa: E402

from librepulse.analysis import health, loops, network_health, printers, programs, spanning_tree, ups  # noqa: E402
from librepulse.analysis import thresholds as TH  # noqa: E402
from librepulse.anomalies import AnomalyLog  # noqa: E402
from librepulse.sources import inputs  # noqa: E402

DAY = 86400


class Table(unittest.TestCase):
    def test_recommended_values_are_those_of_the_engine(self):
        r = TH.RECOMMENDED
        self.assertEqual(r['port_flapping'], (loops.FLAPPING_PER_DAY,))
        self.assertEqual(r['unusual_broadcast'], (loops.JUMP_RATIO,))
        self.assertEqual(r['stp_changes'], (spanning_tree.MIN_PER_HOUR,))
        self.assertEqual(r['slow_port_days'], (network_health.SPEED_DAYS,))
        self.assertEqual((r['ups_load'], r['ups_battery']), ((ups.LOAD_LIMIT,), ups.BATTERY))
        self.assertEqual(r['switch_temperature'], health.DEFAULT_TEMPERATURE)
        self.assertEqual((r['toner'], r['waste_toner']), ((printers.LOW,), (printers.WASTE_LOW,)))
        self.assertEqual(r['program_stopped'], (programs.DEFAULT_MINUTES,))

    def test_every_ready_made_value_is_accepted(self):
        for x in TH.ALL:
            for value in (x.calm, x.recommended, x.vigilant):
                self.assertTrue(TH.valid(x.id, value), (x.id, value))
            calm, usual, vigilant = x.calm[0], x.recommended[0], x.vigilant[0]
            self.assertTrue(calm < usual < vigilant if x.below else calm > usual > vigilant, x.id)

    def test_same_table_on_the_server(self):
        with open(os.path.join(ROOT, 'server', 'core.php'), encoding='utf-8') as f:
            table = re.search(r'const THRESHOLDS = \[(.*?)\n\];', f.read(), re.S)[1]
        found = {
            name: (int(low), int(high), order)
            for name, low, high, order in re.findall(r"'(\w+)' => \[(\d+), (\d+)(?:, '(\w+)')?\]", table)
        }
        expected = {
            x.id: (x.minimum, x.maximum, '' if len(x.recommended) == 1 else 'below' if x.below else 'above')
            for x in TH.ALL
        }
        self.assertEqual(found, expected)

    def test_damaged_choices_are_left_out(self):
        with tempfile.TemporaryDirectory() as folder:
            path = os.path.join(folder, 'threshold-settings.json')
            base = TH.RECOMMENDED | dict(broadcast_storm=(800,))
            self.assertEqual(inputs.thresholds(path, base, AnomalyLog()), base)
            chosen = dict(
                toner=[20], volume=[97, 90], ups_battery=[10, 30], stp_changes=['5'], other=[1], ups_load=True
            )
            for content, expected in (
                (json.dumps(dict(values=chosen)), base | dict(toner=(20,))),
                ('[]', base),
                ('{', base),
            ):
                with open(path, 'w', encoding='utf-8') as f:
                    f.write(content)
                self.assertEqual(inputs.thresholds(path, base, AnomalyLog()), expected)


class Preview(unittest.TestCase):
    def test_the_worst_of_seven_days(self):
        memory = {}
        for days, value, battery in ((8, 99, 5), (6, 95, 80), (6, 92, 60), (3, 97, 70), (0, 91, 90)):
            measures = TH.Measures()
            measures.add('volume', 1, value, ('srv-1', '/'))
            measures.add('ups_battery', 2, battery, ('ups-1', ''))
            measures.add('toner', 3, 90, ('printer-1', ''))  # no slider goes there
            memory = json.loads(json.dumps(TH.remember(memory, measures, NOW - days * DAY)))
        doc = TH.document(memory, measures, TH.RECOMMENDED, TH.RECOMMENDED)
        found = {x['id']: [(p['value'], (NOW - p['at']) // DAY) for p in x['points']] for x in doc['thresholds']}
        self.assertEqual((found['volume'], found['ups_battery'], found['toner']), ([(97, 3)], [(60, 6)], []))
        self.assertEqual(doc['measured_since'], NOW - 8 * DAY)

    def test_storm_counted_as_it_is_reported(self):
        for rate in (10, 299, 300, 700, 1000, 3400):
            for usual in (None, 0, 14, 40, 200, 900):
                worth = loops.reported_from(rate, usual)
                for limit in (200, 500, 1000, 1500, 5000):
                    self.assertEqual(loops.is_storm(rate, usual, limit), worth >= limit, (rate, usual, limit))


class Alerts(unittest.TestCase):
    def test_ports_stuck_at_10_mbps(self):
        """The delay goes beyond the 30 days of the event log: the engine remembers."""
        slow = network(port(3, slow_speed_mbps=10), port(4, slow_speed_mbps=10))
        ev = {d: evidence(speed_changed={3: NOW - 20 * DAY}, slow_days=d) for d in (14, 30, 60)}
        found = {d: [p['port_id'] for p in checks(slow, e)[0]['stuck_slow']['places']] for d, e in ev.items()}
        self.assertEqual(found, {14: [3, 4], 30: [4], 60: []})
        _, _, kept = checks(slow, ev[60], memory=dict(slow={'4': NOW - 61 * DAY, '9': NOW}))
        self.assertEqual(kept['slow'], {'3': NOW - 20 * DAY, '4': NOW - 61 * DAY})
        again, _, _ = checks(slow, ev[60], memory=kept)
        self.assertEqual([p['port_id'] for p in again['stuck_slow']['places']], [4])

    def test_limits_of_a_ups(self):
        def codes(rows, load=80, battery=(50, 15)):
            return [r['code'] for r in ups.ups_of(device(), rows, load_limit=load, battery_levels=battery)['reasons']]

        self.assertEqual(codes(three_phases(load=75)), [])
        self.assertEqual(codes(three_phases(load=75), load=70), ['overload'])
        self.assertEqual(codes(three_phases(charge=60)), [])
        self.assertEqual(codes(three_phases(charge=60), battery=(70, 25)), ['charge'])
        self.assertEqual(codes(three_phases(charge=20), battery=(70, 25)), ['battery_low'])
        own = three_phases(load=75)
        for row in own:
            if row['sensor_class'] == 'load':
                row['sensor_limit'] = 95  # typed in LibreNMS for this one: it wins
        measures = TH.Measures()
        found = ups.ups_of(device(), own, load_limit=70, measures=measures)
        self.assertEqual((found['reasons'], measures.found['ups_load']), ([], {}))

    def test_temperature_of_a_switch(self):
        def sensor(**limits):
            return dict(sensor_class='temperature', sensor_descr='Chassis', sensor_current=62) | limits

        def state(row, limits):
            return health.device_health([], [], [row], temperature=limits)['components'][0]['state']

        self.assertEqual(state(sensor(), (65, 75)), 'ok')
        self.assertEqual(state(sensor(), (60, 70)), 'warning')
        self.assertEqual(state(sensor(), (50, 60)), 'critical')
        self.assertEqual(state(sensor(sensor_limit=90), (50, 60)), 'ok', 'the limit of the model')
        self.assertIsNone(health.judged_temperature([sensor(sensor_limit=90)]))
        self.assertEqual(health.judged_temperature([sensor()]), (62, 'Chassis'))

    def test_delay_of_a_program(self):
        items = [dict(kind='service', name='s', memory_limit_mb=None)]
        with tempfile.TemporaryDirectory() as folder:
            path = os.path.join(folder, 'program-settings.json')
            for version, minutes, expected in (
                ('1.8.0', 10, 30),
                ('1.8.0', 5, 5),
                ('1.9.0', 10, 10),
                ('1.9.0', None, 30),
            ):
                with open(path, 'w', encoding='utf-8') as f:
                    json.dump(dict(contract_version=version, machines={'7': dict(minutes=minutes, items=items)}), f)
                self.assertEqual(inputs.programs(path, AnomalyLog(), 30)[7]['minutes'], expected, (version, minutes))


if __name__ == '__main__':
    unittest.main()
