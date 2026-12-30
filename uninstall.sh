#!/bin/bash
# =====================================================================================================
# uninstall.sh - LibrePulse - removes what install.sh put in place
# micasama - GPL-3.0-or-later
#
#   sudo ./uninstall.sh           removes the software, the scheduled tasks, the command, the web server settings
#                                 or the LibreNMS plugin;
#                                 keeps the settings, the data, the backups and the database account
#   sudo ./uninstall.sh --purge   removes everything, the database account "librepulse" included
# The "desk switches" map stays in LibreNMS (delete it there if you wish: Maps > Custom maps).
# =====================================================================================================
set -euo pipefail
PREFIX=/opt/librepulse
CONF_DIR=/etc/librepulse
VAR=/var/lib/librepulse
LOG_DIR=/var/log/librepulse
PURGE=0
L=$(sed -n 's/^[[:space:]]*LIBRENMS_DIR[[:space:]]*=[[:space:]]*//p' "$CONF_DIR/librepulse.conf" 2>/dev/null | tail -1)
L=${L:-/opt/librenms}
PLUGIN=micasama/librepulse-plugin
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

rm -f /etc/cron.d/librepulse /etc/logrotate.d/librepulse /usr/local/bin/librepulse

# the LibreNMS plugin, before the software: LibreNMS gives it back the LibreNMS way (lnms plugin:remove)
if [ -d "$L/vendor/$PLUGIN" ] || grep -qs "\"$PLUGIN\"" "$L/composer.plugins.json" || [ -L "$L/html/plugins/librepulse" ]; then
  librenms_composer() {
    (cd "$L" && runuser -u librenms -- env -i HOME="$(getent passwd librenms | cut -d: -f6)" PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin \
      ${HTTPS_PROXY:+HTTPS_PROXY=$HTTPS_PROXY} ${HTTP_PROXY:+HTTP_PROXY=$HTTP_PROXY} "$@")
  }
  if librenms_composer php lnms plugin:remove "$PLUGIN" >/dev/null 2>&1; then ok "LibreNMS plugin $PLUGIN removed"
  else echo "   [!]   lnms plugin:remove $PLUGIN failed: run it as the librenms user in $L"; fi
  librenms_composer php scripts/composer_wrapper.php config --global --unset repositories.librepulse >/dev/null 2>&1 || true
  # no plugin left: composer.json and composer.lock of LibreNMS put back as its git has them (as its update does)
  if [ -d "$L/.git" ] && ! grep -qs / "$L/composer.plugins.json"; then
    runuser -u librenms -- git -C "$L" checkout --quiet -- composer.json composer.lock 2>/dev/null || true
  fi
  rm -f "$L/html/plugins/librepulse"
fi
ok "scheduled tasks and command removed"

for f in $(grep -lsF "include $CONF_DIR/nginx.conf;" /etc/nginx/sites-available/* /etc/nginx/sites-enabled/* /etc/nginx/conf.d/*.conf /etc/nginx/nginx.conf 2>/dev/null | xargs -r readlink -f | sort -u); do
  sed -i "\#include $CONF_DIR/nginx.conf;#d" "$f"
  ok "nginx: include line removed from $f"
done
if [ -f "$CONF_DIR/nginx.conf" ] && command -v nginx >/dev/null; then
  rm -f "$CONF_DIR/nginx.conf" "$CONF_DIR/nginx-api.conf"
  nginx -t >/dev/null 2>&1 && reload_service nginx || echo "   [!]   nginx -t failed: check the LibreNMS site"
fi
for f in /etc/apache2/conf-available/librepulse.conf /etc/httpd/conf.d/librepulse.conf; do
  [ -f "$f" ] || continue
  if command -v a2disconf >/dev/null; then a2disconf -q librepulse >/dev/null || true; fi
  rm -f "$f"
  if [ -d /etc/apache2 ]; then reload_service apache2; else reload_service httpd; fi
  ok "Apache: $f removed"
done

rm -rf "$PREFIX" "$VAR/root/update" "$VAR/root/update.json" "$VAR/root/install-options"
ok "software $PREFIX removed"

if [ $PURGE -eq 1 ]; then
  if command -v mysql >/dev/null && mysql -u root -e "DROP USER IF EXISTS 'librepulse'@'localhost'" 2>/dev/null; then
    ok "database account \"librepulse\" removed"
  else
    echo "   [!]   database account not removed (no administrator access): DROP USER 'librepulse'@'localhost';"
  fi
  rm -rf "$CONF_DIR" "$VAR" "$LOG_DIR"
  ok "settings, data, backups and logs removed"
else
  echo "         kept: $CONF_DIR (settings, database account), $VAR (data, backups), $LOG_DIR (--purge removes them)"
fi
