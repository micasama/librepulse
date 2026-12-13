"""test_bench.py - the whole engine on the regression bench, against the reference of 2.10.1.

    BENCH_DB_TESTS=1 python3 -m unittest tests/engine/test_bench.py

Development only (creates and drops the bench database, as test_librenms.py). Checks that:
  - the run ends without error and writes the 12 documents of the contract, each valid against its JSON Schema;
  - every difference with 2.10.1 (translated into the contract) is one of bench/expected-differences.json;
  - two runs give the same documents;
  - the "desk switches" map rebuilt in LibreNMS is the one of 2.10.1, except the expected corrections.

micasama - GPL-3.0-or-later
"""

import json
import os
import subprocess
import sys
import tempfile
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.dont_write_bytecode = True
sys.path[:0] = [ROOT, os.path.join(ROOT, 'bench'), os.path.dirname(os.path.abspath(__file__))]

import run_legacy  # noqa: E402
import scenario  # noqa: E402
from test_librenms import admin_ok  # noqa: E402

BENCH = os.path.join(ROOT, 'bench')
NAMES = {'access_points': 'access-points'}


def run(*args):
    return subprocess.run([sys.executable, *args], capture_output=True, text=True, cwd=ROOT, timeout=300)


@unittest.skipUnless(admin_ok(), 'BENCH_DB_TESTS=1 not set, or no MariaDB admin access, or PyMySQL missing')
class Bench(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        cls.ref = os.path.join(cls.tmp.name, 'ref')
        cls.out = [os.path.join(cls.tmp.name, f'run{i}') for i in (1, 2)]
        for i, out in enumerate(cls.out):
            extra = ('--desk-map', 'fr') if i else ()
            r = run(os.path.join(BENCH, 'run_engine.py'), '--out', out, *extra)
            assert r.returncode == 0, r.stdout + r.stderr
        r = run(os.path.join(BENCH, 'translate_legacy.py'), os.path.join(BENCH, 'reference-2.10.1'), cls.ref)
        assert r.returncode == 0, r.stdout + r.stderr

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def documents(self, out):
        docs = {}
        for d, _, names in os.walk(os.path.join(out, 'data')):
            for n in names:
                with open(os.path.join(d, n), encoding='utf-8') as f:
                    docs[os.path.relpath(os.path.join(d, n), os.path.join(out, 'data'))] = json.load(f)
        return docs

    def test_documents_valid(self):
        try:
            import jsonschema
            from referencing import Registry, Resource
        except ImportError:
            self.skipTest('jsonschema not installed (development only)')
        sdir = os.path.join(ROOT, 'contract', 'schemas')
        schemas = {}
        for n in os.listdir(sdir):
            with open(os.path.join(sdir, n), encoding='utf-8') as f:
                schemas[n.replace('.schema.json', '')] = json.load(f)
        registry = Registry().with_resources((s['$id'], Resource.from_contents(s)) for s in schemas.values())
        docs = self.documents(self.out[0])
        kinds = {d['document'] for d in docs.values()}
        self.assertEqual(
            kinds,
            {
                'meta',
                'schema',
                'anomalies',
                'switches',
                'faceplate',
                'links',
                'access_points',
                'endpoints',
                'vlans',
                'networks',
                'traffic',
                'corrections',
            },
        )
        for path, doc in docs.items():
            schema = schemas[NAMES.get(doc['document'], doc['document'])]
            errors = [e.message for e in jsonschema.Draft202012Validator(schema, registry=registry).iter_errors(doc)]
            self.assertEqual(errors, [], path)
        meta = docs['meta.json']
        self.assertEqual(meta['anomalies']['fatal'] + meta['anomalies']['error'], 0)

    def test_differences_with_reference_are_expected(self):
        r = run(os.path.join(BENCH, 'compare_engine.py'), self.ref, os.path.join(self.out[0], 'data'))
        self.assertEqual(r.returncode, 0, r.stdout[-3000:] + r.stderr)

    def test_deterministic(self):
        self.assertEqual(self.documents(self.out[0]), self.documents(self.out[1]))

    def test_desk_map_as_2_10_1(self):
        """The LibreNMS map: same names, places, colours and links as 2.10.1, except the two virtual machine hosts
        (correction 3) and the short port names of the contract."""
        with open(os.path.join(BENCH, 'reference-2.10.1', 'librenms_custom_map.json'), encoding='utf-8') as f:
            ref = json.load(f)
        with open(os.path.join(self.out[1], 'librenms_custom_map.json'), encoding='utf-8') as f:
            new = json.load(f)
        self.assertEqual(new['maps'], ref['maps'])
        vm_hosts = {286, 287}
        self.assertEqual(new['edges'], [e for e in ref['edges'] if e['port_id'] not in vm_hosts])
        dc_column = {(n['x'], n['y']) for n in ref['nodes'] if n['x'] >= 950}
        expected = {(n['x'], n['y']): n for n in ref['nodes'] if (n['x'], n['y']) not in dc_column}
        expected[260, 132] = dict(expected[260, 132], label='6 ports suspects · tables MAC 7 j')
        for y, label in ((250, 'FE0/5 · 3 MAC · TP-LINK vu sur le port'), (284, 'FE0/6 · 3 MAC · 3 téléphones')):
            expected[765, y] = dict(expected[765, y], label=label)
        self.assertEqual({(n['x'], n['y']): n for n in new['nodes']}, expected)

    def test_degraded_schema(self):
        """Optional tables and columns missing: the run still writes everything, says what is missing, guesses nothing."""
        out = os.path.join(self.tmp.name, 'degraded')
        damage = (
            'DROP TABLE links; DROP TABLE ports_vlans; DROP TABLE device_outages; DROP TABLE sensors_to_state_indexes;'
            'ALTER TABLE ports_fdb DROP COLUMN updated_at; ALTER TABLE devices DROP COLUMN display;'
        )
        r = run(os.path.join(BENCH, 'run_engine.py'), '--out', out, '--damage', damage)
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        docs = self.documents(out)
        self.assertEqual(docs['meta.json']['librenms']['schema_status'], 'degraded')
        codes = {a['code'] for a in docs['anomalies.json']['items']}
        self.assertIn('schema.feature_off', codes)
        face = docs['devices/2.json']
        self.assertTrue(all(p['neighbours'] == [] and p['vlans'] == [] for p in face['ports']))
        self.assertEqual(len(docs['links.json']['links']), 0)
        run_legacy.create_database(scenario.build())  # leave the bench database whole for the other tests


if __name__ == '__main__':
    unittest.main()
