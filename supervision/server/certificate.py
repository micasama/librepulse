"""certificate.py - checks the HTTPS certificate of LibreNMS (and of the interface, served by the same web server):
dates, names covered, issuer, and whether the server still accepts TLS 1.0 or 1.1. Read-only, any account.

micasama - GPL-3.0-or-later
"""

from __future__ import annotations

import calendar
import re
import socket
import ssl
import subprocess
import time
from typing import Any
from urllib.parse import urlsplit

TIMEOUT = 8
WARNING_DAYS, CRITICAL_DAYS = 30, 7


def _x509_time(text: str) -> int | None:
    try:
        return calendar.timegm(time.strptime(text.strip().replace('  ', ' '), '%b %d %H:%M:%S %Y %Z'))
    except ValueError:
        return None


def parse_x509_text(text: str) -> dict[str, Any]:
    """Fields of `openssl x509 -noout -subject -issuer -startdate -enddate -text` output. Pure."""
    out: dict[str, Any] = dict(subject='', issuer='', not_before=None, not_after=None, names=[])
    for line in text.splitlines():
        line = line.strip()
        if line.startswith('subject=') and not out['subject']:
            out['subject'] = line[8:].strip()
        elif line.startswith('issuer=') and not out['issuer']:
            out['issuer'] = line[7:].strip()
        elif line.startswith('notBefore='):
            out['not_before'] = _x509_time(line[10:])
        elif line.startswith('notAfter='):
            out['not_after'] = _x509_time(line[9:])
    names = re.findall(r'(?:DNS|IP Address):([^,\s]+)', text)
    out['names'] = list(dict.fromkeys(names))[:50]
    return out


def _connect(host: str, port: int, version: ssl.TLSVersion | None = None) -> bytes:
    ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
    ctx.check_hostname = False
    ctx.verify_mode = ssl.CERT_NONE
    if version is not None:
        ctx.minimum_version = version
        ctx.maximum_version = version
        ctx.set_ciphers('ALL:@SECLEVEL=0')
    with (
        socket.create_connection((host, port), timeout=TIMEOUT) as raw,
        ctx.wrap_socket(raw, server_hostname=host) as tls,
    ):
        return tls.getpeercert(binary_form=True) or b''


def check(url: str, now: float | None = None) -> dict[str, Any]:
    """{url, checked_at, error, subject, issuer, not_before, not_after, days_left, names, self_signed, old_tls}."""
    now = time.time() if now is None else now
    parts = urlsplit(url)
    host, port = parts.hostname or '', parts.port or 443
    result: dict[str, Any] = dict(
        url=f'https://{host}:{port}/',
        checked_at=int(now),
        error='',
        subject='',
        issuer='',
        not_before=None,
        not_after=None,
        days_left=None,
        names=[],
        self_signed=False,
        old_tls=[],
    )
    if parts.scheme != 'https' or not host:
        result['error'] = 'not_https'
        return result
    try:
        der = _connect(host, port)
    except (OSError, ssl.SSLError, ValueError) as err:
        result['error'] = f'connection: {err.__class__.__name__}: {str(err)[:160]}'
        return result
    try:
        text = subprocess.run(
            ['openssl', 'x509', '-inform', 'DER', '-noout', '-subject', '-issuer', '-startdate', '-enddate', '-text'],
            input=der,
            capture_output=True,
            timeout=10,
        ).stdout.decode('utf-8', 'replace')
    except (OSError, subprocess.TimeoutExpired) as err:
        result['error'] = f'openssl: {err.__class__.__name__}'
        return result
    result.update(parse_x509_text(text))
    if result['not_after']:
        result['days_left'] = int((result['not_after'] - now) // 86400)
    result['self_signed'] = bool(result['subject']) and result['subject'] == result['issuer']
    for label, version in (('TLSv1', ssl.TLSVersion.TLSv1), ('TLSv1.1', ssl.TLSVersion.TLSv1_1)):
        try:
            _connect(host, port, version)
            result['old_tls'].append(label)
        except (OSError, ssl.SSLError, ValueError):
            pass  # refused by the server, or by the local OpenSSL: not accepted either way
    return result


def state(cert: dict[str, Any] | None) -> str:
    if not cert:
        return 'unknown'
    if cert.get('error') or cert.get('days_left') is None:
        return 'critical' if cert.get('error') and cert['error'] != 'not_https' else 'unknown'
    days = cert['days_left']
    return 'critical' if days < CRITICAL_DAYS else 'warning' if days < WARNING_DAYS or cert.get('old_tls') else 'ok'
