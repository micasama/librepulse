#!/bin/bash
# =====================================================================================================
# install.sh - LibrePulse beside LibreNMS - new installation in one command
# micasama - GPL-3.0-or-later
#
# As root, from the folder of the software (extracted archive or cloned repository):
#   sudo ./install.sh                       installs (or installs again over itself, keeping settings and data)
#   sudo ./install.sh --import FILE         and loads the settings exported from version 2.10 (tools/export-2.10.py)
#   sudo ./install.sh --check               checks an installation, changes nothing
# Options:
#   --librenms DIR       LibreNMS folder (default: /opt/librenms)
#   --web nginx|apache   web server serving LibreNMS (default: detected): the page beside LibreNMS
#   --web plugin         (or --plugin) the page as a LibreNMS plugin instead: served by LibreNMS itself, entry
#                        "LibrePulse" in its Plugins menu, no web server setting (docs/install.md)
#   --lang en|fr         language of the "desk switches" map in LibreNMS (default: from $LANG)
#   --no-db-account      no database account of its own: the tools use the account of LibreNMS (.env)
#   --yes                no question (installs python3-pymysql with apt when it is missing)
#
# Where things go: software /opt/librepulse (root, read-only) · settings /etc/librepulse/ · data, state, requests,
# backups /var/lib/librepulse/ · logs /var/log/librepulse/ · command /usr/local/bin/librepulse ·
# tasks /etc/cron.d/librepulse · page https://<LibreNMS>/librepulse/ (LibreNMS session required).
# Nothing of LibreNMS is changed, except: one include line in its nginx server block (nginx only) or, as a plugin,
# the LibreNMS way of adding one (lnms plugin:add) and a link html/plugins/librepulse; and, in its database, a
# read-only account "librepulse" allowed to change the one map it draws (custom_map* tables).
# =====================================================================================================
set -euo pipefail
umask 022
HERE=$(cd "$(dirname "$0")" && pwd)
PREFIX=/opt/librepulse
CONF_DIR=/etc/librepulse
CONF=$CONF_DIR/librepulse.conf
ACCOUNT=$CONF_DIR/db-account.env
VAR=/var/lib/librepulse
LOG_DIR=/var/log/librepulse
BIN=/usr/local/bin/librepulse
CRON=/etc/cron.d/librepulse
LOGROTATE=/etc/logrotate.d/librepulse
RUN_USER=librenms
DB_USER=librepulse
PARTS="librepulse ui server librenms-plugin contract config tools docs README.md LICENCE CHANGELOG.md install.sh uninstall.sh"
PLUGIN=micasama/librepulse-plugin               # the LibreNMS plugin (librenms-plugin/composer.json)

L=/opt/librenms; WEB=""; MAP_LANG=""; IMPORT=""; DB_ACCOUNT=1; YES=0; CHECK=0
while [ $# -gt 0 ]; do
  case "$1" in
    --librenms) L=${2:?}; shift ;;
    --web) WEB=${2:?}; shift ;;
    --plugin) WEB=plugin ;;
    --lang) MAP_LANG=${2:?}; shift ;;
    --import) IMPORT=$(readlink -f "${2:?}"); shift ;;
    --no-db-account) DB_ACCOUNT=0 ;;
    --yes|-y) YES=1 ;;
    --check) CHECK=1 ;;
    -h|--help) sed -n '2,27p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "unknown option: $1 (./install.sh --help)"; exit 2 ;;
  esac
  shift
done
[ -t 0 ] || YES=1
L=${L%/}

title() { printf '\n\033[1m%s\033[0m\n' "$*"; }
ok() { echo "   [ok]  $*"; }
note() { echo "         $*"; }
warn() { echo "   [!]   $*"; }
fail() { echo; echo "   [x]   $*"; echo; echo "Installation stopped: nothing was changed after the previous step."; exit 1; }
render() {   # template -> file: @KEY@ replaced by the values below
  sed -e "s#@PREFIX@#$PREFIX#g" -e "s#@CONF_DIR@#$CONF_DIR#g" -e "s#@LOG_DIR@#$LOG_DIR#g" -e "s#@BIN@#$BIN#g" \
      -e "s#@USER@#$RUN_USER#g" -e "s#@LANG@#$MAP_LANG#g" -e "s#@PHP_FPM@#${PHP_FPM:-}#g" \
      -e "s#@PHP_HANDLER@#${PHP_HANDLER:-}#g" -e "s#@PYTHON@#$PYTHON#g" "$1"
}
has_systemd() { [ -d /run/systemd/system ] && command -v systemctl >/dev/null; }
reload_service() {
  if has_systemd; then systemctl reload "$1"; else service "$1" reload >/dev/null; fi
}
# path of an address ("https://host/librenms" -> "/librenms/"), "/" when there is none or it is unusual
librenms_path() {
  local p
  p=$(printf '%s' "$1" | sed -E -e 's#^[A-Za-z][A-Za-z0-9+.-]*://[^/]*##' -e 's#[?\#].*##' -e 's#/*$#/#' -e 's#^([^/])#/\1#')
  grep -Eq '^/([A-Za-z0-9._~-]+/)*$' <<<"$p" && printf '%s' "$p" || printf '/'
}
env_value() { sed -n "s/^[[:space:]]*$1=//p" "$L/.env" | tail -1 | sed -e 's/^"\(.*\)"$/\1/' -e "s/^'\(.*\)'$/\1/"; }
as_user() { if command -v runuser >/dev/null; then runuser -u "$RUN_USER" -- "$@"; else sudo -u "$RUN_USER" "$@"; fi; }
# Composer of LibreNMS as its daily update runs it (cron: LibreNMS user, its home, nothing else), so that the place
# of the plugin recorded in the global settings of Composer is found again by every update.
librenms_composer() {
  (cd "$L" && as_user env -i HOME="$(getent passwd "$RUN_USER" | cut -d: -f6)" PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin \
    ${HTTPS_PROXY:+HTTPS_PROXY=$HTTPS_PROXY} ${HTTP_PROXY:+HTTP_PROXY=$HTTP_PROXY} "$@")
}
plugin_installed() { [ -d "$L/vendor/$PLUGIN" ] && grep -qs "\"$PLUGIN\"" "$L/composer.plugins.json"; }

[ "$(id -u)" -eq 0 ] || { echo "Run as root: sudo $0"; exit 1; }
if [ ! -d "$HERE/librepulse" ] || [ ! -f "$HERE/server/api.php" ]; then echo "Run install.sh from the folder of the software."; exit 1; fi
VERSION=$(sed -n "s/^VERSION = '\([^']*\)'.*/\1/p" "$HERE/librepulse/__init__.py")

# ---------------------------------------------------------------------------------------------------
title "1. LibreNMS and the web server"
if [ ! -f "$L/.env" ] || [ ! -x "$L/lnms" ] || [ ! -f "$L/bootstrap/app.php" ]; then fail "LibreNMS not found in $L (other folder: --librenms DIR)"; fi
ok "LibreNMS: $L"
id "$RUN_USER" >/dev/null 2>&1 || fail "system account \"$RUN_USER\" not found"

nginx_site() {   # nginx file holding the server block of LibreNMS
  grep -lsE "^[[:space:]]*root[[:space:]]+$L/html/?[[:space:]]*;" /etc/nginx/sites-enabled/* /etc/nginx/conf.d/*.conf /etc/nginx/nginx.conf 2>/dev/null | head -1
}
apache_site() {
  grep -lsE "DocumentRoot[[:space:]]+\"?$L/html/?\"?" /etc/apache2/sites-enabled/* /etc/httpd/conf.d/*.conf /etc/httpd/conf/httpd.conf 2>/dev/null | head -1
}
NGINX_SITE=$(nginx_site || true); APACHE_SITE=$(apache_site || true)
if [ -z "$WEB" ]; then
  if plugin_installed; then WEB=plugin                # installed as a plugin before: stays so
  elif [ -n "$NGINX_SITE" ] && [ -n "$APACHE_SITE" ]; then
    if has_systemd && systemctl is-active -q nginx; then WEB=nginx
    elif has_systemd && { systemctl is-active -q apache2 || systemctl is-active -q httpd; }; then WEB=apache
    else fail "LibreNMS is set up in nginx and in Apache: choose with --web nginx or --web apache"; fi
  elif [ -n "$NGINX_SITE" ]; then WEB=nginx
  elif [ -n "$APACHE_SITE" ]; then WEB=apache
  else fail "no nginx or Apache configuration serving $L/html found (--web none to install without the page)"; fi
fi
case "$WEB" in
  nginx)
    [ -n "$NGINX_SITE" ] || fail "no nginx server block with \"root $L/html;\" found"
    NGINX_SITE=$(readlink -f "$NGINX_SITE")
    PHP_FPM=$(sed -n 's/^[[:space:]]*fastcgi_pass[[:space:]]\+\([^;]*\);.*/\1/p' "$NGINX_SITE" | head -1)
    [ -n "$PHP_FPM" ] || fail "no fastcgi_pass (PHP-FPM) in $NGINX_SITE"
    ok "nginx: $NGINX_SITE (PHP-FPM: $PHP_FPM)" ;;
  apache)
    [ -n "$APACHE_SITE" ] || fail "no Apache site with \"DocumentRoot $L/html\" found"
    PHP_HANDLER=$(grep -hoE 'SetHandler[[:space:]]+"?proxy:[^"]*"?' "$APACHE_SITE" | head -1 || true)
    if [ -n "$PHP_HANDLER" ]; then ok "Apache: $APACHE_SITE (PHP-FPM: ${PHP_HANDLER#SetHandler })"
    else ok "Apache: $APACHE_SITE"; warn "PHP-FPM handler not found: PHP must then run as $RUN_USER (as LibreNMS needs)"; fi
    if [ -d /etc/apache2/conf-available ]; then APACHE_CONF=/etc/apache2/conf-available/librepulse.conf; else APACHE_CONF=/etc/httpd/conf.d/librepulse.conf; fi ;;
  plugin)
    if [ ! -f "$L/scripts/composer_wrapper.php" ] || [ ! -d "$L/html/plugins" ]; then
      fail "this LibreNMS has no plugin support (scripts/composer_wrapper.php, html/plugins)"
    fi
    [ -f "$L/app/Console/Commands/PluginAddCommand.php" ] || fail "this LibreNMS has no \"lnms plugin:add\": update LibreNMS first"
    ok "LibreNMS plugin: the page will be served by LibreNMS itself (menu Plugins > LibrePulse)" ;;
  none) warn "no web server set up (--web none): the page will not be served" ;;
  *) fail "--web: nginx, apache, plugin or none" ;;
esac

title "2. Prerequisites"
PYTHON=/usr/bin/python3                         # the system Python: the one apt completes with python3-pymysql
[ -x "$PYTHON" ] || PYTHON=$(command -v python3) || fail "python3 missing"
"$PYTHON" -c 'import sys; sys.exit(sys.version_info < (3, 9))' || fail "Python 3.9 or later needed ($("$PYTHON" -V 2>&1))"
if ! "$PYTHON" -c 'import pymysql' 2>/dev/null; then
  if [ $CHECK -eq 1 ]; then fail "python3-pymysql missing"; fi
  command -v apt-get >/dev/null || fail "PyMySQL missing: install the python3-pymysql package (or python3-PyMySQL)"
  if [ $YES -eq 0 ]; then read -rp "   python3-pymysql is missing: install it with apt now? [Y/n] " r; [ "${r:-y}" != "n" ] || fail "PyMySQL needed"; fi
  DEBIAN_FRONTEND=noninteractive apt-get install -y -qq python3-pymysql >/dev/null || fail "apt-get install python3-pymysql failed"
fi
command -v php >/dev/null || fail "php missing"
command -v openssl >/dev/null || warn "openssl missing: the certificate check will report an error"
ok "$PYTHON $("$PYTHON" -c 'import sys; print("%d.%d" % sys.version_info[:2])'), PyMySQL, php $(php -r 'echo PHP_MAJOR_VERSION.".".PHP_MINOR_VERSION;')"
if [ -z "$MAP_LANG" ]; then case "${LANG:-}" in fr*) MAP_LANG=fr ;; *) MAP_LANG=en ;; esac; fi
[ "$MAP_LANG" = fr ] || [ "$MAP_LANG" = en ] || fail "--lang: en or fr"

# ---------------------------------------------------------------------------------------------------
if [ $CHECK -eq 1 ]; then
  title "3. Installation check (nothing is changed)"
  bad=0
  check() { if eval "$2"; then ok "$1"; else warn "$1: NO"; bad=1; fi; }
  check "software in $PREFIX ($(sed -n "s/^VERSION = '\([^']*\)'.*/\1/p" "$PREFIX/librepulse/__init__.py" 2>/dev/null))" "[ -f '$PREFIX/server/api.php' ]"
  check "settings $CONF (root:$RUN_USER 640)" "[ \"\$(stat -c '%U:%G %a' '$CONF' 2>/dev/null)\" = 'root:$RUN_USER 640' ]"
  check "database account $ACCOUNT" "[ -f '$ACCOUNT' ]"
  check "scheduled tasks $CRON" "[ -f '$CRON' ]"
  check "command $BIN" "[ -x '$BIN' ]"
  check "folders of $VAR owned by $RUN_USER" "[ \"\$(stat -c %U '$VAR/data' 2>/dev/null)\" = '$RUN_USER' ]"
  for f in collect.log tasks.log desk-map.log; do
    check "log $LOG_DIR/$f writable by $RUN_USER" "as_user test -w '$LOG_DIR/$f'"
  done
  case "$WEB" in
    nginx) check "include line in $NGINX_SITE" "grep -q 'include $CONF_DIR/nginx.conf;' '$NGINX_SITE'" ;;
    apache) check "Apache configuration $APACHE_CONF" "[ -f '$APACHE_CONF' ]" ;;
    plugin) check "LibreNMS plugin $PLUGIN (lnms plugin:add)" plugin_installed
      check "link $L/html/plugins/librepulse" "[ \"\$(readlink '$L/html/plugins/librepulse')\" = '$PREFIX/ui' ]" ;;
  esac
  if as_user "$BIN" check-schema --config "$CONF" >/tmp/librepulse-check.$$ 2>&1; then ok "LibreNMS database: usable"; else warn "LibreNMS database:"; bad=1; fi
  sed 's/^/         /' /tmp/librepulse-check.$$ | tail -15; rm -f /tmp/librepulse-check.$$
  # The API without a session (same address for the page beside LibreNMS and the plugin): prints "<code> <address>".
  # A server sending all of http to https answers 301: the request is made again to the https address it gives, on
  # this machine (--resolve: the name of the server, as in its certificate, reached on 127.0.0.1); -k: the
  # certificate is not verified (often self-signed), enough for this local check. Never through a proxy that the
  # environment may name (--noproxy).
  api_answer() {
    local url=http://127.0.0.1/librepulse/api out code to host port
    out=$(curl -s --noproxy '*' -o /dev/null -w '%{http_code} %{redirect_url}' -X POST "$url" 2>/dev/null || true)
    code=${out%% *}; to=${out#* }
    case "$code:$to" in
      30[1278]:https://*)
        host=${to#https://}; host=${host%%/*}; port=443
        case "$host" in \[*\]:*|[!\[]*:*) port=${host##*:}; host=${host%:*} ;; esac
        url="$url -> $to"
        code=$(curl -sk --noproxy '*' -o /dev/null -w '%{http_code}' --resolve "$host:$port:127.0.0.1" -X POST "$to" 2>/dev/null || true) ;;
    esac
    echo "${code:-000} $url"
  }
  answer=$(api_answer)
  check "page answers without a session: 401 expected (${answer#* }: ${answer%% *})" "[ '${answer%% *}' = 401 ]"
  if [ $bad -eq 0 ]; then echo; echo "Installation in order."
  else echo; echo "Something is missing: sudo ./install.sh puts it back."; fi
  exit $bad
fi

# ---------------------------------------------------------------------------------------------------
title "3. Software ($PREFIX, version $VERSION)"
mkdir -p "$LOG_DIR"
exec > >(tee -a "$LOG_DIR/install.log") 2>&1
echo "   $(date '+%Y-%m-%d %H:%M') install.sh $VERSION on $(hostname)"
rm -rf "$PREFIX.new"
mkdir -p "$PREFIX.new"
for p in $PARTS; do [ -e "$HERE/$p" ] && cp -R "$HERE/$p" "$PREFIX.new/"; done
cp -R "$PREFIX.new/docs/captures" "$PREFIX.new/ui/docs/"   # screenshots of the « Code source » and « Guide » pages
cp "$PREFIX.new/server/core.php" "$PREFIX.new/librenms-plugin/src/core.php"   # the plugin is copied into LibreNMS
find "$PREFIX.new" \( -name __pycache__ -o -name '*.pyc' -o -name '*.local' \) -prune -exec rm -rf {} +
chown -R root:root "$PREFIX.new"
chmod -R u=rwX,go=rX "$PREFIX.new"
# address of LibreNMS for the links and « Back to LibreNMS »: the path of its APP_URL (LibreNMS in a sub-folder),
# else the root of the server; another address can be set in « Paramètres > Apparence »
LIBRENMS_PATH=$(librenms_path "$(env_value APP_URL)")
sed -i -e 's/data-api-url="[^"]*"/data-api-url="api"/' -e "s#data-librenms-url=\"[^\"]*\"#data-librenms-url=\"$LIBRENMS_PATH\"#" "$PREFIX.new/ui/index.html"
[ -d "$PREFIX" ] && mv "$PREFIX" "$PREFIX.old"
mv "$PREFIX.new" "$PREFIX"
rm -rf "$PREFIX.old"
render "$PREFIX/server/librepulse.in" > "$BIN"; chmod 755 "$BIN"
ok "files copied, command $BIN"

title "4. Settings ($CONF) and folders"
install -d -m 750 -o root -g "$RUN_USER" "$CONF_DIR"
if [ -f "$CONF" ]; then
  ok "settings kept"
else
  sed -e "s#^LIBRENMS_DIR = .*#LIBRENMS_DIR = $L#" "$PREFIX/config/librepulse.conf.example" > "$CONF.tmp"
  chown "root:$RUN_USER" "$CONF.tmp"; chmod 640 "$CONF.tmp"; mv "$CONF.tmp" "$CONF"
  ok "settings created from the example (edit $CONF at any time)"
fi
install -d -m 755 -o root -g root "$VAR"
for d in data state requests backups; do install -d -m 750 -o "$RUN_USER" -g "$RUN_USER" "$VAR/$d"; done
install -d -m 755 -o root -g root "$VAR/root"
install -d -m 750 -o "$RUN_USER" -g "$RUN_USER" "$LOG_DIR"
# logs the scheduled tasks of $RUN_USER append to: created (or given back, 3.0.1 made them as root) in its name
for f in collect.log tasks.log desk-map.log; do
  touch "$LOG_DIR/$f"; chown "$RUN_USER:$RUN_USER" "$LOG_DIR/$f"; chmod 640 "$LOG_DIR/$f"
done
ok "folders $VAR/{data,state,requests,backups,root}, logs $LOG_DIR"

title "5. Database account"
DB_HOST=$(env_value DB_HOST); DB_NAME=$(env_value DB_DATABASE); DB_NAME=${DB_NAME:-librenms}
if [ $DB_ACCOUNT -eq 0 ]; then
  note "skipped (--no-db-account): the tools use the account of LibreNMS"
elif [ -f "$ACCOUNT" ]; then
  ok "account kept ($ACCOUNT)"
elif [ -n "$DB_HOST" ] && [ "$DB_HOST" != localhost ] && [ "$DB_HOST" != 127.0.0.1 ]; then
  warn "database on another server ($DB_HOST): create the account there (docs/install.md), then write $ACCOUNT"
  note "until then the tools use the account of LibreNMS"
elif ! command -v mysql >/dev/null || ! mysql -u root -e 'SELECT 1' >/dev/null 2>&1; then
  warn "no administrator access to the database (mysql -u root): the tools use the account of LibreNMS"
  note "to create the account later: docs/install.md, then sudo ./install.sh"
else
  PASS=$("$PYTHON" -c 'import secrets; print(secrets.token_urlsafe(24))')
  MAPS=$(mysql -u root -N -e "SELECT table_name FROM information_schema.tables WHERE table_schema='$DB_NAME' AND table_name IN ('custom_maps','custom_map_nodes','custom_map_edges')" | tr '\n' ' ')
  {
    echo "CREATE USER IF NOT EXISTS '$DB_USER'@'localhost' IDENTIFIED BY '$PASS';"
    echo "ALTER USER '$DB_USER'@'localhost' IDENTIFIED BY '$PASS';"
    echo "GRANT SELECT ON \`$DB_NAME\`.* TO '$DB_USER'@'localhost';"
    for t in $MAPS; do echo "GRANT SELECT, INSERT, UPDATE, DELETE ON \`$DB_NAME\`.\`$t\` TO '$DB_USER'@'localhost';"; done
  } | mysql -u root || fail "creation of the database account failed"
  umask 027
  printf '# database account of the LibrePulse (install.sh); never put it in a backup or a message\nDB_USERNAME=%s\nDB_PASSWORD=%s\n' "$DB_USER" "$PASS" > "$ACCOUNT.tmp"
  umask 022
  chown "root:$RUN_USER" "$ACCOUNT.tmp"; chmod 640 "$ACCOUNT.tmp"; mv "$ACCOUNT.tmp" "$ACCOUNT"
  unset PASS
  ok "account \"$DB_USER\": read-only, and changes on the map it draws only ($(echo "$MAPS" | wc -w) tables custom_map*)"
fi

title "6. Web server"
# one way of serving the page at a time: the other one is taken away first
remove_plugin() {
  [ -d "$L/vendor/$PLUGIN" ] || grep -qs "\"$PLUGIN\"" "$L/composer.plugins.json" || [ -L "$L/html/plugins/librepulse" ] || return 0
  if librenms_composer php lnms plugin:remove "$PLUGIN" >> "$LOG_DIR/plugin.log" 2>&1; then ok "LibreNMS plugin removed (the page is now served $1)"
  else warn "lnms plugin:remove $PLUGIN failed: see $LOG_DIR/plugin.log"; fi
  librenms_composer php scripts/composer_wrapper.php config --global --unset repositories.librepulse >/dev/null 2>&1 || true
  # no plugin left: composer.json and composer.lock of LibreNMS put back as its git has them (as its update does)
  if [ -d "$L/.git" ] && ! grep -qs / "$L/composer.plugins.json"; then
    as_user git -C "$L" checkout --quiet -- composer.json composer.lock 2>/dev/null || true
  fi
  rm -f "$L/html/plugins/librepulse"
}
remove_beside() {
  local f
  for f in $(grep -lsF "include $CONF_DIR/nginx.conf;" /etc/nginx/sites-available/* /etc/nginx/sites-enabled/* /etc/nginx/conf.d/*.conf /etc/nginx/nginx.conf 2>/dev/null | xargs -r readlink -f | sort -u); do
    sed -i "\#include $CONF_DIR/nginx.conf;#d" "$f"
    rm -f "$CONF_DIR/nginx.conf" "$CONF_DIR/nginx-api.conf"
    if nginx -t >/dev/null 2>&1; then reload_service nginx; else warn "nginx -t failed: check the LibreNMS site"; fi
    ok "nginx: include line removed from $f (the page is now served by the plugin)"
  done
  for f in /etc/apache2/conf-available/librepulse.conf /etc/httpd/conf.d/librepulse.conf; do
    [ -f "$f" ] || continue
    if command -v a2disconf >/dev/null; then a2disconf -q librepulse >/dev/null || true; fi
    rm -f "$f"
    if [ -d /etc/apache2 ]; then reload_service apache2; else reload_service httpd; fi
    ok "Apache: $f removed (the page is now served by the plugin)"
  done
}
case "$WEB" in
  nginx|apache) remove_plugin "by $WEB" ;;
  none) remove_plugin "nowhere"; remove_beside ;;
  plugin) remove_beside ;;
esac
case "$WEB" in
  nginx)
    render "$PREFIX/server/nginx.conf.in" > "$CONF_DIR/nginx.conf"
    render "$PREFIX/server/nginx-api.conf.in" > "$CONF_DIR/nginx-api.conf"
    chmod 644 "$CONF_DIR/nginx.conf" "$CONF_DIR/nginx-api.conf"; chmod 755 "$CONF_DIR"
    if ! grep -q "include $CONF_DIR/nginx.conf;" "$NGINX_SITE"; then
      cp -p "$NGINX_SITE" "$CONF_DIR/nginx-site.before-install"
      # the include goes right after the "root <LibreNMS>/html;" line of the server block
      "$PYTHON" -I - "$NGINX_SITE" "$L" "$CONF_DIR" <<'PY'
import re, sys
path, librenms, conf_dir = sys.argv[1:4]
text = open(path, encoding='utf-8').read()
root = re.compile(r'^([ \t]*)root[ \t]+' + re.escape(librenms) + r'/html/?[ \t]*;.*$', re.M)
m = root.search(text)
line = f'\n{m.group(1)}include {conf_dir}/nginx.conf;  # LibrePulse (uninstall.sh removes it)'
open(path, 'w', encoding='utf-8').write(text[:m.end()] + line + text[m.end():])
PY
    fi
    if ! nginx -t >/dev/null 2>&1; then
      nginx -t 2>&1 | sed 's/^/         /' | tail -5
      [ -f "$CONF_DIR/nginx-site.before-install" ] && cp -p "$CONF_DIR/nginx-site.before-install" "$NGINX_SITE"
      fail "nginx refuses the configuration: site file put back as it was"
    fi
    reload_service nginx
    ok "nginx: /librepulse/ served (include line in $NGINX_SITE)" ;;
  apache)
    render "$PREFIX/server/apache.conf.in" > "$APACHE_CONF"; chmod 644 "$APACHE_CONF"
    if command -v a2enconf >/dev/null; then
      a2enmod -q alias headers >/dev/null
      [ -n "${PHP_HANDLER:-}" ] && a2enmod -q proxy_fcgi >/dev/null
      a2enconf -q librepulse >/dev/null
    fi
    APACHECTL=$(command -v apache2ctl || command -v apachectl)
    if ! "$APACHECTL" configtest >/dev/null 2>&1; then
      "$APACHECTL" configtest 2>&1 | sed 's/^/         /' | tail -5
      command -v a2disconf >/dev/null && a2disconf -q librepulse >/dev/null
      rm -f "$APACHE_CONF"
      fail "Apache refuses the configuration: removed again"
    fi
    if [ -d /etc/apache2 ]; then reload_service apache2; else reload_service httpd; fi
    ok "Apache: /librepulse/ served ($APACHE_CONF)" ;;
  plugin)
    # the interface files, served as they are by the web server of LibreNMS (its html/plugins/ is left out of git)
    ln -sfn "$PREFIX/ui" "$L/html/plugins/librepulse"; chown -h "$RUN_USER:$RUN_USER" "$L/html/plugins/librepulse"
    # where Composer finds the plugin: a copy of $PREFIX/librenms-plugin, so LibreNMS never depends on $PREFIX
    librenms_composer php scripts/composer_wrapper.php config --global repositories.librepulse \
      "{\"type\": \"path\", \"url\": \"$PREFIX/librenms-plugin\", \"options\": {\"symlink\": false}}" >> "$LOG_DIR/plugin.log" 2>&1 \
      || fail "Composer of LibreNMS refused the place of the plugin: see $LOG_DIR/plugin.log"
    if plugin_installed; then
      librenms_composer php scripts/composer_wrapper.php reinstall --no-interaction --no-scripts "$PLUGIN" >> "$LOG_DIR/plugin.log" 2>&1 \
        || { tail -5 "$LOG_DIR/plugin.log" | sed 's/^/         /'; fail "update of the LibreNMS plugin failed: see $LOG_DIR/plugin.log"; }
      ok "LibreNMS plugin $PLUGIN updated"
    else
      librenms_composer php lnms plugin:add "$PLUGIN" '*@dev' >> "$LOG_DIR/plugin.log" 2>&1 \
        || { tail -5 "$LOG_DIR/plugin.log" | sed 's/^/         /'; fail "lnms plugin:add $PLUGIN failed: see $LOG_DIR/plugin.log"; }
      ok "LibreNMS plugin $PLUGIN added (lnms plugin:add; kept by the updates of LibreNMS)"
    fi
    librenms_composer php artisan route:clear >/dev/null 2>&1 || true
    ok "page /librepulse/ served by LibreNMS, entry Plugins > LibrePulse (Plugin Admin can turn it off)" ;;
esac

title "7. Scheduled tasks"
render "$PREFIX/server/cron.in" > "$CRON.tmp"; chmod 644 "$CRON.tmp"; mv "$CRON.tmp" "$CRON"
render "$PREFIX/server/logrotate.in" > "$LOGROTATE"; chmod 644 "$LOGROTATE"
ok "$CRON: collection every 5 minutes, requests every minute, restarts (root), desk switches map on Mondays ($MAP_LANG)"

if [ -n "$IMPORT" ]; then
  title "8. Settings exported from version 2.10"
  [ -f "$IMPORT" ] || fail "$IMPORT not found"
  "$BIN" import-settings "$IMPORT" --config "$CONF" | sed 's/^/         /' || fail "import failed"
  ok "imported: you may now delete $IMPORT"
fi

title "First run"
if as_user "$BIN" check-schema --config "$CONF" > "$LOG_DIR/check-schema.txt" 2>&1; then
  ok "LibreNMS database usable (details: $LOG_DIR/check-schema.txt)"
else
  tail -15 "$LOG_DIR/check-schema.txt" | sed 's/^/         /'
  fail "the LibreNMS database cannot be used (details above)"
fi
if as_user "$BIN" collect --config "$CONF" >> "$LOG_DIR/collect.log" 2>&1; then ok "first collection done"
else warn "first collection: see $LOG_DIR/collect.log"; fi
if as_user "$BIN" tasks --config "$CONF" >> "$LOG_DIR/tasks.log" 2>&1; then ok "state of the server written"
else warn "tasks: see $LOG_DIR/tasks.log"; fi
echo
echo "Installed. Page: <address of LibreNMS>/librepulse/ (signed-in LibreNMS users; administrators can change things)."
echo "Check at any time: sudo $PREFIX/install.sh --check"
