#!/usr/bin/env python3
"""translate_legacy.py - regression bench - rewrites the outputs of 2.10.1 in the data contract 1.0.

    python3 bench/translate_legacy.py bench/reference-2.10.1 <folder>

Follows the table "From 2.10.1 to 1.0" of docs/data-contract.md, key by key, without changing any value that 2.10.1
computed: the comparison with the new engine (compare_engine.py) then shows behaviour, not format. What 2.10.1 did
not produce (ifIndex, the detail of a proof) is left out and not compared. Clock: the bench's frozen NOW.

micasama - GPL-3.0-or-later
"""

import datetime as dt
import json
import os
import re
import sys

BENCH = os.path.dirname(os.path.abspath(__file__))
sys.dont_write_bytecode = True
sys.path.insert(0, BENCH)

import legacy_codes as C  # noqa: E402
import scenario  # noqa: E402

NOW = scenario.NOW_TS
END_DEVICES = re.compile('^(mitel|axis|snc-|sep|linux)', re.I)  # VOISINS_NON_RESEAU default of 2.10.1
MAC_TEXT = re.compile(r'^([0-9a-f]{2}[:-]){5}[0-9a-f]{2}$', re.I)
WATCH = (
    ('liaison vers ', 'uplink'),
    ('port optique', 'optical'),
    ('lien 10G', 'high_speed'),
    ('port signalé : ', 'flagged'),
)


def utc(text, fmt):
    return int(dt.datetime.strptime(text, fmt).replace(tzinfo=dt.UTC).timestamp())


def iso(text):
    return utc(text.replace('T', ' '), '%Y-%m-%d %H:%M:%S') if text else None


def day_month(text):
    """'dd/mm HH:MM' of 2.10.1 (no year): the year of the bench clock."""
    return utc(f'{scenario.NOW.year}/{text}', '%Y/%d/%m %H:%M') if text else None


def num(v):
    return None if v is None else float(v)


def colon(mac):
    m = re.sub(r'[^0-9a-f]', '', (mac or '').lower())
    return ':'.join(m[i : i + 2] for i in range(0, 12, 2)) if len(m) == 12 else None


def watch(text):
    for prefix, reason in WATCH:
        if text.startswith(prefix):
            return dict(reason=reason, detail=text[len(prefix) :] if reason in ('uplink', 'flagged') else '')
    return None


def hint(text):
    t = text.replace('LLDP : ', 'LLDP: ').replace(' vu sur le port', ' seen on the port')
    words = {'téléphones': 'phones', 'caméras': 'cameras', 'constructeurs': 'vendors'}
    return re.sub(r'^(\d+) (téléphones|caméras|constructeurs)$', lambda m: f'{m.group(1)} {words[m.group(2)]}', t)


def health_value(text):
    """(value, unit) of a 'valeur' text of 2.10.1: '99 %', '0.0 tr/min', '39 °C'."""
    m = re.fullmatch(r'(-?[\d.]+) (%|°C|tr/min|W|V|A)', text or '')
    if not m:
        return None, ''
    return float(m.group(1)), {'%': '%', '°C': 'C', 'tr/min': 'rpm', 'W': 'W', 'V': 'V', 'A': 'A'}[m.group(2)]


def component(c):
    value, unit = health_value(c['valeur'])
    cat = C.HEALTH_CATEGORIES[c['cat']]
    name = {'processor': 'Processor', 'memory': 'Memory'}.get(cat, c['nom'])
    if cat == 'humidity' and unit == '%':
        unit = '%RH'
    return dict(
        category=cat,
        name=name,
        state=C.HEALTH_STATES[c['etat']],
        value=value,
        unit=unit,
        text='' if value is not None else c['valeur'],
        critical=c['critique'],
    )


def endpoint(a):
    return dict(
        mac=a['mac'],
        ip=a['ip'] or None,
        name=a['nom'],
        dns_name=a['dns'],
        vendor=a['constructeur'],
        type=C.DEVICE_TYPES[a['type']],
        proof_level=C.PROOF_LEVELS[a['niveau']],
        proof=dict(source=C.proof_source(a['preuve']), detail=''),
        wifi_client=a['wifi'],
        last_seen=day_month(a['vu']),
    )


def neighbour(v):
    n = dict(
        name=v['nom'],
        port=v['port'],
        protocol=v['protocole'] if v['protocole'] in ('LLDP', 'CDP', 'FDP', 'EDP') else 'OTHER',
        device_id=int(v['id']) if v.get('id') else None,
        platform=v['plateforme'],
    )
    n['network'] = bool(n['device_id']) or not (END_DEVICES.match(n['name']) or MAC_TEXT.match(n['port']))
    return n


def port(p):
    vlans = []
    for v in p['vlans']:
        tagged = v.endswith(' (tag)')
        vlans.append(dict(vlan=int(v.split()[0]), tagged=tagged))
    sb = p.get('switch_bureau')
    return dict(
        port_id=int(p['id']),
        name=p['nom'],
        short_name=p['court'],
        member=int(p['membre']) if p['membre'].isdigit() else ord(p['membre']) - 64,
        slot=int(p['slot']),
        number=p['num'],
        medium=C.MEDIUM.get(p['genre'], p['genre']),
        mixed_medium=C.MIXED[p['mixte']] if 'mixte' in p else None,
        description=p['description'],
        oper_status=p['etat'],
        admin_status=p['admin'],
        status_changed_at=NOW - p['depuis'] if p['depuis'] is not None else None,
        speed_bps=p['vitesse'] or None,
        duplex={'full duplex': 'full', 'half duplex': 'half'}.get(p['duplex']),
        mtu=int(p['mtu']) if p['mtu'] else None,
        vlans=vlans,
        trunk=p['trunk'],
        traffic_in_bps=p['entree'],
        traffic_out_bps=p['sortie'],
        utilisation_percent=p['util'],
        errors_in_per_second=p['err_in'],
        errors_out_per_second=p['err_out'],
        error_ratio_percent=p['taux_err'],
        stale_errors_per_second=p['erreurs_avant'],
        outages_24h=p['coupures'],
        last_outage_at=p['derniere_coupure'],
        idle_seconds=p['inactif'],
        never_up=p['jamais'],
        poe=C.POE.get(p['poe']) if p['poe'] else None,
        mac_count=p['appareils'],
        devices=[endpoint(a) for a in p['liste_appareils']],
        neighbours=[neighbour(v) for v in p['voisins']],
        stp_state=p['stp'],
        optical_dbm=num(p['dbm']),
        transceiver=p['module'],
        mac_address=p['mac'],
        desk_switch=dict(level=C.DESK_LEVELS[sb['niveau']], hint=hint(sb['indice'])) if sb else None,
        watch=watch(p['critique']),
        slow_speed_mbps=p['lent'] or None,
    )


def faceplate(d):
    s = d['switch']
    sante = d['sante']
    comps = [component(c) for c in sante.get('composants', [])]
    return dict(
        device=dict(
            device_id=int(s['id']),
            name=s['nom'],
            hostname=s['ip'],
            model=s['modele'],
            brand=s['marque'],
            family='generic' if s['famille'] == 'generique' else s['famille'],
            os=s['os'] or '',
            version=s['version'] or '',
            serial=s['serie'] or '',
            location=s['lieu'],
            uptime_seconds=s['uptime'],
            last_polled_at=iso(s['releve']),
            reachable=s['joignable'],
            status_reason=s['raison'],
            mac_table_read_at=iso(s['mac']),
        ),
        members=[
            dict(member=int(m['membre']) if m['membre'].isdigit() else ord(m['membre']) - 64, copper_ports=m['cuivre'])
            for m in d['membres']
        ],
        ports=[port(p) for p in d['ports']],
        health=dict(
            cpu_percent=num(sante.get('cpu')),
            memory_percent=num(sante.get('mem')),
            temperature_c=num(sante.get('temp')),
            temperature_limit_c=num(sante.get('temp_limite')),
            components=comps,
        ),
    )


def connected_to(p):
    """branche() of 2.10.1 on a translated port."""
    for n in p['neighbours']:
        if n['name']:
            return n['name'] + (f" ({n['port']})" if n['port'] else '')
    if p['devices']:
        a = p['devices'][0]
        return (a['name'] or a['ip'] or a['mac'] or '') + (
            f" +{len(p['devices']) - 1}" if len(p['devices']) > 1 else ''
        )
    return f"{p['mac_count']} devices" if (p['mac_count'] or 0) > 1 else ''


def summary(r, face):
    ports = {p['port_id']: p for p in face['ports']}
    sa = r['sa']

    def base(kind, row):
        p = ports[int(row[1])]
        return dict(
            kind=kind, port_id=p['port_id'], port=row[0], description=p['description'], connected_to=connected_to(p)
        )

    f = []
    for x in r['pe']:
        p = ports[int(x[1])]
        f.append(
            dict(
                base('errors', x),
                errors_per_second=x[2],
                in_per_second=x[5],
                out_per_second=x[6],
                error_ratio_percent=x[7],
                speed_bps=x[8] or None,
                duplex=p['duplex'],
                medium=p['medium'],
                optical_dbm=num(x[12]),
                oper_status=x[4],
            )
        )
    f += [
        dict(
            base('stale_errors', x), errors_per_second=x[2], status_changed_at=NOW - x[4] if x[4] is not None else None
        )
        for x in r['pef']
    ]
    f += [
        dict(
            base('outages', x),
            outages_24h=x[2],
            oper_status=x[4],
            last_outage_at=x[6],
            status_changed_at=NOW - x[7] if x[7] is not None else None,
            watch=watch(x[5]),
            medium=C.MEDIUM.get(x[9], x[9]),
        )
        for x in r['pc']
    ]
    f += [dict(base('unused', x), idle_days=x[2], never_up=x[4], medium=C.MEDIUM.get(x[5], x[5])) for x in r['pl']]
    f += [dict(base('desk_switch', x), level=C.DESK_LEVELS[x[3]], hint=hint(x[4]), mac_count=x[5]) for x in r['sb']]
    for speed, rows in ((10, r['l10']), (100, r['l100'])):
        f += [
            dict(
                base('slow', x),
                speed_mbps=speed,
                duplex={'full duplex': 'full', 'half duplex': 'half'}.get(x[4]),
                medium=C.MEDIUM.get(x[5], x[5]),
                device_type=C.DEVICE_TYPES.get(x[6]),
                vendor=x[7],
            )
            for x in rows
        ]
    comps = face['health']['components']
    return dict(
        device_id=int(r['id']),
        name=r['nom'],
        hostname=r['ip'],
        path=f"devices/{r['id']}.json",
        entity=r['site'],
        model=r['modele'],
        brand=r['marque'],
        family='generic' if r['famille'] == 'generique' else r['famille'],
        os=r['os'] or '',
        version=r['version'] or '',
        serial=r['serie'] or '',
        location=r['lieu'],
        reachable=r['joignable'],
        mac_table_read_at=iso(r['mac']),
        ports_total=r['ports'],
        ports_up=r['actifs'],
        ports_with_errors=r['erreurs'],
        outages_24h=r['coupures'],
        health=dict(
            state=C.HEALTH_STATES.get(sa[0]),
            critical=sa[1],
            warning=sa[2],
            info=sa[6],
            cpu_percent=num(sa[3]),
            memory_percent=num(sa[4]),
            temperature_c=num(sa[5]),
        ),
        health_issues=[c for c in comps if c['state'] != 'ok'][:12],
        findings=f,
        lost_neighbours=r['vp'],
    )


def translate(src, dst):
    d = os.path.join(src, 'donnees')

    def load(name):
        with open(os.path.join(d, name), encoding='utf-8') as f:
            return json.load(f)

    index = load('index.json')
    ids = {r['fichier']: int(r['id']) for r in index['switchs']}
    out = {}
    faces = {}
    for r in index['switchs']:
        faces[r['fichier']] = faceplate(load(r['fichier'] + '.json'))
        out[f"devices/{r['id']}.json"] = faces[r['fichier']]
    bornes = load('bornes.json')['bornes']
    out['switches.json'] = dict(
        organisation=index['organisation'],
        entities=[dict(id=e['nom'], name=e['nom'], full_name=e['complet'], icon=e['icone']) for e in index['entites']],
        switches=[summary(r, faces[r['fichier']]) for r in index['switchs']],
        access_points=dict(total=index['bornes'][0], offline=index['bornes'][1], unlocated=index['bornes'][2]),
    )
    out['access-points.json'] = dict(
        items=[
            dict(
                device_id=b['id'],
                name=b['n'],
                ip=b['i'],
                mac=colon(b['m']),
                reachable=b['j'],
                status_reason=b['r'],
                down_since=b['d'],
                outages_24h=b['c'],
                location=dict(
                    switch=dict(device_id=ids[b['f']], name=b['sn']),
                    port_id=int(b['pid']),
                    port=b['p'],
                    source=C.AP_SOURCES[b['l']],
                    last_seen=b['vu'],
                    other_lldp_devices=b['x'],
                )
                if b.get('f')
                else None,
                poe=C.POE.get(b.get('poe')) if b.get('poe') else None,
            )
            for b in bornes
        ]
    )
    apps = load('appareils.json')
    out['endpoints.json'] = dict(
        items=[
            dict(
                mac=a['m'],
                ip=a['i'] or None,
                name=a['n'],
                vendor=a['c'],
                type=C.DEVICE_TYPES[a['t']],
                proof_level=C.PROOF_LEVELS[a['v']],
                proof=dict(source=C.proof_source(a['r']), detail=''),
                wifi_client=bool(a['w']),
                switch=dict(device_id=ids[a['s']], name=a['sn']),
                port_id=int(a['pid']),
                port=a['p'],
                port_description=a['d'],
            )
            for a in apps['appareils']
        ],
        port_descriptions=[
            dict(
                switch=dict(device_id=ids[x[0]], name=x[1]),
                port_id=int(x[3]),
                port=x[2],
                description=x[4],
                oper_status=x[5],
            )
            for x in apps['ports']
        ],
    )
    names = {}  # external neighbours: device_id -> name, from the faceplates
    for face in faces.values():
        for p in face['ports']:
            for n in p['neighbours']:
                if n['device_id']:
                    names.setdefault(n['name'], n['device_id'])
    links = load('liaisons.json')

    def node(ref):
        return f'external:{ref[4:]}' if ref.startswith('ext:') else f'device:{ids[ref]}'

    nodes = []
    for n in links['noeuds']:
        dev = ids[n['f']] if n['f'] else names[n['n']]
        nodes.append(
            dict(
                id=f"{'external' if n.get('x') else 'device'}:{dev}",
                device_id=dev,
                name=n['n'],
                entity=n['s'],
                model=n['m'],
                reachable=n['j'],
                health_critical=n['k'] == 'ko',
                external=bool(n.get('x')),
                access_points=dict(total=n['w'][0], offline=n['w'][1]) if n.get('w') else None,
                lost_neighbours=n.get('vp', 0),
            )
        )
    out['links.json'] = dict(
        nodes=nodes,
        links=[
            dict(
                a=dict(node=node(x['a']), port=x['pa']),
                b=dict(node=node(x['b']), port=x['pb']),
                speed_bps=x['v'],
                oper_status=x['e'],
                utilisation_percent=x['u'],
                has_errors=bool(x['r']),
                outages_24h=x['c'],
            )
            for x in links['liens']
        ],
    )
    v = load('vlans.json')
    sw = v['switchs']
    out['vlans.json'] = dict(
        vlans=[
            dict(
                vlan=int(k),
                name=e['nom'],
                other_names=e['noms'][1:],
                switches=[
                    dict(
                        device_id=ids[sw[i]['f']],
                        access_ports=[int(x) for x in acc],
                        voice_ports=[],
                        trunk_ports=[int(x) for x in tr],
                    )
                    for i, acc, tr in e['m']
                ],
            )
            for k, e in sorted(v['vlans'].items(), key=lambda kv: int(kv[0]))
        ],
        switches=[
            dict(
                device_id=ids[s['f']],
                name=s['n'],
                entity=s['s'],
                ports=[
                    dict(
                        port_id=int(pid),
                        port=x[0],
                        state={'admin': 'admin_down', 'up': 'up'}.get(x[1], 'down'),
                        description=x[2],
                        neighbour=x[3],
                        devices=x[4],
                    )
                    for pid, x in sorted(s['p'].items(), key=lambda kv: int(kv[0]))
                ],
            )
            for s in sw
        ],
    )
    r = load('reseaux.json')
    out['networks.json'] = dict(
        networks=[
            dict(
                network=x['reseau'],
                source=C.NETWORK_SOURCES[x['source']],
                devices=x['appareils'],
                named=x['noms'],
                example_name=x['exemple'],
                dns_server=x['dns'],
                inherited_dns_server=x['herite'],
            )
            for x in r['reseaux']
        ],
        dns_servers=[s['ip'] for s in r['serveurs']],
    )
    t = load('trafic.json')
    out['traffic.json'] = dict(
        step_seconds=t['pas'],
        points=[
            dict(
                t=p[0],
                all_in_bps=p[1],
                all_out_bps=p[2],
                access_in_bps=p[3],
                access_out_bps=p[4],
                by_entity={
                    e: dict(access_in_bps=x[0], access_out_bps=x[1], all_in_bps=x[2], all_out_bps=x[3])
                    for e, x in p[5].items()
                },
            )
            for p in t['points']
        ],
    )
    for path, body in out.items():
        target = os.path.join(dst, path)
        os.makedirs(os.path.dirname(target), exist_ok=True)
        with open(target, 'w', encoding='utf-8') as f:
            json.dump(body, f, ensure_ascii=False, sort_keys=True, indent=1)
            f.write('\n')
    return len(out)


if __name__ == '__main__':
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    print(f'{translate(sys.argv[1], sys.argv[2])} documents -> {sys.argv[2]}')
