"""files.py - small file helpers shared by the server tasks: atomic JSON writes, safe reads in folders that a less
privileged account can write (the requests folder), request files.

micasama - GPL-3.0-or-later
"""

from __future__ import annotations

import json
import os
import re
import secrets
import stat
from typing import Any

REQUEST_FILE = re.compile(r'^(\d{8}-\d{6}-[0-9a-f]{8})\.json$')
MAX_REQUEST_BYTES = 16384


def write_json(path: str, data: Any, mode: int = 0o644) -> None:
    """Writes a temporary file (never through a link: O_EXCL | O_NOFOLLOW) then renames it over `path`."""
    folder = os.path.dirname(path) or '.'
    tmp = os.path.join(folder, f'.{os.path.basename(path)}.{secrets.token_hex(4)}')
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, mode)
    done = False
    try:
        with os.fdopen(fd, 'w', encoding='utf-8') as f:
            f.write(json.dumps(data, ensure_ascii=False, separators=(',', ':')))
        os.replace(tmp, path)
        done = True
    finally:
        if not done:
            remove(tmp)


def read_json(path: str, default: Any = None, max_bytes: int = 32 * 1024 * 1024) -> Any:
    """JSON content of a regular file (links refused), or `default` when missing or unreadable."""
    try:
        fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW)
    except OSError:
        return default
    try:
        with os.fdopen(fd, 'rb') as f:
            if not stat.S_ISREG(os.fstat(f.fileno()).st_mode):
                return default
            raw = f.read(max_bytes + 1)
        if len(raw) > max_bytes:
            return default
        return json.loads(raw.decode('utf-8'))
    except (OSError, ValueError, UnicodeDecodeError):
        return default


def pending_requests(folder: str) -> list[dict[str, Any]]:
    """Request files of the folder, oldest first: [{id, action, user, requested_at, args, path}]. A file that is not
    a well-formed request is returned with action '' (the caller removes it and records the refusal)."""
    try:
        names = sorted(os.listdir(folder))
    except OSError:
        return []
    out = []
    for name in names:
        m = REQUEST_FILE.match(name)
        if not m:
            continue
        path = os.path.join(folder, name)
        data = read_json(path, None, MAX_REQUEST_BYTES)
        ok = isinstance(data, dict) and data.get('id') == m.group(1) and isinstance(data.get('action'), str)
        out.append(
            dict(
                id=m.group(1),
                path=path,
                action=data['action'] if ok else '',
                user=str(data.get('user') or '')[:64] if ok else '',
                requested_at=int(data.get('requested_at') or 0)
                if ok and isinstance(data.get('requested_at'), int)
                else 0,
                args=data.get('args') if ok and isinstance(data.get('args'), dict) else {},
            )
        )
    return out


def remove(path: str) -> None:
    try:
        os.unlink(path)
    except FileNotFoundError:
        pass
