"""test_ui_browser.py - web interface (ui/) in a real browser (optional: skipped without Playwright).

The page is served with the documents of contract/examples/, in which names, descriptions and messages are replaced
by traps (markup that would run if it were not escaped). Every view is drawn in French and English under a strict
Content-Security-Policy; the test fails on a script error, a policy violation, a trap that ran or text left
untranslated. Also checked: refusal of another major version of the contract, the "Desk switches" tile, the requests
sent by an administrator (device corrected, service restart, DNS settings and test, MAC tables read again) and their
absence for a user who is not one.

Browser: the one of Playwright, else SW_CHROME (path of a Chromium binary).
micasama - GPL-3.0-or-later
"""

import base64
import contextlib
import datetime
import functools
import gzip
import http.server
import json
import os
import re
import shutil
import struct
import sys
import tempfile
import threading
import time
import unittest
import urllib.parse
import zipfile

sys.dont_write_bytecode = True
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, ROOT)
from librepulse.analysis.recognition import name_shape  # noqa: E402

UI = os.path.join(ROOT, 'ui')
EXAMPLES = os.path.join(ROOT, 'contract', 'examples')

try:
    from playwright.sync_api import Error as PlaywrightError
    from playwright.sync_api import expect, sync_playwright
except ImportError:
    sync_playwright = None

TRAP = '<img src=x onerror="window.__xss=1">'
TRAP2 = '"><svg onload="window.__xss=2">'
CSP = (
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; "
    "connect-src 'self' https://de1.api.radio-browser.info; media-src 'self' https:; "
    "object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'self'"
)

VIEWS = [
    '#/',
    '#/?show=desk_switch',
    '#/?show=errors',
    '#/?show=outages',
    '#/?show=health',
    '#/?show=loops',
    '#/?show=unused',
    '#/?filter=alerts',
    '#/switch/2',
    '#/switch/2?port=63',
    '#/switch/2?port=86',
    '#/loop/port%3A63%3A1796121720',
    '#/loop/port%3A65%3A1796066400',
    '#/loop/switch%3A9%3A1796125800',
    '#/loop/gone',
    '#/search?q=pc',
    '#/search?q=' + 'img',
    '#/map',
    '#/map?down=1',
    '#/access-points',
    '#/access-points?filter=offline',
    '#/firewalls',
    '#/firewalls?view=boxes',
    '#/firewalls/device%3A11',
    '#/firewalls/device%3A15',
    '#/firewalls/mac%3A00%3A16%3A3e%3A00%3A00%3A05',
    '#/firewalls/gone',
    '#/ups',
    '#/ups/61',
    '#/ups/gone',
    '#/?show=device_ups',
    '#/equipment',
    '#/equipment/70',
    '#/equipment/73',
    '#/equipment/72',
    '#/equipment/gone',
    '#/copies',
    '#/parts',
    '#/parts?show=watch&site=-',
    '#/copies?from=2026-11-01&to=2026-11-30&by=location',
    '#/equipment?kind=storage',
    '#/equipment?kind=system',
    '#/equipment?kind=wifi',
    '#/alerts',
    '#/alerts?show=mine',
    '#/alerts?q=cve&sort=level&days=30',
    '#/settings/news',
    '#/vlans',
    '#/vlans/10',
    '#/vlans/999',
    '#/networks',
    '#/networks?all=1',
    '#/traffic',
    '#/status',
    '#/server',
    '#/tv',
    '#/tv?layout=sober',
    '#/tv?layout=control',
    '#/tv?layout=map',
    '#/tv?layout=wall',
    '#/settings/tv',
    '#/settings',
    '#/settings/maintenance',
    '#/settings/update',
    '#/settings/thresholds',
    '#/switch/999',
    '#/nowhere',
]


def trapped_examples(folder):
    """Copies the examples of the contract, with traps in every free text the interface shows."""
    docs = {}
    for name in os.listdir(EXAMPLES):
        with open(os.path.join(EXAMPLES, name), encoding='utf-8') as f:
            docs[name] = json.load(f)
    sw = docs['switches.json']
    sw['organisation'] = TRAP
    sw['entities'][0]['full_name'] = TRAP2
    s = sw['switches'][0]
    s['location'] = TRAP
    s['model'] = TRAP2
    s['findings'][0]['description'] = TRAP
    s['findings'][5]['hint'] = TRAP2
    s['health_issues'][0]['name'] = TRAP
    fp = docs['faceplate.json']
    fp['device']['location'] = TRAP
    fp['device']['model'] = TRAP2
    fp['device']['brand'] = TRAP2
    fp['device']['os'] = 'comware'  # a family with a command reference
    fp['ports'][0]['description'] = TRAP
    fp['ports'][0]['devices'][0]['name'] = TRAP
    fp['ports'][0]['devices'][0]['vendor'] = TRAP2
    fp['ports'][0]['devices'][0]['proof']['detail'] = TRAP2
    fp['ports'][1]['neighbours'][0]['platform'] = TRAP
    fp['aggregates'][0]['name'] = TRAP
    fp['aggregates'][0]['description'] = TRAP2
    fp['health']['components'][1]['name'] = TRAP2
    docs['endpoints.json']['items'][0]['name'] = 'img ' + TRAP
    docs['endpoints.json']['port_descriptions'][0]['description'] = 'img ' + TRAP2
    docs['vlans.json']['vlans'][0]['name'] = TRAP
    docs['vlans.json']['switches'][0]['ports'][0]['description'] = TRAP2
    docs['links.json']['nodes'][0]['name'] = TRAP
    docs['access-points.json']['items'][0]['name'] = TRAP
    box = docs['firewalls.json']['firewalls'][0]['members'][0]
    box['name'] = TRAP
    box['version'] = box['serial'] = TRAP2
    box['alerts'] = [dict(category='fan', name=TRAP, state='warning', text=TRAP2)]
    box['interfaces'][0]['description'] = TRAP
    box['links'][0]['description'] = TRAP2
    docs['firewalls.json']['firewalls'][2]['name'] = TRAP2
    ups = docs['ups.json']['ups']
    ups[2]['name'] = ups[2]['version'] = ups[1]['outlets'][0]['name'] = ups[1]['states'][0]['text'] = TRAP
    ups[2]['model'] = ups[2]['location'] = ups[1]['brand'] = ups[1]['probes'][0]['name'] = TRAP2
    machines = {m['device_id']: m for m in docs['equipment.json']['equipment']}
    server, nas = machines[70], machines[73]
    server['name'] = server['members'][1]['name'] = server['disks'][5]['text'] = server['arrays'][0]['name'] = TRAP
    server['model'] = server['location'] = server['disks'][5]['name'] = server['reasons'][0]['names'][0] = TRAP2
    server['cpu_model'] = server['serial'] = server['supplies'][0]['name'] = server['fans'][0]['name'] = TRAP
    nas['brand'] = nas['volumes'][0]['name'] = nas['states'][0]['text'] = nas['temperatures'][0]['name'] = TRAP
    nas['members'][0]['system'] = nas['members'][0]['version'] = machines[76]['name'] = TRAP2
    watched = machines[72]['programs']['items']
    watched[0]['name'] = watched[3]['version'] = docs['programs.json']['services'][1]['name'] = TRAP
    watched[1]['name'] = docs['programs.json']['software'][0]['version'] = TRAP2
    docs['program-settings.json']['machines']['72']['items'][0]['name'] = TRAP
    old_printer = docs['page-counters.json']['printers'][1]
    old_printer['name'] = old_printer['location'] = TRAP
    old_printer['model'] = old_printer['serial'] = TRAP2
    docs['networks.json']['networks'][0]['example_name'] = TRAP
    loop = docs['loops.json']['loops'][0]
    loop['description'] = loop['stranger']['name'] = TRAP
    loop['connected_to'] = TRAP2
    way = docs['loop-details.json']['items'][0]
    way['switches'][0]['switch'] = way['spread'][0]['switch'] = way['events'][2]['name'] = TRAP
    way['switches'][1]['location'] = way['links'][0]['ends'][0]['port'] = TRAP2
    docs['loop-live.json']['items'][0]['events'][0]['switch'] = TRAP
    news = docs['news.json']
    move = int(time.time()) - news['generated_at']  # the band forgets old alerts
    news['generated_at'] += move
    for item in news['alerts'] + news['tech']:
        for k in ('published_at', 'updated_at'):
            if item.get(k):
                item[k] += move
    for source in news['sources']:
        source['read_at'] += move
    news['sources'][-1]['name'] = news['tech'][0]['title'] = TRAP
    news['tech'][0]['source'] = news['brands'][0]['name'] = TRAP2
    news['alerts'][0]['title'] = news['alerts'][0]['risks'][0] = TRAP
    news['alerts'][0]['affected'][0] = news['products'][0] = news['alerts'][1]['title'] = TRAP2
    news['alerts'][1]['product'] = TRAP2
    docs['news-settings.json']['products'][0] = TRAP2
    docs['anomalies.json']['items'][0]['message'] = TRAP
    docs['anomalies.json']['items'][1]['subject'] = TRAP2
    docs['schema.json']['features'][1]['effects'][0]['effect'] = TRAP
    srv = docs['server.json']
    srv['requests'][0]['message'] = TRAP
    srv['requests'][1]['user'] = TRAP2
    srv['certificate']['subject'] = TRAP
    srv['certificate']['names'][0] = TRAP2
    srv['checks'][0]['values']['version'] = TRAP
    srv['dns_tests'][0]['results'][0]['name'] = TRAP
    docs['dns-settings.json']['servers'][0]['name'] = TRAP2
    docs['corrections.json']['devices']['00:16:46:00:00:01']['name'] = TRAP
    places = {'faceplate.json': ('devices', '2.json'), 'programs.json': ('programs', '72.json')}
    for place, _ in places.values():
        os.makedirs(os.path.join(folder, place))
    for name, doc in docs.items():
        target = os.path.join(folder, *places.get(name, (name,)))
        with open(target, 'w', encoding='utf-8') as f:
            json.dump(doc, f)


# smallest valid PNG, for a LibreNMS graph
PNG = bytes.fromhex(
    '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489'
    '0000000b49444154789c63f80f040009fb03fdfb5e6b2b0000000049454e44ae426082'
)


def write(path, doc, age=0):
    """Document changed; `age` in seconds, as the test server compares dates to the second."""
    with open(path + '.tmp', 'w', encoding='utf-8') as f:
        json.dump(doc, f)
    os.utime(path + '.tmp', (time.time() - age,) * 2)
    os.replace(path + '.tmp', path)


class Server:
    """Serves ui/ at /, the data folder at /data/, records POST /api; the page gets data-api-url="api"."""

    def __init__(self, data):
        self.posts = []
        self.logs, self.log_answers = [], {}
        self.admin = True
        self.update, self.update_enabled = None, True  # answers of « Paramètres > Mise à jour »
        self.user, self.accounts = 1, None  # {user id: account} once the server keeps the dashboards (3.2)
        self.account_status = 200
        self.data_query = False  # documents asked as data?document=<path>, as the LibreNMS plugin does
        self.data_asked = []
        server = self

        class Handler(http.server.SimpleHTTPRequestHandler):
            def translate_path(self, path):
                path = path.split('?')[0]
                if path.startswith('/data/'):
                    return os.path.join(data, path[len('/data/') :])
                return os.path.join(UI, path.lstrip('/') or 'index.html')

            def end_headers(self):
                self.send_header('Content-Security-Policy', CSP)
                self.send_header('X-Content-Type-Options', 'nosniff')
                super().end_headers()

            def do_GET(self):
                if self.path.startswith('/data?document='):
                    document = urllib.parse.unquote(self.path[len('/data?document=') :])
                    server.data_asked.append(document)
                    self.path = '/data/' + document
                if self.path.split('?')[0] in ('/', '/index.html'):
                    with open(os.path.join(UI, 'index.html'), encoding='utf-8') as f:
                        body = f.read().replace('data-api-url=""', 'data-api-url="api"')
                    if server.data_query:
                        body = body.replace('data-data-url="data/"', 'data-data-url="data?document="')
                    body = body.encode()
                    self.send_response(200)
                    self.send_header('Content-Type', 'text/html; charset=utf-8')
                    self.end_headers()
                    self.wfile.write(body)
                    return
                super().do_GET()

            def do_POST(self):
                length = int(self.headers.get('Content-Length', 0))
                body = json.loads(self.rfile.read(length))
                if body.get('action') == 'whoami':
                    answer = dict(ok=True, user='someone', admin=server.admin, restart_enabled=True)
                    if server.accounts is not None:
                        answer |= server.account_state()
                elif body.get('action') == 'set_account' and server.account_status != 200:
                    self.send_response(server.account_status)
                    self.end_headers()
                    return
                elif body.get('action') == 'log':  # asked again every few seconds: not kept among the posts
                    server.logs.append(body)
                    answer = dict(
                        ok=True, log=body['log'], source='', read_at=int(time.time()), pending=False, lines=[]
                    )
                    answer |= dict(state='ok') | server.log_answers.get(body['log'], {})
                elif body.get('action') == 'update' and body['what'] == 'state':  # the same
                    answer = dict(ok=True, enabled=server.update_enabled, request='', update=server.update)
                else:
                    server.posts.append((self.path, dict(self.headers), body))
                    answer = dict(ok=True, request='20261213-120000-0123abcd')
                    if body.get('action') == 'set_account':
                        server.set_account(body)
                self.send_response(200)
                self.send_header('Content-Type', 'application/json')
                self.end_headers()
                self.wfile.write(json.dumps(answer).encode())

            def log_message(self, *args):
                pass

        self.httpd = http.server.ThreadingHTTPServer(('127.0.0.1', 0), Handler)
        self.url = f'http://127.0.0.1:{self.httpd.server_address[1]}/'
        threading.Thread(target=self.httpd.serve_forever, daemon=True).start()

    def account_state(self):
        shared = [
            dict(board, owner=owner, owner_name=f'user{owner}', id=i)
            for owner, account in self.accounts.items()
            for i, board in account['boards'].items()
            if board['shared'] and owner != self.user
        ]
        return dict(user_id=self.user, account=self.accounts.get(self.user), shared_boards=shared)

    def set_account(self, body):
        """As change_account() of server/accounts.php (tried by tests/server/test_api.py)."""
        account = self.accounts.setdefault(self.user, dict(opening='', boards={}, prefs={}))
        for i, change in body.get('boards', {}).items():
            if change is None:
                account['boards'].pop(i, None)
            elif i in account['boards'] or change.get('create'):
                board = account['boards'].setdefault(i, dict(name='', shared=False, entities=[], values={}))
                board.update({k: v for k, v in change.items() if k in ('name', 'shared', 'entities')})
                values = board['values'] | change.get('values', {})
                board['values'] = {k: v for k, v in values.items() if v is not None}
        account['prefs'] = {k: v for k, v in (account['prefs'] | body.get('prefs', {})).items() if v is not None}
        account['opening'] = body.get('opening', account['opening'])
        if account['opening'] not in account['boards']:
            account['opening'] = next(iter(account['boards']), '')

    def close(self):
        self.httpd.shutdown()
        self.httpd.server_close()


def launch(playwright):
    try:
        return playwright.chromium.launch()
    except PlaywrightError:
        path = os.environ.get('SW_CHROME')
        if not path:
            raise unittest.SkipTest('no browser for Playwright (set SW_CHROME)') from None
        return playwright.chromium.launch(executable_path=path, args=['--no-sandbox'])


@unittest.skipUnless(sync_playwright, 'Playwright absent')
class Browser(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.mkdtemp()
        cls.data = os.path.join(cls.tmp, 'data')
        trapped_examples(cls.data)
        cls.server = Server(cls.data)
        cls.pw = sync_playwright().start()
        try:
            cls.browser = launch(cls.pw)
        except unittest.SkipTest:
            cls.pw.stop()
            cls.server.close()
            raise

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.pw.stop()
        cls.server.close()
        shutil.rmtree(cls.tmp)

    def page(self, locale):
        context = self.browser.new_context(locale=locale, viewport={'width': 1300, 'height': 900})
        page = context.new_page()
        page.problems = []
        page.on('pageerror', lambda e: page.problems.append(f'error: {e}'))
        # the browser asks for /favicon.ico by itself; the test server has none
        page.on(
            'console',
            lambda m: (
                page.problems.append(f'console: {m.text}')
                if m.type == 'error' and not m.location.get('url', '').endswith('/favicon.ico')
                else None
            ),
        )
        page.add_init_script(
            "document.addEventListener('securitypolicyviolation', e => "
            "console.error('CSP ' + e.violatedDirective + ' ' + e.blockedURI))"
        )
        return page

    def without_loops(self, page):
        """The loop of the examples adds a tile and a line of its own to the home page."""
        with open(os.path.join(EXAMPLES, 'loops.json'), encoding='utf-8') as f:
            doc = {**json.load(f), 'loops': [], 'transit': [], 'spanning_tree': []}
        page.route(re.compile(r'/data/loops\.json'), lambda route: route.fulfill(json=doc))

    def visit(self, page, view):
        page.goto(self.server.url + view)
        page.wait_for_selector('main#view > :not(.loading)', timeout=5000)
        page.wait_for_timeout(150)

    def test_every_view_in_both_languages(self):
        for locale, lang in (('fr-FR', 'fr'), ('en-GB', 'en')):
            page = self.page(locale)
            for view in VIEWS:
                with self.subTest(lang=lang, view=view):
                    self.visit(page, view)
                    self.assertEqual(page.evaluate('document.documentElement.lang'), lang)
                    self.assertIsNone(page.evaluate('window.__xss'), 'a trap ran')
                    self.assertEqual(
                        page.locator(
                            'main img:not(.custom-logo, .tv-logo, .brand-plate img), main svg[onload], main [onerror]'
                        ).count(),
                        0,
                    )
                    text = page.inner_text('body')
                    self.assertNotRegex(
                        text, 'Un problème est survenu en dessinant|drawing this page', 'view not drawn'
                    )
                    self.assertNotRegex(
                        text,
                        r'\b(home|switch|port|status|settings|codes|errors|nav|firewalls|ups|equipment|chassis|loops|loop_page|alerts|health)\.[a-z_]+\b',
                        'untranslated key',
                    )
                    self.assertEqual(page.problems, [])
            page.context.close()

    def test_tv_logo_and_readable_age(self):
        page = self.page('fr-FR')
        self.visit(page, '#/tv')
        # the LibrePulse logo when no logo is chosen; an old reading in days and hours, not in minutes
        self.assertTrue(page.get_attribute('#tv-logo', 'src').endswith('img/logo.svg'))
        page.locator('#tv-fresh.stale').wait_for()
        self.assertRegex(page.text_content('#tv-fresh'), r'depuis \d+ j \d+ h$')
        self.assertTrue(
            page.evaluate(
                "document.querySelector('#tv-logo').complete && document.querySelector('#tv-logo').naturalWidth > 0"
            )
        )
        self.assertEqual(page.problems, [])
        page.context.close()

    def tv_page(self, entities=('HQ', 'Core'), faults=False):
        """Page whose TV mode reads a small network of today: two switches per entity, every one linked to the first."""
        now = int(time.time()) - 60
        docs = {}
        for name in ('switches', 'links', 'traffic', 'access-points'):
            with open(os.path.join(EXAMPLES, name + '.json'), encoding='utf-8') as f:
                docs[name] = json.load(f)
            docs[name]['generated_at'] = now
        model = docs['switches']['switches'][0]
        switches = [
            dict(
                model,
                device_id=i + 1,
                name=f'sw-{entity}-{k}',
                entity=entity,
                findings=[],
                last_polled_at=now,
                health=dict(model['health'], state='ok', critical=0),
            )
            for i, (entity, k) in enumerate((e, k) for e in entities for k in (1, 2))
        ]
        entity = docs['switches']['entities'][0]
        docs['switches'].update(entities=[dict(entity, id=e, name=e) for e in entities], switches=switches)
        node = docs['links']['nodes'][0]
        link = docs['links']['links'][0]
        docs['links'].update(
            nodes=[
                dict(node, id=f'device:{s["device_id"]}', device_id=s['device_id'], name=s['name'], entity=s['entity'])
                for s in switches
            ],
            links=[
                dict(link, a={'node': 'device:1', 'port': '1'}, b={'node': f'device:{s["device_id"]}', 'port': '1'})
                for s in switches[1:]
            ],
        )
        docs['traffic']['points'] = [
            dict(t=now - 300 * i, access_in_bps=1e6 * (i % 7 + 1), access_out_bps=5e5, by_entity={})
            for i in range(50, -1, -1)
        ]
        if faults:
            switches[1].update(reachable=False, last_polled_at=now - 600)
            finding = next(f for f in model['findings'] if f['kind'] == 'outages')
            switches[2]['findings'] = [dict(finding, last_outage_at=now - 7200, outages_24h=3, port='GE1/0/24')]
            docs['access-points']['items'][0].update(reachable=False, down_since=now - 3600)
            docs['links']['links'][1]['oper_status'] = docs['links']['links'][2]['oper_status'] = 'down'
        page = self.page('fr-FR')
        page.tv = docs
        page.route(
            re.compile(r'/data/(switches|links|traffic|access-points)\.json'),
            lambda route: route.fulfill(json=page.tv[re.search(r'/data/([a-z-]+)\.json', route.request.url)[1]]),
        )
        return page

    def test_tv_layouts_with_faults(self):
        page = self.tv_page(faults=True)
        for layout in ('sober', 'control', 'map', 'wall', 'classic'):
            with self.subTest(layout=layout):
                self.visit(page, f'#/tv?layout={layout}')
                zone = page.locator(f'#tv-zone.tv-layout-{layout}')
                expect(zone).to_contain_text('sw-HQ-2')  # the switch offline is always named
                if layout == 'classic':
                    expect(page.locator('#tv-weather')).to_contain_text('1 switch injoignable')
                    expect(zone).to_contain_text('GE1/0/24 · 3 coupures')
                    expect(page.locator('#tv-banner')).to_be_hidden()
                else:
                    expect(page.locator('#tv-banner')).to_contain_text('sw-HQ-2')
                    expect(page.locator('#tv-weather')).to_contain_text('3 / 4')
                self.assertNotIn('undefined', page.inner_text('#tv'))
                self.assertNotIn('NaN', page.inner_html('#tv'))
                # everything stays on the screen
                self.assertLessEqual(
                    page.evaluate("document.querySelector('#tv-zone').getBoundingClientRect().bottom"), 900
                )
                if layout == 'classic':
                    continue
                if layout == 'sober':
                    expect(page.locator('#tv-banner')).to_contain_text('le roulement reste sur ce site')
                else:
                    self.assertNotIn('roulement', page.inner_text('#tv-banner'))
                    expect(zone).to_contain_text('GE1/0/24 coupé 3 fois, rétabli') if layout != 'control' else None
        self.visit(page, '#/tv?layout=control')
        expect(page.locator('.tv-load.ko')).to_contain_text('coupée')
        expect(page.locator('#tv-line circle')).to_have_count(3)  # switch, watched port, access point
        self.visit(page, '#/tv?layout=map')
        expect(page.locator('.tv-hive')).to_have_attribute(
            'aria-label', 'HQ : 1 / 2, 1 hors ligne ; Core : 2 / 2, 1 port à surveiller'
        )
        expect(page.locator('#tv-map .tv-node')).to_have_count(0)
        self.assertEqual(page.problems, [])
        page.context.close()

    def test_tv_with_an_ignored_switch(self):
        # 3.0.4: « 3 / 4 en ligne » was followed by « tous répondent » when the switch offline is ignored
        page = self.tv_page(faults=True)
        page.add_init_script("""localStorage.setItem('librepulse.preferences.v1', '{"ignored_switches": [2]}')""")
        for layout in ('sober', 'control', 'map', 'wall'):
            with self.subTest(layout=layout):
                self.visit(page, f'#/tv?layout={layout}')
                page.reload()
                expect(page.locator('#tv-weather.ok')).to_contain_text('1 ignoré')
                expect(page.locator('#tv')).not_to_contain_text(re.compile('tous répondent|Tous les switchs', re.I))
        self.assertEqual(page.problems, [])
        page.context.close()

    def test_tv_counts_the_switches_offline_that_do_not_fit(self):
        page = self.tv_page(entities=('HQ', 'Core', 'Sites', 'Labs', 'Annex', 'Depot'))
        for s in page.tv['switches']['switches']:
            s['reachable'] = False
        for layout in ('sober', 'control', 'map'):
            with self.subTest(layout=layout):
                self.visit(page, f'#/tv?layout={layout}')
                expect(page.locator('.tv-offline .tv-more')).to_be_visible()
                shown = page.locator('.tv-offline .tv-down:visible').count()
                self.assertGreater(shown, 0)
                expect(page.locator('.tv-offline .tv-more')).to_have_text(f'… +{12 - shown}')
        self.assertEqual(page.problems, [])
        page.context.close()

    def test_labels_of_the_faceplate_never_overlap(self):
        """Access points on neighbouring ports: as many levels of labels as needed, all inside the drawing."""
        with open(os.path.join(self.data, 'devices', '2.json'), encoding='utf-8') as f:
            doc = json.load(f)
        port = next(p for p in doc['ports'] if p['medium'] == 'rj45')
        point = dict(name='ap-with-a-long-name', reachable=True)
        doc['members'] = [dict(doc['members'][0], copper_ports=24)]
        doc['ports'] = [
            dict(port, port_id=1000 + n, number=n, neighbours=[], devices=[], access_points=[point])
            for n in range(1, 25)
        ]
        page = self.page('fr-FR')
        page.route(re.compile(r'/data/devices/2\.json'), lambda route: route.fulfill(json=doc))
        self.visit(page, '#/switch/2')
        expect(page.locator('.faceplate .label')).to_have_count(24)
        bad = page.evaluate("""() => {
          const view = document.querySelector('.faceplate').viewBox.baseVal;
          const boxes = [...document.querySelectorAll('.faceplate .label rect')].map((e) => e.getBBox());
          const outside = boxes.filter((b) => b.y < view.y || b.y + b.height > view.y + view.height || b.x + b.width > view.width);
          const over = boxes.filter((a, i) => boxes.some((b, j) => j > i && a.x < b.x + b.width && b.x < a.x + a.width
            && a.y < b.y + b.height && b.y < a.y + a.height));
          return outside.length + over.length;
        }""")
        self.assertEqual(bad, 0)
        self.assertEqual(page.problems, [])
        page.context.close()

    def test_port_and_its_label_lit_together(self):
        page = self.page('fr-FR')
        self.visit(page, '#/switch/2')
        label = page.locator('.faceplate .label').first
        key = label.get_attribute('data-label')
        port = page.locator(f'.faceplate g[data-port="{key}"]').first
        label.hover()
        expect(port).to_have_class(re.compile('pointed'))
        expect(page.locator('.bubble')).to_be_visible()
        self.assertEqual(page.locator('.faceplate g.port.pointed').count(), 1)
        port.hover()
        expect(label).to_have_class(re.compile('pointed'))
        yellow = 'rgb(253, 224, 71)'
        expect(label.locator('rect')).to_have_css('fill', yellow)
        port.click()  # selected: the label stays lit without the mouse
        page.mouse.move(2, 2)
        label = page.locator(f'.faceplate g.label[data-label="{key}"]')
        expect(label.locator('rect')).to_have_css('fill', yellow)
        inside = label.evaluate(
            "l => l.querySelector('rect').getBBox().width - l.querySelector('text').getBBox().width"
        )
        self.assertGreater(inside, 8, 'the letters fill the label')
        expect(page.locator('.faceplate .pointed')).to_have_count(0)
        expect(page.locator('.bubble')).to_be_hidden()
        self.visit(page, '#/firewalls')
        self.assertEqual(page.locator('.bubble').count(), 1, 'the bubble of the page left is gone')
        # a followed firewall: the interface of the socket; another one: why nothing is known
        page.locator('.fw-member .socket-up').first.hover()
        expect(page.locator('.bubble')).to_contain_text('actif')
        self.visit(page, '#/firewalls/mac%3A00%3A16%3A3e%3A00%3A00%3A05')
        page.click('.fw-thumb[data-model="fg60f"]')
        page.locator('.fw-faces .socket-unknown').first.hover()
        expect(page.locator('.bubble')).to_contain_text('non supervisé')
        self.assertEqual(page.problems, [])
        page.context.close()

    def test_devices_that_share_the_name_of_their_model(self):
        page = self.page('fr-FR')
        self.visit(page, '#/')
        counts = page.evaluate("""async () => {
          const { countDevices } = await import('./views/home-details.js');
          const cards = (n, name, name_source, type) => Array.from({ length: n }, (_, i) => (
            { mac: `${name}${i}`, name, name_source, type }));
          return [
            cards(87, 'Mitel 6920w', 'lldp', 'phone'), cards(3, 'SIP-T46', 'lldp', 'phone'), cards(30, 'IPCAM', 'lldp', 'camera'),
            cards(3, 'backup', 'lldp', 'server'), cards(6, 'kis.example.org', 'dns', 'server'), cards(5, '', 'none', 'unknown'),
          ].map(countDevices);
        }""")
        self.assertEqual(counts, [87, 3, 30, 1, 1, 5])
        with open(os.path.join(self.data, 'endpoints.json'), encoding='utf-8') as f:
            doc = json.load(f)
        for item in doc['items']:
            item['vendor'] = ''
        model = next(i for i in doc['items'] if i['type'] == 'workstation')
        doc['items'] += [
            dict(model, name='', mac=f'00:16:3a:01:{i // 256:02x}:{i % 256:02x}', port_devices=900) for i in range(900)
        ]
        page.route(re.compile(r'/data/endpoints\.json'), lambda route: route.fulfill(json=doc))
        page.evaluate(
            "localStorage.setItem('librepulse.preferences.v1', JSON.stringify({home_tiles: ['device_workstation']}))"
        )
        page.reload()
        page.click('[data-tile="device_workstation"]')
        expect(page.locator('main')).to_contain_text('maintenance:fetch-ouis')
        expect(page.locator('.pl [title^="900 appareils derrière ce port"]').first).to_have_text('900')
        expect(page.locator('main')).to_contain_text('Afficher 180 de plus (reste 8')  # a list cut short says so
        page.context.close()

    def test_nothing_wider_than_the_screen(self):
        page = self.tv_page()
        page.unroute_all()
        for width in (390, 768, 1000, 1085, 1100, 1300, 1325):
            page.set_viewport_size({'width': width, 'height': 900})
            for view in ('#/', '#/networks', '#/vlans'):
                with self.subTest(width=width, view=view):
                    self.visit(page, view)
                    self.assertLessEqual(page.evaluate('document.documentElement.scrollWidth'), width)
        page.context.close()

    def test_address_cut_in_the_middle(self):
        page = self.page('fr-FR')
        self.visit(page, '#/%')
        self.assertIn('error-box', page.inner_html('main'))
        self.assertEqual(page.problems, [])
        page.context.close()

    def test_tv_map_with_one_site_and_a_switch_back_online(self):
        page = self.tv_page(entities=('HQ',), faults=False)
        page.tv['switches']['switches'][1].update(reachable=False)
        page.clock.install()
        self.visit(page, '#/tv?layout=map')
        hive = page.locator('.tv-hive')
        expect(hive).to_have_attribute('aria-label', 'HQ : 1 / 2, 1 hors ligne')
        page.tv['switches']['switches'][1].update(reachable=True)
        page.tv['switches']['generated_at'] += 30
        page.clock.run_for(31000)
        expect(hive).to_have_attribute('aria-label', 'HQ : 2 / 2')
        expect(page.locator('.tv-events li.ok')).to_contain_text('sw-HQ-2 revenu en ligne')
        self.assertEqual(page.problems, [])
        page.context.close()

    def test_tv_map_keeps_its_circles_beyond_thirty_sites(self):
        names = [f'Site{i}' for i in range(31)]
        page = self.tv_page(entities=names, faults=True)
        page.clock.install()
        self.visit(page, '#/tv?layout=map')
        expect(page.locator('#tv-map .tv-node')).to_have_count(17)
        expect(page.locator('#tv-map .tv-node.ko')).to_have_count(1)
        expect(page.locator('#tv-map')).to_contain_text('coupée')
        expect(page.locator('#tv-map animateMotion')).not_to_have_count(0)  # traffic on the links
        expect(page.locator('.tv-hive')).to_have_count(0)
        # one site less: the hexagons take the place of the circles, then give it back
        everything = list(page.tv['switches']['switches'])
        page.tv['switches']['switches'] = everything[:-2]
        page.clock.run_for(31000)
        expect(page.locator('.tv-hive')).to_have_count(1)
        expect(page.locator('#tv-map .tv-node')).to_have_count(0)
        page.tv['switches']['switches'] = everything
        page.clock.run_for(31000)
        expect(page.locator('.tv-hive')).to_have_count(0)
        expect(page.locator('#tv-map .tv-node')).to_have_count(17)
        self.assertEqual(page.problems, [])
        page.context.close()

    def preferences(self, page, **values):
        page.add_init_script(
            "localStorage.getItem('librepulse.preferences.v1') || "
            f"localStorage.setItem('librepulse.preferences.v1', {json.dumps(json.dumps(values))})"
        )

    def test_tv_hexagons_open_in_turn(self):
        page = self.tv_page(entities=('HQ', 'Core', 'Labs'), faults=True)  # HQ: offline, Core: port to watch
        labs = page.tv['switches']['switches'][4]
        page.tv['switches']['switches'] += [dict(labs, device_id=100 + i, name=f'sw-more-{i}') for i in range(31)]
        self.preferences(page, tv_hive_seconds=5, tv_effects='none')
        page.clock.install()
        self.visit(page, '#/tv?layout=map')
        hive = page.locator('.tv-hive')
        opened = lambda: page.evaluate("document.querySelector('.tv-hive').dataset.open")  # noqa: E731
        shown = lambda: page.evaluate(  # noqa: E731
            "[document.querySelector('.tv-hive').dataset].map((d) => d.open && d.open + ' ' + d.page)[0]"
        )
        seen = []
        for _ in range(60):
            page.clock.run_for(500)
            if not seen or seen[-1] != shown():
                seen.append(shown())
        # the worst first; « Labs » has 33 switches, in two pages; then the sites again
        self.assertEqual(seen[:6], ['', 'HQ 1', 'Core 1', 'Labs 1', 'Labs 2', ''])
        expect(hive).to_have_attribute('data-level', 'none')
        # a site that fails opens at once
        page.tv['switches']['switches'][3].update(reachable=False)
        seen = []
        for _ in range(80):
            page.clock.run_for(500)
            if 'Core : 1 / 2' in hive.get_attribute('aria-label'):
                seen.append(opened())
            if len(seen) == 6:
                break
        self.assertIn(seen[-1], ('HQ', 'Core'))
        self.assertEqual(page.problems, [])
        page.context.close()

    def test_tv_round_goes_on_after_a_reading(self):
        page = self.tv_page(entities=('HQ', 'Core', 'Labs'))
        self.preferences(page, tv_hive_seconds=5, tv_effects='none', tv_refresh_seconds=120)
        page.clock.install()
        self.visit(page, '#/tv?layout=map')
        seen = []
        for _ in range(140):  # the round lasts about 22 s: the reading of the 120th second falls inside a later one
            page.clock.run_for(1000)
            seen.append(page.evaluate("document.querySelector('.tv-hive').dataset.open"))
        opened = [s for i, s in enumerate(seen) if s and (not i or seen[i - 1] != s)]
        order = opened[:3]
        self.assertEqual(sorted(order), ['Core', 'HQ', 'Labs'])
        self.assertEqual(opened, (order * 20)[: len(opened)])  # never back to the first one before the end
        self.assertEqual(page.problems, [])
        page.context.close()

    def test_tv_effects_go_down_on_a_slow_screen(self):
        for auto, last in ((True, 'none'), (False, 'spectacular')):
            with self.subTest(auto=auto):
                page = self.tv_page()
                self.preferences(page, tv_effects_auto=auto)
                page.clock.install()
                # pictures 60 ms apart, whatever this computer can do
                page.add_init_script("""{ let at = 0; const later = window.setTimeout.bind(window);
                  window.requestAnimationFrame = (f) => later(() => { at += 60; f(at); }, 60); }""")
                self.visit(page, '#/tv?layout=map')
                hive = page.locator('.tv-hive')
                expect(hive).to_have_attribute('data-level', 'spectacular')
                page.clock.run_for(22000)
                expect(hive).to_have_attribute('data-level', last)
                self.assertEqual(page.problems, [])
                page.context.close()

    def radio_page(self, faults=False, **values):
        """TV page whose stations are a silent sound; `page.silent`: addresses that do not answer."""
        page = self.tv_page(faults=faults)
        page.silent = set()
        page.asked = []
        rate, seconds = 8000, 40
        size = rate * seconds
        header = b'RIFF' + struct.pack('<I', 36 + size) + b'WAVEfmt '
        header += struct.pack('<IHHIIHH', 16, 1, 1, rate, rate, 1, 8) + b'data' + struct.pack('<I', size)
        sound = header + bytes([128]) * size

        def answer(route):
            url = route.request.url
            page.asked.append(url)
            if any(part in url for part in page.silent):
                route.fulfill(status=404, body='')
            else:
                route.fulfill(body=sound, content_type='audio/wav')

        page.route(re.compile(r'^https://'), answer)
        self.preferences(page, tv_radio=True, **values)
        return page

    def test_tv_radio(self):
        page = self.radio_page()
        self.visit(page, '#/tv')
        radio = page.locator('#tv-radio svg')
        expect(radio).to_have_attribute('aria-label', 'Radio : FIP')
        expect(radio).to_contain_text('en direct')
        self.assertEqual(page.problems, [])
        # the first source no longer answers: the backup
        page.silent.add('fip-midfi')
        page.asked.clear()
        page.reload()
        expect(radio).to_have_attribute('aria-label', 'Radio : FIP')
        self.assertIn('fip-hifi', page.asked[-1])
        # neither does the backup: grey and empty, the reason only in the settings
        page.silent.add('fip-hifi')
        page.reload()
        expect(radio).to_have_attribute('aria-label', 'Radio coupée')
        self.assertEqual(radio.text_content().strip(), '')
        page.wait_for_timeout(300)
        self.visit(page, '#/settings/tv')
        expect(page.locator('.radio-sound')).to_contain_text('la station ne répond pas')
        page.context.close()

    def test_tv_radio_silent(self):
        off = '#/tv'
        page = self.radio_page(faults=True)  # a switch has just gone offline
        self.visit(page, off)
        expect(page.locator('#tv-radio svg')).to_have_attribute('aria-label', 'Radio coupée')
        self.assertEqual(page.asked, [])
        self.assertIn('"failure"', page.evaluate("localStorage.getItem('librepulse.tv.radio')"))
        page.context.close()
        page = self.radio_page(faults=True, tv_radio_fault='keep')
        self.visit(page, off)
        expect(page.locator('#tv-radio svg')).to_have_attribute('aria-label', 'Radio : FIP')
        page.context.close()
        # sound refused by the browser until a key, whichever it is
        page = self.radio_page()
        page.add_init_script("""{ const play = HTMLMediaElement.prototype.play; let allowed = false;
          document.addEventListener('keydown', () => { allowed = true; }, true);
          HTMLMediaElement.prototype.play = function () {
            return allowed ? play.call(this) : Promise.reject(new DOMException('', 'NotAllowedError')); }; }""")
        self.visit(page, off)
        expect(page.locator('#tv-radio svg')).to_have_attribute('aria-label', 'Radio coupée')
        self.assertIn('"alone":false', page.evaluate("localStorage.getItem('librepulse.tv.radio')"))
        page.keyboard.press('ArrowRight')
        expect(page.locator('#tv-radio svg')).to_have_attribute('aria-label', 'Radio : FIP')
        self.assertEqual(page.problems, [])
        page.context.close()
        # radio not turned on: nothing in the header, nothing asked
        page = self.radio_page()
        page.add_init_script("localStorage.setItem('librepulse.preferences.v1', '{}')")
        self.visit(page, off)
        expect(page.locator('#tv-radio')).to_be_hidden()
        self.visit(page, '#/settings/tv')
        page.wait_for_timeout(300)
        self.assertEqual(page.asked, [])
        page.context.close()

    def test_tv_radio_hours(self):
        page = self.page('fr-FR')
        self.visit(page, '#/')
        result = page.evaluate("""async () => {
          const { setPref } = await import('./core/prefs.js');
          const { onAir, validSource } = await import('./core/radio.js');
          const set = (days, from, to) => {
            setPref('tv_radio_days', days); setPref('tv_radio_from', from); setPref('tv_radio_to', to); };
          const at = (day, hour) => onAir(new Date(2026, 11, day, hour, 30));   // 21 December 2026: a Monday
          set('week', 8, 18);
          const out = [at(21, 7), at(21, 8), at(21, 17), at(21, 18), at(26, 10)];
          set('week', 22, 6);    // the night from Friday to Saturday belongs to Friday
          out.push(at(25, 23), at(26, 3), at(26, 23), at(28, 3), at(21, 12));
          set('daily', 8, 24);
          out.push(at(27, 23), at(27, 3));
          const urls = ['https://a.example/x', 'http://a.example/x', 'javascript:1', 'https://u:p@localhost/', 'x'].map(validSource);
          return [out, urls];
        }""")
        self.assertEqual(
            result,
            [
                [False, True, True, False, False, True, True, False, False, False, True, False],
                [True, False, False, False, False],
            ],
        )
        page.context.close()

    def test_tv_radio_settings(self):
        page = self.radio_page()
        page.silent.update(('francemusique', 'franceinter-midfi'))
        found = [
            dict(
                stationuuid='1', name=TRAP, url_resolved='https://radio.example/trap', country=TRAP2, codec='MP3', hls=0
            ),
            dict(stationuuid='2', name='Plain', url_resolved='http://radio.example/plain', hls=0),
            dict(stationuuid='3', name='France Musique', url_resolved='https://radio.example/new', codec='AAC', hls=0),
        ]
        page.route(re.compile(r'^https://de1\.api\.radio-browser\.info/'), lambda route: route.fulfill(json=found))
        self.visit(page, '#/settings/tv')
        badge = lambda name: page.locator(f'[data-answer="{name}"]')  # noqa: E731
        expect(badge('fip')).to_have_text('Répond')
        expect(badge('franceinter')).to_have_text('Sur la source de secours')
        expect(badge('francemusique')).to_have_text('Ne répond plus')
        # another source found in the directory; a http one cannot be played: not offered
        page.click('[data-edit="francemusique"]')
        page.click('[data-radio="other"]')
        expect(page.locator('.radio-found')).to_have_count(2)
        self.assertIsNone(page.evaluate('window.__xss'))
        page.locator('[data-take]').first.click()  # the one of this very name comes first
        expect(page.locator('#radio-url')).to_have_value('https://radio.example/new')
        page.click('[data-radio="test"]')
        expect(page.locator('#settings-message')).to_contain_text('La source répond.')
        page.click('[data-radio="save"]')
        expect(badge('francemusique')).to_have_text('Répond')
        # a station by hand: complete address asked, Enter saves without closing the window
        page.click('[data-radio="add"]')
        page.fill('#radio-name', 'Mine')
        page.fill('#radio-url', 'http://radio.example/mine')
        page.press('#radio-url', 'Enter')
        expect(page.locator('#settings-message')).to_contain_text('https://')
        page.fill('#radio-url', 'https://radio.example/mine')
        page.press('#radio-url', 'Enter')
        expect(page.locator('.radio-line')).to_have_count(7)
        page.locator('.radio-line', has_text='Mine').locator('input').check()
        page.select_option('#set-radio-days', 'week')
        page.select_option('#set-radio-from', '7')
        page.click('[data-tv-effects="calm"]')
        page.select_option('#set-hive-seconds', '15')
        page.select_option('#set-hive-page', '45')
        page.select_option('#set-hive-open', 'faults')
        kept = json.loads(page.evaluate("localStorage.getItem('librepulse.preferences.v1')"))
        self.assertEqual(
            {
                k: kept[k]
                for k in (
                    'tv_radio_days',
                    'tv_radio_from',
                    'tv_effects',
                    'tv_hive_seconds',
                    'tv_hive_page',
                    'tv_hive_open',
                )
            },
            dict(
                tv_radio_days='week',
                tv_radio_from=7,
                tv_effects='calm',
                tv_hive_seconds=15,
                tv_hive_page=45,
                tv_hive_open='faults',
            ),
        )
        self.assertEqual([s['name'] for s in kept['tv_radio_stations']], ['France Musique', 'Mine'])
        self.assertEqual(kept['tv_radio_station'], kept['tv_radio_stations'][1]['id'])
        # back to the source of LibrePulse
        page.click('[data-edit="francemusique"]')
        page.click('[data-radio="restore"]')
        expect(badge('francemusique')).to_have_text('Ne répond plus')
        self.assertIsNone(page.evaluate('window.__xss'))
        self.assertEqual([p for p in page.problems if '404' not in p], [])
        page.context.close()

    def test_tv_layout_chosen_in_the_settings(self):
        page = self.tv_page()
        self.visit(page, '#/tv')
        expect(page.locator('#tv-zone')).to_have_class('tv-zone tv-layout-map')
        self.visit(page, '#/settings/tv')
        # the options of the live map are there only when it is chosen
        expect(page.locator('#set-effects')).to_be_visible()
        page.click('[data-tv-layout="wall"]')
        expect(page.locator('#set-effects')).to_be_hidden()
        page.click('[data-tv-layout="map"]')
        expect(page.locator('#set-effects')).to_be_visible()
        page.click('[data-tv-layout="wall"]')
        expect(page.locator('[data-tv-layout="wall"]')).to_have_attribute('aria-checked', 'true')
        expect(page.locator('[data-tv-layout="wall"]')).to_be_focused()
        expect(page.locator('dialog.settings-dialog code')).to_contain_text('#/tv?layout=wall')
        page.keyboard.press('Escape')
        self.visit(page, '#/tv')
        expect(page.locator('#tv-zone')).to_have_class('tv-zone tv-layout-wall')
        expect(page.locator('.tv-card')).to_have_count(2)
        # the address wins for one screen; an unknown layout is ignored
        self.visit(page, '#/tv?layout=sober')
        expect(page.locator('#tv-zone')).to_have_class('tv-zone tv-layout-sober')
        self.visit(page, '#/tv?layout=other')
        expect(page.locator('#tv-zone')).to_have_class('tv-zone tv-layout-wall')
        self.assertEqual(page.problems, [])
        page.context.close()

    def test_an_open_tab_takes_the_new_version(self):
        """LibrePulse updated while a tab is open: the tab loads the new page, but not under someone who types."""
        meta = json.load(open(os.path.join(EXAMPLES, 'meta.json'), encoding='utf-8'))
        meta['generator']['version'] = '3.1.0'
        page = self.page('fr-FR')
        page.route('**/data/meta.json*', lambda route: route.fulfill(json=meta))
        page.clock.install()
        self.visit(page, '#/')
        expect(page.locator('#footer .version')).to_have_text('3.1.0')
        page.evaluate('window.sameTab = true')
        meta['generated_at'] += 300  # a new run of the same version: nothing is loaded again
        page.clock.run_for(61000)
        self.assertTrue(page.evaluate('window.sameTab === true'))
        page.wait_for_timeout(500)  # the view is drawn again: a new search field
        page.locator('main input').first.focus()
        meta['generator']['version'] = '3.1.1'
        meta['generated_at'] += 300
        page.clock.run_for(61000)
        expect(page.locator('#footer .version')).to_have_text('3.1.1')
        self.assertTrue(page.evaluate('window.sameTab === true'))
        page.evaluate('document.activeElement.blur()')
        meta['generated_at'] += 300
        with page.expect_event('load', timeout=5000):
            page.clock.run_for(61000)
        self.assertTrue(page.evaluate('window.sameTab === undefined'))
        expect(page.locator('#footer .version')).to_have_text('3.1.1')
        self.assertEqual(page.problems, [])
        page.context.close()

    def test_settings_left_open_during_an_update(self):
        """The update is asked from « Paramètres »: the tab loads the new page as soon as this window is closed."""
        meta = json.load(open(os.path.join(EXAMPLES, 'meta.json'), encoding='utf-8'))
        meta['generator']['version'] = '3.3.1'
        page = self.page('fr-FR')
        page.route('**/data/meta.json*', lambda route: route.fulfill(json=meta))
        page.clock.install()
        self.visit(page, '#/settings/update')
        page.wait_for_selector('.settings-dialog[open]')
        page.evaluate('window.sameTab = true')
        meta['generator']['version'] = '3.3.2'
        meta['generated_at'] += 300
        page.clock.run_for(61000)
        expect(page.locator('#footer .version')).to_have_text('3.3.2')
        self.assertTrue(page.evaluate('window.sameTab === true'))
        with page.expect_event('load', timeout=5000):
            page.click('.settings-dialog .dialog-close')
        self.assertTrue(page.evaluate('window.sameTab === undefined'))
        self.assertEqual(page.problems, [])
        page.context.close()

    def test_tv_buttons_inside_the_left_panel(self):
        page = self.tv_page()
        # the view asks for the full screen, granted late on a slow computer: it hides the button this test looks at
        page.add_init_script('Element.prototype.requestFullscreen = () => Promise.reject(new Error())')
        self.visit(page, '#/vlans')
        self.visit(page, '#/tv?layout=map')
        page.mouse.move(700, 300)
        buttons = page.locator('.tv-commands')
        expect(buttons.locator('[data-tv="full"]')).to_be_visible()
        box, panel = buttons.bounding_box(), page.locator('.tv-column').first.bounding_box()
        self.assertGreater(box['x'], panel['x'] + 10)
        self.assertLess(box['y'] + box['height'], panel['y'] + panel['height'] - 10)
        page.click('[data-tv="leave"]')
        expect(page.locator('#tv')).to_have_count(0)
        self.assertEqual(page.problems, [])
        page.context.close()

    def test_tv_classic_alerts(self):
        """The layout of 2.10.1: counters, columns, band, alert window that shrinks after 5 minutes, cross for good."""
        page = self.tv_page(faults=True)
        doc = page.tv['switches']
        doc['switches'][1].update(reachable=True)
        for sw in doc['switches']:
            sw['health'] = dict(sw['health'], state='ok', critical=0)
        doc['switches'][3]['health'] = dict(doc['switches'][3]['health'], state='critical', critical=1)
        outage = doc['switches'][2]['findings'].pop()
        page.clock.install()
        self.visit(page, '#/tv?layout=classic')
        expect(page.locator('#tv-weather')).to_contain_text('1 switch en alerte')
        expect(page.locator('.tv-kpi')).to_have_count(5)
        expect(page.locator('.tv-entity')).to_have_count(2)
        expect(page.locator('.tv-dot.ok')).to_have_count(3)
        expect(page.locator('.tv-band')).to_contain_text('Aucune coupure à surveiller')
        expect(page.locator('.tv-popup')).to_be_hidden()

        doc['switches'][1].update(reachable=False)
        doc['switches'][2]['findings'].append(outage)
        doc['generated_at'] += 30
        page.clock.run_for(31000)
        expect(page.locator('.tv-popup .tv-alert')).to_have_count(2)
        expect(page.locator('.tv-popup')).to_contain_text('sw-HQ-2')
        expect(page.locator('.tv-popup')).to_contain_text('3 coupures de port')
        expect(page.locator('#tv-banner')).to_be_hidden()  # the window takes its place
        expect(page.locator('#tv-weather')).to_contain_text('1 switch injoignable')
        expect(page.locator('.tv-dot.ko.blink').first).to_contain_text('sw-HQ-2')
        expect(page.locator('.tv-band')).to_contain_text('GE1/0/24 · 3 coupures')

        doc['generated_at'] += 300  # the data stays fresh
        page.clock.run_for(5 * 60 * 1000)
        expect(page.locator('.tv-popup')).to_be_hidden()
        expect(page.locator('.tv-box .tv-chip')).to_have_count(2)
        self.visit(page, '#/')
        self.visit(page, '#/tv?layout=classic')  # kept by the browser
        expect(page.locator('.tv-box .tv-chip')).to_have_count(2)
        page.locator('.tv-chip', has_text='GE1/0/24').click()
        expect(page.locator('.tv-popup .tv-alert')).to_have_count(1)
        page.click('.tv-popup [data-dismiss]')
        expect(page.locator('.tv-popup')).to_be_hidden()

        # back online: said in the box; a later outage of the same port is a new alert, even with the same count
        doc['switches'][1].update(reachable=True)
        outage['last_outage_at'] += 60
        doc['generated_at'] += 30
        page.clock.run_for(31000)
        expect(page.locator('.tv-chip.ok')).to_contain_text('sw-HQ-2')
        expect(page.locator('.tv-popup .tv-alert')).to_contain_text('Coupure de port')
        page.keyboard.press('t')
        expect(page.locator('.tv-popup .tv-alert')).to_have_count(2)
        expect(page.locator('.tv-popup')).to_contain_text('ESSAI')
        self.assertEqual(page.problems, [])
        page.context.close()

    def test_tv_classic_shows_every_switch(self):
        """Many entities: several rows, nothing outside the screen; many switches: the list goes by itself."""
        page = self.tv_page(entities=[f'Site {i}' for i in range(14)])
        # some browsers grant the full screen without a click, and a full screen cannot be resized
        page.add_init_script('Element.prototype.requestFullscreen = () => Promise.reject(new Error())')
        self.visit(page, '#/tv?layout=classic')
        expect(page.locator('.tv-entity')).to_have_count(14)
        for width, height in ((1920, 1080), (1366, 768), (1024, 768)):
            with self.subTest(width=width):
                page.set_viewport_size({'width': width, 'height': height})
                page.wait_for_timeout(600)
                outside = """[...document.querySelectorAll('.tv-entity, .tv-bottom')].filter((e) => {
                    const r = e.getBoundingClientRect();
                    return r.right > innerWidth || r.bottom > innerHeight || r.height < 30; }).length"""
                self.assertEqual(page.evaluate(outside), 0)
        doc = page.tv['switches']
        doc['entities'] = doc['entities'][:1]
        doc['switches'] = [
            dict(doc['switches'][0], device_id=i, name=f'switch-{i}' + 'x' * (60 if i == 9 else 0))
            for i in range(1, 200)
        ]
        self.visit(page, '#/')
        self.visit(page, '#/tv?layout=classic')
        dots = page.locator('.tv-dots.scroll')
        expect(dots.locator('.tv-dot')).to_have_count(199)
        for _ in range(40):  # the list waits for a few seconds, then goes by itself
            page.wait_for_timeout(500)
            if dots.evaluate('(box) => box.scrollTop') > 5:
                break
        self.assertGreater(dots.evaluate('(box) => box.scrollTop'), 5)
        self.assertEqual(page.problems, [])
        page.context.close()

    def test_traps_are_shown_as_text(self):
        page = self.page('en-GB')
        self.visit(page, '#/switch/2?port=63')
        self.assertIn(TRAP, page.inner_text('.panel'))
        self.assertIn(TRAP, page.inner_text('main'))
        self.visit(page, '#/')
        self.assertIn(TRAP, page.title())  # organisation, title of the home page
        page.context.close()

    def test_loop_band(self):
        page = self.page('fr-FR')
        self.visit(page, '#/')
        band = page.locator('.lp-loop-band')
        expect(band).to_have_count(1)
        expect(band).to_have_attribute('role', 'alert')
        text = band.locator('.lp-loop-text').first
        for words in (
            'Boucle probable sur sw-hq-1, port GE1/0/1',
            TRAP,
            'broadcast/s',
            'habituel 40/s',
            'débrancher le port GE1/0/1',
        ):
            self.assertIn(words, text.inner_text())
        # only the loop that is probable and goes on; the copies of the text are not read twice
        self.assertNotIn('sw-annex-1', band.inner_text())
        self.assertEqual(band.locator('.lp-loop-text:not([aria-hidden])').count(), 1)
        expect(page.locator('body')).to_have_class(re.compile('has-loop'))
        header, box = page.locator('.app-header').bounding_box(), band.bounding_box()
        self.assertAlmostEqual(box['y'], header['y'] + header['height'], delta=1)
        self.assertEqual(box['height'], 46)
        page.mouse.wheel(0, 600)
        page.wait_for_timeout(200)
        self.assertAlmostEqual(band.bounding_box()['y'], header['height'], delta=1)  # stays under the header
        # the same band goes from page to page: its text does not start again
        page.evaluate("document.querySelector('.lp-loop-band').dataset.same = '1'")
        band.locator('a').click()
        page.wait_for_url('**#/loop/port%3A63%3A1796121720')
        expect(page.locator('.lp-loop-band[data-same]')).to_have_count(1)
        # TV mode: under its top line
        self.visit(page, '#/tv')
        expect(page.locator('.tv-top + .lp-loop-tv')).to_have_count(1)
        # hidden for an hour, on every page and after a new load, but only this loop
        self.visit(page, '#/')
        band.locator('button').click()
        expect(band).to_have_count(0)
        expect(page.locator('body')).not_to_have_class(re.compile('has-loop'))
        page.reload()
        page.wait_for_selector('#tiles')
        page.wait_for_timeout(300)
        expect(band).to_have_count(0)
        saved = page.evaluate("JSON.parse(localStorage.getItem('librepulse.loops_hidden.v1'))")
        self.assertEqual(len(saved), 1)
        page.evaluate(
            "localStorage.setItem('librepulse.loops_hidden.v1', JSON.stringify({'another loop': Date.now() + 1e6}))"
        )
        page.reload()
        expect(band).to_have_count(1)
        self.assertEqual(page.problems, [])
        page.context.close()

    def test_news_band(self):
        page = self.page('fr-FR')
        band = page.locator('.news-band')
        self.visit(page, '#/')
        expect(page.locator('.lp-loop-band')).to_be_visible()
        expect(band).to_be_hidden()  # a loop goes first
        self.without_loops(page)
        page.reload()
        expect(band).to_be_visible()
        text = band.locator('.news-text').first.inner_text()
        for words in (TRAP, 'Marque vue ici · 12 appareils', 'Déjà exploitée', 'CERT-FR'):
            self.assertIn(words, text)
        self.assertEqual(band.locator('.news-text:not([aria-hidden])').count(), 1)
        self.assertGreater(
            page.evaluate("document.querySelector('.news-band').getAnimations({subtree: true}).length"), 0
        )
        header, box = page.locator('.app-header').bounding_box(), band.bounding_box()
        self.assertAlmostEqual(box['y'], header['y'] + header['height'], delta=1)
        self.assertEqual(box['height'], 46)
        # only on the home page
        band.locator('.news-actions a').click()
        page.wait_for_selector('.alert-row')
        expect(band).to_have_count(0)
        # there, or turned off in the settings: no button hides it
        self.visit(page, '#/')
        expect(band.locator('.news-text').first).to_be_visible()
        expect(band.locator('button')).to_have_count(0)
        switch = page.locator('#set-news_home_on')
        self.visit(page, '#/settings/news')
        switch.click()
        expect(band).to_have_count(0)
        switch.click()
        expect(band.locator('.news-text').first).to_be_visible()  # back at once, behind the dialog
        self.assertEqual(page.problems, [])
        page.context.close()

    def test_newer_version_in_the_footer(self):
        page = self.page('fr')
        self.visit(page, '#/')
        update = page.locator('#footer a.update')
        expect(update).to_have_text('Version 99.0.0 disponible')
        self.assertEqual(update.get_attribute('href'), '#/settings/update')  # an administrator: the button
        newer = '''async ([there, here]) => {
            const { newerRelease } = await import('./core/news.js');
            return newerRelease({ release: { version: there, url: '' } }, here) !== null; }'''
        for there, here, expected in (
            ('3.10.0', '3.9.2', True),
            ('3.1.0', '3.1.0', False),
            ('3.1', '3.1.0', False),
            ('3.0.4', '3.1.0', False),
            ('4.0.0', '3.9.9', True),
        ):
            with self.subTest(there=there, here=here):
                self.assertEqual(page.evaluate(newer, [there, here]), expected)

    def test_news_band_without_movement(self):
        context = self.browser.new_context(locale='en-GB', reduced_motion='reduce')
        page = context.new_page()
        self.without_loops(page)
        self.visit(page, '#/')
        expect(page.locator('.news-band')).to_be_visible()
        self.assertEqual(page.evaluate("document.querySelector('.news-band').getAnimations({subtree: true}).length"), 0)
        self.assertEqual(page.locator('.news-text:visible').count(), 1)
        context.close()

    def test_alerts_page(self):
        page = self.page('fr-FR')
        self.visit(page, '#/alerts')
        mine = page.locator('.alert-row.mine')
        first = mine.first
        for words in (TRAP, 'Marque vue ici', 'Alerte en cours', 'Lu ici', 'CVSS 9,8'):
            self.assertIn(words, first.inner_text())
        self.assertNotIn('vulnérable', page.inner_text('main'))
        links = page.eval_on_selector_all('.alert-row a[target]', '(l) => l.map((a) => [a.protocol, a.rel])')
        self.assertTrue(links)
        self.assertEqual({tuple(x) for x in links}, {('https:', 'noopener noreferrer')})
        # treated: out of the list, kept by the browser, and put back
        count, name = mine.count(), first.get_attribute('id')
        first.locator('[data-done]').click()
        expect(mine).to_have_count(count - 1)
        page.reload()
        expect(mine).to_have_count(count - 1)
        page.locator('[data-more="done"]').click()
        page.locator(f'#{name} [data-done]').click()
        expect(mine).to_have_count(count)
        page.locator('[data-filter="cve"]').click()
        page.wait_for_url('**#/alerts?show=cve')
        self.assertNotIn('CERT-FR ·', page.inner_text('main'))
        # one alert asked by the band
        self.visit(page, f'#/alerts?id={name.removeprefix("alert-")}')
        expect(page.locator(f'#{name}.asked')).to_be_visible()
        self.assertEqual(page.problems, [])
        page.context.close()

    def test_alerts_search_sort_filters(self):
        page = self.page('fr-FR')
        self.visit(page, '#/alerts')
        rows, search = page.locator('.alert-row'), page.locator('#alert-search')

        def ids():
            return [
                x.removeprefix('alert-') for x in page.eval_on_selector_all('.alert-row', '(l) => l.map((a) => a.id)')
            ]

        total = rows.count()
        self.assertEqual(total, 6)
        # one list in the order asked, kept in the address
        for sort, first, last in (
            ('newest', 'CERTFR-2026-ALE-901', 'CERTFR-2026-AVI-9001'),
            ('oldest', 'CERTFR-2026-AVI-9001', 'CERTFR-2026-ALE-901'),
            ('level', 'CERTFR-2026-ALE-901', 'CERTFR-2026-AVI-9001'),
        ):
            page.select_option('[data-choice="sort"]', sort)
            page.wait_for_url(f'**#/alerts?sort={sort}')
            self.assertEqual((ids()[0], ids()[-1], len(ids())), (first, last, total))
        page.select_option('[data-choice="sort"]', 'name')
        names = ids()
        self.assertLess(names.index('CERTFR-2026-AVI-9001'), names.index('CERTFR-2026-ALE-903'))  # Axis, Fortinet
        page.select_option('[data-choice="sort"]', 'name_desc')
        self.assertEqual(ids(), names[::-1])
        page.select_option('[data-choice="sort"]', 'importance')
        # words in any order, without accents; the CVE found is the one shown, and the field keeps the focus
        search.press_sequentially('privileges elevation')
        expect(rows).to_have_count(1)
        expect(search).to_be_focused()
        search.fill('cve-2026-900007')
        expect(rows).to_have_count(1)
        expect(rows).to_contain_text('CVE-2026-900007, CVE-2026-900006')
        expect(page.locator('.alert-count')).to_contain_text('1 alerte sur 6')
        page.reload()
        expect(rows).to_have_count(1)
        expect(search).to_have_value('cve-2026-900007')
        # a handled alert is found too
        rows.locator('[data-done]').click()
        expect(page.locator('.alert-row.done')).to_have_count(1)
        page.locator('.alert-row.done [data-done]').click()
        search.fill('introuvable')
        expect(page.locator('#alert-list')).to_contain_text('Aucune alerte à traiter ne correspond')
        page.locator('[data-clear="all"]').click()
        expect(rows).to_have_count(total)
        # filters together
        page.select_option('[data-choice="level"]', 'exploited')
        expect(rows).to_have_count(3)
        page.select_option('[data-choice="brand"]', 'cisco')
        expect(rows).to_have_count(1)
        page.select_option('[data-choice="brand"]', '')
        page.select_option('[data-choice="days"]', '7')
        self.assertEqual(ids(), ['CERTFR-2026-ALE-901'])
        # each kind has its mark and its label
        page.locator('[data-clear="all"]').click()
        kinds = page.eval_on_selector_all(
            '.alert-row', '(l) => l.map((a) => [a.dataset.kind, a.querySelector(".alert-source span").textContent])'
        )
        self.assertEqual(
            {tuple(k) for k in kinds},
            {
                ('certfr_alert', 'Alerte'),
                ('certfr_notice', 'Avis'),
                ('cisa', 'Faille exploitée'),
                ('cve', 'CVE critique'),
            },
        )
        self.assertEqual(page.locator('.alert-source svg').count(), total)
        # a brand under the pointer shows its alerts; the list stays while it is read, a click keeps the choice
        brand = page.locator('[data-brand="axis"]')
        brand.hover()
        expect(rows).to_have_count(1)
        self.assertEqual(ids(), ['CERTFR-2026-AVI-9001'])
        self.assertNotIn('brand=', page.url)
        rows.first.hover()
        page.wait_for_timeout(900)
        expect(rows).to_have_count(1)
        page.locator('.alert-sources').hover()
        expect(rows).to_have_count(total)
        brand.click()
        page.wait_for_url('**#/alerts?brand=axis')
        expect(brand).to_have_attribute('aria-pressed', 'true')
        expect(page.locator('[data-choice="brand"]')).to_have_value('axis')
        page.locator('.alert-sources').hover()
        page.wait_for_timeout(900)
        expect(rows).to_have_count(1)
        page.locator('[data-brand^="product:"]').first.click()
        expect(rows).to_have_count(1)
        # the band asks for an alert the filters hide: they give way
        self.visit(page, '#/alerts?level=exploited&id=CERTFR-2026-AVI-9001')
        expect(page.locator('.alert-row.asked')).to_have_count(1)
        # a brand that appears under a still pointer does not take it away
        box = page.locator('[data-brand="cisco"]').bounding_box()
        page.goto('about:blank')
        page.mouse.move(box['x'] + 5, box['y'] + 5)
        self.visit(page, '#/alerts?id=CERTFR-2026-AVI-9001')
        page.locator('[data-brand="cisco"]').dispatch_event('pointerover', dict(pointerType='mouse', bubbles=True))
        page.wait_for_timeout(600)
        expect(page.locator('.alert-row.asked')).to_have_count(1)
        self.assertEqual(page.problems, [])
        page.context.close()

    def test_news_settings(self):
        page = self.page('fr-FR')
        self.visit(page, '#/settings/news')
        self.server.posts.clear()
        page.locator('[data-source="cve"]').click()
        expect(page.locator('[data-source="cve"]')).not_to_be_checked()
        page.fill('#set-news-feed', 'http://news.example.org/a')
        page.locator('[data-add="set-news-feed"]').click()
        page.wait_for_timeout(200)
        self.assertEqual(len(self.server.posts), 1, 'http address refused')
        page.fill('#set-news-feed', 'https://news.example.org/a')
        page.press('#set-news-feed', 'Enter')
        expect(page.locator('.news-item', has_text='https://news.example.org/a')).to_have_count(1)
        sent = [body for _, _, body in self.server.posts]
        self.assertEqual([b['action'] for b in sent], ['set_news'] * 2)
        self.assertEqual(sent[1]['sources'], ['certfr', 'cisa', 'lmi'])
        self.assertIn('https://news.example.org/a', sent[1]['feeds'])
        page.locator('#set-news_home_on').click()  # this browser only
        self.assertEqual(len(self.server.posts), 2)
        self.without_loops(page)
        self.visit(page, '#/')
        page.wait_for_timeout(300)
        expect(page.locator('.news-band')).to_have_count(0)
        # someone who is not an administrator reads them, and changes nothing
        self.server.admin = False
        self.addCleanup(setattr, self.server, 'admin', True)
        page.reload()
        self.visit(page, '#/settings/news')
        expect(page.locator('[data-source="certfr"]')).to_be_disabled()
        expect(page.locator('[data-add]')).to_have_count(0)
        self.assertEqual(page.problems, [])
        page.context.close()

    def test_loop_band_without_movement(self):
        context = self.browser.new_context(
            locale='fr-FR', reduced_motion='reduce', viewport={'width': 1300, 'height': 900}
        )
        page = context.new_page()
        self.visit(page, '#/')
        band = page.locator('.lp-loop-band')
        expect(band).to_have_count(1)
        self.assertEqual(
            page.evaluate("document.querySelector('.lp-loop-band').getAnimations({subtree: true}).length"), 0
        )
        self.assertEqual(band.locator('.lp-loop-text:visible').count(), 1)
        context.close()

    def test_loop_on_the_pages(self):
        page = self.page('fr-FR')
        self.visit(page, '#/')
        # first by itself, and nothing to remove: it was not chosen
        tile = page.locator('#tiles [data-tile-id]').first
        self.assertEqual(tile.get_attribute('data-tile-id'), 'loops')
        self.assertEqual(tile.locator('.tile-remove').count(), 0)
        todo = page.locator('.wl-todo .wl-row').first
        expect(todo).to_contain_text('Boucle probable · port GE1/0/1')
        tile.click()
        page.wait_for_selector('#tile-detail.open')
        rows = page.locator('#tile-detail tbody tr')
        self.assertEqual(rows.count(), 5)  # two loops, the link in transit, the one that is over, the one held
        self.assertIn(TRAP, rows.nth(0).inner_text())
        for i, words in enumerate(('très probable', 'port à trouver', 'transit', 'terminée', 'bloqué')):
            self.assertIn(words, rows.nth(i).inner_text())
        self.visit(page, '#/switch/2?port=63')
        self.assertEqual(page.locator('.faceplate g[data-port="63"] .loop-ring.probable').count(), 1)
        self.assertEqual(page.locator('.faceplate .loop-ring').count(), 1)  # not the port that is held
        self.assertIn('Boucle probable', page.inner_text('.panel .loop-box'))
        self.assertEqual(page.problems, [])
        page.context.close()

    def test_spanning_tree_that_keeps_changing(self):
        """Its own tile comes by itself, never the one of the loops, and its detail says how to go back to the source (3.3)."""
        with open(os.path.join(EXAMPLES, 'loops.json'), encoding='utf-8') as f:
            doc = {**json.load(f), 'loops': [], 'transit': []}
        with open(os.path.join(EXAMPLES, 'switches.json'), encoding='utf-8') as f:
            switches = json.load(f)
        root = {'device_id': doc['spanning_tree'][0]['root_device_id'], 'name': 'core-1', 'os': 'comware'}
        switches['switches'].append({**switches['switches'][0], **root})
        page = self.page('fr-FR')
        page.route(re.compile(r'/data/loops\.json'), lambda route: route.fulfill(json=doc))
        page.route(re.compile(r'/data/switches\.json'), lambda route: route.fulfill(json=switches))
        self.visit(page, '#/')
        self.assertEqual(page.locator('.lp-loop-band').count(), 0)  # never the red band
        self.assertEqual(page.locator('#tiles [data-tile-id="loops"]').count(), 0)  # signals are not a loop
        tile = page.locator('#tiles [data-tile-id="tree_changes"]')
        expect(tile).to_contain_text('612')  # the number counts up on the first display
        tile.click()
        page.wait_for_selector('#tile-detail.open')
        box = page.locator('.tree-alert')
        for words in ('Le réseau se réorganise sans arrêt', '612 signaux en 24 h', 'la nuit aussi'):
            self.assertIn(words, box.inner_text())
        box.locator('summary').first.click()
        for words in ('sa « racine »', 'core-1', 'HPE Comware', 'display stp tc'):
            self.assertIn(words, box.inner_text())
        # « Boucles » chosen: it counts the loops only, 0 here
        page.evaluate(
            "() => { const k = 'librepulse.preferences.v1'; const p = JSON.parse(localStorage.getItem(k) || '{}');"
            " p.home_tiles = ['switches', 'loops', 'ports']; localStorage.setItem(k, JSON.stringify(p)); }"
        )
        page.reload()
        loops = page.locator('#tiles [data-tile-id="loops"]')
        expect(loops).to_have_class(re.compile(r'\bcalm\b'))
        self.assertIn('boucle possible', loops.inner_text())
        self.assertIn('rien à signaler', loops.inner_text())
        tile = page.locator('#tiles [data-tile-id="tree_changes"]')
        expect(tile).to_contain_text('612')
        # taken away, it stays away, even after a new visit or once it was chosen; the alert is still in the list
        for chosen in (False, True):
            page.click('[data-block="tiles"] [data-mode="org"]')
            if chosen:
                page.click('.tile-add')
                page.click('[data-add="tree_changes"]')
                page.click('dialog.tile-dialog .dialog-close')
                expect(tile).to_have_count(1)
            tile.locator('.tile-remove').click()
            expect(tile).to_have_count(0)
            page.reload()
            expect(loops).to_have_count(1)
            expect(tile).to_have_count(0)
        expect(page.locator('.wl-todo')).to_contain_text('Le réseau se réorganise sans arrêt')
        self.assertEqual(page.problems, [])
        page.context.close()

    def test_loop_on_the_switch_cards(self):
        """A card says that a loop is likely or possible, names the port and opens on it (3.2.1)."""
        with open(os.path.join(EXAMPLES, 'switches.json'), encoding='utf-8') as f:
            switches = json.load(f)
        switches['switches'].append({**switches['switches'][0], 'device_id': 9, 'name': 'sw-hq-9'})
        page = self.page('fr-FR')
        page.route(re.compile(r'/data/switches\.json'), lambda route: route.fulfill(json=switches))
        self.visit(page, '#/')
        lines = page.locator('.sw .sw-loop')
        self.assertEqual(lines.count(), 2)  # neither the loop that is over nor the port that is held
        card = page.locator('.sw[data-id="2"]')
        self.assertIn('Boucle probable port GE1/0/1', ' '.join(card.locator('.sw-loop').text_content().split()))
        self.assertIn('débrancher le port GE1/0/1', card.locator('.sw-loop').get_attribute('title'))
        self.assertIn('port=63', card.get_attribute('href'))
        self.assertIn(
            'Boucle possible port à trouver', ' '.join(page.text_content('.sw[data-id="9"] .sw-loop').split())
        )
        site = page.locator('.entity', has=page.locator('.sw[data-id="2"]'))
        self.assertIn('1 boucle probable', site.locator('.entity-state').inner_text().lower())
        self.assertIn('state-critical', site.get_attribute('class'))
        site.locator('.entity-head').click()
        expect(card.locator('.sw-loop')).to_be_visible()
        card.click()
        expect(page.locator('.panel .loop-box')).to_contain_text('Boucle probable')
        self.assertEqual(page.problems, [])
        self.without_loops(page)
        page.goto('about:blank')
        self.visit(page, '#/')
        self.assertEqual(page.locator('.sw-loop, .sw.looped').count(), 0)
        page.context.close()

    def loop_docs(self, page, change=lambda loop, way, live: None):
        """The loop of the examples, as if it was going on now; change() may alter it. Returns the documents served."""
        docs, now = {}, int(time.time())
        for name in ('loops', 'loop-details', 'loop-live'):
            with open(os.path.join(EXAMPLES, name + '.json'), encoding='utf-8') as f:
                doc = json.load(f)
            move = now - doc['generated_at']
            text = re.sub(r'(": )(17\d{8})\b', lambda m, move=move: m[1] + str(int(m[2]) + move), json.dumps(doc))
            docs[name] = json.loads(text)
        change(docs['loops']['loops'][0], docs['loop-details']['items'][0], docs['loop-live']['items'][0])
        page.route(
            re.compile(r'/data/(loops|loop-details|loop-live)\.json'),
            lambda route: route.fulfill(json=docs[re.search(r'data/([a-z-]+)\.json', route.request.url)[1]]),
        )
        return docs

    def test_loop_followed_up_to_its_port(self):
        """A click on the band opens the page of the loop (3.3): the way to the port, then the calm once it is unplugged."""
        page = self.page('fr-FR')
        docs = self.loop_docs(page)
        self.visit(page, '#/')
        page.click('.lp-loop-band .lp-loop-actions a')
        page.wait_for_selector('.loop-page .loop-top')
        self.assertIn('/loop/port', urllib.parse.unquote(page.url))
        expect(page.locator('.loop-where')).to_have_text('sw-hq-1, port GE1/0/1')
        expect(page.locator('.loop-facts')).to_contain_text('× 460')
        expect(page.locator('#loop-state')).to_contain_text('En direct')
        way = page.locator('.loop-way > li')
        self.assertEqual(way.count(), 5)  # core, link, switch, port, what is behind it
        self.assertIn('la tempête entre ici', way.nth(2).inner_text())
        self.assertEqual(way.nth(2).locator('a.loop-port').get_attribute('href'), '#/switch/2?port=63')
        expect(page.locator('.loop-spread')).to_contain_text('sw-annex-1')
        self.assertEqual(page.locator('.loop-chart polyline').count(), 2)
        self.assertIn('ne répond plus', page.inner_text('.loop-story'))
        page.hover('.loop-chart svg')
        expect(page.locator('.loop-tip')).to_contain_text('/s')
        # the explanation for a reader who is no network specialist: closed once, it stays closed
        expect(page.locator('.loop-learn .learn-body')).to_be_visible()
        page.click('.loop-learn summary')
        # someone unplugs the cable: the page says so by itself
        now = int(time.time())
        live = docs['loop-live']['items'][0]
        ports = [
            dict(port_id=63, received_per_second=0, sent_per_second=0),
            dict(port_id=24, received_per_second=38, sent_per_second=3),
        ]
        live.update(state='calm', calm_since=now, read_at=now)
        live['readings'].append(dict(at=now, ports=ports))
        live['ports'][0]['status'] = 'down'
        event = dict(at=now, kind='calm', device_id=2, switch='sw-hq-1', port='GE1/0/1', name='', value=None)
        live['events'].append(event)
        expect(page.locator('.loop-top.over')).to_have_count(1, timeout=8000)
        expect(page.locator('.loop-where')).to_contain_text('éteint à')
        self.assertIn('Calme, encore surveillé', page.inner_text('#loop-state'))
        self.assertIn('La tempête cesse', page.locator('.loop-story li').first.inner_text())
        expect(page.locator('.loop-learn .learn-body')).to_be_hidden()
        self.assertEqual(page.problems, [])
        page.context.close()

    def test_loop_between_switches(self):
        names = [(1, 'core-1'), (3, 'sw-dc-1'), (2, 'sw-hq-1')]

        def ring(loop, way, live):
            def end(i, port):
                return dict(
                    way['links'][0]['ends'][0],
                    device_id=names[i % 3][0],
                    port_id=port,
                    port_ids=[port],
                    port=f'P{port}',
                )

            links = [dict(speed_bps=1e9, ends=[end(i, 100 + i), end(i + 1, 200 + i)]) for i in range(3)]
            model = way['switches'][0]
            way.update(kind='ring', cut=1, cut_reason='latest', links=links, spread=[], spread_count=0, readings=[])
            way['switches'] = [dict(model, device_id=d, switch=n) for d, n in names]
            loop.update(ring=[n for _, n in names], device_id=3, switch='sw-dc-1', port_id=101, port='P101')
            live.update(readings=[], state='stopped')

        page = self.page('en-GB')
        self.loop_docs(page, ring)
        self.visit(page, '#/loop/port%3A63%3A1796121720')
        expect(page.locator('.loop-where')).to_have_text('Unplug sw-dc-1, port P101')
        self.assertIn('the cable goes to sw-hq-1, port P201', page.inner_text('.loop-top'))
        self.assertEqual(page.locator('.loop-ring .ring-link').count(), 3)
        self.assertEqual(page.locator('.loop-ring .ring-link.cut').count(), 1)
        self.assertIn('unplug first', page.locator('.ring-link.cut').text_content())
        self.assertIn('At the pace of LibreNMS', page.inner_text('#loop-state'))
        self.assertIn('between core-1, sw-dc-1, and sw-hq-1', page.locator('.lp-loop-band').inner_text())
        self.assertEqual(page.problems, [])
        page.context.close()

    def test_loop_page_on_a_phone(self):
        page = self.page('fr-FR')
        page.set_viewport_size({'width': 390, 'height': 800})
        self.loop_docs(page)
        self.visit(page, '#/loop/port%3A63%3A1796121720')
        page.wait_for_selector('.loop-way')
        self.assertLessEqual(page.evaluate('document.documentElement.scrollWidth'), 390)
        page.context.close()

    def test_no_loop_document(self):
        """An engine older than 3.1, or a document that cannot be read: no band, and every page works."""
        path = os.path.join(self.data, 'loops.json')
        with open(path, encoding='utf-8') as f:
            doc = json.load(f)
        page = self.page('fr-FR')
        try:
            quiet = {**doc, 'loops': [], 'spanning_tree': []}
            for change in (lambda: os.remove(path), lambda: write(path, []), lambda: write(path, quiet)):
                change()
                self.visit(page, '#/')
                page.wait_for_timeout(200)
                self.assertEqual(page.locator('.lp-loop-band').count(), 0)
                self.assertEqual(page.locator('#tiles [data-tile-id="loops"]').count(), 0)
                self.assertEqual(page.locator('#tiles [data-tile-id="tree_changes"]').count(), 0)
                page.goto('about:blank')
        finally:
            write(path, doc)
        page.context.close()

    def test_desk_switch_tile(self):
        page = self.page('fr-FR')
        # not among the tiles shown by default (as in 2.10.1): added to the preferences
        page.add_init_script(
            "localStorage.setItem('librepulse.preferences.v1', JSON.stringify({home_tiles: ['switches', 'desk_switch']}))"
        )
        self.visit(page, '#/')
        tile = page.locator('[data-tile="desk_switch"]')
        self.assertIn('switchs non suivis', tile.inner_text())
        # the number counts up on the first display
        expect(tile).to_have_text(re.compile(r'^1'), use_inner_text=True)
        tile.click()
        page.wait_for_selector('#tile-detail.open')
        self.assertIn('GE1/0/13', page.inner_text('#tile-detail'))
        self.assertIn('probable', page.inner_text('#tile-detail'))
        # the table of 2.10.1: one row per port, a click on the row opens the faceplate
        page.click('#tile-detail tr[data-href]')
        page.wait_for_url('**#/switch/2**')
        page.context.close()

    def aged_page(self, days):
        """A page whose document is of today while LibreNMS stopped reading the switches `days` ago: no device counted."""
        page = self.page('fr-FR')
        docs = {}
        for name in ('switches', 'endpoints'):
            with open(os.path.join(EXAMPLES, name + '.json'), encoding='utf-8') as f:
                docs[name] = json.load(f)
        docs['switches']['generated_at'] = int(time.time())
        for sw in docs['switches']['switches']:
            sw['last_polled_at'] = sw['mac_table_read_at'] = int(time.time()) - days * 86400 - 60
            sw['findings'] = [f for f in sw['findings'] if f['kind'] != 'desk_switch']
        if days >= 7:
            docs['endpoints']['items'] = []
        for name, doc in docs.items():
            page.route(re.compile(rf'/data/{name}\.json'), lambda route, request, doc=doc: route.fulfill(json=doc))
        prefs = json.dumps(dict(home_tiles=['switches', 'desk_switch', 'device_camera', 'device_phone']))
        page.add_init_script(f"localStorage.setItem('librepulse.preferences.v1', {json.dumps(prefs)})")
        return page

    def test_old_readings_are_not_a_zero(self):
        page = self.aged_page(8)
        self.visit(page, '#/')
        for tile in ('device_camera', 'device_phone', 'desk_switch'):
            text = page.inner_text(f'[data-tile-id="{tile}"]')
            self.assertIn('–', text)
            self.assertNotIn('0\n', text)
            self.assertIn('tables MAC du', text)
        banner = page.inner_text('.banner-warning[role="status"]')
        self.assertIn('ne relève plus', banner)
        self.assertIn('tables MAC', banner)
        self.assertIn('Données anciennes', page.inner_text('#header-compact'))
        self.visit(page, '#/search?q=camera')
        self.assertIn('tables MAC', page.inner_text('.banner-warning[role="status"]'))
        self.assertEqual(page.problems, [])
        page.context.close()

    def test_recent_readings_have_no_age_band(self):
        page = self.aged_page(0)
        self.visit(page, '#/')
        self.assertEqual(page.locator('.banner-warning[role="status"]').count(), 0)
        self.assertNotIn('–', page.inner_text('[data-tile-id="device_camera"]'))
        self.assertIn('Données à jour', page.inner_text('#header-compact'))
        page.context.close()

    def test_desk_switch_confirmed_or_rejected(self):
        page = self.page('fr-FR')
        page.add_init_script(
            "localStorage.setItem('librepulse.preferences.v1', localStorage.getItem('librepulse.preferences.v1') || "
            "JSON.stringify({home_tiles: ['desk_switch']}))"
        )
        path = os.path.join(self.data, 'devices', '2.json')
        with open(path, encoding='utf-8') as f:
            original = f.read()
        doc = json.loads(original)
        doc['ports'][0]['desk_switch'] = {'level': 'likely', 'hint': '3 vendors'}
        doc['ports'][0].update(utilisation_percent=1, poe=None)
        settings = os.path.join(self.data, 'settings.json')
        with open(settings, encoding='utf-8') as f:
            common = f.read()

        def saved():
            # the server keeps what an administrator chose: written here as api.php does
            values = self.server.posts[-1][2]['values']
            with open(settings, 'w', encoding='utf-8') as f:
                json.dump(dict(json.loads(common), values=values), f)
            return values['desk_verdicts']

        try:
            with open(path, 'w', encoding='utf-8') as f:
                json.dump(doc, f)
            self.visit(page, '#/?show=desk_switch')
            tile = page.locator('[data-tile-id="desk_switch"]')
            expect(tile).to_have_class(re.compile('warning'))
            with page.expect_response(lambda r: r.request.method == 'POST'):
                page.click('#tile-detail [data-desk="2|73|confirmed"]')
            expect(tile).not_to_have_class(re.compile('warning'))
            self.assertIn('switchs non suivis confirmés', tile.inner_text())
            self.assertNotIn('switch/', page.url)  # the button does not open the row
            self.assertEqual(saved()['2|73']['verdict'], 'confirmed')
            self.assertEqual(self.server.posts[-1][2]['values']['refresh_seconds'], 60)  # the rest is sent back
            # false positive: no mark any more on the faceplate, the choice can be undone in the sheet
            self.visit(page, '#/switch/2?port=63')
            self.assertEqual(page.locator('#faceplates g.a-au[data-port="63"]').count(), 1)
            with page.expect_response(lambda r: r.request.method == 'POST'):
                page.click('.panel [data-desk="2|63|rejected"]')
            expect(page.locator('#faceplates g.a-au[data-port="63"]')).to_have_count(0)
            self.assertIn('faux positif', page.inner_text('.panel .alert-box.quiet'))
            self.assertEqual({k: v['verdict'] for k, v in saved().items()}, {'2|73': 'confirmed', '2|63': 'rejected'})
            # another browser follows the server; a confirmed one stays listed when nothing betrays it any more
            other = self.page('fr-FR')
            other.route(
                '**/switches.json*',
                lambda route: route.fulfill(
                    json=dict(
                        (index := route.fetch().json()),
                        switches=[
                            dict(s, findings=[f for f in s['findings'] if f['kind'] != 'desk_switch'])
                            for s in index['switches']
                        ],
                    )
                ),
            )
            other.add_init_script(
                "localStorage.setItem('librepulse.preferences.v1', '{\"home_tiles\":[\"desk_switch\"]}')"
            )
            self.visit(other, '#/?show=desk_switch')
            self.assertIn('Confirmé', other.inner_text('#tile-detail'))
            self.assertIn('GE1/0/13', other.inner_text('#tile-detail'))
            other.context.close()
            page.click('.panel [data-desk="2|63|rejected"]')
            expect(page.locator('#faceplates g.a-au[data-port="63"]')).to_have_count(1)
            self.assertEqual(page.problems, [])
        finally:
            for target, text in ((path, original), (settings, common)):
                with open(target, 'w', encoding='utf-8') as f:
                    f.write(text)
        page.context.close()

    def test_open_lists_are_opaque(self):
        """The browser paints an open list itself: a see-through background gives light text on white (Windows)."""
        page = self.page('fr-FR')
        self.visit(page, '#/')
        for theme in ('dark', 'light'):
            page.evaluate('(theme) => { document.documentElement.dataset.theme = theme; }', theme)
            for holder in ('settings-field', 'widget-target', 'eq-choice'):
                with self.subTest(theme=theme, holder=holder):
                    text, background = page.evaluate(
                        """(holder) => {
                          const label = document.createElement('label');
                          label.className = holder;
                          const list = document.createElement('select');
                          list.append(document.createElement('option'), document.createElement('option'));
                          label.append(list);
                          document.querySelector('main').append(label);
                          const style = getComputedStyle(list.options[1]);
                          return [style.color, style.backgroundColor];
                        }""",
                        holder,
                    )
                    self.assertNotIn('rgba', background)
                    dark = [sum(int(n) for n in re.findall(r'\d+', c)[:3]) < 380 for c in (text, background)]
                    self.assertEqual(dark, [theme == 'light', theme == 'dark'])
        page.context.close()

    def test_network_health(self):
        """« Santé du réseau »: the note of the home page once, both tabs, a point ignored with its comment, the report on paper."""
        page = self.page('fr-FR')
        with open(os.path.join(EXAMPLES, 'switches.json'), encoding='utf-8') as f:
            network = json.load(f)
        network['switches'].append(dict(network['switches'][0], device_id=1, name='core-1', os='comware'))
        page.route(re.compile(r'/data/switches\.json'), lambda route: route.fulfill(json=network))
        self.visit(page, '#/')
        self.assertIn('Le premier bilan du réseau est prêt', page.inner_text('.checkup-note'))
        page.click('[data-tile="network_health"]')
        page.wait_for_selector('.checkup-counts')
        with open(os.path.join(EXAMPLES, 'network-health.json'), encoding='utf-8') as f:
            groups = [c['group'] for c in json.load(f)['checks']]
        shown = [int(n) for n in page.locator('.checkup-counts b').all_inner_texts()[:3]]
        self.assertEqual(shown, [groups.count(g) for g in ('fix', 'improve', 'missing')])
        self.assertEqual(page.locator('.checkup-item.open').count(), 1)  # the first one, to show what is behind a line
        self.assertIn('Quelques averses', page.inner_text('.checkup-sky'))
        page.click('[data-first]')
        expect(page.locator('.checkup-item.open')).to_have_count(1)  # already open: it stays so
        self.assertEqual(page.locator('.checkup-words dt').count(), 14)
        page.click('[data-check="stp_changes"] .checkup-line')
        text = page.inner_text('[data-check="stp_changes"]')
        self.assertIn('204 fois par jour', text)
        for said in ('display stp tc', 'le GPS des switchs', 'Avec prudence', 'PuTTY'):
            self.assertIn(said, text)
        self.assertEqual(page.locator('.checkup-days rect').count(), 14)
        page.click('[data-check="half_duplex"] [data-alert-ignore]')
        self.assertEqual(page.locator('.alert-dialog .alert-choice').count(), 1)
        page.fill('.alert-dialog textarea', 'old badge readers')
        page.click('.alert-dialog [type="submit"]')
        expect(page.locator('[data-check="half_duplex"]')).to_have_count(0)
        self.assertIn('1 point ignoré', page.inner_text('.checkup-ignored'))
        self.assertIn('open=', page.url)
        page.click('[data-tab="switches"]')
        self.assertEqual(page.locator('.checkup-table tbody tr').count(), 2)
        self.assertNotIn('half-duplex', page.inner_text('.checkup-table'))
        page.click('[data-print]')
        frame = page.frame_locator('#export-frame')
        expect(frame.locator('.checkup-point')).to_have_count(sum(shown) - 1)
        self.visit(page, '#/')
        self.assertEqual(page.locator('.checkup-note').count(), 0)  # said once
        self.assertEqual(page.problems, [])
        page.context.close()

    def test_report_of_the_copies(self):
        """The counters of a printer, then its pages between two dates: prices, site, files and paper."""
        page = self.page('fr-FR')
        self.server.posts.clear()
        with open(os.path.join(self.data, 'equipment.json'), encoding='utf-8') as f:
            doc = json.load(f)
        printer = next(m for m in doc['equipment'] if m['device_id'] == 28)
        page.route(re.compile(r'/data/equipment\.json'), lambda route: route.fulfill(json=doc))
        self.visit(page, '#/equipment/28')
        page.wait_for_selector('.eq-alone')
        expect(page.locator('.pr-place')).to_have_count(0)  # neither known: no line
        printer['location'], printer['members'][0]['address'] = 'Hall', '10.98.20.101'  # seen on a followed switch
        page.reload()
        page.wait_for_selector('.pr-place b')
        self.assertEqual(page.locator('.pr-place b').all_inner_texts(), [TRAP2, 'Hall'])

        def plain(text):
            return re.sub(r'\s+', ' ', text)

        self.assertEqual(plain(page.inner_text('[data-count="low"]')), 'Couleur faible 10 950 + 50 ce mois-ci')
        self.assertEqual(plain(page.inner_text('[data-count="total"] b')), '41 460')
        paper = page.frame_locator('#export-frame').locator('.copies')
        self.assertIn('Aucun prix', page.inner_text('.cp'))
        page.select_option('[data-print-period]', 'last_month')
        page.click('[data-print-counters]')
        expect(paper.locator('.machine')).to_have_count(1)
        self.assertIn('Du 01/11/2026 au 30/11/2026 · printer-1', plain(paper.inner_text()))
        self.assertIn('Hall', paper.inner_text())
        self.assertNotIn('Montant', paper.inner_text())
        page.click('.cp a.button')
        rows = page.locator('.ct .machine')
        expect(page.locator('#copies-printer')).to_have_value('28')
        page.click('[data-period="last_month"]')
        expect(rows).to_have_count(1)
        self.assertIn('printer=28', page.url)
        with page.expect_download() as got:
            page.click('[data-export="csv"]')
        self.assertEqual(got.value.suggested_filename, 'releve-copies_printer-1_2026-11-01_2026-11-30.csv')
        with open(got.value.path(), encoding='utf-8-sig') as f:
            self.assertEqual(len(f.read().strip().splitlines()), 3)  # heads, the printer, the total
        page.select_option('#copies-printer', '')
        page.click('[data-period="month"]')
        expect(rows).to_have_count(1)  # the printer taken out of LibreNMS made nothing this month
        self.assertEqual(page.input_value('#copies-from'), '2026-12-01')
        self.assertNotIn('Montant', page.inner_text('.ct'))
        page.click('[data-period="last_month"]')
        expect(rows).to_have_count(2)
        self.assertIn('from=2026-11-01&to=2026-11-30', page.url)
        first = rows.filter(has_text='printer-1')
        self.assertIn('400 9 000 → 9 400', plain(first.inner_text()))
        page.fill('#copies-price-mono', '0,004 €')
        page.press('#copies-price-mono', 'Tab')
        self.assertIn('Montant', page.inner_text('.ct'))
        self.assertTrue(first.inner_text().strip().endswith('–'), 'no price for the colour: no amount')
        page.fill('#copies-price-colour', '0,04')
        page.press('#copies-price-colour', 'Tab')
        self.assertIn('41,60 €', plain(first.inner_text()))  # 400 at 0.004; 900 light and 100 colour pages at 0.04
        page.fill('#copies-price-low', '0,02')
        page.press('#copies-price-low', 'Tab')
        self.assertIn('23,60 €', plain(first.inner_text()))
        page.fill('#copies-price-low', 'cher')
        page.press('#copies-price-low', 'Tab')
        expect(page.locator('#copies-error')).to_be_visible()
        with page.expect_download() as got:
            page.click('[data-export="csv"]')
        with open(got.value.path(), encoding='utf-8-sig') as f:
            table = f.read()
        self.assertIn('printer-1;', table)
        self.assertIn(';23,6;', table)
        with page.expect_download() as got:
            page.click('[data-export="excel"]')
        with zipfile.ZipFile(got.value.path()) as book:
            self.assertIn('<v>23.6</v>', book.read('xl/worksheets/sheet1.xml').decode())
        page.click('[data-export="print"]')
        expect(paper.locator('.machine')).to_have_count(2)
        self.assertIn('Du 01/11/2026 au 30/11/2026', paper.inner_text())
        page.fill('#copies-from', '2026-01-01')
        page.press('#copies-from', 'Tab')
        self.assertIn('compté depuis le 30/10/2026', first.inner_text())
        page.reload()
        page.wait_for_selector('.ct')
        self.assertEqual(page.input_value('#copies-from'), '2026-01-01')
        saved = [body['values']['copy_prices'] for _, _, body in self.server.posts if 'values' in body]
        self.assertEqual(
            saved[-1], dict(mono=0.004, low=0.02, colour=0.04), 'an administrator saves them for everybody'
        )
        self.visit(page, '#/equipment/28')
        self.assertIsNone(page.evaluate('window.__xss'))
        self.assertEqual(page.problems, [])
        page.context.close()

    def test_list_of_the_printers(self):
        """One low box per printer: the worst first, filters by trouble, unfolded where it is by a click."""
        page = self.page('fr-FR')
        with open(os.path.join(self.data, 'equipment.json'), encoding='utf-8') as f:
            doc = json.load(f)
        one = next(m for m in doc['equipment'] if m['device_id'] == 28)

        def add(number, name, parts=(), **fields):
            m = (
                json.loads(json.dumps(one))
                | dict(device_id=number, name=name, reasons=[], health='ok', consumables=[])
                | fields
            )
            m['wear'] = dict(
                read_at=None,
                parts=[
                    dict(name=TRAP, kind='drum', colour='', left_percent=p, percent=p, state=s, message='')
                    for p, s in parts
                ],
            )
            m['members'][0] |= dict(device_id=number, name=name)
            doc['equipment'].append(m)

        add(29, 'a-fine', [(80, 'ok')])
        add(30, 'b-soon', [(8, 'soon')])
        add(31, 'c-check', [(0, 'check')])
        add(
            32,
            'd-off',
            reachable=False,
            health='critical',
            reasons=[dict(code='offline', level='critical', count=1, names=['x'])],
        )
        add(33, 'e-ping', detailed=False)
        page.route(re.compile(r'/data/equipment\.json'), lambda route: route.fulfill(json=doc))
        self.visit(page, '#/equipment?kind=printer')
        names = page.locator('.pl-name b')
        self.assertEqual(names.all_inner_texts(), ['d-off', 'printer-1', 'b-soon', 'a-fine', 'c-check', 'e-ping'])
        for key, shown in dict(
            replace=['printer-1'],
            soon=['b-soon'],
            check=['printer-1', 'c-check'],
        ).items():
            page.click(f'[data-rows="{key}"]')
            self.assertEqual(names.all_inner_texts(), shown, key)
            self.assertIn(f'filter={key}', page.url)
        page.click('[data-rows="all"]')
        for key, shown in dict(offline=['d-off'], watch=['printer-1', 'b-soon']).items():  # the tiles over the list
            page.click(f'[data-find-state="{key}"]')
            self.assertEqual(names.all_inner_texts(), shown, key)
        page.click('[data-find-state=""]')
        # its counters are printed from the line, which stays folded
        first = page.locator('.pl', has_text='printer-1')
        self.assertIn('60', first.locator('.pl-count').inner_text())
        first.locator('.pl-act [data-do="print"]').click()
        expect(page.frame_locator('#export-frame').locator('body')).to_contain_text('printer-1')
        expect(first.locator('.pl-head')).to_have_attribute('aria-expanded', 'false')
        page.evaluate("document.querySelector('#export-frame').remove()")
        first = page.locator('.pl', has_text='printer-1')
        first.locator('.pl-head').click()
        expect(first.locator('.pl-head')).to_have_attribute('aria-expanded', 'true')
        self.assertIn('Fixing Assembly', first.locator('.pr-worn').inner_text())
        expect(first.locator('[data-print-counters]')).to_be_visible()
        first.locator('[data-print-counters]').click()
        expect(page.frame_locator('#export-frame').locator('body')).to_contain_text(
            'printer-1'
        )  # once filled, it has taken the focus
        first.locator('.pl-head').press('Enter')
        expect(first.locator('.pl-head')).to_have_attribute('aria-expanded', 'false')
        expect(first.locator('.pl-body')).to_be_empty()
        page.set_viewport_size(dict(width=390, height=800))
        self.assertLessEqual(page.evaluate('document.documentElement.scrollWidth'), 390)
        self.assertIsNone(page.evaluate('window.__xss'))
        self.assertEqual(page.problems, [])
        page.context.close()

    def test_wear_parts_of_the_printers(self):
        """The printers with a part to replace come first and stand out; the report says what to buy."""
        page = self.page('fr-FR')
        with open(os.path.join(self.data, 'equipment.json'), encoding='utf-8') as f:
            doc = json.load(f)
        one = next(m for m in doc['equipment'] if m['device_id'] == 28)
        drum = dict(name='Drum', kind='drum', colour='', left_percent=80, percent=80, state='ok', message='')
        good = json.loads(json.dumps(one)) | dict(device_id=29, name='a-printer', reasons=[], health='ok')
        good['wear'] = dict(read_at=None, parts=[drum])
        good['members'][0] |= dict(device_id=29, name='a-printer')
        trap = json.loads(json.dumps(good)) | dict(device_id=30, name='b-printer', wear=dict(read_at=None, parts=[]))
        trap['members'][0] |= dict(device_id=30, name='b-printer')
        one['wear']['parts'][0]['message'] = TRAP
        doc['equipment'] += [good, trap]
        page.route(re.compile(r'/data/equipment\.json'), lambda route: route.fulfill(json=doc))
        self.visit(page, '#/equipment/28')
        self.assertIn(TRAP, page.inner_text('.pr-worn .wear-critical'))
        self.assertIn("1 pièce d'usure à changer : Fixing Assembly", page.inner_text('.ups-head'))
        page.click('.pr-worn a')
        printers = page.locator('.wear tbody')
        expect(printers).to_have_count(2)
        self.assertEqual(printers.first.get_attribute('class'), 'wear-critical')
        self.assertIn('printer-1', printers.first.inner_text())
        self.assertIn('À vérifier', printers.first.inner_text())
        self.assertIn('Drum 80', printers.nth(1).inner_text())
        self.assertEqual(page.locator('.fw-stat b').all_inner_texts(), ['1', '0', '0', '1'])
        self.assertIn('1 imprimante sans information', page.inner_text('#parts-none'))
        with page.expect_download() as got:
            page.click('[data-export="csv"]')
        with open(got.value.path(), encoding='utf-8-sig') as f:
            self.assertIn('Fixing Assembly;À changer;34;', f.read())
        with page.expect_download() as got:
            page.click('[data-export="excel"]')
        with zipfile.ZipFile(got.value.path()) as book:
            self.assertIn('Fixing Assembly', book.read('xl/worksheets/sheet1.xml').decode())
        page.select_option('#parts-show', 'watch')
        expect(printers).to_have_count(1)
        self.assertIn('show=watch', page.url)
        page.click('[data-export="print"]')
        paper = page.frame_locator('#export-frame').locator('.copies')
        expect(paper.locator('.wear-critical')).to_have_count(1)
        self.assertIn('Four (unité de fusion)', paper.inner_text())
        self.assertIsNone(page.evaluate('window.__xss'))
        self.assertEqual(page.problems, [])
        page.context.close()

    def test_network_health_note_weekly(self):
        """The note of the home page comes back every Monday from 6 a.m., browser time, once a week."""
        page = self.page('fr-FR')
        note = page.locator('.checkup-note')

        def at(moment):
            page.clock.set_fixed_time(moment)
            page.goto('about:blank')
            self.visit(page, '#/')

        at(datetime.datetime(2026, 12, 30, 10))  # Wednesday
        expect(note).to_contain_text('Le premier bilan du réseau est prêt')
        page.click('[data-health-later]')
        expect(note).to_have_count(0)
        for moment in ((2027, 1, 3, 23), (2027, 1, 4, 5)):  # Sunday evening, Monday before 6 a.m.
            at(datetime.datetime(*moment))
            expect(note).to_have_count(0)
        at(datetime.datetime(2027, 1, 4, 7))
        expect(note).to_contain_text('Le bilan du réseau de la semaine est prêt')
        page.click('.checkup-note a')
        page.wait_for_selector('.checkup-counts')
        at(datetime.datetime(2027, 1, 6, 9))
        expect(note).to_have_count(0)  # the report was opened on Monday
        at(datetime.datetime(2027, 1, 14, 9))  # nobody came on Monday: Thursday
        expect(note).to_have_count(1)
        page.context.close()

    def test_how_detected(self):
        """« Comment c'est détecté ? » opens the page of the documentation at a section that exists."""
        with open(os.path.join(UI, 'docs', 'detection.html'), encoding='utf-8') as f:
            ids = set(re.findall(r'id="([^"]+)"', f.read()))
        page = self.page('fr-FR')
        seen = set()
        for tile in (
            'loops',
            'errors',
            'outages',
            'unreachable',
            'health',
            'desk_switch',
            'slow_10',
            'slow_100',
            'device_ups',
        ):
            self.visit(page, f'#/?show={tile}')
            seen.add(page.locator('#tile-detail .how-detected').get_attribute('href'))
        self.visit(
            page,
            '#/health?open='
            + 'loop,unreachable,hardware,stp_changes,port_errors,unfollowed,port_outages,stuck_slow,half_duplex,stp_root,no_mac_table',
        )
        seen |= set(page.eval_on_selector_all('.how-detected', 'all => all.map((a) => a.getAttribute("href"))'))
        self.assertGreater(len(seen), 8)
        for href in seen:
            self.assertIn(urllib.parse.unquote(urllib.parse.urlsplit(href).fragment), ids)
        page.goto(next(iter(seen)))
        expect(page.locator('header h1')).to_have_text('Comment LibrePulse détecte')
        page.context.close()

    def test_network_health_not_ready(self):
        """No report yet (older engine, first run still going): the pages say so, nothing breaks."""
        page = self.page('fr-FR')
        page.route(re.compile(r'/data/network-health\.json'), lambda route: route.fulfill(status=404))
        page.goto(self.server.url + '#/')
        page.wait_for_selector('[data-tile-id="network_health"]')
        self.assertEqual(page.locator('.checkup-note').count(), 0)
        self.assertIn('–', page.inner_text('[data-tile-id="network_health"]'))
        page.goto(self.server.url + '#/health')
        page.wait_for_selector('.empty')
        self.assertIn('prochaine collecte', page.inner_text('main'))
        page.context.close()

    def test_ignored_ports(self):
        """« Ignorer » on a port to watch: saved for everybody, silent everywhere, can be taken back."""
        page = self.page('fr-FR')
        self.without_loops(page)
        page.route(
            '**/api.php*',
            lambda route: (
                route.fulfill(json={'user': 'admin', 'can_write': True})
                if json.loads(route.request.post_data or '{}').get('action') == 'whoami'
                else route.fallback()
            ),
        )
        settings = os.path.join(self.data, 'settings.json')
        with open(settings, encoding='utf-8') as f:
            common = f.read()

        def click(selector):
            with page.expect_response(lambda r: r.request.method == 'POST'):
                page.click(selector)
            values = self.server.posts[-1][2]['values']
            with open(settings, 'w', encoding='utf-8') as f:
                json.dump(dict(json.loads(common), values=values), f)
            return values

        try:
            self.visit(page, '#/')
            page.evaluate("document.querySelector('.sw[data-id=\"2\"] [data-to-watch]').click()")
            page.wait_for_selector('#switch-watch .watch-line')
            self.assertIn('#/switch/2?mark=cp', page.url)
            expect(page.locator('#faceplates g.a-cp[data-port="86"]')).to_have_count(1)
            values = click('#switch-watch [data-ignored="yes"]')
            self.assertEqual(list(values['ignored_ports']), ['2|86'])
            self.assertEqual(values['refresh_seconds'], 60)  # the rest is sent back
            expect(page.locator('#faceplates g.a-cp')).to_have_count(0)
            self.assertNotIn('mark=cp', page.url)  # nothing left to light up
            expect(page.locator('#switch-watch .watch-line.quiet')).to_have_count(1)
            # another browser: nothing to watch any more, the port is listed as ignored
            other = self.page('fr-FR')
            self.without_loops(other)
            self.visit(other, '#/?show=outages')
            self.assertEqual(other.locator('[data-to-watch]').count(), 0)
            self.assertIn('1 port ignoré', other.inner_text('#tile-detail'))
            self.assertEqual(other.locator('#tile-detail [data-ignored="yes"]').count(), 0)
            self.assertEqual(other.problems, [])
            other.context.close()
            # taken back from the sheet of the port
            self.visit(page, '#/switch/2?port=86')
            self.assertIn('Port ignoré', page.inner_text('.panel .outage-box.quiet'))
            self.assertEqual(click('.panel [data-ignored="no"]')['ignored_ports'], {})
            expect(page.locator('#faceplates g.a-cp[data-port="86"]')).to_have_count(1)
            self.assertIn('Port à surveiller', page.inner_text('.panel .outage-box'))
            self.assertEqual(page.problems, [])
        finally:
            with open(settings, 'w', encoding='utf-8') as f:
                f.write(common)
        page.context.close()

    def test_ignored_alerts(self):
        """« Ignorer » on an alert of a machine, a UPS or an access point: a comment is compulsory, the « i » shows it."""
        page = self.page('fr-FR')
        self.without_loops(page)
        settings = os.path.join(self.data, 'settings.json')
        with open(settings, encoding='utf-8') as f:
            common = f.read()
        docs = {}  # this test needs the plain examples, not the trapped ones
        for name in ('equipment', 'ups', 'access-points'):
            with open(os.path.join(EXAMPLES, name + '.json'), encoding='utf-8') as f:
                docs[name] = json.load(f)
        page.route(
            re.compile(r'/data/(equipment|ups|access-points)\.json'),
            lambda route: route.fulfill(json=docs[re.search(r'data/([a-z-]+)', route.request.url)[1]]),
        )

        def saved(act):
            with page.expect_response(lambda r: r.request.method == 'POST'):
                act()
            values = self.server.posts[-1][2]['values']
            with open(settings, 'w', encoding='utf-8') as f:
                json.dump(dict(json.loads(common), values=values), f)
            return values['ignored_alerts']

        def ignore(device, code, comment):
            page.locator(f'[data-alert-ignore="{device}"][data-code="{code}"]').first.click()
            send = page.locator('.alert-dialog [type="submit"]')
            expect(send).to_be_disabled()
            page.fill('.alert-dialog textarea', '   ')
            expect(send).to_be_disabled()  # spaces are not a comment
            page.fill('.alert-dialog textarea', comment)
            return saved(send.click)

        try:
            self.visit(page, '#/equipment/70')
            kept = ignore(70, 'disk', 'Disk ordered <img src=x onerror="window.__xss=1">')
            self.assertEqual(list(kept), ['70|disk'])
            self.assertEqual((kept['70|disk']['level'], kept['70|disk']['by']), ('critical', 'someone'))
            expect(page.locator('.eq-alone.level-warning')).to_have_count(1)  # the RAID array is still reported
            page.locator('[data-alert-note="70"]').hover()
            expect(page.locator('.note-bubble p')).to_contain_text('Disk ordered <img')
            self.assertIsNone(page.evaluate('window.__xss'))
            # the comment is changed
            page.locator('[data-alert-note="70"]').click()
            page.click('[data-note-edit="disk"]')
            self.assertIn('Disk ordered', page.input_value('.alert-dialog textarea'))
            page.fill('.alert-dialog textarea', 'Disk received')
            self.assertEqual(
                saved(page.locator('.alert-dialog [type="submit"]').click)['70|disk']['comment'], 'Disk received'
            )

            # a second disk: another alert, reported again
            reason = docs['equipment']['equipment'][1]['reasons'][0]
            self.assertEqual(reason['code'], 'disk')
            before = dict(reason)
            reason.update(count=2, names=before['names'] + ['Another disk'])
            page.reload()
            expect(page.locator('.eq-alone.level-critical')).to_have_count(1)
            expect(page.locator('[data-alert-note="70"]')).to_have_count(0)
            reason.clear()
            reason.update(before)

            # a UPS on battery, then the next power cut
            self.visit(page, '#/ups/63')
            ignore(63, 'on_battery', 'Test of the battery')
            expect(page.locator('.ups-card [data-alert-note="63"]')).to_have_count(1)
            expect(page.locator('.ups-card [data-alert-ignore]')).to_have_count(0)
            now = int(time.time())
            ups = next(u for u in docs['ups']['ups'] if u['device_id'] == 63)
            ups['polled_at'] = now + 7200
            ups['battery']['on_battery_minutes'] = 5
            page.reload()
            expect(page.locator('.ups-card [data-code="on_battery"]')).to_have_count(1)

            # an access point, quiet on the home page too; then a new outage
            self.visit(page, '#/access-points')
            page.locator('.pl.level-critical .pl-head').click()
            page.locator('.pl-body [data-alert-ignore="17"]').click()
            page.fill('.alert-dialog textarea', 'Room closed')
            saved(page.locator('.alert-dialog [type="submit"]').click)
            expect(page.locator('.pl.level-critical')).to_have_count(0)
            self.visit(page, '#/equipment')
            expect(page.locator('.pl.level-critical', has_text='10.98.30.11')).to_have_count(0)
            expect(page.locator('.eq-quiet [data-alert-note="17"]')).to_have_count(1)
            point = next(a for a in docs['access-points']['items'] if a['device_id'] == 17)
            point['down_since'] = now + 7200
            page.reload()
            expect(page.locator('.pl.level-critical', has_text='10.98.30.11')).to_have_count(1)

            # reported again on demand
            self.visit(page, '#/equipment/70')
            page.locator('[data-alert-note="70"]').click()
            self.assertNotIn('70|disk', saved(page.locator('[data-note-again="disk"]').click))
            expect(page.locator('.eq-alone.level-critical')).to_have_count(1)
            self.assertEqual(page.problems, [])
        finally:
            with open(settings, 'w', encoding='utf-8') as f:
                f.write(common)
        page.context.close()

    def test_programs_of_a_server(self):
        """Programs watched on a server: its page, its card, the home page, and the choice of what to watch."""
        page = self.page('fr-FR')
        self.without_loops(page)
        docs, now = {}, int(time.time())
        for name in ('equipment', 'programs', 'program-settings', 'server'):
            with open(os.path.join(EXAMPLES, name + '.json'), encoding='utf-8') as f:
                docs[name] = json.load(f)
        machine = next(m for m in docs['equipment']['equipment'] if m['device_id'] == 72)
        service = machine['programs']['items'][1]
        service.update(state='stopped', since=now - 840)
        machine.update(
            health='critical', reasons=[dict(code='program', level='critical', count=1, names=['Backup agent'])]
        )
        twin = json.loads(json.dumps(machine)) | dict(device_id=172, name='files-2', health='ok', reasons=[])
        twin['members'][0].update(device_id=172, name='files-2')
        twin['programs']['items'] = []
        docs['equipment']['equipment'].append(twin)

        def answer(route):
            name = re.search(r'data/([a-z-]+)', route.request.url)[1]
            route.fulfill(json=docs[name])

        page.route(re.compile(r'/data/(equipment|programs/\d+|program-settings|server)\.json'), answer)
        self.visit(page, '#/')
        expect(page.locator('.wl-todo a', has_text='Backup agent arrêté depuis 14 minutes')).to_have_count(1)
        self.visit(page, '#/equipment?kind=system')
        box = page.locator('.pl.level-critical')
        expect(box.locator('.pl-say')).to_contain_text('1 programme arrêté : Backup agent')
        expect(box.locator('.pl-tone .is-critical b')).to_have_text('3/4')
        box.locator('.pl-head').click()
        expect(box).to_contain_text('3 sur 4 en ordre')
        self.visit(page, '#/equipment/72')
        rows = page.locator('.pg-row')
        expect(rows).to_have_count(4)
        expect(rows.first).to_contain_text('arrêté depuis 14 minutes')  # what is wrong comes first
        expect(rows.first.locator('[data-alert-ignore="72"][data-code="program"]')).to_have_count(1)
        expect(rows.filter(has_text='sqlservr.exe')).to_contain_text('seuil 6')

        # a service that runs, a stopped one written by hand, a memory limit, the same on the other machines
        page.click('[data-programs="72"]')
        dialog = page.locator('.pg-dialog')
        expect(dialog.locator('.pg-choice')).to_have_count(4)
        expect(dialog.locator('.pg-choice', has_text='Backup agent')).to_contain_text('Arrêté')
        dialog.locator('[data-limit="process|sqlservr.exe"]').fill('8')
        dialog.locator('[data-tab="service"]').click()
        dialog.locator('[data-choice="service|DNS Server"]').check()
        dialog.locator('[data-choice="service|Print Spooler"]').uncheck()
        dialog.locator('.pg-search').fill('Old  <b>agent</b>')
        dialog.locator('[data-add]').click()
        expect(dialog.locator('.pg-choice')).to_have_count(5)
        dialog.locator('#pg-minutes').select_option('30')
        dialog.locator('#pg-where').select_option('all')
        before = len(self.server.posts)
        dialog.locator('#pg-save').click()
        expect(dialog).to_have_count(0)
        posts = [body for _, _, body in self.server.posts[before:]]
        self.assertEqual([p['action'] for p in posts], ['set_programs', 'collect'])
        sent = posts[0]['machines']
        self.assertEqual(sent['72']['minutes'], 30)
        self.assertEqual(
            {(i['kind'], i['name']): i['memory_limit_mb'] for i in sent['72']['items']},
            {
                ('service', 'Backup agent'): None,
                ('process', 'sqlservr.exe'): 8192,
                ('software', 'Antivirus'): None,
                ('service', 'DNS Server'): None,
                ('service', 'Old <b>agent</b>'): None,
            },
        )
        # only what exists there
        self.assertEqual({i['name'] for i in sent['172']['items']}, {'sqlservr.exe', 'Antivirus', 'DNS Server'})
        # what was just chosen waits for its first reading
        docs['program-settings']['machines'] = sent
        page.reload()
        expect(rows).to_have_count(5)
        expect(rows.filter(has_text='DNS Server')).to_contain_text('première lecture')

        # read again now
        page.click('[data-programs="72"]')
        docs['programs']['services'].append(dict(name='New service', running=True))
        done = dict(docs['server']['requests'][0], id='20261213-120000-0123abcd', action='programs_read', state='done')
        docs['server']['requests'].insert(0, done)
        page.click('#pg-reread')
        expect(dialog.locator('#pg-message')).to_have_text('Liste relue.')
        dialog.locator('[data-tab="service"]').click()
        expect(dialog.locator('.pg-choice', has_text='New service')).to_have_count(1)
        page.keyboard.press('Escape')

        # a machine that hides its programs, and somebody who is not an administrator
        machine['programs'].update(list='hidden', list_read_at=None, items=[])
        docs['program-settings']['machines'] = {}
        page.reload()
        expect(page.locator('.pg-help')).to_contain_text('ne donne pas la liste')
        self.server.admin = False
        try:
            page.reload()
            expect(page.locator('.eq-alone')).to_have_count(1)
            expect(page.locator('.pg')).to_have_count(0)
        finally:
            self.server.admin = True
        self.assertEqual(page.problems, [])
        page.context.close()

    def test_dashboard_widgets(self):
        page = self.page('fr-FR')
        self.visit(page, '#/')
        page.wait_for_selector('#widgets [data-widget="w1"]')
        self.assertIn('Volume de données', page.inner_text('#widgets'))
        # « Ajouter un widget »: a second one, kept in this browser
        page.click('[data-wg-add]')
        choice = page.locator('[data-wg-kind="traffic"]')  # 3.1: said to be in place, can still be added
        expect(choice.locator('.add-placed')).to_have_text('✓ Déjà en place')
        expect(choice.locator('.add-word')).to_have_text('Ajouter encore')
        expect(page.locator('[data-wg-kind="top_links"] .add-placed')).to_have_count(0)
        choice.click()
        page.wait_for_selector('[data-widget="w2"]')
        page.click('[data-wg-add]')
        expect(choice.locator('.add-placed')).to_have_text('✓ Déjà en place (2 fois)')
        page.click('[data-wg-add]')
        self.assertIn('3 widgets', page.inner_text('#widget-count'))
        # period and customisation apply at once
        page.click('[data-widget="w2"] [data-wg-period="7d"]')
        page.wait_for_selector('[data-widget="w2"] [data-wg-period="7d"].active')
        page.click('[data-widget="w2"] [data-wg-action="custom"]')
        page.wait_for_selector('#widget-dialog[open]')
        page.fill('#wg-title', 'Trafic du site')
        page.select_option('#wg-width', 'half')
        page.wait_for_selector('[data-widget="w2"].widget-half')
        self.assertIn('Trafic du site', page.inner_text('[data-widget="w2"] h3'))
        page.click('#widget-dialog button[value="close"].button')
        saved = page.evaluate("JSON.parse(localStorage.getItem('librepulse.preferences.v1')).widgets")
        self.assertEqual(['w0', 'w1', 'w2'], [w['id'] for w in saved])
        self.assertEqual(('7d', 'half'), (saved[2]['options']['period'], saved[2]['width']))
        # removal takes two clicks
        page.click('[data-widget="w1"] [data-wg-action="remove"]')
        self.assertTrue(page.is_visible('[data-widget="w1"]'))
        page.click('[data-widget="w1"] [data-wg-action="remove"]')
        page.wait_for_selector('[data-widget="w1"]', state='detached')
        self.assertIn('2 widgets', page.inner_text('#widget-count'))
        page.context.close()

    def test_export_dialog(self):
        page = self.page('fr-FR')
        self.visit(page, '#/')
        page.click('[data-action="export-all"]')
        page.wait_for_selector('#export-dialog[open]')
        self.assertIn('Toutes (1)', page.inner_text('#export-dialog'))
        # Excel: a real workbook, sheets of 2.10.1
        with page.expect_download() as info:
            page.click('#export-go')
        path = info.value.path()
        with zipfile.ZipFile(path) as book:
            workbook = book.read('xl/workbook.xml').decode()
            ports = book.read('xl/worksheets/sheet3.xml').decode()
        for name in ('Synthèse par entité', 'Switchs', 'Ports'):
            self.assertIn(f'name="{name}"', workbook)
        self.assertIn('GE1/0/1', ports)
        page.locator('#export-progress', has_text='Terminé').wait_for()
        # CSV of the ports, semicolon separated
        page.check('input[name="format"][value="csv"]', force=True)
        with page.expect_download() as info:
            page.click('#export-go')
        with open(info.value.path(), encoding='utf-8-sig') as f:
            self.assertTrue(f.readline().startswith('Entité;Switch;IP du switch'))
        # PDF: the report is written in the print frame
        page.check('input[name="format"][value="pdf"]', force=True)
        page.click('#export-go')
        frame = page.frame_locator('#export-frame')
        frame.locator('h1').wait_for(state='attached')
        self.assertIn('Synthèse par entité', frame.locator('body').text_content())
        page.context.close()

    def test_the_buttons_of_a_widget_stay_in_its_corner(self):
        for width in (1500, 760, 390):
            page = self.page('fr-FR')
            page.set_viewport_size(dict(width=width, height=900))
            self.visit(page, '#/')
            page.wait_for_selector('#widgets [data-widget="w1"]')
            gaps = page.locator('#widgets .widget').evaluate_all('''(all) => all.map((w) => {
                const box = w.getBoundingClientRect();
                const cross = w.querySelector('[data-wg-action="remove"]').getBoundingClientRect();
                return [Math.round(cross.top - box.top), Math.round(box.right - cross.right)].join();
            })''')
            self.assertGreater(len(gaps), 1)
            self.assertEqual(len(set(gaps)), 1, (width, gaps))
            page.context.close()

    def test_what_is_to_handle_now(self):
        page = self.page('fr-FR')
        page.set_viewport_size({'width': 1300, 'height': 2000})
        with open(os.path.join(EXAMPLES, 'switches.json'), encoding='utf-8') as f:
            doc = json.load(f)
        base = {**doc['switches'][0], 'reachable': True, 'health_issues': [], 'findings': [], 'outages_24h': 0}
        base['health'] = {**base['health'], 'state': 'ok', 'critical': 0, 'warning': 0, 'info': 0}

        def switch(number, **changes):
            return {**base, 'device_id': number, 'name': f'sw-{number}', **changes}

        def finding(kind, port, **changes):
            return {'kind': kind, 'port': port, 'port_id': 7, 'connected_to': 'PC', 'description': '', **changes}

        def outages(port, count):
            return finding('outages', port, outages_24h=count, watch=None, oper_status='up', medium='rj45')

        def fan(name):
            return dict(category='fan', critical=True, name=name, state='critical', text='', unit='', value=None)

        doc['switches'] = [
            switch(1, findings=[outages('GE1', 12), outages('GE2', 3)]),
            switch(2, findings=[finding('errors', 'GE3', errors_per_second=200, error_ratio_percent=None)]),
            switch(
                3, health={**base['health'], 'state': 'critical', 'critical': 2}, health_issues=[fan('F1'), fan('F2')]
            ),
            # its last reading is old: the switch is said unreachable, nothing of its ports
            switch(4, reachable=False, findings=[outages('GE4', 40)]),
            switch(5),
        ]
        page.route(re.compile(r'/data/switches\.json'), lambda route: route.fulfill(json=doc))
        self.without_loops(page)
        self.visit(page, '#/')
        widget = page.locator('#widgets [data-widget="w0"]')
        rows = widget.locator('.wl-row')
        expect(rows).to_have_count(4)
        for row, texts in enumerate(
            (['sw-4', 'injoignable'], ['sw-3', 'F1, F2'], ['sw-2', 'GE3'], ['sw-1', 'GE1', '12'])
        ):
            for text in texts:
                expect(rows.nth(row)).to_contain_text(text)
        self.assertRegex(rows.nth(3).get_attribute('href'), r'#/switch/1\?port=7$')
        badge = widget.locator('.todo-badge.critical')
        expect(badge).to_have_text('4')
        # among the widgets only, never above the tiles; every group ends at the same place, at the same distance from
        # its « Organiser » tile
        expect(page.locator('[data-widget]')).to_have_count(2)
        where = '''() => [...document.querySelectorAll('.group-row')].map((g) => {
            const [a, b] = [g.children[0], g.querySelector('.organise-tile')].map((x) => x.getBoundingClientRect());
            return [a.left, a.right, b.left, b.right, a.top, a.bottom, b.top, b.bottom].map(Math.round); })'''
        rows_of_page = page.evaluate(where)
        self.assertEqual(len(rows_of_page), 3)
        self.assertEqual(len({tuple(r[:4]) for r in rows_of_page}), 1, rows_of_page)
        # no « Réduire » any more (3.1): a widget folded with an earlier version shows its rows again
        expect(widget.get_by_role('button', name='Réduire')).to_have_count(0)
        page.evaluate('''() => { const k = 'librepulse.preferences.v1', p = JSON.parse(localStorage.getItem(k) || '{}');
            p.widgets = [{ id: 'w0', type: 'todo', collapsed: true }, { id: 'w1', type: 'traffic' }];
            localStorage.setItem(k, JSON.stringify(p)); }''')
        page.reload()
        expect(badge).to_be_visible()
        expect(rows.first).to_be_visible()
        # moved by its handle after the other widget, kept
        grip = page.locator('[data-widget="w0"] .widget-grip')
        grip.drag_to(page.locator('[data-widget="w1"] .widget-foot'))
        page.reload()
        expect(rows).to_have_count(4)
        order = page.locator('#widgets [data-widget]').evaluate_all('(all) => all.map((w) => w.dataset.widget)')
        self.assertEqual(order, ['w1', 'w0'])
        # made narrow by its corner, with a small height kept from before: every row is shown, without a scroll bar
        page.evaluate('''() => { const k = 'librepulse.preferences.v1', p = JSON.parse(localStorage.getItem(k));
            Object.assign(p.widgets.find((w) => w.id === 'w0'), { width: 'third', height: 120 });
            localStorage.setItem(k, JSON.stringify(p)); }''')
        page.reload()
        body = page.locator('[data-widget="w0"] .widget-body')
        expect(rows).to_have_count(4)
        self.assertGreater(body.evaluate('b => b.clientHeight'), 200)
        self.assertEqual(body.evaluate('b => b.scrollHeight - b.clientHeight'), 0)
        # its width only is changed: the height is not
        corner = page.locator('[data-widget="w0"] .widget-resize')
        corner.scroll_into_view_if_needed()
        box, zone = corner.bounding_box(), page.locator('#widgets').bounding_box()
        page.mouse.move(box['x'] + 8, box['y'] + 8)
        page.mouse.down()
        page.mouse.move(box['x'] + 8 + zone['width'] / 6, box['y'] + 10, steps=4)
        page.mouse.up()
        saved = "JSON.parse(localStorage.getItem('librepulse.preferences.v1')).widgets.find((w) => w.id === 'w0')"
        w = page.evaluate(saved)
        self.assertEqual((w['width'], w['height']), ('half', 120))
        # nothing wrong: one line that says so
        doc['switches'] = [switch(5)]
        page.reload()
        expect(widget).to_contain_text('rien à traiter')
        expect(widget.locator('.widget-body')).to_be_hidden()
        page.context.close()

    def test_a_dashboard_saved_before_gets_the_new_widget_once(self):
        page = self.page('fr-FR')
        key = 'librepulse.preferences.v1'
        saved = json.dumps({'widgets': [{'id': 'w1', 'type': 'traffic'}]})
        page.add_init_script(f"localStorage.getItem('{key}') || localStorage.setItem('{key}', '{saved}')")
        self.visit(page, '#/')
        remove = page.locator('[data-widget="w0"] [data-wg-action="remove"]')
        remove.click()
        remove.click()
        expect(page.locator('[data-widget="w0"]')).to_have_count(0)
        page.reload()
        page.wait_for_selector('#widgets [data-widget="w1"]')
        expect(page.locator('[data-widget="w0"]')).to_have_count(0)
        page.context.close()

    def test_a_widget_left_at_the_top_by_a_test_version_joins_the_others(self):
        page = self.page('fr-FR')
        key = 'librepulse.preferences.v1'
        saved = json.dumps(
            {
                'widgets': [
                    {'id': 'w0', 'type': 'todo', 'place': 'top'},
                    {'id': 'w1', 'type': 'traffic', 'place': 'dashboard'},
                ]
            }
        )
        page.add_init_script(f"localStorage.getItem('{key}') || localStorage.setItem('{key}', '{saved}')")
        self.visit(page, '#/')
        expect(page.locator('#widgets [data-widget="w0"]')).to_be_visible()
        expect(page.locator('[data-widget]')).to_have_count(2)
        page.context.close()

    def test_home_page_says_the_problem_first(self):
        page = self.page('fr-FR')
        page.set_viewport_size({'width': 1440, 'height': 1600})
        self.without_loops(page)
        with open(os.path.join(EXAMPLES, 'switches.json'), encoding='utf-8') as f:
            doc = json.load(f)
        base = {**doc['switches'][0], 'reachable': True, 'health_issues': [], 'findings': [], 'outages_24h': 0}
        base['health'] = {**base['health'], 'state': 'ok', 'critical': 0, 'warning': 0, 'info': 0}
        doc['entities'] = [{**doc['entities'][0], 'id': x, 'name': f'Site {x}', 'full_name': ''} for x in 'ABCDE']
        doc['switches'] = [
            {**base, 'device_id': i, 'name': f'sw-{x}{i}', 'entity': x, 'reachable': x != 'D'}
            for i, x in enumerate('AABCDE', 1)
        ]
        before = doc['switches']
        # a steady line and one reading far above it
        now = doc['generated_at']
        flat = dict(access_in_bps=2e9, access_out_bps=1e9, all_in_bps=2e9, all_out_bps=1e9, by_entity={})
        points = [{**flat, 't': now - 300 * i} for i in range(200, -1, -1)]
        points[40] = {**points[40], 'access_in_bps': 3e11}
        traffic = {
            'contract_version': doc['contract_version'],
            'document': 'traffic',
            'generated_at': now,
            'step_seconds': 300,
            'points': points,
        }
        page.route(re.compile(r'/data/switches\.json'), lambda route: route.fulfill(json=doc))
        page.route(re.compile(r'/data/traffic\.json'), lambda route: route.fulfill(json=traffic))
        self.visit(page, '#/')
        cards = page.locator('#entities .entity')
        expect(cards).to_have_count(5)
        names = '#entities .entity h2'
        self.assertEqual(page.locator(names).all_inner_texts(), ['Site D', 'Site A', 'Site B', 'Site C', 'Site E'])
        expect(cards.nth(0)).to_contain_text('1 injoignable')
        expect(cards.nth(1)).to_contain_text('Tout va bien')
        page.wait_for_timeout(1100)  # the arrival animation ends
        self.assertEqual(len({round(cards.nth(i).bounding_box()['y']) for i in range(5)}), 1, 'one row')
        # one to three entities: cards of a usual width, not stretched over the page (seen by a user with one entity)
        everything = doc['entities']
        for n in (1, 2, 3):
            doc['entities'] = everything[:n]
            doc['switches'] = [{**s, 'entity': 'ABC'[min(i, n - 1)]} for i, s in enumerate(before)]
            page.reload()
            expect(cards).to_have_count(n)
            page.wait_for_timeout(1100)
            self.assertLess(cards.nth(0).bounding_box()['width'], 460, f'{n} entities')
        doc['entities'], doc['switches'] = everything, before
        page.reload()
        expect(cards).to_have_count(5)
        # the picture of the entity, faded behind its card
        expect(page.locator('#entities .entity-picture svg')).to_have_count(5)
        # tiles: a title and a note, grey at zero
        expect(page.locator('[data-tile-id="unreachable"] small')).to_have_text('sw-D5')
        expect(page.locator('[data-tile-id="errors"].calm small')).to_have_text('rien à signaler')
        expect(page.locator('[data-tile-id="unreachable"].calm')).to_have_count(0)
        # the peak is said in words and the scale stays that of the rest
        expect(page.locator('.widget-off')).to_contain_text('hors échelle')
        expect(page.locator('.widget-axis', has_text='300 Gbit/s')).to_have_count(0)
        # a switch moved by hand leaves the order of the entities free; an entity moved by hand sets it
        page.click('[data-block="entities"] [data-mode="org"]')
        page.click('#entities [data-entity="A"] .entity-head')
        page.drag_and_drop('#entities .sw[data-id="1"]', '#entities .sw[data-id="2"]')
        order = "JSON.parse(localStorage.getItem('librepulse.preferences.v1')).entity_order"
        self.assertIsNone(page.evaluate(f'{order} || null'))
        page.click('#entities [data-entity="A"] .entity-head')
        page.wait_for_timeout(600)
        page.drag_and_drop('#entities [data-entity="E"]', '#entities [data-entity="D"]')
        page.click('[data-mode-action="done"]')
        placed = page.locator(names).all_inner_texts()
        self.assertNotEqual(placed[-1], 'Site E')
        page.reload()
        expect(cards).to_have_count(5)
        self.assertEqual(page.locator(names).all_inner_texts(), placed)
        page.context.close()

    def test_logo_behind_every_page_but_tv_mode(self):
        shown = "getComputedStyle(document.body, '::after').content !== 'none'"
        page = self.page('fr-FR')
        self.visit(page, '#/')
        page.wait_for_selector('#home-search')
        self.assertTrue(page.evaluate(shown))
        self.assertTrue(page.evaluate("fetch('img/logo-line.svg').then((r) => r.ok)"))
        for route in ('map', 'switch/1', 'vlans', 'access-points', 'firewalls', 'networks', 'status'):
            self.visit(page, f'#/{route}')
            page.wait_for_selector('#home-search', state='detached')
            self.assertTrue(page.evaluate(shown), route)
        self.visit(page, '#/tv')
        page.wait_for_selector('body.tv-mode')
        self.assertFalse(page.evaluate(shown))
        # a background chosen by the user stays as it is
        pixel = (
            'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJ'
            'AAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
        )
        page.evaluate(
            "(p) => localStorage.setItem('librepulse.preferences.v1', JSON.stringify({ background: p }))", pixel
        )
        self.visit(page, '#/')
        page.reload()
        page.wait_for_selector('#home-search')
        page.locator('#background-picture:not([hidden])').wait_for(state='attached')
        self.assertFalse(page.evaluate(shown))
        page.context.close()

    def test_cards_follow_the_pointer_and_the_others_make_room(self):
        page = self.page('fr-FR')
        page.add_init_script(
            "localStorage.getItem('librepulse.preferences.v1') || localStorage.setItem('librepulse.preferences.v1', "
            "JSON.stringify({widgets: [{id: 'w0', type: 'todo'}, {id: 'w1', type: 'traffic', width: 'half'},"
            "{id: 'w2', type: 'top_links', width: 'half'}, {id: 'w3', type: 'traffic', width: 'full'}]}))"
        )
        self.visit(page, '#/')
        ids = "(all) => all.map((w) => w.dataset.widget).join(' ')"
        widgets = page.locator('#widgets [data-widget]')
        grip = page.locator('[data-widget="w1"] .widget-grip')
        grip.scroll_into_view_if_needed()
        page.wait_for_timeout(700)

        def hold(dx, dy):
            box = grip.bounding_box()
            x, y = box['x'] + box['width'] / 2, box['y'] + box['height'] / 2
            page.mouse.move(x, y)
            page.mouse.down()
            page.mouse.move(x + dx, y + dy, steps=6)
            page.wait_for_timeout(100)

        zone = page.locator('#widgets').bounding_box()
        # held: the card is under the pointer, its future place is shown, the others have already moved
        before = page.locator('[data-widget="w1"]').bounding_box()
        hold(zone['width'] / 2, 6)
        held = page.locator('[data-widget="w1"].held').bounding_box()
        self.assertAlmostEqual(
            held['x'] + held['width'] / 2, before['x'] + before['width'] / 2 + zone['width'] / 2, delta=6
        )
        expect(page.locator('#landing')).to_have_count(1)
        self.assertEqual(widgets.evaluate_all(ids), 'w0 w2 w1 w3')
        # Escape puts it back
        page.keyboard.press('Escape')
        self.assertEqual(widgets.evaluate_all(ids), 'w0 w1 w2 w3')
        expect(page.locator('#landing, .held, body.holding')).to_have_count(0)
        page.mouse.up()
        page.wait_for_timeout(500)
        hold(zone['width'] / 2, 6)
        page.mouse.up()
        page.reload()
        expect(widgets).to_have_count(4)
        self.assertEqual(widgets.evaluate_all(ids), 'w0 w2 w1 w3')
        # a press that does not move is no drag
        grip.click()
        expect(page.locator('.held')).to_have_count(0)
        # the corner: the frame has the width of the pointer, then the nearest width of the grid
        page.wait_for_timeout(700)
        corner = page.locator('[data-widget="w1"] .widget-resize')
        box, wide = corner.bounding_box(), page.locator('[data-widget="w1"]').bounding_box()['width']
        page.mouse.move(box['x'] + 8, box['y'] + 8)
        page.mouse.down()
        page.mouse.move(box['x'] - 52, box['y'] + 8, steps=4)
        page.wait_for_timeout(100)
        self.assertAlmostEqual(page.locator('[data-widget="w1"]').bounding_box()['width'], wide - 60, delta=2)
        page.mouse.up()
        page.wait_for_timeout(500)
        self.assertAlmostEqual(page.locator('[data-widget="w1"]').bounding_box()['width'], wide, delta=2)
        expect(page.locator('#landing')).to_have_count(0)
        self.assertEqual(page.problems, [])
        page.context.close()

    def test_widgets_resized_by_their_corner(self):
        page = self.page('fr-FR')
        page.add_init_script(
            "localStorage.setItem('librepulse.preferences.v1', localStorage.getItem('librepulse.preferences.v1') || "
            "JSON.stringify({widgets: [{id: 'w1', type: 'traffic', width: 'half', height: 'm'},"
            "{id: 'w2', type: 'top_links', width: 'third', height: 120}, {id: 'w3', type: 'traffic', height: 99999}]}))"
        )
        self.visit(page, '#/')
        saved = "JSON.parse(localStorage.getItem('librepulse.preferences.v1')).widgets.find((w) => w.id === 'w1')"
        # five links always fit: no scroll bar, whatever the height asked
        body = page.locator('[data-widget="w2"] .widget-body')
        self.assertGreaterEqual(body.evaluate('b => b.clientHeight'), body.evaluate('b => b.scrollHeight'))
        self.assertTrue(page.is_visible('[data-widget="w2"] .wl-name >> nth=0'))
        # an impossible height falls back to the default one
        self.assertEqual(page.locator('[data-widget="w3"] .widget-body').evaluate('b => b.offsetHeight'), 260)
        handle = page.locator('[data-widget="w1"] .widget-resize')
        handle.scroll_into_view_if_needed()
        box = handle.bounding_box()
        zone = page.locator('#widgets').bounding_box()
        x, y = box['x'] + 8, box['y'] + 8
        page.mouse.move(x, y)
        page.mouse.down()
        page.mouse.move(x + zone['width'] / 6, y + 60, steps=4)
        page.mouse.up()
        w = page.evaluate(saved)
        self.assertEqual((w['width'], w['height']), ('two_thirds', 320))
        self.assertEqual(page.locator('[data-widget="w1"] .widget-body').evaluate('b => b.offsetHeight'), 320)
        # same thing with the keyboard
        handle.press('ArrowRight')
        expect(handle).to_be_focused()
        handle.press('ArrowUp')
        w = page.evaluate(saved)
        self.assertEqual((w['width'], w['height']), ('full', 300))
        self.assertEqual(page.problems, [])
        page.context.close()

    def test_search_of_the_home_page_widens(self):
        page = self.page('fr-FR')
        page.set_viewport_size({'width': 1100, 'height': 800})
        self.visit(page, '#/')
        field = page.locator('.home-toolbar .field')
        before = field.bounding_box()
        page.focus('#home-search')
        page.wait_for_timeout(600)
        after = field.bounding_box()
        self.assertGreater(after['width'], before['width'] + 100)
        page.fill('#home-search', 'sw')  # 3.1: the magnifier stays white on its badge, in both themes
        for theme in ('dark', 'light'):
            page.evaluate('theme => { document.documentElement.dataset.theme = theme; }', theme)
            expect(field.locator('> .icon')).to_have_css('color', 'rgb(255, 255, 255)')
        page.fill('#home-search', '')
        # everything stays on the line of the field
        for chosen in page.locator('.home-toolbar .button').all():
            box = chosen.bounding_box()
            self.assertLess(abs(box['y'] + box['height'] / 2 - after['y'] - after['height'] / 2), 6)
            self.assertLessEqual(box['x'] + box['width'], 1100)
        page.context.close()

    def test_filters_beside_the_list_of_the_switches(self):
        with open(os.path.join(self.data, 'switches.json'), encoding='utf-8') as f:
            doc = json.load(f)
        first = doc['switches'][0]
        doc['switches'] = [
            dict(first, device_id=100 + n, name=f'sw-{n}', reachable=n > 0, status_reason='' if n else 'icmp')
            for n in range(3)
        ]
        page = self.page('fr-FR')
        page.route(re.compile(r'/data/switches\.json'), lambda route: route.fulfill(json=doc))
        self.visit(page, '#/')
        self.assertEqual(page.locator('.home-toolbar [data-filter]').count(), 0)
        down = page.locator('[data-block="entities"] .group-head [data-filter="unreachable"]')
        expect(down).to_contain_text('Injoignables')
        expect(down.locator('b')).to_have_text('1')
        down.click()
        expect(down).to_have_attribute('aria-pressed', 'true')
        self.assertIn('filter=unreachable', page.url)
        text = page.locator('#entities').inner_text()
        self.assertIn('sw-0', text)
        self.assertNotIn('sw-1', text)
        down.click()
        expect(down).to_have_attribute('aria-pressed', 'false')
        self.assertEqual(page.problems, [])
        page.context.close()

    def test_switch_page_easy_to_read(self):
        page = self.page('fr-FR')
        path = os.path.join(self.data, 'devices', '2.json')
        with open(path, encoding='utf-8') as f:
            original = f.read()
        doc = json.loads(original)
        supply = dict(doc['health']['components'][0], state='info', critical=False, text='inactive')
        doc['health']['components'] = [
            dict(supply, name=f'Power Supply {n}', state='info' if n % 2 else 'ok')
            for n in (11, 1, 3, 2, 4, 5, 6, 7, 8, 9, 10, 12)
        ] + [
            dict(supply, category='fan', name=f'Fan {n}', state='critical', critical=True, text='failed')
            for n in (2, 1)
        ]
        ports = []
        for member in range(1, 7):
            for port in doc['ports']:
                ports.append(
                    dict(port, member=member, port_id=port['port_id'] + 1000 * (member - 1), errors_per_second=0)
                )
        ports[0].update(
            admin_status='up', oper_status='down', never_up=False, idle_since_restart=True, idle_seconds=5 * 365 * 86400
        )
        ports[0].update(neighbours=[], devices=[], mac_address='00163e000201')
        doc['ports'] = ports
        try:
            with open(path, 'w', encoding='utf-8') as f:
                json.dump(doc, f)
            self.visit(page, '#/switch/2')
            # the numbers at 0 leave the tiles for one line
            self.assertIn('Rien à signaler', page.inner_text('#switch-quiet'))
            zeros = page.locator('#switch-tiles b').filter(has_text=re.compile(r'^0$'))
            expect(zeros).to_have_count(0)  # once the numbers have counted up from 0
            # the same message once, numbers in order
            messages = page.locator('#health .health-message').all_inner_texts()
            self.assertEqual(len(messages), 2, messages)
            self.assertIn('n° 1, 2', messages[0])
            self.assertIn('6 alimentations inactives (n° 1, 3, 5, 7, 9, 11), une par membre de la pile', messages[1])
            # buttons over the faceplate, keys under it
            top, keys, plate = (page.locator(s).bounding_box()['y'] for s in ('#legend', '.legend-keys', '#faceplates'))
            self.assertTrue(top < plate < keys)
            self.assertEqual(page.locator('.legend-keys button').count(), 0)
            # state of a port never cut
            chip = page.locator('#ports tr[data-port="63"] td:nth-child(3)')
            self.assertIn('plus de 5 ans', chip.inner_text())
            self.assertLessEqual(chip.evaluate('c => c.scrollWidth'), chip.evaluate('c => c.clientWidth'))
            page.click('#ports tr[data-port="63"]')
            self.assertIn('00:16:3e:00:02:01', page.inner_text('.panel'))
            self.assertEqual(page.problems, [])
        finally:
            with open(path, 'w', encoding='utf-8') as f:
                f.write(original)
        page.context.close()

    def test_port_ranges(self):
        page = self.page('fr-FR')
        self.visit(page, '#/')
        ranges = page.evaluate(
            "import('/core/format.js').then(m => m.portRanges("
            "['GE1/0/5', 'GE1/0/4', 'GE1/0/6', 'GE1/0/9', 'GE1/0/10', 'Te1', '1:24', 'mgmt', 'GE1/0/4']))"
        )
        self.assertEqual([r['prefix'] + r['text'] for r in ranges], ['GE1/0/4–6, 9, 10', 'Te1', '1:24', 'mgmt'])
        page.context.close()

    def test_vlans_filters_and_names(self):
        page = self.page('fr-FR')
        path = os.path.join(self.data, 'vlans.json')
        with open(path, encoding='utf-8') as f:
            original = f.read()
        doc = json.loads(original)
        doc['vlans'][0]['name'] = '*** USERS ***'
        doc['vlans'].append(dict(doc['vlans'][1], vlan=20, name='###', other_names=[]))
        try:
            with open(path, 'w', encoding='utf-8') as f:
                json.dump(doc, f)
            self.visit(page, '#/vlans')
            # decoration taken off, unless there is nothing else
            self.assertEqual(page.locator('.vlan-name').all_inner_texts(), ['USERS', '###', 'VOICE'])
            self.assertEqual(page.locator('.vlan-card.idle').count(), 2)
            self.assertIn('1 poste actif sur 1 port', page.inner_text('.vlan-card >> nth=0'))
            page.click('[data-sort="name"]')
            self.assertEqual(page.locator('.vlan-name').all_inner_texts()[1:], ['USERS', 'VOICE'])
            page.click('[data-posts="idle"]')
            self.assertEqual(page.locator('.vlan-card').count(), 2)
            page.click('[data-posts="active"]')
            self.assertEqual(page.locator('.vlan-name').all_inner_texts(), ['USERS'])
            # the filter stays when coming back from a VLAN
            page.click('.vlan-card')
            page.wait_for_url('**#/vlans/10')
            page.go_back()
            expect(page.locator('.vlan-card')).to_have_count(1)
        finally:
            with open(path, 'w', encoding='utf-8') as f:
                f.write(original)
        page.context.close()

    def test_networks_without_red_numbers(self):
        page = self.page('fr-FR')
        self.visit(page, '#/networks')
        row = page.locator('#dns-networks tbody tr').first
        self.assertEqual(row.locator('.chip').count(), 0)
        self.assertIn('10 %', row.inner_text())
        self.assertEqual(row.locator('select option').first.inner_text(), 'par défaut')
        page.context.close()

    def test_settings_dialog(self):
        page = self.page('fr-FR')
        self.visit(page, '#/')
        page.click('header [data-action="menu"]')  # 3.0.3: in the menu ⚙ of the header
        page.click('header [data-action="settings"]')
        dialog = page.locator('dialog.settings-dialog')
        dialog.wait_for()
        self.assertEqual(dialog.locator('.settings-tabs button').count(), 15)
        # 3.0.2: three groups, the page grouped in titled cards, arrows move between the tabs
        self.assertEqual(dialog.locator('.settings-group').count(), 3)
        expect(dialog.locator('#settings-page > .settings-card > h4')).to_have_count(5)
        dialog.locator('button[data-tab="appearance"]').press('ArrowDown')
        expect(dialog.locator('button[data-tab="refresh"]')).to_be_focused()
        expect(dialog.locator('#settings-heading')).to_have_text('Actualisation')
        dialog.locator('button[data-tab="refresh"]').press('ArrowUp')
        expect(dialog.locator('button[data-tab="appearance"]')).to_have_attribute('aria-selected', 'true')
        # title and description, shown at once
        page.fill('#set-title', 'Mon réseau')
        page.fill('#set-subtitle', '{n} équipements')
        page.locator('#header-title', has_text='Mon réseau').wait_for()
        page.locator('#header-subtitle', has_text='équipements').wait_for()
        self.assertIn('équipements', page.text_content('#set-subtitle-preview'))
        # logo and background: resized in the browser, kept as data URLs
        picture = {'name': 'logo.png', 'mimeType': 'image/png', 'buffer': PNG}
        page.set_input_files('#set-logo-file', files=[picture])
        page.locator('header img.custom-logo:not([hidden])').wait_for()
        self.assertTrue(page.get_attribute('header img.custom-logo', 'src').startswith('data:image/png;base64,'))
        page.set_input_files('#set-background-file', files=[dict(picture, name='fond.png')])
        page.locator('#background-picture:not([hidden])').wait_for(state='attached')
        page.select_option('#set-background-where', 'tv')
        self.assertTrue(page.locator('#background-picture').is_hidden())
        # faceplate style by model, icon by entity
        dialog.locator('[data-tab="faceplates"]').click()
        dialog.locator('.style-select').first.select_option('cisco')
        dialog.locator('[data-tab="entities"]').click()
        dialog.locator('.entity-choice-head').first.click()
        dialog.locator('[data-icon="i_ecole"]').click()
        prefs = page.evaluate("JSON.parse(localStorage.getItem('librepulse.preferences.v1'))")
        self.assertEqual(prefs['title'], 'Mon réseau')
        self.assertIn('cisco', prefs['faceplate_styles'].values())
        self.assertEqual(list(prefs['entity_icons'].values()), ['i_ecole'])
        self.assertEqual(prefs['background_where'], 'tv')
        # browser checks of the published files
        dialog.locator('[data-tab="check"]').click()
        dialog.locator('.check-summary').wait_for()
        # common settings: saved on the server after a confirmation, then this browser follows them
        dialog.locator('[data-tab="shared"]').click()
        before = len(self.server.posts)
        page.click('#set-server-save')
        self.assertEqual(len(self.server.posts), before)
        page.click('#set-server-save')
        page.locator('#settings-message.ok', has_text='Réglages enregistrés sur le serveur').wait_for()
        body = self.server.posts[-1][2]
        self.assertEqual(body['action'], 'set_settings')
        self.assertEqual(body['values']['title'], 'Mon réseau')
        self.assertNotIn('language', body['values'])
        self.assertIsNone(page.evaluate("localStorage.getItem('librepulse.preferences.v1')"))
        page.keyboard.press('Escape')
        dialog.wait_for(state='detached')
        self.assertEqual(page.problems, [])
        page.context.close()

    def test_report_of_the_models_with_an_estimated_faceplate(self):
        with self.edited('switches.json') as (doc, save):
            sw = doc['switches'][0]
            sw['layout_recognised'] = False
            save()
            page = self.page('fr-FR')
            self.visit(page, '#/')
            page.click('header [data-action="menu"]')
            page.click('header [data-action="settings"]')
            dialog = page.locator('dialog.settings-dialog')
            dialog.locator('[data-tab="faceplates"]').click()
            expect(dialog.locator('.style-line .chip-warning', has_text='estimée')).to_have_count(1)
            with page.expect_download() as done:
                page.click('#set-models-report')
            with open(done.value.path(), encoding='utf-8') as f:
                text = f.read()
            report = json.loads(text)
            self.assertEqual([m['model'] for m in report], [sw['model']])
            self.assertEqual(set(report[0]), {'brand', 'os', 'model', 'ports'})
            self.assertTrue(report[0]['ports'])
            for secret in (sw['name'], sw['entity'], sw['path']):
                self.assertNotIn(secret, text)
            self.assertEqual(page.problems, [])
            page.context.close()

    def test_common_settings_from_the_server(self):
        path = os.path.join(self.data, 'settings.json')
        with open(path, encoding='utf-8') as f:
            original = f.read()
        doc = json.loads(original)
        doc['values'] = {
            'title': 'Titre commun',
            'entity_icons': {'Nowhere': 'i_ecole'},
            'logo': 'javascript:alert(1)',
            'free_days': 7,
        }
        with open(path, 'w', encoding='utf-8') as f:
            json.dump(doc, f)
        try:
            page = self.page('fr-FR')
            self.visit(page, '#/')
            page.locator('#header-title', has_text='Titre commun').wait_for()
            self.assertTrue(page.locator('header img.custom-logo').is_hidden())  # not a picture: ignored
            self.assertTrue(page.locator('header .logo img.default-logo').is_visible())  # the LibrePulse logo instead
            self.assertTrue(page.get_attribute('link[rel="icon"]', 'href').endswith('img/logo.svg'))
            page.evaluate("localStorage.setItem('librepulse.preferences.v1', JSON.stringify({title: 'Titre local'}))")
            page.reload()
            page.locator('#header-title', has_text='Titre local').wait_for()
            self.visit(page, '#/settings/shared')
            page.locator('dialog.settings-dialog .shared-box').wait_for()
            self.assertEqual(page.locator('#set-server-remove').count(), 1)
            page.click('#set-reset')
            page.locator('#header-title', has_text='Titre commun').wait_for()
            self.assertEqual(page.problems, [])
            page.context.close()
        finally:
            with open(path, 'w', encoding='utf-8') as f:
                f.write(original)

    def test_name_location_and_brand_by_hand(self):
        path = os.path.join(self.data, 'corrections.json')
        with open(path, encoding='utf-8') as f:
            original = f.read()

        def restore():
            with open(path, 'w', encoding='utf-8') as f:
                f.write(original)

        self.addCleanup(restore)
        page = self.page('fr-FR')
        page.set_default_timeout(8000)
        self.visit(page, '#/equipment/72')
        page.click('.ups-facts [data-followed]')
        page.locator('dialog.device-dialog').wait_for()
        self.assertEqual(page.input_value('#device-name'), '')
        self.assertEqual(page.get_attribute('#device-name', 'placeholder'), 'files-1')
        self.assertEqual(page.locator('#device-auto').count(), 0)
        page.fill('#device-name', 'Serveur de fichiers')
        page.fill('#device-location', TRAP)
        page.fill('#device-brand', 'Dell')
        # the server writes corrections.json (tests/server/test_api.py)
        values = {'name': 'Serveur de fichiers', 'location': TRAP, 'brand': 'Dell'}
        printer = {'brand': 'Lexmark', 'location': 'Accueil'}
        with open(path, 'w', encoding='utf-8') as f:
            doc = json.loads(original)
            json.dump(
                {
                    **doc,
                    'followed': {'72': values, '61': {'name': 'Onduleur B'}},
                    'devices': {'00:16:3a:00:00:67': printer},
                },
                f,
            )
        page.press('#device-brand', 'Enter')
        page.locator('#device-message.ok').wait_for()
        self.assertEqual(self.server.posts[-1][2], {'action': 'set_followed', 'device_id': 72, 'model': '', **values})
        expect(page.locator('#header-title')).to_have_text('Serveur de fichiers')  # drawn again at once
        page.locator('dialog.device-dialog').wait_for(state='detached')
        self.assertIn(TRAP, page.inner_text('.ups-facts >> nth=0'))
        page.click('.ups-facts [data-followed]')
        self.assertEqual(page.input_value('#device-name'), 'Serveur de fichiers')
        self.assertEqual(page.get_attribute('#device-name', 'placeholder'), 'files-1', 'what LibreNMS says')
        page.click('#device-auto')
        page.locator('#device-message.ok').wait_for()
        self.assertEqual(self.server.posts[-1][2], {'action': 'set_followed', 'device_id': 72})
        # found by what was written, whatever the kind of device
        for asked, row in (
            ('serveur de fichiers', 'Serveur de fichiers'),
            ('onduleur b', 'Onduleur B'),
            ('accueil', 'Lexmark'),
        ):
            self.visit(page, '#/equipment?' + urllib.parse.urlencode({'q': asked}))
            self.assertIn(row, page.locator('#equipment-rows .pl').first.inner_text(), asked)
        page.locator('#equipment-rows .pl-head').first.click()
        page.click('#equipment-rows [data-modify]')
        page.locator('dialog.device-dialog').wait_for()
        self.assertEqual((page.input_value('#device-type'), page.input_value('#device-location')), ('', 'Accueil'))
        page.click('.dialog-close')
        for view in ('#/ups/61', '#/access-points', '#/switch/2'):  # each page has its button
            self.visit(page, view)
            if view == '#/access-points':
                page.locator('.pl-list.points .pl-head').first.click()
            page.locator('[data-followed]').first.click()
            page.locator('dialog.device-dialog #device-location').wait_for()
            page.click('.dialog-close')
        self.assertIsNone(page.evaluate('window.__xss'))
        self.assertEqual(page.problems, [])
        self.server.admin = False
        self.addCleanup(setattr, self.server, 'admin', True)
        page.reload()
        self.visit(page, '#/equipment/72')
        self.assertEqual(page.locator('[data-followed]').count(), 0, 'administrators only')
        page.context.close()

    def test_modify_device_from_a_tile(self):
        page = self.page('fr-FR')
        page.goto(self.server.url)
        page.evaluate(
            "localStorage.setItem('librepulse.preferences.v1', JSON.stringify({home_tiles: ['switches', 'device_workstation']}))"
        )
        self.visit(page, '#/')
        page.reload()
        page.click('[data-tile="device_workstation"]')
        page.locator('.pl-head').first.click()
        page.locator('[data-modify]').first.click()
        dialog = page.locator('dialog.device-dialog')
        dialog.wait_for()
        self.assertNotIn('switch', page.url)  # the row did not open the switch
        page.select_option('#device-type', 'camera')
        page.fill('#device-name', 'Camera hall')
        page.click('#device-save')
        page.locator('#device-message.ok').wait_for()
        body = self.server.posts[-1][2]
        self.assertEqual((body['action'], body['type'], body['name']), ('set_device', 'camera', 'Camera hall'))
        self.assertEqual(page.problems, [])
        page.context.close()

    def test_choices_on_alerts(self):
        page = self.page('fr-FR')
        page.add_init_script(
            "localStorage.setItem('librepulse.preferences.v1', JSON.stringify({home_tiles: ['health', 'slow_10']}))"
        )
        self.visit(page, '#/')
        # single power supply wanted: the reminder goes, it can be watched again
        page.click('[data-tile="health"]')
        page.wait_for_selector('#tile-detail.open')
        if page.locator('[data-power-switch]').count():
            page.click('[data-power-switch]')
            page.wait_for_selector('[data-power-switch-off]', state='attached')
            page.click('#tile-detail details.detail-more summary')
            page.click('[data-power-switch-off]')
            page.wait_for_selector('[data-power-switch]')
        prefs = page.evaluate("JSON.parse(localStorage.getItem('librepulse.preferences.v1') || '{}')")
        self.assertEqual([], prefs.get('single_power_switches', []))
        page.context.close()

    def test_slow_port_verdict(self):
        page = self.page('fr-FR')
        page.add_init_script(
            "localStorage.setItem('librepulse.preferences.v1', JSON.stringify({home_tiles: ['slow_10', 'slow_100']}))"
        )
        self.visit(page, '#/')
        tile = page.locator('[data-tile="slow_10"], [data-tile="slow_100"]').first
        if not tile.count():
            self.skipTest('no slow port in the test data')
        tile.click()
        page.wait_for_selector('#tile-detail [data-slow]')
        key = page.get_attribute('#tile-detail [data-slow$="|normal"]', 'data-slow').rsplit('|', 1)[0]
        page.click('#tile-detail [data-slow$="|normal"]')
        saved = page.evaluate("JSON.parse(localStorage.getItem('librepulse.preferences.v1')).slow_verdicts")
        self.assertEqual({key: 'normal'}, saved)
        self.assertIn('jugé normal', page.inner_text('#tile-detail'))
        page.context.close()

    def test_tile_detail_thresholds(self):
        page = self.page('fr-FR')
        self.visit(page, '#/')
        page.click('[data-tile="outages"]')
        page.wait_for_selector('#tile-detail.open [data-outage-threshold]')
        page.click('[data-outage-threshold="5"]')
        page.wait_for_selector('[data-outage-threshold="5"][aria-pressed="true"]')
        self.assertEqual(
            5, page.evaluate("JSON.parse(localStorage.getItem('librepulse.preferences.v1')).outage_threshold")
        )
        page.click('[data-tile="free"]')
        page.click('[data-free-days="90"]')
        page.wait_for_selector('[data-free-days="90"][aria-pressed="true"]')
        self.assertIn('90 jours', page.inner_text('#tile-detail'))
        page.context.close()

    def test_organise_home_page(self):
        page = self.page('fr-FR')
        self.visit(page, '#/')
        page.wait_for_selector('#tiles [data-tile-id="health"]')
        # every group has its title, with what it holds; organising shows the arrows without moving anything
        heads = page.locator('.group-head')
        expect(heads.locator('h2')).to_have_text(["Vue d'ensemble", 'Switchs', 'Tableau de bord'])
        expect(heads.nth(0).locator('small')).to_have_text(re.compile(r'^\d+ vignettes$'))
        expect(heads.nth(1).locator('small')).to_have_text(re.compile(r'^\d+ switchs? · \d+ entités?$'))
        cards = page.locator('#entities .entity').count()
        expect(heads.nth(1).locator('small')).to_contain_text(re.compile(rf'· {cards} entités?$'))
        self.assertFalse(page.is_visible('.block-move >> nth=0'))
        # « Ajouter un widget » ends where the widgets do
        right = 'b => Math.round(b.getBoundingClientRect().right)'
        self.assertEqual(page.eval_on_selector('[data-wg-add]', right), page.eval_on_selector('#widgets', right))
        # 3.0.4: a see-through tile at the end of each group, instead of a button in the tool bar
        self.assertEqual(page.locator('.toolbar [data-mode]').count(), 0)
        for block in ('tiles', 'entities', 'dashboard'):
            self.assertEqual(page.locator(f'[data-block="{block}"] [data-mode="org"]').count(), 1, block)
        page.click('[data-block="entities"] [data-mode="org"]')
        page.wait_for_selector('#mode-bar.visible')
        self.assertFalse(page.is_visible('.organise-tile >> nth=0'))
        self.assertIn('Glisser les vignettes', page.inner_text('#mode-bar'))
        # groups: the tiles go down under the entities
        page.click('[data-block="tiles"] [data-move="1"]')
        order = page.eval_on_selector_all('#blocks > .block', 'b => b.map(x => x.dataset.block)')
        self.assertEqual(order, ['entities', 'tiles', 'dashboard'])
        # catalogue: a tile per type of device, with its detail
        # 3.0.3: a dialog by categories, with a search field; the tiles already shown are marked
        page.click('.tile-add')
        dialog = page.locator('dialog.tile-dialog')
        expect(dialog.locator('[data-card="health"] .tile-added')).to_have_count(1)
        page.fill('#tile-search', 'ordinateur')
        expect(dialog.locator('[data-card="device_workstation"]')).to_have_count(1)
        expect(dialog.locator('[data-card="health"]')).to_have_count(0)
        page.click('[data-add="device_workstation"]')
        expect(dialog.locator('[data-card="device_workstation"] .tile-added')).to_have_count(1)
        page.click('dialog.tile-dialog .dialog-close')
        page.wait_for_selector('[data-tile="device_workstation"]')
        self.assertIn('ordinateurs', page.inner_text('[data-tile-id="device_workstation"]'))
        # × takes a tile away
        page.click('[data-tile-id="ports"] .tile-remove')
        self.assertEqual(page.locator('[data-tile-id="ports"]').count(), 0)
        # tiles dragged into place
        page.wait_for_timeout(600)  # the group that moved and the new tiles end their animation
        page.drag_and_drop('[data-tile-id="health"]', '[data-tile-id="switches"]')
        tiles = page.eval_on_selector_all('#tiles [data-tile-id]', 'b => b.map(x => x.dataset.tileId)')
        self.assertLess(tiles.index('health'), tiles.index('switches'))
        # a switch card does not open its page while organising
        page.click('.entity[data-entity] .entity-head')
        page.click('.entity.open .sw >> nth=0')
        self.assertNotIn('switch/', page.url)
        page.keyboard.press('Escape')
        self.assertFalse(page.is_visible('#mode-bar.visible'))
        saved = page.evaluate("JSON.parse(localStorage.getItem('librepulse.preferences.v1'))")
        self.assertEqual(saved['home_blocks'], ['entities', 'tiles', 'dashboard'])
        self.assertIn('device_workstation', saved['home_tiles'])
        self.assertNotIn('ports', saved['home_tiles'])
        # the order stays after a new visit; the detail of a device tile lists the devices
        self.visit(page, '#/?show=device_workstation')
        self.assertIn('Ordinateurs', page.inner_text('#tile-detail'))
        self.assertIn('GE1/0/1', page.inner_text('#tile-detail'))
        # « Ordre d'origine » puts everything back
        page.click('[data-mode="org"] >> nth=0')
        page.click('[data-mode-action="reset"]')
        order = page.eval_on_selector_all('#blocks > .block', 'b => b.map(x => x.dataset.block)')
        self.assertEqual(order, ['tiles', 'entities', 'dashboard'])
        self.assertEqual(page.locator('[data-tile-id="device_workstation"]').count(), 0)
        page.context.close()

    def test_open_tile_with_nothing_to_show(self):
        # 3.0.4: reached by an address, or emptied while open: the « × » lay under the text and closed nothing
        page = self.tv_page()
        self.visit(page, '#/?show=errors')
        page.click('[data-tile-id="errors"].open')
        expect(page.locator('#tile-detail.open')).to_have_count(0)
        expect(page.locator('[data-tile-id="errors"].click')).to_have_count(0)
        page.context.close()

    def test_dates_of_the_traffic_chart_do_not_overlap(self):
        page = self.tv_page()
        now = page.tv['traffic']['points'][-1]['t']
        for hours in (1, 5, 11, 17, 23):  # wherever midnight falls before the last point
            page.tv['traffic']['points'] = [
                dict(t=now - 3600 * i - 3600 * hours, access_in_bps=1e6, access_out_bps=5e5, by_entity={})
                for i in range(160, -1, -1)
            ]
            self.visit(page, '#/')
            self.visit(page, '#/traffic')
            page.wait_for_selector('svg.chart .day')
            gaps = page.evaluate("""() => { const [last, ...days] = [...document.querySelectorAll('svg.chart text.axis')]
                .filter(e => e.getAttribute('text-anchor') === 'end' || e.classList.contains('day')).reverse()
                .map(e => e.getBoundingClientRect()); return days.map(d => last.left - d.right); }""")
            self.assertGreater(min(gaps), 4)
        page.context.close()

    def test_server_and_status_pages_on_a_phone(self):
        # 3.0.4: names of lines on one row and long words pushed the page outside a small screen
        page = self.page('fr-FR')
        late = {'state': 'critical', 'group': 'librenms', 'value': 398, 'total': 398}
        for name in ('server', 'meta'):
            with open(os.path.join(EXAMPLES, name + '.json'), encoding='utf-8') as f:
                doc = json.load(f)
            if name == 'server':
                doc['checks'] = [dict(c, **(late if c['group'] == 'librenms' else {})) for c in doc['checks']]
                doc['backups'] = [
                    {'file': 'librepulse-backup-2026-12-22.tar.gz', 'created_at': 1797940000, 'size_bytes': 104857}
                ]
            else:
                doc['librenms']['librenms_migration'] = '2026_12_10_015412_add_view_permission_to_roles_that_update'
            page.route(re.compile(rf'/data/{name}\\.json'), lambda route, _, doc=doc: route.fulfill(json=doc))
        for width in (360, 390, 700):
            page.set_viewport_size({'width': width, 'height': 844})
            for path in ('#/server', '#/status'):
                with self.subTest(width=width, path=path):
                    self.visit(page, path)
                    page.wait_for_selector('main table')
                    self.assertLessEqual(page.evaluate('document.documentElement.scrollWidth'), width)
        page.context.close()

    def test_switch_header_keeps_one_row(self):
        # the buttons of the switch, after its model and address, pushed those of every page onto a second row (Full HD)
        page = self.page('fr-FR')
        self.visit(page, '#/switch/2')
        for width in (1920, 1600, 1366, 1280):
            page.set_viewport_size({'width': width, 'height': 900})
            with self.subTest(width=width):
                titles, right, actions = (
                    page.locator(s).bounding_box() for s in ('.header-titles', '.header-right', '.header-actions')
                )
                self.assertLessEqual(titles['x'] + titles['width'], right['x'], 'title beside the buttons')
                self.assertLess(right['y'], titles['y'] + titles['height'])
                self.assertGreaterEqual(actions['y'], right['y'] + right['height'], 'buttons of the switch underneath')
                self.assertAlmostEqual(actions['x'] + actions['width'], right['x'] + right['width'], delta=1)
                self.assertLess(actions['height'], 40, 'on one row')
        page.set_viewport_size({'width': 390, 'height': 844})
        self.assertLessEqual(page.evaluate('document.documentElement.scrollWidth'), 390)
        with page.expect_download():
            page.click('.header-actions [data-action="export"]')
        self.visit(page, '#/')
        self.assertTrue(page.locator('.header-actions').is_hidden(), 'only on the page of a switch')
        self.assertEqual(page.problems, [])
        page.context.close()

    def test_settings_window_stays_still(self):
        # 3.0.4: its height, so its place too, followed the content of each section
        page = self.page('fr-FR')
        boxes = """() => ['dialog[open]', '.settings-tabs', '#settings-heading', '.settings-page'].map((s) => {
            const r = document.querySelector(s).getBoundingClientRect();
            return [s === '#settings-heading' ? 0 : r.width, r.left, r.top, r.bottom].map(Math.round); })"""
        for width, height in ((1440, 900), (1280, 640), (390, 844)):
            page.set_viewport_size({'width': width, 'height': height})
            self.visit(page, '#/settings/appearance')
            page.wait_for_selector('dialog[open] .settings-card')
            # end of the opening animation, however slow the machine: measured before, the window is a pixel narrower
            page.evaluate(
                "() => Promise.all(document.querySelector('dialog[open]').getAnimations().map((a) => a.finished))"
            )
            first = page.evaluate(boxes)
            names = page.eval_on_selector_all('.settings-tabs [data-tab]', 'tabs => tabs.map(t => t.dataset.tab)')
            self.assertGreaterEqual(len(names), 12)
            for name in names:
                with self.subTest(width=width, settings=name):
                    page.click(f'.settings-tabs [data-tab="{name}"]')
                    page.wait_for_timeout(150)
                    self.assertEqual(page.evaluate(boxes), first)
                    # what does not fit scrolls in the page, down to its last line
                    page.eval_on_selector('.settings-page', 'p => p.scrollTo(0, p.scrollHeight)')
                    last = 'p => p.lastElementChild.getBoundingClientRect().bottom - p.getBoundingClientRect().bottom'
                    self.assertLessEqual(page.eval_on_selector('.settings-page', last), 1)
        page.context.close()

    def test_settings_button(self):
        # 3.0.4: gears and a name; violet, with a large gear behind, while hovered or while its menu is open
        page = self.page('fr-FR')
        page.set_viewport_size({'width': 1440, 'height': 900})
        self.visit(page, '#/')
        button = page.locator('.settings-button')
        self.assertEqual(button.inner_text().strip(), 'Paramètres')
        large = "() => Number(getComputedStyle(document.querySelector('.settings-button .gears-large')).opacity)"
        self.assertEqual(page.evaluate(large), 0)
        button.click()
        page.mouse.move(5, 600)
        self.assertEqual(button.get_attribute('aria-expanded'), 'true')
        page.wait_for_timeout(900)  # end of the fade
        self.assertGreater(page.evaluate(large), 0.1)
        page.keyboard.press('Escape')
        self.assertEqual(button.get_attribute('aria-expanded'), 'false')
        # on a small screen the gears alone, still named for a screen reader
        page.set_viewport_size({'width': 1280, 'height': 900})
        self.assertFalse(page.locator('.settings-button > span').is_visible())
        self.assertEqual(button.get_attribute('aria-label'), 'Paramètres')
        page.emulate_media(reduced_motion='reduce')
        self.assertEqual(page.eval_on_selector('.gear-one', 'g => getComputedStyle(g).animationName'), 'none')
        page.context.close()

    def test_large_logo_behind_the_librenms_button(self):
        # 3.0.4: hovered or focused, the logo of LibreNMS fills the button; without a logo, nothing is drawn behind
        logo = '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><path d="M0 0h40v40H0z"/></svg>'

        def serve_logo(answer, route):
            route.fulfill(content_type='image/svg+xml', **answer)

        for found in (True, False):
            with self.subTest(logo=found):
                page = self.page('fr-FR')
                answer = {'status': 200, 'body': logo} if found else {'status': 404, 'body': ''}
                page.route('**/librenms_logo_only*', functools.partial(serve_logo, answer))
                page.add_init_script("""localStorage.setItem('librepulse.preferences.v1',
                    JSON.stringify({ librenms_url: '/' }))""")
                self.visit(page, '#/')
                page.wait_for_selector(
                    '.librenms-button.no-logo' if not found else '.librenms-button .librenms-back img', state='attached'
                )
                self.assertEqual(page.locator('.librenms-back').count(), 1 if found else 0)
                if found:
                    page.focus('.librenms-button')
                    page.wait_for_timeout(1100)  # end of the fade
                    faded = "() => Number(getComputedStyle(document.querySelector('.librenms-back')).opacity)"
                    self.assertGreater(page.evaluate(faded), 0.3)
                    gap = """() => { const [a, b] = ['.librenms-button', '.librenms-back img'].map(
                        s => [...document.querySelectorAll(s)].find(e => e.getClientRects().length).getBoundingClientRect());
                        return Math.max(Math.abs(a.x + a.width / 2 - b.x - b.width / 2),
                                        Math.abs(a.y + a.height / 2 - b.y - b.height / 2)); }"""
                    self.assertLessEqual(page.evaluate(gap), 20)  # centred, but for its slow slide
                page.context.close()

    def thresholds_page(self, locale='fr-FR', change=lambda doc: None):
        """« Paramètres > Seuils d'alerte » with the values of the examples: ink at 15 %, the rest as recommended."""
        page = self.page(locale)
        with open(os.path.join(EXAMPLES, 'thresholds.json'), encoding='utf-8') as f:
            doc = json.load(f)
        change(doc)
        page.route('**/data/thresholds.json', lambda route: route.fulfill(json=doc))
        self.visit(page, '#/settings/thresholds')
        page.wait_for_selector('.sl')
        return page

    def test_alert_thresholds(self):
        page = self.thresholds_page()
        box = page.locator('.sl')
        total, save = box.locator('.sl-week b'), box.locator('[data-do="save"]')
        expect(box.locator('.sl-row')).to_have_count(12)
        expect(total).to_have_text('16 alertes sur les 7 derniers jours')
        expect(save).to_be_disabled()
        expect(box.locator('[data-preset][aria-pressed="true"]')).to_have_count(
            0
        )  # ink at 15 %: a setting of one's own

        # one slider, by the keyboard: one step of the threshold at a time, and never past its other value
        storm = box.locator('#sl-broadcast_storm-0')
        storm.focus()
        for _ in range(8):
            storm.press('ArrowLeft')
        row = box.locator('[data-id="broadcast_storm"]')
        expect(row.locator('.sl-head p')).to_contain_text('600 messages par seconde')
        expect(row.locator('.sl-count')).to_contain_text('+2')
        expect(row.locator('.sl-dot.critical')).to_have_count(3)
        expect(row.locator('.sl-note')).to_contain_text('dès 180')
        disk = box.locator('#sl-volume-0')
        disk.focus()
        disk.press('End')
        expect(box.locator('[data-id="volume"] .sl-head p')).to_have_text('Orange à 96 % de remplissage, rouge à 97 %.')
        expect(box.locator('.sl-foot span')).to_contain_text('2 seuils modifiés.')
        box.locator('[data-reset="volume"]').click()
        expect(box.locator('.sl-foot span')).to_contain_text('1 seuil modifié.')

        # what is sent: what differs from the usual values, then a collection
        before = len(self.server.posts)
        save.click()
        expect(page.locator('#settings-message')).to_contain_text('Seuils enregistrés')
        page.wait_for_function('() => document.querySelector(\'[data-do="save"]\').disabled')
        page.wait_for_timeout(200)
        posts = [body for _, _, body in self.server.posts[before:]]
        self.assertEqual([p['action'] for p in posts], ['set_thresholds', 'collect'])
        self.assertEqual(posts[0]['values'], {'broadcast_storm': [600], 'toner': [15]})
        expect(row.locator('.sl-count')).not_to_contain_text('+')

        # as the engine: orange under the value, not at it (a battery at 88 %)
        battery = box.locator('#sl-ups_battery-0')
        battery.focus()
        for _ in range(38):
            battery.press('ArrowRight')
        expect(battery).to_have_attribute('aria-valuetext', '88 %')
        expect(box.locator('[data-id="ups_battery"] .sl-dot.warning')).to_have_count(2)
        battery.press('ArrowRight')
        expect(box.locator('[data-id="ups_battery"] .sl-dot.warning')).to_have_count(3)

        # a ready-made setting moves them all; the recommended one leaves nothing on the server
        box.locator('[data-preset="calm"]').click()
        expect(box.locator('[data-preset="calm"]')).to_have_attribute('aria-pressed', 'true')
        expect(box.locator('#sl-ups_battery-1')).to_have_attribute('aria-valuetext', '10 %')
        box.locator('[data-do="advised"]').click()
        save.click()
        page.wait_for_function('() => document.querySelector(\'[data-do="save"]\').disabled')
        page.wait_for_timeout(200)
        self.assertEqual(self.server.posts[-2][2]['values'], {})
        self.assertEqual(page.problems, [])
        page.context.close()

    def test_alert_thresholds_by_mouse(self):
        page = self.thresholds_page('en-GB')
        page.locator('[data-go="equipment"]').click()
        page.wait_for_timeout(700)
        handle = page.locator('#sl-volume-1')
        handle.evaluate("e => e.scrollIntoView({ block: 'center', behavior: 'instant' })")
        track = handle.bounding_box()
        x = lambda v: track['x'] + 11 + (track['width'] - 22) * (v - 60) / 40  # noqa: E731 - from 60 to 100 %
        y = track['y'] + track['height'] / 2
        page.mouse.move(x(97), y)
        page.mouse.down()
        page.mouse.move(x(93), y, steps=4)
        expect(page.locator('[data-id="volume"] .sl-head p')).to_have_text('Orange at 90% full, red at 93%.')
        page.mouse.move(x(70), y, steps=4)
        page.mouse.up()
        expect(page.locator('[data-id="volume"] .sl-head p')).to_have_text('Orange at 90% full, red at 91%.')
        self.assertEqual(page.problems, [])
        page.context.close()

    def test_alert_thresholds_of_a_new_installation(self):
        def fresh(doc):
            doc['measured_since'] = doc['generated_at'] - 86400 - 3600
            for x in doc['thresholds']:
                x['points'] = [p for p in x['points'] if p['at'] >= doc['measured_since']]
                x['available'] = x['theme'] not in ('ups', 'programs') and x['id'] not in ('toner', 'waste_toner')
                if not x['available']:
                    x['points'] = []

        page = self.thresholds_page(change=fresh)
        expect(page.locator('.sl-week b')).to_contain_text('sur les 2 premiers jours')
        expect(page.locator('.sl-days .gap')).to_have_count(5)
        expect(page.locator('[data-theme-name="ups"] .sl-empty')).to_contain_text('Aucun onduleur')
        expect(page.locator('[data-theme-name="equipment"] .sl-row')).to_have_count(2)
        expect(page.locator('[data-theme-name="equipment"] .sl-empty')).to_contain_text(
            ['court d\'encre', 'toner usagé']
        )
        self.assertEqual(page.problems, [])
        page.context.close()

    def test_alert_thresholds_without_the_right_to_change_them(self):
        self.server.admin = False
        self.addCleanup(setattr, self.server, 'admin', True)
        page = self.thresholds_page()
        expect(page.locator('.sl input:enabled, .sl-presets button:enabled')).to_have_count(0)
        expect(page.locator('.sl [data-do], .sl [data-reset]')).to_have_count(0)
        expect(page.locator('.sl-foot')).to_contain_text('Seul un administrateur')
        page.context.close()

    def test_settings_on_a_phone(self):
        # 3.0.4: the style of a faceplate, « Retirer » and the type of a name form were cut or hidden
        page = self.page('fr-FR')
        page.set_viewport_size({'width': 390, 'height': 844})
        outside = """() => { const box = document.querySelector('dialog[open] .settings-page');
            const right = box.getBoundingClientRect().right + 1;
            return [...box.querySelectorAll('button, select, input, a, td')]
                .filter(e => !e.closest('.sl-nav'))  // a row that slides
                .filter(e => e.getBoundingClientRect().right > right).map(e => e.outerHTML.slice(0, 80)); }"""
        for name in (
            'appearance',
            'tv',
            'faceplates',
            'entities',
            'devices',
            'dns',
            'thresholds',
            'maintenance',
            'shared',
            'backup',
        ):
            with self.subTest(settings=name):
                self.visit(page, f'#/settings/{name}')
                page.wait_for_selector('dialog[open] .settings-card')
                page.wait_for_timeout(300)
                self.assertEqual(page.evaluate(outside), [])
        page.context.close()

    def test_https_check_when_librenms_has_none(self):
        # 3.0.4: LibreNMS over HTTP was told as « server.json introuvable, vérifier la tâche planifiée »
        page = self.page('fr-FR')
        with open(os.path.join(EXAMPLES, 'server.json'), encoding='utf-8') as f:
            doc = json.load(f)
        doc['certificate'] = None
        page.route(re.compile(r'/data/server\.json'), lambda route: route.fulfill(json=doc))
        self.visit(page, '#/settings/https')
        expect(page.locator('dialog[open]')).to_contain_text("LibreNMS n'est pas servi en HTTPS")
        expect(page.locator('dialog[open]')).not_to_contain_text('introuvable')
        page.context.close()

    def test_organise_moves_nothing(self):
        # 3.0.4: the « Organiser » tile left its room and the last tile of a full row jumped; every tile, entity and
        # widget now has the same place before, during and after, on the screen too
        where = """() => Object.fromEntries([...document.querySelectorAll(
            '#tiles [data-tile-id], #entities .entity, #widgets > *')].map((x, i) => {
              const r = x.getBoundingClientRect();
              return [`${i} ${x.dataset.tileId || x.dataset.entity || 'widget'}`, [r.left, r.top, r.width]];
            }))"""
        every_tile = ['switches', 'unreachable', 'ports', 'errors', 'free', 'health', 'firmware', 'access_points']
        for width, chosen in ((1920, 8), (1540, 8), (1280, 5), (1280, 2), (390, 4)):
            for block in ('tiles', 'entities', 'dashboard'):
                with self.subTest(width=width, tiles=chosen, block=block):
                    page = self.page('fr-FR')
                    self.without_loops(page)
                    page.set_viewport_size({'width': width, 'height': 900})
                    self.visit(page, '#/')
                    page.wait_for_selector('#tiles [data-tile-id]')
                    page.evaluate(
                        """list => { const k = 'librepulse.preferences.v1';
                        const p = JSON.parse(localStorage.getItem(k) || '{}');
                        localStorage.setItem(k, JSON.stringify({ ...p, home_tiles: list })); }""",
                        every_tile[:chosen],
                    )
                    page.reload()
                    page.wait_for_selector('#widgets > *')
                    button = page.locator(f'[data-block="{block}"] [data-mode="org"]')
                    button.scroll_into_view_if_needed()
                    page.evaluate("""() => Promise.all(document.getAnimations()  // the arrival animations end
                        .filter(a => a.effect.getTiming().iterations !== Infinity).map(a => a.finished))""")
                    self.assertEqual(page.locator('#tiles [data-tile-id]').count(), chosen)
                    row = f'[data-block="{block}"] .group-row'
                    top = 'x => x.getBoundingClientRect().top'
                    before, seen = page.evaluate(where), page.eval_on_selector(row, top)
                    button.click()
                    page.wait_for_selector('#mode-bar.visible')
                    page.wait_for_timeout(100)
                    during = page.evaluate(where)
                    for name, (left, _, wide) in before.items():
                        self.assertAlmostEqual(during[name][0], left, delta=1, msg=name)
                        self.assertAlmostEqual(during[name][2], wide, delta=1, msg=name)
                    if block == 'tiles':
                        self.assertAlmostEqual(page.eval_on_selector(row, top), seen, delta=1)
                    page.click('[data-mode-action="done"]')
                    page.wait_for_timeout(100)
                    after = page.evaluate(where)
                    for name, place in before.items():
                        for a, b in zip(place, after[name], strict=True):
                            self.assertAlmostEqual(a, b, delta=1, msg=name)
                    page.context.close()

    def test_mac_refresh_of_chosen_switches(self):
        page = self.page('fr-FR')
        # 3.0.4: started from « Paramètres > Actualisation »
        self.visit(page, '#/settings/refresh')
        page.click('#set-mac')
        page.wait_for_selector('#mode-bar.visible')
        expect(page).not_to_have_url(re.compile('mode='))
        self.assertTrue(page.is_disabled('[data-mode-action="go"]'))
        page.click('.entity[data-entity] .entity-all >> nth=0')
        self.assertIn('1 switch sélectionné', page.inner_text('#mode-bar'))
        page.click('.sw[data-id="2"]')
        self.assertIn('0 switch sélectionné', page.inner_text('#mode-bar'))
        page.click('.sw[data-id="2"]')
        self.assertTrue(page.is_visible('.sw[data-id="2"].chosen'))
        self.server.posts.clear()
        page.click('[data-mode-action="go"]')
        page.wait_for_selector('#home-toast.visible')
        body = self.server.posts[-1][2]
        self.assertEqual(body['action'], 'mac_refresh')
        self.assertEqual(body['device_ids'], [2])
        self.assertIn('Demande déposée', page.inner_text('#home-toast'))
        self.assertFalse(page.is_visible('#mode-bar.visible'))
        page.context.close()

    def test_port_sheet_from_faceplate_and_correction(self):
        page = self.page('en-GB')
        self.visit(page, '#/switch/2')
        page.click('g[data-port="63"]')
        self.assertIn('port=63', page.url)
        self.assertIn('GE1/0/1', page.inner_text('.panel h2'))
        page.click('.panel [data-action="edit-device"]')
        page.fill('.panel .device-form input[name="name"]', 'reception-pc')
        page.select_option('.panel .device-form select[name="type"]', 'laptop')
        self.server.posts.clear()
        page.click('.panel .device-form button[type="submit"]')
        page.wait_for_selector('.panel .form-message.ok')
        path, headers, body = self.server.posts[-1]
        self.assertEqual(path, '/api')
        self.assertEqual(headers.get('X-LibrePulse-Request'), '1')
        self.assertEqual(
            body, {'action': 'set_device', 'mac': '00:16:3a:00:00:67', 'name': 'reception-pc', 'type': 'laptop'}
        )
        self.assertEqual(page.problems, [])
        page.context.close()

    def test_who_is_on_a_port(self):
        # 3.0.4: what is on the cable, then what is behind it, said once, and only what the last reading still saw
        def device(mac, kind, present, **more):
            seen = 1796125800 - (0 if present else 86400)
            base = dict(mac=f'00:16:3a:00:01:{mac}', ip=None, name='', name_source='none', dns_name='', vendor='')
            proof = dict(proof_level='certain', proof=dict(source='lldp', detail=''), wifi_client=kind == 'wifi_client')
            return {**base, 'type': kind, **proof, 'last_seen': seen, 'present': present, **more}

        def neighbour(name, port, **more):
            base = dict(protocol='LLDP', device_id=None, platform='', network=False, access_point=False)
            return {**base, 'name': name, 'port': port, **more}

        point = device('01', 'access_point', True, name='AP Hall', ip='10.98.20.11')
        phone = device('02', 'phone', True, name='Phone 12')
        pc = device('03', 'workstation', True, name='pc-7')
        gone = device('04', 'wifi_client', False)
        passing = device('05', 'access_point', False)
        announced = neighbour('AP Hall', point['mac'], access_point=True)
        switch = neighbour('core-1', 'Gi1/0/9', device_id=1, network=True)
        cases = {
            'ap': (
                dict(
                    devices=[point, gone, passing],
                    neighbours=[announced],
                    access_points=[dict(name='AP Hall', ip='10.98.20.11', reachable=True)],
                ),
                'AP Hall',
                ['Derrière la borne', 'aucun client Wi-Fi présent', "1 adresse d'une autre borne vue en passant"],
            ),
            'phone': (
                dict(devices=[phone, pc], neighbours=[neighbour('Phone 12', phone['mac'])]),
                'Phone 12',
                ['Derrière le téléphone', '1 appareil présent', 'pc-7'],
            ),
            'link': (dict(devices=[pc], neighbours=[switch]), 'core-1', ['Derrière ce switch', 'pas branchés sur']),
            'desk': (
                dict(devices=[phone, pc], neighbours=[], desk_switch=dict(level='likely', hint='')),
                'Petit switch non géré',
                ['Derrière ce petit switch', '2 appareils présents'],
            ),
            'none': (dict(devices=[gone], neighbours=[]), 'Rien au dernier relevé.', ['Vu avant sur ce port']),
        }
        for name, (fields, cable, behind) in cases.items():
            with self.subTest(case=name), self.edited('devices/2.json') as (fp, save):
                port = next(p for p in fp['ports'] if p['port_id'] == 63)
                port.update(dict(access_points=[], desk_switch=None, oper_status='up'), mac_count=3, **fields)
                save()
                page = self.page('fr-FR')
                self.visit(page, '#/switch/2?port=63')
                expect(page.locator('.who-card.main')).to_contain_text(cable)
                text = page.locator('.who').text_content()
                self.assertEqual(text.count(cable), 1)
                for words in behind:
                    self.assertIn(words, text)
                self.assertEqual(page.locator('.who details[open]').count(), 0)  # what is gone is folded
                self.assertEqual(page.problems, [])
                page.context.close()

    def test_server_view_requests(self):
        page = self.page('fr-FR')
        self.visit(page, '#/server')
        self.assertIn(TRAP, page.inner_text('main'))
        self.server.posts.clear()
        page.click('button[data-action="restart"][data-unit="rrdcached.service"]')
        page.wait_for_selector('#server-message.ok')
        self.assertEqual(self.server.posts[-1][2], {'action': 'restart', 'unit': 'rrdcached.service'})
        page.click('main button[data-action="collect"]')
        expect(page.locator('#server-message')).not_to_have_text('')
        self.assertEqual(self.server.posts[-1][2], {'action': 'collect'})
        self.assertEqual(page.problems, [])
        page.context.close()

    def test_dns_settings_and_test(self):
        page = self.page('en-GB')
        self.visit(page, '#/networks')
        self.server.posts.clear()
        page.click('button[data-action="test"]')
        page.wait_for_timeout(300)
        self.assertEqual(self.server.posts[-1][2]['action'], 'dns_test')
        page.fill('#dns-ip', '10.98.0.60')
        page.fill('#dns-replicas', '10.98.0.61, 10.98.0.62')
        page.click('button[data-action="add"]')
        page.wait_for_timeout(300)
        body = self.server.posts[-1][2]
        self.assertEqual(body['action'], 'set_dns')
        self.assertEqual(
            body['servers'][-1], {'ip': '10.98.0.60', 'name': '', 'replicas': ['10.98.0.61', '10.98.0.62']}
        )
        self.assertEqual(page.problems, [])
        page.context.close()

    def test_dns_test_of_every_network_and_last_choices(self):
        page = self.page('fr-FR')
        self.visit(page, '#/networks')
        self.server.posts.clear()
        page.click('button[data-action="test-all"]')
        expect(page.locator('#dns-summary')).to_contain_text('Test de tous les réseaux en cours')
        self.assertEqual(self.server.posts[-1][2], {'action': 'dns_test', 'network': 'all'})
        page.fill('#dns-filter', '10.98')
        page.check('#dns-empty')
        page.click('th[data-sort-key="network"]')
        self.visit(page, '#/')
        self.visit(page, '#/networks')
        expect(page.locator('#dns-filter')).to_have_value('10.98')
        expect(page.locator('#dns-empty')).to_be_checked()
        expect(page.locator('th[data-sort-key="network"]')).to_have_class(re.compile(r'\bon\b'))
        self.assertEqual(page.problems, [])
        page.context.close()

    def test_watched_port_and_list_widgets(self):
        page = self.page('fr-FR')
        self.visit(page, '#/switch/2?port=63')
        with page.expect_response(lambda r: r.request.method == 'POST'):
            page.click('button[data-action="watch"]')
        expect(page.locator('button[data-action="watch"]')).to_have_attribute('aria-pressed', 'true')
        self.assertEqual(self.server.posts[-1][2]['action'], 'set_settings')
        self.assertIn('2|63', self.server.posts[-1][2]['values']['watched_ports'])
        self.visit(page, '#/')
        page.click('[data-wg-add]')
        page.click('[data-wg-kind="watched_ports"]')
        page.click('[data-wg-add]')
        page.click('[data-wg-kind="top_links"]')
        expect(page.locator('.wl-ports a.wl-row')).to_have_count(1)
        expect(page.locator('.wl-ports a.wl-row')).to_contain_text('sw-hq-1 · GE1/0/1')
        expect(page.locator('.wl-links a.wl-row').first).to_contain_text('93 %')
        traffic = page.locator('[data-widget="w1"] select[data-wg-target]')
        traffic.select_option('device:2')
        expect(page.locator('[data-widget="w1"] .widget-foot')).to_contain_text('Switch : sw-hq-1')
        page.locator('.wl-ports [data-unwatch]').click()
        expect(page.locator('.wl-ports')).to_have_count(0)
        self.assertEqual(page.problems, [])
        page.context.close()

    def test_mac_refresh_of_a_switch(self):
        page = self.page('en-GB')
        self.visit(page, '#/switch/2')
        self.server.posts.clear()
        page.click('button[data-action="mac_refresh"]')
        page.wait_for_timeout(300)
        self.assertEqual(self.server.posts[-1][2], {'action': 'mac_refresh', 'device_ids': [2]})
        page.context.close()

    def test_documents_in_the_query_string(self):
        """Plugin under Apache: the documents are asked as data?document=<path> (no ".json" in the address)."""
        self.server.data_query, self.server.data_asked = True, []
        try:
            page = self.page('fr-FR')
            self.visit(page, '#/switch/2')
            self.assertGreater(page.locator('svg.faceplate').count(), 0)
            self.assertIn('meta.json', self.server.data_asked)
            self.assertIn('devices/2.json', self.server.data_asked)
            self.assertEqual(page.problems, [])
            page.context.close()
        finally:
            self.server.data_query = False

    def test_links_only_to_followed_switches(self):
        """A neighbour known to LibreNMS but not followed (an access point, a router) has no faceplate: no link to it."""
        page = self.page('fr-FR')
        self.visit(page, '#/switch/2?port=86')  # neighbour core-1: LibreNMS device 1, absent from switches.json
        sheet = page.locator('.panel')
        self.assertIn('core-1', sheet.inner_text())
        self.assertEqual(sheet.locator('a', has_text='core-1').count(), 0)
        self.assertEqual(page.locator('#faceplates a[href*="switch/1"]').count(), 0)
        self.assertEqual(page.problems, [])
        page.context.close()

    def test_device_not_followed(self):
        """An address of a device not followed: a plain message, no error; an anomaly about it has no link."""
        page = self.page('fr-FR')
        self.visit(page, '#/switch/99999')
        self.assertIn('99999', page.inner_text('main .error-box'))
        self.assertNotIn('devices/99999.json', page.inner_text('main'))
        self.visit(page, '#/status')  # anomaly about LibreNMS device 5, absent from switches.json
        self.assertIn('#5', page.inner_text('main'))
        self.assertEqual(page.locator('main a[href*="switch/5"]').count(), 0)
        self.assertEqual(page.problems, [])
        page.context.close()

    def test_command_reference(self):
        page = self.page('fr-FR')
        self.visit(page, '#/switch/2')
        page.click('g[data-port="63"]')
        sheet = page.locator('.panel')
        self.assertIn('display interface GigabitEthernet1/0/1', sheet.inner_text())
        self.assertIn('speed 100\nduplex full', sheet.inner_text())  # change of speed, in the side panel
        self.assertIn('speed auto', sheet.inner_text())
        page.click('.panel button[data-commands]')  # « Toutes les commandes »
        dialog = page.locator('dialog#commands')
        dialog.wait_for(state='visible')
        self.assertIn('display irf', dialog.inner_text())
        page.fill('#commands-filter', 'irf')
        self.assertEqual(dialog.locator('.cmd-line').count(), 1)
        page.select_option('#commands-family', 'procurve')
        self.assertIn('Aucune commande', dialog.inner_text())
        page.fill('#commands-filter', 'la vitesse')  # every family: change of speed and back to automatic
        families = dialog.locator('#commands-family option').evaluate_all('options => options.map((o) => o.value)')
        brands = {
            'cisco',
            'extreme',
            'netgear',
            'juniper',
            'ruckus',
            'huawei',
            'dell',
            'dellos10',
            'ubiquiti',
            'allied',
        }
        self.assertTrue(brands <= set(families))
        for name in families:
            page.select_option('#commands-family', name)
            # the data center switches of Dell OS10: speed not set port by port
            self.assertEqual(dialog.locator('.cmd-line').count(), 0 if name == 'dellos10' else 2, name)
        page.fill('#commands-filter', 'couper puis')  # same system, other PoE commands
        for name, command in (('netgear', 'no poe\npoe'), ('ubiquiti', 'poe opmode shutdown\npoe opmode auto')):
            page.select_option('#commands-family', name)
            self.assertEqual(dialog.locator('.cmd-line code').all_inner_texts(), [command])
        # 3.1: only the list scrolls, Enter in the search keeps the window, a click beside it closes it
        page.fill('#commands-filter', '')
        page.press('#commands-filter', 'Enter')
        expect(dialog).to_be_visible()
        self.assertEqual(dialog.evaluate('d => d.scrollHeight - d.clientHeight'), 0)
        self.assertGreater(dialog.locator('#commands-body').evaluate('b => b.scrollHeight - b.clientHeight'), 100)
        box = dialog.bounding_box()
        page.mouse.move(box['x'] + 60, box['y'] + 30)  # a selection that ends outside
        page.mouse.down()
        page.mouse.move(5, 5)
        page.mouse.up()
        expect(dialog).to_be_visible()
        page.mouse.click(5, 5)
        expect(dialog).to_be_hidden()
        page.click('.panel button[data-commands]')
        dialog.locator('.dialog-close').click()
        expect(dialog).to_be_hidden()
        self.assertEqual(page.problems, [])
        page.context.close()

    def test_command_family_of_each_brand(self):
        page = self.page('fr-FR')
        self.visit(page, '#/')
        found = page.evaluate("""async (devices) => {
            const { family } = await import('./components/commands.js');
            return devices.map(([os, model]) => family({ os, model }));
        }""", [
            ['iosxe', 'C9300-48P'], ['nxos', 'N9K-C93180YC-FX3'], ['ciscosb', 'CBS350-24P-4G'], ['netgear', 'M4300-28G'],
            ['junos', 'EX4100-48MP'], ['powerconnect', 'N2048'], ['dnos', 'N2048P'], ['dell-os10', 'S5248F-ON'],
            ['dnos', 'S4048-ON'], ['edgeswitch', 'US-24-250W'], ['awplus', 'x530-52GPXm'], ['generic', 'ZZ-9000'],
        ])  # fmt: skip
        self.assertEqual(found, [
            'cisco', 'cisco', 'cisco', 'netgear', 'juniper', 'dell', 'dell', 'dellos10', '', 'ubiquiti', 'allied', '',
        ])  # fmt: skip
        page.context.close()

    def test_intervention_sheet(self):
        page = self.page('fr-FR')
        page.add_init_script('window.print = () => { document.documentElement.dataset.printed = "yes"; };')
        self.visit(page, '#/switch/2')
        page.click('header [data-action="report"]')
        frame = page.frame_locator('#report-frame')
        frame.locator('html[data-printed="yes"]').wait_for(state='attached')
        text = frame.locator('body').inner_text()
        self.assertIn("Fiche d'intervention · sw-hq-1", text)
        self.assertIn('Tous les ports', text)
        self.assertIn('display interface brief', text)
        self.assertEqual(frame.locator('.faceplate-box svg').count() > 0, True)
        logo = frame.locator('.head img.logo')
        self.assertTrue(logo.get_attribute('src').endswith('img/logo.svg'))
        self.assertGreater(logo.evaluate('i => i.naturalWidth'), 0)
        # the logo of the settings instead; a white one gets a dark plate
        for colour, pale in (('%23ffffff', True), ('%231e3a8a', False)):
            picture = (
                "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='90' height='40'%3E"
                f"%3Ccircle cx='45' cy='20' r='18' fill='{colour}'/%3E%3C/svg%3E"
            )
            page.evaluate(
                """async (logo) => (await import('./core/prefs.js')).setPref('logo', logo)""",
                picture,
            )
            page.click('header [data-action="report"]')
            expect(logo).to_have_attribute('src', picture)
            frame.locator('html[data-printed="yes"]').wait_for(state='attached')
            self.assertEqual('pale' in logo.get_attribute('class'), pale)
        self.assertEqual(page.problems, [])
        page.context.close()

    def test_port_graphs(self):
        page = self.page('en-GB')

        def with_librenms(route):
            response = route.fetch()
            route.fulfill(
                response=response, body=response.text().replace('data-librenms-url=""', 'data-librenms-url="/"')
            )

        asked = []

        def graph(route):
            asked.append(route.request.url)
            route.fulfill(status=404, body='') if len(asked) > 1 else route.fulfill(
                status=200, content_type='image/png', body=PNG
            )

        page.route(self.server.url, with_librenms)
        page.route('**/graph.php*', graph)
        self.visit(page, '#/switch/2')
        page.click('g[data-port="63"]')
        page.wait_for_selector('.panel .graph-image img')
        self.assertIn('type=port_bits', asked[0])
        self.assertIn('from=-86400', asked[0])
        page.click('.panel [data-graph-period="604800"]')
        page.wait_for_selector('.panel .graph-error:not([hidden])')
        self.assertIn('from=-604800', asked[-1])
        self.assertTrue(page.locator('.panel .graph-image').is_hidden())
        page.context.close()

    def test_maintenance_commands(self):
        path = os.path.join(self.data, 'maintenance.json')
        with open(path, encoding='utf-8') as f:
            before = f.read()
        doc = json.loads(before)
        run = doc['runs'][1]
        run.update(id='20261213-120000-0123abcd', started_at=int(time.time()), finished_at=None)
        run.update(state='running', code='', values={}, output='Starting ' + TRAP)
        try:
            os.remove(path)
            page = self.page('fr-FR')
            self.visit(page, '#/settings/maintenance')
            expect(page.locator('[data-run]')).to_have_count(5)
            expect(page.locator('[data-line="ping"]')).to_have_text('lnms device:ping 2')
            before_posts = len(self.server.posts)
            ping = page.locator('[data-run="ping"]')
            ping.click()
            self.assertEqual(len(self.server.posts), before_posts, 'nothing before the confirmation')
            ping.click()
            terminal = page.locator('[data-terminal="ping"] .terminal')
            expect(terminal).to_contain_text('En attente')
            self.assertEqual(self.server.posts[-1][2], {'action': 'maintenance', 'command': 'ping', 'device_id': 2})
            expect(page.locator('[data-run]:not([disabled])')).to_have_count(0)
            write(path, doc, age=60)
            expect(terminal).to_contain_text('En cours', timeout=8000)
            expect(terminal.locator('pre')).to_contain_text(TRAP)
            run.update(state='failed', code='ping_none', values=dict(sent=3, received=0), finished_at=int(time.time()))
            write(path, doc)
            expect(terminal).to_contain_text('aucun des 3 pings', timeout=8000)
            expect(page.locator('[data-run][disabled]')).to_have_count(0)
            terminal.locator('[data-close]').click()
            expect(terminal).to_have_count(0)
            self.assertIsNone(page.evaluate('window.__xss'))
            # the page asked for a document that does not exist yet: the browser reports the 404 by itself
            self.assertEqual([p for p in page.problems if '404' not in p], [])
            page.context.close()
        finally:
            with open(path, 'w', encoding='utf-8') as f:
                f.write(before)

    def test_update_from_the_page(self):
        news = os.path.join(self.data, 'news.json')
        with open(news, encoding='utf-8') as f:
            before_news = json.load(f)

        def step(name):
            return dict(run, state='running', step=name, code='', finished_at=None, output='$ ' + TRAP)

        run = dict(
            id='20261213-120000-0123abcd', what='install', user=TRAP, version_from='3.3.1', version_to='99.0.0',
            requested_at=1, started_at=1, finished_at=int(time.time()), state='done', step='verify', code='installed',
            values={}, output='', truncated=False,
        )  # fmt: skip
        try:
            page = self.page('fr-FR')
            self.visit(page, '#/')
            page.click('#footer a.update')
            box = page.locator('#settings-page')
            expect(box.locator('.update-versions .new')).to_contain_text('99.0.0')
            before = len(self.server.posts)
            button = box.locator('[data-update="install"]')
            button.click()
            self.assertEqual(len(self.server.posts), before, 'nothing before the confirmation')
            button.click()
            expect(box).to_contain_text('commence dans la minute')
            self.assertEqual(self.server.posts[-1][2], {'action': 'update', 'what': 'install'})
            expect(box.locator('[data-update]:not([disabled])')).to_have_count(0)
            self.server.update = dict(run=step('install'), previous='')
            expect(box.locator('.check-line.ok')).to_have_count(2, timeout=8000)
            expect(box.locator('.check-line.info')).to_contain_text('Installation')
            box.locator('.update-output summary').click()
            expect(box.locator('pre')).to_contain_text(TRAP)
            self.server.update = dict(run=step('verify'), previous='3.3.1')
            expect(box.locator('.check-line.ok')).to_have_count(3, timeout=8000)
            expect(box.locator('.update-output')).to_have_attribute('open', '')
            self.server.update = dict(run=run, previous='3.3.1')
            expect(box).to_contain_text('Version 99.0.0 installée et contrôlée', timeout=8000)
            expect(box.locator('[data-update="back"]')).to_be_enabled()
            failed = dict(run, state='failed', code='space', values=dict(free='120', needed='200'))
            self.server.update = dict(run=failed, previous='')
            self.visit(page, '#/settings/update')
            expect(box).to_contain_text('120 Mo libres, il en faut 200')
            expect(box).to_contain_text('La version 3.3.1 est toujours en place')
            expect(box.locator('[data-update="back"]')).to_have_count(0)
            write(news, dict(before_news, release=None))
            for code, button in (('interrupted', 'install'), ('installed', 'check')):  # half installed: again
                self.server.update = dict(run=dict(run, state='failed', code=code), previous='3.3.1')
                self.visit(page, '#/')
                page.reload()  # the news are read again
                self.visit(page, '#/settings/update')
                expect(box.locator(f'[data-update="{button}"]')).to_be_enabled()
                expect(box.locator('[data-update]')).to_have_count(2)
            write(news, before_news)
            self.server.update_enabled = False
            self.visit(page, '#/settings/update')
            expect(box).to_contain_text('SELF_UPDATE = no')
            expect(box.locator('[data-update]:not([disabled])')).to_have_count(0)
            self.assertIsNone(page.evaluate('window.__xss'))
            self.assertEqual(page.problems, [])
            page.context.close()
        finally:
            write(news, before_news)
            self.server.update, self.server.update_enabled = None, True

    def test_server_logs(self):
        self.server.log_answers = {
            'librenms': dict(
                source='/opt/librenms/logs/librenms.log',
                lines=[
                    '[2026-12-24T13:05:14][WARNING] SNMP timeout: sw-hq-3',
                    '[2026-12-24T13:42:37][ERROR] Mail: ' + TRAP,
                    '#0 /opt/librenms/app/Mail.php(12): send()',
                    '[2026-12-24T14:10:16][INFO] done, 0 errors',
                ],
            ),
            'web': dict(state='waiting', read_at=None, pending=True),
        }
        try:
            page = self.page('fr-FR')
            self.visit(page, '#/settings/maintenance')
            logs = page.locator('.server-logs')
            expect(logs.locator('pre span')).to_have_count(4)
            expect(logs.locator('.terminal-state')).to_contain_text('1 erreur · 1 avertissement')
            expect(logs.locator('pre')).to_contain_text(TRAP)
            logs.locator('[data-log="level"]').select_option('critical')
            expect(logs.locator('pre span')).to_have_count(2)  # the error and its call trace
            logs.locator('[data-log="level"]').select_option('all')
            logs.locator('[data-log="find"]').fill('SW-HQ-3')
            expect(logs.locator('pre mark')).to_have_text(['sw-hq-3'])
            with page.expect_download() as d:
                logs.locator('[data-log-save]').click()
            with open(d.value.path(), encoding='utf-8') as f:
                self.assertEqual(f.read(), '[2026-12-24T13:05:14][WARNING] SNMP timeout: sw-hq-3\n')
            logs.locator('[data-log="find"]').fill('nowhere')
            expect(logs.locator('.terminal')).to_contain_text('Aucune ligne')
            logs.locator('[data-log="find"]').fill('')
            logs.locator('[data-log="follow"]').uncheck()
            logs.locator('[data-log="name"]').select_option('web')
            expect(logs.locator('.terminal')).to_contain_text('dans la minute')
            self.server.log_answers['web'] = dict(
                source='/var/log/nginx/error.log', lines=['2026/12/24 [crit] 1#1: disk']
            )
            expect(logs.locator('pre .critical')).to_have_count(1, timeout=8000)  # waited for, even when not followed
            before = len(self.server.logs)
            page.wait_for_timeout(6000)
            self.assertEqual(len(self.server.logs), before, 'not followed: asked no more')
            self.assertIsNone(page.evaluate('window.__xss'))
            # maintenance.json does not exist yet: the browser reports the 404 by itself
            self.assertEqual([p for p in page.problems if '404' not in p], [])
            page.context.close()
        finally:
            self.server.log_answers = {}

    def test_space_under_the_buttons_of_a_page(self):
        for width in (1280, 390):
            page = self.page('fr-FR')
            page.set_viewport_size({'width': width, 'height': 900})
            for view in (
                'access-points',
                'search?q=sw',
                'search?q=a',
                'firewalls',
                'firewalls?view=boxes',
                'server',
                'traffic',
            ):
                self.visit(page, f'#/{view}')
                gaps = page.evaluate(
                    "[...document.querySelectorAll('main :is(.page-actions, .pl-filters)')].filter((e) => e.nextElementSibling)"
                    '.map((e) => e.nextElementSibling.getBoundingClientRect().top - e.getBoundingClientRect().bottom)'
                )
                self.assertTrue(all(10 <= g <= 24 for g in gaps), f'{view} at {width} px: {gaps}')
                if view in ('access-points', 'firewalls'):
                    self.assertTrue(gaps, view)
            page.context.close()

    def test_validate_a_name_shape(self):
        path = os.path.join(self.data, 'endpoints.json')
        with open(path, encoding='utf-8') as f:
            before = f.read()
        doc = json.loads(before)
        model = next(d for d in doc['items'] if d['proof_level'] != 'manual')
        names = [
            'Mitel 6930w',
            'Hall  2\t(RDC)',
            "Médiathèque n°3 + l'étage",
            'PC-0042.example.net',
            '<b>"\\7',
            'x' * 39 + ' 12',
        ]
        doc['items'] = [
            dict(model, name=name, type='phone', wifi_client=False, mac=f'00:16:3a:02:{i:02x}:{j:02x}')
            for i, name in enumerate(names)
            for j in range(3)
        ]
        try:
            write(path, doc)
            page = self.page('fr-FR')
            self.visit(page, '#/settings/devices')
            offered = page.locator('[data-form]').evaluate_all('(l) => l.map((b) => b.dataset.form)')
            shapes = {name_shape(n) for n in names if '#' in name_shape(n)}
            self.assertLessEqual(shapes, set(offered), 'the page and the engine agree on the shape of a name')
            for shape in shapes:
                index = page.locator('[data-form]').evaluate_all(
                    '(l, s) => l.findIndex((b) => b.dataset.form === s)', shape
                )
                with page.expect_response('**/api'):
                    page.locator('[data-form]').nth(index).click()
                self.assertEqual(
                    self.server.posts[-1][2], {'action': 'set_naming_pattern', 'pattern': shape, 'type': 'phone'}
                )
                self.visit(page, '#/')
                self.visit(page, '#/settings/devices')
            page.context.close()
        finally:
            with open(path, 'w', encoding='utf-8') as f:
                f.write(before)

    def test_maintenance_discovery_command_of_each_version(self):
        path = os.path.join(self.data, 'server.json')
        with open(path, encoding='utf-8') as f:
            before = f.read()
        doc = json.loads(before)
        others = [c for c in doc['checks'] if c['id'] != 'librenms_version']
        old, new = './discovery.php -h 2', 'lnms device:discover 2'
        try:
            for version, line in (
                ('24.10.1', old),
                ('25.11.0', old),
                ('25.12.0', new),
                ('26.12.1-3', new),
                (None, new),
            ):
                check = dict(id='librenms_version', group='librenms', state='ok', code='version', restartable=False)
                doc['checks'] = others + ([check | dict(values=dict(version=version))] if version else [])
                write(path, doc)
                page = self.page('fr-FR')
                self.visit(page, '#/settings/maintenance')
                expect(page.locator('[data-line="discover"]')).to_have_text(line)
                page.context.close()
        finally:
            with open(path, 'w', encoding='utf-8') as f:
                f.write(before)

    def test_no_change_offered_to_a_user_who_is_not_administrator(self):
        self.server.admin = False
        try:
            page = self.page('en-GB')
            for view, selector in (
                ('#/switch/2?port=63', '[data-action="edit-device"]'),
                ('#/switch/2', '[data-action="mac_refresh"]'),
                ('#/server', '[data-action="restart"]'),
                ('#/server', '[data-action="backup"]'),
                ('#/networks', '[data-action="test"]'),
                ('#/networks', '[data-action="add"]:not([disabled])'),
                ('#/settings/refresh', '#set-mac'),
                ('#/?mode=mac', '#mode-bar.visible'),
                ('#/settings/devices', '.settings-dialog [data-form]'),
                ('#/settings/maintenance', '.settings-dialog [data-run]'),
                ('#/settings/maintenance', '.settings-dialog [data-log]'),
                ('#/settings/shared', '#set-server-save'),
                ('#/settings/backup', '#set-backup-now'),
                ('#/?show=device_workstation', '[data-modify]'),
            ):
                self.visit(page, view)
                self.assertEqual(page.locator(selector).count(), 0, f'{view} {selector}')
            self.assertEqual(page.locator('main button[data-action="collect"]').count(), 0)
            self.visit(page, '#/server')
            self.assertEqual(page.locator('main button[data-action="collect"]').count(), 1)
            page.context.close()
        finally:
            self.server.admin = True

    # ------------------------------------------------------------------ dashboards of each account (3.2)
    def account_page(self, accounts=None, prefs=None, locale='fr-FR'):
        """Home page of a server that keeps the dashboards, with a second entity; accounts: {user id: account}."""
        self.server.user, self.server.accounts, self.server.account_status = 1, accounts or {}, 200

        def restore():
            self.server.user, self.server.accounts, self.server.account_status = 1, None, 200

        self.addCleanup(restore)
        page = self.page(locale)
        if prefs:
            page.add_init_script(
                "if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); "
                f"localStorage.setItem('librepulse.preferences.v1', JSON.stringify({json.dumps(prefs)})); }}"
            )

        def switches(route):
            with open(os.path.join(EXAMPLES, 'switches.json'), encoding='utf-8') as f:
                doc = json.load(f)
            doc['entities'].append(dict(id='Annex', name='Annex', full_name='', icon='offices'))
            doc['switches'].append(dict(doc['switches'][0], device_id=99, name='sw-annex', entity='Annex', findings=[]))
            route.fulfill(json=doc)

        page.route('**/data/switches.json', switches)
        self.without_loops(page)
        self.visit(page, '#/')
        page.wait_for_selector('#widgets .widget')
        return page

    def saved(self, check, user=1):
        """Waits until the account kept by the server passes the check."""
        for _ in range(60):
            account = self.server.accounts.get(user)
            if account and check(account):
                return account
            time.sleep(0.1)
        self.fail(f'not saved: {self.server.accounts}')

    TILES = '#tiles [data-tile-id]'
    HERE = '.board-button .board-title b'

    def tile_ids(self, page):
        return page.eval_on_selector_all(self.TILES, 'x => x.map(e => e.dataset.tileId)')

    def test_the_home_page_of_the_browser_becomes_the_first_dashboard(self):
        page = self.account_page(prefs=dict(home_tiles=['ports', 'switches'], theme='light', free_days=90))
        expect(page.locator(self.HERE)).to_have_text('Mon tableau de bord')
        expect(page.locator('.board-button small')).to_have_text('someone')
        self.assertEqual(self.tile_ids(page), ['ports', 'switches'])
        account = self.saved(lambda a: a['boards'])
        (board,) = account['boards'].values()
        self.assertEqual((board['values'], board['shared']), ({'home_tiles': ['ports', 'switches']}, False))
        self.assertEqual(account['prefs'], {'theme': 'light'})
        # the browser keeps its own settings and the look only: the next person here does not get this home page
        page.wait_for_timeout(200)
        kept = json.loads(page.evaluate("localStorage.getItem('librepulse.preferences.v1')"))
        self.assertEqual(kept, {'free_days': 90, 'theme': 'light'})
        self.server.user = 2
        page.reload()
        page.wait_for_selector('#widgets .widget')
        self.assertGreater(len(self.tile_ids(page)), 5)
        self.saved(lambda a: a['boards'], user=2)
        self.assertEqual([b['values'] for b in self.server.accounts[2]['boards'].values()], [{}])
        self.assertEqual(page.problems, [])
        page.context.close()

    def test_dashboards_made_limited_shared_and_removed(self):
        page = self.account_page()
        expect(page.locator('#entities .entity')).to_have_count(2)
        page.click('[data-board-menu]')
        page.click('[data-board-new]')
        page.click('.board-save')
        self.assertTrue(page.is_visible('#board-dialog'), 'a name is needed')
        page.fill('#board-name', 'Annexe')
        page.locator('.board-chip', has_text='HQ').click()
        page.locator('.board-choice', has_text='Tout le monde').click()
        page.click('.board-save')
        expect(page.locator(self.HERE)).to_have_text('Annexe')
        expect(page.locator('#entities .entity')).to_have_count(1)
        expect(page.locator('#tiles [data-tile-id="switches"]')).to_contain_text(re.compile(r'^\s*1switch'))
        # a change goes to this dashboard only
        page.click('.organise-tile >> nth=0')
        page.click('[data-remove="ports"]')
        page.click('[data-mode-action="done"]')
        account = self.saved(lambda a: any(b['values'].get('home_tiles') for b in a['boards'].values()))
        first, second = account['boards'].values()
        self.assertEqual((first['values'], second['entities'], second['shared']), ({}, ['Annex'], True))
        self.assertNotIn('ports', second['values']['home_tiles'])
        # loaded again: still on it, though the other one is opened first
        page.reload()
        expect(page.locator(self.HERE)).to_have_text('Annexe')
        page.click('[data-board-menu]')
        expect(page.locator('.board-line.on')).to_contain_text('Annexe')
        page.locator('.board-line', has_text='Mon tableau de bord').click()
        expect(page.locator('#entities .entity')).to_have_count(2)
        expect(page.locator('#tiles [data-tile-id="ports"]')).to_have_count(1)
        # removed in two clicks; the last one stays
        page.click('[data-board-menu]')
        page.locator('.board-line', has_text='Annexe').click()
        expect(page.locator(self.HERE)).to_have_text('Annexe')
        page.click('[data-board-menu]')
        page.click('[data-board-edit]')
        page.click('#board-remove')
        page.click('#board-remove')
        expect(page.locator(self.HERE)).to_have_text('Mon tableau de bord')
        self.saved(lambda a: len(a['boards']) == 1)
        page.click('[data-board-menu]')
        page.click('[data-board-edit]')
        expect(page.locator('#board-remove')).to_be_disabled()
        page.keyboard.press('Escape')
        self.assertEqual(page.problems, [])
        page.context.close()

    def test_a_dashboard_shared_by_someone_else_is_looked_at_and_copied(self):
        theirs = dict(name=TRAP, shared=True, entities=[], values=dict(home_tiles=['health', 'free']))
        page = self.account_page({2: dict(opening='b00000002', boards={'b00000002': theirs}, prefs={})})
        page.click('[data-board-menu]')
        expect(page.locator('.board-line em').last).to_have_text('par user2')
        page.locator('.board-line', has_text='onerror').click()
        page.wait_for_selector('.board-note:not(.checkup-note)')
        self.assertEqual(self.tile_ids(page), ['health', 'free'])
        for tool in ('.organise-tile', '.dashboard-add', '.widget-tools'):
            expect(page.locator(tool).first).to_be_hidden()
        mine = self.saved(lambda a: a['boards'])
        before = json.dumps(self.server.accounts)
        page.click('[data-wg-period="7d"]')  # tried here, kept nowhere
        expect(page.locator('[data-wg-period="7d"]')).to_have_class('active')
        page.wait_for_timeout(1200)
        self.assertEqual(json.dumps(self.server.accounts), before)
        page.click('[data-board-copy]')
        expect(page.locator('.board-note:not(.checkup-note)')).to_have_count(0)
        self.assertEqual(self.tile_ids(page), ['health', 'free'])
        self.saved(lambda a: len(a['boards']) == 2)
        self.assertFalse(list(mine['boards'].values())[-1]['shared'])
        self.assertIsNone(page.evaluate('window.__xss || null'))
        self.assertEqual(page.problems, [])
        page.context.close()

    def test_a_dashboard_the_server_did_not_take_is_not_lost(self):
        page = self.account_page(prefs=dict(home_tiles=['ports']))
        self.saved(lambda a: a['boards'])
        self.server.account_status = 500
        page.click('.organise-tile >> nth=0')
        page.click('[data-remove="ports"]')
        page.click('[data-mode-action="done"]')
        expect(page.locator('#home-toast')).to_contain_text("n'a pas pu être enregistré")
        self.server.account_status = 200
        page.click('[data-action="menu"]')
        page.click('[data-theme-choice="light"]')  # the next change takes the waiting one along
        account = self.saved(lambda a: a['prefs'].get('theme') == 'light')
        (board,) = account['boards'].values()
        self.assertEqual(board['values']['home_tiles'], [])
        page.context.close()

    def test_common_settings_leave_the_dashboards_alone(self):
        page = self.account_page(prefs=dict(home_tiles=['ports'], free_days=90))
        self.saved(lambda a: a['boards'])
        self.server.posts.clear()
        self.visit(page, '#/settings/shared')
        page.click('#set-server-save')
        page.click('#set-server-save')
        for _ in range(50):
            sent = [b for _, _, b in self.server.posts if b['action'] == 'set_settings']
            if sent:
                break
            time.sleep(0.1)
        self.assertEqual(sent[0]['values']['free_days'], 90)
        for name in ('home_tiles', 'widgets', 'entity_order', 'watched_ports'):
            self.assertNotIn(name, sent[0]['values'])
        page.context.close()

    def test_dashboard_button_on_every_width(self):
        page = self.account_page(locale='en-GB')
        for width in (360, 760, 1000, 1081, 1200, 1300, 1700):
            page.set_viewport_size({'width': width, 'height': 800})
            wide = page.evaluate('document.documentElement.scrollWidth')
            page.click('[data-board-menu]')
            self.assertEqual(page.evaluate('document.documentElement.scrollWidth'), wide, width)
            for part in ('.board-button', '.board-menu'):
                box = page.locator(part).bounding_box()
                self.assertGreaterEqual(box['x'], 0, (width, part))
                self.assertLessEqual(box['x'] + box['width'], width, (width, part))
            page.keyboard.press('Escape')
        page.context.close()

    def test_other_major_version_is_refused(self):
        path = os.path.join(self.data, 'switches.json')
        with open(path, encoding='utf-8') as f:
            original = f.read()
        doc = json.loads(original)
        doc['contract_version'] = '2.0.0'
        with open(path, 'w', encoding='utf-8') as f:
            json.dump(doc, f)
        try:
            page = self.page('en-GB')
            self.visit(page, '#/')
            self.assertIn('Unsupported data version 2.0.0', page.inner_text('main'))
            page.context.close()
        finally:
            with open(path, 'w', encoding='utf-8') as f:
                f.write(original)

    @contextlib.contextmanager
    def edited(self, *names):
        """The documents `names`, to change for one test: written by `save()`, put back at the end."""
        paths = [os.path.join(self.data, n) for n in names]
        originals = []
        for path in paths:
            with open(path, encoding='utf-8') as f:
                originals.append(f.read())
        docs = [json.loads(text) for text in originals]

        def save():
            for path, doc in zip(paths, docs):
                with open(path, 'w', encoding='utf-8') as f:
                    json.dump(doc, f)

        try:
            yield (*docs, save)
        finally:
            for path, text in zip(paths, originals):
                with open(path, 'w', encoding='utf-8') as f:
                    f.write(text)

    def test_offline_switch_and_port_states(self):
        # 3.0.3: an unreachable switch shows a red banner and its last reading dimmed; the home card is greyed (B)
        with self.edited('switches.json', 'devices/2.json') as (sw, fp, save):
            sw['switches'][0]['reachable'] = False
            fp['device']['reachable'] = False
            save()
            page = self.page('fr-FR')
            self.visit(page, '#/switch/2')
            expect(page.locator('.offline-banner')).to_contain_text('Hors ligne')
            expect(page.locator('main.switch-offline')).to_have_count(1)
            expect(page.locator('.health-card')).to_contain_text('inconnue (hors ligne)')
            expect(page.locator('#header-compact')).to_contain_text('Injoignable')
            # states of the ports: active green, disabled grey (never red any more)
            expect(page.locator('#port-rows .chip-ok').first).to_have_text(re.compile('actif'))
            self.assertEqual(page.locator('#port-rows .chip-critical', has_text='désactivé').count(), 0)
            self.visit(page, '#/')
            page.click('.entity-head')
            expect(page.locator('a.sw.offline .offline-badge')).to_have_text('HORS LIGNE')
            self.assertEqual(page.problems, [])
            page.context.close()

    def test_access_points_are_not_links(self):
        """3.0.4: an access point has its own tile, mark, label, filter and chip, and is no longer a network link."""
        with self.edited('switches.json', 'devices/2.json') as (sw, fp, save):
            sw['switches'][0]['access_points'] = dict(total=1, offline=1)
            port = fp['ports'][0]
            port['neighbours'][0].update(access_point=True, network=False)
            port['access_points'] = [dict(name='AP Hall', ip='10.98.20.11', reachable=False)]
            port['watch'] = dict(reason='access_point', detail='AP Hall')
            save()
            page = self.page('fr-FR')
            self.visit(page, '#/')
            page.click('.entity-head')
            expect(page.locator('a.sw .chip-ap.down')).to_have_text('1 borne hors ligne sur 1')
            self.visit(page, '#/switch/2')
            expect(page.locator('.tile-link b')).to_have_text('1')
            expect(page.locator('.tile-wifi')).to_contain_text('borne Wi-Fi · 1 hors ligne')
            expect(page.locator('#faceplates .label', has_text='borne AP Hall')).to_have_count(1)
            expect(page.locator('#faceplates .port .badge-ap_down')).to_have_count(1)
            page.click('#legend [data-mark="ap"]')
            expect(page.locator('#faceplates.highlight-ap')).to_have_count(1)
            expect(page.locator('#port-rows tr:visible')).to_have_count(1)
            expect(page.locator('#port-rows tr:visible .chip-ap')).to_have_count(1)
            page.click('#port-rows tr:visible')
            expect(page.locator('.panel-facts tr', has_text='Surveillé')).to_contain_text('borne Wi-Fi')
            expect(page.locator('.who-card.main')).to_contain_text('AP Hall')
            expect(page.locator('.who-card.main')).to_contain_text('Hors ligne')
            self.assertEqual(page.problems, [])
            page.context.close()

    def settled_scroll(self, page):
        """Where the page stops: the button hides before the smooth scroll has reached the top."""
        here = page.evaluate('window.scrollY')
        for _ in range(50):
            page.wait_for_timeout(100)
            before, here = here, page.evaluate('window.scrollY')
            if before == here:
                break
        return here

    def test_ports_without_scroll_bar_and_back_to_top(self):
        # 3.1: the table of the ports has no scroll bar of its own, every page has a button back to its top
        path = os.path.join(self.data, 'devices', '2.json')
        with open(path, encoding='utf-8') as f:
            doc = json.load(f)
        doc['ports'] = [dict(p, port_id=p['port_id'] + 1000 * n) for n in range(30) for p in doc['ports']]
        page = self.page('fr-FR')
        page.route(re.compile(r'/data/devices/2\.json'), lambda route: route.fulfill(json=doc))
        for width in (1600, 1300):
            page.set_viewport_size({'width': width, 'height': 700})
            self.visit(page, '#/switch/2')
            wrap = page.locator('.ports-wrap')
            self.assertGreater(wrap.bounding_box()['height'], 700)
            self.assertLessEqual(wrap.evaluate('w => w.scrollHeight - w.clientHeight'), 0)
        page.set_viewport_size({'width': 1600, 'height': 700})
        button = page.locator('.back-to-top')
        expect(button).to_be_hidden()
        page.locator('#port-rows tr').nth(40).evaluate(
            "r => r.scrollIntoView({ block: 'center', behavior: 'instant' })"
        )
        expect(button).to_be_visible()
        # titles of the columns right under the header and the red banner
        band = page.locator('.lp-loop-band').bounding_box()
        title = page.locator('#ports th').first.bounding_box()
        self.assertAlmostEqual(title['y'], band['y'] + band['height'], delta=1.5)
        # at the very bottom, above the links of the footer
        page.evaluate("window.scrollTo({ top: document.body.scrollHeight, behavior: 'instant' })")
        page.wait_for_timeout(300)
        box = button.bounding_box()
        self.assertLessEqual(box['y'] + box['height'], page.locator('#footer').bounding_box()['y'])
        button.click()
        expect(button).to_be_hidden()
        self.assertEqual(self.settled_scroll(page), 0)
        self.visit(page, '#/tv')
        expect(button).to_be_hidden()
        self.assertEqual(page.problems, [])
        page.goto(self.server.url + 'docs/guide.html')
        expect(page.locator('.to-top')).to_be_hidden()
        page.evaluate('window.scrollTo(0, 3000)')
        page.locator('.to-top').click()
        expect(page.locator('.to-top')).to_be_hidden()
        self.assertEqual(self.settled_scroll(page), 0)
        page.context.close()

    def test_reading_librenms_again_is_last_in_the_menu(self):
        page = self.page('fr-FR')
        self.visit(page, '#/')
        page.click('[data-action="menu"]')
        last = page.locator('#header-menu > :last-child')
        expect(last).to_have_attribute('data-action', 'collect')
        expect(last.locator('span')).to_have_text('Relire les données LibreNMS')
        self.assertLessEqual(last.evaluate('b => b.scrollWidth - b.clientWidth'), 0)
        page.context.close()

    def test_no_scroll_bar_out_of_style(self):
        # 3.1: one drawing for every scroll bar (base.css); these two properties would cancel it in Chromium
        for name in os.listdir(os.path.join(UI, 'css')):
            with open(os.path.join(UI, 'css', name), encoding='utf-8') as f:
                css = re.sub(r'@supports \(-moz-appearance: none\).*', '', f.read())
            self.assertEqual(re.findall(r'scrollbar-color:|scrollbar-width: *(?!none)\w+;', css), [], name)

    def test_docs_back_to_the_page(self):
        # 3.0.3: « ← Retour à LibrePulse » at the top of the « Code source » page leads to the page itself
        page = self.page('fr-FR')
        self.visit(page, '#/')
        page.goto(self.server.url + 'docs/index.html')
        top = page.locator('.topbar a.back-to-page')
        expect(top).to_have_text('← Retour à LibrePulse')
        expect(top).to_have_attribute('href', self.server.url)
        page.context.close()

    def ups_page(self, change=None, **prefs):
        """A page whose UPSs hang from sw-hq-1: one alone on its port, one seen through a port that several devices share,
        and one that LibreNMS does not follow."""
        page = self.page('fr-FR')
        with open(os.path.join(EXAMPLES, 'endpoints.json'), encoding='utf-8') as f:
            seen = json.load(f)
        model = dict(seen['items'][0], type='ups', name='', vendor='APC', port_description='')
        seen['items'] = [
            dict(model, ip=ip, mac=f'00:16:3a:00:01:{i:02x}', port=port, port_id=port_id)
            for i, (ip, port, port_id) in enumerate(
                [('10.98.10.61', 'GE1/0/1', 63), ('10.98.10.62', 'GE1/0/24', 86), ('10.98.10.99', 'GE1/0/24', 86)]
            )
        ]
        page.route(re.compile(r'/data/endpoints\.json'), lambda route: route.fulfill(json=seen))
        with open(os.path.join(EXAMPLES, 'ups.json'), encoding='utf-8') as f:
            doc = json.load(f)
        if change:
            change({u['device_id']: u for u in doc['ups']})
        page.route(re.compile(r'/data/ups\.json'), lambda route: route.fulfill(json=doc))
        page.add_init_script(
            "if (!localStorage.getItem('librepulse.preferences.v1')) "
            f"localStorage.setItem('librepulse.preferences.v1', {json.dumps(json.dumps(prefs))})"
        )
        return page

    def test_ups_drawing_and_port(self):
        page = self.ups_page()
        self.visit(page, '#/')
        expect(
            page.locator('.toolbar-buttons a[href="#/ups"], .toolbar-buttons a[href="#/access-points"]')
        ).to_have_count(0)
        page.click('.toolbar-buttons a[href="#/equipment"]')
        page.click('[data-find-kind="ups"]')
        every = page.locator('.pl')
        expect(every).to_have_count(4)  # the one that LibreNMS does not follow is in the same list, at the end
        self.assertIn('10.98.10.99', every.last.inner_text())
        cards = page.locator('.pl-list.ups .pl')
        self.assertEqual(cards.count(), 3)
        cut = cards.first  # on battery: the first one
        self.assertIn('UPS annex', cut.locator('.pl-name').inner_text())
        self.assertEqual(cut.locator('.pl-say').inner_text(), 'Sur batterie')
        self.assertEqual(cut.locator('.pl-zone').first.locator('b').all_inner_texts(), ['Batterie', '82 %', '11 h 52'])
        self.assertEqual(cut.locator('.pl-part em').all_inner_texts(), ['Phase 1', 'Phase 2', 'Phase 3'])
        self.assertIn('4 h 30', page.inner_text('.pl-note'))  # the shortest runtime
        page.click('[data-rows="away"]')
        self.assertEqual(every.count(), 1)
        page.click('[data-rows="all"]')
        for i in range(3):
            cards.nth(i).locator('.pl-head').click()
        # ten bars whatever the charge: 82 % fills eight of them and a part of the ninth
        cut = cards.filter(has_text='UPS annex')
        self.assertEqual((cut.locator('.ups-cell').count(), cut.locator('.ups-cell-full').count()), (10, 9))
        self.assertIn('la batterie', cut.locator('.ups-from').text_content())
        self.assertEqual(cut.locator('.ups-t.bad').all_text_contents(), ['0 V'] * 3)
        self.assertEqual(cut.locator('.ups-net.none').count(), 1)
        # shared port: nobody can say which socket
        rack = cards.filter(has_text='UPS rack 2')
        self.assertIn('2 appareils derrière ce port', rack.locator('.ups-net').inner_text())
        self.assertEqual(rack.locator('.ups-jack.shared').count(), 1)
        page.click('.pl:has-text("UPS server room") .pl-bar a[href="#/ups/61"]')
        page.wait_for_selector('.ups-nav')
        expect(page.locator('#header-back')).to_have_text('Tous les onduleurs')
        room = page.locator('.ups-card')
        self.assertIn('1 alarme en cours', room.inner_text())
        self.assertIn('1 Gbit/s · VLAN 10', room.locator('.ups-net').inner_text())
        page.click('.ups-switch')
        page.wait_for_selector('.who')
        self.assertIn('port=63', page.url)
        expect(page.locator('#header-back')).to_have_text(re.compile('Tous les switchs'))
        self.assertEqual(page.locator('#header-back').get_attribute('href'), '#/')
        expect(page.locator('#header-back svg')).to_be_visible()  # 3.2: the arrow of the blue pill
        self.assertEqual(page.problems, [])
        page.context.close()

    def test_ups_unknown_values_are_not_zero(self):
        def change(ups):
            room = ups[61]
            room.update(input=[], source='unknown', alarms=None, test='unknown', health='unknown', reasons=[])
            room['battery'] = {k: None for k in room['battery']} | dict(state='unknown', voltage_doubtful=False)
            ups[62].update(
                reachable=False,
                down_since=1796120000,
                health='unknown',
                reasons=[dict(code='offline', level='critical')],
            )

        page = self.ups_page(change)
        self.visit(page, '#/ups/61')
        self.assertEqual(page.locator('.ups-cell').count(), 0)
        self.assertIn('Non relevée par LibreNMS', page.locator('.ups-svg').text_content())
        self.assertNotIn('Alarmes', page.inner_text('.ups-card'))
        self.visit(page, '#/ups/62')
        self.assertIn('Ne répond plus', page.inner_text('.ups-head'))
        self.assertIn('Valeurs du dernier relevé', page.inner_text('.ups-old'))
        self.assertEqual(page.problems, [])
        page.context.close()

    def test_ups_tile_lists_followed_then_unfollowed(self):
        page = self.ups_page(home_tiles=['device_ups'])
        self.visit(page, '#/')
        tile = page.locator('[data-tile-id="device_ups"]')
        expect(tile).to_contain_text('4')  # the figure counts up
        self.assertIn('3 suivis · 2 à surveiller', tile.inner_text())
        tile.click()  # the tile leads to the page: the UPSs drawn, then those only seen on the network
        page.wait_for_selector('.pl')
        self.assertIn('kind=ups', page.url)
        self.assertEqual(page.locator('.pl-list.ups .pl').count(), 3)
        self.assertEqual(page.locator('.pl-list.seen .pl').count(), 1)
        # the detail of 3.1 is still at its address
        self.visit(page, '#/?show=device_ups')
        tables = page.locator('#tile-detail .ups-table')
        self.assertEqual([tables.nth(i).locator('tbody tr').count() for i in (0, 1)], [3, 1])
        self.assertNotEqual(tables.first.locator('[data-w="82"]').evaluate('e => e.style.width'), '')
        tables.first.locator('tbody tr', has_text='UPS rack 2').locator('td').nth(3).click()
        page.wait_for_selector('.ups-nav')
        self.assertIn('#/ups/62', page.url)
        # from the port, back to the UPS
        self.visit(page, '#/')
        self.assertEqual(page.problems, [])
        page.context.close()

    def test_ups_widget_chosen_and_reduced(self):
        page = self.ups_page(widgets=[dict(id='w1', type='ups', since='3.0.4')])
        self.visit(page, '#/')
        widget = page.locator('.widget-ups')
        self.assertEqual(widget.locator('.ups-health').count(), 3)  # nothing chosen yet: all of them
        page.click('[data-ups-pick]')
        page.uncheck('[data-ups-choice="62"]')
        expect(widget.locator('.ups-health')).to_have_count(2)
        expect(page.locator('.ups-menu')).to_be_visible()  # the list stays open for the next one
        page.keyboard.press('Escape')
        expect(page.locator('.ups-menu')).to_be_hidden()
        full = widget.bounding_box()['height']
        page.click('[data-ups-fold]')
        expect(widget.locator('.ups-line')).to_have_count(2)
        expect(widget.locator('.ups-health')).to_have_count(0)
        page.wait_for_timeout(700)
        self.assertLess(widget.bounding_box()['height'], full * 0.75)
        line = widget.locator('.ups-line', has_text='UPS annex').inner_text()
        for essential in ('Sur batterie', '82 %', '11 h 52'):
            self.assertIn(essential, line)
        page.reload()  # both choices are kept
        expect(widget.locator('.ups-line')).to_have_count(2)
        page.click('[data-ups-fold]')
        expect(widget.locator('.ups-health')).to_have_count(2)
        widget.locator('.ups-health').first.click()
        page.wait_for_selector('.ups-nav')
        self.assertEqual(page.problems, [])
        page.context.close()

    def equipment_page(self, **prefs):
        """A page where hypervisor-1 is seen alone on a port of sw-hq-1 and its card through a port that several devices share."""
        page = self.page('fr-FR')
        with open(os.path.join(EXAMPLES, 'endpoints.json'), encoding='utf-8') as f:
            seen = json.load(f)
        model = dict(seen['items'][0], type='server', name='', vendor='Dell', port_description='')
        seen['items'] = [
            dict(model, ip=ip, mac=f'00:16:3a:00:02:{i:02x}', port=port, port_id=port_id)
            for i, (ip, port, port_id) in enumerate(
                [('10.98.10.70', 'GE1/0/1', 63), ('10.98.10.80', 'GE1/0/24', 86), ('10.98.10.99', 'GE1/0/24', 86)]
            )
        ]
        page.route(re.compile(r'/data/endpoints\.json'), lambda route: route.fulfill(json=seen))
        with open(os.path.join(EXAMPLES, 'equipment.json'), encoding='utf-8') as f:
            machines = json.load(f)  # without the traps
        page.route(re.compile(r'/data/equipment\.json'), lambda route: route.fulfill(json=machines))
        with open(os.path.join(EXAMPLES, 'faceplate.json'), encoding='utf-8') as f:
            switch = json.load(f)
        next(p for p in switch['ports'] if p['port_id'] == 63)['devices'][0]['ip'] = '10.98.10.70'
        page.route(re.compile(r'/data/devices/2\.json'), lambda route: route.fulfill(json=switch))
        page.add_init_script(
            "if (!localStorage.getItem('librepulse.preferences.v1')) "
            f"localStorage.setItem('librepulse.preferences.v1', {json.dumps(json.dumps(prefs))})"
        )
        return page

    def test_equipment_list_page_and_port(self):
        page = self.equipment_page()
        self.visit(page, '#/')
        page.click('.toolbar-buttons a[href="#/equipment"]')
        page.click('[data-find-kind="physical"]')
        expect(page.locator('.pl-name b')).to_have_text(['hypervisor-1', 'hypervisor-2', '10.98.10.99'])
        self.assertEqual(page.locator('.rk-tabs').count(), 0)  # one menu, on the left
        broken = page.locator('.pl', has_text='hypervisor-1')
        self.assertIn('1 disque en défaut : Solid State Disk 0:1:5', broken.locator('.pl-say').inner_text())
        self.assertEqual(broken.locator('.pl-tone .is-critical').count(), 1)
        self.assertIn('VMware ESXi', broken.locator('.pl-place').inner_text())
        self.assertEqual(broken.locator('svg.rk').count(), 0)
        broken.locator('.pl-head').click()
        self.assertIn('1 disque en défaut : Solid State Disk 0:1:5', broken.inner_text())
        self.assertEqual(broken.locator('svg.rk').count(), 2)  # front and rear, drawn after the model
        self.assertEqual(broken.locator('.rk-fault').count(), 1)
        self.assertIn('4 sur 8 en ligne', broken.inner_text())
        self.assertTrue(broken.locator('.brand-plate img').get_attribute('src').startswith('data:image/svg'))
        page.click('[data-find-kind="storage"]')
        expect(page.locator('.pl-name b')).to_have_text(['archive-nas', 'backup-nas'])
        nas = page.locator('.pl', has_text='backup-nas')
        expect(nas).to_have_count(1)
        self.assertNotEqual(nas.locator('.pl-part.is-warning [data-w="92"]').evaluate('e => e.style.width'), '')
        nas.locator('.pl-head').press('Enter')
        self.assertEqual(nas.locator('svg.rk').count(), 2)  # from the catalogue: eight bays, four disks
        self.assertEqual(nas.locator('svg.rk').first.locator('g > title').count(), 4)
        self.assertNotEqual(nas.locator('.eq-gauge.level-warning [data-w="92"]').evaluate('e => e.style.width'), '')

        self.visit(page, '#/equipment/80')  # the card leads to its server
        self.assertIn('hypervisor-1', page.inner_text('.ups-head'))
        expect(page.locator('.ml-line')).to_have_count(2)
        page.locator('.ml-line').first.click()
        page.click('.panel.open .link-button')
        page.wait_for_selector('.who')
        self.assertIn('port=63', page.url)
        page.click('a[href="#/equipment/70"]', timeout=5000)
        page.wait_for_selector('.eq-alone')
        self.assertEqual(page.problems, [])
        page.context.close()

    def test_scripts_of_two_versions_reload_the_page_once(self):
        """A tab opened before an update asks for a script that no longer fits: the page loads again, once."""
        page = self.page('fr-FR')
        asked = []

        def former(route):
            asked.append(route.request.url)
            if len(asked) in broken:
                route.fulfill(content_type='text/javascript', body="import { nothing } from '../components/ui.js';")
            else:
                route.continue_()

        page.route('**/views/map.js', former)
        broken = [1]
        self.visit(page, '#/map')
        page.wait_for_selector('.map-canvas, #map, .map-wrap, svg.map')
        self.assertEqual(len(asked), 2)
        self.assertEqual(page.locator('.error-box').count(), 0)
        broken = range(1, 99)  # within the minute, a real error is shown instead of reloading for ever
        page.reload()
        page.wait_for_selector('.error-box')
        self.assertIn('nothing', page.inner_text('.error-box'))
        page.context.close()

    def test_equipment_links_and_port_sheet(self):
        page = self.equipment_page()
        with open(os.path.join(EXAMPLES, 'endpoints.json'), encoding='utf-8') as f:
            seen = json.load(f)
        model = dict(seen['items'][0], type='server', vendor='Dell', port_description='', port_devices=None)
        seen['items'] = [
            dict(model, name=name, ip=ip, mac=mac, port=port, port_id=port_id, type=kind)
            for name, ip, mac, port, port_id, kind in [
                ('hypervisor-1', '10.98.10.70', '0a:00:00:00:70:00', 'GE1/0/1', 63, 'server'),
                ('guest-1', '10.98.10.90', '00:50:56:00:90:01', 'GE1/0/1', 63, 'virtual_machine'),
                ('', '10.98.10.80', '0a:00:00:00:80:00', 'GE1/0/24', 86, 'management_card'),
                ('other-1', '10.98.10.99', '0a:00:00:00:99:00', 'GE1/0/24', 86, 'server'),
            ]
        ]
        page.route(re.compile(r'/data/endpoints\.json'), lambda route: route.fulfill(json=seen))
        self.visit(page, '#/equipment/70')
        lines = page.locator('.ml-line')
        expect(lines).to_have_count(2)  # one card seen by its MAC address, and the management card by its address
        self.assertIn('vmnic0', lines.nth(0).inner_html())
        self.assertEqual(page.locator('.ml-cable.shared').count(), 1)  # a virtual machine is not a device in between
        self.assertIn('vmnic2', page.locator('.ml-rest', has_text='Non branchés').inner_text())
        self.assertIn('vmnic1', page.locator('.ml-rest', has_text='Pas vus').inner_text())
        sheet = page.locator('.panel')
        page.locator('.rk .nic[data-nic="vmnic0"]').click()  # the port on the drawing
        page.wait_for_selector('.panel.open')
        self.assertIn('guest-1', sheet.inner_text())
        self.assertIn('Côté switch'.lower(), sheet.inner_text().lower())
        self.assertEqual(page.locator('.nic-on').count(), 2)  # the port and its cable
        page.keyboard.press('Escape')
        expect(page.locator('.panel.open')).to_have_count(0)
        lines.nth(1).press('Enter')
        page.wait_for_selector('.panel.open')
        self.assertIn('1 autre appareil est vu sur ce port', sheet.inner_text())
        page.click('.panel [data-close]')
        page.click('.ml-chip[data-nic="vmnic2"]')
        page.wait_for_selector('.panel.open')
        self.assertIn('Rien de branché', sheet.inner_text())
        page.click('.panel [data-close]')

        self.visit(page, '#/equipment?kind=physical')  # the same sheet from the list
        page.locator('.pl', has_text='hypervisor-1').locator('.pl-head').click()
        page.locator('.pl', has_text='hypervisor-1').locator('.nic[data-nic="vmnic0"]').click()
        page.click('.panel.open .ml-end.to')
        page.wait_for_selector('.who')
        self.assertIn('port=63', page.url)
        self.assertEqual(page.locator('.panel').count(), 1)  # that of the equipment left with its page
        self.assertEqual(page.problems, [])
        page.context.close()

    def test_equipment_overview_and_search(self):
        page = self.equipment_page()
        self.visit(page, '#/equipment')
        rows = page.locator('#equipment-rows .pl')
        self.assertIn('level-critical', rows.first.get_attribute('class'))  # the list is there, what is at fault first
        faulty = rows.filter(has_text='hypervisor-1')
        self.assertIn('1 disque en défaut', faulty.inner_text())  # with the reason
        self.assertIn('sur batterie', rows.filter(has_text='UPS annex').inner_text().lower())
        self.assertEqual(page.locator('.eq-menu h3').count(), 3)  # a family without any device is not shown
        expect(page.locator('.eq-menu a[href="#/"]')).to_have_count(1)  # the switches have their own page
        # a state, then a type: every number is that of the list it opens; a second click takes the state away
        watch = page.locator('[data-find-state="watch"]')
        # a type is marked even when all of it is at fault; the marks go once only the faulty ones are left
        expect(page.locator('[data-find-kind="storage"] .eq-bad')).to_have_text('2')
        expected = int(watch.locator('b').inner_text())
        watch.click()
        expect(rows).to_have_count(expected)
        expect(page.locator('.eq-bad')).to_have_count(0)
        levels = ['level-critical' in row.get_attribute('class') for row in rows.all()]
        self.assertEqual(levels, sorted(levels, reverse=True))  # the urgent ones first
        self.assertEqual(len(set(levels)), 2)
        self.assertIn('state=watch', page.url)
        self.assertEqual(watch.get_attribute('aria-pressed'), 'true')
        kind = page.locator('[data-find-kind="physical"]')
        expected = int(kind.locator('b').inner_text())
        kind.click()
        expect(rows).to_have_count(expected)
        expect(kind).to_be_focused()
        watch.press('Enter')
        self.assertNotIn('state=', page.url)
        expect(watch).to_be_focused()
        page.click('[data-find-kind=""]')
        expect(page.locator('[data-find-state=""]')).to_have_attribute('aria-pressed', 'true')
        page.fill('#equipment-search', 'SOLID backup')
        self.assertIn('Aucun équipement', page.inner_text('#equipment-rows'))
        page.fill('#equipment-search', 'BACKUP-nas')  # neither capitals nor order count
        expect(rows).to_have_count(1)
        self.assertIn('q=BACKUP-nas', page.url)
        rows.locator('.pl-head').click()  # unfolded on the spot: the page does not change
        self.assertIn('#/equipment?', page.url)
        rows.locator('.pl-bar a[href="#/equipment/73"]').click()
        page.wait_for_selector('.eq-alone')
        self.assertIn('#/equipment/73', page.url)
        page.go_back()  # the search is in the address
        expect(rows).to_have_count(1)
        page.click('[data-find-clear]')
        self.assertGreater(rows.count(), 1)
        page.select_option('[data-find="state"]', 'followed')
        everything = rows.count()
        page.locator('#equipment-kinds [data-find-kind="printer"]').click()
        expect(rows).to_have_count(1)
        self.assertGreater(everything, 1)
        with page.expect_download() as download:
            page.click('[data-find-export]')
        self.assertTrue(download.value.suggested_filename.endswith('.csv'))
        # a printer LibreNMS follows: its toners and paper
        self.visit(page, '#/equipment?kind=printer')
        self.assertIn("1 pièce d'usure à changer", page.inner_text('.pl .pl-say'))
        self.assertEqual(page.locator('.pl .inks b').all_inner_texts(), ['62 %', '7 %'])
        # two more tiles: the wear parts to replace filter the list, the pages of the month lead to their report
        parts, pages = page.locator('.eq-shortcuts [data-find-line]'), page.locator('.eq-shortcuts a.tile')
        self.assertIn("1\npièce d'usure à changer", parts.inner_text())
        self.assertIn('alert', parts.get_attribute('class').split())
        self.assertEqual(pages.get_attribute('href'), '#/copies')
        self.assertIn('60\npages ce mois-ci', pages.inner_text())
        expect(page.locator('.pl-note a[href="#/parts"]')).to_have_count(1)
        parts.press('Enter')
        self.assertIn('filter=replace', page.url)
        expect(parts).to_have_attribute('aria-pressed', 'true')
        expect(parts).to_be_focused()
        parts.click()
        self.assertNotIn('filter=', page.url)
        page.click('.pl-head')
        self.assertIn('1 toner à remplacer bientôt', page.inner_text('.pl-body'))
        self.assertIn('1 bac de toner usagé presque plein', page.inner_text('.pl-body'))
        self.assertEqual(page.locator('.pl .is-warning b').first.inner_text(), '7 %')
        self.assertNotEqual(page.locator('.pr-bar.cyan u').evaluate('e => e.style.width'), '')
        self.assertEqual(page.problems, [])
        page.context.close()

    def test_port_of_an_equipment_without_leaving_the_list(self):
        page = self.equipment_page()
        self.visit(page, '#/equipment?kind=physical')
        row = page.locator('.pl', has_text='hypervisor-1')
        button = row.locator('.pl-act [data-do="port"]')
        button.click()
        sheet = page.locator('.panel.open')
        expect(sheet).to_contain_text('GE1/0/1')
        self.assertIn('kind=physical', page.url)
        expect(row.locator('.pl-head')).to_have_attribute('aria-expanded', 'false')  # a button does not unfold the line
        page.keyboard.press('Escape')
        expect(page.locator('.panel.open')).to_have_count(0)
        expect(button).to_be_focused()
        for kind in ('physical', 'printer', 'ups', 'wifi'):  # nothing of a line slides under its buttons
            self.visit(page, f'#/equipment?kind={kind}')
            for width in (390, 700, 1000, 1100, 1280, 1400, 1920):
                page.set_viewport_size(dict(width=width, height=900))
                over = page.evaluate(
                    "[...document.querySelectorAll('.pl-head > *')].filter((e) => e.getBoundingClientRect().width"
                    ' && e.getBoundingClientRect().right > e.parentElement.getBoundingClientRect().right + 1).length'
                )
                self.assertEqual(over, 0, f'{kind} at {width} px')
        self.visit(page, '#/equipment?kind=physical')
        # a device only seen by the switches: the web page of its address, its port, and what the port says
        seen = page.locator('.pl-list.seen .pl')
        self.assertEqual(seen.locator('.pl-act [data-do="web"]').get_attribute('href'), 'http://10.98.10.99/')
        self.assertIn('GE1/0/24', seen.inner_text())
        seen.locator('.pl-head').click()
        expect(seen.locator('.pl-body')).to_contain_text('sw-hq-1')
        # the sheets leave with the page
        self.visit(page, '#/')
        expect(page.locator('body > .panel')).to_have_count(0)
        self.assertIsNone(page.evaluate('window.__xss'))
        self.assertEqual(page.problems, [])
        page.context.close()

    def test_tile_of_what_librenms_does_not_follow(self):
        page = self.page('fr-FR')
        with open(os.path.join(EXAMPLES, 'endpoints.json'), encoding='utf-8') as f:
            doc = json.load(f)
        seen = doc['items'][0]
        doc['items'] += [
            seen | dict(mac=f'00:16:3a:{i + 1:02x}:01:07', ip=f'10.98.31.{i + 10}', name=f'seen-{i}', type=kind)
            for i, kind in enumerate(['printer', 'printer', 'switch', 'storage'])
        ]
        page.route(re.compile(r'/data/endpoints\.json'), lambda route: route.fulfill(json=doc))
        tile = page.locator('[data-find-state="seen"]')
        for kind, number in (('printer', 2), ('storage', 1), ('switch', 1)):
            self.visit(page, f'#/equipment?kind={kind}')
            self.assertIn(f'{number}\npas encore dans LibreNMS', tile.inner_text())
            tile.click()
            expect(page.locator('.pl')).to_have_count(number)
            expect(page.locator('.pl-list.seen .pl')).to_have_count(number)
        self.assertEqual(page.problems, [])
        page.context.close()

    def test_boxes_of_the_makers_and_generated_one(self):
        page = self.page('fr-FR')
        self.visit(page, '#/')
        found = page.evaluate("""async () => {
          const { chassisOf } = await import('./components/rack-chassis.js');
          const { printerShape } = await import('./components/device-drawing.js');
          const parts = { supplies: [], fans: [], processors: [], disks: [] };
          const box = (brand, model, disks, kind = 'server') => {
            const b = chassisOf({ kind, brand, model, ...parts }, disks);
            return b && (b.nas ? `nas ${b.nas}` : `${b.blade ? 'blade' : b.u} ${b.form} ${b.count}`);
          };
          const unknown = chassisOf({ kind: 'server', brand: '', model: 'Example', ...parts, supplies: [1, 2] }, 14);
          return [
            [box('Dell', 'PowerEdge R760', 10), box('Dell', 'PowerEdge T440', 4), box('Dell', 'PowerVault ME5084', 84, 'storage'),
              box('HPE', 'ProLiant DL360 Gen10', 8), box('HPE', 'ProLiant DL380 Gen10', 0), box('HPE', 'ProLiant BL460c Gen9', 2),
              box('Lenovo', 'ThinkSystem SR650 V2', 20), box('Cisco', 'UCSC-C220-M5SX', 9), box('Supermicro', 'SYS-6029P-TRT', 12),
              box('Supermicro', 'SYS-1029P', 2), box('Supermicro', 'SYS-620P-TRT', 3), box('Synology', 'RS1221+', 8, 'storage'),
              box('QNAP', 'TS-1283XU-RP', 12, 'storage'), box('QNAP', 'TS-453D', 4, 'storage'),
              box('NetApp', 'FAS2750', 24, 'storage')],
            [unknown.u, unknown.count, unknown.psus, unknown.generated], box('', 'Example', 0),
            ['Canon iR-ADV C3525', 'HP LaserJet MFP M428fdw', 'Brother HL-L5100DN', 'Zebra ZT410', 'HP DesignJet T1700']
              .map((model) => printerShape({ brand: '', model })),
          ];
        }""")
        self.assertEqual(
            found[0],
            ['2 sff 16', '0 sff 8', '5 lff 84', '1 sff 8', '2 sff 8', 'blade sff 2', '2 sff 24', '1 sff 10', '2 lff 12',
             '1 sff 8', '2 lff 8', '2 lff 8', '2 lff 12', 'nas 4', '2 sff 24'],
        )  # fmt: skip
        self.assertEqual(found[1:], [[2, 14, 2, True], None, ['copier', 'mfp', 'desk', 'label', 'large']])
        page.context.close()

    def test_port_that_leads_to_a_switch_not_followed(self):
        page = self.page('fr-FR')
        with open(os.path.join(EXAMPLES, 'faceplate.json'), encoding='utf-8') as f:
            port = json.load(f)['ports'][0]
        seen = dict(mac='28:c6:8e:00:00:01', ip='10.98.1.4', name='', vendor='Netgear')
        port.update(
            neighbours=[], access_points=[], desk_switch=None, mac_count=30,
            relay=dict(reason='optical', announced=0, switches=[seen], switches_total=1),
        )  # fmt: skip
        self.visit(page, '#/')
        text = page.evaluate(
            """async (port) => {
              const { whoSection } = await import('./components/port-who.js');
              const { render } = await import('./core/html.js');
              const box = document.createElement('div');
              render(box, whoSection({ device: { device_id: 1, mac_table_read_at: null }, ports: [port] }, port, () => null));
              return box.textContent;
            }""",
            port,
        )
        for expected in (
            'Switch non suivi par LibreNMS',
            '10.98.1.4',
            'Netgear',
            'lnms device:add --v2c',
            'Derrière cet appareil',
        ):
            self.assertIn(expected, text)
        self.assertEqual(page.problems, [])
        page.context.close()

    def test_announced_switch_to_add(self):
        page = self.page('fr-FR')
        with open(os.path.join(EXAMPLES, 'faceplate.json'), encoding='utf-8') as f:
            port = json.load(f)['ports'][0]
        near = dict(name='HPE', port='GE1/0/23', protocol='LLDP', device_id=None, platform='5130 Switch')
        seen = dict(mac='00:16:44:00:01:10', ip='10.98.1.9', name='', vendor='Hewlett Packard Enterprise')
        port.update(
            neighbours=[dict(near, network=True, access_point=False)], access_points=[], desk_switch=None, mac_count=2,
            relay=dict(reason='neighbour', announced=1, switches=[seen], switches_total=1,
                       neighbour=dict(name='HPE', model='5130 Switch', factory_name=True)),
        )  # fmt: skip
        self.visit(page, '#/')
        text = page.evaluate(
            """async (port) => {
              const { whoSection } = await import('./components/port-who.js');
              const { render } = await import('./core/html.js');
              const box = document.createElement('div');
              render(box, whoSection({ device: { device_id: 1, mac_table_read_at: null }, ports: [port] }, port, () => null));
              return box.textContent;
            }""",
            port,
        )
        for expected in ('Switch à ajouter dans LibreNMS', '10.98.1.9', "nom d'usine", 'device:add --v2c'):
            self.assertIn(expected, text)
        self.assertEqual(page.problems, [])
        page.context.close()

    def test_equipment_systems_and_wifi_tabs(self):
        page = self.equipment_page()
        self.visit(page, '#/equipment?kind=system')
        card = page.locator('.pl', has_text='files-1')
        expect(card).to_have_count(1)
        card.locator('.pl-head').click()
        text = card.inner_text()
        for expected in ('files-1', 'Windows Server 2022', '21H2 · build 20348', 'VM VMware', '44 % de', '169/240'):
            self.assertIn(expected, text)
        self.assertEqual(card.locator('.os-windows').count(), 1)
        ping = page.locator('.pl.slim')  # only answers ping: one line, after the others
        self.assertIn('print-server', ping.inner_text())
        self.assertIn('pas de mesures', ping.inner_text())
        page.click('[data-rows="ping"]')
        expect(page.locator('.pl')).to_have_count(1)
        self.visit(page, '#/equipment/70')
        self.assertEqual(page.locator('svg.rk').count(), 3)  # with the inside
        self.assertEqual(page.locator('.vm-chip').count(), 3)
        self.assertIn('2 sur 3 en marche', page.inner_text('.eq-alone'))
        self.assertEqual(page.locator('.eq-ports tbody tr').count(), 8)
        # the old address of the access points opens their tab, under the controller
        self.visit(page, '#/access-points?filter=offline')
        self.assertIn('Bornes Wi-Fi', page.inner_text('.eq-menu .on'))
        expect(page.locator('[data-find-state="offline"]')).to_have_attribute('aria-pressed', 'true')
        expect(page.locator('.pl-list.points .pl')).to_have_count(1)
        page.click('[data-find-state="offline"]')
        self.assertIn('wifi-controller', page.inner_text('.pl-list.wifi'))
        expect(page.locator('.pl-list.points .pl')).to_have_count(2)
        page.locator('.pl-list.points .pl-head').nth(1).click()
        page.click('.pl-list.points a:has-text("GE1/0/40")')
        page.wait_for_url('**port=102')
        # the address of 3.1
        self.visit(page, '#/equipment?kind=wifi_controller')
        self.assertIn('Bornes Wi-Fi', page.inner_text('.eq-menu .on'))
        self.assertEqual(page.problems, [])
        page.context.close()

    def test_equipment_of_an_older_engine(self):
        page = self.equipment_page()
        with open(os.path.join(EXAMPLES, 'equipment.json'), encoding='utf-8') as f:
            doc = json.load(f)
        for m in doc['equipment']:
            for key in (
                'os',
                'memory_pools',
                'ports',
                'outages_30d',
                'dhcp',
                'guests',
                'sessions',
                'processes',
                'consumables',
            ):
                m.pop(key)
        page.unroute(re.compile(r'/data/equipment\.json'))
        page.route(re.compile(r'/data/equipment\.json'), lambda route: route.fulfill(json=doc))
        for kind, count in (('physical', '.pl'), ('system', '.pl')):
            self.visit(page, f'#/equipment?kind={kind}')
            page.locator(count).first.locator('.pl-head').click()
            expect(page.locator('.pl.open')).to_have_count(1)
        self.visit(page, '#/equipment/72')
        page.wait_for_selector('.eq-alone')
        self.assertEqual(page.problems, [])
        page.context.close()

    def test_brand_logo_chosen_by_hand(self):
        page = self.ups_page()
        self.visit(page, '#/ups')
        plate = page.locator('.pl .brand-plate', has_text='Legrand')
        named = plate.count()
        self.assertGreater(named, 0)  # LibreNMS has no logo for it: its name
        page.click('[data-action="menu"]')
        page.click('#header-menu [data-action="settings"]')
        row = page.locator('.settings-brand', has_text='Legrand')
        self.assertIn('pas de logo dans LibreNMS', row.inner_text())
        picture = (
            b'<svg xmlns="http://www.w3.org/2000/svg" width="600" height="200"><rect width="600" height="200"/></svg>'
        )
        row.locator('input').set_input_files(dict(name='logo.svg', mimeType='image/svg+xml', buffer=picture))
        expect(row).to_contain_text('image choisie ici')
        image = page.locator('.pl .brand-plate img[alt="Legrand"]')
        expect(image).to_have_count(named)
        self.assertTrue(image.first.get_attribute('src').startswith('data:image/png;base64,'))
        self.assertEqual(image.first.evaluate('e => [e.naturalWidth, e.naturalHeight]'), [243, 81])
        row.locator('button').click()
        expect(page.locator('.pl .brand-plate.words', has_text='Legrand')).to_have_count(named)
        self.assertEqual(page.problems, [])
        page.context.close()

    def test_equipment_widget_chosen_and_unfolded(self):
        page = self.equipment_page(widgets=[dict(id='w1', type='equipment', since='3.1.0', options=dict(folded=True))])
        self.visit(page, '#/')
        widget = page.locator('[data-widget="w1"]')
        expect(widget.locator('.ups-line')).to_have_count(7)  # one line each; those only pinged are not chosen at first
        self.assertIn('1 disque en défaut', widget.locator('.ups-line', has_text='hypervisor-1').inner_text())
        widget.locator('[data-ups-pick]').click()
        widget.locator('[data-ups-choice="71"]').uncheck()
        widget.locator('[data-ups-choice="76"]').check()
        expect(widget.locator('.ups-line', has_text='hypervisor-2')).to_have_count(0)
        expect(widget.locator('.ups-line', has_text='print-server')).to_have_count(1)
        page.keyboard.press('Escape')
        widget.locator('[data-ups-fold]').click()
        expect(widget.locator('.ups-health')).to_have_count(7)
        page.reload()  # both choices are kept
        expect(widget.locator('.ups-health')).to_have_count(7)
        widget.locator('.ups-health', has_text='backup-nas').click()
        page.wait_for_selector('.eq-alone')
        self.assertIn('#/equipment/73', page.url)
        self.assertEqual(page.problems, [])
        page.context.close()

    def test_firewalls_by_pair_and_model_kept(self):
        page = self.page('fr-FR')
        self.visit(page, '#/')
        page.click('a.firewall-button')
        page.wait_for_selector('.fw-card')
        # one card per firewall, the two boxes of a pair in it, one badge per switch whatever the number of cables
        self.assertEqual(page.locator('.fw-card').count(), 5)
        first = page.locator('.fw-card').first
        self.assertEqual(first.locator('.fw-member').count(), 2)
        self.assertEqual(first.locator('.fw-member svg.fw-face').count(), 2)
        self.assertEqual(first.locator('.fw-link').all_inner_texts(), ['core-1\n2 liaisons', 'sw-hq-1\n2 liaisons'])
        self.assertIn('SN-M-Series-920 · à confirmer', first.inner_text())

        # both faces of the box; the choice is kept here and for everybody (administrator)
        self.visit(page, '#/firewalls/device%3A12')
        self.assertEqual(page.locator('.fw-faces svg.fw-face').count(), 2)
        self.server.posts.clear()
        page.click('[data-act="confirm"]')
        page.wait_for_selector('.fw-ask.done')
        page.wait_for_timeout(200)
        kept = self.server.posts[0][2]['values']['firewall_models']['device:12']
        self.assertEqual((kept['model'], kept['modules']), ('snm720', ['sfp+x4']))
        self.visit(page, '#/firewalls?view=boxes')
        self.visit(page, '#/firewalls/device%3A12')
        self.assertIn('Modèle confirmé', page.inner_text('.fw-ask'))

        # another model, then « it is not this one »: no drawing is shown any more
        page.click('[data-act="change"]')
        page.select_option('[data-field="model"]', 'sn1100')
        self.assertEqual(page.locator('[data-bay]').count(), 2)
        page.click('[data-act="refuse"]')
        expect(page.locator('.fw-faces svg')).to_have_count(0)
        self.assertEqual(page.problems, [])
        page.context.close()

    def test_unknown_models_drawn_from_the_catalogue(self):
        """A model without drawing is drawn from the NetBox catalogue: after the choice of the reader and our own drawings,
        and not at all once the setting is off."""
        page = self.page('fr-FR')
        with open(os.path.join(EXAMPLES, 'firewalls.json'), encoding='utf-8') as f:
            doc = json.load(f)
        pair, lone = doc['firewalls'][1], doc['firewalls'][2]
        sockets = [dict(kind='mgmt', names=['MGMT']), dict(kind='rj45', names=[f'X{i}' for i in range(16)])]
        sockets.append(dict(kind='sfp+', names=['X16', 'X17']))
        known = dict(model='NSa 2700', units=1, supplies=2, radio=False, sockets=sockets)
        for box in pair['members']:
            box.update(brand='sonicwall', model='NSa 2700', catalogue=known)
        for i, port in enumerate(pair['members'][0]['interfaces']):
            port['name'] = f'X{i}'
        ours = lone['members'][0]  # a PA-440, that LibrePulse draws
        ours['catalogue'] = dict(known, model='PA-440')
        page.route(re.compile(r'/data/firewalls\.json'), lambda route: route.fulfill(json=doc))
        self.visit(page, '#/firewalls')
        card = page.locator('.fw-card').nth(1)
        expect(card.locator('svg.fw-face')).to_have_count(2)
        expect(card.locator('.fw-model')).to_have_count(1)  # the two boxes are the same model
        self.assertIn('NSa 2700 · catalogue NetBox', card.inner_text())
        self.assertIn('place des ports indicative', card.inner_text())
        self.assertGreater(card.locator('.socket-up').count(), 0)
        self.assertNotIn('NetBox', page.locator('.fw-card').nth(2).inner_text())

        path = '#/firewalls/' + urllib.parse.quote(pair['members'][0]['id'], safe='')
        self.visit(page, path)
        expect(page.locator('.fw-faces svg.fw-face')).to_have_count(2)
        self.server.posts.clear()
        page.click('[data-act="confirm"]')
        page.wait_for_selector('.fw-ask.done')
        page.wait_for_timeout(200)
        kept = self.server.posts[0][2]['values']['firewall_models'][pair['members'][0]['id']]
        self.assertEqual(kept['model'], 'netbox')
        page.click('[data-act="change"]')
        page.click('[data-act="refuse"]')
        expect(page.locator('.fw-faces svg')).to_have_count(0)
        # once the server has it, the page writes its own settings again: not before, or ours below would be lost
        for _ in range(50):
            if 'firewall_models' not in page.evaluate("localStorage.getItem('librepulse.preferences.v1') || ''"):
                break
            page.wait_for_timeout(100)
        page.evaluate(
            "() => { const k = 'librepulse.preferences.v1'; const p = JSON.parse(localStorage.getItem(k) || '{}');"
            "p.device_catalogue = false; p.firewall_models = {}; localStorage.setItem(k, JSON.stringify(p)); }"
        )
        page.reload()
        self.visit(page, '#/firewalls')
        expect(page.locator('.fw-card').nth(1).locator('svg.fw-face')).to_have_count(0)
        expect(page.locator('.fw-card').nth(2).locator('svg.fw-face')).to_have_count(1)
        self.assertEqual(page.problems, [])
        page.context.close()

    def test_access_point_drawn_from_the_catalogue(self):
        page = self.page('fr-FR')
        with open(os.path.join(EXAMPLES, 'equipment.json'), encoding='utf-8') as f:
            doc = json.load(f)
        router = next(m for m in doc['equipment'] if m['device_id'] == 27)
        sockets = [dict(kind='rj45', names=['eth0', 'eth1'])]
        router['catalogue'] = dict(model='AP130', units=0, supplies=0, radio=True, sockets=sockets)
        page.route(re.compile(r'/data/equipment\.json'), lambda route: route.fulfill(json=doc))
        self.visit(page, '#/equipment/27')
        page.wait_for_selector('.eq-alone svg.rk')
        self.assertIn('catalogue NetBox', page.inner_text('main'))
        self.assertEqual(page.problems, [])
        page.context.close()

    def test_catalogue_settings(self):
        page = self.page('fr-FR')
        with open(os.path.join(EXAMPLES, 'server.json'), encoding='utf-8') as f:
            doc = json.load(f)
        page.route(re.compile(r'/data/server\.json'), lambda route: route.fulfill(json=doc))
        self.visit(page, '#/')
        page.click('[data-action="menu"]')
        page.click('[data-action="settings"]')
        page.locator('.settings-dialog [data-tab="faceplates"]').click()
        box = page.locator('#set-catalogue')
        expect(box.locator('#set-catalogue-state')).to_contain_text('livré avec LibrePulse')
        self.server.posts.clear()
        box.locator('#set-catalogue-url').fill('http://example.org/x.gz')
        box.locator('#set-catalogue-update').click()
        expect(page.locator('#settings-message')).to_contain_text('https://')
        self.assertEqual(self.server.posts, [])
        doc['requests'][0].update(
            id='20261213-120000-0123abcd', action='catalogue_update', state='failed', message='http'
        )
        box.locator('#set-catalogue-url').fill('https://example.org/x.gz')
        box.locator('#set-catalogue-update').click()
        expect(page.locator('#settings-message')).to_contain_text('aucun fichier à cette adresse')
        self.assertEqual(self.server.posts[-1][2], dict(action='catalogue_update', url='https://example.org/x.gz'))
        expect(box.locator('#set-catalogue-url')).to_have_value('https://example.org/x.gz')

        doc['requests'][0].update(state='done', message='')
        doc['catalogue'].update(count=12, origin='imported')
        packed = gzip.compress(b'{}')
        for name, content in (('x.json.gz', b'plain'), ('y.json.gz', packed)):
            box.locator('#set-catalogue-file').set_input_files(
                dict(name=name, mimeType='application/gzip', buffer=content)
            )
        expect(box.locator('#set-catalogue-state')).to_contain_text('12 modèles')
        expect(box.locator('#set-catalogue-state')).to_contain_text('importé')
        sent = [b for _, _, b in self.server.posts if b['action'] == 'catalogue_import']
        self.assertEqual([base64.b64decode(b['content']) for b in sent], [packed])
        self.assertEqual(page.problems, [])
        page.context.close()

    def test_firewall_tile_counts_boxes(self):
        """The tile « Pare-feux » counts each box once and opens the page (it counted the MACs seen on desk ports)."""
        page = self.page('fr-FR')
        page.add_init_script(
            "localStorage.setItem('librepulse.preferences.v1', JSON.stringify({home_tiles: ['device_firewall']}))"
        )
        self.visit(page, '#/')
        tile = page.locator('[data-tile="device_firewall"]')
        expect(tile).to_have_text(re.compile(r'^8'), use_inner_text=True)
        tile.click()
        page.wait_for_url('**#/firewalls')
        page.context.close()

    def test_firewall_not_followed(self):
        page = self.page('fr-FR')
        self.visit(page, '#/firewalls/mac%3A00%3A16%3A3e%3A00%3A00%3A05')
        self.assertIn("n'est pas supervisé", page.inner_text('.fw-ask'))
        page.click('.fw-thumb[data-model="fg60f"]')
        # drawn, with the state of its ports unknown: nothing is invented
        page.wait_for_selector('.fw-faces svg.fw-face')
        self.assertEqual(page.locator('.fw-faces .socket-up, .fw-faces .socket-down').count(), 0)
        self.assertEqual(page.locator('.fw-faces .socket-unknown').count(), 10)
        self.assertEqual(page.problems, [])
        page.context.close()

    def test_every_firewall_model_is_drawn(self):
        page = self.page('fr-FR')
        self.visit(page, '#/firewalls')
        faults = page.evaluate(
            """async () => {
              const M = await import('./components/firewall-models.js');
              const { socketKinds } = await import('./components/chassis.js');
              const faults = [];
              const ids = new Set();
              for (const text of ['FGT_60F', 'FortiGate-60F', 'FG-60F', 'FWF_60F']) {
                if (!M.modelNamed('fortinet', text)?.name.includes('60F')) faults.push(`${text}: not recognised`);
              }
              for (const brand of ['stormshield', 'fortinet', 'paloalto', 'sophos', 'pfsense', 'opnsense']) {
                const models = M.modelsOf(brand);
                if (!models.length) faults.push(`${brand}: no model`);
                models.forEach((m) => {
                  if (ids.has(m.id)) faults.push(`${m.id}: twice`);
                  ids.add(m.id);
                  const modules = m.ifs ? [] : Array.from({ length: M.bayCount(m) }, () => 'rj45x8');
                  const sockets = socketKinds([...m.front, ...m.rear], modules).length;
                  const named = !m.ifs || m.id === 'ng2100' || m.ifs.length === sockets;   // 2100: an internal switch
                  if (!named) faults.push(`${m.id}: ${sockets} sockets, ${m.ifs.length} names`);
                  for (const side of ['front', 'rear']) {
                    const box = document.createElement('div');
                    box.innerHTML = String(M.face(m, side, { modules }));
                    document.querySelector('main').replaceChildren(box);
                    const svg = box.querySelector('svg');
                    const w = svg.viewBox.baseVal.width;
                    svg.querySelectorAll('.port, text').forEach((e) => {
                      const r = e.getBoundingClientRect();
                      const s = svg.getBoundingClientRect();
                      const edge = ['1u', '2u'].includes(m.form) ? 24 * (s.width / w) : -1;   // the ears of a rack
                      if (r.right > s.right - edge || r.left < s.left + edge) faults.push(`${m.id} ${side}: out of the box`);
                    });
                    const ports = [...svg.querySelectorAll('.port .frame')].map((e) => e.getBoundingClientRect());
                    ports.forEach((a, i) => ports.slice(i + 1).forEach((b) => {
                      const apart = a.left >= b.right - 1 || b.left >= a.right - 1 || a.top >= b.bottom - 1 || b.top >= a.bottom - 1;
                      if (!apart) faults.push(`${m.id} ${side}: ports on top of each other`);
                    }));
                  }
                });
              }
              return [...new Set(faults)];
            }"""
        )
        self.assertEqual(faults, [])
        page.context.close()

    def test_firewalls_on_the_map(self):
        page = self.page('fr-FR')
        self.visit(page, '#/map')
        # one node per firewall, a pair in a double frame, one line per switch
        self.assertEqual(page.locator('.map-node.firewall').count(), 5)
        pair = page.locator('.map-node.firewall').filter(has_text='fw-core')
        self.assertEqual(pair.locator('rect').count(), 2 + 1)  # two boxes, and the wall of the picture
        self.assertIn('8 pare-feux', page.inner_text('#map-stats'))
        pair.hover()
        panel = page.inner_text('#map-panel')
        self.assertIn('Paire de pare-feux', panel)
        self.assertIn('2 voisins', panel)
        pair.click()
        page.wait_for_url('**#/firewalls/device**')
        self.assertEqual(page.problems, [])
        page.context.close()

    def test_cameras_on_the_map(self):
        """A badge per switch: solid for the cameras plugged into it, in outline for those behind a shared port; the
        cards of one camera count once, and the total is the one of the tile."""
        with self.edited('endpoints.json') as (doc, save):
            model = doc['items'][0]
            doc['items'] = [
                dict(
                    model,
                    mac=f'00:16:3b:00:00:{i:02x}',
                    name=name,
                    type=kind,
                    switch=dict(device_id=device, name='x'),
                    port=port,
                    port_devices=behind,
                )
                for i, (name, kind, device, port, behind) in enumerate(
                    [
                        ('axis-1', 'camera', 2, 'GE1/0/1', None),
                        ('axis-2', 'camera', 2, 'GE1/0/2', None),
                        ('axis-2', 'camera', 2, 'GE1/0/2', None),
                        ('axis-3', 'camera', 2, 'GE1/0/9', 40),
                        ('axis-4', 'camera', 3, 'GE1/0/9', 40),
                        ('pc-1', 'workstation', 1, 'GE1/0/1', None),
                    ]
                )
            ]
            save()
            page = self.page('fr-FR')
            self.visit(page, '#/map')
            node = page.locator('.map-node[data-node="device:2"]')
            expect(node.locator('.map-camera:not(.behind) text')).to_have_text('2')
            expect(node.locator('.map-camera.behind text')).to_have_text('1')
            expect(page.locator('.map-node[data-node="device:1"] .map-camera')).to_have_count(0)
            expect(page.locator('#map-stats')).to_contain_text('2 caméras branchées')
            expect(page.locator('#map-stats')).to_contain_text('2 caméras derrière un port partagé')
            expect(page.locator('.map-legend .chip-camera')).to_have_count(2)
            node.locator('.map-camera.behind').hover()
            expect(page.locator('#map-panel')).to_contain_text('Par GE1/0/9 : prise exacte inconnue')
            self.assertEqual(page.problems, [])
            page.context.close()

    def test_map_layout_never_overlaps(self):
        """3.0.4: whatever the network (chains, stars, rings, loners, other devices), no switch covers another, each one
        is inside the zone of its entity, the zones are apart, and the same documents give the same map."""
        page = self.page('en-GB')
        self.visit(page, '#/map')
        result = page.evaluate("""async () => {
          const { layout, boxWidth, BOX_HEIGHT } = await import('./core/map-layout.js');
          let seed = 3;
          const random = (n) => { seed = (seed * 9301 + 49297) % 233280; return Math.floor((seed / 233280) * n); };
          const problems = [];
          for (let run = 0; run < 30; run += 1) {
            const entities = [...Array(1 + random(8)).keys()].map((i) => `entity ${i}`);
            const count = 1 + random(150);
            const nodes = [...Array(count).keys()].map((i) => ({ id: `n${i}`, name: 'x'.repeat(2 + random(30)),
              entity: entities[random(entities.length)], external: random(6) === 0 }));
            const hub = random(count);
            const links = nodes.slice(1).filter(() => random(8)).map((n) => ({ a: { node: n.id },
              b: { node: `n${random(3) ? hub : random(count)}` } }));
            const r = layout(nodes, links, entities, {});
            if (JSON.stringify(r) !== JSON.stringify(layout(nodes, links, entities, {}))) problems.push('not repeatable');
            nodes.forEach((n, i) => {
              const p = r.positions[n.id];
              const inside = r.zones.some((z) => p.x - boxWidth(n) / 2 >= z.x && p.x + boxWidth(n) / 2 <= z.x + z.w
                && p.y - BOX_HEIGHT / 2 >= z.y && p.y + BOX_HEIGHT / 2 <= z.y + z.h && (n.external || z.entity === n.entity));
              if (!inside) problems.push(`${n.id} out of its zone`);
              nodes.slice(i + 1).forEach((m) => {
                const q = r.positions[m.id];
                const apart = Math.abs(p.x - q.x) >= (boxWidth(n) + boxWidth(m)) / 2 || Math.abs(p.y - q.y) >= BOX_HEIGHT;
                if (!apart) problems.push(`${n.id} on ${m.id}`);
              });
            });
            r.zones.forEach((z, i) => r.zones.slice(i + 1).forEach((y) => {
              if (z.x < y.x + y.w && y.x < z.x + z.w && z.y < y.y + y.h && y.y < z.y + z.h) problems.push('zones overlap');
            }));
          }
          const kept = layout([{ id: 'a', name: 'a', entity: 'e' }], [], ['e'], { a: [12, 34] }).positions.a;
          return { problems, kept };
        }""")
        self.assertEqual(result, dict(problems=[], kept=dict(x=12, y=34)))
        page.context.close()

    def test_map_search_stays_after_a_redraw(self):
        """The devices found by the search stay lit when the map is drawn again (device moved, box ticked)."""
        page = self.page('en-GB')
        self.visit(page, '#/map')
        page.locator('#map-search').fill('sw-hq-1')
        expect(page.locator('.map-node.found')).to_have_count(1)
        self.assertGreater(page.locator('.map-node.pale').count(), 0)
        page.locator('#map-external').click()
        expect(page.locator('.map-node.found')).to_have_count(1)
        page.context.close()

    def test_map_neighbours_and_proofs(self):
        """Pointing at a switch keeps its neighbours sharp and lists them; a deduced link says what proves it, and a
        link nothing confirms is counted, not drawn."""
        page = self.page('en-GB')
        self.visit(page, '#/map')
        page.locator('.map-node[data-node="device:3"]').hover()
        panel = page.locator('#map-panel')
        expect(panel).to_be_visible()
        expect(panel.locator('li')).to_have_count(1)
        expect(page.locator('.map-node.near')).to_have_count(2)
        expect(page.locator('.map.focused')).to_have_count(1)
        self.assertEqual(page.locator('.map-link.deduced').count(), 1)
        expect(page.locator('#map-stats')).to_contain_text('1 deduced')
        expect(page.locator('#map-stats')).to_contain_text('1 link to check, not drawn')
        page.locator('.map-link.deduced').dispatch_event('pointermove', dict(clientX=400, clientY=400, bubbles=True))
        expect(panel).to_be_hidden()
        expect(page.locator('#map-bubble')).to_contain_text('Deduced, confirmed by: spanning tree, MAC tables, ARP')
        page.context.close()

    def test_aggregates_on_the_switch_page(self):
        """Pink outline of the ports of an aggregate, dashed when inactive, lit together under the mouse; their state in
        the sheet and in the list; what LibreNMS does not say is « probable »."""
        with open(os.path.join(EXAMPLES, 'faceplate.json'), encoding='utf-8') as f:
            doc = json.load(f)
        first = next(p for p in doc['ports'] if p['port_id'] == 86)
        first['stp_state'] = 'blocking'
        for pid, state in ((87, 'up'), (88, 'down')):
            port = dict(first, port_id=pid, name=f'GigabitEthernet1/0/{pid - 62}', short_name=f'GE1/0/{pid - 62}')
            doc['ports'].append(dict(port, number=pid - 62, oper_status=state, neighbours=[]))
        whole = doc['aggregates'][0]
        whole.update(ports=[86, 87], inactive_ports=[88], speed_bps=2_000_000_000)
        page = self.page('en-GB')
        page.route(re.compile(r'/data/devices/2\.json'), lambda route: route.fulfill(json=doc))
        self.visit(page, '#/switch/2')
        rings = page.locator('#faceplates .lag-ring')
        expect(rings).to_have_count(3)
        dashes = rings.evaluate_all('(all) => all.map((r) => r.getAttribute("stroke-dasharray"))')
        self.assertEqual(sorted(dashes), ['4 3', 'none', 'none'])
        expect(
            page.locator('#legend, .legend').filter(has_text='aggregate (ports bundled together)').first
        ).to_be_visible()
        page.locator('#faceplates [data-key="86"]').hover()
        expect(page.locator('#faceplates .mate')).to_have_count(3)
        page.mouse.move(2, 2)
        expect(page.locator('#faceplates .mate')).to_have_count(0)
        row = page.locator('.lag-card tr')
        expect(row).to_have_count(1)
        expect(row).to_contain_text('GE1/0/24, GE1/0/25 + GE1/0/26 (probable)')
        expect(row).to_contain_text('2 active cables, 1 inactive')
        page.click('#legend [data-mark="lag"]')
        expect(page.locator('#faceplates.highlight-lag')).to_have_count(1)
        expect(page.locator('#port-rows tr:visible')).to_have_count(3)
        row.locator('[data-open-port="86"]').click()
        facts = page.locator('.panel .panel-facts')
        expect(facts).to_contain_text('Bridge-Aggregation1 · 2 Gbit/s')
        expect(facts).to_contain_text('2 active cables, with GE1/0/25 · inactive: GE1/0/26 (probable)')
        expect(facts).to_contain_text('forwarding (state of the aggregate)')
        page.locator('.panel [data-open-port="88"]').click()
        expect(page.locator('.panel h2')).to_have_text('GE1/0/26')
        # a link to the aggregate itself (VLANs, devices seen behind it) opens its first member
        self.visit(page, f"#/switch/2?port={whole['port_id']}")
        expect(page.locator('.panel h2')).to_have_text('GE1/0/24')
        page.context.close()

    def test_a_stack_cable_is_not_a_link_to_another_switch(self):
        with open(os.path.join(EXAMPLES, 'faceplate.json'), encoding='utf-8') as f:
            doc = json.load(f)
        me = doc['device']
        first = next(p for p in doc['ports'] if p['port_id'] == 86)
        near = next(n for p in doc['ports'] for n in p['neighbours'] if n['network'])
        for pid, member, number, end in ((901, 1, 51, '2/0/52'), (902, 2, 52, '1/0/51'), (903, 2, 40, '2/0/52')):
            name = f'Ten-GigabitEthernet{member}/0/{number}'
            own = dict(near, name=me['name'], device_id=me['device_id'], port=f'Ten-GigabitEthernet{end}', network=True)
            port = dict(
                first, port_id=pid, name=name, short_name=f'XGE{member}/0/{number}', number=number, member=member
            )
            doc['ports'].append(dict(port, aggregate=None, neighbours=[own]))
        doc['members'] = [dict(member=1, copper_ports=24), dict(member=2, copper_ports=24)]
        others = sum(1 for p in doc['ports'] if any(n['network'] for n in p['neighbours'])) - 3
        page = self.page('en-GB')
        page.route(re.compile(r'/data/devices/2\.json'), lambda route: route.fulfill(json=doc))
        self.visit(page, '#/switch/2')
        label = page.locator('#faceplates .label')
        expect(label.and_(page.locator('[data-label="901"]'))).to_have_text('stack: member 2')
        expect(label.and_(page.locator('[data-label="902"]'))).to_have_text('stack: member 1')
        expect(label.and_(page.locator('[data-label="903"]'))).to_have_text('cabled to the same switch: XGE2/0/52')
        expect(page.locator('#faceplates .badge-stack')).to_have_count(2)
        links = page.locator('.tile', has_text=re.compile('network links?'))
        if others:
            expect(links).to_contain_text(str(others))
        page.locator('#faceplates [data-key="901"]').click()
        expect(page.locator('.panel .who')).to_contain_text('stack: member 2')
        page.context.close()

    def test_an_aggregate_is_one_line_on_the_map(self):
        with open(os.path.join(EXAMPLES, 'links.json'), encoding='utf-8') as f:
            doc = json.load(f)
        cable = doc['links'][0]
        whole = dict(port_id=700, name='Bridge-Aggregation1', ports=2, ports_up=2)
        cable['b']['aggregate'] = whole
        # the second cable read from its other end
        second = json.loads(json.dumps(dict(cable, a=cable['b'], b=cable['a'])))
        second['a']['port'], second['b']['port'] = 'GE1/0/25', 'GE1/0/22'
        doc['links'].append(second)
        page = self.page('en-GB')
        page.route(re.compile(r'/data/links\.json'), lambda route: route.fulfill(json=doc))
        self.visit(page, '#/map')
        expect(page.locator('.map-lag')).to_have_text(['×2'])
        expect(page.locator('#map-stats')).to_contain_text('8 links')  # firewalls included; 9 cables
        expect(page.locator('#map-stats')).to_contain_text('1 aggregate')
        page.locator('.map-lag').dispatch_event('pointermove', dict(clientX=400, clientY=400, bubbles=True))
        bubble = page.locator('#map-bubble')
        expect(bubble).to_contain_text('GE1/0/23 ↔ GE1/0/24 · 1 Gb/s')
        expect(bubble).to_contain_text('GE1/0/22 ↔ GE1/0/25 · 1 Gb/s')
        expect(bubble).to_contain_text('2 Gb/s')
        second['oper_status'] = 'down'
        page.reload()
        expect(page.locator('.map-lag.short')).to_have_text(['1/2'])
        page.context.close()

    def test_language_and_theme_switch(self):
        page = self.page('en-GB')
        self.visit(page, '#/')
        # 3.0.3: theme and language in the menu ⚙; the state of LibrePulse only at the bottom, with its colour
        self.assertEqual(page.locator('header a[href="#/status"]').count(), 0)
        expect(page.locator('footer .status-link')).to_have_attribute('data-state', re.compile('ok|warning|critical'))
        expect(page.locator('footer .made')).to_have_text('Made with ❤\ufe0e and Claude')
        page.click('header [data-action="menu"]')
        page.click('[data-lang-choice="fr"]')
        page.wait_for_selector('html[lang="fr"]', state='attached')
        page.wait_for_selector('main#view > :not(.loading)')
        expect(page.locator('footer .made')).to_have_text('Fait avec ❤\ufe0e et Claude')
        self.assertIn('Tableau de bord', page.inner_text('main'))
        before = page.evaluate('document.documentElement.dataset.theme')
        page.click('header [data-action="menu"]')
        page.click('[data-theme-choice="%s"]' % ('light' if before == 'dark' else 'dark'))
        self.assertNotEqual(page.evaluate('document.documentElement.dataset.theme'), before)
        # compact state: one pill, the full state on hover
        page.hover('#header-state')
        expect(page.locator('#header-status')).to_be_visible()
        page.context.close()

    def quiet_page(self):
        """Page of a network without a loop: during an alert there is no decoration."""
        with open(os.path.join(EXAMPLES, 'loops.json'), encoding='utf-8') as f:
            doc = dict(json.load(f), loops=[])
        page = self.page('fr-FR')
        page.route(re.compile(r'/data/loops\.json'), lambda route: route.fulfill(json=doc))
        return page

    def test_decoration_of_the_pages(self):
        page = self.quiet_page()
        self.visit(page, '#/')
        layers = page.locator('.decor')
        expect(layers).to_have_count(0)  # none unless it is chosen
        page.click('header [data-action="menu"]')
        expect(page.locator('[data-decor-choice="none"]')).to_have_attribute('aria-pressed', 'true')
        ids = page.evaluate("import('./components/decor-catalogue.js').then((m) => Object.keys(m.DECORS))")
        self.assertEqual(ids, ['winter', 'spring', 'summer', 'autumn'])
        for decor in ids:
            with self.subTest(decor=decor):
                choice = page.locator(f'[data-decor-choice="{decor}"]')
                choice.click()
                expect(choice).to_have_attribute('aria-pressed', 'true')
                self.assertEqual(page.locator('.decor-choice[aria-pressed="true"]').count(), 1)
                self.assertRegex(choice.get_attribute('title'), r'^[A-ZÉ][a-zé]+$')  # its name, translated
                expect(layers).to_have_count(4)  # background, edges of the cards, garland, logo
                page.wait_for_selector('.decor-edges > g > *', state='attached')
                page.wait_for_selector('.decor-garland > *', state='attached')
                self.assertNotRegex(page.inner_html('.decor-edges'), 'NaN|undefined')
        row = page.locator('.decor-row')
        self.assertLessEqual(row.evaluate('r => r.scrollWidth - r.clientWidth'), 0)

        # it follows the cards of any page, takes no click, and does not make the page longer
        placed = """() => {
          const tops = [...document.querySelectorAll('.decor-edges > g')].map((g) => g.transform.baseVal[0].matrix.f - scrollY);
          const cards = [...document.querySelectorAll('.tile, .entity, .widget, .card, .detail-card')]
            .map((c) => c.getBoundingClientRect().top);
          return tops.length > 0 && tops.every((y) => cards.some((c) => Math.abs(c - y) < 1.5));
        }"""
        for view in ('#/', '#/switch/2', '#/status'):
            self.visit(page, view)
            page.wait_for_function(placed)
        self.assertEqual(
            page.evaluate("[...document.querySelectorAll('.decor')].map((d) => getComputedStyle(d).pointerEvents)"),
            ['none'] * 4,
        )
        height = 'document.documentElement.scrollHeight'
        before = page.evaluate(height)
        page.evaluate("document.querySelectorAll('.decor').forEach((d) => d.remove())")
        self.assertEqual(page.evaluate(height), before)

        # kept by this browser only; hidden by a loop alert and by the TV mode
        page.reload()
        page.wait_for_selector('.decor-edges > g > *', state='attached')
        shared = page.evaluate("import('./core/prefs.js').then((m) => 'decor' in m.sharedValues())")
        self.assertFalse(shared)
        page.evaluate("document.body.classList.add('has-loop')")
        self.assertEqual(page.locator('.decor:visible').count(), 0)
        page.evaluate("document.body.classList.remove('has-loop')")
        page.locator('.decor-garland').wait_for()
        self.visit(page, '#/tv')
        self.assertEqual(page.locator('.decor:visible').count(), 0)

        # a decoration that no longer exists: none, without an error
        self.visit(page, '#/')
        page.evaluate("""localStorage.setItem('librepulse.preferences.v1', '{"decor": "gone"}')""")
        page.reload()
        page.wait_for_selector('main#view > :not(.loading)')
        expect(layers).to_have_count(0)
        expect(page.locator('[data-decor-choice="none"]')).to_have_attribute('aria-pressed', 'true')
        self.assertEqual(page.problems, [])
        page.context.close()

    def test_decoration_without_movement(self):
        page = self.quiet_page()
        page.emulate_media(reduced_motion='reduce')
        self.visit(page, '#/')
        page.click('header [data-action="menu"]')
        page.click('[data-decor-choice="autumn"]')
        page.wait_for_selector('.decor-garland.still > *', state='attached')
        page.wait_for_selector('.decor-edges > g > *', state='attached')
        self.assertEqual(page.evaluate("document.querySelector('.decor-hung').getAnimations().length"), 0)
        empty = """() => { const c = document.querySelector('.decor-sky');
          return !c.getContext('2d').getImageData(0, 0, c.width, c.height).data.some(Boolean); }"""
        self.assertTrue(page.evaluate(empty), 'leaves fall')
        self.assertEqual(page.problems, [])
        page.context.close()


if __name__ == '__main__':
    unittest.main()
