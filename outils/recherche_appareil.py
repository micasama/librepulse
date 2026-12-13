#!/usr/bin/env python3
# =====================================================================================================
# recherche_appareil.py - Supervision Réseau - pourquoi la recherche de la page ne trouve-t-elle pas un appareil ?
# micasama - licence GPL-3.0-or-later
# Suit le chemin que fait la page : nom -> IP (DNS) -> adresse MAC (tables ARP de LibreNMS) -> switch et port
# (tables MAC des switchs) -> index de recherche (donnees/appareils.json), et dit à quelle étape ça casse.
# Utilisation : sudo -u librenms /opt/supervision-reseau/outils/recherche_appareil.py <nom | IP | adresse MAC>
# Lecture seule : ne modifie rien.
# =====================================================================================================
"""Utilisation : recherche_appareil.py <nom de l'appareil | adresse IP | adresse MAC>"""
import json, os, re, socket, sys

sys.dont_write_bytecode = True   # pas de __pycache__ (souvent lancé en root)
import collecte_switchs as F     # noqa: E402  (mêmes réglages et mêmes fichiers que la collecte)
from commun import sql     # noqa: E402

q = F.q
if len(sys.argv) < 2:
    sys.exit(__doc__)
cle = sys.argv[1].strip()
ok = lambda m: print('  [OK]  ' + m)
ko = lambda m: print('  [!!]  ' + m)
info = lambda m: print('        ' + m)

print(f'\n=== Recherche de « {cle} » ===\n')
mac_h = re.sub(r'[^0-9a-f]', '', cle.lower())
ip = mac = None
if len(mac_h) == 12 and not re.fullmatch(r'[\d.]+', cle):
    mac = mac_h
elif re.fullmatch(r'\d+\.\d+\.\d+\.\d+', cle):
    ip = cle
else:
    print('1. Nom -> IP (DNS direct depuis ce serveur)')
    domaine = socket.getfqdn().partition('.')[2]          # domaine du serveur : essayé si le nom court ne répond pas
    try:
        ip = socket.gethostbyname(cle)
        ok(f'{cle} -> {ip}')
    except OSError:
        try:
            if not domaine:
                raise OSError
            ip = socket.gethostbyname(f'{cle}.{domaine}'); ok(f'{cle}.{domaine} -> {ip}')
        except OSError:
            ko('nom inconnu du DNS depuis ce serveur : essaie avec le nom complet, l\'IP ou l\'adresse MAC')
    if ip:
        try:
            inv = socket.gethostbyaddr(ip)[0]
            ok(f'DNS inverse de {ip} : {inv}  (c\'est ce nom que la page affiche et cherche)')
        except OSError:
            ko(f'pas de DNS inverse pour {ip} : la page ne connaîtra pas le nom, cherche par IP ou MAC')

if ip and not mac:
    print('\n2. IP -> adresse MAC (tables ARP relevées par LibreNMS : table ipv4_mac)')
    r = sql(f"SELECT a.mac_address, d.hostname, d.sysName FROM ipv4_mac a LEFT JOIN devices d ON d.device_id=a.device_id "
            f"WHERE a.ipv4_address={q(ip)}")
    if r:
        mac = r[0][0]
        ok(f'{ip} -> {mac}  (vue dans l\'ARP de : {", ".join(sorted({x[2] or x[1] or "?" for x in r}))})')
    else:
        try:
            C = json.load(open(F.CACHE_ARP, encoding='utf-8'))
            m = [k for k, e in C.items() if e[0] == ip]
        except Exception:
            m = []
        if m:
            mac = m[0]
            ok(f'{ip} -> {mac}  (absente du dernier relevé ARP, retrouvée dans la mémoire {F.CACHE_ARP})')
    if not mac:
        ko(f'{ip} absente de ipv4_mac : LibreNMS ne connaît pas l\'adresse MAC de cette IP.')
        res = re.sub(r'\.\d+$', '.', ip)
        n = sql(f"SELECT COUNT(*) FROM ipv4_mac WHERE ipv4_address LIKE {q(res + '%')}")[0][0]
        info(f'IP du même réseau ({res}x) connues dans ipv4_mac : {n}')
        info('Origine des tables ARP dans LibreNMS (équipements qui en fournissent) :')
        for d, nb in sql("SELECT COALESCE(d.sysName,d.hostname), COUNT(*) FROM ipv4_mac a JOIN devices d ON d.device_id=a.device_id "
                         "GROUP BY a.device_id ORDER BY 2 DESC LIMIT 12"):
            info(f'   {nb:>6}  {d}')
        info('Si le routeur de ce réseau (pare-feu, cœur de réseau) n\'apparaît pas, ou avec peu d\'entrées, c\'est la cause :')
        info('LibreNMS doit relever l\'ARP de l\'équipement qui route ce réseau (module arp-table).')

if mac:
    print('\n3. Adresse MAC -> switch et port (tables MAC des switchs : ports_fdb)')
    r = sql(f"SELECT COALESCE(d.sysName,d.hostname), p.ifName, f.port_id, f.updated_at FROM ports_fdb f "
            f"JOIN devices d ON d.device_id=f.device_id LEFT JOIN ports p ON p.port_id=f.port_id "
            f"WHERE f.mac_address={q(mac)} ORDER BY f.updated_at DESC")
    if not r:
        ko(f'{mac} vue sur aucun port de switch : PC éteint/en veille depuis plus de 7 jours, en Wi-Fi, '
           'ou derrière un équipement non relevé')
    for sw, port, pid, vu in r:
        n = int(sql(f"SELECT COUNT(DISTINCT mac_address) FROM ports_fdb WHERE port_id={int(pid)} "
                    "AND updated_at > NOW() - INTERVAL 7 DAY")[0][0])
        (ok if n <= F.MAX_APPAREILS else ko)(
            f'{sw} {port}  (vu {vu}, {n} MAC sur ce port)' +
            ('' if n <= F.MAX_APPAREILS else f' -> plus de {F.MAX_APPAREILS} MAC : port traité comme une liaison, '
                                              'appareils non détaillés (c\'est normal pour un lien entre switchs)'))
    if r:
        info('Le PC est au port où il y a le moins de MAC (les autres sont les liaisons vers lui).')

print('\n4. Index de recherche de la page (donnees/appareils.json)')
try:
    A = json.load(open(f'{F.DOSSIER}/appareils.json', encoding='utf-8'))
    info(f'généré le {A.get("genere")}, {len(A["appareils"])} appareils')
    t = cle.lower(); tc = re.sub(r'[:.\-]', '', t)
    R = [a for a in A['appareils'] if t in ' '.join(str(a.get(k) or '') for k in 'nict').lower()
         or (mac and (a.get('m') or '').replace(':', '') == mac) or (len(tc) >= 4 and tc in (a.get('m') or '').replace(':', ''))]
    if R:
        for a in R[:5]:
            ok(f'trouvé : {a.get("n") or "(sans nom)"} {a.get("i")} {a.get("m")} -> {a.get("sn")} port {a.get("p")}')
    else:
        ko('absent de l\'index')
except Exception as e:
    ko(f'index illisible : {e}  (la collecte « collecte_switchs.py --tous » tourne-t-elle ?)')
print()
