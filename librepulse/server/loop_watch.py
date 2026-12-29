"""loop_watch.py - every minute, as the LibreNMS user: follows a loop closely while it lasts, so that the page tells within
seconds whether the cable just unplugged was the right one. Does nothing, at once, when there is no loop.

LibreNMS reads the switches every 5 minutes. As soon as the engine has found a probable loop (`loops`) and its way
(`loop_details`), the broadcast counters of the ports it goes through are read here every EVERY seconds, by LibreNMS itself
(`lnms snmp:get`, read-only): a few values on MAX_SWITCHES switches at most, which a storm often keeps very busy. After
LONG_SECONDS, once a minute only. Written in the `loop_live` document:

    running   the storm goes on
    calm      nothing left on the ports read, CALM_READINGS times in a row or the port is off: still read for AFTER_SECONDS,
              the time to plug the cables back one by one
    stopped   no longer read

micasama - GPL-3.0-or-later
"""

from __future__ import annotations

import concurrent.futures
import dataclasses
import fcntl
import os
import time
from collections.abc import Callable
from typing import Any

from ..analysis import loop_path as W
from ..analysis.loops import QUIET_SHARE
from ..anomalies import AnomalyLog
from ..librenms import LibreNMSError, open_librenms
from ..librenms import settings as db_settings
from ..outputs.documents import Writer
from ..sources.snmp import PARALLEL, Snmp
from . import files

FILE, STATE = 'loop-live.json', 'loop-live-state.json'
EVERY, SLOW_EVERY = 15, 60
RUN_SECONDS = 55  # the next run takes over
LONG_SECONDS = 2 * 3600
AFTER_SECONDS = 600
KEEP_SECONDS = 86400
CALM_READINGS = 2
MAX_LOOPS, MAX_SWITCHES, MAX_READINGS = 3, 8, 480
SNMP_TIMEOUT = (
    8  # as long as LibreNMS tries (1 s, 5 times more), and less than EVERY - MIN_GAP: a silent switch delays no one
)
MIN_GAP = 5  # seconds between two readings of a port: closer, the rate would mean nothing


@dataclasses.dataclass
class Context:
    conf: Any  # config.EngineConfig
    now: Callable[[], float] = time.time
    sleep: Callable[[float], None] = time.sleep
    snmp: Any = None  # sources.snmp.Snmp, replaceable by tests
    indexes: Callable[[list[int]], dict[int, int]] | None = None  # {port_id: ifIndex}; None: asked to LibreNMS


def run(ctx: Context) -> int:
    """Exit status: 0 done or nothing to do, 3 LibreNMS cannot be read, 4 another run holds the lock."""
    p = ctx.conf.paths
    if not ctx.conf.loop_watch:
        return 0
    os.makedirs(p['STATE_DIR'], exist_ok=True)
    with open(os.path.join(p['STATE_DIR'], 'loop-watch.lock'), 'a') as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            return 4
        return Watch(ctx).run()


def _document(path: str, name: str, key: str) -> dict[str, Any] | None:
    doc = files.read_json(path)
    ok = isinstance(doc, dict) and doc.get('document') == name and isinstance(doc.get(key), list)
    return doc if ok else None


class Watch:
    def __init__(self, ctx: Context):
        self.ctx = ctx
        self.paths = ctx.conf.paths
        self.log = AnomalyLog()
        self.snmp = ctx.snmp or Snmp(self.paths['LIBRENMS_DIR'], self.log)
        self.index: dict[int, int] = {}
        doc = _document(self._data(FILE), 'loop_live', 'items')
        self.items: dict[str, dict[str, Any]] = {i['id']: i for i in doc['items']} if doc else {}
        state = files.read_json(os.path.join(self.paths['STATE_DIR'], STATE), {})
        # last counters {port_id: [time, received, sent]}, and the switches that only have 32-bit counters
        self.last: dict[str, list] = state.get('last') or {} if isinstance(state, dict) else {}
        self.narrow: set[int] = set(state.get('narrow') or []) if isinstance(state, dict) else set()

    def _data(self, name: str) -> str:
        return os.path.join(self.paths['DATA_DIR'], name)

    def targets(self) -> list[tuple[dict[str, Any], dict[str, Any], float]]:
        """[(loop, its way, rate under which its storm is over)] of the loops to read now."""
        loops = _document(self._data('loops.json'), 'loops', 'loops')
        details = _document(self._data('loop-details.json'), 'loop_details', 'items')
        if not loops or not details:
            return []
        ways, now, out = {i['id']: i for i in details['items']}, self.ctx.now(), []
        for x in loops['loops']:
            way, live = ways.get(x['id']), self.items.get(x['id'])
            if x['reason'] != 'storm' or x['level'] != 'probable' or not way:
                continue
            going_on = x['state'] == 'active'
            if live and live['calm_since']:
                late = now - live['calm_since'] > AFTER_SECONDS
                # seen again by the engine well after the calm: the loop is back
                if late and not (going_on and loops['generated_at'] > live['calm_since'] + AFTER_SECONDS):
                    continue
            elif not going_on:
                continue
            floor = max(QUIET_SHARE * loops['threshold_per_second'] / 2, 3 * (x['usual_broadcast_per_second'] or 0))
            out.append((x, way, floor))
        return out[:MAX_LOOPS]

    def run(self) -> int:
        start = self.ctx.now()
        done = False
        while True:
            turn = self.ctx.now()
            targets = self.targets()
            if self._settle({x['id'] for x, _, _ in targets}, int(turn)) or (targets and not done):
                self._write()
            if not targets:
                return 0
            if not done and not self._ready(targets):
                return 3
            done = True
            for x, way, floor in targets:
                self._read(x, way, floor)
            self._write()
            every = SLOW_EVERY if all(turn - x['since'] > LONG_SECONDS for x, _, _ in targets) else EVERY
            wait = max(MIN_GAP, turn + every - self.ctx.now())
            if self.ctx.now() + wait > start + RUN_SECONDS:
                return 0
            self.ctx.sleep(wait)

    def _settle(self, read: set[str], now: int) -> bool:
        """Closes the items that are no longer read, forgets those of the day before. True when something changed."""
        before = len(self.items)
        self.items = {k: i for k, i in self.items.items() if now - (i['read_at'] or i['started_at']) < KEEP_SECONDS}
        changed = len(self.items) != before
        for k, i in self.items.items():
            if k not in read and i['state'] != 'stopped':
                i['state'] = 'stopped'
                changed = True
        return changed

    def _ready(self, targets: list) -> bool:
        ports = sorted({p for x, way, _ in targets for p in W.ports_of(way, x)})
        try:
            self.index = self.ctx.indexes(ports) if self.ctx.indexes else self._ask_indexes(ports)
        except LibreNMSError as err:
            print(f'LibreNMS: {err}')
            return False
        return self.ctx.snmp is not None or self.snmp.available()

    def _ask_indexes(self, ports: list[int]) -> dict[int, int]:
        conf = db_settings.load(self.paths['LIBRENMS_DIR'], self.paths['ACCOUNT_FILE'])
        lnms = open_librenms(conf, self.log)
        try:
            return {k: int(r['ifIndex']) for k, r in lnms.ports_by_id(ports).items() if r['ifIndex']}
        finally:
            lnms.db.close()

    def _read(self, x: dict[str, Any], way: dict[str, Any], floor: float) -> None:
        ports = {p: d for p, d in W.ports_of(way, x).items() if p in self.index}
        # the switch the storm comes in by first, then its neighbours, up to the core
        order = [x['device_id'], *(s['device_id'] for s in reversed(way['switches']))]
        devices = [d for d in dict.fromkeys(order) if d in ports.values()][:MAX_SWITCHES]
        with concurrent.futures.ThreadPoolExecutor(PARALLEL) as pool:
            answers = dict(zip(devices, pool.map(lambda d: self._ask(d, ports), devices), strict=True))
        now = int(self.ctx.now())
        item = self.items.setdefault(
            x['id'],
            dict(
                id=x['id'], state='running', started_at=now, read_at=None, every_seconds=EVERY, calm_since=None,
                quiet=0, switches=[], ports=[], readings=[], events=[],
            ),
        )  # fmt: skip
        names = {s['device_id']: s['switch'] for s in way['switches']} | {x['device_id']: x['switch']}
        self._answers(item, {d: a is not None for d, a in answers.items()}, names, now)
        read = [port for a in answers.values() for port in a or []]
        labels = {i: e['port'] for link in way['links'] for e in link['ends'] for i in e['port_ids']}
        if x['port_id']:
            labels[x['port_id']] = x['port']
        self._statuses(item, read, labels, names, now)
        rates = [dict(p) for p in read if p['received_per_second'] is not None]
        if rates:
            for p in rates:
                del p['status'], p['device_id']
            item['readings'] = [*item['readings'], dict(at=now, ports=rates)][-MAX_READINGS:]
        item['read_at'] = now
        item['every_seconds'] = SLOW_EVERY if now - x['since'] > LONG_SECONDS else EVERY
        self._state(item, x, read, floor, now)

    def _ask(self, device: int, ports: dict[int, int]) -> list[dict[str, Any]] | None:
        """[{port_id, device_id, status, received_per_second, sent_per_second}] of a switch, None when it does not answer. The
        rates are None the first time: they come from two readings."""
        mine = {self.index[p]: p for p, d in ports.items() if d == device}
        counters = self.snmp.broadcast(device, list(mine), device not in self.narrow, SNMP_TIMEOUT)
        if counters and device not in self.narrow and all(c['received'] is None for c in counters.values()):
            self.narrow.add(device)
            counters = self.snmp.broadcast(device, list(mine), False, SNMP_TIMEOUT)
        if counters is None:
            return None
        at, out = self.ctx.now(), []
        for index, c in counters.items():
            key = str(mine[index])
            before, rates = self.last.get(key), (None, None)
            if before and MIN_GAP <= at - before[0] <= 2 * SLOW_EVERY:
                rates = tuple(
                    round((new - old) / (at - before[0]), 1)
                    if new is not None and old is not None and new >= old
                    else None
                    for new, old in ((c['received'], before[1]), (c['sent'], before[2]))
                )
            if not before or at - before[0] >= MIN_GAP or at < before[0]:
                self.last[key] = [at, c['received'], c['sent']]
            out.append(
                dict(
                    port_id=mine[index],
                    device_id=device,
                    status=c['status'],
                    received_per_second=rates[0],
                    sent_per_second=rates[1],
                )
            )
        return out

    def _answers(self, item: dict[str, Any], answers: dict[int, bool], names: dict[int, str], now: int) -> None:
        known = {s['device_id']: s for s in item['switches']}
        for d, answered in answers.items():
            was = known.get(d, dict(answers=True, answered_at=None))
            if was['answers'] != answered:
                kind = 'answers' if answered else 'silent'
                W.add_event(item['events'], W.event(kind, now, device_id=d, switch=names.get(d, '')), once=False)
            known[d] = dict(device_id=d, answers=answered, answered_at=now if answered else was['answered_at'])
        item['switches'] = [known[d] for d in answers]

    def _statuses(
        self, item: dict[str, Any], read: list, labels: dict[int, str], names: dict[int, str], now: int
    ) -> None:
        known = {p['port_id']: p for p in item['ports']}
        for p in read:
            was = known.get(p['port_id'])
            if was and p['status'] and was['status'] and was['status'] != p['status']:
                port = dict(
                    device_id=p['device_id'], switch=names.get(p['device_id'], ''), port=labels.get(p['port_id'], '')
                )
                W.add_event(item['events'], W.event(f"port_{p['status']}", now, **port), once=False)
            known[p['port_id']] = dict(port_id=p['port_id'], status=p['status'] or (was or {}).get('status', ''))
        item['ports'] = list(known.values())

    def _state(self, item: dict[str, Any], x: dict[str, Any], read: list, floor: float, now: int) -> None:
        """Running or calm, from the last readings. Switches that do not answer prove nothing."""
        place = dict(device_id=x['device_id'], switch=x['switch'], port=x['port'])
        # a ring has no port to look at more than the others; elsewhere the port the storm comes in by says it all
        watched = [p for p in read if x.get('ring') or not x['port_id'] or p['port_id'] == x['port_id']]
        off = bool(x['port_id'] and not x.get('ring') and any(p['status'] == 'down' for p in watched))
        rates = [p['received_per_second'] for p in watched if p['received_per_second'] is not None]
        if not off and not rates:
            return
        loud = not off and max(rates) >= floor
        if loud:
            item['quiet'] = 0
            if item['state'] != 'running':
                W.add_event(item['events'], W.event('again', now, value=max(rates), **place), once=False)
            item.update(state='running', calm_since=None)
            return
        item['quiet'] += 1
        if item['calm_since'] is None and (off or item['quiet'] >= CALM_READINGS):
            item.update(state='calm', calm_since=now)
            W.add_event(item['events'], W.event('calm', now, **place), once=False)
        elif item['calm_since'] is not None:
            item['state'] = 'calm'

    def _write(self) -> None:
        now = int(self.ctx.now())
        items = sorted(self.items.values(), key=lambda i: -i['started_at'])
        Writer(self.paths['DATA_DIR'], now, self.log).write('loop_live', FILE, dict(items=items))
        state = dict(last={k: v for k, v in self.last.items() if now - v[0] < 900}, narrow=sorted(self.narrow))
        files.write_json(os.path.join(self.paths['STATE_DIR'], STATE), state)
