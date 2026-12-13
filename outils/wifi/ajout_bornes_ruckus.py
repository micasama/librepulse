#!/usr/bin/env python3
# =====================================================================================================
# ajout_bornes_ruckus.py - Supervision Réseau (outil facultatif) - bornes Wi-Fi Ruckus -> LibreNMS
# micasama - licence GPL-3.0-or-later - réalisé avec assistance IA, à relire avant mise en production
#
# Lit la liste des bornes sur le contrôleur Ruckus SmartZone (clé WIFI_CONTROLEUR de la configuration : nom ou IP
# tel que déclaré dans LibreNMS) avec les identifiants SNMP que LibreNMS connaît déjà, puis (option --ajouter)
# ajoute chaque borne dans LibreNMS en ping seul et la range dans le groupe WIFI_GROUPE.
#
# À lancer en root :
#   ajout_bornes_ruckus.py                       -> analyse seule, rien n'est modifié
#   ajout_bornes_ruckus.py --ajouter             -> ajout des bornes en ping seul + groupe
#   ajout_bornes_ruckus.py --ajouter --communaute NOM
#                                                -> ajout en SNMP v2c (clients, radios), repli ping
#   ajout_bornes_ruckus.py --ajouter --v3 --zone NOM_DE_ZONE
#                                                -> bornes d'une zone du contrôleur en SNMPv3 authPriv
#   Bornes déjà ajoutées en ping : relancer avec --communaute ou --v3 les passe en SNMP.
# Fichiers produits : /tmp/ruckus_colonnes.txt  /tmp/bornes_wifi.tsv
# Modifie LibreNMS (ajout d'équipements) : utilise le compte de LibreNMS, pas le compte à droits limités.
# =====================================================================================================
import collections, os, re, subprocess, sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from commun import CONF, LIBRENMS   # noqa: E402

ENTREE = '1.3.6.1.4.1.25053.1.4.2.1.1.2.2.1'   # table des bornes du contrôleur (ruckusSZAPEntry)
GROUPE = CONF.get('WIFI_GROUPE') or 'Bornes WiFi Ruckus'
AJOUTER = '--ajouter' in sys.argv
# --communaute NOM : ajoute les bornes en SNMP v2c (avec repli en ping si la borne ne répond pas en SNMP)
COMMUNAUTE = sys.argv[sys.argv.index('--communaute') + 1] if '--communaute' in sys.argv else None
# --zone NOM : ne traiter que les bornes de cette zone du contrôleur
ZONE = sys.argv[sys.argv.index('--zone') + 1] if '--zone' in sys.argv else None
# --v3 : ajout en SNMPv3 authPriv (identifiants demandés au lancement, rien n'est affiché ni enregistré)
V3 = None
if '--v3' in sys.argv and '--ajouter' in sys.argv:
    import getpass
    V3 = {'user': input('SNMPv3 - utilisateur : ').strip(),
          'aalgo': (input('SNMPv3 - authentification [SHA] : ').strip() or 'SHA'),
          'apass': getpass.getpass('SNMPv3 - mot de passe authentification : '),
          'palgo': (input('SNMPv3 - chiffrement [AES] : ').strip() or 'AES'),
          'ppass': getpass.getpass('SNMPv3 - mot de passe chiffrement : ')}
SNMP = bool(COMMUNAUTE or V3)
IPV4 = re.compile(r'^(\d{1,3}\.){3}\d{1,3}$')


def lnms(*args, check=False):
    return subprocess.run(['sudo', '-u', 'librenms', f'{LIBRENMS}/lnms', *args],
                          cwd=LIBRENMS, capture_output=True, text=True, check=check)


def sql(requete):
    env = {}
    for l in open(f'{LIBRENMS}/.env', encoding='utf-8'):
        if '=' in l and not l.lstrip().startswith('#'):
            k, v = l.strip().split('=', 1)
            env[k] = v.strip().strip('"').strip("'")
    cmd = ['mysql', '-N', '-B', '--default-character-set=utf8mb4',
           '-h', env.get('DB_HOST', 'localhost'), '-u', env.get('DB_USERNAME', 'librenms'),
           env.get('DB_DATABASE', 'librenms'), '-e', requete]
    if env.get('DB_PORT'): cmd[5:5] = ['-P', env['DB_PORT']]
    # mot de passe par variable d'environnement : invisible dans la liste des processus
    r = subprocess.run(cmd, capture_output=True, text=True, env={**os.environ, 'MYSQL_PWD': env.get('DB_PASSWORD', '')})
    if r.returncode: raise RuntimeError(r.stderr.strip())
    return [l.split('\t') for l in r.stdout.splitlines()]


def controleur():
    """device_id du contrôleur WIFI_CONTROLEUR dans LibreNMS."""
    c = CONF.get('WIFI_CONTROLEUR', '').strip()
    if not c:
        sys.exit('Indiquer le contrôleur Ruckus dans /etc/supervision-reseau/supervision.conf (clé WIFI_CONTROLEUR).')
    if c.isdigit():
        return c
    r = sql(f"SELECT device_id FROM devices WHERE hostname={q(c)} OR sysName={q(c)} LIMIT 1")
    if not r:
        sys.exit(f'Contrôleur « {c} » introuvable dans LibreNMS (nom ou IP tel qu\'il y est déclaré).')
    return r[0][0]


def q(s):
    return "'" + str(s).replace('\\', '\\\\').replace("'", "''") + "'"


# ---------- 1. lecture de la table sur le contrôleur ----------
print('Lecture de la table des bornes sur le contrôleur (quelques dizaines de secondes)...')
CONTROLEUR = controleur()
r = lnms('snmp:walk', CONTROLEUR, ENTREE)
lignes = r.stdout.splitlines()
if len(lignes) < 5:
    sys.exit('Lecture impossible :\n' + r.stdout + r.stderr)

# La sortie de « lnms snmp:walk » est un arbre indenté (2 espaces par niveau) :
# on reconstruit l'OID complet de chaque feuille.
pile, feuilles = [], []
for l in lignes[1:]:
    if not l.strip(): continue
    ind = (len(l) - len(l.lstrip(' '))) // 2
    cle, _, val = l.strip().partition(':')
    pile = pile[:ind] + [cle.strip()]
    if val.strip():
        feuilles.append(([p.split('::')[-1] for p in pile], val.strip()))

# Repère la position de la colonne : premier composant après « ...25053.1.4.2.1.1.2.2.1 »
suffixe = ENTREE.split('.')[6:]          # 25053 1 4 2 1 1 2 2 1
bornes = collections.defaultdict(dict)
for chemin, val in feuilles:
    comp = [c for c in chemin if c.isdigit()]
    try:
        i = next(k for k in range(len(comp)) if comp[k:k + len(suffixe)] == suffixe)
    except StopIteration:
        continue
    reste = comp[i + len(suffixe):]
    if len(reste) < 2: continue
    col, index = int(reste[0]), '.'.join(reste[1:])
    bornes[index][col] = val.strip('"')

print(f'{len(bornes)} bornes trouvées sur le contrôleur.')
if not bornes: sys.exit('Aucune borne décodée : envoie le fichier /tmp/ruckus_colonnes.txt à Claude.')

# ---------- 2. description des colonnes ----------
cols = sorted({c for b in bornes.values() for c in b})
exemples = list(bornes.values())[:3]
with open('/tmp/ruckus_colonnes.txt', 'w', encoding='utf-8') as f:
    for c in cols:
        f.write(f'colonne {c:>3} : ' + '  |  '.join(e.get(c, '')[:40] for e in exemples) + '\n')
print('Description des colonnes : /tmp/ruckus_colonnes.txt')


def score_ip(c):
    v = [b.get(c, '') for b in bornes.values()]
    return sum(1 for x in v if IPV4.match(x) and not x.startswith('0.')) / len(v)


def score_nom(c):
    v = [b.get(c, '') for b in bornes.values()]
    ok = [x for x in v if x and re.search(r'[A-Za-z]', x) and not IPV4.match(x)
          and not re.fullmatch(r'([0-9A-Fa-f]{2}[ :]){5}[0-9A-Fa-f]{2}', x)]
    return (len(set(ok)) / len(v)) if v else 0


col_ip = max(cols, key=score_ip)
col_nom = 5 if 5 in cols and score_nom(5) > 0.5 else max(cols, key=score_nom)
print(f'Colonne nom : {col_nom} (ex. {exemples[0].get(col_nom)})   colonne IP : {col_ip} (ex. {exemples[0].get(col_ip)})')
if score_ip(col_ip) < 0.5:
    sys.exit("Colonne d'adresse IP introuvable : envoie /tmp/ruckus_colonnes.txt à Claude.")


def mac(index):
    p = index.split('.')[-6:]
    return ':'.join(f'{int(x):02x}' for x in p) if len(p) == 6 and all(x.isdigit() for x in p) else index


if ZONE:
    zones = sorted({b.get(2, '') for b in bornes.values()})
    bornes = {i: b for i, b in bornes.items() if b.get(2, '').lower() == ZONE.lower()}
    if not bornes:
        sys.exit(f'Aucune borne dans la zone « {ZONE} ». Zones existantes : ' + ', '.join(zones))
    print(f'Zone « {ZONE} » : {len(bornes)} borne(s)')
liste = sorted(((b.get(col_nom, '') or mac(i), b.get(col_ip, ''), mac(i)) for i, b in bornes.items()),
               key=lambda t: t[0].lower())
with open('/tmp/bornes_wifi.tsv', 'w', encoding='utf-8') as f:
    f.write('nom\tip\tmac\n')
    for t in liste: f.write('\t'.join(t) + '\n')
sans_ip = [t for t in liste if not IPV4.match(t[1]) or t[1].startswith('0.')]
print(f'Liste des bornes : /tmp/bornes_wifi.tsv ({len(liste)} bornes, dont {len(sans_ip)} sans adresse IP connue)')
for t in liste[:10]: print('   ', '\t'.join(t))
if len(liste) > 10: print('    ...')

# ---------- 3. ajout dans LibreNMS ----------
if not AJOUTER:
    print('\nAnalyse terminée, rien n\'a été modifié. Si la liste est correcte, relance avec --ajouter.')
    sys.exit(0)

deja = {h for (h,) in sql('SELECT hostname FROM devices')}
gid = sql(f'SELECT id FROM device_groups WHERE name={q(GROUPE)}')
if not gid:
    sql(f"INSERT INTO device_groups (name, `desc`, type) VALUES ({q(GROUPE)}, 'Bornes WiFi Ruckus gérées par le contrôleur SmartZone', 'static')")
    gid = sql(f'SELECT id FROM device_groups WHERE name={q(GROUPE)}')
gid = gid[0][0]
print(f'Groupe « {GROUPE} » : id {gid}')

def ping_seul(ip):
    try: return sql(f"SELECT snmp_disable FROM devices WHERE hostname={q(ip)}")[0][0] == '1'
    except Exception: return False


ajoutees, existantes, injoignables, erreurs = [], [], [], []
for nom, ip, m in liste:
    if not IPV4.match(ip) or ip.startswith('0.'): continue
    if ip in deja and SNMP and ping_seul(ip):
        lnms('device:remove', ip)          # borne en ping seul -> on la recrée en SNMP
        deja.discard(ip)
    if ip in deja:
        existantes.append((nom, ip))
    else:
        if subprocess.run(['ping', '-c', '1', '-W', '1', ip], capture_output=True).returncode:
            injoignables.append((nom, ip)); continue
        if V3:
            r = lnms('device:add', '--v3', '-l', 'authPriv', '-u', V3['user'], '-a', V3['aalgo'], '-A', V3['apass'],
                     '-x', V3['palgo'], '-X', V3['ppass'], '--ping-fallback', ip)
        elif COMMUNAUTE:
            r = lnms('device:add', '--v2c', '-c', COMMUNAUTE, '--ping-fallback', ip)
        else:
            r = lnms('device:add', '--ping-only', ip)
        if r.returncode:
            erreurs.append((nom, ip, (r.stdout + r.stderr).strip().splitlines()[-1:])); continue
        ajoutees.append((nom, ip))
    sql(f'UPDATE devices SET display={q(nom)} WHERE hostname={q(ip)}')
    sql(f'INSERT IGNORE INTO device_group_device (device_group_id, device_id) '
        f'SELECT {gid}, device_id FROM devices WHERE hostname={q(ip)}')

print(f'\nAjoutées : {len(ajoutees)}   déjà présentes (rangées dans le groupe) : {len(existantes)}')
if injoignables:
    print(f'Injoignables en ping depuis ce serveur, non ajoutées ({len(injoignables)}) :')
    for n, ip in injoignables: print(f'    {n}\t{ip}')
if erreurs:
    print(f'Erreurs ({len(erreurs)}) :')
    for n, ip, e in erreurs: print(f'    {n}\t{ip}\t{e}')
print('\nLes bornes apparaissent dans Équipements, groupe « Bornes WiFi ». Le premier état arrive à la collecte suivante (5 min).')
