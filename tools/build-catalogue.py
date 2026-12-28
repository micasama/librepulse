#!/usr/bin/env python3
"""build-catalogue.py - makes librepulse/device-catalogue.json.gz from the NetBox device type library: the ports of the
devices LibrePulse has no drawing for (librepulse/sources/catalogue.py).

    git clone --depth 1 https://github.com/netbox-community/devicetype-library.git /tmp/library
    python3 -I tools/build-catalogue.py /tmp/library [--out FILE]

Only the definitions are read (YAML, CC0 1.0: free to copy, change and distribute). The pictures of the library are not:
nothing says who holds their rights. Needs PyYAML, on the computer of the developer only.

micasama - GPL-3.0-or-later
"""

import argparse
import glob
import gzip
import json
import os
import re
import subprocess
from multiprocessing import Pool

import yaml

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'librepulse', 'device-catalogue.json.gz')
MANAGEMENT = re.compile(r'^(mgmt|mgt|management|lom|ilo|idrac|fxp|me)[ -]?[\d/]*$', re.I)
# kind of socket from the interface type of NetBox, the first that fits
KINDS = (
    (re.compile(r'qsfp|osfp|cfp|cxp'), 'qsfp'),
    (re.compile(r'sfp28|sfp56'), 'sfp28'),
    (re.compile(r'sfpp|xfp|xenpak|-x2$'), 'sfp+'),
    (re.compile(r'sfp|gbic|base-[sflbz]x'), 'sfp'),
    (re.compile(r'base-(t|tx|t1|cx)$'), 'rj45'),
)


def kind_of(interface):
    kind = next((k for rx, k in KINDS if rx.search(interface['type'])), '')
    if kind == 'rj45' and (interface.get('mgmt_only') or MANAGEMENT.match(str(interface['name']))):
        return 'mgmt'
    return kind


def model_of(path):
    """(maker, [model, part number, height in units, power supplies, radio, [[kind, 'name,name'], ...]]) or None."""
    with open(path, encoding='utf-8') as f:
        doc = yaml.load(f, getattr(yaml, 'CSafeLoader', yaml.SafeLoader))
    interfaces = doc.get('interfaces') or []
    radio = any(i['type'].startswith('ieee802.11') for i in interfaces)
    groups = []
    for i in interfaces:
        kind = kind_of(i)
        if not kind:
            continue
        name = re.sub(r'[,\s]+', ' ', str(i['name'])).strip()
        if groups and groups[-1][0] == kind:
            groups[-1][1].append(name)
        else:
            groups.append([kind, [name]])
    count = sum(len(names) for _, names in groups)
    if not count or (count < 2 and not radio):  # one port says nothing of the box: cameras, printers, cards
        return None
    part = str(doc.get('part_number') or '')
    model = str(doc['model'])
    supplies = len(doc.get('power-ports') or [])
    return doc['manufacturer'], [
        model, '' if part == model else part, float(doc.get('u_height') or 0), supplies, int(radio),
        [[kind, ','.join(names)] for kind, names in groups],
    ]  # fmt: skip


def main():
    parser = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    parser.add_argument('library')
    parser.add_argument('--out', default=OUT)
    args = parser.parse_args()

    def git(*command):
        return subprocess.run(
            ['git', '-C', args.library, *command], capture_output=True, text=True, check=True
        ).stdout.strip()

    paths = sorted(glob.glob(os.path.join(args.library, 'device-types', '*', '*.y*ml')))
    with Pool() as pool:
        found = [x for x in pool.map(model_of, paths, chunksize=100) if x]
    makers = {}
    for maker, entry in found:
        makers.setdefault(maker, []).append(entry)
    doc = dict(
        format=1,
        date=git('log', '-1', '--format=%cs'),
        origin=f'netbox-community/devicetype-library {git("rev-parse", "--short=12", "HEAD")}, CC0-1.0',
        makers=dict(sorted(makers.items())),
    )
    raw = json.dumps(doc, ensure_ascii=False, separators=(',', ':')).encode()
    with open(args.out, 'wb') as f:
        f.write(gzip.compress(raw, 9, mtime=0))
    print(f'{len(found)} models of {len(paths)}, {os.path.getsize(args.out)} bytes -> {args.out}')


if __name__ == '__main__':
    main()
