"""lnms.py - LibreNMS commands whose name depends on the version of LibreNMS.

micasama - GPL-3.0-or-later
"""

from __future__ import annotations

import os


def discovery_command(librenms_dir: str, device_id: int, module: str = '') -> list[str]:
    """The discovery of one device, of one module when given. `lnms device:discover` came with LibreNMS 25.12; before,
    `lnms poller:discovery` needs a terminal, so the script it starts is run directly."""
    if os.path.exists(os.path.join(librenms_dir, 'app', 'Console', 'Commands', 'DeviceDiscover.php')):
        cmd = [os.path.join(librenms_dir, 'lnms'), 'device:discover', str(device_id)]
    else:
        cmd = [os.path.join(librenms_dir, 'discovery.php'), '-h', str(device_id)]
    return cmd + (['-m', module] if module else [])
