"""Command line: python3 -m supervision <command>

    check-schema [--librenms-dir DIR] [--account-file FILE] [--json]
        Connects to the LibreNMS database (read-only) and tells, feature by feature, what works, what is degraded
        and what is off. Exit status: 0 usable (ok or degraded), 2 blocking, 3 database unreachable or settings unreadable.

micasama - GPL-3.0-or-later
"""
import argparse
import json
import sys

from . import CONTRACT_VERSION
from .anomalies import AnomalyLog
from .librenms import Database, LibreNMSError, check, settings


def check_schema(args) -> int:
    log = AnomalyLog()
    try:
        conf = settings.load(args.librenms_dir, args.account_file)
        with Database(conf) as db:
            report = check(db)
    except LibreNMSError as err:
        log.fatal(err.code, str(err), source='librenms.db')
        if args.json:
            print(json.dumps(dict(contract_version=CONTRACT_VERSION, schema=None, anomalies=log.to_list()), indent=1))
        else:
            print(f'FATAL {err.code}: {err}', file=sys.stderr)
        return 3
    report.record(log)
    if args.json:
        print(json.dumps(dict(contract_version=CONTRACT_VERSION, schema=report.to_dict(), anomalies=log.to_list()),
                         indent=1, ensure_ascii=False))
    else:
        print(f'Settings: {conf.source} -> {conf.describe()}')
        print(report.text())
    return 2 if report.status == 'blocking' else 0


def main(argv=None) -> int:
    p = argparse.ArgumentParser(prog='python3 -m supervision')
    sub = p.add_subparsers(dest='command', required=True)
    c = sub.add_parser('check-schema', help='check the LibreNMS database against what the software reads')
    c.add_argument('--librenms-dir', help='LibreNMS folder holding .env (default: $LIBRENMS_DIR or /opt/librenms)')
    c.add_argument('--account-file', help='read-only database account (DB_USERNAME, DB_PASSWORD) replacing the one of .env')
    c.add_argument('--json', action='store_true', help='print the report as JSON (data contract: schema document)')
    args = p.parse_args(argv)
    return check_schema(args)


if __name__ == '__main__':
    sys.exit(main())
