"""commun.py - Supervision Réseau - configuration, chemins et accès à la base LibreNMS, communs à tous les outils.

Chaque outil fait « from commun import ... » : ce fichier doit rester dans le même dossier (outils/).
Rien n'est propre à une organisation ici : tout ce qui l'est se trouve dans /etc/supervision-reseau/supervision.conf.
"""
import os
import re
import subprocess

VERSION = '2.10.0'                    # version de Supervision Réseau (même numéro dans web/supervision.html et web/actions.php)
VERSION_DATE = '12/12/2026'

# ---------------------------------------------------------------- emplacements
RACINE = os.environ.get('SUPERVISION_DIR', os.path.dirname(os.path.dirname(os.path.abspath(__file__))))   # /opt/supervision-reseau
FICHIER_CONF = os.environ.get('SUPERVISION_CONF', '/etc/supervision-reseau/supervision.conf')
FICHIER_BASE = os.environ.get('SUPERVISION_BASE', '/etc/supervision-reseau/base.conf')    # compte MariaDB à droits limités


def lire_conf(chemin=None):
    """(valeurs, listes) du fichier de configuration : la dernière valeur de chaque clé, et toutes les valeurs des clés répétées."""
    valeurs, listes = {}, {}
    try:
        for l in open(chemin or FICHIER_CONF, encoding='utf-8'):
            if '=' in l and not l.lstrip().startswith('#'):
                k, v = l.split('=', 1)
                k, v = k.strip(), v.strip()
                valeurs[k] = v
                listes.setdefault(k, []).append(v)
    except OSError:
        pass
    return valeurs, listes


CONF, LISTES = lire_conf()
LIBRENMS = os.environ.get('LIBRENMS_DIR') or CONF.get('LIBRENMS_DIR') or '/opt/librenms'
PUBLIC = os.environ.get('SUPERVISION_PUBLIC', f'{LIBRENMS}/html/supervision')   # tout ce que sert nginx (protégé par la session)
DONNEES = f'{PUBLIC}/donnees'                # un fichier par switch, index.json, appareils.json, ssl.json, parametres.json
SAUVEGARDES = f'{PUBLIC}/sauvegardes'        # sauvegarde quotidienne (7 jours)
ETAT = os.environ.get('SUPERVISION_ETAT', f'{RACINE}/etat')     # mémoires et caches des outils (jamais servis par nginx)
JOURNAUX = os.environ.get('SUPERVISION_JOURNAUX', '/var/log/supervision-reseau')


def etat(nom):
    """Chemin d'un fichier d'état (etat/memoire_arp.json…)."""
    return os.path.join(ETAT, nom)


def organisation():
    return CONF.get('ORGANISATION') or 'Supervision Réseau'


# ---------------------------------------------------------------- base LibreNMS
def _env_librenms():
    e = {}
    try:
        for l in open(f'{LIBRENMS}/.env', encoding='utf-8'):
            if '=' in l and not l.lstrip().startswith('#'):
                k, v = l.strip().split('=', 1)
                e[k] = v.strip().strip('"').strip("'")
    except OSError:
        pass
    return e


def compte_base(chemin=None):
    """Compte MariaDB à droits limités (securite/creer_compte_base.sh) : remplace celui de LibreNMS s'il est complet."""
    c, _ = lire_conf(chemin or FICHIER_BASE)
    c = {k: c[k] for k in ('DB_USERNAME', 'DB_PASSWORD') if c.get(k)}
    return c if len(c) == 2 else {}


E = _env_librenms()          # accès à la base : .env de LibreNMS (serveur, base, compte)…
E.update(compte_base())      # … avec le compte à droits limités s'il existe


def env_db():
    """Environnement du client mysql : le mot de passe passe par MYSQL_PWD (invisible dans la liste des processus)."""
    return {**os.environ, **({'MYSQL_PWD': E['DB_PASSWORD']} if E.get('DB_PASSWORD') else {})}


def commande_mysql(*options):
    cmd = ['mysql', '-N', '-B', '--default-character-set=utf8mb4', '-h', E.get('DB_HOST', 'localhost'), '-u', E.get('DB_USERNAME', 'librenms')]
    if E.get('DB_PORT'):
        cmd += ['-P', E['DB_PORT']]
    if E.get('DB_SOCKET'):
        cmd += ['-S', E['DB_SOCKET']]
    return cmd + list(options) + [E.get('DB_DATABASE', 'librenms')]


def sql(req):
    """Lignes (listes de chaînes, None pour NULL) d'une requête sur la base LibreNMS."""
    r = subprocess.run(commande_mysql('-e', req), capture_output=True, text=True, env=env_db())
    if r.returncode:
        raise RuntimeError(r.stderr.strip())
    return [[None if c == 'NULL' else c.replace('\\n', ' ').replace('\\t', ' ') for c in l.split('\t')] for l in r.stdout.splitlines()]


def url_librenms():
    """Adresse de LibreNMS pour les liens : configuration, sinon APP_URL du .env, sinon base_url de LibreNMS."""
    u = (CONF.get('LIBRENMS_URL') or E.get('APP_URL') or '').rstrip('/')
    if u and not u.startswith('/'):
        return u
    try:
        r = subprocess.run([f'{LIBRENMS}/lnms', 'config:get', 'base_url'], cwd=LIBRENMS, capture_output=True, text=True, timeout=20)
        v = r.stdout.strip().strip('"')
        if v and v != 'null' and not v.startswith('/'):
            return v.rstrip('/')
    except Exception:
        pass
    return 'http://' + (serveur_ip() or 'localhost')


def serveur_ip():
    """IP du serveur : configuration, sinon adresse de la route par défaut."""
    if CONF.get('SERVEUR_IP'):
        return CONF['SERVEUR_IP']
    try:
        r = subprocess.run(['ip', '-4', 'route', 'get', '1.1.1.1'], capture_output=True, text=True, timeout=5)
        m = re.search(r'\bsrc\s+(\d+\.\d+\.\d+\.\d+)', r.stdout)
        return m.group(1) if m else ''
    except Exception:
        return ''


# ---------------------------------------------------------------- entités (regroupement des switchs)
ENTITE_DEFAUT = ('Réseau', re.compile('.'), 'Tous les switchs', 'site')


def entites():
    """[(nom court, motif, nom complet, icône)] dans l'ordre de la configuration ; la dernière prend tous les switchs restants."""
    r = []
    for l in LISTES.get('ENTITE', []):
        p = [x.strip() for x in l.split(';')]
        if len(p) >= 2 and p[0]:
            try:
                r.append((p[0], re.compile(p[1] or '.', re.I), p[2] if len(p) > 2 and p[2] else p[0], p[3] if len(p) > 3 and p[3] else 'site'))
            except re.error:
                continue
    if not r or r[-1][1].pattern != '.':
        r.append(ENTITE_DEFAUT if not r else ('Autres', re.compile('.'), 'Autres sites', 'site'))
    return r


def entite_de(nom):
    return next(e for e in entites() if e[1].search(nom or ''))


def motif_conf(cle, defaut):
    """Expression régulière lue dans la configuration (valeur par défaut si vide ou invalide)."""
    try:
        return re.compile(CONF.get(cle) or defaut, re.I)
    except re.error:
        return re.compile(defaut, re.I)
