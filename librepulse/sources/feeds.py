"""feeds.py - reads the public sources of security alerts and technology news: CERT-FR (ANSSI), the catalogue of
exploited flaws of CISA, the critical CVE of the NVD, RSS or Atom feeds; and the last published version of LibrePulse.

Nothing about the network ever leaves the server: every address asked is the same for everybody (whole lists, or a
severity and dates), and the sorting by brand is done here afterwards. The answers are untrusted text: size limited,
JSON and XML checked, markup removed, https links only.

micasama - GPL-3.0-or-later
"""

from __future__ import annotations

import calendar
import email.utils
import html
import http.client
import ipaddress
import json
import re
import socket
import time
import urllib.error
import urllib.request
import xml.etree.ElementTree as ET
import zlib
from typing import Any
from urllib.parse import urlencode, urljoin, urlsplit

from .. import VERSION

CERTFR = 'https://cert.cyber.gouv.fr'
KEV = 'https://raw.githubusercontent.com/cisagov/kev-data/main/known_exploited_vulnerabilities.json'
KEV_PAGE = 'https://www.cisa.gov/known-exploited-vulnerabilities-catalog?field_cve='
NVD = 'https://services.nvd.nist.gov/rest/json/cves/2.0'
NVD_PAGE = 'https://nvd.nist.gov/vuln/detail/'
LMI = 'https://www.lemondeinformatique.fr/rss.xml'
RELEASE = 'https://api.github.com/repos/micasama/librepulse/releases/latest'  # without drafts and pre-releases
RELEASE_PAGES = 'https://github.com/micasama/'

TIMEOUT = 20
MAX_BYTES = 24 * 1024 * 1024
MAX_FEED_BYTES = 4 * 1024 * 1024
MAX_FEED_ITEMS = 30
MAX_REDIRECTS = 3
DAY = 86400
CVE = re.compile(r'CVE-\d{4}-\d{4,8}')
REFERENCE = re.compile(r'(?:CERTFR|CERTA)-\d{4}-(?:ALE|AVI)-\d{3,5}')
EXPLOITED_ROW = re.compile(r'^\|\s*Exploitation\s*\|', re.M | re.I)


class FeedError(Exception):
    """code: unreachable | refused | http | too_large | format | address (translated by the page)."""

    def __init__(self, code: str, detail: str = ''):
        super().__init__(f'{code}: {detail}' if detail else code)
        self.code = code


# ------------------------------------------------------------------------------------------------ reading
def check_address(url: str, resolve: bool = True) -> None:
    """Only https addresses of the public Internet: a feed typed in the page never makes the server read itself, or a
    machine of the local network. `resolve` is off behind a proxy, which alone knows the names."""
    parts = urlsplit(url)
    host = parts.hostname or ''
    if parts.scheme != 'https' or not host or parts.username is not None:
        raise FeedError('address', 'https:// only')
    try:
        addresses = [ipaddress.ip_address(host)]
    except ValueError:
        if '.' not in host:
            raise FeedError('address', host) from None
        if not resolve:
            return
        try:
            found = socket.getaddrinfo(host, parts.port or 443, type=socket.SOCK_STREAM)
        except OSError as err:
            raise FeedError('unreachable', f'{host}: {err.strerror or err}') from None
        addresses = [ipaddress.ip_address(str(a[4][0]).split('%')[0]) for a in found]
    if not addresses or not all(a.is_global for a in addresses):
        raise FeedError('address', host)


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None  # followed by Reader.get, which checks each address first


class Reader:
    """Reads https addresses, directly or through a proxy (http://host:port)."""

    def __init__(self, proxy: str = ''):
        self.proxy = proxy
        self.opener = urllib.request.build_opener(
            urllib.request.ProxyHandler({'https': proxy} if proxy else {}), _NoRedirect
        )

    def get(self, url: str, etag: str = '', limit: int = MAX_BYTES) -> tuple[bytes | None, str]:
        """(content, its etag); (None, etag) when it has not changed since `etag`."""
        for _ in range(MAX_REDIRECTS + 1):
            check_address(url, resolve=not self.proxy)
            headers = {'User-Agent': f'LibrePulse/{VERSION}', 'Accept-Encoding': 'gzip'}
            if etag:
                headers['If-None-Match'] = etag
            try:
                with self.opener.open(urllib.request.Request(url, headers=headers), timeout=TIMEOUT) as r:
                    raw = r.read(limit + 1)
                    if len(raw) > limit:
                        raise FeedError('too_large', url)
                    if r.headers.get('Content-Encoding', '').lower() == 'gzip':
                        raw = _gunzip(raw, limit)
                    return raw, str(r.headers.get('ETag') or '')[:200]
            except urllib.error.HTTPError as err:
                err.close()
                if err.code == 304 and etag:
                    return None, etag
                target = err.headers.get('Location') if err.code in (301, 302, 303, 307, 308) else None
                if not target:
                    raise FeedError('refused' if err.code in (401, 403, 407, 429) else 'http', str(err.code)) from None
                url = urljoin(url, target)
            except (OSError, ValueError, http.client.HTTPException) as err:  # URLError, timeout, TLS, broken answer
                raise FeedError('unreachable', str(getattr(err, 'reason', err))[:160]) from None
        raise FeedError('http', 'too many redirections')

    def json(self, url: str, etag: str = '') -> tuple[Any, str]:
        raw, etag = self.get(url, etag)
        if raw is None:
            return None, etag
        try:
            return json.loads(raw), etag
        except ValueError:
            raise FeedError('format', 'JSON') from None


def _gunzip(raw: bytes, limit: int) -> bytes:
    d = zlib.decompressobj(31)
    try:
        out = d.decompress(raw, limit + 1)
    except zlib.error:
        raise FeedError('format', 'gzip') from None
    if len(out) > limit:
        raise FeedError('too_large', 'gzip')
    return out


# ------------------------------------------------------------------------------------------------ text
def text(value: Any, limit: int = 300) -> str:
    """Plain text on one line: tags removed, entities read, control characters out, cut at a word."""
    if not isinstance(value, str):
        return ''
    plain = re.sub(r'<[^<>]{0,2000}>', ' ', html.unescape(value[: limit * 20]))
    plain = ' '.join(re.sub(r'[\x00-\x1f\x7f-\x9f\u200b-\u200f\u202a-\u202e\u2066-\u2069]', ' ', plain).split())
    return plain if len(plain) <= limit else plain[: limit - 1].rsplit(' ', 1)[0] + '…'


def link(value: Any) -> str:
    value = value.strip() if isinstance(value, str) else ''
    try:
        parts = urlsplit(value)
    except ValueError:
        return ''
    return value if parts.scheme in ('https', 'http') and parts.hostname and len(value) <= 600 else ''


def day(value: Any) -> int | None:
    """Unix time of « 2026-12-21T00:00:00.000 », « 2026-12-21 », or of the date of a feed; None when unreadable."""
    if not isinstance(value, str) or not value.strip():
        return None
    value = value.strip()
    m = re.match(r'(\d{4})-(\d\d)-(\d\d)(?:[T ](\d\d):(\d\d)(?::(\d\d))?(?:\.\d+)?(Z|[+-]\d\d:?\d\d)?)?', value)
    try:
        if m:
            y, mo, d, h, mi, s = (int(x or 0) for x in m.groups()[:6])
            at = calendar.timegm((y, mo, d, h, mi, s))
            time.gmtime(at)
            zone = m.group(7)
            if zone and zone != 'Z':
                shift = int(zone[1:3]) * 3600 + int(zone[-2:]) * 60
                at += -shift if zone[0] == '+' else shift
        else:
            at = int(email.utils.parsedate_to_datetime(value).timestamp())
    except (ValueError, TypeError, OverflowError, IndexError):
        return None
    return at if at >= 0 else None


def _list(value: Any) -> list[dict[str, Any]]:
    return [v for v in value if isinstance(v, dict)] if isinstance(value, list) else []


def _unique(values: Any, limit: int) -> list[str]:
    return list(dict.fromkeys(v for v in values if v))[:limit]


# ------------------------------------------------------------------------------------------------ CERT-FR
_TITLE = re.compile(
    r'^(multiples vulnérabilités|vulnérabilités?|vulnérabilité)\s+(?:dans|affectant)\s+'
    r"(?:les produits\s+|le\s+|la\s+|les\s+|l['’])?(.+)$",
    re.I,
)
# Worst first: the risk that names a flaw, when the notice is about only one.
RISKS = (
    ('exécution de code arbitraire à distance', 'exécution de code à distance'),
    ('contournement de la politique de sécurité', 'contournement de la sécurité'),
    ('élévation de privilèges', 'élévation de privilèges'),
    ('exécution de code arbitraire', 'exécution de code'),
    ('déni de service à distance', 'déni de service à distance'),
)


def certfr_title(title: str, risks: list[str]) -> str:
    """« [MàJ] Multiples vulnérabilités dans les produits Mitel » -> « Mitel : multiples vulnérabilités »: the brand
    first, what a scrolling line needs."""
    title = re.sub(r'^\s*\[m[aà]j\]\s*', '', text(title, 240), flags=re.I)
    m = _TITLE.match(title)
    if not m:
        return title
    what = m.group(1).lower()
    if not what.startswith('multiples'):
        lower = [r.lower() for r in risks]
        what = next((short for full, short in RISKS if any(r.startswith(full) for r in lower)), what)
    subject = m.group(2)
    return f'{subject[:1].upper()}{subject[1:]} : {what}'


def certfr_list(doc: Any, kind: str, since: int) -> list[dict[str, Any]]:
    """[{reference, updated_at}] of the alerts (« ALE ») or notices (« AVI ») changed since then, newest first."""
    if not isinstance(doc, list):
        raise FeedError('format', 'list expected')
    out = []
    for r in _list(doc):
        ref, at = r.get('reference'), day(r.get('last_revision_date'))
        if isinstance(ref, str) and REFERENCE.fullmatch(ref) and f'-{kind}-' in ref and at and at >= since:
            out.append(dict(reference=ref, updated_at=at))
    return sorted(out, key=lambda r: (r['updated_at'], r['reference']), reverse=True)


def certfr_address(reference: str, as_json: bool = False) -> str:
    folder = 'alerte' if '-ALE-' in reference else 'avis'
    return f'{CERTFR}/{folder}/{reference}/' + ('json/' if as_json else '')


def certfr_item(doc: Any, reference: str) -> dict[str, Any]:
    """One alert or notice, from its own JSON page."""
    if not isinstance(doc, dict) or doc.get('reference') != reference:
        raise FeedError('format', reference)
    revisions = [at for at in (day(r.get('revision_date')) for r in _list(doc.get('revisions'))) if at]
    risks = _unique((text(r.get('description'), 120) for r in _list(doc.get('risks'))), 12)
    order = [full for full, _ in RISKS]
    risks.sort(key=lambda r: next((i for i, full in enumerate(order) if r.lower().startswith(full)), len(order)))
    systems = _list(doc.get('affected_systems'))
    products = [s['product'] for s in systems if isinstance(s.get('product'), dict)]
    vendors = [p['vendor'] for p in products if isinstance(p.get('vendor'), dict)]
    alert = '-ALE-' in reference
    return dict(
        id=reference,
        source='certfr_alert' if alert else 'certfr_notice',
        reference=reference,
        title=certfr_title(doc.get('title') or reference, risks),
        url=certfr_address(reference),
        published_at=min(revisions, default=None),
        updated_at=max(revisions, default=None),
        ongoing=alert and not doc.get('closed_at'),
        exploited=bool(EXPLOITED_ROW.search(str(doc.get('content') or ''))),
        cves=_unique((c.get('name') for c in _list(doc.get('cves')) if CVE.fullmatch(str(c.get('name')))), 400),
        risks=risks[:4],
        affected=_unique((text(s.get('description'), 160) for s in systems), 40),
        vendors=_unique((text(v.get('name'), 60) for v in vendors), 20),
        products=_unique((text(p.get('name'), 80) for p in products), 40),
    )


# ------------------------------------------------------------------------------------------------ CISA, NVD
def kev_items(doc: Any, since: int) -> tuple[list[dict[str, Any]], list[str]]:
    """(flaws added to the catalogue since then, every CVE of the catalogue). The flaws of one product added the same
    day make one item, whose title is then the name of the product."""
    if not isinstance(doc, dict) or not isinstance(doc.get('vulnerabilities'), list):
        raise FeedError('format', 'catalogue expected')
    items: dict[tuple, dict[str, Any]] = {}
    every = []
    for v in sorted(_list(doc['vulnerabilities']), key=lambda v: str(v.get('cveID'))):
        cve, at = v.get('cveID'), day(v.get('dateAdded'))
        if not isinstance(cve, str) or not CVE.fullmatch(cve):
            continue
        every.append(cve)
        if not at or at < since:
            continue
        vendor, product = text(v.get('vendorProject'), 60), text(v.get('product'), 80)
        name = product if product.lower().startswith(vendor.lower()) else f'{vendor} {product}'.strip()
        known = items.get((at, name))
        if known:
            known['cves'].append(cve)
            known['title'] = name
            continue
        items[(at, name)] = dict(
            id=cve,
            source='cisa',
            reference=cve,
            title=text(v.get('vulnerabilityName'), 200) or name,
            url=KEV_PAGE + cve,
            published_at=at,
            updated_at=at,
            ongoing=False,
            exploited=True,
            cves=[cve],
            risks=[],
            affected=_unique([name], 1),
            vendors=_unique([vendor], 1),
            products=_unique([product], 1),
        )
    return list(items.values()), every


def nvd_address(now: int, days: int) -> str:
    """Critical CVE published in the last days: a severity and two dates, never a product."""
    stamp = '%Y-%m-%dT%H:%M:%S.000'
    start = time.strftime(stamp, time.gmtime(now - days * DAY))
    query = dict(cvssV3Severity='CRITICAL', pubStartDate=start, pubEndDate=time.strftime(stamp, time.gmtime(now)))
    return f'{NVD}?{urlencode(query)}'


def nvd_items(doc: Any) -> list[dict[str, Any]]:
    if not isinstance(doc, dict) or not isinstance(doc.get('vulnerabilities'), list):
        raise FeedError('format', 'vulnerabilities expected')
    out = []
    for row in _list(doc['vulnerabilities']):
        c = row.get('cve') if isinstance(row.get('cve'), dict) else {}
        cve = c.get('id')
        if not isinstance(cve, str) or not CVE.fullmatch(cve) or c.get('vulnStatus') == 'Rejected':
            continue
        metrics = c.get('metrics') if isinstance(c.get('metrics'), dict) else {}
        rows = [m for k, v in metrics.items() if k.startswith('cvssMetricV3') for m in _list(v)]
        scores = [m['cvssData'].get('baseScore') for m in rows if isinstance(m.get('cvssData'), dict)]
        scores = [float(s) for s in scores if isinstance(s, (int, float)) and 0 <= s <= 10]
        systems = [d for a in _list(c.get('affected')) for d in _list(a.get('affectedData'))]
        texts = [d.get('value') for d in _list(c.get('descriptions')) if d.get('lang') == 'en']
        summary = text(texts[0] if texts else '', 220)
        vendors = _unique((text(s.get('vendor'), 60) for s in systems if s.get('vendor') != 'n/a'), 10)
        products = _unique((text(s.get('product'), 80) for s in systems if s.get('product') != 'n/a'), 20)
        name = ' '.join(x for x in (vendors[:1] + products[:1]) if x)
        if vendors and products and products[0].lower().startswith(vendors[0].lower()):
            name = products[0]
        out.append(
            dict(
                id=cve,
                source='cve',
                reference=cve,
                title=f'{name}: {summary}' if name else summary or cve,
                url=NVD_PAGE + cve,
                published_at=day(c.get('published')),
                updated_at=day(c.get('published')),
                ongoing=False,
                exploited=bool(c.get('cisaExploitAdd')),
                cves=[cve],
                cvss=max(scores, default=None),
                risks=[],
                affected=_unique(
                    (f'{text(s.get("vendor"), 60)} {text(s.get("product"), 80)}'.strip() for s in systems), 10
                ),
                vendors=vendors,
                products=products,
            )
        )
    return out


# ------------------------------------------------------------------------------------------------ RSS, Atom
def release_item(doc: Any) -> dict[str, Any]:
    """Last published version of LibrePulse: its number and the page that tells what changes."""
    tag = doc.get('tag_name') if isinstance(doc, dict) else None
    found = re.fullmatch(r'v?(\d{1,4}(?:\.\d{1,4}){1,2})', tag) if isinstance(tag, str) else None
    url = link(doc.get('html_url')) if found else ''
    if not found or not url.startswith(RELEASE_PAGES):
        raise FeedError('format', 'release')
    return dict(version=found[1], url=url)


def feed_items(raw: bytes, now: int, since: int) -> tuple[str, list[dict[str, Any]]]:
    """(name of the feed, [{title, url, published_at}] newest first) of an RSS 2.0, RSS 1.0 or Atom feed."""
    if b'<!ENTITY' in raw or b'\x00' in raw:  # no feed declares entities: the only dangerous part of XML here
        raise FeedError('format', 'XML')
    try:
        root = ET.fromstring(raw)
    except (ET.ParseError, ValueError, LookupError):
        raise FeedError('format', 'XML') from None
    for e in root.iter():  # names without their namespace
        if isinstance(e.tag, str):
            e.tag = e.tag.rpartition('}')[2]
    if root.tag not in ('rss', 'RDF', 'feed'):
        raise FeedError('format', 'RSS or Atom expected')
    channel = root if root.tag == 'feed' else root.find('channel')
    name = text(channel.findtext('title') if channel is not None else '', 60)
    items = []
    for e in [*root.iter('item'), *root.iter('entry')]:
        links = [x.get('href') or x.text for x in e.findall('link') if x.get('rel') in (None, 'alternate')]
        at = next((d for d in (day(e.findtext(k)) for k in ('pubDate', 'date', 'published', 'updated')) if d), None)
        heading = e.find('title')
        title = text(''.join(heading.itertext()) if heading is not None else '', 200)
        url = next((link(x) for x in links if link(x)), '')
        if title and url and at and since <= at <= now + DAY:
            items.append(dict(title=title, url=url, published_at=min(at, now)))
    items.sort(key=lambda i: i['published_at'], reverse=True)
    return name, items[:MAX_FEED_ITEMS]
