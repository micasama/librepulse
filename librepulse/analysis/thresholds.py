"""thresholds.py - the alert thresholds an administrator may move (« Paramètres > Seuils d'alerte »), and what they would have
reported over the last 7 days.

Each threshold has a recommended value, the one of the engine when nothing was chosen, and two others: `calm` and `vigilant`.
A threshold of two values reports a warning from the first one and a critical alert from the second one.

The preview needs what was measured, not only what was reported: at each run, Measures notes for each place (a port, a
machine) the value to compare with the threshold, and the memory keeps the worst one of each day. A place whose own limit
decides (one LibreNMS knows for this model) is not noted: moving the threshold would change nothing there.

Pure functions: no database, no clock, no file.

micasama - GPL-3.0-or-later
"""

from __future__ import annotations

import dataclasses
from typing import Any

DAY = 86400
DAYS = 7
MAX_POINTS = 300  # drawn for one threshold, the worst ones first

Value = tuple[int, ...]


@dataclasses.dataclass(frozen=True)
class Threshold:
    id: str
    theme: str
    level: str  # critical | warning | both (two values: warning, critical)
    minimum: int
    maximum: int
    step: int
    calm: Value
    recommended: Value
    vigilant: Value
    below: bool = False  # reported under the value, not above it
    log: bool = False  # drawn on a logarithmic scale


ALL = (
    Threshold('broadcast_storm', 'loops', 'critical', 200, 5000, 50, (1500,), (1000,), (500,), log=True),
    Threshold('port_flapping', 'loops', 'warning', 20, 1000, 10, (300,), (100,), (50,), log=True),
    Threshold('stp_changes', 'spanning_tree', 'warning', 5, 100, 1, (40,), (20,), (10,), log=True),
    Threshold('slow_port_days', 'slow_ports', 'warning', 7, 60, 1, (60,), (30,), (14,)),
    Threshold('unusual_broadcast', 'unusual', 'warning', 5, 100, 1, (40,), (20,), (10,), log=True),
    Threshold('ups_load', 'ups', 'warning', 50, 100, 1, (90,), (80,), (70,)),
    Threshold('ups_battery', 'ups', 'both', 5, 95, 1, (30, 10), (50, 15), (70, 25), below=True),
    Threshold('volume', 'equipment', 'both', 60, 100, 1, (95, 98), (90, 97), (80, 95)),
    Threshold('switch_temperature', 'equipment', 'both', 40, 90, 1, (70, 80), (65, 75), (60, 70)),
    Threshold('toner', 'equipment', 'warning', 1, 40, 1, (5,), (10,), (20,), below=True),
    Threshold('waste_toner', 'equipment', 'warning', 1, 40, 1, (5,), (10,), (20,), below=True),
    Threshold('program_stopped', 'programs', 'critical', 5, 60, 5, (30,), (10,), (5,)),
)
BY_ID = {x.id: x for x in ALL}
RECOMMENDED: dict[str, Value] = {x.id: x.recommended for x in ALL}


def valid(name: Any, value: Any) -> bool:
    """A value the page may send: whole numbers within the range, the critical one beyond the warning one (as server/core.php)."""
    x = BY_ID.get(name)
    if x is None or not isinstance(value, (list, tuple)) or len(value) != len(x.recommended):
        return False
    if not all(type(v) is int and x.minimum <= v <= x.maximum for v in value):
        return False
    return len(value) == 1 or (value[0] > value[1] if x.below else value[0] < value[1])


class Measures:
    """What the run measured: {threshold: {place: [value, reading, name, detail]}}, the worst value of each place.

    value: the threshold from which the place is reported; reading: what was read, when it is another number."""

    def __init__(self):
        self.found: dict[str, dict[str, list]] = {x.id: {} for x in ALL}
        self.available: set[str] = set()  # thresholds that have something to watch here

    def add(self, name: str, place: Any, value: float, where: tuple[str, str], reading: float | None = None) -> None:
        x = BY_ID[name]
        value = round(value, 1)
        if value > x.maximum if x.below else value < x.minimum:
            return  # out of reach of the threshold, wherever it is moved
        places, key = self.found[name], str(place)
        if key not in places or worse(x, value, places[key][0]):
            shown = None if reading is None else round(reading, 1)
            places[key] = [value, shown, where[0], where[1]]


def worse(x: Threshold, a: float, b: float) -> bool:
    return a < b if x.below else a > b


def remember(memory: dict[str, Any], measures: Measures, now: int) -> dict[str, Any]:
    """Memory of the next run: {since, places: {threshold: {place: {name, detail, days: {day: [value, reading, at]}}}}}."""
    today, places = now // DAY, {}
    known = memory.get('places') or {}
    for x in ALL:
        kept = {}
        for key, place in (known.get(x.id) or {}).items():
            days = {d: v for d, v in place['days'].items() if v[2] > now - DAYS * DAY}
            if days:
                kept[key] = dict(place, days=days)
        for key, (value, reading, name, detail) in measures.found[x.id].items():
            days = kept[key]['days'] if key in kept else {}
            was = days.get(str(today))
            if was is None or worse(x, value, was[0]):
                days = {**days, str(today): [value, reading, now]}
            kept[key] = dict(name=name, detail=detail, days=days)
        places[x.id] = kept
    return dict(since=min(memory.get('since') or now, now), places=places)


def points(x: Threshold, places: dict[str, Any]) -> list[dict[str, Any]]:
    """The worst value of each place over the days kept."""
    out = []
    for place in places.values():
        value, reading, at = (min if x.below else max)(place['days'].values(), key=lambda v: (v[0], v[2]))
        out.append(dict(value=value, reading=reading, at=at, name=place['name'], detail=place['detail']))
    out.sort(key=lambda p: (p['value'] if x.below else -p['value'], p['name'], p['detail']))
    return out[:MAX_POINTS]


def document(
    memory: dict[str, Any], measures: Measures, base: dict[str, Value], used: dict[str, Value]
) -> dict[str, Any]:
    """Body of the `thresholds` document. base: values when the page chose nothing (configuration file); used: this run."""
    return dict(
        measured_since=memory['since'],
        thresholds=[
            dict(
                id=x.id,
                theme=x.theme,
                level=x.level,
                below=x.below,
                logarithmic=x.log,
                minimum=x.minimum,
                maximum=x.maximum,
                step=x.step,
                calm=list(x.calm),
                recommended=list(x.recommended),
                vigilant=list(x.vigilant),
                base=list(base[x.id]),
                used=list(used[x.id]),
                available=x.id in measures.available,
                points=points(x, memory['places'][x.id]),
            )
            for x in ALL
        ],
    )
