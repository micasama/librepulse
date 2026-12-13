#!/usr/bin/env python3
# =====================================================================================================
# services_bornes.py - Supervision Réseau (outil facultatif) - services « bornes Wi-Fi » et alerte associée (API LibreNMS)
# micasama - licence GPL-3.0-or-later - réalisé avec assistance IA, à relire avant mise en production
#
# Crée sur le contrôleur Ruckus (clé WIFI_CONTROLEUR de la configuration) :
#   - service « Bornes WiFi (toutes) »  type ruckus_aps  -w 1 -c 1
#     (critique dès qu'une borne en service se déconnecte)
#   - un service par borne injoignable en ping (derrière un NAT, liaison satellite…) : clé WIFI_BORNES_NAT,
#     noms de bornes séparés par des virgules, pour une tuile nommée par borne
#   - règle d'alerte « Service up/down » (tout service non OK)
# Relançable sans doublon : ce qui existe déjà est laissé tel quel.
#
# À lancer en root :  services_bornes.py
# Le jeton d'API est demandé au lancement (non affiché, non enregistré).
# Pour le créer : LibreNMS > Paramètres (roue dentée) > API > API Settings > Create API access token
# =====================================================================================================
import getpass, json, os, re, ssl, sys, urllib.request, urllib.error

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from commun import CONF   # noqa: E402

URL = os.environ.get('LIBRENMS_API', 'http://localhost/api/v0')
HOTE = CONF.get('WIFI_CONTROLEUR', '').strip()      # nom ou IP du contrôleur tel que déclaré dans LibreNMS
if not HOTE:
    sys.exit('Indiquer le contrôleur Ruckus dans /etc/supervision-reseau/supervision.conf (clé WIFI_CONTROLEUR).')
SERVICES = [
    {'desc': 'Bornes WiFi (toutes)', 'type': 'ruckus_aps', 'param': '-w 1 -c 1'},
]
# Une tuile par borne injoignable en ping : un service par borne, dont le type porte le nom de la borne
# (lien check_<BORNE> -> check_ruckus_ap).
PLUGINS = '/usr/lib/nagios/plugins'
BORNES_NAT = [b.strip() for b in CONF.get('WIFI_BORNES_NAT', '').split(',') if re.fullmatch(r'[A-Za-z0-9_.-]+', b.strip())]
for b in BORNES_NAT:
    lien = os.path.join(PLUGINS, f'check_{b}')
    if not os.path.lexists(lien):
        os.symlink(os.path.join(PLUGINS, 'check_ruckus_ap'), lien)
    SERVICES.append({'desc': f'Borne {b} (hors ping)', 'type': b, 'param': ''})
A_SUPPRIMER = []                               # anciens services à retirer (description exacte)
REGLE = {
    'name': 'Service up/down',
    'devices': [-1],                       # tous les équipements
    'builder': json.dumps({'condition': 'AND', 'valid': True, 'rules': [
        {'id': 'services.service_status', 'field': 'services.service_status', 'type': 'integer',
         'input': 'number', 'operator': 'not_equal', 'value': '0'}]}),
    'severity': 'critical', 'count': 1, 'delay': '5m', 'interval': '30m',
    'mute': False, 'invert': False, 'disabled': 0,
}

jeton = os.environ.get('LIBRENMS_TOKEN') or getpass.getpass("Jeton d'API LibreNMS : ").strip()
ctx = ssl._create_unverified_context()


def api(methode, chemin, donnees=None):
    req = urllib.request.Request(URL + chemin, method=methode,
                                 data=json.dumps(donnees).encode() if donnees is not None else None,
                                 headers={'X-Auth-Token': jeton, 'Content-Type': 'application/json'})
    try:
        with urllib.request.urlopen(req, context=ctx, timeout=30) as r:
            return json.loads(r.read() or b'{}')
    except urllib.error.HTTPError as e:
        corps = e.read().decode(errors='replace')
        if e.code == 401:
            sys.exit('Jeton refusé (401) : vérifie le jeton d\'API.')
        if e.code == 404 and methode == 'GET':
            return {}
        sys.exit(f'Erreur API {e.code} sur {methode} {chemin} : {corps[:300]}')
    except urllib.error.URLError as e:
        sys.exit(f'API injoignable sur {URL} ({e.reason}). '
                 'Relance avec par ex. : LIBRENMS_API=https://librenms.exemple.fr/api/v0 python3 services_bornes.py')


# ---------- contrôle d'accès ----------
dev = api('GET', f'/devices/{HOTE}')
if not dev.get('devices'):
    sys.exit(f'Équipement {HOTE} introuvable dans LibreNMS.')
print(f"Équipement : {dev['devices'][0].get('sysName')} (device_id {dev['devices'][0].get('device_id')})")

# ---------- services ----------
existants = api('GET', f'/services/{HOTE}').get('services', [])
# selon la version, la liste est à plat ou imbriquée par équipement
plats = []
for s in existants:
    plats.extend(s if isinstance(s, list) else [s])
par_desc = {s.get('service_desc'): s for s in plats}
for d in A_SUPPRIMER:
    if d in par_desc:
        api('DELETE', f"/services/{par_desc[d]['service_id']}")
        print(f'Service supprimé : {d}')
for s in SERVICES:
    old = par_desc.get(s['desc'])
    if old:
        if old.get('service_param') != s['param']:
            api('PATCH', f"/services/{old['service_id']}", {'service_param': s['param']})
            print(f"Service mis à jour : {s['desc']}  ({old.get('service_param')}  ->  {s['param']})")
        else:
            print(f"Service déjà présent : {s['desc']}")
        continue
    r = api('POST', f'/services/{HOTE}', {'type': s['type'], 'ip': HOTE, 'desc': s['desc'],
                                         'param': s['param'], 'ignore': 0, 'disabled': 0})
    print(f"Service créé : {s['desc']}  ->  {r.get('message', r.get('status'))}")

# ---------- règle d'alerte ----------
regles = api('GET', '/rules').get('rules', [])
if any(r.get('name') == REGLE['name'] for r in regles):
    print(f"Règle d'alerte déjà présente : {REGLE['name']}")
else:
    r = api('POST', '/rules', REGLE)
    print(f"Règle d'alerte créée : {REGLE['name']}  ->  {r.get('message', r.get('status'))}")

print('\nTerminé. Premier état des services à la prochaine collecte (5 min) : menu Services ou fiche du contrôleur.')
print("Pense à associer la règle « Service up/down » à ton moyen de notification quand il sera configuré.")
