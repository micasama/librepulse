"""news.py - every minute, as the LibreNMS user: when an hour has passed (or the settings changed), reads the public
sources of security alerts and technology news (sources/feeds.py), sorts them by the brands of the network
(analysis/brands.py) and writes the `news` document of the data contract. Otherwise does nothing.

Sources, products to follow and proxy are chosen in « Paramètres > Alertes et actualités » (news-settings.json);
NEWS = no in the settings file turns every reading off, NEWS_PROXY replaces the proxy of the page.

A source that does not answer keeps its last list, with its date and the error, and is asked again 15 minutes later.
The brands of the network are never sent: the lists read are the same whatever the network holds, down to the notices
of CERT-FR, all read one by one whatever their brand.

micasama - GPL-3.0-or-later
"""

from __future__ import annotations

import dataclasses
import fcntl
import hashlib
import json
import os
import re
import time
from collections import Counter
from collections.abc import Callable
from typing import Any

from ..analysis import brands as B
from ..anomalies import AnomalyLog
from ..outputs.documents import Writer
from ..sources import feeds
from ..sources.feeds import DAY, FeedError
from . import files

FILE, SETTINGS = 'news.json', 'news-settings.json'
STATE, CACHE = 'news-state.json', 'news-cache.json'  # when each source was read; what was read
SOURCES = ('certfr', 'cisa', 'cve', 'lmi')  # in the order of the page; then the feeds added by hand
SECURITY = ('certfr', 'cisa', 'cve')
RELEASE = 'release'  # last version of LibrePulse: always read with the others, not a source of the page
EVERY = dict(cve=7200, release=21600)  # the NVD asks for two hours between automatic readings; the others: an hour
EVERY_DEFAULT, RETRY = 3600, 900
ALERT_DAYS, NOTICE_DAYS, CVE_DAYS, TECH_DAYS = 365, 90, 30, 30
OTHERS_DAYS = 30  # exploited flaws of brands that are not here
PAGES_PER_RUN, PAUSE = 80, 0.2  # pages of CERT-FR read one by one: the first readings are spread over a few hours
PER_BRAND, OTHER_CVE, MAX_TECH = 12, 40, 40
MAX_FEEDS, MAX_PRODUCTS = 10, 50
PROXY = re.compile(r'http://[A-Za-z0-9.\-]{1,253}(?::\d{1,5})?/?')


@dataclasses.dataclass
class Choices:
    sources: tuple[str, ...] = SOURCES
    feeds: tuple[str, ...] = ()
    products: tuple[str, ...] = ()
    proxy: str = ''

    def wanted(self) -> list[str]:
        return [s for s in SOURCES if s in self.sources] + list(self.feeds)

    def digest(self) -> str:
        return hashlib.sha256(json.dumps(dataclasses.astuple(self)).encode()).hexdigest()[:16]


def choices(path: str) -> Choices:
    """What the page saved, checked again; the defaults without it."""
    doc = files.read_json(path)
    if not isinstance(doc, dict):
        return Choices()

    def strings(key: str, limit: int) -> list[str]:
        v = doc.get(key)
        return list(dict.fromkeys(x for x in v if isinstance(x, str)))[:limit] if isinstance(v, list) else []

    proxy = doc.get('proxy')
    return Choices(
        sources=tuple(s for s in SOURCES if s in strings('sources', 20)),
        feeds=tuple(u for u in strings('feeds', MAX_FEEDS) if u.startswith('https://') and feeds.link(u)),
        products=tuple(p for p in strings('products', MAX_PRODUCTS) if len(B.words(p)) > 1 and len(p) <= 60),
        proxy=proxy if isinstance(proxy, str) and PROXY.fullmatch(proxy) else '',
    )


@dataclasses.dataclass
class Context:
    conf: Any  # config.EngineConfig
    now: Callable[[], float] = time.time
    reader: Callable[[str], Any] = feeds.Reader  # reader(proxy).get(...), replaceable by tests
    pause: Callable[[float], None] = time.sleep


def run(ctx: Context) -> int:
    """Exit status: 0 done or nothing to do, 4 another run holds the lock."""
    p = ctx.conf.paths
    os.makedirs(p['STATE_DIR'], exist_ok=True)
    lock = open(os.path.join(p['STATE_DIR'], 'news.lock'), 'a')
    try:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            return 4
        return _run(ctx, p)
    finally:
        lock.close()


def _run(ctx: Context, p: dict[str, str]) -> int:
    now = int(ctx.now())
    state_path, cache_path = (os.path.join(p['STATE_DIR'], n) for n in (STATE, CACHE))
    target = os.path.join(p['DATA_DIR'], FILE)
    chosen = choices(os.path.join(p['DATA_DIR'], SETTINGS))
    if ctx.conf.news_proxy:
        chosen.proxy = ctx.conf.news_proxy
    state = files.read_json(state_path)
    state = state if isinstance(state, dict) and isinstance(state.get('sources'), dict) else dict(sources={})
    digest = chosen.digest() if ctx.conf.news else 'off'
    changed = state.get('choices') != digest or not os.path.exists(target)
    if not ctx.conf.news:
        if changed:
            state['choices'] = digest
            files.write_json(state_path, state)
            _write(
                p['DATA_DIR'],
                now,
                dict(enabled=False, sources=[], brands=[], products=[], alerts=[], tech=[], release=None),
            )
        return 0
    if state.get('proxy') != chosen.proxy:  # a corrected proxy is tried at once
        for s in state['sources'].values():
            if s.get('error'):
                s['tried_at'] = 0
    state['proxy'] = chosen.proxy
    asked = [*chosen.wanted(), RELEASE]
    due = [s for s in asked if _due(s, state['sources'].get(s), now)]
    if not due and not changed:
        return 0
    cache = files.read_json(cache_path)
    cache = cache if isinstance(cache, dict) else {}
    reader = ctx.reader(chosen.proxy)
    for source in due:
        entry = state['sources'].get(source) or dict(read_at=None, etag='')
        entry['tried_at'] = now
        # the list is read again whole when what it gave is lost
        etag = entry.get('etag') or '' if source in cache else ''
        try:
            entry['etag'] = _read(ctx, reader, source, etag, cache, now)
            entry.update(read_at=now, error='')
        except FeedError as err:
            entry['error'] = err.code
            print(f'{time.strftime("%Y-%m-%d %H:%M:%S", time.localtime(now))} {source}: {err}')
        state['sources'][source] = entry
    wanted = set(asked)
    state['sources'] = {k: v for k, v in state['sources'].items() if k in wanted}
    cache = {k: v for k, v in cache.items() if k in wanted}
    state['choices'] = digest
    network = [
        files.read_json(os.path.join(p['DATA_DIR'], f'{n}.json')) for n in ('endpoints', 'switches', 'firewalls')
    ]
    if _write(p['DATA_DIR'], now, document(cache, state['sources'], chosen, B.seen(*network), now)):
        files.write_json(cache_path, cache)
        files.write_json(state_path, state)
    return 0


def _write(folder: str, now: int, body: dict[str, Any]) -> bool:
    return Writer(folder, now, AnomalyLog()).write('news', FILE, body)


def _due(source: str, entry: Any, now: int) -> bool:
    if not isinstance(entry, dict) or not isinstance(entry.get('tried_at'), int):
        return True
    age = now - entry['tried_at']
    # a clock set back leaves a date in the future: read again
    retry = entry.get('error') and source != RELEASE  # a new version can wait: no need to insist
    return age < 0 or age >= (RETRY if retry else EVERY.get(source, EVERY_DEFAULT))


# ------------------------------------------------------------------------------------------------ reading
def _read(ctx: Context, reader: Any, source: str, etag: str, cache: dict[str, Any], now: int) -> str:
    """Reads one source into the cache; returns its new etag."""
    if source == 'certfr':
        _read_certfr(ctx, reader, cache.setdefault('certfr', {}), now)
        return ''
    if source == 'cisa':
        doc, etag = reader.json(feeds.KEV, etag)
        if doc is not None:
            items, every = feeds.kev_items(doc, now - NOTICE_DAYS * DAY)
            cache['cisa'] = dict(items=items, exploited=every)
        return etag
    if source == 'cve':
        doc, _ = reader.json(feeds.nvd_address(now, CVE_DAYS))
        cache['cve'] = dict(items=feeds.nvd_items(doc))
        return ''
    if source == RELEASE:
        doc, etag = reader.json(feeds.RELEASE, etag)
        if doc is not None:
            cache[RELEASE] = feeds.release_item(doc)
        return etag
    raw, etag = reader.get(feeds.LMI if source == 'lmi' else source, etag, feeds.MAX_FEED_BYTES)
    if raw is not None:
        name, items = feeds.feed_items(raw, now, now - TECH_DAYS * DAY)
        cache[source] = dict(name=name, items=items)
    return etag


def _read_certfr(ctx: Context, reader: Any, kept: dict[str, Any], now: int) -> None:
    """The two lists, then the page of each alert or notice that is new or changed, newest first. All of them: asking
    only for the brands seen here would tell CERT-FR which ones they are."""
    pages = kept.setdefault('pages', {})
    lists, etags = kept.setdefault('lists', {}), kept.setdefault('etags', {})
    for kind, folder, days in (('ALE', 'alerte', ALERT_DAYS), ('AVI', 'avis', NOTICE_DAYS)):
        doc, etag = reader.json(f'{feeds.CERTFR}/{folder}/json/', etags.get(kind, '') if kind in lists else '')
        if doc is not None:
            lists[kind], etags[kind] = feeds.certfr_list(doc, kind, now - days * DAY), etag
        lists[kind] = [r for r in lists[kind] if r['updated_at'] >= now - days * DAY]
    listed = {r['reference']: r['updated_at'] for r in lists['ALE'] + lists['AVI']}
    for ref in [r for r in pages if r not in listed]:
        del pages[ref]
    asked = 0
    for ref, at in listed.items():
        if pages.get(ref, {}).get('listed_at') == at:
            continue
        if asked >= PAGES_PER_RUN:
            break
        if asked:
            ctx.pause(PAUSE)
        asked += 1
        try:
            doc, _ = reader.json(feeds.certfr_address(ref, as_json=True))
            pages[ref] = dict(feeds.certfr_item(doc, ref), listed_at=at)
        except FeedError as err:
            if err.code not in ('format', 'http'):
                raise
            pages[ref] = dict(id=ref, unreadable=True, listed_at=at)  # one bad page never stops the others


# ------------------------------------------------------------------------------------------------ document
def document(
    cache: dict[str, Any], states: dict[str, Any], chosen: Choices, network: list[dict[str, Any]], now: int
) -> dict[str, Any]:
    """Body of the `news` document. Pure."""
    by_key = {b['key']: b for b in network}
    products = list(chosen.products)

    def about(item: dict[str, Any]) -> dict[str, Any]:
        brand = B.match_brand(by_key, item['vendors'], item['title'])
        words = ' '.join([item['title'], *item['affected'], *item['products']])
        return dict(item, brand=brand['key'] if brand else None, product=B.match_product(products, words) or None)

    pages = [about(i) for i in (cache.get('certfr') or {}).get('pages', {}).values() if not i.get('unreadable')]
    kev = [about(i) for i in (cache.get('cisa') or {}).get('items', [])]
    cve = [about(i) for i in (cache.get('cve') or {}).get('items', [])]
    exploited = {
        *(cache.get('cisa') or {}).get('exploited', []),
        *(c for i in cve if i['exploited'] for c in i['cves']),
    }
    scores = {i['id']: i['cvss'] for i in cve if i.get('cvss') is not None}
    for i in pages + kev + cve:
        i['exploited'] = i['exploited'] or any(c in exploited for c in i['cves'])
        i['cvss'] = max((scores[c] for c in i['cves'] if c in scores), default=None)

    def here(i: dict[str, Any]) -> bool:
        return bool(i['brand'] or i['product'])

    def recent(i: dict[str, Any]) -> bool:
        return (i['updated_at'] or 0) >= now - OTHERS_DAYS * DAY

    def newest(i: dict[str, Any]) -> tuple[int, str]:
        return i['updated_at'] or 0, i['id']

    kept = [i for i in pages if i['ongoing']]
    notices = [i for i in pages if i['source'] == 'certfr_notice' and (here(i) or (i['exploited'] and recent(i)))]
    kept += _capped(sorted(notices, key=newest, reverse=True))
    covered = {c for i in kept for c in i['cves']}  # the notice of CERT-FR says more, in French
    flaws = [i for i in kev if not covered.issuperset(i['cves']) and (here(i) or recent(i))]
    covered |= {c for i in flaws for c in i['cves']}
    cve = sorted((i for i in cve if i['id'] not in covered), key=newest, reverse=True)
    kept += flaws + _capped([i for i in cve if here(i)]) + [i for i in cve if not here(i)][:OTHER_CVE]
    kept.sort(key=newest, reverse=True)

    used = {i['brand'] for i in kept}
    return dict(
        enabled=True,
        sources=[_source(s, states.get(s) or {}, cache.get(s) or {}) for s in chosen.wanted()],
        brands=[b for b in network if b['key'] in used],
        products=products,
        alerts=[_shown(i) for i in kept],
        tech=_tech(cache, chosen, now),
        release=cache.get(RELEASE),
    )


def _capped(items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """At most PER_BRAND notices of one brand or product, besides the exploited ones (some publish several a day)."""
    count: Counter = Counter()
    out = []
    for i in items:
        key = i['product'] or i['brand'] or i['id']
        count[key] += 1
        if i['exploited'] or count[key] <= PER_BRAND:
            out.append(i)
    return out


def _shown(i: dict[str, Any]) -> dict[str, Any]:
    keys = ('id', 'source', 'reference', 'title', 'url', 'published_at', 'updated_at', 'ongoing', 'exploited')
    return dict(
        {k: i[k] for k in keys},
        cvss=i.get('cvss'),
        brand=i['brand'],
        product=i['product'],
        risks=i['risks'],
        affected=i['affected'],  # all of them, and all the CVE: the page searches in them
        affected_count=len(i['affected']),
        cves=i['cves'],
        cve_count=len(i['cves']),
    )


def _source(source: str, state: dict[str, Any], kept: dict[str, Any]) -> dict[str, Any]:
    own = source in SOURCES
    return dict(
        id=source if own else 'feed',
        url=None if own else source,
        name='' if own else str(kept.get('name') or ''),
        kind='security' if source in SECURITY else 'tech',
        read_at=state.get('read_at'),
        error=str(state.get('error') or ''),
    )


def _tech(cache: dict[str, Any], chosen: Choices, now: int) -> list[dict[str, Any]]:
    out: dict[str, dict[str, Any]] = {}
    for s in chosen.wanted():
        if s not in SECURITY:
            kept = cache.get(s) or {}
            for i in kept.get('items', []):
                if i['published_at'] >= now - TECH_DAYS * DAY:
                    out.setdefault(i['url'], dict(i, source=str(kept.get('name') or '')))
    return sorted(out.values(), key=lambda i: (i['published_at'], i['url']), reverse=True)[:MAX_TECH]
