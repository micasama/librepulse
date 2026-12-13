#!/usr/bin/env python3
"""construire.py - Supervision Réseau - produit docs/guide.html et docs/index.html à partir des fichiers Markdown.

Pour les mainteneurs (poste de développement) : python3 docs/construire.py   (nécessite le module « markdown » :
pip install markdown). Les deux pages produites sont publiées avec le logiciel sous /supervision/source/docs/, liées depuis
le pied de la page ; elles ne chargent rien depuis Internet. Ne pas les modifier à la main : modifier les fichiers .md.
"""
import html
import os
import re

import markdown

ICI = os.path.dirname(os.path.abspath(__file__))
RACINE = os.path.dirname(ICI)
VERSION = re.search(r"^VERSION = '([\d.]+)'", open(os.path.join(RACINE, 'outils', 'commun.py'), encoding='utf-8').read(), re.M).group(1)
DATE = re.search(r"^VERSION_DATE = '([^']+)'", open(os.path.join(RACINE, 'outils', 'commun.py'), encoding='utf-8').read(), re.M).group(1)

STYLE = """
  :root { --fond:#0b1220; --carte:#121b2e; --bord:rgba(148,163,184,.16); --texte:#e2e8f0; --gris:#94a3b8; --accent:#4f8cff; --accent2:#22d3ee; --code:#0a1020; }
  @media (prefers-color-scheme: light) { :root { --fond:#eef2f7; --carte:#fff; --bord:rgba(15,23,42,.12); --texte:#0f172a; --gris:#64748b; --code:#f1f5f9; } }
  * { box-sizing:border-box; }
  body { margin:0; font:15px/1.6 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; background:var(--fond); color:var(--texte); }
  header { padding:26px 32px 20px; border-bottom:1px solid var(--bord); display:flex; gap:18px; align-items:center; flex-wrap:wrap;
           background:linear-gradient(180deg, rgba(79,140,255,.12), transparent); }
  header .logo { width:46px; height:46px; border-radius:14px; display:grid; place-items:center; color:#fff;
                 background:linear-gradient(135deg, var(--accent), var(--accent2)); box-shadow:0 8px 22px rgba(79,140,255,.35); }
  header h1 { margin:0; font-size:23px; } header p { margin:2px 0 0; color:var(--gris); font-size:13.5px; }
  .mise { display:grid; grid-template-columns:250px minmax(0,1fr); gap:32px; max-width:1200px; margin:0 auto; padding:26px 32px 60px; }
  nav { position:sticky; top:18px; align-self:start; font-size:13.5px; max-height:calc(100vh - 36px); overflow:auto; }
  nav a { display:block; padding:4px 10px; border-radius:8px; color:var(--gris); text-decoration:none; border-left:2px solid transparent; }
  nav a.n3 { padding-left:22px; font-size:12.8px; }
  nav a:hover { color:var(--texte); background:rgba(79,140,255,.08); border-left-color:var(--accent); }
  section { background:var(--carte); border:1px solid var(--bord); border-radius:16px; padding:8px 26px 18px; margin-bottom:18px; }
  h1, h2, h3 { scroll-margin-top:16px; } section > h1 { font-size:22px; } h2 { font-size:19px; margin-top:26px; } h3 { font-size:15.5px; }
  a { color:var(--accent2); } img { max-width:100%; border-radius:10px; border:1px solid var(--bord); }
  code { font:13px ui-monospace, SFMono-Regular, Consolas, monospace; background:var(--code); padding:1px 5px; border-radius:5px; }
  pre { background:var(--code); border:1px solid var(--bord); border-radius:10px; padding:12px 14px; overflow-x:auto; font:12.8px/1.55 ui-monospace, SFMono-Regular, Consolas, monospace; }
  pre code { background:none; padding:0; }
  table { width:100%; border-collapse:collapse; font-size:13.8px; margin:8px 0; }
  th, td { text-align:left; padding:7px 9px; border-bottom:1px solid var(--bord); vertical-align:top; }
  th { color:var(--gris); font-weight:600; font-size:12.5px; text-transform:uppercase; letter-spacing:.4px; }
  hr { border:0; border-top:1px solid var(--bord); margin:22px 0; }
  footer { text-align:center; color:var(--gris); font-size:12.5px; padding:0 0 30px; }
  @media (max-width:860px) { .mise { grid-template-columns:1fr; } nav { position:static; max-height:none; } }
"""
ICONE = ('<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="7" width="20" height="10" rx="2"/>'
         '<path d="M6 12h.01M10 12h.01M14 12h.01M18 12h.01"/></svg>')


def md(fichier, liens):
    t = open(os.path.join(RACINE, fichier), encoding='utf-8').read()
    for a, b in liens:
        t = t.replace(a, b)
    from markdown.extensions.toc import slugify_unicode      # ancres comme GitHub (accents gardés)
    return markdown.markdown(t, extensions=['tables', 'fenced_code', 'toc', 'sane_lists'], output_format='html',
                             extension_configs={'toc': {'slugify': slugify_unicode}})


def ancres(corps, prefixe):
    """Ancres uniques par section, et sommaire (titres h1-h3)."""
    ids = set(re.findall(r'<h[1-6] id="([^"]+)">', corps))
    corps = re.sub(r'<h([123456]) id="([^"]+)">', lambda m: f'<h{m.group(1)} id="{prefixe}-{m.group(2)}">', corps)
    corps = re.sub(r'href="#([^"]+)"', lambda m: f'href="#{prefixe}-{m.group(1)}"' if m.group(1) in ids else m.group(0), corps)
    som = [(int(n), i, re.sub(r'<[^>]+>', '', t)) for n, i, t in re.findall(r'<h([123]) id="([^"]+)">(.*?)</h\1>', corps)]
    return corps, som


def page(titre, sous_titre, sections, fichier):
    nav, corps = [], []
    for ident, (contenu, som) in sections:
        corps.append(f'<section id="{ident}">{contenu}</section>')
        nav += [f'<a class="n{max(n, 2)}" href="#{i}">{html.escape(t)}</a>' for n, i, t in som if n <= 3 and not (n == 3 and len(som) > 40)]
    doc = f"""<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{html.escape(titre)} - Supervision Réseau</title>
<!-- produit par docs/construire.py à partir des fichiers Markdown : ne pas modifier à la main -->
<style>{STYLE}</style>
</head>
<body>
<header><div class="logo">{ICONE}</div><div><h1>{html.escape(titre)}</h1><p>{sous_titre}</p></div></header>
<div class="mise">
<nav>{''.join(nav)}</nav>
<main>{''.join(corps)}</main>
</div>
<footer>© 2026 micasama · Supervision Réseau {VERSION} du {DATE} · licence GPL-3.0-or-later ·
<a href="index.html">Code source</a> · <a href="guide.html">Guide</a> · <a href="../../">Retour à la page</a></footer>
</body>
</html>
"""
    open(os.path.join(ICI, fichier), 'w', encoding='utf-8').write(doc)
    print(f'docs/{fichier} : {len(doc) // 1024} Ko')


LIENS_GUIDE = [('(INSTALLATION.md)', '(#installation)'), ('(GUIDE.md)', '(#guide)'), ('(../config/supervision.conf.exemple)', '(../config/supervision.conf.exemple)')]
ins, s_ins = ancres(md('docs/INSTALLATION.md', LIENS_GUIDE), 'i')
gui, s_gui = ancres(md('docs/GUIDE.md', LIENS_GUIDE), 'g')
his, s_his = ancres(md('CHANGELOG.md', []), 'h')
page('Guide', f'Installation, utilisation, configuration, sécurité · version {VERSION}',
     [('installation', (ins, s_ins)), ('guide', (gui, s_gui)), ('historique', (his, s_his))], 'guide.html')

DESCRIPTIONS = {
    'installer.sh': 'installation, mise à jour, migration depuis la version 1 (--simulation : sans rien modifier)',
    'desinstaller.sh': 'retrait propre (--tout : configuration et compte de base compris)',
    'outils/commun.py': 'configuration, emplacements et accès à la base, communs à tous les outils',
    'outils/collecte_switchs.py': 'données de la page, contrôle HTTPS, sauvegarde quotidienne',
    'outils/carte_switchs_bureau.py': 'carte LibreNMS « Switchs de bureau - par site »',
    'outils/recherche_appareil.py': 'diagnostic de la recherche d\'un poste',
    'outils/controle_installation.py': 'contrôle complet de l\'installation',
    'outils/relancer_services.py': 'relance des services arrêtés demandée depuis la page (tâche planifiée, root)',
    'outils/bilan_serveur.sh': 'bilan du serveur après des mises à jour',
    'outils/wifi/ajout_bornes_ruckus.py': 'bornes Wi-Fi Ruckus dans LibreNMS (facultatif)',
    'outils/wifi/services_bornes.py': 'services et alerte des bornes Wi-Fi (facultatif)',
    'web/supervision.html': 'la page : structure HTML, charge les styles (web/css) et les modules (web/js) dans l\'ordre',
    'web/actions.php': 'actions de la page côté serveur (mise à jour, sauvegardes, réglages communs)',
    'config/supervision.conf.exemple': 'exemple commenté de la configuration',
    'securite/durcir_nginx.sh': 'bloc nginx : session, rôle administrateur, en-têtes, débit',
    'securite/nginx-supervision.conf': 'le bloc nginx posé par durcir_nginx.sh',
    'securite/limitation-debit.conf': 'zone de limitation de débit (conf.d)',
    'securite/creer_compte_base.sh': 'compte MariaDB à droits limités',
    'https/creer_certificat.sh': 'autorité locale et certificat du serveur',
    'https/activer_https.sh': 'LibreNMS en HTTPS (avec retour arrière)',
    'https/lire_configuration.sh': 'noms et adresse du serveur, lus par les scripts HTTPS',
    'systeme/cron-supervision-reseau': 'tâches planifiées',
    'systeme/logrotate-supervision-reseau': 'rotation des journaux',
    'tests/lancer_tests.sh': 'lance les tests automatiques',
    'tests/test_scripts.py': 'tests des outils et de la configuration',
    'tests/test_confidentialite.py': 'aucune donnée d\'un site réel dans les fichiers publiés',
    'tests/test_php.py': 'tests de actions.php',
    'tests/test_page.py': 'tests de la page dans un navigateur (Playwright)',
    'tests/outils_test.py': 'banc de test et données fictives',
    'tests/routeur.php': 'imitation de nginx pour les tests',
    'docs/construire.py': 'produit ces pages à partir des fichiers Markdown',
}
for d in ('outils', 'outils/wifi'):                # outils sans description ci-dessus : rôle lu dans leur en-tête
    for f in sorted(os.listdir(os.path.join(RACINE, d))):
        c = f'{d}/{f}'
        if c in DESCRIPTIONS or not f.endswith(('.py', '.sh')):
            continue
        tete = open(os.path.join(RACINE, c), encoding='utf-8').read(600)
        m = re.search(r' - Supervision Réseau - ([^\n]+)', tete)
        DESCRIPTIONS[c] = m.group(1).strip(' .') if m else 'outil'
for d in ('css', 'js'):                            # modules de la page : rôle lu sur leur première ligne
    for f in sorted(os.listdir(os.path.join(RACINE, 'web', d))):
        l1 = open(os.path.join(RACINE, 'web', d, f), encoding='utf-8').readline()
        DESCRIPTIONS[f'web/{d}/{f}'] = (l1.split(' - Supervision Réseau - ', 1) + [''])[1].strip(' */\n') or 'module de la page'
lignes = []
for f in sorted(DESCRIPTIONS):
    p = os.path.join(RACINE, f)
    if os.path.exists(p):
        lignes.append(f'<tr><td><a href="../{f}" download>{html.escape(f)}</a></td><td>{html.escape(DESCRIPTIONS[f])}</td>'
                      f'<td style="text-align:right;white-space:nowrap">{os.path.getsize(p) / 1024:.1f} Ko</td></tr>')
fichiers = (f'<h1 id="f-fichiers">Fichiers de la version {VERSION}</h1>'
            f'<p>Archive complète : <a href="../supervision-reseau-{VERSION}.tar.gz" download>supervision-reseau-{VERSION}.tar.gz</a> '
            f'(si elle a été publiée avec le logiciel) · empreintes : <a href="../SHA256SUMS" download>SHA256SUMS</a> · '
            f'licence : <a href="../LICENCE" download>LICENCE</a></p>'
            '<table><tr><th>Fichier</th><th>Rôle</th><th>Taille</th></tr>' + ''.join(lignes) + '</table>')
lis, s_lis = ancres(md('LISEZMOI.md', [('(docs/captures/', '(captures/'), ('(docs/INSTALLATION.md)', '(guide.html#installation)'),
                                       ('(docs/GUIDE.md)', '(guide.html#guide)'), ('(CHANGELOG.md)', '(guide.html#historique)'),
                                       ('(LICENCE)', '(../LICENCE)')]), 'l')
page('Code source', f'Supervision Réseau {VERSION} · logiciel libre GPL-3.0-or-later',
     [('presentation', (lis, s_lis)), ('fichiers', (fichiers, [(1, 'f-fichiers', 'Fichiers')]))], 'index.html')
