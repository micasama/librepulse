#!/usr/bin/env python3
# -*- coding: utf-8 -*-
# =====================================================================
# carte_switchs_bureau.py - Supervision Réseau - carte LibreNMS « Switchs de bureau - par site »
# micasama - licence GPL-3.0-or-later - réalisé avec assistance IA, à relire avant mise en production
#
# Carte rangée dans sa propre section du menu Cartes de LibreNMS : « Switchs de bureau ».
# Repère les petits switchs (non administrables ou non supervisés) branchés derrière un port d'accès,
# à partir des tables MAC (FDB) et des voisins LLDP que LibreNMS relève déjà, puis (re)construit
# la carte « Switchs de bureau - par site » : un switch supervisé à gauche (clic = sa fiche),
# un cadre par port suspect à droite, relié par un lien rattaché au port (trafic du port).
# La date de mise à jour est écrite en haut de la carte. La carte garde son numéro d'une fois sur l'autre.
#
# Niveaux :
#   Certain       : au moins 2 téléphones ou caméras sur le même port (LLDP ou constructeur), ou l'adresse
#                   d'un petit switch du commerce (TP-Link, Netgear, D-Link…) vue sur le port
#   Constructeurs : registre IEEE que LibreNMS tient à jour (table vendor_ouis, option mac_oui.enabled)
#   Très probable : au moins 5 adresses MAC, ou au moins 4 constructeurs différents
#   Possible      : 3 ou 4 adresses MAC d'au moins 2 constructeurs
# Écartés : liaisons (agrégats, ports 10G, Trk, description « interco / liaison / uplink »), bornes Wi-Fi
#           (description « borne / wifi »), ports à plus de 60 adresses (liaison), ports à un seul constructeur.
#
# Utilisation (compte librenms) :  carte_switchs_bureau.py            met la carte à jour
#                                  carte_switchs_bureau.py --apercu   affiche la liste sans rien modifier
# Cron : une fois par semaine (lundi 7 h 40). Sites : entités de la configuration (lignes ENTITE).
# Lecture seule sur les équipements. Écrit uniquement dans les tables custom_map* de LibreNMS
# et la liste etat/switchs_bureau.json (reprise par la page, et par Rapports Réseau s'il est installé).
# Résultat indicatif : chaque switch de bureau reste à vérifier sur place avant toute conclusion.
# =====================================================================
import datetime as dt, json, os, re, subprocess, sys

from commun import commande_mysql, entite_de, entites, env_db, etat

NOM_CARTE = 'Switchs de bureau - par site'
MENU = 'Switchs de bureau'          # section (menu) propre à cette carte dans LibreNMS
ANCIENS_NOMS = ['Réseau - Switchs de bureau']   # reprise de la carte si elle a été créée sous un ancien nom
JOURS = 7                     # adresses vues dans les N derniers jours
MAX_MAC = 60                  # au-delà : c'est une liaison, pas un bureau
# constructeurs (registre IEEE chargé par LibreNMS dans la table vendor_ouis)
RX_TEL = re.compile(r'mitel|alcatel|ale international|aastra|polycom|yealink|snom|avaya|grandstream', re.I)
RX_CAM = re.compile(r'axis comm|hikvision|dahua|hanwha|bosch security|vivotek|mobotix|sony', re.I)
RX_SWITCH = re.compile(r'tp-link|netgear|d-link|tenda|zyxel|edimax|trendnet|mercusys|cudy|level one|digitus', re.I)
MOTS_EXCLUS = re.compile(r'interco|liaison|uplink|borne|wifi|wi-fi|trk|lien ', re.I)
NIVEAUX = {'Certain': ('#C8E6C9', '#2E7D32'), 'Très probable': ('#FFECB3', '#BF9000'), 'Possible': ('#ECEFF1', '#78828C')}
ORDRE = {'Certain': 0, 'Très probable': 1, 'Possible': 2}


def mysql(args, entree=None):
    r = subprocess.run(commande_mysql() + args, input=entree, capture_output=True, text=True, env=env_db())
    if r.returncode:
        raise RuntimeError(r.stderr.strip())
    return r.stdout


def sql(req):
    return [[None if c == 'NULL' else c for c in l.split('\t')] for l in mysql(['-e', req]).splitlines()]


def q(v):
    if v is None:
        return 'NULL'
    return "'" + str(v).replace('\\', '\\\\').replace("'", "''") + "'"


def court(p):
    return p.replace('Ten-GigabitEthernet', 'XGE').replace('GigabitEthernet', 'GE') if not p.isdigit() else 'port ' + p


_OUI = None


def constructeur(mac):
    """Constructeur d'après le registre IEEE de LibreNMS (préfixe le plus long), 'aléatoire' ou 'inconnu'."""
    global _OUI
    if _OUI is None:
        try:
            _OUI = {o.lower(): v for o, v in sql('SELECT oui, vendor FROM vendor_ouis')}
        except Exception:
            _OUI = {}
    m = mac.lower()
    if len(m) >= 2 and m[1] in '26ae':
        return 'aléatoire'
    for n in (9, 7, 6):
        if m[:n] in _OUI:
            return _OUI[m[:n]]
    return 'inconnu'


def famille_cons(v):
    return re.sub(r'[^a-z0-9]', '', v.lower().split(' ')[0])[:12]


def site(nom):
    return entite_de(nom)[0]


RX_PORT_MAC = re.compile(r'^([0-9a-f]{2}[:-]){5}[0-9a-f]{2}$', re.I)


# ---------------------------------------------------------------- détection
def detecter():
    lignes = sql(f"""
SELECT d.device_id, d.sysName, IFNULL(lo.location,''), p.port_id, p.ifName, IFNULL(p.ifAlias,''),
       GROUP_CONCAT(DISTINCT f.mac_address)
FROM ports_fdb f JOIN ports p ON p.port_id=f.port_id JOIN devices d ON d.device_id=f.device_id
LEFT JOIN locations lo ON lo.id=d.location_id
WHERE d.type='network' AND d.disabled=0 AND f.updated_at > NOW() - INTERVAL {JOURS} DAY
  AND p.ifName NOT LIKE 'Bridge-Aggregation%' AND p.ifName NOT LIKE 'Trk%' AND p.ifName NOT LIKE 'Ten-Gigabit%'
  AND p.ifName NOT LIKE 'Vlan%' AND p.ifName NOT LIKE 'lo%'
  AND p.port_id NOT IN (SELECT local_port_id FROM links WHERE remote_device_id > 0)
GROUP BY p.port_id HAVING COUNT(DISTINCT f.mac_address) >= 3""")
    voisins = {}
    for pid, nom, port in sql("SELECT local_port_id, remote_hostname, remote_port FROM links WHERE remote_device_id IS NULL OR remote_device_id=0"):
        # un appareil final (téléphone, borne, caméra) annonce en général son adresse MAC comme port : ce n'est pas un switch
        terminal = bool(RX_PORT_MAC.match(port or '')) or bool(re.match(r'(mitel|axis|snc-|sep)', nom or '', re.I))
        voisins.setdefault(pid, []).append(((nom or '?'), terminal))
    res = []
    for dev, sysname, loc, pid, ifname, alias, macs in lignes:
        macs = [m for m in (macs or '').split(',') if m]
        if len(macs) > MAX_MAC or MOTS_EXCLUS.search(alias or ''):
            continue
        cons = [constructeur(m) for m in macs]
        ouis = {famille_cons(c) for c in cons}          # constructeurs distincts (HP = un seul, quels que soient ses préfixes)
        v = voisins.get(pid, [])
        tel = sum(1 for c in cons if RX_TEL.search(c))
        cam = sum(1 for c in cons if RX_CAM.search(c))
        mini = [c for c in cons if RX_SWITCH.search(c)]
        lldp_term = sum(1 for n, terminal in v if terminal)
        if len(ouis) < 2 and tel < 2 and cam < 2 and not mini:
            continue                                   # un seul constructeur : sans doute un seul appareil
        if mini:
            niv, ind = 'Certain', mini[0].split(' ')[0][:14] + ' vu sur le port'
        elif max(lldp_term, tel, cam) >= 2:
            niv = 'Certain'
            if cam >= 2 or sum(1 for n, _ in v if n.lower().startswith('axis')) >= 2:
                ind = f'{max(cam, lldp_term)} caméras'
            else:
                ind = f'{max(tel, lldp_term)} téléphones'
        elif len(macs) >= 5 or len(ouis) >= 4:
            niv, ind = 'Très probable', f'{len(ouis)} constructeurs'
        else:
            niv, ind = 'Possible', f'{len(ouis)} constructeurs'
        sw = [n for n, terminal in v if not terminal and not re.match(r'linux', n, re.I)]
        if sw:
            ind = 'LLDP : ' + sw[0][:18]
        res.append(dict(dev=dev, sw=sysname, loc='' if loc == 'Hangzhou, China' else loc, pid=pid, port=court(ifname),
                        alias=alias, nb=len(macs), niv=niv, ind=ind, site=site(sysname)))
    res.sort(key=lambda r: (r['site'], r['sw'], ORDRE[r['niv']], r['port']))
    return res


# ---------------------------------------------------------------- carte
COLW, X0, Y0, PAS = 400, 150, 250, 34


def noeud(var, dev, label, x, y, fond, bord, taille=13, gras_bord=2, texte='#1F2937'):
    return (f"INSERT INTO custom_map_nodes (custom_map_id,device_id,linked_custom_map_id,label,style,icon,image,node_image_id,"
            f"size,border_width,text_face,text_size,text_colour,colour_bg,colour_bdr,x_pos,y_pos,created_at,updated_at) VALUES "
            f"(@m,{dev or 'NULL'},NULL,{q(label[:50])},'box',NULL,'',NULL,25,{gras_bord},'arial',{taille},{q(texte)},{q(fond)},{q(bord)},"
            f"{int(x)},{int(y)},NOW(),NOW());\nSET {var} = LAST_INSERT_ID();")


def lien(a, b, pid, mx, my):
    return (f"INSERT INTO custom_map_edges (custom_map_id,custom_map_node1_id,custom_map_node2_id,port_id,reverse,style,showpct,"
            f"showbps,label,fixed_width,text_face,text_size,text_colour,text_align,mid_x,mid_y,created_at,updated_at) VALUES "
            f"(@m,{a},{b},{pid},0,'straight',1,0,'',NULL,'arial',10,'#343434','horizontal',{int(mx)},{int(my)},NOW(),NOW());")


def construire(res):
    maintenant = dt.datetime.now().strftime('%d/%m/%Y à %H:%M')
    sites = []
    for r in res:
        if r['site'] not in sites:
            sites.append(r['site'])
    ordre_sites = [e[0] for e in entites() if e[0] in sites]
    hauteur = Y0
    s = ['SET NAMES utf8mb4;', 'START TRANSACTION;',
         f"SET @m = (SELECT custom_map_id FROM custom_maps WHERE name IN ({','.join(q(n) for n in [NOM_CARTE] + ANCIENS_NOMS)}) ORDER BY name={q(NOM_CARTE)} DESC LIMIT 1);",
         f"UPDATE custom_maps SET name={q(NOM_CARTE)}, menu_group={q(MENU)} WHERE custom_map_id=@m;"]
    # création si la carte n'existe pas encore (reprend les réglages des cartes « Réseau »)
    s.append(f"""INSERT INTO custom_maps (name,width,height,node_align,reverse_arrows,edge_separation,legend_x,legend_y,legend_steps,
legend_font_size,legend_hide_invalid,legend_hide_overspeed,legend_colours,options,newnodeconfig,newedgeconfig,created_at,updated_at,
menu_group,background_type,background_data)
SELECT {q(NOM_CARTE)},'1900px','1200px',0,0,10,-1,-1,7,14,0,0,
'{{"-2": "#000000", "-1": "#E00000", "0": "#2E8B3E", "50": "#F2C200", "80": "#F08C00", "100": "#8E24AA"}}',
'{{"interaction":{{"dragNodes":false,"dragView":true,"zoomView":true}},"manipulation":{{"enabled":false}},"physics":{{"enabled":false}}}}',
'{{"borderWidth":1,"color":{{"border":"#2B7CE9","background":"#D2E5FF"}},"font":{{"color":"#343434","size":14,"face":"arial"}},"icon":[],"label":true,"shape":"box","size":25}}',
'{{"arrows":{{"to":{{"enabled":false}}}},"smooth":{{"type":"dynamic"}},"font":{{"color":"#343434","size":12,"face":"arial","align":"horizontal"}},"label":"xx%"}}',
NOW(),NOW(),{q(MENU)},'color','{{"color":"#FFFFFF"}}' FROM DUAL WHERE @m IS NULL;""")
    s.append(f"SET @m = (SELECT custom_map_id FROM custom_maps WHERE name={q(NOM_CARTE)} LIMIT 1);")
    s.append('DELETE FROM custom_map_edges WHERE custom_map_id=@m;')
    s.append('DELETE FROM custom_map_nodes WHERE custom_map_id=@m;')
    # en-tête : titre, date, légende (cadres sans bordure)
    s.append(noeud('@t1', None, 'Switchs de bureau probables', 260, 60, '#FFFFFF', '#FFFFFF', 22, 0, '#1F3864'))
    s.append(noeud('@t2', None, f'Mise à jour : {maintenant}', 260, 100, '#FFFFFF', '#FFFFFF', 15, 0, '#C00000'))
    s.append(noeud('@t3', None, f'{len(res)} ports suspects · tables MAC {JOURS} j', 260, 132, '#FFFFFF', '#FFFFFF', 12, 0, '#5A6473'))
    s.append(noeud('@t4', None, 'Détection réseau : à vérifier sur place', 260, 160, '#FFF3E0', '#E67800', 12, 1, '#B45000'))
    for k, (niv, (fond, bord)) in enumerate(NIVEAUX.items()):
        s.append(noeud(f'@lg{k}', None, niv, 640 + k * 150, 80, fond, bord, 13))
    s.append(noeud('@lg9', None, 'Clic : switch = sa fiche, lien = son port', 865, 125, '#FFFFFF', '#FFFFFF', 12, 0, '#5A6473'))
    n = 0
    for c, nom_site in enumerate(ordre_sites):
        x = X0 + c * COLW
        y = Y0
        lot = [r for r in res if r['site'] == nom_site]
        s.append(noeud(f'@s{c}', None, f'{nom_site} · {len(lot)} port{"s" if len(lot) > 1 else ""}', x + 80, y - 50,
                       '#1F3864', '#1F3864', 15, 2, '#FFFFFF'))
        switchs = []
        for r in lot:
            if r['sw'] not in switchs:
                switchs.append(r['sw'])
        for sw in switchs:
            ports = [r for r in lot if r['sw'] == sw]
            ysw = y + (len(ports) - 1) * PAS / 2
            lab = sw + (f" ({ports[0]['loc']})" if ports[0]['loc'] else '')
            s.append(noeud('@sw', ports[0]['dev'], lab, x, ysw, '#D2E5FF', '#2B7CE9', 12))
            for r in ports:
                fond, bord = NIVEAUX[r['niv']]
                n += 1
                s.append(noeud(f'@p', None, f"{r['port']} · {r['nb']} MAC · {r['ind']}", x + 215, y, fond, bord, 11))
                s.append(lien('@sw', '@p', r['pid'], x + 105, y))
                y += PAS
            y += 18
        hauteur = max(hauteur, y)
    larg = X0 + max(1, len(ordre_sites)) * COLW + 120
    s.append(f"UPDATE custom_maps SET width='{max(1500, larg)}px', height='{int(hauteur + 60)}px', updated_at=NOW() WHERE custom_map_id=@m;")
    s.append('COMMIT;')
    s.append("SELECT @m AS carte, (SELECT COUNT(*) FROM custom_map_nodes WHERE custom_map_id=@m) AS noeuds, "
             "(SELECT COUNT(*) FROM custom_map_edges WHERE custom_map_id=@m) AS liens;")
    return '\n'.join(s) + '\n'


def main():
    res = detecter()
    if '--apercu' in sys.argv:
        for r in res:
            print(f"{r['niv']:14} {r['site']:10} {r['sw']:30} {r['port']:10} {r['nb']:3} MAC  {r['ind']}  {r['alias']}")
        print(f'{len(res)} ports')
        return
    sortie = mysql([], construire(res))
    try:   # liste reprise par le bulletin de santé réseau (ports à switch de bureau suspecté)
        import json
        json.dump({'date': dt.datetime.now().isoformat(timespec='minutes'),
                   'ports': {str(r['pid']): {'switch': r['sw'], 'port': r['port'], 'niveau': r['niv'], 'indice': r['ind']} for r in res}},
                  open(etat('switchs_bureau.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    except Exception:
        pass
    print(f"{dt.datetime.now():%d/%m/%Y %H:%M} carte « {NOM_CARTE} » mise à jour : {len(res)} ports suspects - {sortie.strip()}")


if __name__ == '__main__':
    main()
