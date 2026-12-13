"""Command line: python3 -m supervision <command>

    collect --data DIR --state DIR [--config FILE] [--librenms-dir DIR] [--account-file FILE] [--dns-settings FILE]
        One run of the collection engine: reads LibreNMS, writes the documents of the data contract into --data
        (docs/data-contract.md) and its private memory into --state. Exit status: 0 done (anomalies, if any, are in
        anomalies.json), 2 blocking schema, 3 database unreachable or settings unreadable, 4 another run in progress.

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


def collect(args) -> int:
    from .collector import Options, run
    code = run(Options(data_dir=args.data, state_dir=args.state, config_file=args.config, librenms_dir=args.librenms_dir,
                       account_file=args.account_file, dns_settings_file=args.dns_settings, echo=args.verbose))
    if code == 4:
        print('another collection is running: nothing done', file=sys.stderr)
    return code


def main(argv=None) -> int:
    p = argparse.ArgumentParser(prog='python3 -m supervision')
    sub = p.add_subparsers(dest='command', required=True)
    r = sub.add_parser('collect', help='one run of the collection engine')
    r.add_argument('--data', required=True, help='folder of the documents read by the interface')
    r.add_argument('--state', required=True, help='private folder of the engine (memory between runs, lock)')
    r.add_argument('--config', help='settings of the engine (KEY = VALUE file, see supervision/config.py)')
    r.add_argument('--librenms-dir', help='LibreNMS folder holding .env and lnms (default: $LIBRENMS_DIR or /opt/librenms)')
    r.add_argument('--account-file', help='read-only database account (DB_USERNAME, DB_PASSWORD) replacing the one of .env')
    r.add_argument('--dns-settings', help='DNS server per network (JSON: servers, networks)')
    r.add_argument('--verbose', action='store_true', help='print anomalies as they happen')
    c = sub.add_parser('check-schema', help='check the LibreNMS database against what the software reads')
    c.add_argument('--librenms-dir', help='LibreNMS folder holding .env (default: $LIBRENMS_DIR or /opt/librenms)')
    c.add_argument('--account-file', help='read-only database account (DB_USERNAME, DB_PASSWORD) replacing the one of .env')
    c.add_argument('--json', action='store_true', help='print the report as JSON (data contract: schema document)')
    args = p.parse_args(argv)
    return collect(args) if args.command == 'collect' else check_schema(args)


if __name__ == '__main__':
    sys.exit(main())
