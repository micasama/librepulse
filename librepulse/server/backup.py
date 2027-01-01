"""backup.py - daily backup of what cannot be rebuilt from LibreNMS: settings, manual corrections, DNS settings, common
settings of the page, dashboards of each user, page counters of the printers,
memory of the engine (ARP history, port activity, access point places).
The database account file is never put in a backup (a secret); restore it with install.sh.
Archives: <BACKUP_DIR>/librepulse-backup-YYYY-MM-DD.tar.gz.

micasama - GPL-3.0-or-later
"""

from __future__ import annotations

import io
import json
import os
import re
import tarfile
import time
from typing import Any

FILE = re.compile(r'^librepulse-backup-(\d{4}-\d\d-\d\d)\.tar\.gz$')
DATA_INPUTS = (
    'corrections.json',
    'dns-settings.json',
    'news-settings.json',
    'page-counters.json',
    'program-settings.json',
    'settings.json',
    'threshold-settings.json',
)
MAX_STATE_FILE = 64 * 1024 * 1024


def name_for(now: float) -> str:
    return f'librepulse-backup-{time.strftime("%Y-%m-%d", time.localtime(now))}.tar.gz'


def listing(folder: str) -> list[dict[str, Any]]:
    """[{file, created_at, size_bytes}] newest first."""
    out = []
    try:
        names = os.listdir(folder)
    except OSError:
        return []
    for n in names:
        if FILE.match(n):
            try:
                st = os.stat(os.path.join(folder, n), follow_symlinks=False)
            except OSError:
                continue
            out.append(dict(file=n, created_at=int(st.st_mtime), size_bytes=st.st_size))
    return sorted(out, key=lambda b: b['file'], reverse=True)


def _add(tar: tarfile.TarFile, path: str, arcname: str) -> bool:
    try:
        st = os.stat(path, follow_symlinks=False)
    except OSError:
        return False
    if not os.path.isfile(path) or os.path.islink(path) or st.st_size > MAX_STATE_FILE:
        return False
    with open(path, 'rb') as f:
        info = tarfile.TarInfo(arcname)
        info.size, info.mtime, info.mode = st.st_size, int(st.st_mtime), 0o640
        tar.addfile(info, f)
    return True


def create(config_file: str | None, paths: dict[str, str], now: float, keep: int, version: str) -> dict[str, Any]:
    """Writes today's archive (replacing an older one of the same day), then keeps the `keep` newest."""
    folder = paths['BACKUP_DIR']
    os.makedirs(folder, mode=0o750, exist_ok=True)
    name = name_for(now)
    target = os.path.join(folder, name)
    tmp = os.path.join(folder, f'.{name}.tmp')
    files = []
    with tarfile.open(tmp, 'w:gz') as tar:
        if config_file and _add(tar, config_file, 'etc/librepulse.conf'):
            files.append('etc/librepulse.conf')
        for n in DATA_INPUTS:
            if _add(tar, os.path.join(paths['DATA_DIR'], n), f'data/{n}'):
                files.append(f'data/{n}')
        for key, inside in (('USERS_DIR', 'users'), ('STATE_DIR', 'state')):
            try:
                names = sorted(os.listdir(paths[key]))
            except OSError:
                names = []
            for n in names:
                if n.endswith('.json') and _add(tar, os.path.join(paths[key], n), f'{inside}/{n}'):
                    files.append(f'{inside}/{n}')
        about = json.dumps(
            dict(software='librepulse', version=version, created_at=int(now), files=files), indent=1
        ).encode()
        info = tarfile.TarInfo('backup.json')
        info.size, info.mtime, info.mode = len(about), int(now), 0o640
        tar.addfile(info, io.BytesIO(about))
    os.chmod(tmp, 0o640)
    os.replace(tmp, target)
    for old in listing(folder)[max(1, keep) :]:
        remove(folder, old['file'])
    return dict(file=name, files=len(files))


def remove(folder: str, name: str) -> bool:
    if not FILE.match(name):
        return False
    try:
        os.unlink(os.path.join(folder, name))
        return True
    except FileNotFoundError:
        return False


def due(folder: str, now: float) -> bool:
    """True when today's archive does not exist yet."""
    return not os.path.exists(os.path.join(folder, name_for(now)))
