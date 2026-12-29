"""test_install.py - the installer and what it writes, without installing: shell checked by shellcheck, templates
with known placeholders only, nginx configuration accepted by nginx, the same closed lists in core.php (shared by
api.php and the LibreNMS plugin), the interface and the Python tasks (device types, actions, restartable services).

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
from librepulse import config  # noqa: E402
from librepulse.analysis.recognition import DEVICE_TYPES  # noqa: E402
from librepulse.anomalies import AnomalyLog  # noqa: E402
from librepulse.server import maintenance, status, system_logs, tasks  # noqa: E402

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
            for f in ('install.sh', 'uninstall.sh', 'tests/run_tests.sh', 'tests/lint.sh', 'server/librepulse.in')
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

    def test_check_follows_https(self):
        """--check: an http address sent to https (301) is asked again in https on this machine, 401 expected."""
        function = re.search(r'^  api_answer\(\) \{.*?^  \}$', read('install.sh'), re.S | re.M).group(0)
        with tempfile.TemporaryDirectory() as tmp:
            # fake curl: http answers $HTTP (and its redirection), https answers 401 only reached as in a real server
            with open(os.path.join(tmp, 'curl'), 'w') as f:
                f.write(
                    '#!/bin/sh\ncase "$*" in\n'
                    '  *"--resolve lnms.example.org:8443:127.0.0.1"*https://lnms.example.org:8443/*) printf 401 ;;\n'
                    '  *http://127.0.0.1/*) printf "$HTTP" ;;\n  *) printf 000 ;;\nesac\n'
                )
            os.chmod(os.path.join(tmp, 'curl'), 0o755)
            for http, expected in [
                ('401 ', '401 http://127.0.0.1/librepulse/api'),
                (
                    '301 https://lnms.example.org:8443/librepulse/api',
                    '401 http://127.0.0.1/librepulse/api -> https://lnms.example.org:8443/librepulse/api',
                ),
                ('302 http://elsewhere/', '302 http://127.0.0.1/librepulse/api'),
            ]:
                env = dict(os.environ, PATH=f'{tmp}:/usr/bin:/bin', HTTP=http)
                r = subprocess.run(['bash', '-c', f'{function}\napi_answer'], capture_output=True, text=True, env=env)
                self.assertEqual(r.stdout.strip(), expected)

    def test_parts_exist(self):
        parts = re.search(r'^PARTS="([^"]+)"', read('install.sh'), re.M).group(1).split()
        for p in parts:
            self.assertTrue(os.path.exists(os.path.join(ROOT, p)), p)

    def test_cron_lines(self):
        text = render(
            'cron.in',
            USER='librenms',
            BIN='/usr/local/bin/librepulse',
            CONF_DIR='/etc/librepulse',
            LOG_DIR='/var/log/librepulse',
            LANG='fr',
        )
        jobs = [
            line.split()
            for line in text.splitlines()
            if line and not line.startswith('#') and '=' not in line.split()[0]
        ]
        self.assertEqual(
            [(j[5], j[7]) for j in jobs],
            [
                ('librenms', 'collect'),
                ('librenms', 'tasks'),
                ('librenms', 'news'),
                ('librenms', 'watch-loops'),
                ('root', 'restarts'),
                ('librenms', 'desk-map'),
            ],
        )

    def test_logs_of_the_cron_jobs_belong_to_their_user(self):
        # The jobs of the LibreNMS user append to these logs: made by root (first run of install.sh), they stopped
        # every job, the requests of the interface waited forever (3.0.1).
        logs = re.findall(r'^\S+ \S+ \S+ \S+ \S+\s+@USER@ .*>> @LOG_DIR@/(\S+)', read('server', 'cron.in'), re.M)
        self.assertEqual(sorted(logs), ['collect.log', 'desk-map.log', 'loops.log', 'news.log', 'tasks.log'])
        install = read('install.sh')
        made = re.search(
            r'^for f in ([^;]+); do\n(?:\s+#.*\n)?(\s+as_user (sh -c .*) sh "\$LOG_DIR/\$f")\ndone', install, re.M
        )
        self.assertIsNotNone(made, 'install.sh does not give the logs to $RUN_USER')
        # and every log install.sh itself writes in its name: those of 3.0.3 were made by root, the update stopped there
        own = re.findall(r'\blog_to (\S+\.log)', install)
        self.assertEqual(sorted(made.group(1).split()), sorted({*logs, *own}))
        with tempfile.TemporaryDirectory() as folder:
            log = os.path.join(folder, 'plugin.log')
            with open(log, 'w') as f:
                f.write('before\n')
            os.chmod(log, 0o444)
            for _ in range(2):  # a log to take back, then one already right
                subprocess.run(['bash', '-c', f'{made.group(3)} sh "$0"', log], check=True)
                self.assertEqual(os.listdir(folder), ['plugin.log'])
                self.assertEqual(os.stat(log).st_mode & 0o777, 0o640)
                with open(log) as f:
                    self.assertEqual(f.read(), 'before\n')
        checked = re.search(r'^\s+for f in ([^;]+); do\n\s+check "log .*as_user test -w', install, re.M)
        self.assertIsNotNone(checked, 'install.sh --check does not try the logs')
        self.assertEqual(sorted(checked.group(1).split()), sorted(logs))

    @unittest.skipUnless(shutil.which('nginx'), 'nginx missing')
    def test_nginx_accepts_the_configuration(self):
        tmp = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, tmp)
        values = dict(PREFIX='/opt/librepulse', CONF_DIR=tmp, PHP_FPM='unix:/run/php-fpm-librenms.sock')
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


class Safety(unittest.TestCase):
    """The parts of install.sh that protect the server, run on their own in a temporary folder."""

    def script(self, folder, body):
        """The safety functions of install.sh, as they are in the file, then `body`."""
        source = read('install.sh')
        functions = source[source.index('WORK=$(mktemp -d)') : source.index('render() {')]
        text = (
            f'set -Eeuo pipefail\nCHECK=0\nFAILED_LOG="{folder}/failed.log"\n'
            'note() { echo "$*"; }\nwarn() { echo "$*"; }\n'
            f'{functions}\n'
            'older() '
            + re.search(r'^older\(\) (.*)$', source, re.M).group(1)
            + '\n'
            + source[source.index('exec 3>&1 4>&2') : source.index('CHANGING=1\ntitle')]
            + body
        )
        return subprocess.run(['bash', '-c', text], cwd=folder, capture_output=True, text=True, timeout=20)

    CHANGES = 'CHANGING=1\nkeep kept; echo new > kept\nkeep added; echo new > added\nnew_folder sub; mkdir sub\n'

    def test_failure_puts_everything_back(self):
        for how, code in (('false', 1), ('fail "refused"', 1), ('kill -TERM $$; sleep 1', 130)):
            with self.subTest(how=how), tempfile.TemporaryDirectory() as folder:
                with open(os.path.join(folder, 'kept'), 'w', encoding='utf-8') as f:
                    f.write('old\n')
                r = self.script(folder, self.CHANGES + how + '\necho not reached')
                self.assertEqual(r.returncode, code, r.stdout + r.stderr)
                self.assertNotIn('not reached', r.stdout)
                self.assertIn('as it was before the installation', r.stdout)
                self.assertEqual(sorted(os.listdir(folder)), ['failed.log', 'kept'])
                with open(os.path.join(folder, 'kept'), encoding='utf-8') as f:
                    self.assertEqual(f.read(), 'old\n')

    def test_interrupted_inside_a_hidden_command(self):
        """The output of the interrupted command is hidden, not what the installer then says; and it always ends."""
        with tempfile.TemporaryDirectory() as folder:
            body = 'hidden() { kill -TERM $$; sleep 1; }\nhidden >/dev/null 2>&1\necho not reached'
            r = self.script(folder, self.CHANGES + body)
            self.assertEqual(r.returncode, 130, r.stdout + r.stderr)
            self.assertIn('as it was before the installation', r.stdout)
            with open(os.path.join(folder, 'failed.log'), encoding='utf-8') as f:
                self.assertIn('as it was before the installation', f.read())

    def test_success_keeps_the_changes(self):
        with tempfile.TemporaryDirectory() as folder:
            r = self.script(folder, self.CHANGES + 'CHANGING=0')
            self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
            self.assertEqual(sorted(os.listdir(folder)), ['added', 'kept', 'sub'])

    def test_versions_are_compared_as_versions(self):
        with tempfile.TemporaryDirectory() as folder:
            body = 'older 24.2.0 24.10.1; older 3.9 3.10; ! older 8.10 8.2; ! older 8.2 8.2; echo right'
            self.assertIn('right', self.script(folder, body).stdout)

    def test_root_never_writes_in_the_folder_of_the_logs(self):
        """The LibreNMS user owns this folder: a link in place of a log would lead root to any file of the server."""
        install = read('install.sh')
        self.assertEqual(re.findall(r'^.*>\s*"\$LOG_DIR.*$', install, re.M), [])
        for line in re.findall(r'^.*(?:tee|touch|chmod|chown)\b.*\$LOG_DIR/.*$', install, re.M):
            self.assertRegex(line, r'as_user (tee|touch|chmod|sh -c)', line)

    def test_a_log_that_cannot_be_written_stops_nothing(self):
        helpers = re.search(r'^log_to\(\).*\nlast_lines\(\).*$', read('install.sh'), re.M).group(0)
        script = f'''set -euo pipefail; LOG_DIR=/proc/none; as_user() {{ "$@"; }}
{helpers}
echo text | log_to x.log || exit 3
last_lines x.log 5
if sh -c 'exit 7' | log_to x.log; then exit 4; fi'''
        r = subprocess.run(['bash', '-c', script], capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stderr)

    def test_nothing_is_changed_before_the_checks(self):
        """--precheck leaves the script before the first change."""
        source = read('install.sh')
        self.assertLess(source.index('if [ $PRECHECK -eq 1 ]; then\n  echo'), source.index('\nCHANGING=1'))
        self.assertLess(source.index('\nstop_if_problems\n'), source.index('\nCHANGING=1'))

    def test_minimum_versions_agree(self):
        """install.sh, the package of the plugin and the Python tools ask for the same versions."""
        minimum = dict(re.findall(r'^(MIN_\w+)=(\S+)$', read('install.sh'), re.M))
        php = json.loads(read('librenms-plugin', 'composer.json'))['require']['php']
        self.assertEqual(php, f'>={minimum["MIN_PHP_PLUGIN"]}')
        self.assertIn(f'"py{minimum["MIN_PYTHON"].replace(".", "")}"', read('pyproject.toml'))

    def test_read_only_by_default(self):
        self.assertFalse(config.EngineConfig().desk_map)
        example = read('config', 'librepulse.conf.example')
        self.assertIn('\nDESK_MAP = no\n', example)
        for value in ('no', 'yes'):
            conf = config.parse(example.replace('DESK_MAP = no', f'DESK_MAP = {value}'), AnomalyLog())
            self.assertEqual(conf.desk_map, value == 'yes')


class SameLists(unittest.TestCase):
    """The closed lists are written in three languages: they must stay the same."""

    def test_device_types(self):
        self.assertEqual(php_list(read('server', 'core.php'), 'DEVICE_TYPES'), list(DEVICE_TYPES))
        js = re.search(r'export const DEVICE_TYPES = \[(.*?)\];', read('ui', 'core', 'api.js'), re.S).group(1)
        self.assertEqual(re.findall(r"'([a-z_]+)'", js), list(DEVICE_TYPES))

    def test_actions(self):
        api = read('server', 'core.php')
        self.assertEqual(sorted(php_list(api, 'QUEUED')), sorted(tasks.ACTIONS + tasks.ROOT_ACTIONS))
        js = re.search(r'export const REQUESTS = \[(.*?)\];', read('ui', 'core', 'api.js'), re.S).group(1)
        self.assertEqual(sorted(re.findall(r"'([a-z_]+)'", js)), sorted(tasks.ACTIONS + tasks.ROOT_ACTIONS))
        php = re.search(r'const MAINTENANCE = \[(.*?)\];', api).group(1)
        self.assertEqual(
            {name: device == 'true' for name, device in re.findall(r"'(\w+)' => (true|false)", php)},
            {c: c in maintenance.DEVICE_COMMANDS for c in maintenance.COMMANDS},
        )
        schema = json.loads(read('contract', 'schemas', 'server.schema.json'))
        enum = schema['properties']['requests']['items']['properties']['action']['enum']
        self.assertEqual(sorted(enum), sorted(tasks.ACTIONS + tasks.ROOT_ACTIONS + ('invalid',)))

    def test_logs(self):
        php = read('server', 'logs.php')
        files_read = re.findall(r"^    '([a-z_]+)' => \['[A-Z_]+', '", php, re.M)
        self.assertEqual(php_list(php, 'SYSTEM_LOGS'), list(system_logs.LOGS))
        js = re.search(r'const LOGS = \{(.*?)\};', read('ui', 'components', 'server-logs.js')).group(1)
        names = [n for group in re.findall(r'\[(.*?)\]', js) for n in re.findall(r"'([a-z_]+)'", group)]
        self.assertEqual(names, files_read + list(system_logs.LOGS))

    @unittest.skipUnless(shutil.which('php'), 'php missing')
    def test_secrets_are_hidden_the_same_way(self):
        """server/logs.php and system_logs.py hide passwords, tokens and SNMP communities, and leave the rest."""
        cases = [
            (
                "snmpget '-v2c' '-c' 'S3cret' '-Oqv' 'udp:10.98.0.13:161'",
                "snmpget '-v2c' '-c' *** '-Oqv' 'udp:10.98.0.13:161'",
            ),
            ('/usr/bin/snmpwalk -v2c -cS3cret 10.98.0.13', '/usr/bin/snmpwalk -v2c -c*** 10.98.0.13'),
            ("snmpget -v3 -u me -A 'S3cret S3cret' -X S3cret -a SHA", 'snmpget -v3 -u me -A *** -X *** -a SHA'),
            (
                'login {"username":"me","password":"S3cret, S3cret","x":1}',
                'login {"username":"me","password":***,"x":1}',
            ),
            (r'body "{\"password\":\"S3cret\",\"x\":1}"', r'body "{\"password\":***,\"x\":1}"'),
            ('cut {"password":"S3cret S3cret', 'cut {"password":***'),
            ('DB_PASSWORD=S3cret DB_HOST=db', 'DB_PASSWORD=*** DB_HOST=db'),
            ('request: "GET /api?token=S3cret&x=1 HTTP/1.1"', 'request: "GET /api?token=***&x=1 HTTP/1.1"'),
            ('Authorization: Basic UzNjcmV0', 'Authorization: ***'),
            ('X-Auth-Token: S3cret', 'X-Auth-Token: ***'),
            ('sent Bearer S3cretS3cret', 'sent Bearer ***'),
            ('Cookie: a=S3cret; b=S3cret', 'Cookie: ***'),
            ('proxy http://me:S3cret@proxy:3128', 'proxy http://me:***@proxy:3128'),
            (
                "SQL: insert into `devices` (`community`) values (S3cret, 1))",
                'SQL: insert into `devices` (`community`) values ***',
            ),
            (
                'update `devices` set `community` = S3cret where `device_id` = 3',
                'update `devices` set `community` = *** where `device_id` = 3',
            ),
            ("#3 /opt/x.php(12): login('me', 'S3cret')", "#3 /opt/x.php(12): login('***', '***')"),
            ("Access denied for user 'x'@'localhost' (using password: YES)", None),
            ('[2026-12-24T13:05:14][ERROR] RRD: Permission denied', None),
            ('php -c /etc/php.ini x', None),
            ('Médiathèque : 12 €', None),
        ]
        code = 'require $argv[1]; echo json_encode(array_map("LibrePulse\\log_line", json_decode($argv[2])));'
        lines = [line for line, _ in cases]
        r = subprocess.run(
            ['php', '-r', code, os.path.join(ROOT, 'server', 'logs.php'), json.dumps(lines)],
            capture_output=True,
            text=True,
        )
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        for (line, wanted), from_php in zip(cases, json.loads(r.stdout)):
            with self.subTest(line=line):
                self.assertEqual(system_logs.clean(line), wanted or line)
                self.assertEqual(from_php, wanted or line)

    def test_restartable_services(self):
        php = re.search(r"const RESTARTABLE = '/(.*)/';", read('server', 'core.php')).group(1)
        py = status.RESTARTABLE.pattern.replace(r'\Z', '$')
        self.assertEqual(php.replace('\\\\', '\\'), py.replace('\n', ''))


class Plugin(unittest.TestCase):
    """The LibreNMS plugin (librenms-plugin/): what LibreNMS and Composer need of it, and what install.sh and
    uninstall.sh expect. Its real behaviour inside LibreNMS is tried in the lab (docs/install.md, "Tested with")."""

    def test_package(self):
        package = json.loads(read('librenms-plugin', 'composer.json'))
        for script in ('install.sh', 'uninstall.sh'):
            self.assertIn(f'PLUGIN={package["name"]}', read(script), script)
        self.assertIn('librenms/plugin-interfaces', package['require'])
        for provider in package['extra']['laravel']['providers']:
            ns, cls = provider.rsplit('\\', 1)
            prefix = next(k for k in package['autoload']['psr-4'] if provider.startswith(k))
            self.assertTrue(os.path.isfile(os.path.join(ROOT, 'librenms-plugin', 'src', cls + '.php')), provider)
            self.assertEqual(prefix, ns + '\\')

    def test_shared_core_is_namespaced(self):
        """core.php is loaded inside LibreNMS: no global function may clash with Laravel helpers (route, url...)."""
        core = read('server', 'core.php')
        self.assertRegex(core, r'(?m)^namespace LibrePulse;$')
        self.assertIn('require __DIR__ . \'/core.php\'', read('server', 'api.php'))
        self.assertIn(
            "cp \"$PREFIX.new/server/core.php\" \"$PREFIX.new/librenms-plugin/src/core.php\"", read('install.sh')
        )
        for name in re.findall(r"require_once __DIR__ \. '/([a-z]+\.php)'", core):
            self.assertRegex(read('server', name), r'(?m)^namespace LibrePulse;$')
            self.assertIn(
                f'cp "$PREFIX.new/server/{name}" "$PREFIX.new/librenms-plugin/src/{name}"', read('install.sh')
            )

    def test_routes_match_the_interface(self):
        """The plugin answers the same addresses as api.php, below /librepulse/."""
        routes = read('librenms-plugin', 'routes', 'web.php')
        for path in (
            "'librepulse'",
            "'librepulse/index.html'",
            "'librepulse/data'",
            "'librepulse/data/{document}'",
            "'librepulse/backups/{file}'",
            "'librepulse/api'",
        ):
            self.assertIn(path, routes)
        self.assertIn('PreventRequestForgery', routes)  # the API keeps its own protection (header, origin)
        # Apache: the .htaccess of LibreNMS hands no address containing ".js" (so ".json") to LibreNMS
        self.assertIn('data-data-url="data?document="', read('librenms-plugin', 'src', 'PageController.php'))

    def test_plugin_files_have_a_new_address_at_each_installation(self):
        """LibreNMS sends the interface files without a rule for the caches: at one address, a browser mixes the scripts of two
        versions (3.2.0: « does not provide an export named »)."""
        install = read('install.sh')
        self.assertRegex(install, r'mv "\$PREFIX\.new/ui\.copy" "\$PREFIX\.new/ui/v-')
        # never a link to its own folder: Composer follows it until it fails (« failed to resolve, got false »)
        self.assertNotRegex(install, r'ln -\w+ \. ')
        page = read('librenms-plugin', 'src', 'PageController.php')
        self.assertIn("glob($dir . '/v-*', GLOB_ONLYDIR)", page)
        self.assertIn("self::uiPath($s['UI_DIR'])", page)

    def test_interface_finds_its_files_from_its_own_folder(self):
        """In the plugin the page is /librepulse/ but its files are in /plugins/librepulse/: links to the files of
        the interface go through UI_URL (folder of the scripts), never through the address of the page."""
        for path in glob.glob(os.path.join(ROOT, 'ui', '**', '*.js'), recursive=True):
            with open(path, encoding='utf-8') as f:
                text = f.read()
            self.assertIsNone(re.search(r"""(?<!URL\()['"`](?:docs|img|print|css)/[\w-]+\.""", text), path)


if __name__ == '__main__':
    unittest.main()
