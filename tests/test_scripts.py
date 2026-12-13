"""test_scripts.py - Supervision Réseau - tests des outils sans base de données ni navigateur (python3 seul).

Syntaxe de tous les fichiers, cohérence des versions, configuration (entités, compte de base), découpage des noms de ports,
détection des marques, ports critiques. Lancé par lancer_tests.sh (et par installer.sh avant toute installation).
"""
import glob
import json
import time
import importlib
import os
import re
import shutil
import subprocess
import sys
import tempfile
import unittest

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from outils_test import ARCHIVE, OUTILS, WEB  # noqa: E402

sys.path.insert(0, OUTILS)


def charger(conf='', base=None):
    """commun.py et collecte_switchs.py rechargés sur un faux serveur (configuration donnée, aucune base de données)."""
    t = tempfile.mkdtemp(prefix='sw-mod-')
    open(os.path.join(t, '.env'), 'w').write('DB_HOST=127.0.0.9\nDB_USERNAME=librenms\nDB_PASSWORD=dupont\nDB_DATABASE=x\nAPP_URL=https://librenms.exemple.fr\n')
    open(os.path.join(t, 'supervision.conf'), 'w', encoding='utf-8').write(conf)
    os.environ.update(LIBRENMS_DIR=t, SUPERVISION_CONF=os.path.join(t, 'supervision.conf'),
                      SUPERVISION_BASE=base or os.path.join(t, 'absent.conf'), SUPERVISION_ETAT=os.path.join(t, 'etat'))
    for m in ('commun', 'collecte_switchs'):
        sys.modules.pop(m, None)
    return importlib.import_module('commun'), importlib.import_module('collecte_switchs')


class Syntaxe(unittest.TestCase):
    def test_python(self):
        for f in glob.glob(os.path.join(ARCHIVE, '**', '*.py'), recursive=True):
            with self.subTest(f=os.path.relpath(f, ARCHIVE)):
                with open(f, encoding='utf-8') as fh:
                    compile(fh.read(), f, 'exec')

    def test_shell(self):
        for f in glob.glob(os.path.join(ARCHIVE, '**', '*.sh'), recursive=True):
            with self.subTest(f=os.path.relpath(f, ARCHIVE)):
                r = subprocess.run(['bash', '-n', f], capture_output=True, text=True)
                self.assertEqual(r.returncode, 0, r.stderr)

    def test_php(self):
        if not shutil.which('php'):
            self.skipTest('php absent')
        for f in glob.glob(os.path.join(ARCHIVE, '**', '*.php'), recursive=True):
            with self.subTest(f=os.path.relpath(f, ARCHIVE)):
                r = subprocess.run(['php', '-l', f], capture_output=True, text=True)
                self.assertEqual(r.returncode, 0, r.stdout + r.stderr)


def lire(*chemin):
    with open(os.path.join(*chemin), encoding='utf-8') as f:
        return f.read()


class Versions(unittest.TestCase):
    def test_meme_version_partout(self):
        py = re.search(r"^VERSION = '([\d.]+)'", lire(OUTILS, 'commun.py'), re.M).group(1)
        js = re.search(r"const VERSION = '([\d.]+)'", lire(WEB, 'js', '01-commun.js')).group(1)
        page = lire(WEB, 'supervision.html')
        liens = re.findall(r'(?:src|href)="((?:css|js)/[^"?]+)\?v=([\d.]+)"', page)
        modules = ['css/' + f for f in sorted(os.listdir(os.path.join(WEB, 'css')))] + ['js/' + f for f in sorted(os.listdir(os.path.join(WEB, 'js')))]
        self.assertEqual([l[0] for l in liens], modules, 'la page charge chaque module, dans l\'ordre de son numéro')
        self.assertEqual({l[1] for l in liens}, {py}, 'chaque module est appelé avec ?v=<version> (cache du navigateur)')
        self.assertNotIn('<script>', page, 'plus de script dans la page : tout est dans web/js/')
        php = re.search(r'Supervision Réseau v([\d.]+)', lire(WEB, 'actions.php')).group(1)
        self.assertEqual(py, js, 'web/js/01-commun.js doit porter la même version que outils/commun.py')
        self.assertEqual(py, php, 'web/actions.php doit porter la même version que outils/commun.py')
        self.assertTrue(f'## {py}' in lire(ARCHIVE, 'CHANGELOG.md'), f'version {py} absente de CHANGELOG.md')


class Configuration(unittest.TestCase):
    def test_sans_configuration(self):
        C, F = charger('')
        self.assertEqual([e[0] for e in C.entites()], ['Réseau'], 'sans configuration : une seule entité')
        self.assertEqual(C.organisation(), 'Supervision Réseau')
        self.assertEqual(C.url_librenms(), 'https://librenms.exemple.fr', 'adresse reprise de APP_URL')

    def test_entites(self):
        C, F = charger('ENTITE = Écoles ; ecole ; Groupes scolaires ; i_ecole\nENTITE = Sports ; piscine|stade ; Sports ; i_sport\n'
                       'ENTITE = Cassée ; ([ ; x ; site\n')
        self.assertEqual([e[0] for e in C.entites()], ['Écoles', 'Sports', 'Autres'], 'motif invalide ignoré, entité finale ajoutée')
        self.assertEqual(C.entite_de('sw-ecole-jaures')[0], 'Écoles')
        self.assertEqual(C.entite_de('SW-PISCINE')[0], 'Sports')
        self.assertEqual(C.entite_de('coeur-1')[0], 'Autres')
        self.assertEqual(C.entites()[0][2:], ('Groupes scolaires', 'i_ecole'))

    def test_reglages(self):
        C, F = charger('ORGANISATION = Ville fictive\nLIBRENMS_URL = https://nms.exemple.fr/\nMOTS_CRITIQUES = baie|serveur\nVOISINS_NON_RESEAU = sep|cam\n')
        self.assertEqual(C.organisation(), 'Ville fictive')
        self.assertEqual(C.url_librenms(), 'https://nms.exemple.fr')
        self.assertTrue(F.MOTS_CRITIQUES.search('Baie principale') and not F.MOTS_CRITIQUES.search('interco'))
        self.assertTrue(F.NON_RESEAU.match('CAM-entree'))

    def test_compte_base(self):
        conf = tempfile.mktemp(suffix='.conf')
        with open(conf, 'w') as f:
            f.write('# commentaire\nDB_USERNAME=supervision\nDB_PASSWORD=Abc123\nDB_HOST=ailleurs\n')
        C, F = charger('', conf)
        self.assertEqual((C.E['DB_USERNAME'], C.E['DB_PASSWORD']), ('supervision', 'Abc123'))
        self.assertEqual(C.E['DB_HOST'], '127.0.0.9', 'le fichier ne doit changer que le compte, pas le serveur')
        self.assertEqual(C.env_db().get('MYSQL_PWD'), 'Abc123', 'mot de passe passé par MYSQL_PWD')
        with open(conf, 'w') as f:
            f.write('DB_USERNAME=supervision\n')
        C, F = charger('', conf)
        self.assertEqual(C.E['DB_USERNAME'], 'librenms', 'fichier incomplet : compte de LibreNMS')

    def test_exemple_de_configuration(self):
        t = lire(ARCHIVE, 'config', 'supervision.conf.exemple')
        cles = set(re.findall(r'(?m)^([A-Z_]+) *=', t))
        for k in ('ORGANISATION', 'LIBRENMS_DIR', 'ENTITE', 'POE'):
            self.assertIn(k, cles)
        utilisees = set()
        for f in glob.glob(os.path.join(OUTILS, '**', '*.py'), recursive=True):
            utilisees |= set(re.findall(r"CONF(?:\.get)?\(?\[?'([A-Z_]+)'", lire(f)))
        self.assertEqual(utilisees - cles, set(), 'clés lues par les outils mais absentes de l\'exemple de configuration')


class PortsLibres(unittest.TestCase):
    def test_inactivite(self):
        C, F = charger('')
        F._ACT = {}
        t, j = 1_800_000_000, 86400
        self.assertEqual(F.inactivite(1, True, None, 100 * j, None, t), (0, False), 'port actif')
        self.assertEqual(F.inactivite(1, False, None, 100 * j, None, t + 40 * j), (40 * j, False), 'vu actif il y a 40 jours (mémoire)')
        self.assertEqual(F.inactivite(2, False, None, 100 * j, None, t), (100 * j, True), 'jamais vu actif : au moins depuis le démarrage')
        self.assertEqual(F.inactivite(2, False, None, 1 * j, None, t + 10 * j), (110 * j, True), 'redémarrage du switch : le suivi est gardé')
        self.assertEqual(F.inactivite(3, False, 5 * j, 100 * j, None, t), (5 * j, False), 'dernier changement d\'état (LibreNMS)')
        self.assertEqual(F.inactivite(5, False, 0, 100 * j, None, t), (0, False), 'vient de tomber : actif il y a un instant')
        self.assertEqual(F.inactivite(4, False, None, 2 * j, t - 70 * j, t), (70 * j, False), 'dernière coupure du journal des événements')
        p = dict(etat='down', genre='rj45', voisins=[], inactif=40 * j)
        self.assertTrue(F.libre(p, 30)); self.assertFalse(F.libre(p, 90))
        self.assertFalse(F.libre({**p, 'voisins': [{'nom': 'coeur'}]}, 30), 'liaison : jamais libre')
        self.assertFalse(F.libre({**p, 'etat': 'up'}, 30))


class PoE(unittest.TestCase):
    def test_lecture_lnms(self):
        C, F = charger('')
        sortie = '''10.98.0.17:
+-------------------------------+-------+
| OID                           | Value |
+-------------------------------+-------+
| 1.3.6.1.2.1.105.1.1.1.6.1.1   | 2     |
| .1.3.6.1.2.1.105.1.1.1.6.4.2  | 3     |
| 1.3.6.1.2.1.105.1.1.1.6.1.65  | deliveringPower(3) |
| 1.3.6.1.2.1.105.1.1.1.6.1.4   | 4     |
| 1.3.6.1.2.1.105.1.1.1.6.1.5   | 1     |
+-------------------------------+-------+'''
        self.assertEqual(F.poe_lire(sortie), {'1': 'pret', '2': 'alimente', '65': 'alimente', '4': 'defaut', '5': 'desactive'})
        self.assertEqual(F.poe_lire('SNMP command failed!\nTimeout: No Response from udp:x:161'), {})

    def test_dns_par_reseau(self):
        sys.path.insert(0, os.path.join(ARCHIVE, 'outils'))
        import socket as so, struct as st, threading
        import dns_reseaux as D
        noms = {'7.0.98.10.in-addr.arpa': 'poste-accueil.interne.exemple.fr', '8.0.98.10.in-addr.arpa': 'syn-010-098-000-008',
                '4.0.98.10.in-addr.arpa': 'x<script>.exemple'}
        srv = so.socket(so.AF_INET, so.SOCK_DGRAM); srv.bind(('127.0.0.1', 0)); port = srv.getsockname()[1]
        def repondre():
            while True:
                try:
                    q, a = srv.recvfrom(512)
                except OSError:
                    return
                ident = q[:2]; nom, pos = D._nom_dns(q, 12); fin = pos + 4
                if nom.startswith('9.'):                     # ne répond pas
                    continue
                if nom.startswith('6.'):                     # réponse piégée : pointeur vers l'en-tête
                    srv.sendto(ident + st.pack('>HHHHH', 0x8180, 1, 1, 0, 0) + q[12:fin] + b'\xc0\x0c' + st.pack('>HHIH', 12, 1, 60, 2) + b'\xc0\x00', a); continue
                if nom in noms:
                    rd = b''.join(bytes([len(e)]) + e.encode() for e in noms[nom].split('.')) + b'\x00'
                    srv.sendto(ident + st.pack('>HHHHH', 0x8180, 1, 1, 0, 0) + q[12:fin] + b'\xc0\x0c' + st.pack('>HHIH', 12, 1, 60, len(rd)) + rd, a)
                else:
                    srv.sendto(ident + st.pack('>HHHHH', 0x8183, 1, 0, 0, 0) + q[12:fin], a)
        threading.Thread(target=repondre, daemon=True).start()
        try:
            self.assertEqual(D.requete_ptr('10.98.0.7', '127.0.0.1', port=port), 'poste-accueil.interne.exemple.fr')
            self.assertEqual(D.requete_ptr('10.98.0.8', '127.0.0.1', port=port), 'syn-010-098-000-008')
            self.assertEqual(D.requete_ptr('10.98.0.5', '127.0.0.1', port=port), '', 'nom inexistant')
            self.assertIsNone(D.requete_ptr('10.98.0.9', '127.0.0.1', delai=0.3, port=port), 'pas de réponse')
            for _ in range(40):          # l'identifiant de la question est aléatoire : on repasse plusieurs fois
                self.assertIsNone(D.requete_ptr('10.98.0.6', '127.0.0.1', port=port), 'réponse piégée (pointeur vers l\'en-tête) refusée')
            self.assertEqual(D.requete_ptr('10.98.0.4', '127.0.0.1', port=port), '', 'nom avec des caractères interdits : ignoré')
            self.assertIsNone(D.requete_ptr('10.98.0.7; rm -rf /', '127.0.0.1', port=port))
            # réplicas : le premier ne répond pas (rien n'écoute sur 127.0.0.3), le réplica répond
            self.assertEqual(D.requete_ptr_serveur('10.98.0.7', {'ip': '127.0.0.3', 'secours': ['127.0.0.1']}, delai=0.5, port=port),
                             ('poste-accueil.interne.exemple.fr', '127.0.0.1'))
            self.assertEqual(D.requete_ptr_serveur('10.98.0.7', {'ip': '127.0.0.3', 'secours': ['127.0.0.4']}, delai=0.3, port=port), (None, ''))
        finally:
            srv.close()
        for nom, ip in (('syn-010-098-000-018', '10.98.0.18'), ('ip-10-98-0-1.ec2.internal', '10.98.0.1'), ('18.0.98.10.in-addr.arpa', '10.98.0.18'),
                        ('host010098000007', '10.98.0.7'), ('10-98-0-7.dyn', '10.98.0.7')):
            self.assertTrue(D.nom_fabrique(nom, ip), nom)
        for nom, ip in (('poste-accueil-2', '10.98.0.33'), ('poste-12', '10.98.0.12'), ('sw-10-98', '10.98.0.1'), ('', '10.98.0.1')):
            self.assertFalse(D.nom_fabrique(nom, ip), nom)
        t = tempfile.mkdtemp(); f = os.path.join(t, 'dns.json')
        json.dump({'serveurs': [{'ip': '10.98.0.53', 'nom': 'DC 1<script>', 'secours': ['10.98.0.63', '10.98.0.53', 'x', '10.98.0.63', '10.98.0.64', '10.98.0.65', '10.98.0.66']}, {'ip': '10.98.0.54', 'nom': 'AD2'}, {'ip': 'pas une ip'}, {'ip': '10.98.0.53'}],
                   'reseaux': {'10.98.0.0/16': '10.98.0.53', '10.98.7.0/24': '10.98.0.54', '10.99.0.0/24': '10.98.9.9', 'x': '10.98.0.53'}}, open(f, 'w'))
        c = D.charger_config(f)
        self.assertEqual([s['ip'] for s in c['serveurs']], ['10.98.0.53', '10.98.0.54'])
        self.assertEqual(c['serveurs'][0]['secours'], ['10.98.0.63'], 'réplicas : les 3 premiers, contrôlés, sans doublon ni le principal (comme actions.php)')
        self.assertEqual(D.Attribution(c).fiche('10.98.0.53')['secours'], ['10.98.0.63'])
        self.assertEqual(c['reseaux'], {'10.98.0.0/16': '10.98.0.53', '10.98.7.0/24': '10.98.0.54'}, 'serveur non déclaré ou réseau invalide : ignorés')
        A = D.Attribution(c)
        self.assertEqual(A.serveur('10.98.7.20'), '10.98.0.54', 'le réseau le plus précis l\'emporte')
        self.assertEqual(A.serveur('10.98.3.1'), '10.98.0.53')
        self.assertEqual(A.serveur('10.99.250.1'), '')
        self.assertEqual(D.charger_config(os.path.join(t, 'absent.json')), {'serveurs': [], 'reseaux': {}})

    def test_reconnaissance(self):
        sys.path.insert(0, OUTILS)
        import reconnaissance as RC
        essais = {'Tokyo Electric Co.,Ltd': ('imprimante', 'sûr'), 'Toshiba TEC Corporation Inc': ('imprimante', 'sûr'),
                  'FUJIFILM Business Innovation Corp.': ('imprimante', 'sûr'), 'Seiko Epson Corporation': ('imprimante', 'sûr'),
                  'Mitel Networks Corporation': ('téléphone', 'sûr'), 'Axis Communications AB': ('caméra', 'sûr'),
                  'Ruckus Wireless': ('borne Wi-Fi', 'sûr'), 'Wit S.A.': ('automate / GTB', 'sûr'), 'Ingenico Terminals Sas': ('terminal de paiement', 'sûr'),
                  'Salto Systems S.L.': ("contrôle d'accès", 'sûr'), 'Guangzhou Shiyuan Electronic Technology': ('audiovisuel', 'sûr'),
                  'Stormshield': ('pare-feu', 'sûr'), 'Hewlett Packard Enterprise': ('serveur', 'probable'), 'HP Inc.': ('poste', 'probable'),
                  'Dell Inc.': ('poste', 'probable'), 'Apple, Inc.': ('poste', 'probable'),
                  # mots entiers : pas de faux positif ; constructeurs à plusieurs métiers sans règle : inconnus
                  'Nokia Corporation': ('appareil', 'inconnu'), 'Rokid Corporation': ('appareil', 'inconnu'), 'Canonical Ltd': ('appareil', 'inconnu'),
                  'Kyocera Corporation': ('appareil', 'inconnu'), 'Murata Manufacturing Co., Ltd.': ('appareil', 'inconnu'),
                  'Huawei Technologies Co.,Ltd': ('appareil', 'inconnu')}
        for c, attendu in essais.items():
            self.assertEqual(RC.classer(c, '', '', '00:11:22:33:44:55', {})[:2], attendu, c)
        ctx = dict(motifs=RC.motifs_conf(['pc-#### : poste', 'xx : inconnu', 'imp-## : imprimante']), extra=RC.constructeurs_conf(['Acme Imaging : imprimante']))
        self.assertEqual(ctx['motifs'], {'pc-####': 'poste', 'imp-##': 'imprimante'}, 'motifs de la configuration, types inconnus ignorés')
        self.assertEqual(RC.classer('Intel Corporate', 'PC-0042.exemple.fr', '', '001122334455', ctx)[:2], ('poste', 'certain'))
        self.assertEqual(RC.classer('Acme Imaging Ltd', '', '', '001122334455', ctx)[:2], ('imprimante', 'sûr'), 'constructeur ajouté')
        t, v, r = RC.classer('Fr. Sauter AG', 'pc-0016', '', '001122334455', ctx)
        self.assertEqual((t, v), ('automate / GTB', 'à vérifier'), 'nom et constructeur en désaccord : jamais certain'); self.assertIn('désaccord', r)
        self.assertEqual(RC.classer('', 'MFP15722377', '', '001122334455', {})[:2], ('imprimante', 'certain'))
        self.assertEqual(RC.classer('', 'DESKTOP-4KQ1', '', '001122334455', {})[:2], ('poste', 'certain'))
        self.assertEqual(RC.classer('', 'LAPTOP-7G2K', '', '001122334455', {})[:2], ('ordinateur portable', 'certain'))
        ctx_p = dict(motifs=RC.motifs_conf(['nb#### : ordinateur portable']))
        self.assertEqual(RC.classer('Dell Inc.', 'NB0042', '', '001122334455', ctx_p)[:2], ('ordinateur portable', 'certain'),
                         'convention de nommage des portables')
        self.assertEqual(RC.classer('Microsoft Corporation', '', '', '00:15:5d:01:02:03', {})[:2], ('machine virtuelle', 'certain'))
        self.assertEqual(RC.classer('', '', '', 'da:a1:19:00:00:11', {})[:2], ('appareil', 'inconnu'), 'adresse locale : pas un mobile')
        self.assertEqual(RC.classer('', '', '', 'da:a1:19:00:00:11', dict(client_wifi=True))[:2], ('client Wi-Fi', 'certain'))
        self.assertEqual(RC.classer('Intel Corporate', '', '', '001122334455', dict(client_wifi=True))[0], 'client Wi-Fi')
        self.assertEqual(RC.classer('Ruckus Wireless', '', '10.98.40.1', '001122334455', dict(librenms={'10.98.40.1': 'borne Wi-Fi'}))[:2], ('borne Wi-Fi', 'certain'))
        self.assertEqual(RC.classer('Sollae Systems Co., Ltd.', '', '10.98.1.5', '001122334455', dict(librenms={'10.98.1.5': 'équipement'}))[:2],
                         ('automate / GTB', 'certain'), '« appliance » précisé par le constructeur')
        self.assertEqual(RC.classer('Fictif', '', '', '00:11:22:33:44:55', dict(lldp={'001122334455': 'Mitel 6920 SIP'}))[:2], ('téléphone', 'certain'))
        self.assertEqual(RC.classer('Dell Inc.', 'x', '', '00:11:22:33:44:55', dict(manuels={'001122334455': {'t': 'serveur', 'n': 'srv'}}))[:2], ('serveur', 'manuel'))
        self.assertEqual(RC.forme('MAIRIE26P02.exemple.fr'), 'mairie##p##'); self.assertEqual(RC.forme('10-98-1-2'), '')
        # même liste de types dans les trois langages
        js = open(os.path.join(WEB, 'js', '01-commun.js'), encoding='utf-8').read()
        js_types = re.findall(r"\[('[^']*'|\"[^\"]*\"), '(ap_[a-z]+)', ", js)
        self.assertEqual([(t.strip("'\""), k) for t, k in js_types], [(t, k) for t, k, _ in RC.TYPES], 'TYPES_APPAREILS (01-commun.js)')
        php = open(os.path.join(WEB, 'actions.php'), encoding='utf-8').read()
        self.assertEqual(re.findall(r"'(ap_[a-z]+)'", php.split('const CLES_APPAREILS')[1].split(';')[0]), [k for _, k, _ in RC.TYPES], 'actions.php')

    def test_dedoublonner_et_voisins(self):
        C, F = charger('')
        A = [dict(m='aa', p='XGE1/0/25', _l=True, _n=20), dict(m='aa', p='GE1/0/11', _l=False, _n=2), dict(m='aa', p='GE1/0/9', _l=False, _n=5),
             dict(m='bb', p='GE1/0/3', _l=False, _n=1)]
        R = {a['m']: a for a in F.dedoublonner(A)}
        self.assertEqual((len(R), R['aa']['p']), (2, 'GE1/0/11'), 'gardé une fois, sur son port d\'accès')
        self.assertNotIn('_l', R['aa'])
        self.assertFalse(F.voisin_reseau(dict(nom='borne-1', port='c8:a6:08:2d:59:20')), 'port annoncé = adresse MAC : appareil final')
        self.assertTrue(F.voisin_reseau(dict(nom='sw-coeur', port='Ten-GigabitEthernet1/0/27')))
        self.assertTrue(F.voisin_reseau(dict(nom='mitel', port='x', id='12')), 'suivi par LibreNMS : réseau')

    def test_bornes_wifi(self):
        C, F = charger('')
        os.makedirs(F.DOSSIER, exist_ok=True); os.makedirs(os.path.dirname(F.BORNES_LIEUX), exist_ok=True)
        requetes = []
        def sql(r):
            requetes.append(r)
            if "type='wireless' AND os='ping'" in r:
                return [['31', '10.98.40.1', '10.98.40.1', '', '1', ''],            # en ligne, trouvée par son adresse MAC
                        ['32', '10.98.40.2', 'borne-hall', '', '0', 'icmp'],         # hors ligne, emplacement retenu d'un passage précédent
                        ['33', '10.98.40.3', '10.98.40.3', '<img src=x>', '0', 'icmp']]  # hors ligne, emplacement inconnu
            if 'up_again IS NULL' in r:
                return [['32', '1765500000']]
            if 'INTERVAL 1 DAY' in r:
                return [['32', '4']]
            return []
        F.sql = sql
        F.cols = lambda tb: {'devices': {'type', 'os', 'display', 'status_reason', 'ignore'},
                             'device_outages': {'device_id', 'going_down', 'up_again'}}.get(tb, set())
        F._ARP = {'aabbccddee01': ['10.98.40.1', time.time()]}
        F._DNS = {}
        json.dump({'10.98.40.2': ['sw-b', 'sw-b', 'GE1/0/7', 7, 1765000000]}, open(F.BORNES_LIEUX, 'w'))
        places = {'aabbccddee01': dict(f='sw-a', sn='sw-a', p='GE1/0/3', pid=3)}
        etats = {('sw-a', '3'): ('up', 'alimente'), ('sw-b', '7'): ('down', 'pret')}
        par_sw, resume = F.ecrire_bornes(places, etats)
        self.assertEqual(resume, [3, 2, 1], 'bornes, hors ligne, sans emplacement')
        self.assertEqual(par_sw, {'sw-a': [1, 0], 'sw-b': [1, 1]})
        B = {b['i']: b for b in json.load(open(os.path.join(F.DOSSIER, 'bornes.json')))['bornes']}
        self.assertEqual((B['10.98.40.1']['f'], B['10.98.40.1']['p'], B['10.98.40.1']['e'], B['10.98.40.1']['poe'], B['10.98.40.1']['j']),
                         ('sw-a', 'GE1/0/3', 'up', 'alimente', True))
        b = B['10.98.40.2']
        self.assertEqual((b['n'], b['f'], b['e'], b['poe'], b['d'], b['c'], b['vu']), ('borne-hall', 'sw-b', 'down', 'pret', 1765500000, 4, 1765000000),
                         'hors ligne : dernier emplacement connu, état actuel du port, depuis quand, coupures 24 h')
        self.assertNotIn('f', B['10.98.40.3'])
        self.assertEqual(B['10.98.40.3']['n'], '<img src=x>', 'nom affiché tel quel (échappé par la page)')
        self.assertEqual(json.load(open(F.BORNES_LIEUX))['10.98.40.1'][:4], ['sw-a', 'sw-a', 'GE1/0/3', 3], 'emplacement retenu')
        # jamais un équipement en ping seul parmi les switchs
        self.assertIn("COALESCE(os,'')<>'ping'", F.filtre_switchs())
        F.cols = lambda tb: {'devices': {'type'}}.get(tb, set())
        self.assertNotIn('os', F.filtre_switchs(True), 'base sans colonne os : requête toujours valide')

    def test_rafraichir_mac(self):
        C, F = charger('')
        t = os.environ['LIBRENMS_DIR']; journal = os.path.join(t, 'appels.txt')
        open(os.path.join(t, 'discovery.php'), 'w').write(f'#!/bin/sh\necho "$@" >> {journal}\n[ "$2" = 13 ] && exit 1\nexit 0\n')
        os.chmod(os.path.join(t, 'discovery.php'), 0o755)
        os.makedirs(F.MAC_DEMANDES, exist_ok=True); os.makedirs(F.DOSSIER, exist_ok=True)
        requetes = []
        def sql(r):
            requetes.append(r)
            if 'FROM devices WHERE disabled=0 AND device_id IN' in r:
                return [[x] for x in re.findall(r'\d+', r.split('IN (')[1]) if x in ('12', '13')]   # 99 : inconnu de LibreNMS
            if 'FROM ipv4_mac' in r:
                return [['7'], ['8']]
            if 'last_discovered' in r:
                return [['12', '2026-12-11 06:00:00'], ['13', None]]
            if 'FROM ports_fdb' in r:
                return [['12', '2026-12-11 08:00:00']]
            return []
        F.sql = sql
        F.cols = lambda tb: {'devices': {'last_discovered'}, 'ports_fdb': {'device_id', 'updated_at'}, 'ipv4_mac': {'device_id'}}.get(tb, set())
        json.dump({'switchs': [12, 13, 99, '12; reboot', 12]}, open(os.path.join(F.MAC_DEMANDES, 'M-20261211-170000-abcd.demande'), 'w'))
        open(os.path.join(F.MAC_DEMANDES, 'piege.demande'), 'w').write('{}')
        self.assertEqual(F.demandes_mac(), ['M-20261211-170000-abcd.demande'], 'noms de demande contrôlés')
        self.assertEqual(F.rafraichir_mac(F.demandes_mac()), 2)
        appels = sorted(open(journal).read().split('\n'))
        self.assertEqual([x for x in appels if x], ['-h 12 -m fdb-table', '-h 13 -m fdb-table', '-h 7 -m arp-table', '-h 8 -m arp-table'],
                         'arguments fixes, équipements vérifiés dans la base, tables ARP des plus gros fournisseurs')
        S = json.load(open(os.path.join(F.DOSSIER, 'rafraichir.json')))
        self.assertEqual((S['fait']['12']['ok'], S['fait']['13']['ok'], S['encours'], S['arp']['equipements']), (True, False, {}, 2))
        self.assertFalse(os.path.exists(os.path.join(F.MAC_DEMANDES, 'M-20261211-170000-abcd.demande')), 'demande consommée')
        R = F.releves_mac()
        self.assertGreater(R[12], '2026-12-11T08:00:00', 'le rafraîchissement réussi compte comme relevé')
        self.assertNotIn(13, R, 'échec : pas de date inventée')

    def test_historique_trafic_et_branche(self):
        C, F = charger('')
        os.makedirs(F.DOSSIER, exist_ok=True); os.makedirs(os.path.dirname(F.TRAFIC), exist_ok=True)
        vieux = int(time.time()) - 8 * 86400
        json.dump({'points': [[vieux, 1, 1, 1, 1, {}], [int(time.time()) - 600, 5, 5, 5, 5, {}], 'abîmé']}, open(F.TRAFIC, 'w'))
        F.ecrire_trafic({'Ville': [10.4, 20, 100, 200], 'Campus': [1, 2, 3, 4]})
        F.ecrire_trafic({'Ville': [11, 21, 101, 201], 'Campus': [1, 2, 3, 4]})      # collecte demandée aussitôt : remplace le point
        P = json.load(open(os.path.join(F.DOSSIER, 'trafic.json')))['points']
        self.assertEqual(len(P), 2, 'point de plus de 7 jours et ligne abîmée retirés, pas de doublon à moins de 2 min')
        self.assertEqual(P[-1][1:5], [104, 205, 12, 23]); self.assertEqual(P[-1][5]['Ville'], [11, 21, 101, 201])
        b = dict(voisins=[], liste_appareils=[], appareils=0)
        self.assertEqual(F.branche(dict(b, voisins=[{'nom': 'coeur-1', 'port': 'Te1/0/1'}])), 'coeur-1 (Te1/0/1)')
        self.assertEqual(F.branche(dict(b, liste_appareils=[{'nom': '', 'ip': '10.98.0.7', 'mac': 'x'}, {'nom': 'b'}])), '10.98.0.7 +1')
        self.assertEqual(F.branche(dict(b, appareils=45)), '45 appareils')
        self.assertEqual(F.branche(b), '')

    def test_sante_des_composants(self):
        C, F = charger('')
        F.cols = lambda t: {'processors': {'processor_usage', 'device_id'}, 'mempools': {'mempool_perc', 'device_id', 'mempool_class'},
                            'sensors': {'sensor_id', 'sensor_class', 'sensor_descr', 'sensor_current', 'device_id', 'sensor_limit', 'sensor_limit_warn',
                                        'sensor_limit_low', 'sensor_limit_low_warn', 'sensor_alert'},
                            'sensors_to_state_indexes': {'sensor_id', 'state_index_id'},
                            'state_translations': {'state_index_id', 'state_value', 'state_descr', 'state_generic_value'}}.get(t, set())
        def sql(r):
            if 'FROM processors' in r: return [['12'], ['99']]
            if 'FROM mempools' in r: return [['40']]
            if 'FROM sensors' in r:
                self.assertIn('sensor_alert=1', r)
                #       classe, descr, valeur, limite, limite_av, bas, bas_av, état, générique
                return [['state', 'Power Supply 2', '3', None, None, None, None, 'failed', '2'],
                        ['state', 'Power Supply 2', '3', None, None, None, None, 'fanError', '2'],     # traduction en double : ignorée
                        ['state', 'Power Supply 1', '1', None, None, None, None, 'normal', '0'],
                        ['state', 'Power Supply 3', '4', None, None, None, None, 'deactive', '2'],     # cordon débranché : rappel
                        ['current', 'Te1/0/28 Bias Current', '0', None, None, None, None, None, None],    # module optique : écarté
                        ['temperature', 'Te1/0/28 Module', '30', '70', '60', None, None, None, None],
                        ['state', 'Slot 3', '5', None, None, None, None, 'absent', '3'],
                        ['fanspeed', 'Fan 2', '0', None, None, '1000', None, None, None],
                        ['temperature', 'Hotspot', '62', '70', '60', None, None, None, None],
                        ['temperature', 'Inlet', '30', '70', '60', None, None, None, None],
                        ['temperature', 'Board', '33', '30', '28', '35', None, None, None],        # limites calculées par LibreNMS : ignorées
                        ['temperature', 'Asic', '77', None, None, None, None, None, None],          # sans limite : trop chaud à 75 °C
                        ['voltage', 'Rail 3V3', '3.1', '3.2', None, '3.25', None, None, None],      # tension : affichée seulement
                        ['state', 'Stack port', '2', None, None, None, None, 'down', '2'],           # autre état : à surveiller
                        ['voltage', 'PSU 1 12V', '12.1', '13', None, '11', None, None, None]]
            return []
        F.sql = sql
        S = F.sante(5)
        self.assertEqual((S['cpu'], S['mem'], S['temp'], S['temp_limite']), (99, 40, 77.0, 75))
        e = {c['nom']: (c['cat'], c['etat'], c['critique']) for c in S['composants']}
        self.assertEqual(e['Power Supply 2'], ('Alimentation', 'ko', True)); self.assertEqual(e['Power Supply 1'][1], 'ok')
        self.assertNotIn('Slot 3', e, 'état inconnu (module absent) ignoré')
        self.assertEqual(e['Power Supply 3'][1], 'info', 'alimentation désactivée : rappel, pas une panne')
        self.assertFalse(any('Te1/0/28' in k for k in e), 'capteurs des modules optiques écartés')
        self.assertEqual(e['Fan 2'], ('Ventilateur', 'ko', True), 'ventilateur arrêté')
        self.assertEqual(e['Hotspot'][1], 'av'); self.assertEqual(e['Inlet'][1], 'ok')
        self.assertEqual(e['Board'][1], 'ok', '33 °C avec des limites non plausibles : pas d\'alerte')
        self.assertEqual(e['Asic'][1], 'ko'); self.assertEqual(e['Rail 3V3'][1], 'ok'); self.assertEqual(e['Stack port'][1], 'av')
        self.assertEqual(e['Processeur'][1], 'ko', 'processeur à 99 %'); self.assertEqual(e['PSU 1 12V'][0], 'Alimentation')
        sa, sk = F.resume_sante(S)
        self.assertEqual(sum(c['nom'] == 'Power Supply 2' for c in S['composants']), 1)
        self.assertEqual(sa[:3], ['ko', 4, 2]); self.assertEqual(sa[6], 1); self.assertEqual(S['composants'][0]['etat'], 'ko', 'pannes en premier')
        self.assertTrue(all(x[2] != 'ok' for x in sk))
        F.cols = lambda t: set()
        self.assertEqual(F.sante(5)['composants'], [], 'LibreNMS sans ces tables : rien, sans erreur')

    def test_ports_lents(self):
        C, F = charger('')
        P = lambda nom, v, etat='up', genre='rj45': dict(nom=nom, vitesse=v, etat=etat, genre=genre)
        self.assertEqual(F.lent(P('GigabitEthernet1/0/3', 1e7), '5130 24G'), 10)
        self.assertEqual(F.lent(P('GigabitEthernet1/0/3', 1e8), '5130 24G'), 100)
        self.assertEqual(F.lent(P('Ethernet1/0/3', 1e8), 'S5120-28P'), 0, 'port 10/100 par construction : pas de repère à 100')
        self.assertEqual(F.lent(P('Ethernet1/0/3', 1e7), 'S5120-28P'), 10)
        self.assertEqual(F.lent(P('12', 1e8), 'J9087A 2610-24-PWR'), 0, 'ProCurve 2610 : ports 10/100')
        self.assertEqual(F.lent(P('12', 1e8), 'J9774A 2530-8G-PoEP'), 100, '2530-8G : Gigabit')
        self.assertEqual(F.lent(P('12', 1e8), 'J8165A 2650-PWR'), 0)
        self.assertEqual(F.lent(P('12', 1e8), 'J9148A 2910al-48G-PoE'), 100)
        self.assertEqual(F.lent(P('GigabitEthernet1/0/3', 1e7, 'down'), '5130'), 0, 'port coupé : rien')
        self.assertEqual(F.lent(P('GigabitEthernet1/0/3', 1e9), '5130'), 0)

    def test_forme_attendue(self):
        charger('')
        sys.path.insert(0, os.path.join(ARCHIVE, 'outils'))
        import verifier_facades as V
        self.assertEqual(V.attendu('5130 48G PoE+ 4SFP+ EI Switch', None)[:3], (48, 4, False))
        self.assertEqual(V.attendu('FF 5940 48SFP+ 6QSFP28 Switch', None)[:3], (0, 54, False))
        self.assertEqual(V.attendu('A5500-24G-4SFP HI Switch with 2 Interface Slots', None)[:3], (24, 4, True))
        self.assertEqual(V.attendu('J9022A 2810-48G', lambda h: (48, {45, 46, 47, 48}, 0))[:2], (48, 0))
        self.assertIsNone(V.attendu('Generic', None))
        # cas réels relevés sur un parc
        self.assertEqual(V.attendu('5710 48SFP+ 6QS+/2QS28 Switch', None)[:2], (0, 54))
        self.assertEqual(V.attendu('FF 5700-40XG-2QSFP+ Switch', None)[:2], (0, 42))
        self.assertEqual(V.attendu('S5120-52C-PWR-EI', None)[:3], (48, 4, True))
        self.assertEqual(V.attendu('JL258A 2930F-8G-PoE+-2SFP+', None)[:2], (8, 2))
        d = dict(ports=[dict(nom='1', membre='1', slot='0', num=1, genre='rj45'), dict(nom='402', membre='1', slot='0', num=402, genre='rj45'),
                        dict(nom='1b', membre='1', slot='0', num=1, genre='rj45')])
        M, anom = V.forme(d)
        self.assertEqual(M['1']['cu'], 3)
        self.assertTrue(any('double' in a for a in anom) and any('402' in a for a in anom))

    def test_ports_mixtes(self):
        C, F = charger('')
        sortie = '''+------------------------------------+------------------------------+
| .1.3.6.1.2.1.26.2.1.1.3.45.1       | .1.3.6.1.2.1.26.4.30         |
| 1.3.6.1.2.1.26.2.1.1.3.46.1        | 1.3.6.1.2.1.26.4.26          |
| 1.3.6.1.2.1.26.2.1.1.3.47.1        | IANA-MAU-MIB::dot3MauType1000BaseLXFD |
| 1.3.6.1.2.1.26.2.1.1.3.48.1        | 0.0                          |
+------------------------------------+------------------------------+'''
        self.assertEqual(F.mau_lire(sortie), {'45': 'cuivre', '46': 'fibre', '47': 'fibre'})
        self.assertEqual(F.ports_mixtes('J9022A 2810-48G', 48), {45, 46, 47, 48})
        self.assertEqual(F.ports_mixtes('J9021A 2810-24G', 24), {21, 22, 23, 24})
        self.assertEqual(F.ports_mixtes('5130 48G PoE+ 4SFP+ EI Switch', 48), set())
        self.assertEqual(F.ports_mixtes('J9280A 2510G-48', 48), {45, 46, 47, 48})
        self.assertEqual(F.ports_mixtes('J4900C ProCurve Switch 2626'), {25, 26})
        self.assertEqual(F.format_modele('J4900C ProCurve Switch 2626'), (26, {25, 26}))
        self.assertEqual(F.format_modele('J9085A 2610-24'), (26, set()))
        self.assertIsNone(F.format_modele('FF 5940 48SFP+ 6QSFP28 Switch'))
        self.assertIsNone(F.format_modele('J9020A 2510-48'))
        for hw, att in (('J9087A 2610-24-PWR', (26, set(), 2)), ('J9774A 2530-8G-PoEP', (10, {9, 10}, 0)), ('J4903A 2824', (24, {21, 22, 23, 24}, 0)),
                        ('J9729A 2920-48G-POE+', (48, {45, 46, 47, 48}, None)), ('J9148A 2910al-48G-PoE', (48, {45, 46, 47, 48}, None)),
                        ('1920-8G-PoE+ (65W) Switch', (8, set(), 2)), ('J8165A 2650-PWR', (50, {49, 50}, 0)),
                        ('J9773A 2530-24G-PoEP', (24, set(), 4)), ('J9779A 2530-24-PoEP', (26, set(), 2))):
            with self.subTest(hw=hw):
                self.assertEqual(F.format_complet(hw), att)
        self.assertEqual(F.materiel({'hardware': '', 'sysDescr': 'HP 1920-8G-PoE+ (65W) Switch Software Version 5.20.99, Release 1116'}), '1920-8G-PoE+ (65W) Switch')
        self.assertEqual(F.materiel({'hardware': 'J9022A 2810-48G', 'sysDescr': 'x'}), 'J9022A 2810-48G')


class Relances(unittest.TestCase):
    def test_demandes(self):
        charger('')
        sys.modules.pop('relancer_services', None)
        R = importlib.import_module('relancer_services')
        t = tempfile.mkdtemp(prefix='sw-mod-')
        def ecrire(nom, contenu):
            p = os.path.join(t, nom); open(p, 'w').write(contenu); return p
        self.assertEqual(R.lire_demande(ecrire('a.demande', json.dumps({'id': 'R-20261210-230000-ab12', 'unite': 'nginx.service', 'ip': '10.98.0.5'})))['unite'],
                         'nginx.service')
        for d in ({'id': 'R-20261210-230000-ab12', 'unite': 'cron.service'}, {'id': 'x', 'unite': 'nginx.service'},
                  {'id': 'R-20261210-230000-ab12', 'unite': 'nginx.service --help'}, {'id': 'R-20261210-230000-ab12', 'unite': 'nginx.service\n'},
                  {'id': 'R-20261210-230000-ab12\n', 'unite': 'nginx.service'}):
            with self.subTest(d=d):
                self.assertIsNone(R.lire_demande(ecrire('b.demande', json.dumps(d))))
        cible = ecrire('cible', json.dumps({'id': 'R-20261210-230000-ab12', 'unite': 'nginx.service'}))
        os.symlink(cible, os.path.join(t, 'lien.demande'))
        with self.assertRaises(OSError):
            R.lire_demande(os.path.join(t, 'lien.demande'))          # jamais à travers un lien symbolique
        self.assertIsNone(R.lire_demande(ecrire('gros.demande', 'x' * 3000)))
        sortie = os.path.join(t, 'h.json')
        os.symlink(cible, sortie)
        R.ecrire_sans_lien(sortie, '{}')
        self.assertFalse(os.path.islink(sortie)); self.assertNotEqual(open(cible).read(), '{}', 'la cible du lien n\'est pas écrasée')
        shutil.rmtree(t)


class Systeme(unittest.TestCase):
    def test_cron_outils_existants(self):
        t = lire(ARCHIVE, 'systeme', 'cron-supervision-reseau')
        outils = re.findall(r'/opt/supervision-reseau/(outils/[\w/]+\.py)', t)
        self.assertTrue(outils)
        for o in outils:
            self.assertTrue(os.path.exists(os.path.join(ARCHIVE, o)), f'tâche planifiée vers un outil absent : {o}')


class Ports(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.C, cls.F = charger('')

    def test_interfaces_virtuelles_ecartees(self):
        v = self.F.est_virtuel
        for t in ('l3ipvlan', 'propVirtual', 'ieee8023adLag', 'softwareLoopback', '136', '53'):
            self.assertTrue(v(t), t)
        for t in ('ethernetCsmacd', 'gigabitEthernet', 'fastEther', '6', '117', '', None):
            self.assertFalse(v(t), t)

    def test_decouper(self):
        d = self.F.decouper
        self.assertEqual(d('oobm0', False)[3], 'gestion', 'port de gestion hors bande ProCurve/Aruba (2920, 2930…) : pas sur la façade')
        for n, attendu in {'GigabitEthernet1/0/24': ('1', '0', 24), 'Ten-GigabitEthernet2/0/49': ('2', '0', 49), '24': ('1', '0', 24),
                           'A12': ('A', '0', 12), 'ether3': ('1', '0', 3), 'ge-0/0/1': ('1', '0', 2)}.items():
            with self.subTest(n=n):
                self.assertEqual(d(n, False)[:3], attendu)
        for n in ('Vlan-interface1', 'NULL0', 'InLoopBack0', 'GigabitEthernet1/0/1.10', 'Bridge-Aggregation1', 'lo0', 'mgmt0'):
            with self.subTest(n=n):
                self.assertIsNone(d(n, False))

    def test_marques(self):
        m = self.F.marque
        for d, fam in (({'os': 'comware', 'hardware': 'HPE 5130 24G'}, 'hpe'), ({'os': 'comware', 'hardware': 'Aruba 5140'}, 'aruba'),
                       ({'os': 'arubaos-cx'}, 'aruba'), ({'os': 'procurve', 'hardware': 'ProCurve 2824'}, 'procurve'), ({'os': 'iosxe'}, 'cisco'),
                       ({'os': 'junos'}, 'juniper'), ({'os': 'inconnu', 'sysDescr': 'Netgear GS724'}, 'netgear'),
                       ({'os': 'inconnu', 'sysDescr': 'Bidule 3000'}, 'generique')):
            with self.subTest(d=d):
                self.assertEqual(m(d)[1], fam)

    def test_critique(self):
        c = self.F.critique
        base = dict(voisins=[], genre='rj45', vitesse=1e9, description='')
        self.assertEqual(c(base), '', 'port de PC ordinaire : pas d\'alerte')
        self.assertTrue(c({**base, 'genre': 'sfp'}))
        self.assertTrue(c({**base, 'vitesse': 1e10}))
        self.assertTrue(c({**base, 'description': 'Interco bâtiment B'}))
        self.assertTrue(c({**base, 'voisins': [{'nom': 'coeur', 'id': 5}]}))
        self.assertEqual(c({**base, 'voisins': [{'nom': 'SEP001122', 'id': None}]}), '', 'téléphone IP : pas une liaison réseau')


if __name__ == '__main__':
    unittest.main(verbosity=1)


class Coupures(unittest.TestCase):
    def test_seules_les_vraies_coupures_comptent(self):
        COUPURE = charger()[1].COUPURE
        like = lambda m: COUPURE in m          # LIKE '%COUPURE%'
        self.assertTrue(like('ifOperStatus: up -> down'))
        for faux in ('ifOperStatus:  -> down', 'ifOperStatus: lowerLayerDown -> down', 'ifOperStatus: down -> up', 'ifAlias: x -> down'):
            self.assertFalse(like(faux), faux)

