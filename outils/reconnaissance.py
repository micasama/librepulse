"""reconnaissance.py - Supervision Réseau - type des appareils branchés sur les ports, avec le niveau de preuve.

Utilisé par la collecte (collecte_switchs.py) et par l'outil de contrôle (verifier_types.py). Rien n'est propre à une
organisation ici : les conventions de nommage d'un parc se déclarent dans la configuration (MOTIF_NOM) ou se valident
dans la page (Paramètres › Conventions de nommage), et les corrections à la main priment sur tout.

Niveaux de preuve, du plus fort au plus faible :
  manuel   : corrigé à la main dans la page (type et nom)
  certain  : suivi par LibreNMS (type déclaré), annoncé en LLDP (modèle, nom), nom d'hôte par défaut sans ambiguïté
             (MFP…, NPI…, SEP…, DESKTOP-…), motif de nommage validé, préfixe MAC de virtualisation, client Wi-Fi vu
             derrière une borne prouvée
  sûr      : constructeur qui ne fabrique que ce type d'appareil (Mitel, Axis, Ruckus, Toshiba TEC…)
  probable : constructeur qui fabrique plusieurs types d'appareils (HP Inc., Dell, Apple, Intel…) : type le plus courant
  à vérifier : le nom et le constructeur se contredisent (ancien enregistrement DNS sur une adresse réattribuée…)
  inconnu  : rien ne permet de conclure
"""
import re

# type -> (clé de la vignette, intitulé de la vignette) ; même liste dans web/js/13-groupes-vignettes.js et web/actions.php
TYPES = [('poste', 'ap_poste', 'Ordinateurs'), ('ordinateur portable', 'ap_portable', 'Ordinateurs portables'),
         ('téléphone', 'ap_telephone', 'Téléphones IP'), ('imprimante', 'ap_imprimante', 'Imprimantes'),
         ('caméra', 'ap_camera', 'Caméras'), ('borne Wi-Fi', 'ap_wifi', 'Bornes Wi-Fi branchées'), ('serveur', 'ap_serveur', 'Serveurs'),
         ('stockage', 'ap_stockage', 'Stockage'), ('machine virtuelle', 'ap_vm', 'Machines virtuelles'),
         ('automate / GTB', 'ap_gtb', 'Automates et GTB'), ('terminal de paiement', 'ap_paiement', 'Terminaux de paiement'),
         ("contrôle d'accès", 'ap_acces', "Contrôle d'accès"), ('audiovisuel', 'ap_av', 'Audiovisuel'), ('pare-feu', 'ap_parefeu', 'Pare-feu'),
         ('box / routeur opérateur', 'ap_box', 'Box et routeurs opérateur'), ('switch', 'ap_switch', 'Switchs vus sur les ports'),
         ('onduleur', 'ap_onduleur', 'Onduleurs'), ('mobile', 'ap_mobile', 'Mobiles et tablettes'), ('objet connecté', 'ap_iot', 'Objets connectés'),
         ('équipement de bureau', 'ap_bureautique', 'Équipements de bureau'), ('mini-PC / industriel', 'ap_industriel', 'Mini-PC et industriels'),
         ('carte de gestion', 'ap_gestion', 'Cartes de gestion'), ('contrôleur Wi-Fi', 'ap_controleur', 'Contrôleurs Wi-Fi'),
         ('équipement', 'ap_equipement', 'Autres équipements'), ('client Wi-Fi', 'ap_clients', 'Clients Wi-Fi'),
         ('appareil', 'ap_inconnu', 'Appareils non identifiés')]
NOMS_TYPES = [t for t, _, _ in TYPES]
NIVEAUX = ['manuel', 'certain', 'sûr', 'probable', 'à vérifier', 'inconnu']


def mots(*m):
    """Motif « mot entier » : 'oki' ne reconnaît pas « Nokia », 'canon' ne reconnaît pas « Canonical »."""
    return re.compile(r'(?<![a-z0-9])(' + '|'.join(m) + r')(?![a-z0-9])', re.I)


# constructeurs qui ne font que ce type d'appareil (niveau « sûr ») ; anciens noms, filiales et marques compris
SURS = [
    ('téléphone', mots(r'mitel\w*', r'aastra', r'ale international', r'alcatel[- ]lucent enterprise', r'polycom', r'yealink', r'snom',
                       r'avaya', r'grandstream', r'fanvil', r'gigaset', r'unify', r'siemens enterprise communications', r'htek', r'escene',
                       r'auerswald', r'spectralink', r'ascom', r'akuvox', r'2n telekomunikace')),
    ('caméra', mots(r'axis comm\w*', r'hikvision', r'dahua', r'hanwha', r'bosch security\w*', r'vivotek', r'mobotix', r'uniview',
                    r'avigilon', r'i-pro', r'milesight', r'ezviz', r'reolink', r'pelco', r'flir', r'point grey\w*')),
    ('imprimante', mots(r'canon', r'brother', r'ricoh', r'nashuatec', r'gestetner', r'lanier', r'savin', r'rex[- ]rotary', r'konica',
                        r'minolta', r'kyocera document', r'kyocera mita', r'utax', r'triumph[- ]adler', r'lexmark', r'xerox',
                        r'fujifilm business innovation', r'seiko epson', r'epson', r'sharp corp\w*', r'sharp manufacturing', r'toshiba tec',
                        r'tokyo electric', r'oki data', r'oki electric', r'okidata', r'olivetti', r'muratec', r'murata machinery',
                        r'zebra technologies', r'pantum', r'sato corp\w*', r'intermec', r'printronix', r'riso kagaku', r'star micronics', r'kpax')),
    ('borne Wi-Fi', mots(r'ruckus\w*', r'cisco meraki', r'mist systems')),
    ('onduleur', mots(r'american power conversion', r'apc', r'eaton', r'riello', r'socomec', r'vertiv', r'liebert', r'emerson network power',
                      r'cyberpower', r'cyber power', r'salicru', r'infosec communication')),
    ('machine virtuelle', mots(r'vmware', r'xensource', r'qemu', r'proxmox', r'nutanix', r'parallels', r'pcs systemtechnik', r'red hat')),
    ('serveur', mots(r'super micro', r'supermicro', r'inspur', r'tyan\w*')),
    ('stockage', mots(r'netapp', r'synology', r'qnap', r'pure storage', r'emc', r'dell emc', r'clariion', r'nimble storage', r'buffalo')),
    ('automate / GTB', mots(r'siemens ag', r'siemens switzerland', r'wago', r'phoenix contact', r'beckhoff', r'schneider electric industries',
                            r'moxa', r'sollae', r'lantronix', r'microchip', r'digi international', r'advantech', r'hms industrial', r'distech',
                            r'trend control', r'sauter', r'fr\. sauter', r'honeywell', r'johnson controls', r'wit s\.?a', r'sofrel', r'lacroix',
                            r'telemecanique\w*', r'toradex', r'weintek\w*', r'phytec\w*')),
    ('terminal de paiement', mots(r'ingenico\w*', r'verifone', r'worldline', r'pax technology')),
    ("contrôle d'accès", mots(r'salto systems', r'horoquartz', r'hid global', r'til technologies', r'stid', r'dormakaba', r'paxton',
                              r'commend\w*')),
    ('audiovisuel', mots(r'guangzhou shiyuan\w*', r'barco', r'extron\w*', r'crestron', r'amino communications', r'vidisys', r'iiyama',
                         r'kramer', r'logitech', r'kyocera display')),
    ('pare-feu', mots(r'stormshield', r'palo alto networks', r'sophos', r'watchguard', r'check point')),
    ('box / routeur opérateur', mots(r'askey', r'sagemcom', r'arcadyan', r'technicolor', r'sercomm\w*', r'altice labs', r'sfr', r'netis')),
    ('objet connecté', mots(r'espressif', r'tuya', r'allterco')),
    ('équipement de bureau', mots(r'pitney bowes', r'neopost', r'quadient')),
    ('mini-PC / industriel', mots(r'raspberry pi\w*', r'solidrun', r'dfi', r'jwipc\w*', r'jump industrielle\w*')),
    ('switch', mots(r'westermo\w*', r'hirschmann\w*', r'3com', r'ifotec')),
    ('mobile', mots(r'xiaomi', r'huawei device', r'oneplus', r'oppo', r'vivo mobile', r'motorola mobility', r'honor device', r'realme',
                    r'nothing technology', r'fairphone', r'tcl communication')),
]
# constructeurs qui fabriquent plusieurs types d'appareils : type le plus courant (niveau « probable ») ; l'ordre compte
PROBABLES = [
    ('serveur', mots(r'hewlett packard enterprise', r'broadcom\w*', r'celestica')),
    ('pare-feu', mots(r'fortinet')),
    ('poste', mots(r'hp inc', r'hewlett[- ]packard', r'hewlett', r'dell', r'lenovo', r'asustek', r'acer', r'fujitsu\w*', r'intel corp\w*',
                   r'realtek', r'micro-star', r'gigabyte', r'giga-byte', r'bizlink', r'liteon', r'lite-on', r'azurewave', r'hon hai', r'foxconn',
                   r'pegatron', r'wistron', r'quanta', r'compal', r'elitegroup', r'shuttle', r'getac', r'dynabook', r'toshiba client solutions',
                   r'panasonic', r'apple', r'microsoft corp\w*', r'samsung', r'cloud network technology', r'lcfc', r'inventec\w*', r'primax',
                   r'chongqing fugui', r'good way')),
    ('borne Wi-Fi', mots(r'aruba\w*', r'ubiquiti\w*', r'commscope', r'extreme networks')),
    ('switch', mots(r'tp-link', r'netgear', r'd-link', r'zyxel', r'tenda', r'cisco systems', r'procurve\w*', r'juniper', r'allied telesis',
                    r'h3c', r'new h3c', r'ruijie', r'edgecore', r'mikrotik')),
    ('caméra', mots(r'sony')),
    ('onduleur', mots(r'legrand')),
]
# noms d'hôte par défaut des fabricants (niveau « certain ») : valables dans n'importe quel parc
NOMS = [('imprimante', re.compile(r'^(mfp\d|npi[0-9a-f]{4}|brn[0-9a-f]{4}|brw[0-9a-f]{4}|rnp[0-9a-f]{4}|kmbt|km[0-9a-f]{6}|xrx[0-9a-f]{4}|'
                                  r'et[0-9a-f]{6}|imprimante|copieur|printer|print-)', re.I)),
        ('téléphone', re.compile(r'^(sep[0-9a-f]{12}|mitel|yealink|polycom|snom)', re.I)),
        ('caméra', re.compile(r'^(axis-[0-9a-f]{12}|hikvision|ipcam|camera|cam-)', re.I)),
        ('ordinateur portable', re.compile(r'^(laptop|notebook|macbook)', re.I)),
        ('poste', re.compile(r'^desktop-', re.I)),
        ('mobile', re.compile(r'^(iphone|ipad|android|galaxy|redmi|pixel-)', re.I))]
# ce qu'un voisin LLDP annonce de lui-même (nom, modèle) : niveau « certain »
LLDP = [('téléphone', re.compile(r'mitel|aastra|yealink|polycom|snom|avaya|ip ?phone|\bsip\b|grandstream', re.I)),
        ('caméra', re.compile(r'^axis|camera|hikvision|dahua', re.I)),
        ('borne Wi-Fi', re.compile(r'ruckus|access ?point|\bap\b|unifi|aruba ap', re.I)),
        ('imprimante', re.compile(r'printer|\bmfp\b|e-studio|imagerunner|bizhub', re.I))]
# préfixes MAC réservés aux machines virtuelles (Hyper-V, VMware, VirtualBox, KVM, Xen, Parallels)
PREFIXES_VM = ('00155d', '005056', '000c29', '000569', '001c14', '080027', '525400', '00163e', '001c42')
# types des équipements suivis par LibreNMS (devices.type)
TYPES_LIBRENMS = {'printer': 'imprimante', 'wireless': 'borne Wi-Fi', 'server': 'serveur', 'storage': 'stockage', 'power': 'onduleur',
                  'network': 'switch', 'firewall': 'pare-feu', 'management': 'carte de gestion', 'appliance': 'équipement',
                  'environment': 'automate / GTB', 'collaboration': 'téléphone'}


def mac_brute(mac):
    return re.sub(r'[^0-9a-f]', '', (mac or '').lower())


def aleatoire(mac):
    """Adresse MAC « locale » (bit 2 du premier octet) : aléatoire (mobile, poste récent) ou virtuelle."""
    m = mac_brute(mac)
    return len(m) == 12 and bool(int(m[:2], 16) & 2)


def forme(nom):
    """Forme d'un nom d'hôte : premier composant en minuscules, chiffres remplacés par # (MAIRIE26P02 -> mairie##p##)."""
    n = (nom or '').split('.')[0].strip().lower()
    return '' if not n or re.fullmatch(r'[\d-]+', n) else re.sub(r'\d', '#', n)[:40]


def motifs_conf(lignes):
    """Lignes MOTIF_NOM de la configuration (« pc-#### : poste ») -> {forme: type} ; types inconnus ignorés."""
    r = {}
    for l in lignes or []:
        if ':' in l:
            f, t = (x.strip() for x in l.rsplit(':', 1))
            if t in NOMS_TYPES and re.fullmatch(r'[a-z0-9#._-]{2,40}', f.lower()):
                r[f.lower()] = t
    return r


def constructeurs_conf(lignes):
    """Lignes CONSTRUCTEUR_TYPE (« Acme Imaging : imprimante ») -> [(type, motif)] ajoutées aux constructeurs « sûrs »."""
    r = []
    for l in lignes or []:
        if ':' in l:
            c, t = (x.strip() for x in l.rsplit(':', 1))
            if t in NOMS_TYPES and 2 <= len(c) <= 60:
                r.append((t, mots(re.escape(c.lower()))))
    return r


def type_constructeur(cons, extra=()):
    """(type, niveau) d'après le constructeur seul : 'sûr', 'probable' ou ('appareil', 'inconnu')."""
    for t, rx in list(extra) + SURS:
        if rx.search(cons or ''):
            return t, 'sûr'
    for t, rx in PROBABLES:
        if rx.search(cons or ''):
            return t, 'probable'
    return 'appareil', 'inconnu'


def classer(cons, nom, ip, mac, ctx):
    """(type, niveau, preuve) d'un appareil. ctx : dict avec, au besoin,
       manuels {mac: {'t', 'n'}}, librenms {ip: type}, lldp {mac brute: texte annoncé}, motifs {forme: type},
       extra [(type, motif)] (constructeurs ajoutés), client_wifi (bool : vu derrière une borne prouvée)."""
    m = mac_brute(mac)
    man = (ctx.get('manuels') or {}).get(m)
    if man and man.get('t') in NOMS_TYPES:
        return man['t'], 'manuel', 'corrigé à la main'
    t_cons, n_cons = type_constructeur(cons, ctx.get('extra') or ())
    lib = (ctx.get('librenms') or {}).get(ip or '')
    if lib:
        if lib == 'équipement' and n_cons == 'sûr':   # « appliance » de LibreNMS : trop vague, le constructeur précise
            return t_cons, 'certain', 'suivi par LibreNMS, précisé par le constructeur'
        return lib, 'certain', 'suivi par LibreNMS'
    l = (ctx.get('lldp') or {}).get(m)
    if l:
        for t, rx in LLDP:
            if rx.search(l):
                return t, 'certain', 'annoncé en LLDP : ' + l[:40]
    nom_court = (nom or '').split('.')[0]
    t_nom, pq = '', ''
    for t, rx in NOMS:
        if nom_court and rx.search(nom_court):
            t_nom, pq = t, "nom d'hôte du fabricant"
            break
    if not t_nom and (ctx.get('motifs') or {}).get(forme(nom)):
        t_nom, pq = ctx['motifs'][forme(nom)], f'motif de nommage {forme(nom)}'
    if t_nom:
        if n_cons == 'sûr' and t_cons != t_nom:      # le nom dit poste, la carte réseau dit automate : on ne tranche pas
            return t_cons, 'à vérifier', f'nom ({t_nom}) et constructeur ({t_cons}) en désaccord'
        return t_nom, 'certain', pq
    if m[:6] in PREFIXES_VM:
        return 'machine virtuelle', 'certain', 'préfixe MAC de virtualisation'
    if ctx.get('client_wifi'):
        return 'client Wi-Fi', 'certain', 'vu derrière une borne'
    if n_cons == 'sûr':
        return t_cons, 'sûr', 'constructeur'
    if aleatoire(m):
        return 'appareil', 'inconnu', 'adresse MAC locale (virtuelle ou aléatoire)'
    if n_cons == 'probable':
        return t_cons, 'probable', 'constructeur à plusieurs métiers'
    return 'appareil', 'inconnu', ''
