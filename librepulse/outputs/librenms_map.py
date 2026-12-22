"""librenms_map.py - the "desk switches" custom map in LibreNMS, rebuilt from the engine's documents.

The map lives in its own section of the LibreNMS Maps menu. One column per entity (in the order of the settings); in
each column, a monitored switch on the left (click = its LibreNMS page) and one box per suspected port on the right,
joined by a link attached to the port (LibreNMS colours it with the port's traffic). The update time is written at
the top. The map keeps its number from one run to the next, so bookmarks and dashboards still work.

This is the only place where the software writes into LibreNMS, and only into its own map: the custom_maps row
named below, and its custom_map_nodes and custom_map_edges rows, replaced in one transaction. Input: switches.json
of the data contract (findings of kind desk_switch) and the verdicts given in the interface (settings.json), so the
engine stays read-only and the map says exactly what the interface says. The result is a hint: every desk switch that
nobody confirmed is to be checked on site.

`layout()` is pure (documents in, boxes and links out); `publish()` writes them.

micasama - GPL-3.0-or-later
"""

from __future__ import annotations

import json
import re
import time
from dataclasses import dataclass, field
from typing import Any

from ..librenms.database import Database, placeholders

# {(device_id, port_id): {verdict, port}}, librepulse.sources.inputs.desk_verdicts
Verdicts = dict[tuple[int, int], dict[str, str]]

LEVELS = ('confirmed', 'very_likely', 'likely', 'possible')
COLOURS = {
    'confirmed': ('#B2EBF2', '#00838F'),
    'very_likely': ('#C8E6C9', '#2E7D32'),
    'likely': ('#FFECB3', '#BF9000'),
    'possible': ('#ECEFF1', '#78828C'),
}
# placeholder location of some switches left at factory settings: says nothing about where the switch is
FACTORY_LOCATIONS = {'hangzhou, china'}
COLUMN_WIDTH, X0, Y0, STEP = 400, 150, 250, 34
LABEL_MAX = 50  # custom_map_nodes.label is varchar(50)

TEXTS = {
    'en': dict(
        name='Desk switches - by site',
        menu='Desk switches',
        title='Probable desk switches',
        updated='Updated: {date}',
        date='%Y-%m-%d %H:%M',
        count='{n} suspected ports · MAC tables {days} d',
        check='Network detection: check on site',
        click='Click: switch = its page, link = its port',
        ports='{site} · {n} port{s}',
        port='port {name}',
        levels=dict(confirmed='Confirmed', very_likely='Very likely', likely='Likely', possible='Possible'),
        hints={},
    ),
    'fr': dict(
        name='Switchs de bureau - par site',
        menu='Switchs de bureau',
        title='Switchs de bureau probables',
        updated='Mise à jour : {date}',
        date='%d/%m/%Y à %H:%M',
        count='{n} ports suspects · tables MAC {days} j',
        check='Détection réseau : à vérifier sur place',
        click='Clic : switch = sa fiche, lien = son port',
        ports='{site} · {n} port{s}',
        port='port {name}',
        levels=dict(confirmed='Confirmé', very_likely='Certain', likely='Très probable', possible='Possible'),
        hints={
            r'^(\d+) cameras$': r'\1 caméras',
            r'^(\d+) phones$': r'\1 téléphones',
            r'^(\d+) vendors$': r'\1 constructeurs',
            r'^(.*) seen on the port$': r'\1 vu sur le port',
            r'^LLDP: ': 'LLDP : ',
        },
    ),
}
# every name the map has had: the map is found again (and renamed) whatever language it was built in
KNOWN_NAMES = [t['name'] for t in TEXTS.values()] + ['Réseau - Switchs de bureau']
MAC_DAYS = 7  # librepulse.analysis.faceplate: MAC addresses seen in the last 7 days

MAP_SETTINGS = dict(
    width='1900px',
    height='1200px',
    node_align=0,
    reverse_arrows=0,
    edge_separation=10,
    legend_x=-1,
    legend_y=-1,
    legend_steps=7,
    legend_font_size=14,
    legend_hide_invalid=0,
    legend_hide_overspeed=0,
    legend_colours=json.dumps(
        {'-2': '#000000', '-1': '#E00000', '0': '#2E8B3E', '50': '#F2C200', '80': '#F08C00', '100': '#8E24AA'}
    ),
    options=json.dumps(
        {
            'interaction': {'dragNodes': False, 'dragView': True, 'zoomView': True},
            'manipulation': {'enabled': False},
            'physics': {'enabled': False},
        },
        separators=(',', ':'),
    ),
    newnodeconfig=json.dumps(
        {
            'borderWidth': 1,
            'color': {'border': '#2B7CE9', 'background': '#D2E5FF'},
            'font': {'color': '#343434', 'size': 14, 'face': 'arial'},
            'icon': [],
            'label': True,
            'shape': 'box',
            'size': 25,
        },
        separators=(',', ':'),
    ),
    newedgeconfig=json.dumps(
        {
            'arrows': {'to': {'enabled': False}},
            'smooth': {'type': 'dynamic'},
            'font': {'color': '#343434', 'size': 12, 'face': 'arial', 'align': 'horizontal'},
            'label': 'xx%',
        },
        separators=(',', ':'),
    ),
    background_type='color',
    background_data=json.dumps({'color': '#FFFFFF'}),
)


@dataclass
class Box:
    key: str
    label: str
    x: int
    y: int
    background: str
    border: str
    text_size: int = 13
    border_width: int = 2
    text_colour: str = '#1F2937'
    device_id: int | None = None


@dataclass
class Link:
    a: str  # Box keys
    b: str
    port_id: int
    x: int
    y: int


@dataclass
class MapPlan:
    name: str
    menu: str
    width: int
    height: int
    ports: int
    boxes: list[Box] = field(default_factory=list)
    links: list[Link] = field(default_factory=list)


def suspected_ports(switches_doc: dict[str, Any], verdicts: Verdicts | None = None) -> list[dict[str, Any]]:
    """One row per desk_switch finding: entity, switch, device_id, location, port, port_id, mac_count, level, hint.
    The verdicts given in the interface apply: a rejected port is left out, a confirmed one is shown as such, even
    when nothing betrays the desk switch today."""
    verdicts = verdicts or {}
    out = []
    for sw in switches_doc.get('switches', []):
        location = sw.get('location') or ''
        if location.strip().lower() in FACTORY_LOCATIONS:
            location = ''
        found = {f['port_id']: f for f in sw.get('findings', []) if f.get('kind') == 'desk_switch'}
        for (device_id, port_id), v in verdicts.items():
            if device_id == sw['device_id'] and v['verdict'] == 'confirmed':
                f = found.get(port_id) or dict(port=v['port'], port_id=port_id, mac_count=0, hint='')
                found[port_id] = dict(f, level='confirmed')
            elif device_id == sw['device_id']:
                found.pop(port_id, None)
        for f in found.values():
            out.append(
                dict(
                    entity=sw.get('entity') or '',
                    switch=sw['name'],
                    device_id=sw['device_id'],
                    location=location,
                    port=f['port'],
                    port_id=f['port_id'],
                    mac_count=f['mac_count'],
                    level=f['level'],
                    hint=f['hint'],
                )
            )
    return out


def _hint(text: str, hints: dict[str, str]) -> str:
    for pattern, repl in hints.items():
        text = re.sub(pattern, repl, text)
    return text


def _port_name(name: str, t: dict[str, Any]) -> str:
    return t['port'].format(name=name) if name.isdigit() else name


def layout(switches_doc: dict[str, Any], lang: str = 'en', verdicts: Verdicts | None = None) -> MapPlan:
    """Boxes and links of the map, from switches.json. The date is the collection time of the document."""
    t = TEXTS[lang]
    rows = suspected_ports(switches_doc, verdicts)
    order = {e['id']: i for i, e in enumerate(switches_doc.get('entities', []))}
    names = {e['id']: e.get('name') or e['id'] for e in switches_doc.get('entities', [])}
    rows.sort(
        key=lambda r: (
            order.get(r['entity'], len(order)),
            r['entity'],
            r['switch'],
            LEVELS.index(r['level']),
            _port_name(r['port'], t),
        )
    )
    sites: list[str] = []
    for r in rows:
        if r['entity'] not in sites:
            sites.append(r['entity'])
    stamp = time.strftime(t['date'], time.localtime(switches_doc['generated_at']))
    plan = MapPlan(name=t['name'], menu=t['menu'], width=0, height=0, ports=len(rows))
    add = plan.boxes.append
    add(Box('title', t['title'], 260, 60, '#FFFFFF', '#FFFFFF', 22, 0, '#1F3864'))
    add(Box('updated', t['updated'].format(date=stamp), 260, 100, '#FFFFFF', '#FFFFFF', 15, 0, '#C00000'))
    add(Box('count', t['count'].format(n=len(rows), days=MAC_DAYS), 260, 132, '#FFFFFF', '#FFFFFF', 12, 0, '#5A6473'))
    add(Box('check', t['check'], 260, 160, '#FFF3E0', '#E67800', 12, 1, '#B45000'))
    known = [level for level in LEVELS if level != 'confirmed' or any(r['level'] == level for r in rows)]
    for k, level in enumerate(known):
        add(Box(f'legend-{level}', t['levels'][level], 640 + k * 150, 80, *COLOURS[level], 13))
    add(Box('click', t['click'], 865, 125, '#FFFFFF', '#FFFFFF', 12, 0, '#5A6473'))
    height = Y0
    for c, site in enumerate(sites):
        x, y = X0 + c * COLUMN_WIDTH, Y0
        batch = [r for r in rows if r['entity'] == site]
        add(
            Box(
                f'site-{c}',
                t['ports'].format(site=names.get(site, site) or '-', n=len(batch), s='s' if len(batch) > 1 else ''),
                x + 80,
                y - 50,
                '#1F3864',
                '#1F3864',
                15,
                2,
                '#FFFFFF',
            )
        )
        switches: list[str] = []
        for r in batch:
            if r['switch'] not in switches:
                switches.append(r['switch'])
        for s, switch in enumerate(switches):
            ports = [r for r in batch if r['switch'] == switch]
            key = f'switch-{c}-{s}'
            label = switch + (f" ({ports[0]['location']})" if ports[0]['location'] else '')
            add(
                Box(
                    key,
                    label[:LABEL_MAX],
                    x,
                    int(y + (len(ports) - 1) * STEP / 2),
                    '#D2E5FF',
                    '#2B7CE9',
                    12,
                    device_id=ports[0]['device_id'],
                )
            )
            for r in ports:
                pkey = f"port-{r['port_id']}"
                facts = [f"{r['mac_count']} MAC" if r['mac_count'] else '', _hint(r['hint'], t['hints'])]
                text = ' · '.join([_port_name(r['port'], t), *filter(None, facts)])
                add(Box(pkey, text[:LABEL_MAX], x + 215, y, *COLOURS[r['level']], 11))
                plan.links.append(Link(key, pkey, r['port_id'], x + 105, y))
                y += STEP
            y += 18
        height = max(height, y)
    plan.width = max(1500, X0 + max(1, len(sites)) * COLUMN_WIDTH + 120)
    plan.height = int(height + 60)
    return plan


# -- writing ---------------------------------------------------------------------------------------------------------
_NODE = (
    'INSERT INTO custom_map_nodes (custom_map_id, device_id, linked_custom_map_id, label, style, icon, image,'
    ' node_image_id, size, border_width, text_face, text_size, text_colour, colour_bg, colour_bdr, x_pos, y_pos,'
    ' created_at, updated_at) VALUES (%s, %s, NULL, %s, %s, NULL, %s, NULL, 25, %s, %s, %s, %s, %s, %s, %s, %s,'
    ' NOW(), NOW())'
)
_EDGE = (
    'INSERT INTO custom_map_edges (custom_map_id, custom_map_node1_id, custom_map_node2_id, port_id, reverse,'
    ' style, showpct, showbps, label, fixed_width, text_face, text_size, text_colour, text_align, mid_x, mid_y,'
    ' created_at, updated_at) VALUES (%s, %s, %s, %s, 0, %s, 1, 0, %s, NULL, %s, 10, %s, %s, %s, %s, NOW(), NOW())'
)
_MAP_COLUMNS = ('name', 'menu_group') + tuple(MAP_SETTINGS)


def publish(db: Database, plan: MapPlan) -> dict[str, int]:
    """Creates the map or finds it again (under any of its known names), then replaces its boxes and links. One
    transaction: LibreNMS shows the old map or the new one, never half of it. Returns map id and counts."""
    with db.transaction():
        found = db.rows(
            f'SELECT custom_map_id, name FROM custom_maps WHERE name IN ({placeholders(KNOWN_NAMES)})'
            ' ORDER BY custom_map_id',
            tuple(KNOWN_NAMES),
        )
        found.sort(key=lambda r: r['name'] != plan.name)
        if found:
            map_id = found[0]['custom_map_id']
            db.execute(
                'UPDATE custom_maps SET name = %s, menu_group = %s WHERE custom_map_id = %s',
                (plan.name, plan.menu, map_id),
            )
        else:
            settings = dict(MAP_SETTINGS, name=plan.name, menu_group=plan.menu)
            map_id = db.execute(
                'INSERT INTO custom_maps (name, menu_group, width, height, node_align, reverse_arrows,'
                ' edge_separation, legend_x, legend_y, legend_steps, legend_font_size, legend_hide_invalid,'
                ' legend_hide_overspeed, legend_colours, options, newnodeconfig, newedgeconfig,'
                ' background_type, background_data, created_at, updated_at) VALUES (%s, %s, %s, %s, %s,'
                ' %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, NOW(), NOW())',
                tuple(settings[c] for c in _MAP_COLUMNS),
            )
        db.execute('DELETE FROM custom_map_edges WHERE custom_map_id = %s', (map_id,))
        db.execute('DELETE FROM custom_map_nodes WHERE custom_map_id = %s', (map_id,))
        ids = {}
        for b in plan.boxes:
            ids[b.key] = db.execute(
                _NODE,
                (
                    map_id,
                    b.device_id,
                    b.label,
                    'box',
                    '',
                    b.border_width,
                    'arial',
                    b.text_size,
                    b.text_colour,
                    b.background,
                    b.border,
                    b.x,
                    b.y,
                ),
            )
        for e in plan.links:
            db.execute(
                _EDGE,
                (map_id, ids[e.a], ids[e.b], e.port_id, 'straight', '', 'arial', '#343434', 'horizontal', e.x, e.y),
            )
        db.execute(
            'UPDATE custom_maps SET width = %s, height = %s, updated_at = NOW() WHERE custom_map_id = %s',
            (f'{plan.width}px', f'{plan.height}px', map_id),
        )
    return dict(map_id=map_id, boxes=len(plan.boxes), links=len(plan.links), ports=plan.ports)


def preview(plan: MapPlan) -> str:
    """The map as text (--dry-run)."""
    lines = [f'{plan.name} ({plan.menu}): {plan.ports} ports']
    lines += [f'  {b.label}' for b in plan.boxes if b.key.startswith(('site-', 'switch-', 'port-'))]
    return '\n'.join(lines)
