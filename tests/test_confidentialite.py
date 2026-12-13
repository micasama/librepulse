"""test_confidentialite.py - Supervision Réseau - aucune donnée d'un site réel dans les fichiers publiés.

Cherche dans tous les fichiers texte du logiciel : adresses IP privées (hors adresses fictives des tests), adresses mail
(hors domaines d'exemple), clés privées, mots de passe renseignés. Liste de mots propres à votre organisation (noms de
serveurs, domaine, sites…) : un par ligne dans tests/mots_interdits.local, fichier jamais publié (voir .gitignore).
"""
import ipaddress
import os
import re
import sys
import unittest

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from outils_test import ARCHIVE  # noqa: E402

IGNORES = {'.git', '__pycache__', 'captures'}
SUFFIXES = ('.py', '.sh', '.php', '.html', '.md', '.conf', '.exemple', '.txt', '.json', '.cron', '.js', '.css', '')
IP_FICTIVES = (ipaddress.ip_network('10.98.0.0/16'), ipaddress.ip_network('10.99.0.0/16'))
MAILS_PERMIS = re.compile(r'@(exemple\.fr|example\.(com|org)|exemple\.org|t)$|noreply@anthropic\.com$', re.I)


def fichiers():
    for d, sous, noms in os.walk(ARCHIVE):
        sous[:] = [s for s in sous if s not in IGNORES]
        for n in noms:
            p = os.path.join(d, n)
            if n.endswith(SUFFIXES) and not n.endswith('.local') and n != 'SHA256SUMS' and os.path.getsize(p) < 2_000_000:
                try:
                    yield os.path.relpath(p, ARCHIVE), open(p, encoding='utf-8').read()
                except UnicodeDecodeError:
                    continue


class Confidentialite(unittest.TestCase):
    def test_adresses_ip_privees(self):
        for f, t in fichiers():
            for m in re.finditer(r'(?<![\d.])(\d{1,3}(?:\.\d{1,3}){3})(?![\d.])', t):
                try:
                    ip = ipaddress.ip_address(m.group(1))
                except ValueError:
                    continue
                if ip.is_private and not ip.is_loopback and not any(ip in n for n in IP_FICTIVES):
                    self.fail(f'{f} : adresse IP privée {ip} (remplacer par une valeur de configuration ou une adresse fictive)')

    def test_adresses_mail(self):
        for f, t in fichiers():
            for m in re.finditer(r'[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}', t):
                if not MAILS_PERMIS.search(m.group(0)):
                    self.fail(f'{f} : adresse mail {m.group(0)}')

    def test_secrets(self):
        for f, t in fichiers():
            self.assertNotRegex(t, r'-----BEGIN [A-Z ]*PRIVATE KEY-----', f'{f} : clé privée')
            if f.endswith('.exemple'):
                for k in ('SMTP_MOT_DE_PASSE', 'DB_PASSWORD'):
                    self.assertNotRegex(t, rf'(?m)^{k} *= *\S', f'{f} : {k} renseigné dans l\'exemple')

    def test_mots_interdits(self):
        p = os.path.join(ARCHIVE, 'tests', 'mots_interdits.local')
        if not os.path.exists(p):
            self.skipTest('pas de tests/mots_interdits.local')
        mots = [l.strip() for l in open(p, encoding='utf-8') if l.strip() and not l.startswith('#')]
        trouves = []
        for f, t in fichiers():
            for mot in mots:
                for m in re.finditer(re.escape(mot), t, re.I):
                    ligne = t.count('\n', 0, m.start()) + 1
                    trouves.append(f'{f}:{ligne} « {mot} » …{t[max(0, m.start() - 30):m.end() + 30]!r}…')
        self.assertEqual(trouves, [], '\n'.join(trouves[:40]))


if __name__ == '__main__':
    unittest.main(verbosity=1)
