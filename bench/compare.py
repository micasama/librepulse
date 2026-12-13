#!/usr/bin/env python3
"""compare.py - regression bench - compares a result folder with a reference folder (normalised JSON files).

    python3 bench/compare.py bench/reference-2.10.1 <result folder> [--max 40] [--ignore donnees/x.json ...]

Prints, file by file, the JSON paths that differ (value changed, added, removed), then a summary.
Exit status: 0 identical, 1 differences, 2 usage error.
A later version whose data format changes (keys renamed, files split) adds a translation step before calling compare().

micasama - GPL-3.0-or-later
"""

import argparse
import json
import os
import sys


def files(root):
    out = set()
    for d, _, names in os.walk(root):
        for n in names:
            if n.endswith('.json'):
                out.add(os.path.relpath(os.path.join(d, n), root))
    return out


def load(path):
    with open(path, encoding='utf-8') as f:
        return json.load(f)


def diff(a, b, path='$', out=None):
    """List of (path, reference value, result value); '<absent>' marks a missing key or item."""
    out = [] if out is None else out
    if isinstance(a, dict) and isinstance(b, dict):
        for k in sorted(set(a) | set(b), key=str):
            diff(a.get(k, '<absent>'), b.get(k, '<absent>'), f'{path}.{k}', out)
    elif isinstance(a, list) and isinstance(b, list):
        for i in range(max(len(a), len(b))):
            diff(a[i] if i < len(a) else '<absent>', b[i] if i < len(b) else '<absent>', f'{path}[{i}]', out)
    elif a != b or type(a) is not type(b):
        out.append((path, a, b))
    return out


def short(v):
    t = json.dumps(v, ensure_ascii=False) if v != '<absent>' else v
    return t if len(t) <= 80 else t[:77] + '...'


def compare(ref, res, ignore=(), limit=40, stream=sys.stdout):
    fa, fb = files(ref) - set(ignore), files(res) - set(ignore)
    total = 0
    for f in sorted(fa - fb):
        print(f'{f}: missing from the result', file=stream)
        total += 1
    for f in sorted(fb - fa):
        print(f'{f}: not in the reference', file=stream)
        total += 1
    for f in sorted(fa & fb):
        d = diff(load(os.path.join(ref, f)), load(os.path.join(res, f)))
        if d:
            total += len(d)
            print(f'{f}: {len(d)} difference(s)', file=stream)
            for p, a, b in d[:limit]:
                print(f'  {p}: {short(a)} -> {short(b)}', file=stream)
            if len(d) > limit:
                print(f'  ... {len(d) - limit} more', file=stream)
    print(f'{len(fa & fb)} files compared, {total} difference(s)', file=stream)
    return total


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('reference')
    ap.add_argument('result')
    ap.add_argument('--max', type=int, default=40, help='differences shown per file')
    ap.add_argument('--ignore', nargs='*', default=[], help='files to skip (paths relative to the folders)')
    a = ap.parse_args()
    for d in (a.reference, a.result):
        if not os.path.isdir(d):
            print(f'{d}: not a folder', file=sys.stderr)
            return 2
    return 1 if compare(a.reference, a.result, a.ignore, a.max) else 0


if __name__ == '__main__':
    sys.exit(main())
