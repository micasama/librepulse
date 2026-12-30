"""health.py - state of the components of a switch: processor, memory, LibreNMS sensors (temperatures, fans, power
supplies, states). Each component is ok, warning, critical (failed or over its limit) or info (a reminder). A power
supply or fan failure, or a temperature over the limit, is a critical alert.

micasama - GPL-3.0-or-later
"""

from __future__ import annotations

import re
from collections.abc import Iterable
from typing import Any

SENSOR_CLASSES = ('temperature', 'fanspeed', 'state', 'power', 'voltage', 'current', 'humidity')
CPU_THRESHOLDS, MEMORY_THRESHOLDS = (85, 98), (90, 98)  # warning, saturated (%)
PLAUSIBLE_TEMPERATURE_LIMIT = 55  # below, a high limit of LibreNMS is not plausible (computed at discovery)
DEFAULT_TEMPERATURE = (65, 75)  # without a plausible limit: warning, too hot (°C)
MAX_COMPONENTS, MAX_ISSUES = 80, 12
# power supply "deactivated", absent, off: not a failure, the switch runs on the other one (unplugged?) -> reminder
INACTIVE_SUPPLY = re.compile(
    r'deactiv|inactiv|absent|not.?present|notpresent|off\b|standby|unplug|not.?powered|no.?power|empty', re.I
)
# sensors of optical modules (Te1/0/28 Bias Current, GE1/0/25 Module...): shown on the port, not components of the switch
PORT_SENSOR = re.compile(r'^[A-Za-z-]*\d+/\d+(/\d+)?\b|\b(bias|rx power|tx power|transceiver|xcvr|dom|sfp)\b', re.I)
UNITS = {'temperature': 'C', 'fanspeed': 'rpm', 'power': 'W', 'voltage': 'V', 'current': 'A', 'humidity': '%RH'}
STATE_ORDER = {'critical': 0, 'warning': 1, 'info': 2, 'ok': 3}
CRITICAL_CATEGORIES = ('power_supply', 'fan', 'temperature')


def category(sensor_class: str, descr: str) -> str:
    d = (descr or '').lower()
    if re.search(r'power ?supply|psu|alim|\bpower\b|\bpwr\b', d) and sensor_class in (
        'state',
        'power',
        'voltage',
        'current',
    ):
        return 'power_supply'
    if re.search(r'\bfan|ventil', d) or sensor_class == 'fanspeed':
        return 'fan'
    if sensor_class == 'temperature' or re.search(r'temp', d):
        return 'temperature'
    return {'power': 'power', 'voltage': 'voltage', 'current': 'current', 'humidity': 'humidity'}.get(
        sensor_class, 'state'
    )


def _float(v: Any) -> float | None:
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def _level(value: float, thresholds: tuple[int, int]) -> str:
    return 'critical' if value >= thresholds[1] else 'warning' if value >= thresholds[0] else 'ok'


def _component(cat: str, name: str, state: str, value: float | None, unit: str, text: str = '') -> dict[str, Any]:
    return dict(
        category=cat, name=name, state=state, value=value, unit=unit, text=text, critical=cat in CRITICAL_CATEGORIES
    )


def own_limit(sensor: dict[str, Any]) -> float | None:
    """High limit of a temperature that LibreNMS knows, when it is plausible: it wins over the threshold of LibrePulse."""
    high = _float(sensor.get('sensor_limit'))
    return high if high is not None and high >= PLAUSIBLE_TEMPERATURE_LIMIT else None


def own_warning(sensor: dict[str, Any], limit: float) -> float | None:
    warn = _float(sensor.get('sensor_limit_warn'))
    return warn if warn is not None and PLAUSIBLE_TEMPERATURE_LIMIT - 10 <= warn < limit else None


def judged_temperature(sensors: Iterable[dict[str, Any]]) -> tuple[float, str] | None:
    """(value, name) of the hottest sensor that the threshold of LibrePulse judges."""
    found = [
        (value, (s['sensor_descr'] or '').strip()[:60])
        for s in sensors
        if s['sensor_class'] == 'temperature'
        and (value := _float(s['sensor_current'])) is not None
        and not PORT_SENSOR.search((s['sensor_descr'] or '').strip()[:60])
        and own_limit(s) is None
        and own_warning(s, DEFAULT_TEMPERATURE[1]) is None
    ]
    return max(found, default=None)


def device_health(
    cpu: Iterable[float],
    memory: Iterable[float],
    sensors: Iterable[dict[str, Any]],
    temperature: tuple[int, int] = DEFAULT_TEMPERATURE,
) -> dict[str, Any]:
    """`health` of the faceplate document. cpu, memory: usage of each processor / system pool (%);
    sensors: rows of LibreNMS.sensors(); temperature: (warning, too hot) of those without a limit of their own."""
    cpu, memory = list(cpu), list(memory)
    health: dict[str, Any] = dict(
        cpu_percent=float(round(max(cpu))) if cpu else None,
        memory_percent=float(round(max(memory))) if memory else None,
        temperature_c=None,
        temperature_limit_c=None,
        components=[],
    )
    comps = health['components']
    for cat, value, thresholds in (
        ('processor', health['cpu_percent'], CPU_THRESHOLDS),
        ('memory', health['memory_percent'], MEMORY_THRESHOLDS),
    ):
        if value is not None:
            comps.append(_component(cat, cat.capitalize(), _level(value, thresholds), value, '%'))
    hottest, seen = None, set()
    for s in sensors:
        cls, descr, current = s['sensor_class'], (s['sensor_descr'] or '').strip()[:60], s['sensor_current']
        if (cls, descr, current) in seen or PORT_SENSOR.search(descr):  # duplicate translation, optical module
            continue
        seen.add((cls, descr, current))
        if cls != 'state' and _float(current) is None:
            continue  # not read: a fan without a reading is not a stopped fan
        cat, v = category(cls, descr), _float(current) or 0.0
        low = _float(s.get('sensor_limit_low'))
        if cls == 'state':
            generic = _float(s.get('state_generic_value'))
            generic = 3 if generic is None else int(generic)
            if generic == 3:
                continue  # unknown state (module absent): neither good nor bad
            state = {0: 'ok', 1: 'warning', 2: 'critical'}.get(generic, 'ok')
            text = s.get('state_descr') or str(current)
            if cat == 'power_supply' and state != 'ok' and INACTIVE_SUPPLY.search(s.get('state_descr') or ''):
                state = 'info'  # reminder: only one power supply in service
            elif state == 'critical' and cat not in ('power_supply', 'fan'):
                state = 'warning'  # other state (stack, card...): to look at, not a hardware failure
            comps.append(_component(cat, descr or cat, state, None, '', text))
            continue
        state = 'ok'
        if cls == 'temperature':
            # LibreNMS limits are often computed at discovery (value of the moment plus a few degrees): false alerts.
            # Only a plausible high limit counts; cold is never a failure. Without one: `temperature`.
            own = own_limit(s)
            limit = temperature[1] if own is None else own
            warn = own_warning(s, limit)
            if warn is None:
                warn = temperature[0] if own is None else max(limit - 10, DEFAULT_TEMPERATURE[0])
            state = 'critical' if v >= limit else 'warning' if v >= warn else 'ok'
            if hottest is None or v > hottest[0]:
                hottest = (v, limit)
        elif cls == 'fanspeed' and v <= 0:
            state = 'critical' if low is not None and low > 0 else 'warning'  # stopped while a minimum is expected
        # voltage, current, power, humidity: shown only (automatic limits are unreliable)
        comps.append(_component(cat, descr or cat, state, round(v, 1), UNITS[cls]))
    if hottest:
        health['temperature_c'], health['temperature_limit_c'] = round(hottest[0], 1), float(hottest[1])
    comps.sort(key=lambda c: (STATE_ORDER[c['state']], c['category'], c['name']))
    del comps[MAX_COMPONENTS:]
    return health


def health_summary(health: dict[str, Any]) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    """(health_summary, health_issues) for the switches document."""
    comps = health.get('components') or []
    counts = {k: sum(c['state'] == k for c in comps) for k in ('critical', 'warning', 'info')}
    state = ('critical' if counts['critical'] else 'warning' if counts['warning'] else 'ok') if comps else None
    summary = dict(
        state=state,
        **counts,
        cpu_percent=health.get('cpu_percent'),
        memory_percent=health.get('memory_percent'),
        temperature_c=health.get('temperature_c'),
    )
    return summary, [c for c in comps if c['state'] != 'ok'][:MAX_ISSUES]
