"""outils_test.py - Supervision Réseau - outils communs des tests (banc de test temporaire, données fictives, serveur PHP).

Les tests travaillent dans un dossier temporaire qui imite /opt/librenms : rien n'est lu ni écrit dans la vraie installation,
aucune base de données n'est utilisée. Les données sont inventées (aucun nom ni adresse réels) et contiennent des pièges
(balises HTML dans les noms et descriptions) pour vérifier que la page ne les exécute jamais.
"""
import datetime as dt
import json
import os
import shutil
import socket
import subprocess
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request

ARCHIVE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))   # dossier du logiciel (dépôt ou archive extraite)
OUTILS = os.path.join(ARCHIVE, 'outils')
WEB = os.path.join(ARCHIVE, 'web')
NGINX = os.path.join(ARCHIVE, 'securite', 'nginx-supervision.conf')
ROUTEUR = os.path.join(ARCHIVE, 'tests', 'routeur.php')
PIEGE = '<img src=x onerror="window.__xss=1">'
PIEGE2 = '"><svg onload="window.__xss=2">'
SITES = ['Mairie', 'Écoles', 'Sports', 'Parcs', 'Autres']


def port_libre():
    s = socket.socket(); s.bind(('127.0.0.1', 0)); p = s.getsockname()[1]; s.close(); return p


def ports_fictifs(i):
    """24 ports cuivre et 4 cages SFP+, comme un switch 24 ports, avec appareils, voisin, erreurs et coupures."""
    P = []
    for n in range(1, 29):
        g = 'rj45' if n <= 24 else 'sfp'
        up = n % 5 != 0
        app = [dict(mac=f'02:00:00:00:{i:02x}:{n:02x}', ip=f'10.99.{i}.{n}', nom=f'poste-{i}-{n}' if n != 3 else PIEGE,
                    constructeur='Mitel Corporation' if n == 11 else 'Fictif', type='imprimante' if n == 8 else 'téléphone' if n == 11 else 'poste',
                    niveau='sûr' if n == 8 else 'certain' if n == 11 else 'probable', preuve='constructeur' if n == 8 else 'annoncé en LLDP : Mitel 6920' if n == 11 else 'constructeur à plusieurs métiers',
                    wifi=False, vu='')] if up and g == 'rj45' and n < 20 else []
        P.append(dict(id=i * 100 + n, nom=f'GigabitEthernet1/0/{n}', court=f'1/0/{n}', membre='1', slot='0', num=n, genre=g,
                      description=PIEGE2 if n == 7 else ('interco coeur' if n == 25 else 'borne wifi' if n == 9 else ''), etat='up' if up else 'down',
                      admin='up', vitesse=1e7 if n == 12 else 1e8 if n in (14, 16) else 1e9 if g == 'rj45' else 1e10, lent=10 if n == 12 and up else 100 if n in (14, 16) and up else 0, duplex='full duplex', mtu=1500, vlan=1, trunk=None,
                      vlans=[1], entree=1000, sortie=2000, util=1, erreurs=2.5 if n == 4 else 0, err_in=2.5 if n == 4 else 0, err_out=0, taux_err=1.8 if n == 4 else None,
                      erreurs_avant=0 if up or n != 5 else 4321.0, broadcast=0, depuis=3600 if n == 25 else None,
                      coupures=12 if n == 6 else 3 if n in (25, 13) else 1 if n in (9, 11) else 0, appareils=len(app), liste_appareils=app,
                      voisins=[dict(nom=f'coeur-{i}', id=999, port='1/0/1', app=None)] if n == 25 else [], stp=None, dbm=None,
                      module='', mac='', switch_bureau=None,
                      critique='liaison vers coeur' if n == 25 else 'port signalé : borne wifi' if n == 9 else '',
                      **({'mixte': {23: 'fibre', 24: 'cuivre'}[n]} if n in (23, 24) else {}),
                      # inactivité : 5 -> 40 jours, 10 -> 100 jours, 15 -> 3 jours, 20 -> jamais vu actif (200 jours), 25 -> liaison
                      inactif=0 if up else {5: 40, 10: 100, 15: 3, 20: 200, 25: 1}[n] * 86400, jamais=n == 20,
                      # PoE : ports 2, 4, 6, 8 alimentent un appareil, port 12 en défaut, cages sans PoE
                      poe=None if g != 'rj45' else 'alimente' if n in (2, 4, 6, 8) else 'defaut' if n == 12 else 'pret'))
    return P


def donnees(public, nb=10):
    """Écrit donnees/index.json, appareils.json et un fichier par switch (données fictives avec pièges)."""
    d = os.path.join(public, 'donnees')
    os.makedirs(d, exist_ok=True)
    maintenant = dt.datetime.now().isoformat(timespec='seconds')
    resumes, appareils, descriptions = [], [], []
    for i in range(nb):
        site = SITES[i % len(SITES)]
        nom = f'sw-{site.lower()}-{i}' if i != 1 else f'sw-piege-{PIEGE}'
        fichier = f'sw{i}'
        P = ports_fictifs(i)
        sw = dict(id=i + 1, nom=nom, ip=f'10.98.0.{i}', modele='5130 24G 4SFP+ EI', os='comware', version='7.1', serie='X',
                  marque='HPE', famille='hpe', lieu=f'Bâtiment {i} {PIEGE2}' if i == 2 else f'Bâtiment {i}', uptime=100000,
                  releve=maintenant, joignable=i != 3, raison='' if i != 3 else 'icmp',
                  mac=(dt.datetime.now() - dt.timedelta(hours=i)).isoformat(timespec='seconds'))
        # santé : switch 0 = alimentation en panne (critique) ; 2 = température en attention ; les autres sans souci
        sa = ['ko', 1, 0, 23, 41, 38.0, 0] if i == 0 else ['av', 0, 1, 12, 30, 61.0, 0] if i == 2 else ['ok', 0, 0, 10, 30, 35.0, 1 if i in (4, 6) else 0]
        sk = [['Alimentation', f'PSU 2 {PIEGE}', 'ko', 'failed', True]] if i == 0 else [['Température', 'Hotspot', 'av', '61 °C', True]] if i == 2 else \
            [['Alimentation', 'Power Supply 2', 'info', 'deactive', True]] if i in (4, 6) else []
        json.dump(dict(genere=maintenant, switch=sw, membres=[dict(membre='1', cuivre=24)], ports=P,
                       sante=dict(cpu=sa[3], mem=sa[4], temp=sa[5], temp_limite=70, composants=[dict(cat=c[0], nom=c[1], etat=c[2], valeur=c[3], critique=c[4]) for c in sk] +
                                  [dict(cat='Ventilateur', nom='Fan 1', etat='ok', valeur='5200 tr/min', critique=True), dict(cat='Processeur', nom='Processeur', etat='ok', valeur=f'{sa[3]} %', critique=False)])),
                  open(os.path.join(d, f'{fichier}.json'), 'w', encoding='utf-8'), ensure_ascii=False)
        resumes.append(dict(nom=nom, fichier=fichier, id=sw['id'], mac=sw['mac'], modele=sw['modele'] if i % 2 else '2530-24G', ip=sw['ip'], lieu=sw['lieu'], marque='HPE', famille='hpe',
                            os='comware', version='7.1.070' if i in (1, 3) else '7.1.045' if i == 5 else 'YA.16.10.0012' if i % 2 == 0 and i != 4 else 'YA.16.11.0003' if i == 4 else '7.1.070',
                            sa=sa, sk=sk, sb=[['1/0/12', i * 100 + 12, f'Bureau {PIEGE}', 'probable', '4 MAC', 4]] if i == 1 else [], vp=12 if i == 2 else 0,
                            l10=[[p['court'], p['id'], p['description'], 'poste', 'half duplex', 'rj45', 'poste', 'Fictif'] for p in P if p['lent'] == 10],
                            l100=[[p['court'], p['id'], p['description'], f'poste {PIEGE}', 'full duplex', 'rj45', 'onduleur' if p['num'] == 16 else 'poste', 'APC' if p['num'] == 16 else 'Fictif'] for p in P if p['lent'] == 100], joignable=sw['joignable'], ports=len(P),
                            actifs=sum(p['etat'] == 'up' for p in P), erreurs=sum(p['erreurs'] > 0 for p in P),
                            coupures=sum(p['coupures'] for p in P), site=site,
                            pe=[[p['court'], p['id'], p['erreurs'], p['description'], p['etat'], p['err_in'], p['err_out'], p['taux_err'],
                                 p['vitesse'], 'half duplex' if i == 0 else 'full duplex', f'poste-{PIEGE}' if i == 1 else 'poste-a', p['genre'], None]
                                for p in P if p['erreurs'] > 0],
                            pef=[[p['court'], p['id'], p['erreurs_avant'], p['description'], 7200, ''] for p in P if p['erreurs_avant'] > 0],
                            pc=[[p['court'], p['id'], p['coupures'], p['description'], p['etat'], p['critique'], int(time.time()) - 1800,
                                 p['depuis'], f'coeur-{PIEGE}' if p['critique'].startswith('liaison') else '', p['genre']]
                                for p in P if p['coupures'] > 0],
                            pl=[[p['court'], p['id'], p['inactif'] // 86400, p['description'], p['jamais'], p['genre']]
                                for p in P if p['etat'] != 'up' and not p['voisins'] and p['inactif'] >= 30 * 86400]))
        for p in P:
            if p['description']:
                descriptions.append([fichier, nom, p['court'], p['id'], p['description'], p['etat']])
            for a in p['liste_appareils']:
                appareils.append(dict(n=a['nom'], i=a['ip'], m=a['mac'], t=a['type'], v=a['niveau'], r=a['preuve'], w=0, c=a['constructeur'],
                                      s=fichier, sn=nom, p=p['court'], pid=p['id'], d=p['description']))
    # carte des liaisons : chaîne, liaison coupée, agrégat (2 liens en parallèle), équipement extérieur au nom piégé
    nd = [dict(f=r['fichier'], n=r['nom'], s=SITES[i % len(SITES)], m=r['modele'], j=r['joignable'], k='ko' if i == 0 else '') for i, r in enumerate(resumes)]
    nd.append(dict(f='', n=f'pare-feu {PIEGE}', s='', m='FW-100', j=True, k='', x=1))
    nd[0]['w'], nd[1]['w'] = [4, 2], [1, 0]              # bornes Wi-Fi branchées : [nombre, hors ligne]
    nd[2]['vp'] = 12                                      # switch qui a perdu ses voisins LLDP
    t1 = int(time.time())
    json.dump(dict(genere=maintenant, bornes=[
        dict(n=f'borne-hall {PIEGE}', i='10.99.40.1', j=False, r='icmp', m='aabbccddee01', d=t1 - 7200, c=2, id=31, f='sw0', sn='sw-mairie-0', p='1/0/2', pid=2, vu=t1 - 600, e='down', poe='pret', l='lldp', x=2),
        dict(n='10.99.40.9', i='10.99.40.9', j=False, r='icmp', m='', d=t1 - 90000, c=0, id=32),
        dict(n='borne-preau', i='10.99.40.5', j=False, r='icmp', m='aabbccddee05', d=t1 - 3600, c=0, id=35, f='sw0', sn='sw-mairie-0', p='1/0/6', pid=6, vu=t1, e='down', poe='pret', l='mac', x=0),
        dict(n='borne-gymnase', i='10.99.40.3', j=True, r='', m='', d=None, c=5, id=33, f='sw1', sn='sw1', p='1/0/4', pid=104, vu=t1, e='up', poe='alimente'),
        dict(n='borne-cour', i='10.99.40.4', j=True, r='', m='', d=None, c=0, id=34, f='sw0', sn='sw-mairie-0', p='1/0/4', pid=4, vu=t1, e='up', poe='alimente')]),
        open(os.path.join(d, 'bornes.json'), 'w', encoding='utf-8'), ensure_ascii=False)
    L = [('sw0', 'sw1', 1e10, 'up', 12), ('sw1', 'sw2', 1e9, 'up', 81), ('sw2', 'sw3', 1e9, 'down', 0), ('sw0', 'sw4', 1e10, 'up', 5),
         ('sw0', 'sw4', 1e10, 'up', 6), ('sw5', 'ext:' + f'pare-feu {PIEGE}', 1e9, 'up', 3), ('sw6', 'sw7', 1e8, 'up', 2)]
    json.dump(dict(genere=maintenant, noeuds=nd, liens=[dict(a=a_, pa=f'1/0/{25 + k}', b=b_, pb=f'1/0/{26 + k}', v=v, e=e, u=u, r=0, c=1 if e != 'up' else 0)
                                                     for k, (a_, b_, v, e, u) in enumerate(L)]),
              open(os.path.join(d, 'liaisons.json'), 'w', encoding='utf-8'), ensure_ascii=False)
    t0 = int(time.time())
    json.dump(dict(genere=maintenant, pas=300, points=[[t0 - k * 300, 9e8 + k * 1e6, 8e8, 3e8 + (k % 12) * 2e7, 2e8,
                                                        {x: [6e7, 4e7, 2e8, 1.6e8] for x in SITES} | ({PIEGE: [1, 1, 1, 1]} if k == 3 else {})]
                                                       for k in range(300, -1, -1) if not 120 < k < 130]),       # trou de 50 min
              open(os.path.join(d, 'trafic.json'), 'w', encoding='utf-8'), ensure_ascii=False)
    json.dump(dict(genere=maintenant, version=version_script(), organisation='Collectivité fictive', sites=SITES,
                   entites=[dict(nom=x, complet=f'{x} (nom complet)', icone=i) for x, i in zip(SITES, ('i_mairie', 'i_ecole', 'i_sport', 'i_parc', 'site'))],
                   switchs=resumes, bornes=[5, 3, 1]),
              open(os.path.join(d, 'index.json'), 'w', encoding='utf-8'), ensure_ascii=False)
    S = [dict(groupe='Serveur', nom='Serveur web (nginx)', role='sert LibreNMS', etat='ok', detail='nginx.service : en service',
              aide='sudo systemctl restart nginx.service'),
         dict(groupe='Serveur', nom='Base de données', role='données', etat='ko', detail=f'mariadb.service : arrêté {PIEGE}',
              aide='sudo systemctl restart mariadb.service', unite='mariadb.service', relancable=True),
         dict(groupe='Serveur', nom='Redis', role='file', etat='gris', detail='non installé (facultatif)', aide=''),
         dict(groupe='Système', nom='Disque du système', role='place libre', etat='av', detail='85 % utilisés', aide='df -h'),
         dict(groupe='Supervision Réseau', nom=PIEGE2, role='piège', etat='ok', detail='il y a 1 min', aide='')]
    json.dump(dict(genere=maintenant, version=version_script(), serveur='serveur-fictif', services=S, relance=True),
              open(os.path.join(d, 'services.json'), 'w', encoding='utf-8'), ensure_ascii=False)
    json.dump(dict(genere=maintenant, relances=[dict(id='R-20261210-220000-ab12', unite='nginx.service', demande=maintenant, demandeur='10.98.0.5',
                                                     debut=maintenant, fin=maintenant, resultat='reussie', message=f'service relancé {PIEGE2}')]),
              open(os.path.join(d, 'relances.json'), 'w', encoding='utf-8'), ensure_ascii=False)
    # vue par VLAN : VLAN 10 « BUREAUX » en accès sur les ports 1 à 12 de chaque switch, VLAN 20 piégé sur 13 à 20, tous deux sur la liaison 25
    VS, VL = [], {'10': dict(nom='BUREAUX', noms=['BUREAUX', 'BUREAU'], m=[]), '20': dict(nom=PIEGE, noms=[PIEGE], m=[])}
    for i in range(nb):
        P = ports_fictifs(i)
        VS.append(dict(f=f'sw{i}', n=resumes[i]['nom'], s=resumes[i]['site'],
                       p={str(p['id']): [p['court'], p['etat'], p['description'], f'coeur-{i}' if p['num'] == 25 else '', len(p['liste_appareils'])]
                          for p in P if p['num'] <= 20 or p['num'] == 25}))
        VL['10']['m'].append([i, [str(i * 100 + n) for n in range(1, 13)], [str(i * 100 + 25)]])
        VL['20']['m'].append([i, [str(i * 100 + n) for n in range(13, 21)], [str(i * 100 + 25)]])
    json.dump(dict(genere=maintenant, version=version_script(), switchs=VS, vlans=VL), open(os.path.join(d, 'vlans.json'), 'w', encoding='utf-8'),
              ensure_ascii=False)
    json.dump(dict(genere=maintenant, appareils=appareils, ports=descriptions), open(os.path.join(d, 'appareils.json'), 'w', encoding='utf-8'),
              ensure_ascii=False)
    # page « Réseaux et DNS » : un DNS déclaré, un réseau sans noms (testé), un réseau vide, un réseau attribué au nom piégé
    json.dump(dict(genere=maintenant, version=version_script(), serveurs=[dict(ip='10.98.0.53', nom='DC principal', secours=[])],
                   etat_serveurs={'10.98.0.53': dict(quand=maintenant, reponses=0, sans_reponse=5, par=[])}, reseaux=[
        dict(reseau='10.98.0.0/24', source='configuré', appareils=40, noms=38, exemple='poste-1-1', dns='', herite=''),
        dict(reseau='10.98.7.0/24', source='vu', appareils=12, noms=0, exemple='', dns='', herite=''),
        dict(reseau='10.98.8.0/24', source='configuré', appareils=5, noms=5, exemple=PIEGE, dns='10.98.0.53', herite=''),
        dict(reseau='10.98.9.0/24', source='configuré', appareils=0, noms=0, exemple='', dns='', herite='')]),
        open(os.path.join(d, 'reseaux.json'), 'w', encoding='utf-8'), ensure_ascii=False)
    json.dump(dict(genere=maintenant, serveurs=dict(quand=maintenant, resultats={'10.98.0.53': [
        dict(adresse='10.98.0.53', role='principal', question='10.98.8.10', repond=False, ms=None, nom=''),
        dict(adresse='10.98.0.63', role='réplica', question='10.98.8.10', repond=True, ms=12, nom='poste-8')]}), tests={'10.98.0.0/24': dict(quand=maintenant, adresses=['10.98.0.10'], conseil=None, aucun_dns_ne_repond=True, resultats=[
        dict(serveur='10.98.0.53', nom='DC principal', score=0, par=[], reponses=[['10.98.0.10', '', 'muet']]),
        dict(serveur='', nom='DNS du système', score=0, par=[], reponses=[['10.98.0.10', '', 'aucun']])]),
        '10.98.7.0/24': dict(quand=maintenant, adresses=['10.98.7.10', '10.98.7.11'], conseil='10.98.0.53', resultats=[
        dict(serveur='10.98.0.53', nom='DC principal', score=2, par=['10.98.0.63'], reponses=[['10.98.7.10', 'poste-accueil-2', 'vrai'], ['10.98.7.11', PIEGE2, 'vrai']]),
        dict(serveur='', nom='DNS du système', score=0, reponses=[['10.98.7.10', 'syn-010-098-007-010', 'fabrique'], ['10.98.7.11', '', 'aucun']])])}),
        open(os.path.join(d, 'dns_tests.json'), 'w', encoding='utf-8'), ensure_ascii=False)


def version_script():
    for l in open(os.path.join(OUTILS, 'commun.py'), encoding='utf-8'):
        if l.startswith('VERSION = '):
            return l.split("'")[1]
    return '?'


def banc():
    """Dossier temporaire qui imite le serveur : logiciel (racine/), page et données (public/), état, LibreNMS fictif (.env)."""
    t = tempfile.mkdtemp(prefix='sw-test-')
    racine, public = os.path.join(t, 'racine'), os.path.join(t, 'librenms', 'html', 'supervision')
    for d in ('outils', 'web'):
        shutil.copytree(os.path.join(ARCHIVE, d), os.path.join(racine, d))
    os.makedirs(os.path.join(racine, 'etat'))
    os.makedirs(os.path.join(public, 'sauvegardes'))
    shutil.copy(os.path.join(WEB, 'supervision.html'), os.path.join(public, 'index.html'))
    for d in ('css', 'js'):                     # modules de la page (2.9.0)
        shutil.rmtree(os.path.join(public, d), ignore_errors=True); shutil.copytree(os.path.join(WEB, d), os.path.join(public, d))
    open(os.path.join(t, 'librenms', '.env'), 'w').write('DB_HOST=127.0.0.9\nDB_DATABASE=fictive\nDB_USERNAME=fictif\nDB_PASSWORD=fictif\n')
    archives = []
    for k in range(3):
        j = (dt.date.today() - dt.timedelta(days=k)).isoformat()
        f = f'supervision-reseau-sauvegarde-{j}.tar.gz'
        open(os.path.join(public, 'sauvegardes', f), 'wb').write(b'archive fictive')
        archives.append(dict(fichier=f, jour=j, genere=j + 'T03:00:00', version=version_script(), taille=15))
    json.dump(dict(genere=archives[0]['genere'], version=version_script(), contenu=['logiciel/web/supervision.html'], exclus=[], archives=archives),
              open(os.path.join(public, 'sauvegardes', 'info.json'), 'w'))
    donnees(public)
    return t


class ServeurPHP:
    """« php -S » sur le banc, avec routeur.php qui imite nginx (session, rôle, en-têtes de sécurité)."""

    def __init__(self, banc_):
        self.banc, self.port = banc_, port_libre()
        self.racine = os.path.join(banc_, 'racine')
        self.public = os.path.join(banc_, 'librenms', 'html', 'supervision')
        self.etat = os.path.join(self.racine, 'etat')
        self.url = f'http://127.0.0.1:{self.port}'
        env = dict(os.environ, SW_RACINE=self.racine, SW_PUBLIC=self.public, SW_NGINX=NGINX)
        self.p = subprocess.Popen(['php', '-S', f'127.0.0.1:{self.port}', ROUTEUR], cwd=banc_, env=env,
                                  stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        for _ in range(50):
            try:
                socket.create_connection(('127.0.0.1', self.port), 0.2).close(); break
            except OSError:
                time.sleep(0.1)

    def post(self, chemin, champs=None, role='admin', entete=True, autres=None):
        h = {'Cookie': f'role={role}'} if role else {}
        if entete:
            h['X-Requested-With'] = 'SupervisionReseau'
        h.update(autres or {})
        req = urllib.request.Request(self.url + chemin, data=urllib.parse.urlencode(champs or {}).encode(), headers=h, method='POST')
        return self._lire(req)

    def get(self, chemin, role='admin'):
        return self._lire(urllib.request.Request(self.url + chemin, headers={'Cookie': f'role={role}'} if role else {}))

    @staticmethod
    def _lire(req):
        class SansRenvoi(urllib.request.HTTPRedirectHandler):
            def redirect_request(self, *a, **k):
                return None
        try:
            r = urllib.request.build_opener(SansRenvoi).open(req, timeout=10)
            return r.status, r.read().decode('utf-8', 'replace'), dict(r.headers)
        except urllib.error.HTTPError as e:
            return e.code, e.read().decode('utf-8', 'replace'), dict(e.headers)

    def arreter(self):
        self.p.terminate()
        try:
            self.p.wait(5)
        except subprocess.TimeoutExpired:
            self.p.kill()
