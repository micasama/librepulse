#!/bin/bash
# =====================================================================================================
# installer.sh - Supervision Réseau - installation, mise à jour ou migration en une commande
# micasama - licence GPL-3.0-or-later - réalisé avec assistance IA, à relire avant mise en production
#
# En root, depuis le dossier du logiciel (archive extraite ou dépôt cloné) :
#   sudo bash installer.sh                 installe, met à jour, ou migre depuis la version 1 (scripts dans /opt/librenms/scripts)
#   sudo bash installer.sh --simulation    affiche ce qui serait fait, sans rien modifier
# Options : --sans-tests  --sans-nginx  --sans-compte (pas de compte MariaDB dédié)  --oui (aucune question : valeurs détectées)
#           --sans-integrite (restauration d'une sauvegarde : logiciel tel qu'il était, même modifié sur place)
#
# Emplacements : logiciel /opt/supervision-reseau (root, lecture seule pour librenms) · configuration /etc/supervision-reseau/
#   · pages et données <LibreNMS>/html/supervision (servies par nginx sous /supervision/, session LibreNMS obligatoire)
#   · journaux /var/log/supervision-reseau · tâches planifiées /etc/cron.d/supervision-reseau
# Journal de l'installation : /var/log/supervision-reseau/installation.log
# =====================================================================================================
set -euo pipefail
ICI=$(cd "$(dirname "$0")" && pwd)
RACINE=/opt/supervision-reseau
DOSSIER_CONF=/etc/supervision-reseau
CONF=$DOSSIER_CONF/supervision.conf
JOURNAUX=/var/log/supervision-reseau
ELEMENTS="outils web securite https config systeme docs tests installer.sh desinstaller.sh LISEZMOI.md CHANGELOG.md LICENCE SHA256SUMS"     # ce qui compose le logiciel (copié dans $RACINE)
SIMU=0; TESTS=1; NGINX=1; COMPTE=1; OUI=0; INTEGRITE=1
for a in "$@"; do case "$a" in
  --simulation) SIMU=1 ;; --sans-tests) TESTS=0 ;; --sans-integrite) INTEGRITE=0 ;; --sans-nginx) NGINX=0 ;; --sans-compte) COMPTE=0 ;; --oui) OUI=1 ;;
  -h|--aide|--help) sed -n '2,17p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
  *) echo "Option inconnue : $a (sudo bash installer.sh --aide)"; exit 2 ;; esac; done
[ -t 0 ] || OUI=1                                   # pas de terminal : aucune question

gras() { printf '\n\033[1m%s\033[0m\n' "$*"; }
ok() { echo "   [OK]  $*"; }
info() { echo "         $*"; }
echec() { echo; echo "   [!!]  $*"; echo; echo "Installation arrêtée : rien n'a été modifié depuis l'étape précédente."; exit 1; }
fait() { if [ $SIMU -eq 1 ]; then echo "   [simulation] $*"; else "$@"; fi; }
version() { sed -n "s/^VERSION = '\([0-9.]*\)'.*/\1/p" "$1" 2>/dev/null | head -1 || true; }
cle() { [ -r "$CONF" ] && sed -n "s/^[[:space:]]*$1[[:space:]]*=[[:space:]]*//p" "$CONF" | tail -1 | sed 's/[[:space:]]*$//'; }

[ "$(id -u)" -eq 0 ] || { echo "À lancer en root : sudo bash $0"; exit 1; }
[ -f "$ICI/outils/collecte_switchs.py" ] || { echo "Lancer installer.sh depuis le dossier du logiciel (supervision-reseau/)."; exit 1; }
if [ $SIMU -eq 0 ]; then mkdir -p "$JOURNAUX"; exec > >(tee -a "$JOURNAUX/installation.log") 2>&1; fi

NOUV=$(version "$ICI/outils/commun.py")
ANC=$(version "$RACINE/outils/commun.py"); ANC1=$(version /opt/librenms/scripts/facade_temps_reel.py)
L=$(cle LIBRENMS_DIR || true); L=${LIBRENMS_DIR:-${L:-/opt/librenms}}
PUBLIC=$L/html/supervision
if [ -n "$ANC" ]; then MODE="mise à jour $ANC -> $NOUV"
elif [ -n "$ANC1" ]; then MODE="migration de la version $ANC1 (scripts dans $L/scripts) vers $NOUV"
else MODE="première installation de la version $NOUV"; fi
echo "====================================================================================="
echo " Supervision Réseau : $MODE"
echo " $(date '+%d/%m/%Y %H:%M') sur $(hostname)$( [ $SIMU -eq 1 ] && echo ' - SIMULATION : rien ne sera modifié')"
echo "====================================================================================="

# ---------------------------------------------------------------------------------------------------
gras "1. Prérequis"
[ -f "$L/.env" ] && [ -d "$L/html" ] || echec "LibreNMS introuvable dans $L (pour un autre dossier : LIBRENMS_DIR=/chemin sudo -E bash $0)"
ok "LibreNMS : $L"
id librenms >/dev/null 2>&1 || echec "compte système « librenms » introuvable"
manque=""
for c in python3 mysql php nginx curl openssl sudo sha256sum; do command -v $c >/dev/null || manque="$manque $c"; done
[ -z "$manque" ] || echec "commandes absentes :$manque (apt install …)"
python3 -c 'import sys; sys.exit(sys.version_info < (3, 9))' || echec "Python 3.9 ou plus requis ($(python3 -V))"
command -v mysqldump >/dev/null || command -v mariadb-dump >/dev/null || info "mysqldump absent : les cartes LibreNMS ne seront pas dans les sauvegardes"
nginx -V 2>&1 | grep -q http_auth_request || echec "module nginx « auth_request » absent : impossible de réserver l'accès aux sessions LibreNMS"
ok "python3, client mysql, php, nginx (auth_request), curl, openssl"

gras "2. Intégrité des fichiers"
if [ $INTEGRITE -eq 0 ]; then
  info "contrôle sauté (--sans-integrite : restauration d'une sauvegarde)"
elif [ -f "$ICI/SHA256SUMS" ]; then
  (cd "$ICI" && sha256sum --quiet -c SHA256SUMS) || echec "fichiers modifiés ou incomplets par rapport à la version publiée (archive abîmée ?)"
  trop=$(cd "$ICI" && for f in $ELEMENTS; do [ -e "$f" ] && find "$f" -type f; done | sed 's@^@./@' | grep -vxF -f <(cut -d' ' -f3- SHA256SUMS) \
         | grep -vE '/__pycache__/|\.pyc$|^\./tests/mots_interdits\.local$|^\./SHA256SUMS$' || true)
  [ -z "$trop" ] || echec "fichiers en trop, absents de la version publiée (reste d'une ancienne copie ?) :
$(echo "$trop" | head -10 | sed 's/^/         /')
         Repartir d'un dossier propre : rm -rf $ICI, puis extraire l'archive à nouveau"
  ok "$(wc -l < "$ICI/SHA256SUMS") fichiers conformes"
else
  info "liste SHA256SUMS absente (copie de travail) : contrôle sauté"
fi

gras "3. Tests automatiques (dossier temporaire, données fictives, rien n'est touché)"
if [ $TESTS -eq 1 ]; then
  bash "$ICI/tests/lancer_tests.sh" --rapide | sed 's/^/ /' || echec "tests en échec (détail ci-dessus) ; pour passer outre : --sans-tests"
else info "sautés (--sans-tests)"; fi

# ---------------------------------------------------------------------------------------------------
gras "4. Configuration ($CONF)"
if [ -f "$CONF" ]; then
  ok "configuration existante conservée"
else
  [ $SIMU -eq 1 ] && info "[simulation] création de la configuration (questions ci-dessous en vrai)" || true
  APP=$(sed -n 's/^APP_URL=//p' "$L/.env" | tr -d '"' | tail -1)
  ORGA="Ma Collectivité - Service informatique"; LOGO=""
  if [ $OUI -eq 0 ] && [ $SIMU -eq 0 ]; then
    echo "   Quelques questions pour créer la configuration (Entrée = valeur proposée ; tout reste modifiable ensuite dans $CONF)."
    read -rp "   Nom de votre organisation (export PDF) [$ORGA] : " r; ORGA=${r:-$ORGA}
    read -rp "   Adresse de LibreNMS (liens vers les équipements) [${APP:-http://$(hostname -f)}] : " r; APP=${r:-${APP:-http://$(hostname -f)}}
    read -rp "   Adresse d'une image PNG pour le logo (facultatif, Entrée = aucun) : " LOGO
  fi
  if [ $SIMU -eq 0 ]; then
    install -d -m 750 -o root -g librenms "$DOSSIER_CONF"
    python3 - "$ICI/config/supervision.conf.exemple" "$CONF.tmp" "$ORGA" "$APP" "$LOGO" "$L" <<'PY'
import re, sys
exemple, sortie, orga, app, logo, librenms = sys.argv[1:7]
t = open(exemple, encoding='utf-8').read()
def poser(cle, val):
    global t
    t = re.sub(rf'(?m)^{cle} *=.*$', lambda _: f'{cle} = {val}'.rstrip(), t, count=1)
poser('ORGANISATION', orga); poser('LIBRENMS_URL', app); poser('LOGO_URL', logo); poser('LIBRENMS_DIR', librenms)
# entités d'exemple remplacées par une seule entité : à adapter ensuite
t = re.sub(r'(?m)^ENTITE = .*\n', '', t)
t = t.replace('# (modifiable ensuite depuis la page : Paramètres > Entités).\n',
              '# (modifiable ensuite depuis la page : Paramètres > Entités).\n# Exemple : ENTITE = Écoles ; ecole ; Groupes scolaires ; i_ecole\nENTITE = Réseau ; . ; Tous les switchs ; site\n')
open(sortie, 'w', encoding='utf-8').write(t)
PY
    chown root:librenms "$CONF.tmp"; chmod 640 "$CONF.tmp"
    mv -f "$CONF.tmp" "$CONF"
    ok "configuration créée"
    info "À compléter ensuite si besoin : entités (lignes ENTITE) : nano $CONF"
  fi
fi

# ---------------------------------------------------------------------------------------------------
gras "5. Sauvegarde avant changement"
if [ $SIMU -eq 0 ] && [ -d "$RACINE/etat" ]; then                 # droits abîmés par une mise à jour d'une version antérieure
  chown -R librenms:librenms "$RACINE/etat"; [ -d "$RACINE/ancienne-version" ] && chmod -R go-rwx "$RACINE/ancienne-version" || true
fi
if [ -n "$ANC" ] && [ $SIMU -eq 0 ]; then
  sudo -u librenms PYTHONDONTWRITEBYTECODE=1 python3 "$RACINE/outils/collecte_switchs.py" --sauvegarde 2>&1 | sed 's/^/   /' || info "sauvegarde impossible (voir ci-dessus) : on continue"
elif [ -n "$ANC1" ]; then
  info "version 1 : ses fichiers sont rangés dans $RACINE/ancienne-version/ (étape 7) ; ses sauvegardes quotidiennes sont reprises"
else info "première installation : rien à sauvegarder"; fi

gras "6. Logiciel ($RACINE)"
fait install -d -m 755 -o root -g root "$RACINE"
for f in $ELEMENTS; do
  [ -e "$ICI/$f" ] || continue
  [ "$ICI" = "$RACINE" ] && continue                                 # relancé depuis le dossier installé : déjà en place
  fait rm -rf "$RACINE/$f"
  fait cp -a "$ICI/$f" "$RACINE/$f"
done
if [ $SIMU -eq 0 ]; then
  # code lisible, jamais modifiable par librenms : seulement les éléments du logiciel, jamais etat/ (librenms y écrit)
  # ni ancienne-version/ (réservé à root)
  chown root:root "$RACINE"; chmod 755 "$RACINE"
  for f in $ELEMENTS; do
    [ -e "$RACINE/$f" ] && { chown -R root:root "$RACINE/$f"; chmod -R u=rwX,go=rX "$RACINE/$f"; } || true
  done
  chmod 755 "$RACINE"/outils/*.py "$RACINE"/outils/*.sh "$RACINE"/outils/wifi/*.py "$RACINE"/*.sh "$RACINE"/securite/*.sh "$RACINE"/https/*.sh 2>/dev/null || true
  install -d -m 750 -o librenms -g librenms "$RACINE/etat"
  install -d -m 750 -o librenms -g librenms "$RACINE/etat/relances"        # demandes de relance de services (page)
  install -d -m 750 -o librenms -g librenms "$RACINE/etat/dns_tests"       # demandes de test DNS (page « Réseaux et DNS »)
  install -d -m 750 -o librenms -g librenms "$RACINE/etat/rafraichir"      # demandes « Rafraîchir les MAC » (page)
  [ -L /var/log/supervision-reseau-relances.log ] && rm -f /var/log/supervision-reseau-relances.log || true
  touch /var/log/supervision-reseau-relances.log; chown root:adm /var/log/supervision-reseau-relances.log 2>/dev/null || true
  chmod 640 /var/log/supervision-reseau-relances.log
  chown -R librenms:librenms "$RACINE/etat"                          # répare aussi une mise à jour faite par une version antérieure
  find "$RACINE/etat" -type f -exec chmod 640 {} +
  [ -d "$RACINE/ancienne-version" ] && chmod -R go-rwx "$RACINE/ancienne-version" || true
  install -d -m 750 -o librenms -g adm "$JOURNAUX" 2>/dev/null || install -d -m 750 -o librenms -g librenms "$JOURNAUX"
  for j in collecte carte; do touch "$JOURNAUX/$j.log"; chown librenms "$JOURNAUX/$j.log"; done
fi
ok "version $NOUV installée (code en lecture seule pour librenms, état dans $RACINE/etat)"

# ---------------------------------------------------------------------------------------------------
gras "7. Reprise de la version 1"
if [ -n "$ANC1" ] || [ -d "$L/html/sw" ] || [ -f "$L/html/sw.html" ]; then
  A=$RACINE/ancienne-version
  fait install -d -m 700 -o root -g root "$A" "$A/scripts" "$A/storage" "$A/cron"
  # mémoires et historiques : repris sous leurs nouveaux noms
  # (les rapports de boucle et bulletins de la version 1 ne sont pas touchés : Rapports Réseau, logiciel séparé, les reprend)
  for p in sw_arp.json:memoire_arp.json sw_dns.json:cache_dns.json switchs_bureau.json:switchs_bureau.json \
           sw_sauvegarde_supprimees:sauvegardes_supprimees; do
    a=${p%%:*}; n=${p##*:}
    if [ -f "$L/storage/$a" ]; then
      [ -f "$RACINE/etat/$n" ] || fait install -m 640 -o librenms -g librenms "$L/storage/$a" "$RACINE/etat/$n"
      fait mv -f "$L/storage/$a" "$A/storage/"; echo "   état repris : $a -> etat/$n"
    fi
  done
  for f in facades.conf sw_actualiser.demande sw_actualiser.verrou; do
    [ -f "$L/storage/$f" ] && fait mv -f "$L/storage/$f" "$A/storage/" && echo "   rangé : storage/$f" || true
  done
  # pages et données publiées
  fait install -d -o librenms -g librenms "$PUBLIC" "$PUBLIC/donnees" "$PUBLIC/sauvegardes"
  if [ -d "$L/html/sw" ]; then
    [ -f "$L/html/sw/parametres.json" ] && [ ! -f "$PUBLIC/donnees/parametres.json" ] && fait cp -a "$L/html/sw/parametres.json" "$PUBLIC/donnees/" && echo "   réglages communs de la page repris" || true
    for l in "$L"/html/sw/logo*.png; do [ -f "$l" ] && [ ! -f "$PUBLIC/logo.png" ] && fait cp "$l" "$PUBLIC/logo.png" && echo "   logo repris : $(basename "$l")"; break; done
    [ -d "$L/html/sw/sauvegarde" ] && fait cp -a "$L/html/sw/sauvegarde/." "$PUBLIC/sauvegardes/" && echo "   sauvegardes quotidiennes reprises" || true
    fait mv -f "$L/html/sw" "$A/html-sw"
  fi
  [ -f "$L/html/sw.html" ] && fait mv -f "$L/html/sw.html" "$A/" || true
  for f in facade_temps_reel.py sw.html sw_actualiser.php carte_switchs_bureau.py trouve_pc.py \
           verifier_installation.py bornes_wifi_ruckus.py creer_services_bornes.py; do
    [ -f "$L/scripts/$f" ] && fait mv -f "$L/scripts/$f" "$A/scripts/" || true
  done
  [ -d "$L/scripts/__pycache__" ] && fait rm -rf "$L/scripts/__pycache__" || true
  # anciennes tâches planifiées : fichier rangé s'il ne contient que les nôtres, sinon lignes mises en commentaire
  for c in /etc/cron.d/*; do
    [ -f "$c" ] && [ "$c" != /etc/cron.d/supervision-reseau ] || continue
    grep -qE 'facade_temps_reel\.py|/opt/librenms/scripts/carte_switchs_bureau\.py' "$c" || continue
    autres=$( { grep -vE '^[[:space:]]*(#|$)|facade_temps_reel\.py|carte_switchs_bureau\.py|^[A-Z_]+=' "$c" || true; } | wc -l)
    if [ "$autres" -eq 0 ]; then fait mv -f "$c" "$A/cron/"; echo "   ancienne tâche planifiée rangée : $c"
    else fait sed -i -E 's@^([^#].*(facade_temps_reel|carte_switchs_bureau)\.py.*)$@# (Supervision Réseau 2 : remplacé par /etc/cron.d/supervision-reseau) \1@' "$c"
         echo "   anciennes lignes mises en commentaire dans $c"; fi
  done
  ok "version 1 reprise ; ses fichiers sont gardés dans $A (à supprimer quand tout fonctionne)"
  if [ -f "$L/scripts/rapport_boucle.py" ] || [ -d "$L/html/rapports-boucle" ]; then
    info "rapports de boucle et bulletins de la version 1 laissés en service : installer ensuite Rapports Réseau, qui les reprend"
  fi
else
  info "aucune version 1 sur ce serveur"
fi

# ---------------------------------------------------------------------------------------------------
gras "8. Page publiée ($PUBLIC -> https://…/supervision/)"
fait install -d -o librenms -g librenms "$PUBLIC" "$PUBLIC/donnees" "$PUBLIC/sauvegardes"
fait install -m 644 -o librenms -g librenms "$RACINE/web/supervision.html" "$PUBLIC/index.html"
# modules de la page (2.9.0) : styles et scripts, remplacés en entier (un ancien module retiré ne reste pas servi)
for d in css js; do
  fait rm -rf "$PUBLIC/$d"
  fait install -d -o librenms -g librenms "$PUBLIC/$d"
  for f in "$RACINE/web/$d"/*; do fait install -m 644 -o librenms -g librenms "$f" "$PUBLIC/$d/"; done
done
LOGO_URL=$(cle LOGO_URL || true)
if [ ! -f "$PUBLIC/logo.png" ] && [ -n "$LOGO_URL" ]; then
  if [ $SIMU -eq 0 ] && curl -fsSL --max-time 30 -o "$PUBLIC/logo.png.tmp" "$LOGO_URL" 2>/dev/null && head -c 8 "$PUBLIC/logo.png.tmp" | grep -q PNG; then
    mv -f "$PUBLIC/logo.png.tmp" "$PUBLIC/logo.png"; ok "logo téléchargé"
  else rm -f "$PUBLIC/logo.png.tmp"; info "logo non téléchargé ($LOGO_URL) : on peut en importer un depuis la page (Paramètres > Apparence)"; fi
fi
fait rm -rf "$PUBLIC/source"
fait install -d -o librenms -g librenms "$PUBLIC/source"
for f in $ELEMENTS; do
  [ -e "$RACINE/$f" ] && fait cp -a "$RACINE/$f" "$PUBLIC/source/" || true
done
[ -f "$ICI/../supervision-reseau-$NOUV.tar.gz" ] && fait cp "$ICI/../supervision-reseau-$NOUV.tar.gz" "$PUBLIC/source/" || true
fait chown -R librenms:librenms "$PUBLIC"
if [ -d "$L/.git" ] && [ $SIMU -eq 0 ]; then                       # validate.php : fichiers ajoutés ignorés par git
  EX=$L/.git/info/exclude
  sed -i -E '/^(html\/sw\.html|html\/sw\/|scripts\/sw\.html|scripts\/sw_actualiser\.php)$/d' "$EX" 2>/dev/null || true
  ls "$L"/scripts/*.py >/dev/null 2>&1 || sed -i -E '/^scripts\/\*\.py$/d' "$EX" 2>/dev/null || true
  grep -qxF 'html/supervision/' "$EX" 2>/dev/null || echo 'html/supervision/' >> "$EX"
fi
ok "page, code source et guide publiés"

gras "9. Tâches planifiées et journaux"
fait install -m 644 -o root -g root "$RACINE/systeme/cron-supervision-reseau" /etc/cron.d/supervision-reseau
[ -d /etc/logrotate.d ] && fait install -m 644 -o root -g root "$RACINE/systeme/logrotate-supervision-reseau" /etc/logrotate.d/supervision-reseau || true
ok "/etc/cron.d/supervision-reseau (collecte toutes les 5 min, carte des switchs de bureau le lundi) ; journaux : $JOURNAUX"
fait install -m 755 -o root -g root "$RACINE/outils/mettre_a_jour.sh" /usr/local/sbin/supervision-maj
ok "commande de mise à jour : sudo supervision-maj supervision-reseau-X.Y.Z.tar.gz"

gras "10. nginx : accès réservé aux sessions LibreNMS, rôle administrateur, en-têtes de sécurité"
if [ $NGINX -eq 0 ]; then info "sauté (--sans-nginx) : la page reste inaccessible tant que le bloc nginx n'est pas posé"
elif [ $SIMU -eq 1 ]; then echo "   [simulation] bash securite/durcir_nginx.sh"
else bash "$RACINE/securite/durcir_nginx.sh" | sed 's/^/ /' || echec "nginx non modifié (détail ci-dessus)"; fi

gras "11. Compte de base de données à droits limités"
if [ -f "$DOSSIER_CONF/base.conf" ]; then ok "déjà en place (nouveau mot de passe : bash $RACINE/securite/creer_compte_base.sh)"
elif [ $COMPTE -eq 0 ]; then info "sauté (--sans-compte) : les outils utilisent le compte de LibreNMS"
elif [ $SIMU -eq 1 ]; then echo "   [simulation] bash securite/creer_compte_base.sh"
else bash "$RACINE/securite/creer_compte_base.sh" | sed 's/^/ /' || info "compte non créé (détail ci-dessus) : les outils utilisent le compte de LibreNMS"; fi

[ $SIMU -eq 1 ] && { echo; echo "Simulation terminée : rien n'a été modifié."; exit 0; } || true

gras "12. Première collecte"
if sudo -u librenms PYTHONDONTWRITEBYTECODE=1 python3 "$RACINE/outils/collecte_switchs.py" --tous --ssl --poe --attendre >> "$JOURNAUX/collecte.log" 2>&1; then
  ok "$(python3 -c "import json;print(len(json.load(open('$PUBLIC/donnees/index.json'))['switchs']))" 2>/dev/null || echo '?') switchs collectés"
else
  info "collecte en erreur : voir $JOURNAUX/collecte.log (ou lancer : sudo -u librenms $RACINE/outils/collecte_switchs.py --tous)"
fi

gras "13. Contrôle de l'installation"
sudo -u librenms PYTHONDONTWRITEBYTECODE=1 python3 "$RACINE/outils/controle_installation.py" > /tmp/supervision-controle.txt 2>&1 || true
awk '/\[!!\]/{print " " $0; s=1; next} s && /->/{print " " $0} {s=0}' /tmp/supervision-controle.txt
grep -E 'CONFORME' /tmp/supervision-controle.txt | sed 's/^ */   /'
cat /tmp/supervision-controle.txt >> "$JOURNAUX/installation.log"; rm -f /tmp/supervision-controle.txt

NOM=$(sed -n 's/^APP_URL=//p' "$L/.env" | tr -d '"' | tail -1); NOM=${NOM%/}
echo
echo "====================================================================================="
echo " Supervision Réseau $NOUV installé."
echo " Ouvrir : ${NOM:-https://<serveur LibreNMS>}/supervision/   (connecté à LibreNMS)"
echo " Configuration : $CONF       Contrôle : sudo -u librenms $RACINE/outils/controle_installation.py"
echo " Guide : ${NOM:-https://<serveur>}/supervision/source/docs/guide.html"
echo " Prochaine mise à jour : sudo supervision-maj supervision-reseau-X.Y.Z.tar.gz"
echo "====================================================================================="
