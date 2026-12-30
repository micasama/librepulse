"""loops.py - network loops and broadcast storms: which port to unplug.

A loop behind an unmanaged switch cannot be seen directly, but the managed switch above it sees the storm come in by one
port. What LibreNMS already reads is enough: broadcast received by each port (every poll), topology changes of the
spanning tree (every poll), times each port went to forwarding (every discovery), MAC tables (every discovery).

  1. storm: a port that receives THRESHOLD broadcast packets per second or more (BROADCAST_STORM), and at least
     USUAL_RATIO times its own usual rate when that is known. A quiet port does not have to reach THRESHOLD: QUIET_SHARE
     of it is enough when that is QUIET_RATIO times its usual rate;
  2. a link to another switch, or a member of an aggregate, carries the storm: it is in transit, not the place to look;
  3. what is left is the place: level `probable`. A port far above its usual rate but under the threshold is `possible`;
  4. when only links carry the storm, it is followed from switch to switch up to the one it comes from; when they carry it
     in both directions and come back to their starting point, the loop is between switches (`ring`, see loop_path.py).

Apart from a storm: a port the spanning tree blocks although no switch is known behind it (level `held`: there is a second
way behind it, the spanning tree holds the loop), and a port that keeps going to forwarding (`possible`).

A level is a clue to check on site, never a certainty. Pure functions: no database, no clock, no file.

micasama - GPL-3.0-or-later
"""

from __future__ import annotations

import dataclasses
from typing import Any

from . import loop_path as W
from . import ports as P
from . import thresholds as TH

DEFAULT_THRESHOLD = 1000  # broadcast packets per second received by a port
FRESH_SECONDS = 900  # older readings say nothing of the present
USUAL_RATIO = 3  # a storm is at least this many times the usual rate of the port
# A busy link between switches normally reaches several hundred packets per second, a socket almost none: one threshold for
# both either accuses the links or misses the loop of a socket.
QUIET_SHARE, QUIET_RATIO = 0.3, 20
JUMP_RATIO, JUMP_FLOOR = 20, 200  # « possible »: far above the usual rate, yet under the threshold
USUAL_MIN_READINGS = 12  # about an hour: before that, the usual rate is not known
USUAL_MAX_READINGS = 2016  # the usual rate follows about 7 days of 5-minute polls
LOST_SECONDS = 3600  # a switch in a storm often stops answering: its loop stays shown for this long
RESUME_SECONDS = 900  # a storm that stops and starts again within this time is the same one
ENDED_SECONDS = 86400  # loops that are over stay listed for a day
HOUR, DAY = 3600, 86400
FLAPPING_PER_DAY = 100
SMALLEST_FRAME_BITS = 84 * 8  # on the wire: a higher packet rate than the speed of the port allows is a reading error
STP_FRESH_SECONDS = 2 * 86400  # LibreNMS reads the spanning tree at discovery (every 6 hours): older says nothing
MAX_TRANSIT = 50
LEVELS = ('probable', 'possible', 'held')


@dataclasses.dataclass
class Readings:
    """What LibreNMS says beside the faceplates."""

    packets: dict[int, dict[str, Any]]  # {port_id: {broadcast, multicast, discards, polled_at}} received per second
    topology: dict[int, int]  # {device_id: topology changes since the switch started}
    transitions: dict[int, int]  # {port_id: times the port went to forwarding since the switch started}
    discovered: dict[int, int] = dataclasses.field(default_factory=dict)  # {device_id: time of the last discovery}
    up_at: dict[int, int] = dataclasses.field(default_factory=dict)  # {port_id: time a blocked port last came up}


def increase(points: list[list[int]], value: int, now: int, window: int) -> tuple[int | None, list[list[int]]]:
    """(increase of a counter over the last `window` seconds, points to remember). None on the first reading. Only the
    changes are remembered; a counter that goes back (switch restarted) starts again."""
    if not points or value < points[-1][1]:
        return None, [[now, value]]
    points = points if value == points[-1][1] else [*points, [now, value]]
    before = [p for p in points if p[0] <= now - window]
    points = [*before[-1:], *(p for p in points if p[0] > now - window)]
    return value - points[0][1], points


def average(entry: list | None, value: float, at: int) -> list:
    """Usual value [average, readings, time of the last one], moving with about 7 days of readings."""
    mean, count, last = entry or [0.0, 0, 0]
    if at <= last:
        return [mean, count, last]
    count = min(count + 1, USUAL_MAX_READINGS)
    return [round(mean + (value - mean) / count, 2), count, at]


def usual_of(entry: list | None) -> float | None:
    return entry[0] if entry and entry[1] >= USUAL_MIN_READINGS else None


def own_cable(device_id: int, port: dict[str, Any], ports: list[dict[str, Any]]) -> tuple[bool, str]:
    """(cable between two members of the stack, port of the same member the cable comes back to or '')."""
    for n in port['neighbours']:
        if n['network'] and n['device_id'] == device_id:
            end = next((p for p in ports if n['port'] in (p['name'], p['short_name'])), None)
            if end and end['member'] != port['member']:
                return True, ''
            return False, end['short_name'] if end else n['port'] or port['short_name']
    return False, ''


def link_of(
    device_id: int, port: dict[str, Any], ports: list[dict[str, Any]], followed: set[int]
) -> dict[str, Any] | None:
    """Other end {device_id, name} of a link between two switches LibrePulse follows, None for any other port: what is
    behind a switch it does not follow is unplugged here. A member of an aggregate is a link even when nobody
    announces itself on it."""
    together = [port]
    if port['aggregate']:
        together += [p for p in ports if p['aggregate'] == port['aggregate'] and p is not port]
    for p in together:
        for n in p['neighbours']:
            if n['device_id'] in followed and n['device_id'] != device_id:
                return dict(device_id=n['device_id'], name=n['name'])
    alone = port['aggregate'] and not any(n['network'] for p in together for n in p['neighbours'])
    return dict(device_id=None, name='') if alone else None


def received(reading: dict[str, Any] | None, port: dict[str, Any], now: int) -> float | None:
    """Broadcast packets per second a port receives now; None when it is not counted, down, or read too long ago."""
    if not reading or reading['broadcast'] is None or port['oper_status'] != 'up':
        return None
    if reading['polled_at'] is None or now - reading['polled_at'] > FRESH_SECONDS:
        return None
    return None if impossible(reading, port) else float(reading['broadcast'])


def impossible(reading: dict[str, Any], port: dict[str, Any]) -> bool:
    """More packets than the speed of the port allows."""
    return bool(port['speed_bps'] and reading['broadcast'] > 1.1 * port['speed_bps'] / SMALLEST_FRAME_BITS)


def received_by(packets: dict[int, dict[str, Any]], ports: list[dict[str, Any]], now: int) -> dict[int, float | None]:
    """{port_id: received()} for the ports of a switch. Impossible values on several ports of one poll mean that the
    counters of the switch jumped: what its faster ports show at that poll is just as wrong."""
    wrong = [
        r['polled_at']
        for p in ports
        if p['oper_status'] == 'up' and (r := packets.get(p['port_id'])) and r['broadcast'] and impossible(r, p)
    ]
    jumped = {at for at in wrong if wrong.count(at) > 1}
    rates = {p['port_id']: received(packets.get(p['port_id']), p, now) for p in ports}
    return {k: None if v is not None and packets[k]['polled_at'] in jumped else v for k, v in rates.items()}


def reported_from(rate: float, usual: float | None) -> float:
    """Highest threshold from which is_storm() reports this rate, 0 when none does."""
    busy = rate if usual is None or rate >= USUAL_RATIO * usual else 0
    quiet = rate / QUIET_SHARE if usual is not None and rate >= QUIET_RATIO * usual else 0
    return max(busy, quiet)


def is_storm(rate: float | None, usual: float | None, limit: float) -> bool:
    if rate is None:
        return False
    if rate >= limit and (usual is None or rate >= USUAL_RATIO * usual):
        return True
    return usual is not None and rate >= max(QUIET_SHARE * limit, QUIET_RATIO * usual)


def blocked_now(device_id: int, port: dict[str, Any], readings: Readings, now: int) -> bool:
    """The spanning tree blocks the port, and that is still true: many switches call blocked a port that is off, so the
    state read before the port came up says nothing of it."""
    if port['stp_state'] != 'blocking':
        return False
    read_at = readings.discovered.get(device_id)
    if read_at is None:
        return True
    # not every switch dates the change of state correctly: the event log of LibreNMS has it too
    changed = max(port.get('status_changed_at') or 0, readings.up_at.get(port['port_id'], 0))
    return now - read_at <= STP_FRESH_SECONDS and changed <= read_at


PLACE = ('device_id', 'switch', 'port_id', 'port', 'description', 'connected_to')


def _place(sw: dict[str, Any], port: dict[str, Any] | None = None) -> dict[str, Any]:
    return dict(
        device_id=sw['summary']['device_id'],
        switch=sw['summary']['name'],
        port_id=port['port_id'] if port else None,
        port=port['short_name'] if port else '',
        description=port['description'] if port else '',
        connected_to=P.connected_to(port) if port else '',
    )


def _source_switches(transit: list[dict[str, Any]]) -> list[tuple[int | None, dict[str, Any]]]:
    """Where a storm that only links carry comes from: [(device_id of the switch, None: behind the port itself, the link
    where it is seen)]. A switch that receives it from another one is not the source; when they all receive it from each
    other (ring of switches), the busiest link."""
    receiving = {t['device_id'] for t in transit}
    found: dict[Any, tuple[int | None, dict[str, Any]]] = {}
    for t in transit:
        origin = t['to_device_id']
        if origin is None:  # aggregate whose other end is unknown: the port that leads to it
            found.setdefault(('port', t['port_id']), (None, t))
        elif origin not in receiving:
            found.setdefault(('switch', origin), (origin, t))
    return list(found.values()) or [(None, t) for t in transit[:1]]


def flows(packets: dict[int, dict[str, Any]], switches: list[dict[str, Any]], now: int) -> W.Rates:
    """{port_id: broadcast (received, sent) per second now}, None for what is not read."""
    out = {}
    for sw in switches:
        for pid, rate in received_by(packets, sw['ports'], now).items():
            out[pid] = (rate, packets[pid].get('broadcast_out') if rate is not None else None)
    return out


def _ring(net: list[dict[str, Any]], transit: list[dict[str, Any]], incidents: dict[str, Any], limit: float, now: int):
    """(key, link to unplug first, switches) of a loop between switches, None when there is none."""
    links = W.ring(net, W.carried(transit[0]['broadcast_per_second'], limit))
    if not links:
        return None
    devices = W.ring_devices(links)
    key = 'ring:' + '-'.join(map(str, sorted(devices)))
    since = (incidents.get(key) or {}).get('since') or now
    return key, links[W.cut(links, since)[0]], devices


def detect(
    switches: list[dict[str, Any]],
    readings: Readings,
    memory: dict[str, Any],
    threshold: int,
    now: int,
    links: list[dict[str, Any]] | None = None,
    *,
    jump_ratio: int = JUMP_RATIO,
    flapping: int = FLAPPING_PER_DAY,
    measures: TH.Measures | None = None,
) -> tuple[dict[str, Any], dict[str, Any]]:
    """(body of the `loops` document, memory for the next run). links: those of the `links` document; measures: receives
    what the thresholds are compared with."""
    measures = measures or TH.Measures()
    carried: list[tuple[float, int, tuple[str, str], float]] = []  # by the links: only the busiest one can be the alert
    usual, topology, transitions = (dict(memory.get(k) or {}) for k in ('usual', 'topology', 'transitions'))
    incidents = dict(memory.get('incidents') or {})
    found: dict[str, dict[str, Any]] = {}
    transit: list[dict[str, Any]] = []
    unread: set[int] = set()  # switches whose ports were not read lately
    counted = 0
    by_id = {sw['summary']['device_id']: sw for sw in switches}
    followed = set(by_id)

    def add(key: str, place: dict[str, Any], level: str, reason: str, **facts) -> None:
        found[key] = dict(place, level=level, reason=reason, **facts)

    for dev, sw in by_id.items():
        ports = sw['ports']
        rates = received_by(readings.packets, ports, now)
        if not sw['summary']['reachable'] or (
            all(r is None for r in rates.values()) and any(p['port_id'] in readings.packets for p in ports)
        ):
            unread.add(dev)
        for p in ports:
            pid, key = p['port_id'], str(p['port_id'])
            rate = rates[pid]
            reading = readings.packets.get(pid) or {}
            stack, loops_to = own_cable(dev, p, ports)
            link = None if stack else link_of(dev, p, ports, followed)
            before = usual_of(usual.get(key))
            going_on = incidents.get(f'port:{pid}', {}).get('reason') == 'storm'
            storm = is_storm(rate, before, threshold / 2 if going_on else threshold)
            if rate is not None:
                counted += 1
                if not storm:
                    usual[key] = average(usual.get(key), rate, reading['polled_at'])
            flaps = None
            if pid in readings.transitions:
                flaps, transitions[key] = increase(transitions.get(key) or [], readings.transitions[pid], now, DAY)
            if stack:
                continue
            # a spare link is blocked on purpose, and so reads each member of an aggregate: only a copper socket with no
            # switch announced behind it says something
            desk_socket = (
                p['oper_status'] == 'up' and p['medium'] == 'rj45' and not any(n['network'] for n in p['neighbours'])
            )
            facts = dict(
                broadcast_per_second=rate,
                usual_broadcast_per_second=before,
                multicast_per_second=reading.get('multicast') if rate is not None else None,
                discards_per_second=reading.get('discards') if rate is not None else None,
                forward_transitions_24h=flaps,
                own_cable=loops_to,
                desk_switch=bool(p['desk_switch']),
                mac_count=p['mac_count'],
            )
            where = (sw['summary']['name'], p['short_name'])
            level = reported_from(rate, before) if rate else 0
            if level and link is None:
                measures.add('broadcast_storm', pid, level, where, rate)
            elif level:
                carried.append((level, pid, where, rate))
            if link is None and before is not None and rate and rate >= JUMP_FLOOR and not storm:
                measures.add('unusual_broadcast', pid, min(rate / before, 1000) if before else 1000, where, rate)
            if link is None and p['oper_status'] == 'up' and flaps:
                measures.add('port_flapping', pid, flaps, where)
            if link is not None:
                if storm:
                    transit.append(
                        dict(
                            _place(sw, p),
                            to_device_id=link['device_id'],
                            to=link['name'],
                            broadcast_per_second=rate,
                            usual_broadcast_per_second=before,
                        )
                    )
            elif storm:
                add(f'port:{pid}', _place(sw, p), 'probable', 'storm', **facts)
            elif rate is not None and before is not None and rate >= max(JUMP_FLOOR, jump_ratio * before):
                add(f'port:{pid}', _place(sw, p), 'possible', 'jump', **facts)
            elif desk_socket and blocked_now(dev, p, readings, now):
                add(f'port:{pid}', _place(sw, p), 'held', 'blocked', **facts)
            elif p['oper_status'] == 'up' and loops_to:
                add(f'port:{pid}', _place(sw, p), 'possible', 'own_cable', **facts)
            elif (flaps or 0) >= flapping:
                add(f'port:{pid}', _place(sw, p), 'possible', 'flapping', **facts)

    if carried:  # a storm of one port goes through many links, and it is that port that is reported
        level, pid, where, rate = max(carried)
        if all(level > x[0] for x in measures.found['broadcast_storm'].values()):
            measures.add('broadcast_storm', pid, level, where, rate)
    if counted:
        measures.available |= {'broadcast_storm', 'unusual_broadcast'}
    if readings.transitions:
        measures.available.add('port_flapping')
    transit.sort(key=lambda t: -t['broadcast_per_second'])
    rates = flows(readings.packets, switches, now)
    net = W.network(switches, links or [], rates, {int(k): usual_of(v) for k, v in usual.items()})
    only_links = transit and not any(x['reason'] == 'storm' for x in found.values())
    turning = _ring(net, transit, incidents, QUIET_SHARE * threshold, now) if only_links else None
    if turning:
        key, link, devices = turning
        ends = [(d, e) for d, e in link['ends'].items() if e]
        dev, end = max(ends, key=lambda x: (x[1]['received'] or 0, -x[0]))
        port = next(p for p in by_id[dev]['ports'] if p['port_id'] == end['port_id'])
        add(
            key,
            _place(by_id[dev], port),
            'possible' if end['usual'] is None else 'probable',
            'storm',
            broadcast_per_second=end['received'],
            usual_broadcast_per_second=end['usual'],
            ring=[by_id[d]['summary']['name'] for d in devices],
        )
    elif only_links:
        for origin, t in _source_switches(transit):
            place = _place(by_id[origin]) if origin else {k: t[k] for k in PLACE}
            # a busy link of a large network is not a storm: without its usual rate, only a possibility
            add(
                f'switch:{origin}' if origin else f'port:{t["port_id"]}',
                place,
                'possible' if t['usual_broadcast_per_second'] is None else 'probable',
                'storm',
                broadcast_per_second=t['broadcast_per_second'],
                usual_broadcast_per_second=t['usual_broadcast_per_second'],
                seen_on=dict(device_id=t['device_id'], switch=t['switch'], port_id=t['port_id'], port=t['port']),
            )

    changes = _topology(readings.topology, topology, now)
    loops = _follow(found, incidents, unread, now)
    for x in loops:
        x['topology_changes_1h'], x['usual_topology_changes_1h'] = changes.get(x['device_id'], (None, None))
    alive = {str(p['port_id']) for sw in switches for p in sw['ports']}
    body = dict(threshold_per_second=threshold, ports_counted=counted, loops=loops, transit=transit[:MAX_TRANSIT])
    return body, dict(
        usual={k: v for k, v in usual.items() if k in alive},
        topology={k: v for k, v in topology.items() if int(k) in readings.topology},
        transitions={k: v for k, v in transitions.items() if k in alive},
        incidents=incidents,
    )


def _topology(totals: dict[int, int], memory: dict[str, Any], now: int) -> dict[int, tuple[int | None, float | None]]:
    """{device_id: (topology changes in the last hour, usual number)}; `memory` is updated."""
    out = {}
    for dev, total in totals.items():
        entry = memory.get(str(dev)) or {}
        changes, points = increase(entry.get('points') or [], total, now, HOUR)
        mean = entry.get('usual')
        out[dev] = (changes, usual_of(mean))
        memory[str(dev)] = dict(points=points, usual=mean if changes is None else average(mean, changes, now))
    return out


FACTS = dict(
    broadcast_per_second=None,
    usual_broadcast_per_second=None,
    multicast_per_second=None,
    discards_per_second=None,
    forward_transitions_24h=None,
    own_cable='',
    desk_switch=False,
    mac_count=None,
    seen_on=None,
    stranger=None,
    ring=None,
)


def _follow(
    found: dict[str, dict[str, Any]], incidents: dict[str, dict[str, Any]], unread: set[int], now: int
) -> list[dict[str, Any]]:
    """The loops of this run with their beginning and their highest rate, those that are over for less than a day, and
    those of a switch that no longer answers. `incidents` is updated: only storms and jumps have a beginning."""
    out = []
    for key, x in found.items():
        x = dict(FACTS, **x)
        timed = x['reason'] in ('storm', 'jump')
        old = incidents.get(key) if timed else None
        if old and now - old['seen'] > RESUME_SECONDS and old['ended_at'] is not None:
            old = None
        since = old['since'] if old else now if timed else None
        rate = x['broadcast_per_second'] or 0
        x.update(
            id=f'{key}:{since}' if timed else key,
            state='active',
            since=since,
            ended_at=None,
            reading_lost=False,
            peak_broadcast_per_second=max(rate, old['peak_broadcast_per_second'] or 0) if old else rate or None,
        )
        out.append(x)
        if timed:
            incidents[key] = dict(x, seen=now)
    for key, old in list(incidents.items()):
        if key in found:
            continue
        if old['ended_at'] is None:
            if old['device_id'] in unread and now - old['seen'] <= LOST_SECONDS:
                out.append(dict(FACTS, **{k: v for k, v in old.items() if k != 'seen'} | dict(reading_lost=True)))
                continue
            old = incidents[key] = dict(old, ended_at=now, state='ended', reading_lost=False)
        # over, and not worth a line: only possible, or seen from afar and now found on a port
        located = old['port_id'] is None and any(x['reason'] == 'storm' for x in found.values())
        if now - old['ended_at'] > ENDED_SECONDS or old['level'] != 'probable' or located:
            del incidents[key]
        else:
            out.append(dict(FACTS, **{k: v for k, v in old.items() if k != 'seen'}))
    out.sort(
        key=lambda x: (
            x['state'] != 'active',
            LEVELS.index(x['level']),
            -(x['broadcast_per_second'] or 0),
            x['switch'].lower(),
            x['port_id'] or 0,
        )
    )
    return out


def tell(
    body: dict[str, Any], switches: list[dict[str, Any]], links: list[dict[str, Any]], packets: dict[int, dict[str, Any]],
    memory: dict[str, Any], now: int,
) -> list[dict[str, Any]]:  # fmt: skip
    """The way and the story of each storm of `body` (items of the `loop_details` document); `memory` is updated: the
    usual rates are read there, the items stay there as long as their loop is listed."""
    old = memory.get('details') or {}
    by_id = {sw['summary']['device_id']: sw for sw in switches}
    rates = flows(packets, switches, now)
    usual = {int(k): usual_of(v) for k, v in memory['usual'].items()}
    net = W.network(switches, links, rates, usual)
    silent = {
        d for d, sw in by_id.items()
        if not sw['summary']['reachable'] or all(rates[p['port_id']][0] is None for p in sw['ports'] if p['port_id'] in rates)
    }  # fmt: skip
    out = []
    for x in body['loops']:
        if x['reason'] != 'storm' or x['device_id'] not in by_id:
            continue
        readable = x['state'] == 'active' and not x['reading_lost']
        fresh = W.describe(by_id, net, x, QUIET_SHARE * body['threshold_per_second'], silent) if readable else None
        if fresh or x['id'] in old:
            out.append(W.follow(old.get(x['id']), x, fresh, rates, now))
    memory['details'] = {i['id']: i for i in out}
    return out


def stranger(
    since: int, entries: list[dict[str, Any]], elsewhere: set[str], owners: dict[str, dict[str, Any]]
) -> dict[str, Any] | None:
    """Gateway or switch of the network seen behind a looped port: {name, role}. Its address must have been seen there
    since the storm began, and on another port of the same switch too: it does not live there, the loop brings it."""
    seen = [
        owners[e['mac_address']]
        for e in entries
        if e['mac_address'] in owners and e['mac_address'] in elsewhere and (e['last_seen'] or 0) >= since
    ]
    return min(seen, key=lambda o: (o['role'] != 'gateway', o['name'])) if seen else None
