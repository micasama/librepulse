#!/usr/bin/env python3
"""run_legacy.py - regression bench - runs the 2.x collector on the fake LibreNMS and records its outputs.

    python3 bench/run_legacy.py --software <folder of the 2.x software> --out <result folder>

What it does, in a throw-away folder (nothing outside it is read or written, except a dedicated database):
  1. creates the database (MariaDB/MySQL reachable with the `mysql` client: BENCH_DB_ADMIN gives the admin options,
     default: local socket as the current user), loads the official LibreNMS schema subset and the scenario;
  2. builds a fake LibreNMS folder (.env, fake `lnms`), the configuration, the manual corrections and the collector memory;
  3. freezes the clock at scenario.NOW, for Python (clock/sitecustomize.py) and for the database session (SET timestamp);
  4. runs carte_switchs_bureau.py, then collecte_switchs.py --tous;
  5. writes the outputs, normalised (sorted keys, indented, temporary paths replaced), into --out.

Requires: python3, a MariaDB (or MySQL) server and the mysql client.
micasama - GPL-3.0-or-later
"""

import argparse
import glob
import json
import os
import shlex
import shutil
import subprocess
import sys
import tempfile

BENCH = os.path.dirname(os.path.abspath(__file__))
sys.dont_write_bytecode = True
sys.path.insert(0, BENCH)
import scenario  # noqa: E402

DB_NAME = 'bench_librenms'
DB_USER, DB_PASS = 'bench', 'bench-only-password'
# outputs that depend on the machine running the bench, not on the data: not recorded
MACHINE_DEPENDENT = {'services.json', 'ssl.json'}


def admin(sql, database=None, *options):
    cmd = (
        ['mysql'] + shlex.split(os.environ.get('BENCH_DB_ADMIN', '')) + list(options) + ([database] if database else [])
    )
    r = subprocess.run(cmd, input=sql, capture_output=True, text=True)
    if r.returncode:
        sys.exit(f'database: {r.stderr.strip()}')
    return r.stdout


def create_database(sc):
    admin(
        f"DROP DATABASE IF EXISTS {DB_NAME}; CREATE DATABASE {DB_NAME} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"
        f"CREATE USER IF NOT EXISTS '{DB_USER}'@'localhost' IDENTIFIED BY '{DB_PASS}';"
        f"GRANT SELECT, INSERT, UPDATE, DELETE ON {DB_NAME}.* TO '{DB_USER}'@'localhost'; FLUSH PRIVILEGES;"
    )
    for f in ('librenms-schema.sql', 'librenms-patch.sql'):
        with open(os.path.join(BENCH, 'schema', f), encoding='utf-8') as fh:
            admin(fh.read(), DB_NAME)
    admin(sc.db.sql(), DB_NAME)


def prepare(root, sc):
    lnms_dir, etat, public, home = (os.path.join(root, x) for x in ('librenms', 'etat', 'public', 'home'))
    for d in (lnms_dir, etat, os.path.join(public, 'donnees'), home, os.path.join(root, 'logs')):
        os.makedirs(d)
    with open(os.path.join(lnms_dir, '.env'), 'w', encoding='utf-8') as f:
        f.write(
            f'DB_HOST=localhost\nDB_DATABASE={DB_NAME}\nDB_USERNAME={DB_USER}\nDB_PASSWORD={DB_PASS}\n'
            'APP_URL=https://librenms.example.net\n'
        )
    lnms = os.path.join(lnms_dir, 'lnms')
    with open(lnms, 'w', encoding='utf-8') as f:
        f.write(
            f'#!/bin/sh\nexec {shlex.quote(sys.executable)} -I {shlex.quote(os.path.join(BENCH, "fake_lnms.py"))} "$@"\n'
        )
    os.chmod(lnms, 0o755)
    with open(os.path.join(root, 'snmp.json'), 'w', encoding='utf-8') as f:
        json.dump(sc.snmp, f)
    with open(os.path.join(root, 'supervision.conf'), 'w', encoding='utf-8') as f:
        f.write(sc.config())
    with open(os.path.join(public, 'donnees', 'appareils_manuels.json'), 'w', encoding='utf-8') as f:
        json.dump(sc.manual(), f, ensure_ascii=False)
    for name, data in sc.state_files().items():
        with open(os.path.join(etat, name), 'w', encoding='utf-8') as f:
            json.dump(data, f)
    # the daily backup is out of scope: marked as deleted for the day, so the collector skips it
    with open(os.path.join(etat, 'sauvegardes_supprimees'), 'w', encoding='utf-8') as f:
        f.write(scenario.NOW.date().isoformat() + '\n')
    # database session clock frozen too (NOW(), UNIX_TIMESTAMP()), UTC
    with open(os.path.join(home, '.my.cnf'), 'w', encoding='utf-8') as f:
        f.write(f"[mysql]\ninit-command=\"SET time_zone='+00:00', timestamp={scenario.NOW_TS}\"\n")
    return dict(
        PATH=os.environ.get('PATH', '/usr/bin:/bin'),
        HOME=home,
        LANG='C.UTF-8',
        TZ='UTC',
        PYTHONPATH=os.path.join(BENCH, 'clock'),
        BENCH_NOW=str(scenario.NOW_TS),
        LIBRENMS_DIR=lnms_dir,
        SUPERVISION_CONF=os.path.join(root, 'supervision.conf'),
        SUPERVISION_BASE=os.path.join(root, 'no-base.conf'),
        SUPERVISION_ETAT=etat,
        SUPERVISION_PUBLIC=public,
        SUPERVISION_JOURNAUX=os.path.join(root, 'logs'),
        BENCH_SNMP=os.path.join(root, 'snmp.json'),
        PYTHONDONTWRITEBYTECODE='1',
    )


def run(software, env, root):
    log = []
    for cmd in (['carte_switchs_bureau.py'], ['collecte_switchs.py', '--tous']):
        script = os.path.join(software, 'outils', cmd[0])
        r = subprocess.run(
            [sys.executable, script] + cmd[1:], env=env, cwd=root, capture_output=True, text=True, timeout=600
        )
        log.append(f'$ {" ".join(cmd)}  (exit {r.returncode})\n{r.stdout}{r.stderr}')
    return '\n'.join(log)


def normalise(obj, root):
    if isinstance(obj, dict):
        return {k: normalise(v, root) for k, v in obj.items()}
    if isinstance(obj, list):
        return [normalise(v, root) for v in obj]
    if isinstance(obj, str):
        return obj.replace(root, '<ROOT>')
    return obj


def dump(path, obj):
    with open(path, 'w', encoding='utf-8') as f:
        json.dump(obj, f, ensure_ascii=False, sort_keys=True, indent=1)
        f.write('\n')


def collect(root, out):
    os.makedirs(os.path.join(out, 'donnees'), exist_ok=True)
    os.makedirs(os.path.join(out, 'etat'), exist_ok=True)
    files = []
    for sub in ('public/donnees', 'etat'):
        for p in sorted(glob.glob(os.path.join(root, sub, '*.json'))):
            name = os.path.basename(p)
            if name in MACHINE_DEPENDENT:
                continue
            dest = os.path.join(out, 'donnees' if sub.startswith('public') else 'etat', name)
            with open(p, encoding='utf-8') as fh:
                dump(dest, normalise(json.load(fh), root))
            files.append(os.path.relpath(dest, out))
    # what carte_switchs_bureau.py wrote into LibreNMS (custom map)
    dump(os.path.join(out, 'librenms_custom_map.json'), custom_map())
    files.append('librenms_custom_map.json')
    return files


def custom_map():
    """The custom maps of the bench database: names, boxes and links, in creation order."""
    q = (
        "SELECT JSON_OBJECT('maps', (SELECT JSON_ARRAYAGG(JSON_OBJECT('name', name, 'menu_group', menu_group)) FROM custom_maps),"
        " 'nodes', (SELECT JSON_ARRAYAGG(JSON_OBJECT('device_id', device_id, 'label', label, 'x', x_pos, 'y', y_pos,"
        " 'bg', colour_bg)) FROM (SELECT * FROM custom_map_nodes ORDER BY custom_map_node_id) n),"
        " 'edges', (SELECT JSON_ARRAYAGG(JSON_OBJECT('port_id', port_id, 'x', mid_x, 'y', mid_y))"
        " FROM (SELECT * FROM custom_map_edges ORDER BY custom_map_edge_id) e))"
    )
    return json.loads(admin(q + ';', DB_NAME, '-N', '--raw'))


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--software', required=True, help='folder of the 2.x software (contains outils/)')
    ap.add_argument('--out', required=True, help='result folder (replaced)')
    ap.add_argument('--keep', action='store_true', help='keep the temporary folder (printed)')
    a = ap.parse_args()
    software = os.path.abspath(a.software)
    sc = scenario.build()
    create_database(sc)
    root = tempfile.mkdtemp(prefix='bench-')
    env = prepare(root, sc)
    log = run(software, env, root)
    out = os.path.abspath(a.out)
    shutil.rmtree(out, ignore_errors=True)
    files = collect(root, out)
    with open(os.path.join(out, 'run.log'), 'w', encoding='utf-8') as f:
        f.write(log.replace(root, '<ROOT>'))
    print(f'{len(files)} files -> {out}')
    if a.keep:
        print(f'temporary folder kept: {root}')
    else:
        shutil.rmtree(root, ignore_errors=True)


if __name__ == '__main__':
    main()
