# Guide de Supervision Réseau

Utilisation, configuration, sécurité, sauvegarde et dépannage. Pour l'installation : [INSTALLATION.md](INSTALLATION.md).

Sommaire : [1. La page](#1-la-page) · [2. Les outils](#2-les-outils) · [3. Configuration](#3-configuration) ·
[4. Accès et sécurité](#4-accès-et-sécurité) · [5. Sauvegarde et restauration](#5-sauvegarde-et-restauration) ·
[6. Emplacements](#6-emplacements) · [7. Mises à jour du serveur et de LibreNMS](#7-mises-à-jour-du-serveur-et-de-librenms) ·
[8. Dépannage](#8-dépannage) · [9. Tests et contributions](#9-tests-et-contributions)

---

## 1. La page

Adresse : `https://<serveur LibreNMS>/supervision/` (session LibreNMS obligatoire). Les données sont recalculées toutes les
5 minutes, au rythme des relevés LibreNMS ; la page se recharge toute seule.

**Accueil** — une carte par entité (lignes `ENTITE` de la configuration) avec le nombre de switchs, le taux de ports actifs,
les switchs injoignables, les ports en erreur et les coupures sur 24 h. Les tuiles du haut sont cliquables : elles listent les
switchs ou les ports concernés.

**Façade d'un switch** — clic sur un switch. Ports cuivre et cages optiques comme sur l'appareil (un dessin par membre de pile),
couleur selon la vitesse, voyants d'activité, voisins LLDP/CDP, ports en erreur, switch de bureau suspecté. Survol d'un port :
résumé ; clic : fiche détaillée (appareils branchés, VLAN, graphe de trafic LibreNMS). Le tableau en dessous liste tous les ports.
Le style de la façade suit la marque détectée d'après LibreNMS ; il se change modèle par modèle (Paramètres > Façades).

**Recherche** — nom de switch, nom de poste, IP, adresse MAC (même partielle) : indique le switch et le port. Si un poste
n'est pas trouvé : `sudo -u librenms /opt/supervision-reseau/outils/recherche_appareil.py <nom | IP | MAC>` explique à quelle
étape la chaîne s'interrompt (DNS, tables ARP, tables MAC).

**Ports libres** — tuile de l'accueil : les ports de façade inactifs depuis 30 ou 90 jours (boutons du détail), ou jamais vus
actifs, sans voisin réseau, par switch et par entité. Sur un switch : tuile et bouton « Repérer les ports libres » (les autres
ports s'estompent), filtre « Libres » de la liste, durée d'inactivité au survol. LibreNMS ne connaît le dernier changement
d'état d'un port que depuis le dernier démarrage du switch ; la collecte garde donc sa propre mémoire
(`etat/activite_ports.json`), amorcée au premier passage avec le journal des événements de LibreNMS : les durées s'affinent
avec le temps (« au moins … » pour un port jamais vu actif). Vérifier la description d'un port avant de le réattribuer.

**Coupures** — un port qui passe à « down » compte une coupure ; les postes éteints ou mis en veille en font beaucoup, sans
gravité : ils restent comptés en gris. Sont signalés en orange les **ports à surveiller** : liaison ou port critique coupé
(voisin réseau, optique, 10G ou description listée dans `MOTS_CRITIQUES`) ou port coupé 3 fois et plus en 24 h. Sur la page
d'un switch, « Repérer les ports à surveiller » (ou un clic sur les tuiles coupures, erreurs, ports chargés) estompe les
autres ports et cercle d'orange ceux à surveiller (coupures, erreurs, charge ≥ 70 %, switch de bureau, PoE en défaut).

**Fiche d'intervention** — bouton « Fiche d'intervention (PDF) » dans l'en-tête de la page d'un switch (paysage si la façade est très large) : une fiche A4 à imprimer
ou à enregistrer en PDF avant de partir sur place (identité du switch, façade, points d'attention, liaisons, ports libres, tous
les ports avec une colonne « Vérifié / note », zone de notes). Elle contient des adresses du réseau : document interne.

**Ports mixtes** — sur les ProCurve 2810, 2510G, 2910al, 2900 et 3500yl, les 4 derniers ports cuivre ont aussi une cage SFP
(un seul des deux sert). La façade dessine les cages à droite ; le côté en service est lu en SNMP (MAU-MIB) toutes les 15
minutes, l'autre est grisé : « F » = la fibre sert, « C » = le cuivre sert, « ? » = pas encore lu (port éteint depuis la mise
en service, ou MIB non fournie).

**Réseaux et DNS** — Paramètres > Réseaux et DNS (ou `/supervision/?dns=`). Pour les réseaux d'un autre domaine de la
collectivité, le DNS du serveur ne connaît pas toujours les noms des postes (il répond par un nom fabriqué avec l'adresse, ou
rien). La page liste les sous-réseaux découverts, avec le nombre d'appareils et la part qui a un vrai nom. Déclarer ses serveurs
DNS (adresse et libellé), puis « Tester » un réseau : chaque DNS est interrogé sur quelques adresses du réseau (résultat dans
la minute) et le meilleur est proposé ; « Valider » (attribue le DNS conseillé et clôt le test, qui se replie) ou « Clore sans changer » ; chaque changement est enregistré aussitôt. Les noms suivent au fil des collectes. Chaque DNS peut avoir jusqu'à 3 réplicas,
interrogés si le premier ne répond pas. « Modifier » change le libellé, l'adresse ou les réplicas d'un serveur (les réseaux attribués suivent) ; « Vérifier les
serveurs » interroge chaque serveur et ses réplicas et affiche, adresse par adresse, le temps de réponse. Les colonnes du tableau
des réseaux se trient d'un clic (réseau, appareils, noms, DNS…). ✗ rouge à côté d'un réseau : aucun DNS n'a répondu (test, ou DNS attribué au dernier
passage) ; ? orange : les DNS répondent mais ne connaissent pas les noms. Réservé aux
administrateurs LibreNMS ; questions de nom (PTR) en lecture seule, vers les DNS déclarés seulement. Les noms fabriqués avec
l'adresse IP ne sont jamais affichés.

Les **appareils branchés** sont reconnus avec un niveau de preuve (manuel, certain, sûr, probable, à vérifier, inconnu), affiché
sous leur nom. Pour rendre « certains » les postes d'un parc, valider ses conventions de nommage dans **Paramètres › Appareils** (la
page propose les formes de noms détectées) ; un appareil précis se corrige avec **Modifier** (type et nom), dans les listes des
vignettes ou la fiche de son port. Contrôle en lecture seule : `sudo -u librenms python3 /opt/supervision-reseau/outils/verifier_types.py`.

**Mettre à jour** : copier l'archive sur le serveur, puis `sudo supervision-maj supervision-reseau-X.Y.Z.tar.gz` (ajouter l'empreinte
SHA256 en second argument pour la contrôler). Configuration, réglages et corrections sont gardés ; une sauvegarde est faite avant.

Les **bornes Wi-Fi** suivies en ping par LibreNMS ont leur vignette : bornes hors ligne, depuis quand, switch et port où elles
sont branchées, état et PoE du port, et la piste la plus probable. Dans LibreNMS, donner le type « wireless » aux bornes
ajoutées en ping seul (Équipement › Modifier › Type). Pour vérifier que tout remonte :
`sudo -u librenms python3 /opt/supervision-reseau/outils/verifier_remontees.py --tout`.

La **carte des liaisons** (bouton « Carte ») dessine les switchs et leurs liens LLDP/CDP : couleur selon la vitesse, pointillés
pour un lien coupé, rose pour un lien chargé ou en erreur. Glisser un switch le place (position gardée), « Réorganiser »
recalcule la disposition. Les **ports lents** (10 Mb/s, ou 100 Mb/s sur un port Gigabit) sont repérés sans alerte, avec un
verdict « C'est normal » ou « À vérifier » sur chaque port. Une **alimentation unique** voulue se valide sur la page du switch
(« C'est voulu ») ou pour tout un modèle ; une vraie panne reste toujours signalée.

Les **vignettes** du haut de l'accueil se choisissent en mode « Organiser » : glisser pour les ranger, × pour en retirer une,
« Ajouter une vignette » pour la santé des composants, les firmwares, les switchs de bureau, les imprimantes, ordinateurs,
téléphones, caméras ou bornes Wi-Fi. La santé des composants vient des capteurs de LibreNMS (module « sensors » de la
découverte) : si un switch n'en a aucun, sa page le dit.

Sous les entités, le **tableau de bord** accueille des widgets : « Ajouter un widget » ouvre la liste, la poignée (six points)
déplace un widget, le bouton réglages le personnalise (données, taille, couleurs jusqu'au cadre). Le premier, « Volume de
données », trace le débit total relevé à chaque collecte : son historique se constitue à partir de l'installation (un point
toutes les 5 minutes, 7 jours gardés). « Ports d'accès » ne compte pas les liaisons entre équipements : c'est le volume
réellement échangé par les appareils.

Les adresses MAC vues sur les ports (donc les noms des appareils branchés) ne sont relues par LibreNMS qu'à chaque découverte,
toutes les 6 heures. Un administrateur peut les relire tout de suite : bouton « Rafraîchir les MAC » sur la page d'un switch,
ou, sur l'accueil, « Rafraîchir les MAC » puis cocher les switchs voulus. La tâche planifiée lance dans la minute la découverte
LibreNMS des tables MAC de ces switchs (4 à la fois) puis des tables ARP des pare-feu et cœurs, et la page se recharge seule à la
fin (compter 1 à 2 minutes pour un switch). L'heure du dernier relevé est affichée en haut à droite. « Organiser » range les
entités et les switchs par glisser-déposer.

**Commandes** — aide-mémoire du modèle (Comware, ProCurve / Aruba OS-Switch, Aruba CX) : consulter, gérer un port, VLAN,
PoE, enregistrer, avec le vrai nom de port ; à copier dans la session SSH ou console (la page n'envoie rien au switch). La fiche d'un port affiche ses commandes, la fiche
d'intervention les imprime.

**Vérifier une nouvelle version avant de l'installer** — archive extraite dans `/tmp` :
`sudo -u librenms python3 /tmp/supervision-reseau/outils/verifier_facades.py`. La collecte de la nouvelle version tourne sur la
base LibreNMS (lecture seule) dans un dossier temporaire ; chaque switch est comparé à la forme physique de son modèle
(ports cuivre et cages d'après le nom, ou table `FORMATS` pour les ProCurve/Aruba) et à la page publiée. `OK` = conforme,
`!` = écart à regarder, `~` = différence avec la page actuelle. Rapport complet : `/tmp/verification-facades.txt`.

**Ports à surveiller** — sur la page d'un switch, trois boutons séparés : « Coupures » (orange), « Erreurs » (rouge),
« Autres alertes » (jaune : charge ≥ 70 %, switch de bureau, PoE en défaut), chacun avec son nombre.

**Vue par VLAN** — bouton « VLAN » à côté d'« Exporter » : la liste de tous les VLAN (numéro, nom, nombre de switchs, de ports
d'accès et de liaisons), filtrable par numéro ou par nom. Un VLAN ouvert : par entité puis par switch, ses **ports d'accès**
(VLAN non tagué d'un port de poste ; pastille verte = actif, rouge = désactivé) et les **liaisons** qui le transportent (tagué,
ou VLAN natif d'une liaison), avec le switch d'en face ; un clic ouvre le port sur la façade. Taper « vlan 30 » ou un morceau
du nom d'un VLAN dans la recherche de l'accueil le propose aussi, et chaque VLAN de la fiche d'un port mène à sa vue. Adresse
directe : `/supervision/?vlan=30`. Seuls les ports de façade sont listés (pas les agrégats de liens eux-mêmes).

**PoE** — un petit éclair jaune en bas à droite d'un port : il alimente un appareil (téléphone, borne Wi-Fi, caméra…) ;
rouge : défaut PoE (appareil refusé, surcharge). Survol : état PoE ; filtre « PoE » de la liste ; tuile du nombre de ports
alimentés. LibreNMS ne relève pas le PoE port par port pour toutes les marques : la collecte lit elle-même, toutes les
15 minutes, la table PoE standard des switchs (POWER-ETHERNET-MIB) par LibreNMS lui-même (`lnms snmp:walk`, avec ses réglages
SNMP), en lecture seule (`POE = non` dans la configuration pour s'en passer). Relevé immédiat et détail d'un switch :
`collecte_switchs.py --poe` et `collecte_switchs.py --poe <switch>`.

**Bouton « i » — État des services** : tout ce dont LibreNMS et la supervision ont besoin, avec un bouton de couleur par
élément (vert : en service, orange : à surveiller, rouge : arrêté ou en panne, gris : non vérifiable). Les services facultatifs
absents du serveur ne sont pas affichés ; pour chaque service, la version de son paquet (mise à jour d'elle-même avec apt). La pastille du bouton
reprend le plus mauvais état ; elle devient rouge si la collecte elle-même ne tourne plus. Un clic sur un bouton d'état montre
la commande à lancer (en root) pour vérifier ou relancer. Contrôlé par la collecte toutes les 5 minutes, en lecture seule :

| Groupe | Éléments |
|---|---|
| Serveur | nginx, PHP-FPM, MariaDB, cron (indispensables) ; rrdcached, Redis, syslog, snmpd (s'ils sont installés) |
| LibreNMS | relevés en retard, découvertes, nœuds de relevé, planificateur, fichier cron |
| Supervision Réseau | collecte, relevé PoE, sauvegarde, carte des switchs de bureau, certificat HTTPS, compte de base |
| Rapports Réseau | détection des boucles, bulletins (s'il est installé) |
| Système | place disque (système, graphes, base), mémoire, charge, redémarrage en attente |

**Relancer un service arrêté** (administrateurs LibreNMS) : bouton « ↻ Relancer » à côté d'un service arrêté, deux clics
(le second confirme). La page ne fait que déposer une demande ; la tâche planifiée `outils/relancer_services.py`, en root,
la vérifie (liste fermée : nginx, PHP-FPM, MariaDB/MySQL, rrdcached, Redis, syslog-ng/rsyslog, snmpd, `librenms`,
`librenms-scheduler.timer` ; jamais cron, dont dépend la relance elle-même ; service présent sur le serveur ; une relance par
service toutes les 10 minutes) puis l'exécute dans la minute. Chaque relance porte un identifiant `R-AAAAMMJJ-HHMMSS-xxxx`
et est notée dans `/var/log/supervision-reseau-relances.log` (root:adm), dans le journal système
(`journalctl -t supervision-reseau`) et dans « Dernières relances » de la fenêtre (avec l'adresse du poste qui l'a demandée).
`relancer_services.py --liste` affiche les dernières. `RELANCE_SERVICES = non` dans la configuration masque le bouton et
refuse les demandes. Si cron est arrêté, ni la collecte ni la relance ne tournent : le relancer à la main (`sudo systemctl
restart cron`).

**Bouton ⟳ « Mettre à jour »** — relance une collecte tout de suite (moins de 2 minutes) au lieu d'attendre les 5 minutes.

**Exporter** — Excel (synthèse par entité, switchs, ports), CSV (ports) ou PDF (rapport A4 avec points d'attention), pour
toutes les entités ou une seule. Fabriqué dans le navigateur.

**Mode TV** — écran de supervision plein écran, rafraîchi toutes les 30 secondes. Une coupure sur un port **critique**
(voisin réseau LLDP/CDP, port optique, lien 10G, ou description contenant un mot de `MOTS_CRITIQUES`) ouvre une alerte, rangée
après 5 minutes dans l'encart « Alertes » ; une coupure sur un port de poste est comptée sans alerte. Adresse directe pour un
écran : `/supervision/?tv=1` (`?tv=tout` : alerte pour tous les ports ; touche T : alerte d'essai).

**Paramètres** (roue dentée) :

| Onglet | Rôle |
|---|---|
| Apparence | titre et description de l'en-tête (`{n}` = nombre de switchs), logo, fond d'écran (le thème clair ou sombre se change avec la lune, en haut à droite) |
| Actualisation | fréquence de rechargement de la page et du mode TV |
| Façades | marque et style détectés par modèle, style imposé |
| Entités | icône de chaque entité, choisie dans un catalogue de 30 icônes |
| Vérifier les fichiers | contrôle, depuis le navigateur, des fichiers publiés et de la protection d'accès |
| Sécurité HTTPS | certificat, protocoles, redirection, en-têtes, réglages LibreNMS (contrôle refait chaque heure) |
| Enregistrement | réglages communs à tous les postes et à la TV (administrateurs), fichier de réglages |
| Sauvegarde | les 7 sauvegardes quotidiennes, à télécharger ; suppression (administrateurs) |

Les réglages sont gardés par chaque navigateur ; un administrateur LibreNMS peut les enregistrer sur le serveur pour tous.

## 2. Les outils

Tous dans `/opt/supervision-reseau/outils/`, lancés par les tâches planifiées avec le compte `librenms`. À la main :
`sudo -u librenms /opt/supervision-reseau/outils/<outil>`.

| Outil | Rôle | Quand |
|---|---|---|
| `collecte_switchs.py --tous` | données de la page (façades, accueil, recherche), contrôle HTTPS, sauvegarde quotidienne | toutes les 5 min |
| `collecte_switchs.py --si-demande` | collecte immédiate après un clic sur ⟳ | chaque minute (ne fait rien sans clic) |
| `collecte_switchs.py --sauvegarde` | refait la sauvegarde du jour | à la main |
| `collecte_switchs.py --poe [switch]` | relevé PoE immédiat ; avec un switch : état PoE de ses ports | toutes les 15 min (avec la collecte) |
| `carte_switchs_bureau.py` | carte LibreNMS « Switchs de bureau - par site » (`--apercu` : liste sans rien modifier) | lundi 7 h 40 |
| `recherche_appareil.py` | diagnostic de la recherche d'un poste | à la main |
| `controle_installation.py` | contrôle complet de l'installation, verdict CONFORME / NON CONFORME | à la main |
| `bilan_serveur.sh` (root) | bilan du serveur : système, services, validate.php, relevés, HTTPS, puis contrôle | après des mises à jour |
| `wifi/ajout_bornes_ruckus.py`, `wifi/services_bornes.py` (root) | bornes Wi-Fi Ruckus dans LibreNMS (facultatif) | à la main |

Journaux : `/var/log/supervision-reseau/` (`collecte.log`, `carte.log`, `installation.log`), avec rotation hebdomadaire.

La détection des boucles et les bulletins par mail sont un logiciel séparé, **Rapports Réseau**. Installé sur le même
serveur, il lit la liste des switchs de bureau écrite par `carte_switchs_bureau.py` (`etat/switchs_bureau.json`).

## 3. Configuration

Fichier unique : `/etc/supervision-reseau/supervision.conf` (root:librenms, 640). Exemple commenté :
[config/supervision.conf.exemple](../config/supervision.conf.exemple). Les changements sont pris en compte au passage suivant
des outils, sans rien redémarrer.

| Clé | Rôle | Par défaut |
|---|---|---|
| `ORGANISATION` | nom affiché dans l'export PDF | Supervision Réseau |
| `LOGO_URL` | image PNG téléchargée par l'installateur (logo de la page) | aucun |
| `LIBRENMS_DIR` | dossier de LibreNMS | /opt/librenms |
| `LIBRENMS_URL` | adresse de LibreNMS dans les liens vers les équipements | APP_URL du .env |
| `SERVEUR_IP`, `SERVEUR_NOMS` | adresse et noms du serveur (certificat HTTPS) | détectés |
| `ENTITE` (une ligne par entité) | nom court ; motif sur le nom du switch ; nom complet ; icône | une entité « Réseau » |
| `MOTS_CRITIQUES` | mots de description qui rendent un port critique (alerte du mode TV) | interco, liaison, uplink, serveur, borne, caméra… |
| `VOISINS_NON_RESEAU` | début du nom des voisins LLDP qui ne sont pas des équipements réseau | mitel, axis, sep, linux… |
| `RELANCE_SERVICES` | relance des services arrêtés depuis la page (administrateurs) | oui |
| `POE`, `POE_MINUTES` | relevé PoE des ports en SNMP (lecture seule) ; intervalle en minutes | oui ; 15 |
| `WIFI_CONTROLEUR`, `WIFI_GROUPE`, `WIFI_BORNES_NAT` | outils Wi-Fi Ruckus | — |

## 4. Accès et sécurité

**Ce qui est protégé.** Tout ce qui est sous `/supervision/` (page, données, sauvegardes, code source) n'est servi
qu'aux utilisateurs connectés à LibreNMS : nginx demande à LibreNMS, à chaque requête, si la session est valide (module
`auth_request`) ; sinon il renvoie vers `/login`. Sans protection, ces fichiers révéleraient la topologie et les postes.

**Bloc nginx.** Posé par `securite/durcir_nginx.sh` dans le site nginx de LibreNMS, entre deux lignes
`# >>> Supervision Réseau` et `# <<< Supervision Réseau` (ne rien modifier entre elles : le prochain passage les remplace).
Copie du site avant modification (`/root/nginx-librenms.avant-supervision`), `nginx -t`, retour arrière automatique en cas
d'erreur ; `bash securite/durcir_nginx.sh --annuler` revient à la copie.

| Adresse | Qui | Rôle |
|---|---|---|
| `/supervision/` | toute session LibreNMS | page, données, sauvegardes, code source ; en-têtes de sécurité |
| `/supervision/action` | toute session, POST | bouton « Mettre à jour » |
| `/supervision/admin` | administrateurs LibreNMS, POST | supprimer une sauvegarde, réglages communs, demander la relance d'un service |
| `/sw.html`, `/sw/` | — | anciennes adresses (version 1) renvoyées vers `/supervision/` |

**Rôle administrateur.** Pour `/supervision/admin`, nginx interroge la page des réglages de LibreNMS avec la session du
navigateur (401 sans session, 403 sans le droit `settings.view`, 200 pour un administrateur) ; seulement alors il transmet à
`actions.php` le paramètre `SUPERVISION_ROLE=admin`, qu'un navigateur ne peut pas fournir lui-même. Les droits restent ceux de
LibreNMS : un compte passé administrateur dans LibreNMS a aussitôt accès aux actions réservées.

**`web/actions.php`** n'exécute aucune commande. Le nom d'une sauvegarde à supprimer doit correspondre exactement au modèle
`supervision-reseau-sauvegarde-AAAA-MM-JJ.tar.gz` ; les réglages communs sont filtrés (liste fermée de clés, nombres bornés,
textes sans caractères de contrôle, images seulement locales, 6 Mo au plus). L'en-tête `X-Requested-With: SupervisionReseau`
exigé empêche une autre page web de déclencher une action à votre place.

**En-têtes de sécurité.** `Content-Security-Policy` (la page ne peut charger ni contacter aucun autre serveur), `nosniff`,
`X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`. **Limitation de débit** : 20 demandes par minute et par poste
sur les boutons (`/etc/nginx/conf.d/supervision-reseau.conf`).

**Compte de base de données `supervision`** (`securite/creer_compte_base.sh`) : lecture de la base LibreNMS, écriture des
3 tables des cartes personnalisées ; rien d'autre (une modification
d'équipement est refusée, ce que vérifie le contrôle). Mot de passe tiré au hasard, jamais affiché, rangé dans
`/etc/supervision-reseau/base.conf` (root:librenms, 640), jamais sauvegardé. Sans ce fichier, les outils utilisent le compte de
LibreNMS (`--annuler` pour revenir à cette situation). Les outils Wi-Fi, qui ajoutent des équipements, utilisent le compte de
LibreNMS.

**Relance des services.** Seul élément qui tourne en root : `outils/relancer_services.py` (tâche planifiée), qui ne lit que
de petits fichiers de demande (jamais à travers un lien symbolique), n'accepte qu'une liste fermée de services, et écrit son
journal hors des dossiers du compte librenms. Un compte librenms compromis pourrait au pire demander la relance de ces services,
au plus une fois toutes les 10 minutes chacun. `RELANCE_SERVICES = non` supprime cette possibilité.

**Le logiciel lui-même** est en lecture seule pour le compte `librenms` (propriétaire root) : un outil compromis ne peut pas se
modifier. Son intégrité est vérifiée par le contrôle (empreintes SHA-256 de tous les fichiers).

**Données.** Aucune donnée ne sort du serveur. Aucun service extérieur, aucune bibliothèque chargée depuis Internet.

**SNMP (PoE).** Seule requête vers les switchs : une lecture SNMP de la table PoE standard, faite par LibreNMS
(`lnms snmp:walk`) avec ses propres réglages ; Supervision Réseau ne connaît pas les identifiants SNMP et n'écrit rien sur
les switchs. `POE = non` supprime ce relevé.

## 5. Sauvegarde et restauration

Chaque jour, la collecte crée une sauvegarde complète dans `/supervision/sauvegardes/` ; les 7 dernières sont gardées,
téléchargeables depuis la page (Paramètres > Sauvegarde). Tout de suite :
`sudo -u librenms /opt/supervision-reseau/outils/collecte_switchs.py --sauvegarde`.

| Dans l'archive | Contenu |
|---|---|
| `logiciel/` | le logiciel tel qu'il était installé, avec son installateur |
| `config/supervision.conf` | la configuration |
| `etat/` | mémoires et historiques (adresses MAC/IP, DNS, switchs de bureau) |
| `public/` | réglages communs de la page, logo |
| `systeme/` | copies de référence : tâches planifiées, nginx, rotation des journaux, certificats publics |
| `base/cartes_librenms.sql` | cartes personnalisées de LibreNMS |
| `restaurer.sh`, `LISEZMOI.txt` | restauration en une commande, contenu et exclusions |

Jamais dans l'archive : clés privées, compte de base de données. Les archives restent sur le serveur :
en télécharger une régulièrement, ou inclure `/opt/librenms/html/supervision/sauvegardes/` dans la sauvegarde habituelle.

**Restaurer** (sur ce serveur ou un autre LibreNMS, en root) :

```bash
tar xzf supervision-reseau-sauvegarde-AAAA-MM-JJ.tar.gz
sudo bash supervision-reseau-sauvegarde/restaurer.sh              # --cartes : réimporte aussi les cartes (même base LibreNMS)
```

La configuration en place est conservée si elle existe ; sinon celle de la sauvegarde est reprise. L'installateur de la sauvegarde refait ensuite tâches planifiées, nginx et compte de base, et termine par le contrôle.

## 6. Emplacements

| Emplacement | Contenu | Propriétaire |
|---|---|---|
| `/opt/supervision-reseau/` | logiciel (outils, page, scripts de sécurité, documentation, tests) | root, lecture seule pour librenms |
| `/opt/supervision-reseau/etat/` | `memoire_arp.json` (MAC → IP, 30 jours), `cache_dns.json`, `switchs_bureau.json`, `activite_ports.json` (ports libres), `poe.json` (PoE), verrou et demande de collecte | librenms |
| `/opt/supervision-reseau/ancienne-version/` | fichiers de la version 1, après migration (à supprimer quand tout fonctionne) | root |
| `/etc/supervision-reseau/supervision.conf` | configuration | root:librenms 640 |
| `/etc/supervision-reseau/base.conf` | compte de base de données à droits limités | root:librenms 640 |
| `<LibreNMS>/html/supervision/` | page (`index.html`), `donnees/`, `sauvegardes/`, `source/`, `logo.png` | librenms |
| `/etc/cron.d/supervision-reseau` | tâches planifiées | root |
| `/etc/logrotate.d/supervision-reseau`, `/var/log/supervision-reseau/` | journaux | root / librenms |
| `/etc/nginx/conf.d/supervision-reseau.conf` | zone de limitation de débit | root |

## 7. Mises à jour du serveur et de LibreNMS

**Après des mises à jour du système (apt)** : `sudo bash /opt/supervision-reseau/outils/bilan_serveur.sh` — noyau,
redémarrage en attente, services, `validate.php`, relevés les plus lents, erreurs récentes, droits, HTTPS, puis contrôle de
Supervision Réseau ; verdict « TOUT EST BON ».

**Après une mise à jour de LibreNMS** : rien n'est perdu (Supervision Réseau est hors du dépôt git de LibreNMS ; seul
`html/supervision/` y est, déclaré dans `.git/info/exclude`). Lancer le contrôle : il refait les tests d'accès et vérifie que
les deux pages de LibreNMS utilisées par nginx existent toujours. Si l'une change (réponse 500) :

- session : `sudo -u librenms php /opt/librenms/artisan route:list --path=ajax/search`, puis corriger `REQUEST_URI` /
  `QUERY_STRING` de `/_supervision_session` dans `securite/nginx-supervision.conf` ;
- rôle administrateur : vérifier que `app/Http/Controllers/SettingsController.php` exige toujours `settings.view` ; sinon
  `sudo -u librenms php /opt/librenms/artisan route:list -v --method=GET | grep -B1 Authorize`, choisir une page GET simple
  réservée aux administrateurs et la mettre dans `REQUEST_URI` de `/_supervision_admin` ;

puis relancer `sudo bash securite/durcir_nginx.sh` (depuis le dossier du logiciel), et proposer la correction sur le dépôt.

## 8. Dépannage

Premier réflexe : `sudo -u librenms /opt/supervision-reseau/outils/controle_installation.py`.

| Symptôme | Que faire |
|---|---|
| Page inchangée après une mise à jour | Ctrl+F5 (le navigateur garde l'ancienne page en cache) |
| « Liste des switchs introuvable » | Attendre 5 min ou cliquer ⟳ ; sinon `/var/log/supervision-reseau/collecte.log` |
| Un poste n'est pas trouvé | `recherche_appareil.py <nom | IP | MAC>` : indique l'étape qui bloque ; les IP sont mémorisées 30 jours |
| Façade d'une mauvaise marque ou mal découpée | Paramètres > Façades : imposer le style ; si les ports sont mal placés, ouvrir un ticket avec les noms d'interfaces (`ifName`) du modèle |
| « Mettre à jour » ne revient pas | Ligne `--si-demande` dans `/etc/cron.d/supervision-reseau` ; journal `collecte.log` |
| « Réservé aux administrateurs LibreNMS » | Normal pour un compte non administrateur ; sinon vérifier son rôle dans LibreNMS |
| « Trop de demandes » (429) | Attendre une minute ; en usage normal, augmenter `rate=` dans `/etc/nginx/conf.d/supervision-reseau.conf` |
| Erreur « Content Security Policy » (F12 > Console) | La page tente de charger une ressource extérieure : la déposer sur le serveur ou l'importer dans Paramètres > Apparence |
| « Access denied » / « command denied » dans un journal | Le compte `supervision` n'a pas ce droit : relancer `securite/creer_compte_base.sh` ; en attendant, `--annuler` rend le compte de LibreNMS aux outils |
| Pas de sauvegarde du jour | Supprimée depuis la page (pas recréée avant le lendemain) ; sinon `collecte_switchs.py --sauvegarde` et lire l'erreur |
| Alerte de sécurité du navigateur en HTTPS | Autorité locale pas encore installée sur ce poste, ou adresse non couverte par le certificat (Paramètres > Sécurité HTTPS) |

## 9. Tests et contributions

```bash
bash tests/lancer_tests.sh --rapide     # outils, confidentialité, actions.php (quelques secondes ; lancé par l'installateur)
bash tests/lancer_tests.sh              # en plus, la page dans un navigateur (Playwright + Chromium, poste de développement)
```

Les tests tournent dans un dossier temporaire avec des données fictives contenant des pièges (balises HTML dans les noms) :
ni base de données, ni nginx, ni fichier réel touché. `test_confidentialite.py` refuse toute adresse IP privée, adresse mail
ou mot propre à votre organisation : listez ces mots (noms de serveurs, domaine, sites…) dans `tests/mots_interdits.local`,
un par ligne — fichier jamais publié — avant de proposer une modification.

Règles du dépôt : rien de propre à une organisation dans le code (tout passe par la configuration) ; même numéro de version
dans `outils/commun.py`, `web/js/01-commun.js` (et les liens `?v=` de `web/supervision.html`), `web/actions.php` et
`CHANGELOG.md` ; `docs/guide.html` et `docs/index.html` sont produits par `docs/construire.py` à partir des fichiers Markdown.

Organisation de la page (depuis 2.9.0) : `web/supervision.html` ne contient que la structure ; les styles sont dans
`web/css/supervision.css` et le code dans `web/js/`, un fichier par partie (accueil, façade, export, mode TV, paramètres,
tableau de bord…), chargés dans l'ordre de leur numéro et partageant la même portée. Le démarrage de la page est à la fin du
dernier module. Chaque fichier est appelé avec `?v=<version>`, et nginx demande au navigateur de toujours revalider la page :
après une mise à jour, plus jamais d'ancienne version gardée en cache.
