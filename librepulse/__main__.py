"""Command line: python3 -m librepulse <command>

Every command takes --config FILE (the settings, librepulse/config.py): folders, LibreNMS folder and database
account then come from it (an installed server: --config /etc/librepulse/librepulse.conf). Options given on the
command line win over the settings.

    collect [--config FILE] [--quick] [--progress]
            [--data DIR] [--state DIR] [--librenms-dir DIR] [--account-file FILE] [--dns-settings FILE]
        One run of the collection engine: reads LibreNMS, writes the documents of the data contract into --data
        (docs/data-contract.md) and its private memory into --state. --quick leaves the slow readings (PoE by SNMP,
        most DNS names) to the next run. Exit status: 0 done (anomalies, if any, are in
        anomalies.json), 2 blocking schema, 3 database unreachable or settings unreadable, 4 another run in progress.

    check-schema [--librenms-dir DIR] [--account-file FILE] [--json]
        Connects to the LibreNMS database (read-only) and tells, feature by feature, what works, what is degraded
        and what is off. Exit status: 0 usable (ok or degraded), 2 blocking, 3 database unreachable or settings unreadable.

    desk-map --data DIR [--lang en|fr] [--dry-run] [--librenms-dir DIR] [--account-file FILE]
        Rebuilds the "desk switches" custom map in LibreNMS from switches.json written by `collect` (the only command
        that writes into LibreNMS, only when DESK_MAP = yes in the settings, and only into its own map: see
        librepulse/outputs/librenms_map.py). The account needs SELECT, INSERT, UPDATE, DELETE on custom_maps,
        custom_map_nodes and custom_map_edges. Exit status: 0 done, 1 switches.json missing or unreadable,
        3 database unreachable, refused change or settings unreadable.

    tasks --config FILE
        Every minute, as the LibreNMS user: requests left by the interface, daily backup, certificate check, then the
        `server` document (librepulse/server/tasks.py). Exit status: 0 done, 4 another run in progress.

    news --config FILE
        Every minute, as the LibreNMS user: once an hour, reads the public security alerts and technology news, then
        writes the `news` document (librepulse/server/news.py). Exit status: 0 done, 4 another run in progress.

    watch-loops --config FILE
        Every minute, as the LibreNMS user: while a loop lasts, reads the broadcast of the ports it goes through every 15
        seconds (SNMP through `lnms snmp:get`) and writes the `loop_live` document (librepulse/server/loop_watch.py).
        Exit status: 0 done or no loop, 3 LibreNMS cannot be read, 4 another run in progress.

    restarts --config FILE
        Every minute, as root: service restarts, system logs and update of LibrePulse asked by an administrator, and
        nothing else (librepulse/server/restarts.py, update.py). Exit status: 0 done, 4 another run in progress.

    import-settings FILE --config FILE
        Loads the settings exported from version 2.10 by tools/export-2.10.py (install.sh --import). Exit status: 0 done,
        1 file unreadable or not an export.

micasama - GPL-3.0-or-later
"""

import argparse
import json
import os
import sys
import time

from . import CONTRACT_VERSION
from . import config as configuration
from .anomalies import AnomalyLog
from .librenms import Database, LibreNMSError, check, settings


def settings_of(args):
    """EngineConfig of --config (defaults without it), with the command line options written over its paths."""
    conf = configuration.load(getattr(args, 'config', None), AnomalyLog())
    p = conf.paths
    for option, key in (
        ('data', 'DATA_DIR'),
        ('state', 'STATE_DIR'),
        ('librenms_dir', 'LIBRENMS_DIR'),
        ('account_file', 'ACCOUNT_FILE'),
    ):
        if getattr(args, option, None):
            p[key] = getattr(args, option)
    if getattr(args, 'config', None):
        for option, key in (
            ('data', 'DATA_DIR'),
            ('state', 'STATE_DIR'),
            ('librenms_dir', 'LIBRENMS_DIR'),
            ('account_file', 'ACCOUNT_FILE'),
        ):
            if hasattr(args, option) and not getattr(args, option):
                setattr(args, option, p[key])
    return conf


def check_schema(args) -> int:
    settings_of(args)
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
        print(
            json.dumps(
                dict(contract_version=CONTRACT_VERSION, schema=report.to_dict(), anomalies=log.to_list()),
                indent=1,
                ensure_ascii=False,
            )
        )
    else:
        print(f'Settings: {conf.source} -> {conf.describe()}')
        print(report.text())
    return 2 if report.status == 'blocking' else 0


def collect(args) -> int:
    from .collector import Options, run

    paths = settings_of(args).paths
    if not args.data or not args.state:
        print('collect needs --data and --state, or --config', file=sys.stderr)
        return 1
    if args.config and not args.dns_settings:
        args.dns_settings = os.path.join(args.data, 'dns-settings.json')
    code = run(
        Options(
            data_dir=args.data,
            state_dir=args.state,
            config_file=args.config,
            librenms_dir=args.librenms_dir,
            account_file=args.account_file,
            dns_settings_file=args.dns_settings,
            users_dir=paths['USERS_DIR'] if args.config else None,
            echo=args.verbose,
            quick=args.quick,
            progress=(lambda text: print(text, flush=True)) if args.progress else lambda text: None,
        )
    )
    if code == 4:
        print('another collection is running: nothing done', file=sys.stderr)
    return code


def desk_map(args) -> int:
    from .anomalies import AnomalyLog
    from .outputs import librenms_map
    from .sources import inputs

    engine_conf = settings_of(args)
    if args.config and not engine_conf.desk_map and not args.dry_run:
        print(
            'desk-map: turned off (DESK_MAP = no), nothing written in LibreNMS; sudo ./install.sh --desk-map turns it on'
        )
        return 0
    if not args.data:
        print('desk-map needs --data, or --config', file=sys.stderr)
        return 1
    path = os.path.join(args.data, 'switches.json')
    verdicts = inputs.desk_verdicts(os.path.join(args.data, 'settings.json'), AnomalyLog())
    try:
        with open(path, encoding='utf-8') as f:
            plan = librenms_map.layout(json.load(f), args.lang, verdicts)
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
    print(
        f"map {done['map_id']} \"{plan.name}\" updated: {done['ports']} suspected ports, {done['boxes']} boxes, "
        f"{done['links']} links"
    )
    if args.config:  # seen by the `server` document (check desk_map)
        from .server import files

        try:
            files.write_json(
                os.path.join(engine_conf.paths['STATE_DIR'], 'desk-map.json'), dict(done, at=int(time.time()))
            )
        except OSError as err:
            print(f'state not written: {err}', file=sys.stderr)
    return 0


def tasks(args) -> int:
    from .server import tasks as server_tasks

    conf = settings_of(args)
    code = server_tasks.run(server_tasks.Context(conf=conf, config_file=args.config))
    if code == 4:
        print('another tasks run is in progress: nothing done', file=sys.stderr)
    return code


def news(args) -> int:
    from .server import news as server_news

    return server_news.run(server_news.Context(conf=settings_of(args)))


def watch_loops(args) -> int:
    from .server import loop_watch

    return loop_watch.run(loop_watch.Context(conf=settings_of(args)))


def import_settings(args) -> int:
    from .server import settings_import

    conf = settings_of(args)
    try:
        done, warnings = settings_import.run(args.file, args.config, conf.paths)
    except (OSError, ValueError) as err:
        print(f'{args.file}: {err}', file=sys.stderr)
        return 1
    for w in warnings:
        print(f'warning: {w}')
    for d in done:
        print(f'imported: {d}')
    return 0


def restarts(args) -> int:
    from .server import restarts as server_restarts
    from .server import update as server_update

    if os.geteuid() != 0:
        print('restarts must run as root (it is the only command that does)', file=sys.stderr)
        return 1
    conf = settings_of(args)
    code = server_restarts.run(conf)
    server_update.run(server_update.Context(conf=conf))  # last: it may take minutes, under its own lock
    return code


def main(argv=None) -> int:
    p = argparse.ArgumentParser(prog='python3 -m librepulse')
    sub = p.add_subparsers(dest='command', required=True)
    r = sub.add_parser('collect', help='one run of the collection engine')
    r.add_argument('--data', help='folder of the documents read by the interface (default: DATA_DIR of --config)')
    r.add_argument('--state', help='private folder of the engine (memory between runs, lock; default: STATE_DIR)')
    r.add_argument('--config', help='settings of the engine (KEY = VALUE file, see librepulse/config.py)')
    r.add_argument(
        '--librenms-dir', help='LibreNMS folder holding .env and lnms (default: $LIBRENMS_DIR or /opt/librenms)'
    )
    r.add_argument(
        '--account-file', help='read-only database account (DB_USERNAME, DB_PASSWORD) replacing the one of .env'
    )
    r.add_argument('--dns-settings', help='DNS server per network (JSON: servers, networks)')
    r.add_argument(
        '--quick',
        action='store_true',
        help='leaves the PoE readings and most DNS questions to the next runs (install.sh)',
    )
    r.add_argument('--progress', action='store_true', help='print each step')
    r.add_argument('--verbose', action='store_true', help='print anomalies as they happen')
    c = sub.add_parser('check-schema', help='check the LibreNMS database against what the software reads')
    c.add_argument('--config', help='settings (LIBRENMS_DIR, ACCOUNT_FILE)')
    c.add_argument('--librenms-dir', help='LibreNMS folder holding .env (default: $LIBRENMS_DIR or /opt/librenms)')
    c.add_argument(
        '--account-file', help='read-only database account (DB_USERNAME, DB_PASSWORD) replacing the one of .env'
    )
    c.add_argument('--json', action='store_true', help='print the report as JSON (data contract: schema document)')
    m = sub.add_parser('desk-map', help='rebuild the "desk switches" custom map in LibreNMS from switches.json')
    m.add_argument('--config', help='settings (DATA_DIR, STATE_DIR, LIBRENMS_DIR, ACCOUNT_FILE)')
    m.add_argument('--data', help='folder of the documents written by collect (default: DATA_DIR of --config)')
    m.add_argument('--lang', choices=('en', 'fr'), default='en', help='language of the map (default: en)')
    m.add_argument('--dry-run', action='store_true', help='print the map without changing LibreNMS')
    m.add_argument('--librenms-dir', help='LibreNMS folder holding .env (default: $LIBRENMS_DIR or /opt/librenms)')
    m.add_argument(
        '--account-file', help='database account allowed to change the custom maps, replacing the one of .env'
    )
    t = sub.add_parser('tasks', help='every minute, LibreNMS user: requests of the interface, backup, server document')
    t.add_argument('--config', required=True, help='settings file')
    t = sub.add_parser('news', help='every minute, LibreNMS user: security alerts and technology news, once an hour')
    t.add_argument('--config', required=True, help='settings file')
    t = sub.add_parser('watch-loops', help='every minute, LibreNMS user: follows a loop closely while it lasts')
    t.add_argument('--config', required=True, help='settings file')
    t = sub.add_parser('restarts', help='every minute, root: service restarts asked by an administrator')
    t.add_argument('--config', required=True, help='settings file')
    t = sub.add_parser('import-settings', help='load the settings exported from version 2.10 (tools/export-2.10.py)')
    t.add_argument('file', help='file written by tools/export-2.10.py')
    t.add_argument('--config', required=True, help='settings file to complete')
    args = p.parse_args(argv)
    commands = {
        'import-settings': import_settings,
        'collect': collect,
        'check-schema': check_schema,
        'desk-map': desk_map,
        'tasks': tasks,
        'news': news,
        'watch-loops': watch_loops,
        'restarts': restarts,
    }
    return commands[args.command](args)


if __name__ == '__main__':
    sys.exit(main())
