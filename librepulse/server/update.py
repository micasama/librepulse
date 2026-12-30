"""update.py - « Paramètres > Mise à jour » (3.3.1): installs the last published version of LibrePulse when an
administrator asked for it from the page, or goes back to the version of before.

Run by `librepulse restarts` (root, every minute) after the service restarts, under a lock of its own: a restart never
waits for an update. The page only leaves a request `update` with one word; everything else is decided here:

  - check     asks GitHub for the last published version, and nothing more;
  - install   downloads its archive from RELEASES only (address written here, never taken from a request), compares it with
              the SHA-256 that GitHub publishes, extracts plain files only, then runs its own install.sh: --precheck, the
              installation (which puts everything back when a step fails), --check. Never an older version;
  - back      the same installation from the copy of the former software, kept in ROOT_DIR/update/previous.

SELF_UPDATE = no in the settings turns all of it off. There is no way to give an archive from the page: it would let
whoever holds a LibreNMS account run anything as root.

Written for the page: ROOT_DIR/update.json (root, readable by the group of the LibreNMS user), given to administrators
only (server/core.php). The options of the installation come from ROOT_DIR/install-options, written by install.sh.

micasama - GPL-3.0-or-later
"""

from __future__ import annotations

import dataclasses
import errno
import fcntl
import hashlib
import io
import os
import re
import shutil
import tarfile
import time
import traceback
from collections.abc import Callable
from typing import Any

from .. import VERSION
from ..sources import feeds
from . import files, maintenance, news, system_logs

ACTION = 'update'
WHATS = ('check', 'install', 'back')
STEPS = ('download', 'precheck', 'install', 'verify')
# what a run ends with (texts of the page: update.result.<code>)
CODES = (
    'installed', 'check_findings', 'up_to_date', 'no_release', 'unreachable', 'checksum', 'archive', 'space',
    'librenms_old', 'php_old', 'python_old', 'not_ready', 'restored', 'by_hand', 'no_previous', 'interrupted', 'error',
)  # fmt: skip
FILE, FOLDER, OPTIONS = 'update.json', 'update', 'install-options'
RELEASES = 'https://github.com/micasama/librepulse/releases/download/'
PREFIX = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))  # /opt/librepulse
MAX_ARCHIVE, MAX_EXTRACTED, MAX_MEMBERS = 200 * 1024 * 1024, 600 * 1024 * 1024, 20_000
MIN_FREE = 200 * 1024 * 1024  # as MIN_FREE_MB of install.sh
CHECK_TRIES, CHECK_PAUSE = 3, 60  # the first collection of the new version may still be running
QUICK = 600  # seconds, --precheck and --check
PATH = '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin'  # cron gives a shorter one
SHA256 = re.compile(r'\b([0-9a-f]{64})\b')
PUT_BACK = re.compile(r'^(?:This server is as it was before the installation|Nothing was changed\.)', re.M)
NOT_READY = (
    ('space', re.compile(r'\[x\]\s+\S+: (?P<free>\d+) MB free, (?P<needed>\d+) MB needed')),
    ('librenms_old', re.compile(r'\[x\]\s+LibreNMS (?P<version>[\d.]+): version (?P<needed>[\d.]+) or later')),
    ('php_old', re.compile(r'\[x\]\s+PHP (?P<version>[\d.]+): version (?P<needed>[\d.]+) or later')),
    ('python_old', re.compile(r'\[x\]\s+Python (?P<version>[\d.]+): version (?P<needed>[\d.]+) or later')),
)

# what a mistake here would raise
UNEXPECTED = (ArithmeticError, AttributeError, LookupError, TypeError, ValueError)


class Stop(Exception):
    """The run ends here: `code` of CODES, with its figures."""

    def __init__(self, code: str, detail: str = '', **values: str):
        super().__init__(detail or code)
        self.code, self.detail, self.values = code, detail, values


@dataclasses.dataclass
class Context:
    conf: Any  # config.EngineConfig
    now: Callable[[], float] = time.time
    reader: Callable[[str], Any] = feeds.Reader  # reader(proxy).get(...), replaceable by tests
    stream: Callable[..., tuple[int | None, bytes]] = maintenance.stream
    pause: Callable[[float], None] = time.sleep
    prefix: str = PREFIX
    installed: str = VERSION
    log: Callable[[str], None] = print  # cron sends it to the system journal

    def root(self, *names: str) -> str:
        return os.path.join(self.conf.paths['ROOT_DIR'], *names)


def newer(a: str, b: str) -> bool:
    """Version a comes after version b."""

    def parts(v: str) -> list[int]:
        return ([int(n) for n in re.findall(r'\d+', v)] + [0, 0, 0])[:3]

    return parts(a) > parts(b)


def run(ctx: Context) -> int:
    """Exit status: 0 done or nothing to do, 4 an update is in progress."""
    os.makedirs(ctx.root(), mode=0o755, exist_ok=True)
    lock = open(ctx.root('update.lock'), 'a')
    try:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            return 4
        doc = files.read_json(ctx.root(FILE))
        doc = doc if isinstance(doc, dict) else {}
        last = doc.get('run')
        if isinstance(last, dict) and last.get('state') == 'running':  # the server stopped meanwhile
            last.update(state='failed', code='interrupted', values={}, finished_at=int(ctx.now()))
            _keep(ctx)  # the installation had begun: the way back is the version of before
            _write(ctx, doc)
            shutil.rmtree(ctx.root(FOLDER, 'work'), ignore_errors=True)
        for req in files.pending_requests(ctx.conf.paths['REQUESTS_DIR']):
            if req['action'] != ACTION:
                continue
            files.remove(req['path'])
            what = req['args'].get('what')
            if not ctx.conf.self_update or what not in WHATS:
                continue
            if what == 'check':
                _check(ctx, doc)
                _write(ctx, doc)
            else:
                _update(ctx, doc, what, req)
                break  # this program is the former version now: the next minute goes on with the new one
        return 0
    finally:
        lock.close()


def _keep(ctx: Context) -> None:
    """The copy of the software of before, when there is a whole one, becomes the version to go back to."""
    if _version_of(ctx.root(FOLDER, 'previous.new')):
        shutil.rmtree(ctx.root(FOLDER, 'previous'), ignore_errors=True)
        os.rename(ctx.root(FOLDER, 'previous.new'), ctx.root(FOLDER, 'previous'))


def _write(ctx: Context, doc: dict[str, Any]) -> None:
    group = os.stat(ctx.conf.paths['REQUESTS_DIR']).st_gid  # that of the LibreNMS user
    doc['previous'] = _version_of(ctx.root(FOLDER, 'previous'))
    path = ctx.root(FILE)
    files.write_json(path, doc, 0o640)
    os.chown(path, -1, group)


def _version_of(folder: str) -> str:
    try:
        with open(os.path.join(folder, 'librepulse', '__init__.py'), encoding='utf-8') as f:
            found = re.search(r"^VERSION = '(\d+(?:\.\d+){1,2})'", f.read(), re.M)
    except (OSError, UnicodeDecodeError):
        return ''
    return found[1] if found else ''


# ------------------------------------------------------------------------------------------------ published version
def _proxy(ctx: Context) -> str:
    p = os.path.join(ctx.conf.paths['DATA_DIR'], 'news-settings.json')
    return ctx.conf.news_proxy or news.choices(p).proxy


def _latest(ctx: Context, reader: Any) -> tuple[dict[str, Any], dict[str, Any]]:
    """({version, url} of the last published version, what GitHub says of it)."""
    try:
        doc, _ = reader.json(feeds.RELEASE)
        return feeds.release_item(doc), doc
    except feeds.FeedError as err:
        # 404: nothing published, or a private repository
        raise Stop('no_release' if err.code in ('http', 'format') else 'unreachable', str(err)) from None


def _check(ctx: Context, doc: dict[str, Any]) -> None:
    doc['checked_at'] = int(ctx.now())
    try:
        doc['latest'], _ = _latest(ctx, ctx.reader(_proxy(ctx)))
        doc['check_error'] = ''
    except Stop as err:
        doc['check_error'] = err.code
        ctx.log(f'update: {err.detail}')


def _download(ctx: Context, reader: Any, release: dict[str, Any], version: str) -> bytes:
    """The archive of this version, whose SHA-256 is the one GitHub publishes."""
    name = f'librepulse-{version}.tar.gz'
    assets = release.get('assets')
    found = {a.get('name'): a for a in assets if isinstance(a, dict)} if isinstance(assets, list) else {}

    def address(asset: str) -> str:
        url = (found.get(asset) or {}).get('browser_download_url')
        if not isinstance(url, str) or not url.startswith(RELEASES) or not url.endswith(f'/{asset}'):
            raise Stop('archive', f'{asset}: not in the release {version}')
        return url

    try:
        digest = str((found.get(name) or {}).get('digest') or '')
        if not digest.startswith('sha256:'):
            digest = (reader.get(address(f'{name}.sha256'), limit=4096)[0] or b'').decode('ascii', 'replace')
        expected = SHA256.search(digest)
        raw = reader.get(address(name), limit=MAX_ARCHIVE)[0] or b''
    except feeds.FeedError as err:
        raise Stop('unreachable', str(err)) from None
    if not expected or hashlib.sha256(raw).hexdigest() != expected[1]:
        raise Stop('checksum', f'{name}: SHA-256 different from the published one')
    return raw


def extract(raw: bytes, folder: str) -> str:
    """Writes the archive under `folder`, plain files and folders of librepulse/ only; returns that folder."""
    size = 0
    try:
        with tarfile.open(fileobj=io.BytesIO(raw), mode='r:gz') as tar:
            for count, m in enumerate(tar):
                parts = m.name.split('/')
                size += m.size
                if parts[0] != 'librepulse' or '..' in parts or '' in parts or not (m.isreg() or m.isdir()):
                    raise Stop('archive', f'unexpected entry: {m.name[:80]}')
                if count >= MAX_MEMBERS or size > MAX_EXTRACTED:
                    raise Stop('archive', 'too large')
                path = os.path.join(folder, *parts)
                if m.isdir():
                    os.makedirs(path, exist_ok=True)
                    continue
                os.makedirs(os.path.dirname(path), exist_ok=True)
                with open(path, 'xb') as out:
                    shutil.copyfileobj(tar.extractfile(m), out)
                os.chmod(path, 0o755 if m.mode & 0o100 else 0o644)
    except (tarfile.TarError, EOFError, ValueError, FileExistsError, NotADirectoryError) as err:
        raise Stop('archive', f'{type(err).__name__}: {err}') from None
    except OSError as err:
        if err.errno == errno.ENOSPC:
            raise
        raise Stop('archive', str(err)) from None  # gzip: not a gzip file, wrong checksum
    return os.path.join(folder, 'librepulse')


# ------------------------------------------------------------------------------------------------ installation
def options(ctx: Context) -> list[str]:
    """How LibrePulse was installed (--librenms, --web, --lang...), as install.sh wrote it."""
    try:
        with open(ctx.root(OPTIONS), encoding='utf-8') as f:
            kept = [line for line in f.read().split('\n') if line]
    except (OSError, UnicodeDecodeError):
        kept = []
    return kept or ['--librenms', ctx.conf.paths['LIBRENMS_DIR']]


def _command(ctx: Context, folder: str, *more: str) -> list[str]:
    env = [f'PATH={PATH}', 'HOME=/root', 'LANG=C.UTF-8', 'LC_ALL=C.UTF-8']
    if proxy := _proxy(ctx):
        env += [f'HTTPS_PROXY={proxy}', f'HTTP_PROXY={proxy}']
    return ['/usr/bin/env', '-i', *env, '/bin/bash', os.path.join(folder, 'install.sh'), *options(ctx), *more]


def _update(ctx: Context, doc: dict[str, Any], what: str, req: dict[str, Any]) -> None:
    entry = dict(
        id=req['id'],
        what=what,
        user=req['user'],
        version_from=ctx.installed,
        version_to='',
        requested_at=req['requested_at'],
        started_at=int(ctx.now()),
        finished_at=None,
        state='running',
        step='download' if what == 'install' else 'precheck',
        code='',
        values={},
        output='',
        truncated=False,
    )
    retry = (doc.get('run') or {}).get('code') == 'interrupted'  # the same version may be half installed
    doc['run'] = entry
    _write(ctx, doc)
    ctx.log(f"update: {what} asked by {req['user'] or '?'}, version {ctx.installed}")
    try:
        _install(ctx, doc, entry, what, retry)
        entry.update(state='done', code='installed')
    except Stop as err:
        warning = err.code == 'check_findings'
        entry.update(state='warning' if warning else 'failed', code=err.code, values=err.values)
        ctx.log(f'update: {err.detail}')
    except OSError as err:
        full = err.errno == errno.ENOSPC
        entry.update(state='failed', code='space' if full else 'error', values=_space(ctx) if full else {})
        ctx.log(f'update: {err}')
    except UNEXPECTED:  # the page is told, and the lock given back
        entry.update(state='failed', code='error', values={})
        ctx.log(traceback.format_exc())
    finally:
        shutil.rmtree(ctx.root(FOLDER, 'work'), ignore_errors=True)
        shutil.rmtree(ctx.root(FOLDER, 'previous.new'), ignore_errors=True)
        entry['finished_at'] = int(ctx.now())
        _write(ctx, doc)
    ctx.log(f"update: {entry['state']} ({entry['code']}), {entry['version_from']} -> {entry['version_to'] or '?'}")


def _space(ctx: Context) -> dict[str, str]:
    free = shutil.disk_usage(ctx.root()).free
    return dict(free=str(free // 1048576), needed=str(MIN_FREE // 1048576))


def _install(ctx: Context, doc: dict[str, Any], entry: dict[str, Any], what: str, retry: bool) -> None:
    def step(name: str) -> None:
        entry['step'] = name
        _write(ctx, doc)

    before = ['']  # output of the steps already done

    def show(raw: bytes) -> None:
        text, cut = maintenance.clean(raw)
        text = '\n'.join(system_logs.hide_secrets(line) for line in (before[0] + text).split('\n'))
        entry.update(output=text[-maintenance.KEPT :], truncated=cut or len(text) > maintenance.KEPT)
        _write(ctx, doc)

    def script(folder: str, *more: str, timeout: float = QUICK) -> tuple[int | None, str]:
        code, raw = ctx.stream(_command(ctx, folder, *more), folder, show, timeout)
        show(raw)
        text, _ = maintenance.clean(raw)
        return code, text

    work, previous, kept = (ctx.root(FOLDER, n) for n in ('work', 'previous', 'previous.new'))
    os.makedirs(ctx.root(FOLDER), mode=0o700, exist_ok=True)
    for folder in (work, kept):
        shutil.rmtree(folder, ignore_errors=True)
    os.mkdir(work, 0o700)
    if shutil.disk_usage(work).free < MIN_FREE:
        raise Stop('space', 'not enough free space', **_space(ctx))
    if what == 'install':
        reader = ctx.reader(_proxy(ctx))
        doc['latest'], release = _latest(ctx, reader)
        doc.update(checked_at=int(ctx.now()), check_error='')
        version = entry['version_to'] = doc['latest']['version']
        if not newer(version, ctx.installed) and not (retry and not newer(ctx.installed, version)):
            raise Stop('up_to_date', f'version {ctx.installed} is the last one')
        _write(ctx, doc)
        source = extract(_download(ctx, reader, release, version), work)
        if _version_of(source) != version:
            raise Stop('archive', f'the archive holds the version {_version_of(source) or "?"}, not {version}')
    else:
        source = previous
        version = entry['version_to'] = _version_of(previous)
        if not version or not os.path.isfile(os.path.join(previous, 'install.sh')):
            raise Stop('no_previous', 'no former version kept')

    step('precheck')
    code, text = script(source, '--precheck')
    if code != 0:
        reason = next(((name, m) for name, rx in NOT_READY if (m := rx.search(text))), None)
        raise Stop(reason[0], 'install.sh --precheck', **reason[1].groupdict()) if reason else Stop('not_ready')
    before[0] = entry['output'].rstrip('\n') + '\n'

    step('install')
    # without the copies of the interface install.sh made (ui/v-*): it makes its own
    if (
        _version_of(ctx.prefix) != version
    ):  # the same one: half installed by an interrupted update, nothing to go back to
        shutil.copytree(ctx.prefix, f'{work}/previous', ignore=_left_out, symlinks=True)
        os.rename(f'{work}/previous', kept)  # there only once whole
    code, text = script(source, timeout=float('inf'))  # never killed: it would leave the server between two versions
    if code != 0:
        if PUT_BACK.search(text):
            raise Stop('restored', f'install.sh: exit status {code}')
        _keep(ctx)  # perhaps the only whole copy left of the version of before
        raise Stop('by_hand', f'install.sh: exit status {code}')
    _keep(ctx)
    before[0] = entry['output'].rstrip('\n') + '\n'

    step('verify')
    for attempt in range(CHECK_TRIES):
        if attempt:
            ctx.pause(CHECK_PAUSE)
        code, _ = script(ctx.prefix, '--check')
        if code == 0:
            break
    else:
        raise Stop('check_findings', f'install.sh --check: exit status {code}')


def _left_out(folder: str, names: list[str]) -> list[str]:
    copies = [n for n in names if re.fullmatch(r'v-[\w.]+-\d+', n)] if os.path.basename(folder) == 'ui' else []
    return copies + [n for n in names if n == '__pycache__']
