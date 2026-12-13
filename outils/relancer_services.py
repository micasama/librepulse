#!/usr/bin/env python3
# -*- coding: utf-8 -*-
# =====================================================================================================
# relancer_services.py - Supervision Réseau - relance des services arrêtés, demandée depuis la page (bouton « i »)
# micasama - licence GPL-3.0-or-later - réalisé avec assistance IA, à relire avant mise en production
#
# Lancé chaque minute par cron, en root (/etc/cron.d/supervision-reseau) ; ne fait rien s'il n'y a pas de demande.
# La page ne relance rien elle-même : un administrateur LibreNMS clique « Relancer » ; actions.php (compte librenms, sans
# aucun droit particulier) dépose une demande dans etat/relances/ ; ce script, en root, la vérifie puis l'exécute :
#   - seulement les services de la liste ci-dessous (jamais cron, ni rien d'autre) et seulement s'ils existent ;
#   - au plus une relance par service toutes les 10 minutes ;
#   - chaque relance a un identifiant (R-AAAAMMJJ-HHMMSS-xxxx) et est notée dans :
#       /var/log/supervision-reseau-relances.log  (journal du serveur, root:adm 640)
#       le journal système (logger -t supervision-reseau)
#       <LibreNMS>/html/supervision/donnees/relances.json (les 50 dernières, affichées dans la page)
#   puis l'état des services de la page est rafraîchi.
# Clé RELANCE_SERVICES = non dans la configuration : les demandes sont refusées (et notées comme telles).
#
#   relancer_services.py            traite les demandes en attente (cron)
#   relancer_services.py --liste    affiche les dernières relances
# =====================================================================================================
import datetime as dt
import json
import os
import re
import secrets
import subprocess
import sys
import time

sys.dont_write_bytecode = True
from commun import CONF, DONNEES, RACINE, etat  # noqa: E402

DEMANDES = etat('relances')
JOURNAL = '/var/log/supervision-reseau-relances.log'
HISTORIQUE = f'{DONNEES}/relances.json'
UNITES = re.compile(r'^(nginx|php[0-9.]*-fpm|mariadb|mysql|rrdcached|redis-server|redis|syslog-ng|rsyslog|snmpd|librenms)\.service\Z'
                    r'|^librenms-scheduler\.timer\Z')
ID = re.compile(r'^R-\d{8}-\d{6}-[0-9a-f]{4}\Z')
ESPACEMENT = 600                 # secondes minimales entre deux relances d'un même service
ACTIF = (CONF.get('RELANCE_SERVICES') or 'oui').strip().lower() not in ('non', 'no', '0', 'false')


def lire_historique():
    try:
        h = json.load(open(HISTORIQUE, encoding='utf-8'))
        return h if isinstance(h, dict) and isinstance(h.get('relances'), list) else {'relances': []}
    except Exception:
        return {'relances': []}


def ecrire_sans_lien(chemin, contenu, proprietaire=None, mode=0o644):
    """Écrit un fichier dans un dossier où librenms peut écrire, sans jamais suivre un lien symbolique (root)."""
    tmp = os.path.join(os.path.dirname(chemin), f'.{os.path.basename(chemin)}.{secrets.token_hex(4)}')
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, mode)
    with os.fdopen(fd, 'w', encoding='utf-8') as f:
        f.write(contenu)
    if proprietaire:
        os.chown(tmp, *proprietaire)
    os.replace(tmp, chemin)              # remplace le nom (même si c'était un lien), sans écrire à travers


def journal(ligne):
    """Journal du serveur, en root, dans /var/log (dossier de root : pas de lien possible), et journal système."""
    fd = os.open(JOURNAL, os.O_WRONLY | os.O_APPEND | os.O_CREAT | os.O_NOFOLLOW, 0o640)
    with os.fdopen(fd, 'a', encoding='utf-8') as f:
        f.write(ligne + '\n')
    try:
        import grp
        os.chown(JOURNAL, 0, grp.getgrnam('adm').gr_gid)
    except (KeyError, OSError):
        pass
    try:
        subprocess.run(['logger', '-t', 'supervision-reseau', ligne], timeout=10)
    except (OSError, subprocess.TimeoutExpired):
        pass


def systemctl(*args, delai=120):
    try:
        r = subprocess.run(['systemctl', *args], capture_output=True, text=True, timeout=delai)
        return r.returncode, (r.stdout + r.stderr).strip()
    except subprocess.TimeoutExpired:
        return 124, 'délai dépassé'
    except OSError as e:
        return 127, str(e)


def lire_demande(chemin):
    """Demande déposée par actions.php : fichier ordinaire, petit, JSON avec un identifiant et une unité valides."""
    fd = os.open(chemin, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)      # jamais à travers un lien symbolique
    with os.fdopen(fd, 'rb') as f:
        import stat
        if not stat.S_ISREG(os.fstat(f.fileno()).st_mode):
            return None
        brut = f.read(2049)
    if len(brut) > 2048:
        return None
    d = json.loads(brut.decode('utf-8', 'replace'))
    if not isinstance(d, dict) or not ID.match(str(d.get('id', ''))) or not UNITES.match(str(d.get('unite', ''))):
        return None
    ip = str(d.get('ip', ''))
    return dict(id=d['id'], unite=d['unite'], demande=str(d.get('demande', ''))[:25],
                ip=ip if re.fullmatch(r'[0-9A-Fa-f:.]{2,45}', ip) else '?')


def traiter():
    try:
        noms = sorted(n for n in os.listdir(DEMANDES) if n.endswith('.demande'))
    except FileNotFoundError:
        return
    if not noms:
        return
    H = lire_historique()
    import pwd
    try:
        lnms = pwd.getpwnam('librenms')
        prop = (lnms.pw_uid, lnms.pw_gid)
    except KeyError:
        prop = None
    for n in noms[:10]:
        chemin = os.path.join(DEMANDES, n)
        try:
            d = lire_demande(chemin)
        except Exception:
            d = None
        try:
            os.unlink(chemin)
        except OSError:
            pass
        if not d:
            journal(f'{dt.datetime.now():%Y-%m-%d %H:%M:%S} demande illisible ou non autorisée ignorée ({n[:60]})')
            continue
        debut = dt.datetime.now()
        e = dict(id=d['id'], unite=d['unite'], demande=d['demande'], demandeur=d['ip'], debut=debut.isoformat(timespec='seconds'))
        recent = [x for x in H['relances'] if x.get('unite') == d['unite'] and x.get('resultat') == 'reussie'
                  and (debut - dt.datetime.fromisoformat(x.get('debut', '2000-01-01T00:00:00'))).total_seconds() < ESPACEMENT]
        code, sortie = systemctl('list-units', '--all', '--plain', '--no-legend', '--no-pager', d['unite'], delai=20)
        existe = code in (0, 1) and d['unite'] in sortie and 'not-found' not in sortie.split(d['unite'], 1)[-1][:20]
        if not ACTIF:
            e.update(resultat='refusee', message='relance depuis la page désactivée (RELANCE_SERVICES = non)')
        elif not existe:
            e.update(resultat='refusee', message='service absent de ce serveur')
        elif recent:
            e.update(resultat='refusee', message=f"déjà relancé à {recent[0]['debut'][11:16]} : attendre 10 minutes entre deux relances")
        else:
            code, sortie = systemctl('restart', '--', d['unite'])
            time.sleep(3)
            _, apres = systemctl('is-active', '--', d['unite'], delai=20)
            apres = apres.splitlines()[-1] if apres else '?'
            e.update(resultat='reussie' if code == 0 and apres == 'active' else 'echouee', etat_apres=apres,
                     message='service relancé' if code == 0 and apres == 'active' else
                     (sortie.splitlines()[-1][:200] if sortie else f'état après relance : {apres}'))
        e['fin'] = dt.datetime.now().isoformat(timespec='seconds')
        journal(f"{e['fin'].replace('T', ' ')} {e['id']} {e['unite']} demandé par {e['demandeur']}"
                + (f" à {e['demande'][11:19]}" if len(e['demande']) >= 19 else '') + " : "
                f"{ {'reussie': 'RELANCE RÉUSSIE', 'echouee': 'RELANCE ÉCHOUÉE', 'refusee': 'REFUSÉE'}[e['resultat']] } - {e['message']}"
                + (f" (état après : {e['etat_apres']})" if e.get('etat_apres') else ''))
        H['relances'] = [e] + H['relances'][:49]
    H['genere'] = dt.datetime.now().isoformat(timespec='seconds')
    ecrire_sans_lien(HISTORIQUE, json.dumps(H, ensure_ascii=False), prop)
    # état des services de la page rafraîchi tout de suite (avec le compte librenms, comme la collecte)
    try:
        subprocess.run(['runuser', '-u', 'librenms', '--', sys.executable, os.path.join(RACINE, 'outils', 'collecte_switchs.py'), '--services'],
                       capture_output=True, timeout=120, env={**os.environ, 'PYTHONDONTWRITEBYTECODE': '1'})
    except (OSError, subprocess.TimeoutExpired):
        pass


def main():
    if '--liste' in sys.argv:
        for x in lire_historique()['relances'][:20]:
            print(f"{x.get('debut', '')[:16].replace('T', ' ')}  {x.get('id', '')}  {x.get('unite', ''):<24} {x.get('resultat', ''):<8} {x.get('message', '')}")
        return
    if os.geteuid() != 0:
        sys.exit('À lancer en root (tâche planifiée de Supervision Réseau).')
    traiter()


if __name__ == '__main__':
    main()
