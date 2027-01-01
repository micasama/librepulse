"""test_api.py - server/api.php, run by the PHP built-in server against a stand-in for LibreNMS (stub_librenms/):
session required everywhere, administrators only for changes, values checked again, documents written atomically,
requests queued for `librepulse tasks`, origin and header checks, no path out of the data folder.

The real LibreNMS session check (its Laravel application) is tried in the lab: docs/install.md, "Tested with".
micasama - GPL-3.0-or-later
"""

import base64
import gzip
import hashlib
import json
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import unittest
import urllib.error
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, ROOT)

from librepulse import CONTRACT_VERSION  # noqa: E402
from librepulse.analysis import thresholds as TH  # noqa: E402
from librepulse.anomalies import AnomalyLog  # noqa: E402
from librepulse.sources import inputs  # noqa: E402


def free_port():
    with socket.socket() as s:
        s.bind(('127.0.0.1', 0))
        return s.getsockname()[1]


@unittest.skipUnless(shutil.which('php'), 'php missing')
class Api(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.mkdtemp()
        cls.dirs = {k: os.path.join(cls.tmp, k) for k in ('data', 'users', 'requests', 'backups', 'logs', 'root')}
        for d in cls.dirs.values():
            os.makedirs(d)
        cls.conf = os.path.join(cls.tmp, 'librepulse.conf')
        with open(cls.conf, 'w', encoding='utf-8') as f:
            f.write(
                f"LIBRENMS_DIR = {os.path.join(HERE, 'stub_librenms')}\nDATA_DIR = {cls.dirs['data']}\n"
                f"USERS_DIR = {cls.dirs['users']}\n"
                f"REQUESTS_DIR = {cls.dirs['requests']}\nBACKUP_DIR = {cls.dirs['backups']}\n"
                f"UI_DIR = {os.path.join(ROOT, 'ui')}\nRESTART_SERVICES = yes\n"
                f"LOG_DIR = {cls.dirs['logs']}\nROOT_DIR = {cls.dirs['root']}\n"
            )
        with open(os.path.join(cls.dirs['data'], 'meta.json'), 'w') as f:
            f.write('{"document": "meta"}')
        with open(os.path.join(cls.tmp, 'secret.json'), 'w') as f:
            f.write('{"secret": 1}')
        with open(os.path.join(cls.dirs['backups'], 'librepulse-backup-2026-12-01.tar.gz'), 'wb') as f:
            f.write(b'archive')
        cls.port = free_port()
        env = dict(os.environ, LIBREPULSE_CONFIG=cls.conf, LIBREPULSE_API=os.path.join(ROOT, 'server', 'api.php'))
        cls.php = subprocess.Popen(
            # with its accelerator, as on a real server: PHP 8.1 has faults which only show with it
            ['php', '-d', 'opcache.enable_cli=1', '-S', f'127.0.0.1:{cls.port}', os.path.join(HERE, 'router.php')],
            env=env,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        for _ in range(50):
            try:
                socket.create_connection(('127.0.0.1', cls.port), timeout=0.2).close()
                break
            except OSError:
                time.sleep(0.1)

    @classmethod
    def tearDownClass(cls):
        cls.php.terminate()
        cls.php.wait()
        shutil.rmtree(cls.tmp)

    def setUp(self):
        for d in ('requests', 'users'):
            for n in os.listdir(self.dirs[d]):
                os.unlink(os.path.join(self.dirs[d], n))

    def call(self, path, who=None, body=None, headers=None, method=None):
        h = {'Cookie': f'stub_session={who}'} if who else {}
        data = None
        if body is not None:
            data = json.dumps(body).encode()
            h.update({'Content-Type': 'application/json', 'X-LibrePulse-Request': '1'})
        h.update(headers or {})
        req = urllib.request.Request(
            f'http://127.0.0.1:{self.port}/librepulse/{path}', data=data, headers=h, method=method
        )

        class NoRedirect(urllib.request.HTTPRedirectHandler):
            def redirect_request(self, *args):
                return None

        try:
            with urllib.request.build_opener(NoRedirect).open(req, timeout=10) as r:
                return r.status, dict(r.headers), r.read()
        except urllib.error.HTTPError as err:
            return err.code, dict(err.headers), err.read()

    def api(self, body, who='admin', headers=None):
        status, _, raw = self.call('api', who, body, headers)
        return status, json.loads(raw or b'{}')

    def queued(self):
        out = []
        for n in sorted(n for n in os.listdir(self.dirs['requests']) if n.endswith('.json')):
            with open(os.path.join(self.dirs['requests'], n), encoding='utf-8') as f:
                out.append(json.load(f))
        return out

    # ------------------------------------------------------------------ session and rights
    def test_page_needs_a_session(self):
        status, headers, _ = self.call('')
        self.assertEqual((status, headers.get('Location')), (302, '/login'))
        status, headers, body = self.call('', 'reader')
        self.assertEqual(status, 200)
        self.assertIn(b'type="module"', body)
        self.assertIn("script-src 'self'", headers.get('Content-Security-Policy', ''))
        self.assertIn('laravel_session=renewed', headers.get('Set-Cookie', ''))

    def test_data_needs_a_session(self):
        self.assertEqual(self.call('data/meta.json')[0], 401)
        self.assertEqual(self.call('data/meta.json', 'disabled')[0], 401)
        status, headers, body = self.call('data/meta.json', 'reader')
        self.assertEqual((status, body), (200, b'{"document": "meta"}'))
        self.assertTrue(headers['Content-Type'].startswith('application/json'))

    def test_only_those_who_see_the_whole_network(self):
        """3.0.4: a LibreNMS user limited to some devices reads nothing, and queues nothing."""
        for path in ('data/meta.json', 'data/devices/1.json', 'backups/librepulse-backup-2026-12-01.tar.gz'):
            with self.subTest(path=path):
                status, _, body = self.call(path, 'user')
                self.assertEqual((status, json.loads(body)['error']), (403, 'rights'))
        for action in ('whoami', 'collect'):
            self.assertEqual(self.api({'action': action}, 'user'), (403, {'error': 'rights', 'ok': False}))
        self.assertEqual(self.queued(), [])
        for language, words in (
            ('fr-FR,fr;q=0.9', 'Accès non autorisé'),
            ('en-GB', 'Access not allowed'),
            ('', 'Access'),
        ):
            status, headers, body = self.call('', 'user', headers={'Accept-Language': language})
            self.assertEqual(status, 403)
            self.assertIn(words, body.decode())
            self.assertNotIn(b'type="module"', body)
            self.assertIn("script-src 'self'", headers.get('Content-Security-Policy', ''))

    def test_output_of_the_commands_is_for_administrators(self):
        with open(os.path.join(self.dirs['data'], 'maintenance.json'), 'w', encoding='utf-8') as f:
            f.write('{}')
        self.assertEqual(self.call('data/maintenance.json', 'reader')[0], 403)
        self.assertEqual(self.call('data/maintenance.json', 'admin')[0], 200)
        os.makedirs(os.path.join(self.dirs['data'], 'programs'), exist_ok=True)
        with open(os.path.join(self.dirs['data'], 'programs', '72.json'), 'w', encoding='utf-8') as f:
            f.write('{}')  # what is installed on a server
        self.assertEqual(self.call('data/programs/72.json', 'reader')[0], 403)
        self.assertEqual(self.call('data/programs/72.json', 'admin')[0], 200)
        self.assertEqual(self.call('data/programs/../maintenance.json', 'reader')[0] // 100, 4)

    def test_logs(self):
        def log(name, lines=200, who='admin'):
            status, answer = self.api({'action': 'log', 'log': name, 'lines': lines}, who)
            return status, answer

        self.assertEqual(log('collect', who='reader'), (403, {'error': 'admin', 'ok': False}))
        for name, lines in (
            ('../secret', 200),
            ('/etc/passwd', 200),
            (['web'], 200),
            ('collect', 10**6),
            ('collect', '200'),
        ):
            self.assertEqual(log(name, lines)[0], 400, name)
        self.assertEqual(log('collect')[1]['state'], 'absent')
        path = os.path.join(self.dirs['logs'], 'collect.log')
        with open(path + '.1', 'wb') as f:
            f.write(b''.join(b'old %d\n' % i for i in range(300)))
        with open(path, 'wb') as f:
            f.write(b'\x1b[31mred\x1b[0m \xff password=S3cret\n')
        status, answer = log('collect')
        self.assertEqual((status, answer['state'], answer['source'], answer['pending']), (200, 'ok', path, False))
        self.assertEqual((len(answer['lines']), answer['lines'][-2:]), (200, ['old 299', 'red ? password=***']))
        with open(path, 'wb') as f:
            f.write(b'x' * 100 + b'\n' + b'y' * 600000 + b'\nend\n')
        os.unlink(path + '.1')
        self.assertEqual(log('collect')[1]['lines'], ['end'], 'only the end of a huge file, no half line')
        os.unlink(path)
        os.symlink(os.path.join(self.tmp, 'secret.json'), path)
        self.assertEqual((log('collect')[1]['state'], log('collect')[1]['lines']), ('unreadable', []))
        os.unlink(path)
        self.assertEqual(self.queued(), [])

    def test_system_logs_are_asked_to_root(self):
        ask = {'action': 'log', 'log': 'web', 'lines': 200}
        for _ in range(2):
            answer = self.api(ask)[1]
            self.assertEqual((answer['state'], answer['pending'], answer['lines']), ('waiting', True, []))
        self.assertEqual([(r['action'], r['args']) for r in self.queued()], [('system_log', {'log': 'web'})])
        self.setUp()
        os.makedirs(os.path.join(self.dirs['root'], 'logs'))
        doc = dict(
            log='web', state='ok', source='/var/log/nginx/error.log', read_at=int(time.time()), lines=['a'] * 300
        )
        for age, pending in ((0, False), (120, True)):
            doc['read_at'] = int(time.time()) - age
            with open(os.path.join(self.dirs['root'], 'logs', 'web.json'), 'w', encoding='utf-8') as f:
                json.dump(doc, f)
            answer = self.api(ask)[1]
            self.assertEqual((answer['state'], answer['pending'], len(answer['lines'])), ('ok', pending, 200))
            self.assertEqual(len(self.queued()), int(pending))

    def test_update(self):
        for what in ('state', 'install'):
            self.assertEqual(self.api({'action': 'update', 'what': what}, 'reader')[0], 403)
        for what in ('purge', None, ['install']):
            self.assertEqual(self.api({'action': 'update', 'what': what})[0], 400)
        path = os.path.join(self.dirs['root'], 'update.json')
        self.assertEqual(self.api({'action': 'update', 'what': 'state'})[1]['update'], None)
        self.assertEqual(self.queued(), [])
        with open(path, 'w', encoding='utf-8') as f:
            json.dump(dict(previous='3.3.1'), f)
        try:
            answer = self.api({'action': 'update', 'what': 'install', 'url': 'https://example.org/x.tar.gz'})[1]
            self.assertEqual((answer['enabled'], answer['update']), (True, {'previous': '3.3.1'}))
            self.assertEqual([(r['id'], r['args']) for r in self.queued()], [(answer['request'], {'what': 'install'})])
            with open(self.conf, encoding='utf-8') as f:
                before = f.read()
            with open(self.conf, 'a', encoding='utf-8') as f:
                f.write('SELF_UPDATE = no\n')
            try:
                self.assertEqual(self.api({'action': 'update', 'what': 'install'})[0], 403)
                self.assertFalse(self.api({'action': 'update', 'what': 'state'})[1]['enabled'])
            finally:
                with open(self.conf, 'w', encoding='utf-8') as f:
                    f.write(before)
        finally:
            os.unlink(path)

    def test_no_path_out_of_the_data_folder(self):
        for path in (
            'data/../secret.json',
            'data/%2e%2e/secret.json',
            'data/devices/../../secret.json',
            'data/.meta.json',
            'data/META.json',
            'data/devices/x.json',
            'data/meta.json.tmp',
        ):
            with self.subTest(path=path):
                status, _, body = self.call(path, 'admin')
                self.assertIn(status, (404,), path)
                self.assertNotIn(b'secret', body)

    def test_whoami(self):
        self.assertEqual(
            self.api({'action': 'whoami'}, 'reader'),
            (
                200,
                {
                    'user': 'stub-reader',
                    'admin': False,
                    'restart_enabled': True,
                    'librenms_logo': 'images/custom-logo.svg',
                    'user_id': 2,
                    'account': None,
                    'shared_boards': [],
                    'ok': True,
                },
            ),
        )
        self.assertEqual(self.api({'action': 'whoami'}, 'admin')[1]['admin'], True)
        self.assertEqual(self.api({'action': 'whoami'}, None)[0], 401)

    # ------------------------------------------------------------------ dashboards of each user
    A, B = 'b00000001', 'b00000002'

    def account(self, who):
        return self.api({'action': 'whoami'}, who)[1]

    def change(self, who='reader', **changes):
        return self.api({'action': 'set_account', **changes}, who)

    def test_each_account_has_its_own_dashboards(self):
        """A reader keeps his own; nobody can name another account; a reload gives back what was saved."""
        values = {
            'home_tiles': ['switches'],
            'hidden_tiles': ['tree_changes'],
            'widgets': [{'id': 'w1', 'type': 'todo'}],
        }
        board = {'create': True, 'name': 'Site 1', 'entities': ['HQ'], 'values': values}
        self.assertEqual(self.change(boards={self.A: board}, prefs={'theme': 'dark'}, user_id=1)[0], 200)
        self.assertEqual(os.listdir(self.dirs['users']).count('1.json'), 0)
        account = self.account('reader')['account']
        self.assertEqual(account['opening'], self.A)
        self.assertEqual(
            account['boards'], {self.A: {'name': 'Site 1', 'shared': False, 'entities': ['HQ'], 'values': values}}
        )
        self.assertEqual(account['prefs'], {'theme': 'dark'})
        self.assertIsNone(self.account('admin')['account'])
        self.assertEqual(self.account('admin')['shared_boards'], [], 'private')
        self.assertEqual(self.change('user', boards={self.A: board})[0], 403)
        self.assertEqual(self.change(None, boards={self.A: board})[0], 401)

    def test_two_pages_do_not_undo_each_other(self):
        self.change(boards={self.A: {'create': True, 'name': 'One'}, self.B: {'create': True, 'name': 'Two'}})
        self.change(boards={self.A: {'values': {'home_tiles': ['ports']}}})
        self.change(boards={self.A: {'values': {'entity_order': ['HQ']}}}, opening=self.B)
        self.change(boards={self.A: {'values': {'home_tiles': None}}})
        account = self.account('reader')['account']
        self.assertEqual((account['boards'][self.A]['values'], account['opening']), ({'entity_order': ['HQ']}, self.B))
        self.change(boards={self.B: None})
        self.change(boards={self.B: {'values': {'home_tiles': ['ports']}}})
        account = self.account('reader')['account']
        self.assertEqual((list(account['boards']), account['opening']), ([self.A], self.A), 'removed: stays removed')

    def test_a_shared_dashboard_is_read_by_the_others_only(self):
        self.change(boards={self.A: {'create': True, 'name': 'On call', 'shared': True}})
        shared = self.account('admin')['shared_boards']
        self.assertEqual(
            [(b['owner'], b['owner_name'], b['id'], b['name'], b['values']) for b in shared],
            [(2, 'stub-reader', self.A, 'On call', {})],
        )
        self.assertEqual(self.account('reader')['shared_boards'], [])
        self.change('admin', boards={self.A: {'name': 'Mine now'}})
        self.assertEqual(self.account('reader')['account']['boards'][self.A]['name'], 'On call')
        self.change(boards={self.A: {'shared': False}})
        self.assertEqual(self.account('admin')['shared_boards'], [])

    def test_dashboards_are_checked(self):
        many = {f'b{i:08x}': {'create': True, 'name': 'x'} for i in range(21)}
        for body in (
            {'boards': {'../1': {'create': True, 'name': 'x'}}},
            {'boards': {self.A: {'create': True, 'name': ' '}}},
            {'boards': {self.A: {'create': True, 'name': 'x' * 41}}},
            {'boards': {self.A: {'create': True, 'name': 'x', 'entities': [1]}}},
            {'boards': {self.A: {'create': True, 'name': 'x', 'values': {'title': 'x'}}}},
            {'boards': {self.A: {'create': True, 'name': 'x', 'values': {'home_tiles': 'x'}}}},
            {'boards': {self.A: {'create': True, 'name': 'x', 'values': {'home_tiles': ['x' * 600000]}}}},
            {'boards': many},
            {'boards': 'x'},
            {'prefs': {'logo': ''}},
            {'prefs': {'theme': ['dark']}},
            {'opening': 3},
        ):
            with self.subTest(body=str(body)[:80]):
                self.assertEqual(self.change(**body)[0], 400)
        self.assertIsNone(self.account('reader')['account'])

    def test_changes_are_for_administrators(self):
        for body in (
            {'action': 'set_device', 'mac': '00:11:22:33:44:55', 'name': 'x', 'type': 'printer'},
            {'action': 'backup'},
            {'action': 'restart', 'unit': 'nginx.service'},
            {'action': 'set_dns', 'servers': [], 'networks': {}},
            {'action': 'set_news', 'sources': [], 'feeds': [], 'products': [], 'proxy': ''},
        ):
            with self.subTest(body=body):
                self.assertEqual(self.api(body, 'reader'), (403, {'error': 'admin', 'ok': False}))
        self.assertEqual(self.queued(), [])

    def test_collection_now_for_every_reader(self):
        status, answer = self.api({'action': 'collect'}, 'reader')
        self.assertEqual(status, 200)
        q = self.queued()
        self.assertEqual(
            [(r['action'], r['user'], r['id']) for r in q], [('collect', 'stub-reader', answer['request'])]
        )
        self.assertEqual(
            self.api({'action': 'collect'}, 'reader')[1]['request'], answer['request'], 'same request waiting'
        )

    def test_header_origin_method_and_content_type(self):
        self.assertEqual(self.api({'action': 'whoami'}, headers={'X-LibrePulse-Request': '0'})[0], 403)
        self.assertEqual(self.api({'action': 'whoami'}, headers={'Origin': 'http://evil.example'})[0], 403)
        self.assertEqual(self.api({'action': 'whoami'}, headers={'Origin': f'http://127.0.0.1:{self.port}'})[0], 200)
        self.assertEqual(self.api({'action': 'whoami'}, headers={'Content-Type': 'text/plain'})[0], 400)
        self.assertEqual(self.call('api', 'admin')[0], 405)
        self.assertEqual(self.call('data/meta.json', 'admin', method='POST')[0], 405)
        self.assertEqual(self.api({'action': 'drop_tables'})[0], 400)

    # ------------------------------------------------------------------ input documents
    def test_corrections(self):
        self.assertEqual(
            self.api({'action': 'set_device', 'mac': 'AA:BB:CC:00:00:01', 'name': ' Copier\x07 ', 'type': 'printer'})[
                0
            ],
            200,
        )
        self.assertEqual(
            self.api({'action': 'set_device', 'mac': 'aa:bb:cc:00:00:02', 'name': 'only a name', 'type': ''})[0], 200
        )
        self.assertEqual(
            self.api({'action': 'set_naming_pattern', 'pattern': 'PC-####', 'type': 'workstation'})[0], 200
        )
        with open(os.path.join(self.dirs['data'], 'corrections.json'), encoding='utf-8') as f:
            doc = json.load(f)
        self.assertEqual((doc['contract_version'], doc['document']), (CONTRACT_VERSION, 'corrections'))
        self.assertEqual(
            doc['devices'],
            {'aa:bb:cc:00:00:01': {'name': 'Copier', 'type': 'printer'}, 'aa:bb:cc:00:00:02': {'name': 'only a name'}},
        )
        self.assertEqual(doc['naming_patterns'], {'pc-####': 'workstation'})
        for bad in (
            {'action': 'set_device', 'mac': 'aa:bb:cc:00:00', 'name': 'x', 'type': 'printer'},
            {'action': 'set_device', 'mac': 'aa:bb:cc:00:00:03', 'name': 'x' * 65, 'type': 'printer'},
            {'action': 'set_device', 'mac': 'aa:bb:cc:00:00:03', 'name': 'x', 'type': 'toaster'},
            {'action': 'set_device', 'mac': 'aa:bb:cc:00:00:03', 'name': ['x'], 'type': 'printer'},
            {'action': 'set_naming_pattern', 'pattern': 'pc-0001', 'type': 'workstation'},
            {'action': 'set_naming_pattern', 'pattern': 'x' * 40 + '#', 'type': 'workstation'},
            {'action': 'set_naming_pattern', 'pattern': 'pc-####\n', 'type': 'workstation'},
            {'action': 'set_naming_pattern', 'pattern': 'pc\x00####', 'type': 'workstation'},
            {'action': 'set_naming_pattern', 'pattern': ' pc-####', 'type': 'workstation'},
            {'action': 'set_naming_pattern', 'pattern': ['pc-####'], 'type': 'workstation'},
        ):
            with self.subTest(body=bad):
                self.assertEqual(self.api(bad)[0], 400)
        self.assertEqual(self.api({'action': 'remove_device', 'mac': 'aa:bb:cc:00:00:01'})[0], 200)
        self.assertEqual(self.api({'action': 'remove_naming_pattern', 'pattern': 'pc-####'})[0], 200)
        with open(os.path.join(self.dirs['data'], 'corrections.json'), encoding='utf-8') as f:
            doc = json.load(f)
        self.assertEqual(list(doc['devices']), ['aa:bb:cc:00:00:02'])
        self.assertEqual(doc['naming_patterns'], {})
        # every shape the page offers is accepted, and kept by the engine
        shapes = {'mitel ####w': 'phone', "médiathèque n°# (l'étage)": 'camera', '<b>/"####': 'printer'}
        for shape, kind in shapes.items():
            self.assertEqual(self.api({'action': 'set_naming_pattern', 'pattern': shape, 'type': kind})[0], 200, shape)
        kept = inputs.corrections(os.path.join(self.dirs['data'], 'corrections.json'), AnomalyLog())[1]
        self.assertEqual(kept, shapes)
        for shape in shapes:
            self.assertEqual(self.api({'action': 'remove_naming_pattern', 'pattern': shape})[0], 200, shape)

    def test_brand_and_location_by_hand(self):
        def saved():
            with open(os.path.join(self.dirs['data'], 'corrections.json'), encoding='utf-8') as f:
                return json.load(f)

        device = {'action': 'set_device', 'mac': 'aa:bb:cc:00:01:01', 'name': 'Copier', 'type': 'printer'}
        self.assertEqual(self.api({**device, 'brand': 'Ricoh', 'location': 'Hall'})[0], 200)
        self.assertEqual(self.api({**device, 'name': 'Copier 2'})[0], 200)  # form of a port: without them
        whole = {'name': 'Copier 2', 'type': 'printer', 'brand': 'Ricoh', 'location': 'Hall'}
        self.assertEqual(saved()['devices']['aa:bb:cc:00:01:01'], whole)
        machine = {
            'action': 'set_followed',
            'device_id': 12,
            'name': ' NAS\x07',
            'location': 'Salle « é »',
            'brand': '',
            'model': 'X1',
        }
        self.assertEqual(self.api(machine, 'reader')[0], 403)
        self.assertEqual(self.api(machine)[0], 200)
        doc = saved()
        self.assertEqual(doc['followed'], {'12': {'name': 'NAS', 'location': 'Salle « é »', 'model': 'X1'}})
        self.assertEqual(doc['devices']['aa:bb:cc:00:01:01'], whole, 'the rest is kept')
        for bad in (
            {'device_id': '12'},
            {'device_id': 0},
            {'device_id': 1.5},
            {'name': 'x' * 65},
            {'brand': ['x']},
            {'location': 'x' * 121},
        ):
            with self.subTest(body=bad):
                self.assertEqual(self.api({**machine, **bad})[0], 400)
        self.assertEqual(self.api({'action': 'remove_device', 'mac': 'aa:bb:cc:00:01:01'})[0], 200)
        self.assertEqual(saved()['followed'], doc['followed'])
        self.assertEqual(self.api({'action': 'set_followed', 'device_id': 12})[0], 200)
        self.assertEqual(saved()['followed'], {})

    def test_common_settings(self):
        logo = 'data:image/png;base64,iVBORw0KGgo='
        values = {
            'title': 'Network',
            'logo': logo,
            'logo_white': False,
            'logo_size': 60,
            'home_tiles': ['switches'],
            'entity_icons': {'HQ': 'i_ecole'},
            'brand_logos': {'Example': logo},
            'tv_layout': 'map',
            'tv_effects': 'calm',
            'tv_effects_auto': False,
            'tv_radio': True,
            'tv_radio_stations': [
                {'id': 'c-1', 'name': 'Radio', 'note': '', 'url': 'https://example.org/a', 'backup': ''}
            ],
            'tv_radio_volume': 35,
            'desk_verdicts': {'2|63': {'verdict': 'confirmed', 'port': 'GE1/0/1', 'description': ''}},
            'unknown_name': 1,
        }
        status, answer = self.api({'action': 'set_settings', 'values': values})
        self.assertEqual(status, 200)
        self.assertEqual(answer['ignored'], ['unknown_name'])
        path = os.path.join(self.dirs['data'], 'settings.json')
        with open(path, encoding='utf-8') as f:
            doc = json.load(f)
        self.assertEqual((doc['contract_version'], doc['document']), (CONTRACT_VERSION, 'settings'))
        self.assertEqual(doc['values'], {k: v for k, v in values.items() if k != 'unknown_name'})
        for bad in (
            {'action': 'set_settings', 'values': ['title']},
            {'action': 'set_settings', 'values': {'logo': 'javascript:alert(1)'}},
            {'action': 'set_settings', 'values': {'brand_logos': {'A': 'data:image/svg+xml;base64,PHN2Zy8+'}}},
            {'action': 'set_settings', 'values': {'brand_logos': {str(i): logo for i in range(61)}}},
            {'action': 'set_settings', 'values': {'title': 'a\nb'}},
            {'action': 'set_settings', 'values': {'logo_size': '60'}},
            {'action': 'set_settings', 'values': {'home_tiles': {'a': 1}}},
        ):
            with self.subTest(body=bad):
                self.assertEqual(self.api(bad)[0], 400)
        self.assertEqual(self.api({'action': 'set_settings', 'values': values}, who='reader')[0], 403)
        self.assertEqual(
            self.api({'action': 'set_settings', 'values': {'background': 'data:image/jpeg;base64,' + 'A' * 3200000}})[
                0
            ],
            413,
        )
        self.assertEqual(self.api({'action': 'remove_settings'})[0], 200)
        self.assertFalse(os.path.exists(path))
        self.assertTrue(os.path.exists(path + '.previous'))
        self.assertEqual(self.api({'action': 'remove_settings'})[0], 200)

    def test_dns_settings(self):
        good = {
            'action': 'set_dns',
            'servers': [{'ip': '10.98.0.53', 'name': 'main', 'replicas': ['10.98.0.54']}],
            'networks': {'10.98.1.7/24': '10.98.0.53'},
        }
        self.assertEqual(self.api(good)[0], 200)
        with open(os.path.join(self.dirs['data'], 'dns-settings.json'), encoding='utf-8') as f:
            doc = json.load(f)
        self.assertEqual(doc['document'], 'dns_settings')
        self.assertEqual(doc['networks'], {'10.98.1.0/24': '10.98.0.53'})
        for servers, networks in (
            ([{'ip': '10.98.0.300', 'name': '', 'replicas': []}], {}),
            ([{'ip': '10.98.0.53', 'name': '', 'replicas': ['10.98.0.53']}], {}),
            ([{'ip': '10.98.0.53', 'name': '', 'replicas': []}], {'10.98.1.0/24': '10.98.0.99'}),
            ([{'ip': '10.98.0.53', 'name': '', 'replicas': []}], {'10.98.1.0/33': '10.98.0.53'}),
            ([{'ip': '10.98.0.53', 'name': '', 'replicas': []}] * 2, {}),
        ):
            with self.subTest(servers=servers, networks=networks):
                self.assertEqual(self.api({'action': 'set_dns', 'servers': servers, 'networks': networks})[0], 400)
        self.assertEqual(self.api({'action': 'set_dns', 'servers': [], 'networks': {}})[0], 200)

    def test_news_settings(self):
        good = {
            'action': 'set_news',
            'sources': ['certfr', 'lmi'],
            'feeds': ['https://news.example.org/rss.xml'],
            'products': ['Microsoft Exchange'],
            'proxy': 'http://proxy.example:3128',
        }
        self.assertEqual(self.api(good)[0], 200)
        with open(os.path.join(self.dirs['data'], 'news-settings.json'), encoding='utf-8') as f:
            doc = json.load(f)
        self.assertEqual(doc['document'], 'news_settings')
        self.assertEqual({k: doc[k] for k in good if k != 'action'}, {k: v for k, v in good.items() if k != 'action'})
        for change in (
            {'sources': ['certfr', 'other']},
            {'sources': 'certfr'},
            {'feeds': ['http://news.example.org/rss.xml']},
            {'feeds': ['https://user:pw' + '@news.example.org/']},
            {'feeds': ['javascript:alert(1)']},
            {'feeds': [f'https://news.example.org/{i}' for i in range(200)]},
            {'products': ['']},
            {'products': [['x']]},
            {'proxy': 'http://user:pw' + '@proxy.example:3128'},
            {'proxy': 'ftp://proxy.example'},
        ):
            with self.subTest(change=change):
                self.assertEqual(self.api({**good, **change})[0], 400)
        with open(os.path.join(self.dirs['data'], 'news-settings.json'), encoding='utf-8') as f:
            self.assertEqual(json.load(f), doc, 'a refused request changes nothing')

    def test_programs_nobody_timed(self):
        """Before 1.9.0, 10 minutes were written for every machine: they follow the common threshold from now on."""
        path = os.path.join(self.dirs['data'], 'program-settings.json')
        items = [dict(kind='service', name='Print Spooler', memory_limit_mb=None)]
        old = {'5': dict(minutes=10, items=items), '6': dict(minutes=30, items=items)}
        for version, kept in (('1.8.0', None), ('1.9.0', 10)):
            with open(path, 'w', encoding='utf-8') as f:
                json.dump(dict(contract_version=version, document='program_settings', generated_at=1, machines=old), f)
            body = {'action': 'set_programs', 'machines': {'7': dict(minutes=None, items=items)}}
            self.assertEqual(self.api(body, 'admin')[0], 200)
            with open(path, encoding='utf-8') as f:
                machines = json.load(f)['machines']
            self.assertEqual({k: m['minutes'] for k, m in machines.items()}, {'5': kept, '6': 30, '7': None})
        os.unlink(path)

    def test_alert_thresholds(self):
        path = os.path.join(self.dirs['data'], 'threshold-settings.json')

        def send(values, who='admin'):
            return self.api({'action': 'set_thresholds', 'values': values}, who)[0]

        self.assertEqual(send({'volume': [80, 95], 'toner': [20]}), 200)
        with open(path, encoding='utf-8') as f:
            doc = json.load(f)
        self.assertEqual((doc['document'], doc['values']), ('threshold_settings', {'toner': [20], 'volume': [80, 95]}))
        self.assertEqual(send({'toner': [5]}, 'reader'), 403)
        # the same answer as the engine for each value, at both ends of each threshold
        for x in TH.ALL:
            two = len(x.recommended) == 2
            low, high = [x.minimum, x.minimum + 1], [x.maximum - 1, x.maximum]
            tried = [low, low[::-1], high, high[::-1], [x.minimum, x.minimum]] if two else [[x.minimum], [x.maximum]]
            tried += [
                [x.minimum - 1] * len(x.recommended),
                [x.maximum + 1] * len(x.recommended),
                [],
                [50] * 3,
                ['50'],
                50,
                None,
            ]
            for value in (*tried, [float(x.minimum) + 0.5], list(x.calm), list(x.recommended), list(x.vigilant)):
                with self.subTest(threshold=x.id, value=value):
                    self.assertEqual(send({x.id: value}), 200 if TH.valid(x.id, value) else 400)
        self.assertEqual(send({}), 200)  # every one back to its usual value
        with open(path, encoding='utf-8') as f:
            before = f.read()
        self.assertEqual(json.loads(before)['values'], {})
        for wrong in ('x', None, {'unknown': [5]}, {'0': [5]}, [[5]]):
            with self.subTest(wrong=wrong):
                self.assertEqual(send(wrong), 400)
        with open(path, encoding='utf-8') as f:
            self.assertEqual(f.read(), before, 'a refused request changes nothing')

    def test_programs_to_watch(self):
        def saved():
            with open(os.path.join(self.dirs['data'], 'program-settings.json'), encoding='utf-8') as f:
                return json.load(f)

        def item(kind='service', name='Print Spooler', limit=None):
            return dict(kind=kind, name=name, memory_limit_mb=limit)

        def send(machines, who='admin'):
            return self.api({'action': 'set_programs', 'machines': machines}, who)[0]

        java = item('process', 'java.exe', 6144)
        self.assertEqual(send({'72': dict(minutes=10, items=[item(), java, item()])}), 200)
        doc = saved()
        self.assertEqual((doc['document'], doc['contract_version']), ('program_settings', '1.11.0'))
        self.assertEqual(doc['machines'], {'72': dict(minutes=10, items=[item(), java])})
        # one machine at a time: the others stay
        self.assertEqual(send({'9': dict(minutes=5, items=[item(name='Écoute')])}), 200)
        self.assertEqual(set(saved()['machines']), {'72', '9'})
        self.assertEqual(send({'72': dict(minutes=10, items=[])}), 200)
        self.assertEqual(set(saved()['machines']), {'9'})
        before = saved()
        good = dict(minutes=10, items=[item()])
        for wrong in (
            {},
            'x',
            {'0': good},
            {'../1': good},
            {'72': 'x'},
            {'72': good | dict(minutes=11)},
            {'72': good | dict(minutes='10')},
            {'72': good | dict(items='x')},
            {'72': good | dict(items=[item('driver')])},
            {'72': good | dict(items=[item(name=' ')])},
            {'72': good | dict(items=[item(name='x' * 201)])},
            {'72': good | dict(items=[item(limit=10)])},
            {'72': good | dict(items=[item('process', 'x', 0)])},
            {'72': good | dict(items=[item('process', 'x', 1.5)])},
            {'72': good | dict(items=[item(name=f's{i}') for i in range(51)])},
        ):
            with self.subTest(wrong=str(wrong)[:80]):
                self.assertEqual(send(wrong), 400)
        self.assertEqual(send({'72': good}, 'reader'), 403)
        self.assertEqual(saved(), before, 'a refused request changes nothing')

    # ------------------------------------------------------------------ requests
    def test_requests_are_checked_then_queued(self):
        ok = [
            ({'action': 'mac_refresh', 'device_ids': [3, 3, 7]}, {'device_ids': [3, 7]}),
            ({'action': 'dns_test', 'network': '10.98.1.9/24'}, {'network': '10.98.1.0/24'}),
            (
                {'action': 'delete_backup', 'file': 'librepulse-backup-2026-12-01.tar.gz'},
                {'file': 'librepulse-backup-2026-12-01.tar.gz'},
            ),
            ({'action': 'restart', 'unit': 'php8.4-fpm.service'}, {'unit': 'php8.4-fpm.service'}),
            ({'action': 'ssl_check', 'extra': 'ignored'}, {}),
            ({'action': 'programs_read', 'device_id': 72, 'x': 1}, {'device_id': 72}),
            ({'action': 'maintenance', 'command': 'ping', 'device_id': 3, 'x': 1}, {'command': 'ping', 'device_id': 3}),
        ]
        for body, args in ok:
            with self.subTest(body=body):
                self.assertEqual(self.api(body)[0], 200)
                self.assertEqual([r['args'] for r in self.queued() if r['action'] == body['action']], [args])
        self.assertEqual(self.api({'action': 'dns_test', 'network': 'all'})[0], 200)  # « Tester tous les réseaux »
        self.assertIn({'network': 'all'}, [r['args'] for r in self.queued() if r['action'] == 'dns_test'])
        for body in (
            {'action': 'mac_refresh', 'device_ids': []},
            {'action': 'mac_refresh', 'device_ids': ['3']},
            {'action': 'mac_refresh', 'device_ids': list(range(1, 202))},
            {'action': 'dns_test', 'network': 'x'},
            {'action': 'delete_backup', 'file': '../librepulse.conf'},
            {'action': 'maintenance', 'command': 'ping'},
            {'action': 'maintenance', 'command': 'poll', 'device_id': '3; reboot'},
            {'action': 'maintenance', 'command': 'device:remove', 'device_id': 3},
            {'action': 'maintenance', 'command': ['ping'], 'device_id': 3},
            {'action': 'restart', 'unit': 'cron.service'},
            {'action': 'restart', 'unit': 'nginx.service; reboot'},
        ):
            with self.subTest(body=body):
                self.assertEqual(self.api(body)[0], 400)

    def test_catalogue_file_is_left_beside_the_request(self):
        raw = gzip.compress(b'{}')
        body = {'action': 'catalogue_import', 'content': base64.b64encode(raw).decode()}
        self.assertEqual(self.api(body)[0], 200)
        (args,) = [r['args'] for r in self.queued() if r['action'] == 'catalogue_import']
        self.assertEqual(args, {'file': f'catalogue-{hashlib.sha256(raw).hexdigest()}.gz'})
        with open(os.path.join(self.dirs['requests'], args['file']), 'rb') as f:
            self.assertEqual(f.read(), raw)
        for content in (None, '', 'not base64 !', base64.b64encode(b'plain text').decode(), ['x'],
                        base64.b64encode(raw + b'x' * 1500000).decode()):  # fmt: skip
            self.assertEqual(self.api({'action': 'catalogue_import', 'content': content})[0], 400)
        url = 'https://example.org/device-catalogue.json.gz'
        self.assertEqual(self.api({'action': 'catalogue_update', 'url': url})[0], 200)
        for wrong in (None, 'http://example.org/x.gz', 'https://a b', url + '\n', 'https://' + 'x' * 400):
            self.assertEqual(self.api({'action': 'catalogue_update', 'url': wrong})[0], 400)
        self.assertEqual(self.api({'action': 'catalogue_update', 'url': url}, 'reader')[0], 403)

    def test_backup_download_for_administrators(self):
        self.assertEqual(self.call('backups/librepulse-backup-2026-12-01.tar.gz', 'reader')[0], 403)
        status, headers, body = self.call('backups/librepulse-backup-2026-12-01.tar.gz', 'admin')
        self.assertEqual((status, body), (200, b'archive'))
        self.assertIn('attachment', headers['Content-Disposition'])
        self.assertEqual(self.call('backups/../secret.json', 'admin')[0], 404)


class Php81(unittest.TestCase):
    def test_no_callable_written_with_three_dots(self):
        # PHP 8.1 with opcache calls the function at once, without argument, instead of handing it over: the
        # dashboards of Ubuntu 22.04 were not saved. Write fn ($x) => name($x).
        folder = os.path.join(ROOT, 'server')
        for name in sorted(n for n in os.listdir(folder) if n.endswith('.php')):
            with open(os.path.join(folder, name), encoding='utf-8') as f:
                self.assertNotIn('(...)', f.read(), name)


if __name__ == '__main__':
    unittest.main()
