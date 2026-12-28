"""test_catalogue.py - the NetBox catalogue: a wrong file is refused as a whole, a model is recognised for sure or not at all,
the file that comes with LibrePulse is good. No network, no database.

micasama - GPL-3.0-or-later
"""

import gzip
import json
import os
import shutil
import sys
import tempfile
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, ROOT)
from librepulse.sources import catalogue as C  # noqa: E402

EIGHT = [['rj45', ','.join(f'eth{i}' for i in range(1, 9))]]
MODELS = {
    'Check Point': [['SG6200', '', 1, 1, 0, [['mgmt', 'Mgmt'], *EIGHT]]],
    'SonicWall': [['TZ570', '02-SSC-2833', 1, 1, 0, EIGHT], ['TZ570W', '', 1, 1, 0, EIGHT]],
    'Juniper': [['SRX345', '', 1, 1, 0, EIGHT], ['SRX3450', '', 1, 1, 0, [['rj45', 'a,b']]]],
    'Cisco': [
        ['ISR4321', 'ISR4321/K9', 1, 1, 0, [['rj45', 'g0,g1']]],
        ['Two', 'AB-12345', 1, 1, 0, EIGHT],
        ['Two bis', 'AB-12345', 1, 1, 0, [['rj45', 'g0,g1']]],
        ['Big 9000', '', 7, 9, 0, [['rj45', ','.join(map(str, range(96)))]]],
    ],
    'Fortinet': [['FG-30E', '', 1, 1, 0, EIGHT]],
    'HPE': [['ProCurve 630', '', 1, 1, 0, EIGHT]],
}


def packed(**changes):
    doc = {**dict(format=1, date='2030-01-02', origin='test', makers=MODELS), **changes}
    return gzip.compress(json.dumps(doc).encode())


class Files(unittest.TestCase):
    def refused(self, raw, code='format'):
        with self.assertRaises(C.CatalogueError) as caught:
            C.read(raw)
        self.assertEqual(str(caught.exception), code)

    def test_good_file(self):
        found = C.read(packed())
        self.assertEqual((found.date, found.count), ('2030-01-02', 11))

    def test_wrong_files(self):
        good = MODELS['HPE'][0]
        self.refused(b'')
        self.refused(b'not a gzip file')
        self.refused(packed()[:-40])
        self.refused(gzip.compress(b'[]'))
        self.refused(gzip.compress(b'[' * 200000))
        self.refused(packed(format=2))
        self.refused(packed(date='yesterday'))
        self.refused(packed(makers={}))
        for at, value in (
            (0, ''),
            (0, 5),
            (1, None),
            (2, -1),
            (2, '1'),
            (3, 1.5),
            (4, 2),
            (5, [['laser', 'a']]),
            (5, [['rj45', 3]]),
        ):
            wrong = [*good]
            wrong[at] = value
            self.refused(packed(makers={'HPE': [good, wrong]}))
        self.refused(os.urandom(C.MAX_PACKED + 1), 'too_large')
        self.refused(gzip.compress(b' ' * (C.MAX_BYTES + 10)), 'too_large')

    def test_newest_file_is_used(self):
        folder = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, folder)
        shipped = C.load(folder)
        self.assertFalse(shipped.imported)
        self.assertGreater(shipped.count, 5000)
        C.save(folder, packed())
        self.assertEqual((C.load(folder).date, C.load(folder).imported), ('2030-01-02', True))
        with self.assertRaises(C.CatalogueError) as caught:
            C.save(folder, packed(date='2020-01-02'))
        self.assertEqual(str(caught.exception), 'older')
        self.assertEqual(C.load(folder).date, '2030-01-02')
        with open(os.path.join(folder, C.FILE), 'wb') as f:
            f.write(b'broken')
        self.assertEqual(C.load(folder), shipped)


class Models(unittest.TestCase):
    known = C.read(packed())

    def model(self, brand, text, ports=0):
        found = C.find(self.known, brand, text, ports)
        return found and found['model']

    def test_recognised(self):
        self.assertEqual(self.model('checkpoint', 'Check Point 6200'), 'SG6200')
        self.assertEqual(self.model('sonicwall', 'TZ 570'), 'TZ570')
        self.assertEqual(self.model('sonicwall', 'SonicWALL 02-SSC-2833'), 'TZ570')
        self.assertEqual(self.model('juniper', 'SRX345-DUAL-AC'), 'SRX345')
        self.assertEqual(self.model('Cisco', 'ISR4321/K9'), 'ISR4321')
        self.assertEqual(self.model('fortinet', 'FGT_30E'), 'FG-30E')  # as the box writes it
        found = C.find(self.known, 'checkpoint', 'Check Point 6200')
        self.assertEqual([(s['kind'], len(s['names'])) for s in found['sockets']], [('mgmt', 1), ('rj45', 8)])

    def test_not_for_sure(self):
        self.assertIsNone(self.model('juniper', 'SRX34'))
        self.assertIsNone(self.model('juniper', 'SRX'))
        self.assertIsNone(self.model('HPE', 'HPE ANW 6300'))
        self.assertIsNone(self.model('fortinet', 'SRX345'))  # another maker
        self.assertIsNone(self.model('Cisco', 'AB-12345'))  # two devices with other ports
        self.assertIsNone(self.model('Cisco', 'Big 9000'))  # a chassis with cards
        self.assertIsNone(self.model('sonicwall', 'TZ570', ports=17))  # LibreNMS reads many more ports
        self.assertIsNone(self.model('generic', ''))
        self.assertIsNone(C.find(None, 'juniper', 'SRX345'))


if __name__ == '__main__':
    unittest.main()
