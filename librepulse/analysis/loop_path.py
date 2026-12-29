"""loop_path.py - the way a loop goes through the network, from switch to switch, up to the port to unplug.

loops.py says where a storm comes from. Here, the links between switches (those of the map) and what each end receives
and sends say by which way it goes:

  - route: from the switch the storm comes in by, the links that carry it are followed up to the most connected switch it
    reaches (the core of most networks); the other switches it reaches are listed apart, they only receive it;
  - ring: links that carry the storm in both directions and come back to their starting point are a loop between
    switches: one cable too many. The one that came up last, just before the storm, is the one to unplug first.

A storm goes one way only on a link that takes part in no loop: a ring is never confused with it. A link one end of which
the spanning tree blocks is not part of a ring, whatever it receives. When a switch no longer answers, the other end of
its links still says what they carry.

Then the story of the loop: what LibreNMS and the engine saw, with its time. Pure functions: no database, no clock, no file.

micasama - GPL-3.0-or-later
"""

from __future__ import annotations

from collections import Counter, deque
from collections.abc import Callable, Iterable
from typing import Any

SHARE = 0.2  # a link carries the storm when it has at least this share of it: a busy link has its own broadcast
USUAL_RATIO = 3
RECENT_SECONDS = 2 * 3600  # a cable plugged this long before the storm, or later, may be its cause
BEFORE_SECONDS = 3600  # the story starts this long before the storm
MAX_SPREAD = 30
MAX_READINGS = 288  # a day of 5-minute polls
MAX_EVENTS = 100
BUSY_CPU = 85
TOPOLOGY_RATIO, TOPOLOGY_FLOOR = 3, 5

Rates = dict[int, tuple[float | None, float | None]]  # {port_id: broadcast (received, sent) per second}


def _total(values: Iterable[float | None]) -> float | None:
    known = [v for v in values if v is not None]
    return sum(known) if known else None


def _end(side: dict[str, Any], port: dict[str, Any], members: list[dict[str, Any]], rates: Rates) -> dict[str, Any]:
    flows = [rates.get(p['port_id'], (None, None)) for p in members]
    aggregate = side.get('aggregate') if len(members) > 1 else None
    return dict(
        port_id=port['port_id'],
        port_ids=[p['port_id'] for p in members],
        port=aggregate['name'] if aggregate else port['short_name'],
        received=_total(f[0] for f in flows),
        sent=_total(f[1] for f in flows),
        usual=None,
        blocked=all(p['stp_state'] == 'blocking' for p in members),
        changed_at=max((p.get('status_changed_at') or 0 for p in members), default=0) or None,
    )


def network(
    switches: list[dict[str, Any]], links: list[dict[str, Any]], rates: Rates, usual: dict[int, float | None]
) -> list[dict[str, Any]]:
    """Links between two followed switches that are up: [{devices: (a, b), ends: {device_id: end}, speed_bps}], the
    members of an aggregate together. The end of a link whose port is not known has no port."""
    ports = {sw['summary']['device_id']: {p['port_id']: p for p in sw['ports']} for sw in switches}
    out: dict[Any, dict[str, Any]] = {}
    for link in links:
        if link['oper_status'] != 'up':
            continue
        sides = []
        for side in (link['a'], link['b']):
            kind, _, ident = side['node'].partition(':')
            dev = int(ident) if kind == 'device' and ident.isdigit() else None
            if dev not in ports:
                break
            port = ports[dev].get(side['port_id'])
            if port is None:
                sides.append((dev, None))
                continue
            same = [p for p in ports[dev].values() if port['aggregate'] and p['aggregate'] == port['aggregate']]
            end = _end(side, port, sorted(same or [port], key=lambda p: p['port_id']), rates)
            end['usual'] = _total(usual.get(i) for i in end['port_ids'])
            sides.append((dev, end))
        if len(sides) < 2 or sides[0][0] == sides[1][0] or not any(end for _, end in sides):
            continue
        key = frozenset((dev, end['port_ids'][0] if end else None) for dev, end in sides)
        out.setdefault(key, dict(devices=(sides[0][0], sides[1][0]), ends=dict(sides), speed_bps=link.get('speed_bps')))
    return list(out.values())


def other(link: dict[str, Any], device: int) -> int:
    a, b = link['devices']
    return b if device == a else a


def flow(link: dict[str, Any], sender: int) -> tuple[float | None, float | None]:
    """(broadcast per second going out of `sender` through the link, its usual value): what the other end receives, else
    what this one sends (no usual value then)."""
    end = link['ends'][other(link, sender)]
    if end and end['received'] is not None:
        return end['received'], end['usual']
    mine = link['ends'][sender]
    return (mine['sent'] if mine else None), None


def carried(storm: float, floor: float) -> Callable[[dict[str, Any], int], bool]:
    """Says whether a link carries a storm of that rate away from a switch."""

    def test(link: dict[str, Any], sender: int) -> bool:
        rate, usual = flow(link, sender)
        return rate is not None and rate >= max(floor, SHARE * storm, USUAL_RATIO * (usual or 0))

    return test


def ring(net: list[dict[str, Any]], carries: Callable[[dict[str, Any], int], bool]) -> list[dict[str, Any]]:
    """Links of the shortest ring the storm turns in, in order; [] when there is none."""
    turning = [
        x for x in net
        if all(carries(x, d) for d in x['devices']) and not any(e and e['blocked'] for e in x['ends'].values())
    ]  # fmt: skip
    best: list[dict[str, Any]] = []
    for first in turning:
        start, goal = first['devices']
        came: dict[int, tuple[int, dict[str, Any]] | None] = {goal: None}
        queue = deque([goal])
        while queue and start not in came:
            here = queue.popleft()
            for x in turning:
                if x is not first and here in x['devices'] and other(x, here) not in came:
                    came[other(x, here)] = (here, x)
                    queue.append(other(x, here))
        if start not in came:
            continue
        way, here = [first], start
        while came[here]:
            here, x = came[here]
            way.append(x)
        if not best or len(way) < len(best):
            best = way
    return best


def ring_devices(links: list[dict[str, Any]]) -> list[int]:
    """Switches of a ring in order: links[i] goes from the i-th to the next one, the last link back to the first."""
    if len(links) == 2:
        return list(links[0]['devices'])
    first, second = links[0], links[1]
    here = next(d for d in first['devices'] if d not in second['devices'])
    out = []
    for x in links:
        out.append(here)
        here = other(x, here)
    return out


def cut(links: list[dict[str, Any]], since: int) -> tuple[int, str]:
    """(link of the ring to unplug first, reason): `latest`, the last one to come up, shortly before the storm; `slowest`
    when none did: the one the network will miss least."""
    changed = [max((e['changed_at'] or 0 for e in x['ends'].values() if e), default=0) for x in links]
    if max(changed) >= since - RECENT_SECONDS:
        return changed.index(max(changed)), 'latest'
    speeds = [x['speed_bps'] or float('inf') for x in links]
    return speeds.index(min(speeds)), 'slowest'


def route(
    net: list[dict[str, Any]], carries: Callable[[dict[str, Any], int], bool], source: int
) -> tuple[list[int], list[dict[str, Any]], list[int]]:
    """(switches from the core to the source, links between them, other switches reached)."""
    came: dict[int, tuple[int, dict[str, Any]] | None] = {source: None}
    queue = deque([source])
    while queue:
        here = queue.popleft()
        for x in net:
            if here in x['devices'] and other(x, here) not in came and carries(x, here):
                came[other(x, here)] = (here, x)
                queue.append(other(x, here))
    neighbours = Counter(d for pair in {frozenset(x['devices']) for x in net} for d in pair)
    core = max(came, key=lambda d: neighbours[d])  # the first of equals: the nearest
    devices, links, here = [core], [], core
    while came[here]:
        here, x = came[here]
        devices.append(here)
        links.append(x)
    return devices, links, [d for d in came if d not in devices]


# ---- what the page shows


def _side(link: dict[str, Any], device: int) -> dict[str, Any]:
    end = link['ends'][device] or {}
    return dict(
        device_id=device,
        port_id=end.get('port_id'),
        port_ids=end.get('port_ids', []),
        port=end.get('port', ''),
        received_per_second=end.get('received'),
        sent_per_second=end.get('sent'),
        usual_per_second=end.get('usual'),
        up_since=end.get('changed_at'),
    )


def describe(
    switches: dict[int, dict[str, Any]], net: list[dict[str, Any]], loop: dict[str, Any], floor: float, unread: set[int]
) -> dict[str, Any] | None:
    """{kind, switches, links, cut, cut_reason, spread, spread_count} of one storm; None when a ring found before cannot be
    read any more (switches that no longer answer): what was known of it stays."""
    carries = carried(loop['broadcast_per_second'] or 0, floor)
    turning = ring(net, carries) if loop['ring'] else []
    if loop['ring'] and not turning:
        return None
    if turning:
        devices, links, spread = ring_devices(turning), turning, []
        index, why = cut(turning, loop['since'])
        pairs = zip(devices, [*devices[1:], devices[0]], strict=True)
    else:
        devices, links, spread = route(net, carries, loop['device_id'])
        index, why = None, None
        pairs = zip(devices, devices[1:], strict=False)
    reached = []
    for d in spread:
        rates = [r for x in net if d in x['devices'] and (r := flow(x, other(x, d))[0]) is not None]
        reached.append(
            dict(device_id=d, switch=switches[d]['summary']['name'], broadcast_per_second=max(rates, default=None))
        )
    reached.sort(key=lambda s: -(s['broadcast_per_second'] or 0))
    return dict(
        kind='ring' if turning else 'port',
        switches=[
            dict(
                device_id=d,
                switch=switches[d]['summary']['name'],
                location=switches[d]['summary'].get('location') or '',
                answers=d not in unread,
                cpu_percent=(switches[d]['summary'].get('health') or {}).get('cpu_percent'),
            )
            for d in devices
        ],
        links=[
            dict(ends=[_side(x, a), _side(x, b)], speed_bps=x['speed_bps'])
            for x, (a, b) in zip(links, pairs, strict=True)
        ],
        cut=index,
        cut_reason=why,
        spread=reached[:MAX_SPREAD],
        spread_count=len(reached),
    )


def ports_of(item: dict[str, Any], loop: dict[str, Any]) -> dict[int, int]:
    """{port_id: device_id} of the ports that tell the progress of the loop: the one it comes in by, the ends of the links."""
    out = {i: e['device_id'] for x in item['links'] for e in x['ends'] for i in e['port_ids']}
    where = loop if loop['port_id'] else loop['seen_on']
    if where:
        out.setdefault(where['port_id'], where['device_id'])
    return out


def event(kind: str, at: int, **facts: Any) -> dict[str, Any]:
    return dict(dict(at=at, kind=kind, device_id=None, switch='', port='', name='', value=None), **facts)


def add_event(events: list[dict[str, Any]], new: dict[str, Any], once: bool = True) -> None:
    """Keeps the story in order. once: only the first event of this kind for this switch."""
    same = ('kind', 'device_id') if once else ('kind', 'device_id', 'port', 'at')
    if not any(all(e[k] == new[k] for k in same) for e in events):
        events.append(new)
        events.sort(key=lambda e: e['at'])
        del events[:-MAX_EVENTS]


def follow(
    old: dict[str, Any] | None, loop: dict[str, Any], fresh: dict[str, Any] | None, rates: Rates, now: int
) -> dict[str, Any]:
    """The remembered item of a loop after a run. fresh: describe(), None when nothing could be read (switch that no
    longer answers, loop that is over): what was known stays."""
    item = dict(old or dict(readings=[], events=[]), id=loop['id'])
    place = dict(device_id=loop['device_id'], switch=loop['switch'], port=loop['port'])
    events = list(item['events'])
    if fresh:
        known = {s['device_id'] for s in [*item.get('switches', []), *item.get('spread', [])]}
        reached = [
            s for s in [*fresh['switches'], *fresh['spread']]
            if s['device_id'] not in known and s['device_id'] != loop['device_id']
        ]  # fmt: skip
        item.update(fresh)
        item['readings'] = [
            *item['readings'],
            dict(
                at=now,
                ports=[
                    dict(port_id=i, received_per_second=rates[i][0], sent_per_second=rates[i][1])
                    for i in ports_of(item, loop)
                    if i in rates
                ],
            ),
        ][-MAX_READINGS:]
        add_event(events, event('started', loop['since'], value=loop['broadcast_per_second'], **place))
        if reached:
            names = ', '.join(s['switch'] for s in reached[:3])
            add_event(events, event('reached', now, name=names, value=len(reached)), once=False)
        for s in fresh['switches']:
            if s['answers'] and (s['cpu_percent'] or 0) >= BUSY_CPU:
                add_event(
                    events, event('cpu', now, device_id=s['device_id'], switch=s['switch'], value=s['cpu_percent'])
                )
    changes = loop['topology_changes_1h']
    if loop['state'] == 'active' and (changes or 0) >= max(
        TOPOLOGY_FLOOR, TOPOLOGY_RATIO * (loop['usual_topology_changes_1h'] or 0)
    ):
        add_event(events, event('topology', now, value=changes, **place))
    if loop['stranger']:
        add_event(events, event('stranger', now, name=loop['stranger']['name'], **place))
    if loop['state'] == 'ended':
        add_event(events, event('ended', loop['ended_at'], **place))
    item['events'] = events
    return item


def add_log(item: dict[str, Any], log: Iterable[dict[str, Any]], names: dict[int, str], ports: dict[int, str]) -> None:
    """Puts what the event log of LibreNMS says of the ports and switches of the loop into its story."""
    for r in log:
        port = ports.get(r['port_id'], '') if r['port_id'] else ''
        if r['port_id'] and not port:
            continue
        facts = dict(device_id=r['device_id'], switch=names.get(r['device_id'], ''), port=port)
        add_event(item['events'], event(r['kind'], r['at'], **facts), once=False)
