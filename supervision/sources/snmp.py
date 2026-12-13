"""snmp.py - the only SNMP readings of the engine: PoE state of each port and medium in use on combo ports.

LibreNMS does not record per-port PoE for every brand. The engine has LibreNMS read the standard tables with its own
SNMP settings (version, credentials, port), which the engine never needs to know: `lnms snmp:walk`, read-only, at
most once every POE_MINUTES.
    POWER-ETHERNET-MIB::pethPsePortDetectionStatus (RFC 3621), index group.port = ifIndex
    MAU-MIB::ifMauType, index ifIndex.mau: type of the medium in service (copper or fibre)

micasama - GPL-3.0-or-later
"""

from __future__ import annotations

import concurrent.futures as cf
import dataclasses
import os
import re
import subprocess
from collections.abc import Iterable

from ..anomalies import AnomalyLog

OID_POE = '1.3.6.1.2.1.105.1.1.1.6'
OID_MAU = '1.3.6.1.2.1.26.2.1.1.3'
POE_STATES = {1: 'disabled', 2: 'searching', 3: 'delivering', 4: 'fault', 5: 'test', 6: 'fault'}
MAU_COPPER = {5, 10, 11, 14, 15, 16, 19, 20, 29, 30}  # IANA-MAU-MIB: 10BaseT, 100BaseTX, 1000BaseT...
MAU_FIBER = {6, 7, 8, 12, 13, 17, 18, 21, 22, 23, 24, 25, 26, 27, 28}  # 100BaseFX, 1000BaseX/SX/LX/CX (SFP cage)
PARALLEL = 4
TIMEOUT = 90


@dataclasses.dataclass
class Walk:
    status: str  # 'ok', 'no_table' (answers without this table), 'timeout', 'error'
    text: str = ''


def parse_poe(text: str) -> dict[str, str]:
    """{ifIndex: PoE state} from the output of `lnms snmp:walk -i -o values` (table OID | value)."""
    out = {}
    for line in text.splitlines():
        m = re.match(
            r'^\|\s*\.?1\.3\.6\.1\.2\.1\.105\.1\.1\.1\.6\.(\d+)\.(\d+)\s*\|\s*[^|]*?(\d+)\)?\s*\|', line.strip()
        )
        if m:
            out[m.group(2)] = POE_STATES.get(int(m.group(3)), 'fault')
    return out


def mau_medium(value: str) -> str:
    """'fiber', 'copper' or '' from an ifMauType value (numeric OID or MIB name)."""
    v = (value or '').strip()
    m = re.search(r'26\.4\.(\d+)\s*$', v)
    if m:
        n = int(m.group(1))
        return 'copper' if n in MAU_COPPER else 'fiber' if n in MAU_FIBER else ''
    if re.search(r'Base(T|TX|T4|T2)(HD|FD)?\b', v, re.I):
        return 'copper'
    if re.search(r'Base(X|SX|LX|CX|FX|BX|LH|ZX|FL|FB|FP)(HD|FD)?\b', v, re.I):
        return 'fiber'
    return ''


def parse_mau(text: str) -> dict[str, str]:
    """{ifIndex: 'fiber' | 'copper'} from the output of `lnms snmp:walk -i -o values` on ifMauType."""
    out = {}
    for line in text.splitlines():
        m = re.match(r'^\|\s*\.?1\.3\.6\.1\.2\.1\.26\.2\.1\.1\.3\.(\d+)\.\d+\s*\|\s*([^|]*?)\s*\|', line.strip())
        if m and mau_medium(m.group(2)):
            out[m.group(1)] = mau_medium(m.group(2))
    return out


class Snmp:
    def __init__(self, librenms_dir: str, log: AnomalyLog):
        self.librenms_dir = librenms_dir
        self.lnms = os.path.join(librenms_dir, 'lnms')
        self.log = log

    def available(self) -> bool:
        if os.access(self.lnms, os.X_OK):
            return True
        self.log.warning(
            'snmp.unavailable',
            f'{self.lnms} not found or not executable: PoE and combo ports not read',
            source='snmp',
            subject=self.lnms,
        )
        return False

    def walk(self, device_id: int, oid: str) -> Walk:
        try:
            r = subprocess.run(
                [self.lnms, 'snmp:walk', '-i', '-o', 'values', str(int(device_id)), oid],
                cwd=self.librenms_dir,
                capture_output=True,
                text=True,
                timeout=TIMEOUT,
            )
        except subprocess.TimeoutExpired:
            return Walk('timeout')
        except OSError as err:
            return Walk('error', str(err))
        out = r.stdout + r.stderr
        if 'Timeout' in out:
            return Walk('timeout', r.stdout)
        if re.search(r'No Such|no such|OID', out):
            return Walk('no_table', r.stdout)
        return Walk('ok' if r.returncode == 0 else 'error', r.stdout if r.returncode == 0 else out)

    def read(self, device_ids: Iterable[int], oid: str, parse) -> dict[int, dict[str, str] | None]:
        """{device_id: table} for each device; {} when the device answers without such a table (forget it), None when it
        did not answer (the caller keeps the previous reading)."""

        def one(dev):
            w = self.walk(dev, oid)
            table = parse(w.text)
            if table:
                return dev, table
            if w.status == 'no_table':
                return dev, {}
            if w.status == 'timeout':
                self.log.warning(
                    'snmp.timeout',
                    f'no SNMP answer for {oid}: previous reading kept',
                    source='snmp',
                    device_id=dev,
                    subject=oid,
                )
            elif w.status == 'error':
                self.log.warning(
                    'snmp.error',
                    f'lnms snmp:walk failed for {oid}: {w.text.strip()[:120]}; previous reading kept',
                    source='snmp',
                    device_id=dev,
                    subject=oid,
                )
            return dev, None

        with cf.ThreadPoolExecutor(PARALLEL) as ex:
            return dict(ex.map(one, list(device_ids)))
