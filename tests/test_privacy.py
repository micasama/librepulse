"""test_privacy.py - no data of a real site in the published files.

Looks through every text file of the repository: private IP addresses (except the fictitious ranges of the bench and
tests), e-mail addresses (except example domains), private keys, filled-in passwords. Words specific to your
organisation (server names, domain, sites...): one per line in tests/mots_interdits.local, a file never published
(see .gitignore).

micasama - GPL-3.0-or-later
"""

import ipaddress
import os
import re
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SKIPPED = {'.git', '__pycache__', 'captures', 'node_modules'}
SUFFIXES = (
    '.py',
    '.sh',
    '.php',
    '.html',
    '.md',
    '.conf',
    '.example',
    '.in',
    '.txt',
    '.json',
    '.js',
    '.css',
    '.sql',
    '',
)
FICTITIOUS = (ipaddress.ip_network('10.98.0.0/16'), ipaddress.ip_network('10.99.0.0/16'))
ALLOWED_MAILS = re.compile(
    r'@(exemple\.fr|example\.(com|org)|exemple\.org|t|users\.noreply\.github\.com)$|'
    r'noreply@anthropic\.com$',
    re.I,
)


def text_files():
    for d, subs, names in os.walk(ROOT):
        subs[:] = [s for s in subs if s not in SKIPPED]
        for n in names:
            p = os.path.join(d, n)
            if n.endswith(SUFFIXES) and not n.endswith('.local') and os.path.getsize(p) < 2_000_000:
                try:
                    with open(p, encoding='utf-8') as f:
                        yield os.path.relpath(p, ROOT), f.read()
                except UnicodeDecodeError:
                    continue


class Privacy(unittest.TestCase):
    def test_private_addresses(self):
        for f, t in text_files():
            for m in re.finditer(r'(?<![\d.])(\d{1,3}(?:\.\d{1,3}){3})(?![\d.])', t):
                try:
                    ip = ipaddress.ip_address(m.group(1))
                except ValueError:
                    continue
                if (
                    ip.is_private
                    and not ip.is_loopback
                    and not ip.is_unspecified
                    and not any(ip in n for n in FICTITIOUS)
                ):
                    self.fail(
                        f'{f}: private address {ip} (use a setting or a fictitious address 10.98.x.x / 10.99.x.x)'
                    )

    def test_mail_addresses(self):
        for f, t in text_files():
            for m in re.finditer(r'[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}', t):
                if not ALLOWED_MAILS.search(m.group(0)):
                    self.fail(f'{f}: mail address {m.group(0)}')

    def test_secrets(self):
        for f, t in text_files():
            self.assertNotRegex(t, r'-----BEGIN [A-Z ]*PRIVATE KEY-----', f'{f}: private key')
            if f.endswith('.example'):
                self.assertNotRegex(t, r'(?m)^DB_PASSWORD *= *\S', f'{f}: DB_PASSWORD filled in an example')

    def test_forbidden_words(self):
        p = os.path.join(ROOT, 'tests', 'mots_interdits.local')
        if not os.path.exists(p):
            self.skipTest('no tests/mots_interdits.local')
        with open(p, encoding='utf-8') as f:
            words = [w.strip() for w in f if w.strip() and not w.startswith('#')]
        found = []
        for f, t in text_files():
            for word in words:
                for m in re.finditer(re.escape(word), t, re.I):
                    line = t.count('\n', 0, m.start()) + 1
                    found.append(f'{f}:{line} "{word}" ...{t[max(0, m.start() - 30) : m.end() + 30]!r}...')
        self.assertEqual(found, [], '\n'.join(found[:40]))


if __name__ == '__main__':
    unittest.main(verbosity=1)
