#!/usr/bin/env python3
"""compare_engine.py - regression bench - compares the new engine with 2.10.1, every difference explained.

    python3 bench/translate_legacy.py bench/reference-2.10.1 /tmp/ref1
    python3 bench/run_engine.py --out /tmp/engine
    python3 bench/compare_engine.py /tmp/ref1 /tmp/engine/data [--show-expected]

Both sides are first put in a canonical form that removes what is format, not behaviour: document header, keys
2.10.1 did not produce (ifIndex, detail of a proof), display precision of 2.10.1 (health values shown with 0 or 1
decimal, times of devices to the minute), order of keys and of health components, 0 versus 0.0.
Each remaining difference must match an entry of bench/expected-differences.json, which names the correction of the
data contract ("Changes from 2.10.1") that explains it. Exit status: 0 every difference expected, 1 otherwise.

micasama - GPL-3.0-or-later
"""

import argparse
import json
import os
import re
import sys

BENCH = os.path.dirname(os.path.abspath(__file__))
sys.dont_write_bytecode = True
sys.path.insert(0, BENCH)

from compare import diff, files, load, short  # noqa: E402

DOCUMENTS_NOT_COMPARED = {
    'anomalies.json',
    'meta.json',
    'schema.json',
    'corrections.json',
    'firewalls.json',
    'loops.json',
    'loop-details.json',
    'ups.json',
    'equipment.json',
    'brands.json',
    'network-health.json',
    'program-settings.json',
    'thresholds.json',
    'page-counters.json',
}  # not in 2.10.1
DROPPED = {'contract_version', 'document', 'generated_at', 'if_index', 'broadcast_in_per_second'}
STATE_ORDER = {'critical': 0, 'warning': 1, 'info': 2, 'ok': 3}


def display_precision(v):
    return None if v is None else float(round(v) if abs(v) >= 10 else round(v, 1))


def canonical(obj, key=''):
    if isinstance(obj, dict):
        out = {k: canonical(v, k) for k, v in obj.items() if k not in DROPPED}
        if 'source' in out and 'detail' in out and set(out) == {'source', 'detail'}:
            out.pop('detail')  # proof.detail: free text, new in 1.0
        if 'category' in out and 'unit' in out:
            out['value'] = display_precision(out['value'])
        if key == 'last_seen' or 'last_seen' in out and isinstance(out.get('last_seen'), int) and 'proof_level' in out:
            out['last_seen'] = out['last_seen'] - out['last_seen'] % 60
        return out
    if isinstance(obj, list):
        items = [canonical(v, key) for v in obj]
        if key in ('components', 'health_issues'):
            items.sort(key=lambda c: (STATE_ORDER[c['state']], c['category'], c['name']))
        return items
    if isinstance(obj, bool) or obj is None or isinstance(obj, str):
        return obj
    if isinstance(obj, (int, float)):
        return float(obj)
    return obj


def keyed(doc, name):
    """vlans document: lists keyed by VLAN, switch and port, so that a port leaving a VLAN is one difference."""
    if name != 'vlans.json':
        return doc

    def ports(entry):
        return {k: {str(int(p)): True for p in v} if k.endswith('_ports') else v for k, v in entry.items()}

    doc['vlans'] = {
        str(int(v['vlan'])): dict(v, switches={str(int(s.pop('device_id'))): ports(s) for s in v['switches']})
        for v in doc['vlans']
    }
    doc['switches'] = {
        str(int(s['device_id'])): dict(s, ports={str(int(p['port_id'])): p for p in s['ports']})
        for s in doc['switches']
    }
    return doc


def faceplates(folder):
    out = {}
    for name in files(folder):
        if name.startswith('devices/'):
            d = load(os.path.join(folder, name))
            out[d['device']['device_id']] = {p['port_id']: p for p in d['ports']}
    return out


def _ports_in(value):
    """Port ids found in a (canonical, keyed) part of the vlans document."""
    if isinstance(value, dict):
        if 'port_id' in value:
            return [int(value['port_id'])]
        found = []
        for k, v in value.items():
            if k.endswith('_ports') and isinstance(v, dict):
                found += [int(x) for x in v]
            else:
                found += _ports_in(v)
        return found
    return []


def check_port_without_vlan_rows(path, before, after, ports):
    """Correction 6: what 2.10.1 put in a VLAN from ifVlan, for ports without any VLAN row, is gone."""
    if after != '<absent>':
        return False
    m = re.match(r'^\$\.(?:vlans\.\d+\.switches\.(\d+)|switches\.(\d+)\.ports)(?:\.\w+_ports)?\.?(\d+)?$', path)
    if not m:
        m2 = re.match(r'^\$\.vlans\.\d+$', path)
        if not m2:
            return False
    ids = [int(x) for x in (m.groups()[:2] if m else ()) if x]
    found = [int(m.group(3))] if m and m.group(3) else _ports_in(before)
    if not found:
        return False
    if ids:
        return all(ports[ids[0]][p]['vlans'] == [] for p in found)
    return all(any(p in sw and sw[p]['vlans'] == [] for sw in ports.values()) for p in found)


def check_phone_port(path, before, after, ports):
    """Correction 5: a phone's access port with a tagged voice VLAN is an access and voice port, not a trunk."""
    m = re.match(r'^\$\.vlans\.\d+\.switches\.(\d+)\.(trunk|access|voice)_ports\.(\d+)$', path)
    if not m:
        return False
    p = ports[int(m.group(1))][int(m.group(3))]
    tagged = {v['tagged'] for v in p['vlans']}
    phone = any(d['type'] == 'phone' for d in p['devices'])
    moved = (m.group(2) == 'trunk' and after == '<absent>') or (m.group(2) != 'trunk' and before == '<absent>')
    return phone and tagged == {True, False} and moved


def check_behind_shared_port(path, before, after, ports):
    """Correction 7: a device added to the search index, only seen on a port that leads to other equipment."""
    return before == '<absent>' and isinstance(after, dict) and (after['port_devices'] or 0) > 0


CHECKS = dict(
    port_without_vlan_rows=check_port_without_vlan_rows,
    phone_port=check_phone_port,
    behind_shared_port=check_behind_shared_port,
)


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('reference', help='2.10.1 outputs translated by translate_legacy.py')
    ap.add_argument('result', help='data folder written by the engine (run_engine.py --out X: X/data)')
    ap.add_argument('--expected', default=os.path.join(BENCH, 'expected-differences.json'))
    ap.add_argument('--show-expected', action='store_true', help='also list the expected differences')
    a = ap.parse_args()
    with open(a.expected, encoding='utf-8') as f:
        expected = json.load(f)['differences']
    for e in expected:
        e['rx'] = re.compile(e['path'])
        e['used'] = 0
    ref, res = files(a.reference), files(a.result) - DOCUMENTS_NOT_COMPARED
    res = {f for f in res if not f.startswith('programs/')}
    ports = faceplates(a.result)
    unexpected = [f'{x}: missing from the result' for x in sorted(ref - res)] + [
        f'{x}: not in the reference' for x in sorted(res - ref)
    ]
    total = 0
    for name in sorted(ref & res):
        for path, before, after in diff(
            keyed(canonical(load(os.path.join(a.reference, name))), name),
            keyed(canonical(load(os.path.join(a.result, name))), name),
        ):
            total += 1
            match = next(
                (
                    e
                    for e in expected
                    if e['file'] == name
                    and e['rx'].search(path)
                    and (not e.get('check') or CHECKS[e['check']](path, before, after, ports))
                ),
                None,
            )
            line = f'{name} {path}: {short(before)} -> {short(after)}'
            if match:
                match['used'] += 1
                if a.show_expected:
                    print(f"expected ({match['correction']}) {line}")
            else:
                unexpected.append(line)
    for line in unexpected:
        print('UNEXPECTED ' + line)
    unused = [e for e in expected if not e['used']]
    for e in unused:
        print(f"expected difference not seen: {e['file']} {e['path']} ({e['correction']})")
    by_correction = {}
    for e in expected:
        by_correction[e['correction']] = by_correction.get(e['correction'], 0) + e['used']
    print(
        f"{len(ref & res)} documents compared, {total} differences: {total - len(unexpected)} expected "
        f"({', '.join(f'{k}: {v}' for k, v in sorted(by_correction.items(), key=str))}), {len(unexpected)} unexpected"
    )
    return 1 if unexpected or unused else 0


if __name__ == '__main__':
    sys.exit(main())
