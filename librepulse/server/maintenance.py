"""maintenance.py - the LibreNMS commands an administrator may run from « Paramètres > Maintenance LibreNMS ».

A closed list: nothing here removes a device, changes a switch or takes free text. The command runs as the LibreNMS
user, with nothing to read on its input (validate.php would offer to repair), and its output is written while it
runs in the `maintenance` document, which only administrators can read. One entry per command: its last run.

micasama - GPL-3.0-or-later
"""

from __future__ import annotations

import os
import re
import selectors
import signal
import subprocess
import time
from collections.abc import Callable
from typing import Any

from .lnms import discovery_command

DEVICE_COMMANDS = ('ping', 'poll', 'discover')
COMMANDS = DEVICE_COMMANDS + ('fetch_ouis', 'validate')
FILE = 'maintenance.json'
TIMEOUT = 900
WRITE_EVERY = 1.0  # seconds between two writes of the output
KEPT = 60_000  # characters: the end of a long output

ANSI = re.compile(r'\x1b\[[0-9;?]*[A-Za-z]')
TRACE = re.compile(r'^(Stack trace:|#\d+ .*)\n?', re.M)  # hides the error itself, often far above
CONTROL = re.compile(r'[^\t\n\x20-\x7e\x80-\U0010ffff]')
PING = re.compile(r'xmt/rcv/%loss = (\d+)/(\d+)/(\d+)%')
REPAIR_QUESTION = 'Attempt to fix this issue (y or n)?:'
DOWN = {'poll': 6, 'discover': 6}  # exit status of `lnms device:poll` and `device:discover`: the device is down
DOWN_OLD_DISCOVERY = 5  # the same for discovery.php


def command(name: str, librenms_dir: str, device_id: int | None) -> list[str]:
    lnms = os.path.join(librenms_dir, 'lnms')
    if name == 'discover':
        return discovery_command(librenms_dir, device_id or 0)
    return {
        'ping': [lnms, 'device:ping', str(device_id)],
        'poll': [lnms, 'device:poll', str(device_id)],
        # --force: otherwise nothing is done when the list is less than 6 days old or the option is off
        'fetch_ouis': [lnms, 'maintenance:fetch-ouis', '--force'],
        'validate': [os.path.join(librenms_dir, 'validate.php')],
    }[name]


def shown(cmd: list[str]) -> str:
    """The command as typed in the folder of LibreNMS."""
    program = os.path.basename(cmd[0])
    return ' '.join([program if program == 'lnms' else f'./{program}'] + cmd[1:])


def clean(raw: bytes) -> tuple[str, bool]:
    """Text of the output (colours, control characters, PHP call traces and the unanswered repair question taken out), cut or not."""
    text = ANSI.sub('', raw.decode('utf-8', 'replace')).replace('\r\n', '\n').replace(REPAIR_QUESTION, '')
    text = TRACE.sub('', CONTROL.sub('', text))
    if len(text) <= KEPT:
        return text, False
    end = text[-KEPT:]
    return end[end.find('\n') + 1 :], True


def stream(cmd: list[str], folder: str, on_output: Callable[[bytes], None], timeout: float = TIMEOUT):
    """Runs the command, calls on_output(all the output so far) about every second: (exit status, output).
    Exit status None: it could not start; -1: stopped after `timeout`, with everything it had started."""
    try:
        p = subprocess.Popen(
            cmd,
            cwd=folder,
            stdin=subprocess.DEVNULL,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            start_new_session=True,
        )
    except OSError as err:
        return None, (err.strerror or str(err)).encode()
    out = bytearray()
    start = written = time.monotonic()
    fresh = expired = False
    with p, selectors.DefaultSelector() as sel:
        sel.register(p.stdout, selectors.EVENT_READ)
        while True:
            if sel.select(WRITE_EVERY):
                chunk = os.read(p.stdout.fileno(), 65536)
                if not chunk:
                    break
                out += chunk
                del out[: -8 * KEPT]  # a command gone wrong cannot fill the memory
                fresh = True
            now = time.monotonic()
            if now - start > timeout:
                expired = True
                os.killpg(p.pid, signal.SIGKILL)
                break
            if fresh and now - written >= WRITE_EVERY:
                on_output(bytes(out))
                written, fresh = now, False
    return (-1 if expired else p.returncode), bytes(out)


def judge(name: str, status: int | None, text: str) -> tuple[str, str, dict[str, int]]:
    """(state, code, figures) of a finished command. The exit status is not enough: `device:ping` always gives 0, and
    validate.php gives 1 when it worked and found something."""
    if status is None:
        return 'failed', 'not_started', {}
    if status == -1:
        return 'failed', 'timeout', {'minutes': TIMEOUT // 60}
    if name == 'validate':
        failures = len(re.findall(r'^\[FAIL\]', text, re.M))
        warnings = len(re.findall(r'^\[WARN\]', text, re.M))
        if failures or warnings:
            figures = {'count': failures + warnings, 'failures': failures, 'warnings': warnings}
            return 'warning', 'validate_findings', figures
        return ('done', 'validate_ok', {}) if status == 0 else ('failed', 'exit', {'status': status})
    if name == 'ping' and status == 0:
        m = PING.search(text)
        if not m:
            return 'failed', 'ping_unread', {}
        sent, received, loss = map(int, m.groups())
        figures = {'sent': sent, 'received': received}
        if received == 0:
            return 'failed', 'ping_none', figures
        return ('warning', 'ping_partial', figures) if loss else ('done', 'ping_ok', figures)
    if status == 0:
        return 'done', f'{name}_ok', {}
    if name == 'fetch_ouis':
        return 'failed', 'fetch_ouis_failed', {}
    if status == DOWN.get(name) or (name == 'discover' and status == DOWN_OLD_DISCOVERY):
        return 'failed', 'down', {}
    return 'failed', 'exit', {'status': status}


def last_runs(doc: Any) -> list[dict[str, Any]]:
    """Entries of the document already there, one per known command."""
    runs = doc.get('runs') if isinstance(doc, dict) else None
    return [r for r in runs if isinstance(r, dict) and r.get('command') in COMMANDS] if isinstance(runs, list) else []


def interrupted(runs: list[dict[str, Any]], now: int) -> bool:
    """Marks the runs a stop of the server left « running »; True when there was one."""
    found = [r for r in runs if r.get('state') == 'running']
    for r in found:
        r.update(state='failed', code='interrupted', values={}, finished_at=now)
    return bool(found)
