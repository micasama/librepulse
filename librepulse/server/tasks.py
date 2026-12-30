"""tasks.py - every minute, as the LibreNMS user: does the requests the interface left (api.php writes one JSON file
per request into REQUESTS_DIR), makes the daily backup, checks the certificate every hour, then writes the `server`
document of the data contract (services, certificate, backups, requests, DNS tests).

Requests are checked again here, whatever api.php did: only the actions below, arguments validated, device ids
checked in LibreNMS, commands with fixed arguments. Service restarts are not done here: see restarts.py (root).

    collect        run the collection engine now
    mac_refresh    read again the MAC tables (LibreNMS discovery, fdb-table module) of up to 200 switches, then the ARP
                   tables of the devices that hold the most, then run the collection
    dns_test       ask a few addresses seen in one network (or in every network, « all ») to every declared DNS server
                   and to the system resolver
    dns_check      ask every declared DNS server and replica one question: does it answer, how fast
    backup         make today's backup now
    delete_backup  delete one backup archive
    ssl_check      check the HTTPS certificate now
    catalogue_update  download the catalogue of the device ports (sources/catalogue.py) from an https address
    catalogue_import  the same from a file sent by the page, left beside the requests
    programs_read  read again the services, processes and software of one server (sources/programs.py)
    maintenance    run one LibreNMS command of a closed list and keep its output (maintenance.py)

micasama - GPL-3.0-or-later
"""

from __future__ import annotations

import concurrent.futures
import dataclasses
import fcntl
import ipaddress
import os
import re
import subprocess
import time
import traceback
from collections.abc import Callable
from typing import Any

from .. import VERSION
from ..analysis import networks as N
from ..analysis import programs as G
from ..analysis import systems
from ..anomalies import AnomalyLog
from ..librenms import LibreNMSError, open_librenms
from ..librenms import settings as db_settings
from ..outputs.documents import Writer
from ..sources import catalogue, dns, feeds, inputs, programs
from ..sources import memory as M
from ..sources.snmp import Snmp
from . import backup, certificate, files, maintenance, news, status
from .lnms import discovery_command

ACTIONS = (
    'collect', 'mac_refresh', 'dns_test', 'dns_check', 'backup', 'delete_backup', 'ssl_check', 'maintenance',
    'catalogue_update', 'catalogue_import', 'programs_read',
)  # fmt: skip
ROOT_ACTIONS = ('restart',)
# also done by root; not shown among the requests: repeated while a log is on screen; the updates have their own page
UNLISTED = ('system_log', 'update')
CATALOGUE = 'device-catalogue.json'  # where the catalogue in use comes from
CATALOGUE_UPLOAD = re.compile(r'catalogue-[0-9a-f]{64}\.gz')
HISTORY, DNS_TESTS, CERTIFICATE, DESK_MAP = (
    'requests-history.json',
    'dns-tests.json',
    'certificate.json',
    'desk-map.json',
)
HISTORY_KEPT, DNS_TESTS_KEPT = 50, 100
MAX_PER_RUN = 10
MAX_SWITCHES = 200
DISCOVERY_PARALLEL, DISCOVERY_TIMEOUT, ARP_SOURCES = 4, 900, 3
CERTIFICATE_EVERY = 3600
DNS_TEST_ADDRESSES = 4


@dataclasses.dataclass
class Context:
    conf: Any  # config.EngineConfig
    config_file: str | None
    now: Callable[[], float] = time.time
    run: status.Runner = status.run_command  # commands (systemctl, git, lnms), replaceable by tests
    collect: Callable[[], int] | None = None  # runs the collection engine; None: the real one
    ptr: Callable[[str, str], str | None] = dns.ptr_query
    system_lookup: Callable[[str], str | None] = dns.system_lookup
    check_certificate: Callable[[str], dict] = certificate.check
    reader: Callable[[str], Any] = feeds.Reader  # reads an https address, through this proxy
    db_options: dict = dataclasses.field(default_factory=dict)

    @property
    def paths(self) -> dict[str, str]:
        return self.conf.paths

    def state(self, name: str) -> str:
        return os.path.join(self.paths['STATE_DIR'], name)


def run(ctx: Context) -> int:
    """Exit status: 0 done, 4 another `tasks` run holds the lock."""
    os.makedirs(ctx.paths['STATE_DIR'], exist_ok=True)
    lock = open(ctx.state('tasks.lock'), 'a')
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        lock.close()
        return 4
    try:
        history = _history(ctx.state(HISTORY))
        runs = _maintenance_runs(ctx)
        if maintenance.interrupted(runs, int(ctx.now())):
            _write_maintenance(ctx, runs)
        done = 0
        for req in files.pending_requests(ctx.paths['REQUESTS_DIR']):
            if req['action'] in ROOT_ACTIONS + UNLISTED:
                continue  # restarts.py, as root
            if done >= MAX_PER_RUN:
                break
            files.remove(req['path'])  # first: a request that crashes is not done again forever
            done += 1
            entry = dict(
                id=req['id'],
                action=req['action'] if req['action'] in ACTIONS else 'invalid',
                target='',
                user=req['user'],
                requested_at=req['requested_at'],
                started_at=int(ctx.now()),
                finished_at=None,
                state='running',
                message='',
            )
            history.insert(0, entry)
            if req['action'] not in ACTIONS:
                entry.update(state='refused', message='unknown action', finished_at=int(ctx.now()))
                continue
            _save_history(ctx, history)
            write_server_document(ctx, history)
            try:
                state, target, message = HANDLERS[req['action']](ctx, {**req['args'], 'request': req['id']})
            except LibreNMSError as err:
                state, target, message = 'failed', '', f'LibreNMS: {err}'
            except UNEXPECTED as err:  # it never stops the other requests, nor stays « running »
                traceback.print_exc()
                state, target, message = 'failed', '', f'{type(err).__name__}: {err}'
            entry.update(state=state, target=target, message=message[:300], finished_at=int(ctx.now()))
            _save_history(ctx, history)
        if backup.due(ctx.paths['BACKUP_DIR'], ctx.now()):
            _backup(ctx, {})
        cert = files.read_json(ctx.state(CERTIFICATE))
        if not isinstance(cert, dict) or ctx.now() - cert.get('checked_at', 0) >= CERTIFICATE_EVERY:
            _ssl_check(ctx, {})
        _save_history(ctx, history)
        write_server_document(ctx, history)
        return 0
    finally:
        lock.close()


# what a request that goes wrong raises
UNEXPECTED = (ArithmeticError, AttributeError, LookupError, OSError, TypeError, ValueError, subprocess.SubprocessError)


def _history(path: str) -> list[dict[str, Any]]:
    h = files.read_json(path, [])
    return [e for e in h if isinstance(e, dict) and isinstance(e.get('id'), str)] if isinstance(h, list) else []


def _save_history(ctx: Context, history: list[dict[str, Any]]) -> None:
    del history[HISTORY_KEPT:]
    files.write_json(ctx.state(HISTORY), history)


# ------------------------------------------------------------------------------------------------ actions
def _collect(ctx: Context, args: dict) -> tuple[str, str, str]:
    code = ctx.collect() if ctx.collect else _run_collector(ctx)
    if code == 4:
        return 'done', '', 'a collection was already running'
    return ('done' if code == 0 else 'failed'), '', f'exit status {code}'


def _run_collector(ctx: Context) -> int:
    from ..collector import Options
    from ..collector import run as collect_run

    p = ctx.paths
    return collect_run(
        Options(
            data_dir=p['DATA_DIR'],
            state_dir=p['STATE_DIR'],
            config_file=ctx.config_file,
            librenms_dir=p['LIBRENMS_DIR'],
            account_file=p['ACCOUNT_FILE'],
            dns_settings_file=os.path.join(p['DATA_DIR'], 'dns-settings.json'),
            users_dir=p['USERS_DIR'],
            db_options=ctx.db_options,
        )
    )


def _open_librenms(ctx: Context):
    return open_librenms(
        db_settings.load(ctx.paths['LIBRENMS_DIR'], ctx.paths['ACCOUNT_FILE']), AnomalyLog(), **ctx.db_options
    )


def _mac_refresh(ctx: Context, args: dict) -> tuple[str, str, str]:
    raw = args.get('device_ids')
    ids = (
        [i for i in raw if isinstance(i, int) and not isinstance(i, bool) and 0 < i < 10**9]
        if isinstance(raw, list)
        else []
    )
    ids = list(dict.fromkeys(ids))[:MAX_SWITCHES]
    if not ids:
        return 'refused', '', 'no switch'
    lnms = _open_librenms(ctx)
    try:
        switches = {r['device_id'] for r in lnms.switches()}
        ids = [i for i in lnms.enabled_device_ids(ids) if i in switches]
        arp = lnms.arp_sources(ARP_SOURCES)
    finally:
        lnms.db.close()
    if not ids:
        return 'refused', '', 'no enabled switch among the ids'

    def discover(dev: int, module: str) -> bool:
        rc, _ = _run_long(ctx, discovery_command(ctx.paths['LIBRENMS_DIR'], dev, module) + ['-q'])
        return rc == 0

    with concurrent.futures.ThreadPoolExecutor(DISCOVERY_PARALLEL) as ex:
        fdb_ok = sum(ex.map(lambda d: discover(d, 'fdb-table'), ids))
        arp_ok = sum(ex.map(lambda d: discover(d, 'arp-table'), arp))
    code = ctx.collect() if ctx.collect else _run_collector(ctx)
    target = ','.join(map(str, ids))
    message = (
        f'MAC tables read again: {fdb_ok}/{len(ids)}; ARP tables: {arp_ok}/{len(arp)}; collection: exit status {code}'
    )
    return ('done' if fdb_ok == len(ids) and code in (0, 4) else 'failed'), target[:200], message


def _run_long(ctx: Context, cmd: list[str]) -> tuple[int, str]:
    if ctx.run is not status.run_command:
        return ctx.run(cmd)
    try:
        r = subprocess.run(
            cmd, capture_output=True, text=True, timeout=DISCOVERY_TIMEOUT, cwd=ctx.paths['LIBRENMS_DIR']
        )
        return r.returncode, r.stdout
    except (OSError, subprocess.TimeoutExpired):
        return -1, ''


def _dns_settings(ctx: Context) -> tuple[list[dict], dict[str, str]]:
    return inputs.dns_settings(os.path.join(ctx.paths['DATA_DIR'], 'dns-settings.json'), AnomalyLog())


def _seen_addresses(ctx: Context) -> list[str]:
    arp = M.Memory(ctx.paths['STATE_DIR'], AnomalyLog()).load(M.ARP)
    return N.seen_addresses(e[0] for e in sorted(arp.values(), key=lambda e: -e[1]))


def answer_state(name: str | None, ip: str) -> str:
    """silent (no answer), none (no name), fabricated (a name made from the address), real."""
    if name is None:
        return 'silent'
    if not name:
        return 'none'
    return 'fabricated' if N.fabricated_name(name, ip) else 'real'


def _test_network(ctx: Context, cidr: str, seen: list[str], servers: list[dict]) -> dict[str, Any]:
    """Asks a few addresses seen in the network to every declared DNS server and to the system resolver."""
    net = ipaddress.IPv4Network(cidr)
    addresses = [ip for ip in seen if ipaddress.IPv4Address(ip) in net][:DNS_TEST_ADDRESSES]
    candidates = [(s, s['name'] or s['ip']) for s in servers] + [(None, '')]

    def ask(server: dict | None, ip: str) -> str | None:
        if server is None:
            return ctx.system_lookup(ip)
        for a in [server['ip']] + server['replicas']:
            name = ctx.ptr(ip, a)
            if name is not None:
                return name
        return None

    results = []
    with concurrent.futures.ThreadPoolExecutor(8) as ex:
        for server, label in candidates:
            names = list(ex.map(lambda ip, s=server: ask(s, ip), addresses))
            answers = [dict(ip=ip, name=n or '', state=answer_state(n, ip)) for ip, n in zip(addresses, names)]
            results.append(
                dict(
                    server=server['ip'] if server else '',
                    name=label,
                    answers=answers,
                    score=sum(1 for a in answers if a['state'] == 'real'),
                )
            )
    best = max(results, key=lambda r: (r['score'], r['server'] == ''), default=None)
    declared = [r for r in results if r['server']]
    silent = bool(addresses) and bool(declared) and all(a['state'] == 'silent' for r in declared for a in r['answers'])
    return dict(
        network=cidr,
        tested_at=int(ctx.now()),
        addresses=addresses,
        results=results,
        advice=best['server'] if best and best['score'] else None,
        no_server_answers=silent,
    )


def _known_networks(ctx: Context, seen: list[str]) -> list[str]:
    """Networks of networks.json where devices were seen (« Tester tous les réseaux »), most devices first."""
    doc = files.read_json(os.path.join(ctx.paths['DATA_DIR'], 'networks.json'), {})
    rows = doc.get('networks') if isinstance(doc, dict) else None
    out = []
    for row in rows if isinstance(rows, list) else []:
        cidr = N.network(row.get('network')) if isinstance(row, dict) else ''
        if cidr and isinstance(row.get('devices'), int) and row['devices'] > 0:
            net = ipaddress.IPv4Network(cidr)
            if any(ipaddress.IPv4Address(ip) in net for ip in seen):
                out.append((-row['devices'], cidr))
    return [c for _, c in sorted(out)][:DNS_TESTS_KEPT]


def _dns_test(ctx: Context, args: dict) -> tuple[str, str, str]:
    every = args.get('network') == 'all'
    cidr = '' if every else N.network(args.get('network'))
    if not every and not cidr:
        return 'refused', '', 'invalid network'
    seen = _seen_addresses(ctx)
    servers, _ = _dns_settings(ctx)
    targets = _known_networks(ctx, seen) if every else [cidr]
    if every and not targets:
        return 'done', 'all', 'no network with devices seen'
    done = [_test_network(ctx, c, seen, servers) for c in targets]
    tests = _dns_tests(ctx)
    for x in done:
        tests['tests'][x['network']] = x
    tests['tests'] = dict(sorted(tests['tests'].items(), key=lambda kv: -kv[1]['tested_at'])[:DNS_TESTS_KEPT])
    files.write_json(ctx.state(DNS_TESTS), tests)
    if every:
        silent = sum(1 for x in done if x['no_server_answers'])
        return 'done', 'all', f'{len(done)} networks tested, {silent} where no declared server answers'
    if not done[0]['addresses']:
        return 'done', cidr, 'no address seen in this network'
    return 'done', cidr, f'{len(done[0]["addresses"])} addresses asked to {len(done[0]["results"])} resolvers'


def _dns_tests(ctx: Context) -> dict[str, Any]:
    t = files.read_json(ctx.state(DNS_TESTS), {})
    if not isinstance(t, dict):
        t = {}
    t.setdefault('tests', {})
    t.setdefault('check', None)
    return t


def _dns_check(ctx: Context, args: dict) -> tuple[str, str, str]:
    servers, networks = _dns_settings(ctx)
    if not servers:
        return 'refused', '', 'no DNS server declared'
    assignment = N.Assignment(servers, networks)
    seen = _seen_addresses(ctx)
    jobs = []
    for s in servers:
        sample = next((ip for ip in seen if assignment.server(ip) == s['ip']), s['ip'])
        for role, address in [('main', s['ip'])] + [('replica', a) for a in s['replicas']]:
            jobs.append((s['ip'], role, address, sample))

    def one(job):
        server, role, address, sample = job
        start = time.monotonic()
        name = ctx.ptr(sample, address)
        return dict(
            server=server,
            role=role,
            address=address,
            question=sample,
            answered=name is not None,
            ms=None if name is None else round((time.monotonic() - start) * 1000),
            name=(name or '') if name and not N.fabricated_name(name, sample) else '',
        )

    with concurrent.futures.ThreadPoolExecutor(8) as ex:
        results = list(ex.map(one, jobs))
    tests = _dns_tests(ctx)
    tests['check'] = dict(checked_at=int(ctx.now()), results=results)
    files.write_json(ctx.state(DNS_TESTS), tests)
    answered = sum(1 for r in results if r['answered'])
    return 'done', '', f'{answered}/{len(results)} addresses answered'


def _backup(ctx: Context, args: dict) -> tuple[str, str, str]:
    try:
        r = backup.create(ctx.config_file, ctx.paths, ctx.now(), ctx.conf.backup_days, VERSION)
    except OSError as err:
        return 'failed', '', f'backup: {err.strerror or err}'
    return 'done', r['file'], f"{r['files']} files"


def _delete_backup(ctx: Context, args: dict) -> tuple[str, str, str]:
    name = str(args.get('file') or '')
    if not backup.FILE.match(name):
        return 'refused', '', 'invalid file name'
    return ('done' if backup.remove(ctx.paths['BACKUP_DIR'], name) else 'failed'), name, ''


def _ssl_check(ctx: Context, args: dict) -> tuple[str, str, str]:
    try:
        env = db_settings.read_key_values(os.path.join(ctx.paths['LIBRENMS_DIR'], '.env'))
    except OSError:
        env = {}
    url = status.certificate_url(ctx.conf.certificate_url, env)
    if not url:
        files.write_json(ctx.state(CERTIFICATE), dict(url='', checked_at=int(ctx.now()), error='not_https'))
        return 'done', '', 'no https address to check'
    cert = ctx.check_certificate(url)
    files.write_json(ctx.state(CERTIFICATE), cert)
    return ('failed' if cert.get('error') else 'done'), url, cert.get('error') or f"{cert.get('days_left')} days left"


def _maintenance_runs(ctx: Context) -> list[dict[str, Any]]:
    return maintenance.last_runs(files.read_json(os.path.join(ctx.paths['DATA_DIR'], maintenance.FILE)))


def _write_maintenance(ctx: Context, runs: list[dict[str, Any]]) -> None:
    Writer(ctx.paths['DATA_DIR'], int(ctx.now()), AnomalyLog()).write('maintenance', maintenance.FILE, dict(runs=runs))


def _maintenance(ctx: Context, args: dict) -> tuple[str, str, str]:
    name, device_id = args.get('command'), args.get('device_id')
    if name not in maintenance.COMMANDS:
        return 'refused', '', 'unknown command'
    if name not in maintenance.DEVICE_COMMANDS:
        device_id = None
    elif not isinstance(device_id, int) or isinstance(device_id, bool) or not 0 < device_id < 10**9:
        return 'refused', name, 'invalid switch'
    target = name if device_id is None else f'{name} {device_id}'
    folder = ctx.paths['LIBRENMS_DIR']
    cmd = maintenance.command(name, folder, device_id)
    entry = dict(
        id=str(args.get('request') or ''),
        command=name,
        device_id=device_id,
        line=maintenance.shown(cmd),
        started_at=int(ctx.now()),
        finished_at=None,
        state='running',
        code='',
        values={},
        output='',
        truncated=False,
    )
    runs = [entry] + [r for r in _maintenance_runs(ctx) if r['command'] != name]

    def show(raw: bytes) -> str:
        entry['output'], entry['truncated'] = maintenance.clean(raw)
        _write_maintenance(ctx, runs)
        return entry['output']

    if device_id is not None and not _is_enabled_switch(ctx, device_id):
        entry.update(state='failed', code='no_switch', finished_at=int(ctx.now()))
        _write_maintenance(ctx, runs)
        return 'refused', target, 'not an enabled switch'
    show(b'')
    exit_status, raw = maintenance.stream(cmd, folder, show)
    text, _ = maintenance.clean(raw)
    state, code, values = maintenance.judge(name, exit_status, text)
    entry.update(state=state, code=code, values=values, finished_at=int(ctx.now()))
    show(raw)
    figures = ', '.join(f'{k} {v}' for k, v in values.items())
    return ('failed' if state == 'failed' else 'done'), target, code + (f' ({figures})' if figures else '')


def _is_enabled_switch(ctx: Context, device_id: int) -> bool:
    lnms = _open_librenms(ctx)
    try:
        return bool(lnms.enabled_device_ids([device_id])) and any(r['device_id'] == device_id for r in lnms.switches())
    finally:
        lnms.db.close()


def _catalogue_update(ctx: Context, args: dict) -> tuple[str, str, str]:
    url = args.get('url')
    if not isinstance(url, str) or not re.fullmatch(r'https://[^\s"<>]{4,290}', url):
        return 'refused', '', 'address'
    proxy = ctx.conf.news_proxy or news.choices(os.path.join(ctx.paths['DATA_DIR'], 'news-settings.json')).proxy
    _keep_catalogue(ctx, url=url)  # shown again in the page, even when it does not answer
    try:
        packed, _ = ctx.reader(proxy).get(url, limit=catalogue.MAX_PACKED)
    except feeds.FeedError as err:
        return 'failed', url[:80], err.code
    return _new_catalogue(ctx, packed or b'', 'downloaded', url[:80])


def _catalogue_import(ctx: Context, args: dict) -> tuple[str, str, str]:
    name = args.get('file')
    if not isinstance(name, str) or not CATALOGUE_UPLOAD.fullmatch(name):
        return 'refused', '', 'format'
    path = os.path.join(ctx.paths['REQUESTS_DIR'], name)
    try:
        with open(path, 'rb') as f:
            packed = f.read(catalogue.MAX_PACKED + 1)
    except OSError:
        return 'failed', '', 'unreadable'
    files.remove(path)
    return _new_catalogue(ctx, packed, 'imported', '')


def _new_catalogue(ctx: Context, packed: bytes, origin: str, target: str) -> tuple[str, str, str]:
    try:
        found = catalogue.save(ctx.paths['STATE_DIR'], packed)
    except catalogue.CatalogueError as err:
        return 'failed', target, str(err)
    _keep_catalogue(ctx, origin=origin)
    return 'done', target, f'{found.count} models, {found.date}'


def _keep_catalogue(ctx: Context, **values: str) -> None:
    kept = files.read_json(ctx.state(CATALOGUE))
    files.write_json(ctx.state(CATALOGUE), {**(kept if isinstance(kept, dict) else {}), **values})


def _catalogue(ctx: Context) -> dict[str, Any] | None:
    """The catalogue in use, for the page: {date, count, origin, url}."""
    found = catalogue.load(ctx.paths['STATE_DIR'])
    if not found:
        return None
    kept = files.read_json(ctx.state(CATALOGUE))
    kept = kept if isinstance(kept, dict) else {}
    origin = kept.get('origin') if found.imported else 'shipped'
    return dict(
        date=found.date,
        count=found.count,
        origin=origin if origin in ('shipped', 'imported') else 'downloaded',
        url=str(kept.get('url') or catalogue.ADDRESS),
    )


def _programs_read(ctx: Context, args: dict) -> tuple[str, str, str]:
    device_id = args.get('device_id')
    if not isinstance(device_id, int) or isinstance(device_id, bool) or not 0 < device_id < 10**9:
        return 'refused', '', 'invalid server'
    target = str(device_id)
    if not ctx.conf.programs:
        return 'refused', target, 'PROGRAMS = no'
    lnms = _open_librenms(ctx)
    try:
        device = lnms.device(device_id) if lnms.enabled_device_ids([device_id]) else None
    finally:
        lnms.db.close()
    system = systems.system(device, []) if device and device.get('type') == 'server' else None
    if not system or system['family'] in G.NO_SYSTEM:
        return 'refused', target, 'not a server with a known system'
    data, now = ctx.paths['DATA_DIR'], int(ctx.now())
    body = programs.refresh(Snmp(ctx.paths['LIBRENMS_DIR'], AnomalyLog()), data, device_id, system['family'], now)
    Writer(data, now, AnomalyLog()).write('programs', programs.path_of(device_id), body)
    count = sum(len(body[k]) for k in programs.LIST_KEYS)
    return ('done' if body['state'] == 'ok' else 'failed'), target, f'{body["state"]}: {count} names'


HANDLERS = dict(
    collect=_collect,
    mac_refresh=_mac_refresh,
    dns_test=_dns_test,
    dns_check=_dns_check,
    backup=_backup,
    delete_backup=_delete_backup,
    ssl_check=_ssl_check,
    maintenance=_maintenance,
    catalogue_update=_catalogue_update,
    catalogue_import=_catalogue_import,
    programs_read=_programs_read,
)


# ------------------------------------------------------------------------------------------------ server document
def write_server_document(ctx: Context, history: list[dict[str, Any]]) -> None:
    now = ctx.now()
    p = ctx.paths
    try:
        env = db_settings.read_key_values(os.path.join(p['LIBRENMS_DIR'], '.env'))
    except OSError:
        env = {}
    local_db = (env.get('DB_HOST') or 'localhost') in ('localhost', '127.0.0.1', '::1')
    checks = status.service_checks(ctx.run, ctx.conf.restart_services, local_db)
    try:
        lnms = _open_librenms(ctx)
    except LibreNMSError:
        lnms = None
    try:
        checks += status.librenms_checks(lnms, p['LIBRENMS_DIR'], ctx.run)
    except LibreNMSError:
        checks += status.librenms_checks(None, p['LIBRENMS_DIR'], ctx.run)
    finally:
        if lnms is not None:
            lnms.db.close()
    cert = files.read_json(ctx.state(CERTIFICATE))
    cert = cert if isinstance(cert, dict) else None
    backups = backup.listing(p['BACKUP_DIR'])
    meta = files.read_json(os.path.join(p['DATA_DIR'], 'meta.json'))
    checks += status.librepulse_checks(p, now, meta, backups, cert, ctx.conf.desk_map)
    cert = cert if cert and cert.get('url') else None
    restarts = files.read_json(os.path.join(p['ROOT_DIR'], 'restarts.json'), [])
    restarts = (
        [e for e in restarts if isinstance(e, dict) and isinstance(e.get('id'), str)]
        if isinstance(restarts, list)
        else []
    )
    pending = [
        dict(
            id=r['id'],
            action=r['action'] if r['action'] in ACTIONS + ROOT_ACTIONS else 'invalid',
            target=_target(r),
            user=r['user'],
            requested_at=r['requested_at'],
            started_at=None,
            finished_at=None,
            state='pending',
            message='',
        )
        for r in files.pending_requests(p['REQUESTS_DIR'])
        if r['action'] not in UNLISTED
    ]
    requests = sorted(pending + history + restarts, key=lambda e: (e.get('requested_at') or 0, e['id']), reverse=True)
    tests = _dns_tests(ctx)
    Writer(p['DATA_DIR'], int(now), AnomalyLog()).write(
        'server',
        'server.json',
        dict(
            checks=checks,
            certificate=cert,
            backups=backups,
            requests=requests[:HISTORY_KEPT],
            restart_enabled=bool(ctx.conf.restart_services),
            dns_tests=list(tests['tests'].values()),
            dns_check=tests['check'],
            catalogue=_catalogue(ctx),
        ),
    )


def _target(req: dict[str, Any]) -> str:
    a = req.get('args') or {}
    for key in ('unit', 'network', 'file', 'url'):
        if isinstance(a.get(key), str) and not CATALOGUE_UPLOAD.fullmatch(a[key]):
            return a[key][:80]
    if req.get('action') == 'programs_read':
        return str(a.get('device_id') or '')[:20]
    if isinstance(a.get('command'), str):
        return f"{a['command']} {a.get('device_id') or ''}".strip()[:80]
    if isinstance(a.get('device_ids'), list):
        return ','.join(str(i) for i in a['device_ids'][:20] if isinstance(i, int))
    return ''
