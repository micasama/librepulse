#!/usr/bin/env python3
"""build-docs.py - LibrePulse - writes the « Code source », « Guide » and « Comment LibrePulse détecte » pages of the interface
(ui/docs/index.html, guide.html, detection.html) from the Markdown files, as docs/construire.py did in 2.10.1.

For maintainers, after a change of README.md, docs/GUIDE.md, docs/DETECTION.md, docs/FICHE-TECHNIQUE.md,
docs/NOTICE.md, docs/install.md or CHANGELOG.md:
    python3 tools/build-docs.py        (Debian package python3-markdown; never needed on the server)
The pages load nothing from the Internet and hold no inline script or style (same policy as the page, style in
ui/docs/docs.css, one script ui/docs/back.js for « Retour à LibrePulse »). Screenshots: install.sh copies docs/captures/
next to them. Do not edit the pages by hand.
micasama - GPL-3.0-or-later
"""

import glob
import html
import os
import re

import markdown
from markdown.extensions.toc import slugify_unicode

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
OUT = os.path.join(ROOT, 'ui', 'docs')
REPOSITORY = 'https://github.com/micasama/librepulse/blob/main/'
VERSION = re.search(
    r"^VERSION = '([^']+)'", open(os.path.join(ROOT, 'librepulse', '__init__.py'), encoding='utf-8').read(), re.M
)[1]
POLICY = (
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'"
)
# « Retour à LibrePulse »: ../ beside LibreNMS; back.js gives the real address of the page (plugin: /librepulse/,
# while these pages are served from /plugins/librepulse/docs/)
BACK = '<a class="back-to-page" href="../">← Retour à LibrePulse</a>'
TOP = '<a class="to-top" href="#" title="Haut de page" aria-label="Haut de page">↑</a>'
ICON = (
    '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">'
    '<rect x="2" y="7" width="20" height="10" rx="2"/><path d="M6 12h.01M10 12h.01M14 12h.01M18 12h.01"/></svg>'
)


def md(path, links):
    """Markdown file to HTML, with its links to other files rewritten (pages, anchors, repository)."""
    with open(os.path.join(ROOT, path), encoding='utf-8') as f:
        text = f.read()
    for pattern, target in links:
        text = re.sub(pattern, target, text)
    # GitHub starts a list right under a line of text, python-markdown wants an empty line before it
    text = re.sub(r'^(?![-*|>#\s]|\d+\.|```)(.*\S.*)\n(?=- )', r'\1\n\n', text, flags=re.M)
    text = re.sub(r'^(\*\*.*)\n(?=- )', r'\1\n\n', text, flags=re.M)
    return markdown.markdown(
        text,
        extensions=['tables', 'fenced_code', 'toc', 'sane_lists'],
        output_format='html',
        extension_configs={'toc': {'slugify': slugify_unicode}},
    )


def anchors(body, prefix):
    """Unique anchors per section, and table of contents (titles h1-h3)."""
    ids = set(re.findall(r'<h[1-6] id="([^"]+)">', body))
    body = re.sub(r'<h([1-6]) id="([^"]+)">', lambda m: f'<h{m[1]} id="{prefix}-{m[2]}">', body)

    # GitHub keeps the double hyphens and the last one of « Carte « Switchs de bureau » », this converter does not
    def target(m):
        name = next((n for n in (m[1], re.sub('-+', '-', m[1]).strip('-')) if n in ids), None)
        return f'href="#{prefix}-{name}"' if name else m[0]

    body = re.sub(r'href="#([^"]+)"', target, body)
    toc = [
        (int(n), i, re.sub(r'<[^>]+>', '', t)) for n, i, t in re.findall(r'<h([123]) id="([^"]+)">(.*?)</h\1>', body)
    ]
    return body, toc


def page(title, subtitle, sections, name):
    nav, body = [], []
    for ident, (content, toc) in sections:
        body.append(f'<section id="{ident}">{content}</section>')
        nav += [
            f'<a class="n{max(n, 2)}" href="#{i}">{html.escape(t)}</a>'
            for n, i, t in toc
            if n <= 3 and not (n == 3 and len(toc) > 40)
        ]
    doc = f"""<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="{POLICY}">
<title>{html.escape(title)} - LibrePulse</title>
<!-- written by tools/build-docs.py from the Markdown files: do not edit by hand -->
<link rel="stylesheet" href="docs.css">
<script src="back.js" defer></script>
</head>
<body>
<div class="topbar">{BACK}</div>
<header><div class="logo">{ICON}</div><div><h1>{html.escape(title)}</h1><p>{subtitle}</p></div></header>
<div class="layout">
<nav>{''.join(nav)}</nav>
<main>{''.join(body)}</main>
</div>
<footer>© 2026 micasama · LibrePulse {VERSION} · licence GPL-3.0-or-later ·
<a href="index.html">Code source</a> · <a href="guide.html">Guide</a> · <a href="detection.html">Détection</a> · {BACK}</footer>
{TOP}
</body>
</html>
"""
    with open(os.path.join(OUT, name), 'w', encoding='utf-8') as f:
        f.write(doc)
    print(f'ui/docs/{name}: {len(doc) // 1024} KB')


def repository(path):
    return REPOSITORY + path


# links of the Markdown files: guide sections stay on the guide page, other files open in the repository
GUIDE_LINKS = [
    (r'\]\(GUIDE\.md\)', '](#guide)'),
    (r'\]\(GUIDE\.md#([^)]+)\)', r'](#g-\1)'),
    (r'\]\(DETECTION\.md#([^)]+)\)', r'](detection.html#d-\1)'),
    (r'\]\(DETECTION\.md\)', '](detection.html)'),
    (r'\]\(NOTICE\.md\)', '](#notice)'),
    (r'\]\(FICHE-TECHNIQUE\.md\)', '](#fiche)'),
    (r'\]\(install\.md#([^)]+)\)', r'](#installation-\1)'),
    (r'\]\(install\.md\)', '](#installation)'),
    (r'\]\(\.\./([^)#]+)\)', lambda m: f']({repository(m[1])})'),
    (r'\]\(((?:engine|data-contract|web-interface)\.md)\)', lambda m: f']({repository("docs/" + m[1])})'),
]
os.makedirs(OUT, exist_ok=True)
guide, guide_toc = anchors(md('docs/GUIDE.md', GUIDE_LINKS), 'g')
notice, notice_toc = anchors(md('docs/NOTICE.md', GUIDE_LINKS), 'n')
sheet, sheet_toc = anchors(md('docs/FICHE-TECHNIQUE.md', GUIDE_LINKS), 'f')
install, install_toc = anchors(md('docs/install.md', GUIDE_LINKS), 'installation')
history, history_toc = anchors(md('CHANGELOG.md', []), 'h')
page(
    'Guide',
    f'Installation, utilisation, configuration, sécurité · version {VERSION}',
    [
        ('guide', (guide, guide_toc)),
        ('fiche', (sheet, sheet_toc)),
        ('notice', (notice, notice_toc)),
        ('installation', (install, install_toc)),
        ('historique', (history, history_toc)),
    ],
    'guide.html',
)
# its own page: the interface opens it at the section of an alert (ui/components/ui.js, howDetected)
page(
    'Comment LibrePulse détecte',
    f'Ce qui est regardé, à partir de quand, en combien de temps · version {VERSION}',
    [('detection', anchors(md('docs/DETECTION.md', [(r'\]\(GUIDE\.md#([^)]+)\)', r'](guide.html#g-\1)')]), 'd'))],
    'detection.html',
)

# role of each file: first comment line of the modules, docstring of the Python files, header of the scripts
ROLES = {
    'install.sh': 'installation en une commande (nginx ou Apache, --check, --import)',
    'uninstall.sh': 'retrait propre',
    'server/api.php': "point d'entrée unique : session LibreNMS, données, corrections, demandes au serveur",
    'ui/index.html': 'la page : structure HTML, charge les styles (ui/css) et le module ui/app.js',
    'tools/build-docs.py': 'produit ces pages à partir des fichiers Markdown',
    'ui/print/report.html': "fiche d'intervention d'un switch, remplie par ui/components/report.js puis imprimée",
}


def role(path):
    with open(os.path.join(ROOT, path), encoding='utf-8') as f:
        head = f.read(900)
    m = re.search(r'^(?://|/\*|#)\s*[\w./-]+\s+-\s+(?:LibrePulse\s+-\s+)?([^\n*]+)', head, re.M) or re.search(
        r'^"""(?:[\w./-]+\s+-\s+)?(?:LibrePulse\s+-\s+)?([^\n]+)', head, re.M
    )
    return re.sub(r'\.?\s*micasama\b.*$', '', m[1]).strip(' .') if m else ''


PATTERNS = ['librepulse/**/*.py', 'ui/*.js', 'ui/*/*.js', 'ui/css/*.css', 'ui/print/*', 'server/*', 'tools/*']
files = [
    os.path.relpath(f, ROOT)
    for p in PATTERNS
    for f in glob.glob(os.path.join(ROOT, p), recursive=True)
    if os.path.isfile(f)
]
rows = []
for path in sorted(set(files) | set(ROLES)):
    full = os.path.join(ROOT, path)
    if not os.path.exists(full):
        continue
    rows.append(
        f'<tr><td><a href="{repository(path)}">{html.escape(path)}</a></td><td>{html.escape(ROLES.get(path) or role(path))}</td>'
        f'<td class="size">{os.path.getsize(full) / 1024:.1f} Ko</td></tr>'
    )
listing = (
    f'<h1 id="f-fichiers">Fichiers de la version {VERSION}</h1>'
    f'<p>Dépôt : <a href="{REPOSITORY[:-11]}">{REPOSITORY[8:-11]}</a> · licence : <a href="{repository("LICENCE")}">LICENCE</a></p>'
    '<table><tr><th>Fichier</th><th>Rôle</th><th>Taille</th></tr>' + ''.join(rows) + '</table>'
)
README_LINKS = [
    (r'\]\(docs/captures/', '](captures/'),
    (r'\]\(docs/GUIDE\.md#([^)]+)\)', r'](guide.html#g-\1)'),
    (r'\]\(docs/GUIDE\.md\)', '](guide.html#guide)'),
    (r'\]\(docs/DETECTION\.md\)', '](detection.html)'),
    (r'\]\(docs/NOTICE\.md\)', '](guide.html#notice)'),
    (r'\]\(docs/FICHE-TECHNIQUE\.md\)', '](guide.html#fiche)'),
    (r'\]\(docs/install\.md\)', '](guide.html#installation)'),
    (r'\]\(CHANGELOG\.md\)', '](guide.html#historique)'),
    (r'\]\(((?:docs/)?[\w./-]+\.md|LICENCE)\)', lambda m: f']({repository(m[1])})'),
]
readme, readme_toc = anchors(md('README.md', README_LINKS), 'l')
page(
    'Code source',
    f'LibrePulse {VERSION} · logiciel libre GPL-3.0-or-later',
    [('presentation', (readme, readme_toc)), ('fichiers', (listing, [(1, 'f-fichiers', 'Fichiers')]))],
    'index.html',
)
