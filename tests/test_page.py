"""test_page.py - Supervision Réseau - tests de la page web/supervision.html dans un vrai navigateur (facultatif).

Nécessite Playwright et Chromium (poste de développement : pip install playwright && playwright install chromium) ;
ignoré s'ils sont absents (le serveur n'en a pas besoin). Données fictives avec pièges, en-têtes de sécurité de nginx (CSP),
comptes « user » et « admin » imités par routeur.php.
"""
import json
import os
import shutil
import sys
import unittest

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from outils_test import PIEGE, ServeurPHP, banc  # noqa: E402

try:
    from playwright.sync_api import sync_playwright
except ImportError:
    sync_playwright = None


def chrome():
    for c in (os.environ.get('SW_CHROME'), '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'):
        if c and os.path.exists(c):
            return c
    return None


@unittest.skipUnless(sync_playwright and shutil.which('php'), 'Playwright ou php absent')
class Page(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.r = banc()
        cls.s = ServeurPHP(cls.r)
        cls.pw = sync_playwright().start()
        opts = {'args': ['--no-sandbox']}
        if chrome():
            opts['executable_path'] = chrome()
        cls.b = cls.pw.chromium.launch(**opts)

    @classmethod
    def tearDownClass(cls):
        cls.b.close(); cls.pw.stop(); cls.s.arreter(); shutil.rmtree(cls.r, ignore_errors=True)

    def ouvrir(self, chemin='/supervision/', role='admin'):
        c = self.b.new_context(viewport={'width': 1300, 'height': 900}, accept_downloads=True)
        c.add_cookies([dict(name='role', value=role, domain='127.0.0.1', path='/')])
        pg = c.new_page()
        pg.erreurs, pg.csp = [], []
        pg.on('pageerror', lambda e: pg.erreurs.append(str(e)))
        pg.on('console', lambda m: pg.csp.append(m.text) if 'Content Security Policy' in m.text else None)
        pg.on('dialog', lambda d: (pg.erreurs.append('fenêtre : ' + d.message), d.dismiss()))
        pg.goto(self.s.url + chemin)
        pg.wait_for_timeout(1200)
        return c, pg

    def propre(self, pg):
        self.assertEqual(pg.erreurs, [], 'erreurs JavaScript')
        self.assertEqual(pg.csp, [], 'ressources bloquées par la CSP')
        self.assertIsNone(pg.evaluate('window.__xss'), 'un piège HTML a été exécuté')

    def test_accueil_et_recherche(self):
        c, pg = self.ouvrir()
        self.assertGreaterEqual(pg.locator('.tuile').count(), 5)
        self.assertIn('10 switchs', pg.inner_text('#soustitre'))
        w0 = pg.evaluate("document.getElementById('recherche_sw').offsetWidth")
        pg.click('#recherche_sw'); pg.wait_for_timeout(700)
        self.assertGreater(pg.evaluate("document.getElementById('recherche_sw').offsetWidth"), w0, 's\'allonge dès le clic')
        pg.type('#recherche_sw', 'interco', delay=20); pg.wait_for_timeout(900)
        self.assertIn('Descriptions de ports', pg.inner_text('#resultats_app')); self.assertIn('interco coeur', pg.inner_text('#resultats_app'))
        pg.fill('#recherche_sw', '')
        pg.type('#recherche_sw', 'poste-1', delay=20); pg.wait_for_timeout(900)
        self.assertGreater(pg.evaluate("document.getElementById('recherche_sw').offsetWidth"), w0, 'le champ s\'allonge')
        pg.type('#recherche_sw', '<img', delay=20); pg.wait_for_timeout(500)
        self.propre(pg); c.close()

    def test_facade(self):
        c, pg = self.ouvrir('/supervision/?sw=sw1')
        self.assertGreater(pg.locator('svg').count(), 0)
        self.propre(pg); c.close()

    def test_ports_libres(self):
        c, pg = self.ouvrir()
        t = pg.locator('#tuiles_accueil .tuile[data-k=pl] b')
        self.assertEqual(t.get_attribute('data-n'), '30', '10 switchs x 3 ports libres à 30 jours (40 j, 100 j, jamais)')
        pg.click('#tuiles_accueil .tuile[data-k=pl]'); pg.wait_for_timeout(600)
        self.assertIn('Ports libres', pg.inner_text('#detail_kpi'))
        pg.click('#detail_kpi .seuil button[data-j="90"]'); pg.wait_for_timeout(900)
        self.assertEqual(pg.locator('#tuiles_accueil .tuile[data-k=pl] b').get_attribute('data-n'), '20', 'à 90 jours : 100 j et jamais')
        pg.click('#detail_kpi .seuil button[data-j="30"]'); pg.wait_for_timeout(600)
        self.propre(pg); c.close()
        c, pg = self.ouvrir('/supervision/?sw=sw1&libres=1')
        self.assertIn('reperer', pg.get_attribute('#facades', 'class'))
        self.assertEqual(pg.locator('svg .port.libre').count(), 3, 'ports 5, 10 et 20')
        self.assertEqual(pg.locator('#liste tbody tr').count(), 3, 'liste filtrée sur les ports libres')
        pg.hover('svg .port.libre >> nth=0'); pg.wait_for_timeout(200)
        self.assertIn('Port libre', pg.inner_text('#bulle'))
        self.propre(pg); c.close()

    def test_fiche_intervention(self):
        c, pg = self.ouvrir('/supervision/?sw=sw1')
        pg.context.add_init_script("window.print = () => { try { window.top.__imprime = (window.top.__imprime || 0) + 1; } catch (e) {} };")
        self.assertEqual(pg.locator('#soustitre #b_rapport').count(), 1, 'bouton dans l\'en-tête du switch')
        pg.click('#b_rapport'); pg.wait_for_timeout(2500)
        doc = pg.get_attribute('#ex_impr', 'srcdoc')
        for t in ('1 coupure en 24 h (port signalé : borne wifi)', "Fiche d'intervention", 'Points d', 'Ports en erreur (1)', 'Ports qui coupent (3)', 'Autres alertes (charge, switch de bureau, PoE) (1)', 'Liaisons réseau', 'Ports libres (3', 'Tous les ports (28)', 'Commandes utiles', 'save force', "Notes d'intervention", '<svg'):
            self.assertIn(t, doc)
        self.assertNotIn('<img src=x', doc, 'nom piégé échappé')
        self.assertEqual(pg.evaluate('window.__imprime'), 1, 'impression lancée une fois')
        self.assertIsNone(pg.frame_locator('#ex_impr').locator('body').evaluate('() => window.__xss'))
        self.propre(pg); c.close()

    def test_reseaux_et_dns(self):
        c, pg = self.ouvrir('/supervision/?dns=')
        self.assertIn('administrateur', pg.inner_text('#dns_role'))
        self.assertEqual(pg.inner_text('#titre'), 'Réseaux et DNS')
        self.assertNotIn('illisible', pg.inner_text('#dns_etat'), 'pas de faux message quand rien n\'est encore enregistré')
        lignes = lambda: pg.eval_on_selector_all('#dns_reseaux tr[data-r]', 'l => l.map(e => e.dataset.r)')
        self.assertEqual(lignes(), ['10.98.0.0/24', '10.98.7.0/24', '10.98.8.0/24'], 'réseaux sans appareil masqués par défaut')
        pg.check('#dns_vides'); self.assertEqual(len(lignes()), 4); pg.uncheck('#dns_vides')
        # tri par colonne : réseau (adresses), second clic = inverse, DNS (déclarés d'abord), retour aux appareils
        pg.click('th[data-tri="reseau"]'); self.assertEqual(lignes(), ['10.98.0.0/24', '10.98.7.0/24', '10.98.8.0/24'])
        pg.click('th[data-tri="reseau"]'); self.assertEqual(lignes(), ['10.98.8.0/24', '10.98.7.0/24', '10.98.0.0/24'])
        pg.click('th[data-tri="dns"]'); self.assertEqual(lignes(), ['10.98.8.0/24', '10.98.0.0/24', '10.98.7.0/24'])
        pg.click('th[data-tri="appareils"]'); self.assertEqual(lignes(), ['10.98.0.0/24', '10.98.7.0/24', '10.98.8.0/24'])
        # échec : aucun DNS n'a répondu au test (10.98.0.0/24), DNS attribué injoignable au dernier passage (10.98.8.0/24)
        ko = lambda rz: pg.locator(f'#dns_reseaux tr[data-r="{rz}"] .dns-ko').count()
        self.assertEqual((ko('10.98.0.0/24'), ko('10.98.7.0/24'), ko('10.98.8.0/24')), (1, 0, 1))
        self.assertIn("n'a pas répondu", pg.get_attribute('#dns_reseaux tr[data-r="10.98.8.0/24"] .dns-ko', 'title'))
        t = pg.inner_text('#dns_serveurs')         # « Vérifier les serveurs » : le principal ne répond pas, le réplica oui
        self.assertIn('réplica seulement', t); self.assertIn('12 ms', t); self.assertIn('pas de réponse', t)
        self.assertIn('répondu par le réplica 10.98.0.63', pg.inner_text('#dns_reseaux'))
        pg.fill('#dns_filtre', 'sans nom'); self.assertEqual(lignes(), ['10.98.7.0/24']); pg.fill('#dns_filtre', '')
        t = pg.inner_text('#dns_reseaux')
        self.assertIn('poste-accueil-2', t); self.assertIn('conseillé : DC principal (10.98.0.53)', t); self.assertIn('nom fabriqué', pg.inner_html('#dns_reseaux'))
        self.assertEqual(pg.input_value('select[data-dns="10.98.8.0/24"]'), '10.98.0.53')
        self.assertIn('Valider : DC principal (10.98.0.53)', pg.inner_text('[data-valider="10.98.7.0/24"]'))
        self.assertEqual(pg.locator('[data-fermer="10.98.7.0/24"]').count(), 1, 'clore sans changer aussi proposé')
        pg.click('[data-valider="10.98.7.0/24"]'); pg.wait_for_timeout(100)
        self.assertEqual(pg.input_value('select[data-dns="10.98.7.0/24"]'), '10.98.0.53', 'DNS conseillé attribué')
        self.assertEqual(pg.locator('#dns_reseaux tr.dns-test').count(), 1, 'test replié une fois validé (reste celui de 10.98.0.0/24)')
        self.assertIn('test validé', pg.inner_text('#dns_reseaux'))
        pg.click('[data-voir="10.98.7.0/24"]'); pg.wait_for_timeout(100)
        self.assertEqual(pg.locator('#dns_reseaux tr.dns-test').count(), 2, '« voir » rouvre pour mémoire')
        self.assertEqual(pg.locator('[data-valider="10.98.7.0/24"], [data-utiliser^="10.98.7.0/24"]').count(), 0, 'plus de bouton sur un test clos')
        pg.click('[data-voir="10.98.7.0/24"]'); pg.wait_for_timeout(100)
        pg.wait_for_timeout(900); self.assertIn('Enregistré à', pg.inner_text('#dns_etat'), 'enregistré aussitôt')
        pg.fill('#dns_ip', '10.98.0.300'); pg.click('#dns_ajouter'); self.assertIn('IPv4', pg.inner_text('#dns_err'))
        # modifier un serveur sans le retirer : réplicas, puis adresse et libellé (les réseaux attribués suivent)
        pg.click('[data-modifier="0"]'); pg.fill('#ed_sec', '10.98.0.63, pas-une-ip'); pg.click('#ed_ok'); self.assertIn('Réplicas', pg.inner_text('#dns_err'))
        pg.fill('#ed_sec', '10.98.0.63 10.98.0.64'); pg.click('#ed_ok'); pg.wait_for_timeout(900)
        self.assertEqual(json.load(open(os.path.join(self.s.etat, 'dns_reseaux.json')))['serveurs'][0]['secours'], ['10.98.0.63', '10.98.0.64'])
        pg.click('[data-modifier="0"]'); pg.fill('#ed_ip', '10.98.0.99'); pg.click('#ed_annuler')
        self.assertIn('10.98.0.53', pg.inner_text('#dns_serveurs'), 'Annuler ne change rien')
        pg.click('[data-modifier="0"]'); pg.fill('#ed_ip', '10.98.0.55'); pg.fill('#ed_nom', 'DC principal bis'); pg.press('#ed_nom', 'Enter'); pg.wait_for_timeout(900)
        d = json.load(open(os.path.join(self.s.etat, 'dns_reseaux.json')))
        self.assertEqual((d['serveurs'][0]['ip'], d['serveurs'][0]['nom']), ('10.98.0.55', 'DC principal bis'))
        self.assertEqual(d['reseaux'], {'10.98.7.0/24': '10.98.0.55', '10.98.8.0/24': '10.98.0.55'}, 'réseaux attribués : suivent la nouvelle adresse')
        pg.fill('#dns_ip', '10.98.0.54'); pg.fill('#dns_nom', 'AD 2'); pg.click('#dns_ajouter')
        self.assertIn('AD 2', pg.inner_text('#dns_serveurs'))
        pg.select_option('select[data-dns="10.98.0.0/24"]', '10.98.0.54'); pg.wait_for_timeout(900)
        self.assertIn('2 serveur(s), 3 réseau(x)', pg.inner_text('#dns_etat'))
        d = json.load(open(os.path.join(self.s.etat, 'dns_reseaux.json')))
        self.assertEqual(d['reseaux'], {'10.98.0.0/24': '10.98.0.54', '10.98.7.0/24': '10.98.0.55', '10.98.8.0/24': '10.98.0.55'})
        # rechargement : les serveurs et attributions viennent de la configuration enregistrée, pas de la liste (encore ancienne)
        pg.reload(); pg.wait_for_timeout(1200)
        self.assertIn('AD 2', pg.inner_text('#dns_serveurs')); self.assertEqual(pg.input_value('select[data-dns="10.98.0.0/24"]'), '10.98.0.54')
        self.assertIn('Configuration enregistrée le', pg.inner_text('#dns_etat'))
        self.assertEqual(pg.locator('#dns_reseaux tr.dns-test').count(), 1, 'test de 10.98.7.0/24 toujours clos après rechargement')
        pg.click('[data-tester="10.98.0.0/24"]'); pg.wait_for_timeout(600)
        self.assertEqual(len([f for f in os.listdir(os.path.join(self.s.etat, 'dns_tests')) if f.endswith('.demande')]), 1)
        self.assertIn('Test en cours', pg.inner_text('#dns_reseaux'))
        pg.click('#dns_verifier'); pg.wait_for_timeout(600)
        self.assertEqual(len([f for f in os.listdir(os.path.join(self.s.etat, 'dns_tests')) if f.startswith('V-')]), 1, 'demande de vérification déposée')
        self.assertIn('Vérification en cours', pg.inner_text('#dns_verifier'))
        self.propre(pg); c.close()
        c, pg = self.ouvrir('/supervision/?dns=', role='user')
        self.assertIn('lecture seule', pg.inner_text('#dns_role'))
        self.assertEqual(pg.locator('[data-tester], [data-modifier]').count(), 0); self.assertTrue(pg.is_disabled('#dns_ajouter'))
        self.assertFalse(pg.is_visible('#dns_verifier'))
        self.assertTrue(pg.is_disabled('select[data-dns="10.98.0.0/24"]'))
        self.propre(pg); c.close()

    def test_commandes(self):
        c, pg = self.ouvrir('/supervision/?sw=sw1')
        self.assertEqual(pg.locator('#b_ssh').count(), 0, 'pas de bouton SSH')
        # aide-mémoire Comware, avec le vrai nom de port ; filtre
        pg.click('#b_lexique'); pg.wait_for_timeout(200)
        t = pg.inner_text('#lx_corps')
        self.assertIn('display interface GigabitEthernet1/0/1', t)
        self.assertIn('save force', t)
        pg.fill('#lx_filtre', 'poe'); pg.wait_for_timeout(100)
        self.assertIn('poe enable', pg.inner_text('#lx_corps')); self.assertNotIn('save force', pg.inner_text('#lx_corps'))
        pg.select_option('#lx_famille', 'procurve'); pg.fill('#lx_filtre', ''); pg.wait_for_timeout(100)
        self.assertIn('write memory', pg.inner_text('#lx_corps'))
        pg.keyboard.press('Escape')
        # fiche du port : commandes prêtes pour ce port
        pg.click('svg .port[data-id="113"]'); pg.wait_for_timeout(300)
        t = pg.inner_text('#p_corps')
        self.assertIn('commandes pour ce port', t.lower()); self.assertIn('undo shutdown', t); self.assertIn('display interface GigabitEthernet1/0/13', t)
        self.assertIn('poe enable', t); self.assertIn('virtual-cable-test', t); self.assertIn('port access vlan 1', t)
        self.propre(pg); c.close()

    def test_ports_mixtes(self):
        c, pg = self.ouvrir('/supervision/?sw=sw1')
        # 23 en fibre : cuivre grisé + cage active ; 24 en cuivre : prise active + cage grisée
        self.assertEqual(pg.locator('svg .port[data-id="123"]').count(), 2)
        self.assertEqual(pg.locator('svg .port.mixte-vide[data-id="123"]').count(), 1)
        self.assertEqual(pg.locator('svg .port.mixte-vide[data-id="124"]').count(), 1)
        self.assertIn('mixtes 23-24', pg.inner_text('#facades'))
        pg.hover('svg .port:not(.mixte-vide)[data-id="123"]'); pg.wait_for_timeout(200)
        self.assertIn('fibre utilisée', pg.inner_text('#bulle'))
        self.propre(pg); c.close()

    def test_ports_a_surveiller(self):
        c, pg = self.ouvrir('/supervision/?sw=sw1')
        # trois catégories séparées : coupures (6, 9 borne, 25 liaison), erreurs (4), autres alertes (12 : PoE en défaut)
        for k, ids in (('cp', {'106', '109', '125'}), ('er', {'104'}), ('au', {'112'})):
            with self.subTest(k=k):
                vus = set(pg.eval_on_selector_all(f'svg .port.a-{k}', 'l => l.map(e => e.dataset.id)'))
                self.assertEqual(vus, ids)
                self.assertIn(str(len(ids)), pg.inner_text(f'#b_rep_{k}'))
                pg.click(f'#b_rep_{k}'); pg.wait_for_timeout(300)
                cl = pg.get_attribute('#facades', 'class')
                self.assertIn(f'reperer-{k}', cl)
                self.assertEqual([x for x in ('cp', 'er', 'au') if f'reperer-{x}' in cl], [k], 'une seule catégorie à la fois')
                self.assertEqual(pg.locator('#liste tbody tr').count(), len(ids), 'tableau filtré sur la même catégorie')
                self.assertIn('actif', pg.get_attribute(f'#vue_switch .filtre[data-f={k}]', 'class'))
        pg.click('#vue_switch .filtre[data-f=au]'); pg.wait_for_timeout(300)        # puce du tableau = même bouton
        self.assertNotIn('reperer', pg.get_attribute('#facades', 'class'))
        pg.click('#vue_switch .filtre[data-f=er]'); pg.wait_for_timeout(300)
        self.assertIn('reperer-er', pg.get_attribute('#facades', 'class'))
        pg.click('#b_libres'); pg.wait_for_timeout(300)
        cl = pg.get_attribute('#facades', 'class')
        self.assertIn('reperer-libres', cl); self.assertNotIn('reperer-er', cl)
        self.propre(pg); c.close()
        for adr, k in (('&rep=er', 'er'), ('&rep=cp', 'cp'), ('&surv=1', 'cp')):
            c, pg = self.ouvrir('/supervision/?sw=sw1' + adr)
            self.assertIn(f'reperer-{k}', pg.get_attribute('#facades', 'class'), adr)
            self.propre(pg); c.close()

    def test_poe(self):
        c, pg = self.ouvrir('/supervision/?sw=sw1')
        self.assertEqual(pg.locator('svg path.poe').count(), 5, '4 ports alimentés et 1 en défaut')
        self.assertIn('ports alimentés en PoE', pg.inner_text('#tuiles'))
        pg.click('.filtre[data-f="poe"]'); pg.wait_for_timeout(300)
        self.assertEqual(pg.locator('#liste tbody tr').count(), 4)
        pg.hover('svg .port[data-id="102"]'); pg.wait_for_timeout(200)
        self.assertIn('PoE : alimente un appareil', pg.inner_text('#bulle'))
        self.propre(pg); c.close()

    def test_etat_des_services(self):
        c, pg = self.ouvrir()
        self.assertIn('ko', pg.get_attribute('#info_pastille', 'class'), 'une panne : pastille rouge')
        pg.click('#b_info'); pg.wait_for_timeout(700)
        self.assertIn('1 point en panne', pg.inner_text('#info_bilan'))
        self.assertEqual(pg.locator('#info_corps .sv').count(), 5)
        self.assertEqual(pg.locator('.sv-etat.ko').inner_text(), '✕ Arrêté')
        pg.click('.sv-etat.ko'); pg.wait_for_timeout(200)
        self.assertTrue(pg.locator('.sv.ko .sv-aide').is_visible(), 'la commande s\'affiche au clic')
        self.assertIn('etat-ko', pg.get_attribute('#b_info', 'class'), 'le bouton entier change d\'aspect')
        self.assertIn('R-20261210-220000-ab12', pg.inner_text('#info_corps'), 'journal des relances')
        pg.click('.sv-relancer'); pg.wait_for_timeout(200)
        self.assertIn('Confirmer', pg.inner_text('.sv-relancer'), 'premier clic : confirmation demandée')
        pg.click('.sv-relancer'); pg.wait_for_timeout(1200)
        self.assertRegex(pg.inner_text('.sv.ko .sv-msg'), r'Demande R-\d{8}-\d{6}-[0-9a-f]{4} envoyée')
        self.propre(pg); c.close()
        c, pg = self.ouvrir(role='user')
        pg.click('#b_info'); pg.wait_for_timeout(900)
        self.assertEqual(pg.locator('.sv-relancer').count(), 0, 'pas de bouton Relancer sans le rôle administrateur')
        self.propre(pg); c.close()

    def test_vue_vlan(self):
        c, pg = self.ouvrir('/supervision/?vlan=')
        self.assertEqual(pg.locator('.vl-carte').count(), 2, 'deux VLAN')
        pg.fill('#vlan_choix', 'bureau'); pg.wait_for_timeout(300)
        self.assertEqual(pg.locator('.vl-carte').count(), 1, 'filtre par nom')
        self.propre(pg); c.close()
        c, pg = self.ouvrir('/supervision/?vlan=10')
        self.assertIn('VLAN 10', pg.inner_text('#titre'))
        self.assertEqual(pg.locator('#tuiles_vlan .tuile b >> nth=1').get_attribute('data-n'), '120', '10 switchs x 12 ports d\'accès')
        self.assertEqual(pg.locator('.vl-port.liaison').count(), 10)
        self.propre(pg); c.close()
        c, pg = self.ouvrir()
        pg.type('#recherche_sw', 'vlan 20', delay=20); pg.wait_for_timeout(900)
        self.assertEqual(pg.locator('#resultats_vlan .vl-carte').count(), 1, 'la recherche propose le VLAN')
        self.propre(pg); c.close()
        c, pg = self.ouvrir('/supervision/?vlan=20')                   # nom piégé : affiché, jamais exécuté
        self.propre(pg); c.close()

    def test_rafraichir_mac(self):
        d = os.path.join(self.s.etat, 'rafraichir'); shutil.rmtree(d, ignore_errors=True)
        demandes = lambda: [json.load(open(os.path.join(d, f)))['switchs'] for f in sorted(os.listdir(d))] if os.path.isdir(d) else []
        c, pg = self.ouvrir(role='user')
        self.assertIn('Adresses MAC', pg.inner_text('#etat'), 'dernier relevé des MAC en haut à droite')
        self.assertTrue(pg.is_hidden('#b_sel'), 'utilisateur : pas de rafraîchissement')
        c.close()
        c, pg = self.ouvrir('/supervision/?sw=sw1', role='user'); pg.wait_for_timeout(500)
        self.assertTrue(pg.is_hidden('#b_mac')); self.assertIn('Adresses MAC : relevé', pg.inner_text('#etat'))
        c.close()
        c, pg = self.ouvrir('/supervision/?sw=sw1'); pg.wait_for_timeout(500)
        pg.click('#b_mac'); pg.wait_for_timeout(800)
        self.assertEqual(demandes(), [[2]], 'switch de la page')
        self.assertTrue(pg.is_disabled('#b_mac')); self.assertIn('en attente', pg.inner_text('#etat'))
        self.propre(pg); c.close(); shutil.rmtree(d, ignore_errors=True)
        c, pg = self.ouvrir()
        t = pg.inner_text('#etat'); self.assertIn('dernier relevé', t)
        pg.click('#b_sel'); pg.wait_for_timeout(500)
        self.assertTrue(pg.evaluate("document.body.classList.contains('mode-sel')"))
        self.assertGreater(pg.locator('.entite.ouverte').count(), 1, 'entités ouvertes pour choisir')
        pg.click('.sw[data-f="sw0"]'); pg.click('.sw[data-f="sw5"]'); pg.click('.sw[data-f="sw5"]'); pg.click('.sw[data-f="sw2"]')
        self.assertNotIn('sw=', pg.url, 'en sélection, un clic ne quitte pas la page')
        self.assertIn('2 switchs sélectionnés', pg.inner_text('#barre_mode'))
        pg.locator('.entite').first.locator('.ent-tout').click()
        n = pg.locator('.sw.choisi').count(); self.assertGreater(n, 2)
        pg.click('#barre_mode [data-bm="go"]'); pg.wait_for_timeout(900)
        L = demandes(); self.assertEqual(len(L), 1); self.assertEqual(len(L[0]), n); self.assertIn(1, L[0]); self.assertIn(3, L[0])
        self.assertFalse(pg.evaluate("document.body.classList.contains('mode-sel')"), 'mode quitté après la demande')
        self.assertGreater(pg.locator('#sites .puce.mac.attente').count(), 0, 'tuiles : MAC en attente')
        # avancement publié par la collecte : en cours puis fait
        don = os.path.join(self.s.public, 'donnees', 'rafraichir.json')
        json.dump({'encours': {'1': '2026-12-11T17:00:00'}, 'fait': {}, 'arp': {'encours': True}}, open(don, 'w')); pg.wait_for_timeout(6500)
        self.assertIn('MAC en cours', pg.inner_text('.sw[data-f="sw0"]'))
        self.propre(pg); c.close(); os.remove(don); shutil.rmtree(d, ignore_errors=True)

    def test_organiser_et_mise_en_page(self):
        c, pg = self.ouvrir()
        pg.set_viewport_size({'width': 1300, 'height': 1600}); pg.wait_for_timeout(300)
        bas = pg.evaluate("document.querySelector('.pied').getBoundingClientRect().bottom")
        self.assertAlmostEqual(bas, 1600, delta=2, msg='pied de page en bas de l\'écran, même avec peu de contenu')
        pg.set_viewport_size({'width': 1300, 'height': 2600}); pg.wait_for_timeout(300)   # gestes de glisser sans défilement
        pg.click('#b_org'); pg.wait_for_timeout(500)
        ent = lambda: pg.evaluate("[...document.querySelectorAll('#sites .entite')].map(e => e.dataset.site)")
        e0 = ent()
        self.assertEqual(pg.locator('.entite.ouverte').count(), 0, 'rangement : entités fermées, faciles à déplacer')
        pg.drag_and_drop(f'.entite[data-site="{e0[-1]}"] .entite-tete', f'.entite[data-site="{e0[0]}"] .entite-tete', target_position={'x': 5, 'y': 5}); pg.wait_for_timeout(400)
        self.assertEqual(ent()[0], e0[-1], 'entité déplacée en premier')
        pg.click(f'.entite[data-site="{e0[1]}"] .entite-tete'); pg.wait_for_timeout(600)     # ouvrir une entité pour ranger ses switchs
        sws = lambda: pg.evaluate(f"[...document.querySelectorAll('.entite[data-site=\"{e0[1]}\"] .sw')].map(a => a.dataset.f)")
        s0 = sws(); self.assertGreater(len(s0), 1)
        pg.drag_and_drop(f'.sw[data-f="{s0[-1]}"]', f'.sw[data-f="{s0[0]}"]', target_position={'x': 5, 'y': 5}); pg.wait_for_timeout(400)
        self.assertEqual(sws()[0], s0[-1], 'switch déplacé en tête de son entité')
        self.assertNotIn('sw=', pg.url, 'rangement : pas de navigation')
        o = pg.evaluate("JSON.parse(localStorage.getItem('sw_param_v1'))")
        self.assertEqual(o['ordreEntites'][0], e0[-1]); self.assertLess(o['ordreSwitchs'].index(s0[-1]), o['ordreSwitchs'].index(s0[0]))
        # groupes : les entités descendent sous le tableau de bord, puis remontent en premier
        ordre = lambda: pg.evaluate("[...document.querySelectorAll('#blocs > .bloc')].sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top).map(b => b.dataset.b)")
        self.assertEqual(ordre(), ['vignettes', 'entites', 'tableau'])
        self.assertTrue(pg.is_disabled('.bloc[data-b="vignettes"] [data-sens="-1"]'))
        pg.click('.bloc[data-b="entites"] [data-sens="1"]'); pg.wait_for_timeout(300)
        self.assertEqual(ordre(), ['vignettes', 'tableau', 'entites'])
        pg.click('.bloc[data-b="entites"] [data-sens="-1"]'); pg.click('.bloc[data-b="entites"] [data-sens="-1"]'); pg.wait_for_timeout(300)
        self.assertEqual(ordre(), ['entites', 'vignettes', 'tableau'])
        pg.click('#barre_mode [data-bm="fin"]'); pg.wait_for_timeout(200)
        ecart = pg.evaluate("document.querySelector('.bloc[data-b=\"tableau\"]').getBoundingClientRect().top - document.querySelector('#tuiles_accueil').getBoundingClientRect().bottom")
        self.assertGreaterEqual(ecart, 20, 'espace sous les vignettes, quel que soit leur rang')
        self.assertTrue(pg.is_hidden('.bloc-barre >> nth=0'), 'flèches seulement en mode Organiser')
        pg.reload(); pg.wait_for_timeout(1200)
        self.assertEqual(ordre(), ['entites', 'vignettes', 'tableau'], 'ordre des groupes gardé')
        self.assertEqual(ent()[0], e0[-1], 'ordre gardé après rechargement')
        pg.click(f'.entite[data-site="{e0[1]}"] .entite-tete'); pg.wait_for_timeout(600)
        self.assertEqual(sws()[0], s0[-1])
        h = pg.evaluate("(() => { const r = {}; document.querySelectorAll('.entite.ouverte .sw').forEach(a => { const b = a.getBoundingClientRect(); (r[Math.round(b.top)] = r[Math.round(b.top)] || []).push(Math.round(b.height)); }); return Object.values(r); })()")
        for rang in h:
            self.assertEqual(len(set(rang)), 1, f'tuiles d\'une même rangée de même hauteur : {rang}')
        pg.click('#b_org'); pg.click('#barre_mode [data-bm="raz"]'); pg.wait_for_timeout(400)
        self.assertEqual(ent(), e0, 'ordre d\'origine rétabli'); self.assertEqual(ordre(), ['vignettes', 'entites', 'tableau'])
        pg.keyboard.press('Escape'); pg.wait_for_timeout(300)
        self.assertFalse(pg.evaluate("document.body.classList.contains('mode-org')"))
        self.propre(pg); c.close()

    def test_detail_erreurs_et_coupures(self):
        c, pg = self.ouvrir()
        pg.click('.tuile[data-k="pe"]'); pg.wait_for_timeout(700)
        z = pg.inner_text('#detail_kpi_in').lower()
        for t in ('piste', 'part des paquets', 'half duplex', 'forte', 'avant la coupure'):
            self.assertIn(t, z)
        x = pg.evaluate("[...document.querySelectorAll('#detail_kpi_in .dk-table')[0].querySelectorAll('tbody tr')].map(tr => Math.round(tr.children[1].getBoundingClientRect().left))")
        self.assertGreater(len(x), 1); self.assertEqual(len(set(x)), 1, 'colonnes alignées d\'une ligne à l\'autre')
        pg.click('.dk-plus summary'); pg.wait_for_timeout(300)
        self.assertIn('4', pg.inner_text('.dk-plus'), 'valeur figée affichée à part')
        pg.click('.tuile[data-k="pc"]'); pg.wait_for_timeout(700)
        z = pg.inner_text('#detail_kpi_in')
        for t in ('Pourquoi'.upper(), 'Liaison réseau vers', 'Coupé 12 fois en 24 h (seuil 10)', 'Description importante', 'rien à faire'):
            self.assertIn(t, z)
        self.assertRegex(z, r'il y a 3\d min', 'heure de la dernière coupure (marge si la suite est lente)')
        self.assertRegex(z, r'(coupé|rétabli) depuis')
        # seuil réglable : 3 coupures sur un poste (port 13) ne sont pas une alerte à 10, le deviennent à 5 ; 12 coupures (port 6) restent signalées
        self.assertNotIn('Coupé 3 fois', z)
        self.assertIn('10 coupures', pg.inner_text('#detail_kpi_in .seuil button.actif'))
        pg.click('#detail_kpi_in .seuil button[data-c="20"]'); pg.wait_for_timeout(700)
        self.assertNotIn('Coupé 12 fois', pg.inner_text('#detail_kpi_in')); self.assertIn('rien à faire', pg.inner_text('#detail_kpi_in'))
        pg.click('#detail_kpi_in .seuil button[data-c="10"]'); pg.wait_for_timeout(700)
        pg.locator('#detail_kpi_in .dk-table tbody tr').first.click(); pg.wait_for_timeout(800)
        self.assertIn('sw=', pg.url, 'clic sur une ligne : façade du switch')
        self.propre(pg); c.close()

    def test_tableau_de_bord(self):
        c, pg = self.ouvrir()
        pg.evaluate("localStorage.removeItem('sw_param_v1')"); pg.reload(); pg.wait_for_timeout(1500)
        self.assertEqual(pg.locator('#widgets .wg').count(), 1, 'volume de données présent par défaut')
        w = pg.locator('#widgets .wg').first
        t = w.inner_text()
        for m in ('Volume de données', 'maintenant', 'pic', 'volume 24 h', 'ports d\'accès'):
            self.assertIn(m, t)
        self.assertGreater(w.locator('.wg-svg path').count(), 2, 'courbes tracées (le trou de 50 min coupe la courbe)')
        w.locator('.wg-svg').scroll_into_view_if_needed(); box = w.locator('.wg-svg').bounding_box()
        pg.mouse.move(box['x'] + box['width'] * .6, box['y'] + box['height'] / 2); pg.wait_for_timeout(200)
        self.assertIn('Reçu', pg.inner_text('.wg-bulle')); self.assertIn('Total', pg.inner_text('.wg-bulle'))
        w.locator('.wg-periodes button[data-p="7j"]').click(); pg.wait_for_timeout(300)
        self.assertIn('volume 7 jours', pg.locator('#widgets .wg').first.inner_text())
        conf = lambda: pg.evaluate("JSON.parse(localStorage.getItem('sw_param_v1')).widgets")
        self.assertEqual(conf()[0]['options']['periode'], '7j')
        # personnaliser : couleur, largeur, affichage par entité (piège dans un nom d'entité : jamais interprété)
        pg.locator('#widgets .wg [data-a="perso"]').first.click(); pg.wait_for_timeout(300)
        pg.evaluate("(() => { const i = document.querySelector('#wg_couleurs [data-c=\"recu\"]'); i.value = '#ff0000'; i.dispatchEvent(new Event('input')); })()")
        pg.evaluate("(() => { const i = document.querySelector('#wg_couleurs [data-c=\"bord\"]'); i.value = '#00ff00'; i.dispatchEvent(new Event('input')); })()")
        pg.select_option('#wg_largeur', 'moitie'); pg.wait_for_timeout(200)
        self.assertEqual(conf()[0]['couleurs'], {'recu': '#ff0000', 'bord': '#00ff00'})
        self.assertTrue(pg.locator('#widgets .wg').first.evaluate("a => a.classList.contains('wg-moitie')"))
        self.assertIn('rgb(0, 255, 0)', pg.locator('#widgets .wg').first.evaluate("a => getComputedStyle(a).borderTopColor"))
        self.assertGreater(pg.locator('#widgets .wg path[stroke="#ff0000"]').count(), 0)
        pg.select_option('#wg_mode', 'entites'); pg.wait_for_timeout(200)
        self.assertGreaterEqual(pg.locator('#widgets .wg .wg-legende span').count(), 5, 'une courbe par entité')
        pg.click('#wg_raz'); pg.wait_for_timeout(200); self.assertEqual(conf()[0]['couleurs'], {})
        pg.click('#d_widget .ex-pied button[value="fermer"]')
        # ajouter par le menu, déplacer, retirer (deux clics)
        pg.click('#tb_ajouter'); self.assertIn('Volume de données', pg.inner_text('#tb_menu'))
        pg.click('#tb_menu [data-t="trafic"]'); pg.wait_for_timeout(600)
        ids = lambda: pg.evaluate("[...document.querySelectorAll('#widgets .wg')].map(a => a.dataset.id)")
        self.assertEqual(ids(), ['w1', 'w2'])
        pg.set_viewport_size({'width': 1300, 'height': 2600}); pg.wait_for_timeout(300)   # sans défilement pendant le geste
        pg.drag_and_drop('.wg[data-id="w2"] .wg-poignee', '.wg[data-id="w1"]', target_position={'x': 60, 'y': 30}); pg.wait_for_timeout(400)
        self.assertEqual(ids(), ['w2', 'w1']); self.assertEqual([x['id'] for x in conf()], ['w2', 'w1'], 'ordre gardé')
        b = '.wg[data-id="w1"] [data-a="retirer"]'
        pg.click(b); self.assertEqual(len(ids()), 2, 'un seul clic : rien retiré'); pg.click(b); pg.wait_for_timeout(500)
        self.assertEqual(ids(), ['w2'])
        pg.reload(); pg.wait_for_timeout(1500); self.assertEqual(ids(), ['w2'], 'gardé après rechargement')
        pg.evaluate("localStorage.removeItem('sw_param_v1')")
        self.propre(pg); c.close()

    def test_vignettes_et_sante(self):
        c, pg = self.ouvrir()
        pg.evaluate("localStorage.removeItem('sw_param_v1')"); pg.reload(); pg.wait_for_timeout(1500)
        vg = lambda: pg.evaluate("[...document.querySelectorAll('#tuiles_accueil .tuile[data-v]')].map(t => t.dataset.v)")
        self.assertEqual(vg(), ['switchs', 'ko', 'actifs', 'pe', 'pc', 'pl', 'sa'])
        self.assertTrue(pg.locator('.tuile[data-v="sa"]').evaluate("t => t.classList.contains('alerte')"), 'composant en panne : alerte')
        self.assertIn('composant en panne', pg.inner_text('.entite[data-site="Mairie"]'))
        pg.click('.tuile[data-k="sa"]'); pg.wait_for_timeout(600)
        z = pg.inner_text('#detail_kpi_in')
        self.assertIn('2 rappels', pg.inner_text('.tuile[data-v="sa"]'))
        for t in ('Alimentation', 'PSU 2', 'en panne', 'Hotspot', 'à surveiller', 'câble et la prise', 'rappel', 'pas une panne'):
            self.assertIn(t, z)
        pg.click('.tuile[data-k="sa"]'); pg.wait_for_timeout(300)
        # organiser : retirer, ajouter, déplacer
        pg.click('#b_org'); pg.wait_for_timeout(400)
        self.assertTrue(pg.is_visible('.tuile-ajout'))
        pg.click('.tuile[data-v="pl"] .tuile-retirer'); pg.wait_for_timeout(300)
        self.assertNotIn('pl', vg())
        for k in ('fw', 'ap_imprimante', 'sb', 'ap_telephone'):
            pg.click('.tuile-ajout'); pg.wait_for_timeout(200); pg.click(f'#vg_menu [data-ajout="{k}"]'); pg.wait_for_timeout(400)
        self.assertEqual(vg()[-4:], ['fw', 'ap_imprimante', 'sb', 'ap_telephone'])
        pg.set_viewport_size({'width': 1300, 'height': 2600}); pg.wait_for_timeout(300)   # sans défilement pendant le geste
        pg.drag_and_drop('.tuile[data-v="fw"]', '.tuile[data-v="switchs"]', target_position={'x': 20, 'y': 40}); pg.wait_for_timeout(400)
        self.assertEqual(vg()[0], 'fw', 'vignette déplacée en premier')
        self.assertEqual(pg.evaluate("JSON.parse(localStorage.getItem('sw_param_v1')).vignettes")[0], 'fw')
        pg.click('.tuile[data-v="fw"]'); pg.wait_for_timeout(300)
        self.assertFalse(pg.evaluate("document.getElementById('detail_kpi').classList.contains('ouvert')"), 'en rangement, pas de détail au clic')
        pg.click('#barre_mode [data-bm="fin"]'); pg.wait_for_timeout(400)
        self.assertTrue(pg.is_hidden('.tuile-ajout')); self.assertTrue(pg.is_hidden('.tuile-retirer >> nth=0'))
        # détails des nouvelles vignettes
        pg.click('.tuile[data-k="fw"]'); pg.wait_for_timeout(600); z = pg.inner_text('#detail_kpi_in')
        for t in ('7.1.045', 'à mettre à jour', 'YA.16.11.0003', 'plus récente'):
            self.assertIn(t, z)
        self.assertEqual(pg.locator('#detail_kpi_in tr.g-av').count(), 2, 'deux modèles avec des switchs en retard')
        self.assertIn('5 switchs à mettre à jour', z); self.assertEqual(pg.locator('#detail_kpi_in tbody tr').count(), 2, 'une ligne par modèle')
        pg.click('.tuile[data-k="ap_imprimante"]'); pg.wait_for_timeout(800); z = pg.inner_text('#detail_kpi_in')
        self.assertIn('Imprimantes', z); self.assertIn('1/0/8', z); self.assertNotIn('1/0/10', z)
        self.assertIn('10', pg.inner_text('.tuile[data-v="ap_imprimante"] b'))
        pg.click('.tuile[data-k="sb"]'); pg.wait_for_timeout(600); z = pg.inner_text('#detail_kpi_in')
        self.assertIn('Bâtiment 1', z); self.assertIn('Bureau', z); self.assertIn('LOCALITÉ', z.upper())
        pg.reload(); pg.wait_for_timeout(1500); self.assertEqual(vg()[0], 'fw', 'gardé après rechargement')
        pg.evaluate("localStorage.removeItem('sw_param_v1')")
        self.propre(pg); c.close()
        # page du switch : panneau santé avec alerte
        c, pg = self.ouvrir('/supervision/?sw=sw0'); pg.wait_for_timeout(500)
        self.assertTrue(pg.is_visible('#sante'))
        t = pg.inner_text('#sante')
        for m in ('Santé du switch', '1 composant en panne', 'Alimentation', 'PSU 2', 'Processeur', 'Mémoire', 'Température', '0/1 en service'):
            self.assertIn(m, t)
        self.assertTrue(pg.is_visible('.sa-msg.ko'))
        pg.click('.sa-detail summary'); pg.wait_for_timeout(200)
        self.assertIn('5200 tr/min', pg.inner_text('#sante'))
        self.propre(pg); c.close()
        c, pg = self.ouvrir('/supervision/?sw=sw4'); pg.wait_for_timeout(500)
        self.assertEqual(pg.locator('.sa-msg.ko').count(), 0, 'pas d\'alerte sans panne')
        self.assertIn('une seule alimentation', pg.inner_text('.sa-msg.info')); self.assertIn('pas une panne', pg.inner_text('.sa-msg.info'))
        self.assertIn('bon état', pg.inner_text('#sante'))
        self.propre(pg); c.close()

    def test_ignorer_injoignable_logo_pastilles_entites(self):
        c, pg = self.ouvrir()
        pg.evaluate("localStorage.removeItem('sw_param_v1')"); pg.reload(); pg.wait_for_timeout(1500)
        # pas d'étirement au clic sur une vignette
        h0 = pg.evaluate("document.querySelector('.tuile[data-k=\"ko\"]').offsetHeight")
        pg.click('.tuile[data-k="ko"]'); pg.wait_for_timeout(120)
        self.assertEqual(pg.evaluate("document.querySelector('.tuile[data-k=\"ko\"]').offsetHeight"), h0, 'vignette sans étirement au clic')
        pg.wait_for_timeout(500)
        # entités : couleur selon l'état, grande icône en filigrane
        self.assertTrue(pg.locator('.entite[data-site="Mairie"]').evaluate("e => e.classList.contains('etat-ko')"))
        self.assertEqual(pg.locator('.entite-filigrane').count(), pg.locator('.entite').count())
        # ignorer le switch injoignable (switch de test)
        ent = lambda: pg.inner_text('.entite[data-site="Ponts"]') if pg.locator('.entite[data-site="Ponts"]').count() else ''
        self.assertIn('Ignorer', pg.inner_text('#detail_kpi_in'))
        pg.click('#detail_kpi_in [data-ignorer]'); pg.wait_for_timeout(900)
        self.assertEqual(pg.evaluate("JSON.parse(localStorage.getItem('sw_param_v1')).ignores"), ['sw3'])
        t = pg.locator('.tuile[data-v="ko"]')
        self.assertIn('0', t.locator('b').inner_text()); self.assertIn('1 ignoré', t.inner_text())
        self.assertFalse(t.evaluate("e => e.classList.contains('alerte')"))
        self.assertNotIn('injoignable', pg.inner_text('.entite-etat >> nth=3').lower() if pg.locator('.entite-etat').count() > 3 else '')
        pg.goto(self.s.url + '/supervision/?sw=sw3'); pg.wait_for_timeout(900)     # même navigateur : le réglage est gardé
        self.assertIn('Alerter à nouveau', pg.inner_text('#etat'))
        pg.click('#b_ignorer'); pg.wait_for_timeout(500)
        self.assertEqual(pg.evaluate("JSON.parse(localStorage.getItem('sw_param_v1')).ignores"), [])
        self.assertIn('Ignorer cette alerte', pg.inner_text('#etat'))
        # pastille d'appareil : téléphone d'un constructeur connu
        pg.goto(self.s.url + '/supervision/?sw=sw1&port=' + str(1 * 100 + 11)); pg.wait_for_timeout(900)
        self.assertGreater(pg.locator('.app-pastille em').count(), 0)
        self.assertIn('Mitel', pg.locator('.app-pastille em').first.inner_text())
        # logo : plus grand, taille réglable
        pg.goto(self.s.url + '/supervision/'); pg.wait_for_timeout(1200)
        self.assertEqual(pg.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--logo-h').trim()"), '54px')
        pg.click('#b_param'); pg.wait_for_timeout(300)
        pg.evaluate("(() => { const i = document.getElementById('pa_logo_h'); i.value = 70; i.dispatchEvent(new Event('input')); })()"); pg.wait_for_timeout(200)
        self.assertEqual(pg.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--logo-h').trim()"), '70px')
        pg.evaluate("localStorage.removeItem('sw_param_v1')")
        self.propre(pg); c.close()

    def test_reglages_entre_onglets(self):
        c, A = self.ouvrir()
        A.evaluate("localStorage.removeItem('sw_param_v1')"); A.reload(); A.wait_for_timeout(1200)
        B = c.new_page(); B.erreurs = []; B.on('pageerror', lambda e: B.erreurs.append(str(e)))
        B.goto(self.s.url + '/supervision/'); B.wait_for_timeout(1500)               # onglet B ouvert avant le changement
        vg = lambda pg: pg.evaluate("[...document.querySelectorAll('#tuiles_accueil .tuile[data-v]')].map(t => t.dataset.v)")
        A.click('#b_org'); A.wait_for_timeout(300); A.click('.tuile-ajout'); A.wait_for_timeout(200)
        A.click('#vg_menu [data-ajout="fw"]'); A.wait_for_timeout(500); A.click('#barre_mode [data-bm="fin"]'); A.wait_for_timeout(300)
        self.assertIn('fw', vg(A))
        B.wait_for_timeout(800)
        self.assertIn('fw', vg(B), 'l\'autre onglet reçoit la nouvelle vignette sans rechargement')
        # l'onglet B change autre chose : il ne doit pas effacer la vignette ajoutée dans A
        B.locator('#widgets .wg .wg-periodes button[data-p="7j"]').first.click(); B.wait_for_timeout(500)
        st = A.evaluate("JSON.parse(localStorage.getItem('sw_param_v1'))")
        self.assertIn('fw', st['vignettes'], 'un onglet n\'écrase plus les choix faits dans un autre')
        self.assertEqual(st['widgets'][0]['options']['periode'], '7j')
        A.wait_for_timeout(600); self.assertIn('fw', vg(A))
        A.reload(); A.wait_for_timeout(1500); self.assertIn('fw', vg(A))
        self.assertEqual(B.erreurs, [])
        A.evaluate("localStorage.removeItem('sw_param_v1')")
        self.propre(A); c.close()

    def test_alimentation_unique_voulue(self):
        c, pg = self.ouvrir()
        pg.evaluate("localStorage.removeItem('sw_param_v1')"); pg.reload(); pg.wait_for_timeout(1500)
        conf = lambda: pg.evaluate("JSON.parse(localStorage.getItem('sw_param_v1') || '{}')")
        t = lambda: pg.inner_text('.tuile[data-v="sa"]')
        self.assertIn('2 rappels', t())
        pg.click('.tuile[data-k="sa"]'); pg.wait_for_timeout(600)
        self.assertIn('Tout valider (2)', pg.inner_text('#detail_kpi_in'))
        pg.locator('#detail_kpi_in [data-alim-sw="sw4"]').click(); pg.wait_for_timeout(600)
        self.assertEqual(conf()['alimUnique'], ['sw4']); self.assertIn('1 rappel', t())
        self.assertIn('1 switch sur une seule alimentation validé', pg.inner_text('#detail_kpi_in'))
        pg.locator('#detail_kpi_in [data-alim-modele]').first.click(); pg.wait_for_timeout(600)
        self.assertEqual(conf()['alimModeles'], ['2530-24G']); self.assertNotIn('rappel', t())
        self.assertIn('alimentation', pg.inner_text('#detail_kpi_in').lower())
        self.assertNotIn('Tout valider', pg.inner_text('#detail_kpi_in'))
        self.assertTrue(pg.locator('.tuile[data-v="sa"]').evaluate("t => t.classList.contains('alerte')"), 'la vraie panne (sw0) reste en alerte')
        self.assertIn('1', pg.locator('.tuile[data-v="sa"] b').inner_text())
        pg.click('#detail_kpi_in .dk-plus summary'); pg.locator('#detail_kpi_in [data-alim-modele-non]').click(); pg.wait_for_timeout(600)
        self.assertEqual(conf()['alimModeles'], []); self.assertIn('1 rappel', t())
        # page du switch : « C'est voulu » puis « Surveiller à nouveau »
        pg.goto(self.s.url + '/supervision/?sw=sw6'); pg.wait_for_timeout(1000)
        self.assertIn("une seule alimentation", pg.inner_text('#sante')); pg.click('#b_alim_ok'); pg.wait_for_timeout(400)
        self.assertIn('voulu', pg.inner_text('#sante')); self.assertEqual(sorted(conf()['alimUnique']), ['sw4', 'sw6'])
        pg.click('#b_alim_non'); pg.wait_for_timeout(400); self.assertEqual(conf()['alimUnique'], ['sw4'])
        pg.goto(self.s.url + '/supervision/?sw=sw0'); pg.wait_for_timeout(1000)
        self.assertEqual(pg.locator('#b_alim_ok').count(), 0); self.assertTrue(pg.is_visible('.sa-msg.ko'), 'panne : jamais validable')
        pg.evaluate("localStorage.removeItem('sw_param_v1')")
        self.propre(pg); c.close()

    def test_ports_lents(self):
        c, pg = self.ouvrir()
        pg.evaluate("localStorage.setItem('sw_param_v1', JSON.stringify({vignettes: ['switchs', 'l10', 'l100']}))"); pg.reload(); pg.wait_for_timeout(1500)
        conf = lambda: pg.evaluate("JSON.parse(localStorage.getItem('sw_param_v1') || '{}')")
        n = lambda k: pg.locator(f'.tuile[data-v="{k}"] b').inner_text().strip()
        self.assertEqual((n('l10'), n('l100')), ('10', '20'))
        for k in ('l10', 'l100'):
            self.assertFalse(pg.locator(f'.tuile[data-v="{k}"]').evaluate("t => t.classList.contains('alerte') || t.classList.contains('attention')"), 'un repère, jamais une alerte')
        pg.click('.tuile[data-k="l100"]'); pg.wait_for_timeout(600); z = pg.inner_text('#detail_kpi_in')
        self.assertIn('onduleur', z.lower()); self.assertIn('2 paires', z)
        pg.locator('#detail_kpi_in [data-lent$="|normal"]').first.click(); pg.wait_for_timeout(500)
        self.assertEqual(n('l100'), '19'); self.assertEqual(list(conf()['lents'].values()), ['normal'])
        self.assertIn('1 port jugé normal', pg.inner_text('#detail_kpi_in'))
        pg.click('.tuile[data-k="l10"]'); pg.wait_for_timeout(600); self.assertIn('Half duplex', pg.inner_text('#detail_kpi_in'))
        # page du switch : deux boutons séparés, repères sur la façade, verdict depuis la fiche du port
        pg.evaluate("localStorage.setItem('sw_param_v1', JSON.stringify({}))")
        pg.goto(self.s.url + '/supervision/?sw=sw1'); pg.wait_for_timeout(1000)
        leg = pg.inner_text('#legende')
        self.assertIn('Repérer les ports à 10 Mb/s', leg); self.assertIn('Repérer les ports à 100 Mb/s', leg)
        self.assertTrue(pg.locator('svg .port[data-id="112"]').evaluate("g => g.classList.contains('lent10')"))
        self.assertTrue(pg.locator('svg .port[data-id="114"]').evaluate("g => g.classList.contains('lent100')"))
        pg.click('#legende [data-rep="l10"]'); pg.wait_for_timeout(400)
        self.assertTrue(pg.evaluate("document.getElementById('facades').classList.contains('reperer-l10')"))
        pg.click('#legende [data-rep="l100"]'); pg.wait_for_timeout(400)
        self.assertTrue(pg.evaluate("document.getElementById('facades').classList.contains('reperer-l100') && !document.getElementById('facades').classList.contains('reperer-l10')"))
        pg.locator('svg .port[data-id="112"]').click(); pg.wait_for_timeout(500)
        self.assertIn('10 Mb/s', pg.inner_text('#p_corps'))
        pg.locator('#p_corps [data-lent$="|verif"]').click(); pg.wait_for_timeout(500)
        self.assertEqual(conf()['lents'], {'sw1|112': 'verif'})
        self.assertTrue(pg.locator('svg .port[data-id="112"]').evaluate("g => g.classList.contains('lent-verif')"))
        self.assertIn('à vérifier', pg.inner_text('#p_corps'))
        pg.locator('#p_corps [data-lent$="|normal"]').click(); pg.wait_for_timeout(500)
        self.assertFalse(pg.locator('svg .port[data-id="112"]').evaluate("g => g.classList.contains('lent10')"), 'normal : plus de repère')
        self.assertNotIn('Repérer les ports à 10 Mb/s', pg.inner_text('#legende'))
        pg.evaluate("localStorage.removeItem('sw_param_v1')")
        self.propre(pg); c.close()

    def test_graphes_du_port(self):
        c, pg = self.ouvrir('/supervision/?sw=sw1&port=111'); pg.wait_for_timeout(800)
        src = lambda: pg.evaluate("(document.querySelector('#pg_graphes img') || {}).src || ''")
        self.assertIn('type=port_bits', src()); self.assertIn('from=-86400', src())
        pg.click('#pg_graphes [data-gt="port_errors"]'); pg.click('#pg_graphes [data-gp="604800"]'); pg.wait_for_timeout(300)
        self.assertIn('type=port_errors', src()); self.assertIn('from=-604800', src()); self.assertIn('id=111', src())
        pg.wait_for_timeout(600)          # pas de LibreNMS sur le banc : l'image échoue, un message clair la remplace
        self.assertTrue(pg.is_visible('#pg_graphes .pg-erreur')); self.assertIn('Ouvrir le port dans LibreNMS', pg.inner_text('#pg_graphes'))
        pg.evaluate("ouvrir(112)"); pg.wait_for_timeout(400)
        self.assertIn('type=port_errors', src(), 'même vue en passant à un autre port')
        self.propre(pg); c.close()

    def test_bornes_wifi(self):
        c, pg = self.ouvrir('/supervision/')
        pg.evaluate("localStorage.setItem('sw_param_v1', JSON.stringify({vignettes: ['switchs', 'wf']}))"); pg.reload(); pg.wait_for_timeout(1500)
        t = pg.locator('.tuile[data-k="wf"]'); self.assertIn('hors ligne sur 5', t.inner_text()); self.assertIn('attention', t.get_attribute('class'))
        t.click(); pg.wait_for_timeout(700)
        z = pg.inner_text('#detail_kpi_in')
        for x in ('Bornes Wi-Fi', '3 hors ligne', 'Port coupé', 'Emplacement inconnu', 'Coupe souvent (5 fois', 'hors ligne depuis 2 h', '1/0/2', 'aa:bb:cc:dd:ee:01',
                  '1 borne en ligne', 'prouvé (LLDP)', '2 bornes sur ce port', '2 bornes hors ligne sur sw-mairie-0', 'regarder le switch'):
            self.assertIn(x, z)
        self.assertEqual(pg.locator('#detail_kpi_in tr.g-groupe').count(), 1, 'pannes groupées : un switch, deux bornes')
        self.assertEqual(pg.locator('#detail_kpi_in tr[data-membre]').count(), 2)
        self.assertEqual(pg.locator('#detail_kpi_in .dk-table').first.locator('tbody tr').count(), 5, 'groupe, ses 2 bornes, 1 sans emplacement, 1 instable')
        self.assertIsNone(pg.evaluate('window.__xss'))
        # une borne hors ligne n'est jamais une panne : entités et switchs inchangés
        self.assertEqual(pg.evaluate("document.querySelectorAll('.tuile.alerte[data-v=\"wf\"]').length"), 0)
        pg.locator('#detail_kpi_in tr[data-h*="port=2"]').first.click(); pg.wait_for_timeout(1500)
        self.assertIn('sw=sw0', pg.url)
        self.assertIn('Borne Wi-Fi', pg.inner_text('#panneau')); self.assertIn('hors ligne depuis 2 h', pg.inner_text('#panneau'))
        # carte : badge du nombre de bornes par switch, hors ligne en orange
        pg.goto(self.s.url + '/supervision/?carte='); pg.wait_for_timeout(1500)
        self.assertEqual(pg.locator('.ca-bornes').count(), 2); self.assertEqual(pg.locator('.ca-bornes.ko').count(), 1)
        self.assertIn('4 · 2✕', pg.locator('.ca-bornes.ko').text_content())
        self.assertIn('1 switch sans voisins', pg.inner_text('#carte_stats'))
        # réglage partagé : « wf » accepté par le serveur
        self.assertIsNone(pg.evaluate('window.__xss'))

    def test_appareils_preuve_et_corrections(self):
        c, pg = self.ouvrir('/supervision/')
        pg.evaluate("localStorage.setItem('sw_param_v1', JSON.stringify({vignettes: ['switchs', 'ap_imprimante', 'ap_telephone', 'vp']}))"); pg.reload(); pg.wait_for_timeout(1500)
        # vignette cliquable : pastille ronde, pas de texte « voir le détail » sur le texte de la vignette
        apres = pg.evaluate("getComputedStyle(document.querySelector('.tuile.clic'), '::after').content")
        self.assertEqual(apres, '"›"')
        pg.click('.tuile[data-k="ap_imprimante"]'); pg.wait_for_timeout(800)
        self.assertEqual(pg.evaluate("getComputedStyle(document.querySelector('.tuile.ouverte'), '::after').content"), '"×"')
        z = pg.inner_text('#detail_kpi_in')
        for x in ('Imprimantes', 'sûr', 'constructeur', '1/0/8'):
            self.assertIn(x, z)
        # correction à la main : type et nom, pour tous les postes
        pg.locator('#detail_kpi_in [data-modif]').first.click(); pg.wait_for_timeout(400)
        self.assertTrue(pg.is_visible('#d_appareil'))
        pg.select_option('#ap_type', 'téléphone'); pg.fill('#ap_nom', f'Copieur {PIEGE}'); pg.click('#ap_ok'); pg.wait_for_timeout(1200)
        self.assertFalse(pg.is_visible('#d_appareil'))
        self.assertEqual(pg.inner_text('.tuile[data-v="ap_imprimante"] b'), '9', 'une imprimante de moins')
        pg.click('.tuile[data-k="ap_telephone"]'); pg.wait_for_timeout(800); z = pg.inner_text('#detail_kpi_in')
        self.assertIn('Copieur', z); self.assertIn('manuel', z); self.assertIsNone(pg.evaluate('window.__xss'))
        f = json.load(open(os.path.join(self.s.public, 'donnees', 'appareils_manuels.json')))
        self.assertEqual(list(f['appareils'].values())[0]['t'], 'téléphone')
        # voisins perdus
        pg.click('.tuile[data-k="vp"]'); pg.wait_for_timeout(600); z = pg.inner_text('#detail_kpi_in')
        self.assertIn('12 voisins → 0', z); self.assertIn('délai SNMP', z)
        # Paramètres › Appareils : conventions de nommage détectées (poste-#-## porté par des postes), validation
        pg.click('#b_param'); pg.wait_for_timeout(300); pg.click('#d_param .pa-onglets [data-p="appareils"]'); pg.wait_for_timeout(1200)
        z = pg.inner_text('#pa_app'); self.assertIn('poste-#-##', z); self.assertIn('type prouvé', z)
        pg.locator('#pa_app [data-forme="poste-#-##"]').click(); pg.wait_for_timeout(1200)
        self.assertEqual(json.load(open(os.path.join(self.s.public, 'donnees', 'appareils_manuels.json')))['motifs'].get('poste-#-##'), 'poste')
        self.assertIn('Retirer', pg.inner_text('#pa_app'))
        pg.locator('#pa_app [data-forme="poste-#-##"]').click(); pg.wait_for_timeout(1200)
        self.assertNotIn('poste-#-##', json.load(open(os.path.join(self.s.public, 'donnees', 'appareils_manuels.json')))['motifs'])
        self.propre(pg); c.close()
        # fiche du port : preuve, Modifier ; un utilisateur simple ne peut pas enregistrer
        c, pg = self.ouvrir('/supervision/?sw=sw1&port=108', role='user'); pg.wait_for_timeout(1500)
        z = pg.inner_text('#panneau'); self.assertIn('sûr', z); self.assertIn('constructeur', z)
        pg.locator('#panneau [data-modif]').first.click(); pg.wait_for_timeout(600)
        self.assertTrue(pg.is_disabled('#ap_ok')); self.assertIn('réservé aux administrateurs', pg.inner_text('#ap_msg'))
        c.close()
        os.remove(os.path.join(self.s.public, 'donnees', 'appareils_manuels.json'))

    def test_carte_des_liaisons(self):
        c, pg = self.ouvrir('/supervision/?carte='); pg.wait_for_timeout(1500)
        self.assertTrue(pg.is_visible('#vue_carte')); self.assertEqual(pg.inner_text('#titre'), 'Carte des liaisons')
        self.assertEqual(pg.locator('.ca-noeud:not(.autre)').count(), 10, 'tous les switchs, même sans liaison (les autres équipements masqués par défaut)')
        self.assertEqual(pg.locator('.ca-lien').count(), 6)
        self.assertEqual(pg.locator('.ca-lien.coupe').count(), 1)
        st = pg.inner_text('#carte_stats'); self.assertIn('1 coupée', st); self.assertIn('chargée', st)
        pg.check('#carte_autres'); pg.wait_for_timeout(300)
        self.assertEqual(pg.locator('.ca-noeud.autre').count(), 1); self.assertEqual(pg.locator('.ca-lien').count(), 7)
        pg.check('#carte_coupes'); pg.wait_for_timeout(300); self.assertEqual(pg.locator('.ca-lien').count(), 1)
        pg.uncheck('#carte_coupes'); pg.wait_for_timeout(300)
        # survol d'un lien : ports, vitesse, état ; d'un switch : ses liens ressortent
        pg.locator('.ca-lien.coupe').hover(force=True); pg.wait_for_timeout(200)
        self.assertIn('coupé', pg.inner_text('#carte_bulle'))
        # déplacer un switch : position gardée
        g = pg.locator('.ca-noeud[data-id="sw3"]'); b = g.bounding_box()
        pg.mouse.move(b['x'] + 20, b['y'] + 14); pg.mouse.down(); pg.mouse.move(b['x'] + 120, b['y'] + 90, steps=6); pg.mouse.up(); pg.wait_for_timeout(300)
        pos = pg.evaluate("JSON.parse(localStorage.getItem('sw_param_v1')).cartePos")
        self.assertIn('sw3', pos); self.assertEqual(len(pos['sw3']), 2)
        pg.reload(); pg.wait_for_timeout(1500)
        self.assertEqual(pg.evaluate("CARTE.pos.sw3 && [Math.round(CARTE.pos.sw3.x), Math.round(CARTE.pos.sw3.y)]"), pos['sw3'], 'position gardée après rechargement')
        pg.click('#carte_raz'); pg.wait_for_timeout(500)
        self.assertEqual(pg.evaluate("JSON.parse(localStorage.getItem('sw_param_v1')).cartePos"), {})
        # filtre par entité, recherche, zoom, clic : page du switch
        pg.click('#carte_entites [data-s="Mairie"]'); pg.wait_for_timeout(300)
        self.assertLess(pg.locator('.ca-noeud').count(), 10)
        pg.click('#carte_entites [data-s="Mairie"]'); pg.wait_for_timeout(300)
        pg.fill('#carte_cherche', 'sw4'); pg.wait_for_timeout(200); self.assertEqual(pg.locator('.ca-noeud.trouve').count(), 1)
        k0 = pg.evaluate("CARTE.vue.k"); b = pg.locator('#carte_svg').bounding_box()
        pg.mouse.move(b['x'] + 300, b['y'] + 200); pg.mouse.wheel(0, -300); pg.wait_for_timeout(200)
        self.assertGreater(pg.evaluate("CARTE.vue.k"), k0, 'molette : zoom')
        pg.click('#carte_cadrer'); pg.wait_for_timeout(200)
        pg.locator('.ca-noeud[data-id="sw4"]').click(); pg.wait_for_timeout(1200)
        self.assertIn('sw=sw4', pg.url)
        pg.evaluate("localStorage.removeItem('sw_param_v1')")
        self.propre(pg); c.close()

    def test_parametres_tous_les_onglets(self):
        c, pg = self.ouvrir()
        pg.click('#b_param')
        self.assertGreaterEqual(pg.evaluate("document.getElementById('d_param').getBoundingClientRect().width"), 1000, 'fenêtre agrandie')
        self.assertEqual(pg.locator('#d_param .pa-onglets button svg').count(), pg.locator('#d_param .pa-onglets button').count(), 'une icône par onglet')
        for o in pg.locator('.pa-onglets button').all():
            o.click(); pg.wait_for_timeout(400)
        self.propre(pg); c.close()

    def test_roles(self):
        c, pg = self.ouvrir(role='user')
        pg.click('#b_param'); pg.click('.pa-onglets button[data-p=sauve]'); pg.wait_for_timeout(800)
        self.assertEqual(pg.locator('.pa-sv-supp').count(), 0, 'utilisateur : pas de bouton Supprimer')
        pg.click('.pa-onglets button[data-p=partage]'); pg.wait_for_timeout(600)
        self.assertTrue(pg.locator('#pa_srv_btn').is_hidden())
        self.propre(pg); c.close()
        c, pg = self.ouvrir(role='admin')
        pg.click('#b_param'); pg.click('.pa-onglets button[data-p=sauve]'); pg.wait_for_timeout(800)
        self.assertEqual(pg.locator('.pa-sv-supp').count(), 3)
        self.propre(pg); c.close()

    def test_reglages_communs(self):
        c, pg = self.ouvrir()
        pg.click('#b_param'); pg.fill('#pa_titre', 'Titre commun')
        pg.click('.pa-onglets button[data-p=partage]'); pg.wait_for_timeout(600)
        pg.click('#pa_srv_ok'); pg.click('#pa_srv_ok'); pg.wait_for_timeout(1200)
        self.assertIn('enregistrés sur le serveur', pg.inner_text('#pa_msg'))
        c.close()
        c, pg = self.ouvrir(role='user')                      # autre navigateur, autre compte : réglage commun appliqué
        self.assertEqual(pg.inner_text('#titre'), 'Titre commun')
        self.propre(pg); c.close()
        c, pg = self.ouvrir()
        pg.click('#b_param'); pg.click('.pa-onglets button[data-p=partage]'); pg.wait_for_timeout(600)
        pg.click('#pa_srv_retirer'); pg.click('#pa_srv_retirer'); pg.wait_for_timeout(1000)
        c.close()

    def test_export_et_tv(self):
        c, pg = self.ouvrir()
        pg.click('#b_export'); pg.wait_for_timeout(300)
        with pg.expect_download(timeout=15000) as d:
            pg.click('#ex_go')
        self.assertTrue(d.value.suggested_filename.endswith('.xlsx'))
        import zipfile, io
        z = zipfile.ZipFile(io.BytesIO(open(d.value.path(), 'rb').read()))
        wb = z.read('xl/workbook.xml').decode()
        self.assertIn('name="VLAN"', wb); self.assertIn('name="Ports par VLAN"', wb)
        self.assertIn('VLAN', pg.inner_text('#ex_prog'))
        pg.check('input[name="fmt"][value="csv"]', force=True)
        with pg.expect_download(timeout=15000) as d1:
            pg.click('#ex_go')
        with pg.expect_download(timeout=15000) as d2:
            pass
        self.assertTrue(d2.value.suggested_filename.endswith('-vlans.csv'))
        self.assertIn('Nom du VLAN', open(d2.value.path(), encoding='utf-8-sig').readline())
        pg.evaluate("document.querySelectorAll('dialog[open]').forEach(x => x.close())")
        pg.click('#b_tv'); pg.wait_for_timeout(1500)
        self.assertTrue(pg.inner_text('.tv-titre'))
        fil = pg.inner_text('#tv_fil')
        self.assertRegex(fil, r'\d\d:\d\d', 'heure de chaque coupure dans le bandeau')
        self.assertIn('TOUJOURS COUPÉ', fil); self.assertNotIn('1/0/13', fil, 'poste coupé 3 fois (sous le seuil) : pas dans le bandeau')
        self.propre(pg); c.close()


if __name__ == '__main__':
    unittest.main(verbosity=1)
