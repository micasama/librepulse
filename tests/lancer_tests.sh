#!/bin/bash
# lancer_tests.sh - Supervision Réseau - lance les tests automatiques de l'outil (aucune modification de l'installation).
#   bash tests/lancer_tests.sh           outils + confidentialité + actions.php + page (si Playwright est installé)
#   bash tests/lancer_tests.sh --rapide  sans la page (quelques secondes ; utilisé par installer.sh)
# Tout se passe dans un dossier temporaire avec des données fictives : ni base de données, ni nginx, ni fichier réel touché.
set -uo pipefail
ICI=$(cd "$(dirname "$0")" && pwd)
export PYTHONDONTWRITEBYTECODE=1
cd "$ICI"
echec=0
lancer() {   # $1 = libellé, $2 = fichier de tests
  printf '  %-44s ' "$1"
  sortie=$(python3 -W ignore::ResourceWarning -m unittest "$2" 2>&1); code=$?
  bilan=$(printf '%s\n' "$sortie" | grep -E '^(Ran|OK|FAILED)' | tr '\n' ' ')
  if [ $code -eq 0 ]; then echo "OK   ($bilan)"; else echo "ÉCHEC"; printf '%s\n' "$sortie" | sed 's/^/      /' | tail -40; echec=1; fi
}
echo "Tests de Supervision Réseau"
lancer "outils (syntaxe, versions, configuration…)" test_scripts
lancer "confidentialité (aucune donnée d'un site réel)" test_confidentialite
lancer "moteur v3 : fondations (contrat, règles)" engine/test_foundations.py
lancer "moteur v3 : analyse (fonctions pures)" engine/test_analysis.py
lancer "interface v3 : règles (échappement, CSP, textes)" ui/test_ui_static.py
if command -v php >/dev/null; then lancer "actions.php (refus, rôle, réglages)" test_php
else echo "  actions.php                                  ignoré (php absent)"; fi
if [ "${1:-}" != "--rapide" ]; then
  if python3 -c 'import playwright' 2>/dev/null; then lancer "page web (navigateur, CSP, pièges)" test_page
    lancer "interface v3 (navigateur, FR/EN, pièges)" ui/test_ui_browser.py
  else echo "  page web                                     ignoré (Playwright absent : poste de développement seulement)"; fi
fi
rm -rf /tmp/sw-test-* /tmp/sw-mod-* 2>/dev/null
[ $echec -eq 0 ] && echo "Tous les tests sont passés." || echo "DES TESTS ONT ÉCHOUÉ."
exit $echec
