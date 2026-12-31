"""Wear parts of the printers: levels of LibreNMS and alerts of the printer compared. Every value here is invented.

micasama - GPL-3.0-or-later
"""

import os
import sys
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, ROOT)

from librepulse.analysis import printer_parts as P  # noqa: E402
from librepulse.sources import printer_parts as reader  # noqa: E402
from librepulse.sources.snmp import Walk  # noqa: E402


def row(kind, name, percent, index=1):
    return dict(supply_type=kind, supply_descr=name, supply_current=percent, supply_index=index)


def alert(code, text='', group=10, index=1):
    return dict(group=group, index=index, code=code, text=text)


def states(found):
    return [(p['kind'], p['left_percent'], p['state']) for p in found]


class Levels(unittest.TestCase):
    def test_kinds_and_what_is_no_part(self):
        rows = [
            row('toner', 'Black Toner', 0), row('input', 'Tray 1', 0), row('staples', 'Staples', 0),
            row('other', 'Staple Cartridge', 0), row('tonerCartridge', 'Drum Cartridge Cyan', 60), row('opc', 'OPC', 50),
            row('fuser', 'Unité de fixation', 40), row('transferUnit', 'ITB', 30), row('other', 'Maintenance Kit', 70),
            row('developer', 'Entwickler', 80), row('other', 'ADF Roller', 90), row('wasteToner', 'Box', 95),
            row('cleanerUnit', 'Cleaner', 20),
        ]  # fmt: skip
        found = P.parts(rows, {})
        self.assertEqual(
            [p['kind'] for p in found],
            ['drum', 'drum', 'fuser', 'transfer', 'kit', 'developer', 'roller', 'waste', 'other'],
        )
        self.assertEqual(found[0]['colour'], 'cyan')
        self.assertEqual({p['state'] for p in found}, {'ok'})

    def test_a_low_level_is_explained_before_it_is_an_alert(self):
        """Nobody knows whether 4 % is what is left or how worn it is, until the figure moves."""
        boxes = {}
        self.assertEqual(states(P.parts([row('opc', 'Drum', 4)], boxes)), [('drum', None, 'check')])
        self.assertEqual(states(P.parts([row('opc', 'Drum', 3)], boxes)), [('drum', 3, 'soon')])
        self.assertEqual(states(P.parts([row('opc', 'Drum', 0)], boxes)), [('drum', 0, 'replace')])
        worn = {}
        for percent in (1, 2, 3, 4):
            found = P.parts([row('opc', 'Drum', percent)], worn)
        self.assertEqual(states(found), [('drum', 96, 'ok')])  # it counts the wear
        self.assertEqual(states(P.parts([row('opc', 'Drum', 0)], {})), [('drum', None, 'check')])

    def test_raw_levels(self):
        rows = [row('fuser', 'Fuser', 0, 1), row('opc', 'Drum', 50, 2), row('developer', 'Dev', 0, 3)]
        found = P.parts(rows, {}, {'1': -1, '2': -3, '3': 0})
        self.assertEqual(states(found), [('developer', None, 'check'), ('fuser', None, 'ok'), ('drum', None, 'ok')])
        self.assertEqual([p['percent'] for p in found], [0, None, None])

    def test_waste_box(self):
        self.assertEqual(states(P.parts([row('wasteToner', 'Box', 8)], {})), [('waste', 8, 'soon')])
        self.assertEqual(states(P.parts([row('wasteToner', 'Box', 0)], {})), [('waste', None, 'unknown')])


class Alerts(unittest.TestCase):
    def test_codes_of_the_standard(self):
        found = P.parts([], {}, None, [alert(1112), alert(1107), alert(1004), alert(808, 'Tray 2 empty'), alert(8)])
        self.assertEqual(
            [(p['kind'], p['state']) for p in found], [('fuser', 'fault'), ('drum', 'replace'), ('waste', 'soon')]
        )

    def test_text_of_the_brand(self):
        for text, expected in (
            ('Replace fuser unit', ('fuser', 'replace')),
            ('Unité de fixation à remplacer bientôt', ('fuser', 'soon')),
            ('Remplacer le tambour (noir)', ('drum', 'replace')),
            ('Transfer belt error. Call service', ('transfer', 'fault')),
            ('Drum life low', ('drum', 'soon')),
            ('Do not use this drum', None),
            ('Fuser warming up', None),
            ('Replace black toner', None),
            ('Paper jam', None),
        ):
            found = [(p['kind'], p['state']) for p in P.parts([], {}, None, [alert(1, text)])]
            self.assertEqual(found, [expected] if expected else [], text)

    def test_alert_joins_its_part(self):
        rows = [row('toner', 'Toner', 0, 1), row('opc', 'Drum Black', 0, 2), row('opc', 'Drum Cyan', 70, 3)]
        found = P.parts(rows, {}, None, [alert(13, 'Empty', 11, 1), alert(11, 'End of life', 11, 2)])
        self.assertEqual(
            [(p['name'], p['state'], p['message']) for p in found],
            [('Drum Black', 'replace', 'End of life'), ('Drum Cyan', 'ok', '')],
        )
        found = P.parts(rows, {}, None, [alert(1, 'Replace cyan drum')])
        self.assertEqual([(p['name'], p['state']) for p in found], [('Drum Cyan', 'replace'), ('Drum Black', 'check')])
        found = P.parts(rows, {}, None, [alert(1, 'Replace drum')] * 2)  # which one is not known: told once
        self.assertEqual([(p['name'], p['message']) for p in found][0], ('', 'Replace drum'))
        self.assertEqual(len(found), 3)

    def test_reasons(self):
        found = P.parts([row('wasteToner', 'Box', 8)], {}, None, [alert(1112), alert(1109, 'Box full')])
        self.assertEqual(P.reasons(found, True), [('worn_part', 'warning', [''])])
        self.assertEqual(P.reasons([], False), [])


class Reader(unittest.TestCase):
    def table(self, oid, cells):
        return Walk('no_table', '| OID | Value |\n' + ''.join(f'| .{oid}.{i} | {v} |\n' for i, v in cells.items()))

    def read(self, *walks):
        answers = list(walks)

        class Agent:
            def walk(self, device_id, oid, timeout):
                return answers.pop(0)

        return reader.read(Agent(), 7)

    def test_read(self):
        levels = self.table(reader.OID_LEVELS, {'1.1': 40, '1.2': -3})
        accents = 'Unité à remplacer'
        cells = {'4.1.9': 'markerSupplies(11)', '5.1.9': 2, '7.1.9': 11, '8.1.9': accents.encode('latin-1').hex(' ')}
        found = self.read(levels, self.table(reader.OID_ALERTS, cells))
        self.assertEqual(found['levels'], {'1': 40, '2': -3})
        self.assertEqual(found['alerts'], [dict(group=11, index=2, code=11, text=accents)])
        self.assertEqual(self.read(levels, Walk('error', 'Empty Output'))['alerts'], [])
        self.assertIsNone(self.read(Walk('timeout')))
        self.assertIsNone(self.read(levels, Walk('timeout')))


if __name__ == '__main__':
    unittest.main()
