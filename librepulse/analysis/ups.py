"""ups.py - UPSs followed by LibreNMS, of every brand: where the output comes from, battery, each phase of the input, of the
bypass and of the output, alarms, last test, outlets, probes. Pure functions over the rows of LibreNMS.

LibreNMS has no UPS table: everything is a sensor. Two families are read by their exact index, whatever their names:
the standard UPS-MIB (sensor_type `rfc1628`) and APC (`apc`). The other brands are read by the words of their sensors
(« Input Phase 1 », « Battery Charge »). What is not read is None: nothing is deduced, a value is never made up.
LibreNMS follows the battery as a whole, never its blocks.

micasama - GPL-3.0-or-later
"""

from __future__ import annotations

import re
from collections.abc import Iterable
from typing import Any

from . import thresholds as TH

SENSOR_CLASSES = (
    'charge', 'count', 'current', 'delay', 'frequency', 'humidity', 'load', 'power', 'runtime', 'state', 'temperature',
    'voltage',
)  # fmt: skip
UNITS = {
    'voltage': 'voltage_v',
    'current': 'current_a',
    'power': 'power_w',
    'frequency': 'frequency_hz',
    'load': 'load_percent',
}
SIDES = ('input', 'bypass', 'output')
LOAD_LIMIT = 80  # % of a phase, when LibreNMS has no limit of its own for this UPS
BATTERY = (50, 15)  # % left: warning, critical, in the same case
# LibreNMS gives these limits to every UPS: they say nothing of this one, the thresholds of LibrePulse take their place
COMMON_LOAD, COMMON_WARNING, COMMON_LOW = (None, 0, 80), (None, 0, 50), (None, 0, 15)
PLAUSIBLE_BATTERY = 10  # V: no UPS has a battery under 12 V, a lower reading is wrong (often a missing factor of ten)
MAX_STATES, MAX_PROBES, MAX_OUTLETS = 20, 12, 24

BRANDS = (
    ('APC', r'\bapc\b|smart-ups|back-ups|symmetra|schneider'),
    ('Eaton', r'eaton|powerware|\bmge\b|pulsar'),
    ('Legrand', r'legrand|\bkeor\b'),
    ('Riello', r'riello|netman'),
    ('Socomec', r'socomec|net ?vision'),
    ('Vertiv', r'vertiv|liebert|emerson'),
    ('CyberPower', r'cyber ?power|\bcps\b'),
    ('Tripp Lite', r'tripp ?lite|poweralert'),
    ('Huawei', r'huawei'),
    ('Delta', r'\bdelta|deltaups'),
    ('Dell', r'\bdell\b'),
    ('HPE', r'\bhpe?\b|hewlett'),
    ('PowerWalker', r'powerwalker|bluewalker'),
    ('Salicru', r'salicru'),
    ('Orvaldi', r'orvaldi'),
    ('Infosec', r'infosec'),
    ('ABB', r'\babb|newave'),
    ('Eltek', r'eltek|enexus|smartpack'),
    ('Generex', r'generex|\bcs1[24]1\b'),
    ('Ubiquiti', r'\bedgeos-ep\b|edgepower'),
)
UPS_WORDS = re.compile(r'\bups\b|smart-ups|back-ups|onduleur|uninterruptible', re.I)
# a sensor of a part that is not one of the three sides, nor the battery
OTHER_PART = re.compile(
    r'rectif|\brect\b|inverter|outlet|circuit|charger|module|bat-test|setpoint|\bsts\b|\bats\b', re.I
)
PHASE = re.compile(r'(?:phase|line|#|\bL)\s*#?\s*(\d)\b|phase\s+([abc])\b', re.I)
LAST_NUMBER = re.compile(r'\s(\d)$')


def _float(v: Any) -> float | None:
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def _round(v: float | None) -> float | None:
    return None if v is None else round(v, 2)


# ---- which reading is this sensor: (part, measure, phase)
# part: input, bypass, output, battery, alarms, probe; None: not a reading of the drawing

APC_READINGS = {
    ('charge', '0'): ('battery', 'percent'),
    ('current', '0'): ('output', 'current'),
    ('voltage', '2.3.4.0'): ('battery', 'voltage'),
    ('voltage', '3.3.1.0'): ('input', 'voltage'),
    ('voltage', '4.3.1.0'): ('output', 'voltage'),
    ('frequency', '3.3.4.0'): ('input', 'frequency'),
    ('frequency', '4.3.2.0'): ('output', 'frequency'),
    ('load', '.1.3.6.1.4.1.318.1.1.1.4.3.3.0'): ('output', 'load'),
    ('temperature', '0'): ('battery', 'temperature'),
    ('runtime', 'upsAdvBatteryRunTimeRemaining.0'): ('battery', 'runtime'),
    ('runtime', 'upsBasicBatteryLastReplaceDate.0'): ('battery', 'replaced'),
    ('runtime', 'upsAdvBatteryRecommendedReplaceDate.0'): ('battery', 'replace_before'),
    ('count', 'upsAdvBatteryNumOfBattPacks.0'): ('battery', 'packs'),
    ('count', 'upsAdvBatteryNumOfBadBattPacks.0'): ('battery', 'bad_packs'),
}


def _rfc1628(cls: str, index: str) -> tuple[str, str, int] | None:
    """UPS-MIB as LibreNMS numbers it: 1 output, 101 input, 201 bypass, 301 power of the output, 501 load."""
    fixed = {
        ('charge', '500'): ('battery', 'percent', 0),
        ('current', '500'): ('battery', 'current', 0),
        ('voltage', '1.2.5.0'): ('battery', 'voltage', 0),
        ('temperature', '0'): ('battery', 'temperature', 0),
        ('runtime', '100'): ('battery', 'on_battery', 0),
        ('runtime', '200'): ('battery', 'runtime', 0),
        ('count', '0'): ('alarms', 'count', 0),
        ('frequency', '4.2.0'): ('output', 'frequency', 0),
        ('frequency', '5.1.0'): ('bypass', 'frequency', 0),
    }.get((cls, index))
    if fixed:
        return fixed
    if cls == 'frequency' and re.fullmatch(r'3\.2\.0\.\d', index):
        return 'input', cls, int(index[-1])
    if not index.isdigit() or cls not in UNITS:
        return None
    side, phase = divmod(int(index), 100)
    if not 1 <= phase <= 9:
        return None
    if cls == 'load':
        return ('output', cls, phase) if side == 5 else None
    part = {0: 'output', 1: 'input', 2: 'bypass', 3: 'output'}.get(side)
    return (part, cls, phase) if part else None


def _phase(descr: str) -> int:
    """Number of the phase in the name of a sensor; 0: it names none. « Phase 0 » of some brands is the first one."""
    m = PHASE.search(descr)
    if m:
        return max(1, int(m.group(1))) if m.group(1) else 'abc'.index(m.group(2).lower()) + 1
    m = LAST_NUMBER.search(descr)
    return max(1, int(m.group(1))) if m else 0


def _by_words(cls: str, descr: str) -> tuple[str, str, int] | None:
    d = descr.lower()
    battery = 'batter' in d
    if cls == 'runtime' or cls == 'delay':
        if 'replac' in d:
            return 'battery', 'replace_before' if 'recommend' in d or 'next' in d else 'replaced', 0
        if re.search(r'time on battery|on battery', d) and not re.search(r'estimat|remain', d):
            return 'battery', 'on_battery', 0
        return ('battery', 'runtime', 0) if re.search(r'remain|runtime|estimat|autonom', d) else None
    if cls == 'charge':
        return 'battery', 'percent', 0
    if cls == 'count':
        if 'alarm' in d and 'batter' not in d:
            return 'alarms', 'count', 0
        return None
    if cls == 'humidity':
        return 'probe', cls, 0
    if cls == 'temperature':
        if OTHER_PART.search(d):
            return None
        return ('battery' if battery and 'environment' not in d and 'external' not in d else 'probe'), cls, 0
    if cls not in UNITS or OTHER_PART.search(d):
        return None
    if 'bypass' in d:
        part = 'bypass'
    elif battery:
        return ('battery', cls, 0) if cls in ('voltage', 'current') and 'charg' not in d else None
    elif re.search(r'\binput|\bmains\b', d):
        part = 'input'
    elif re.search(r'\bout(put)?\b', d) or cls == 'load':
        part = 'output'
    else:
        return None
    return part, cls, _phase(descr)


def reading(row: dict[str, Any]) -> tuple[str, str, int] | None:
    """(part, measure, phase) of a sensor that is not a state; phase 0 when it names none."""
    cls, kind = row['sensor_class'], (row.get('sensor_type') or '').lower()
    index, descr = str(row.get('sensor_index') or ''), row.get('sensor_descr') or ''
    if kind == 'rfc1628':
        return _rfc1628(cls, index)
    if kind in ('apc', 'apcups'):
        found = APC_READINGS.get((cls, index))
        if found:
            return *found, 0
        if cls in ('temperature', 'humidity'):
            return 'probe', cls, 0
    return _by_words(cls, descr)


# ---- states: words of the MIBs to codes

SOURCES = ('battery', 'bypass', 'off', 'boost', 'trim', 'normal', 'other')  # the first one found wins
SOURCE_TYPES = {
    'upsoutputsourcestate', 'upsoutputsource', 'upsbasicoutputstatus', 'upsmgoutputonbattery', 'upsmgoutputonbypass',
    'alarmonbattery', 'netagent2upsstate', 'upsesystemstatus', 'tlpupsoutputsource',
}  # fmt: skip
SOURCE_WORDS = re.compile(
    r'^(ups )?output (pwr )?(#\d+ )?(source|status)|^output #\d+ source|^output pwr source|^ups state$|^operation mode$'
    r'|^input status$|^bypass status$|^system status$',
    re.I,
)


def source_code(text: str) -> str | None:
    """Where the output comes from, in the words of a brand: normal, battery, bypass, boost, trim, off, other;
    None when the text says nothing about it (« Not active », « unknown »)."""
    s = re.sub(r'[^a-z]', '', (text or '').lower())
    if not s or s in ('unknown', 'notactive', 'badstatus', 'ok', 'warning', 'critical'):
        return None
    if 'bypassstandby' in s or 'utilityandbattery' in s:
        return 'normal'
    if 'spotmode' in s or 'test' in s:
        return 'other'
    if 'battery' in s:
        return 'battery'
    if 'bypass' in s:
        return 'bypass'
    if 'boost' in s:
        return 'boost'
    if 'trim' in s or 'reduc' in s or 'buck' in s:
        return 'trim'
    if s in ('off', 'none', 'nooutput', 'upsoff', 'notpowered', 'rebooting', 'shutdown') or 'sleep' in s:
        return 'off'
    if re.search(r'online|normal|oninputpower|^ac$|onmain|inverter|^line|^eco|economy|converter|^protected$', s):
        return 'normal'
    return 'other'


BATTERY_STATES = ('failed', 'depleted', 'low', 'replace', 'ok', 'unknown')  # the first one found wins


def battery_code(descr: str, text: str, generic: Any) -> str | None:
    """State of the battery said by one sensor: ok, low, depleted, replace, failed, unknown."""
    d, s = descr.lower(), re.sub(r'[^a-z]', '', (text or '').lower())
    if s in ('unknown', 'known', 'none', ''):
        return 'unknown'
    bad = {'0': False, '1': True, '2': True}.get(str(generic))
    if 'replac' in d or 'aged' in d:
        return 'unknown' if bad is None else 'replace' if bad else 'ok'
    if 'deplet' in s:
        return 'depleted'
    if 'low' in s and 'float' not in s:
        return 'low'
    if re.search(r'replace', s) and not re.search(r'^no', s):
        return 'replace'
    if re.search(r'fail|fault|^bad|disconnect|check|wrong', s):
        return 'failed'
    if s in ('true', 'yes', 'weak') and bad:
        return 'low' if 'low' in d or s == 'weak' else 'failed'
    return 'ok'


TESTS = (  # the « no test » of the UPS-MIB is not a result
    ('never', r'^no.*(test|initiated)|notsupported|notrun'),
    ('running', r'progress|running|scheduled'),
    ('aborted', r'abort|invalid|cancel|inhibit'),
    ('failed', r'fail|error|bad'),
    ('warning', r'warning'),
    ('ok', r'^ok$|pass|success|^done'),
)


def test_code(text: str) -> str:
    s = re.sub(r'[^a-z]', '', (text or '').lower())
    return next((code for code, rx in TESTS if re.search(rx, s)), 'unknown')


def _worst(codes: Iterable[str | None], order: tuple[str, ...]) -> str:
    found = [c for c in codes if c]
    return min(found, key=order.index) if found else 'unknown'


def _states(rows: list[dict[str, Any]]) -> dict[str, Any]:
    sources, batteries, tests, outlets, others = [], [], [], [], []
    for r in rows:
        descr, text, kind = r['sensor_descr'] or '', r.get('state_descr'), (r.get('sensor_type') or '').lower()
        generic = r.get('state_generic_value')
        if text is None:
            continue
        source = source_code(text) if kind in SOURCE_TYPES or SOURCE_WORDS.search(descr) else None
        if kind == 'upsoutletgroupcontrolcommand' or re.match(r'outlet', descr, re.I):
            on = re.search(r'\bon\b|true|closed', text, re.I)
            off = re.search(r'\boff\b|false|open', text, re.I)
            outlets.append(dict(name=descr, on=True if on else False if off else None))
        elif kind == 'upstestresult' or re.search(r'\btest\b|diagnos', descr, re.I):
            tests.append(test_code(text))
        elif source:
            sources.append(source)
        elif re.search(r'cause', descr, re.I):  # why it last went on battery: history, never an alert
            others.append(dict(name=descr, text=text, level='info'))
        elif kind in ('upsbatterystatusstate', 'upsadvbatteryreplaceindicator') or (
            re.search(r'batter', descr, re.I) and not re.search(r'charger|runtime|character', descr, re.I)
        ):
            replace = 'replacement' if kind == 'upsadvbatteryreplaceindicator' else descr
            batteries.append(battery_code(replace, text, generic))
        elif kind not in SOURCE_TYPES or str(generic) != '0':
            level = {'0': 'ok', '1': 'warning', '2': 'critical'}.get(str(generic), 'info')
            others.append(dict(name=descr, text=text, level=level))
    return dict(
        source=_worst(sources, SOURCES),
        battery=_worst(batteries, BATTERY_STATES),
        test=next((t for t in tests if t != 'unknown'), 'unknown'),
        outlets=outlets[:MAX_OUTLETS],
        states=sorted(others, key=lambda s: ('critical', 'warning', 'info', 'ok').index(s['level']))[:MAX_STATES],
    )


# ---- one UPS


def brand_of(device: dict[str, Any]) -> str:
    """Brand, from the model first (a network card is often made by another brand), then from what LibreNMS recognised."""
    for text in (device.get('hardware'), f"{device.get('os') or ''} {device.get('sysDescr') or ''}"):
        for name, rx in BRANDS:
            if re.search(rx, text or '', re.I):
                return name
    return ''


def model_of(device: dict[str, Any], brand: str) -> str:
    """« Legrand KEOR HPE » -> « KEOR HPE » ; « Smart-UPS 750 UPS 05.0 / COM 02.1 » -> « Smart-UPS 750 » (firmwares left out)."""
    model = re.sub(r'\s+(UPS|FW|COM)[: ]+[\d.]+.*$', '', (device.get('hardware') or '').strip())
    return re.sub(rf'^{re.escape(brand)}\s+', '', model, flags=re.I) if brand else model


def _phases(values: dict[tuple[str, int], dict[str, Any]]) -> list[dict[str, Any]]:
    """Phases of one side: {(measure, phase): row}. A measure without a phase number belongs to the only phase; with several
    phases a voltage or a current cannot be given to one of them, a frequency is the same for all."""
    numbers = sorted({n for _, n in values if n}) or ([1] if values else [])
    out = []
    for n in numbers:
        phase: dict[str, Any] = dict(phase=n, **{key: None for key in UNITS.values()})
        phase.update(voltage_low=None, voltage_high=None, load_limit=None)
        for measure, key in UNITS.items():
            row = values.get((measure, n))
            if row is None and (len(numbers) == 1 or measure == 'frequency'):
                row = values.get((measure, 0))
            if row is None:
                continue
            phase[key] = _round(_float(row['sensor_current']))
            if measure == 'voltage':
                phase['voltage_low'] = _round(_float(row.get('sensor_limit_low')))
                phase['voltage_high'] = _round(_float(row.get('sensor_limit')))
            elif measure == 'load':
                phase['load_limit'] = _round(_float(row.get('sensor_limit')))
        out.append(phase)
    return out


def _battery(
    rows: dict[str, dict[str, Any]], state: str, polled_at: int | None, levels: tuple[int, int]
) -> dict[str, Any]:
    def value(measure: str) -> float | None:
        return _round(_float(rows[measure]['sensor_current'])) if measure in rows else None

    def limit(measure: str, key: str) -> float | None:
        return _round(_float(rows[measure].get(key))) if measure in rows else None

    def minutes(measure: str) -> float | None:
        v = value(measure)
        if v is not None and rows[measure]['sensor_class'] == 'delay':  # LibreNMS counts a delay in seconds
            v = _round(v / 60)
        return v if v is not None and v >= 0 else None

    def date(
        measure: str,
    ) -> int | None:  # LibreNMS keeps a date as the minutes between the poll and it, negative in the past
        v = value(measure)
        return int(polled_at + v * 60) if v and polled_at else None

    def count(measure: str) -> int | None:
        v = value(measure)
        return int(v) if v is not None and v >= 0 else None

    def level(key: str, common: tuple, chosen: int) -> float | None:
        own = limit('percent', key)
        return None if value('percent') is None else chosen if own in common else own

    replaced, volts = date('replaced'), value('voltage')
    return dict(
        percent=value('percent'),
        percent_low=level('sensor_limit_low', COMMON_LOW, levels[1]),
        percent_warn=level('sensor_limit_low_warn', COMMON_WARNING, levels[0]),
        state=state,
        runtime_minutes=minutes('runtime'),
        on_battery_minutes=minutes('on_battery'),
        temperature_c=value('temperature'),
        temperature_low=limit('temperature', 'sensor_limit_low'),
        temperature_high=limit('temperature', 'sensor_limit'),
        voltage_v=volts,
        voltage_doubtful=volts is not None and 0 < volts < PLAUSIBLE_BATTERY,
        current_a=value('current'),
        replaced_at=replaced if replaced and polled_at and replaced <= polled_at else None,
        replace_before=date('replace_before'),
        packs=count('packs'),
        bad_packs=count('bad_packs'),
    )


def reasons(ups: dict[str, Any]) -> list[dict[str, str]]:
    """What is to be looked at, the most serious first: [{code, level}]. A UPS that does not answer has one reason only: its
    last readings say nothing about now."""
    if not ups['reachable']:
        return [dict(code='offline', level='critical')]
    b, out = ups['battery'], []

    def add(code: str, level: str, when: Any) -> None:
        if when:
            out.append(dict(code=code, level=level))

    percent, temperature = b['percent'], b['temperature_c']
    low = percent is not None and percent <= b['percent_low']
    add('output_off', 'critical', ups['source'] == 'off')
    add('on_battery', 'critical', ups['source'] == 'battery')
    add('battery_low', 'critical', b['state'] in ('low', 'depleted') or low)
    add('battery_failed', 'critical', b['state'] == 'failed')
    add(
        'overload',
        'warning',
        any((p['load_percent'] or 0) >= p['load_limit'] for p in ups['output'] if p['load_limit']),
    )
    add('bypass', 'warning', ups['source'] == 'bypass')
    add('alarms', 'warning', ups['alarms'])
    add('battery_replace', 'warning', b['state'] == 'replace' or b['bad_packs'])
    add('test_failed', 'warning', ups['test'] in ('failed', 'warning'))
    add('charge', 'warning', percent is not None and not low and percent < b['percent_warn'])
    if temperature is not None:
        high, cold = b['temperature_high'], b['temperature_low']
        add('temperature', 'warning', (high and temperature > high) or (cold is not None and temperature < cold))
    add('state', 'warning', any(s['level'] == 'critical' for s in ups['states']))
    return out


def ups_of(
    device: dict[str, Any],
    sensors: list[dict[str, Any]],
    address: str = '',
    location: str = '',
    down_since: int | None = None,
    load_limit: int = LOAD_LIMIT,
    battery_levels: tuple[int, int] = BATTERY,
    measures: TH.Measures | None = None,
) -> dict[str, Any] | None:
    """One entry of the `ups` document, or None: LibreNMS also types as « power » the outlet strips, transfer switches and
    rectifiers, which have no battery of their own."""
    sides: dict[str, dict[tuple[str, int], dict[str, Any]]] = {s: {} for s in SIDES}
    battery: dict[str, dict[str, Any]] = {}
    probes: list[dict[str, Any]] = []
    alarms = None
    for row in sensors:
        found = None if row['sensor_class'] == 'state' else reading(row)
        value = _float(row['sensor_current'])
        if found is None or value is None:
            continue
        part, measure, phase = found
        if part == 'battery':
            battery.setdefault(measure, row)
        elif part == 'alarms':
            alarms = int(value) if alarms is None else alarms
        elif part == 'probe':
            probes.append(
                dict(
                    name=row['sensor_descr'] or '',
                    kind=measure,
                    value=_round(value),
                    low=_round(_float(row.get('sensor_limit_low'))),
                    high=_round(_float(row.get('sensor_limit'))),
                )
            )
        else:
            sides[part].setdefault((measure, phase), row)
    states = _states([r for r in sensors if r['sensor_class'] == 'state'])
    named = ' '.join(str(device.get(k) or '') for k in ('hardware', 'os', 'sysDescr', 'sysName', 'display', 'hostname'))
    if not (
        {'percent', 'runtime', 'on_battery'} & battery.keys()
        or states['battery'] != 'unknown'
        or UPS_WORDS.search(named)
    ):
        return None
    brand = brand_of(device)
    polled_at = device.get('last_polled_ts')
    ups = dict(
        device_id=device['device_id'],
        name=device_name(device),
        hostname=device.get('hostname') or '',
        address=address,
        location=location,
        brand=brand,
        model=model_of(device, brand),
        version=device.get('version') or '',
        serial=device.get('serial') or '',
        reachable=bool(device.get('status')),
        down_since=down_since if not device.get('status') else None,
        polled_at=polled_at,
        source=states['source'],
        input=_phases(sides['input']),
        bypass=_phases(sides['bypass']),
        output=_phases(sides['output']),
        battery=_battery(battery, states['battery'], polled_at, battery_levels),
        alarms=alarms,
        test=states['test'],
        outlets=states['outlets'],
        probes=probes[:MAX_PROBES],
        states=states['states'],
    )
    own_load = {_round(_float(r.get('sensor_limit'))) for (kind, _), r in sides['output'].items() if kind == 'load'}
    for side in SIDES:
        for phase in ups[side]:
            if phase['load_percent'] is not None and phase['load_limit'] in COMMON_LOAD:
                phase['load_limit'] = load_limit
    if measures:
        _measure(ups, measures, own_load <= set(COMMON_LOAD), battery.get('percent') or {})
    found_reasons = reasons(ups)
    ups['reasons'] = found_reasons
    ups['health'] = (
        'unknown'
        if not ups['reachable'] or not sensors
        else 'critical'
        if any(r['level'] == 'critical' for r in found_reasons)
        else 'warning'
        if found_reasons
        else 'ok'
    )
    return ups


def _measure(ups: dict[str, Any], measures: TH.Measures, common_load: bool, charge: dict[str, Any]) -> None:
    """What the thresholds of LibrePulse judge on this UPS: nothing where LibreNMS has its own limit."""
    loads = [p['load_percent'] for p in ups['output'] if p['load_percent'] is not None]
    percent, where = ups['battery']['percent'], (ups['name'], '')
    common_battery = (
        _round(_float(charge.get('sensor_limit_low'))) in COMMON_LOW
        and _round(_float(charge.get('sensor_limit_low_warn'))) in COMMON_WARNING
    )
    if loads and common_load:
        measures.available.add('ups_load')
        if ups['reachable']:
            measures.add('ups_load', ups['device_id'], max(loads), where)
    if percent is not None and common_battery:
        measures.available.add('ups_battery')
        if ups['reachable']:
            measures.add('ups_battery', ups['device_id'], percent, where)


def device_name(device: dict[str, Any]) -> str:
    """Name shown by LibreNMS: its display name (unless it is a template), else sysName, else the address."""
    display = (device.get('display') or '').strip()
    if display and '{{' not in display:
        return display
    return (device.get('sysName') or '').strip() or device.get('hostname') or ''
