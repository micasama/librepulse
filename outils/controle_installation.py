#!/usr/bin/env python3
# =====================================================================================================
# controle_installation.py - Supervision Réseau - contrôle de conformité de toute l'installation
# micasama - licence GPL-3.0-or-later
#
# Vérifie point par point : logiciel intact, configuration, page publiée, tâches planifiées, fraîcheur des données,
# accès réservé et sécurité (nginx, rôle administrateur, en-têtes, débit, compte de base), LibreNMS.
# Termine par un verdict CONFORME / NON CONFORME. Ne modifie rien.
# Utilisation : sudo -u librenms /opt/supervision-reseau/outils/controle_installation.py
# =====================================================================================================
import glob, hashlib, json, os, re, subprocess, sys, time

sys.dont_write_bytecode = True       # pas de __pycache__ (souvent lancé en root)
from commun import (CONF, DONNEES, E, FICHIER_BASE, FICHIER_CONF, LIBRENMS, PUBLIC, RACINE, SAUVEGARDES,   # noqa: E402
                    VERSION, entites, etat, sql)

bilan = {'ok': 0, 'ko': 0, 'av': 0}


def res(etat_, texte, conseil=''):
    bilan[etat_] += 1
    print(f"  {'[OK]' if etat_ == 'ok' else '[!!]' if etat_ == 'ko' else '[--]'}  {texte}")
    if conseil and etat_ != 'ok':
        print(f'        -> {conseil}')


def lire(p):
    try:
        return open(p, encoding='utf-8', errors='replace').read()
    except OSError:
        return None


def age(p):
    return time.time() - os.path.getmtime(p) if os.path.exists(p) else None


def duree(s):
    return f'{s / 60:.0f} min' if s < 7200 else f'{s / 3600:.0f} h' if s < 172800 else f'{s / 86400:.0f} j'


def proprietes(p):
    import grp, pwd
    st = os.stat(p)
    return pwd.getpwuid(st.st_uid).pw_name, grp.getgrgid(st.st_gid).gr_name, st.st_mode & 0o777


print(f'\nSupervision Réseau {VERSION} - contrôle de l\'installation ({RACINE})')

print('\n=== 1. Logiciel installé ===')
sommes = lire(f'{RACINE}/SHA256SUMS')
if sommes:
    modifies, absents = [], []
    for l in sommes.splitlines():
        h, _, f = l.partition('  ')
        p = os.path.join(RACINE, f.lstrip('./'))
        if not os.path.exists(p):
            absents.append(f)
        elif hashlib.sha256(open(p, 'rb').read()).hexdigest() != h:
            modifies.append(f)
    res('ok' if not modifies and not absents else 'ko',
        f'{len(sommes.splitlines())} fichiers conformes à la version {VERSION}' if not modifies and not absents else
        f'fichiers modifiés : {", ".join(modifies[:5]) or "aucun"} ; absents : {", ".join(absents[:5]) or "aucun"}',
        'réinstaller la version publiée (installer.sh) ; une modification locale serait écrasée à la prochaine mise à jour')
else:
    res('ko', f'{RACINE}/SHA256SUMS absent', 'réinstaller avec installer.sh')
for f in sorted(glob.glob(f'{RACINE}/outils/*.py') + glob.glob(f'{RACINE}/outils/wifi/*.py')):
    try:
        compile(open(f, encoding='utf-8').read(), f, 'exec')
    except SyntaxError as e:
        res('ko', f'{os.path.relpath(f, RACINE)} : erreur de syntaxe ligne {e.lineno} ({e.msg})')

import pwd as _pwd                                                       # noqa: E402
_etat = os.path.join(RACINE, 'etat')
if os.path.isdir(_etat):
    _pas_a_lui = [f for f in [_etat] + [os.path.join(_etat, x) for x in os.listdir(_etat)]
                  if _pwd.getpwuid(os.stat(f).st_uid).pw_name != 'librenms']
    res('ok' if not _pas_a_lui else 'ko', 'dossier etat/ : tout appartient à librenms (les outils peuvent y écrire)' if not _pas_a_lui else
        f'etat/ : {len(_pas_a_lui)} élément(s) qui n\'appartiennent pas à librenms ({os.path.basename(_pas_a_lui[0])}…) : les outils ne peuvent plus écrire',
        f'chown -R librenms:librenms {_etat}')
_anc = os.path.join(RACINE, 'ancienne-version')
if os.path.isdir(_anc):
    _ouvert = [f for d, _, n in os.walk(_anc) for f in [d] + [os.path.join(d, x) for x in n] if os.lstat(f).st_mode & 0o007]
    res('ok' if not _ouvert else 'ko', 'ancienne-version/ réservé à root' if not _ouvert else
        f'ancienne-version/ lisible par tous ({len(_ouvert)} élément(s))', f'chmod -R go-rwx {_anc}')

print('\n=== 2. Configuration ===')
if not os.path.exists(FICHIER_CONF):
    res('ko', f'{FICHIER_CONF} absent', 'relancer installer.sh (il pose les questions et crée le fichier)')
else:
    u, g, m = proprietes(FICHIER_CONF)
    res('ok' if (u, g) == ('root', 'librenms') and not m & 0o027 else 'ko', f'{FICHIER_CONF} : {u}:{g} {m:o}',
        f'chown root:librenms {FICHIER_CONF} && chmod 640 {FICHIER_CONF}')
    ent = entites()
    res('ok', f'{len(ent)} entité(s) : ' + ', '.join(e[0] for e in ent))
res('ok' if os.path.isfile(f'{LIBRENMS}/.env') else 'ko', f'LibreNMS trouvé dans {LIBRENMS}', 'clé LIBRENMS_DIR de la configuration')

print('\n=== 3. Page publiée ===')
a, b = lire(f'{RACINE}/web/supervision.html'), lire(f'{PUBLIC}/index.html')
res('ok' if a and a == b else 'ko', f'{PUBLIC}/index.html = version installée', 'relancer installer.sh')
ecarts = []                                       # modules de la page : mêmes fichiers, même contenu, rien en trop
for d in ('css', 'js'):
    src = sorted(os.listdir(f'{RACINE}/web/{d}')) if os.path.isdir(f'{RACINE}/web/{d}') else []
    pub = sorted(os.listdir(f'{PUBLIC}/{d}')) if os.path.isdir(f'{PUBLIC}/{d}') else []
    ecarts += [f'{d}/{f} manquant' for f in src if f not in pub] + [f'{d}/{f} en trop' for f in pub if f not in src]
    ecarts += [f'{d}/{f} différent' for f in src if f in pub and lire(f'{RACINE}/web/{d}/{f}') != lire(f'{PUBLIC}/{d}/{f}')]
res('ok' if not ecarts else 'ko', 'modules de la page (styles, scripts) = version installée' + ('' if not ecarts else ' : ' + ', '.join(ecarts[:5])), 'relancer installer.sh')
for p, txt in ((f'{PUBLIC}/source/docs/guide.html', 'guide publié'), (f'{PUBLIC}/source/docs/index.html', 'page du code source')):
    res('ok' if os.path.exists(p) else 'ko', f'{txt} : {p}', 'relancer installer.sh')
res('ok' if glob.glob(f'{PUBLIC}/logo.*') else 'av', 'logo de la page', 'facultatif : LOGO_URL dans la configuration, ou Paramètres > Apparence')

print('\n=== 4. Tâches planifiées ===')
cron = ''
for p in ['/etc/crontab'] + sorted(glob.glob('/etc/cron.d/*')):
    cron += (lire(p) or '') + '\n'
try:
    cron += subprocess.run(['crontab', '-l', '-u', 'librenms'], capture_output=True, text=True).stdout
except OSError:
    pass
actives = [l for l in cron.splitlines() if l.strip() and not l.lstrip().startswith('#')]
for motif, txt in ((r'collecte_switchs\.py.*--tous', 'collecte des switchs (toutes les 5 min)'),
                   (r'collecte_switchs\.py.*--si-demande', 'bouton « Mettre à jour » (chaque minute)'),
                   (r'carte_switchs_bureau\.py', 'carte des switchs de bureau (hebdomadaire)'),
                   (r'root .*relancer_services\.py', 'relance des services demandée depuis la page (chaque minute, root)')):
    n = sum(1 for l in actives if re.search(motif, l))
    res('ok' if n == 1 else 'ko', f'{txt} : {n} ligne(s)', 'relancer installer.sh' if n == 0 else 'en double : supprimer la ligne en trop')
anciennes = [l for l in actives if re.search(r'facade_temps_reel\.py|/opt/librenms/scripts/(carte_switchs_bureau|trouve_pc)\.py', l)]
res('ok' if not anciennes else 'ko', 'aucune tâche de l\'ancienne version' if not anciennes else f'{len(anciennes)} tâche(s) de l\'ancienne version encore active(s)',
    'relancer installer.sh (il les retire)')

print('\n=== 5. Fraîcheur des données ===')
for p, maxi, txt, grave in ((f'{DONNEES}/index.json', 900, 'accueil', 'ko'), (f'{DONNEES}/appareils.json', 900, 'index de recherche', 'ko'),
                            (etat('memoire_arp.json'), 900, 'mémoire adresses MAC -> IP', 'ko'),
                            (f'{DONNEES}/ssl.json', 2 * 3600, 'contrôle HTTPS (Paramètres > Sécurité HTTPS)', 'ko'),
                            (f'{SAUVEGARDES}/info.json', 26 * 3600, 'sauvegarde quotidienne (Paramètres > Sauvegarde)', 'ko'),
                            (etat('switchs_bureau.json'), 8 * 86400, 'liste des switchs de bureau (hebdomadaire)', 'av')):
    s = age(p)
    if s is None:
        res(grave, f'{txt} : pas encore produit ({p})', 'attendre le premier passage, ou lancer l\'outil à la main et lire l\'erreur')
    else:
        res('ok' if s <= maxi else grave, f'{txt} : il y a {duree(s)}', 'la tâche planifiée ne tourne pas ou échoue (journaux : /var/log/supervision-reseau/)')
try:
    I = json.load(open(f'{DONNEES}/index.json', encoding='utf-8'))
    res('ok' if I.get('version') == VERSION else 'ko', f'{len(I["switchs"])} switchs, données écrites par la version {I.get("version")}',
        'attendre le passage suivant (5 min) ou cliquer « Mettre à jour »')
except Exception as e:
    res('ko', f'accueil illisible : {e}')

_poe_actif = (CONF.get('POE') or 'oui').strip().lower() not in ('non', 'no', '0', 'false')
if _poe_actif:
    res('ok' if os.access(f'{LIBRENMS}/lnms', os.X_OK) else 'ko', 'relevé PoE par LibreNMS (lnms snmp:walk)', f'{LIBRENMS}/lnms introuvable')
    try:
        _P = json.load(open(etat('poe.json'), encoding='utf-8'))
        _age = time.time() - _P.get('genere', 0)
        _n = sum(1 for e in _P.get('switchs', {}).values() for x in e.values() if x == 'alimente')
        res('ok' if _age <= 3600 else 'ko', f"relevé PoE : il y a {duree(_age)}, {len(_P.get('switchs', {}))} switchs avec PoE, {_n} ports alimentent un appareil",
            'collecte_switchs.py --poe (lire l\'erreur) ; identifiants SNMP de LibreNMS')
    except Exception:
        res('av', 'relevé PoE pas encore fait', 'collecte_switchs.py --poe')
else:
    res('ok', 'relevé PoE désactivé (POE = non)')

print('\n=== 6. Accès réservé et sécurité ===')
vhs = [(p, lire(p) or '') for p in sorted(glob.glob('/etc/nginx/sites-enabled/*'))]
vh_p, vh = next(((p, t) for p, t in vhs if '# >>> Supervision Réseau' in t), (None, ''))
res('ok' if vh else 'ko', f'bloc nginx Supervision Réseau : {vh_p or "absent"}', 'bash securite/durcir_nginx.sh')
blk = vh[vh.find('# >>> Supervision Réseau'):vh.find('# <<< Supervision Réseau')] if vh else ''
res('ok' if 'auth_request /_supervision_session' in blk and 'auth_request /_supervision_admin' in blk and 'SUPERVISION_ROLE admin' in blk else 'ko',
    'session LibreNMS exigée partout, rôle administrateur pour les actions réservées', 'bash securite/durcir_nginx.sh')
manque = [h for h in ('Content-Security-Policy', 'X-Content-Type-Options', 'X-Frame-Options', 'Referrer-Policy', 'Permissions-Policy') if h not in blk]
res('ok' if not manque else 'ko', 'en-têtes de sécurité' + (f' (manque : {", ".join(manque)})' if manque else ''), 'bash securite/durcir_nginx.sh')
res('ok' if 'zone=supervision' in (lire('/etc/nginx/conf.d/supervision-reseau.conf') or '') and blk.count('limit_req zone=supervision') >= 2 else 'ko',
    'limitation de débit des boutons', 'bash securite/durcir_nginx.sh')
ctrl = lire(f'{LIBRENMS}/app/Http/Controllers/SettingsController.php') or ''
if re.search(r"authorize\(['\"]settings\.view['\"]\)", ctrl):
    res('ok', 'page LibreNMS /settings réservée (droit settings.view) : sert à vérifier le rôle administrateur')
else:
    try:
        t = subprocess.run(['php', f'{LIBRENMS}/artisan', 'route:list', '--path=settings', '-v'], capture_output=True, text=True, timeout=60, cwd=LIBRENMS).stdout
        res('ok' if re.search(r'can:admin|Authorize:admin', t) else 'ko', 'route LibreNMS /settings réservée aux administrateurs',
            'contrôle changé par une mise à jour de LibreNMS : voir docs/GUIDE.md, « Après une mise à jour de LibreNMS »')
    except Exception as e:
        res('av', f'routes LibreNMS illisibles ({str(e)[:60]})', 'lancer le contrôle avec sudo -u librenms')
hote = (re.search(r'server_name\s+([^\s;]+)', vh) or [None, 'localhost'])[1]


def code(methode, chemin):
    try:
        return subprocess.run(['curl', '-sk', '-o', '/dev/null', '-w', '%{http_code}', '-X', methode, '-H', f'Host: {hote}', f'https://127.0.0.1{chemin}'],
                              capture_output=True, text=True, timeout=15).stdout or '000'
    except Exception:
        return '?'


for m, chemin, attendu in (('GET', '/supervision/', '302'), ('GET', '/supervision/donnees/index.json', '302'),
                           ('GET', '/supervision/source/docs/guide.html', '302'),
                           ('GET', '/supervision/sauvegardes/info.json', '302'),
                           ('POST', '/supervision/action', '302'), ('POST', '/supervision/admin', '302')):
    c = code(m, chemin)
    res('ok' if c == attendu else 'ko', f'{chemin} sans session : {c} ({attendu} attendu = renvoi vers la connexion)',
        '200 = ouvert à tous ; 404 = bloc absent ; 500 = route de vérification changée (docs/GUIDE.md)')
c = code('GET', '/sw.html')
res('ok' if c in ('301', '302') else 'av', f'ancienne adresse /sw.html : {c} (renvoi vers /supervision/)', 'bash securite/durcir_nginx.sh')
res('av', 'connecté à LibreNMS, /supervision/ s\'affiche ; déconnecté (navigation privée), renvoi vers la connexion', 'à constater dans le navigateur')
try:
    X = json.load(open(f'{DONNEES}/ssl.json', encoding='utf-8'))
    fin = X.get('fin')
    j = (time.mktime(time.strptime(fin[:19], '%Y-%m-%dT%H:%M:%S')) - time.time()) / 86400 if fin else -1
    res('ok' if j >= 30 else 'ko', f'certificat HTTPS : encore {j:.0f} jours, {X.get("protocole", "?")}, noms {", ".join(X.get("noms") or []) or "aucun"}',
        'renouveler le certificat (https/creer_certificat.sh)')
    res('ok' if all(v == 'refusé' for v in (X.get('anciens') or {}).values()) else 'ko', 'TLS 1.0 et 1.1 refusés', 'ssl_protocols TLSv1.2 TLSv1.3 dans nginx')
    res('ok' if X.get('cookie_securise') and str(X.get('app_url', '')).startswith('https') else 'av', 'LibreNMS : APP_URL en https et cookie de session sécurisé',
        'https/activer_https.sh (docs/GUIDE.md, « HTTPS »)')
except Exception:
    res('av', 'contrôle HTTPS pas encore disponible', 'collecte_switchs.py --ssl')
if not os.path.exists(FICHIER_BASE):
    res('ko', 'compte de base à droits limités absent : les outils utilisent le compte complet de LibreNMS', 'bash securite/creer_compte_base.sh')
else:
    u, g, m = proprietes(FICHIER_BASE)
    res('ok' if (u, g, m) == ('root', 'librenms', 0o640) else 'ko', f'{FICHIER_BASE} : {u}:{g} {m:o}', f'chown root:librenms {FICHIER_BASE} && chmod 640 {FICHIER_BASE}')
    if E.get('DB_USERNAME') == 'supervision':
        try:
            sql('SELECT COUNT(*) FROM devices'); lu = True
        except Exception:
            lu = False
        try:
            sql('UPDATE devices SET hostname = hostname WHERE 0'); refuse = False
        except Exception as e:
            refuse = '1142' in str(e) or 'denied' in str(e).lower()
        res('ok' if lu and refuse else 'ko', f'compte « supervision » : lecture {"OK" if lu else "IMPOSSIBLE"}, modification des équipements '
            f'{"refusée" if refuse else "AUTORISÉE"}', 'relancer securite/creer_compte_base.sh')
    else:
        res('ko', f'{FICHIER_BASE} illisible pour ce compte', 'lancer le contrôle avec sudo -u librenms')

print('\n=== 7. LibreNMS ===')
try:
    n = int(sql('SELECT COUNT(*) FROM vendor_ouis')[0][0])
    res('ok' if n > 1000 else 'ko', f'registre IEEE des constructeurs : {n} entrées', 'sudo -u librenms lnms config:set mac_oui.enabled true')
except Exception as e:
    res('ko', f'registre IEEE illisible : {e}')
try:
    n = int(sql("SELECT COUNT(*) FROM custom_maps WHERE name LIKE 'Switchs de bureau%'")[0][0])
    res('ok' if n == 1 else 'av', f'carte « Switchs de bureau - par site » : {n}', 'créée au premier passage de carte_switchs_bureau.py (lundi 7 h 40)')
except Exception as e:
    res('ko', f'cartes illisibles : {e}')
try:
    n = int(sql('SELECT COUNT(DISTINCT device_id) FROM ipv4_mac')[0][0])
    res('ok' if n else 'ko', f'tables ARP relevées sur {n} équipements', 'module arp-table de LibreNMS')
except Exception:
    pass
restes = [f for f in ('facade_temps_reel.py', 'sw.html', 'sw_actualiser.php', 'verifier_installation.py')
          if os.path.exists(f'{LIBRENMS}/scripts/{f}')]
res('ok' if not restes else 'av', 'aucun fichier de l\'ancienne version dans LibreNMS' if not restes else f'anciens fichiers dans {LIBRENMS}/scripts : {", ".join(restes)}',
    'relancer installer.sh (il les range dans /opt/supervision-reseau/ancienne-version/)')
if os.path.exists(f'{LIBRENMS}/scripts/rapport_boucle.py') or os.path.isdir(f'{LIBRENMS}/html/rapports-boucle'):
    res('av', 'rapports de boucle de la version 1 encore en place (ils continuent de tourner)',
        'les reprendre avec Rapports Réseau, logiciel séparé (son installer.sh les migre)')

print('\n' + '=' * 69)
if bilan['ko'] == 0:
    print(f"  CONFORME - {bilan['ok']} contrôles réussis, {bilan['av']} point(s) à constater ou facultatif(s).")
else:
    print(f"  NON CONFORME - {bilan['ko']} point(s) à corriger, {bilan['ok']} réussis, {bilan['av']} à constater.")
print(f"  Contrôle du {time.strftime('%d/%m/%Y %H:%M')} sur {os.uname().nodename}")
print('=' * 69 + '\n')
sys.exit(1 if bilan['ko'] else 0)
