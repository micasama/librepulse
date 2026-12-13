#!/bin/bash
# =====================================================================================================
# uninstall.sh - network supervision - removes what install.sh put in place
# micasama - GPL-3.0-or-later
#
#   sudo ./uninstall.sh           removes the software, the scheduled tasks, the command and the web server settings;
#                                 keeps the settings, the data, the backups and the database account
#   sudo ./uninstall.sh --purge   removes everything, the database account "supervision" included
# The "desk switches" map stays in LibreNMS (delete it there if you wish: Maps > Custom maps).
# =====================================================================================================
set -euo pipefail
PREFIX=/opt/supervision
CONF_DIR=/etc/supervision
VAR=/var/lib/supervision
LOG_DIR=/var/log/supervision
PURGE=0
case "${1:-}" in
  --purge) PURGE=1 ;;
  "") ;;
  -h|--help) sed -n '2,10p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
  *) echo "unknown option: $1"; exit 2 ;;
esac
[ "$(id -u)" -eq 0 ] || { echo "Run as root: sudo $0"; exit 1; }
ok() { echo "   [ok]  $*"; }
has_systemd() { [ -d /run/systemd/system ] && command -v systemctl >/dev/null; }
reload_service() { if has_systemd; then systemctl reload "$1"; else service "$1" reload >/dev/null; fi; }

rm -f /etc/cron.d/supervision /etc/logrotate.d/supervision /usr/local/bin/supervision
ok "scheduled tasks and command removed"

for f in $(grep -lsF "include $CONF_DIR/nginx.conf;" /etc/nginx/sites-available/* /etc/nginx/sites-enabled/* /etc/nginx/conf.d/*.conf /etc/nginx/nginx.conf 2>/dev/null | xargs -r readlink -f | sort -u); do
  sed -i "\#include $CONF_DIR/nginx.conf;#d" "$f"
  ok "nginx: include line removed from $f"
done
if [ -f "$CONF_DIR/nginx.conf" ] && command -v nginx >/dev/null; then
  rm -f "$CONF_DIR/nginx.conf" "$CONF_DIR/nginx-api.conf"
  nginx -t >/dev/null 2>&1 && reload_service nginx || echo "   [!]   nginx -t failed: check the LibreNMS site"
fi
for f in /etc/apache2/conf-available/supervision.conf /etc/httpd/conf.d/supervision.conf; do
  [ -f "$f" ] || continue
  if command -v a2disconf >/dev/null; then a2disconf -q supervision >/dev/null || true; fi
  rm -f "$f"
  if [ -d /etc/apache2 ]; then reload_service apache2; else reload_service httpd; fi
  ok "Apache: $f removed"
done

rm -rf "$PREFIX"
ok "software $PREFIX removed"

if [ $PURGE -eq 1 ]; then
  if command -v mysql >/dev/null && mysql -u root -e "DROP USER IF EXISTS 'supervision'@'localhost'" 2>/dev/null; then
    ok "database account \"supervision\" removed"
  else
    echo "   [!]   database account not removed (no administrator access): DROP USER 'supervision'@'localhost';"
  fi
  rm -rf "$CONF_DIR" "$VAR" "$LOG_DIR"
  ok "settings, data, backups and logs removed"
else
  echo "         kept: $CONF_DIR (settings, database account), $VAR (data, backups), $LOG_DIR (--purge removes them)"
fi
