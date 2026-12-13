#!/bin/bash
# =====================================================================================================
# desinstaller.sh - Supervision Réseau - retire Supervision Réseau du serveur
# micasama - licence GPL-3.0-or-later
#
#   sudo bash desinstaller.sh                 retire tâches planifiées, bloc nginx, pages et logiciel ;
#                                             GARDE la configuration (/etc/supervision-reseau) et une dernière sauvegarde
#   sudo bash desinstaller.sh --tout          retire aussi la configuration et le compte MariaDB « supervision »
#   sudo bash desinstaller.sh --simulation    affiche ce qui serait fait
# LibreNMS lui-même n'est pas touché. La carte « Switchs de bureau » reste dans LibreNMS (à supprimer depuis son menu Cartes).
# =====================================================================================================
set -uo pipefail
RACINE=/opt/supervision-reseau
CONF=/etc/supervision-reseau/supervision.conf
TOUT=0; SIMU=0
for a in "$@"; do case "$a" in --tout) TOUT=1 ;; --simulation) SIMU=1 ;; *) echo "Option inconnue : $a"; exit 2 ;; esac; done
[ "$(id -u)" -eq 0 ] || { echo "À lancer en root : sudo bash $0"; exit 1; }
fait() { if [ $SIMU -eq 1 ]; then echo "   [simulation] $*"; else "$@"; fi; }
L=$( [ -r "$CONF" ] && sed -n 's/^[[:space:]]*LIBRENMS_DIR[[:space:]]*=[[:space:]]*//p' "$CONF" | tail -1 | sed 's/[[:space:]]*$//' || true)
L=${L:-/opt/librenms}
PUBLIC=$L/html/supervision
GARDE=/root/supervision-reseau-retire-$(date +%Y%m%d-%H%M)

echo "Supervision Réseau va être retiré de ce serveur$( [ $TOUT -eq 1 ] && echo ', configuration et compte MariaDB compris')."
if [ $SIMU -eq 0 ] && [ -t 0 ]; then read -rp "Confirmer en tapant « oui » : " r; [ "$r" = oui ] || { echo "Abandon : rien n'a été modifié."; exit 1; }; fi

echo "1. Dernière sauvegarde : $GARDE"
fait install -d -m 700 "$GARDE"
[ -d "$PUBLIC/sauvegardes" ] && fait cp -a "$PUBLIC/sauvegardes" "$GARDE/" || true
[ -f "$CONF" ] && fait cp -a "$CONF" "$GARDE/" || true
[ -d "$RACINE/etat" ] && fait cp -a "$RACINE/etat" "$GARDE/" || true
[ -d "$RACINE/ancienne-version" ] && fait cp -a "$RACINE/ancienne-version" "$GARDE/" || true
[ -f /var/log/supervision-reseau-relances.log ] && fait cp -a /var/log/supervision-reseau-relances.log "$GARDE/" || true

echo "2. Tâches planifiées et rotation des journaux"
fait rm -f /etc/cron.d/supervision-reseau /etc/logrotate.d/supervision-reseau /usr/local/sbin/supervision-maj

echo "3. Bloc nginx (le site LibreNMS reste tel qu'avant l'installation)"
VH=$(grep -ls '# >>> Supervision Réseau' /etc/nginx/sites-enabled/* /etc/nginx/conf.d/*.conf 2>/dev/null | head -1)
if [ -n "$VH" ]; then
  fait cp -a "$VH" "$GARDE/$(basename "$VH").avant-retrait"
  if [ $SIMU -eq 0 ]; then
    python3 - "$VH" <<'PY'
import sys
p = sys.argv[1]; s = open(p, encoding='utf-8').read()
for debut, fin in (('# >>> Supervision Réseau', '# <<< Supervision Réseau'), ('# >>> Rapports version 1', '# <<< Rapports version 1')):
    a = s.find(debut); b = s.find(fin, a)                  # le bloc provisoire dépend du nôtre : retiré avec lui
    if a >= 0 and b > a:
        a = s.rfind('\n', 0, a) + 1; b = s.index('\n', b) + 1
        s = s[:a] + s[b:]
open(p, 'w', encoding='utf-8').write(s)
PY
    rm -f /etc/nginx/conf.d/supervision-reseau.conf
    if nginx -t 2>/dev/null; then systemctl reload nginx; echo "   bloc retiré, nginx rechargé"
    else cp -a "$GARDE/$(basename "$VH").avant-retrait" "$VH"; echo "   nginx -t en échec : site remis tel quel ; retirer le bloc à la main"; fi
  fi
else echo "   aucun bloc Supervision Réseau"; fi

echo "4. Pages publiées et logiciel"
fait rm -rf "$PUBLIC" "$RACINE" /var/log/supervision-reseau /var/log/supervision-reseau-relances.log
[ -d "$L/.git" ] && fait sed -i '/^html\/supervision\/$/d' "$L/.git/info/exclude" || true

if [ $TOUT -eq 1 ]; then
  echo "5. Compte MariaDB et configuration"
  if [ -f /etc/supervision-reseau/base.conf ] && [ $SIMU -eq 0 ]; then
    mysql -u root -e "DROP USER IF EXISTS 'supervision'@'localhost'; DROP USER IF EXISTS 'supervision'@'127.0.0.1';" 2>/dev/null \
      && echo "   compte « supervision » supprimé" || echo "   compte non supprimé (accès root MariaDB) : DROP USER 'supervision'@'localhost';"
  fi
  fait rm -rf /etc/supervision-reseau
else
  echo "5. Configuration gardée : /etc/supervision-reseau (--tout pour la retirer)"
fi
echo
echo "Terminé. Copie de la configuration, de l'état, des sauvegardes (et de la version 1 éventuelle) : $GARDE"
