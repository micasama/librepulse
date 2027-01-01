"""equipment.py - servers, storage, printers, Wi-Fi controllers and the other devices LibreNMS follows, of every brand: disks,
arrays, power supplies, fans, memory modules, processors, temperatures, volumes, load. Pure functions over the rows of LibreNMS.

A server and its management card (iDRAC, iLO...) are two devices of LibreNMS: they become one machine when both give the same
serial number, never on the likeness of their names. The parts are read from the sensors, by the names of the MIBs and the
words of their descriptions. What is not read is None or an empty list: a value is never made up.

micasama - GPL-3.0-or-later
"""

from __future__ import annotations

import re
from collections.abc import Iterable
from typing import Any

from .networks import ipv4
from .ups import device_name

SENSOR_CLASSES = ('count', 'current', 'fanspeed', 'percent', 'power', 'state', 'temperature', 'voltage')
VOLUME_WARNING, VOLUME_CRITICAL = 90, 97  # %. LibreNMS warns from 60 % by default: too early to be useful here
ENDURANCE_LOW = 10  # % of the writes an SSD can still take
MAX_VOLUMES, MAX_TEMPERATURES, MAX_STATES, MAX_PARTS = 16, 12, 20, 96
LEVELS = {'0': 'ok', '1': 'warning', '2': 'critical', '3': 'unknown'}  # state_generic_value of LibreNMS
SEVERITY = ('critical', 'warning', 'info', 'ok', 'unknown')

# os of LibreNMS that says the brand by itself; its words are not always in the description of the device
OS_BRANDS = tuple(
    (re.compile(rx), brand)
    for rx, brand in (
        (r'^axis', 'Axis'), (r'^bosch', 'Bosch'), (r'^hikvision', 'Hikvision'), (r'^dahua', 'Dahua'), (r'^vivotek', 'Vivotek'),
        (r'^hanwha|^wisenet', 'Hanwha'), (r'^mobotix', 'Mobotix'), (r'^illustra', 'Illustra'), (r'^grandstream', 'Grandstream'),
        (r'^audiocodes', 'AudioCodes'), (r'^heliosip|^2n', '2N'), (r'^omnipcx|^stellar', 'Alcatel-Lucent'),
        (r'^innovaphone', 'innovaphone'),
        (r'^panasonic', 'Panasonic'), (r'^patton', 'Patton'), (r'^yealink', 'Yealink'), (r'^sonus|^ribbon', 'Ribbon'),
        (r'^zenitel', 'Zenitel'), (r'^allworx', 'Allworx'), (r'^avaya', 'Avaya'), (r'^mitel', 'Mitel'),
        (r'^fujifilm', 'Fujifilm'), (r'^utax', 'UTAX'), (r'^develop', 'Develop'), (r'^sato', 'SATO'),
        (r'^avocent', 'Avocent'), (r'^opengear', 'Opengear'), (r'^lantronix', 'Lantronix'), (r'^raritan', 'Raritan'),
        (r'^tripplite|^poweralert', 'Tripp Lite'), (r'^asrockrack', 'ASRock Rack'), (r'^seh-', 'SEH'), (r'^airconsole', 'Airconsole'),
        (r'^(apc|aos-emu|apc-netbotz)', 'APC'), (r'^eaton', 'Eaton'), (r'^(liebert|vertiv|geist)', 'Vertiv'),
        (r'^sentry', 'Server Technology'),
        (r'^cyberpower', 'CyberPower'), (r'^gude', 'GUDE'), (r'^panduit', 'Panduit'), (r'^enlogic', 'Enlogic'),
        (r'^schleifenbauer', 'Schleifenbauer'), (r'^socomec', 'Socomec'), (r'^aten', 'ATEN'), (r'^janitza', 'Janitza'),
        (r'^rittal|^pcoweb-rittal', 'Rittal'), (r'^stulz', 'Stulz'), (r'^akcp', 'AKCP'), (r'^avtech', 'AVTECH'),
        (r'^siteboss', 'Asentria'), (r'^hwg', 'HW group'), (r'^wut', 'W&T'), (r'^nti_|^nti$', 'NTI'),
        (r'^ibmtl', 'IBM'), (r'^onefs', 'Dell'), (r'^rubrik', 'Rubrik'), (r'^exagrid', 'ExaGrid'), (r'^bdt', 'BDT'),
        (r'^eurostor', 'EUROstor'), (r'^ddnos', 'DDN'), (r'^vmware-vcsa', 'VMware'),
        (r'^(airos|unifi)', 'Ubiquiti'), (r'^cisco(wlc|wap)', 'Cisco'), (r'^aruba', 'Aruba'), (r'^ruckus', 'Ruckus'),
        (r'^(epmp|pmp|ptp|cnwave|cnpilot|cmm)', 'Cambium'), (r'^(ewc|hiveos)', 'Extreme'), (r'^forti', 'Fortinet'),
        (r'^meraki', 'Cisco Meraki'), (r'^lcos', 'LANCOM'), (r'^zyxel', 'Zyxel'), (r'^dlink', 'D-Link'), (r'^mimosa', 'Mimosa'),
        (r'^allied', 'Allied Telesis'), (r'^altalabs', 'Alta Labs'), (r'^siklu', 'Siklu'), (r'^radwin', 'RADWIN'),
        (r'^moxa', 'Moxa'), (r'^tplink|^omada', 'TP-Link'), (r'^hpmsm|^hpe-', 'HPE'), (r'^dell-', 'Dell'),
        (r'^planet', 'Planet'), (r'^tachyon', 'Tachyon'), (r'^xirrus', 'Xirrus'),
    )
)  # fmt: skip
BRANDS = (
    ('Dell', r'\bdell\b|poweredge|powervault|data ?domain|\bemc\b|equallogic|compellent|\bdrac\b'),
    ('HP', r'laserjet|officejet|designjet|pagewide|jetdirect'),
    ('HPE', r'\bhpe?\b|hewlett|proliant|nimble|\bilo\b'),
    ('Synology', r'synology|\bdsm \d|^dsm$|^(ds|rs)\d{3,4}'),
    ('QNAP', r'qnap|^(ts|tvs|tes)-\d'),
    ('Lenovo', r'lenovo|thinksystem|xclarity'),
    ('IBM', r'\bibm\b'),
    ('Fujitsu', r'fujitsu|primergy|eternus'),
    ('Supermicro', r'supermicro'),
    ('Cisco', r'cisco|\bucs'),
    ('Oracle', r'oracle|\bilom\b'),
    ('NetApp', r'netapp'),
    ('Huawei', r'huawei|oceanstor|\bibmc\b'),
    ('Pure Storage', r'pure ?storage'),
    ('TrueNAS', r'truenas|freenas'),
    ('Ruckus', r'ruckus|smartzone|zonedirector'),
    ('Aruba', r'aruba'),
    ('Canon', r'\bcanon\b|imagerunner'),
    ('Lexmark', r'lexmark'),
    ('Konica Minolta', r'konica|minolta|bizhub'),
    ('Brother', r'\bbrother\b'),
    ('Epson', r'\bepson\b'),
    ('Ricoh', r'\bricoh\b|\baficio\b|\bnrg\b|lanier|savin|gestetner'),
    ('Kyocera', r'kyocera|ecosys|taskalfa'),
    ('Xerox', r'xerox|workcentre|versalink|altalink|phaser'),
    ('Toshiba', r'toshiba|e-studio'),
    ('Sharp', r'\bsharp\b'),
    ('Zebra', r'\bzebra\b'),
    ('Samsung', r'samsung'),
    ('OKI', r'\boki(data)?\b|okilan'),
    ('Zyxel', r'zyxel'),
    ('Buffalo', r'\bbuffalo\b|terastation|linkstation'),
    ('Netgear', r'netgear|readynas'),
    ('Asustor', r'asustor'),
    ('Infortrend', r'infortrend|eonstor'),
    ('Nutanix', r'nutanix'),
    ('Inspur', r'inspur'),
    ('ASUS', r'\basus\b'),
    ('Gigabyte', r'gigabyte'),
    ('Quantum', r'\bquantum\b|scalar i\d'),
    ('Hitachi', r'hitachi'),
    ('MikroTik', r'mikrotik|routeros'),
    ('Juniper', r'juniper|junos'),
    ('Ubiquiti', r'ubiquiti|\bubnt\b|edgeos|\bunifi\b'),
    ('Teltonika', r'teltonika'),
)
SYSTEMS = {  # os of LibreNMS -> name of the system, when it is not the brand of the box
    'windows': 'Windows', 'linux': 'Linux', 'vmware-esxi': 'VMware ESXi', 'vmware-vcsa': 'VMware vCenter',
    'proxmox': 'Proxmox VE', 'freebsd': 'FreeBSD', 'openbsd': 'OpenBSD', 'netbsd': 'NetBSD', 'macosx': 'macOS',
    'solaris': 'Solaris', 'aix': 'AIX', 'drac': 'iDRAC', 'hpe-ilo': 'iLO', 'xclarity': 'XClarity',
    'ibm-imm': 'IMM', 'fujitsu-irmc': 'iRMC', 'oracle-ilom': 'ILOM', 'supermicro-bmc': 'BMC', 'ibmc': 'iBMC',
    'dsm': 'DSM', 'qnap': 'QTS', 'datadomain': 'Data Domain', 'truenas': 'TrueNAS', 'truenas-scale': 'TrueNAS SCALE',
    'ruckuswireless-sz': 'SmartZone',
}  # fmt: skip
NOT_A_SERIAL = re.compile(
    r'^(none|n/?a|null|unknown|default string|to be filled.*|system serial.*|not .*|(.)\2*|0?123456789\w*)$', re.I
)

# ---- which part of the box is this sensor

PARTS = (  # the first one found wins; name of the state, description and group
    ('other', r'voltageprobe|amperageprobe|sc2voltage|smpowerstate|batter|\bbbu\b|energypack|capacitor|intrusi?|\bvbat\b'),
    ('fan', r'fan(?!cy)'),
    ('controller', r'controller|cntlr'),
    ('disk', r'physicaldisk|phydrv|diskstatusstate|diskhealth|disksmart|hdstatus|localdisk|physical (disk|drive)'
             r'|^\S+ (disk|ssd|hdd) #?\d|solid state disk'),
    ('array', r'virtualdisk|virtual (disk|drive)|logdrv|logical drive|raidstatus|zpool|locallun|storage pool|\braid\b'),
    ('supply', r'powersupply|power supply|\bpsu|psustatus|powerstatusstate|drspowercurr|\bps\d'),
    ('module', r'memorydevice|dimm|mem2module|memoryunit'),
    ('processor', r'processor|proccessor|cpustatus'),
)  # fmt: skip
PARTS_RE = tuple((part, re.compile(rx, re.I)) for part, rx in PARTS)
GLOBAL_STATE = re.compile(
    r'globalsystemstatus|global system|systemhealth|systemstatusstate|overall unit|agentstatus', re.I
)
UPDATE = re.compile(r'upgrade|update|firmware avail', re.I)
# a fault that only says that something optional is not there or not used: memory card or network share of a camera, telephone
# line without account, socket without cable
UNUSED = re.compile(
    r'storage status|reg(istration)? status|not registered|enet port\d* link|modem connection|sip status line', re.I
)
SUPPLY = re.compile(r'(?:power ?supply|\bpsu?)\D{0,3}(\d+(?:\.\d+)?)', re.I)
READING_WORDS = re.compile(
    r'\s+(status|condition|operation progress|remaining rated.*|rpm|speed|tach|temp(erature)?)$', re.I
)  # which reading of the part it is
CPU_NUMBER = re.compile(r'\b(?:cpu|processor|proc) ?#?(\d+)', re.I)
CONTROLLER_APS = re.compile(r'connected ap|\baps? connected|associated ap', re.I)


def part_of(row: dict[str, Any]) -> str:
    text = f"{row.get('sensor_type') or ''} {row.get('sensor_descr') or ''}"
    return next((part for part, rx in PARTS_RE if rx.search(text)), 'other')


def _float(v: Any) -> float | None:
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def _round(v: float | None, digits: int = 1) -> float | None:
    return None if v is None else round(v, digits)


def _tail(index: Any) -> str:
    """Index of the part, the same for all its sensors: « hdStatus.1 » and « diskTemperture.1 » -> « 1 »."""
    head, dot, rest = str(index or '').partition('.')
    return rest if dot and not head.isdigit() else str(index or '')


def _level(row: dict[str, Any]) -> str:
    return LEVELS.get(str(row.get('state_generic_value')), 'unknown')


def _worst(levels: Iterable[str]) -> str:
    found = [x for x in levels if x in SEVERITY]
    return min(found, key=SEVERITY.index) if found else 'unknown'


def _name(text: str | None) -> str:
    """Name of a part, without the words that say which reading it is."""
    s = READING_WORDS.sub('', text or '')
    s = re.sub(r'\b(status|condition)\s+(?=#)', '', s, flags=re.I)
    s = re.sub(r'^disk #(?=port)', '', s, flags=re.I)
    return re.sub(r'^DIMM\.Socket\.', '', s).strip()


def _alike(a: str, b: str) -> bool:
    a, b = a.lower(), b.lower()
    return not a or not b or a.startswith(b) or b.startswith(a)


def _add_state(part: dict[str, Any], row: dict[str, Any]) -> None:
    """Several sensors speak of the same part (state, S.M.A.R.T...): the worst one is its state."""
    level = _level(row)
    if part['level'] is None or SEVERITY.index(level) < SEVERITY.index(part['level']):
        part.update(level=level, text=row.get('state_descr') or '')


def _find(parts: dict[Any, dict[str, Any]], key: Any, name: str, blank: dict[str, Any]) -> dict[str, Any]:
    if key in parts and not _alike(parts[key]['name'], name):  # two tables with the same numbers, for different parts
        key = (key, name)
    part = parts.setdefault(key, dict(name=name, level=None, text='', **blank))
    if len(name) > len(part['name']):
        part['name'] = name
    return part


def _supply_key(row: dict[str, Any]) -> str | None:
    m = SUPPLY.search(row.get('sensor_descr') or '')
    return m.group(1).rpartition('.')[2] if m else None


def _done(parts: Iterable[dict[str, Any]]) -> list[dict[str, Any]]:
    return [dict(p, level=p['level'] or 'unknown') for p in parts][:MAX_PARTS]


def parts(sensors: list[dict[str, Any]]) -> dict[str, Any]:
    """{disks, arrays, supplies, fans, modules, processors, temperatures, states, power_w} of one device."""
    disks: dict[Any, dict[str, Any]] = {}
    arrays: dict[Any, dict[str, Any]] = {}
    supplies: dict[Any, dict[str, Any]] = {}
    fans: dict[Any, dict[str, Any]] = {}
    modules: dict[Any, dict[str, Any]] = {}
    processors: dict[Any, dict[str, Any]] = {}
    states, temperatures = [], []
    total = None

    disk = dict(temperature_c=None, temperature_high=None, endurance_percent=None, bad_sectors=None)
    supply = dict(voltage_v=None, current_a=None, power_w=None)
    for r in (r for r in sensors if r['sensor_class'] == 'state' and r.get('state_descr') is not None):
        part, key, name = part_of(r), _tail(r.get('sensor_index')), _name(r.get('sensor_descr'))
        if part == 'disk':
            _add_state(_find(disks, key, name, disk), r)
        elif part in ('array', 'controller'):
            _add_state(_find(arrays, (part, key), name, dict(kind=part)), r)
        elif part == 'supply':
            _add_state(_find(supplies, _supply_key(r) or key.rpartition('.')[2], name, supply), r)
        elif part == 'fan':
            _add_state(_find(fans, name.lower() or key, name, dict(speed=None, unit='rpm')), r)
        elif part == 'module':
            _add_state(_find(modules, key, name, {}), r)
        elif part == 'processor':
            p = processors.setdefault(
                key, dict(name='', level=None, text='', model='', temperature_c=None, temperature_high=None)
            )
            if CPU_NUMBER.search(name) and len(name) < 16:
                p['name'] = name
            else:
                p['model'] = p['model'] or name
            _add_state(p, r)
        else:
            text = f"{r.get('sensor_type') or ''} {r.get('sensor_descr') or ''}"
            level = _level(r)
            if re.search(r'voltageprobe|amperageprobe|sc2voltage', text, re.I) and level in ('ok', 'unknown'):
                continue  # dozens of them on a server: only those that are wrong
            states.append(
                dict(
                    name=r.get('sensor_descr') or '',
                    text=r['state_descr'],
                    level='info' if level != 'ok' and (UPDATE.search(text) or UNUSED.search(text)) else level,
                    overall=bool(GLOBAL_STATE.search(text)),
                )
            )

    for r in sensors:
        value, cls = _float(r['sensor_current']), r['sensor_class']
        if value is None or cls == 'state':
            continue
        descr, key = r.get('sensor_descr') or '', _tail(r.get('sensor_index'))
        name, low, high = _name(descr), _float(r.get('sensor_limit_low')), _float(r.get('sensor_limit'))
        owner = disks.get(key) or disks.get((key, name))
        if owner and not _alike(owner['name'], name):
            owner = None
        if cls == 'fanspeed' or (cls == 'percent' and re.search(r'\bfan', descr, re.I)):
            fan = _find(fans, name.lower() or key, name, dict(speed=None, unit='rpm'))
            fan.update(speed=_round(value, 0), unit='%' if cls == 'percent' else 'rpm')
            if fan['level'] in (None, 'ok'):
                fan['level'] = 'warning' if low is not None and value < low else 'ok'
        elif cls == 'percent' and owner and 'endurance' in f"{descr} {r.get('sensor_index')}".lower():
            # 0 is what a card says of a disk that has no such counter; a worn SSD changes its state
            owner['endurance_percent'] = _round(value, 0) if 0 < value <= 100 else None
        elif cls == 'count' and owner and value >= 0:  # -1: the disk does not say
            owner['bad_sectors'] = int(value)
        elif cls == 'temperature' and value > 0:  # 0: probe not fitted
            if owner:
                owner.update(temperature_c=_round(value), temperature_high=_round(high))
                owner['name'] = max(
                    owner['name'], name, key=len
                )  # some brands give the model with the temperature only
            else:
                temperatures.append(dict(name=name or descr, value=_round(value), high=_round(high)))
        elif cls in ('voltage', 'current', 'power'):
            number = _supply_key(r)
            if (
                number is not None
                and (number in supplies or cls == 'power' or not supplies)
                and 'output' not in descr.lower()
            ):
                field = {'voltage': 'voltage_v', 'current': 'current_a', 'power': 'power_w'}[cls]
                s = _find(supplies, number, f'PSU {number}' if number not in supplies else '', supply)
                if s[field] is None:
                    s[field] = _round(value, 2)
            elif (
                cls == 'power'
                and total is None
                and re.search(r'\bpwr\b|consumption|total|input power', descr, re.I)
                and not re.search(r'idle|peak|potential|max', descr, re.I)
            ):
                total = _round(value, 0)

    # the temperature of each processor, when there is one for each: some brands count them from 0, others from 1
    numbered = {}
    for x in temperatures:
        m = CPU_NUMBER.search(x['name'])
        if m and int(m.group(1)) not in numbered:
            numbered[int(m.group(1))] = x
    sockets = [p for p in processors.values() if p['level'] != 'unknown']
    if sockets and len(sockets) == len(numbered):
        for p, (number, x) in zip(sockets, sorted(numbered.items()), strict=True):
            p.update(name=p['name'] or f'CPU {number}', temperature_c=x['value'], temperature_high=x['high'])
            temperatures.remove(x)
    given = [s['power_w'] for s in supplies.values() if s['power_w'] is not None]
    if total is None and given:
        total = _round(sum(given), 0)
    temperatures.sort(
        key=lambda x: x['value'] - x['high'] if x['high'] else -999, reverse=True
    )  # the nearest to its limit first
    states.sort(key=lambda s: SEVERITY.index(s['level']))
    return dict(
        disks=sorted(
            _done(disks.values()), key=lambda d: [int(n) for n in re.findall(r'\d+', d['name'])][:4] or [1 << 30]
        ),
        arrays=_done(arrays.values()),
        supplies=_done(supplies.values()),
        fans=_done(fans.values()),
        modules=_done(modules.values()),
        processors=_done(processors.values()),
        temperatures=temperatures[:MAX_TEMPERATURES],
        states=states[:MAX_STATES],
        power_w=total,
    )


HARDWARE = ('disks', 'arrays', 'supplies', 'fans', 'modules', 'processors', 'temperatures')

# ---- volumes, load, Wi-Fi

PSEUDO = re.compile(
    r'^/(dev|run|proc|sys|tmp|snap|boot|var/lib/(docker|containers|kubelet|lxcfs)|mnt/(hda_root|ext)|media|cdrom|etc|rom|compress|lib/firmware)(/|$)'
    r'|^(tmpfs|devtmpfs|overlay|udev)|/\.system|/ROOT(/|$)|loop\d',
    re.I,
)


def volumes(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Volumes that hold something, the fullest first; memory file systems and doubles (same volume mounted twice) left out."""
    out: dict[Any, dict[str, Any]] = {}
    for r in rows:
        name, size, used = (
            (r.get('storage_descr') or '').strip(),
            _float(r.get('storage_size')),
            _float(r.get('storage_used')),
        )
        if not size or size <= 0 or PSEUDO.search(name):
            continue
        percent = _float(r.get('storage_perc'))
        if percent is None:
            percent = 100 * (used or 0) / size
        windows = re.match(r'([A-Z]:)\\', name)
        name = windows.group(1) if windows else name
        kept = out.get((size, used))
        if kept is None or len(name) < len(kept['name']):
            out[(size, used)] = dict(
                name=name,
                size_bytes=int(size),
                used_bytes=None if used is None else int(used),
                percent=_round(percent, 0),
            )
    return sorted(out.values(), key=lambda v: (-v['percent'], v['name']))[:MAX_VOLUMES]


def load(cpus: list[dict[str, Any]], pools: list[dict[str, Any]]) -> dict[str, Any]:
    """{cpu_percent, cpu_count, cpu_model, memory_percent, memory_bytes, swap_percent}: mean of the processors, system memory."""
    usage = [v for v in (_float(c.get('processor_usage')) for c in cpus) if v is not None]
    names = {(c.get('processor_descr') or '').strip() for c in cpus}
    model = names.pop() if len(names) == 1 else ''

    def pool(cls: str) -> dict[str, Any]:
        return next((p for p in pools if (p.get('mempool_class') or 'system') == cls), {})

    system, swap = pool('system'), pool('swap')
    total = _float(system.get('mempool_total'))
    return dict(
        cpu_percent=_round(sum(usage) / len(usage), 0) if usage else None,
        cpu_count=len(usage) or None,
        cpu_model='' if re.fullmatch(r'(processor|cpu|unknown.*|)', model, re.I) else model,
        memory_percent=_round(_float(system.get('mempool_perc')), 0),
        memory_bytes=int(total) if total else None,
        swap_percent=_round(_float(swap.get('mempool_perc')), 0),
    )


def wifi(sensors: list[dict[str, Any]], known: bool = False) -> dict[str, Any] | None:
    """{access_points, licences_total, licences_used, licences_left} of a Wi-Fi controller; None: it is not one. `known`: LibreNMS
    lists access points under it."""
    aps, licences = [], {}
    for r in sensors:
        value, index = _float(r['sensor_current']), str(r.get('sensor_index') or '')
        if r['sensor_class'] != 'count' or value is None:
            continue
        if CONTROLLER_APS.search(r.get('sensor_descr') or ''):
            aps.append(value)
        elif index.startswith('licenses.'):
            licences[index.partition('.')[2]] = int(value)
    if not aps and not known:
        return None
    used, left, total = licences.get('consumed'), licences.get('remaining'), licences.get('total')
    if total is None and used is not None and left is not None:
        total = used + left
    return dict(
        access_points=int(sum(aps)) if aps else None, licences_total=total, licences_used=used, licences_left=left
    )


# ---- machines


def brand_of(device: dict[str, Any]) -> str:
    os_ = (device.get('os') or '').lower()
    known = next((brand for rx, brand in OS_BRANDS if rx.search(os_)), '')
    if known:
        return known
    for text in (device.get('hardware'), f"{device.get('os') or ''} {device.get('sysDescr') or ''}"):
        for name, rx in BRANDS:
            if re.search(rx, text or '', re.I):
                return name
    return ''


def model_of(device: dict[str, Any], brand: str) -> str:
    model = re.sub(
        r'^(dell|hpe?|vmware|lenovo|cisco)( inc\.?| emc)?\s+', '', (device.get('hardware') or '').strip(), flags=re.I
    )
    if re.match(r'(generic|amd x64|intel x64|x86|amd64)', model, re.I):  # the architecture, not a model
        return ''
    return re.sub(rf'^{re.escape(brand)}\s+', '', model, flags=re.I) if brand else model


def serial_of(device: dict[str, Any]) -> str:
    serial = (device.get('serial') or '').strip()
    return '' if len(serial) < 5 or NOT_A_SERIAL.match(serial) else serial


def name_of(device: dict[str, Any]) -> str:
    """Name shown by LibreNMS; when it is only an address, the name the machine gives itself."""
    name, own = device_name(device), (device.get('sysName') or '').strip()
    return own if own and ipv4(name) and not ipv4(own) else name


def member(device: dict[str, Any], address: str, down_since: int | None) -> dict[str, Any]:
    up = bool(device.get('status'))
    return dict(
        device_id=device['device_id'],
        role='card' if device.get('type') == 'management' else 'system',
        name=name_of(device),
        address=address,
        system=SYSTEMS.get(device.get('os') or '', ''),
        version=device.get('version') or '',
        uptime_seconds=int(device['uptime']) if up and device.get('uptime') else None,
        reachable=up,
        down_since=None if up else down_since,
        polled_at=device.get('last_polled_ts'),
    )


def reason(code: str, level: str, names: list[str]) -> dict[str, Any]:
    return dict(code=code, level=level, count=len(names), names=[n for n in names if n][:3])


def reasons(m: dict[str, Any], volume: tuple[int, int] = (VOLUME_WARNING, VOLUME_CRITICAL)) -> list[dict[str, Any]]:
    """What is to be looked at, the most serious first: [{code, level, count, names}]. The readings of a device that does not
    answer are its last ones: they say nothing about now."""
    out = []

    def add(code: str, level: str, names: Iterable[str]) -> None:
        names = list(names)
        if names:
            out.append(reason(code, level, names))

    down = [x for x in m['members'] if not x['reachable']]
    add('offline', 'critical', [x['name'] for x in down if x['device_id'] == m['device_id']])
    add('card_offline', 'warning', [x['name'] for x in down if x['device_id'] != m['device_id']])
    if any(x['reachable'] for x in m['members'] if x['device_id'] == m['hardware_from']):
        for code, key in (
            ('disk', 'disks'), ('array', 'arrays'), ('supply', 'supplies'), ('fan', 'fans'), ('module', 'modules'),
            ('processor', 'processors'),
        ):  # fmt: skip
            bad = [p for p in m[key] if p['level'] in ('critical', 'warning')]
            add(code, _worst(p['level'] for p in bad), [p['name'] for p in bad])
        add('sectors', 'warning', [p['name'] for p in m['disks'] if p['bad_sectors']])
        add('endurance', 'warning', [p['name'] for p in m['disks'] if (p['endurance_percent'] or 100) <= ENDURANCE_LOW])
        hot = [(p['name'], p['temperature_c'], p['temperature_high']) for p in m['disks'] + m['processors']]
        hot += [(x['name'], x['value'], x['high']) for x in m['temperatures']]
        add('temperature', 'warning', [name for name, value, high in hot if value and high and value > high])
        # the overall state repeats what a part already said; alone, it is the only one to say it
        overall = [s for s in m['states'] if s['overall'] and s['level'] in ('critical', 'warning')]
        if not any(r['code'] not in ('offline', 'card_offline') for r in out):
            add('state', _worst(s['level'] for s in overall), [s['name'] for s in overall])
        add('state', 'warning', [s['name'] for s in m['states'] if not s['overall'] and s['level'] == 'critical'])
    if m['reachable']:
        full = [v for v in m['volumes'] if v['percent'] >= volume[0]]
        add(
            'volume',
            'critical' if any(v['percent'] >= volume[1] for v in full) else 'warning',
            [v['name'] for v in full],
        )
        for code, consumable in (('toner', 'toner'), ('waste_toner', 'waste'), ('paper', 'paper')):
            low = [c for c in m['consumables'] if c['kind'] == consumable and c['level'] == 'warning']
            add(code, 'warning', [c['name'] for c in low])
        add('licences', 'warning', [''] if m['wifi'] and m['wifi']['licences_left'] == 0 else [])
    return sorted(out, key=lambda r: SEVERITY.index(r['level']))


NO_SYSTEM: dict[str, Any] = dict(
    os=None, memory_pools=[], ports=[], outages_30d=None, dhcp=[], guests=[], sessions=None, processes=None, consumables=[]
)  # fmt: skip


def machine(
    kind: str, group: list[dict[str, Any]], volume: tuple[int, int] = (VOLUME_WARNING, VOLUME_CRITICAL)
) -> dict[str, Any]:
    """One entry of the `equipment` document from the devices of one box: [{device, member, parts, load, volumes, wifi, location,
    inner}] (inner: what analysis/systems.py reads), the system before its management card."""
    group = sorted(group, key=lambda x: (x['member']['role'] == 'card', x['device']['device_id']))
    main = group[0]
    # the box is described by the one that reads the most of it: the card when there is one
    source = max(group, key=lambda x: sum(len(x['parts'][k]) for k in HARDWARE))
    brand = next((b for b in (brand_of(x['device']) for x in (source, *group)) if b), '')
    m = dict(
        device_id=main['device']['device_id'],
        kind=kind,
        name=main['member']['name'],
        brand=brand,
        model=next((x for x in (model_of(g['device'], brand) for g in (source, *group)) if x), ''),
        serial=next((x for x in (serial_of(g['device']) for g in group) if x), ''),
        location=next(
            (g['location'] for g in group if len(g['location']) > 1 and g['location'].lower() != 'unknown'), ''
        ),
        reachable=main['member']['reachable'],
        members=[g['member'] for g in group],
        hardware_from=source['device']['device_id'],
        **main['load'],
        # those of a printer or of an access point are its own flash memories, always full
        volumes=[]
        if kind == 'printer' or main['device'].get('type') == 'wireless'
        else next((g['volumes'] for g in group if g['volumes']), []),
        wifi=main['wifi'],
        **source['parts'],
        **main.get('inner', NO_SYSTEM),
    )
    m['detailed'] = bool(
        any(m[k] for k in (*HARDWARE, 'states', 'volumes', 'wifi', 'consumables'))
        or m['cpu_percent'] is not None
        or m['memory_percent'] is not None
    )
    m['reasons'] = reasons(m, volume)
    m['programs'] = None
    m['pages'] = None
    m['wear'] = None
    return with_health(m)


def with_health(m: dict[str, Any]) -> dict[str, Any]:
    m['health'] = m['reasons'][0]['level'] if m['reasons'] else 'ok' if m['detailed'] else 'unknown'
    return m


def add_programs(m: dict[str, Any], programs: dict[str, Any], found: Iterable[tuple[str, str, list[str]]]) -> None:
    """The watched programs of a machine (analysis/programs.py) and what they add to its reasons."""
    m['programs'] = programs
    add_reasons(m, found)


def add_reasons(m: dict[str, Any], found: Iterable[tuple[str, str, list[str]]]) -> None:
    m['reasons'] += [reason(code, level, names) for code, level, names in found]
    m['reasons'].sort(key=lambda r: SEVERITY.index(r['level']))
    with_health(m)


KINDS = ('server', 'storage', 'printer', 'wifi_controller', 'other')
FAMILIES = {  # type of LibreNMS -> kind
    'server': 'server', 'management': 'server', 'storage': 'storage', 'printer': 'printer', 'wireless': 'wifi_controller',
}  # fmt: skip


def machines(
    rows: list[dict[str, Any]], volume: tuple[int, int] = (VOLUME_WARNING, VOLUME_CRITICAL)
) -> list[dict[str, Any]]:
    """Every machine, from the rows [{device, member, parts, load, volumes, wifi, location}]: a card joins the server that has its
    serial number. A « management » device that shows no hardware (KVM, console server) is one of the « other » devices."""
    groups: dict[Any, list[dict[str, Any]]] = {}
    for r in rows:
        kind, serial = r['device'].get('type'), serial_of(r['device'])
        if kind == 'management' and not any(r['parts'][k] for k in HARDWARE):
            kind = 'other'
        if kind == 'wireless' and r['wifi'] is None:  # an access point or a radio link read by SNMP, not a controller
            kind = 'other'
        family = FAMILIES.get(kind, 'other')
        groups.setdefault((family, serial or r['device']['device_id']), []).append(r)
    out = []
    for (family, _), group in groups.items():
        cards = [x for x in group if x['member']['role'] == 'card']
        if len(group) == 2 and len(cards) == 1:
            out.append(machine(family, group, volume))
        else:  # several systems with one serial number: a virtual machine that copies its host, or a clone; not one box
            out += [machine(family, [x], volume) for x in group]
    return sorted(
        out,
        key=lambda m: (KINDS.index(m['kind']), m['name'].lower(), m['device_id']),
    )
