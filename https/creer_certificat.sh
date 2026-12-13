#!/bin/bash
# =====================================================================================================
# creer_certificat.sh - Supervision Réseau - autorité de certification locale + certificat HTTPS du serveur LibreNMS
# micasama - licence GPL-3.0-or-later - réalisé avec assistance IA, à relire avant mise en production
#
# Crée dans /etc/ssl/librenms :
#   ca-locale.crt / .key   autorité de certification locale (10 ans) -> le .crt se diffuse sur les postes (GPO)
#   serveur.crt / .key     certificat du serveur (825 jours) pour les noms SERVEUR_NOMS et l'adresse SERVEUR_IP
#                          de /etc/supervision-reseau/supervision.conf (par défaut : nom complet, nom court, IP détectée)
# RSA 3072 bits, SHA-256 (recommandations ANSSI). Ne remplace rien d'existant : s'arrête si des clés existent.
# Inutile si vous avez déjà un certificat (autorité interne de l'organisation, certificat du commerce).
# Utilisation (en root) :  bash creer_certificat.sh
# =====================================================================================================
set -euo pipefail
. "$(dirname "$0")/lire_configuration.sh"
DOSSIER=/etc/ssl/librenms
SAN=$(for n in $NOMS; do printf 'DNS:%s,' "$n"; done)${IP:+IP:$IP}
SAN=${SAN%,}

[ "$(id -u)" -eq 0 ] || { echo "À lancer en root."; exit 1; }
[ -n "$NOM" ] || { echo "Nom du serveur introuvable : renseigner SERVEUR_NOMS dans $CONF."; exit 1; }
echo "Certificat pour : $SAN"
install -d -m 700 "$DOSSIER"
cd "$DOSSIER"
if ls ./*.key >/dev/null 2>&1; then
    echo "Des clés existent déjà dans $DOSSIER : rien n'est modifié."; exit 1
fi

echo "1/3 Autorité de certification locale"
openssl req -x509 -newkey rsa:3072 -sha256 -days 3650 -nodes \
    -keyout ca-locale.key -out ca-locale.crt \
    -subj "/O=$ORGA_CERT/CN=Autorite locale $NOM" \
    -addext "basicConstraints=critical,CA:TRUE,pathlen:0" \
    -addext "keyUsage=critical,keyCertSign,cRLSign"

echo "2/3 Demande de certificat du serveur"
openssl req -newkey rsa:3072 -sha256 -nodes -keyout serveur.key -out serveur.csr -subj "/O=$ORGA_CERT/CN=$NOM"
printf 'basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\nsubjectAltName=%s\n' "$SAN" > serveur.ext

echo "3/3 Signature par l'autorité locale"
openssl x509 -req -in serveur.csr -CA ca-locale.crt -CAkey ca-locale.key -CAcreateserial -days 825 -sha256 -extfile serveur.ext -out serveur.crt
chmod 600 ./*.key
chmod 644 ./*.crt
rm -f serveur.csr

echo
echo "=== Résultat ==="
openssl x509 -in serveur.crt -noout -subject -enddate
openssl verify -CAfile ca-locale.crt serveur.crt
echo
echo "À diffuser sur les postes (GPO, racines de confiance) : $DOSSIER/ca-locale.crt"
echo "À sortir du serveur et garder en lieu sûr : $DOSSIER/ca-locale.key"
echo "Étape suivante : bash $(dirname "$0")/activer_https.sh"
