#!/usr/bin/env python3
# -*- coding: utf-8 -*-
# =====================================================================================================
# collecte_switchs.py - Supervision Réseau - collecte des données des switchs pour la page web
# micasama - licence GPL-3.0-or-later - réalisé avec assistance IA, à relire avant mise en production
#
# Pour chaque switch, écrit un fichier de données (JSON) que la page /supervision/ dessine :
#   façade au format du constructeur (ports cuivre en 2 rangées impairs/pairs, cages SFP/SFP+/QSFP à droite,
#   un dessin par membre de pile), état et vitesse de chaque port, trafic et taux d'utilisation, erreurs,
#   voisins LLDP/CDP (avec lien vers leur fiche LibreNMS), VLAN, spanning-tree, nombre d'appareils (tables MAC),
#   puissance optique, coupures sur 24 h, switch de bureau suspecté (carte « Switchs de bureau »),
#   appareils branchés sur chaque port d'accès (nom DNS, IP, adresse MAC, constructeur, type supposé),
#   ports libres (inactifs depuis 30 ou 90 jours, ou jamais vus actifs : mémoire etat/activite_ports.json),
#   vue par VLAN (donnees/vlans.json : ports d'accès et liaisons de chaque VLAN, sur tous les switchs),
#   PoE de chaque port (alimente un appareil, prêt, désactivé, défaut).
# Données : celles de LibreNMS (lecture seule). Seule exception : LibreNMS ne relève pas le PoE par port de toutes les marques ;
# la collecte fait donc lire par LibreNMS (lnms snmp:walk, ses propres réglages SNMP) la table PoE standard des switchs
# (POWER-ETHERNET-MIB, RFC 3621), en lecture seule, toutes les POE_MINUTES minutes (clé POE = non pour s'en passer).
#
# Utilisation (compte librenms) :
#   collecte_switchs.py --tous          tous les switchs + accueil + index de recherche (cron, toutes les 5 minutes)
#   collecte_switchs.py --si-demande    collecte immédiate si quelqu'un a cliqué « Mettre à jour » (cron, chaque minute)
#   collecte_switchs.py --sauvegarde    sauvegarde complète du jour, seule (avec --tous : après la collecte)
#   collecte_switchs.py --ssl           refait tout de suite le contrôle HTTPS (sinon une fois par heure)
#   collecte_switchs.py --poe [switch]  refait tout de suite le relevé PoE ; avec un switch : affiche l'état PoE de ses ports
#   collecte_switchs.py --tous --attendre   attend la fin d'une collecte en cours au lieu de s'arrêter (installateur)
#   collecte_switchs.py --services      refait seulement l'état des services (bouton « i » de la page)
#   collecte_switchs.py <switch> [...]  quelques switchs seulement (nom LibreNMS, adresse IP ou numéro)
# Configuration : /etc/supervision-reseau/supervision.conf (entités, mots des ports critiques…)
# =====================================================================================================
import concurrent.futures as cf, datetime as dt, fcntl, json, os, re, socket, subprocess, sys, time
import dns_reseaux as DR
import reconnaissance as RC

from commun import (CONF, DONNEES, LISTES, E, FICHIER_BASE, LIBRENMS, PUBLIC, RACINE, SAUVEGARDES, VERSION, entite_de, entites, env_db, etat,
                    motif_conf, organisation, commande_mysql, sql)

DOSSIER = DONNEES                               # données : un fichier par switch, index.json, appareils.json
PAGE = f'{PUBLIC}/index.html'                   # la page : https://<serveur>/supervision/
SWITCHS_BUREAU = etat('switchs_bureau.json')    # écrit par carte_switchs_bureau.py
CACHE_DNS = etat('cache_dns.json')              # noms DNS des appareils (DNS inverse), gardés 24 h
DNS_CONFIG = etat('dns_reseaux.json')           # page « Réseaux et DNS » : serveurs DNS et réseau -> serveur (actions.php, admin)
DNS_ETAT = etat('dns_etat.json')                # serveurs DNS déclarés : répondent-ils (dernier passage), par quelle adresse
MAC_DEMANDES = etat('rafraichir')               # demandes « Rafraîchir les MAC » déposées par la page (actions.php, admin)
MAC_FORCES = etat('mac_forces.json')            # heure du dernier rafraîchissement forcé réussi, par switch
MAC_SIMULTANES = 4                              # découvertes LibreNMS en parallèle (ne pas surcharger le serveur ni les switchs)
MAC_ARP_SOURCES = 5                             # équipements dont la table ARP est relue (pare-feu, cœurs : les plus fournis)
DNS_DEMANDES = etat('dns_tests')                # demandes de test d'un réseau déposées par la page (actions.php, admin)
DEMANDE = etat('mise_a_jour.demande')           # déposé par le bouton « Mettre à jour » de la page (actions.php)
SUPPRIMEES = etat('sauvegardes_supprimees')     # dates des archives supprimées depuis la page
VERROU = etat('collecte.verrou')                # tenu pendant une collecte : jamais deux collectes en même temps
CACHE_ARP = etat('memoire_arp.json')            # mémoire adresse MAC -> IP (tables ARP), gardée ARP_JOURS jours
ARP_JOURS = 30
BORNES_LIEUX = etat('bornes_lieux.json')        # mémoire IP de borne -> dernier switch et port connus (gardée BORNES_JOURS jours)
BORNES_JOURS = 90
ACTIVITE = etat('activite_ports.json')          # mémoire par port : dernier moment vu actif (ports libres)
LIBRE_JOURS = 30                                # seuil minimal publié dans l'accueil (la page propose 30 ou 90 jours)
POE_FICHIER = etat('poe.json')                  # état PoE des ports, relevé en SNMP : {device_id: {ifIndex: état}}
POE_ACTIF = (CONF.get('POE') or 'oui').strip().lower() not in ('non', 'no', '0', 'false')
try:
    POE_MINUTES = max(5, int(CONF.get('POE_MINUTES') or 15))
except ValueError:
    POE_MINUTES = 15
POE_ETATS = {1: 'desactive', 2: 'pret', 3: 'alimente', 4: 'defaut', 5: 'test', 6: 'defaut'}   # pethPsePortDetectionStatus
MAU_FICHIER = etat('mau.json')                  # ports mixtes : support utilisé {device_id: {ifIndex: 'fibre'|'cuivre'}}
OID_MAU = '1.3.6.1.2.1.26.2.1.1.3'               # MAU-MIB::ifMauType (index : ifIndex.mau) = type du support en service
# Forme physique des ProCurve/Aruba dont le nom ne dit pas tout : (modèle, ports cuivre numérotés, ports mixtes).
# Port mixte (« dual personality ») : une prise RJ45 et une cage SFP sous le même numéro, un seul des deux sert à la fois.
# Les ports au-delà des ports cuivre sont des cages SFP séparées (2610, 2620, 2530, 2930F…).
FORMATS = [   # (modèle, ports cuivre numérotés, ports mixtes, cages SFP séparées si connues)
    (r'2810-24G|J9021A', 24, range(21, 25), 0), (r'2810-48G|J9022A', 48, range(45, 49), 0),
    (r'2824|J4903A', 24, range(21, 25), 0), (r'2848|J4904A', 48, range(45, 49), 0),
    (r'2510G-24|J9279A', 24, range(21, 25), 0), (r'2510G-48|J9280A', 48, range(45, 49), 0),
    (r'2510-24|J9019[AB]', 26, range(25, 27), 0),
    (r'2520G-24|J9298A|J9299A', 24, range(21, 25), 0), (r'2520-24|J9138A', 26, range(25, 27), 0), (r'2520-8|J9137A', 10, range(9, 11), 0),
    (r'2530-8G|J9774A|J9777A', 10, range(9, 11), 0),
    (r'2626|J4900[ABC]|J8164A', 26, range(25, 27), 0), (r'2650|J4899[ABC]|J8165A', 50, range(49, 51), 0),
    (r'2910al-24G|J914[57]A', 24, range(21, 25), None), (r'2910al-48G|J914[68]A', 48, range(45, 49), None),
    (r'2920-24G|J972[68]A', 24, range(21, 25), None), (r'2920-48G|J972[79]A', 48, range(45, 49), None),
    (r'3500yl-24G|J8692A', 24, range(21, 25), None), (r'3500yl-48G|J8693A', 48, range(45, 49), None),
    (r'2900-24G|J9049A', 24, range(21, 25), None), (r'2900-48G|J9050A', 48, range(45, 49), None),
    (r'2610-24|J908[567]A', 26, (), 2), (r'2610-48|J908[89]A', 50, (), 2),
    (r'2620-24|J962[345]A', 26, (), 2), (r'2620-48|J962[67]A', 50, (), 2),
    (r'2530-24G|J9773A|J9776A|J9856A', 24, (), 4), (r'2530-48G|J9772A|J9775A|J9853A|J9855A', 48, (), 4),
    (r'2530-8|J9780A|J9783A', 10, range(9, 11), 0), (r'2530-24|J9779A|J9782A', 26, (), 2), (r'2530-48|J9778A|J9781A', 50, (), 2),
    (r'2930F-24G|JL253A|JL255A|JL259A|JL261A', 24, (), 4), (r'2930F-48G|JL254A|JL256A|JL260A|JL262A', 48, (), 4),
    (r'1920-8G|JG92[01]A|JG922A', 8, (), 2), (r'1920-16G|JG923A', 16, (), 4), (r'1920-24G|JG924A|JG925A', 24, (), 4),
    (r'1920-48G|JG927A|JG928A', 48, (), 4),
]
FORMATS = [(re.compile(r'(?<![\w-])(' + m + r')(?![\w])', re.I), cu, set(mx), cg) for m, cu, mx, cg in FORMATS]
MAU_CUIVRE = {5, 10, 11, 14, 15, 16, 19, 20, 29, 30}               # IANA-MAU-MIB : 10BaseT, 100BaseTX, 1000BaseT…
MAU_FIBRE = {6, 7, 8, 12, 13, 17, 18, 21, 22, 23, 24, 25, 26, 27, 28}   # 100BaseFX, 1000BaseX/SX/LX/CX (cage SFP)
OID_POE = '1.3.6.1.2.1.105.1.1.1.6'             # POWER-ETHERNET-MIB::pethPsePortDetectionStatus (index : groupe.port = ifIndex)
MAX_APPAREILS = 30                             # au-delà, le port est une liaison : appareils non détaillés
# Ports « critiques » : seule une coupure sur l'un d'eux ouvre une alerte dans le mode TV de la page
# (une coupure sur un port de PC reste comptée et listée, sans alerte). Critique si l'un de ces cas :
#   - voisin réseau LLDP/CDP connu (switch, routeur, serveur supervisé par LibreNMS) ;
#   - cage optique (SFP, SFP+, QSFP) ou lien à 10 Gbit/s ou plus ;
#   - description contenant l'un des mots ci-dessous (à adapter).
MOTS_CRITIQUES_DEFAUT = (r'interco|liaison|uplink|trunk|c(?:oe|œ)ur|backbone|fibre|serveur|srv|esx|vmware|baie|stockage|san\b|nas\b|'
                            r'firewall|pare-feu|routeur|box|onduleur|borne|wifi|wi-fi|camera|caméra|video|vidéo')
MOTS_CRITIQUES = motif_conf('MOTS_CRITIQUES', MOTS_CRITIQUES_DEFAUT)
NON_RESEAU = re.compile('^(' + (CONF.get('VOISINS_NON_RESEAU') or 'mitel|axis|snc-|sep|linux') + ')', re.I)   # voisins LLDP qui ne sont pas des équipements réseau
RE_MAC = re.compile(r'^([0-9a-f]{2}[:-]){5}[0-9a-f]{2}$', re.I)


def voisin_reseau(v):
    """Voisin LLDP/CDP qui est un équipement réseau (switch, routeur, serveur suivi par LibreNMS). Un appareil final
    (téléphone, borne, caméra) annonce en général son adresse MAC comme port, ou porte un nom de VOISINS_NON_RESEAU."""
    return bool(v.get('id')) or not (NON_RESEAU.match(v.get('nom') or '') or RE_MAC.match(v.get('port') or ''))


def ligne_lente(p):
    a = (p.get('liste_appareils') or [{}])[0]
    return [p['court'], p['id'], p['description'], branche(p), p['duplex'], p['genre'], a.get('type', ''), a.get('constructeur', '')]


def branche(p):
    """Ce qui est branché sur le port, en quelques mots : voisin réseau, sinon premier appareil connu."""
    for v in p.get('voisins') or []:
        if v.get('nom'):
            return v['nom'] + (f" ({v['port']})" if v.get('port') else '')
    L = p.get('liste_appareils') or []
    if L:
        a = L[0]
        t = a.get('nom') or a.get('ip') or a.get('mac') or ''
        return t + (f' +{len(L) - 1}' if len(L) > 1 else '')
    return f"{p['appareils']} appareils" if (p.get('appareils') or 0) > 1 else ''


# ---------------------------------------------------------------- santé des composants (tables de LibreNMS, lecture seule)
SANTE_CLASSES = ('temperature', 'fanspeed', 'state', 'power', 'voltage', 'current', 'humidity')
CPU_SEUILS, MEM_SEUILS = (85, 98), (90, 98)       # attention, saturé
TEMP_LIMITE_MIN = 55                               # en dessous, une limite haute de LibreNMS est jugée non plausible
TEMP_DEFAUT = (65, 75)                             # sans limite plausible : attention, trop chaud (°C)
# alimentation « deactive », absente, éteinte : pas une panne, le switch tourne sur l'autre (prise débranchée ?) -> simple rappel
ALIM_INACTIVE = re.compile(r'deactiv|inactiv|absent|not.?present|notpresent|off\b|standby|unplug|not.?powered|no.?power|empty', re.I)
# capteurs des modules optiques (Te1/0/28 Bias Current, GE1/0/25 Module…) : déjà sur la fiche du port, pas des composants du switch
CAPTEUR_PORT = re.compile(r'^[A-Za-z-]*\d+/\d+(/\d+)?\b|\b(bias|rx power|tx power|transceiver|sfp)\b', re.I)


def categorie_composant(classe, descr):
    d = (descr or '').lower()
    if re.search(r'power ?supply|psu|alim|\bpower\b|\bpwr\b', d) and classe in ('state', 'power', 'voltage', 'current'):
        return 'Alimentation'
    if re.search(r'\bfan|ventil', d) or classe == 'fanspeed':
        return 'Ventilateur'
    if classe == 'temperature' or re.search(r'temp', d):
        return 'Température'
    return {'power': 'Puissance', 'voltage': 'Tension', 'current': 'Courant', 'humidity': 'Humidité'}.get(classe, 'Autre état')


def sante(dev):
    """État des composants d'un switch : processeur, mémoire, capteurs LibreNMS (températures, ventilateurs, alimentations,
    états). Chaque composant : ok, av (attention) ou ko (en panne ou hors limite). Une panne d'alimentation, de ventilateur ou
    une température au-delà de la limite est une alerte critique."""
    S = dict(cpu=None, mem=None, temp=None, temp_limite=None, composants=[])
    try:
        if {'processor_usage', 'device_id'} <= cols('processors'):
            v = [f_(r[0]) for r in sql(f"SELECT processor_usage FROM processors WHERE device_id={int(dev)}")]
            if v:
                S['cpu'] = round(max(v))
        if {'mempool_perc', 'device_id'} <= cols('mempools'):
            dele = " AND mempool_deleted=0" if 'mempool_deleted' in cols('mempools') else ''
            cl = " AND (mempool_class='system' OR mempool_class IS NULL)" if 'mempool_class' in cols('mempools') else ''
            v = [f_(r[0]) for r in sql(f"SELECT mempool_perc FROM mempools WHERE device_id={int(dev)}{dele}{cl}")]
            if v:
                S['mem'] = round(max(v))
    except Exception as err:
        print(f'processeur ou mémoire illisible ({dev}) : {err}')
    for nom, val, (a, k) in (('Processeur', S['cpu'], CPU_SEUILS), ('Mémoire', S['mem'], MEM_SEUILS)):
        if val is not None:
            S['composants'].append(dict(cat=nom, nom=nom, etat='ko' if val >= k else 'av' if val >= a else 'ok', valeur=f'{val} %', critique=False))
    if not {'sensor_class', 'sensor_descr', 'sensor_current', 'device_id'} <= cols('sensors'):
        return S
    ch = [c for c in ('sensor_limit', 'sensor_limit_warn', 'sensor_limit_low', 'sensor_limit_low_warn') if c in cols('sensors')]
    etats = {'state_index_id', 'state_value', 'state_descr', 'state_generic_value'} <= cols('state_translations') and \
        {'sensor_id', 'state_index_id'} <= cols('sensors_to_state_indexes') and 'sensor_id' in cols('sensors')
    jointure = ("LEFT JOIN sensors_to_state_indexes si ON si.sensor_id=s.sensor_id LEFT JOIN state_translations t "
                "ON t.state_index_id=si.state_index_id AND t.state_value=s.sensor_current") if etats else ''
    filtre = (" AND s.sensor_deleted=0" if 'sensor_deleted' in cols('sensors') else '') + \
             (" AND s.sensor_alert=1" if 'sensor_alert' in cols('sensors') else '')     # capteur dont l'alerte est coupée dans LibreNMS : ignoré
    req = (f"SELECT s.sensor_class, s.sensor_descr, s.sensor_current, {', '.join('s.' + c for c in ch) or 'NULL'}"
           f"{', t.state_descr, t.state_generic_value' if etats else ''} FROM sensors s {jointure} WHERE s.device_id={int(dev)}{filtre} "
           f"AND s.sensor_class IN ({','.join(q(c) for c in SANTE_CLASSES)})")
    try:
        lignes_ = sql(req)
    except Exception as err:
        print(f'capteurs illisibles ({dev}) : {err}')
        return S
    tmax, vus = None, set()
    for l in lignes_:
        classe, descr, cur = l[0], (l[1] or '').strip()[:60], l[2]
        if (classe, descr, cur) in vus or CAPTEUR_PORT.search(descr):   # traduction en double, capteur de module optique
            continue
        vus.add((classe, descr, cur))
        lim = dict(zip(ch, l[3:3 + len(ch)])) if ch else {}
        sd, gen = (l[3 + max(len(ch), 1)], l[4 + max(len(ch), 1)]) if etats else (None, None)
        cat, v = categorie_composant(classe, descr), f_(cur)
        lv = lambda k: f_(lim[k]) if lim.get(k) not in (None, '') else None      # noqa: E731
        haut, haut_av, bas, bas_av = lv('sensor_limit'), lv('sensor_limit_warn'), lv('sensor_limit_low'), lv('sensor_limit_low_warn')
        etat, valeur = 'ok', ''
        if classe == 'state':
            g = int(f_(gen)) if gen not in (None, '') else 3
            if g == 3:
                continue                            # état inconnu (module absent) : ni bon ni mauvais
            etat, valeur = {0: 'ok', 1: 'av', 2: 'ko'}.get(g, 'ok'), sd or str(cur)
            if cat == 'Alimentation' and etat != 'ok' and ALIM_INACTIVE.search(sd or ''):
                etat = 'info'                       # rappel : une seule alimentation en service
            elif etat == 'ko' and cat not in ('Alimentation', 'Ventilateur'):
                etat = 'av'                         # autre état (pile, carte…) : à regarder, pas une panne matérielle
        else:
            unite = {'temperature': ' °C', 'fanspeed': ' tr/min', 'power': ' W', 'voltage': ' V', 'current': ' A', 'humidity': ' %'}[classe]
            valeur = (f'{v:.0f}' if abs(v) >= 10 else f'{v:.1f}') + unite
            if classe == 'temperature':
                # Limites de LibreNMS souvent calculées à la découverte (valeur du moment ± quelques degrés) : fausses alertes.
                # Seules comptent une limite haute plausible (au moins TEMP_LIMITE_MIN) ; le froid n'est jamais une panne.
                # Sans limite plausible : attention à TEMP_DEFAUT[0], trop chaud à TEMP_DEFAUT[1].
                lim_ko = haut if haut is not None and haut >= TEMP_LIMITE_MIN else TEMP_DEFAUT[1]
                lim_av = haut_av if haut_av is not None and TEMP_LIMITE_MIN - 10 <= haut_av < lim_ko else max(lim_ko - 10, TEMP_DEFAUT[0])
                etat = 'ko' if v >= lim_ko else 'av' if v >= lim_av else 'ok'
                if tmax is None or v > tmax[0]:
                    tmax = (v, lim_ko)
            elif classe == 'fanspeed':
                if v <= 0:
                    etat = 'ko' if bas is not None and bas > 0 else 'av'   # arrêté (alors qu'un minimum est attendu : panne)
            # tension, courant, puissance, humidité : affichés seulement (limites automatiques peu fiables)
        S['composants'].append(dict(cat=cat, nom=descr or cat, etat=etat, valeur=valeur,
                                    critique=cat in ('Alimentation', 'Ventilateur', 'Température')))
    if tmax:
        S['temp'], S['temp_limite'] = round(tmax[0], 1), tmax[1]
    ordre = {'ko': 0, 'av': 1, 'info': 2, 'ok': 3}
    S['composants'].sort(key=lambda c: (ordre[c['etat']], c['cat'], c['nom']))
    S['composants'] = S['composants'][:80]
    return S


def resume_sante(S):
    """Pour l'accueil : [état global, composants en panne, en attention, processeur %, mémoire %, température max, rappels]
    et la liste des composants qui ne sont pas « ok » [catégorie, nom, état, valeur, critique]."""
    C = S.get('composants') or []
    ko, av, info = sum(c['etat'] == 'ko' for c in C), sum(c['etat'] == 'av' for c in C), sum(c['etat'] == 'info' for c in C)
    return ([('ko' if ko else 'av' if av else 'ok') if C else '', ko, av, S.get('cpu'), S.get('mem'), S.get('temp'), info],
            [[c['cat'], c['nom'], c['etat'], c['valeur'], c['critique']] for c in C if c['etat'] != 'ok'][:12])


# ports lents : 10 Mb/s toujours repérés ; 100 Mb/s seulement sur un port capable du Gigabit (sinon c'est sa vitesse normale).
# Repère discret, jamais une alerte : câble abîmé (2 paires sur 4), négociation ratée, ou appareil ancien (alors « c'est normal »).
MODELES_100M = re.compile(r'\b(2512|2524|2626|2650)\b|(?<![\d.])(2510|2520|2530|2610|2615|2620|2915)-\d+(?![\dG])', re.I)


def gigabit_possible(p, modele):
    n = (p.get('nom') or '').lower()
    if re.match(r'(gigabit|ten-gigabit|twenty|forty|hundred|xge|ge\d|te\d|gi\d|tw|fo|hu|mgig|multigig|1/1/|x\d)', n):
        return True
    if re.match(r'(fastethernet|fa\d|ethernet\d|eth\d)', n):
        return False                                   # Comware « Ethernet1/0/1 », Cisco « Fa0/1 » : 10/100
    return not MODELES_100M.search(modele or '')       # ProCurve (ports numérotés) : selon le modèle


def lent(p, modele):
    if p.get('etat') != 'up' or p.get('genre') == 'gestion':
        return 0
    mb = round((p.get('vitesse') or 0) / 1e6)          # vitesse en bit/s
    return 10 if mb == 10 else 100 if mb == 100 and gigabit_possible(p, modele) else 0


def critique(p):
    """Raison pour laquelle une coupure sur ce port mérite une alerte ('' = port d'accès ordinaire)."""
    if any(voisin_reseau(v) for v in p['voisins']):
        return 'liaison vers ' + next((v['nom'] for v in p['voisins'] if voisin_reseau(v)), '')
    if p['genre'] != 'rj45':
        return 'port optique'
    if (p['vitesse'] or 0) >= 1e10:
        return 'lien 10G'
    if MOTS_CRITIQUES.search(p['description'] or ''):
        return 'port signalé : ' + p['description']
    return ''




_cols = {}


def filtre_switchs(joignables=False):
    """Condition SQL des switchs suivis : type « network », actifs, non ignorés, et jamais un équipement en ping seul
    (sans SNMP il n'a ni port ni MAC : il apparaîtrait comme un switch vide)."""
    c = cols('devices')
    return ("type='network' AND disabled=0" + (' AND status=1' if joignables else '')
            + (' AND `ignore`=0' if 'ignore' in c else '') + (" AND COALESCE(os,'')<>'ping'" if 'os' in c else ''))


# message du journal LibreNMS pour une vraie coupure de port (état de départ « up »)
COUPURE = 'ifOperStatus: up -> down'

def cols(t):
    if t not in _cols:
        try:
            _cols[t] = {r[0] for r in sql(f'SHOW COLUMNS FROM `{t}`')}
        except Exception:
            _cols[t] = set()
    return _cols[t]


def q(v):
    return "'" + str(v).replace('\\', '\\\\').replace("'", "''") + "'"


def f_(x):
    try:
        return float(x)
    except (TypeError, ValueError):
        return 0.0


def lignes(table, champs, where):
    ch = [c for c in champs if c in cols(table)]
    if not ch:
        return []
    return [dict(zip(ch, r)) for r in sql(f"SELECT {','.join('`' + c + '`' for c in ch)} FROM `{table}` WHERE {where}")]


def genre(nom):
    """Type de port d'après son nom, toutes marques (HPE Comware, Aruba, Cisco, Juniper, MikroTik, Dell…)."""
    t = nom.lower()
    for k, g in (('hundredgig', 'qsfp28'), ('hu', 'qsfp28'), ('fortygig', 'qsfp'), ('fo', 'qsfp'), ('twentyfivegig', 'sfp28'),
                 ('twe', 'sfp28'), ('ten-gig', 'sfp+'), ('tengig', 'sfp+'), ('te', 'sfp+'), ('xe-', 'sfp+'), ('et-', 'qsfp'),
                 ('sfp-sfpplus', 'sfp+'), ('sfp28', 'sfp28'), ('qsfp', 'qsfp'), ('sfpplus', 'sfp+'), ('sfp', 'sfp'),
                 ('m-gig', 'gestion'), ('mgmt', 'gestion'), ('oobm', 'gestion'), ('management', 'gestion'), ('me0', 'gestion'), ('em0', 'gestion'),
                 ('fxp', 'gestion'), ('vme', 'gestion')):
        if t.startswith(k) and not (k in ('te', 'hu', 'fo', 'twe') and not re.match(r'^[a-z]+\d', t)):
            return g
    return 'rj45'


# Découpage des noms de ports, du plus précis au plus général : (membre, carte, numéro)
RE_PORT3 = re.compile(r'^(.*?)(\d+)/(\d+)/(\d+)$')          # GigabitEthernet1/0/24, 1/1/24 (Aruba CX), ge-0/0/1 (Juniper)
RE_PORT2 = re.compile(r'^(.*?)(\d+)/(\d+)$')                 # FastEthernet0/1 (Cisco), 1/24 (pile ProCurve), 0/1 (Ubiquiti)
RE_PORT1 = re.compile(r'^([A-Za-z][A-Za-z +_-]*?)[ -]?(\d+)$')   # ether1, sfp-sfpplus1, Port 1, Ethernet24
IGNORES = re.compile(r'^(vlan|null|inloop|loop|register|bridge|route-agg|trk|default_vlan|lo\d|lo$|cpu|stack|lag|port-channel|po\d'
                     r'|bond|tunnel|irb|vtep|vxlan|nve|mgmt|appgig|bluetooth|jsrv|pfe|pfh|bme|cbp|dsc|esi|gre|ipip|lsi|mtun|pim|pp0'
                     r'|tap|wlan)', re.I)


# Interfaces qui ne sont pas des ports de façade, d'après leur type SNMP (ifType) : interfaces de VLAN, agrégats, boucles,
# tunnels… Indispensable sur ProCurve/Aruba, où une interface de VLAN porte le nom du VLAN : un VLAN nommé « 402 » ou
# « SERVEURS 2 » serait sinon pris pour le port 402 ou le port 2.
TYPES_VIRTUELS = {'l3ipvlan', 'l2vlan', 'propvirtual', 'ieee8023adlag', 'softwareloopback', 'tunnel', 'mplstunnel', 'ppp',
                  'pppmultilinkbundle', 'bridge', 'ieee8021qbridge', 'other-virtual', 'ifpvc', 'aal5', 'atmsubinterface',
                  'propmultiplexor', 'l3ipxvlan', 'virtualipaddress', 'mpls', 'gre', 'ipoverclaw', 'pip', 'ilan', 'ifvfitype'}
NUMERIQUES = {'53': 'propvirtual', '24': 'softwareloopback', '131': 'tunnel', '135': 'l2vlan', '136': 'l3ipvlan', '161': 'ieee8023adlag'}


def est_virtuel(if_type):
    t = str(if_type or '').strip().lower()
    return NUMERIQUES.get(t, t) in TYPES_VIRTUELS


def decouper(n, fast):
    """(membre, carte, numéro, genre) d'un nom de port, ou None si ce n'est pas un port physique de la façade."""
    t = n.lower()
    if '.' in n or ':' in n or IGNORES.match(t):
        return None
    m = RE_PORT3.match(n)
    if m:
        membre, slot, num = m.group(2), m.group(3), int(m.group(4))
        if m.group(1).lower().startswith(('ge-', 'xe-', 'et-', 'mge-')):   # Juniper : FPC/PIC/port, numéros à partir de 0
            membre, num = str(int(m.group(2)) + 1), num + 1
    elif RE_PORT2.match(n):
        m = RE_PORT2.match(n)
        membre, slot, num = ('1', m.group(2), int(m.group(3))) if m.group(1) else (str(max(1, int(m.group(2)))), '0', int(m.group(3)))
    elif re.fullmatch(r'\d+', n):                              # ProCurve : 1 à 24
        membre, slot, num = '1', '0', int(n)
    elif re.fullmatch(r'[A-Z]\d+', n):                         # ProCurve modulaire : A1, B12…
        membre, slot, num = n[0], '0', int(n[1:])
    elif RE_PORT1.match(n):
        membre, slot, num = '1', '0', int(RE_PORT1.match(n).group(2))
    else:
        return None
    g = genre(n)
    # Cisco à ports FastEthernet : les GigabitEthernet sont les ports montants (cages ou combo)
    if fast and t.startswith(('gigabitethernet', 'gi')) and g == 'rj45':
        g = 'sfp'
    return membre, slot, num, g


# Marque et présentation de la façade d'après ce que LibreNMS remonte (os, modèle, description SNMP).
# famille = style de dessin dans la page (couleurs, libellé) ; modifiable modèle par modèle dans Paramètres > Façades.
MARQUES = (
    (r'arubaos-cx|aoscx', None, 'Aruba', 'aruba'),
    (r'comware', r'aruba', 'Aruba', 'aruba'),
    (r'comware', None, 'HPE', 'hpe'),
    (r'procurve|arubaos', r'aruba', 'Aruba', 'aruba'),
    (r'procurve|arubaos', None, 'HPE ProCurve', 'procurve'),
    (r'^ios|iosxe|iosxr|nxos|cisco|catos|ciscosb|ciscowlc', None, 'Cisco', 'cisco'),
    (r'junos', None, 'Juniper', 'juniper'),
    (r'routeros|swos', None, 'MikroTik', 'mikrotik'),
    (r'edgeswitch|unifi|edgeos|airos', None, 'Ubiquiti', 'ubiquiti'),
    (r'dnos|dell|powerconnect|ftos|os10', None, 'Dell', 'dell'),
    (r'fortiswitch|fortigate|fortios', None, 'Fortinet', 'fortinet'),
    (r'extremeware|xos|exos|enterasys|boss|voss', None, 'Extreme', 'extreme'),
    (r'zynos|zyxel', None, 'Zyxel', 'zyxel'),
    (r'netgear', None, 'Netgear', 'netgear'),
    (r'tplink|jetstream|omada', None, 'TP-Link', 'tplink'),
    (r'allied|awplus|alliedware', None, 'Allied Telesis', 'allied'),
    (r'huawei|vrp', None, 'Huawei', 'huawei'),
)


def marque(d):
    """(marque, famille) du switch d'après LibreNMS : os d'abord, puis modèle et description SNMP."""
    os_ = (d.get('os') or '').lower()
    texte = ' '.join(str(d.get(k) or '') for k in ('hardware', 'sysDescr')).lower()
    for rx_os, rx_txt, nom, fam in MARQUES:
        if re.search(rx_os, os_) and (rx_txt is None or re.search(rx_txt, texte)):
            return nom, fam
    for rx_os, rx_txt, nom, fam in MARQUES:                     # os inconnu : on cherche la marque dans le texte
        if re.search(nom.split()[0].lower(), texte):
            return nom, fam
    return ((d.get('sysDescr') or d.get('os') or 'Switch').split()[0][:14] or 'Switch'), 'generique'



_OUI = None
_DNS = None
_ATTR = None


def attribution():
    """Serveur DNS attribué à chaque réseau (page « Réseaux et DNS ») ; '' = DNS du système."""
    global _ATTR
    if _ATTR is None:
        _ATTR = DR.Attribution(DR.charger_config(DNS_CONFIG))
    return _ATTR
_A_RESOUDRE = set()


def constructeur(mac):
    global _OUI
    if _OUI is None:
        try:
            _OUI = {o.lower(): v for o, v in sql('SELECT oui, vendor FROM vendor_ouis')}
        except Exception:
            _OUI = {}
    m = mac.lower().replace(':', '')
    if len(m) >= 2 and m[1] in '26ae':
        return 'aléatoire'
    for n in (9, 7, 6):
        if m[:n] in _OUI:
            return _OUI[m[:n]]
    return ''


_CTX = None
MANUELS = f'{DONNEES}/appareils_manuels.json'   # corrections à la main (page, administrateurs) : {appareils: {mac: {t, n}}, motifs: {forme: type}}


def manuels():
    try:
        d = json.load(open(MANUELS, encoding='utf-8'))
        return d if isinstance(d, dict) else {}
    except Exception:
        return {}


def contexte():
    """Ce que la reconnaissance des appareils sait du parc (une fois par passage) : types des équipements suivis par
    LibreNMS, adresses MAC des bornes suivies en ping, motifs de nommage (configuration MOTIF_NOM et page), corrections à
    la main, constructeurs ajoutés (CONSTRUCTEUR_TYPE)."""
    global _CTX
    if _CTX is None:
        M = manuels()
        librenms, bornes = {}, set()
        c = cols('devices')
        if {'type', 'hostname'} <= c:
            os_ = 'os' if 'os' in c else "''"
            # contrôleur Wi-Fi : équipement auquel LibreNMS rattache des bornes (table access_points), quelle que soit la marque
            ctrl = {r[0] for r in sql("SELECT DISTINCT device_id FROM access_points")} if 'device_id' in cols('access_points') else set()
            for h, t, o, d in sql(f"SELECT hostname, type, {os_}, device_id FROM devices WHERE disabled=0 AND type IS NOT NULL AND type<>''"):
                librenms[h] = 'contrôleur Wi-Fi' if t == 'wireless' and d in ctrl else RC.TYPES_LIBRENMS.get(t, 'équipement')
                if t == 'wireless' and o == 'ping':
                    bornes.add(h)
        ip_mac = {e[0]: m for m, e in arp().items()}
        motifs = RC.motifs_conf(LISTES.get('MOTIF_NOM'))
        motifs.update({f: t for f, t in (M.get('motifs') or {}).items() if t in RC.NOMS_TYPES})
        _CTX = dict(librenms=librenms, bornes_mac={RC.mac_brute(ip_mac[i]) for i in bornes if i in ip_mac}, motifs=motifs,
                    manuels={RC.mac_brute(k): v for k, v in (M.get('appareils') or {}).items() if isinstance(v, dict)},
                    extra=RC.constructeurs_conf(LISTES.get('CONSTRUCTEUR_TYPE')))
    return _CTX


_ARP = None


def arp():
    """Adresse MAC -> IP. Les tables ARP de LibreNMS (ipv4_mac) ne gardent que les entrées présentes au dernier
    relevé : un PC en veille à ce moment-là n'y est plus. On les cumule donc dans CACHE_ARP sur ARP_JOURS jours."""
    global _ARP
    if _ARP is None:
        try:
            _ARP = json.load(open(CACHE_ARP, encoding='utf-8'))
        except Exception:
            _ARP = {}
        if not isinstance(_ARP, dict):        # fichier abîmé : on repart de zéro plutôt que de bloquer la collecte
            _ARP = {}
        _ARP = {m: e for m, e in _ARP.items()
                if isinstance(e, list) and len(e) == 2 and isinstance(e[1], (int, float))}
        if {'mac_address', 'ipv4_address'} <= cols('ipv4_mac'):
            maintenant = time.time()
            for mac, ip in sql("SELECT mac_address, ipv4_address FROM ipv4_mac WHERE ipv4_address NOT LIKE '0.%' "
                               "AND mac_address NOT IN ('', '000000000000', 'ffffffffffff')"):
                _ARP[mac.lower()] = [ip, maintenant]
        limite = time.time() - ARP_JOURS * 86400
        _ARP = {m: e for m, e in _ARP.items() if e[1] > limite}
    return _ARP


_ACT = None


def activite():
    """Mémoire de l'activité des ports : {port_id: [vu_actif, suivi_depuis, mis_a_jour]} (horodatages Unix ; vu_actif = 0 :
    jamais vu actif). LibreNMS ne donne que le dernier changement d'état depuis le démarrage du switch : un redémarrage
    l'efface. Cette mémoire garde donc, d'un passage à l'autre, le dernier moment où chaque port a été vu actif."""
    global _ACT
    if _ACT is None:
        try:
            _ACT = json.load(open(ACTIVITE, encoding='utf-8'))
        except Exception:
            _ACT = {}
        if not isinstance(_ACT, dict):
            _ACT = {}
        _ACT = {k: e for k, e in _ACT.items() if isinstance(e, list) and len(e) == 3 and all(isinstance(x, (int, float)) for x in e)}
    return _ACT


def sauver_activite():
    if _ACT is not None:
        limite = time.time() - 60 * 86400             # ports disparus de LibreNMS depuis 60 jours : oubliés
        try:
            json.dump({k: e for k, e in _ACT.items() if e[2] > limite}, open(ACTIVITE + '.tmp', 'w', encoding='utf-8'), separators=(',', ':'))
            os.replace(ACTIVITE + '.tmp', ACTIVITE)
        except OSError:
            pass


def inactivite(pid, actif, depuis, uptime, derniere_coupure, maintenant):
    """(secondes d'inactivité, jamais vu actif) d'un port. Pour un port inactif, le dernier moment vu actif est le plus
    récent de : la mémoire, son dernier changement d'état (LibreNMS), sa dernière coupure notée dans le journal des
    événements de LibreNMS. Jamais vu actif : inactif depuis au moins le début du suivi (démarrage du switch au premier passage)."""
    A = activite()
    e = A.get(str(pid))
    vu, suivi = (e[0], e[1]) if e else (0, maintenant - uptime if uptime else maintenant)
    if actif:
        vu = maintenant
    else:
        if depuis is not None:
            vu = max(vu, maintenant - depuis)
        if derniere_coupure:
            vu = max(vu, derniere_coupure)
    A[str(pid)] = [round(vu), round(suivi), round(maintenant)]
    if actif:
        return 0, False
    return round(maintenant - (vu or suivi)), not vu


def poe_charger():
    try:
        d = json.load(open(POE_FICHIER, encoding='utf-8'))
        return d if isinstance(d, dict) and isinstance(d.get('switchs'), dict) else {'genere': 0, 'switchs': {}}
    except Exception:
        return {'genere': 0, 'switchs': {}}


def poe_lire(sortie):
    """{ifIndex: état PoE} d'après la sortie de « lnms snmp:walk -i -o values » (tableau OID | valeur)."""
    etats = {}
    for l in sortie.splitlines():
        m = re.match(r'^\|\s*\.?1\.3\.6\.1\.2\.1\.105\.1\.1\.1\.6\.(\d+)\.(\d+)\s*\|\s*[^|]*?(\d+)\)?\s*\|', l.strip())
        if m:
            etats[m.group(2)] = POE_ETATS.get(int(m.group(3)), 'defaut')
    return etats


def mau_support(v):
    """'fibre', 'cuivre' ou '' d'après la valeur de ifMauType (OID numérique ou nom du MIB)."""
    v = (v or '').strip()
    m = re.search(r'26\.4\.(\d+)\s*$', v)
    if m:
        n = int(m.group(1))
        return 'cuivre' if n in MAU_CUIVRE else 'fibre' if n in MAU_FIBRE else ''
    if re.search(r'Base(T|TX|T4|T2)(HD|FD)?\b', v, re.I):
        return 'cuivre'
    if re.search(r'Base(X|SX|LX|CX|FX|BX|LH|ZX|FL|FB|FP)(HD|FD)?\b', v, re.I):
        return 'fibre'
    return ''


def mau_lire(sortie):
    """{ifIndex: 'fibre'|'cuivre'} d'après la sortie de « lnms snmp:walk -i -o values » sur ifMauType."""
    res = {}
    for l in sortie.splitlines():
        m = re.match(r'^\|\s*\.?1\.3\.6\.1\.2\.1\.26\.2\.1\.1\.3\.(\d+)\.\d+\s*\|\s*([^|]*?)\s*\|', l.strip())
        if m and mau_support(m.group(2)):
            res[m.group(1)] = mau_support(m.group(2))
    return res


def mau_charger():
    try:
        d = json.load(open(MAU_FICHIER, encoding='utf-8'))
        return d if isinstance(d, dict) and isinstance(d.get('switchs'), dict) else {'genere': 0, 'switchs': {}}
    except Exception:
        return {'genere': 0, 'switchs': {}}


def mau_releve(force=False):
    """Support en service (cuivre ou fibre) des ports mixtes, sur les seuls modèles qui en ont, au rythme du relevé PoE.
    Un port éteint ne dit rien : on garde alors le dernier support vu."""
    if not POE_ACTIF or 'hardware' not in cols('devices'):
        return
    M = mau_charger()
    if not force and time.time() - M.get('genere', 0) < POE_MINUTES * 60 - 30:
        return
    lnms = os.path.join(LIBRENMS, 'lnms')
    if not os.access(lnms, os.X_OK):
        return
    devs = [r[0] for r in sql("SELECT device_id, hardware FROM devices WHERE " + filtre_switchs(True)) if ports_mixtes(r[1], 0)]

    def un(dev):
        try:
            r = subprocess.run([lnms, 'snmp:walk', '-i', '-o', 'values', str(dev), OID_MAU], cwd=LIBRENMS,
                               capture_output=True, text=True, timeout=90)
            return dev, mau_lire(r.stdout)
        except subprocess.TimeoutExpired:
            return dev, {}

    with cf.ThreadPoolExecutor(4) as ex:
        for dev, vu in ex.map(un, devs):
            if vu:
                M['switchs'].setdefault(str(dev), {}).update(vu)
    M['genere'] = time.time()
    try:
        json.dump(M, open(MAU_FICHIER + '.tmp', 'w', encoding='utf-8'), separators=(',', ':'))
        os.replace(MAU_FICHIER + '.tmp', MAU_FICHIER)
    except OSError:
        pass


def format_complet(hw):
    """(ports cuivre numérotés, ports mixtes, cages séparées ou None) d'un modèle connu de FORMATS, sinon None."""
    for m, cu, mx, cg in FORMATS:
        if m.search(hw or ''):
            return cu, mx, cg
    return None


def format_modele(hw):
    """(ports cuivre numérotés, ports mixtes) d'un modèle connu de FORMATS, sinon None."""
    f = format_complet(hw)
    return f[:2] if f else None


def materiel(d):
    """Modèle du switch : « hardware » de LibreNMS, sinon tiré de la description SNMP (1920 : « HP 1920-8G Switch Software… »)."""
    hw = (d.get('hardware') or '').strip()
    if hw:
        return hw
    t = re.split(r'\s+(Software|Version|Copyright|Release)\b|,|\r|\n', d.get('sysDescr') or '')[0]
    return re.sub(r'^(HPE?|H3C|Hewlett[- ]Packard( Enterprise)?)\s+', '', t.strip(), flags=re.I)[:60]


def ports_mixtes(hw, nb=0):
    """Numéros des ports mixtes d'un modèle (vide si le modèle n'en a pas ou n'est pas connu)."""
    f = format_modele(hw)
    return set(f[1]) if f else set()


def poe_releve(force=False):
    """Relevé PoE de tous les switchs joignables, au plus toutes les POE_MINUTES minutes, en lecture seule.
    Passe par « lnms snmp:walk » : LibreNMS interroge le switch avec ses propres réglages SNMP (version, identifiants, port),
    que la collecte n'a jamais besoin de connaître."""
    if not POE_ACTIF:
        return
    P = poe_charger()
    if not force and time.time() - P.get('genere', 0) < POE_MINUTES * 60 - 30:
        return
    lnms = os.path.join(LIBRENMS, 'lnms')
    if not os.access(lnms, os.X_OK):
        print(f'relevé PoE impossible : {lnms} introuvable')
        return
    devs = [r[0] for r in sql("SELECT device_id FROM devices WHERE " + filtre_switchs(True))]

    def un(dev):
        try:
            r = subprocess.run([lnms, 'snmp:walk', '-i', '-o', 'values', str(dev), OID_POE], cwd=LIBRENMS,
                               capture_output=True, text=True, timeout=90)
        except subprocess.TimeoutExpired:
            return dev, None
        etats = poe_lire(r.stdout)
        if etats:
            return dev, etats
        # répond sans table PoE (switch sans PoE) : on l'oublie ; ne répond pas : on garde le relevé précédent
        return dev, ({} if re.search(r'No Such|no such|OID', r.stdout + r.stderr) and 'Timeout' not in r.stdout + r.stderr else None)

    with cf.ThreadPoolExecutor(4) as ex:
        for dev, etats in ex.map(un, devs):
            if etats:
                P['switchs'][str(dev)] = etats
            elif etats is not None:
                P['switchs'].pop(str(dev), None)
    P['genere'] = time.time()
    try:
        json.dump(P, open(POE_FICHIER + '.tmp', 'w', encoding='utf-8'), separators=(',', ':'))
        os.replace(POE_FICHIER + '.tmp', POE_FICHIER)
    except OSError:
        pass


def sauver_arp():
    if _ARP is not None:
        try:
            json.dump(_ARP, open(CACHE_ARP + '.tmp', 'w', encoding='utf-8'), separators=(',', ':'))
            os.replace(CACHE_ARP + '.tmp', CACHE_ARP)
        except OSError:
            pass


def nom_dns(ip):
    """Nom DNS d'après le cache ; les adresses inconnues sont résolues en fin de passage (pour le suivant)."""
    global _DNS
    if _DNS is None:
        try:
            _DNS = json.load(open(CACHE_DNS, encoding='utf-8'))
        except Exception:
            _DNS = {}
        _DNS = {ip: e for ip, e in (_DNS.items() if isinstance(_DNS, dict) else [])
                if isinstance(e, list) and len(e) in (2, 3) and isinstance(e[1], (int, float))}
    e = _DNS.get(ip)
    # [nom, horodatage, serveur DNS interrogé] : changer le DNS attribué au réseau relance la recherche au passage suivant
    if not e or time.time() - e[1] > (86400 if e[0] else 21600) or (e[2] if len(e) > 2 else '') != attribution().serveur(ip):
        _A_RESOUDRE.add(ip)
    return e[0] if e and not DR.nom_fabrique(e[0], ip) else ''


def resoudre_dns(budget=45):
    """DNS inverse en parallèle, dans la limite de budget secondes ; le cache sert au passage suivant."""
    if not _A_RESOUDRE:
        return
    bilan = {}                                      # serveur déclaré -> [réponses, sans réponse, adresses qui ont répondu]

    def un(ip):
        srv = attribution().serveur(ip)
        if srv:                                     # DNS attribué à ce réseau (page « Réseaux et DNS »), puis ses réplicas
            n, par = DR.requete_ptr_serveur(ip, attribution().fiche(srv))
            b = bilan.setdefault(srv, [0, 0, set()])
            if n is None:
                b[1] += 1
            else:
                b[0] += 1; b[2].add(par)
            n = n or ''
        else:
            try:
                n = socket.gethostbyaddr(ip)[0]
            except Exception:
                n = ''
        n = '' if DR.nom_fabrique(n, ip) else n.split('.')[0]     # « syn-010-098-000-018 » : pas un vrai nom
        return ip, n, srv
    debut = time.time()
    with cf.ThreadPoolExecutor(32) as ex:
        futurs = [ex.submit(un, ip) for ip in list(_A_RESOUDRE)[:600]]
        for f in futurs:
            try:
                ip, n, srv = f.result(timeout=max(0.1, budget - (time.time() - debut)))
                _DNS[ip] = [n, time.time(), srv]
            except Exception:
                pass
    try:
        json.dump(_DNS, open(CACHE_DNS + '.tmp', 'w', encoding='utf-8'))
        os.replace(CACHE_DNS + '.tmp', CACHE_DNS)
    except Exception:
        pass
    if bilan:
        E = etat_dns()
        for srv, (ok, muet, par) in bilan.items():
            E[srv] = dict(quand=dt.datetime.now().isoformat(timespec='seconds'), reponses=ok, sans_reponse=muet, par=sorted(par))
        try:
            json.dump(E, open(DNS_ETAT + '.tmp', 'w', encoding='utf-8'))
            os.replace(DNS_ETAT + '.tmp', DNS_ETAT)
        except Exception:
            pass


def etat_dns():
    """Dernier bilan connu de chaque serveur DNS déclaré : {ip: {quand, reponses, sans_reponse, par}}."""
    try:
        E = json.load(open(DNS_ETAT, encoding='utf-8'))
        return {k: v for k, v in E.items() if DR.ipv4(k) and isinstance(v, dict)} if isinstance(E, dict) else {}
    except Exception:
        return {}


def reseaux_connus():
    """Réseaux configurés sur les équipements supervisés (table ipv4_networks de LibreNMS), du plus précis au plus large."""
    import ipaddress
    res = set()
    if 'ipv4_network' in cols('ipv4_networks'):
        for (c,) in sql("SELECT DISTINCT ipv4_network FROM ipv4_networks"):
            n = DR.reseau(c)
            if n and int(n.split('/')[1]) <= 30 and not DR.adresse_hors_reseaux(n.split('/')[0].rsplit('.', 1)[0] + '.1'):
                res.add(ipaddress.IPv4Network(n))
    return sorted(res, key=lambda x: (-x.prefixlen, int(x.network_address)))


def adresses_vues():
    """Adresses IPv4 vues dans les tables ARP (mémoire cumulée sur ARP_JOURS jours), hors multicast et diffusion."""
    return sorted({e[0] for e in arp().values() if DR.ipv4(e[0]) and not DR.adresse_hors_reseaux(e[0])},
                  key=lambda a: tuple(int(x) for x in a.split('.')))


def ecrire_reseaux():
    """donnees/reseaux.json : sous-réseaux découverts, appareils vus, noms connus, DNS attribué (page « Réseaux et DNS »)."""
    import ipaddress
    conf = DR.charger_config(DNS_CONFIG)
    connus = reseaux_connus()
    stats = {}
    for ip in adresses_vues():
        n = DR.reseau_le_plus_precis(ip, connus)
        cle = str(n) if n else str(ipaddress.IPv4Network(ip + '/24', strict=False))
        s = stats.setdefault(cle, dict(appareils=0, noms=0, exemple='', source='configuré' if n else 'vu'))
        s['appareils'] += 1
        e = (_DNS or {}).get(ip)
        if e and e[0] and not DR.nom_fabrique(e[0], ip):
            s['noms'] += 1
            s['exemple'] = s['exemple'] or e[0]
    for n in connus:
        stats.setdefault(str(n), dict(appareils=0, noms=0, exemple='', source='configuré'))
    for c in conf['reseaux']:
        stats.setdefault(c, dict(appareils=0, noms=0, exemple='', source='attribué'))
    A = DR.Attribution(conf)
    lignes = []
    for c, s in stats.items():
        herite = '' if c in conf['reseaux'] else A.serveur(c.split('/')[0])
        lignes.append(dict(reseau=c, dns=conf['reseaux'].get(c, ''), herite=herite, **s))
    lignes.sort(key=lambda x: (-x['appareils'], tuple(int(v) for v in x['reseau'].split('/')[0].split('.'))))
    E = etat_dns()
    data = dict(genere=dt.datetime.now().isoformat(timespec='seconds'), version=VERSION, serveurs=conf['serveurs'],
                etat_serveurs={s['ip']: E[s['ip']] for s in conf['serveurs'] if s['ip'] in E}, reseaux=lignes[:DR.MAX_RESEAUX])
    json.dump(data, open(f'{DOSSIER}/.reseaux.json', 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    os.replace(f'{DOSSIER}/.reseaux.json', f'{DOSSIER}/reseaux.json')


def verifier_serveurs(conf, vues):
    """Bouton « Vérifier les serveurs » : chaque serveur déclaré et chacun de ses réplicas reçoit une question PTR (une
    adresse vue dans un réseau qui lui est attribué, sinon sa propre adresse) ; on note s'il répond et en combien de temps."""
    import ipaddress
    A = DR.Attribution(conf)
    taches = []
    for s in conf['serveurs']:
        echantillon = next((ip for ip in vues if A.serveur(ip) == s['ip']), s['ip'])
        for role, adr in [('principal', s['ip'])] + [('réplica', a) for a in s.get('secours') or []]:
            taches.append((s['ip'], role, adr, echantillon))

    def un(t):
        srv, role, adr, ech = t
        debut = time.time()
        n = DR.requete_ptr(ech, adr, delai=2)
        return srv, dict(adresse=adr, role=role, question=ech, repond=n is not None, ms=None if n is None else round((time.time() - debut) * 1000),
                         nom=(n or '') if n is not None and not DR.nom_fabrique(n or '', ech) else '')
    res = {}
    with cf.ThreadPoolExecutor(8) as ex:
        for srv, d in ex.map(un, taches):
            res.setdefault(srv, []).append(d)
    return dict(quand=dt.datetime.now().isoformat(timespec='seconds'), resultats=res)


def releves_mac():
    """Heure du dernier relevé des adresses MAC de chaque switch : la plus récente entre la dernière découverte LibreNMS,
    la dernière entrée de sa table MAC et le dernier rafraîchissement demandé depuis la page. {device_id: 'AAAA-MM-JJTHH:MM:SS'}"""
    R = {}

    def garder(d, t):
        if d and t and re.fullmatch(r'\d{4}-\d\d-\d\d[ T]\d\d:\d\d:\d\d', t):
            t = t.replace(' ', 'T')
            if t > R.get(int(d), ''):
                R[int(d)] = t
    try:
        if 'last_discovered' in cols('devices'):
            for d, t in sql("SELECT device_id, last_discovered FROM devices WHERE last_discovered IS NOT NULL"):
                garder(d, t)
        if {'device_id', 'updated_at'} <= cols('ports_fdb'):
            for d, t in sql("SELECT device_id, MAX(updated_at) FROM ports_fdb GROUP BY device_id"):
                garder(d, t)
    except Exception as err:
        print(f'heure des relevés MAC illisible : {err}')
    try:
        for d, t in json.load(open(MAC_FORCES, encoding='utf-8')).items():
            if re.fullmatch(r'\d{1,9}', d) and isinstance(t, str):
                garder(d, t)
    except Exception:
        pass
    return R


def demandes_mac():
    """Demandes « Rafraîchir les MAC » en attente (au plus 5 fichiers par passage)."""
    if not os.path.isdir(MAC_DEMANDES):
        return []
    return sorted(f for f in os.listdir(MAC_DEMANDES) if re.fullmatch(r'M-\d{8}-\d{6}-[0-9a-f]{4}\.demande', f))[:5]


def _suivi_mac(S):
    S['genere'] = dt.datetime.now().isoformat(timespec='seconds')
    tmp = f'{DOSSIER}/.rafraichir.json'
    json.dump(S, open(tmp, 'w', encoding='utf-8'), separators=(',', ':'))
    os.replace(tmp, f'{DOSSIER}/rafraichir.json')


def rafraichir_mac(fichiers):
    """Bouton « Rafraîchir les MAC » : relit tout de suite, par la découverte LibreNMS, la table des adresses MAC
    (module fdb-table) des switchs demandés, puis la table ARP (module arp-table) des équipements qui en fournissent le plus
    (pare-feu, cœurs : adresse IP de chaque MAC, donc le nom). Sous le compte librenms, commande et arguments fixes
    (numéros d'équipement vérifiés dans la base). La collecte suit dans le même passage. Avancement : donnees/rafraichir.json."""
    import concurrent.futures
    ids = []
    for f in fichiers:
        chemin = os.path.join(MAC_DEMANDES, f)
        try:
            d = json.load(open(chemin, encoding='utf-8'))
            ids += [int(x) for x in (d.get('switchs') or [])[:200] if isinstance(x, int) and 0 < x < 10**9]
        except Exception as err:
            print(f'demande {f} illisible : {err}')
        try:
            os.remove(chemin)
        except FileNotFoundError:
            pass
    ids = list(dict.fromkeys(ids))[:200]
    if ids:
        ids = [int(r[0]) for r in sql("SELECT device_id FROM devices WHERE disabled=0 AND device_id IN (" + ','.join(map(str, ids)) + ")")]
    try:
        S = json.load(open(f'{DOSSIER}/rafraichir.json', encoding='utf-8'))
        S = S if isinstance(S, dict) and isinstance(S.get('fait'), dict) else {}
    except Exception:
        S = {}
    S.setdefault('fait', {})
    if not ids:
        S['encours'] = {}
        _suivi_mac(S)
        return 0
    debut = dt.datetime.now().isoformat(timespec='seconds')
    S['encours'] = {str(i): debut for i in ids}
    S['arp'] = dict(S.get('arp') or {}, encours=True)
    _suivi_mac(S)
    decouverte = os.path.join(LIBRENMS, 'discovery.php')

    def lancer(dev, module):
        try:
            r = subprocess.run([decouverte, '-h', str(dev), '-m', module], cwd=LIBRENMS, capture_output=True, text=True, timeout=900)
            return r.returncode == 0, (r.stderr or r.stdout or '').strip()[-200:]
        except Exception as err:
            return False, str(err)[-200:]
    try:
        forces = json.load(open(MAC_FORCES, encoding='utf-8'))
        forces = forces if isinstance(forces, dict) else {}
    except Exception:
        forces = {}
    with concurrent.futures.ThreadPoolExecutor(MAC_SIMULTANES) as ex:
        travaux = {ex.submit(lancer, i, 'fdb-table'): i for i in ids}
        for t in concurrent.futures.as_completed(travaux):
            i, (ok, msg) = travaux[t], t.result()
            quand = dt.datetime.now().isoformat(timespec='seconds')
            S['fait'][str(i)] = dict(quand=quand, ok=ok)
            S['encours'].pop(str(i), None)
            if ok:
                forces[str(i)] = quand
            else:
                print(f'rafraîchissement MAC du switch {i} en échec : {msg}')
            _suivi_mac(S)
    # tables ARP : équipements qui en fournissent le plus (pare-feu, cœurs de réseau)
    arp_ids = []
    if 'device_id' in cols('ipv4_mac'):
        arp_ids = [int(r[0]) for r in sql("SELECT m.device_id FROM ipv4_mac m JOIN devices d ON d.device_id=m.device_id WHERE d.disabled=0 "
                                          f"GROUP BY m.device_id ORDER BY COUNT(*) DESC LIMIT {MAC_ARP_SOURCES}")]
    with concurrent.futures.ThreadPoolExecutor(MAC_SIMULTANES) as ex:
        res = list(ex.map(lambda i: lancer(i, 'arp-table'), arp_ids))
    S['arp'] = dict(quand=dt.datetime.now().isoformat(timespec='seconds'), equipements=len(arp_ids), ok=sum(1 for ok, _ in res if ok))
    for (ok, msg), i in zip(res, arp_ids):
        if not ok:
            print(f'rafraîchissement ARP de l\'équipement {i} en échec : {msg}')
    S['fait'] = dict(sorted(S['fait'].items(), key=lambda kv: kv[1].get('quand', ''))[-400:])
    _suivi_mac(S)
    json.dump(forces, open(MAC_FORCES + '.tmp', 'w', encoding='utf-8'), separators=(',', ':'))
    os.replace(MAC_FORCES + '.tmp', MAC_FORCES)
    print(f'rafraîchissement MAC : {len(ids)} switch(s), ARP relue sur {len(arp_ids)} équipement(s)')
    return len(ids)


def traiter_tests_dns():
    """Demandes « Tester » de la page : pour un réseau, quelques adresses vues sont demandées à chaque DNS déclaré et au
    DNS du système ; résultat dans donnees/dns_tests.json (le meilleur DNS est proposé). Questions PTR, lecture seule."""
    if not os.path.isdir(DNS_DEMANDES):
        return
    fichiers = sorted(f for f in os.listdir(DNS_DEMANDES) if re.fullmatch(r'[TV]-\d{8}-\d{6}-[0-9a-f]{4}\.demande', f))[:5]
    if not fichiers:
        return
    import ipaddress
    conf = DR.charger_config(DNS_CONFIG)
    try:
        R = json.load(open(f'{DOSSIER}/dns_tests.json', encoding='utf-8'))
        R = R if isinstance(R, dict) and isinstance(R.get('tests'), dict) else {'tests': {}}
    except Exception:
        R = {'tests': {}}
    vues = adresses_vues()

    def systeme(ip):
        try:
            return socket.gethostbyaddr(ip)[0]
        except Exception:
            return ''
    for f in fichiers:
        chemin = os.path.join(DNS_DEMANDES, f)
        try:
            fd = os.open(chemin, os.O_RDONLY | os.O_NOFOLLOW)
            with os.fdopen(fd, encoding='utf-8') as fh:
                c = DR.reseau(json.loads(fh.read(2048)).get('reseau', '')) if f.startswith('T-') else ''
        except Exception:
            c = ''
        try:
            os.remove(chemin)
        except OSError:
            pass
        if f.startswith('V-'):
            R['serveurs'] = verifier_serveurs(conf, vues)
            continue
        if not c:
            continue
        n = ipaddress.IPv4Network(c)
        adresses = [ip for ip in vues if ipaddress.IPv4Address(ip) in n][:4]
        resultats = []
        candidats = [(s, s['nom'] or s['ip']) for s in conf['serveurs']] + [(None, 'DNS du système')]
        with cf.ThreadPoolExecutor(8) as ex:
            for fiche, libelle in candidats:
                futurs = [(ip, ex.submit(DR.requete_ptr_serveur, ip, fiche) if fiche else ex.submit(lambda a: (systeme(a), ''), ip)) for ip in adresses]
                reponses, par = [], set()
                for ip, fu in futurs:
                    try:
                        nom, adr = fu.result(timeout=4 * (1 + len((fiche or {}).get('secours') or [])))
                    except Exception:
                        nom, adr = None, ''
                    if adr:
                        par.add(adr)
                    reponses.append([ip, nom or '', 'muet' if nom is None else 'aucun' if not nom else 'fabrique' if DR.nom_fabrique(nom, ip) else 'vrai'])
                resultats.append(dict(serveur=fiche['ip'] if fiche else '', nom=libelle, reponses=reponses, par=sorted(par),
                                      score=sum(1 for x in reponses if x[2] == 'vrai')))
        meilleur = max(resultats, key=lambda x: (x['score'], x['serveur'] == ''), default=None)
        muets = bool(adresses) and all(x[2] == 'muet' for r_ in resultats if r_['serveur'] for x in r_['reponses']) and any(r_['serveur'] for r_ in resultats)
        R['tests'][c] = dict(quand=dt.datetime.now().isoformat(timespec='seconds'), adresses=adresses, resultats=resultats,
                             conseil=meilleur['serveur'] if meilleur and meilleur['score'] else None, aucun_dns_ne_repond=muets)
    R['tests'] = dict(sorted(R['tests'].items(), key=lambda x: x[1].get('quand', ''), reverse=True)[:100])
    R['genere'] = dt.datetime.now().isoformat(timespec='seconds')
    json.dump(R, open(f'{DOSSIER}/.dns_tests.json', 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    os.replace(f'{DOSSIER}/.dns_tests.json', f'{DOSSIER}/dns_tests.json')


def facade(dev):
    d = lignes('devices', ['device_id', 'hostname', 'sysName', 'display', 'hardware', 'os', 'version', 'serial', 'uptime',
                           'last_polled', 'status', 'status_reason', 'location_id', 'sysDescr'],
               f"device_id={int(dev)}")[0]
    lieu = ''
    if d.get('location_id'):
        r = sql(f"SELECT location FROM locations WHERE id={int(d['location_id'])}")
        lieu = r[0][0] if r and r[0][0] != 'Hangzhou, China' else ''
    P = lignes('ports', ['port_id', 'ifIndex', 'ifName', 'ifDescr', 'ifAlias', 'ifType', 'ifSpeed', 'ifHighSpeed', 'ifDuplex',
                         'ifMtu', 'ifOperStatus', 'ifAdminStatus', 'ifVlan', 'ifTrunk', 'ifLastChange', 'ifPhysAddress',
                         'ifInOctets_rate', 'ifOutOctets_rate', 'ifInErrors_rate', 'ifOutErrors_rate',
                         'ifInUcastPkts_rate', 'ifOutUcastPkts_rate', 'ifInNUcastPkts_rate', 'ifOutNUcastPkts_rate',
                         'ifInBroadcastPkts_rate', 'poll_time', 'disabled', 'deleted'],
               f"device_id={int(dev)}" + (" AND deleted=0" if 'deleted' in cols('ports') else ''))
    voisins = {}
    for l in lignes('links', ['local_port_id', 'protocol', 'remote_hostname', 'remote_port', 'remote_platform',
                              'remote_device_id', 'remote_port_id'], f"local_device_id={int(dev)}"):
        voisins.setdefault(l['local_port_id'], []).append(l)
    # appareils qui s'annoncent en LLDP par leur adresse MAC (téléphones, bornes, caméras) : ce qu'ils disent d'eux-mêmes,
    # et les ports où une borne est prouvée (ce qui y est vu d'autre, ce sont ses clients Wi-Fi)
    lldp_ici, ports_bornes, bornes_ici = {}, set(), {}
    for pid_, L in voisins.items():
        for l in L:
            if RE_MAC.match(l.get('remote_port') or ''):
                m = RC.mac_brute(l['remote_port'])
                texte = f"{l.get('remote_hostname') or ''} {l.get('remote_platform') or ''}".strip()
                lldp_ici[m] = texte
                if m in contexte()['bornes_mac'] or RC.classer(constructeur(m), '', '', m, dict(lldp={m: texte}))[0] == 'borne Wi-Fi':
                    ports_bornes.add(pid_)
                    bornes_ici.setdefault(pid_, set()).add(m)
    noms = {}
    ids = {l['remote_device_id'] for v in voisins.values() for l in v if l.get('remote_device_id') not in (None, '0')}
    if ids:
        noms = {r[0]: r[1] for r in sql(f"SELECT device_id, sysName FROM devices WHERE device_id IN ({','.join(ids)})")}
    nb_mac = {}
    if {'port_id', 'mac_address'} <= cols('ports_fdb'):
        lim = " AND updated_at > NOW() - INTERVAL 7 DAY" if 'updated_at' in cols('ports_fdb') else ''
        nb_mac = {r[0]: int(r[1]) for r in sql(f"SELECT port_id, COUNT(DISTINCT mac_address) FROM ports_fdb "
                                                f"WHERE device_id={int(dev)}{lim} GROUP BY port_id")}
    # appareils branchés sur les ports d'accès : adresse MAC, IP (tables ARP relevées par LibreNMS), nom DNS, constructeur
    appareils_port = {}
    ports_acces = [pid for pid, n in nb_mac.items() if n <= MAX_APPAREILS]
    if ports_acces:
        vu = ", DATE_FORMAT(MAX(f.updated_at), '%d/%m %H:%i')" if 'updated_at' in cols('ports_fdb') else ", ''"
        lim2 = " AND f.updated_at > NOW() - INTERVAL 7 DAY" if 'updated_at' in cols('ports_fdb') else ''
        ip_col = "GROUP_CONCAT(DISTINCT a.ipv4_address)" if {'mac_address', 'ipv4_address'} <= cols('ipv4_mac') else "''"
        jointure = "LEFT JOIN ipv4_mac a ON a.mac_address=f.mac_address" if {'mac_address', 'ipv4_address'} <= cols('ipv4_mac') else ''
        for pid, mac, ips, quand in sql(f"SELECT f.port_id, f.mac_address, {ip_col}{vu} FROM ports_fdb f {jointure} "
                                        f"WHERE f.device_id={int(dev)} AND f.port_id IN ({','.join(ports_acces)}){lim2} "
                                        f"GROUP BY f.port_id, f.mac_address"):
            ip = (ips or '').split(',')[0] or arp().get((mac or '').lower(), [''])[0]
            cons = constructeur(mac)
            cons = '' if cons == 'aléatoire' else cons[:40]
            nom = nom_dns(ip) if ip else ''
            m = RC.mac_brute(mac)
            # type et niveau de preuve ; sur le port d'une borne prouvée, ce qui n'est pas la borne est un client Wi-Fi
            wifi = pid in ports_bornes and m not in bornes_ici.get(pid, ())
            t, niveau, preuve = RC.classer(cons, nom, ip, m, dict(contexte(), lldp=lldp_ici, client_wifi=wifi))
            man = contexte()['manuels'].get(m) or {}
            appareils_port.setdefault(pid, []).append(dict(
                mac=':'.join(m[i:i + 2] for i in range(0, 12, 2)) if len(m) == 12 else mac, ip=ip,
                nom=man.get('n') or nom, dns=nom, constructeur=cons, type=t, niveau=niveau, preuve=preuve, wifi=wifi, vu=quand or ''))
    vlans = {}
    if {'port_id', 'vlan'} <= cols('ports_vlans'):
        unt = 'untagged' if 'untagged' in cols('ports_vlans') else '0'
        for pid, v, u in sql(f"SELECT port_id, vlan, {unt} FROM ports_vlans WHERE device_id={int(dev)} ORDER BY vlan"):
            vlans.setdefault(pid, []).append(v + ('' if u in ('1', 1) else ' (tag)'))
    stp = {}
    if {'port_id', 'state'} <= cols('ports_stp'):
        stp = {r[0]: r[1] for r in sql(f"SELECT port_id, state FROM ports_stp WHERE device_id={int(dev)}")}
    # une coupure = un port actif qui tombe (« up -> down ») ; LibreNMS note aussi « ifOperStatus:  -> down » sans état de départ
    # quand une découverte lit mal le switch (timeout SNMP) : ce n'est pas une coupure, ces lignes sont écartées
    coup, coup_der = {}, {}          # coupures des dernières 24 h : nombre et heure de la dernière (horodatage Unix)
    if {'reference', 'message', 'datetime'} <= cols('eventlog'):
        for r in sql(f"SELECT reference, COUNT(*), UNIX_TIMESTAMP(MAX(datetime)) FROM eventlog WHERE device_id={int(dev)} AND "
                     f"datetime > NOW() - INTERVAL 1 DAY AND message LIKE '%{COUPURE}%' GROUP BY reference"):
            coup[r[0]] = int(r[1])
            if len(r) > 2 and r[2] and r[2].isdigit():
                coup_der[r[0]] = int(r[2])
    derniere_coupure = {}            # dernier passage à « down » connu de LibreNMS, pour les ports pas encore en mémoire
    if {'reference', 'message', 'datetime'} <= cols('eventlog') and any(str(p['port_id']) not in activite() for p in P):
        derniere_coupure = {r[0]: int(r[1]) for r in sql(f"SELECT reference, UNIX_TIMESTAMP(MAX(datetime)) FROM eventlog WHERE "
                                                          f"device_id={int(dev)} AND message LIKE '%{COUPURE}%' GROUP BY reference")
                            if r[1]}
    optique = {}
    if {'sensor_class', 'sensor_descr', 'sensor_current'} <= cols('sensors'):
        for descr, cur in sql(f"SELECT sensor_descr, sensor_current FROM sensors WHERE device_id={int(dev)} AND sensor_class='dbm'"):
            optique.setdefault(descr or '', cur)
    modules = {}
    if {'port_id', 'vendor', 'model'} <= cols('transceivers'):
        for pid, ven, mod in sql(f"SELECT port_id, vendor, model FROM transceivers WHERE device_id={int(dev)}"):
            modules[pid] = ' '.join(x for x in (ven, mod) if x)
    try:
        sb = json.load(open(SWITCHS_BUREAU, encoding='utf-8')).get('ports', {})
    except Exception:
        sb = {}
    uptime = int(f_(d.get('uptime')))
    maintenant = time.time()
    poe = poe_charger()['switchs'].get(str(dev), {})      # ifIndex -> état PoE (relevé SNMP)
    mau = mau_charger()['switchs'].get(str(dev), {})      # ifIndex -> support des ports mixtes (relevé SNMP)
    index_if = {}

    ports, membres = [], {}
    fast = any((p.get('ifName') or '').lower().startswith(('fastethernet', 'fa')) for p in P)
    # Cisco 9300 et autres : GigabitEthernet0/0 = port de gestion quand les ports de façade sont en x/y/z
    trois = any(RE_PORT3.match(p.get('ifName') or '') for p in P)
    for p in P:
        n = p.get('ifName') or ''
        if not n or est_virtuel(p.get('ifType')):
            continue
        dec = decouper(n, fast)
        if not dec or dec[3] == 'gestion' or (trois and RE_PORT2.match(n) and not RE_PORT3.match(n) and n.lower().startswith(('gi', 'gigabit'))):
            continue
        membre, slot, num, g = dec
        vit = f_(p.get('ifHighSpeed')) * 1e6 if f_(p.get('ifHighSpeed')) else f_(p.get('ifSpeed'))
        bin_, bout = f_(p.get('ifInOctets_rate')) * 8, f_(p.get('ifOutOctets_rate')) * 8
        util = round(max(bin_, bout) / vit * 100, 1) if vit and p.get('ifOperStatus') == 'up' else 0
        lc = int(f_(p.get('ifLastChange')) / 100)
        depuis = uptime - lc if uptime and lc and lc <= uptime else None
        inactif, jamais = inactivite(p['port_id'], p.get('ifOperStatus') == 'up', depuis, uptime,
                                     derniere_coupure.get(p['port_id']), maintenant)
        v = []
        for l in voisins.get(p['port_id'], []):
            rid = l.get('remote_device_id')
            v.append({'nom': noms.get(rid) or l.get('remote_hostname') or '?', 'port': l.get('remote_port') or '',
                      'protocole': (l.get('protocol') or '').upper(), 'id': rid if rid not in (None, '0') else None,
                      'plateforme': (l.get('remote_platform') or '')[:80]})
        nom_court = n
        for long_, court_ in (('Ten-GigabitEthernet', 'XGE'), ('TwentyFiveGigE', 'WGE'), ('TwentyFiveGigabitEthernet', 'Twe'),
                              ('FortyGigabitEthernet', 'Fo'), ('FortyGigE', 'FGE'), ('HundredGigabitEthernet', 'Hu'), ('HundredGigE', 'HGE'),
                              ('TenGigabitEthernet', 'Te'), ('TwoGigabitEthernet', 'Tw'), ('FiveGigabitEthernet', 'Fi'),
                              ('GigabitEthernet', 'GE'), ('FastEthernet', 'FE'), ('Ethernet', 'Eth')):
            nom_court = nom_court.replace(long_, court_)
        dbm = next((c for de, c in optique.items() if n in de or nom_court in de), None)
        # erreurs : seulement sur un port actif. Sur un port coupé, LibreNMS garde le débit d'erreurs du dernier relevé où il
        # était actif (valeur figée, parfois énorme) : gardé à part (erreurs_avant), sans alerte.
        e_in, e_out = f_(p.get('ifInErrors_rate')), f_(p.get('ifOutErrors_rate'))
        actif = p.get('ifOperStatus') == 'up'
        paquets = sum(f_(p.get(k)) for k in ('ifInUcastPkts_rate', 'ifOutUcastPkts_rate', 'ifInNUcastPkts_rate', 'ifOutNUcastPkts_rate'))
        ports.append(dict(
            id=p['port_id'], nom=n, court=nom_court, membre=membre, slot=slot, num=num, genre=g,
            description=((p.get('ifAlias') or '').strip('* ') if p.get('ifAlias') not in (None, n, f'{n} Interface') else ''),
            etat=p.get('ifOperStatus') or '?', admin=p.get('ifAdminStatus') or '?', vitesse=vit,
            duplex={'fullDuplex': 'full duplex', 'halfDuplex': 'half duplex'}.get(p.get('ifDuplex') or '', ''), mtu=p.get('ifMtu'), vlan=p.get('ifVlan'), trunk=p.get('ifTrunk'),
            vlans=vlans.get(p['port_id'], [])[:30], entree=bin_, sortie=bout, util=util,
            erreurs=round(e_in + e_out, 2) if actif else 0, err_in=round(e_in, 2) if actif else 0, err_out=round(e_out, 2) if actif else 0,
            taux_err=round((e_in + e_out) / (paquets + e_in + e_out) * 100, 3) if actif and paquets > 0 and e_in + e_out > 0 else None,
            erreurs_avant=0 if actif else round(e_in + e_out, 2),
            broadcast=round(f_(p.get('ifInBroadcastPkts_rate'))), depuis=depuis, coupures=coup.get(p['port_id'], 0), derniere_coupure=coup_der.get(p['port_id']),
            inactif=inactif, jamais=jamais, poe=poe.get(str(p.get('ifIndex'))),
            appareils=nb_mac.get(p['port_id']), liste_appareils=sorted(appareils_port.get(p['port_id'], []),
                key=lambda a: (a['type'] in ('mobile', 'machine virtuelle'), not a['nom'], a['nom'] or a['ip'] or a['mac'])),
            voisins=v, stp=stp.get(p['port_id']), dbm=dbm,
            module=modules.get(p['port_id'], ''), mac=p.get('ifPhysAddress') or '',
            switch_bureau=sb.get(str(p['port_id']))))
        membres.setdefault(membre, None)
        index_if[p['port_id']] = str(p.get('ifIndex'))

    # nombre de ports cuivre par membre (24 ou 48 en général ; les numéros suivants sont des cages SFP)
    for mb in membres:
        # ports cuivre d'une autre carte que la carte principale (module d'extension, Gi1/1/x Cisco) : dessinés comme des cages
        slots = [x['slot'] for x in ports if x['membre'] == mb and x['genre'] == 'rj45']
        if slots:
            principal = max(set(slots), key=slots.count)
            for x in ports:
                if x['membre'] == mb and x['genre'] == 'rj45' and x['slot'] != principal:
                    x['genre'] = 'sfp'
        cu = sorted(x['num'] for x in ports if x['membre'] == mb and x['genre'] == 'rj45')
        mx = max(cu) if cu else 0
        nb = 24 if 24 < mx <= 28 else 48 if 48 < mx <= 52 else 8 if 8 < mx <= 10 else 16 if 16 < mx <= 18 else mx
        hw = materiel(d)
        mod = (re.search(r'\b(8|10|12|16|24|48)G\b', hw)                          # « 5130 48G 4SFP+ » : 48 ports cuivre
               or re.search(r'-C?\d{3,4}[A-Z]*-(8|12|16|24|48)[A-Z]', hw)         # Cisco WS-C2960X-48FPD-L, C9300-24P
               or re.search(r'\b(8|12|16|24|48)[- ]?[Pp]ort', hw))                # « 24-Port », « 48 Port »
        if mod and cu and int(mod.group(1)) >= mx:
            nb = int(mod.group(1))
        if format_modele(hw) and cu:            # modèle connu (FORMATS) : nombre exact de ports cuivre numérotés
            nb = format_modele(hw)[0]
        for x in ports:
            if x['membre'] == mb and x['genre'] == 'rj45' and x['num'] > nb:
                x['genre'] = 'sfp'
        mx_ = ports_mixtes(hw, nb)
        for x in ports:          # port mixte : 'fibre' ou 'cuivre' selon le support en service, '' si inconnu
            if x['membre'] == mb and x['genre'] == 'rj45' and x['num'] in mx_:
                x['mixte'] = mau.get(index_if.get(x['id']), '')
        membres[mb] = nb
    ports.sort(key=lambda x: (x['membre'], x['slot'], x['genre'] != 'rj45', x['num']))
    return dict(
        genere=dt.datetime.now().isoformat(timespec='seconds'),
        switch=dict(id=d['device_id'], nom=d.get('sysName') or d.get('hostname'), ip=d.get('hostname'),
                    modele=materiel(d), os=d.get('os'), version=d.get('version'), serie=d.get('serial'),
                    marque=marque(d)[0], famille=marque(d)[1],
                    lieu=lieu, uptime=uptime, releve=d.get('last_polled'), joignable=d.get('status') in ('1', 1),
                    raison=d.get('status_reason') or ''),
        membres=[{'membre': mb, 'cuivre': nb} for mb, nb in sorted(membres.items())],
        ports=ports)


def ecrire_vlans(switchs):
    """Vue par VLAN de la page : donnees/vlans.json. switchs = [(device_id, fichier, nom, ports de la façade)].
    Pour chaque VLAN et chaque switch : ports d'accès (VLAN non tagué, sans autre VLAN tagué ni voisin réseau) et liaisons
    qui le transportent (tagué, ou VLAN natif d'une liaison). Données de LibreNMS (ports_vlans, vlans), lecture seule."""
    if not {'port_id', 'vlan'} <= cols('ports_vlans'):
        return
    from collections import Counter
    unt = 'untagged' if 'untagged' in cols('ports_vlans') else '1'
    par_dev = {}
    for dev, pid, v, u in sql(f"SELECT device_id, port_id, vlan, {unt} FROM ports_vlans"):
        if v and str(v).isdigit():
            par_dev.setdefault(str(dev), {}).setdefault(str(pid), []).append((int(v), u in ('1', 1)))
    noms = {}
    if {'vlan_vlan', 'vlan_name'} <= cols('vlans'):
        for v, n in sql("SELECT vlan_vlan, vlan_name FROM vlans WHERE vlan_name IS NOT NULL AND vlan_name <> ''"):
            if v and str(v).isdigit():
                noms.setdefault(int(v), Counter())[n.strip()[:40]] += 1
    S, V = [], {}
    for i, (dev, fichier, nom, P) in enumerate(switchs):
        pv, ports = par_dev.get(str(dev), {}), {}
        for p in P:
            m = list(pv.get(str(p['id']), []))
            if not m and str(p.get('vlan') or '').isdigit():
                m = [(int(p['vlan']), True)]                 # VLAN natif seul, sans table des VLAN
            if not m:
                continue
            reseau = [v_ for v_ in p['voisins'] if voisin_reseau(v_)]
            liaison = any(not u for _, u in m) or bool(reseau)
            ports[str(p['id'])] = [p['court'], 'admin' if p['admin'] == 'down' else p['etat'], p['description'] or '',
                                   reseau[0]['nom'] if reseau else '', len(p.get('liste_appareils') or []) or (0 if liaison else (p.get('appareils') or 0))]
            for v, u in m:
                V.setdefault(v, {}).setdefault(i, [[], []])[1 if liaison else 0].append(str(p['id']))
        S.append(dict(f=fichier, n=nom, s=entite_de(nom)[0], p=ports))
    vl = {}
    for v, par_sw in sorted(V.items()):
        c = noms.get(v)
        vl[str(v)] = dict(nom=c.most_common(1)[0][0] if c else '', noms=[n for n, _ in c.most_common(4)] if c else [],
                          m=[[i, a, t] for i, (a, t) in sorted(par_sw.items())])
    data = dict(genere=dt.datetime.now().isoformat(timespec='seconds'), version=VERSION, switchs=S, vlans=vl)
    json.dump(data, open(f'{DOSSIER}/.vlans.json', 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    os.replace(f'{DOSSIER}/.vlans.json', f'{DOSSIER}/vlans.json')


def libre(p, jours):
    """Port libre : port de façade inactif (ou désactivé) depuis au moins « jours » jours, sans voisin LLDP/CDP."""
    return p['etat'] != 'up' and p['genre'] != 'gestion' and not p['voisins'] and p.get('inactif', 0) >= jours * 86400


def trouver(x):
    if re.fullmatch(r'\d+', x):
        return int(x)
    r = sql(f"SELECT device_id FROM devices WHERE sysName={q(x)} OR hostname={q(x)} OR display={q(x)} LIMIT 1"
            if 'display' in cols('devices') else f"SELECT device_id FROM devices WHERE sysName={q(x)} OR hostname={q(x)} LIMIT 1")
    return int(r[0][0]) if r else None


TRAFIC = etat('trafic.json')                    # historique du débit total (widget « Volume de données » de l'accueil)
TRAFIC_JOURS = 7


def ecrire_trafic(debits):
    """Ajoute un point à l'historique du trafic : débits totaux en bit/s, tous les ports et ports d'accès seulement
    (sans les liaisons entre équipements, pour ne pas compter plusieurs fois ce qui traverse plusieurs switchs), par entité.
    debits : {entité: [reçu accès, émis accès, reçu tous, émis tous]}. Un point par collecte (5 min), 7 jours gardés."""
    maintenant = int(time.time())
    try:
        H = json.load(open(TRAFIC, encoding='utf-8'))
        pts = [p for p in H.get('points', []) if isinstance(p, list) and len(p) == 6 and isinstance(p[0], int)]
    except Exception:
        pts = []
    if pts and maintenant - pts[-1][0] < 120:      # collecte demandée juste après une autre : on remplace le dernier point
        pts.pop()
    tot = [round(sum(v[i] for v in debits.values())) for i in range(4)]
    pts.append([maintenant, tot[2], tot[3], tot[0], tot[1], {e: [round(x) for x in v] for e, v in debits.items()}])
    pts = [p for p in pts if p[0] > maintenant - TRAFIC_JOURS * 86400]
    data = dict(genere=dt.datetime.now().isoformat(timespec='seconds'), pas=300,
                legende=['heure', 'reçu tous ports', 'émis tous ports', 'reçu ports d\'accès', 'émis ports d\'accès', 'par entité'],
                points=pts)
    json.dump(data, open(TRAFIC + '.tmp', 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    os.replace(TRAFIC + '.tmp', TRAFIC)
    json.dump(data, open(f'{DOSSIER}/.trafic.json', 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    os.replace(f'{DOSSIER}/.trafic.json', f'{DOSSIER}/trafic.json')


def ecrire_liaisons(pour_carte, resumes, bornes_sw=None):
    """Carte des liaisons : switchs (et autres équipements suivis par LibreNMS vus en voisin) et liens LLDP/CDP entre eux,
    dédoublonnés (chaque lien est vu des deux côtés), avec vitesse, état, charge, erreurs et coupures. donnees/liaisons.json."""
    par_id = {dev: f for f, dev, _ in pour_carte}
    court = {f: {pt['nom']: pt['court'] for pt in P} for f, _, P in pour_carte}
    noeuds = {r['fichier']: dict(f=r['fichier'], n=r['nom'], s=r.get('site', ''), m=r.get('modele', ''), j=bool(r.get('joignable')),
                                 k='ko' if (r.get('sa') or [''])[0] == 'ko' else '', **({'vp': r['vp']} if r.get('vp') else {})) for r in resumes}
    for f, nb in (bornes_sw or {}).items():          # bornes Wi-Fi branchées : [nombre, hors ligne]
        if f in noeuds:
            noeuds[f]['w'] = nb
    liens, vus = [], set()
    for a, _, P in pour_carte:
        for pt in P:
            for v in pt.get('voisins') or []:
                if not voisin_reseau(v):
                    continue
                b = par_id.get(str(v.get('id') or ''))
                if not b:
                    if not v.get('id'):
                        continue                    # voisin inconnu de LibreNMS : pas sur la carte
                    b = 'ext:' + str(v['id'])
                    noeuds.setdefault(b, dict(f='', n=v.get('nom') or '?', s='', m=(v.get('plateforme') or '')[:60], j=True, k='', x=1))
                if b == a:
                    continue
                cle = frozenset({(a, pt['nom']), (b, v.get('port') or '?')})
                if cle in vus:
                    continue
                vus.add(cle)
                liens.append(dict(a=a, pa=pt['court'], b=b, pb=court.get(b, {}).get(v.get('port'), v.get('port') or ''),
                                  v=pt.get('vitesse') or 0, e=pt.get('etat') or '?', u=pt.get('util') or 0,
                                  r=1 if (pt.get('erreurs') or 0) > 0 else 0, c=pt.get('coupures') or 0))
    data = dict(genere=dt.datetime.now().isoformat(timespec='seconds'), noeuds=list(noeuds.values()), liens=liens)
    json.dump(data, open(f'{DOSSIER}/.liaisons.json', 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    os.replace(f'{DOSSIER}/.liaisons.json', f'{DOSSIER}/liaisons.json')


VOISINS = etat('voisins.json')              # nombre de voisins LLDP/CDP de chaque switch au passage précédent


def memoire_voisins():
    try:
        d = json.load(open(VOISINS, encoding='utf-8'))
        return {k: v for k, v in d.items() if isinstance(v, int)} if isinstance(d, dict) else {}
    except Exception:
        return {}


def sauver_voisins(d):
    try:
        json.dump(d, open(VOISINS + '.tmp', 'w', encoding='utf-8'), separators=(',', ':'))
        os.replace(VOISINS + '.tmp', VOISINS)
    except OSError:
        pass


def dedoublonner(A):
    """Un appareil (adresse MAC) vu sur plusieurs ports n'est gardé qu'une fois : de préférence sur un port sans voisin
    réseau (pas une liaison), puis sur celui qui porte le moins d'adresses MAC (le port d'accès, pas la liaison montante)."""
    meilleur = {}
    for a in A:
        k = (a.get('m') or '').lower() or id(a)
        if k not in meilleur or (a['_l'], a['_n']) < (meilleur[k]['_l'], meilleur[k]['_n']):
            meilleur[k] = a
    return [{c: v for c, v in a.items() if not c.startswith('_')} for a in meilleur.values()]


RE_IPV4 = re.compile(r'^\d{1,3}(\.\d{1,3}){3}\Z')


def ecrire_bornes(places, etats_ports, lldp_lieux=None):
    """Bornes Wi-Fi suivies en ping par LibreNMS (type « wireless », sans SNMP) : en ligne ou non, depuis quand, coupures
    sur 24 h, et le switch et le port où chacune est branchée (adresse IP -> MAC par les tables ARP -> port d'accès), avec
    l'état et le PoE de ce port. Le dernier emplacement connu est gardé BORNES_JOURS jours : une borne éteinte disparaît
    vite des tables MAC des switchs. donnees/bornes.json ; renvoie {fichier du switch: [bornes, hors ligne]} et le résumé."""
    c = cols('devices')
    if not {'type', 'os'} <= c:
        return {}, None
    nom_aff = ', display' if 'display' in c else ", ''"
    lignes_b = sql("SELECT device_id, hostname, sysName" + nom_aff + ", status, " + ("status_reason" if 'status_reason' in c else "''")
                   + " FROM devices WHERE type='wireless' AND os='ping' AND disabled=0" + (' AND `ignore`=0' if 'ignore' in c else ''))
    depuis, coupures = {}, {}
    try:
        if {'device_id', 'going_down', 'up_again'} <= cols('device_outages'):
            depuis = {int(r[0]): int(r[1]) for r in sql("SELECT device_id, MAX(going_down) FROM device_outages "
                                                         "WHERE up_again IS NULL GROUP BY device_id") if r[1]}
            coupures = {int(r[0]): int(r[1]) for r in sql("SELECT device_id, COUNT(*) FROM device_outages WHERE "
                                                           "going_down > UNIX_TIMESTAMP(NOW() - INTERVAL 1 DAY) GROUP BY device_id")}
        elif {'device_id', 'message', 'datetime'} <= cols('eventlog'):
            depuis = {int(r[0]): int(r[1]) for r in sql("SELECT device_id, UNIX_TIMESTAMP(MAX(datetime)) FROM eventlog "
                                                         "WHERE message LIKE '%status changed to Down%' GROUP BY device_id") if r[1]}
    except RuntimeError as err:
        print(f'pannes des bornes illisibles : {err}')
    ip_mac = {}
    for mac, (ip, t) in sorted(arp().items(), key=lambda x: x[1][1]):
        ip_mac[ip] = mac
    try:
        M = json.load(open(BORNES_LIEUX, encoding='utf-8'))
        M = {k: e for k, e in M.items() if isinstance(e, list) and len(e) == 5} if isinstance(M, dict) else {}
    except Exception:
        M = {}
    maintenant = round(time.time())
    bornes, par_switch = [], {}
    for dev, host, sysname, display, statut, raison in lignes_b:
        host = host or ''
        nom = next((x for x in (display, sysname) if x and '{{' not in x and x != host), '')   # nom donné dans LibreNMS
        mac = ip_mac.get(host, '')
        ll = (lldp_lieux or {}).get(mac)            # la borne s'annonce en LLDP sur ce port : emplacement prouvé
        pl = ll or places.get(mac) or places.get(host)
        if pl:
            M[host] = [pl['f'], pl['sn'], pl['p'], pl['pid'], maintenant]
        if ll and ll.get('n') and not RE_MAC.match(ll['n']) and not nom:
            nom = ll['n']                           # puis le nom que la borne annonce elle-même en LLDP
        nom = nom or (nom_dns(host) if RE_IPV4.match(host) else '')   # puis le DNS
        man = contexte()['manuels'].get(mac) or {}
        nom = man.get('n') or nom
        lieu = M.get(host)
        b = dict(n=(nom or host)[:80], i=host, j=statut in ('1', 1), r=(raison or '')[:40], m=mac,
                 d=depuis.get(int(dev)) if statut not in ('1', 1) else None, c=coupures.get(int(dev), 0), id=int(dev),
                 l='lldp' if ll else 'mac' if pl else 'memoire' if lieu else '', x=ll['x'] if ll and ll.get('x', 0) > 1 else 0)
        if lieu:
            e, poe = etats_ports.get((lieu[0], str(lieu[3])), (None, None))
            b.update(f=lieu[0], sn=lieu[1], p=lieu[2], pid=lieu[3], vu=lieu[4], e=e, poe=poe)
            ps = par_switch.setdefault(lieu[0], [0, 0])
            ps[0] += 1
            ps[1] += 0 if b['j'] else 1
        bornes.append(b)
    limite = maintenant - BORNES_JOURS * 86400
    try:
        json.dump({k: e for k, e in M.items() if e[4] > limite}, open(BORNES_LIEUX + '.tmp', 'w', encoding='utf-8'), separators=(',', ':'))
        os.replace(BORNES_LIEUX + '.tmp', BORNES_LIEUX)
    except OSError:
        pass
    bornes.sort(key=lambda b: (b['j'], b['n'].lower()))
    resume = [len(bornes), sum(1 for b in bornes if not b['j']), sum(1 for b in bornes if not b.get('f'))]
    json.dump(dict(genere=dt.datetime.now().isoformat(timespec='seconds'), bornes=bornes),
              open(f'{DOSSIER}/.bornes.json', 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    os.replace(f'{DOSSIER}/.bornes.json', f'{DOSSIER}/bornes.json')
    return par_switch, resume


def ecrire_index(resumes, bornes=None):
    """Liste des switchs par entité, lue par la page d'accueil. Entités : lignes ENTITE de la configuration."""
    ent = entites()
    for r in resumes:
        r['site'] = entite_de(r['nom'])[0]
    ordre = [e[0] for e in ent]
    resumes.sort(key=lambda r: (ordre.index(r['site']), r['nom'].lower()))
    data = dict(genere=dt.datetime.now().isoformat(timespec='seconds'), version=VERSION, organisation=organisation(), sites=ordre,
                entites=[dict(nom=e[0], complet=e[2], icone=e[3]) for e in ent], switchs=resumes)
    if bornes:
        data['bornes'] = bornes                     # [bornes Wi-Fi suivies en ping, hors ligne, sans emplacement connu]
    json.dump(data, open(f'{DOSSIER}/.index.json', 'w', encoding='utf-8'), ensure_ascii=False)
    os.replace(f'{DOSSIER}/.index.json', f'{DOSSIER}/index.json')


# ---------------------------------------------------------------- état des services (bouton « i » de la page)
# (groupe, unités systemd possibles, nom, rôle, indispensable)
SERVICES = [
    ('Serveur', ['nginx'], 'Serveur web (nginx)', 'sert LibreNMS et la page de supervision', True),
    ('Serveur', ['php*-fpm'], 'PHP-FPM', 'exécute LibreNMS : interface web, API, boutons de la page', True),
    ('Serveur', ['mariadb', 'mysql'], 'Base de données (MariaDB)', 'données de LibreNMS : équipements, ports, journaux, alertes', True),
    ('Serveur', ['cron'], 'Tâches planifiées (cron)', 'lance les relevés LibreNMS, la collecte de la page, la détection des boucles, les bulletins', True),
    ('Serveur', ['rrdcached'], 'Cache des graphes (rrdcached)', 'écrit les graphes de LibreNMS (trafic, erreurs)', False),
    ('Serveur', ['redis-server', 'redis'], 'Redis', 'file d\'attente du distributeur de relevés de LibreNMS', False),
    ('Serveur', ['syslog-ng', 'rsyslog'], 'Réception des journaux (syslog)', 'reçoit les journaux des switchs (boucles détectées à la seconde)', False),
    ('Serveur', ['snmpd'], 'SNMP du serveur (snmpd)', 'permet à LibreNMS de superviser son propre serveur', False),
    ('LibreNMS', ['librenms-scheduler.timer'], 'Planificateur LibreNMS', 'tâches de maintenance de LibreNMS (lnms schedule:run)', False),
    ('LibreNMS', ['librenms'], 'Distributeur de relevés', 'répartit les relevés SNMP des équipements (service LibreNMS)', False),
]
ETAT_SERVICES = f'{DONNEES}/services.json'
# services que la page peut faire relancer (outils/relancer_services.py, en root) : jamais cron, dont dépend la relance elle-même
RELANCABLES = re.compile(r'^(nginx|php[0-9.]*-fpm|mariadb|mysql|rrdcached|redis-server|redis|syslog-ng|rsyslog|snmpd|librenms)\.service\Z'
                         r'|^librenms-scheduler\.timer\Z')
RELANCE_ACTIVE = (CONF.get('RELANCE_SERVICES') or 'oui').strip().lower() not in ('non', 'no', '0', 'false')


def unites_systemd(motifs):
    """{unité: (actif, sous-état, depuis)} des unités systemd qui correspondent aux motifs (lecture seule, sans droits root)."""
    if not os.path.isdir('/run/systemd/system'):          # système sans systemd (conteneur…) : non vérifiable
        return None
    try:
        r = subprocess.run(['systemctl', 'list-units', '--all', '--plain', '--no-legend', '--no-pager', '--type=service,timer'] + motifs,
                           capture_output=True, text=True, timeout=15)
    except (OSError, subprocess.TimeoutExpired):
        return None
    if r.returncode not in (0, 1):
        return None
    u = {}
    for l in r.stdout.splitlines():
        x = l.split(None, 4)
        if len(x) >= 4 and x[1] != 'not-found':
            u[x[0]] = [x[2], x[3], '']
    if u:
        try:
            r2 = subprocess.run(['systemctl', 'show', '-p', 'Id,ActiveEnterTimestamp,FragmentPath', '--no-pager'] + list(u),
                                capture_output=True, text=True, timeout=15)
            fichiers = {}
            for bloc in r2.stdout.split('\n\n'):
                d = dict(l.split('=', 1) for l in bloc.splitlines() if '=' in l)
                if d.get('Id') in u:
                    u[d['Id']][2] = d.get('ActiveEnterTimestamp', '')
                    if d.get('FragmentPath'):
                        fichiers[d['FragmentPath']] = d['Id']
            # version du paquet qui fournit chaque service (suit les mises à jour apt d'elle-même)
            if fichiers:
                r3 = subprocess.run(['dpkg', '-S'] + list(fichiers), capture_output=True, text=True, timeout=20)
                paquets = {}
                for l in r3.stdout.splitlines():
                    if ': ' in l:
                        pq, f = l.split(': ', 1)
                        if f.strip() in fichiers:
                            paquets[fichiers[f.strip()]] = pq.split(',')[0].split(':')[0].strip()
                if paquets:
                    r4 = subprocess.run(['dpkg-query', '-W', '-f', '${Package}\t${Version}\n'] + sorted(set(paquets.values())),
                                        capture_output=True, text=True, timeout=20)
                    v = dict(l.split('\t', 1) for l in r4.stdout.splitlines() if '\t' in l)
                    for unite, pq in paquets.items():
                        if v.get(pq):
                            u[unite].append(f'{pq} {v[pq].split(":")[-1].split("+")[0].split("-")[0]}')   # 1:11.8.3-0+deb13u1 -> 11.8.3
        except (OSError, subprocess.TimeoutExpired):
            pass
    return u


def etat_services():
    """État de tout ce dont LibreNMS et Supervision Réseau ont besoin -> donnees/services.json (bouton « i » de la page).
    Lecture seule, sans droits root : systemctl, base LibreNMS, fichiers produits par les outils, place disque."""
    L = []

    def ajout(groupe, nom, role, etat_, detail, aide='', unite=''):
        x = dict(groupe=groupe, nom=nom, role=role, etat=etat_, detail=detail, aide=aide)
        if unite:                       # service relançable depuis la page (administrateurs) s'il est arrêté
            x['unite'] = unite
            x['relancable'] = RELANCE_ACTIVE and etat_ in ('ko', 'av') and bool(RELANCABLES.match(unite))
        L.append(x)

    def age(p):
        return time.time() - os.path.getmtime(p) if os.path.exists(p) else None

    def duree(s_):
        return f'{s_ / 60:.0f} min' if s_ < 7200 else f'{s_ / 3600:.0f} h' if s_ < 172800 else f'{s_ / 86400:.0f} j'

    # --- services du serveur
    motifs = [m + ('' if m.endswith('.timer') else '.service') for _, us, _, _, _ in SERVICES for m in us]
    U = unites_systemd(motifs)
    base_locale = E.get('DB_HOST', 'localhost') in ('localhost', '127.0.0.1', '::1', '')
    for groupe, us, nom, role, indisp in SERVICES:
        if U is None:
            ajout(groupe, nom, role, 'gris', 'non vérifiable (systemctl indisponible)')
            continue
        candidats = [(k, v) for m in us for k, v in U.items()
                     if re.fullmatch(m.replace('*', '.*') + (r'' if m.endswith('.timer') else r'\.service'), k)]
        trouve = next((c for c in candidats if c[1][0] == 'active'), candidats[0] if candidats else None)   # celui qui tourne d'abord
        if not trouve:
            if 'mariadb' in us and not base_locale:
                ajout(groupe, nom, role, 'gris', f"base sur un autre serveur ({E.get('DB_HOST')})")
            elif indisp:
                ajout(groupe, nom, role, 'ko', 'absent de ce serveur', f'sudo apt install {us[0].replace("*", "")}')
            continue                    # service facultatif absent : rien à afficher (apparaît de lui-même s'il est installé)
        unite, (actif, sous, depuis, *paquet) = trouve
        version = f' · {paquet[0]}' if paquet else ''
        cmd = f'sudo systemctl restart {unite}\nsudo journalctl -u {unite} -n 50 --no-pager'
        m = re.search(r'(\d{4})-(\d\d)-(\d\d) (\d\d:\d\d)', depuis)
        quand = f' depuis le {m.group(3)}/{m.group(2)}/{m.group(1)} à {m.group(4)}' if m and actif == 'active' else ''
        if actif == 'active':
            ajout(groupe, nom, role, 'ok', f'{unite} : en service{quand}{version}', cmd, unite)
        elif actif in ('activating', 'reloading'):
            ajout(groupe, nom, role, 'av', f'{unite} : en cours de démarrage', cmd)
        else:
            ajout(groupe, nom, role, 'ko' if indisp or actif == 'failed' else 'av',
                  f"{unite} : {'en échec' if actif == 'failed' else 'arrêté'}" + ('' if sous in ('dead', 'failed') else f' ({sous})'), cmd, unite)

    # --- LibreNMS : relevés, découvertes, équipements
    try:
        ign = " AND `ignore`=0" if 'ignore' in cols('devices') else ''
        if {'last_polled', 'status'} <= cols('devices'):
            n, retard = (int(x or 0) for x in sql(
                "SELECT SUM(status=1), SUM(status=1 AND (last_polled IS NULL OR last_polled < NOW() - INTERVAL 15 MINUTE)) "
                f"FROM devices WHERE disabled=0{ign}")[0])
            ajout('LibreNMS', 'Relevés des équipements', 'interrogation SNMP de chaque équipement, toutes les 5 minutes',
                  'ok' if not retard else 'av' if retard <= max(2, n // 20) else 'ko',
                  f'{n} équipements joignables' + (f', {retard} relevé(s) en retard de plus de 15 min' if retard else ', tous relevés à temps'),
                  f'sudo -u librenms {LIBRENMS}/lnms device:poll <équipement> -vv\nsudo -u librenms {LIBRENMS}/validate.php')
        if 'last_discovered' in cols('devices'):
            vieux = int(sql(f"SELECT COUNT(*) FROM devices WHERE disabled=0 AND status=1{ign} AND "
                            "(last_discovered IS NULL OR last_discovered < NOW() - INTERVAL 26 HOUR)")[0][0] or 0)
            ajout('LibreNMS', 'Découvertes', 'inventaire des équipements (ports, voisins, capteurs), toutes les 6 heures',
                  'ok' if not vieux else 'av', f'{vieux} équipement(s) non redécouvert(s) depuis 26 h' if vieux else 'à jour',
                  f'sudo -u librenms {LIBRENMS}/lnms device:discover <équipement>')
        if 'poller_cluster' in [x[0] for x in sql("SHOW TABLES LIKE 'poller_cluster'")] and 'last_report' in cols('poller_cluster'):
            pc = sql("SELECT COUNT(*), SUM(last_report > NOW() - INTERVAL 5 MINUTE) FROM poller_cluster")[0]
            if int(pc[0] or 0):
                ajout('LibreNMS', 'Nœuds de relevé', 'serveurs qui font les relevés (distributeur)', 'ok' if int(pc[1] or 0) == int(pc[0]) else 'ko',
                      f'{int(pc[1] or 0)} / {int(pc[0])} actif(s) dans les 5 dernières minutes', 'sudo systemctl restart librenms')
    except Exception as err:
        ajout('LibreNMS', 'Base de données LibreNMS', 'lecture par la collecte', 'ko', f'lecture impossible : {str(err)[:120]}')
    try:
        vl = subprocess.run(['git', '-C', LIBRENMS, 'describe', '--tags', '--always'], capture_output=True, text=True, timeout=10).stdout.strip()
    except (OSError, subprocess.TimeoutExpired):
        vl = ''
    if vl:
        ajout('LibreNMS', 'Version de LibreNMS', 'mise à jour chaque jour par LibreNMS lui-même (daily.sh)', 'ok', vl.split('-g')[0])
    ajout('LibreNMS', 'Tâches planifiées de LibreNMS', 'fichier cron de LibreNMS (relevés, découvertes, nettoyage)',
          'ok' if os.path.exists('/etc/cron.d/librenms') or any(n.startswith('librenms-scheduler') for n in (U or {})) else 'av',
          '/etc/cron.d/librenms présent' if os.path.exists('/etc/cron.d/librenms') else
          'planificateur systemd (librenms-scheduler.timer)' if any(n.startswith('librenms-scheduler') for n in (U or {})) else
          'fichier /etc/cron.d/librenms absent',
          f'sudo cp {LIBRENMS}/dist/librenms.cron /etc/cron.d/librenms')

    # --- Supervision Réseau
    def frais(nom, role, p, maxi, grave='ko', aide=''):
        a = age(p)
        if a is None:
            ajout('Supervision Réseau', nom, role, 'av', 'pas encore produit', aide)
        else:
            ajout('Supervision Réseau', nom, role, 'ok' if a <= maxi else grave, f'il y a {duree(a)}', aide)
    j = '/var/log/supervision-reseau'
    ajout('Supervision Réseau', 'Collecte de la page', 'façades, accueil, recherche, ports libres (toutes les 5 minutes)', 'ok',
          f'version {VERSION}, passage en cours', f'tail -n 30 {j}/collecte.log')
    if POE_ACTIF:
        frais('Relevé PoE', 'état PoE des ports, par LibreNMS (toutes les 15 minutes)', POE_FICHIER, POE_MINUTES * 120 + 300, 'av',
              f'sudo -u librenms {RACINE}/outils/collecte_switchs.py --poe')
    frais('Sauvegarde quotidienne', 'archive complète du jour (7 jours gardés)', f'{SAUVEGARDE}/info.json', 26 * 3600, 'av',
          f'sudo -u librenms {RACINE}/outils/collecte_switchs.py --sauvegarde')
    frais('Carte des switchs de bureau', 'carte LibreNMS « Switchs de bureau » (chaque lundi)', SWITCHS_BUREAU, 8 * 86400, 'av',
          f'tail -n 30 {j}/carte.log')
    try:
        X = json.load(open(f'{DOSSIER}/ssl.json', encoding='utf-8'))
        fin = X.get('fin')
        jr = (time.mktime(time.strptime(fin[:19], '%Y-%m-%dT%H:%M:%S')) - time.time()) / 86400 if fin else -1
        ajout('Supervision Réseau', 'Certificat HTTPS', 'accès chiffré à LibreNMS et à la page', 'ok' if jr >= 30 else 'av' if jr >= 7 else 'ko',
              f'expire dans {jr:.0f} jours' if jr >= 0 else 'expiré ou illisible', 'Paramètres > Sécurité HTTPS ; https/creer_certificat.sh')
    except Exception:
        pass
    ajout('Supervision Réseau', 'Compte de base à droits limités', 'les outils lisent LibreNMS sans pouvoir le modifier',
          'ok' if os.path.exists(FICHIER_BASE) else 'av', 'en place' if os.path.exists(FICHIER_BASE) else 'absent : compte complet de LibreNMS utilisé',
          f'sudo bash {RACINE}/securite/creer_compte_base.sh')

    # --- Rapports Réseau (logiciel compagnon, facultatif)
    R = '/opt/rapports-reseau'
    if os.path.isdir(R):
        v = re.search(r"^VERSION = '([\d.]+)'", open(f'{R}/outils/commun.py', encoding='utf-8').read(), re.M) if os.path.exists(f'{R}/outils/commun.py') else None
        a = age(f'{R}/etat/boucles_passage')
        ajout('Rapports Réseau', 'Détection des boucles', 'chaque minute ; mail en cas de boucle', 'ok' if a is not None and a <= 300 else 'ko',
              (f'dernier passage il y a {duree(a)}' if a is not None else 'jamais passé') + (f' · version {v.group(1)}' if v else ''),
              'tail -n 30 /var/log/rapports-reseau/boucles.log')
        for nom, f in (('Bulletin réseau', 'bulletin-dernier.html'), ('Bulletin infrastructure', 'infra-dernier.html')):
            a = age(f'{LIBRENMS}/html/rapports/{f}')
            ajout('Rapports Réseau', nom, 'chaque matin (8 h), par mail', 'ok' if a is not None and a <= 26 * 3600 else 'av',
                  f'dernier il y a {duree(a)}' if a is not None else 'pas encore produit', 'tail -n 30 /var/log/rapports-reseau/bulletins.log')

    # --- système
    import shutil
    vus = set()
    for nom, chemin in (('Disque du système', '/'), ('Disque des graphes LibreNMS', f'{LIBRENMS}/rrd'), ('Disque de la base', '/var/lib/mysql')):
        try:
            dev = os.stat(chemin).st_dev
        except OSError:
            continue
        if dev in vus:
            continue
        vus.add(dev)
        t = shutil.disk_usage(chemin)
        pc = t.used / t.total * 100 if t.total else 0
        ajout('Système', nom, f'place libre sur {chemin}', 'ok' if pc < 80 else 'av' if pc < 90 else 'ko',
              f'{pc:.0f} % utilisés · {t.free / 1e9:.0f} Go libres sur {t.total / 1e9:.0f} Go', 'sudo du -xh --max-depth=2 / | sort -h | tail')
    try:
        m = dict(l.split(':', 1) for l in open('/proc/meminfo'))
        tot, dispo = int(m['MemTotal'].split()[0]), int(m['MemAvailable'].split()[0])
        pc = dispo / tot * 100
        ajout('Système', 'Mémoire', 'mémoire vive disponible', 'ok' if pc >= 10 else 'av' if pc >= 5 else 'ko',
              f'{pc:.0f} % disponibles ({dispo / 1048576:.1f} Go sur {tot / 1048576:.1f} Go)', 'top -o %MEM')
    except Exception:
        pass
    try:
        c = os.cpu_count() or 1
        l15 = os.getloadavg()[2]
        ajout('Système', 'Charge du processeur', 'moyenne sur 15 minutes, rapportée au nombre de cœurs',
              'ok' if l15 <= 1.5 * c else 'av' if l15 <= 3 * c else 'ko', f'{l15:.1f} pour {c} cœur(s)', 'top')
    except OSError:
        pass
    if os.path.exists('/var/run/reboot-required'):
        ajout('Système', 'Redémarrage', 'mises à jour du système qui demandent un redémarrage', 'av', 'redémarrage en attente',
              f'sudo bash {RACINE}/outils/bilan_serveur.sh   (puis redémarrer à un moment calme)')
    try:
        up = float(open('/proc/uptime').read().split()[0])
        try:
            osr = dict(l.strip().split('=', 1) for l in open('/etc/os-release') if '=' in l)
            sysv = osr.get('PRETTY_NAME', '').strip('"')
        except OSError:
            sysv = ''
        ajout('Système', 'Serveur', f'{socket.gethostname()}', 'ok',
              (f'{sysv} · noyau {os.uname().release} · ' if sysv else '') + f'démarré il y a {duree(up)}')
    except OSError:
        pass

    data = dict(genere=dt.datetime.now().isoformat(timespec='seconds'), version=VERSION, serveur=socket.gethostname(), services=L,
                relance=RELANCE_ACTIVE)
    json.dump(data, open(ETAT_SERVICES + '.tmp', 'w', encoding='utf-8'), ensure_ascii=False)
    os.replace(ETAT_SERVICES + '.tmp', ETAT_SERVICES)


def verif_ssl():
    """Contrôle HTTPS de LibreNMS, lu par Paramètres > Sécurité HTTPS de la page (fichier donnees/ssl.json, refait toutes les heures).
    Certificat présenté (validité, noms, émetteur), protocole négocié, anciens protocoles refusés, redirection du HTTP,
    en-têtes de sécurité, réglages LibreNMS (.env). Uniquement des connexions locales vers 127.0.0.1."""
    import http.client, ssl, warnings
    from urllib.parse import urlparse
    warnings.filterwarnings('ignore', category=DeprecationWarning)   # TLS 1.0/1.1 sont testés exprès
    f = f'{DOSSIER}/ssl.json'
    if os.path.exists(f) and time.time() - os.path.getmtime(f) < 3600 and '--ssl' not in sys.argv:
        return
    url = E.get('APP_URL', '')
    hote = urlparse(url).hostname or socket.getfqdn()
    r = dict(genere=dt.datetime.now().isoformat(timespec='seconds'), hote=hote, app_url=url,
             cookie_securise=E.get('SESSION_SECURE_COOKIE', '').lower() in ('true', '1'))

    def ctx(mini=None, maxi=None):
        c = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
        c.check_hostname, c.verify_mode = False, ssl.CERT_NONE
        try:
            c.set_ciphers('ALL:@SECLEVEL=0')      # le client accepte tout : c'est le serveur qu'on teste
        except ssl.SSLError:
            pass
        if mini:
            c.minimum_version, c.maximum_version = mini, maxi
        return c

    try:
        with socket.create_connection(('127.0.0.1', 443), timeout=5) as so, ctx().wrap_socket(so, server_hostname=hote) as t:
            der, r['protocole'], r['chiffrement'] = t.getpeercert(True), t.version(), t.cipher()[0]
        out = subprocess.run(['openssl', 'x509', '-inform', 'DER', '-noout', '-subject', '-issuer', '-startdate', '-enddate'],
                             input=der, capture_output=True, timeout=10).stdout.decode('utf-8', 'replace')
        for ligne in out.splitlines():
            if ligne.startswith('subject='):
                r['sujet'] = ligne[8:].strip()
            elif ligne.startswith('issuer='):
                r['emetteur'] = ligne[7:].strip()
            elif ligne.startswith('notBefore='):
                r['debut'] = dt.datetime.utcfromtimestamp(ssl.cert_time_to_seconds(ligne[10:].strip())).isoformat() + 'Z'
            elif ligne.startswith('notAfter='):
                r['fin'] = dt.datetime.utcfromtimestamp(ssl.cert_time_to_seconds(ligne[9:].strip())).isoformat() + 'Z'
        out2 = subprocess.run(['openssl', 'x509', '-inform', 'DER', '-noout', '-text'], input=der, capture_output=True, timeout=10).stdout.decode()
        # noms couverts : lus dans le texte complet (l'option -ext varie selon les versions d'openssl)
        m = re.search(r'X509v3 Subject Alternative Name:[^\n]*\n\s*([^\n]+)', out2)
        r['noms'] = [x.strip().replace('IP Address:', 'IP:') for x in m.group(1).split(',')] if m else []
        m = re.search(r'Public-Key: \((\d+) bit', out2)
        r['cle'] = (('RSA ' if 'rsaEncryption' in out2 else 'EC ' if 'id-ecPublicKey' in out2 else '') + (m.group(1) + ' bits' if m else '')).strip()
        m = re.search(r'Signature Algorithm: (\S+)', out2)
        r['signature'] = m.group(1) if m else ''
        r['auto_signe'] = r.get('sujet') == r.get('emetteur')
    except Exception as err:
        r['erreur'] = f'connexion HTTPS impossible sur 127.0.0.1:443 ({err})'
    # anciens protocoles : doivent être refusés
    r['anciens'] = {}
    for nom, v in (('TLS 1.0', ssl.TLSVersion.TLSv1), ('TLS 1.1', ssl.TLSVersion.TLSv1_1)):
        try:
            with socket.create_connection(('127.0.0.1', 443), timeout=5) as so, ctx(v, v).wrap_socket(so, server_hostname=hote):
                r['anciens'][nom] = 'accepté'
        except (ssl.SSLError, OSError, ValueError):
            r['anciens'][nom] = 'refusé'
    # redirection du HTTP et en-têtes de sécurité
    try:
        h = http.client.HTTPConnection('127.0.0.1', 80, timeout=5)
        h.request('GET', '/', headers={'Host': hote})
        rep = h.getresponse()
        r['http'] = dict(code=rep.status, vers=rep.getheader('Location') or '')
    except OSError as err:
        r['http'] = dict(code=0, vers=str(err))
    try:
        h = http.client.HTTPSConnection('127.0.0.1', 443, timeout=5, context=ctx())
        h.request('GET', '/login', headers={'Host': hote})
        rep = h.getresponse()
        r['entetes'] = {k: rep.getheader(k) or '' for k in ('Strict-Transport-Security', 'X-Content-Type-Options', 'X-Frame-Options')}
    except OSError:
        r['entetes'] = {}
    json.dump(r, open(f + '.tmp', 'w', encoding='utf-8'), ensure_ascii=False)
    os.replace(f + '.tmp', f)


SAUVEGARDE = SAUVEGARDES      # sauvegarde complète téléchargeable (Paramètres > Sauvegarde), refaite chaque jour, 7 jours gardés
# copies de référence de la configuration système (cron, nginx, journaux, certificats publics) : jamais de clé privée
SYSTEME = ('/etc/cron.d/supervision-reseau', '/etc/logrotate.d/supervision-reseau', '/etc/nginx/conf.d/supervision-reseau.conf')
SYSTEME_MOTIFS = ('/etc/nginx/sites-enabled/*', '/etc/nginx/snippets/tls-*.conf', '/etc/ssl/librenms/*.crt')
RESTAURER = r"""#!/bin/bash
# Restauration de Supervision Réseau, sur ce serveur (retour à la configuration de ce jour) ou sur un autre.
# En root, depuis le dossier extrait :
#   bash restaurer.sh            logiciel, configuration, réglages et état, puis installation (cron, nginx, compte de base)
#   bash restaurer.sh --cartes   en plus : cartes personnalisées LibreNMS (même base LibreNMS seulement : voir LISEZMOI.txt)
set -euo pipefail
cd "$(dirname "$0")"
[ "$(id -u)" -eq 0 ] || { echo "À lancer en root."; exit 1; }
CONF=/etc/supervision-reseau/supervision.conf
install -d -m 750 -o root -g librenms /etc/supervision-reseau
if [ -f "$CONF" ]; then
  echo "Configuration existante conservée : $CONF (celle de la sauvegarde : config/supervision.conf)"
else
  install -m 640 -o root -g librenms config/supervision.conf "$CONF"
  echo "Configuration restaurée : $CONF"
fi
L=$(sed -n 's/^ *LIBRENMS_DIR *= *//p' "$CONF" | tail -1); L=${L:-/opt/librenms}
install -d -o librenms -g librenms /opt/supervision-reseau/etat "$L/html/supervision/donnees"
[ -d etat ] && cp -a etat/. /opt/supervision-reseau/etat/
[ -d public ] && cp -a public/. "$L/html/supervision/"
chown -R librenms:librenms /opt/supervision-reseau/etat "$L/html/supervision"
if [ "${1:-}" = "--cartes" ] && [ -f base/cartes_librenms.sql ]; then
  (cd "$L" && sudo -u librenms ./lnms db < "$OLDPWD/base/cartes_librenms.sql") && echo "Cartes personnalisées importées."
fi
bash logiciel/installer.sh --sans-tests --sans-integrite   # le logiciel tel qu'il était, même modifié sur place
"""


def sauvegarde():
    """Archive complète de l'outil (configuration comprise), une par jour, les 7 derniers jours gardés, téléchargeables dans
    Paramètres > Sauvegarde (/supervision/sauvegardes, protégé par la session LibreNMS) pour reconstruire ailleurs ou revenir à la
    configuration d'un jour précédent. --sauvegarde refait celle du jour. Ne contient ni clé privée, ni mot de passe."""
    import io, tarfile
    dest, jour = SAUVEGARDE, dt.date.today().isoformat()
    nom = f'supervision-reseau-sauvegarde-{jour}.tar.gz'      # une archive par jour, les 7 derniers jours sont gardés
    arch = f'{dest}/{nom}'
    if os.path.exists(arch) and '--sauvegarde' not in sys.argv:
        return
    # archive du jour supprimée depuis Paramètres > Sauvegarde : pas recréée avant demain (sauf --sauvegarde)
    try:
        supp = [l.strip() for l in open(SUPPRIMEES, encoding='utf-8') if l.strip()]
    except OSError:
        supp = []
    if '--sauvegarde' in sys.argv:
        supp = [j for j in supp if j != jour]
    elif jour in supp:
        return
    if supp or os.path.exists(SUPPRIMEES):
        with open(SUPPRIMEES, 'w', encoding='utf-8') as fh:           # ne garde que les dates de moins de 8 jours
            fh.write(''.join(j + '\n' for j in supp if j >= (dt.date.today() - dt.timedelta(days=8)).isoformat()))
    os.makedirs(dest, exist_ok=True)
    racine, contenu, exclus = 'supervision-reseau-sauvegarde', [], []
    tmp = f'{dest}/.{nom}.tmp'

    def ajout(tar, chemin, nom_arc, donnees=None):
        if donnees is not None:
            ti = tarfile.TarInfo(f'{racine}/{nom_arc}'); ti.size, ti.mtime, ti.mode = len(donnees), int(time.time()), 0o644
            tar.addfile(ti, io.BytesIO(donnees)); contenu.append(nom_arc); return
        if not os.path.exists(chemin):
            return
        if not os.access(chemin, os.R_OK) or (os.path.isdir(os.path.dirname(chemin)) and not os.access(os.path.dirname(chemin), os.X_OK)):
            exclus.append(f'{chemin} (illisible pour librenms)'); return
        tar.add(chemin, arcname=f'{racine}/{nom_arc}',
                filter=lambda t: None if t.name.endswith(('.tar.gz', '.tmp')) or '/.' in t.name else t)
        contenu.append(nom_arc)

    with tarfile.open(tmp, 'w:gz') as tar:
        import glob
        for x in sorted(os.listdir(RACINE)):                       # le logiciel installé (sans son état ni l'ancienne version)
            if x not in ('etat', 'ancienne-version', '.git') and not x.startswith('.'):
                ajout(tar, os.path.join(RACINE, x), f'logiciel/{x}')
        from commun import FICHIER_CONF
        if os.path.exists(FICHIER_CONF):                           # configuration (un mot de passe SMTP éventuel serait masqué)
            t = re.sub(r'(?m)^(\s*SMTP_MOT_DE_PASSE\s*=)\s*\S.*$', r'\1 A_RESAISIR', open(FICHIER_CONF, encoding='utf-8').read())
            ajout(tar, FICHIER_CONF, 'config/supervision.conf', t.encode('utf-8'))
        else:
            exclus.append(f'{FICHIER_CONF} (absent ou illisible)')
        for x in sorted(os.listdir(etat(''))) if os.path.isdir(etat('')) else []:     # mémoires et historiques
            if not x.endswith(('.verrou', '.demande', '.tmp')):
                ajout(tar, etat(x), f'etat/{x}')
        ajout(tar, f'{DONNEES}/parametres.json', 'public/donnees/parametres.json')   # réglages communs de la page
        ajout(tar, MANUELS, 'public/donnees/appareils_manuels.json')                  # appareils corrigés à la main, motifs de nommage
        for x in sorted(os.listdir(PUBLIC)) if os.path.isdir(PUBLIC) else []:        # logo, images
            if x.lower().endswith(('.png', '.jpg', '.jpeg', '.svg', '.webp')):
                ajout(tar, f'{PUBLIC}/{x}', f'public/{x}')
        for p in list(SYSTEME) + sorted(x for m in SYSTEME_MOTIFS for x in glob.glob(m)):
            ajout(tar, p, 'systeme' + p)
        exclus.append('clés privées (/etc/ssl/librenms/*.key) et compte de base (/etc/supervision-reseau/base.conf) : jamais sauvegardés')
        # cartes personnalisées LibreNMS
        tables = [t for t in ('custom_maps', 'custom_map_nodes', 'custom_map_edges', 'custom_map_backgrounds', 'custom_map_node_images')
                  if cols(t)]
        if tables:
            cmd = ['mysqldump', '--no-tablespaces', '--no-create-info', '--replace', '--complete-insert', '--skip-triggers',
                   '--single-transaction'] + commande_mysql()[3:-1]          # mêmes serveur, compte et options que mysql
            r = subprocess.run(cmd + [E.get('DB_DATABASE', 'librenms')] + tables, capture_output=True, env=env_db(), timeout=300)
            if r.returncode == 0:
                ajout(tar, '', 'base/cartes_librenms.sql', r.stdout)
            else:
                exclus.append('cartes personnalisées (mysqldump : ' + r.stderr.decode('utf-8', 'replace').strip()[:120] + ')')
        lisez = (f"Supervision Réseau v{VERSION} - sauvegarde du {dt.datetime.now():%d/%m/%Y %H:%M} ({socket.gethostname()})\n\n"
                 "Restauration, sur ce serveur (retour à la configuration de ce jour) ou sur un autre LibreNMS, en root :\n"
                 "  tar xzf supervision-reseau-sauvegarde-AAAA-MM-JJ.tar.gz\n  bash supervision-reseau-sauvegarde/restaurer.sh\n\n"
                 "Contenu : logiciel/ (Supervision Réseau tel qu'il était installé, avec son installateur), config/ (configuration),\n"
                 "etat/ (mémoires et historiques), public/ (réglages communs de la page, logo),\n"
                 "systeme/ (cron, nginx, journaux, certificats publics : copies de référence), base/cartes_librenms.sql.\n\n"
                 "Cartes : les nœuds font référence aux numéros d'équipements de cette base LibreNMS. L'import (restaurer.sh --cartes)\n"
                 "ne convient qu'à la même base (LibreNMS réinstallé avec sa base restaurée) ; sur un nouveau LibreNMS, refaire les cartes.\n"
                 "HTTPS : refaire le certificat (logiciel/https/creer_certificat.sh) ou restaurer /etc/ssl/librenms depuis la\n"
                 "sauvegarde du serveur ; les clés privées ne sont jamais dans cette archive.\n\n"
                 "Non sauvegardé :\n  - " + "\n  - ".join(exclus) + "\n")
        ajout(tar, '', 'LISEZMOI.txt', lisez.encode('utf-8'))
        r_ = RESTAURER.encode('utf-8')
        ti = tarfile.TarInfo(f'{racine}/restaurer.sh'); ti.size, ti.mtime, ti.mode = len(r_), int(time.time()), 0o755
        tar.addfile(ti, io.BytesIO(r_)); contenu.append('restaurer.sh')
    os.replace(tmp, arch)
    # rotation : on garde les 7 archives les plus récentes (anciennes versions sans date supprimées aussi)
    archives = sorted(f for f in os.listdir(dest) if re.fullmatch(r'supervision-reseau-sauvegarde-\d{4}-\d{2}-\d{2}\.tar\.gz', f))
    for f in archives[:-7] + [f for f in os.listdir(dest) if f in ('supervision-reseau-sauvegarde.tar.gz',
                                                                     'supervision-reseau-sauvegarde-precedente.tar.gz')]:
        os.remove(f'{dest}/{f}')
    archives = archives[-7:]
    try:
        anc = json.load(open(f'{dest}/info.json', encoding='utf-8')).get('archives', [])
    except Exception:
        anc = []
    infos = {a['fichier']: a for a in anc if isinstance(a, dict) and a.get('fichier') in archives}
    infos[nom] = dict(fichier=nom, jour=jour, genere=dt.datetime.now().isoformat(timespec='seconds'), version=VERSION,
                      taille=os.path.getsize(arch))
    for f in archives:                                          # archive sans fiche (ancienne) : fiche minimale
        infos.setdefault(f, dict(fichier=f, jour=f[-17:-7], genere=dt.datetime.fromtimestamp(os.path.getmtime(f'{dest}/{f}')).isoformat(timespec='seconds'),
                                 version='?', taille=os.path.getsize(f'{dest}/{f}')))
    json.dump(dict(genere=infos[nom]['genere'], version=VERSION, contenu=contenu, exclus=exclus,
                   archives=sorted(infos.values(), key=lambda a: a['jour'], reverse=True)),
              open(f'{dest}/info.json', 'w', encoding='utf-8'), ensure_ascii=False)


def main():
    tous = '--tous' in sys.argv
    si_demande = '--si-demande' in sys.argv          # cron chaque minute : ne fait rien tant que personne n'a cliqué « Mettre à jour »
    if si_demande:
        try:
            traiter_tests_dns()                    # bouton « Tester » de la page « Réseaux et DNS » (dans la minute)
        except Exception as err:
            print(f'test DNS impossible : {err}')
        mac = demandes_mac()                       # bouton « Rafraîchir les MAC » (switch ou sélection de l'accueil)
        if not os.path.exists(DEMANDE) and not mac:
            return
    if tous or si_demande:
        verrou = open(VERROU, 'a')
        try:
            fcntl.flock(verrou, fcntl.LOCK_EX | (0 if '--attendre' in sys.argv else fcntl.LOCK_NB))   # --attendre : installateur
        except OSError:
            if sys.stdout.isatty():
                print('collecte déjà en cours : rien à faire (la demande éventuelle sera traitée au passage suivant)')
            return
        if si_demande:
            mac = demandes_mac()
            if mac:
                try:
                    rafraichir_mac(mac)
                except Exception as err:
                    print(f'rafraîchissement MAC impossible : {err}')
            try:
                os.remove(DEMANDE)
            except FileNotFoundError:
                pass
            tous = True
    demandes = [a for a in sys.argv[1:] if not a.startswith('--')]
    if '--services' in sys.argv and not tous and not demandes:     # état des services seul (après une relance)
        etat_services()
        return
    if '--sauvegarde' in sys.argv and not tous and not demandes:     # sauvegarde seule (avant une mise à jour : installer.sh)
        sauvegarde()
        print(f'sauvegarde : {SAUVEGARDE}/supervision-reseau-sauvegarde-{dt.date.today().isoformat()}.tar.gz')
        return
    if '--poe' in sys.argv and not tous and not demandes:          # relevé PoE seul, tout de suite
        os.makedirs(etat(''), exist_ok=True)
        poe_releve(force=True)
        try:
            mau_releve(force=True)
        except Exception as err:
            print(f'relevé des ports mixtes impossible : {err}')
        S = poe_charger()['switchs']
        print(f"PoE : {len(S)} switchs avec PoE, {sum(1 for e in S.values() for x in e.values() if x == 'alimente')} ports alimentent un appareil "
              f"-> {POE_FICHIER}" if POE_ACTIF else 'PoE : désactivé dans la configuration (POE = non)')
        return
    if tous:
        demandes = [r[0] for r in sql("SELECT device_id FROM devices WHERE " + filtre_switchs())]
    if not demandes:
        sys.exit('Indiquer --tous, ou un ou plusieurs switchs (nom LibreNMS, IP ou numéro).')
    os.makedirs(DOSSIER, exist_ok=True)
    os.makedirs(etat(''), exist_ok=True)
    arp()   # cumule les tables ARP du moment à chaque passage, même si aucun PC n'en a besoin
    if tous or '--poe' in sys.argv:
        try:
            poe_releve(force='--poe' in sys.argv)
        except Exception as err:
            print(f'relevé PoE impossible : {err}')
        try:
            mau_releve(force='--poe' in sys.argv)
        except Exception as err:
            print(f'relevé des ports mixtes impossible : {err}')
    resumes, tous_appareils, pour_vlans, debits, descriptions, pour_carte = [], [], [], {}, [], []
    places, etats_ports = {}, {}           # bornes Wi-Fi : MAC ou IP -> port d'accès ; (switch, port) -> (état, PoE)
    lldp_lieux = {}                        # MAC annoncée en LLDP -> switch, port, nom annoncé, nombre d'appareils annoncés sur ce port
    voisins_memo = memoire_voisins()       # nombre de voisins LLDP/CDP de chaque switch au passage précédent
    mac_releve = releves_mac()
    for x in demandes:
        dev = trouver(x)
        if not dev:
            print(f'{x} : introuvable dans LibreNMS')
            continue
        try:
            data = facade(dev)
        except Exception as err:
            print(f'{x} : {err}')
            continue
        nom = re.sub(r'[^A-Za-z0-9._-]', '_', data['switch']['nom'] or str(dev))
        data['switch']['mac'] = mac_releve.get(int(data['switch']['id'] or 0), '')   # dernier relevé des adresses MAC
        try:
            data['sante'] = sante(dev)
        except Exception as err:
            data['sante'] = dict(composants=[])
            print(f'{x} : santé des composants illisible : {err}')
        sa, sk = resume_sante(data['sante'])
        for pt in data['ports']:            # même règle que l'accueil pour « port à surveiller » (page du switch, fiche)
            pt['critique'] = critique(pt)
            pt['lent'] = lent(pt, data['switch'].get('modele'))
        tmp = f'{DOSSIER}/.{nom}.json'
        json.dump(data, open(tmp, 'w', encoding='utf-8'), ensure_ascii=False)
        os.replace(tmp, f'{DOSSIER}/{nom}.json')
        P, sw = data['ports'], data['switch']
        pour_carte.append((nom, str(sw['id']), [dict(nom=pt['nom'], court=pt['court'], etat=pt['etat'], vitesse=pt['vitesse'], util=pt['util'],
                                                     erreurs=pt['erreurs'], coupures=pt['coupures'], voisins=pt['voisins']) for pt in P]))
        d4 = debits.setdefault(entite_de(sw['nom'] or nom)[0], [0.0, 0.0, 0.0, 0.0])
        for pt in P:
            if pt['etat'] != 'up':
                continue
            d4[2] += pt['entree']; d4[3] += pt['sortie']
            if not str(pt['critique']).startswith('liaison') and (pt.get('appareils') or 0) <= MAX_APPAREILS:   # port d'accès : poste, serveur, borne…
                d4[0] += pt['entree']; d4[1] += pt['sortie']
        pour_vlans.append((sw['id'], nom, sw['nom'] or nom, P))
        for pt in P:
            if pt.get('description'):                # recherche de l'accueil dans les descriptions de ports
                descriptions.append([nom, sw['nom'] or nom, pt['court'], pt['id'], pt['description'][:120], pt['etat']])
            etats_ports[(nom, str(pt['id']))] = (pt['etat'], pt.get('poe'))
            liaison = any(voisin_reseau(v) for v in pt['voisins'])
            macs_voisins = [RC.mac_brute(v.get('port')) for v in pt['voisins'] if RE_MAC.match(v.get('port') or '')]
            for v in pt['voisins']:                 # appareils qui s'annoncent en LLDP par leur MAC : emplacement prouvé
                if RE_MAC.match(v.get('port') or ''):
                    lldp_lieux[RC.mac_brute(v['port'])] = dict(f=nom, sn=sw['nom'] or nom, p=pt['court'], pid=pt['id'], n=v.get('nom') or '',
                                                                x=len(macs_voisins))
            for a in pt.get('liste_appareils', []):
                lieu = dict(f=nom, sn=sw['nom'] or nom, p=pt['court'], pid=pt['id'])
                if a.get('mac'):
                    places[a['mac'].replace(':', '').lower()] = lieu
                if a.get('ip'):
                    places[a['ip']] = lieu
                tous_appareils.append(dict(n=a['nom'], i=a['ip'], m=a['mac'], t=a['type'], v=a.get('niveau', ''), r=a.get('preuve', ''),
                                           w=1 if a.get('wifi') else 0, c=a['constructeur'], s=nom, sn=sw['nom'] or nom, p=pt['court'],
                                           pid=pt['id'], d=pt['description'], _l=liaison, _n=pt.get('appareils') or 0))
        voisins_avant = voisins_memo.get(nom)
        voisins_memo[nom] = sum(len(pt['voisins']) for pt in P)
        resumes.append(dict(nom=sw['nom'] or nom, fichier=nom, id=sw['id'], mac=mac_releve.get(int(sw['id'] or 0), ''), modele=sw['modele'], ip=sw['ip'], lieu=sw['lieu'],
                            marque=sw['marque'], famille=sw['famille'], os=sw['os'], version=sw['version'],
                            joignable=sw['joignable'], ports=len(P), actifs=sum(1 for p in P if p['etat'] == 'up'),
                            erreurs=sum(1 for p in P if p['erreurs'] > 0), coupures=sum(p['coupures'] for p in P),
                            # détail pour les tuiles cliquables de l'accueil : [port, id, valeur, description, état(, raison si port critique)]
                            # [port, id, err/s, description, état, err entrée, err sortie, % des paquets, vitesse, duplex, branché sur, type, dBm]
                            pe=[[p['court'], p['id'], p['erreurs'], p['description'], p['etat'], p['err_in'], p['err_out'], p['taux_err'],
                                 p['vitesse'], p['duplex'], branche(p), p['genre'], p['dbm']] for p in P if p['erreurs'] > 0],
                            # ports coupés avec un débit d'erreurs figé au dernier relevé actif : [port, id, err/s, description, coupé depuis (s), branché sur]
                            pef=[[p['court'], p['id'], p['erreurs_avant'], p['description'], p['depuis'], branche(p)] for p in P if p['erreurs_avant'] > 0][:40],
                            # [port, id, coupures, description, état, raison, dernière coupure (Unix), état depuis (s), branché sur, type]
                            pc=[[p['court'], p['id'], p['coupures'], p['description'], p['etat'], critique(p), p.get('derniere_coupure'),
                                 p['depuis'], branche(p), p['genre']] for p in P if p['coupures'] > 0],
                            # ports libres (inactifs depuis LIBRE_JOURS jours au moins) : [port, id, jours, description, jamais vu actif, type]
                            pl=[[p['court'], p['id'], p['inactif'] // 86400, p['description'], p['jamais'], p['genre']]
                                for p in P if libre(p, LIBRE_JOURS)],
                            # switchs de bureau suspectés : [port, id, description, niveau, indice, nombre d'appareils]
                            sb=[[p['court'], p['id'], p['description'], (p['switch_bureau'] or {}).get('niveau', ''),
                                 (p['switch_bureau'] or {}).get('indice', ''), p.get('appareils') or 0] for p in P if p.get('switch_bureau')],
                            sa=sa, sk=sk, serie=sw.get('serie', ''),
                            # ports lents : [port, id, description, branché sur, duplex, type de port, type d'appareil, constructeur]
                            l10=[ligne_lente(p) for p in P if p.get('lent') == 10][:200],
                            l100=[ligne_lente(p) for p in P if p.get('lent') == 100][:400],
                            # voisins LLDP/CDP perdus d'un coup (lecture LLDP ratée par LibreNMS) : nombre au passage précédent
                            vp=voisins_avant if voisins_avant and voisins_avant >= 3 and not voisins_memo[nom] and sw['joignable'] else 0))
        if sys.stdout.isatty():
            print(f"{nom} : {len(data['ports'])} ports -> {DOSSIER}/{nom}.json")
        if '--poe' in sys.argv and not tous:
            from collections import Counter
            c = Counter(p['poe'] or 'sans PoE' for p in P)
            print(f"  PoE : {', '.join(f'{k} {v}' for k, v in sorted(c.items()))}")
            for p in P:
                if p['poe'] == 'alimente':
                    print(f"    {p['court']:<10} alimente un appareil  {p['description']}")
    resoudre_dns()
    sauver_arp()
    if tous:
        try:
            ecrire_reseaux()
        except Exception as err:
            print(f'liste des réseaux impossible : {err}')
    if tous:
        sauver_activite()
    if tous:
        try:
            etat_services()
        except Exception as err:
            print(f'état des services impossible : {err}')
    try:
        verif_ssl()
    except Exception as err:
        print(f'contrôle HTTPS impossible : {err}')
    try:
        sauvegarde()
    except Exception as err:
        print(f'sauvegarde impossible : {err}')
    if tous and resumes:
        bornes_sw, bornes = {}, None
        try:
            bornes_sw, bornes = ecrire_bornes(places, etats_ports, lldp_lieux)
        except Exception as err:
            print(f'bornes Wi-Fi impossibles : {err}')
        ecrire_index(resumes, bornes)
        try:
            ecrire_liaisons(pour_carte, resumes, bornes_sw)
        except Exception as err:
            print(f'carte des liaisons impossible : {err}')
        try:
            ecrire_trafic(debits)
        except Exception as err:
            print(f'historique du trafic impossible : {err}')
        try:
            ecrire_vlans(pour_vlans)
        except Exception as err:
            print(f'vue par VLAN impossible : {err}')
        sauver_voisins(voisins_memo)
        # index des appareils pour la recherche de l'accueil (nom, IP, adresse MAC -> switch et port) ; un appareil vu sur
        # plusieurs ports (port d'accès et liaisons montantes) n'est gardé qu'une fois, sur son port d'accès
        tous_appareils = dedoublonner(tous_appareils)
        json.dump(dict(genere=dt.datetime.now().isoformat(timespec='seconds'), appareils=tous_appareils, ports=descriptions),
                  open(f'{DOSSIER}/.appareils.json', 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
        os.replace(f'{DOSSIER}/.appareils.json', f'{DOSSIER}/appareils.json')
        if sys.stdout.isatty():
            print(f'{len(resumes)} switchs -> {PAGE}')


if __name__ == '__main__':
    main()
