"""status.py - state of everything LibreNMS and this software need: system services, LibreNMS polling, the tasks of
this software, the HTTPS certificate, disk space. Read-only, without root rights (systemctl, the database, files).

Each check is {id, group, state, code, values, unit, restartable}: `state` ok | warning | critical | unknown,
`code` says what was found and `values` its figures; the interface words them in its language.

micasama - GPL-3.0-or-later
"""

from __future__ import annotations

import fnmatch
import os
import re
import shutil
import subprocess
import time
from collections.abc import Callable
from typing import Any

from . import certificate

Runner = Callable[[list[str]], tuple[int, str]]

# (check id, group, unit name patterns, needed): a needed service that is absent is an error, an optional one is left out
SERVICES = [
    ('web_server', 'system', ['nginx.service', 'apache2.service', 'httpd.service'], True),
    ('php_fpm', 'system', ['php*-fpm.service', 'php-fpm.service'], True),
    ('database', 'system', ['mariadb.service', 'mysql.service', 'mysqld.service'], True),
    ('cron', 'system', ['cron.service', 'crond.service'], True),
    ('rrdcached', 'system', ['rrdcached.service'], False),
    ('redis', 'system', ['redis-server.service', 'redis.service'], False),
    ('snmpd', 'system', ['snmpd.service'], False),
    ('dispatcher', 'librenms', ['librenms.service'], False),
    ('scheduler', 'librenms', ['librenms-scheduler.timer'], False),
]
# services an administrator may restart from the interface (never cron: the restart itself depends on it)
RESTARTABLE = re.compile(
    r'^(nginx|apache2|httpd|php[0-9.]*-fpm|mariadb|mysql|mysqld|rrdcached|redis-server|redis|snmpd|'
    r'librenms)\.service\Z|^librenms-scheduler\.timer\Z'
)
COLLECT_WARNING, COLLECT_CRITICAL = 15 * 60, 60 * 60
DESK_MAP_WARNING = 8 * 86400
BACKUP_WARNING = 26 * 3600
DISK_WARNING, DISK_CRITICAL = 90.0, 97.0


def run_command(cmd: list[str]) -> tuple[int, str]:
    try:
        r = subprocess.run(cmd, capture_output=True, text=True, timeout=20)
        return r.returncode, r.stdout
    except (OSError, subprocess.TimeoutExpired):
        return -1, ''


def systemd_units(run: Runner, patterns: list[str]) -> dict[str, dict[str, Any]] | None:
    """{unit: {active, sub, since}} of the loaded units matching the patterns; None when systemd is not there."""
    if not os.path.isdir('/run/systemd/system') and run is run_command:
        return None
    rc, out = run(
        ['systemctl', 'list-units', '--all', '--plain', '--no-legend', '--no-pager', '--type=service,timer'] + patterns
    )
    if rc not in (0, 1):
        return None
    units: dict[str, dict[str, Any]] = {}
    for line in out.splitlines():
        x = line.split(None, 4)
        if len(x) >= 4 and x[1] != 'not-found':
            units[x[0]] = dict(active=x[2], sub=x[3], since=None)
    if units:
        rc, out = run(
            [
                'systemctl',
                'show',
                '-p',
                'Id,ActiveEnterTimestampMonotonic,ActiveEnterTimestamp',
                '--timestamp=unix',
                '--no-pager',
            ]
            + sorted(units)
        )
        for block in out.split('\n\n'):
            d = dict(line.split('=', 1) for line in block.splitlines() if '=' in line)
            m = re.match(r'@(\d+)', d.get('ActiveEnterTimestamp', ''))
            if d.get('Id') in units and m:
                units[d['Id']]['since'] = int(m.group(1))
    return units


def service_checks(run: Runner, restart_enabled: bool, database_is_local: bool) -> list[dict[str, Any]]:
    patterns = [p for _, _, ps, _ in SERVICES for p in ps]
    units = systemd_units(run, patterns)
    out = []
    if units is None:
        return [_check('services', 'system', 'unknown', 'no_systemd')]
    for cid, group, pats, needed in SERVICES:
        found = sorted(
            (u for u in units if any(fnmatch.fnmatchcase(u, p) for p in pats)),
            key=lambda u: (units[u]['active'] != 'active', u),
        )
        if not found:
            if cid == 'database' and not database_is_local:
                out.append(_check(cid, group, 'unknown', 'remote'))
            elif needed:
                out.append(_check(cid, group, 'critical', 'absent'))
            continue
        unit = found[0]
        u = units[unit]
        if u['active'] == 'active':
            state, code = 'ok', 'running'
        elif u['active'] in ('activating', 'reloading'):
            state, code = 'warning', 'starting'
        else:
            state, code = (
                ('critical' if needed or u['active'] == 'failed' else 'warning'),
                ('failed' if u['active'] == 'failed' else 'stopped'),
            )
        restartable = restart_enabled and state in ('warning', 'critical') and bool(RESTARTABLE.match(unit))
        out.append(_check(cid, group, state, code, dict(since=u['since']), unit=unit, restartable=restartable))
    return out


def _check(
    cid: str,
    group: str,
    state: str,
    code: str,
    values: dict[str, Any] | None = None,
    unit: str = '',
    restartable: bool = False,
) -> dict[str, Any]:
    return dict(id=cid, group=group, state=state, code=code, values=values or {}, unit=unit, restartable=restartable)


def librenms_checks(lnms, librenms_dir: str, run: Runner) -> list[dict[str, Any]]:
    """Polling and discoveries (from the database), poller nodes, version, scheduled tasks of LibreNMS."""
    out = []
    if lnms is None:
        out.append(_check('librenms_database', 'librenms', 'critical', 'unreachable'))
    else:
        s = lnms.polling_summary()
        if s['late_polls'] is not None:
            late, n = s['late_polls'], s['reachable'] or 0
            out.append(
                _check(
                    'polling',
                    'librenms',
                    'ok' if not late else 'warning' if late <= max(2, n // 20) else 'critical',
                    'late' if late else 'on_time',
                    dict(reachable=n, late=late),
                )
            )
        if s['stale_discoveries'] is not None:
            out.append(
                _check(
                    'discovery',
                    'librenms',
                    'warning' if s['stale_discoveries'] else 'ok',
                    'stale' if s['stale_discoveries'] else 'on_time',
                    dict(stale=s['stale_discoveries']),
                )
            )
        nodes = lnms.poller_nodes()
        if nodes and nodes['total']:
            out.append(
                _check(
                    'poller_nodes',
                    'librenms',
                    'ok' if nodes['active'] == nodes['total'] else 'critical',
                    'active',
                    dict(nodes),
                )
            )
    rc, version = run(['git', '-C', librenms_dir, 'describe', '--tags', '--always'])
    if rc == 0 and version.strip():
        out.append(
            _check('librenms_version', 'librenms', 'ok', 'version', dict(version=version.strip().split('-g')[0]))
        )
    cron = os.path.exists('/etc/cron.d/librenms')
    out.append(_check('librenms_cron', 'librenms', 'ok' if cron else 'unknown', 'present' if cron else 'absent'))
    return out


def _age(path: str, now: float) -> float | None:
    try:
        return now - os.stat(path).st_mtime
    except OSError:
        return None


def librepulse_checks(
    paths: dict[str, str],
    now: float,
    meta: dict | None,
    backups: list[dict],
    cert: dict | None,
    desk_map: bool = False,
) -> list[dict[str, Any]]:
    out = []
    finished = (meta or {}).get('run', {}).get('finished_at') if isinstance(meta, dict) else None
    if finished is None:
        out.append(_check('collect', 'librepulse', 'warning', 'never'))
    else:
        age = now - finished
        out.append(
            _check(
                'collect',
                'librepulse',
                'ok' if age <= COLLECT_WARNING else 'warning' if age <= COLLECT_CRITICAL else 'critical',
                'age',
                dict(at=int(finished)),
            )
        )
    if desk_map:
        age = _age(os.path.join(paths['STATE_DIR'], 'desk-map.json'), now)
        out.append(
            _check(
                'desk_map',
                'librepulse',
                'warning' if age is None or age > DESK_MAP_WARNING else 'ok',
                'never' if age is None else 'age',
                {} if age is None else dict(at=int(now - age)),
            )
        )
    if backups:
        out.append(
            _check(
                'backup',
                'librepulse',
                'ok' if now - backups[0]['created_at'] <= BACKUP_WARNING else 'warning',
                'age',
                dict(at=backups[0]['created_at'], count=len(backups)),
            )
        )
    else:
        out.append(_check('backup', 'librepulse', 'warning', 'never'))
    if cert is not None:
        out.append(
            _check(
                'certificate',
                'librepulse',
                certificate.state(cert),
                'not_https' if cert.get('error') == 'not_https' else 'error' if cert.get('error') else 'days_left',
                dict(days=cert.get('days_left'), old_tls=', '.join(cert.get('old_tls') or [])),
            )
        )
    account = os.path.exists(paths['ACCOUNT_FILE'])
    out.append(_check('db_account', 'librepulse', 'ok' if account else 'warning', 'present' if account else 'absent'))
    for cid, folder in (('disk_data', paths['DATA_DIR']), ('disk_librenms', paths['LIBRENMS_DIR'])):
        try:
            du = shutil.disk_usage(folder)
        except OSError:
            continue
        used = 100.0 * (du.total - du.free) / du.total if du.total else 0.0
        out.append(
            _check(
                cid,
                'system',
                'critical' if used >= DISK_CRITICAL else 'warning' if used >= DISK_WARNING else 'ok',
                'used',
                dict(percent=round(used, 1), free_bytes=du.free),
            )
        )
    return out


def certificate_url(configured: str, librenms_env: dict[str, str]) -> str:
    if configured:
        return configured
    app = (librenms_env.get('APP_URL') or '').strip()
    return app if app.startswith('https://') else ''


def now() -> float:
    return time.time()
