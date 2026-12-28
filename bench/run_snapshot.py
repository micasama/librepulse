#!/usr/bin/env python3
"""run_snapshot.py - regression bench - runs the engine on an anonymised copy of a real network.

    python3 bench/run_snapshot.py --snapshot FILE --out <result folder> [--forbidden WORDS] [--keep]

FILE comes from tools/anonymised-snapshot.py export, run on a real LibreNMS server. It is private: keep it out of
the repository (the bench never copies it there). Steps:
  1. the snapshot is checked again (no private address outside 10.98.0.0/15, no mail, no picture, none of the words of
     --forbidden, default tests/mots_interdits.local when present); nothing is loaded if the check fails;
  2. its tables are loaded in a bench database (bench_snapshot) with the bench schema of LibreNMS (schema/);
  3. the engine runs on it, clock frozen at the time of the copy, with the settings, corrections and memory of the
     copy, no SNMP and no DNS (the memory of the copy answers);
  4. the outputs are written to --out (data/, state/) with checks.json: what a real network brings out
     (neighbours seen on a faceplate but not drawn on the map, LibreNMS links not drawn, anomalies by code,
     documents that do not follow the data contract); with --baseline, the lines of an earlier run that are no longer
     drawn (none may disappear: exit 3).

See them with: python3 bench/serve_ui.py --data <out>/data

micasama - GPL-3.0-or-later
"""

import argparse
import glob
import importlib.util
import json
import os
import shlex
import shutil
import sys
import tempfile

BENCH = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(BENCH)
sys.dont_write_bytecode = True
sys.path[:0] = [BENCH, ROOT]

import run_legacy  # noqa: E402

from librepulse.collector import Options, run  # noqa: E402

DB_NAME = 'bench_snapshot'


def snapshot_tool():
    spec = importlib.util.spec_from_file_location(
        'anonymised_snapshot', os.path.join(ROOT, 'tools', 'anonymised-snapshot.py')
    )
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def sql_value(v):
    if v is None:
        return 'NULL'
    if isinstance(v, bool):
        return '1' if v else '0'
    if isinstance(v, (int, float)):
        return repr(v)
    if isinstance(v, dict) and 'ip' in v:
        return f'INET6_ATON({sql_value(v["ip"])})'
    s = str(v)
    for a, b in (('\\', '\\\\'), ("'", "\\'"), ('\0', '\\0'), ('\n', '\\n'), ('\r', '\\r'), ('\x1a', '\\Z')):
        s = s.replace(a, b)
    return f"'{s}'"


def bench_columns():
    out = run_legacy.admin(
        f"SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = '{DB_NAME}'",
        None,
        '-N',
        '-B',
    )
    cols = {}
    for line in out.splitlines():
        t, c = line.split('\t')
        cols.setdefault(t, set()).add(c)
    return cols


def load_database(snap):
    run_legacy.admin(
        f'DROP DATABASE IF EXISTS {DB_NAME}; CREATE DATABASE {DB_NAME} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;'
        f"CREATE USER IF NOT EXISTS '{run_legacy.DB_USER}'@'localhost' IDENTIFIED BY '{run_legacy.DB_PASS}';"
        f"GRANT SELECT, INSERT, UPDATE, DELETE ON {DB_NAME}.* TO '{run_legacy.DB_USER}'@'localhost'; FLUSH PRIVILEGES;"
    )
    for f in ('librenms-schema.sql', 'librenms-patch.sql'):
        with open(os.path.join(BENCH, 'schema', f), encoding='utf-8') as fh:
            run_legacy.admin(fh.read(), DB_NAME)
    have = bench_columns()
    report = {}
    with tempfile.NamedTemporaryFile('w', suffix='.sql', delete=False, encoding='utf-8') as f:
        path = f.name
        f.write(f"SET FOREIGN_KEY_CHECKS=0; SET sql_mode=''; SET time_zone='{snap['time_zone']}';\n")
        for table, d in snap['tables'].items():
            if table not in have:
                report[table] = 'not in the bench schema'
                continue
            idx = [i for i, c in enumerate(d['columns']) if c in have[table]]
            if not idx:
                continue
            cols = ', '.join(f'`{d["columns"][i]}`' for i in idx)
            rows = d['rows']
            for start in range(0, len(rows), 500):
                values = ',\n'.join(
                    '(' + ', '.join(sql_value(r[i]) for i in idx) + ')' for r in rows[start : start + 500]
                )
                f.write(f'INSERT INTO `{table}` ({cols}) VALUES\n{values};\n')
            left = sorted(set(d['columns']) - have[table])
            report[table] = f'{len(rows)} rows' + (
                f', columns not in the bench schema: {", ".join(left)}' if left else ''
            )
    try:
        with open(path, encoding='utf-8') as fh:
            run_legacy.admin(fh.read(), DB_NAME)
    finally:
        os.unlink(path)
    return report


def prepare(root, snap):
    lnms_dir = os.path.join(root, 'librenms')
    os.makedirs(lnms_dir)
    with open(os.path.join(lnms_dir, '.env'), 'w', encoding='utf-8') as f:
        f.write(
            f'DB_HOST=localhost\nDB_DATABASE={DB_NAME}\nDB_USERNAME={run_legacy.DB_USER}\n'
            f'DB_PASSWORD={run_legacy.DB_PASS}\nAPP_URL=https://librenms.example.net\n'
        )
    lnms = os.path.join(lnms_dir, 'lnms')
    with open(lnms, 'w', encoding='utf-8') as f:
        f.write(
            f'#!/bin/sh\nexec {shlex.quote(sys.executable)} -I {shlex.quote(os.path.join(BENCH, "fake_lnms.py"))} "$@"\n'
        )
    os.chmod(lnms, 0o755)
    snmp = os.path.join(root, 'snmp.json')
    with open(snmp, 'w', encoding='utf-8') as f:
        f.write('{}')
    with open(os.path.join(root, 'engine.conf'), 'w', encoding='utf-8') as f:
        f.write('# anonymised copy of a real network\n' + snap.get('librepulse_conf', ''))
    for sub, files in (('data', snap.get('data', {})), ('state', snap.get('state', {}))):
        os.makedirs(os.path.join(root, sub), exist_ok=True)
        for name, content in files.items():
            with open(os.path.join(root, sub, os.path.basename(name)), 'w', encoding='utf-8') as f:
                json.dump(content, f, ensure_ascii=False)
    return lnms_dir, snmp


# ---------------------------------------------------------------------------------------------------------------------
# What a real network brings out
# ---------------------------------------------------------------------------------------------------------------------
def read(path):
    with open(path, encoding='utf-8') as f:
        return json.load(f)


def checks(data_dir, snap):
    out = {}
    links = read(os.path.join(data_dir, 'links.json'))
    nodes = {n['device_id']: n for n in links['nodes']}
    names = {n['device_id']: n['name'] for n in links['nodes']}
    drawn = set()
    for link in links['links']:
        a, b = link['a']['node'], link['b']['node']
        drawn.add(frozenset((a, b)))
    node_id = {n['device_id']: n['id'] for n in links['nodes']}
    nodes_by_id = {n['id']: n['device_id'] for n in links['nodes']}

    # 1. neighbour switches shown on a faceplate, with no line between the two on the map
    missing = {}
    for p in sorted(glob.glob(os.path.join(data_dir, 'devices', '*.json'))):
        dev = read(p)
        me = dev['device']['device_id'] if isinstance(dev.get('device'), dict) else None
        if me not in nodes:
            continue
        for port in dev.get('ports', []):
            for nb in port.get('neighbours') or []:
                other = nb.get('device_id')
                if other in nodes and other != me and frozenset((node_id[me], node_id[other])) not in drawn:
                    key = tuple(sorted((names[me], names[other])))
                    missing.setdefault(' <-> '.join(key), []).append(
                        f'{names[me]} {port.get("short_name") or port.get("name")}'
                    )
    out['faceplate_neighbours_not_on_map'] = {k: sorted(set(v)) for k, v in sorted(missing.items())}

    # 2. LibreNMS links (LLDP/CDP) between two switches of the map, not drawn
    t = snap['tables'].get('links')
    not_drawn = set()
    if t:
        c = {name: i for i, name in enumerate(t['columns'])}
        for r in t['rows']:
            if 'active' in c and not r[c['active']]:
                continue
            a, b = r[c['local_device_id']], r[c.get('remote_device_id')] if 'remote_device_id' in c else None
            if a in nodes and b in nodes and a != b and frozenset((node_id[a], node_id[b])) not in drawn:
                not_drawn.add(' <-> '.join(sorted((names[a], names[b]))))
    out['librenms_links_not_on_map'] = sorted(not_drawn)

    # 2b. STP: the root port of a switch leads to the bridge that is designated on it; a parent switch found that way
    #     with no line on the map is a link LLDP/CDP did not report (switch without LLDP, for instance)
    out['stp_links_not_on_map'] = sorted(stp_links_not_drawn(snap, names, node_id, drawn))

    # 3. switches with no line at all on the map
    linked = {x for pair in drawn for x in pair}
    out['map_links'] = sorted(
        ' <-> '.join(sorted((f'{names[nodes_by_id[x["a"]["node"]]]} {x["a"].get("port", "")}'.strip(),
                             f'{names[nodes_by_id[x["b"]["node"]]]} {x["b"].get("port", "")}'.strip())))
        for x in links['links']
    )  # fmt: skip
    # the same lines by device number and port: a device that gets a better name does not move its line
    out['map_line_ids'] = {
        ' <-> '.join(sorted(f'{x[e]["node"]} {x[e].get("port", "")}'.strip() for e in 'ab')): ' <-> '.join(
            sorted(f'{names[nodes_by_id[x[e]["node"]]]} {x[e].get("port", "")}'.strip() for e in 'ab')
        )
        for x in links['links']
    }
    out['switches_without_any_line'] = sorted(
        n['name'] for n in links['nodes'] if n['id'] not in linked and not n.get('external')
    )

    # 3b. each source is read and shows in the result: LLDP/CDP, spanning tree, MAC tables, ARP; names of the devices
    proofs = [set(x.get('sources', [])) for x in links['links']]
    devices = read(os.path.join(data_dir, 'endpoints.json'))['items']
    out['sources'] = dict(
        lldp=sum(1 for s in proofs if s & {'lldp', 'cdp', 'fdp', 'edp'}),
        stp=sum(1 for s in proofs if 'stp' in s),
        mac=sum(1 for s in proofs if 'mac' in s),
        arp=sum(1 for s in proofs if 'arp' in s),
        devices_with_address=sum(1 for d in devices if d['ip']),
        devices_with_vendor=sum(1 for d in devices if d['vendor']),
        **{f'devices_named_by_{s}': sum(1 for d in devices if d.get('name_source') == s) for s in ('dns', 'lldp')},
    )

    # 4. anomalies by code
    anomalies = read(os.path.join(data_dir, 'anomalies.json')).get('items', [])
    by_code = {}
    for a in anomalies:
        by_code[a['code']] = by_code.get(a['code'], 0) + a.get('count', 1)
    out['anomalies_by_code'] = dict(sorted(by_code.items()))

    # 5. documents against the data contract
    out['contract_errors'] = contract_errors(data_dir)
    out['summary'] = dict(
        switches=len(read(os.path.join(data_dir, 'switches.json')).get('switches', [])),
        map_nodes=len(links['nodes']),
        map_lines=len(links['links']),
        faceplate_neighbours_not_on_map=len(out['faceplate_neighbours_not_on_map']),
        librenms_links_not_on_map=len(out['librenms_links_not_on_map']),
        stp_links_not_on_map=len(out['stp_links_not_on_map']),
        switches_without_any_line=len(out['switches_without_any_line']),
        devices=len(devices),
        **out['sources'],
        anomalies=sum(by_code.values()),
        contract_errors=len(out['contract_errors']) if isinstance(out['contract_errors'], list) else None,
    )
    return out


def table(snap, name):
    t = snap['tables'].get(name)
    if not t:
        return []
    return [dict(zip(t['columns'], r)) for r in t['rows']]


def stp_links_not_drawn(snap, names, node_id, drawn):
    """'switch port -> parent' for root ports whose designated bridge is another switch of the map, not drawn."""
    port_name = {p['port_id']: p.get('ifName') or p.get('ifDescr') for p in table(snap, 'ports')}
    per_device = {}
    for r in table(snap, 'ports_stp'):
        if r.get('designatedBridge'):
            per_device.setdefault(r['device_id'], []).append(r)
    own = {}  # device -> its own bridge id: the one designated on most of its ports
    for dev, rows in per_device.items():
        counts = {}
        for r in rows:
            counts[r['designatedBridge']] = counts.get(r['designatedBridge'], 0) + 1
        own[dev] = max(counts, key=counts.get)
    bridge_of = {}
    for dev, b in own.items():
        bridge_of.setdefault(b, set()).add(dev)
    found = set()
    for dev, rows in per_device.items():
        if dev not in names:
            continue
        for r in rows:
            parents = bridge_of.get(r['designatedBridge'], set()) - {dev}
            if r.get('state') != 'forwarding' or len(parents) != 1:
                continue
            parent = next(iter(parents))
            if parent in names and frozenset((node_id[dev], node_id[parent])) not in drawn:
                found.add(f'{names[dev]} {port_name.get(r["port_id"], r["port_id"])} -> {names[parent]}')
    return found


def contract_errors(data_dir):
    try:
        import jsonschema
        from referencing import Registry, Resource
    except ImportError:
        return 'not checked (python3-jsonschema missing)'
    schemas_dir = os.path.join(ROOT, 'contract', 'schemas')
    resources, by_doc = [], {}
    for p in glob.glob(os.path.join(schemas_dir, '*.schema.json')):
        s = read(p)
        resources.append((s['$id'], Resource.from_contents(s)))
        by_doc[os.path.basename(p)[: -len('.schema.json')]] = s
    registry = Registry().with_resources(resources)
    errors = []
    for p in sorted(glob.glob(os.path.join(data_dir, '**', '*.json'), recursive=True)):
        doc = read(p)
        name = doc.get('document', '') if isinstance(doc, dict) else ''
        schema = by_doc.get(name.replace('_', '-')) or by_doc.get(name)
        if not schema:
            continue
        validator = jsonschema.Draft202012Validator(schema, registry=registry)
        for e in list(validator.iter_errors(doc))[:5]:
            errors.append(f'{os.path.relpath(p, data_dir)}: {"/".join(map(str, e.absolute_path))}: {e.message[:200]}')
    return errors


def dump(path, obj):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'w', encoding='utf-8') as f:
        json.dump(obj, f, ensure_ascii=False, sort_keys=True, indent=1)
        f.write('\n')


def lines_moved(lost: set[str], added: set[str]) -> tuple[set[str], set[str]]:
    """The same without the lines that only changed the name of one end: same port at one end, same device at the other
    (« 00:16:3e:... » of a server that is now « vmnic2 »). Each new line stands for one former line at most."""

    def ends(line: str) -> list[tuple[str, str]]:
        """[(port of one end, device of the other)]"""
        a, b = line.split(' <-> ')
        return [(a, b.split(' ')[0]), (b, a.split(' ')[0])]

    lost, added = set(lost), set(added)
    for line in sorted(lost):
        same = next((x for x in sorted(added) if set(ends(line)) & set(ends(x))), None)
        if same:
            lost.discard(line)
            added.discard(same)
    return lost, added


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--snapshot', required=True, help='file written by tools/anonymised-snapshot.py export')
    ap.add_argument('--out', required=True, help='result folder (replaced); keep it out of the repository')
    default_words = os.path.join(ROOT, 'tests', 'mots_interdits.local')
    ap.add_argument('--forbidden', default=default_words if os.path.exists(default_words) else None)
    ap.add_argument('--keep', action='store_true', help='keep the temporary folder (printed)')
    ap.add_argument(
        '--baseline',
        help='checks.json of an earlier run on the same copy: every line it drew must still be drawn (exit 3 if not)',
    )
    a = ap.parse_args()

    tool = snapshot_tool()
    snap = tool.load_snapshot(a.snapshot)
    problems = tool.check(snap, tool.read_words(a.forbidden))
    if problems:
        for p in problems[:40]:
            print('  - ' + p)
        sys.exit('snapshot check failed: nothing loaded')
    print(f'snapshot checked ({len(tool.read_words(a.forbidden))} forbidden words), taken at {snap["taken_at"]}')
    report = load_database(snap)
    for t, r in report.items():
        print(f'  {t:26} {r}')

    root = tempfile.mkdtemp(prefix='bench-snapshot-')
    lnms_dir, snmp = prepare(root, snap)
    now = int(snap['taken_at'])
    os.environ.update(BENCH_SNMP=snmp, TZ='UTC')
    code = run(
        Options(
            data_dir=os.path.join(root, 'data'),
            state_dir=os.path.join(root, 'state'),
            config_file=os.path.join(root, 'engine.conf'),
            librenms_dir=lnms_dir,
            db_options=dict(session_timestamp=now, time_zone=snap['time_zone']),
            clock=lambda: now,
            dns_lookup=lambda ip, server: '',
            dns_budget=10,
        )
    )
    out = os.path.abspath(a.out)
    shutil.rmtree(out, ignore_errors=True)
    n = 0
    for sub in ('data', 'state'):
        for p in sorted(glob.glob(os.path.join(root, sub, '**', '*.json'), recursive=True)):
            dump(os.path.join(out, sub, os.path.relpath(p, os.path.join(root, sub))), read(p))
            n += 1
    result = checks(os.path.join(out, 'data'), snap) if code == 0 else dict(engine_exit=code)
    if a.baseline and code == 0:
        before, after = read(a.baseline)['map_line_ids'], result['map_line_ids']
        lost, added = lines_moved(before.keys() - after.keys(), after.keys() - before.keys())
        result['lines_lost_since_baseline'] = sorted(before[k] for k in lost)
        result['lines_added_since_baseline'] = sorted(after[k] for k in added)
        result['summary']['lines_lost_since_baseline'] = len(result['lines_lost_since_baseline'])
        result['summary']['lines_added_since_baseline'] = len(result['lines_added_since_baseline'])
        if result['lines_lost_since_baseline']:
            code = 3
    dump(os.path.join(out, 'checks.json'), result)
    print(f'exit {code}, {n} files -> {out}')
    print(json.dumps(result.get('summary', result), indent=1))
    if a.keep:
        print(f'temporary folder kept: {root}')
    else:
        shutil.rmtree(root, ignore_errors=True)
    return code


if __name__ == '__main__':
    sys.exit(main())
