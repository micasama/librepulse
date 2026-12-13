"""test_install.py - the installer and what it writes, without installing: shell checked by shellcheck, templates
with known placeholders only, nginx configuration accepted by nginx, the same closed lists in api.php, the interface
and the Python tasks (device types, actions, restartable services).

The full installation (nginx, then Apache, on a real LibreNMS) is tried in the lab: docs/install.md, "Tested with".
micasama - GPL-3.0-or-later
"""

import glob
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, ROOT)
from supervision.analysis.recognition import DEVICE_TYPES  # noqa: E402
from supervision.server import status, tasks  # noqa: E402

PLACEHOLDERS = {'PREFIX', 'CONF_DIR', 'LOG_DIR', 'BIN', 'USER', 'LANG', 'PHP_FPM', 'PHP_HANDLER', 'PYTHON'}


def read(*path):
    with open(os.path.join(ROOT, *path), encoding='utf-8') as f:
        return f.read()


def php_list(text, name):
    m = re.search(rf'const {name} = \[(.*?)\];', text, re.S)
    return re.findall(r"'([a-z_]+)'", m.group(1))


def render(template, **values):
    text = read('server', template)
    for k, v in values.items():
        text = text.replace(f'@{k}@', v)
    return text


class Installer(unittest.TestCase):
    @unittest.skipUnless(shutil.which('shellcheck'), 'shellcheck missing')
    def test_shellcheck(self):
        files = [
            os.path.join(ROOT, f)
            for f in ('install.sh', 'uninstall.sh', 'tests/run_tests.sh', 'tests/lint.sh', 'server/supervision.in')
        ]
        r = subprocess.run(['shellcheck'] + files, capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stdout)

    def test_templates_use_known_placeholders(self):
        for path in glob.glob(os.path.join(ROOT, 'server', '*.in')):
            with open(path, encoding='utf-8') as f:
                found = set(re.findall(r'@([A-Z_]+)@', f.read()))
            self.assertLessEqual(found, PLACEHOLDERS, path)
        install = read('install.sh')
        for p in PLACEHOLDERS:
            self.assertIn(f's#@{p}@#', install, f'install.sh does not render @{p}@')

    def test_parts_exist(self):
        parts = re.search(r'^PARTS="([^"]+)"', read('install.sh'), re.M).group(1).split()
        for p in parts:
            self.assertTrue(os.path.exists(os.path.join(ROOT, p)), p)

    def test_cron_lines(self):
        text = render(
            'cron.in',
            USER='librenms',
            BIN='/usr/local/bin/supervision',
            CONF_DIR='/etc/supervision',
            LOG_DIR='/var/log/supervision',
            LANG='fr',
        )
        jobs = [
            line.split()
            for line in text.splitlines()
            if line and not line.startswith('#') and '=' not in line.split()[0]
        ]
        self.assertEqual(
            [(j[5], j[7]) for j in jobs],
            [('librenms', 'collect'), ('librenms', 'tasks'), ('root', 'restarts'), ('librenms', 'desk-map')],
        )

    @unittest.skipUnless(shutil.which('nginx'), 'nginx missing')
    def test_nginx_accepts_the_configuration(self):
        tmp = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, tmp)
        values = dict(PREFIX='/opt/supervision', CONF_DIR=tmp, PHP_FPM='unix:/run/php-fpm-librenms.sock')
        for name in ('nginx.conf', 'nginx-api.conf'):
            with open(os.path.join(tmp, name), 'w', encoding='utf-8') as f:
                f.write(render(f'{name}.in', **values))
        with open(os.path.join(tmp, 'fastcgi_params'), 'w') as f:
            f.write('fastcgi_param QUERY_STRING $query_string;\n')
        main = os.path.join(tmp, 'main.conf')
        with open(main, 'w', encoding='utf-8') as f:
            f.write(
                f'pid {tmp}/nginx.pid;\nerror_log {tmp}/error.log;\nevents {{}}\nhttp {{\n access_log off;\n'
                f' server {{\n  listen 127.0.0.1:65080;\n  root /opt/librenms/html;\n  include {tmp}/nginx.conf;\n'
                f'  location / {{ try_files $uri /index.php; }}\n }}\n}}\n'
            )
        r = subprocess.run(['nginx', '-t', '-p', tmp, '-c', main], capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stderr)


class SameLists(unittest.TestCase):
    """The closed lists are written in three languages: they must stay the same."""

    def test_device_types(self):
        self.assertEqual(php_list(read('server', 'api.php'), 'DEVICE_TYPES'), list(DEVICE_TYPES))
        js = re.search(r'export const DEVICE_TYPES = \[(.*?)\];', read('ui', 'core', 'api.js'), re.S).group(1)
        self.assertEqual(re.findall(r"'([a-z_]+)'", js), list(DEVICE_TYPES))

    def test_actions(self):
        api = read('server', 'api.php')
        self.assertEqual(sorted(php_list(api, 'QUEUED')), sorted(tasks.ACTIONS + tasks.ROOT_ACTIONS))
        js = re.search(r'export const REQUESTS = \[(.*?)\];', read('ui', 'core', 'api.js'), re.S).group(1)
        self.assertEqual(sorted(re.findall(r"'([a-z_]+)'", js)), sorted(tasks.ACTIONS + tasks.ROOT_ACTIONS))
        schema = json.loads(read('contract', 'schemas', 'server.schema.json'))
        enum = schema['properties']['requests']['items']['properties']['action']['enum']
        self.assertEqual(sorted(enum), sorted(tasks.ACTIONS + tasks.ROOT_ACTIONS + ('invalid',)))

    def test_restartable_services(self):
        php = re.search(r"const RESTARTABLE = '/(.*)/';", read('server', 'api.php')).group(1)
        py = status.RESTARTABLE.pattern.replace(r'\Z', '$')
        self.assertEqual(php.replace('\\\\', '\\'), py.replace('\n', ''))


if __name__ == '__main__':
    unittest.main()
