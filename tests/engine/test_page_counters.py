"""Page counters of the printers: what each brand gives, one reading a day, the pages made between two dates, the document that
keeps them. Every number here is invented.

micasama - GPL-3.0-or-later
"""

import datetime
import json
import os
import sys
import tempfile
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, ROOT)

from librepulse.analysis import page_counters as P  # noqa: E402
from librepulse.anomalies import AnomalyLog  # noqa: E402
from librepulse.sources import page_counters as reader  # noqa: E402
from librepulse.sources.snmp import Walk  # noqa: E402

NOW = 1_800_000_000
SPLIT = ('total', 'mono', 'low', 'colour')


def table(oid, cells):
    """As LibreNMS prints it: a value of several lines goes on in rows without OID."""
    out = ['127.0.0.1:', '+---+---+', '| OID | Value |', '+---+---+']
    for i, value in cells.items():
        first, *more = str(value).split('\n')
        out += [f'| .{oid}.{i}   | {first}  |', *(f'|        | {m} |' for m in more)]
    return Walk('no_table', '\n'.join([*out, '+---+---+']) + '\n')  # « OID » in the title: snmp.py says no_table


class Agent:
    def __init__(self, total, tables, silent=()):
        self.tables = {P.OID_TOTAL: table(P.OID_TOTAL, {'1.1': total}) if total is not None else Walk('error', 'Empty')}
        self.tables |= {oid: table(oid, cells) for oid, cells in tables.items()}
        self.silent = silent

    def walk(self, device_id, oid, timeout):
        return Walk('timeout') if oid in self.silent else self.tables.get(oid, Walk('error', 'Empty Output'))


def read(brand, total, tables, only_black=False, **kw):
    return reader.read(Agent(total, tables, **kw), 7, f'.1.3.6.1.4.1.{brand}.1.2', only_black)


class Brands(unittest.TestCase):
    def split(self, found, *expected):
        self.assertEqual(tuple(found[k] for k in SPLIT), expected)

    def test_toshiba_light_colour_apart(self):
        rows = {'2.1.1': 500, '2.1.2': 7, '2.1.3': 400, '2.1.4': 1207, '2.1.5': 300, '3.1.4': 900, '4.1.4': 307}
        found = read(1129, 1207, {P.TOSHIBA: rows})
        self.split(found, 1207, 400, 300, 507)
        self.assertEqual((found['copies'], found['prints']), (307, 900))
        black = read(1129, 900, {P.TOSHIBA: {'2.1.1': 0, '2.1.2': 0, '2.1.3': 900, '2.1.4': 900, '2.1.8': 0}})
        self.split(black, 900, 900, None, 0)

    def test_canon_konica_sharp_lexmark(self):
        canon = read(1602, 1000, {P.CANON: {101: 1000, 108: 700, 122: 10, 123: 290, 201: 400, 301: 600}})
        self.split(canon, 1000, 700, None, 300)
        konica = read(18334, 1000, {P.KONICA: {'1.1': 100, '1.2': 500, '2.1': 50, '2.2': 340, '6.2': 10}})
        self.split(konica, 1000, 600, None, 400)
        self.assertEqual((konica['copies'], konica['prints']), (150, 850))
        self.split(read(18334, 600, {P.KONICA: {'1.1': 100, '1.2': 500}}), 600, 600, None, 0)
        sharp = read(2385, 900, {P.SHARP: {'5.4.61': 500, '5.4.63': 400, '4.4.60': 200, '1.4.60': 700}})
        self.split(sharp, 900, 500, None, 400)
        lexmark = {P.LEXMARK_MONO: {'1.1': 500, '1.4': 30}, P.LEXMARK_COLOUR: {'1.1': 70, '1.4': 0}}
        self.split(read(641, 600, lexmark), 600, 530, None, 70)

    def test_brother_hexadecimal_over_two_lines(self):
        hexa = '00 01 04 00 00 0B B8 01 01 04 00 00 07 D0 02 01\n04 00 00 03 E8 FF'
        self.split(read(2435, 3000, {P.BROTHER: {0: hexa}}), 3000, 2000, None, 1000)
        self.split(read(2435, 3000, {P.BROTHER: {0: '00 01 04 00 00 0B B8 FF'}}), 3000, None, None, None)
        self.split(read(2435, 3000, {P.BROTHER: {0: 'not hexadecimal'}}, only_black=True), 3000, 3000, None, 0)

    def test_total_only(self):
        wrong = {P.CANON: {101: 1000, 108: 700, 123: 100}}  # does not add up: never shown
        self.split(read(1602, 1000, wrong), 1000, None, None, None)
        self.split(read(99999, 1000, {}), 1000, None, None, None)
        self.assertIsNone(read(1602, None, wrong))
        self.assertIsNone(read(1602, 1000, wrong, silent=(P.CANON,)))
        self.assertIsNone(read(1602, 1000, wrong, silent=(P.OID_TOTAL,)))

    def test_one_row_printed_without_table(self):
        agent = Agent(1, {})
        agent.tables[P.OID_TOTAL] = Walk('ok', f'127.0.0.1:\n.{P.OID_TOTAL}.1.1 = 4200\n')
        self.assertEqual(reader.read(agent, 7, '', False)['total'], 4200)

    def test_black_only(self):
        def toner(*colours):
            return [dict(kind='toner', colour=c) for c in colours] + [dict(kind='paper', colour='')]

        self.assertEqual(
            [P.black_only(toner(*c)) for c in (('black',), ('black', 'cyan'), ('',), ())], [True, False, False, False]
        )


def counts(total, mono=None, colour=None, low=None):
    return dict(total=total, mono=mono, low=low, colour=colour, copies=None, prints=None)


class Readings(unittest.TestCase):
    def test_one_reading_a_day(self):
        days = []
        for day, total in (
            ('2026-11-30', 100), ('2026-12-01', 110), ('2026-12-01', 150), ('2026-12-02', 150), ('2026-12-03', 180),
        ):  # fmt: skip
            self.assertTrue(P.add_reading(days, day, counts(total, total, 0)))
        self.assertEqual([(d[0], d[1]) for d in days], [('2026-11-30', 100), ('2026-12-01', 150), ('2026-12-03', 180)])
        self.assertFalse(P.add_reading(days, '2026-11-01', counts(200, 200, 0)))
        self.assertFalse(P.add_reading(days, '2026-12-03', counts(179, 179, 0)), 'read while it was printing')
        self.assertFalse(P.add_reading(days, '2026-12-04', counts(190)), 'the colours were not given this time')
        self.assertTrue(P.add_reading(days, '2026-12-09', counts(190)), 'nor for days: the total goes on')
        month = P.pages_between(days, '2026-12-01', '2026-12-03')
        self.assertEqual(
            (month['total'], month['mono'], month['colour'], month['low'], month['since']), (80, 80, 0, None, None)
        )
        self.assertIsNone(P.pages_between(days, '2026-12-01', '2026-12-31')['mono'])
        self.assertEqual(P.pages_between(days, '2026-11-01', '2026-12-03')['since'], '2026-11-30')
        self.assertIsNone(P.pages_between(days, '2026-10-01', '2026-10-31'))
        self.assertEqual(P.pages_between(days, '2027-01-01', '2027-01-31')['total'], 0)

    def test_another_printer_or_counter(self):
        days = []
        P.add_reading(days, '2026-12-01', counts(50_000, 50_000, 0))
        P.add_reading(days, '2026-12-05', counts(50_400, 50_400, 0))
        P.add_reading(days, '2026-12-05', counts(12, 12, 0))
        P.add_reading(days, '2026-12-06', counts(30, 30, 0))
        self.assertEqual([d[7] for d in days], [0, 0, 1, 0])
        self.assertEqual(P.pages_between(days, '2026-12-02', '2026-12-31')['total'], 418)
        P.add_reading(days, '2026-12-07', counts(90_000, 90_000, 0), other_printer=True)
        self.assertEqual(P.pages_between(days, '2026-12-02', '2026-12-31')['total'], 418)

    def test_old_readings(self):
        first = datetime.date(2023, 1, 1)
        days = [[(first + datetime.timedelta(n)).isoformat(), n, None, None, None, None, None, 0] for n in range(1461)]
        kept = P.pruned(days, '2026-12-31')
        self.assertLess(len(kept), 440)
        for month in ('2024-03', '2024-12', '2026-05'):  # a whole month is still counted to the page
            end = max(d[0] for d in days if d[0].startswith(month))
            self.assertEqual(P.pages_between(kept, month + '-01', end), P.pages_between(days, month + '-01', end))
        self.assertEqual(kept[-1], days[-1])
        self.assertEqual(P.pruned(days[:3], '2026-12-31'), [days[2]])


class Document(unittest.TestCase):
    def test_round_trip_and_damage(self):
        printer = dict(device_id=7, name='p', model='m', serial='s', location='', asked_at=NOW, read_at=NOW)
        printer['days'] = [['2026-12-01', 10, None, None, None, None, None, 0]]
        with tempfile.TemporaryDirectory() as folder:
            path, log = os.path.join(folder, reader.FILE), AnomalyLog()
            self.assertEqual(reader.load(folder, NOW, log), {})
            with open(path, 'w', encoding='utf-8') as f:
                json.dump(reader.body([printer]), f)
            self.assertEqual(reader.load(folder, NOW, log), {7: printer})
            self.assertEqual(list(log), [])
            with open(path, 'w', encoding='utf-8') as f:
                f.write('{"printers": [{"device_id": 7')
            self.assertEqual(reader.load(folder, NOW, log), {})
            self.assertEqual([a.code for a in log], ['page_counters.damaged'])
            self.assertEqual(os.listdir(folder), [f'page-counters-damaged-{NOW}.json'])
            os.mkdir(path)
            with self.assertRaises(reader.Unreadable):
                reader.load(folder, NOW, log)


if __name__ == '__main__':
    unittest.main()
