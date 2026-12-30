#!/bin/bash
# =====================================================================================================
# install.sh - LibrePulse beside LibreNMS - new installation in one command
# micasama - GPL-3.0-or-later
#
# As root, from the folder of the software (extracted archive or cloned repository):
#   sudo ./install.sh                       installs (or installs again over itself, keeping settings and data)
#   sudo ./install.sh --precheck            tells whether this server is ready, changes nothing
#   sudo ./install.sh --check               checks an installation, changes nothing
#   sudo ./install.sh --import FILE         and loads the settings exported from version 2.10 (tools/export-2.10.py)
# Options:
#   --librenms DIR       LibreNMS folder (default: /opt/librenms)
#   --web nginx|apache   web server serving LibreNMS (default: detected): the page beside LibreNMS
#   --web plugin         (or --plugin) the page as a LibreNMS plugin instead: served by LibreNMS itself, entry
#                        "LibrePulse" in its Plugins menu, no web server setting (docs/install.md)
#   --desk-map           draws the "desk switches" map in LibreNMS every Monday (off by default: without it,
#                        LibrePulse can only read the LibreNMS database); --no-desk-map turns it off again
#   --lang en|fr         language of that map (default: from $LANG)
#   --no-db-account      no database account of its own: the tools use the account of LibreNMS (.env)
#   --yes                no question (installs python3-pymysql with apt when it is missing)
#
# Everything is checked before the first change. If a later step fails, or if the installation is interrupted, all
# that it changed is put back: files, database account, web server, plugin, tasks.
#
# Where things go: software /opt/librepulse (root, read-only) · settings /etc/librepulse/ · data, state, requests,
# backups /var/lib/librepulse/ · logs /var/log/librepulse/ · command /usr/local/bin/librepulse ·
# tasks /etc/cron.d/librepulse · page https://<LibreNMS>/librepulse/ (LibreNMS session required).
# Nothing of LibreNMS is changed, except: one include line in its nginx server block (nginx only) or, as a plugin,
# the LibreNMS way of adding one (lnms plugin:add) and a link html/plugins/librepulse; and, in its database, a
# read-only account "librepulse" (with --desk-map, allowed to change the one map it draws: custom_map* tables).
# =====================================================================================================
set -Eeuo pipefail
umask 022
HERE=$(cd "$(dirname "$0")" && pwd)
PREFIX=/opt/librepulse
CONF_DIR=/etc/librepulse
CONF=$CONF_DIR/librepulse.conf
ACCOUNT=$CONF_DIR/db-account.env
VAR=/var/lib/librepulse
LOG_DIR=/var/log/librepulse
FAILED_LOG=/var/log/librepulse-install-failed.log
BIN=/usr/local/bin/librepulse
CRON=/etc/cron.d/librepulse
LOGROTATE=/etc/logrotate.d/librepulse
OPTIONS=install-options
RUN_USER=librenms
DB_USER=librepulse
PARTS="librepulse ui server librenms-plugin contract config tools docs README.md LICENCE CHANGELOG.md install.sh uninstall.sh"
PLUGIN=micasama/librepulse-plugin               # the LibreNMS plugin (librenms-plugin/composer.json)
# oldest versions tried with success (docs/install.md, "Minimum versions")
MIN_LIBRENMS=24.2.0
MIN_LIBRENMS_PLUGIN=24.10.1
MIN_PHP=8.1
MIN_PHP_PLUGIN=8.2
MIN_PYTHON=3.9
MIN_FREE_MB=200

L=/opt/librenms; WEB=""; MAP_LANG=""; IMPORT=""; DB_ACCOUNT=1; YES=0; CHECK=0; PRECHECK=0; DESK_MAP=""
while [ $# -gt 0 ]; do
  case "$1" in
    --librenms) L=${2:?}; shift ;;
    --web) WEB=${2:?}; shift ;;
    --plugin) WEB=plugin ;;
    --lang) MAP_LANG=${2:?}; shift ;;
    --import) IMPORT=$(readlink -f "${2:?}"); shift ;;
    --no-db-account) DB_ACCOUNT=0 ;;
    --desk-map) DESK_MAP=yes ;;
    --no-desk-map) DESK_MAP=no ;;
    --yes|-y) YES=1 ;;
    --check) CHECK=1 ;;
    --precheck) PRECHECK=1 ;;
    -h|--help) sed -n '2,32p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "unknown option: $1 (./install.sh --help)"; exit 2 ;;
  esac
  shift
done
L=${L%/}

title() { printf '\n\033[1m%s\033[0m\n' "$*"; }
ok() { echo "   [ok]  $*"; }
note() { echo "         $*"; }
warn() { echo "   [!]   $*"; }

[ "$(id -u)" -eq 0 ] || { echo "Run as root: sudo $0"; exit 1; }
if [ ! -d "$HERE/librepulse" ] || [ ! -f "$HERE/server/api.php" ]; then echo "Run install.sh from the folder of the software."; exit 1; fi
VERSION=$(sed -n "s/^VERSION = '\([^']*\)'.*/\1/p" "$HERE/librepulse/__init__.py")

# ---------------------------------------------------------------- stopping, and putting everything back
WORK=$(mktemp -d)                               # copies of what is changed, log of this run; removed at the end
CHANGING=0                                      # 1 between the first change and the end of the installation
UNDO=()                                         # commands that put things back, last change first
KEPT=0
PROBLEMS=0
STOPPED=""; UNEXPECTED=""
undo() { UNDO=("$1" "${UNDO[@]}"); }
keep() {   # a file about to be written: put back as it was, or removed if it was not there
  if [ -e "$1" ]; then   # --remove-destination: never through a link put there meanwhile
    KEPT=$((KEPT + 1)); cp -p "$1" "$WORK/$KEPT"; undo "cp -p --remove-destination '$WORK/$KEPT' '$1'"
  else undo "rm -f '$1'"; fi
}
new_folder() { [ -d "$1" ] || undo "rm -rf '$1'"; }
fail() { STOPPED=1; echo; echo "   [x]   $*"; exit 1; }
need() { PROBLEMS=$((PROBLEMS + 1)); echo "   [x]   $1"; shift; for x in "$@"; do note "$x"; done; }
stop_if_problems() {
  [ $PROBLEMS -eq 0 ] && return 0
  STOPPED=1; echo; echo "This server is not ready: $PROBLEMS point(s) marked [x] above. Nothing was changed."; exit 1
}
finish() {
  local code=$? u left=0
  trap - EXIT ERR INT TERM HUP
  set +e
  # interrupted inside a command whose output is hidden: this function would be hidden too
  if [ $CHANGING -eq 1 ]; then exec >&5 2>&5; fi
  if [ $code -ne 0 ] && [ -z "$STOPPED" ] && [ $CHECK -eq 0 ]; then
    echo; echo "   [x]   stopped before the end${UNEXPECTED:+ ($UNEXPECTED)}"
  fi
  if [ $code -ne 0 ] && [ $CHANGING -eq 1 ]; then
    echo; echo "Putting everything back as it was..."
    for u in "${UNDO[@]}"; do eval "$u" >/dev/null 2>&1 || { left=1; warn "not done: $u"; }; done
    if [ $left -eq 0 ]; then echo "This server is as it was before the installation (log: $FAILED_LOG)."
    else echo "The lines above are to be done by hand (log: $FAILED_LOG)."; fi
  elif [ $code -ne 0 ] && [ $PROBLEMS -eq 0 ] && [ $CHECK -eq 0 ]; then echo; echo "Nothing was changed."; fi
  if [ $code -ne 0 ] && [ $CHANGING -eq 1 ]; then
    exec >&3 2>&4 5>&-
    # the end of the log; never waited for longer: bash may still hold the pipe for the interrupted command
    for _ in $(seq 20); do kill -0 "$LOGGER" 2>/dev/null || break; sleep .05; done
    cp "$WORK/install.log" "$FAILED_LOG"; chmod 640 "$FAILED_LOG"
  fi
  rm -rf "$WORK"
  exit $code
}
trap finish EXIT
trap 'UNEXPECTED="line $LINENO: $BASH_COMMAND"' ERR
trap 'UNEXPECTED="interrupted"; exit 130' INT TERM HUP

# ---------------------------------------------------------------- tools
render() {   # template -> file: @KEY@ replaced by the values below
  sed -e "s#@PREFIX@#$PREFIX#g" -e "s#@CONF_DIR@#$CONF_DIR#g" -e "s#@LOG_DIR@#$LOG_DIR#g" -e "s#@BIN@#$BIN#g" \
      -e "s#@USER@#$RUN_USER#g" -e "s#@LANG@#$MAP_LANG#g" -e "s#@PHP_FPM@#${PHP_FPM:-}#g" \
      -e "s#@PHP_HANDLER@#${PHP_HANDLER:-}#g" -e "s#@PYTHON@#$PYTHON#g" "$1"
}
older() { [ "$1" != "$2" ] && [ "$(printf '%s\n%s\n' "$1" "$2" | sort -V | head -1)" = "$1" ]; }   # $1 older than $2
free_mb() { df -Pm "$1" | awk 'NR == 2 { print $4 }'; }
setting() { sed -n "s/^[[:space:]]*$1[[:space:]]*=[[:space:]]*//p" "$CONF" 2>/dev/null | tail -1 | tr -d '[:space:]'; }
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
# the logs are in a folder of $RUN_USER: root never writes there itself (a link put in place of a log would lead it to
# any file of the server). A log that cannot be written never stops the installation.
log_to() { as_user tee -a "$LOG_DIR/$1" >/dev/null || true; }
last_lines() { as_user tail "-$2" "$LOG_DIR/$1" | sed 's/^/         /' || true; }
plugin_installed() { [ -d "$L/vendor/$PLUGIN" ] && grep -qs "\"$PLUGIN\"" "$L/composer.plugins.json"; }

# ---------------------------------------------------------------------------------------------------
title "1. LibreNMS and the web server"
if [ ! -f "$L/.env" ] || [ ! -x "$L/lnms" ] || [ ! -f "$L/bootstrap/app.php" ]; then fail "LibreNMS not found in $L (other folder: --librenms DIR)"; fi
LIBRENMS_VERSION=$(sed -n "s/.*const VERSION = '\([0-9.]*\)'.*/\1/p" "$L/LibreNMS/Util/Version.php" 2>/dev/null | head -1)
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
  else fail "no nginx or Apache configuration serving $L/html found (try --plugin: the page served by LibreNMS itself)"; fi
fi
needed=$MIN_LIBRENMS; [ "$WEB" != plugin ] || needed=$MIN_LIBRENMS_PLUGIN
if [ -z "$LIBRENMS_VERSION" ]; then warn "LibreNMS: $L (version not found; $needed or later is needed)"
elif older "$LIBRENMS_VERSION" "$needed"; then need "LibreNMS $LIBRENMS_VERSION: version $needed or later is needed" "update LibreNMS first ($L/daily.sh)"
else ok "LibreNMS $LIBRENMS_VERSION: $L"; fi
case "$WEB" in
  nginx)
    [ -n "$NGINX_SITE" ] || fail "no nginx server block with \"root $L/html;\" found"
    NGINX_SITE=$(readlink -f "$NGINX_SITE")
    PHP_FPM=$(sed -n 's/^[^#]*\bfastcgi_pass[[:space:]]\+\([^;]*\);.*/\1/p' "$NGINX_SITE" | head -1)
    if [ -z "$PHP_FPM" ]; then need "no fastcgi_pass (PHP-FPM) in $NGINX_SITE"
    elif ! nginx -t >/dev/null 2>&1; then need "nginx already refuses its configuration, before any change" "see: nginx -t"
    else ok "nginx: $NGINX_SITE (PHP-FPM: $PHP_FPM)"; fi ;;
  apache)
    [ -n "$APACHE_SITE" ] || fail "no Apache site with \"DocumentRoot $L/html\" found"
    APACHECTL=$(command -v apache2ctl || command -v apachectl) || fail "apache2ctl (or apachectl) not found"
    PHP_HANDLER=$(grep -hoE 'SetHandler[[:space:]]+"?proxy:[^"]*"?' "$APACHE_SITE" | head -1 || true)
    if ! "$APACHECTL" configtest >/dev/null 2>&1; then need "Apache already refuses its configuration, before any change" "see: $APACHECTL configtest"
    elif [ -n "$PHP_HANDLER" ]; then ok "Apache: $APACHE_SITE (PHP-FPM: ${PHP_HANDLER#SetHandler })"
    else ok "Apache: $APACHE_SITE"; warn "PHP-FPM handler not found: PHP must then run as $RUN_USER (as LibreNMS needs)"; fi
    if [ -d /etc/apache2/conf-available ]; then APACHE_CONF=/etc/apache2/conf-available/librepulse.conf; else APACHE_CONF=/etc/httpd/conf.d/librepulse.conf; fi ;;
  plugin)
    if [ ! -f "$L/scripts/composer_wrapper.php" ] || [ ! -d "$L/html/plugins" ]; then
      need "this LibreNMS has no plugin support (scripts/composer_wrapper.php, html/plugins)"
    elif [ ! -f "$L/app/Console/Commands/PluginAddCommand.php" ]; then need "this LibreNMS has no \"lnms plugin:add\"" "update LibreNMS first"
    else ok "LibreNMS plugin: the page will be served by LibreNMS itself (menu Plugins > LibrePulse)"; fi
    for f in "$L" "$L/vendor" "$L/composer.json" "$L/composer.lock" "$L/html/plugins" "$(getent passwd "$RUN_USER" | cut -d: -f6)"; do
      [ ! -e "$f" ] || as_user test -w "$f" || need "$f: $RUN_USER cannot write there, Composer needs it" "see: $L/validate.php"
    done
    if ! plugin_installed && command -v curl >/dev/null \
      && ! curl -fsS -m 10 -o /dev/null https://repo.packagist.org/packages.json 2>/dev/null; then
      warn "repo.packagist.org cannot be reached: Composer of LibreNMS may need a proxy (HTTPS_PROXY=...)"
    fi ;;
  none) warn "no web server set up (--web none): the page will not be served" ;;
  *) fail "--web: nginx, apache, plugin or none" ;;
esac

title "2. Prerequisites"
if command -v php >/dev/null; then
  PHP_VERSION=$(php -r 'echo PHP_MAJOR_VERSION.".".PHP_MINOR_VERSION;')
  needed=$MIN_PHP; [ "$WEB" != plugin ] || needed=$MIN_PHP_PLUGIN
  if older "$PHP_VERSION" "$needed"; then need "PHP $PHP_VERSION: version $needed or later is needed"; else ok "PHP $PHP_VERSION"; fi
else need "php missing"; fi
PYTHON=/usr/bin/python3                         # the system Python: the one apt completes with python3-pymysql
[ -x "$PYTHON" ] || PYTHON=$(command -v python3 || true)
PYMYSQL=1
if [ -z "$PYTHON" ]; then need "python3 missing"
else
  PYTHON_VERSION=$("$PYTHON" -c 'import sys; print("%d.%d" % sys.version_info[:2])')
  if older "$PYTHON_VERSION" "$MIN_PYTHON"; then need "Python $PYTHON_VERSION: version $MIN_PYTHON or later is needed"; else ok "Python $PYTHON_VERSION ($PYTHON)"; fi
  if ! "$PYTHON" -c 'import pymysql' 2>/dev/null; then
    PYMYSQL=0
    if [ $CHECK -eq 1 ] || ! command -v apt-get >/dev/null; then need "PyMySQL missing" "install the package python3-pymysql (python3-PyMySQL on Red Hat systems)"
    elif [ $PRECHECK -eq 1 ]; then warn "python3-pymysql missing: the installation will offer to install it with apt"
    elif [ $YES -eq 0 ] && [ ! -t 0 ]; then need "python3-pymysql missing" "apt-get install python3-pymysql, or --yes to let the installation do it"; fi
  else ok "PyMySQL $("$PYTHON" -c 'import pymysql; print(pymysql.__version__)')"; fi
fi
if [ -z "$MAP_LANG" ]; then case "${LANG:-}" in fr*) MAP_LANG=fr ;; *) MAP_LANG=en ;; esac; fi
[ "$MAP_LANG" = fr ] || [ "$MAP_LANG" = en ] || fail "--lang: en or fr"
[ -z "$IMPORT" ] || [ -f "$IMPORT" ] || fail "$IMPORT not found"

if [ $CHECK -eq 1 ]; then
  title "3. Installation check (nothing is changed)"
  stop_if_problems
  bad=0
  check() { if eval "$2"; then ok "$1"; else warn "$1: NO"; bad=1; fi; }
  installed=$(sed -n "s/^VERSION = '\([^']*\)'.*/\1/p" "$PREFIX/librepulse/__init__.py" 2>/dev/null || true)
  check "software in $PREFIX ($installed)" "[ -f '$PREFIX/server/api.php' ]"
  written=$(as_user "$PYTHON" -c 'import json, sys; print(json.load(open(sys.argv[1]))["generator"]["version"])' "$VAR/data/meta.json" 2>/dev/null || true)
  check "data of the page written by this version (${written:-none}; just updated: wait 10 minutes)" "[ '$written' = '$installed' ]"
  check "settings $CONF (root:$RUN_USER 640)" "[ \"\$(stat -c '%U:%G %a' '$CONF' 2>/dev/null)\" = 'root:$RUN_USER 640' ]"
  check "database account $ACCOUNT" "[ -f '$ACCOUNT' ]"
  check "scheduled tasks $CRON" "[ -f '$CRON' ]"
  check "command $BIN" "[ -x '$BIN' ]"
  check "folders of $VAR owned by $RUN_USER" "[ \"\$(stat -c %U '$VAR/data' 2>/dev/null)\" = '$RUN_USER' ]"
  for f in collect.log tasks.log news.log loops.log desk-map.log; do
    check "log $LOG_DIR/$f writable by $RUN_USER" "as_user test -w '$LOG_DIR/$f'"
  done
  case "$WEB" in
    nginx) check "include line in $NGINX_SITE" "grep -q 'include $CONF_DIR/nginx.conf;' '$NGINX_SITE'" ;;
    apache) check "Apache configuration $APACHE_CONF" "[ -f '$APACHE_CONF' ]" ;;
    plugin) check "LibreNMS plugin $PLUGIN (lnms plugin:add)" plugin_installed
      check "link $L/html/plugins/librepulse" "[ \"\$(readlink '$L/html/plugins/librepulse')\" = '$PREFIX/ui' ]" ;;
  esac
  if as_user "$BIN" check-schema --config "$CONF" >"$WORK/check.txt" 2>&1; then ok "LibreNMS database: usable"; else warn "LibreNMS database:"; bad=1; fi
  sed 's/^/         /' "$WORK/check.txt" | tail -15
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


for d in /opt /etc /etc/cron.d /etc/logrotate.d /usr/local/bin /var/lib /var/log; do
  if [ ! -d "$d" ]; then need "folder $d missing"; elif [ ! -w "$d" ]; then need "$d cannot be written (read-only file system?)"; fi
done
for d in /opt /var/lib; do
  free=$(free_mb "$d")
  if [ "${free:-0}" -lt $MIN_FREE_MB ]; then need "$d: ${free:-0} MB free, $MIN_FREE_MB MB needed"; else ok "$d: $free MB free"; fi
done
command -v openssl >/dev/null || warn "openssl missing: the certificate check of the page will report an error"
command -v curl >/dev/null || warn "curl missing: install.sh --check will not be able to ask for the page"
if ! pgrep -x cron >/dev/null 2>&1 && ! pgrep -x crond >/dev/null 2>&1; then
  warn "cron does not seem to run: the data would not be read again every 5 minutes"
fi
DB_HOST=$(env_value DB_HOST); DB_NAME=$(env_value DB_DATABASE); DB_NAME=${DB_NAME:-librenms}
[[ "$DB_NAME" =~ ^[A-Za-z0-9_-]+$ ]] || fail "DB_DATABASE in $L/.env: unusual database name, not used in commands of the database administrator"
LOCAL_DB=0; case "$DB_HOST" in ''|localhost|127.0.0.1) LOCAL_DB=1 ;; esac
sql() { mysql -u root -N "$@"; }
SQL_ADMIN=0; if [ $LOCAL_DB -eq 1 ] && command -v mysql >/dev/null && sql -e 'SELECT 1' >/dev/null 2>&1; then SQL_ADMIN=1; fi
if [ $DB_ACCOUNT -eq 1 ] && [ ! -f "$ACCOUNT" ] && [ $SQL_ADMIN -eq 0 ]; then
  if [ $LOCAL_DB -eq 0 ]; then warn "database on another server ($DB_HOST): the account \"$DB_USER\" is created there by hand (docs/install.md)"
  else warn "no administrator access to the database (mysql -u root): no account of its own"; fi
  note "LibrePulse then uses the account of LibreNMS (.env), and still only reads"
fi
database_check() {   # can the tables of this LibreNMS be used? asked with its own account, before any change
  local code=0
  "$PYTHON" -IB -c "import sys; sys.path.insert(0, '$HERE'); from librepulse.__main__ import main; sys.exit(main())" \
    check-schema --librenms-dir "$L" > "$WORK/schema.txt" 2>&1 || code=$?
  case $code in
    0) ok "LibreNMS database: usable" ;;
    2) need "LibreNMS database: tables or columns that LibrePulse needs are missing" ;;
    *) need "LibreNMS database: cannot be read" ;;
  esac
  [ $code -eq 0 ] || tail -12 "$WORK/schema.txt" | sed 's/^/         /'
}
if [ $PYMYSQL -eq 1 ] && [ -n "$PYTHON" ]; then database_check; fi
stop_if_problems
if [ $PRECHECK -eq 1 ]; then
  echo
  if [ -f "$PREFIX/librepulse/__init__.py" ]; then
    echo "This server is ready: LibrePulse $(sed -n "s/^VERSION = '\([^']*\)'.*/\1/p" "$PREFIX/librepulse/__init__.py") would become $VERSION, settings and data kept."
  else echo "This server is ready for LibrePulse $VERSION. Nothing was changed. To install: sudo ./install.sh$([ "$WEB" != plugin ] || echo " --plugin")"; fi
  exit 0
fi
if [ $PYMYSQL -eq 0 ]; then
  if [ $YES -eq 0 ]; then read -rp "   python3-pymysql is missing: install it with apt now? [Y/n] " r; [ "${r:-y}" != "n" ] || fail "PyMySQL needed"; fi
  DEBIAN_FRONTEND=noninteractive apt-get install -y -qq python3-pymysql >/dev/null || fail "apt-get install python3-pymysql failed"
  ok "package python3-pymysql installed (it stays, whatever happens next)"
  database_check
  stop_if_problems
fi

# ---------------------------------------------------------------------------------------------------
exec 3>&1 4>&2 5> >(tee -a "$WORK/install.log")
LOGGER=$!
exec >&5 2>&5
CHANGING=1
title "3. Software ($PREFIX, version $VERSION)"
echo "   $(date '+%Y-%m-%d %H:%M') install.sh $VERSION on $(hostname), LibreNMS ${LIBRENMS_VERSION:-?}, page: $WEB"
WAS_PLUGIN=0; if plugin_installed; then WAS_PLUGIN=1; fi
if [ $WAS_PLUGIN -eq 1 ]; then   # done last when putting back: the former plugin, from the former software
  undo "librenms_composer php scripts/composer_wrapper.php reinstall --no-interaction --no-scripts '$PLUGIN'"
fi
new_folder "$LOG_DIR"
mkdir -p "$LOG_DIR"
if [ -d "$PREFIX" ]; then rm -rf "$PREFIX.old"; elif [ -d "$PREFIX.old" ]; then mv "$PREFIX.old" "$PREFIX"; fi
rm -rf "$PREFIX.new"
undo "rm -rf '$PREFIX.new'"
mkdir -p "$PREFIX.new"
for p in $PARTS; do [ -e "$HERE/$p" ] && cp -R "$HERE/$p" "$PREFIX.new/"; done
cp -R "$PREFIX.new/docs/captures" "$PREFIX.new/ui/docs/"   # screenshots of the « Code source » and « Guide » pages
cp "$PREFIX.new/server/core.php" "$PREFIX.new/librenms-plugin/src/core.php"   # the plugin is copied into LibreNMS
cp "$PREFIX.new/server/logs.php" "$PREFIX.new/librenms-plugin/src/logs.php"   # read by core.php
cp "$PREFIX.new/server/accounts.php" "$PREFIX.new/librenms-plugin/src/accounts.php"
find "$PREFIX.new" \( -name __pycache__ -o -name '*.pyc' -o -name '*.local' \) -prune -exec rm -rf {} +
chown -R root:root "$PREFIX.new"
chmod -R u=rwX,go=rX "$PREFIX.new"
# address of LibreNMS for the links and « Back to LibreNMS »: the path of its APP_URL (LibreNMS in a sub-folder),
# else the root of the server; another address can be set in « Paramètres > Apparence »
LIBRENMS_PATH=$(librenms_path "$(env_value APP_URL)")
sed -i -e 's/data-api-url="[^"]*"/data-api-url="api"/' -e "s#data-librenms-url=\"[^\"]*\"#data-librenms-url=\"$LIBRENMS_PATH\"#" "$PREFIX.new/ui/index.html"
# An address of the interface files new at each installation: LibreNMS sends them without any rule for the caches, so a
# browser would mix the scripts of the former version with the new ones (PageController.php). A copy, never a link to the
# folder itself: Composer (updates of LibreNMS too) follows the links of html/plugins/ and stops on one that goes round.
cp -R "$PREFIX.new/ui" "$PREFIX.new/ui.copy"
mv "$PREFIX.new/ui.copy" "$PREFIX.new/ui/v-$VERSION-$(date +%s)"
if [ -d "$PREFIX" ]; then
  undo "if [ -d '$PREFIX.old' ]; then rm -rf '$PREFIX'; mv '$PREFIX.old' '$PREFIX'; fi"
  mv "$PREFIX" "$PREFIX.old"
else undo "rm -rf '$PREFIX'"; fi
mv "$PREFIX.new" "$PREFIX"
keep "$BIN"
render "$PREFIX/server/librepulse.in" > "$BIN"; chmod 755 "$BIN"
ok "files copied, command $BIN"

title "4. Settings ($CONF) and folders"
new_folder "$CONF_DIR"
install -d -m 750 -o root -g "$RUN_USER" "$CONF_DIR"
keep "$CONF"
if [ -f "$CONF" ]; then
  ok "settings kept"
  # up to 3.0.3 the map was drawn on every installation: it stays where it was
  if [ -z "$DESK_MAP" ] && [ -z "$(setting DESK_MAP)" ] && grep -qs ' desk-map ' "$CRON"; then DESK_MAP=yes; fi
else
  sed -e "s#^LIBRENMS_DIR = .*#LIBRENMS_DIR = $L#" "$PREFIX/config/librepulse.conf.example" > "$CONF.tmp"
  chown "root:$RUN_USER" "$CONF.tmp"; chmod 640 "$CONF.tmp"; mv "$CONF.tmp" "$CONF"
  ok "settings created from the example (edit $CONF at any time)"
fi
if [ -n "$DESK_MAP" ] && [ "$DESK_MAP" != "$(setting DESK_MAP)" ]; then
  if grep -q '^[[:space:]]*DESK_MAP[[:space:]]*=' "$CONF"; then sed -i "s/^[[:space:]]*DESK_MAP[[:space:]]*=.*/DESK_MAP = $DESK_MAP/" "$CONF"
  else printf '\n# "desk switches" map drawn in LibreNMS every Monday (install.sh --desk-map, --no-desk-map)\nDESK_MAP = %s\n' "$DESK_MAP" >> "$CONF"; fi
fi
DESK_MAP=$(setting DESK_MAP); DESK_MAP=${DESK_MAP:-no}
new_folder "$VAR"
install -d -m 755 -o root -g root "$VAR"
for d in data state users requests backups; do install -d -m 750 -o "$RUN_USER" -g "$RUN_USER" "$VAR/$d"; done
install -d -m 755 -o root -g root "$VAR/root"
install -d -m 750 -o "$RUN_USER" -g "$RUN_USER" "$LOG_DIR"
# logs the scheduled tasks of $RUN_USER append to: created (or given back, 3.0.1 made them as root) in its name
# Those made by root (install.log and plugin.log until 3.0.3) are made again by $RUN_USER, who owns the folder.
for f in collect.log tasks.log news.log loops.log desk-map.log plugin.log install.log; do
  # shellcheck disable=SC2016  # $1 is for the inner shell
  as_user sh -c '[ ! -e "$1" ] || [ -w "$1" ] || { cat "$1" > "$1.new" 2>/dev/null || true; mv -f "$1.new" "$1"; }; touch "$1"; chmod 640 "$1"' sh "$LOG_DIR/$f"
done
ok "folders $VAR/{data,state,users,requests,backups,root}, logs $LOG_DIR"

title "5. Database account"
if [ $DB_ACCOUNT -eq 0 ]; then
  note "skipped (--no-db-account): the tools use the account of LibreNMS"
elif [ -f "$ACCOUNT" ]; then
  ok "account kept ($ACCOUNT)"
elif [ $LOCAL_DB -eq 0 ]; then
  warn "database on another server ($DB_HOST): create the account there (docs/install.md), then write $ACCOUNT"
  note "until then the tools use the account of LibreNMS"
elif [ $SQL_ADMIN -eq 0 ]; then
  warn "no administrator access to the database (mysql -u root): the tools use the account of LibreNMS"
  note "to create the account later: docs/install.md, then sudo ./install.sh"
else
  PASS=$("$PYTHON" -c 'import secrets; print(secrets.token_urlsafe(24))')
  if [ -z "$(sql -e "SELECT 1 FROM mysql.user WHERE User = '$DB_USER' AND Host = 'localhost'")" ]; then undo "sql -e \"DROP USER IF EXISTS '$DB_USER'@'localhost'\""; fi
  printf '%s\n' "CREATE USER IF NOT EXISTS '$DB_USER'@'localhost' IDENTIFIED BY '$PASS';" \
    "ALTER USER '$DB_USER'@'localhost' IDENTIFIED BY '$PASS';" \
    "GRANT SELECT ON \`$DB_NAME\`.* TO '$DB_USER'@'localhost';" | sql || fail "creation of the database account failed"
  keep "$ACCOUNT"
  umask 027
  printf '# database account of the LibrePulse (install.sh); never put it in a backup or a message\nDB_USERNAME=%s\nDB_PASSWORD=%s\n' "$DB_USER" "$PASS" > "$ACCOUNT.tmp"
  umask 022
  chown "root:$RUN_USER" "$ACCOUNT.tmp"; chmod 640 "$ACCOUNT.tmp"; mv "$ACCOUNT.tmp" "$ACCOUNT"
  unset PASS
  ok "account \"$DB_USER\" created: it can only read the LibreNMS database"
fi
# rights on the map tables: given with DESK_MAP = yes, taken back otherwise
map_rights() {   # GRANT ... TO | REVOKE ... FROM
  local t
  for t in $(sql -e "SELECT table_name FROM information_schema.tables WHERE table_schema = '$DB_NAME' AND table_name IN ('custom_maps', 'custom_map_nodes', 'custom_map_edges')"); do
    sql -e "$1 SELECT, INSERT, UPDATE, DELETE ON \`$DB_NAME\`.\`$t\` $2 '$DB_USER'@'localhost'"
  done
}
if [ $SQL_ADMIN -eq 1 ] && [ -f "$ACCOUNT" ] && GRANTS=$(sql -e "SHOW GRANTS FOR '$DB_USER'@'localhost'" 2>/dev/null); then
  if [ "$DESK_MAP" = yes ] && ! grep -q custom_map_nodes <<<"$GRANTS"; then
    undo "map_rights REVOKE FROM"; map_rights GRANT TO
  elif [ "$DESK_MAP" != yes ] && grep -q custom_map_nodes <<<"$GRANTS"; then
    undo "map_rights GRANT TO"; map_rights REVOKE FROM
  fi
fi
if [ "$DESK_MAP" = yes ]; then ok "\"desk switches\" map drawn in LibreNMS on Mondays ($MAP_LANG): the only thing written there"
else ok "nothing is written in LibreNMS (--desk-map would draw the \"desk switches\" map)"; fi

if [ -n "$IMPORT" ]; then
  title "Settings exported from version 2.10"
  for f in corrections dns-settings news-settings settings; do keep "$VAR/data/$f.json"; done
  "$BIN" import-settings "$IMPORT" --config "$CONF" | sed 's/^/         /' || fail "import failed"
  ok "imported: you may now delete $IMPORT"
fi

title "6. First collection"
# with the account and the settings of LibrePulse this time
if as_user "$BIN" check-schema --config "$CONF" > "$WORK/schema.txt" 2>&1; then ok "database account usable (details: $LOG_DIR/check-schema.txt)"
else
  tail -12 "$WORK/schema.txt" | sed 's/^/         /'
  fail "the LibreNMS database cannot be read with the settings of LibrePulse (details above)"
fi
rm -f "$LOG_DIR/check-schema.txt"; as_user tee "$LOG_DIR/check-schema.txt" < "$WORK/schema.txt" >/dev/null
set +e
# the scheduled collection may be running, with the software of before: its data lack what this version adds. Five minutes
# at most are waited for its end.
for attempt in $(seq 60); do
  as_user "$BIN" collect --quick --progress --config "$CONF" 2> "$WORK/collect.log" | sed -u 's/^/         /'
  code=${PIPESTATUS[0]}
  [ "$code" -eq 4 ] || break
  [ "$attempt" -gt 1 ] || note "a collection is already running: waiting for its end (5 minutes at most)"
  sleep 5
done
set -e
log_to collect.log < "$WORK/collect.log"
case $code in
  0) ok "first collection done; PoE and the remaining device names come with the next ones" ;;
  4) warn "a collection is still running: the new functions appear in the page after the next one (5 to 10 minutes)" ;;
  *) tail -5 "$WORK/collect.log" | sed 's/^/         /'; fail "the first collection failed" ;;
esac
if as_user grep -qs '"librenms.no_vendors"' "$VAR/data/anomalies.json"; then
  warn "LibreNMS has no list of network card vendors: many devices will stay unidentified. To fill it:"
  note "sudo -u $RUN_USER $L/lnms maintenance:fetch-ouis"
fi
if as_user "$BIN" tasks --config "$CONF" 2>&1 | log_to tasks.log; then ok "state of the server written"
else warn "tasks: see $LOG_DIR/tasks.log"; fi

title "7. Web server"
case "$WEB" in
  nginx)
    undo "nginx -t && reload_service nginx"
    keep "$CONF_DIR/nginx.conf"; keep "$CONF_DIR/nginx-api.conf"; keep "$NGINX_SITE"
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
      nginx -t 2>&1 | sed 's/^/         /' | tail -5 || true
      fail "nginx refuses the configuration"
    fi
    reload_service nginx
    ok "nginx: /librepulse/ served (include line in $NGINX_SITE)" ;;
  apache)
    if [ -d /etc/apache2 ]; then APACHE_SERVICE=apache2; else APACHE_SERVICE=httpd; fi
    undo "reload_service $APACHE_SERVICE"
    keep "$APACHE_CONF"
    render "$PREFIX/server/apache.conf.in" > "$APACHE_CONF"; chmod 644 "$APACHE_CONF"
    if command -v a2enconf >/dev/null; then
      for m in alias headers ${PHP_HANDLER:+proxy_fcgi}; do
        [ -e "/etc/apache2/mods-enabled/$m.load" ] || { undo "a2dismod -q -f $m"; a2enmod -q "$m" >/dev/null; }
      done
      [ -e /etc/apache2/conf-enabled/librepulse.conf ] || undo "a2disconf -q librepulse"
      a2enconf -q librepulse >/dev/null
    fi
    if ! "$APACHECTL" configtest >/dev/null 2>&1; then
      "$APACHECTL" configtest 2>&1 | sed 's/^/         /' | tail -5 || true
      fail "Apache refuses the configuration"
    fi
    reload_service "$APACHE_SERVICE"
    ok "Apache: /librepulse/ served ($APACHE_CONF)" ;;
  plugin)
    # the interface files, served as they are by the web server of LibreNMS (its html/plugins/ is left out of git)
    [ -L "$L/html/plugins/librepulse" ] || undo "rm -f '$L/html/plugins/librepulse'"
    ln -sfn "$PREFIX/ui" "$L/html/plugins/librepulse"; chown -h "$RUN_USER:$RUN_USER" "$L/html/plugins/librepulse"
    if [ $WAS_PLUGIN -eq 0 ]; then
      for f in "$L"/composer.{plugins.json,lock,json} "$(getent passwd "$RUN_USER" | cut -d: -f6)"/{.config/composer,.composer}/config.json; do keep "$f"; done
      undo "librenms_composer php scripts/composer_wrapper.php config --global --unset repositories.librepulse"
      undo "! plugin_installed || librenms_composer php lnms plugin:remove '$PLUGIN'"
    fi
    # where Composer finds the plugin: a copy of $PREFIX/librenms-plugin, so LibreNMS never depends on $PREFIX
    repository="{\"type\": \"path\", \"url\": \"$PREFIX/librenms-plugin\", \"options\": {\"symlink\": false}}"
    # older versions of the wrapper hand their arguments to a shell as they are: quoted once more for them
    grep -q escapeshellarg "$L/scripts/composer_wrapper.php" || repository="'$repository'"
    librenms_composer php scripts/composer_wrapper.php config --global repositories.librepulse "$repository" 2>&1 | log_to plugin.log \
      || { last_lines plugin.log 5; fail "Composer of LibreNMS refused the place of the plugin"; }
    if [ $WAS_PLUGIN -eq 1 ]; then
      librenms_composer php scripts/composer_wrapper.php reinstall --no-interaction --no-scripts "$PLUGIN" 2>&1 | log_to plugin.log \
        || { last_lines plugin.log 5; fail "update of the LibreNMS plugin failed"; }
      ok "LibreNMS plugin $PLUGIN updated"
    else
      librenms_composer php lnms plugin:add "$PLUGIN" '*@dev' 2>&1 | log_to plugin.log \
        || { last_lines plugin.log 5; fail "lnms plugin:add $PLUGIN failed"; }
      plugin_installed || { last_lines plugin.log 5; fail "lnms plugin:add did not add $PLUGIN"; }
      ok "LibreNMS plugin $PLUGIN added (lnms plugin:add; kept by the updates of LibreNMS)"
    fi
    librenms_composer php artisan route:clear >/dev/null 2>&1 || true
    ok "page /librepulse/ served by LibreNMS, entry Plugins > LibrePulse (Plugin Admin can turn it off)" ;;
esac

title "8. Scheduled tasks"
keep "$CRON"; keep "$CRON.tmp"; keep "$LOGROTATE"
render "$PREFIX/server/cron.in" > "$CRON.tmp"; chmod 644 "$CRON.tmp"; mv "$CRON.tmp" "$CRON"
render "$PREFIX/server/logrotate.in" > "$LOGROTATE"; chmod 644 "$LOGROTATE"
ok "$CRON: collection every 5 minutes, requests of the page every minute"

# ---------------------------------------------------------------- installed: nothing is put back from here
CHANGING=0
rm -rf "$PREFIX.old" "$FAILED_LOG"
# one way of serving the page at a time: the former one is taken away once the new one works
remove_plugin() {
  [ -d "$L/vendor/$PLUGIN" ] || grep -qs "\"$PLUGIN\"" "$L/composer.plugins.json" || [ -L "$L/html/plugins/librepulse" ] || return 0
  if librenms_composer php lnms plugin:remove "$PLUGIN" 2>&1 | log_to plugin.log; then ok "LibreNMS plugin removed (the page is now served $1)"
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
# how it was installed, for the updates asked from the page (librepulse/server/update.py): one word per line
{ printf '%s\n' --librenms "$L" --web "$WEB" --lang "$MAP_LANG"; [ $DB_ACCOUNT -eq 1 ] || echo --no-db-account; } > "$VAR/root/$OPTIONS"
echo
echo "Installed. Page: <address of LibreNMS>/librepulse/ (LibreNMS administrators and global read accounts; administrators can change things)."
echo "Check at any time: sudo $PREFIX/install.sh --check"
log_to install.log < "$WORK/install.log"
