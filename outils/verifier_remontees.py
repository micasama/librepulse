#!/usr/bin/env python3
# verifier_remontees.py - Supervision Réseau - contrôle, en lecture seule, que chaque équipement de LibreNMS remonte bien
# micasama - licence GPL-3.0-or-later - réalisé avec assistance IA, à relire avant mise en production
#   sudo -u librenms python3 /opt/supervision-reseau/outils/verifier_remontees.py        résumé + équipements à regarder
#   sudo -u librenms python3 /opt/supervision-reseau/outils/verifier_remontees.py --tout    + la liste complète, un switch par ligne
# Rien n'est modifié : uniquement des SELECT sur la base LibreNMS et la lecture de donnees/index.json et liaisons.json.
import json, os, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from commun import PUBLIC, sql  # noqa: E402

TOUT = '--tout' in sys.argv
DONNEES = os.path.join(PUBLIC, 'donnees')


def cols(table):
    try:
        return {r[0] for r in sql(f'SHOW COLUMNS FROM `{table}`')}
    except RuntimeError:
        return set()


def compte(req):
    """{device_id: nombre} ; vide si la table n'existe pas dans cette version de LibreNMS."""
    try:
        return {int(r[0]): int(r[1] or 0) for r in sql(req)}
    except RuntimeError:
        return {}


def age_min(req):
    try:
        return {int(r[0]): (None if r[1] is None else int(r[1])) for r in sql(req)}
    except RuntimeError:
        return {}


C = cols('devices')
def col(c, defaut="''"):
    return f'`{c}`' if c in C else defaut


nom = "COALESCE(NULLIF(sysName,''), hostname)" if 'sysName' in C else 'hostname'
champs = ['device_id', nom, 'hostname', col('type'), col('os'), col('hardware'), col('status', '1'), col('disabled', '0'),
          col('ignore', '0'), col('status_reason')]
devs = {}
for r in sql('SELECT ' + ', '.join(champs) + ' FROM devices'):
    devs[int(r[0])] = dict(nom=r[1], ip=r[2], type=r[3] or '?', os=r[4] or '?', modele=r[5] or '', joignable=r[6] == '1',
                           desactive=r[7] == '1', ignore=r[8] == '1', raison=r[9] or '')

releve = age_min('SELECT device_id, TIMESTAMPDIFF(MINUTE, last_polled, NOW()) FROM devices') if 'last_polled' in C else {}
decouv = age_min('SELECT device_id, TIMESTAMPDIFF(HOUR, last_discovered, NOW()) FROM devices') if 'last_discovered' in C else {}
ports = compte("SELECT device_id, COUNT(*) FROM ports WHERE deleted=0 GROUP BY device_id" if 'deleted' in cols('ports')
               else 'SELECT device_id, COUNT(*) FROM ports GROUP BY device_id')
ports_up = compte("SELECT device_id, SUM(ifOperStatus='up') FROM ports GROUP BY device_id")
fdb = compte('SELECT device_id, COUNT(*) FROM ports_fdb GROUP BY device_id')
voisins = compte('SELECT local_device_id, COUNT(*) FROM links GROUP BY local_device_id')
capteurs = compte('SELECT device_id, COUNT(*) FROM sensors GROUP BY device_id')
vlans = compte('SELECT device_id, COUNT(DISTINCT vlan) FROM ports_vlans GROUP BY device_id')

try:
    index = json.load(open(os.path.join(DONNEES, 'index.json'), encoding='utf-8'))
except (OSError, ValueError) as e:
    sys.exit(f'index.json illisible ({e}) : la collecte a-t-elle tourné ? sudo -u librenms /opt/supervision-reseau/outils/collecte_switchs.py --tous')
sup = {int(s['id']): s for s in index.get('switchs', []) if str(s.get('id', '')).isdigit()}
try:
    L = json.load(open(os.path.join(DONNEES, 'liaisons.json'), encoding='utf-8'))
    sur_carte = {n['f'] for n in L.get('noeuds', [])}
    liens_carte = {}
    for l in L.get('liens', []):
        for c in (l['a'], l['b']):
            liens_carte[c] = liens_carte.get(c, 0) + 1
except (OSError, ValueError):
    L, sur_carte, liens_carte = None, set(), {}

reseau = {i: d for i, d in devs.items() if d['type'] == 'network'}
attendus = {i for i, d in reseau.items() if not d['desactive'] and not d['ignore'] and d['os'] != 'ping'}
ping_reseau = sorted(d['nom'] for d in reseau.values() if d['os'] == 'ping' and not d['desactive'])

print(f"Supervision Réseau {index.get('version', '?')} - données du {index.get('genere', '?')}")
print(f'LibreNMS : {len(devs)} équipements, dont {len(reseau)} de type « network »')
print(f'  attendus dans la supervision (network, ni désactivés ni ignorés) : {len(attendus)}')
print(f'  présents dans la supervision : {len(sup)}')
if ping_reseau:
    print(f"  écartés : {len(ping_reseau)} en ping seul (sans SNMP, ni port ni MAC) : {', '.join(ping_reseau[:6])}{' …' if len(ping_reseau) > 6 else ''}")
if index.get('bornes'):
    t, k, inc = index['bornes']
    print(f'Bornes Wi-Fi suivies en ping : {t}, dont {k} hors ligne et {inc} sans emplacement connu')
if L is not None:
    print(f"  carte des liaisons : {len(L.get('noeuds', []))} nœuds, {len(L.get('liens', []))} liaisons")

autres = {}
for d in devs.values():
    if d['type'] != 'network' and not d['desactive']:
        autres.setdefault(d['type'], []).append(d['nom'])
if autres:
    print('\nAutres types dans LibreNMS (hors supervision des switchs ; « ? » : sans type) :')
    for t, n in sorted(autres.items()):
        print(f"  {t:<12} {len(n):>3}  {', '.join(sorted(n)[:6])}{' …' if len(n) > 6 else ''}")

problemes = []


def signale(i, quoi):
    d = devs[i]
    problemes.append((d['nom'], d['ip'], quoi))


for i in sorted(attendus - set(sup)):
    signale(i, 'ABSENT de la supervision (relancer la collecte ; si ça persiste, me l\'envoyer)')
for i in sorted(set(sup) - attendus):
    d = devs.get(i)
    signale(i, 'dans la supervision mais plus attendu (supprimé, désactivé ou ignoré dans LibreNMS)') if d else \
        problemes.append((sup[i].get('nom'), sup[i].get('ip'), 'dans la supervision mais supprimé de LibreNMS'))
for i in sorted(attendus):
    d = devs[i]
    if not d['joignable']:
        signale(i, 'injoignable dans LibreNMS' + (f" ({d['raison']})" if d['raison'] else ''))
        continue
    r = releve.get(i)
    if 'last_polled' in C and (r is None or r > 15):
        signale(i, 'jamais relevé' if r is None else f'dernier relevé SNMP il y a {r} min (attendu : 5 min)')
    h = decouv.get(i)
    if 'last_discovered' in C and (h is None or h > 26):
        signale(i, 'jamais découvert' if h is None else f'dernière découverte il y a {h} h (attendu : 6 h)')
    if not ports.get(i):
        signale(i, 'aucun port connu (SNMP incomplet ?)')
    elif ports_up.get(i, 0) and not fdb.get(i):
        signale(i, f'{ports_up[i]} ports actifs mais aucune adresse MAC relevée (module fdb-table)')
    if ports.get(i, 0) >= 8 and not voisins.get(i):
        signale(i, 'aucun voisin LLDP/CDP (absent des liaisons de la carte ; LLDP désactivé sur le switch ?)')
    if not capteurs.get(i):
        signale(i, 'aucun capteur (santé : ni température ni alimentation)')
    if 'hardware' in C and not d['modele']:
        signale(i, 'modèle inconnu dans LibreNMS')
    s = sup.get(i)
    if s and L is not None and s.get('fichier') not in sur_carte:
        signale(i, 'absent de la carte des liaisons')

if problemes:
    print(f'\nÀ regarder ({len(problemes)} remarque(s), {len({p[0] for p in problemes})} équipement(s)) :')
    for n, ip, q in sorted(problemes, key=lambda p: (str(p[0]).lower(), p[2])):
        print(f'  {str(n):<28} {str(ip):<16} {q}')
else:
    print('\nTout remonte : chaque switch est présent, relevé, découvert, avec ports, MAC, voisins et capteurs.')

if TOUT:
    print('\nDétail par switch :')
    print(f"  {'nom':<28} {'IP':<16} {'modèle':<24} {'relevé':>7} {'ports':>6} {'actifs':>6} {'MAC':>6} {'voisins':>7} "
          f"{'liens':>5} {'capt.':>5} {'VLAN':>5}")
    for i in sorted(attendus, key=lambda i: str(devs[i]['nom']).lower()):
        d, s = devs[i], sup.get(i, {})
        r = releve.get(i)
        print(f"  {str(d['nom'])[:28]:<28} {str(d['ip'])[:16]:<16} {d['modele'][:24]:<24} "
              f"{('—' if r is None else str(r) + ' min'):>7} {ports.get(i, 0):>6} {ports_up.get(i, 0):>6} {fdb.get(i, 0):>6} "
              f"{voisins.get(i, 0):>7} {liens_carte.get(s.get('fichier'), 0):>5} {capteurs.get(i, 0):>5} {vlans.get(i, 0):>5}")
