"""fake_lnms.py - regression bench - stands in for LibreNMS's `lnms` command.

Answers only what the collector asks:
  lnms snmp:walk -i -o values <device_id> <oid>   -> the table recorded by the scenario (BENCH_SNMP json), else nothing
  lnms config:get <name>                           -> its value in BENCH_LIBRENMS_CONFIG (json), else null
Anything else exits with 1. Never touches the network.

micasama - GPL-3.0-or-later
"""

import json
import os
import sys


def main(argv):
    if argv[:1] == ['config:get']:
        settings = json.loads(os.environ.get('BENCH_LIBRENMS_CONFIG') or '{}')
        print(json.dumps(settings.get(argv[1])) if len(argv) > 1 else 'null')
        return 0
    if argv[:1] == ['snmp:walk']:
        args = [a for a in argv[1:] if not a.startswith('-') and a != 'values']
        if len(args) != 2:
            return 1
        dev, oid = args
        with open(os.environ['BENCH_SNMP'], encoding='utf-8') as f:
            answers = json.load(f).get(dev, {})
        out = answers.get(oid.lstrip('.'), '')
        sys.stdout.write(out)
        return 0 if out and 'Timeout' not in out else 1
    return 1


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
