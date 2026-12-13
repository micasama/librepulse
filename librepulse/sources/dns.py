"""dns.py - reverse DNS names of the devices, read-only.

Names come from a cache (dns-cache.json of the engine's memory): a run only reads the cache, and the addresses it
lacks (or whose entry is old, or whose assigned DNS server changed) are resolved at the end of the run, in parallel
and within a time budget, for the next run. A PTR question goes to the DNS server assigned to the address's network
(then its replicas), else to the system resolver.

micasama - GPL-3.0-or-later
"""

from __future__ import annotations

import concurrent.futures as cf
import random
import re
import socket
import struct
import time
from collections.abc import Callable
from typing import Any

from ..analysis.networks import Assignment, fabricated_name, ipv4, short_dns_name

NAME_TTL, NO_NAME_TTL = 86400, 21600  # a name is kept a day, an absence of name 6 hours
MAX_LOOKUPS = 600
PARALLEL = 32


def _read_name(packet: bytes, pos: int) -> tuple[str, int]:
    """Reads a DNS name (with compression pointers); returns (name, next position)."""
    labels, after, jumps = [], None, 0
    while True:
        if pos >= len(packet):
            raise ValueError('truncated name')
        n = packet[pos]
        if n & 0xC0 == 0xC0:
            if pos + 1 >= len(packet):
                raise ValueError('truncated pointer')
            target = ((n & 0x3F) << 8) | packet[pos + 1]
            # a pointer may only point back into the message, after the 12-byte header: no loop, no header read as a name
            if target < 12 or target >= pos:
                raise ValueError('invalid pointer')
            if after is None:
                after = pos + 2
            pos = target
            jumps += 1
            if jumps > 20:
                raise ValueError('too many pointers')
            continue
        if n & 0xC0:
            raise ValueError('unknown label type')
        if n == 0:
            return '.'.join(labels), (after if after is not None else pos + 1)
        if n > 63 or pos + 1 + n > len(packet):
            raise ValueError('invalid label')
        labels.append(packet[pos + 1 : pos + 1 + n].decode('ascii', 'replace'))
        pos += 1 + n
        if len(labels) > 127:
            raise ValueError('name too long')


def ptr_query(ip: str, server: str, timeout: float = 1.5, port: int = 53) -> str | None:
    """Name of `ip` according to `server` (PTR question over UDP): the name, '' when the server says there is none,
    None when it does not answer."""
    ip, server = ipv4(ip), ipv4(server)
    if not ip or not server:
        return None
    ident = random.randint(0, 0xFFFF)
    question = (
        b''.join(bytes([len(e)]) + e.encode() for e in list(reversed(ip.split('.'))) + ['in-addr', 'arpa']) + b'\x00'
    )
    packet = struct.pack('>HHHHHH', ident, 0x0100, 1, 0, 0, 0) + question + struct.pack('>HH', 12, 1)
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.settimeout(timeout)
        s.connect((server, port))
        s.send(packet)
        while True:
            answer = s.recv(4096)
            if len(answer) >= 12 and struct.unpack('>H', answer[:2])[0] == ident:
                break
    except OSError:  # socket.timeout is an OSError
        return None
    finally:
        s.close()
    try:
        _, flags, questions, answers, _, _ = struct.unpack('>HHHHHH', answer[:12])
        if not flags & 0x8000 or flags & 0x000F not in (0, 3):  # 0 = answer, 3 = no such name; else refused, failure
            return None
        pos = 12
        for _ in range(questions):
            _, pos = _read_name(answer, pos)
            pos += 4
        for _ in range(answers):
            _, pos = _read_name(answer, pos)
            rtype, _, _, length = struct.unpack('>HHIH', answer[pos : pos + 10])
            pos += 10
            if rtype == 12:
                name, _ = _read_name(answer, pos)
                name = name.rstrip('.')
                # host names only: a server answering anything does not get anything displayed
                return name if re.fullmatch(r'[A-Za-z0-9_][A-Za-z0-9._-]{0,252}', name) else ''
            pos += length
        return ''
    except (ValueError, struct.error):
        return None


def system_lookup(ip: str) -> str | None:
    try:
        return socket.gethostbyaddr(ip)[0]
    except OSError:  # herror, gaierror, timeout: no name
        return ''


class ReverseDns:
    """Cache-first reverse DNS. `lookup(ip, server_entry)` can be replaced (tests, bench)."""

    def __init__(
        self,
        cache: dict[str, list],
        assignment: Assignment,
        now: Callable[[], float] = time.time,
        lookup: Callable[[str, dict | None], str | None] | None = None,
    ):
        self.cache = cache
        self.assignment = assignment
        self.now = now
        self.lookup = lookup or self._lookup
        self.pending: set[str] = set()

    def _lookup(self, ip: str, server: dict | None) -> str | None:
        if not server:
            return system_lookup(ip)
        for address in [server['ip']] + list(server.get('replicas') or []):
            name = ptr_query(ip, address)
            if name is not None:
                return name
        return None

    def name(self, ip: str) -> str:
        """Name from the cache ('' if none or fabricated); unknown or stale addresses are resolved at the end of the run."""
        e = self.cache.get(ip)
        if not e or self.now() - e[1] > (NAME_TTL if e[0] else NO_NAME_TTL) or e[2] != self.assignment.server(ip):
            self.pending.add(ip)
        return e[0] if e and not fabricated_name(e[0], ip) else ''

    def resolve_pending(self, budget_seconds: float = 45) -> dict[str, Any]:
        """Resolves what name() could not answer, in parallel, within the budget. Returns {asked, answered, late}."""
        todo = sorted(self.pending)[:MAX_LOOKUPS]
        if not todo:
            return dict(asked=0, answered=0, late=0)
        start = time.monotonic()
        answered = late = 0
        with cf.ThreadPoolExecutor(PARALLEL) as ex:
            futures = {}
            for ip in todo:
                server_ip = self.assignment.server(ip)
                futures[ip] = (
                    server_ip,
                    ex.submit(self.lookup, ip, self.assignment.entry(server_ip) if server_ip else None),
                )
            for ip, (server_ip, fut) in futures.items():
                try:
                    name = fut.result(timeout=max(0.1, budget_seconds - (time.monotonic() - start)))
                except cf.TimeoutError:
                    late += 1
                    continue
                if name is not None:
                    answered += 1
                self.cache[ip] = [short_dns_name(name or '', ip), round(self.now()), server_ip]
        self.pending.clear()
        return dict(asked=len(todo), answered=answered, late=late)
