#!/usr/bin/env python3
"""check_maintenance.py - laboratory - runs on a real LibreNMS every command of « Paramètres > Maintenance LibreNMS ».

    python3 bench/check_maintenance.py --librenms /opt/librenms --device 1 [--skip fetch_ouis]

To run as the LibreNMS user at each LibreNMS release. A command passes when it started and its result was understood:
a device that is down, or problems found by validate.php, are understood results. Exit status 1: one is not.

micasama - GPL-3.0-or-later
"""

import argparse
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from librepulse.server import maintenance  # noqa: E402

NOT_UNDERSTOOD = ('exit', 'timeout', 'not_started', 'ping_unread', 'fetch_ouis_failed')


def main():
    parser = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    parser.add_argument('--librenms', default='/opt/librenms')
    parser.add_argument('--device', type=int, required=True, help='device_id of a switch')
    parser.add_argument('--skip', nargs='*', default=[], choices=maintenance.COMMANDS)
    args = parser.parse_args()
    failed = False
    for name in maintenance.COMMANDS:
        if name in args.skip:
            print(f'skipped  {name}')
            continue
        cmd = maintenance.command(name, args.librenms, args.device)
        code, raw = maintenance.stream(cmd, args.librenms, lambda out: None)
        text, _ = maintenance.clean(raw)
        state, meaning, values = maintenance.judge(name, code, text)
        bad = meaning in NOT_UNDERSTOOD
        failed |= bad
        print(f'{"FAILED  " if bad else "OK      "} {maintenance.shown(cmd)}: {state}, {meaning} {values or ""}')
        if bad:
            print('\n'.join('    ' + line for line in text.splitlines()[-15:]))
    return 1 if failed else 0


if __name__ == '__main__':
    sys.exit(main())
