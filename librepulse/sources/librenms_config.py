"""librenms_config.py - a few settings of LibreNMS, for the network health report: which discovery modules are on, whether
the syslog is received.

`lnms config:get <name>` gives the value LibreNMS really uses (database, config.php and defaults together). Only the closed
list below is read, never a password or a community, and nothing is written.

micasama - GPL-3.0-or-later
"""

from __future__ import annotations

import concurrent.futures as cf
import os
import subprocess
from collections.abc import Iterable

MODULES = ('discovery-protocols', 'fdb-table', 'arp-table', 'vlans', 'stp', 'sensors', 'printer-supplies')
SETTINGS = (*(f'discovery_modules.{m}' for m in MODULES), 'enable_syslog')
PARALLEL = 4
TIMEOUT = 30
VALUES = {'true': True, '1': True, 'false': False, '0': False}


def read(librenms_dir: str, names: Iterable[str] = SETTINGS) -> dict[str, bool]:
    """{setting: on or off}; a setting that is not known, or that LibreNMS does not give, is left out."""
    lnms = os.path.join(librenms_dir, 'lnms')
    if not os.access(lnms, os.X_OK):
        return {}

    def one(name: str) -> tuple[str, bool | None]:
        try:
            r = subprocess.run(
                [lnms, 'config:get', name], cwd=librenms_dir, capture_output=True, text=True, timeout=TIMEOUT
            )
        except (subprocess.TimeoutExpired, OSError):
            return name, None
        return name, VALUES.get(r.stdout.strip().lower()) if r.returncode == 0 else None

    with cf.ThreadPoolExecutor(PARALLEL) as pool:
        return {name: value for name, value in pool.map(one, names) if value is not None}
