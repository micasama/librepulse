# lire_configuration.sh - Supervision Réseau - lu par les scripts https/ (source) : noms et adresse du serveur
# NOMS (noms DNS du certificat, le premier est le nom principal), IP, ORGA, d'après /etc/supervision-reseau/supervision.conf
CONF=${SUPERVISION_CONF:-/etc/supervision-reseau/supervision.conf}
cle() { [ -r "$CONF" ] && sed -n "s/^[[:space:]]*$1[[:space:]]*=[[:space:]]*//p" "$CONF" | tail -1 | sed 's/[[:space:]]*$//'; }
NOMS=$(cle SERVEUR_NOMS || true)
[ -n "$NOMS" ] || NOMS=$(printf '%s %s' "$(hostname -f 2>/dev/null)" "$(hostname -s)" | tr ' ' '\n' | awk 'NF && !vu[$0]++' | tr '\n' ' ')
NOMS=$(echo $NOMS)
NOM=${NOMS%% *}
IP=$(cle SERVEUR_IP || true)
[ -n "$IP" ] || IP=$(ip -4 route get 1.1.1.1 2>/dev/null | grep -oP 'src \K[0-9.]+' || true)
ORGA=$(cle ORGANISATION || true); ORGA=${ORGA:-Supervision Reseau}
ORGA_CERT=$(echo "$ORGA" | iconv -f utf-8 -t ascii//TRANSLIT 2>/dev/null | tr -cd 'A-Za-z0-9 .-' || echo "Supervision Reseau")
