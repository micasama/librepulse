"""test_ui_static.py - web interface (ui/): rules checked on the sources, without a browser (fast).

- markup reaches the page only through core/html.js (escaped by default);
- no global script, no inline script, style or event handler (strict Content-Security-Policy);
- no outside resource;
- French and English texts have the same keys, every key used by the code exists, every code of the data contract
  has a translation.

micasama - GPL-3.0-or-later
"""

import glob
import json
import os
import re
import sys
import unittest

sys.dont_write_bytecode = True
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, ROOT)
from librepulse.analysis import systems  # noqa: E402
from librepulse.server import update  # noqa: E402

UI = os.path.join(ROOT, 'ui')
SCHEMAS = os.path.join(ROOT, 'contract', 'schemas')
with open(os.path.join(SCHEMAS, 'maintenance.schema.json'), encoding='utf-8') as _f:
    MAINTENANCE = json.load(_f)['properties']['runs']['items']['properties']
with open(os.path.join(UI, 'components', 'server-logs.js'), encoding='utf-8') as _f:
    LOG_NAMES = [
        n
        for g in re.findall(r'\[(.*?)\]', re.search(r'const LOGS = (.*)', _f.read()).group(1))
        for n in re.findall(r"'(\w+)'", g)
    ]
PLURAL = {'zero', 'one', 'two', 'few', 'many', 'other'}

# Keys built at run time (t(`prefix.${value}`)): every value the code can give.
DEVICE_TYPES = [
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
]
with open(os.path.join(ROOT, 'contract', 'schemas', 'loops.schema.json'), encoding='utf-8') as f:
    LOOP = json.load(f)['properties']['loops']['items']['properties']
with open(os.path.join(ROOT, 'contract', 'schemas', 'loop-details.schema.json'), encoding='utf-8') as f:
    LOOP_CUTS = json.load(f)['properties']['items']['items']['properties']['cut_reason']['anyOf'][0]['enum']
LOOP_ROLES = LOOP['stranger']['anyOf'][0]['properties']['role']['enum']
with open(os.path.join(ROOT, 'contract', 'schemas', 'equipment.schema.json'), encoding='utf-8') as f:
    MACHINE = json.load(f)['properties']['equipment']['items']['properties']
RELAYS = ['neighbour', 'announced', 'optical', 'copper_module', 'described', 'seen', 'count']
PROGRAM = MACHINE['programs']['properties']['items']['items']['properties']
NEWS_SOURCES = ['certfr', 'cisa', 'cve', 'lmi']
with open(os.path.join(ROOT, 'contract', 'schemas', 'network-health.schema.json'), encoding='utf-8') as f:
    HEALTH = json.load(f)['properties']['checks']['items']['properties']
HEALTH_CODES = HEALTH['code']['enum']
with open(os.path.join(UI, 'core', 'network-health.js'), encoding='utf-8') as f:
    HEALTH_STEPS = {
        c: int(n) for c, n in re.findall(r'(\w+): (\d)[,\s]', f.read().split('ORDER = {')[1].split('};')[0])
    }
HEALTH_AREAS = [a for a in HEALTH['area']['enum'] if a != 'network']
HEALTH_BY_SWITCH = [*HEALTH_CODES[:10], 'no_neighbours', 'no_mac_table', 'no_stp']
HEALTH_GROUPS = [g for g in HEALTH['group']['enum'] if g]
HEALTH_WORDS = [
    'switch',
    'port',
    'mac',
    'ip',
    'vlan',
    'loop',
    'stp',
    'root',
    'lldp',
    'snmp',
    'community',
    'duplex',
    'syslog',
    'edge',
]
with open(os.path.join(ROOT, 'contract', 'schemas', 'thresholds.schema.json'), encoding='utf-8') as f:
    CONTRACT_THRESHOLDS = json.load(f)['properties']['thresholds']['items']['properties']
with open(os.path.join(ROOT, 'contract', 'examples', 'thresholds.json'), encoding='utf-8') as f:
    THRESHOLD_THEMES = {x['theme'] for x in json.load(f)['thresholds']}
with open(os.path.join(UI, 'i18n', 'en.json'), encoding='utf-8') as f:
    THRESHOLD_TEXTS = json.load(f)['settings']['thresholds']
THRESHOLDS = CONTRACT_THRESHOLDS['id']['enum']
COPY_FIELDS = [
    *('site', 'printer', 'model', 'serial', 'amount', 'remarks', 'copies', 'prints'),
    *(k + end for k in ('mono', 'low', 'colour', 'total') for end in ('', '_start', '_end')),
]
DYNAMIC_KEYS = {
    'equipment.list.filter': ['all', 'act', 'offline', 'toner', 'replace', 'soon', 'check', 'paper'],
    'equipment.list.machines': ['all', 'act', 'offline', 'hardware', 'full', 'programs', 'ping'],
    'ups.list.filter': ['all', 'act', 'away', 'offline'],
    'ups.list.source': ['normal', 'boost', 'trim', 'battery', 'bypass', 'off', 'other', 'unknown'],
    'equipment.list.wear': ['critical', 'warning', 'info', 'muted', 'ok'],
    'parts.kind': ['drum', 'fuser', 'transfer', 'developer', 'roller', 'kit', 'waste', 'other'],
    'parts.state': ['fault', 'replace', 'soon', 'check', 'unknown', 'ok'],
    'parts.count': ['critical', 'warning', 'info', 'ok'],
    'parts.printers': ['critical', 'warning', 'info', 'ok'],
    'parts.col': [
        *('site', 'location', 'printer', 'model', 'serial', 'address', 'kind', 'part', 'state', 'left', 'message')
    ],
    'copies.kind': ['mono', 'low', 'colour', 'total'],
    'copies.short': ['mono', 'low', 'colour'],
    'copies.price': ['mono', 'low', 'colour'],
    'copies.use': ['copies', 'prints'],
    'copies.col': COPY_FIELDS,
    'copies': ['usual_month', 'usual_last_month', 'usual_year'],
    'settings.thresholds': [
        *(k for k, v in THRESHOLD_TEXTS.items() if isinstance(v, str) or 'other' in v),
        *(f'{x}.{c}' for x in ('title', 'value', 'say', 'why', 'sensitive', 'quiet') for c in THRESHOLDS),
        *(f'{x}.{c}' for x in ('theme', 'about', 'empty') for c in THRESHOLD_THEMES),
        *(f'preset.{c}' for c in ('calm', 'recommended', 'vigilant')),
        *(f'preset_note.{c}' for c in ('calm', 'recommended', 'vigilant')),
        *(f'mood.{c}' for c in ('advised', 'between', 'sensitive', 'quiet')),
        *(
            f'note.{c}'
            for c in ('broadcast_storm', 'unusual_broadcast', 'ups_load', 'switch_temperature', 'program_stopped')
        ),
        *(f'unit.{c}' for c in ('percent', 'celsius')),
    ],
    'health.check': [
        *(f'{c}.{x}' for c in HEALTH_CODES for x in ('title', 'detail', 'plain', 'seen', 'why', 'done', 'ok')),
        *(f'{c}.step{n + 1}' for c, steps in HEALTH_STEPS.items() for n in range(steps)),
        *(f'{c}.unknown' for c in ('loop', 'stp_changes', 'stuck_slow', 'stp_root', 'no_neighbours', 'no_mac_table')),
        *(f'{c}.unknown' for c in ('no_stp', 'late_readings', 'no_syslog')),
    ],
    'health.cell': HEALTH_BY_SWITCH,
    'health.first': [*HEALTH_BY_SWITCH, 'nothing', 'unread', 'stp_seen'],
    'health.value': ['port_errors', 'port_outages', 'half_duplex', 'since', 'read'],
    'health.changes': ['switch', 'librenms'],
    'health.col': ['switch', 'health', 'first', *HEALTH_AREAS],
    'health.count': [*HEALTH_GROUPS, 'ok'],
    'health.count_note': [*HEALTH_GROUPS, 'ok'],
    'health.group': [*HEALTH_GROUPS, 'ok'],
    'health.group_note': HEALTH_GROUPS,
    'health.state': [*HEALTH_GROUPS, 'silent', 'ok', 'partly', 'unread'],
    'health.effort': ['hands', 'librenms', 'switch'],
    'health.effort_note': ['hands', 'librenms', 'switch'],
    'health.run': ['librenms', 'switch'],
    'health.weather': ['sun', 'fair', 'rain', 'storm'],
    'health.weather_text': ['sun', 'fair', 'rain', 'storm'],
    'health.words': [f'{w}.{x}' for w in HEALTH_WORDS for x in ('name', 'text')],
    'health.tab': ['network', 'switches'],
    'home.health_note': HEALTH_GROUPS,
    'home.health_note.title': ['first', 'weekly'],
    'home.todo': ['program', 'program_memory', 'software'],
    'equipment.programs.kind': PROGRAM['kind']['enum'],
    'equipment.programs.state': PROGRAM['state']['enum'],
    'equipment.programs.since': [x for x in PROGRAM['state']['enum'] if x != 'unknown'],
    'equipment.programs.tab': [*PROGRAM['kind']['enum'], 'chosen'],
    'equipment.programs.add': PROGRAM['kind']['enum'],
    'device': ['shown_name', 'location', 'brand', 'model'],
    'boards.dialog': ['private', 'private_help', 'shared', 'shared_help'],
    'decor': ['none', 'winter', 'spring', 'summer', 'autumn'],
    'alerts': ['risk', 'touches', 'read_here'],
    'alerts.filter': ['all', 'mine', 'certfr', 'cisa', 'cve'],
    'alerts.section': ['mine', 'others', 'list', 'done'],
    'alerts.kind': ['certfr_alert', 'certfr_notice', 'cisa', 'cve'],
    'alerts.by': ['sort', 'level', 'days', 'brand'],
    'alerts.sort': ['importance', 'newest', 'oldest', 'level', 'name', 'name_desc'],
    'alerts.sorted': ['newest', 'oldest', 'level', 'name', 'name_desc'],
    'alerts.level': ['all', 'exploited', 'ongoing', 'critical'],
    'settings.news': [
        *(f'home_speed.{v}' for v in ('slow', 'normal', 'fast')),
        *(f'filter.{v}' for v in ('all', 'mine')),
    ],
    'settings.news.content': ['alerts', 'all'],
    'settings.news.source': NEWS_SOURCES,
    'settings.news.source_note': NEWS_SOURCES,
    'settings.news.access': ['direct', 'proxy'],
    'settings.news.error': ['unreachable', 'refused', 'http', 'too_large', 'format', 'address'],
    'aggregates': ['deduced', 'deduced_help', 'probable', 'probable_help', 'unknown', 'unknown_help'],
    'who.behind': ['ap', 'desk', 'host', 'link', 'none', 'one', 'phone', 'several', 'relay'],
    'who.relay': RELAYS,
    'findings.relay': RELAYS,
    'firewalls.stat': ['alerts', 'alone', 'boxes', 'pairs', 'to_confirm', 'unfollowed'],
    'firewalls.col': [
        'address',
        'brand',
        'description',
        'ha',
        'interface',
        'links',
        'model',
        'name',
        'pair',
        'proof',
        'role',
        'serial',
        'speed',
        'state',
        'version',
    ],
    'firewalls.model': ['confirmed', 'refused', 'to_confirm', 'unknown', 'catalogue'],
    'firewalls.role': ['active', 'alone', 'passive', 'unknown'],
    'firewalls.ha': ['deduced', 'off', 'on_degraded', 'on_ok', 'on_unknown', 'unknown'],
    'firewalls.ha_help': ['off', 'unknown'],
    'firewalls.pair_proof': ['addresses', 'ha_link', 'ha_sensor', 'port_descriptions', 'shared_mac'],
    'firewalls.link_source': ['description', 'lldp', 'mac_table'],
    'firewalls.socket': ['disabled', 'down', 'up'],
    'firewalls.note': [
        'license',
        'ng2100',
        'option_psu',
        'pa850',
        'previous',
        'rear_unknown',
        'rugged',
        'sn3100',
        'wifi',
        'xgs4500',
        'xgs_bay',
    ],
    'firewalls.source': ['drawn', 'listed', 'netbox'],
    'settings.catalogue.origin': ['shipped', 'downloaded', 'imported'],
    'settings.catalogue.error': [
        'unreachable',
        'refused',
        'http',
        'too_large',
        'format',
        'address',
        'older',
        'unreadable',
        'unknown',
    ],  # fmt: skip
    'ups.col': ['ups', 'state', 'battery', 'runtime', 'load'],
    'ups.fed': ['normal', 'boost', 'trim', 'battery', 'bypass', 'off', 'other', 'unknown'],
    'ups.health': ['ok', 'warning', 'critical', 'unknown', 'offline'],
    'ups.reason': [
        'offline',
        'output_off',
        'on_battery',
        'battery_low',
        'battery_failed',
        'overload',
        'bypass',
        'alarms',
        'battery_replace',
        'test_failed',
        'charge',
        'temperature',
        'state',
    ],
    'equipment.col': [
        *('disk', 'state', 'temperature', 'endurance', 'sectors'),
        *('card', 'speed', 'received', 'sent', 'errors', 'mac'),
    ],
    'equipment.followed': ['server', 'storage', 'wifi_controller'],
    'equipment.health': ['ok', 'warning', 'critical', 'unknown', 'offline', 'ping'],
    'equipment.kind': MACHINE['kind']['enum'],
    'equipment.tab': ['physical', 'storage', 'system', 'ups', 'wifi', 'printer', 'other'],
    'equipment.home.family': ['infra', 'desk', 'building', 'network'],
    'equipment.browse': ['all', 'all_note', 'watch', 'watch_note', 'offline', 'offline_note', 'seen', 'seen_note'],
    'equipment.find.state': ['watch', 'offline', 'followed', 'seen'],
    'equipment.find.col': ['device', 'address', 'brand', 'place', 'entity', 'state'],
    'equipment.find.csv': [
        'device',
        'type',
        'address',
        'mac',
        'brand',
        'switch',
        'port',
        'description',
        'entity',
        'place',
        'state',
    ],  # fmt: skip
    'equipment.printer': MACHINE['consumables']['items']['properties']['kind']['enum'],
    'equipment.side': ['front', 'rear', 'inside'],
    'equipment.os.family': sorted(
        {*(f for f, _ in systems.FAMILIES), *(f for f, _ in systems.NAMES.values()), 'windows', 'linux'}
    ),
    'equipment.os.fact': [
        *('address', 'uptime', 'processor', 'swap', 'committed', 'cached'),
        *('card', 'sessions', 'processes', 'outages', 'seen_by'),
    ],
    'equipment.os.state': MACHINE['guests']['items']['properties']['state']['enum'],
    'equipment.part': ['disks', 'supplies', 'fans', 'modules'],
    'equipment.reason': MACHINE['reasons']['items']['properties']['code']['enum'],
    'equipment.role': ['system', 'card'],
    'equipment.unit': ['mb', 'gb', 'tb', 'pb'],
    'chassis': ['reset', 'default', 'alarm'],
    'firewalls': ['front', 'rear', 'cpu', 'memory', 'cpu_help', 'memory_help'],
    'settings.tv': ['sober', 'control', 'map', 'wall', 'classic'],
    'settings.tv_help': ['sober', 'control', 'map', 'wall', 'classic'],
    'settings.effects.name': ['none', 'calm', 'dynamic', 'spectacular'],
    'settings.effects.what': ['none', 'calm', 'dynamic', 'spectacular'],
    'settings.effects.opened': ['all', 'faults', 'none'],
    'settings.radio.note': ['fip', 'franceinfo', 'franceinter', 'francemusique', 'franceculture', 'mouv'],
    'settings.radio.sound': ['alone', 'refused', 'after_click', 'unknown', 'unknown_help'],
    'settings.radio.state': ['playing', 'backup', 'refused', 'no_answer', 'failure', 'hours', 'off', 'closed'],
    'settings.radio.how_to': ['click', 'site', 'key', 'kiosk'],
    'settings.radio.answer': ['main', 'backup', 'none', 'asking'],
    'settings.radio.faults': ['cut', 'keep'],
    'settings.radio.day': ['always', 'daily', 'week'],
    'tv.classic': [
        'entity_unreachable',
        'entity_errors',
        'entity_watch',
        'weather_alerts',
        'weather_errors',
        'weather_outage_ports',
        'back_up',
        'still_down',
    ],
    'tv.event': ['down', 'back', 'link_down', 'link_back', 'ap_down'],
    'tv.key': ['down', 'back', 'link_back'],
    'desk.button': ['confirmed', 'rejected'],
    'desk.help': ['confirmed', 'rejected'],
    'vlans.posts': ['all', 'active', 'idle'],
    'vlans.sort': ['number', 'posts', 'name'],
    'map.doubt': ['blocked', 'stp_only', 'mac_elsewhere', 'several_ports', 'other_neighbour', 'shared_port'],
    'map.source': ['lldp', 'cdp', 'fdp', 'edp', 'other', 'stp', 'mac', 'arp'],
    'export.col': [
        'entity',
        'switch',
        'switch_ip',
        'model',
        'member',
        'port',
        'full_name',
        'type',
        'description',
        'state',
        'speed',
        'duplex',
        'native_vlan',
        'vlans',
        'utilisation',
        'in',
        'out',
        'errors',
        'outages',
        'since',
        'stp',
        'aggregate',
        'idle_days',
        'free_port',
        'poe',
        'neighbours',
        'macs',
        'devices',
        'device_types',
        'optical',
        'module',
        'desk_switch',
        'ip',
        'location',
        'reachable',
        'version',
        'serial',
        'uptime',
        'ports',
        'up',
        'down',
        'disabled',
        'occupation',
        'in_error',
        'busy',
        'half_duplex',
        'slow',
        'desk_switches',
        'devices_count',
        'switches',
        'unreachable',
        'links_10g',
        'models',
        'vlan',
        'vlan_name',
        'other_names',
        'access_ports',
        'access_up',
        'links',
        'role',
        'neighbour',
        'finding',
        'detail',
        'free',
        'vlan_devices',
        'vlan_port_name',
    ],
    'export.format': ['xlsx', 'xlsx_help', 'csv', 'csv_help', 'pdf', 'pdf_help'],
    'export.role': ['access', 'link'],
    'port.verdict': ['normal', 'check'],
    'export.poe': ['delivering', 'searching', 'disabled', 'fault', 'test'],
    'export.attention': [
        'unreachable',
        'poe_fault',
        'errors',
        'half_duplex',
        'slow_link',
        'busy',
        'outages',
        'desk_switch',
    ],
    'home.widget.kinds': ['todo', 'traffic', 'top_links', 'watched_ports', 'ups', 'equipment'],
    'home.widget.target': ['network', 'entities', 'devices', 'links', 'ports'],
    'home.tile.note': ['slow_10', 'slow_100'],
    'home.tile_dialog.category': ['all', 'ports', 'switches', 'wifi', 'devices'],
    'networks': ['all_good', 'all_change', 'all_silent', 'all_doubt', 'all_empty'],
    'home.widget.scope': ['access', 'all'],
    'home.widget.scopes': ['access', 'all'],
    'home.widget.widths': ['third', 'half', 'two_thirds', 'full'],
    'home.widget.heights': ['s', 'm', 'l'],
    'home.widget.periods': ['6h', '24h', '7d'],
    'home.widget.modes': ['direction', 'total', 'entities'],
    'home.widget.colors': ['in', 'out', 'total', 'title', 'text', 'grid', 'background', 'border'],
    'findings.desk_hint': ['vendors', 'phones'],
    'home.detail': [
        'unreachable',
        'loops',
        'errors',
        'outages',
        'free',
        'health',
        'desk_switch',
        'slow_10',
        'slow_100',
        'access_points',
        'firmware',
        'lost_neighbours',
    ],
    'home.catalogue': [
        'switches',
        'unreachable',
        'ports',
        'loops',
        'errors',
        'outages',
        'free',
        'health',
        'firmware',
        'slow_10',
        'slow_100',
        'access_points',
        'desk_switch',
        'lost_neighbours',
        'network_health',
    ],
    'home.device_tiles': DEVICE_TYPES,
    'home.tile': ['slow_10', 'slow_100', 'loops', 'loops_possible'],
    # loops (contract: loops.json)
    'loops.level': LOOP['level']['enum'],
    'loops.title': [f'{level}{place}' for level in ('probable', 'possible') for place in ('', '_switch', '_ring')],
    # page of a loop (contract: loop-details.json, loop-live.json)
    'loop_page.event': [
        *('reached', 'cpu', 'topology', 'stranger', 'silent', 'answers'),
        *('port_up', 'port_down', 'switch_up', 'switch_down'),
        *(f'{kind}{place}' for kind in ('started', 'ended', 'calm', 'again') for place in ('', '_switch')),
    ],
    'loop_page.why': LOOP_CUTS,
    'loop_page.proof': [f'deduced_ring_{why}' for why in LOOP_CUTS],
    'loop_page.role': ['source', 'link', 'ring', 'cut'],
    'loop_page.learn': [f'{k}{end}' for k in ('cable', 'turn', 'choke') for end in ('', '_text')],
    'loop_page.word': [
        f'{k}{end}' for k in ('switch', 'port', 'broadcast', 'storm', 'spanning_tree') for end in ('', '_text')
    ],
    'loops.todo': ['unplug', 'watch'],
    'loops.stranger': LOOP_ROLES,
    'home.loops.role': LOOP_ROLES,
    'home.loops.chip': LOOP['level']['enum'],
    'home.loops.count': LOOP['level']['enum'],
    'home.blocks': ['tiles', 'entities', 'dashboard'],
    'home.errors': ['strong', 'medium', 'weak', 'strong_word', 'medium_word', 'weak_word'],
    'home.period': ['6h', '24h', '7d'],
    'vlans.state': ['up', 'admin', 'down'],
    'switch.mark_help': ['cp', 'lag', 'er', 'au', 'free', 'l10', 'l100'],
    'switch.tile_help': ['cp', 'er', 'au', 'free'],
    'switch.legend': ['cp', 'er', 'au'],
    'switch.filter_help': ['up', 'lag', 'neighbours', 'cp', 'er', 'au', 'free', 'poe'],
    'switch.health.advice': ['power_supply', 'fan', 'temperature', 'processor', 'processor_warning', 'memory', 'other'],
    'access_points.filter': ['all', 'offline', 'unlocated', 'outages'],
    'api': ['read_only', 'invalid', 'refused', 'busy', 'network', 'server'],
    'errors': [
        'missing',
        'unreadable',
        'version',
        'document',
        'missing_help',
        'unreadable_help',
        'version_help',
        'document_help',
    ],
    'faceplate': ['up', 'busy', 'flapping', 'errors', 'down', 'disabled'],
    'home.filter': ['all', 'alerts', 'unreachable'],
    'home.help': [
        'unreachable',
        'loops',
        'health',
        'outages',
        'errors',
        'desk_switch',
        'slow_10',
        'slow_100',
        'unused',
        'free',
        'access_points',
        'firmware',
        'lost_neighbours',
        'device',
        'ups',
    ],
    'home.tiles': ['unreachable', 'health', 'outages', 'errors', 'desk_switch', 'slow', 'unused'],
    'home.marks': ['outages', 'errors', 'desk_switch', 'slow'],
    'settings': ['lang_fr', 'lang_en'],
    'settings_panel.group': ['display', 'data', 'server'],
    'settings_panel.card': [
        'faceplates',
        'entities',
        'devices',
        'dns',
        'maintenance',
        'update',
        'check',
        'https',
        'shared',
        'backup',
    ],
    'settings.tab': [
        'appearance',
        'refresh',
        'tv',
        'news',
        'faceplates',
        'entities',
        'devices',
        'dns',
        'update',
        'thresholds',
        'maintenance',
        'check',
        'https',
        'shared',
        'backup',
    ],
    # « Mise à jour » (librepulse/server/update.py)
    'update.step': list(update.STEPS),
    'update.step_now': list(update.STEPS),
    'update.step_done': list(update.STEPS),
    'update.result': list(update.CODES),
    'update.search': ['no_release', 'unreachable'],
    # « Maintenance LibreNMS »: the commands, their states and what their result means (contract: maintenance)
    'maintenance': [
        f'{command}.{text}'
        for command in MAINTENANCE['command']['enum']
        for text in ('title', 'what', 'when', 'time', 'button')
    ],
    'maintenance.state': ['waiting', *MAINTENANCE['state']['enum']],
    'maintenance.result': [code for code in MAINTENANCE['code']['enum'] if code],
    # « Logs du serveur » (ui/components/server-logs.js; the names are compared with the server in test_install.py)
    'logs.group': ['librenms', 'librepulse', 'system'],
    'logs.name': LOG_NAMES,
    'logs.what': LOG_NAMES,
    'logs.levels': ['all', 'warning', 'critical'],
    'logs.state': ['waiting', 'absent', 'unreadable', 'off'],
    'logs.problem': ['refused', 'failed'],
    'settings.brand_from': ['chosen', 'librenms', 'none'],
    'settings.where': ['all', 'page', 'tv'],
    'settings.backup_part': ['config', 'data', 'users', 'state'],
    'settings.backup_files': ['config', 'data', 'users', 'state'],
    'entity_icon': ['i_mairie', 'site'],
    'status': ['schema_ok', 'schema_degraded', 'schema_blocking'],
    'switch.filter': ['up', 'lag', 'neighbours', 'cp', 'er', 'au', 'free', 'poe'],
    'traffic.scope': ['access', 'all'],
    # server document (librepulse/server/status.py): check ids, groups, states and finding codes
    'server.check': [
        'services',
        'web_server',
        'php_fpm',
        'database',
        'cron',
        'rrdcached',
        'redis',
        'snmpd',
        'dispatcher',
        'scheduler',
        'polling',
        'discovery',
        'poller_nodes',
        'librenms_version',
        'librenms_cron',
        'librenms_database',
        'collect',
        'desk_map',
        'backup',
        'certificate',
        'db_account',
        'disk_data',
        'disk_librenms',
    ],
    'server.group': ['system', 'librenms', 'librepulse'],
    'server.state': ['ok', 'warning', 'critical', 'unknown'],
    'server.code': [
        'running',
        'starting',
        'stopped',
        'failed',
        'absent',
        'remote',
        'no_systemd',
        'unreachable',
        'on_time',
        'late',
        'stale',
        'active',
        'version',
        'present',
        'never',
        'age',
        'days_left',
        'error',
        'not_https',
        'used',
    ],
}

# Code groups of the interface (code('group', value)) and the enumeration of the contract they translate.
CONTRACT_CODES = {
    'firewall_brand': (
        'firewalls',
        'properties',
        'firewalls',
        'items',
        'properties',
        'members',
        'items',
        'properties',
        'brand',
    ),
    'ups_source': ('ups', 'properties', 'ups', 'items', 'properties', 'source'),
    'ups_battery': ('ups', 'properties', 'ups', 'items', 'properties', 'battery', 'properties', 'state'),
    'ups_test': ('ups', 'properties', 'ups', 'items', 'properties', 'test'),
    'device_type': ('common', '$defs', 'device_type'),
    'proof_level': ('common', '$defs', 'proof_level'),
    'proof_source': ('common', '$defs', 'proof', 'properties', 'source'),
    'oper_status': ('common', '$defs', 'oper_status'),
    'admin_status': ('common', '$defs', 'admin_status'),
    'medium': ('common', '$defs', 'medium'),
    'health_state': ('common', '$defs', 'health_state'),
    'health_category': ('common', '$defs', 'health_component', 'properties', 'category'),
    'severity': ('common', '$defs', 'severity'),
    'schema_status': ('schema', 'properties', 'features', 'items', 'properties', 'status'),
    'run_scope': ('meta', 'properties', 'run', 'properties', 'scope'),
    'network_source': ('networks', 'properties', 'networks', 'items', 'properties', 'source'),
    'watch': ('faceplate', '$defs', 'watch', 'properties', 'reason'),
    'request': ('server', 'properties', 'requests', 'items', 'properties', 'action'),
    'request_state': ('server', 'properties', 'requests', 'items', 'properties', 'state'),
    'dns_answer': (
        'server',
        'properties',
        'dns_tests',
        'items',
        'properties',
        'results',
        'items',
        'properties',
        'answers',
        'items',
        'properties',
        'state',
    ),
}


def sources():
    for path in sorted(glob.glob(os.path.join(UI, '**', '*.js'), recursive=True)):
        with open(path, encoding='utf-8') as f:
            yield os.path.relpath(path, UI), f.read()


def texts(lang):
    with open(os.path.join(UI, 'i18n', f'{lang}.json'), encoding='utf-8') as f:
        return json.load(f)


def leaves(tree, prefix=''):
    out = {}
    for key, value in tree.items():
        if isinstance(value, dict) and not set(value) <= PLURAL:
            out.update(leaves(value, f'{prefix}{key}.'))
        else:
            out[prefix + key] = value
    return out


def enum_values(node):
    if isinstance(node, dict):
        if 'enum' in node:
            return [v for v in node['enum'] if v is not None]
        for key in ('anyOf', 'oneOf'):
            for option in node.get(key, []):
                values = enum_values(option)
                if values:
                    return values
    return []


class Markup(unittest.TestCase):
    def test_only_html_module_writes_markup(self):
        sinks = re.compile(
            r'\.(innerHTML|outerHTML)\s*=|insertAdjacentHTML|document\.write|\beval\(|new Function\(|createContextualFragment'
        )
        for name, text in sources():
            if name == 'core/html.js':
                continue
            self.assertIsNone(sinks.search(text), f'{name}: markup written outside core/html.js')

    def test_trusted_markup_only_for_static_icons(self):
        for name, text in sources():
            if name in ('core/html.js', 'core/icons.js'):
                continue
            self.assertNotIn('trustedMarkup', text, f'{name}: trustedMarkup is reserved to core/icons.js')

    def test_no_inline_style_or_handler_in_templates(self):
        for name, text in sources():
            if name != 'core/xlsx.js':  # spreadsheet XML (border style="thin"), never HTML
                self.assertNotRegex(text, r'\sstyle="', f'{name}: inline style (blocked by the CSP)')
            self.assertNotRegex(text, r'<[^>]*\son[a-z]+="', f'{name}: inline event handler (blocked by the CSP)')
            self.assertNotRegex(text, r'javascript:', name)

    def test_no_global_variable(self):
        for name, text in sources():
            self.assertNotRegex(text, r'\bwindow\.[A-Za-z_$][\w$]*\s*=(?!=)', f'{name}: global variable')
        with open(os.path.join(UI, 'index.html'), encoding='utf-8') as f:
            page = f.read()
        scripts = re.findall(r'<script\b[^>]*>', page)
        self.assertEqual(
            scripts, ['<script type="module" src="app.js">'], 'index.html: one module script only, no inline script'
        )
        self.assertNotRegex(page, r'<script[^>]*>[^<]+</script>')
        self.assertNotRegex(page, r'\sstyle=|\son[a-z]+=')
        self.assertIn("script-src 'self'", page)
        self.assertNotIn('unsafe-inline', page)

    def test_no_outside_resource(self):
        for path in glob.glob(os.path.join(UI, '**', '*.*'), recursive=True):
            if path.endswith('.webp'):  # screenshots copied by install.sh next to the documentation pages
                continue
            with open(path, encoding='utf-8') as f:
                text = f.read()
            # the documentation pages (ui/docs, written by tools/build-docs.py) may link to the repository, never load from it
            links = '' if os.path.relpath(path, UI).startswith('docs' + os.sep) else '|href'
            self.assertNotRegex(text, rf'(src{links})=["\']?(https?:)?//', os.path.relpath(path, UI))
            self.assertNotRegex(text, r'@import|url\(\s*["\']?https?:', os.path.relpath(path, UI))

    def test_screenshots_are_light_and_all_there(self):
        """The documentation shows WebP screenshots (cwebp -q 90 -m 6 -sharp_yuv): a PNG weighs four times more."""
        root = os.path.dirname(UI)
        folder = os.path.join(root, 'docs', 'captures')
        shown = set()
        for path in glob.glob(os.path.join(root, '*.md')) + glob.glob(os.path.join(root, 'docs', '*.md')):
            with open(path, encoding='utf-8') as f:
                shown.update(re.findall(r'captures/([\w-]+\.\w+)', f.read()))
        self.assertEqual(shown - set(os.listdir(folder)), set(), 'missing screenshots')
        for name in os.listdir(folder):
            self.assertTrue(name.endswith('.webp'), f'{name}: convert it to WebP')
            self.assertLess(os.path.getsize(os.path.join(folder, name)), 300_000, name)

    def test_every_stylesheet_is_linked(self):
        with open(os.path.join(UI, 'index.html'), encoding='utf-8') as f:
            page = f.read()
        for path in glob.glob(os.path.join(UI, 'css', '*.css')):
            self.assertIn(f'href="css/{os.path.basename(path)}"', page)

    def test_every_stylesheet_closes_its_blocks(self):
        for path in glob.glob(os.path.join(UI, 'css', '*.css')):
            with open(path, encoding='utf-8') as f:
                rules = re.sub(r'/\*.*?\*/', '', f.read(), flags=re.S)
            self.assertEqual(rules.count('{'), rules.count('}'), os.path.basename(path))

    def test_every_view_module_is_routed(self):
        with open(os.path.join(UI, 'app.js'), encoding='utf-8') as f:
            app = f.read()
        helpers = {
            'findings.js',
            'port-sheet.js',
            'home-tiles.js',
            'home-details.js',
            'home-widgets.js',
            'home-widget-lists.js',
            'home-todo.js',
            'home-widget-ups.js',
            'home-widget-equipment.js',
            'ups-list.js',
            'ups.js',  # tabs of equipment.js
            'access-points.js',
        }
        for path in glob.glob(os.path.join(UI, 'views', '*.js')):
            name = os.path.basename(path)
            if name not in helpers:
                self.assertIn(f"'./views/{name}'", app)


class Health(unittest.TestCase):
    def test_every_check_of_the_engine_has_its_steps(self):
        self.assertEqual(sorted(HEALTH_STEPS), sorted(HEALTH_CODES))


class Texts(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.en = leaves(texts('en'))
        cls.fr = leaves(texts('fr'))

    def test_same_keys_in_french_and_english(self):
        self.assertEqual(sorted(set(self.en) ^ set(self.fr)), [])
        for key, value in self.en.items():
            self.assertEqual(type(value), type(self.fr[key]), key)
            if isinstance(value, dict):
                self.assertEqual(set(value), set(self.fr[key]), key)

    def test_placeholders_match(self):
        names = re.compile(r'\{(\w+)\}')
        for key, value in self.en.items():
            en = json.dumps(value)
            fr = json.dumps(self.fr[key])
            self.assertEqual(set(names.findall(en)), set(names.findall(fr)), key)

    def test_keys_used_by_the_code_exist(self):
        used = set()
        for name, text in sources():
            for key in re.findall(r"\bt\('([a-z_.]+)'", text):
                used.add(key)
            for prefix in re.findall(r"\bt\(`([a-z_.]+)\.\$\{", text):
                self.assertIn(prefix, DYNAMIC_KEYS, f'{name}: dynamic key {prefix}.* not declared in DYNAMIC_KEYS')
        for prefix, values in DYNAMIC_KEYS.items():
            used.update(f'{prefix}.{v}' for v in values)
        missing = sorted(k for k in used if k not in self.en and not any(e.startswith(k + '.') for e in self.en))
        self.assertEqual(missing, [])

    def test_contract_codes_are_translated(self):
        schemas = {}
        for path in glob.glob(os.path.join(SCHEMAS, '*.schema.json')):
            with open(path, encoding='utf-8') as f:
                schemas[os.path.basename(path).split('.')[0].replace('-', '_')] = json.load(f)
        for group, path in CONTRACT_CODES.items():
            node = schemas[path[0]]
            for piece in path[1:]:
                node = node[piece]
            values = enum_values(node)
            self.assertTrue(values, f'{group}: no enumeration at {path}')
            for value in values:
                for lang, table in (('en', self.en), ('fr', self.fr)):
                    self.assertIn(f'codes.{group}.{value}', table, f'{lang}: codes.{group}.{value}')

    def test_code_groups_used_by_the_code_exist(self):
        groups = {k.split('.')[1] for k in self.en if k.startswith('codes.')}
        for name, text in sources():
            for group in re.findall(r"\bcode\('([a-z_]+)'", text):
                self.assertIn(group, groups, f'{name}: codes.{group}')


class TreeCommands(unittest.TestCase):
    def test_every_family_can_follow_a_change(self):
        """Every family of the command reference has its lines to go back to the source of a spanning tree change,
        and none of them changes anything on the switch."""
        with open(os.path.join(ROOT, 'ui', 'components', 'commands.js'), encoding='utf-8') as f:
            text = f.read()
        families = set(
            re.findall(r'^  (\w+): \{$', text[text.index('const FAMILIES') : text.index('const SHEET_LINES')], re.M)
        )
        start = text.index('const TREE_LINES')
        lines = text[start : text.index('\n};', start)]
        self.assertGreater(len(families), 10)
        self.assertEqual(set(re.findall(r'^  (\w+): ', lines, re.M)), families)
        commands = re.findall(r"\), '([^']+)'|[A-Z]+, '([^']+)'", lines)
        for command in (a or b for a, b in commands):
            self.assertRegex(command, r'^(show|display) ')


if __name__ == '__main__':
    unittest.main()
