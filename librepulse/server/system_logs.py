"""system_logs.py - the end of a log of the system, for « Paramètres > Maintenance LibreNMS > Logs du serveur » (3.1).

Run by `librepulse restarts` (root, every minute), since the LibreNMS user may not read these logs. Read-only, and only
when an administrator asked for one from the page (request `system_log`):

  - a closed list (LOGS): the request gives a name, never a path nor a unit;
  - a file is opened without following a link, and must be a regular file with one name only;
  - passwords, tokens and SNMP communities are hidden before anything is written (same rules as server/logs.php);
  - the result, ROOT_DIR/logs/<name>.json, is readable by root and the group of the LibreNMS user only, and is removed
    after an hour;
  - SYSTEM_LOGS = no in the settings turns all of it off.

micasama - GPL-3.0-or-later
"""

from __future__ import annotations

import glob
import json
import os
import re
import stat
import time
from typing import Any

from . import files, status

# name -> (files, the most recently written one is read; units of the journal, when no file has anything)
LOGS: dict[str, tuple[list[str], list[str]]] = {
    'web': (
        ['/var/log/nginx/error.log', '/var/log/apache2/error.log', '/var/log/httpd/error_log'],
        ['nginx.service', 'apache2.service', 'httpd.service'],
    ),
    'php': (['/var/log/php*-fpm.log', '/var/log/php-fpm/error.log'], ['php*-fpm.service']),
    'database': (
        ['/var/log/mysql/error.log', '/var/log/mariadb/mariadb.log'],
        ['mariadb.service', 'mysql.service', 'mysqld.service'],
    ),
    'cron': ([], ['cron.service', 'crond.service']),
    'system': ([], []),  # the whole journal, warnings and errors
}
FOLDER = 'logs'
KEPT_SECONDS = 3600
LINES, TAIL, LINE_MAX = 1000, 512 * 1024, 2000

# (pattern, replacement), in this order. The same list as SECRETS of server/logs.php.
SECRETS = [
    (re.compile(r'(\bSQL: insert\b.*?\bvalues\b).*', re.I), r'\1 ***'),
    (re.compile(r'(\bcookie\\?["\']?\s*[:=]).*', re.I), r'\1 ***'),
    (
        re.compile(
            r'((?:passw(?:or)?d|passphrase|pwd|secret|token|api[_-]?key|app[_-]?key|private[_-]?key|community|authpass|'
            r'cryptopass|authorization)[\w.-]*\\?["\'`]?\s*(?:=>|=|:)\s*)(?!(?:YES|NO)\b)'
            r'(?:\\"[^"]*"?|"(?:[^"\\]|\\.)*"?|\'(?:[^\'\\]|\\.)*\'?|(?:Bearer |Basic )?[^\s,;&)}\]"\']+)',
            re.I,
        ),
        r'\1***',
    ),
    (re.compile(r'\b(Bearer\s+)[A-Za-z0-9._~+/=-]{8,}', re.I), r'\1***'),
    (re.compile(r'(://[^\s/:@]*:)[^\s/]+@'), r'\1***@'),
]
SECRET_SNMP = re.compile(r'((?:^|[\s\'"])-[cAX][\'"]?\s*)(?:\'[^\']*\'?|"[^"]*"?|[^\s\'"]+)')
SECRET_FRAME = re.compile(r"'[^']*'?")
ANSI = re.compile(r'\x1b\[[0-9;?]*[A-Za-z]')
CONTROL = re.compile(r'[\x00-\x08\x0b-\x1f\x7f]')


def hide_secrets(line: str) -> str:
    for pattern, by in SECRETS:
        line = pattern.sub(by, line)
    if 'snmp' in line.lower():
        line = SECRET_SNMP.sub(r'\1***', line)
    if re.match(r'\s*#\d+ ', line):  # arguments of a PHP call trace
        line = SECRET_FRAME.sub("'***'", line)
    return line


def clean(text: str) -> str:
    text = CONTROL.sub('', ANSI.sub('', text[: 4 * LINE_MAX]))
    return hide_secrets(text.rstrip())[:LINE_MAX]


def read_tail(path: str) -> list[str]:
    """Last lines of a file; nothing when it is not a plain file."""
    try:
        fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    except OSError:
        return []
    with os.fdopen(fd, 'rb') as f:
        info = os.fstat(f.fileno())
        if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1:
            return []
        f.seek(max(0, info.st_size - TAIL))
        lines = f.read(TAIL).decode('utf-8', 'replace').splitlines()
    return lines[1:] if info.st_size > TAIL else lines  # begins in the middle of a line


def _from_file(patterns: list[str]) -> tuple[str, list[str]]:
    found = [p for pattern in patterns for p in glob.glob(pattern) if os.path.isfile(p)]
    if not found:
        return '', []
    path = max(found, key=os.path.getmtime)
    lines = read_tail(path)
    if len(lines) < LINES:
        lines = read_tail(path + '.1') + lines  # put aside by logrotate
    return path, lines


def journal_line(raw: str) -> str:
    """One line of `journalctl -o json`, written like a log of LibreNMS: time [LEVEL] program: message."""
    try:
        e = json.loads(raw)
        at = time.strftime('%Y-%m-%dT%H:%M:%S', time.localtime(int(e['__REALTIME_TIMESTAMP']) // 1_000_000))
        priority = int(e.get('PRIORITY', 6))
    except (ValueError, KeyError, TypeError):
        return ''
    message = e.get('MESSAGE') or ''
    if isinstance(message, list):  # not UTF-8: journald gives the bytes
        message = bytes(b for b in message if isinstance(b, int) and 0 <= b < 256).decode('utf-8', 'replace')
    level = '[ERROR] ' if priority <= 3 else '[WARNING] ' if priority == 4 else ''
    return f"{at} {level}{e.get('SYSLOG_IDENTIFIER') or e.get('_COMM') or '?'}: {message}".replace('\n', ' ')


def _from_journal(units: list[str], runner: status.Runner) -> tuple[str, list[str]]:
    what = [x for u in units for x in ('-u', u)] or ['-p', 'warning']
    rc, out = runner(['journalctl', '--no-pager', '-q', '-o', 'json', '-n', str(LINES), *what])
    if rc != 0:
        return '', []
    return ' '.join(['journalctl', *what]), [x for x in map(journal_line, out.splitlines()) if x]


def read(name: str, runner: status.Runner) -> tuple[str, list[str]]:
    """(where it was read, its last lines); ('', []) when this server has no such log."""
    patterns, units = LOGS[name]
    source, lines = _from_file(patterns)
    if not lines:
        journal, lines = _from_journal(units, runner)
        source = journal if lines or not source else source
    return source, [clean(x) for x in lines[-LINES:]]


def answer(conf, name: Any, now: float, runner: status.Runner) -> bool:
    """Writes the end of the log the page asked for. False: refused."""
    if not conf.system_logs or not isinstance(name, str) or name not in LOGS:
        return False
    source, lines = read(name, runner)
    folder = os.path.join(conf.paths['ROOT_DIR'], FOLDER)
    group = os.stat(conf.paths['REQUESTS_DIR']).st_gid  # that of the LibreNMS user
    os.makedirs(folder, exist_ok=True)
    os.chmod(folder, 0o750)
    os.chown(folder, -1, group)
    path = os.path.join(folder, f'{name}.json')
    doc = dict(log=name, state='ok' if source else 'absent', source=source, read_at=int(now), lines=lines)
    files.write_json(path, doc, 0o640)
    os.chown(path, -1, group)
    return True


def forget_old(conf, now: float) -> None:
    folder = os.path.join(conf.paths['ROOT_DIR'], FOLDER)
    for name in LOGS:
        path = os.path.join(folder, f'{name}.json')
        try:
            if now - os.stat(path).st_mtime > KEPT_SECONDS or not conf.system_logs:
                files.remove(path)
        except OSError:
            continue
