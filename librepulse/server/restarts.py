"""restarts.py - every minute, as root: restarts a stopped service when a LibreNMS administrator asked it from the
interface. The interface cannot do it itself: api.php (LibreNMS user, no privilege) leaves a request file; this command
checks it again and acts only when every rule holds:

  - the unit is in the closed list status.RESTARTABLE (never cron, nor anything else) and is loaded on this server;
  - RESTART_SERVICES is not `no` in the settings;
  - at most one restart of a unit every 10 minutes.

Every request (done or refused) is recorded in ROOT_DIR/restarts.json (root-owned folder, read by `tasks` for the
interface) and in the system journal (logger -t librepulse).

The same command reads the end of a system log when an administrator asked for it (system_logs.py), then updates
LibrePulse itself when asked (update.py).

micasama - GPL-3.0-or-later
"""

from __future__ import annotations

import fcntl
import os
import time
from collections.abc import Callable
from typing import Any

from . import files, status, system_logs

SPACING = 600
KEPT = 50


def run(conf, now: Callable[[], float] = time.time, runner: status.Runner = status.run_command) -> int:
    p = conf.paths
    os.makedirs(p['ROOT_DIR'], mode=0o755, exist_ok=True)
    lock = open(os.path.join(p['ROOT_DIR'], 'restarts.lock'), 'a')
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        lock.close()
        return 4
    try:
        history_path = os.path.join(p['ROOT_DIR'], 'restarts.json')
        history = files.read_json(history_path, [])
        history = [e for e in history if isinstance(e, dict)] if isinstance(history, list) else []
        changed = False
        for req in files.pending_requests(p['REQUESTS_DIR']):
            if req['action'] == 'system_log':
                files.remove(req['path'])
                system_logs.answer(conf, req['args'].get('log'), now(), runner)
                continue
            if req['action'] != 'restart':
                continue
            files.remove(req['path'])
            unit = req['args'].get('unit') if isinstance(req['args'].get('unit'), str) else ''
            entry = dict(
                id=req['id'],
                action='restart',
                target=unit[:80],
                user=req['user'],
                requested_at=req['requested_at'],
                started_at=int(now()),
                finished_at=None,
                state='',
                message='',
            )
            entry['state'], entry['message'] = _restart(conf, unit, history, now, runner)
            entry['finished_at'] = int(now())
            history.insert(0, entry)
            runner(
                [
                    'logger',
                    '-t',
                    'librepulse',
                    f"restart of {unit or '?'} asked by {req['user'] or '?'}: {entry['state']} {entry['message']}",
                ]
            )
            changed = True
        system_logs.forget_old(conf, now())
        if changed:
            files.write_json(history_path, history[:KEPT])
        return 0
    finally:
        lock.close()


def _restart(conf, unit: str, history: list[dict[str, Any]], now, runner) -> tuple[str, str]:
    if not conf.restart_services:
        return 'refused', 'restarts are turned off (RESTART_SERVICES = no)'
    if not status.RESTARTABLE.match(unit):
        return 'refused', 'not a service that may be restarted'
    rc, out = runner(['systemctl', 'show', '-p', 'LoadState', '--value', unit])
    if rc != 0 or out.strip() != 'loaded':
        return 'refused', 'unit not found on this server'
    last = max(
        (e.get('finished_at') or 0 for e in history if e.get('target') == unit and e.get('state') == 'done'), default=0
    )
    if now() - last < SPACING:
        return 'refused', 'already restarted less than 10 minutes ago'
    rc, _ = runner(['systemctl', 'restart', unit])
    if rc != 0:
        return 'failed', f'systemctl restart: exit status {rc}'
    rc, out = runner(['systemctl', 'is-active', unit])
    return ('done', 'running') if out.strip() == 'active' else ('failed', f'state after restart: {out.strip() or "?"}')
