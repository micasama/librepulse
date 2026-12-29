"""test_tasks.py - the server tasks without a server: requests done or refused, state of the services from systemctl
answers, certificate fields, backups, restarts by root, import of the settings exported from 2.10. Temporary folders,
fake command runner, no network, no database.

micasama - GPL-3.0-or-later
"""

import contextlib
import gzip
import io
import json
import os
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
import time
import unittest
from unittest import mock

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, ROOT)
from librepulse import collector, config  # noqa: E402
from librepulse.anomalies import AnomalyLog  # noqa: E402
from librepulse.server import (  # noqa: E402
    backup,
    certificate,
    files,
    lnms,
    maintenance,
    restarts,
    settings_import,
    status,
    system_logs,
    tasks,
)
from librepulse.sources import feeds  # noqa: E402

NOW = 1797200000


class Runner:
    """Fake command runner: answers by the first words of the command, records every command."""

    def __init__(self, answers):
        self.answers = answers
        self.calls = []

    def __call__(self, cmd):
        self.calls.append(cmd)
        for prefix, answer in self.answers.items():
            if ' '.join(cmd).startswith(prefix):
                return answer(cmd) if callable(answer) else answer
        return 1, ''


UNITS = (
    'nginx.service loaded active running A high performance web server\n'
    'php8.4-fpm.service loaded failed failed The PHP FastCGI Process Manager\n'
    'mariadb.service loaded active running MariaDB\n'
    'cron.service loaded active running cron\n'
    'rrdcached.service loaded inactive dead rrdcached\n'
)
SHOW = 'Id=nginx.service\nActiveEnterTimestamp=@1797100000\n\nId=php8.4-fpm.service\nActiveEnterTimestamp=\n'


class Folders(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.tmp)
        self.conf_file = os.path.join(self.tmp, 'librepulse.conf')
        lines = [f'{k} = {os.path.join(self.tmp, k.lower())}' for k in config.DEFAULT_PATHS if k != 'ACCOUNT_FILE']
        with open(self.conf_file, 'w', encoding='utf-8') as f:
            f.write('\n'.join(lines + [f"ACCOUNT_FILE = {os.path.join(self.tmp, 'account.env')}"]) + '\n')
        self.conf = config.load(self.conf_file, AnomalyLog())
        for k, p in self.conf.paths.items():
            if k.endswith('_DIR'):
                os.makedirs(p, exist_ok=True)

    def request(self, rid, action, args=None, user='admin'):
        path = os.path.join(self.conf.paths['REQUESTS_DIR'], f'{rid}.json')
        with open(path, 'w', encoding='utf-8') as f:
            json.dump(dict(id=rid, action=action, args=args or {}, user=user, requested_at=NOW - 30), f)
        return path


class Settings(unittest.TestCase):
    def test_new_keys(self):
        log = AnomalyLog()
        c = config.parse(
            'DATA_DIR = /srv/data/\nRESTART_SERVICES = no\nBACKUP_DAYS = 900\nCERTIFICATE_URL = https://nms.example.org\n'
            'STATE_DIR = relative\nCERTIFICATE_URL = http://nms.example.org\n',
            log,
        )
        self.assertEqual(
            (c.paths['DATA_DIR'], c.restart_services, c.backup_days, c.certificate_url),
            ('/srv/data', False, 365, 'https://nms.example.org'),
        )
        self.assertEqual(c.paths['STATE_DIR'], config.DEFAULT_PATHS['STATE_DIR'])
        self.assertEqual(len(log.to_list()), 2)

    def test_example_is_valid(self):
        log = AnomalyLog()
        config.load(os.path.join(ROOT, 'config', 'librepulse.conf.example'), log)
        self.assertEqual(log.to_list(), [])


class Status(unittest.TestCase):
    def test_services(self):
        run = Runner({'systemctl list-units': (0, UNITS), 'systemctl show': (0, SHOW)})
        checks = {c['id']: c for c in status.service_checks(run, True, True)}
        self.assertEqual((checks['web_server']['state'], checks['web_server']['values']['since']), ('ok', 1797100000))
        self.assertEqual(
            (checks['php_fpm']['state'], checks['php_fpm']['code'], checks['php_fpm']['restartable']),
            ('critical', 'failed', True),
        )
        self.assertEqual((checks['rrdcached']['state'], checks['rrdcached']['restartable']), ('warning', True))
        self.assertNotIn('redis', checks)  # optional and absent: left out
        self.assertFalse(status.service_checks(run, False, True)[1]['restartable'])

    def test_needed_service_absent_and_remote_database(self):
        run = Runner(
            {'systemctl list-units': (0, 'nginx.service loaded active running x\n'), 'systemctl show': (0, '')}
        )
        checks = {c['id']: c for c in status.service_checks(run, True, False)}
        self.assertEqual(checks['php_fpm']['code'], 'absent')
        self.assertEqual(checks['database']['code'], 'remote')

    def test_without_systemd(self):
        self.assertEqual(
            [c['id'] for c in status.service_checks(Runner({'systemctl': (-1, '')}), True, True)], ['services']
        )

    def test_cron_is_never_restartable(self):
        self.assertIsNone(status.RESTARTABLE.match('cron.service'))
        self.assertIsNone(status.RESTARTABLE.match('nginx.service\nx'))
        self.assertTrue(status.RESTARTABLE.match('php8.4-fpm.service'))

    def test_every_check_and_code_has_its_words(self):
        """Ids and codes written by status.py exist in the texts of the interface (both languages)."""
        with open(os.path.join(ROOT, 'librepulse', 'server', 'status.py'), encoding='utf-8') as f:
            text = f.read()
        ids = set(re.findall(r"^    \('([a-z_]+)', '(?:system|librenms)'", text, re.M))
        ids |= set(re.findall(r"_check\('([a-z_]+)'", text)) | {'disk_data', 'disk_librenms'}
        codes = set(
            re.findall(
                r"'(running|starting|stopped|failed|absent|remote|no_systemd|unreachable|on_time|late|stale|"
                r"active|version|present|never|age|days_left|error|not_https|used)'",
                text,
            )
        )
        for lang in ('en', 'fr'):
            with open(os.path.join(ROOT, 'ui', 'i18n', f'{lang}.json'), encoding='utf-8') as f:
                words = json.load(f)['server']
            self.assertLessEqual(ids, set(words['check']), lang)
            self.assertLessEqual(codes, set(words['code']), lang)


class Certificate(unittest.TestCase):
    def test_fields(self):
        text = (
            'subject=CN = nms.example.org\nissuer=CN = Example CA\nnotBefore=Jan  1 00:00:00 2026 GMT\n'
            'notAfter=Mar 10 12:00:00 2027 GMT\n        X509v3 Subject Alternative Name: \n'
            '            DNS:nms.example.org, DNS:nms, IP Address:10.98.0.5\n'
        )
        f = certificate.parse_x509_text(text)
        self.assertEqual(
            (f['subject'], f['issuer'], f['names']),
            ('CN = nms.example.org', 'CN = Example CA', ['nms.example.org', 'nms', '10.98.0.5']),
        )
        self.assertEqual(
            f['not_after'] - f['not_before'], (31 + 28 + 31 + 365 - 22) * 86400 + 12 * 3600 + 22 * 86400 - 22 * 86400
        )

    def test_state(self):
        self.assertEqual(certificate.state(dict(error='', days_left=200, old_tls=[])), 'ok')
        self.assertEqual(certificate.state(dict(error='', days_left=200, old_tls=['TLSv1'])), 'warning')
        self.assertEqual(certificate.state(dict(error='', days_left=20, old_tls=[])), 'warning')
        self.assertEqual(certificate.state(dict(error='', days_left=3, old_tls=[])), 'critical')
        self.assertEqual(certificate.state(dict(error='connection: refused', days_left=None)), 'critical')
        self.assertEqual(certificate.state(dict(error='not_https', days_left=None)), 'unknown')

    def test_not_https(self):
        self.assertEqual(certificate.check('http://nms.example.org')['error'], 'not_https')


class Backups(Folders):
    def test_create_list_prune(self):
        p = self.conf.paths
        with open(os.path.join(self.tmp, 'account.env'), 'w') as f:
            f.write('DB_PASSWORD=never-in-a-backup\n')
        with open(os.path.join(p['DATA_DIR'], 'corrections.json'), 'w') as f:
            f.write('{}')
        with open(os.path.join(p['STATE_DIR'], 'arp.json'), 'w') as f:
            f.write('{}')
        os.symlink('/etc/passwd', os.path.join(p['STATE_DIR'], 'link.json'))
        os.makedirs(p['USERS_DIR'], exist_ok=True)
        with open(os.path.join(p['USERS_DIR'], '7.json'), 'w') as f:
            f.write('{}')
        for day in range(1, 5):
            backup.create(self.conf_file, p, NOW + day * 86400, 3, 'test')
        names = [b['file'] for b in backup.listing(p['BACKUP_DIR'])]
        self.assertEqual(len(names), 3)
        with tarfile.open(os.path.join(p['BACKUP_DIR'], names[0])) as tar:
            members = tar.getnames()
            content = b''.join(tar.extractfile(m).read() for m in tar.getmembers() if m.isfile())
        self.assertEqual(
            sorted(members),
            ['backup.json', 'data/corrections.json', 'etc/librepulse.conf', 'state/arp.json', 'users/7.json'],
        )
        self.assertNotIn(b'never-in-a-backup', content)
        self.assertFalse(backup.remove(p['BACKUP_DIR'], '../librepulse.conf'))
        self.assertTrue(backup.remove(p['BACKUP_DIR'], names[0]))


class Tasks(Folders):
    def context(self, **kw):
        return tasks.Context(
            conf=self.conf,
            config_file=self.conf_file,
            now=lambda: NOW,
            run=Runner({'systemctl list-units': (0, UNITS), 'systemctl show': (0, SHOW)}),
            check_certificate=lambda url: dict(url=url, checked_at=NOW, error='', days_left=99, old_tls=[]),
            **kw,
        )

    def server_document(self):
        with open(os.path.join(self.conf.paths['DATA_DIR'], 'server.json'), encoding='utf-8') as f:
            return json.load(f)

    def test_requests(self):
        ran = []
        ctx = self.context(
            collect=lambda: ran.append('collect') or 0,
            ptr=lambda ip, server: 'pc-1.example.org' if server == '10.98.0.53' else None,
            system_lookup=lambda ip: '',
        )
        with open(os.path.join(self.conf.paths['STATE_DIR'], 'arp.json'), 'w') as f:
            json.dump({'001122334455': ['10.98.1.20', NOW], '001122334466': ['10.98.2.20', NOW]}, f)
        files.write_json(
            os.path.join(self.conf.paths['DATA_DIR'], 'dns-settings.json'),
            dict(servers=[dict(ip='10.98.0.53', name='main', replicas=['10.98.0.54'])], networks={}),
        )
        self.request('20261213-100000-00000001', 'collect', user='someone')
        self.request('20261213-100001-00000002', 'dns_test', {'network': '10.98.1.0/24'})
        self.request('20261213-100002-00000003', 'drop_tables')
        self.request('20261213-100003-00000004', 'delete_backup', {'file': '../../etc/passwd'})
        self.request('20261213-100004-00000005', 'restart', {'unit': 'nginx.service'})
        self.request('20261213-100005-00000006', 'dns_check')
        with open(os.path.join(self.conf.paths['REQUESTS_DIR'], '20261213-100006-00000007.json'), 'w') as f:
            f.write('not json')
        self.assertEqual(
            tasks.run(self.context(**{k: getattr(ctx, k) for k in ('collect', 'ptr', 'system_lookup')})), 0
        )
        self.assertEqual(ran, ['collect'])
        left = os.listdir(self.conf.paths['REQUESTS_DIR'])
        self.assertEqual(left, ['20261213-100004-00000005.json'], 'restarts are left for root')
        doc = self.server_document()
        states = {r['id'][-1]: (r['action'], r['state']) for r in doc['requests']}
        self.assertEqual(
            states,
            {
                '1': ('collect', 'done'),
                '2': ('dns_test', 'done'),
                '3': ('invalid', 'refused'),
                '4': ('delete_backup', 'refused'),
                '5': ('restart', 'pending'),
                '6': ('dns_check', 'done'),
                '7': ('invalid', 'refused'),
            },
        )
        test = doc['dns_tests'][0]
        self.assertEqual(
            (test['network'], test['addresses'], test['advice']), ('10.98.1.0/24', ['10.98.1.20'], '10.98.0.53')
        )
        self.assertEqual([a['state'] for r in test['results'] for a in r['answers']], ['real', 'none'])
        self.assertEqual(
            [(r['role'], r['answered']) for r in doc['dns_check']['results']], [('main', True), ('replica', False)]
        )
        self.assertEqual(len(doc['backups']), 1, 'daily backup made')
        self.assertEqual(doc['certificate'], None, 'no https address: no certificate shown')
        self.assertEqual(
            {c['id'] for c in doc['checks']} >= {'web_server', 'php_fpm', 'collect', 'backup', 'librenms_database'},
            True,
        )

    def test_a_request_that_goes_wrong(self):
        def broken():
            raise ValueError('nobody expected this')

        self.request('20261213-100000-00000001', 'collect')
        self.request('20261213-100001-00000002', 'backup')
        with contextlib.redirect_stderr(io.StringIO()):
            self.assertEqual(tasks.run(self.context(collect=broken)), 0)
        requests = {r['action']: (r['state'], r['message']) for r in self.server_document()['requests']}
        self.assertEqual(requests['collect'], ('failed', 'ValueError: nobody expected this'))
        self.assertEqual(requests['backup'][0], 'done')

    def test_programs_read_again(self):
        servers = {7: dict(type='server', os='windows', version='Server 2022'), 8: dict(type='network', os='ios')}
        lnms = mock.Mock()
        lnms.enabled_device_ids = lambda ids: [i for i in ids if i in servers]
        lnms.device = servers.get
        walk = mock.Mock(status='ok', text='| .1.3.6.1.4.1.77.1.2.3.1.3.3.68.78.83 | 1 |\n')
        for n, device_id in enumerate((7, 8, 9, 'x')):
            self.request(f'20261213-10000{n}-0000000{n}', 'programs_read', {'device_id': device_id})
        with (
            mock.patch.object(tasks, '_open_librenms', lambda ctx: lnms),
            mock.patch.object(tasks.Snmp, 'walk', lambda *a: walk),
            mock.patch.object(tasks, 'write_server_document', lambda ctx, history: self.history.extend(history)),
        ):
            self.history = []
            self.assertEqual(tasks.run(self.context()), 0)
        states = {r['id'][-1]: (r['state'], r['message']) for r in self.history}
        self.assertEqual(states['0'], ('done', 'ok: 1 names'))
        self.assertEqual([states[i][0] for i in '123'], ['refused'] * 3)
        with open(os.path.join(self.conf.paths['DATA_DIR'], 'programs', '7.json'), encoding='utf-8') as f:
            doc = json.load(f)
        self.assertEqual((doc['document'], doc['services']), ('programs', [dict(name='DNS', running=True)]))
        self.assertEqual(os.listdir(os.path.join(self.conf.paths['DATA_DIR'], 'programs')), ['7.json'])

    def test_dns_test_of_every_network(self):
        with open(os.path.join(self.conf.paths['STATE_DIR'], 'arp.json'), 'w') as f:
            json.dump({'001122334455': ['10.98.1.20', NOW], '001122334466': ['10.98.2.20', NOW]}, f)
        files.write_json(
            os.path.join(self.conf.paths['DATA_DIR'], 'dns-settings.json'),
            dict(servers=[dict(ip='10.98.0.53', name='main', replicas=[])], networks={}),
        )
        files.write_json(
            os.path.join(self.conf.paths['DATA_DIR'], 'networks.json'),
            dict(
                networks=[
                    dict(network='10.98.1.0/24', devices=3),
                    dict(network='10.98.2.0/24', devices=5),
                    dict(network='10.98.3.0/24', devices=0),
                    dict(network='10.98.4.0/24', devices=2),
                ]
            ),
        )
        self.request('20261213-100001-00000002', 'dns_test', {'network': 'all'})
        ctx = self.context(ptr=lambda ip, server: None, system_lookup=lambda ip: '')
        self.assertEqual(tasks.run(ctx), 0)
        doc = self.server_document()
        self.assertEqual(doc['requests'][0]['state'], 'done')
        self.assertIn('2 networks tested, 2 where no declared server answers', doc['requests'][0]['message'])
        self.assertEqual(sorted(x['network'] for x in doc['dns_tests']), ['10.98.1.0/24', '10.98.2.0/24'])

    def test_document_validates(self):
        try:
            import jsonschema
        except ImportError:
            self.skipTest('jsonschema not installed (development only)')
        self.request('20261213-100000-00000001', 'backup')
        tasks.run(self.context())
        from referencing import Registry, Resource

        schemas = os.path.join(ROOT, 'contract', 'schemas')
        store = {}
        for n in os.listdir(schemas):
            with open(os.path.join(schemas, n), encoding='utf-8') as f:
                s = json.load(f)
            store[s['$id']] = Resource.from_contents(s)
        registry = Registry().with_resources(store.items())
        schema = store['https://micasama.github.io/librepulse/contract/v1/server.schema.json'].contents
        jsonschema.Draft202012Validator(schema, registry=registry).validate(self.server_document())

    def test_lock(self):
        import fcntl

        with open(os.path.join(self.conf.paths['STATE_DIR'], 'tasks.lock'), 'a') as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            self.assertEqual(tasks.run(self.context()), 4)


class DeviceCatalogue(Folders):
    """The catalogue of the ports, from an address or from a file of the page."""

    def packed(self, date='2030-01-02'):
        models = [['TZ570', '', 1, 1, 0, [['rj45', 'X0,X1']]]]
        doc = dict(format=1, date=date, origin='test', makers={'SonicWall': models})
        return gzip.compress(json.dumps(doc).encode())

    def run_tasks(self, answer=None):
        asked = []

        class Reader:
            def __init__(self, proxy):
                asked.append(proxy)

            def get(self, url, etag='', limit=0):
                asked.append(url)
                if isinstance(answer, Exception):
                    raise answer
                return answer, ''

        ctx = Tasks.context(self)
        ctx.reader = Reader
        self.assertEqual(tasks.run(ctx), 0)
        with open(os.path.join(self.conf.paths['DATA_DIR'], 'server.json'), encoding='utf-8') as f:
            doc = json.load(f)
        return doc['catalogue'], [(r['state'], r['message']) for r in doc['requests']], asked

    def test_update(self):
        url = 'https://example.org/device-catalogue.json.gz'
        self.request('20261213-100000-00000001', 'catalogue_update', {'url': url})
        shown, requests, asked = self.run_tasks(self.packed())
        self.assertEqual(shown, dict(date='2030-01-02', count=1, origin='downloaded', url=url))
        self.assertEqual((requests, asked), ([('done', '1 models, 2030-01-02')], ['', url]))

    def test_update_refused(self):
        self.request('20261213-100000-00000001', 'catalogue_update', {'url': 'http://example.org/x'})
        shown, requests, asked = self.run_tasks(self.packed())
        self.assertEqual((shown['origin'], requests, asked), ('shipped', [('refused', 'address')], []))

    def test_update_fails(self):
        for n, (answer, code) in enumerate(
            ((feeds.FeedError('http', '404'), 'http'), (b'<html>', 'format'), (self.packed('2020-01-01'), 'older'))
        ):
            self.request(f'20261213-10000{n}-00000001', 'catalogue_update', {'url': 'https://example.org/x'})
            shown, requests, _ = self.run_tasks(answer)
            self.assertEqual((shown['origin'], shown['url']), ('shipped', 'https://example.org/x'))
            self.assertIn(('failed', code), requests)

    def test_import(self):
        name = f'catalogue-{"a" * 64}.gz'
        path = os.path.join(self.conf.paths['REQUESTS_DIR'], name)
        with open(path, 'wb') as f:
            f.write(self.packed())
        self.request('20261213-100000-00000001', 'catalogue_import', {'file': name})
        self.request('20261213-100001-00000002', 'catalogue_import', {'file': '../state/arp.json'})
        shown, requests, asked = self.run_tasks()
        self.assertEqual((shown['count'], shown['origin'], asked), (1, 'imported', []))
        self.assertEqual(sorted(requests), [('done', '1 models, 2030-01-02'), ('refused', 'format')])
        self.assertFalse(os.path.exists(path))


class Maintenance(Folders):
    """The LibreNMS commands of « Paramètres > Maintenance LibreNMS », with small scripts in place of LibreNMS."""

    def program(self, name, script):
        path = os.path.join(self.conf.paths['LIBRENMS_DIR'], name)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, 'w', encoding='utf-8') as f:
            f.write('#!/bin/sh\n' + script)
        os.chmod(path, 0o755)

    def ask(self, command, device_id=None):
        args = {'command': command} | ({} if device_id is None else {'device_id': device_id})
        self.request('20261213-100000-00000001', 'maintenance', args)
        ctx = Tasks.context(self)
        with mock.patch.object(tasks, '_is_enabled_switch', lambda ctx, i: i == 2):
            self.assertEqual(tasks.run(ctx), 0)
        history = files.read_json(os.path.join(self.conf.paths['STATE_DIR'], tasks.HISTORY))
        doc = files.read_json(os.path.join(self.conf.paths['DATA_DIR'], maintenance.FILE))
        return history[0], (doc or {'runs': [None]})['runs'][0]

    def test_output_and_meaning(self):
        self.program('lnms', 'echo "sw-1 : 10.98.0.12 : xmt/rcv/%loss = 3/0/100%"; echo "$@"')
        request, run = self.ask('ping', 2)
        self.assertEqual((request['state'], request['target']), ('failed', 'ping 2'))
        self.assertEqual((run['id'], run['line'], run['state']), (request['id'], 'lnms device:ping 2', 'failed'))
        self.assertEqual((run['code'], run['values']), ('ping_none', dict(sent=3, received=0)))
        self.assertIn('device:ping 2\n', run['output'])

    def test_validate_repairs_nothing(self):
        self.program(
            'validate.php',
            "printf '\\033[32m[OK]\\033[0m   Database\\n[WARN]   Old\\n'\n"
            'printf "Attempt to fix this issue (y or n)?:"; if read a; then echo "answered $a"; fi\n'
            "printf '\\n[FAIL]   Rights\\n'; exit 1\n",
        )
        request, run = self.ask('validate')
        self.assertEqual((request['state'], run['state'], run['code']), ('done', 'warning', 'validate_findings'))
        self.assertEqual(run['values'], dict(count=2, failures=1, warnings=1))
        self.assertEqual(run['output'], '[OK]   Database\n[WARN]   Old\n\n[FAIL]   Rights\n')

    def test_refused(self):
        self.program('lnms', 'touch ran')
        self.assertEqual(self.ask('device:remove', 2)[0]['state'], 'refused')
        self.assertEqual(self.ask('poll')[0]['state'], 'refused')
        self.assertEqual(self.ask('poll', '2; reboot')[0]['state'], 'refused')
        request, run = self.ask('poll', 3)
        self.assertEqual((request['state'], run['code']), ('refused', 'no_switch'))
        self.assertFalse(os.path.exists(os.path.join(self.conf.paths['LIBRENMS_DIR'], 'ran')))

    def test_discovery_of_each_version(self):
        self.program('discovery.php', 'echo old; exit 5')
        self.program('lnms', 'echo new')
        _, run = self.ask('discover', 2)
        self.assertEqual((run['line'], run['code']), ('./discovery.php -h 2', 'down'))
        self.program('app/Console/Commands/DeviceDiscover.php', '')
        _, run = self.ask('discover', 2)
        self.assertEqual((run['line'], run['code']), ('lnms device:discover 2', 'discover_ok'))

    def test_judged(self):
        ping = '10.98.0.12 : xmt/rcv/%loss = {}, min/avg/max = 1/2/3'
        for name, status_, text, expected in (
            ('ping', 0, ping.format('3/3/0%'), ('done', 'ping_ok')),
            ('ping', 0, ping.format('3/2/33%'), ('warning', 'ping_partial')),
            ('ping', 0, 'sw-1 : skipped', ('failed', 'ping_unread')),
            ('poll', 0, '', ('done', 'poll_ok')),
            ('poll', 6, '', ('failed', 'down')),
            ('poll', 1, '', ('failed', 'exit')),
            ('fetch_ouis', 1, '', ('failed', 'fetch_ouis_failed')),
            ('validate', 0, '[OK]  x', ('done', 'validate_ok')),
            ('validate', 255, 'PHP Fatal error', ('failed', 'exit')),
            ('validate', None, '', ('failed', 'not_started')),
        ):
            with self.subTest(name=name, status=status_, text=text):
                self.assertEqual(maintenance.judge(name, status_, text)[:2], expected)

    def test_shown_while_it_runs_then_stopped(self):
        self.program('slow', 'echo first; sleep 1.2; echo second; sleep 60 & sleep 60')
        seen = []
        path = os.path.join(self.conf.paths['LIBRENMS_DIR'], 'slow')
        with mock.patch.object(maintenance, 'WRITE_EVERY', 0.2):
            code, out = maintenance.stream([path], self.tmp, seen.append, timeout=2)
        self.assertEqual((code, out, seen[0]), (-1, b'first\nsecond\n', b'first\n'))
        self.assertEqual(maintenance.stream([path + '-gone'], self.tmp, seen.append)[0], None)

    def test_call_traces_are_left_out(self):
        raw = b'Error: no network\nStack trace:\n#0 /opt/x.php(1): f()\n#1 {main}\n#### Load poller module core ####\n'
        self.assertEqual(maintenance.clean(raw)[0], 'Error: no network\n#### Load poller module core ####\n')

    def test_long_output_keeps_its_end(self):
        text, cut = maintenance.clean(b'line\n' * 40000 + b'end\n')
        self.assertTrue(cut and len(text) <= maintenance.KEPT and text.startswith('line') and text.endswith('end\n'))

    def test_run_left_by_a_stop_of_the_server(self):
        path = os.path.join(self.conf.paths['DATA_DIR'], maintenance.FILE)
        files.write_json(path, dict(runs=[dict(command='poll', state='running', finished_at=None)]))
        tasks.run(Tasks.context(self))
        run = files.read_json(path)['runs'][0]
        self.assertEqual((run['state'], run['code'], run['finished_at']), ('failed', 'interrupted', NOW))


class Restarts(Folders):
    def runner(self, active='active'):
        return Runner(
            {
                'systemctl show': (0, 'loaded\n'),
                'systemctl restart': (0, ''),
                'systemctl is-active': (0, active + '\n'),
                'logger': (0, ''),
            }
        )

    def history(self):
        with open(os.path.join(self.conf.paths['ROOT_DIR'], 'restarts.json'), encoding='utf-8') as f:
            return [(e['target'], e['state'], e['message']) for e in json.load(f)]

    def test_rules(self):
        clock = [NOW]
        self.request('20261213-100000-00000001', 'restart', {'unit': 'nginx.service'})
        self.request('20261213-100001-00000002', 'restart', {'unit': 'cron.service'})
        self.request('20261213-100002-00000003', 'backup')
        run = self.runner()
        self.assertEqual(restarts.run(self.conf, lambda: clock[0], run), 0)
        self.assertIn(['systemctl', 'restart', 'nginx.service'], run.calls)
        self.assertNotIn(['systemctl', 'restart', 'cron.service'], run.calls)
        self.assertEqual(
            os.listdir(self.conf.paths['REQUESTS_DIR']), ['20261213-100002-00000003.json'], 'not a restart: left'
        )
        self.request('20261213-100100-00000004', 'restart', {'unit': 'nginx.service'})
        clock[0] += 60
        restarts.run(self.conf, lambda: clock[0], run)
        self.assertEqual(self.history()[0], ('nginx.service', 'refused', 'already restarted less than 10 minutes ago'))
        self.assertEqual(
            self.history()[1:],
            [('cron.service', 'refused', 'not a service that may be restarted'), ('nginx.service', 'done', 'running')],
        )

    def test_turned_off_and_unknown_unit(self):
        self.conf.restart_services = False
        self.request('20261213-100000-00000001', 'restart', {'unit': 'nginx.service'})
        restarts.run(self.conf, lambda: NOW, self.runner())
        self.assertEqual(self.history()[0][1], 'refused')
        self.conf.restart_services = True
        self.request('20261213-100001-00000002', 'restart', {'unit': 'redis.service'})
        run = Runner({'systemctl show': (0, 'not-found\n'), 'logger': (0, '')})
        restarts.run(self.conf, lambda: NOW, run)
        self.assertEqual(self.history()[0], ('redis.service', 'refused', 'unit not found on this server'))


class SystemLogs(Folders):
    def ask(self, rid, log):
        return self.request(rid, 'system_log', {'log': log})

    def answer(self, log):
        path = os.path.join(self.conf.paths['ROOT_DIR'], 'logs', f'{log}.json')
        self.assertEqual(os.stat(path).st_mode & 0o777, 0o640)
        with open(path, encoding='utf-8') as f:
            return json.load(f)

    def test_a_file_then_the_journal(self):
        log = os.path.join(self.tmp, 'error.log')
        with open(log + '.1', 'w', encoding='utf-8') as f:
            f.write('before\n')
        with open(log, 'w', encoding='utf-8') as f:
            f.write('2026/12/24 [error] token=S3cret\n')
        entry = dict(
            __REALTIME_TIMESTAMP=str(NOW * 10**6), PRIORITY='3', SYSLOG_IDENTIFIER='mariadbd', MESSAGE='disk full'
        )
        run = Runner({'journalctl': (0, json.dumps(entry) + '\nnot json\n')})
        logs = dict(system_logs.LOGS, web=([log], ['nginx.service']), database=([], ['mariadb.service']))
        with mock.patch.object(system_logs, 'LOGS', logs):
            self.ask('20261224-100000-00000001', 'web')
            self.ask('20261224-100001-00000002', 'database')
            self.assertEqual(restarts.run(self.conf, lambda: NOW, run), 0)
        web, database = self.answer('web'), self.answer('database')
        self.assertEqual((web['source'], web['lines']), (log, ['before', '2026/12/24 [error] token=***']))
        self.assertEqual((database['state'], database['source']), ('ok', 'journalctl -u mariadb.service'))
        self.assertRegex(database['lines'][0], r'^\d{4}-\d\d-\d\dT[\d:]{8} \[ERROR\] mariadbd: disk full$')
        self.assertEqual(len(database['lines']), 1)
        self.assertEqual(os.listdir(self.conf.paths['REQUESTS_DIR']), [])
        self.assertFalse(os.path.exists(os.path.join(self.conf.paths['ROOT_DIR'], 'restarts.json')), 'not a restart')

    def test_closed_list_links_and_switch_off(self):
        run = Runner({'journalctl': (0, '')})
        for i, name in enumerate(('../../etc/shadow', '/etc/shadow', 'shadow', ['web'], None)):
            self.ask(f'20261224-100000-0000000{i}', name)
        restarts.run(self.conf, lambda: NOW, run)
        self.assertEqual((os.listdir(self.conf.paths['ROOT_DIR']), run.calls), (['restarts.lock'], []))
        secret, link, twin = (os.path.join(self.tmp, n) for n in ('secret', 'link.log', 'twin.log'))
        with open(secret, 'w', encoding='utf-8') as f:
            f.write('private\n')
        os.symlink(secret, link)
        self.assertEqual(system_logs.read_tail(secret), ['private'])
        self.assertEqual(system_logs.read_tail(link), [])
        os.link(secret, twin)
        self.assertEqual(system_logs.read_tail(twin), [])
        self.conf.system_logs = False
        self.ask('20261224-100001-00000001', 'cron')
        restarts.run(self.conf, lambda: NOW, run)
        self.assertEqual(run.calls, [])

    def test_removed_after_an_hour(self):
        run = Runner({'journalctl': (0, '')})
        self.ask('20261224-100000-00000001', 'cron')
        restarts.run(self.conf, time.time, run)
        self.assertEqual(self.answer('cron')['state'], 'ok')
        restarts.run(self.conf, lambda: time.time() + 3700, run)
        self.assertEqual(os.listdir(os.path.join(self.conf.paths['ROOT_DIR'], 'logs')), [])


class Import(Folders):
    def test_export_then_import(self):
        old = os.path.join(self.tmp, 'old')
        os.makedirs(os.path.join(old, 'librenms', 'html', 'supervision', 'donnees'))
        os.makedirs(os.path.join(old, 'software', 'etat'))
        old_conf = os.path.join(old, 'supervision.conf')
        with open(old_conf, 'w', encoding='utf-8') as f:
            f.write(
                f"ORGANISATION = Example Org\nLIBRENMS_DIR = {os.path.join(old, 'librenms')}\n"
                'ENTITE = HQ ; ^sw-hq ; Headquarters ; i_bureaux\nENTITE = Bad ; ([ ; x ; site\nENTITE = Others ; . ; Others ; site\n'
                'MOTIF_NOM = pc-#### : poste\nMOTIF_NOM = x-# : grille-pain\nCONSTRUCTEUR_TYPE = Acme Imaging : imprimante\n'
                'MOTS_CRITIQUES = uplink|core\n'
            )
        donnees = os.path.join(old, 'librenms', 'html', 'supervision', 'donnees')
        with open(os.path.join(donnees, 'appareils_manuels.json'), 'w', encoding='utf-8') as f:
            json.dump(
                {
                    'appareils': {
                        'AA:BB:CC:00:00:01': {'t': 'imprimante', 'n': 'Copier'},
                        'bad': {'t': 'poste', 'n': ''},
                    },
                    'motifs': {'imp-###': 'imprimante'},
                },
                f,
            )
        with open(os.path.join(donnees, 'parametres.json'), 'w', encoding='utf-8') as f:
            json.dump(
                {
                    'icones': {'HQ': 'i_datacenter'},
                    'titre': 'Réseau',
                    'logo': 'logo.png',
                    'fondOu': 'tv',
                    'actuPage': 120,
                    'facades': {'5130 24G': 'generique'},
                    'ignores': ['sw-1'],
                },
                f,
            )
        with open(os.path.join(old, 'software', 'etat', 'dns_reseaux.json'), 'w', encoding='utf-8') as f:
            json.dump(
                {
                    'serveurs': [{'ip': '10.98.0.53', 'nom': 'main', 'secours': ['10.98.0.54']}],
                    'reseaux': {'10.98.1.0/24': '10.98.0.53', '10.98.2.0/24': '10.98.0.99'},
                },
                f,
            )
        export = os.path.join(self.tmp, 'export.json')
        out = subprocess.run(
            [
                sys.executable,
                '-I',
                os.path.join(ROOT, 'tools', 'export-2.10.py'),
                '--out',
                export,
                '--config',
                old_conf,
                '--software',
                os.path.join(old, 'software'),
            ],
            capture_output=True,
            text=True,
            check=True,
        ).stdout
        self.assertIn('2 entities', out)
        self.assertIn("unknown type 'grille-pain'", out)
        self.assertEqual(os.stat(export).st_mode & 0o777, 0o600)
        done, warnings = settings_import.run(export, self.conf_file, self.conf.paths)
        self.assertTrue(any('10.98.2.0/24' in w for w in warnings))
        conf = config.load(self.conf_file, AnomalyLog())
        self.assertEqual(conf.organisation, 'Example Org')
        self.assertEqual(
            [(e.id, e.full_name, e.icon) for e in conf.entities],
            [('HQ', 'Headquarters', 'i_datacenter'), ('Others', 'Others', 'site')],
        )
        self.assertEqual(conf.vendor_types[0][0], 'printer')
        self.assertEqual(conf.watch_keywords.pattern, 'uplink|core')
        with open(os.path.join(self.conf.paths['DATA_DIR'], 'corrections.json'), encoding='utf-8') as f:
            corrections = json.load(f)
        self.assertEqual(corrections['devices'], {'aa:bb:cc:00:00:01': {'name': 'Copier', 'type': 'printer'}})
        self.assertEqual(corrections['naming_patterns'], {'imp-###': 'printer', 'pc-####': 'workstation'})
        with open(os.path.join(self.conf.paths['DATA_DIR'], 'dns-settings.json'), encoding='utf-8') as f:
            dns = json.load(f)
        self.assertEqual(dns['networks'], {'10.98.1.0/24': '10.98.0.53'})
        with open(os.path.join(self.conf.paths['DATA_DIR'], 'settings.json'), encoding='utf-8') as f:
            page = json.load(f)
        self.assertEqual(
            page['values'],
            {
                'title': 'Réseau',
                'background_where': 'tv',
                'refresh_seconds': 120,
                'faceplate_styles': {'5130 24G': 'generic'},
            },
        )
        settings_import.run(export, self.conf_file, self.conf.paths)  # again: no duplicate line
        with open(self.conf_file, encoding='utf-8') as f:
            self.assertEqual(f.read().count('ENTITY = HQ'), 1)


class DeskMap(unittest.TestCase):
    def test_checked_only_when_turned_on(self):
        """Off by default: a map that nobody asked for is not reported as missing."""
        with tempfile.TemporaryDirectory() as folder:
            for turned_on in (False, True):
                paths = dict.fromkeys(('STATE_DIR', 'DATA_DIR', 'LIBRENMS_DIR'), folder)
                paths['ACCOUNT_FILE'] = os.path.join(folder, 'account')
                checks = status.librepulse_checks(paths, 0, None, [], None, turned_on)
                self.assertEqual('desk_map' in [c['id'] for c in checks], turned_on)


class QuickRun(unittest.TestCase):
    def test_first_run_leaves_snmp_to_the_next_one(self):
        """collect --quick: PoE due, but not read (and what is already known is kept)."""
        known = {'poe': {'read_at': 1, 'switches': {'1': {'2': 'on'}}}}
        memory = mock.Mock(load=mock.Mock(return_value=known))
        conf = config.EngineConfig()
        with mock.patch.object(collector, 'Snmp') as snmp:
            snmp.return_value.available.return_value = False
            poe, _ = collector._snmp(None, conf, memory, None, '', [], 10**9, True)
            snmp.assert_not_called()
            collector._snmp(None, conf, memory, None, '', [], 10**9, False)
            snmp.assert_called_once()
        self.assertEqual(poe, {'1': {'2': 'on'}})


class Discovery(Folders):
    def test_mac_refresh_whatever_the_version(self):
        """`lnms device:discover` appeared in LibreNMS 25.12; before, discovery.php does the same work."""
        librenms = self.conf.paths['LIBRENMS_DIR']
        database = mock.Mock()
        database.switches.return_value = [dict(device_id=2)]
        database.enabled_device_ids.return_value = [2]
        database.arp_sources.return_value = [9]

        def refresh(prefix):
            run = Runner({prefix: (0, '')})
            ctx = tasks.Context(self.conf, self.conf_file, run=run, now=lambda: NOW, collect=lambda: 0)
            with mock.patch.object(tasks, '_open_librenms', return_value=database):
                result = tasks._mac_refresh(ctx, dict(device_ids=[2]))
            return result[0], run.calls

        self.assertEqual(
            refresh(f'{librenms}/discovery.php'),
            (
                'done',
                [
                    [f'{librenms}/discovery.php', '-h', '2', '-m', 'fdb-table', '-q'],
                    [f'{librenms}/discovery.php', '-h', '9', '-m', 'arp-table', '-q'],
                ],
            ),
        )
        commands = os.path.join(librenms, 'app', 'Console', 'Commands')
        os.makedirs(commands)
        with open(os.path.join(commands, 'DeviceDiscover.php'), 'w'):
            pass
        state, calls = refresh(f'{librenms}/lnms device:discover')
        self.assertEqual(
            (state, calls[0]), ('done', [f'{librenms}/lnms', 'device:discover', '2', '-m', 'fdb-table', '-q'])
        )
        self.assertEqual(lnms.discovery_command('/x', 3), ['/x/discovery.php', '-h', '3'])


if __name__ == '__main__':
    unittest.main()
