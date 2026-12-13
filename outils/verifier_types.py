#!/usr/bin/env python3
# verifier_types.py - Supervision Réseau - contrôle, en lecture seule, de la reconnaissance des appareils branchés sur les ports
# micasama - licence GPL-3.0-or-later - réalisé avec assistance IA, à relire avant mise en production
#   sudo -u librenms python3 /opt/supervision-reseau/outils/verifier_types.py               résumé par type et niveau de preuve
#   sudo -u librenms python3 /opt/supervision-reseau/outils/verifier_types.py --type poste  + la liste complète d'un type
# Lit donnees/appareils.json (classé par la collecte, outils/reconnaissance.py) : rien n'est modifié. Les constructeurs
# « probables » ou inconnus et les formes de noms listés ici se règlent dans la page (Paramètres › Conventions de nommage,
# bouton « Modifier » d'un appareil) ou dans la configuration (MOTIF_NOM, CONSTRUCTEUR_TYPE).
import collections, json, os, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from commun import DONNEES  # noqa: E402
import reconnaissance as RC  # noqa: E402

UN_TYPE = sys.argv[sys.argv.index('--type') + 1] if '--type' in sys.argv[:-1] else None
try:
    A = json.load(open(os.path.join(DONNEES, 'appareils.json'), encoding='utf-8'))['appareils']
except (OSError, ValueError, KeyError) as e:
    sys.exit(f'appareils.json illisible ({e}) : la collecte a-t-elle tourné ?')

N = collections.Counter((a.get('t') or 'appareil', a.get('v') or 'inconnu') for a in A)
types = sorted({t for t, _ in N}, key=lambda t: -sum(n for (u, _), n in N.items() if u == t))
print(f'{len(A)} appareils (un par adresse MAC), dont {sum(1 for a in A if a.get("w"))} vus derrière une borne\n')
print(f"{'type':<24}{'total':>7}" + ''.join(f'{v:>12}' for v in RC.NIVEAUX))
for t in types:
    print(f"{t:<24}{sum(N[(t, v)] for v in RC.NIVEAUX):>7}" + ''.join(f'{N[(t, v)]:>12}' for v in RC.NIVEAUX))
branches = [a for a in A if a.get('t') != 'client Wi-Fi']
prouve = sum(1 for a in branches if a.get('v') in ('manuel', 'certain', 'sûr'))
print(f'\nAppareils branchés (hors clients Wi-Fi) : {len(branches)} ; avec preuve (manuel, certain ou sûr) : {prouve}'
      f' ({prouve * 100 // (len(branches) or 1)} %)')

def liste(titre, cle, filtre, n=30):
    c = collections.Counter(cle(a) for a in A if filtre(a))
    if c:
        print(f'\n{titre}')
        for k, v in c.most_common(n):
            print(f'  {v:>5}  {k}')

liste('Probables : constructeurs à plusieurs métiers (à confirmer par un motif de nommage ou à la main) :',
      lambda a: f"{(a.get('c') or '?')[:46]:<46} -> {a.get('t')}", lambda a: a.get('v') == 'probable')
liste('À vérifier : nom et constructeur en désaccord :', lambda a: f"{a.get('n') or a.get('i')}  ({a.get('r')})",
      lambda a: a.get('v') == 'à vérifier')
liste('Inconnus : constructeurs sans type (à classer à la main) :', lambda a: a.get('c') or '(adresse MAC locale ou inconnue)',
      lambda a: a.get('v') == 'inconnu', 40)
F = collections.defaultdict(collections.Counter)
for a in A:
    f = RC.forme(a.get('n'))
    if f and a.get('v') not in ('manuel',):
        F[f][a.get('t')] += 1
print('\nFormes de noms (chiffres remplacés par #) portées par 3 appareils ou plus, avec leurs types :')
for f, c in sorted(F.items(), key=lambda x: -sum(x[1].values()))[:40]:
    if sum(c.values()) < 3:
        break
    print(f"  {sum(c.values()):>5}  {f[:30]:<30} {', '.join(f'{t} {k}' for t, k in c.most_common(3))}")
if UN_TYPE:
    print(f'\nType « {UN_TYPE} » :')
    for a in sorted((a for a in A if a.get('t') == UN_TYPE), key=lambda a: (a.get('v') or '', a.get('sn') or '', a.get('p') or '')):
        print(f"  {a.get('v') or '':<10} {a.get('i') or '-':<16} {(a.get('n') or '-')[:24]:<24} {(a.get('sn') or '')[:24]:<24} "
              f"{a.get('p') or '':<10} {(a.get('c') or '')[:30]:<30} {a.get('r') or ''}")
