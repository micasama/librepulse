"""test_snapshot.py - the anonymised copy of a real network (tools/anonymised-snapshot.py, bench/run_snapshot.py).

    python3 -m unittest tests/engine/test_snapshot.py                     the anonymiser alone (fast)
    BENCH_DB_TESTS=1 python3 -m unittest tests/engine/test_snapshot.py    + export of the bench database, made to look
                                                                         like a real site, then the engine on the copy

micasama - GPL-3.0-or-later
"""

import gzip
import importlib.util
import ipaddress
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.dont_write_bytecode = True
sys.path[:0] = [ROOT, os.path.join(ROOT, 'bench'), os.path.dirname(os.path.abspath(__file__))]

from test_librenms import admin_ok  # noqa: E402

spec = importlib.util.spec_from_file_location(
    'anonymised_snapshot', os.path.join(ROOT, 'tools', 'anonymised-snapshot.py')
)
snap = importlib.util.module_from_spec(spec)
spec.loader.exec_module(snap)

FICTITIOUS = ipaddress.ip_network('10.98.0.0/15')
# invented "real" words, standing for the names of a site
SCOPE = '.'.join(('192', '168', '20', '0'))  # a DHCP scope, in the index of a sensor
LINK_LOCAL, ZERO_NET = '.'.join(('169', '254', '0', '1')), '.'.join(('0', '60', '8', '1'))
REAL = ['montvalon', 'lefevrier', 'beausoleil', 'garibaldo', 'quatrevents']


def anonymiser(fragments=()):
    allow = set(snap.BUILTIN_WORDS) | {'workstation'}
    return snap.Anonymiser(b'k' * 32, allow, allow | {'comware'}, set(fragments))


class Anonymiser(unittest.TestCase):
    def test_words_same_length_consistent_and_case(self):
        an = anonymiser()
        a, b, c = an.anonymise('sw-Montvalon-1'), an.anonymise('MONTVALON'), an.anonymise('ap-montvalon')
        self.assertNotIn('montvalon', (a + b + c).lower())
        word = a.split('-')[1]
        self.assertEqual(len(word), len('Montvalon'))
        self.assertTrue(word[0].isupper())
        self.assertEqual(b, word.upper())
        self.assertEqual(c, 'ap-' + word.lower())
        self.assertEqual(an.anonymise('uplink vers le coeur'), 'uplink vers le coeur')  # generic words kept

    def test_rules_still_match_after_fragments(self):
        an = anonymiser(fragments=['beausoleil'])
        rule = an.anonymise('^sw-beausoleil')
        name = an.anonymise('sw-beausoleilnord-2')
        self.assertTrue(re.search(rule, name), (rule, name))

    def test_addresses(self):
        an = anonymiser()
        for ip in ('100.64.1.5', '100.64.2.7', '100.80.50.1'):
            an.learn(ip, 'ip')
        an.plan_networks()
        a, b, c = (an.fake_ip4(x) for x in ('100.64.1.5', '100.64.2.7', '100.80.50.1'))
        for x in (a, b, c):
            self.assertIn(ipaddress.ip_address(x), FICTITIOUS)
        self.assertTrue(a.endswith('.5') and b.endswith('.7'))
        self.assertEqual(int(b.split('.')[2]) - int(a.split('.')[2]), 1)  # neighbouring networks stay neighbours
        mask = '.'.join(['255'] * 3 + ['0'])
        self.assertEqual(an.anonymise(f'gw 100.64.1.5 mask {mask}'), f'gw {a} mask {mask}')
        self.assertEqual(an.anonymise('Version 16.11.0.12', 'tech'), 'Version 16.11.0.12')  # a firmware, not an IP

    def test_macs_keep_vendor(self):
        an = anonymiser()
        m = an.anonymise('0016ab123456', 'mac')
        self.assertTrue(m.startswith('0016ab') and m != '0016ab123456')
        self.assertEqual(
            an.anonymise('00:16:AB:12:34:56', 'name'), ':'.join(m[i : i + 2] for i in range(0, 12, 2)).upper()
        )
        self.assertEqual(an.anonymise('0016.ab12.3456'), f'{m[:4]}.{m[4:8]}.{m[8:]}')
        self.assertEqual(an.fake_bridge('8000.0016.ab12.3456'), f'8000.{m[:4]}.{m[4:8]}.{m[8:]}')

    def test_numbers_mails_pictures(self):
        an = anonymiser()
        self.assertRegex(an.anonymise('pc-123456'), r'^pc-\d{6}$')
        self.assertNotEqual(an.anonymise('pc-123456'), 'pc-123456')
        self.assertEqual(an.anonymise('12345'), '12345')  # an identifier alone is kept
        self.assertEqual(an.anonymise('ifSpeed 1000000000', 'text'), 'ifSpeed 1000000000')
        self.assertEqual(an.anonymise('uplink jean.lefevrier@example.com'), 'uplink user@example.org')
        self.assertEqual(an.anonymise('data:image/png;base64,AAAA'), '')

    def test_letters_of_a_mac_are_not_words(self):
        an = anonymiser()
        an.learn('pc bceafa0201f3 bureau', 'name')  # a MAC in a description: its letters are no real word
        self.assertNotIn('bceafa', an.real_words)
        out = an.anonymise('pc bceafa0201f3 bureau')
        self.assertTrue(out.startswith('pc bceafa'), out)  # vendor prefix kept
        self.assertEqual(snap.check(dict(a=out), real_words={'bceafa'}), [])

    def test_public_and_machine_values_are_not_checked_for_real_words(self):
        doc = dict(
            tables=dict(
                vendor_ouis=dict(columns=['oui', 'vendor'], rows=[['accc8e', 'Europa Kft.']]),
                devices=dict(columns=['os', 'sysName'], rows=[['europaos', 'sw-kolabu']]),
            )
        )
        self.assertEqual(snap.check(snap.written_by_people(doc), real_words={'europa', 'europaos', 'accc'}), [])
        doc['tables']['devices']['rows'].append(['x', 'sw-europa'])
        self.assertEqual(len(snap.check(snap.written_by_people(doc), real_words={'europa'})), 1)
        self.assertEqual(snap.check(dict(a=f'{LINK_LOCAL} {ZERO_NET}')), [])

    def test_address_at_the_end_of_an_oid(self):
        an = anonymiser()
        scope = '.'.join(('192', '168', '20', '0'))
        an.learn(f'.1.3.6.1.4.1.311.1.3.2.1.1.2.{scope}', 'oid')
        an.plan_networks()
        oid = an.anonymise(f'.1.3.6.1.4.1.311.1.3.2.1.1.2.{scope}', 'oid')
        self.assertTrue(oid.startswith('.1.3.6.1.4.1.311.1.3.2.1.1.2.10.98.'), oid)
        self.assertEqual(an.anonymise(f'noAddFree.{scope}', 'oid'), 'noAddFree.' + oid.split('.2.', 3)[-1][-11:])
        self.assertEqual(an.anonymise('.1.3.6.1.2.1.105.1.1.1.6', 'oid'), '.1.3.6.1.2.1.105.1.1.1.6')  # no address
        self.assertEqual(len(snap.check(dict(a=f'noAddFree.{scope}'))), 1)  # the check sees it too

    def test_short_forbidden_word_only_as_a_whole(self):
        self.assertEqual(snap.check(dict(a='Aqzvo'), ['qzv']), [])
        self.assertEqual(len(snap.check(dict(a='sw-qzv2'), ['qzv'])), 1)

    def test_check_finds_what_is_left(self):
        private, mail = '.'.join(('172', '16', '0', '1')), '@'.join(('x', 'lefevrier.example'))
        doc = dict(a=['10.98.1.1', 'ok', {'x': 'sw-montvalon'}], b=private, c=mail, d='data:image/png')
        problems = snap.check(doc, ['MontValon'])
        self.assertEqual(len(problems), 4, problems)
        self.assertEqual(snap.check(dict(a='10.99.255.1 127.0.0.1 ' + '.'.join(('255', '255', '0', '0')))), [])


def run(*args):
    return subprocess.run([sys.executable, *args], capture_output=True, text=True, cwd=ROOT, timeout=300)


@unittest.skipUnless(admin_ok(), 'BENCH_DB_TESTS=1 not set, or no MariaDB admin access, or PyMySQL missing')
class MapLines(unittest.TestCase):
    """No line of the map may be lost from one version to the next; a port that gets a better name is not a loss."""

    def test_renamed_port_is_not_a_lost_line(self):
        from run_snapshot import lines_moved

        lost = {'device:1 XGE1/0/1 <-> external:9 00:16:3e:00:00:01', 'device:1 GE1/0/2 <-> device:3 GE1/0/4'}
        added = {'device:1 XGE1/0/1 <-> external:9 vmnic2', 'device:1 GE1/0/7 <-> device:4 GE1/0/4'}
        self.assertEqual(
            lines_moved(lost, added),
            ({'device:1 GE1/0/2 <-> device:3 GE1/0/4'}, {'device:1 GE1/0/7 <-> device:4 GE1/0/4'}),
        )


class SnapshotOfTheBench(unittest.TestCase):
    """The bench database is renamed like a real site, exported, checked, loaded again and collected."""

    @classmethod
    def setUpClass(cls):
        import run_legacy

        cls.tmp = tempfile.mkdtemp()
        r = run(os.path.join(ROOT, 'bench', 'run_engine.py'), '--out', os.path.join(cls.tmp, 'engine'), '--keep')
        assert r.returncode == 0, r.stdout + r.stderr
        cls.site = re.search(r'temporary folder kept: (\S+)', r.stdout).group(1)
        db = run_legacy.DB_NAME
        run_legacy.admin(
            "UPDATE devices SET sysName = REPLACE(sysName, 'sw-hq', 'sw-montvalon'), "
            "hostname = REPLACE(hostname, 'sw-hq', 'sw-montvalon.lefevrier.lan'), sysContact = 'jean.garibaldo@example.com';"
            "UPDATE ports SET ifAlias = CONCAT('Bureau Beausoleil ', ifAlias, ' 100.64.4.9') WHERE ifAlias <> '';"
            "UPDATE locations SET location = CONCAT('12 rue Quatrevents, ', location);"
            "UPDATE links SET remote_hostname = REPLACE(remote_hostname, 'sw-hq', 'sw-montvalon');"
            # cases met on a real server: a site word also in a vendor name (public registry) and in an OS or MIB
            # name kept as it is; link-local and 0.x addresses in a technical text
            "UPDATE devices SET sysName = 'sw-europa-1', os = 'europaos' WHERE device_id = 12;"
            "UPDATE vendor_ouis SET vendor = 'Europa Embedded Kft.' WHERE oui = '00163a';"
            "UPDATE state_indexes SET state_name = 'EUROPA-MIB::europaStatus' LIMIT 1;"
            f"UPDATE sensors SET sensor_oid = CONCAT(sensor_oid, '.{SCOPE}'), sensor_index = 'noAddFree.{SCOPE}' LIMIT 2;"
            f"UPDATE ports SET ifDescr = CONCAT(ifDescr, ' {LINK_LOCAL} {ZERO_NET}') WHERE port_id = 1;",
            db,
        )
        with open(os.path.join(cls.site, 'engine.conf'), encoding='utf-8') as f:
            conf = f.read().replace('^sw-hq', '^sw-montvalon').replace('Bench Organisation', 'Ville de Garibaldo')
        with open(os.path.join(cls.site, 'engine.conf'), 'w', encoding='utf-8') as f:
            f.write(conf)
        cls.words = os.path.join(cls.tmp, 'words.local')
        with open(cls.words, 'w', encoding='utf-8') as f:
            f.write('\n'.join(REAL) + '\n')
        cls.file = os.path.join(cls.tmp, 'snapshot.json.gz')
        r = run(
            os.path.join(ROOT, 'tools', 'anonymised-snapshot.py'), 'export', '--librenms-dir',
            os.path.join(cls.site, 'librenms'), '--account-file', '', '--conf', os.path.join(cls.site, 'engine.conf'),
            '--var-dir', cls.site, '--key-file', os.path.join(cls.tmp, 'key'), '--out', cls.file,
            '--forbidden', cls.words,
        )  # fmt: skip
        cls.export = r
        assert r.returncode == 0, r.stdout + r.stderr
        cls.out = os.path.join(cls.tmp, 'out')
        cls.load = run(os.path.join(ROOT, 'bench', 'run_snapshot.py'), '--snapshot', cls.file, '--out', cls.out,
                       '--forbidden', cls.words)  # fmt: skip

    @classmethod
    def tearDownClass(cls):
        shutil.rmtree(cls.tmp, ignore_errors=True)
        shutil.rmtree(cls.site, ignore_errors=True)

    def test_no_real_word_and_shape_kept(self):
        with gzip.open(self.file, 'rt', encoding='utf-8') as f:
            text = f.read()
        for w in REAL + ['jean.']:
            self.assertNotIn(w, text.lower())
        s = json.loads(text)
        self.assertEqual(len(s['tables']['devices']['rows']), 29)
        self.assertIn('ENTITY = HQ ; ^sw-', s['librepulse_conf'])
        self.assertEqual(snap.check(s, REAL), [])
        self.assertNotIn('europa-1', text)  # the site word is replaced in names...
        self.assertIn('Europa Embedded', text)  # ...not in the public vendor registry
        self.assertNotIn(SCOPE, text)  # address at the end of an OID replaced

    def test_engine_runs_on_the_copy(self):
        self.assertEqual(self.load.returncode, 0, self.load.stdout + self.load.stderr)
        with open(os.path.join(self.out, 'checks.json'), encoding='utf-8') as f:
            checks = json.load(f)
        self.assertEqual(checks['contract_errors'], [])
        self.assertEqual(checks['summary']['switches'], 7)
        with open(os.path.join(self.out, 'data', 'switches.json'), encoding='utf-8') as f:
            sw = json.load(f)
        hq = [s['name'] for s in sw['switches'] if s['entity'] == 'HQ']
        self.assertEqual(len(hq), 2, 'the renamed entity rule still finds its switches')

    def test_refused_when_a_forbidden_word_is_there(self):
        bad = os.path.join(self.tmp, 'bad.local')
        with open(bad, 'w', encoding='utf-8') as f:
            f.write('switch\n')  # a word that is of course still there
        r = run(os.path.join(ROOT, 'tools', 'anonymised-snapshot.py'), 'check', self.file, '--forbidden', bad)
        self.assertEqual(r.returncode, 1)


if __name__ == '__main__':
    unittest.main(verbosity=1)
