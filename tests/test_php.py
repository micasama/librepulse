"""test_php.py - Supervision Réseau - tests de web/actions.php (php seul, sans nginx ni navigateur).

Le vrai script est servi par « php -S » sur un banc temporaire ; routeur.php imite nginx (session, rôle administrateur).
Vérifie les refus (méthode, en-tête, rôle, noms d'archive piégés, réglages piégés) et les actions permises.
"""
import json
import re
import os
import shutil
import sys
import unittest

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from outils_test import PIEGE, ServeurPHP, banc  # noqa: E402


@unittest.skipUnless(shutil.which('php'), 'php absent')
class Actions(unittest.TestCase):
    def setUp(self):
        self.r = banc()
        self.s = ServeurPHP(self.r)
        self.sauv = os.path.join(self.s.public, 'sauvegardes')

    def tearDown(self):
        self.s.arreter()
        shutil.rmtree(self.r, ignore_errors=True)

    def test_sans_session(self):
        self.assertEqual(self.s.post('/supervision/action', role='')[0], 302)
        self.assertEqual(self.s.post('/supervision/admin', {'action': 'role'}, role='')[0], 302)

    def test_methode_et_entete(self):
        self.assertEqual(self.s.post('/supervision/action', entete=False)[0], 405, 'sans l\'en-tête de la page : refus')

    def test_mise_a_jour(self):
        c, t, _ = self.s.post('/supervision/action', role='user')
        self.assertEqual(c, 200, t)
        self.assertTrue(json.loads(t)['ok'])
        self.assertTrue(os.path.exists(os.path.join(self.s.etat, 'mise_a_jour.demande')))

    def test_role(self):
        self.assertEqual(self.s.post('/supervision/admin', {'action': 'role'}, role='user')[0], 403)
        c, t, _ = self.s.post('/supervision/admin', {'action': 'role'})
        self.assertEqual((c, json.loads(t).get('admin')), (200, True))

    def test_actions_reservees_par_la_mauvaise_adresse(self):
        for a in ('role', 'supprimer_sauvegarde', 'enregistrer_parametres', 'retirer_parametres', 'relancer_service'):
            with self.subTest(a=a):
                c, t, _ = self.s.post('/supervision/action', {'action': a}, role='admin')
                self.assertEqual((c, json.loads(t)['motif']), (403, 'admin'), 'SUPERVISION_ROLE est posé par nginx, jamais par le navigateur')
        c, t, _ = self.s.post('/supervision/action', {'action': 'role'}, autres={'SUPERVISION_ROLE': 'admin', 'SUPERVISION-ROLE': 'admin'})
        self.assertEqual(c, 403, 'en-tête SUPERVISION_ROLE envoyé par le navigateur : ignoré')

    def test_relance_de_service(self):
        self.assertEqual(self.s.post('/supervision/admin', {'action': 'relancer_service', 'unite': 'nginx.service'}, role='user')[0], 403)
        self.assertEqual(self.s.post('/supervision/action', {'action': 'relancer_service', 'unite': 'nginx.service'}, role='admin')[0], 403)
        for u in ('cron.service', 'sshd.service', 'nginx.service; reboot', '../nginx.service', 'nginx', 'nginx.service\n', ''):
            with self.subTest(u=u):
                c, t, _ = self.s.post('/supervision/admin', {'action': 'relancer_service', 'unite': u})
                self.assertEqual((c, json.loads(t)['motif']), (400, 'service'), 'liste fermée de services')
        c, t, _ = self.s.post('/supervision/admin', {'action': 'relancer_service', 'unite': 'php8.4-fpm.service'})
        d = json.loads(t)
        self.assertEqual(c, 200, t); self.assertRegex(d['id'], r'^R-\d{8}-\d{6}-[0-9a-f]{4}$')
        f = os.path.join(self.s.etat, 'relances', d['id'] + '.demande')
        self.assertEqual(json.load(open(f))['unite'], 'php8.4-fpm.service')
        c, t, _ = self.s.post('/supervision/admin', {'action': 'relancer_service', 'unite': 'php8.4-fpm.service'})
        self.assertTrue(json.loads(t).get('deja'), 'même service déjà en attente : pas de seconde demande')
        self.assertEqual(len(os.listdir(os.path.join(self.s.etat, 'relances'))), 1)

    def test_reseaux_et_dns(self):
        conf = {'serveurs': [{'ip': '10.98.0.53', 'nom': 'DC <b>1</b>', 'secours': ['10.98.0.63', '10.98.0.53', '10.98.0.63; reboot', '10.98.0.64', '10.98.0.65']}, {'ip': '10.98.0.54'}, {'ip': '10.98.0.53'}, {'ip': '999.1.1.1'},
                             {'ip': '10.98.0.55; rm -rf /'}, {'ip': ' 10.98.0.56'}],
                'reseaux': {'10.98.7.9/24': '10.98.0.54', '10.99.0.0/16': '10.98.0.53', '10.98.200.0/24': '10.98.9.9',
                            '10.98.0.0/4': '10.98.0.53', '../etc/passwd': '10.98.0.53', '10.98.201.0/24\n': '10.98.0.53'}}
        self.assertEqual(self.s.post('/supervision/admin', {'action': 'enregistrer_dns', 'config': json.dumps(conf)}, role='user')[0], 403)
        self.assertEqual(self.s.post('/supervision/action', {'action': 'enregistrer_dns', 'config': json.dumps(conf)}, role='admin')[0], 403)
        c, t, _ = self.s.post('/supervision/admin', {'action': 'enregistrer_dns', 'config': json.dumps(conf)})
        self.assertEqual(c, 200, t)
        d = json.load(open(os.path.join(self.s.etat, 'dns_reseaux.json')))
        self.assertEqual([x['ip'] for x in d['serveurs']], ['10.98.0.53', '10.98.0.54'], 'adresses invalides, doublons et espaces refusés')
        self.assertEqual(d['serveurs'][0]['nom'], 'DC <b>1</b>', 'texte gardé tel quel (la page l\'échappe à l\'affichage)')
        self.assertEqual(d['serveurs'][0]['secours'], ['10.98.0.63'], 'réplicas : 3 premiers, contrôlés, sans le principal')
        self.assertEqual(d['serveurs'][1]['secours'], [])
        self.assertEqual(d['reseaux'], {'10.98.7.0/24': '10.98.0.54', '10.99.0.0/16': '10.98.0.53'},
                         'réseau canonique ; serveur non déclaré, préfixe trop large, chemin ou retour à la ligne : refusés')
        self.assertTrue(os.path.exists(os.path.join(self.s.etat, 'mise_a_jour.demande')))
        conf['clos'] = {'10.98.7.0/24': '2026-12-11T14:10:00', '10.98.8.0/24': '<script>', 'x': '2026-12-11T14:10:00'}
        self.s.post('/supervision/admin', {'action': 'enregistrer_dns', 'config': json.dumps(conf)})
        c, t, _ = self.s.post('/supervision/admin', {'action': 'lire_dns'})
        d = json.loads(t); self.assertEqual(c, 200)
        self.assertEqual(d['clos'], {'10.98.7.0/24': '2026-12-11T14:10:00'}, 'tests clos : réseau et date contrôlés')
        self.assertEqual(([x['ip'] for x in d['serveurs']], d['reseaux']), (['10.98.0.53', '10.98.0.54'], {'10.98.7.0/24': '10.98.0.54', '10.99.0.0/16': '10.98.0.53'}))
        self.assertEqual(self.s.post('/supervision/admin', {'action': 'lire_dns'}, role='user')[0], 403)
        c, t, _ = self.s.post('/supervision/admin', {'action': 'enregistrer_dns', 'config': 'pas du json'})
        self.assertEqual((c, json.loads(t)['motif']), (400, 'format'))
        # test d'un réseau : demande déposée, réseau contrôlé, 5 au plus en attente
        for r in ('10.98.7.0/33', '10.98.7.0', 'x/24', '10.98.7.0/24; reboot', ''):
            c, t, _ = self.s.post('/supervision/admin', {'action': 'tester_dns', 'reseau': r})
            self.assertEqual((c, json.loads(t)['motif']), (400, 'reseau'), r)
        c, t, _ = self.s.post('/supervision/admin', {'action': 'tester_dns', 'reseau': '10.98.7.12/24'})
        d = json.loads(t); self.assertEqual(c, 200, t); self.assertEqual(d['reseau'], '10.98.7.0/24')
        f = os.path.join(self.s.etat, 'dns_tests', d['id'] + '.demande')
        self.assertEqual(json.load(open(f))['reseau'], '10.98.7.0/24')
        c, t, _ = self.s.post('/supervision/admin', {'action': 'verifier_dns'})
        d = json.loads(t); self.assertEqual(c, 200, t); self.assertTrue(d['id'].startswith('V-'))
        self.assertTrue(json.load(open(os.path.join(self.s.etat, 'dns_tests', d['id'] + '.demande')))['verifier'])
        self.assertEqual(self.s.post('/supervision/admin', {'action': 'verifier_dns'}, role='user')[0], 403)
        for _ in range(6):
            c, t, _ = self.s.post('/supervision/admin', {'action': 'tester_dns', 'reseau': '10.98.7.0/24'})
        self.assertEqual(c, 429)

    def test_page_et_modules_sans_cache_perime(self):
        c, t, h = self.s.get('/supervision/')
        self.assertEqual(c, 200); self.assertEqual(h.get('Cache-Control'), 'no-cache', 'page toujours revalidée après une mise à jour')
        for m in re.findall(r'(?:src|href)="((?:css|js)/[^"]+)"', t):
            c2, t2, h2 = self.s.get('/supervision/' + m)
            self.assertEqual(c2, 200, m); self.assertTrue(t2.strip(), m); self.assertEqual(h2.get('Cache-Control'), 'no-cache', m)

    def test_appareils_manuels(self):
        f = os.path.join(self.s.public, 'donnees', 'appareils_manuels.json')
        if os.path.exists(f): os.remove(f)
        P = lambda d, role='admin': self.s.post('/supervision/admin', d, role=role)
        for mauvais in ({'mac': 'aa:bb', 'type': 'poste'}, {'mac': 'aa:bb:cc:dd:ee:ff', 'type': 'grille-pain'}, {'mac': 'aa:bb:cc:dd:ee:ff;x', 'type': 'poste'}):
            with self.subTest(d=mauvais):
                self.assertEqual(P(dict(mauvais, action='modifier_appareil'))[0], 400)
        self.assertEqual(P({'action': 'modifier_appareil', 'mac': 'aa:bb:cc:dd:ee:ff', 'type': 'poste'}, role='user')[0], 403)
        c, t, _ = P({'action': 'modifier_appareil', 'mac': 'AA:BB:CC:DD:EE:FF', 'type': 'imprimante', 'nom': f'Copieur {PIEGE}\n\x01' + 'x' * 90})
        self.assertEqual(c, 200, t)
        d = json.load(open(f))['appareils']['aa:bb:cc:dd:ee:ff']
        self.assertEqual(d['t'], 'imprimante'); self.assertLessEqual(len(d['n']), 60); self.assertNotIn('\n', d['n'])
        self.assertEqual(P({'action': 'modifier_appareil', 'mac': 'aa:bb:cc:dd:ee:ff', 'type': "contrôle d'accès"})[0], 200, 'type avec apostrophe')
        for mauvais in ('pc', 'pc-0000', 'PC##;x', '#' * 41):
            with self.subTest(forme=mauvais):
                code = P({'action': 'motif_nom', 'forme': mauvais, 'type': 'poste'})[0]
                self.assertEqual(code, 400, 'forme sans # ou caractères interdits')
        self.assertEqual(P({'action': 'motif_nom', 'forme': 'PC-####', 'type': 'poste'})[0], 200)
        j = json.load(open(f)); self.assertEqual(j['motifs'], {'pc-####': 'poste'}); self.assertEqual(j['appareils']['aa:bb:cc:dd:ee:ff']['t'], "contrôle d'accès")
        self.assertEqual(P({'action': 'modifier_appareil', 'mac': 'aa:bb:cc:dd:ee:ff', 'type': 'auto'})[0], 200)
        self.assertEqual(P({'action': 'motif_nom', 'forme': 'pc-####', 'type': 'auto'})[0], 200)
        j = json.load(open(f)); self.assertEqual((j['appareils'], j['motifs']), ({}, {}), 'retour à la détection automatique')

    def test_rafraichir_mac(self):
        d = os.path.join(self.s.etat, 'rafraichir')
        shutil.rmtree(d, ignore_errors=True)
        for mauvais in ('', 'a', '1,,2', '1;2', '1 2', '-3', '1,' * 200 + '1', '0', '12345678901'):
            with self.subTest(v=mauvais):
                self.assertEqual(self.s.post('/supervision/admin', {'action': 'rafraichir_mac', 'switchs': mauvais})[0], 400)
        self.assertEqual(self.s.post('/supervision/admin', {'action': 'rafraichir_mac', 'switchs': '3'}, role='user')[0], 403)
        self.assertEqual(self.s.post('/supervision/action', {'action': 'rafraichir_mac', 'switchs': '3'})[0], 403, 'adresse publique : refusé')
        c, t, _ = self.s.post('/supervision/admin', {'action': 'rafraichir_mac', 'switchs': '3,12,3'})
        r = json.loads(t); self.assertEqual(c, 200, t); self.assertTrue(re.fullmatch(r'M-\d{8}-\d{6}-[0-9a-f]{4}', r['id']))
        self.assertEqual(json.load(open(os.path.join(d, r['id'] + '.demande')))['switchs'], [3, 12], 'doublons retirés, nombres seulement')
        for _ in range(5):
            c, t, _ = self.s.post('/supervision/admin', {'action': 'rafraichir_mac', 'switchs': '4'})
        self.assertEqual(c, 429, 'au plus 5 demandes en attente')
        shutil.rmtree(d, ignore_errors=True)

    def test_action_inconnue(self):
        self.assertEqual(self.s.post('/supervision/admin', {'action': 'shell'})[0], 400)

    def test_suppression_noms_pieges(self):
        for f in ('../../../etc/passwd', 'info.json', 'supervision-reseau-sauvegarde-2026-12-10.tar.gz/../../x',
                  'supervision-reseau-sauvegarde-2026-12-10.tar.gz\x00.txt', 'supervision-reseau-sauvegarde-2026-1-1.tar.gz'):
            with self.subTest(f=f):
                self.assertEqual(self.s.post('/supervision/admin', {'action': 'supprimer_sauvegarde', 'fichier': f})[0], 400)
        self.assertEqual(len(os.listdir(self.sauv)), 4, 'aucun fichier supprimé')

    def test_suppression(self):
        info = json.load(open(os.path.join(self.sauv, 'info.json')))
        f = info['archives'][1]['fichier']
        self.assertEqual(self.s.post('/supervision/admin', {'action': 'supprimer_sauvegarde', 'fichier': f}, role='user')[0], 403)
        c, t, _ = self.s.post('/supervision/admin', {'action': 'supprimer_sauvegarde', 'fichier': f})
        self.assertEqual(c, 200, t)
        self.assertFalse(os.path.exists(os.path.join(self.sauv, f)))
        self.assertNotIn(f, [a['fichier'] for a in json.load(open(os.path.join(self.sauv, 'info.json')))['archives']])
        self.assertEqual(self.s.post('/supervision/admin', {'action': 'supprimer_sauvegarde', 'fichier': f})[0], 404, 'déjà supprimée')

    def test_parametres_filtres(self):
        p = dict(titre=f'Réseau {PIEGE}\n\x07', sousTitre='{n} switchs', logo='javascript:alert(1)', fond='https://ailleurs.example/x.png',
                 fondSombre=500, actuPage=60, actuTv='30', fondOu='partout', logoBlanc='oui',
                 facades={'5130 24G': 'aruba', 'X': '<script>'}, icones={'Ville': 'i_mairie', 'Campus': 'i_ecole"onclick'},
                 inconnu='x', __proto__={'a': 1}, coupuresSeuil=7, vignettes=['sa', 'pe', 'sa', 'inconnue', 3, 'ap_imprimante', 'wf'], blocs=['tableau', 'vignettes', 'entites'], logoTaille=200, ignores=['sw3', 'sw3', '../x', 7, 'Mairie-sw 1'], alimUnique=['sw4', '<b>', 'sw4'], alimModeles=['2530-24G', 3],
                 lents={'sw1|112': 'verif', 'sw1|114': 'normal', 'sw1|x': 'normal', '../a|1': 'verif', 'sw2|5': 'peut-être'}, ordreEntites=['Ville', 'Ville', {'x': 1}, 'Campus\n'], ordreSwitchs='sw1',
                 widgets=[dict(id='w1', type='trafic', largeur='moitie', hauteur='x', titre=f'Débit {PIEGE}', opacite=250,
                               couleurs={'recu': '#FF0000', 'fond': 'red', 'autre': '#000000', 'bord': '#00ff00;background:url(x)'},
                               options={'periode': '7j', 'mesure': 'tous', 'entite': 'Ville', 'mode': '<b>'}),
                          dict(id='w1', type='trafic'), dict(id='w2', type='inconnu'), dict(id='../x', type='trafic'), 'w3'])
        c, t, _ = self.s.post('/supervision/admin', {'action': 'enregistrer_parametres', 'parametres': json.dumps(p)})
        self.assertEqual(c, 200, t)
        r = json.load(open(os.path.join(self.s.public, 'donnees', 'parametres.json'), encoding='utf-8'))
        self.assertEqual(r['titre'], f'Réseau {PIEGE}', 'texte gardé tel quel (affiché sans être interprété), caractères de contrôle retirés')
        self.assertEqual(r['sousTitre'], '{n} switchs')
        for k in ('logo', 'fond', 'fondSombre', 'fondOu', 'logoBlanc', 'inconnu', '__proto__'):
            self.assertNotIn(k, r, f'{k} refusé')
        self.assertEqual((r['actuPage'], r['actuTv']), (60, 30))
        self.assertEqual(r['facades'], {'5130 24G': 'aruba'})
        self.assertEqual(r['icones'], {'Ville': 'i_mairie'})
        self.assertEqual(r['ordreEntites'], ['Ville', 'Campus'], 'ordre des tuiles : textes seulement, sans doublon')
        self.assertNotIn('ordreSwitchs', r, 'une liste attendue')
        self.assertNotIn('coupuresSeuil', r, 'seuil des coupures : 5, 10 ou 20 seulement')
        self.assertEqual(r['vignettes'], ['sa', 'pe', 'ap_imprimante', 'wf'], 'vignettes : catalogue fermé, sans doublon')
        self.assertEqual(r['blocs'], ['tableau', 'vignettes', 'entites'])
        self.assertNotIn('logoTaille', r, 'taille du logo : 32 à 80 px')
        self.assertEqual(r['ignores'], ['sw3', 'Mairie-sw 1'], 'switchs ignorés : noms de fichier sûrs, sans doublon')
        self.assertEqual((r['alimUnique'], r['alimModeles']), (['sw4'], ['2530-24G']))
        self.assertEqual(r['lents'], {'sw1|112': 'verif', 'sw1|114': 'normal'}, 'verdicts : clés « fichier|numéro », normal ou verif seulement')
        for mauvais in (['tableau', 'tableau', 'entites'], ['vignettes', 'entites'], ['a', 'b', 'c']):
            c, t, _ = self.s.post('/supervision/admin', {'action': 'enregistrer_parametres', 'parametres': json.dumps({'blocs': mauvais})})
            self.assertNotIn('blocs', json.load(open(os.path.join(self.s.public, 'donnees', 'parametres.json'), encoding='utf-8')), mauvais)
        self.assertEqual(r['widgets'], [dict(id='w1', type='trafic', largeur='moitie', hauteur='m', titre=f'Débit {PIEGE}', couleurs={'recu': '#ff0000'},
                                             opacite=100, options={'periode': '7j', 'mesure': 'tous', 'entite': 'Ville', 'mode': 'sens'})],
                         'widgets : types, options et couleurs connus seulement, identifiants uniques')

    def test_parametres_image_et_retrait(self):
        png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
        self.assertEqual(self.s.post('/supervision/admin', {'action': 'enregistrer_parametres', 'parametres': json.dumps({'logo': png})})[0], 200)
        f = os.path.join(self.s.public, 'donnees', 'parametres.json')
        self.assertEqual(json.load(open(f))['logo'], png)
        self.assertEqual(self.s.post('/supervision/admin', {'action': 'enregistrer_parametres', 'parametres': '{"facades":{}}'})[0], 200)
        self.assertEqual(open(f).read().split('"facades":')[1].strip()[:2], '{}', 'table vide écrite {} et non []')
        self.assertEqual(self.s.post('/supervision/admin', {'action': 'enregistrer_parametres', 'parametres': 'pas du json'})[0], 400)
        self.assertEqual(self.s.post('/supervision/admin', {'action': 'retirer_parametres'})[0], 200)
        self.assertFalse(os.path.exists(f))
        self.assertTrue(os.path.exists(f + '.precedent'))


if __name__ == '__main__':
    unittest.main(verbosity=1)
