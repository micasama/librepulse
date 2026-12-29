"""recognition.py - type of a device seen on a switch port, with how sure the type is and what proves it.

Nothing specific to one organisation: naming conventions are settings (NAMING_PATTERN) or validated in the interface,
and manual corrections win over everything. The vendor tables are detection data (IEEE registry names), not settings.

Proof levels, strongest first:
  manual    fixed by hand in the interface (type and name)
  certain   followed by LibreNMS, announced in LLDP, maker's default host name, validated naming pattern,
            virtualisation MAC prefix, Wi-Fi client behind an access point proven by LLDP
  high      vendor that makes only this kind of device; Wi-Fi client behind an access point located by ARP + MAC table
  probable  vendor that makes several kinds of devices: the most common one
  to_check  host name and vendor disagree (old DNS record on a reassigned address...)
  unknown   nothing allows a conclusion

micasama - GPL-3.0-or-later
"""

from __future__ import annotations

import dataclasses
import re
from collections.abc import Iterable

DEVICE_TYPES = (
    'workstation',
    'laptop',
    'phone',
    'printer',
    'camera',
    'access_point',
    'server',
    'storage',
    'virtual_machine',
    'virtual_host',
    'building_automation',
    'payment_terminal',
    'access_control',
    'audio_video',
    'firewall',
    'isp_router',
    'switch',
    'ups',
    'mobile',
    'iot',
    'office_equipment',
    'mini_pc',
    'management_card',
    'wifi_controller',
    'network_device',
    'wifi_client',
    'unknown',
)
PROOF_LEVELS = ('manual', 'certain', 'high', 'probable', 'to_check', 'unknown')
RANDOM_VENDOR = 'random'  # marker returned by vendor_of() for a locally administered (random) MAC address


def words(*patterns: str) -> re.Pattern:
    """Whole-word pattern: 'oki' does not match 'Nokia', 'canon' does not match 'Canonical'."""
    return re.compile(r'(?<![a-z0-9])(' + '|'.join(patterns) + r')(?![a-z0-9])', re.I)


def vendor_word_pattern(vendor: str) -> re.Pattern:
    return words(re.escape(vendor.lower()))


# vendors that make only this kind of device (level "high"); former names, subsidiaries and brands included
SURE_VENDORS = [
    (
        'phone',
        words(
            r'mitel\w*',
            r'aastra',
            r'ale international',
            r'alcatel[- ]lucent enterprise',
            r'polycom',
            r'yealink',
            r'snom',
            r'avaya',
            r'grandstream',
            r'fanvil',
            r'gigaset',
            r'unify',
            r'siemens enterprise communications',
            r'htek',
            r'escene',
            r'auerswald',
            r'spectralink',
            r'ascom',
            r'akuvox',
            r'2n telekomunikace',
        ),
    ),
    (
        'camera',
        words(
            r'axis comm\w*',
            r'hikvision',
            r'dahua',
            r'hanwha',
            r'bosch security\w*',
            r'vivotek',
            r'mobotix',
            r'uniview',
            r'avigilon',
            r'i-pro',
            r'milesight',
            r'ezviz',
            r'reolink',
            r'pelco',
            r'flir',
            r'point grey\w*',
        ),
    ),
    (
        'printer',
        words(
            r'canon',
            r'brother',
            r'ricoh',
            r'nashuatec',
            r'gestetner',
            r'lanier',
            r'savin',
            r'rex[- ]rotary',
            r'konica',
            r'minolta',
            r'kyocera document',
            r'kyocera mita',
            r'utax',
            r'triumph[- ]adler',
            r'lexmark',
            r'xerox',
            r'fujifilm business innovation',
            r'seiko epson',
            r'epson',
            r'sharp corp\w*',
            r'sharp manufacturing',
            r'toshiba tec',
            r'tokyo electric',
            r'oki data',
            r'oki electric',
            r'okidata',
            r'olivetti',
            r'muratec',
            r'murata machinery',
            r'zebra technologies',
            r'pantum',
            r'sato corp\w*',
            r'intermec',
            r'printronix',
            r'riso kagaku',
            r'star micronics',
            r'kpax',
        ),
    ),
    ('access_point', words(r'ruckus\w*', r'cisco meraki', r'mist systems')),
    (
        'ups',
        words(
            r'american power conversion',
            r'apc',
            r'eaton',
            r'riello',
            r'socomec',
            r'vertiv',
            r'liebert',
            r'emerson network power',
            r'cyberpower',
            r'cyber power',
            r'salicru',
            r'infosec communication',
        ),
    ),
    (
        'virtual_machine',
        words(r'vmware', r'xensource', r'qemu', r'proxmox', r'nutanix', r'parallels', r'pcs systemtechnik', r'red hat'),
    ),
    ('server', words(r'super micro', r'supermicro', r'inspur', r'tyan\w*')),
    (
        'storage',
        words(
            r'netapp',
            r'synology',
            r'qnap',
            r'pure storage',
            r'emc',
            r'dell emc',
            r'clariion',
            r'nimble storage',
            r'buffalo',
            r'infortrend',
            r'promise technology',
            r'qsan',
            r'asustor',
            r'terramaster',
        ),
    ),
    (
        'building_automation',
        words(
            r'siemens ag',
            r'siemens switzerland',
            r'wago',
            r'phoenix contact',
            r'beckhoff',
            r'schneider electric industries',
            r'moxa',
            r'sollae',
            r'lantronix',
            r'microchip',
            r'digi international',
            r'advantech',
            r'hms industrial',
            r'distech',
            r'trend control',
            r'sauter',
            r'fr\. sauter',
            r'honeywell',
            r'johnson controls',
            r'wit s\.?a',
            r'sofrel',
            r'lacroix',
            r'telemecanique\w*',
            r'toradex',
            r'weintek\w*',
            r'phytec\w*',
        ),
    ),
    ('payment_terminal', words(r'ingenico\w*', r'verifone', r'worldline', r'pax technology')),
    (
        'access_control',
        words(
            r'salto systems',
            r'horoquartz',
            r'hid global',
            r'til technologies',
            r'stid',
            r'dormakaba',
            r'paxton',
            r'commend\w*',
        ),
    ),
    (
        'audio_video',
        words(
            r'guangzhou shiyuan\w*',
            r'barco',
            r'extron\w*',
            r'crestron',
            r'amino communications',
            r'vidisys',
            r'iiyama',
            r'kramer',
            r'logitech',
            r'kyocera display',
        ),
    ),
    (
        'firewall',
        words(
            r'stormshield',
            r'netasq',
            r'palo alto networks',
            r'sophos',
            r'watchguard',
            r'check point',
            r'sonicwall',
            r'netgate',
            r'deciso',
            r'forcepoint',
            r'barracuda',
            r'clavister',
        ),
    ),
    (
        'isp_router',
        words(r'askey', r'sagemcom', r'arcadyan', r'technicolor', r'sercomm\w*', r'altice labs', r'sfr', r'netis'),
    ),
    ('iot', words(r'espressif', r'tuya', r'allterco')),
    ('office_equipment', words(r'pitney bowes', r'neopost', r'quadient')),
    ('mini_pc', words(r'raspberry pi\w*', r'solidrun', r'dfi', r'jwipc\w*', r'jump industrielle\w*')),
    ('switch', words(r'westermo\w*', r'hirschmann\w*', r'3com', r'ifotec')),
    (
        'mobile',
        words(
            r'xiaomi',
            r'huawei device',
            r'oneplus',
            r'oppo',
            r'vivo mobile',
            r'motorola mobility',
            r'honor device',
            r'realme',
            r'nothing technology',
            r'fairphone',
            r'tcl communication',
        ),
    ),
]
# vendors that make several kinds of devices: the most common one (level "probable"); order matters
PROBABLE_VENDORS = [
    ('server', words(r'hewlett packard enterprise', r'broadcom\w*', r'celestica')),
    ('firewall', words(r'fortinet')),
    (
        'workstation',
        words(
            r'hp inc',
            r'hewlett[- ]packard',
            r'hewlett',
            r'dell',
            r'lenovo',
            r'asustek',
            r'acer',
            r'fujitsu\w*',
            r'intel corp\w*',
            r'realtek',
            r'micro-star',
            r'gigabyte',
            r'giga-byte',
            r'bizlink',
            r'liteon',
            r'lite-on',
            r'azurewave',
            r'hon hai',
            r'foxconn',
            r'pegatron',
            r'wistron',
            r'quanta',
            r'compal',
            r'elitegroup',
            r'shuttle',
            r'getac',
            r'dynabook',
            r'toshiba client solutions',
            r'panasonic',
            r'apple',
            r'microsoft corp\w*',
            r'samsung',
            r'cloud network technology',
            r'lcfc',
            r'inventec\w*',
            r'primax',
            r'chongqing fugui',
            r'good way',
        ),
    ),
    (
        'access_point',
        words(r'aruba\w*', r'ubiquiti\w*', r'commscope', r'extreme networks', r'aerohive\w*', r'cambium\w*'),
    ),
    (
        'switch',
        words(
            r'tp-link',
            r'netgear',
            r'd-link',
            r'zyxel',
            r'tenda',
            r'cisco systems',
            r'procurve\w*',
            r'juniper',
            r'allied telesis',
            r'h3c',
            r'new h3c',
            r'ruijie',
            r'edgecore',
            r'edge[- ]core',
            r'mikrotik',
            r'routerboard\w*',
            r'arista\w*',
            r'brocade\w*',
            r'foundry networks',
            r'enterasys\w*',
            r'force10\w*',
            r'mellanox',
            r'alaxala',
            r'planet technology',
            r'trendnet',
            r'edimax',
            r'mercusys\w*',
            r'cudy',
            r'shenzhen cudy',
            r'engenius',
            r'fs com',
            r'fiberstore',
            r'lancom',
            r'perle',
            r'korenix',
            r'huawei technologies',
        ),
    ),
    ('camera', words(r'sony')),
    ('ups', words(r'legrand')),
]
# makers' default host names (level "certain"): valid in any organisation
DEFAULT_HOSTNAMES = [
    (
        'printer',
        re.compile(
            r'^(mfp\d|npi[0-9a-f]{4}|brn[0-9a-f]{4}|brw[0-9a-f]{4}|rnp[0-9a-f]{4}|kmbt|km[0-9a-f]{6}|xrx[0-9a-f]{4}|'
            r'et[0-9a-f]{6}|imprimante|copieur|printer|print-)',
            re.I,
        ),
    ),
    ('phone', re.compile(r'^(sep[0-9a-f]{12}|mitel|yealink|polycom|snom)', re.I)),
    ('camera', re.compile(r'^(axis-[0-9a-f]{12}|hikvision|ipcam|camera|cam-)', re.I)),
    ('laptop', re.compile(r'^(laptop|notebook|macbook)', re.I)),
    ('workstation', re.compile(r'^desktop-', re.I)),
    ('mobile', re.compile(r'^(iphone|ipad|android|galaxy|redmi|pixel-)', re.I)),
]
# what an LLDP neighbour announces about itself (name, model): level "certain"
LLDP_ANNOUNCES = [
    ('phone', re.compile(r'mitel|aastra|yealink|polycom|snom|avaya|ip ?phone|\bsip\b|grandstream', re.I)),
    ('camera', re.compile(r'^axis|camera|hikvision|dahua', re.I)),
    (
        'access_point',
        re.compile(
            r'ruckus|access ?point|\bap\b|unifi|aruba ap'
            r'|arubaos \(model: ?(ap-?)?\d{3}\w*\)'  # Aruba: a controller or a switch has a longer model
            r'|\bair-l?[acs]ap|\bc91\d\dax|\bhiveos\b|\bap\d{3,4}[a-z]*\b',  # Cisco, Extreme
            re.I,
        ),
    ),
    ('printer', re.compile(r'printer|\bmfp\b|e-studio|imagerunner|bizhub', re.I)),
]
# MAC prefixes reserved for virtual machines (Hyper-V, VMware, VirtualBox, KVM, Xen, Parallels, Proxmox, Nutanix)
VM_PREFIXES = (
    '00155d',
    '005056',
    '000c29',
    '000569',
    '001c14',
    '080027',
    '525400',
    '00163e',
    '001c42',
    'bc2411',
    '001dd8',  # Microsoft System Center (SCVMM)
    '506b8d',  # Nutanix AHV
    '506b8d',
)
# devices.type of LibreNMS -> device type
LIBRENMS_TYPES = {
    'printer': 'printer',
    'wireless': 'access_point',
    'server': 'server',
    'storage': 'storage',
    'power': 'ups',
    'network': 'switch',
    'firewall': 'firewall',
    'management': 'management_card',
    'appliance': 'network_device',
    'environment': 'building_automation',
    'collaboration': 'phone',
}


def bare_mac(mac: str | None) -> str:
    """'00:16:3A:00:00:01' -> '00163a000001'."""
    return re.sub(r'[^0-9a-f]', '', (mac or '').lower())


def colon_mac(mac: str | None) -> str:
    """'00163a000001' -> '00:16:3a:00:00:01' ('' when it is not 12 hex digits)."""
    m = bare_mac(mac)
    return ':'.join(m[i : i + 2] for i in range(0, 12, 2)) if len(m) == 12 else ''


def is_random_mac(mac: str | None) -> bool:
    """Locally administered address (bit 2 of the first byte): random (phones, recent laptops) or virtual."""
    m = bare_mac(mac)
    return len(m) == 12 and bool(int(m[:2], 16) & 2)


def is_vm_mac(mac: str | None) -> bool:
    return bare_mac(mac)[:6] in VM_PREFIXES


def vendor_of(mac: str | None, ouis: dict[str, str]) -> str:
    """Vendor from the IEEE registry LibreNMS keeps (longest prefix: MA-S 9, MA-M 7, MA-L 6 hex digits),
    RANDOM_VENDOR for a random address, '' when unknown."""
    m = bare_mac(mac)
    if len(m) >= 2 and m[1] in '26ae':
        return RANDOM_VENDOR
    for n in (9, 7, 6):
        if m[:n] in ouis:
            return ouis[m[:n]]
    return ''


CONTROL = re.compile(r'[\x00-\x1f\x7f-\x9f]')


def name_shape(name: str | None) -> str:
    """Shape of a host name: first label in lower case, digits as # (PC0042-B -> pc####-b); '' for numbers only."""
    n = ' '.join(CONTROL.sub(' ', name or '').split('.')[0].split()).lower()
    return '' if not n or re.fullmatch(r'[0-9-]+', n) else re.sub(r'[0-9]', '#', n)[:40].strip()


def valid_shape(shape: str) -> bool:
    """A shape name_shape() can give: names announced by LLDP or typed by people have spaces, accents, brackets..."""
    return 2 <= len(shape) <= 40 and shape == shape.strip() and not CONTROL.search(shape)


def type_from_vendor(vendor: str, extra: Iterable[tuple[str, re.Pattern]] = ()) -> tuple[str, str]:
    """(type, level) from the vendor alone: ('x', 'high'), ('x', 'probable') or ('unknown', 'unknown')."""
    for t, rx in list(extra) + SURE_VENDORS:
        if rx.search(vendor or ''):
            return t, 'high'
    for t, rx in PROBABLE_VENDORS:
        if rx.search(vendor or ''):
            return t, 'probable'
    return 'unknown', 'unknown'


@dataclasses.dataclass(frozen=True)
class Context:
    """What recognition knows about the network, once per run."""

    manual: dict[str, dict] = dataclasses.field(default_factory=dict)  # bare MAC -> {name, type}
    librenms: dict[str, str] = dataclasses.field(default_factory=dict)  # hostname or IP -> device type
    naming_patterns: dict[str, str] = dataclasses.field(default_factory=dict)  # shape -> device type
    vendor_types: tuple = ()  # [(type, pattern)] added sure vendors
    lldp: dict[str, str] = dataclasses.field(default_factory=dict)  # bare MAC -> announced text


@dataclasses.dataclass(frozen=True)
class Verdict:
    type: str
    level: str
    source: str  # proof.source of the data contract
    detail: str = ''


def classify(vendor: str, name: str, ip: str, mac: str, ctx: Context, wifi_client: str = '') -> Verdict:
    """Type of a device. `wifi_client`: '' (not behind an access point), 'proven' (access point announced in LLDP)
    or 'located' (access point found by ARP + MAC table: one level lower)."""
    m = bare_mac(mac)
    man = ctx.manual.get(m)
    if man and man.get('type') in DEVICE_TYPES:
        return Verdict(man['type'], 'manual', 'manual')
    t_vendor, l_vendor = type_from_vendor(vendor, ctx.vendor_types)
    lib = ctx.librenms.get(ip or '')
    if lib:
        if lib == 'network_device' and l_vendor == 'high':  # "appliance" of LibreNMS is vague: the vendor says more
            return Verdict(t_vendor, 'certain', 'librenms', vendor)
        return Verdict(lib, 'certain', 'librenms')
    announced = ctx.lldp.get(m)
    if announced:
        for t, rx in LLDP_ANNOUNCES:
            if rx.search(announced):
                return Verdict(t, 'certain', 'lldp', announced[:40])
    short = (name or '').split('.')[0]
    t_name, source, detail = '', '', ''
    for t, rx in DEFAULT_HOSTNAMES:
        if short and rx.search(short):
            t_name, source, detail = t, 'default_hostname', short
            break
    if not t_name and ctx.naming_patterns.get(name_shape(name)):
        t_name, source, detail = ctx.naming_patterns[name_shape(name)], 'naming_pattern', name_shape(name)
    if t_name:
        if l_vendor == 'high' and t_vendor != t_name:  # the name says workstation, the NIC says automation: undecided
            return Verdict(t_vendor, 'to_check', 'vendor_main_product', f'{vendor}; the name says {t_name}')
        return Verdict(t_name, 'certain', source, detail)
    if m[:6] in VM_PREFIXES:
        return Verdict('virtual_machine', 'certain', 'vendor_main_product', 'virtualisation MAC prefix')
    if wifi_client and (t_vendor, l_vendor) == ('access_point', 'high'):  # the access point's own second address
        return Verdict('access_point', 'high', 'vendor_main_product', vendor)
    if wifi_client:
        return Verdict('wifi_client', 'certain' if wifi_client == 'proven' else 'high', 'wifi_client')
    if l_vendor == 'high':
        return Verdict(t_vendor, 'high', 'vendor_main_product', vendor)
    if is_random_mac(m):
        return Verdict('unknown', 'unknown', 'random_mac')
    if l_vendor == 'probable':
        return Verdict(t_vendor, 'probable', 'vendor', vendor)
    return Verdict('unknown', 'unknown', 'none')


def announced_type(text: str) -> str:
    """Type announced in LLDP by an end device ('' when the text says nothing known)."""
    for t, rx in LLDP_ANNOUNCES:
        if rx.search(text or ''):
            return t
    return ''


# what a switch says of itself in LLDP or CDP. Not every network device: a radio link or a router is not to be added as one.
SWITCH_TEXT = re.compile(
    r'\bswitch\b|comware|procurve|arubaos-cx|catalyst|\bios \(tm\) c(29|35|36|37)\d\d|\bws-c\d{4}|\bnx-os\b|extremexos|edgeswitch'
    r'|\bicx ?\d{4}|powerconnect|\b(ex|qfx)\d{4}|juniper networks.* ethernet switch',
    re.I,
)
NOT_SWITCH = re.compile(r'\brouter\b|\bfirewall\b|\bvswitch\b|virtual switch|vmware|ap/sw', re.I)
# the name a switch has when nobody gave it one
FACTORY_NAME = re.compile(
    r'(hpe|hp|h3c|switch|cisco|netgear|quidway|huawei|dell|juniper|amnesiac|console|localhost|default'
    r'|(hp )?procurve( switch)?( \S+)?|(hpe?|aruba)-\d{4}\S*)$',
    re.I,
)


def says_switch(text: str) -> bool:
    """What a neighbour announces is the description of a switch."""
    return bool(SWITCH_TEXT.search(text or '')) and not NOT_SWITCH.search(text) and not announced_type(text)


def switch_model(text: str) -> str:
    """The line of an announced description that names the model: the first with « switch » and a number, else the first."""
    lines = [x.strip() for x in (text or '').splitlines() if x.strip()]
    named = (x for x in lines if re.search(r'\bswitch\b', x, re.I) and re.search(r'\d', x))
    return next(named, lines[0] if lines else '')


def is_factory_name(name: str, model: str = '') -> bool:
    """A name nobody chose: the brand, « Switch », or the model itself."""
    name = (name or '').strip()
    return bool(FACTORY_NAME.match(name)) or (len(name) > 3 and name.lower() == (model or '').strip().lower())
