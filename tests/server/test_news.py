"""test_news.py - security alerts and technology news: reading of the sources (fictitious answers in their real format),
brands of the network, sorting done on the server, and the proof that nothing about the network is asked outside.

    python3 -m unittest tests/server/test_news.py

micasama - GPL-3.0-or-later
"""

import contextlib
import gzip
import io
import json
import os
import sys
import tempfile
import time
import types
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.dont_write_bytecode = True
sys.path.insert(0, ROOT)

from librepulse.analysis import brands as B  # noqa: E402
from librepulse.server import news  # noqa: E402
from librepulse.sources import feeds  # noqa: E402

NOW = 1_796_126_400  # 2026-12-01 12:00 UTC
DAY = 86400


def iso(at):
    return time.strftime('%Y-%m-%dT%H:%M:%S.000', time.gmtime(at))


def notice(ref, title, vendor, product='', days=1, cves=(), closed=None, content=''):
    return dict(
        reference=ref,
        title=title,
        closed_at=closed,
        content=content,
        summary='',
        revisions=[dict(description='Version initiale', revision_date=iso(NOW - days * DAY))],
        risks=[dict(description='Déni de service'), dict(description='Exécution de code arbitraire à distance')],
        cves=[dict(name=c, url='') for c in cves],
        affected_systems=[
            dict(
                description=f'{product or vendor} versions antérieures à 2',
                product=dict(name=product, vendor=dict(name=vendor)),
            )
        ],
    )


PAGES = {
    p['reference']: p
    for p in (
        notice('CERTFR-2026-ALE-901', 'Vulnérabilité dans Cisco ASA', 'Cisco', 'ASA', 3, ['CVE-2026-900001']),
        notice('CERTFR-2026-ALE-902', 'Vulnérabilité dans Exemple', 'Exemple', '', 9, closed=iso(NOW - DAY)),
        notice(
            'CERTFR-2026-AVI-9001',
            '[MàJ] Multiples vulnérabilités dans les produits Axis',
            'Axis',
            'AXIS OS',
            cves=[f'CVE-2026-90003{i}' for i in range(9)],
        ),
        notice('CERTFR-2026-AVI-9002', 'Multiples vulnérabilités dans Inconnu', 'Inconnu', 'Rien'),
        notice('CERTFR-2026-AVI-9003', 'Vulnérabilité dans Microsoft Exchange', 'Microsoft', 'Exchange Server'),
    )
}
KEV = dict(
    vulnerabilities=[
        dict(cveID=c, vendorProject=v, product=p, vulnerabilityName=n, dateAdded=iso(NOW - d * DAY)[:10])
        for c, v, p, n, d in (
            ('CVE-2026-900001', 'Cisco', 'ASA', 'Cisco ASA Flaw', 2),
            ('CVE-2026-900010', 'Axis', 'Camera', 'Axis Camera Flaw', 2),
            ('CVE-2026-900011', 'Axis', 'Camera', 'Axis Camera Other Flaw', 2),
            ('CVE-2020-900012', 'Axis', 'Old', 'Axis Old Flaw', 900),
        )
    ]
)
NVD = dict(
    vulnerabilities=[
        dict(
            cve=dict(
                id='CVE-2026-900020',
                published=iso(NOW - DAY),
                vulnStatus='Analyzed',
                descriptions=[dict(lang='en', value='A <b>flaw</b> in it.')],
                metrics=dict(cvssMetricV31=[dict(cvssData=dict(baseScore=9.8))]),
                affected=[dict(affectedData=[dict(vendor='Autre', product='Produit')])],
            )
        ),
        dict(cve=dict(id='CVE-2026-900021', vulnStatus='Rejected')),
    ]
)
RSS = """<?xml version="1.0"?><rss version="2.0"><channel><title>Exemple</title>
<item><title>Une &lt;b&gt;nouvelle&lt;/b&gt; puce</title><link>https://news.example.org/1</link>
<pubDate>Tue, 01 Dec 2026 08:00:00 +0100</pubDate></item>
<item><title>Piège</title><link>javascript:alert(1)</link><pubDate>Tue, 01 Dec 2026 08:00:00 +0100</pubDate></item>
</channel></rss>""".encode()


class FakeReader:
    """Answers like the sources; keeps the addresses asked. down: sources that do not answer."""

    asked: list = []
    down: tuple = ()

    def __init__(self, proxy=''):
        self.proxy = proxy

    def get(self, url, etag='', limit=0):
        FakeReader.asked.append(url)
        if any(url.startswith(d) for d in FakeReader.down):
            raise feeds.FeedError('unreachable', 'test')
        return RSS, 'x'

    def json(self, url, etag=''):
        self.get(url)
        if url == feeds.RELEASE:
            return dict(tag_name='3.9.0', html_url=feeds.RELEASE_PAGES + 'librepulse/releases/tag/3.9.0'), 'r'
        if url == feeds.KEV:
            return KEV, 'k'
        if url.startswith(feeds.NVD):
            return NVD, ''
        for kind, folder in (('-ALE-', 'alerte'), ('-AVI-', 'avis')):
            if url == f'{feeds.CERTFR}/{folder}/json/':
                rows = [p for r, p in PAGES.items() if kind in r]
                return [
                    dict(reference=p['reference'], last_revision_date=p['revisions'][0]['revision_date']) for p in rows
                ], ''
        return PAGES[url.split('/')[-3]], ''


NETWORK = {
    'endpoints.json': dict(
        items=[dict(vendor='Axis Communications AB', type='camera')] * 6
        + [dict(vendor='Cisco Systems, Inc', type='phone')]
    ),
    'switches.json': dict(switches=[dict(brand='Cisco', version='15.2(7)E8')]),
    'firewalls.json': dict(firewalls=[dict(members=[dict(brand='paloalto', version='11.1')])]),
}


class News(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.data, state = os.path.join(tmp.name, 'data'), os.path.join(tmp.name, 'state')
        os.makedirs(self.data)
        self.conf = types.SimpleNamespace(paths=dict(DATA_DIR=self.data, STATE_DIR=state), news=True, news_proxy='')
        self.now = NOW
        FakeReader.asked, FakeReader.down = [], ()

    def put(self, name, doc):
        with open(os.path.join(self.data, name), 'w', encoding='utf-8') as f:
            json.dump(doc, f)

    def run_news(self, after=0):
        self.now += after
        FakeReader.asked = []
        ctx = news.Context(conf=self.conf, now=lambda: self.now, reader=FakeReader, pause=lambda s: None)
        with contextlib.redirect_stdout(io.StringIO()) as out:
            self.assertEqual(news.run(ctx), 0)
        self.out = out.getvalue()
        with open(os.path.join(self.data, 'news.json'), encoding='utf-8') as f:
            return json.load(f)

    def test_brands_first_and_the_contract(self):
        for name, doc in NETWORK.items():
            self.put(name, doc)
        self.put(
            'news-settings.json', dict(sources=list(news.SOURCES), feeds=[], products=['exchange server'], proxy='')
        )
        doc = self.run_news()
        by_id = {a['id']: a for a in doc['alerts']}
        self.assertEqual(by_id['CERTFR-2026-ALE-901']['brand'], 'cisco')
        self.assertTrue(by_id['CERTFR-2026-ALE-901']['ongoing'])
        self.assertTrue(by_id['CERTFR-2026-ALE-901']['exploited'], 'in the catalogue of CISA')
        self.assertEqual(by_id['CERTFR-2026-ALE-901']['title'], 'Cisco ASA : exécution de code à distance')
        self.assertNotIn('CERTFR-2026-ALE-902', by_id, 'closed alert')
        self.assertEqual(by_id['CERTFR-2026-AVI-9001']['brand'], 'axis')
        self.assertNotIn('CERTFR-2026-AVI-9002', by_id, 'notice about something that is not here')
        self.assertEqual(by_id['CERTFR-2026-AVI-9003']['product'], 'exchange server')
        self.assertEqual((by_id['CVE-2026-900010']['title'], by_id['CVE-2026-900010']['cve_count']), ('Axis Camera', 2))
        self.assertNotIn('CVE-2026-900001', by_id, 'already told by CERT-FR')
        self.assertNotIn('CVE-2020-900012', by_id)
        self.assertEqual(len(by_id['CERTFR-2026-AVI-9001']['cves']), 9, 'all of them: the page searches in them')
        self.assertEqual(by_id['CVE-2026-900020']['title'], 'Autre Produit: A flaw in it.')
        self.assertEqual(by_id['CVE-2026-900020']['cvss'], 9.8)
        self.assertNotIn('CVE-2026-900021', by_id, 'rejected')
        self.assertEqual([t['title'] for t in doc['tech']], ['Une nouvelle puce'])
        self.assertEqual({b['name']: b['devices'] for b in doc['brands']}, {'Axis': 6, 'Cisco': 2})
        self.validate(doc)

    def validate(self, doc):
        try:
            from jsonschema import Draft202012Validator
            from referencing import Registry, Resource
        except ImportError:
            return
        folder = os.path.join(ROOT, 'contract', 'schemas')
        schemas = {}
        for n in ('common', 'news'):
            with open(os.path.join(folder, f'{n}.schema.json'), encoding='utf-8') as f:
                schemas[n] = json.load(f)
        registry = Registry().with_resources((s['$id'], Resource.from_contents(s)) for s in schemas.values())
        errors = [e.message for e in Draft202012Validator(schemas['news'], registry=registry).iter_errors(doc)]
        self.assertEqual(errors, [])

    def test_nothing_of_the_network_is_asked_outside(self):
        self.run_news()
        without = FakeReader.asked
        os.remove(os.path.join(self.conf.paths['STATE_DIR'], 'news-state.json'))
        os.remove(os.path.join(self.conf.paths['STATE_DIR'], 'news-cache.json'))
        for name, doc in NETWORK.items():
            self.put(name, doc)
        self.put(
            'news-settings.json', dict(sources=list(news.SOURCES), feeds=[], products=['Exchange Server'], proxy='')
        )
        self.run_news()
        self.assertEqual(FakeReader.asked, without, 'same addresses whatever the network and the products followed')
        self.assertEqual(len(without), 2 + len(PAGES) + 3 + 1)

    def test_every_hour_and_only_the_pages_that_changed(self):
        self.run_news()
        self.run_news(after=60)
        self.assertEqual(FakeReader.asked, [])
        self.run_news(after=3600)
        self.assertEqual(len([u for u in FakeReader.asked if u.startswith(feeds.CERTFR)]), 2, 'the two lists only')
        self.assertFalse(any(u.startswith(feeds.NVD) for u in FakeReader.asked), 'every two hours')

    def test_no_internet_keeps_the_last_list(self):
        first = self.run_news()
        FakeReader.down = ('https://',)
        doc = self.run_news(after=7200)
        self.assertEqual([a['id'] for a in doc['alerts']], [a['id'] for a in first['alerts']])
        self.assertEqual({s['error'] for s in doc['sources']}, {'unreachable'})
        self.assertEqual({s['read_at'] for s in doc['sources']}, {NOW})
        self.assertIn('unreachable', self.out)
        FakeReader.down = ()
        self.run_news(after=60)
        self.assertEqual(FakeReader.asked, [], 'not asked again every minute')
        doc = self.run_news(after=900)
        self.assertEqual({s['error'] for s in doc['sources']}, {''})

    def test_last_version_of_librepulse(self):
        FakeReader.down = (feeds.RELEASE,)
        self.assertIsNone(self.run_news()['release'])
        FakeReader.down = ()
        self.run_news(after=3600)
        self.assertNotIn(feeds.RELEASE, FakeReader.asked, 'no insistence')
        doc = self.run_news(after=18000)
        self.assertEqual(doc['release']['version'], '3.9.0')
        self.assertNotIn(news.RELEASE, [s['id'] for s in doc['sources']])
        self.validate(doc)
        FakeReader.down = (feeds.RELEASE,)
        self.assertEqual(self.run_news(after=21600)['release'], doc['release'], 'the last one read is kept')

    def test_turned_off(self):
        self.conf.news = False
        doc = self.run_news()
        self.assertEqual((doc['enabled'], doc['alerts'], doc['release'], FakeReader.asked), (False, [], None, []))

    def test_settings_are_checked_again(self):
        path = os.path.join(self.data, 'news-settings.json')
        self.put(
            'news-settings.json',
            dict(
                sources=['cisa', 'x', 3],
                feeds=['http://a.example', 'https://b.example/f'],
                products=['x', 'ok it'],
                proxy='y',
            ),
        )
        c = news.choices(path)
        self.assertEqual(
            (c.sources, c.feeds, c.products, c.proxy), (('cisa',), ('https://b.example/f',), ('ok it',), '')
        )


class Brands(unittest.TestCase):
    def test_names(self):
        for name, shown in (
            ('Axis Communications AB', 'Axis'),
            ('Hewlett Packard Enterprise', 'HPE'),
            ('ArubaHPE', 'ArubaHPE'),
            ('Aruba, a Hewlett Packard Enterprise Company', 'HPE'),
            ('Cisco Systems, Inc', 'Cisco'),
            ('Exemple Technologies Co., Ltd.', 'Exemple'),
            ('', ''),
        ):
            with self.subTest(name=name):
                self.assertEqual(B.brand(name)[1], shown)

    def test_firewall_keys_get_their_name(self):
        found = B.seen(NETWORK['endpoints.json'], NETWORK['switches.json'], NETWORK['firewalls.json'])
        names = {b['key']: b['name'] for b in found}
        self.assertEqual(names['palo alto networks'], 'Palo Alto Networks')

    def test_vendors_named_win_over_the_title(self):
        here = {'apple': dict(key='apple', name='Apple')}
        self.assertIsNone(B.match_brand(here, ['Exemple'], 'Apple et Exemple'))
        self.assertEqual(B.match_brand(here, [], 'Apple iOS : faille')['key'], 'apple')
        self.assertIsNone(B.match_brand(here, [], 'Applet Java : faille'))
        self.assertEqual(B.match_product(['Exchange'], 'Microsoft Exchange Server'), 'Exchange')
        self.assertEqual(B.match_product(['Exchange'], 'Exchanger 3'), '')


class Feeds(unittest.TestCase):
    def test_only_public_https_addresses(self):
        for url in (
            'http://news.example.org/rss',
            'https://127.0.0.1/',
            'https://10.98.0.1/rss',
            'https://[::1]/',
            'https://localhost/',
            'https://intranet/rss',
            'https://user:pw' + '@news.example.org/',
            'file:///etc/passwd',
        ):
            with self.subTest(url=url), self.assertRaises(feeds.FeedError) as err:
                feeds.check_address(url, resolve=False)
            self.assertEqual(err.exception.code, 'address')
        feeds.check_address('https://news.example.org/rss', resolve=False)

    def test_answers_that_are_not_feeds(self):
        entity = b'<!DOCTYPE r [<!ENTITY a "aaaa">]><rss><channel><title>&a;</title></channel></rss>'
        for raw in (b'', b'<html></html>', b'{"a": 1}', entity):
            with self.subTest(raw=raw), self.assertRaises(feeds.FeedError):
                feeds.feed_items(raw, NOW, 0)
        for doc in (None, [], {}, {'vulnerabilities': 3}):
            with self.subTest(doc=doc), self.assertRaises(feeds.FeedError):
                feeds.kev_items(doc, 0)
            with self.subTest(doc=doc), self.assertRaises(feeds.FeedError):
                feeds.nvd_items(doc)

    def test_release(self):
        url = feeds.RELEASE_PAGES + 'librepulse/releases/tag/v3.2.0'
        self.assertEqual(feeds.release_item(dict(tag_name='v3.2.0', html_url=url)), dict(version='3.2.0', url=url))
        for doc in (
            None,
            {},
            dict(tag_name='3.2.0'),
            dict(tag_name='3.2.0-rc1', html_url=url),
            dict(tag_name='3.2.0', html_url='https://elsewhere.example/x'),
        ):
            with self.subTest(doc=doc), self.assertRaises(feeds.FeedError):
                feeds.release_item(doc)

    def test_compressed_answer_is_limited(self):
        with self.assertRaises(feeds.FeedError) as err:
            feeds._gunzip(gzip.compress(b'0' * 100_000), 1000)
        self.assertEqual(err.exception.code, 'too_large')

    def test_atom(self):
        raw = (
            b'<feed xmlns="http://www.w3.org/2005/Atom"><title>A</title><entry><title>T</title>'
            b'<link rel="alternate" href="https://a.example/1"/><updated>2026-12-01T08:00:00Z</updated></entry></feed>'
        )
        name, items = feeds.feed_items(raw, NOW, 0)
        self.assertEqual(
            (name, items), ('A', [dict(title='T', url='https://a.example/1', published_at=NOW - 4 * 3600)])
        )


if __name__ == '__main__':
    unittest.main()
