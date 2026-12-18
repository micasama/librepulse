#!/usr/bin/env python3
"""export-2.10.py - exports, from a server running version 2.10.x (Supervision Réseau, the former name of LibrePulse),
the settings worth keeping before everything is removed and LibrePulse installed: organisation name, entities,
naming patterns, vendor types, keywords, manual device corrections, DNS servers per network. Nothing else (no secret,
no password, no address of the database).

    sudo python3 export-2.10.py [--out FILE]        default FILE: ./librepulse-settings.json (mode 600)

then, on the new installation:  sudo ./install.sh --import librepulse-settings.json
The file is specific to your organisation: keep it on the server, never publish it.

Standalone (Python 3.9+, standard library only): copy this file alone to the old server.
micasama - GPL-3.0-or-later
"""

import argparse
import datetime as dt
import json
import os
import re
import sys

CONF = '/etc/supervision-reseau/supervision.conf'
SOFTWARE = '/opt/supervision-reseau'
# French type names of 2.10 -> device types of the new data contract
TYPES = {
    'poste': 'workstation',
    'ordinateur portable': 'laptop',
    'téléphone': 'phone',
    'imprimante': 'printer',
    'caméra': 'camera',
    'borne Wi-Fi': 'access_point',
    'serveur': 'server',
    'stockage': 'storage',
    'machine virtuelle': 'virtual_machine',
    'automate / GTB': 'building_automation',
    'terminal de paiement': 'payment_terminal',
    "contrôle d'accès": 'access_control',
    'audiovisuel': 'audio_video',
    'pare-feu': 'firewall',
    'box / routeur opérateur': 'isp_router',
    'switch': 'switch',
    'onduleur': 'ups',
    'mobile': 'mobile',
    'objet connecté': 'iot',
    'équipement de bureau': 'office_equipment',
    'mini-PC / industriel': 'mini_pc',
    'carte de gestion': 'management_card',
    'contrôleur Wi-Fi': 'wifi_controller',
    'équipement': 'network_device',
    'client Wi-Fi': 'wifi_client',
    'appareil': 'unknown',
}
MAC = re.compile(r'^[0-9a-f]{2}(:[0-9a-f]{2}){5}$')
SHAPE = re.compile(r'^[a-z0-9#._-]{2,40}$')


def read_conf(path):
    """{KEY: [values]} of a KEY = VALUE file (repeated keys kept in order)."""
    out = {}
    with open(path, encoding='utf-8') as f:
        for line in f:
            line = line.strip()
            if line and not line.startswith('#') and '=' in line:
                k, v = (x.strip() for x in line.split('=', 1))
                out.setdefault(k.upper(), []).append(v)
    return out


def read_json(path, warnings):
    try:
        with open(path, encoding='utf-8') as f:
            return json.load(f)
    except FileNotFoundError:
        return None
    except (OSError, ValueError) as err:
        warnings.append(f'{path}: unreadable ({err}); left out')
        return None


def type_of(name, warnings, what):
    t = TYPES.get(str(name))
    if t is None:
        warnings.append(f'{what}: unknown type {name!r}; left out')
    return t


IMAGE = re.compile(r'^data:image/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$')
WHERE = {'tous': 'all', 'page': 'page', 'tv': 'tv'}


def page_settings(settings):
    """Common settings of the page (donnees/parametres.json) under their LibrePulse names; the choices tied to the
    file names of 2.10 (ignored switches, single power supplies, slow ports, map places) are not carried."""
    out = {}
    for old, new in (('titre', 'title'), ('sousTitre', 'subtitle')):
        if isinstance(settings.get(old), str) and settings[old].strip():
            out[new] = re.sub(r'[\x00-\x1f\x7f]', ' ', settings[old]).strip()[:120]
    for old, new in (('logo', 'logo'), ('fond', 'background')):
        if isinstance(settings.get(old), str) and IMAGE.match(settings[old]):
            out[new] = settings[old]
    if isinstance(settings.get('logoBlanc'), bool):
        out['logo_white'] = settings['logoBlanc']
    for old, new, low, high in (
        ('logoTaille', 'logo_size', 32, 80),
        ('fondSombre', 'background_dark', 0, 90),
        ('fondFlou', 'background_blur', 0, 20),
    ):
        if isinstance(settings.get(old), int) and low <= settings[old] <= high:
            out[new] = settings[old]
    for old, new, allowed in (
        ('actuPage', 'refresh_seconds', (30, 60, 120, 300)),
        ('actuTv', 'tv_refresh_seconds', (15, 30, 60, 120)),
        ('libresJours', 'free_days', (30, 90)),
        ('coupuresSeuil', 'outage_threshold', (5, 10, 20)),
    ):
        if settings.get(old) in allowed:
            out[new] = settings[old]
    if settings.get('fondOu') in WHERE:
        out['background_where'] = WHERE[settings['fondOu']]
    if isinstance(settings.get('facades'), dict):
        styles = {
            str(m): ('generic' if f == 'generique' else f)
            for m, f in settings['facades'].items()
            if isinstance(f, str) and f
        }
        if styles:
            out['faceplate_styles'] = styles
    return out


def export(conf_path, public, state, warnings):
    c = read_conf(conf_path)
    last = lambda k: (c.get(k) or [''])[-1]  # noqa: E731
    settings = read_json(os.path.join(public, 'donnees', 'parametres.json'), warnings) or {}
    icons = settings.get('icones') if isinstance(settings.get('icones'), dict) else {}
    entities = []
    for line in c.get('ENTITE', []):
        p = [x.strip() for x in line.split(';')]
        if len(p) >= 2 and p[0]:
            try:
                re.compile(p[1] or '.')
            except re.error:
                warnings.append(f'ENTITE {p[0]}: invalid regex; left out')
                continue
            icon = icons.get(p[0]) or (p[3] if len(p) > 3 else '') or 'site'
            entities.append(
                dict(id=p[0], pattern=p[1] or '.', full_name=p[2] if len(p) > 2 and p[2] else p[0], icon=icon)
            )
    patterns = {}
    for line in c.get('MOTIF_NOM', []):
        shape, _, t = line.rpartition(':')
        shape, t = shape.strip().lower(), type_of(t.strip(), warnings, f'MOTIF_NOM {shape.strip()}')
        if t and SHAPE.match(shape):
            patterns[shape] = t
    vendors = []
    for line in c.get('CONSTRUCTEUR_TYPE', []):
        vendor, _, t = line.rpartition(':')
        t = type_of(t.strip(), warnings, f'CONSTRUCTEUR_TYPE {vendor.strip()}')
        if t and vendor.strip():
            vendors.append(dict(vendor=vendor.strip(), type=t))
    devices = {}
    manual = read_json(os.path.join(public, 'donnees', 'appareils_manuels.json'), warnings) or {}
    for mac, d in (manual.get('appareils') or {}).items():
        mac = str(mac).lower()
        if not MAC.match(mac) or not isinstance(d, dict):
            continue
        t = type_of(d.get('t'), warnings, f'device {mac}')
        if t:
            devices[mac] = dict(name=str(d.get('n') or '')[:64], type=t)
    for shape, t in (manual.get('motifs') or {}).items():
        t = type_of(t, warnings, f'naming pattern {shape}')
        if t and SHAPE.match(str(shape).lower()):
            patterns[str(shape).lower()] = t
    dns = read_json(os.path.join(state, 'dns_reseaux.json'), warnings) or {}
    servers = [
        dict(ip=s.get('ip'), name=str(s.get('nom') or '')[:40], replicas=list(s.get('secours') or [])[:3])
        for s in dns.get('serveurs') or []
        if isinstance(s, dict) and s.get('ip')
    ]
    return dict(
        format='librepulse-settings',
        format_version=1,
        exported_at=dt.datetime.now().isoformat(timespec='seconds'),
        source='2.10',
        organisation=last('ORGANISATION'),
        entities=entities,
        naming_patterns=patterns,
        vendor_types=vendors,
        watch_keywords=last('MOTS_CRITIQUES'),
        end_device_neighbours=last('VOISINS_NON_RESEAU'),
        devices=devices,
        dns=dict(servers=servers, networks=dict(dns.get('reseaux') or {})),
        page_settings=page_settings(settings),
    )


def main():
    p = argparse.ArgumentParser(
        description='export the settings of Supervision Réseau 2.10 (former name of LibrePulse) for LibrePulse'
    )
    p.add_argument('--out', default='librepulse-settings.json')
    p.add_argument('--config', default=CONF)
    p.add_argument('--software', default=SOFTWARE, help='folder of 2.10 (holds etat/)')
    a = p.parse_args()
    try:
        c = read_conf(a.config)
    except OSError as err:
        sys.exit(f'{a.config}: {err.strerror}: is version 2.10 installed here?')
    librenms = (c.get('LIBRENMS_DIR') or ['/opt/librenms'])[-1] or '/opt/librenms'
    warnings = []
    data = export(a.config, os.path.join(librenms, 'html', 'supervision'), os.path.join(a.software, 'etat'), warnings)
    fd = os.open(a.out, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, indent=1)
    for w in warnings:
        print(f'warning: {w}')
    print(
        f"{a.out}: {len(data['entities'])} entities, {len(data['naming_patterns'])} naming patterns, "
        f"{len(data['vendor_types'])} vendor types, {len(data['devices'])} device corrections, "
        f"{len(data['dns']['servers'])} DNS servers, {len(data['dns']['networks'])} networks with a DNS server"
    )


if __name__ == '__main__':
    main()
