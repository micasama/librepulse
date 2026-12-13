#!/bin/bash
# mettre_a_jour.sh - Supervision Réseau - mise à jour en une commande (installée sous le nom supervision-maj)
# micasama - licence GPL-3.0-or-later - réalisé avec assistance IA, à relire avant mise en production
#   sudo supervision-maj supervision-reseau-2.10.0.tar.gz              extrait l'archive et lance son installeur
#   sudo supervision-maj supervision-reseau-2.10.0.tar.gz <sha256>     contrôle d'abord l'empreinte de l'archive
# L'installeur garde la configuration, les réglages et l'état, fait une sauvegarde avant de changer quoi que ce soit, lance les
# tests, puis contrôle l'installation. L'archive est extraite dans un dossier temporaire, supprimé à la fin.
set -euo pipefail
[ "$(id -u)" -eq 0 ] || { echo "À lancer en root : sudo supervision-maj <archive>"; exit 1; }
ARCHIVE=${1:-}
[ -n "$ARCHIVE" ] && [ -f "$ARCHIVE" ] || { echo "Usage : sudo supervision-maj supervision-reseau-X.Y.Z.tar.gz [empreinte sha256]"; exit 1; }
case "$(basename "$ARCHIVE")" in
  supervision-reseau-[0-9]*.tar.gz) ;;
  *) echo "Archive inattendue : $(basename "$ARCHIVE") (attendu : supervision-reseau-X.Y.Z.tar.gz)"; exit 1 ;;
esac
if [ -n "${2:-}" ]; then
  calc=$(sha256sum "$ARCHIVE" | cut -d' ' -f1)
  [ "$calc" = "$(echo "$2" | tr 'A-F' 'a-f')" ] || { echo "Empreinte différente : archive abîmée ou mauvaise version (calculée : $calc)"; exit 1; }
  echo "Empreinte SHA256 vérifiée."
fi
TMP=$(mktemp -d /tmp/supervision-maj.XXXXXX)
trap 'rm -rf "$TMP"' EXIT
tar xzf "$ARCHIVE" -C "$TMP" --no-same-owner
[ -f "$TMP/supervision-reseau/installer.sh" ] || { echo "Archive incomplète : supervision-reseau/installer.sh absent"; exit 1; }
chmod 755 "$TMP"
bash "$TMP/supervision-reseau/installer.sh" </dev/null
