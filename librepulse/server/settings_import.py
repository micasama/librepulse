"""settings_import.py - loads the settings exported from version 2.10 (tools/export-2.10.py) into a new installation:

  - settings file: ORGANISATION, ENTITY lines (replacing those present), VENDOR_TYPE, WATCH_KEYWORDS,
    END_DEVICE_NEIGHBOURS;
  - corrections.json (data folder): device corrections and naming patterns, merged with those present;
  - dns-settings.json (data folder): DNS servers and the server of each network, replacing those present;
  - settings.json (data folder): common settings of the page (title, logo, background, refresh, faceplate styles...),
    only when no common settings are present yet.

Every value is checked again; what is invalid is left out and reported. Run by install.sh --import FILE (root).

micasama - GPL-3.0-or-later
"""

from __future__ import annotations

import json
import os
import re
import time
from typing import Any

from .. import CONTRACT_VERSION
from ..analysis.networks import ipv4, network
from ..analysis.recognition import DEVICE_TYPES, valid_shape
from . import files

MAC = re.compile(r'^[0-9a-f]{2}(:[0-9a-f]{2}){5}$')


def _clean(text: Any, size: int) -> str:
    return re.sub(r'[\x00-\x1f\x7f;]', ' ', str(text or ''))[:size].strip()


def conf_lines(data: dict[str, Any], warnings: list[str]) -> list[str]:
    """Settings lines (KEY = VALUE) of the exported file. Pure."""
    lines = []
    if data.get('organisation'):
        lines.append(f"ORGANISATION = {_clean(data['organisation'], 120)}")
    for e in data.get('entities') or []:
        if not isinstance(e, dict) or not _clean(e.get('id'), 40):
            continue
        pattern = str(e.get('pattern') or '.')
        try:
            re.compile(pattern)
        except re.error:
            warnings.append(f"entity {e.get('id')}: invalid regex, left out")
            continue
        if ';' in pattern or '\n' in pattern:
            warnings.append(f"entity {e.get('id')}: regex with ';', left out")
            continue
        lines.append(
            f"ENTITY = {_clean(e['id'], 40)} ; {pattern} ; {_clean(e.get('full_name'), 80)} ; "
            f"{_clean(e.get('icon'), 30) or 'site'}"
        )
    for v in data.get('vendor_types') or []:
        if isinstance(v, dict) and v.get('type') in DEVICE_TYPES and len(_clean(v.get('vendor'), 60)) >= 2:
            lines.append(f"VENDOR_TYPE = {_clean(v['vendor'], 60).replace(':', ' ')} : {v['type']}")
    for key, field in (('WATCH_KEYWORDS', 'watch_keywords'), ('END_DEVICE_NEIGHBOURS', 'end_device_neighbours')):
        value = str(data.get(field) or '').strip()
        if value:
            try:
                re.compile(value)
                lines.append(f'{key} = {value}')
            except re.error:
                warnings.append(f'{field}: invalid regex, left out')
    return lines


def merge_conf(text: str, lines: list[str]) -> str:
    """Settings text with the imported lines: keys present in `lines` lose their old lines. Pure."""
    keys = {line.split('=', 1)[0].strip() for line in lines}
    kept = [
        line
        for line in text.splitlines()
        if not (
            line.strip()
            and not line.strip().startswith('#')
            and '=' in line
            and line.split('=', 1)[0].strip().upper() in keys
        )
    ]
    return (
        '\n'.join(kept).rstrip('\n')
        + '\n\n# imported from version 2.10 on '
        + time.strftime('%Y-%m-%d')
        + '\n'
        + '\n'.join(lines)
        + '\n'
    )


def corrections(data: dict[str, Any], current: dict[str, Any] | None, warnings: list[str]) -> dict[str, Any]:
    cur = current if isinstance(current, dict) else {}
    devices = dict(cur.get('devices') or {}) if isinstance(cur.get('devices'), dict) else {}
    patterns = dict(cur.get('naming_patterns') or {}) if isinstance(cur.get('naming_patterns'), dict) else {}
    bad = 0
    for mac, d in (data.get('devices') or {}).items():
        mac = str(mac).lower()
        if MAC.match(mac) and isinstance(d, dict) and d.get('type') in DEVICE_TYPES:
            old = devices.get(mac) if isinstance(devices.get(mac), dict) else {}
            devices[mac] = {**old, 'name': _clean(d.get('name'), 64), 'type': d['type']}
        else:
            bad += 1
    for shape, t in (data.get('naming_patterns') or {}).items():
        shape = str(shape).lower()
        if valid_shape(shape) and '#' in shape and t in DEVICE_TYPES:
            patterns[shape] = t
        else:
            bad += 1
    if bad:
        warnings.append(f'{bad} device corrections or naming patterns invalid, left out')
    return dict(
        contract_version=CONTRACT_VERSION,
        document='corrections',
        generated_at=int(time.time()),
        devices=dict(sorted(devices.items())),
        followed=cur['followed'] if isinstance(cur.get('followed'), dict) else {},
        naming_patterns=dict(sorted(patterns.items())),
    )


def dns_settings(data: dict[str, Any], warnings: list[str]) -> dict[str, Any] | None:
    d = data.get('dns') if isinstance(data.get('dns'), dict) else {}
    servers, seen = [], set()
    for s in (d.get('servers') or [])[:20]:
        ip = ipv4(s.get('ip')) if isinstance(s, dict) else ''
        if not ip or ip in seen:
            continue
        seen.add(ip)
        replicas = [ipv4(a) for a in (s.get('replicas') or [])[:3] if ipv4(a) and ipv4(a) != ip]
        servers.append(dict(ip=ip, name=_clean(s.get('name'), 40), replicas=list(dict.fromkeys(replicas))))
    networks = {}
    for c, srv in (d.get('networks') or {}).items():
        if network(c) and ipv4(srv) in seen:
            networks[network(c)] = ipv4(srv)
        else:
            warnings.append(f'DNS network {c}: invalid or unknown server, left out')
    if not servers:
        return None
    return dict(
        contract_version=CONTRACT_VERSION,
        document='dns_settings',
        generated_at=int(time.time()),
        servers=servers,
        networks=dict(sorted(networks.items())),
    )


def run(path: str, config_file: str, paths: dict[str, str]) -> tuple[list[str], list[str]]:
    """(done, warnings)."""
    with open(path, encoding='utf-8') as f:
        data = json.load(f)
    if not isinstance(data, dict) or data.get('format') != 'librepulse-settings':
        raise ValueError('not a settings file written by tools/export-2.10.py')
    warnings: list[str] = []
    done = []
    lines = conf_lines(data, warnings)
    if lines:
        with open(config_file, encoding='utf-8') as f:
            text = f.read()
        st = os.stat(config_file)
        tmp = config_file + '.import'
        with open(tmp, 'w', encoding='utf-8') as f:
            f.write(merge_conf(text, lines))
        os.chown(tmp, st.st_uid, st.st_gid)
        os.chmod(tmp, st.st_mode & 0o777)
        os.replace(tmp, config_file)
        done.append(f'{config_file}: {len(lines)} lines')
    data_dir = paths['DATA_DIR']
    owner = os.stat(data_dir)
    target = os.path.join(data_dir, 'corrections.json')
    doc = corrections(data, files.read_json(target), warnings)
    files.write_json(target, doc)
    os.chown(target, owner.st_uid, owner.st_gid, follow_symlinks=False)
    done.append(f"corrections.json: {len(doc['devices'])} devices, {len(doc['naming_patterns'])} naming patterns")
    dns = dns_settings(data, warnings)
    if dns:
        target = os.path.join(data_dir, 'dns-settings.json')
        files.write_json(target, dns)
        os.chown(target, owner.st_uid, owner.st_gid, follow_symlinks=False)
        done.append(f"dns-settings.json: {len(dns['servers'])} servers, {len(dns['networks'])} networks")
    page = data.get('page_settings')
    target = os.path.join(data_dir, 'settings.json')
    if isinstance(page, dict) and page and not os.path.exists(target):
        files.write_json(
            target,
            dict(contract_version=CONTRACT_VERSION, document='settings', generated_at=int(time.time()), values=page),
        )
        os.chown(target, owner.st_uid, owner.st_gid, follow_symlinks=False)
        done.append(f'settings.json: {len(page)} common settings of the page')
    return done, warnings
