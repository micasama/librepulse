"""spanning_tree.py - a spanning tree that never settles: something, somewhere, makes it change all day and all night.

At each change every switch forgets its MAC table and floods the network until it has learnt it again. A computer switched on
is one change (when its port is not an « edge » port), so a network changes during the day; a network that changes as much at
night has a faulty device or a switch that restarts, not users.

LibreNMS has the counter of each switch. All the switches of a tree see the same changes, but many of them count one change
several times (once per message received, 2 to 5 on a real network): the number says how restless the tree is, never how many
events there were. The median of a tree is taken, whatever a switch that restarted or did not answer says. By hour, over 24
hours, so that nothing has to be known of the opening hours or of the time zone. LibreNMS does not say by which port a change
comes in: only the switches do, and the page gives the commands to read it, starting at the root of the tree.

Pure functions: no database, no clock, no file.

micasama - GPL-3.0-or-later
"""

from __future__ import annotations

from statistics import median
from typing import Any

from . import thresholds as TH

HOUR = 3600
HOURS = 24
MIN_HOURS = 20  # hours read out of the last 24 before anything is said: a night has to be in them
MIN_PER_HOUR = 20  # on average, repeats included
MOVING = 5  # an hour with that many changes is an hour that moves
MOVING_SHARE = 0.9  # of the hours read
LATEST_HOURS = 2  # nothing for that long: repaired
MAX_GAP = 3900  # longer between two readings: nobody knows in which hour the changes were


def count(entry: dict[str, Any] | None, total: int, now: int) -> dict[str, Any]:
    """Memory of a switch {at, total, hours: {hour: changes}} after a reading. A counter that goes back (switch restarted)
    and a long time without a reading start again from here, the hours already known are kept."""
    hours = {h: n for h, n in ((entry or {}).get('hours') or {}).items() if int(h) >= now // HOUR - HOURS}
    if entry and 0 < now - entry['at'] <= MAX_GAP and total >= entry['total']:
        hour = str(now // HOUR)
        hours[hour] = hours.get(hour, 0) + total - entry['total']
    return dict(at=now, total=total, hours=hours)


def _by_hour(entries: list[dict[str, Any]], now: int) -> dict[int, float]:
    """{hour: changes} of a tree over the last 24 full hours: the median of its switches."""
    this = now // HOUR
    out = {}
    for hour in range(this - HOURS, this):
        read = [e['hours'][str(hour)] for e in entries if str(hour) in e['hours']]
        if read:
            out[hour] = median(read)
    return out


def restless(hours: dict[int, float], now: int) -> dict[str, Any] | None:
    """{changes_24h, hours_read, hours_moving, per_hour} when the tree changes day and night, however little."""
    if len(hours) < MIN_HOURS:
        return None
    moving = [h for h, n in hours.items() if n >= MOVING]
    changes = sum(hours.values())
    if len(moving) < MOVING_SHARE * len(hours):
        return None
    if max(moving) < now // HOUR - LATEST_HOURS:
        return None
    return dict(
        changes_24h=round(changes * HOURS / len(hours)),
        hours_read=len(hours),
        hours_moving=len(moving),
        per_hour=changes / len(hours),
    )


def watch(
    switches: list[dict[str, Any]],
    trees: dict[int, dict[str, Any]],
    owners: dict[str, int],
    memory: dict[str, Any],
    now: int,
    per_hour: int = MIN_PER_HOUR,
    measures: TH.Measures | None = None,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """(the trees that keep changing, the one with the most switches first, memory for the next run).

    trees: {device_id: {changes, root}}; owners: {spanning tree address: device_id} of the switches LibreNMS follows."""
    names = {sw['summary']['device_id']: sw['summary']['name'] for sw in switches}
    reachable = {sw['summary']['device_id'] for sw in switches if sw['summary']['reachable']}
    kept: dict[str, Any] = {}
    by_root: dict[str, list[int]] = {}
    for dev, tree in trees.items():
        if dev not in names:
            continue
        entry = memory.get(str(dev))
        # a switch that does not answer keeps its last total: that is not an hour without a change
        kept[str(dev)] = count(entry, tree['changes'], now) if dev in reachable or not entry else entry
        by_root.setdefault(tree['root'], []).append(dev)
    out = []
    for root, devices in by_root.items():
        hours = _by_hour([kept[str(d)] for d in devices], now)
        found = restless(hours, now)
        if measures and len(hours) >= MIN_HOURS:
            measures.available.add('stp_changes')
        rate = found.pop('per_hour') if found else 0
        if measures and found:
            measures.add('stp_changes', root, rate, (names.get(owners.get(root), root), ''))
        if found and rate >= per_hour:
            start = owners.get(root)
            start = start if start in names else None
            out.append(
                dict(found, switches=len(devices), root_device_id=start, root=names.get(start, ''), root_address=root)
            )
    out.sort(key=lambda x: (-x['switches'], x['root_address']))
    return out, kept
