"""test_foundations.py - pure tests of the foundations (no database): anomalies, settings, schema report, code rules,
data contract.

micasama - GPL-3.0-or-later
"""

import ast
import json
import os
import sys
import tempfile
import unittest
from unittest import mock

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.dont_write_bytecode = True
sys.path.insert(0, ROOT)

from librepulse import CONTRACT_VERSION, config  # noqa: E402
from librepulse.anomalies import AnomalyLog, Severity  # noqa: E402
from librepulse.librenms import ConfigurationError, Database, DatabaseUnavailable, database, settings  # noqa: E402
from librepulse.librenms.schema import FEATURES, TABLES, SchemaReport, identifier  # noqa: E402
from librepulse.sources import inputs, memory  # noqa: E402

PACKAGE = os.path.join(ROOT, 'librepulse')
CONTRACT = os.path.join(ROOT, 'contract')


def full_columns():
    return {t.name: set(t.columns) for t in TABLES}


class Anomalies(unittest.TestCase):
    def test_merge_count_and_worst(self):
        clock = iter([100, 160, 200]).__next__
        log = AnomalyLog(clock=clock)
        log.warning('snmp.timeout', 'no answer', source='snmp', device_id=3)
        log.error('snmp.timeout', 'still no answer', source='snmp', device_id=3)
        log.info('memory.reset', 'empty file', source='memory', subject='arp')
        self.assertEqual(len(log), 2)
        a = next(iter(log))
        self.assertEqual(
            (a.code, a.count, a.severity, a.first_seen, a.last_seen), ('snmp.timeout', 2, Severity.ERROR, 100, 160)
        )
        self.assertEqual(log.worst(), Severity.ERROR)
        json.dumps(log.to_list())

    def test_empty(self):
        self.assertIsNone(AnomalyLog().worst())


class DamagedFiles(unittest.TestCase):
    """A file of the wrong shape never stops the collection: its good entries are kept, the rest is ignored."""

    def write(self, content):
        with tempfile.NamedTemporaryFile(delete=False) as f:
            f.write(content)
        self.addCleanup(os.remove, f.name)
        return f.name

    def test_corrections(self):
        for wrong in (5, 'x', [None], [], None):
            path = self.write(json.dumps(dict(devices=wrong, naming_patterns={'cam-#': 'camera'})).encode())
            self.assertEqual(inputs.corrections(path, AnomalyLog()), ({}, {'cam-#': 'camera'}), wrong)
            path = self.write(json.dumps(dict(devices={}, naming_patterns=wrong)).encode())
            self.assertEqual(inputs.corrections(path, AnomalyLog()), ({}, {}), wrong)

    def test_brands_written_by_hand(self):
        with tempfile.TemporaryDirectory() as d:
            path = os.path.join(d, 'corrections.json')
            self.assertEqual(inputs.brands(path), set())
            devices = {'00:11:22:33:44:55': {'name': 'x', 'brand': 'Ricoh'}, '00:11:22:33:44:56': ['bad']}
            with open(path, 'w', encoding='utf-8') as f:
                json.dump({'devices': devices, 'followed': {'12': {'brand': 'Dell'}, '13': {'name': 'y'}}}, f)
            self.assertEqual(inputs.brands(path), {'Ricoh', 'Dell'})
            # a device with a brand and no type is still recognised by the engine
            self.assertEqual(inputs.corrections(path, AnomalyLog())[0], {'001122334455': {'name': 'x', 'type': None}})
        with tempfile.TemporaryDirectory() as d:
            path = os.path.join(d, 'dns-settings.json')
            with open(path, 'w', encoding='utf-8') as f:
                json.dump({'servers': 12, 'networks': []}, f)
            self.assertEqual(inputs.dns_settings(path, AnomalyLog()), ([], {}))

    def test_traffic_memory(self):
        for wrong in (5, 'x', None, {}):
            folder, name = os.path.split(self.write(json.dumps(dict(points=wrong)).encode()))
            with mock.patch.dict(memory.CLEAN, {name: memory.CLEAN[memory.TRAFFIC]}):
                self.assertEqual(memory.Memory(folder, AnomalyLog()).load(name), {'points': []}, wrong)

    def test_settings_not_saved_as_utf8(self):
        text = 'ORGANISATION = Médiathèque\nUNUSED_DAYS = 90\n'
        for encoding, codes in (('utf-8', []), ('utf-8-sig', []), ('cp1252', ['config.encoding'])):
            log = AnomalyLog()
            c = config.load(self.write(text.encode(encoding)), log)
            self.assertEqual(c, config.parse(text, AnomalyLog()), encoding)
            self.assertEqual([a.code for a in log], codes)
        config.load(self.write(b'\xff\xfe\x00\x81'), AnomalyLog())  # not text at all: defaults, no crash


class WatchedPorts(unittest.TestCase):
    """Ports chosen in the common settings and by each account (3.2): the engine keeps the traffic of all of them."""

    def test_the_choices_of_every_account_are_kept(self):
        with tempfile.TemporaryDirectory() as folder:
            users = os.path.join(folder, 'users')
            os.mkdir(users)

            def write(path, doc):
                with open(os.path.join(folder, path), 'w', encoding='utf-8') as f:
                    f.write(doc if isinstance(doc, str) else json.dumps(doc))

            write('settings.json', {'values': {'watched_ports': ['1|10']}})
            write('users/1.json', {'prefs': {'watched_ports': ['1|10', '2|20', 'wrong', None]}})
            write('users/2.json', {'prefs': {'watched_ports': ['3|30']}})
            write('users/3.json', {'prefs': []})
            write('users/4.json', '{ damaged')
            path, log = os.path.join(folder, 'settings.json'), AnomalyLog()
            self.assertEqual(inputs.watched_ports(path, log, users), {(1, 10), (2, 20), (3, 30)})
            self.assertEqual(inputs.watched_ports(path, log), {(1, 10)})
            self.assertEqual(inputs.watched_ports(path, log, os.path.join(folder, 'none')), {(1, 10)})
            many = [[f'{u}|{p}' for p in range(1, 400)] for u in range(5, 12)]
            for u, ports in zip(range(5, 12), many, strict=True):
                write(f'users/{u}.json', {'prefs': {'watched_ports': ports}})
            self.assertLessEqual(len(inputs.watched_ports(path, log, users)), inputs.MAX_WATCHED_PORTS)


class Settings(unittest.TestCase):
    def test_env_and_account(self):
        with tempfile.TemporaryDirectory() as d:
            with open(os.path.join(d, '.env'), 'w') as f:
                f.write(
                    '# LibreNMS\nAPP_KEY=x\nDB_HOST="db.example.org"\nDB_PORT=3307\nexport DB_DATABASE=\'lnms\'\n'
                    'DB_USERNAME=librenms\nDB_PASSWORD=s3cret=with=equals\n'
                )
            s = settings.load(d)
            self.assertEqual(
                (s.host, s.port, s.database, s.username, s.password),
                ('db.example.org', 3307, 'lnms', 'librenms', 's3cret=with=equals'),
            )
            self.assertNotIn('s3cret', repr(s) + s.describe())
            acc = os.path.join(d, 'account.conf')
            with open(acc, 'w') as f:
                f.write('DB_USERNAME=reader\n')  # incomplete: ignored
            self.assertEqual(settings.load(d, acc).username, 'librenms')
            with open(acc, 'a') as f:
                f.write('DB_PASSWORD=other\n')
            s = settings.load(d, acc)
            self.assertEqual((s.username, s.password), ('reader', 'other'))
            self.assertEqual(settings.load(d, os.path.join(d, 'missing.conf')).username, 'librenms')

    def test_missing_env(self):
        with tempfile.TemporaryDirectory() as d, self.assertRaises(ConfigurationError):
            settings.load(d)


@unittest.skipIf(database.pymysql is None, 'PyMySQL missing')
class MySqlAccount(unittest.TestCase):
    """MySQL 8 over TCP: without the `cryptography` package, the password goes through an encrypted connection."""

    NEEDED = RuntimeError(
        "'cryptography' package is required for sha256_password or caching_sha2_password auth methods"
    )

    def connect(self, *answers):
        with mock.patch.object(database.pymysql, 'connect', side_effect=answers) as connect:
            try:
                Database._open({'host': '127.0.0.1'})
            finally:
                self.calls = [sorted(c.kwargs) for c in connect.call_args_list]

    def test_plain_connection_first(self):
        self.connect(object())
        self.assertEqual(self.calls, [['host']])

    def test_encrypted_when_needed(self):
        self.connect(self.NEEDED, object())
        self.assertEqual(self.calls, [['host'], ['host', 'ssl']])

    def test_clear_message_when_impossible(self):
        with self.assertRaisesRegex(DatabaseUnavailable, 'python3-cryptography'):
            self.connect(self.NEEDED, self.NEEDED)


class Schema(unittest.TestCase):
    def test_full_schema_ok(self):
        r = SchemaReport(full_columns())
        self.assertEqual(r.status, 'ok')
        self.assertTrue(r.has('devices', 'display'))

    def test_degraded_and_off(self):
        cols = full_columns()
        cols['ports_fdb'].discard('updated_at')
        del cols['links']
        del cols['migrations']
        r = SchemaReport(cols)
        self.assertEqual(r.status, 'degraded')
        self.assertEqual(r.features['neighbours'].status, 'off')
        self.assertEqual(r.features['mac_tables'].status, 'degraded')
        self.assertEqual(r.features['mac_tables'].effects[0]['column'], 'ports_fdb.updated_at')
        self.assertFalse(r.has('ports_fdb', 'updated_at'))
        log = AnomalyLog()
        r.record(log)
        sev = {(a.subject, a.severity.value) for a in log}
        self.assertEqual(
            sev, {('neighbours', 'error'), ('librenms_version', 'info'), ('ports_fdb.updated_at', 'warning')}
        )
        self.assertIn('OFF', r.text())

    def test_blocking(self):
        cols = full_columns()
        cols['devices'].discard('sysName')
        r = SchemaReport(cols)
        self.assertEqual(r.status, 'blocking')
        log = AnomalyLog()
        r.record(log)
        self.assertEqual(log.worst(), Severity.FATAL)

    def test_only_declared_identifiers(self):
        self.assertEqual(identifier('ports', 'ifName'), '`ifName`')
        with self.assertRaises(KeyError):
            identifier('ports', 'ifName`; DROP TABLE ports; --')
        with self.assertRaises(KeyError):
            SchemaReport(full_columns()).has('devices', 'password')

    def test_every_table_serves_a_feature(self):
        ids = {f.id for f in FEATURES}
        self.assertTrue(all(t.feature in ids for t in TABLES))
        self.assertEqual(sum(f.core for f in FEATURES), 1)


class CodeRules(unittest.TestCase):
    """Rules of the new code that a linter will also enforce (step 5)."""

    def sources(self):
        for d, _, names in os.walk(PACKAGE):
            for n in names:
                if n.endswith('.py'):
                    p = os.path.join(d, n)
                    with open(p, encoding='utf-8') as f:
                        yield os.path.relpath(p, ROOT), f.read()

    def test_no_broad_except(self):
        for path, text in self.sources():
            for node in ast.walk(ast.parse(text)):
                if isinstance(node, ast.ExceptHandler):
                    names = (
                        [
                            n.id if isinstance(n, ast.Name) else getattr(n, 'attr', '')
                            for n in (node.type.elts if isinstance(node.type, ast.Tuple) else [node.type])
                        ]
                        if node.type is not None
                        else ['<bare>']
                    )
                    for n in names:
                        self.assertNotIn(n, ('Exception', 'BaseException', '<bare>'), f'{path}:{node.lineno}')

    def test_no_subprocess_sql(self):
        # the engine only runs `lnms snmp:walk` (sources/snmp.py) and `lnms config:get` (librenms_config.py):
        # never a database client. The server tasks (librepulse/server/) run fixed commands: systemctl, discovery and
        # maintenance.py commands of LibreNMS, openssl, git, logger.
        allowed = (
            os.path.join('librepulse', 'sources', 'snmp.py'),
            os.path.join('librepulse', 'sources', 'librenms_config.py'),
            os.path.join('librepulse', 'server', 'status.py'),
            os.path.join('librepulse', 'server', 'certificate.py'),
            os.path.join('librepulse', 'server', 'tasks.py'),
            os.path.join('librepulse', 'server', 'maintenance.py'),
        )
        for path, text in self.sources():
            self.assertNotIn("'mysql'", text, path)
            if path not in allowed:
                self.assertNotIn('import subprocess', text, path)

    def test_sql_values_are_parameters(self):
        """In the query layer, an f-string may only splice identifiers and fragments built from declared names:
        never a call like int(...), str(...) or a variable named like a value."""
        path = os.path.join(PACKAGE, 'librenms', 'queries.py')
        with open(path, encoding='utf-8') as f:
            tree = ast.parse(f.read())
        allowed = {'_columns', '_switch_filter', 'placeholders', 'identifier', 'join'}
        allowed_names = {
            'age',
            'where',
            'join',
            'ips',
            'seen',
            'cols',
            'extra',
            'deleted',
            'ignore',
            'window',
            'state_cols',
            'order',
            'prefix',
            'ident',
            'c',
            'alias',
            'name',
            'reachable_only',
        }
        for node in ast.walk(tree):
            if isinstance(node, ast.JoinedStr):
                for v in node.values:
                    if not isinstance(v, ast.FormattedValue):
                        continue
                    e = v.value
                    if isinstance(e, ast.Call):
                        fn = e.func.attr if isinstance(e.func, ast.Attribute) else getattr(e.func, 'id', '')
                        self.assertIn(fn, allowed, f'queries.py:{node.lineno}')
                    elif isinstance(e, ast.Name):
                        self.assertIn(e.id, allowed_names, f'queries.py:{node.lineno}')


class Contract(unittest.TestCase):
    """The data contract: one JSON Schema per document, the same version everywhere, examples that validate."""

    def test_version_everywhere(self):
        with open(os.path.join(ROOT, 'docs', 'data-contract.md'), encoding='utf-8') as f:
            self.assertIn(f'Version {CONTRACT_VERSION}', f.read())
        schemas = sorted(
            n
            for n in os.listdir(os.path.join(CONTRACT, 'schemas'))
            if n.endswith('.schema.json') and n != 'common.schema.json'
        )
        self.assertTrue(schemas)
        major = CONTRACT_VERSION.split('.')[0]
        for n in schemas:
            with open(os.path.join(CONTRACT, 'schemas', n), encoding='utf-8') as f:
                s = json.load(f)
            self.assertIn(f'/v{major}/', s['$id'], n)
            self.assertTrue(os.path.exists(os.path.join(CONTRACT, 'examples', n.replace('.schema', ''))), n)
            # any 1.x document stays valid (since 1.1.0): an older engine or page wrote it
            self.assertRegex(CONTRACT_VERSION, s['properties']['contract_version']['pattern'], n)
            self.assertRegex(f'{major}.0.0', s['properties']['contract_version']['pattern'], n)

    def test_examples_validate(self):
        try:
            import jsonschema
        except ImportError:
            self.skipTest('jsonschema not installed (development only)')
        sdir, edir = os.path.join(CONTRACT, 'schemas'), os.path.join(CONTRACT, 'examples')
        store = {}
        for n in os.listdir(sdir):
            with open(os.path.join(sdir, n), encoding='utf-8') as f:
                s = json.load(f)
            store[s['$id']] = s
        registry = None
        try:
            from referencing import Registry, Resource

            registry = Registry().with_resources((k, Resource.from_contents(v)) for k, v in store.items())
        except ImportError:
            pass
        examples = sorted(os.listdir(edir))
        self.assertTrue(examples)
        for n in examples:
            with open(os.path.join(edir, n), encoding='utf-8') as f:
                doc = json.load(f)
            schema = store[f'https://micasama.github.io/librepulse/contract/v1/{n.replace(".json", ".schema.json")}']
            cls = jsonschema.validators.validator_for(schema)
            cls.check_schema(schema)
            v = cls(schema, registry=registry) if registry else cls(schema)
            errors = sorted(v.iter_errors(doc), key=lambda e: list(e.path))
            self.assertFalse(errors, f'{n}: ' + '; '.join(f'{list(e.path)}: {e.message}' for e in errors[:5]))


class TestDetectionPage(unittest.TestCase):
    """docs/DETECTION.md says the thresholds in words: one that changes in the code must change there."""

    def test_thresholds(self):
        from librepulse.analysis import equipment, health, loops, network_health, printers, programs, spanning_tree, ups

        with open(os.path.join(ROOT, 'docs', 'DETECTION.md'), encoding='utf-8') as f:
            text = ' '.join(f.read().split())
        quiet = round(loops.QUIET_SHARE * loops.DEFAULT_THRESHOLD)
        for said in (
            f'{loops.DEFAULT_THRESHOLD:,} paquets par seconde ou plus, et au moins {loops.USUAL_RATIO} fois'.replace(
                ',', ' ', 1
            ),
            f'{quiet} paquets par seconde ou plus, et au moins {loops.QUIET_RATIO} fois',
            f'{loops.JUMP_FLOOR} paquets par seconde ou plus, et au moins {loops.JUMP_RATIO} fois',
            f'remis en service {loops.FLAPPING_PER_DAY} fois en 24 heures',
            f'au moins {spanning_tree.MIN_PER_HOUR} changements par heure en moyenne, et au moins '
            f'{spanning_tree.MOVING} changements dans {round(spanning_tree.MOVING_SHARE * 10)} heures sur 10',
            f'{spanning_tree.MIN_HOURS} heures de relevés',
            f'{network_health.TOPOLOGY_SOME} par jour, « à améliorer » ; {network_health.TOPOLOGY_MANY} par jour, « à corriger »',
            f'ports à {network_health.OUTAGES_PER_DAY} coupures ou plus',
            f'au moins {network_health.SPEED_MIN_DAYS} jours de journal',
            f'jamais changé de vitesse en {network_health.SPEED_DAYS} jours',
            f'priorité d\'usine, {network_health.DEFAULT_PRIORITY}',
            f"si elle est d'au moins {health.PLAUSIBLE_TEMPERATURE_LIMIT} °C, sinon {health.DEFAULT_TEMPERATURE[1]} °C",
            f'jamais sous {health.DEFAULT_TEMPERATURE[0]} °C',
            '| Processeur | {} % | {} % |'.format(*health.CPU_THRESHOLDS),
            '| Mémoire | {} % | {} % |'.format(*health.MEMORY_THRESHOLDS),
            f'une phase à {ups.LOAD_LIMIT} % ou plus',
            f'| {equipment.VOLUME_WARNING} % | orange, rouge à {equipment.VOLUME_CRITICAL} % |',
            f"{equipment.ENDURANCE_LOW} % d'écritures restantes",
            f'| Toner | {printers.LOW} % ou moins',
            f'absent depuis {programs.DEFAULT_MINUTES} minutes ({programs.MINUTES[0]} à {programs.MINUTES[-1]} au choix)',
        ):
            with self.subTest(said=said):
                self.assertIn(said, text)


if __name__ == '__main__':
    unittest.main()
