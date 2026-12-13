#!/bin/bash
# =====================================================================================================
# activer_https.sh - Supervision Réseau - passe LibreNMS en HTTPS (nginx)
# micasama - licence GPL-3.0-or-later - réalisé avec assistance IA, à relire avant mise en production
#
# Prérequis : un certificat dans /etc/ssl/librenms/serveur.crt et serveur.key (creer_certificat.sh, ou le vôtre
# copié sous ces noms). Noms du serveur : SERVEUR_NOMS / SERVEUR_IP de /etc/supervision-reseau/supervision.conf.
# 1. sauvegarde le vhost nginx et le .env de LibreNMS dans /root (suffixe .avant-https)
# 2. nginx : écoute 443 en TLS 1.2/1.3 (chiffrements recommandés ANSSI), port 80 redirigé vers HTTPS
# 3. LibreNMS : adresse en https, cookie de session réservé au HTTPS ; liens des mails en https
# 4. tests ; en cas d'échec de « nginx -t », tout est remis comme avant, sans rien recharger.
# Pas d'en-tête HSTS : à ajouter seulement quand l'autorité locale sera diffusée sur tous les postes.
# Utilisation (en root) :  bash activer_https.sh            Retour arrière :  bash activer_https.sh --annuler
# =====================================================================================================
set -uo pipefail
. "$(dirname "$0")/lire_configuration.sh"
L=$(cle LIBRENMS_DIR || true); L=${L:-/opt/librenms}
VHOST=${VHOST:-$(grep -l "root[[:space:]]\+$L/html" /etc/nginx/sites-enabled/* 2>/dev/null | head -1)}
VHOST=${VHOST:-/etc/nginx/sites-enabled/librenms.vhost}
ENVF=$L/.env
SNIP=/etc/nginx/snippets/tls-librenms.conf
CRT=/etc/ssl/librenms/serveur.crt
KEY=/etc/ssl/librenms/serveur.key
URL=https://$NOM
NOMS_HTTP="$NOMS${IP:+ $IP}"

[ "$(id -u)" -eq 0 ] || { echo "À lancer en root."; exit 1; }

annuler() {
    echo ">>> Retour à la configuration d'avant"
    [ -f /root/librenms.vhost.avant-https ] && cp -a /root/librenms.vhost.avant-https "$VHOST"
    [ -f /root/librenms.env.avant-https ] && cp -a /root/librenms.env.avant-https "$ENVF"
    rm -f "$SNIP"
    if nginx -t 2>/dev/null; then systemctl reload nginx; fi
    (cd "$L" && sudo -u librenms php artisan config:clear >/dev/null 2>&1)
    echo "Configuration d'origine rétablie."
}
if [ "${1:-}" = "--annuler" ]; then annuler; exit 0; fi

# ---------- vérifications
for f in "$CRT" "$KEY" "$VHOST" "$ENVF"; do
    [ -f "$f" ] || { echo "Fichier absent : $f"; exit 1; }
done
if grep -qE '^[[:space:]]*listen[[:space:]]+(\[::\]:)?443' "$VHOST"; then
    echo "Le vhost écoute déjà en 443 : rien n'est modifié."; exit 1
fi
if ! grep -qE '^[[:space:]]*listen[[:space:]]+80;' "$VHOST"; then
    echo "Ligne « listen 80; » introuvable dans $VHOST : modification automatique impossible."
    echo "Envoyer le contenu du fichier pour une correction à la main."; exit 1
fi

# ---------- 1. sauvegardes
cp -a "$VHOST" /root/librenms.vhost.avant-https
cp -a "$ENVF" /root/librenms.env.avant-https
echo "1/4 Sauvegardes faites dans /root (*.avant-https)"

# ---------- 2. nginx
install -d /etc/nginx/snippets
cat > "$SNIP" <<EOF
# TLS de LibreNMS - TLS 1.2 et 1.3, échanges de clés ECDHE, chiffrements AEAD (recommandations ANSSI)
ssl_certificate     $CRT;
ssl_certificate_key $KEY;
ssl_protocols TLSv1.2 TLSv1.3;
ssl_ciphers ECDHE-ECDSA-AES256-GCM-SHA384:ECDHE-RSA-AES256-GCM-SHA384:ECDHE-ECDSA-CHACHA20-POLY1305:ECDHE-RSA-CHACHA20-POLY1305:ECDHE-ECDSA-AES128-GCM-SHA256:ECDHE-RSA-AES128-GCM-SHA256;
ssl_prefer_server_ciphers on;
ssl_session_cache shared:TLS:10m;
ssl_session_timeout 1d;
ssl_session_tickets off;
add_header X-Content-Type-Options nosniff always;
add_header X-Frame-Options SAMEORIGIN always;
EOF
sed -i -E 's#^([[:space:]]*)listen[[:space:]]+80;#\1listen 443 ssl;\n\1include snippets/tls-librenms.conf;#' "$VHOST"
sed -i -E 's#^([[:space:]]*)listen[[:space:]]+\[::\]:80;#\1listen [::]:443 ssl;#' "$VHOST"
V6=""; grep -qE 'listen[[:space:]]+\[::\]:443' "$VHOST" && V6="  listen [::]:80;"$'\n'
cat >> "$VHOST" <<EOF

# HTTP -> HTTPS (ajouté le $(date +%d/%m/%Y))
server {
  listen 80;
${V6}  server_name $NOMS_HTTP;
  return 301 https://\$host\$request_uri;
}
EOF
if ! nginx -t; then
    echo "!!! nginx -t a échoué : aucune modification n'est appliquée."
    annuler; exit 1
fi
systemctl reload nginx
echo "2/4 nginx en HTTPS (port 80 redirigé)"

# ---------- 3. LibreNMS
if grep -q '^APP_URL=' "$ENVF"; then sed -i -E "s#^APP_URL=.*#APP_URL=$URL#" "$ENVF"; else echo "APP_URL=$URL" >> "$ENVF"; fi
if grep -q '^SESSION_SECURE_COOKIE=' "$ENVF"; then sed -i -E 's#^SESSION_SECURE_COOKIE=.*#SESSION_SECURE_COOKIE=true#' "$ENVF"; else echo 'SESSION_SECURE_COOKIE=true' >> "$ENVF"; fi
cd "$L"
sudo -u librenms php artisan config:clear >/dev/null
sudo -u librenms ./lnms config:set base_url "$URL/" >/dev/null 2>&1 || echo "    (base_url non modifiable par lnms : à vérifier dans Paramètres > Système)"
[ -f "$CONF" ] && sed -i -E 's#^([[:space:]]*LIBRENMS_URL[[:space:]]*=[[:space:]]*)http://#\1https://#' "$CONF"
echo "3/4 LibreNMS configuré pour $URL"

# ---------- 4. tests
echo "4/4 Tests"
c80=$(curl -s -o /dev/null -w '%{http_code}' -H "Host: $NOM" http://127.0.0.1/)
csw=$(curl -sk -o /dev/null -w '%{http_code}' -H "Host: $NOM" https://127.0.0.1/supervision/)
clog=$(curl -sk -o /dev/null -w '%{http_code}' -H "Host: $NOM" https://127.0.0.1/login)
tls=$(echo | openssl s_client -connect 127.0.0.1:443 -servername "$NOM" 2>/dev/null | grep -m1 -oE 'TLSv1\.[23]')
ok() { [ "$1" = "$2" ] && echo "  [OK]  $3 ($1)" || echo "  [!!]  $3 : $1 au lieu de $2"; }
ok "$c80" 301 "HTTP redirigé vers HTTPS"
ok "$clog" 200 "Page de connexion LibreNMS en HTTPS"
ok "$csw" 302 "/supervision/ protégé par la session LibreNMS"
ok "${tls:-aucun}" "${tls:-TLSv1.3}" "Protocole TLS négocié"
ss -tln | grep -qE ':443 ' && echo "  [OK]  nginx écoute sur le port 443" || echo "  [!!]  nginx n'écoute pas sur 443"
command -v ufw >/dev/null && ufw status | grep -q 'Status: active' && ! ufw status | grep -qE '^443|Nginx (Full|HTTPS)' && echo "  [!!]  pare-feu ufw actif sans règle 443 : ufw allow 443/tcp"
echo
echo "Ouvrir $URL/ . Retour arrière : bash $0 --annuler"
