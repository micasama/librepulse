"""Command line: python3 -m supervision <command>

    collect --data DIR --state DIR [--config FILE] [--librenms-dir DIR] [--account-file FILE] [--dns-settings FILE]
        One run of the collection engine: reads LibreNMS, writes the documents of the data contract into --data
        (docs/data-contract.md) and its private memory into --state. Exit status: 0 done (anomalies, if any, are in
        anomalies.json), 2 blocking schema, 3 database unreachable or settings unreadable, 4 another run in progress.

    check-schema [--librenms-dir DIR] [--account-file FILE] [--json]
        Connects to the LibreNMS database (read-only) and tells, feature by feature, what works, what is degraded
        and what is off. Exit status: 0 usable (ok or degraded), 2 blocking, 3 database unreachable or settings unreadable.

    desk-map --data DIR [--lang en|fr] [--dry-run] [--librenms-dir DIR] [--account-file FILE]
        Rebuilds the "desk switches" custom map in LibreNMS from switches.json written by `collect` (the only command
        that writes into LibreNMS, and only into its own map: see supervision/outputs/librenms_map.py). The account
        needs SELECT, INSERT, UPDATE, DELETE on custom_maps, custom_map_nodes and custom_map_edges. Exit status:
        0 done, 1 switches.json missing or unreadable, 3 database unreachable, refused change or settings unreadable.

micasama - GPL-3.0-or-later
"""
import argparse
import json
import os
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


def desk_map(args) -> int:
    from .outputs import librenms_map
    path = os.path.join(args.data, 'switches.json')
    try:
        with open(path, encoding='utf-8') as f:
            plan = librenms_map.layout(json.load(f), args.lang)
    except (OSError, ValueError, KeyError, TypeError) as err:
        print(f'{path}: unreadable ({err.__class__.__name__}: {err}); run collect first', file=sys.stderr)
        return 1
    if args.dry_run:
        print(librenms_map.preview(plan))
        return 0
    try:
        conf = settings.load(args.librenms_dir, args.account_file)
        with Database(conf, writable=True) as db:
            done = librenms_map.publish(db, plan)
    except LibreNMSError as err:
        print(f'FATAL {err.code}: {err}', file=sys.stderr)
        return 3
    print(f"map {done['map_id']} \"{plan.name}\" updated: {done['ports']} suspected ports, {done['boxes']} boxes, "
          f"{done['links']} links")
    return 0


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
    m = sub.add_parser('desk-map', help='rebuild the "desk switches" custom map in LibreNMS from switches.json')
    m.add_argument('--data', required=True, help='folder of the documents written by collect')
    m.add_argument('--lang', choices=('en', 'fr'), default='en', help='language of the map (default: en)')
    m.add_argument('--dry-run', action='store_true', help='print the map without changing LibreNMS')
    m.add_argument('--librenms-dir', help='LibreNMS folder holding .env (default: $LIBRENMS_DIR or /opt/librenms)')
    m.add_argument('--account-file', help='database account allowed to change the custom maps, replacing the one of .env')
    args = p.parse_args(argv)
    commands = {'collect': collect, 'check-schema': check_schema, 'desk-map': desk_map}
    return commands[args.command](args)


if __name__ == '__main__':
    sys.exit(main())
