#!/bin/bash
# =====================================================================================================
# bilan_serveur.sh - Supervision Réseau - bilan complet du serveur LibreNMS, par exemple après des mises à jour (apt)
# micasama - licence GPL-3.0-or-later - lecture seule : ne modifie rien
# Système, services, journaux LibreNMS, droits des fichiers, HTTPS, puis contrôle de Supervision Réseau.
# Utilisation (en root) :  bash /opt/supervision-reseau/outils/bilan_serveur.sh
# =====================================================================================================
ICI=$(cd "$(dirname "$0")" && pwd)
. "$ICI/../https/lire_configuration.sh"
L=$(cle LIBRENMS_DIR || true); L=${L:-/opt/librenms}
export LC_NUMERIC=C   # nombres à virgule de l'anglais pour printf (sinon « nombre non valable » en français)
KO=0; AV=0
ok() { echo "  [OK]  $*"; }
ko() { echo "  [!!]  $*"; KO=$((KO+1)); }
av() { echo "  [--]  $*"; AV=$((AV+1)); }
titre() { echo; echo "=== $* ==="; }
[ "$(id -u)" -eq 0 ] || { echo "À lancer en root."; exit 1; }

titre "1. Système"
k=$(uname -r); kmax=$(ls /boot/vmlinuz-* 2>/dev/null | sed 's#/boot/vmlinuz-##' | sort -V | tail -1)
[ "$k" = "$kmax" ] && ok "noyau en service : $k (le plus récent installé)" || ko "noyau en service $k, mais $kmax est installé : redémarrer le serveur"
[ -f /var/run/reboot-required ] && ko "redémarrage demandé par les mises à jour (/var/run/reboot-required)" || ok "aucun redémarrage en attente"
n=$(apt list --upgradable 2>/dev/null | grep -c upgradable)
[ "$n" -eq 0 ] && ok "aucune mise à jour en attente" || av "$n mise(s) à jour en attente (apt list --upgradable)"
vieux=$(apt-get -s autoremove 2>/dev/null | grep -c '^Remv')
[ "$vieux" -eq 0 ] && ok "aucun paquet inutile" || av "$vieux paquet(s) inutile(s) (ancien noyau…) : apt autoremove"
d=$(df -P "$L" | awk 'NR==2{print $5}' | tr -d %)
[ "$d" -lt 85 ] && ok "disque : ${d} % utilisés" || ko "disque : ${d} % utilisés"
echo "        charge : $(cut -d' ' -f1-3 /proc/loadavg) · mémoire libre : $(free -m | awk '/Mem/{print $7}') Mo · en service depuis : $(uptime -p)"

titre "2. Services"
for s in nginx $(systemctl list-unit-files 'php*-fpm.service' --no-legend 2>/dev/null | awk '{print $1}' | sed 's/\.service$//') mariadb cron rrdcached snmpd; do
  systemctl list-unit-files "$s.service" >/dev/null 2>&1 && systemctl cat "$s" >/dev/null 2>&1 || continue
  [ "$(systemctl is-active "$s")" = active ] && ok "$s actif" || ko "$s : $(systemctl is-active "$s")"
done
echo "        versions : nginx $(dpkg-query -W -f='${Version}' nginx 2>/dev/null) · php $(php -r 'echo PHP_VERSION;' 2>/dev/null) · openssl $(dpkg-query -W -f='${Version}' openssl 2>/dev/null) · mariadb $(dpkg-query -W -f='${Version}' mariadb-server 2>/dev/null)"

titre "3. LibreNMS (validate.php)"
V=$(cd $L && sudo -u librenms ./validate.php 2>&1)
echo "$V" | grep -E '^\[(FAIL|WARN)\]' | sed 's/^/        /'
nf=$(echo "$V" | grep -c '^\[FAIL\]')
[ "$nf" -eq 0 ] && ok "validate.php : aucun échec" || ko "validate.php : $nf échec(s) (détail ci-dessus)"

titre "4. Relevés (poller)"
der=$(grep -ah "polled in" $L/logs/librenms.log | tail -1 | cut -c2-20)
[ -n "$der" ] && ok "dernier relevé terminé : $der" || ko "aucun relevé dans le journal"
echo "        les 5 relevés les plus lents depuis 30 min :"
depuis=$(date -d '-30 min' +%Y-%m-%dT%H:%M)
grep -ah "polled in" $L/logs/librenms.log | awk -v d="[$depuis" '$1 >= d' | sed -E 's/.*device:poll ([^ ]+) \(([0-9]+)\) polled in ([0-9.]+)s.*/\3 \1 (\2)/' \
  | sort -rn | awk '!vu[$2]++' | head -5 | while read t h; do
    printf '          %6.0f s  %s\n' "$t" "$h"
    [ "${t%.*}" -ge 240 ] && echo "                 -> proche de la limite de 300 s"
  done
recent=$(date -d '-10 min' +%Y-%m-%dT%H:%M)
ne=$(grep -ah "\]\[ERROR\]\|\]\[CRITICAL\]" $L/logs/librenms.log | awk -v d="[$recent" '$1 >= d' | wc -l)
[ "$ne" -eq 0 ] && ok "aucune erreur dans le journal LibreNMS depuis 10 min" || { av "$ne erreur(s) dans le journal depuis 10 min (messages regroupés) :"; grep -ah "\]\[ERROR\]\|\]\[CRITICAL\]" $L/logs/librenms.log | awk -v d="[$recent" '$1 >= d' | cut -c23-170 | sort | uniq -c | sort -rn | head -5 | sed 's/^/        /'; }

titre "5. Fichiers de LibreNMS ($L)"
nr=$(find $L -path $L/.git -prune -o -not -user librenms -print 2>/dev/null | head -50 | wc -l)
[ "$nr" -eq 0 ] && ok "tous les fichiers appartiennent à librenms" || { ko "$nr fichier(s) n'appartiennent pas à librenms :"; find $L -path $L/.git -prune -o -not -user librenms -print 2>/dev/null | head -8 | sed 's/^/        /'; }

titre "6. HTTPS"
fin=$(echo | openssl s_client -connect 127.0.0.1:443 -servername "$NOM" 2>/dev/null | openssl x509 -noout -enddate 2>/dev/null | cut -d= -f2)
if [ -n "$fin" ]; then j=$(( ($(date -d "$fin" +%s) - $(date +%s)) / 86400 )); [ "$j" -gt 30 ] && ok "certificat valable encore $j jours" || ko "certificat : plus que $j jours"; else ko "HTTPS ne répond pas sur 127.0.0.1:443"; fi
c=$(curl -s -o /dev/null -w '%{http_code}' -H "Host: $NOM" http://127.0.0.1/); [ "$c" = 301 ] && ok "HTTP redirigé vers HTTPS (301)" || ko "HTTP : réponse $c au lieu de 301"
for k in /etc/ssl/librenms/ca-*.key; do [ -f "$k" ] && av "clé de l'autorité encore sur le serveur : la mettre en lieu sûr puis shred -u $k"; done

titre "7. Supervision Réseau"
R=$(sudo -u librenms python3 "$ICI/controle_installation.py" 2>&1)
echo "$R" | grep '\[!!\]' | sed 's/^/      /'
echo "$R" | grep -q "CONFORME -" && ! echo "$R" | grep -q "NON CONFORME" && ok "controle_installation.py : $(echo "$R" | grep -o 'CONFORME - [^.]*')" || ko "controle_installation.py : $(echo "$R" | grep -o 'NON CONFORME - [^.]*')"

echo
echo "====================================================================="
if [ "$KO" -eq 0 ]; then echo "  TOUT EST BON - $AV point(s) à faire ou à surveiller ([--])"; else echo "  $KO POINT(S) À CORRIGER ([!!]) - $AV à faire ou à surveiller ([--])"; fi
echo "  Bilan du $(date '+%d/%m/%Y %H:%M') sur $(hostname)"
echo "====================================================================="
