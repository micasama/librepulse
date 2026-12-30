#!/usr/bin/env python3
"""run_engine.py - regression bench - runs the new collection engine (package librepulse/) on the fake LibreNMS.

    python3 bench/run_engine.py --out <result folder> [--keep]

Same dataset, same frozen clock and same fake `lnms` as run_legacy.py; the settings, manual corrections and memory
of the scenario are given in the engine's own formats (English configuration keys, corrections document, memory
files). Reverse DNS never leaves the machine: addresses missing from the cache get no name, as on the bench of 2.10.1.

Writes into --out: data/ (documents of the data contract, normalised: sorted keys, indented) and state/ (memory).
Then: python3 bench/translate_legacy.py bench/reference-2.10.1 /tmp/ref1 && python3 bench/compare_engine.py ...
(see bench/README.md).

micasama - GPL-3.0-or-later
"""

import argparse
import glob
import json
import os
import shutil
import sys
import tempfile

BENCH = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(BENCH)
sys.dont_write_bytecode = True
sys.path[:0] = [BENCH, ROOT]

import run_legacy  # noqa: E402
import scenario  # noqa: E402
import scenario_campus  # noqa: E402
import scenario_loop  # noqa: E402
from legacy_codes import DEVICE_TYPES  # noqa: E402

from librepulse.collector import Options, run  # noqa: E402
from librepulse.librenms import Database, settings  # noqa: E402
from librepulse.outputs import librenms_map  # noqa: E402

SCENARIOS = {'reference': scenario.build, 'campus': scenario_campus.Campus, 'loop': scenario_loop.Loop}
LEGACY_KEYS = {
    'ORGANISATION': 'ORGANISATION',
    'ENTITE': 'ENTITY',
    'MOTIF_NOM': 'NAMING_PATTERN',
    'CONSTRUCTEUR_TYPE': 'VENDOR_TYPE',
    'POE': 'POE',
    'POE_MINUTES': 'POE_MINUTES',
    'MOTS_CRITIQUES': 'WATCH_KEYWORDS',
    'VOISINS_NON_RESEAU': 'END_DEVICE_NEIGHBOURS',
}


def engine_config(legacy_text):
    """The scenario's 2.x configuration in the engine's keys (types and yes/no translated)."""
    out = ['# regression bench configuration (generic, invented), engine keys']
    for line in legacy_text.splitlines():
        if '=' not in line or line.lstrip().startswith('#'):
            continue
        key, value = (x.strip() for x in line.split('=', 1))
        if key not in LEGACY_KEYS:
            continue
        if key in ('MOTIF_NOM', 'CONSTRUCTEUR_TYPE'):
            left, _, t = value.rpartition(':')
            value = f'{left.strip()} : {DEVICE_TYPES.get(t.strip(), t.strip())}'
        if key == 'POE':
            value = {'oui': 'yes', 'non': 'no'}.get(value.lower(), value)
        out.append(f'{LEGACY_KEYS[key]} = {value}')
    return '\n'.join(out) + '\n'


def corrections(manual):
    return dict(
        contract_version='1.1.0',
        document='corrections',
        generated_at=scenario.NOW_TS,
        devices={
            m: dict(name=v.get('n', ''), type=DEVICE_TYPES.get(v.get('t'))) for m, v in manual['appareils'].items()
        },
        naming_patterns={k: DEVICE_TYPES[v] for k, v in manual['motifs'].items()},
    )


def memory(sc):
    """The scenario's 2.x memory files in the engine's formats."""
    ids = {d['sysName']: d['device_id'] for d in sc.db.rows['devices']}
    legacy = sc.state_files()
    out = {
        'arp.json': legacy.get('memoire_arp.json', {}),
        'dns-cache.json': legacy.get('cache_dns.json', {}),
        'port-activity.json': legacy.get('activite_ports.json', {}),
    }
    out['ap-places.json'] = {
        ip: dict(device_id=ids[e[0]], switch=e[1], port_id=int(e[3]), port=e[2], last_seen=e[4])
        for ip, e in legacy.get('bornes_lieux.json', {}).items()
    }
    out['loops.json'] = sc.loops_memory() if hasattr(sc, 'loops_memory') else {}
    out['programs.json'] = sc.programs_memory() if hasattr(sc, 'watched') else {}
    out['neighbours.json'] = {str(ids[k]): v for k, v in legacy.get('voisins.json', {}).items()}
    return out


def dump(path, obj):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'w', encoding='utf-8') as f:
        json.dump(obj, f, ensure_ascii=False, sort_keys=True, indent=1)
        f.write('\n')


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--out', required=True, help='result folder (replaced)')
    ap.add_argument(
        '--scenario', choices=SCENARIOS, default='reference', help='campus: other brands; loop: a broadcast storm'
    )
    ap.add_argument('--keep', action='store_true', help='keep the temporary folder (printed)')
    ap.add_argument(
        '--desk-map',
        choices=('en', 'fr'),
        help='then rebuild the desk switches map in the bench database (librepulse desk-map) and dump it',
    )
    ap.add_argument('--damage', help='SQL run on the bench database before the engine (degraded schema tests)')
    a = ap.parse_args()
    sc = SCENARIOS[a.scenario]()
    run_legacy.create_database(sc)
    if a.damage:
        run_legacy.admin(a.damage, run_legacy.DB_NAME)
    root = tempfile.mkdtemp(prefix='bench-engine-')
    env = run_legacy.prepare(root, sc)  # fake LibreNMS folder (.env, lnms), SNMP answers
    data, state = os.path.join(root, 'data'), os.path.join(root, 'state')
    os.makedirs(data)
    with open(os.path.join(root, 'engine.conf'), 'w', encoding='utf-8') as f:
        f.write(engine_config(sc.config()))
    dump(os.path.join(data, 'corrections.json'), corrections(sc.manual()))
    if hasattr(sc, 'watched'):
        head = dict(contract_version='1.9.0', document='program_settings', generated_at=scenario.NOW_TS)
        dump(os.path.join(data, 'program-settings.json'), head | dict(machines=sc.program_settings()))
    for name, content in memory(sc).items():
        dump(os.path.join(state, name), content)
    os.environ.update(BENCH_SNMP=env['BENCH_SNMP'], TZ='UTC')
    code = run(
        Options(
            data_dir=data,
            state_dir=state,
            config_file=os.path.join(root, 'engine.conf'),
            librenms_dir=env['LIBRENMS_DIR'],
            db_options=dict(session_timestamp=scenario.NOW_TS, time_zone='+00:00'),
            clock=lambda: scenario.NOW_TS,
            dns_lookup=lambda ip, server: '',
            dns_budget=10,
        )
    )
    out = os.path.abspath(a.out)
    shutil.rmtree(out, ignore_errors=True)
    n = 0
    if a.desk_map and code == 0:
        with open(os.path.join(data, 'switches.json'), encoding='utf-8') as f:
            plan = librenms_map.layout(json.load(f), a.desk_map)
        conf = settings.load(env['LIBRENMS_DIR'], None)
        with Database(conf, writable=True, session_timestamp=scenario.NOW_TS, time_zone='+00:00') as db:
            librenms_map.publish(db, plan)
        dump(os.path.join(out, 'librenms_custom_map.json'), run_legacy.custom_map())
        n += 1
    for sub in ('data', 'state'):
        for p in sorted(glob.glob(os.path.join(root, sub, '**', '*.json'), recursive=True)):
            with open(p, encoding='utf-8') as f:
                content = json.load(f)
            dump(os.path.join(out, sub, os.path.relpath(p, os.path.join(root, sub))), content)
            n += 1
    print(f'exit {code}, {n} files -> {out}')
    if a.keep:
        print(f'temporary folder kept: {root}')
    else:
        shutil.rmtree(root, ignore_errors=True)
    return code


if __name__ == '__main__':
    sys.exit(main())
