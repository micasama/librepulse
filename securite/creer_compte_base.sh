#!/bin/bash
# =====================================================================================================
# creer_compte_base.sh - Supervision Réseau - compte MariaDB à droits limités pour les outils
# micasama - licence GPL-3.0-or-later - réalisé avec assistance IA, à relire avant mise en production
# Crée le compte MariaDB « supervision », à droits limités, utilisé par les scripts de Supervision Réseau à la place
# du compte complet de LibreNMS (principe du moindre privilège) :
#   - lecture de toute la base LibreNMS ;
#   - lecture/écriture des 3 tables des cartes personnalisées (carte_switchs_bureau.py) ;
#   - rien d'autre : ni modification des équipements, ni des utilisateurs, ni des réglages.
# Le mot de passe est tiré au hasard, jamais affiché, et rangé dans /etc/supervision-reseau/base.conf
# (root:librenms, 640) : hors de /opt/librenms, donc jamais dans les sauvegardes ni dans git.
# Relancer le script change le mot de passe (sans effet sur LibreNMS lui-même).
#
#   bash creer_compte_base.sh            créer ou renouveler le compte
#   bash creer_compte_base.sh --annuler  supprimer le compte (les scripts reprennent le compte de LibreNMS)
# =====================================================================================================
set -euo pipefail
CONFS=${SUPERVISION_CONF:-/etc/supervision-reseau/supervision.conf}
L=$( [ -r "$CONFS" ] && sed -n 's/^[[:space:]]*LIBRENMS_DIR[[:space:]]*=[[:space:]]*//p' "$CONFS" | tail -1 | sed 's/[[:space:]]*$//' || true)
L=${LIBRENMS_DIR:-${L:-/opt/librenms}}
DOSSIER=/etc/supervision-reseau
CONF=$DOSSIER/base.conf
COMPTE=supervision
[ "$(id -u)" -eq 0 ] || { echo "À lancer en root."; exit 1; }
[ -f "$L/.env" ] || { echo "$L/.env introuvable (variable LIBRENMS_DIR pour un autre dossier)."; exit 1; }

val() { grep -E "^$1=" "$L/.env" | tail -1 | cut -d= -f2- | tr -d "\"'" ; }
BASE=$(val DB_DATABASE); BASE=${BASE:-librenms}
HOTE=$(val DB_HOST); HOTE=${HOTE:-localhost}
case "$HOTE" in
  localhost|127.0.0.1|::1) ;;
  *) echo "Base sur un autre serveur ($HOTE) : créer le compte sur ce serveur-là (voir docs/GUIDE.md)."; exit 1 ;;
esac
[[ "$BASE" =~ ^[A-Za-z0-9_]+$ ]] || { echo "Nom de base inattendu : $BASE"; exit 1; }

# client MariaDB en root : par le socket (authentification unix_socket de Debian), sinon mot de passe root demandé
if mysql -u root -e 'SELECT 1' >/dev/null 2>&1; then
  M=(mysql -u root)
else
  read -rsp "Mot de passe root de MariaDB (non affiché) : " RP; echo
  export MYSQL_PWD="$RP"; M=(mysql -u root)
  "${M[@]}" -e 'SELECT 1' >/dev/null || { echo "Connexion root à MariaDB impossible."; exit 1; }
fi

if [ "${1:-}" = "--annuler" ]; then
  "${M[@]}" -e "DROP USER IF EXISTS '$COMPTE'@'localhost'; DROP USER IF EXISTS '$COMPTE'@'127.0.0.1';"
  rm -f "$CONF"
  echo "Compte $COMPTE supprimé : les scripts reprennent le compte de LibreNMS (.env)."
  exit 0
fi

MDP=$(openssl rand -base64 48 | tr -dc 'A-Za-z0-9' | head -c 32)
[ ${#MDP} -eq 32 ] || { echo "Génération du mot de passe impossible."; exit 1; }

echo "1. Compte $COMPTE (localhost et 127.0.0.1) et droits limités sur la base $BASE"
# les commandes passent par l'entrée standard : le mot de passe n'apparaît pas dans la liste des processus
"${M[@]}" <<SQL
CREATE USER IF NOT EXISTS '$COMPTE'@'localhost';
CREATE USER IF NOT EXISTS '$COMPTE'@'127.0.0.1';
ALTER USER '$COMPTE'@'localhost' IDENTIFIED BY '$MDP';
ALTER USER '$COMPTE'@'127.0.0.1' IDENTIFIED BY '$MDP';
REVOKE ALL PRIVILEGES, GRANT OPTION FROM '$COMPTE'@'localhost';
REVOKE ALL PRIVILEGES, GRANT OPTION FROM '$COMPTE'@'127.0.0.1';
GRANT SELECT ON \`$BASE\`.* TO '$COMPTE'@'localhost', '$COMPTE'@'127.0.0.1';
GRANT SELECT, INSERT, UPDATE, DELETE ON \`$BASE\`.\`custom_maps\` TO '$COMPTE'@'localhost', '$COMPTE'@'127.0.0.1';
GRANT SELECT, INSERT, UPDATE, DELETE ON \`$BASE\`.\`custom_map_nodes\` TO '$COMPTE'@'localhost', '$COMPTE'@'127.0.0.1';
GRANT SELECT, INSERT, UPDATE, DELETE ON \`$BASE\`.\`custom_map_edges\` TO '$COMPTE'@'localhost', '$COMPTE'@'127.0.0.1';
FLUSH PRIVILEGES;
SQL

echo "2. Fichier $CONF (root:librenms, 640)"
install -d -m 750 -o root -g librenms "$DOSSIER"
( umask 027; printf '# Compte MariaDB de Supervision Réseau (creer_compte_base.sh) - ne pas copier ailleurs\nDB_USERNAME=%s\nDB_PASSWORD=%s\n' "$COMPTE" "$MDP" > "$CONF.tmp" )
chown root:librenms "$CONF.tmp"; chmod 640 "$CONF.tmp"; mv -f "$CONF.tmp" "$CONF"
unset MDP

echo "3. Contrôles avec le nouveau compte (comme les scripts, en librenms)"
ok=1
L_=$(sudo -u librenms env MYSQL_PWD="$(sed -n 's/^DB_PASSWORD=//p' "$CONF")" mysql -N -B -u "$COMPTE" -h "$HOTE" "$BASE" -e 'SELECT COUNT(*) FROM devices' 2>&1) \
  && echo "   lecture des équipements : OK ($L_ équipements)" || { echo "   lecture IMPOSSIBLE : $L_"; ok=0; }
if sudo -u librenms env MYSQL_PWD="$(sed -n 's/^DB_PASSWORD=//p' "$CONF")" mysql -N -B -u "$COMPTE" -h "$HOTE" "$BASE" \
     -e 'UPDATE devices SET hostname = hostname WHERE 0' >/dev/null 2>&1; then
  echo "   modification des équipements : AUTORISÉE (anormal)"; ok=0
else
  echo "   modification des équipements : refusée (normal)"
fi
echo
if [ $ok = 1 ]; then
  echo "Terminé : les scripts utilisent ce compte dès leur prochain passage (rien à redémarrer)."
  echo "Contrôle complet : sudo -u librenms /opt/supervision-reseau/outils/controle_installation.py"
else
  echo "Problème : le fichier $CONF est retiré, les scripts gardent le compte de LibreNMS."; rm -f "$CONF"; exit 1
fi
