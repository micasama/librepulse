#!/bin/bash
# =====================================================================================================
# durcir_nginx.sh - Supervision Réseau - pose (ou met à jour) le bloc nginx de Supervision Réseau dans le site LibreNMS
# micasama - licence GPL-3.0-or-later - réalisé avec assistance IA, à relire avant mise en production
#
#   - /supervision/ réservé aux utilisateurs connectés à LibreNMS, avec en-têtes de sécurité (CSP, nosniff, X-Frame-Options…) ;
#   - /supervision/action (toute session) et /supervision/admin (administrateurs LibreNMS seulement), débit limité ;
#   - renvoi des anciennes adresses de la page (/sw.html, /sw/) vers /supervision/ ;
#   - zone de limitation de débit dans /etc/nginx/conf.d/supervision-reseau.conf.
# Le bloc est encadré de deux lignes « # >>> Supervision Réseau » / « # <<< Supervision Réseau » et remplacé à chaque passage
# (un ancien bloc de la version 1 est remplacé aussi ; si les rapports de boucle de la version 1 sont encore là, /rapports-boucle/
# reste protégé par un petit bloc provisoire « Rapports version 1 », que Rapports Réseau remplace à son installation). Copie du site avant modification, contrôle « nginx -t », retour
# arrière automatique en cas d'erreur ; nginx n'est rechargé que si quelque chose change.
#
#   bash durcir_nginx.sh            appliquer
#   bash durcir_nginx.sh --annuler  revenir au site nginx d'avant le dernier changement
# =====================================================================================================
set -euo pipefail
ICI=$(cd "$(dirname "$0")" && pwd)
RACINE=${SUPERVISION_DIR:-/opt/supervision-reseau}
CONF=${SUPERVISION_CONF:-/etc/supervision-reseau/supervision.conf}
L=$( [ -r "$CONF" ] && sed -n 's/^[[:space:]]*LIBRENMS_DIR[[:space:]]*=[[:space:]]*//p' "$CONF" | tail -1 | sed 's/[[:space:]]*$//' || true)
L=${LIBRENMS_DIR:-${L:-/opt/librenms}}
PUBLIC=$L/html/supervision
ETAT=$RACINE/etat
# site nginx de LibreNMS : celui dont la racine est le dossier html de LibreNMS
VH=${VHOST:-$(grep -ls "^[[:space:]]*root[[:space:]]\+$L/html[[:space:]]*;" /etc/nginx/sites-enabled/* /etc/nginx/conf.d/*.conf 2>/dev/null | head -1 || true)}
ZONE=/etc/nginx/conf.d/supervision-reseau.conf
COPIE=/root/nginx-librenms.avant-supervision
BLOC="$ICI/nginx-supervision.conf"
[ "$(id -u)" -eq 0 ] || { echo "À lancer en root."; exit 1; }

if [ "${1:-}" = "--annuler" ]; then
  [ -f "$COPIE" ] && [ -f "$COPIE.chemin" ] || { echo "Pas de copie $COPIE : rien à annuler."; exit 1; }
  VH=$(cat "$COPIE.chemin"); cp -a "$COPIE" "$VH"; [ -f "$COPIE.zone" ] && cp -a "$COPIE.zone" "$ZONE" || rm -f "$ZONE"
  nginx -t && systemctl reload nginx && echo "Site nginx d'avant rétabli : $VH"
  exit 0
fi

[ -n "$VH" ] && [ -f "$VH" ] || { echo "Site nginx de LibreNMS introuvable (racine $L/html). Indiquer le fichier : VHOST=/chemin bash $0"; exit 1; }
[ -f "$BLOC" ] || { echo "Bloc introuvable : $BLOC"; exit 1; }
nginx -V 2>&1 | grep -q http_auth_request || { echo "Module nginx auth_request absent : impossible de réserver l'accès aux sessions LibreNMS."; exit 1; }
echo "   site nginx de LibreNMS : $VH"

echo "1. La page LibreNMS /settings sert à vérifier le rôle administrateur : elle doit être réservée."
# selon la version de LibreNMS, le contrôle est dans la route (can:admin…) ou dans le contrôleur ($this->authorize('settings.view'))
if grep -qE "authorize\(['\"]settings\.view['\"]\)" "$L/app/Http/Controllers/SettingsController.php" 2>/dev/null; then
  echo "   OK : droit « settings.view » exigé par LibreNMS"
elif sudo -u librenms php "$L/artisan" route:list --path=settings -v 2>/dev/null | grep -qE 'can:admin|Authorize:admin'; then
  echo "   OK : route réservée aux administrateurs (can:admin)"
else
  echo "   ÉCHEC : /settings n'apparaît pas réservée aux administrateurs dans cette version de LibreNMS."
  echo "   Rien n'a été modifié. Voir docs/GUIDE.md, « Après une mise à jour de LibreNMS »."
  exit 1
fi

TMP=$(mktemp); ZTMP=$(mktemp); trap 'rm -f "$TMP" "$ZTMP"' EXIT
cp -a "$VH" "$TMP"
cp "$ICI/limitation-debit.conf" "$ZTMP"

echo "2. Bloc Supervision Réseau"
python3 - "$TMP" "$BLOC" "$RACINE" "$PUBLIC" "$ETAT" "$L" <<'PY'
import os, re, sys
vh, bloc_f, racine, public, etat, librenms = sys.argv[1:7]
s = open(vh, encoding='utf-8').read()
bloc = open(bloc_f, encoding='utf-8').read().rstrip('\n') + '\n'
sock = re.search(r'fastcgi_pass\s+(unix:[^;\s]+|[0-9.]+:\d+|[\w.-]+:\d+);', s)          # même PHP-FPM que LibreNMS
if not sock:
    sys.exit('   ÉCHEC : aucune ligne « fastcgi_pass » dans le site : PHP-FPM de LibreNMS introuvable ; rien modifié.')
for k, v in (('@SOCKET@', sock.group(1)), ('@RACINE@', racine), ('@PUBLIC@', public), ('@ETAT@', etat)):
    bloc = bloc.replace(k, v)
DEBUT, FIN = '  # >>> Supervision Réseau : bloc géré par securite/durcir_nginx.sh (ne pas modifier à la main)', '  # <<< Supervision Réseau'
bloc = DEBUT + '\n' + bloc + FIN + '\n'
a = s.find('# >>> Supervision Réseau')
PROVISOIRE = ('  # >>> Rapports version 1 (provisoire) : posé par Supervision Réseau 2, remplacé par Rapports Réseau à son installation\n'
              '  location ^~ /rapports-boucle/ {\n'
              '    auth_request /_supervision_session;\n'
              '    error_page 401 = @supervision_connexion;\n'
              '    add_header X-Content-Type-Options nosniff always;\n'
              '    add_header X-Frame-Options SAMEORIGIN always;\n'
              '  }\n'
              '  # <<< Rapports version 1\n')


def provisoire(ancien):
    """Le bloc remplacé (version 1.x) protégeait aussi /rapports-boucle/ : on garde cette protection tant que les rapports
    de la version 1 sont là et que Rapports Réseau n'a pas posé son propre bloc."""
    if 'rapports-boucle/' in ancien and os.path.isdir(f'{librenms}/html/rapports-boucle') and '# >>> Rapports' not in s:
        return PROVISOIRE
    return ''


if a >= 0 and s.find('# <<< Supervision Réseau', a) > a:            # bloc balisé (1.9 ou 2.x) : remplacé entre les balises
    a = s.rfind('\n', 0, a) + 1
    b = s.index('\n', s.find('# <<< Supervision Réseau', a)) + 1
    p_ = provisoire(s[a:b])
    s = s[:a] + bloc + p_ + s[b:]
    print('   bloc existant remplacé' + (' ; /rapports-boucle/ (rapports de la version 1) reste protégé en attendant Rapports Réseau' if p_ else ''))
else:
    loc = re.search(r'(?m)^[ \t]*location ~ \^/\(sw\\\.html\|sw/\|rapports-boucle/\) \{', s)     # bloc de la version 1.x
    fin = re.search(r'(?m)^[ \t]*location @connexion_librenms \{ return 302 /login; \}[ \t]*\n', s)
    if loc and fin and fin.start() > loc.start():
        a = loc.start()
        nous = ('Supervision Réseau', 'location / {', 'sw_actions', '/sw.html', 'À placer', 'supervision-reseau.conf')
        while a > 0:                      # reprend au-dessus les lignes vides et les anciens commentaires de ce bloc
            p = s.rfind('\n', 0, a - 1) + 1
            l = s[p:a].strip()
            if l == '' or (l.startswith('#') and any(x in l for x in nous)):
                a = p
            else:
                break
        p_ = provisoire(s[a:fin.end()])
        s = s[:a] + '\n' + bloc + p_ + s[fin.end():]
        print('   bloc de la version 1 remplacé' + (' ; /rapports-boucle/ (rapports de la version 1) reste protégé en attendant Rapports Réseau' if p_ else ''))
    else:
        m = re.search(r'\n([ \t]*)location / \{', s)
        if not m:
            sys.exit('   ÉCHEC : « location / { » introuvable dans le site ; rien modifié.')
        s = s[:m.start() + 1] + bloc + '\n' + s[m.start() + 1:]
        print('   bloc ajouté avant « location / { »')
open(vh, 'w', encoding='utf-8').write(s)
PY

if cmp -s "$TMP" "$VH" && cmp -s "$ZTMP" "$ZONE"; then
  echo "3. nginx déjà à jour : pas de rechargement"
else
  echo "3. Contrôle et rechargement de nginx (copie d'avant : $COPIE)"
  cp -a "$VH" "$COPIE"; echo "$VH" > "$COPIE.chemin"
  if [ -f "$ZONE" ]; then cp -a "$ZONE" "$COPIE.zone"; else rm -f "$COPIE.zone"; fi
  install -m 644 "$ZTMP" "$ZONE"
  cp "$TMP" "$VH"
  if nginx -t 2>&1 | sed 's/^/   /'; [ "${PIPESTATUS[0]}" -eq 0 ]; then
    systemctl reload nginx
    sleep 2                                         # laisse les anciens processus nginx se terminer avant les tests
    echo "   nginx rechargé"
  else
    echo "   ERREUR : retour au site d'avant"; cp -a "$COPIE" "$VH"
    if [ -f "$COPIE.zone" ]; then cp -a "$COPIE.zone" "$ZONE"; else rm -f "$ZONE"; fi
    nginx -t >/dev/null 2>&1 && systemctl reload nginx; exit 1
  fi
fi

echo "4. Tests sans session (302 attendu = renvoi vers la connexion ; 301 = ancienne adresse renvoyée)"
H=$(grep -m1 -oP '^\s*server_name\s+\K[^\s;]+' "$VH" || echo localhost)
for c in "GET /supervision/ 302" "GET /supervision/donnees/index.json 302" "POST /supervision/action 302" "POST /supervision/admin 302" "GET /sw.html 301"; do
  set -- $c
  r=$(curl -sk -o /dev/null -w '%{http_code}' -X "$1" -H "Host: $H" "https://127.0.0.1$2" 2>/dev/null || true)
  [ "$r" = 000 ] && r=$(curl -s -o /dev/null -w '%{http_code}' -X "$1" -H "Host: $H" "http://127.0.0.1$2" 2>/dev/null || true)
  [ "$r" = "$3" ] && printf '   [OK]  %-32s %s\n' "$2" "$r" || printf '   [!!]  %-32s %s (attendu %s)\n' "$2" "$r" "$3"
done
