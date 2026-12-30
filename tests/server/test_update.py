"""test_update.py - « Paramètres > Mise à jour » (librepulse/server/update.py): what root accepts to install, what it does
when a step fails, how it goes back. Temporary folders, a small archive made here, no network, install.sh replaced.

micasama - GPL-3.0-or-later
"""

import errno
import fcntl
import hashlib
import io
import os
import re
import shutil
import sys
import tarfile
import unittest

sys.dont_write_bytecode = True
sys.path[:0] = [
    os.path.dirname(os.path.abspath(__file__)),
    os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))),
]
from test_tasks import NOW, ROOT, Folders  # noqa: E402

from librepulse.server import files, update  # noqa: E402
from librepulse.sources.feeds import RELEASE, FeedError  # noqa: E402


def archive(version='3.4.0', extra=()):
    out = io.BytesIO()
    with tarfile.open(fileobj=out, mode='w:gz') as tar:
        for name, content, mode in (
            ('librepulse/install.sh', b'#!/bin/bash\n', 0o755),
            ('librepulse/librepulse/__init__.py', f"VERSION = '{version}'\n".encode(), 0o644),
        ):
            m = tarfile.TarInfo(name)
            m.size, m.mode = len(content), mode
            tar.addfile(m, io.BytesIO(content))
        for m in extra:
            tar.addfile(m)
    return out.getvalue()


def entry(name, kind=tarfile.REGTYPE, link=''):
    m = tarfile.TarInfo(name)
    m.type, m.linkname = kind, link
    return m


class Update(Folders):
    def setUp(self):
        super().setUp()
        self.prefix = os.path.join(self.tmp, 'opt')
        self.software('3.3.1')
        os.makedirs(os.path.join(self.prefix, 'ui', 'v-3.3.1-1767000000'))
        os.makedirs(os.path.join(self.prefix, 'ui', 'views'))
        self.answers = {}  # word of the command -> [(exit status, output)...]; the last one stays
        self.commands, self.steps = [], []
        self.serve('3.4.0', archive())
        self.count = 0

    def software(self, version):
        os.makedirs(os.path.join(self.prefix, 'librepulse'), exist_ok=True)
        for name, text in (('librepulse/__init__.py', f"VERSION = '{version}'\n"), ('install.sh', '#!/bin/bash\n')):
            with open(os.path.join(self.prefix, name), 'w', encoding='utf-8') as f:
                f.write(text)

    def serve(self, version, raw, digest=None, tag=None):
        name = f'librepulse-{version}.tar.gz'
        base = f'{update.RELEASES}{version}/'
        sha = hashlib.sha256(raw).hexdigest() if digest is None else digest
        assets = [dict(name=name, browser_download_url=base + name, digest=f'sha256:{sha}' if sha else None)]
        assets.append(dict(name=f'{name}.sha256', browser_download_url=f'{base}{name}.sha256'))
        page = f'https://github.com/micasama/librepulse/releases/tag/{version}'
        self.web = {
            RELEASE: dict(tag_name=tag or version, html_url=page, assets=assets),
            base + name: raw,
            f'{base}{name}.sha256': f'{hashlib.sha256(raw).hexdigest()}  {name}\n'.encode(),
        }

    def context(self, installed='3.3.1', **more):
        test = self

        class Reader:
            def __init__(self, proxy):
                test.proxy = proxy

            def get(self, url, etag='', limit=0):
                if url not in test.web:
                    raise FeedError('http', '404')
                if isinstance(test.web[url], FeedError):
                    raise test.web[url]
                return test.web[url], ''

            json = get

        def stream(cmd, folder, on_output, timeout):
            what = cmd[-1] if cmd[-1] in ('--precheck', '--check') else 'install'
            test.commands.append((what, cmd, timeout))
            test.steps.append(files.read_json(test.path())['run']['step'])
            answers = test.answers.get(what, [(0, f'{what} fine\n')])
            code, text = answers.pop(0) if len(answers) > 1 else answers[0]
            if what == 'install' and code == 0:
                test.software(update._version_of(folder))
            on_output(text.encode())
            return code, text.encode()

        return update.Context(
            conf=self.conf, now=lambda: NOW, reader=Reader, stream=stream, pause=lambda s: None,
            prefix=self.prefix, installed=installed, log=lambda text: None, **more,
        )  # fmt: skip

    def path(self):
        return os.path.join(self.conf.paths['ROOT_DIR'], 'update.json')

    def ask(self, what, installed='3.3.1'):
        self.count += 1
        self.request(f'20261230-100000-{self.count:08x}', 'update', {'what': what})
        self.assertEqual(update.run(self.context(installed)), 0)
        self.assertEqual(os.listdir(self.conf.paths['REQUESTS_DIR']), [], 'done once')
        doc = files.read_json(self.path())
        left = os.path.join(self.conf.paths['ROOT_DIR'], 'update')
        self.assertLessEqual(set(os.listdir(left) if os.path.isdir(left) else []), {'previous'}, 'nothing else is left')
        return doc

    def result(self, what='install', installed='3.3.1'):
        run = self.ask(what, installed)['run']
        self.assertEqual(run['finished_at'], NOW)
        self.assertIn(run['code'], update.CODES)
        return run['state'], run['code']

    # ------------------------------------------------------------------ what works
    def test_installs_then_goes_back(self):
        with open(os.path.join(self.conf.paths['ROOT_DIR'], 'install-options'), 'w', encoding='utf-8') as f:
            f.write('--librenms\n/srv/my nms\n--web\nplugin\n--lang\nfr\n')
        doc = self.ask('install')
        run = doc['run']
        self.assertEqual((run['state'], run['code'], run['user']), ('done', 'installed', 'admin'))
        self.assertEqual((run['version_from'], run['version_to'], doc['previous']), ('3.3.1', '3.4.0', '3.3.1'))
        self.assertEqual(run['output'], '--precheck fine\ninstall fine\n--check fine\n')
        self.assertEqual([c[0] for c in self.commands], ['--precheck', 'install', '--check'])
        self.assertEqual(self.steps, ['precheck', 'install', 'verify'])
        self.assertEqual(self.commands[1][2], float('inf'), 'an installation is never killed')
        for _, cmd, _ in self.commands:
            self.assertIn('/usr/sbin', cmd[2], 'cron gives a short PATH')
            at = cmd.index('--librenms')
            self.assertEqual(cmd[at : at + 6], ['--librenms', '/srv/my nms', '--web', 'plugin', '--lang', 'fr'])
        self.assertTrue(self.commands[2][1][7].startswith(self.prefix), 'checked by what is installed')
        kept = os.path.join(self.conf.paths['ROOT_DIR'], 'update', 'previous', 'ui')
        self.assertEqual(os.listdir(kept), ['views'], 'without the copies made by install.sh')
        doc = self.ask('back', '3.4.0')
        self.assertEqual((doc['run']['state'], doc['run']['version_to'], doc['previous']), ('done', '3.3.1', '3.4.0'))
        self.assertEqual(update._version_of(self.prefix), '3.3.1')
        self.assertEqual(os.stat(self.path()).st_mode & 0o777, 0o640)

    def test_only_looks_for_a_version(self):
        doc = self.ask('check')
        self.assertEqual((doc['latest']['version'], doc['check_error'], doc['checked_at']), ('3.4.0', '', NOW))
        self.assertNotIn('run', doc)
        self.web = {}
        self.assertEqual(self.ask('check')['check_error'], 'no_release')
        self.web = {RELEASE: FeedError('unreachable', 'timeout')}
        self.assertEqual(self.ask('check')['check_error'], 'unreachable')
        self.assertEqual(self.commands, [])

    def test_digest_in_the_file_beside(self):
        self.serve('3.4.0', archive(), digest='')
        self.assertEqual(self.result(), ('done', 'installed'))

    # ------------------------------------------------------------------ what is refused, nothing run
    def test_never_another_file(self):
        good = archive()
        cases = [
            ('checksum', lambda: self.serve('3.4.0', good, digest='0' * 64)),
            ('checksum', lambda: self.serve('3.4.0', good, digest='nothing')),
            ('archive', lambda: self.serve('3.4.0', b'not an archive')),
            ('archive', lambda: self.serve('3.4.0', good[: len(good) // 2])),
            ('archive', lambda: self.serve('3.4.0', archive('3.5.0'))),
            ('archive', lambda: self.web[RELEASE].update(assets=[])),
            ('archive', lambda: self.web[RELEASE].update(assets=None)),
            ('up_to_date', lambda: self.serve('3.3.1', archive('3.3.1'))),
            ('up_to_date', lambda: self.serve('3.2.0', archive('3.2.0'))),
            ('no_release', lambda: self.web.clear()),
        ]
        for m in (
            entry('../etc/cron.d/x'), entry('librepulse/../../x'), entry('/etc/x'), entry('other/x'),
            entry('librepulse/link', tarfile.SYMTYPE, '/etc/passwd'), entry('librepulse/hard', tarfile.LNKTYPE, 'x'),
            entry('librepulse/dev', tarfile.CHRTYPE), entry('librepulse/install.sh'),
        ):  # fmt: skip
            cases.append(('archive', lambda m=m: self.serve('3.4.0', archive(extra=[m]))))
        for code, prepare in cases:
            self.serve('3.4.0', good)
            prepare()
            with self.subTest(code=code):
                self.assertEqual(self.result(), ('failed', code))
                self.assertEqual(self.commands, [])
        self.assertFalse({'x', 'etc'} & {n for _, d, f in os.walk(self.tmp) for n in d + f}, 'nothing written beside')

    def test_only_from_its_own_releases(self):
        self.serve('3.4.0', archive())
        for url in (
            'https://example.org/librepulse-3.4.0.tar.gz',
            'https://github.com/other/x/librepulse-3.4.0.tar.gz',
        ):
            self.web[RELEASE]['assets'][0]['browser_download_url'] = url
            self.web[url] = archive()
            self.assertEqual(self.result(), ('failed', 'archive'))
        self.assertEqual(self.commands, [])

    def test_turned_off_or_unknown(self):
        self.conf.self_update = False
        for what in ('install', 'back', 'check'):
            self.assertIsNone(self.ask(what))
        self.conf.self_update = True
        for what in ('--purge', None, ['install']):
            self.assertIsNone(self.ask(what))
        self.assertEqual(self.commands, [])

    def test_nothing_to_go_back_to(self):
        self.assertEqual(self.result('back'), ('failed', 'no_previous'))

    # ------------------------------------------------------------------ steps that fail
    def test_server_not_ready(self):
        for line, code, values in (
            ('   [x]   /opt: 120 MB free, 200 MB needed\n', 'space', dict(free='120', needed='200')),
            ('   [x]   LibreNMS 24.1.0: version 24.2.0 or later is needed\n', 'librenms_old', dict(version='24.1.0', needed='24.2.0')),
            ('   [x]   PHP 8.0: version 8.1 or later is needed\n', 'php_old', dict(version='8.0', needed='8.1')),
            ('   [x]   Python 3.8: version 3.9 or later is needed\n', 'python_old', dict(version='3.8', needed='3.9')),
            ('   [x]   php missing\n', 'not_ready', {}),
        ):  # fmt: skip
            self.answers = {'--precheck': [(1, line)]}
            run = self.ask('install')['run']
            self.assertEqual((run['state'], run['code'], run['values']), ('failed', code, values))
        self.assertEqual({c[0] for c in self.commands}, {'--precheck'})

    def test_words_of_install_sh(self):
        """update.py reads these lines of the installer."""
        with open(os.path.join(ROOT, 'install.sh'), encoding='utf-8') as f:
            source = f.read()
        for words in (
            'echo "This server is as it was before the installation', 'echo "Nothing was changed."',
            'MB free, $MIN_FREE_MB MB needed"', 'need "LibreNMS $LIBRENMS_VERSION: version $needed or later',
            'need "PHP $PHP_VERSION: version $needed or later', 'need "Python $PYTHON_VERSION: version $MIN_PYTHON or later',
        ):  # fmt: skip
            self.assertIn(words, source)
        self.assertEqual(update.MIN_FREE // 1048576, int(re.search(r'^MIN_FREE_MB=(\d+)', source, re.M)[1]))
        self.assertIn(f'OPTIONS={update.OPTIONS}\n', source)

    def test_installation_that_fails(self):
        self.answers = {'install': [(1, 'x\nThis server is as it was before the installation (log: y).\n')]}
        self.assertEqual(self.result(), ('failed', 'restored'))
        self.assertEqual(files.read_json(self.path())['previous'], '')
        self.answers = {'install': [(1, 'The lines above are to be done by hand\n')]}
        self.assertEqual(self.result(), ('failed', 'by_hand'))
        self.assertEqual(files.read_json(self.path())['previous'], '3.3.1', 'perhaps the only whole copy left')

    def test_final_check(self):
        self.answers = {'--check': [(1, 'data: NO\n'), (0, 'fine\n')]}
        self.assertEqual(self.result(), ('done', 'installed'))
        self.software('3.3.1')
        self.answers = {'--check': [(1, 'page: NO\n')]}
        doc = self.ask('install')
        self.assertEqual(
            (doc['run']['state'], doc['run']['code'], doc['previous']), ('warning', 'check_findings', '3.3.1')
        )

    def test_disk_full_and_unforeseen_error(self):
        for error, code in (
            (OSError(errno.ENOSPC, 'full'), 'space'),
            (OSError(5, 'io'), 'error'),
            (KeyError('x'), 'error'),
        ):
            ctx = self.context()

            def broken(*args, error=error):
                raise error

            ctx.stream = broken
            self.request('20261230-110000-00000001', 'update', {'what': 'install'})
            self.assertEqual(update.run(ctx), 0)
            run = files.read_json(self.path())['run']
            self.assertEqual((run['state'], run['code'], run['finished_at']), ('failed', code, NOW))

    def test_interrupted_then_asked_again(self):
        files.write_json(self.path(), dict(run=dict(state='running', step='install', id='x')))
        self.assertEqual(update.run(self.context('3.4.0')), 0)
        self.assertEqual(files.read_json(self.path())['run']['code'], 'interrupted')
        root = os.path.join(self.conf.paths['ROOT_DIR'], 'update')
        shutil.copytree(self.prefix, os.path.join(root, 'previous.new'))
        self.software('3.4.0')
        files.write_json(self.path(), dict(run=dict(state='running', step='install', id='x')))
        self.assertEqual(update.run(self.context('3.4.0')), 0)
        self.assertEqual(files.read_json(self.path())['previous'], '3.3.1')
        doc = self.ask('install', '3.4.0')
        self.assertEqual(
            (doc['run']['code'], doc['previous']), ('installed', '3.3.1'), 'the same version, half installed'
        )
        self.assertEqual(self.result(installed='3.4.0'), ('failed', 'up_to_date'))

    def test_one_at_a_time(self):
        with open(os.path.join(self.conf.paths['ROOT_DIR'], 'update.lock'), 'a') as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            self.request('20261230-100000-00000001', 'update', {'what': 'install'})
            self.assertEqual(update.run(self.context()), 4)

    def test_secrets_and_proxy(self):
        self.conf.news_proxy = 'http://proxy.example:3128'
        self.answers = {'install': [(0, 'DB_PASSWORD=hunter2\n')]}
        self.assertNotIn('hunter2', self.ask('install')['run']['output'])
        self.assertEqual(self.proxy, 'http://proxy.example:3128')
        self.assertIn('HTTPS_PROXY=http://proxy.example:3128', self.commands[0][1])


class Versions(unittest.TestCase):
    def test_newer(self):
        for a, b, expected in (('3.10.0', '3.9.2', True), ('3.1', '3.1.0', False), ('3.0.4', '3.1.0', False)):
            self.assertEqual(update.newer(a, b), expected)


if __name__ == '__main__':
    unittest.main()
