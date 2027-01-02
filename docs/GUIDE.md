# Guide de LibrePulse

Installer sur un LibreNMS déjà en service : la [notice courte](NOTICE.md) suffit.
Ce guide couvre le reste : installation, reprise des réglages de la 2.10, utilisation de la page, configuration,
sauvegardes et dépannage.
[Comment LibrePulse détecte](DETECTION.md) explique chaque alerte : ce qui est regardé, le seuil, le délai, les limites.
La [fiche technique](FICHE-TECHNIQUE.md) résume versions, droits, flux réseau et fichiers en une page.
La référence technique (en anglais) est dans [install.md](install.md), [engine.md](engine.md),
[data-contract.md](data-contract.md) et [web-interface.md](web-interface.md).

micasama — GPL-3.0-or-later

**Sommaire** : [Avant de commencer](#avant-de-commencer) · [Installer](#installer) · [Vérifier](#vérifier) ·
[Reprendre les réglages de la 2.10](#reprendre-les-réglages-de-la-210) · [Utiliser la page](#utiliser-la-page) ·
[Maintenance LibreNMS](#maintenance-librenms) · [Configuration](#configuration) · [Carte « Switchs de bureau »](#carte--switchs-de-bureau-) ·
[Sauvegardes](#sauvegardes) · [Mettre à jour, désinstaller](#mettre-à-jour-désinstaller) · [Dépannage](#dépannage) ·
[Tests et contributions](#tests-et-contributions)

## Avant de commencer

LibrePulse s'installe **sur le serveur LibreNMS**, à côté de lui, sans modifier son code. Il faut :

- LibreNMS **24.2** ou plus (**24.10** ou plus en plugin), servi par **nginx ou Apache** avec PHP-FPM ;
- **PHP 8.1** ou plus (**8.2** en plugin ; LibreNMS exige lui-même PHP 8.4 depuis la 26.11) ;
- `python3` 3.9 ou plus et le paquet `python3-pymysql` (l'installateur le propose ; aucun paquet pip) ;
- MariaDB 10.6 ou plus, ou MySQL 8.0 ou plus, de préférence sur le même serveur (voir plus bas si la base est ailleurs) ;
- Ubuntu 22.04 ou plus (24.04 en plugin), ou Debian 12 ou plus ;
- pour consulter la page : un navigateur Chromium (Chrome, Edge) ou Firefox récent.

Les versions essayées sont dans [install.md](install.md#minimum-versions). Pour savoir si un serveur est prêt, sans
rien y changer :

```sh
sudo ./install.sh --precheck            # ajouter --plugin pour la version plugin
```

Le logiciel lit la base de LibreNMS toutes les 5 minutes, au rythme de ses relevés : il ne parle à aucun switch. Seul
LibreNMS le fait : pour l'état PoE, les programmes des serveurs et le compteur de pages des imprimantes (`lnms snmp:walk`, lecture
seule, réglages `POE`, `PROGRAMS` et `PAGE_COUNTERS`), pendant une boucle pour quelques ports (`lnms snmp:get`, lecture seule, réglage `LOOP_WATCH`), et quand un
administrateur le demande
(« Rafraîchir les MAC », [Maintenance LibreNMS](#maintenance-librenms)).

## Installer

En root, depuis le dossier du logiciel (dépôt cloné ou archive extraite) :

```sh
sudo ./install.sh
```

L'installateur détecte LibreNMS et son serveur web, puis :

1. vérifie tout ce qui peut l'être avant de toucher au serveur : versions, serveur web, droits, place sur le disque,
   base de LibreNMS ;
2. copie le logiciel dans `/opt/librepulse` (lecture seule) et la commande `/usr/local/bin/librepulse` ;
3. crée la configuration `/etc/librepulse/librepulse.conf` (à partir de `config/librepulse.conf.example`), les
   dossiers `/var/lib/librepulse/` et `/var/log/librepulse/` ;
4. crée un compte de base de données `librepulse`, en lecture seule sur la base LibreNMS. Le mot de passe est tiré au
   hasard et rangé dans `/etc/librepulse/db-account.env` (root:librenms, 640) ; il n'est jamais affiché ;
5. lance une première collecte en affichant son avancement (l'état PoE et la plupart des noms DNS arrivent aux
   passages suivants) ;
6. branche la page sur le serveur web : une ligne `include` dans le bloc nginx de LibreNMS ou une configuration Apache
   `librepulse` ;
7. pose les tâches planifiées `/etc/cron.d/librepulse` et la rotation des journaux, puis affiche l'adresse de la page.

**Si une étape échoue, ou si l'installation est interrompue, le serveur est remis comme il était.** Une version déjà en
place continue de fonctionner. Le détail de l'essai reste dans `/var/log/librepulse-install-failed.log`.

Ouvrez ensuite **`https://<votre serveur LibreNMS>/librepulse/`** en étant connecté à LibreNMS.

### Ou en plugin LibreNMS

```sh
sudo ./install.sh --plugin
```

Même logiciel, même adresse `https://<votre serveur LibreNMS>/librepulse/`, mais la page est servie par LibreNMS
lui-même : aucune configuration nginx ou Apache n'est écrite, et une entrée **Plugins › LibrePulse** apparaît dans le
menu de LibreNMS. Le plugin est ajouté à la manière de LibreNMS (`lnms plugin:add`) : il reste en place après chaque
mise à jour de LibreNMS, et **Plugin Admin** permet de le couper. Ensuite, un simple `sudo ./install.sh` le garde.
Pour revenir à l'autre façon : `sudo ./install.sh --web nginx` (ou `apache`). Détails :
[install.md](install.md#as-a-librenms-plugin).

Options utiles :

| Option | Effet |
|---|---|
| `--librenms DIR` | dossier de LibreNMS (défaut : `/opt/librenms`) |
| `--web nginx` ou `--web apache` | serveur web à configurer (défaut : détecté) |
| `--plugin` | la page en plugin LibreNMS, servie par LibreNMS lui-même (voir ci-dessus) |
| `--precheck` | dit si le serveur est prêt, ne modifie rien |
| `--desk-map`, `--no-desk-map` | active ou coupe la carte « Switchs de bureau » dans LibreNMS (coupée par défaut) |
| `--lang fr` ou `--lang en` | langue de la carte « Switchs de bureau » dans LibreNMS (défaut : celle du système) |
| `--import FICHIER` | charge les réglages exportés d'une 2.10 (voir plus bas) |
| `--no-db-account` | pas de compte propre : le logiciel utilise le compte de LibreNMS (`.env`) |
| `--yes` | aucune question (installe `python3-pymysql` avec apt s'il manque) |
| `--check` | vérifie une installation, ne modifie rien |

**Base de données sur un autre serveur** : l'installateur ne peut pas y créer le compte. Il écrit quand même le mot de
passe dans `/etc/librepulse/db-account.env` ; créez le compte sur le serveur de base en tapant ce mot de passe
vous-même (les commandes SQL sont dans [install.md](install.md#what-changes-in-librenms)), puis relancez
`sudo ./install.sh`.

## Vérifier

```sh
sudo ./install.sh --check
```

Chaque point est contrôlé et affiché : fichiers, droits, tâches planifiées, configuration du serveur web, base
LibreNMS, réponse de la page (une requête sans session doit recevoir `401` ; si le serveur redirige vers HTTPS, le contrôle
suit la redirection et affiche l'adresse réellement testée), journaux des tâches planifiées accessibles en écriture
par l'utilisateur de LibreNMS. Rien n'est modifié.

**Liste des constructeurs (OUI)** : elle relie une adresse MAC à son fabricant, et sert à reconnaître les appareils branchés.
L'installateur dit si elle est vide, mais ne la télécharge pas. Pour la remplir ou la mettre à jour (le serveur doit joindre
`wireshark.org`) :

```sh
sudo -u librenms /opt/librenms/lnms maintenance:fetch-ouis --force
```

Le bouton « Mettre à jour la liste des constructeurs » de [Maintenance LibreNMS](#maintenance-librenms) fait la même chose.

Le contrôle de la base seul, à tout moment :

```sh
sudo -u librenms librepulse check-schema --config /etc/librepulse/librepulse.conf
```

Il dit, fonction par fonction (voisins LLDP/CDP, tables MAC et ARP, VLAN, coupures, PoE…), si la base de LibreNMS
fournit ce dont le logiciel a besoin. Code de sortie : 0 utilisable (complet ou dégradé), 2 bloquant, 3 base
injoignable ou réglages illisibles. Le même contrôle est affiché dans la page, menu **État de LibrePulse**.

## Reprendre les réglages de la 2.10

La version 3 (LibrePulse, anciennement Supervision Réseau) s'installe à neuf : rien de la 2.10 n'est repris
automatiquement. Avant de supprimer l'ancienne installation, exportez ce qui mérite d'être gardé.

1. Sur l'ancien serveur, avant toute suppression, copiez le seul fichier `tools/export-2.10.py` (il n'a besoin que de
   Python) et lancez-le :

   ```sh
   sudo python3 export-2.10.py --out /root/librepulse-settings.json
   ```

   Il lit la configuration de la 2.10 (`/etc/supervision-reseau/supervision.conf` ; `--config` pour un autre chemin)
   et son dossier (`/opt/supervision-reseau` ; `--software`), et écrit un seul fichier JSON (droits 600) : nom de
   l'organisation, entités, conventions de nommage, types par constructeur, mots à surveiller, voisins qui sont des
   appareils, appareils corrigés à la main, icônes des types, serveurs DNS de chaque réseau. Aucun mot de passe, aucune
   adresse de base de données. Les avertissements affichés disent ce qui n'a pas pu être repris.
2. Copiez ce fichier sur le nouveau serveur. **Il est propre à votre organisation : ne le publiez jamais.**
3. Installez en le chargeant :

   ```sh
   sudo ./install.sh --import /root/librepulse-settings.json
   ```

   Sur une installation déjà faite :
   `sudo librepulse import-settings /root/librepulse-settings.json --config /etc/librepulse/librepulse.conf`.

## Utiliser la page

La page montre tout le réseau : elle est réservée aux **administrateurs de LibreNMS** et aux comptes en **lecture
globale** (rôle `global-read`, à donner aussi au compte de l'écran du mode TV). Un compte limité à quelques
appareils n'y a pas accès ; sans session, elle renvoie vers la connexion de LibreNMS. Les comptes en lecture globale
consultent et demandent un nouveau relevé ; les administrateurs peuvent en plus corriger les
appareils, ignorer une alerte ou un port pour tout le monde, régler les DNS, relancer un service, gérer les sauvegardes.

Chaque page a sa propre adresse, que l'on peut mettre en favori. La page se met à jour seule après chaque passage du
moteur (toutes les 5 minutes).

| Menu | Ce qu'on y trouve |
|---|---|
| **Switchs** (accueil) | recherche qui s'élargit quand on l'utilise ; trois groupes titrés, « Vue d'ensemble » (compteurs), « Switchs » (par entité) et « Tableau de bord » (widgets) ; la tuile « Organiser » au bout de chaque groupe permet de déplacer, retirer ou redimensionner ; un clic sur un compteur liste les ports concernés (coupures, erreurs, switchs de bureau, ports lents, inutilisés…) ; « Ajouter une vignette » ouvre une fenêtre par catégories avec recherche ; switchs par entité, filtre par nom ; un switch injoignable a sa carte grisée avec un badge HORS LIGNE |
| Façade d'un switch | clic sur un switch : santé (CPU, mémoire, températures, alimentations ; messages identiques regroupés), compteurs à zéro repliés dans « Rien à signaler », ports à surveiller nommés, chacun avec « Ignorer » (ses coupures ne sont plus signalées nulle part, erreurs et boucles si ; « Signaler à nouveau » pour revenir ; le choix d'un administrateur vaut pour tout le monde), boutons « Repérer », bornes Wi-Fi comptées à part des liaisons, façade de chaque membre de la pile (ajustée à la largeur de l'écran), tableau des ports filtrable à colonnes fixes, export CSV ; état d'un port : *actif* (vert), *inactif* (rouge, tombé depuis moins de 30 jours), *libre* (cyan, sans lien depuis 30 jours ou plus, ou au moins depuis le redémarrage du switch), *désactivé* (gris) ; un **contour rose** entoure les ports d'une agrégation (LACP, Bridge-Aggregation, Trk, Port-channel) ; survoler l'un d'eux allume les autres de la même agrégation ; la liste « Agrégations » dit combien de câbles sont actifs. Contour en pointillé : port inactif. « Probable » : port inactif qui a la même description, que LibreNMS ne confirme pas (sur HPE Comware, il ne donne que les câbles actifs). « Déduit » : LibreNMS ne donne pas les ports, LibrePulse les a retrouvés. Une pastille grise et « pile : membre 2 » marquent un câble de pile, qui n'est ni une liaison ni une agrégation ; un switch injoignable affiche un bandeau rouge « Hors ligne depuis … » et ses données du dernier relevé estompées |
| Fiche d'un port | clic sur un port. En haut, **Sur le câble** : ce qui est relié à la prise (poste, téléphone, borne, switch) ; puis **Derrière** : ce qui passe à travers (clients Wi-Fi d'une borne, PC derrière un téléphone, appareils derrière un switch). « Présent » veut dire vu au dernier relevé des adresses MAC, dont l'heure est écrite ; les appareils des 7 derniers jours qui n'y sont plus sont repliés, avec leur date. Chaque appareil a son nom (DNS inverse, puis nom annoncé en LLDP), son type et, s'il n'est pas sûr, son **niveau de preuve**. Ensuite : état, trafic, erreurs, PoE, VLAN, ce qu'il faut vérifier sur place, commandes à copier selon la marque ; bouton **Surveiller** pour mettre le port dans le widget « Ports surveillés » |
| **Carte** | liaisons entre équipements réseau, couleur selon la vitesse ; survoler un switch garde nets ses voisins et les liste ; molette pour zoomer. LLDP/CDP, spanning tree, tables MAC et ARP sont croisés : une liaison que personne n'annonce est tracée en pointillé (« déduite ») seulement si le spanning tree et les tables MAC sont d'accord ; s'ils ne le sont pas, elle est signalée, pas tracée. Une agrégation est un seul trait épais, avec son nombre de câbles (×2) ; la bulle donne chaque câble |
| **Santé du réseau** (vignette de l'accueil, lien en bas de page) | bilan refait tout seul : ce qu'il faut corriger, améliorer, et ce que LibreNMS ne lit pas ; voir [plus bas](#santé-du-réseau) |
| **Pare-feux** (bouton rouge en haut) | chaque boîtier une seule fois, regroupé par paire, haute disponibilité (prouvée, déduite, coupée ou inconnue), avant et arrière du boîtier ; un administrateur confirme le modèle |
| **Bornes Wi-Fi** | dans le menu de « Équipements » : le contrôleur Wi-Fi s'il est suivi, puis une ligne par borne : son état, le switch et le port où elle est branchée, l'alimentation PoE, ses coupures. Un clic agrandit la ligne |
| **VLAN** | liste des VLAN, filtre avec ou sans poste actif ; pour un VLAN, ses ports d'accès, de voix et ses liaisons sur tous les switchs |
| **Réseaux et DNS** | réseaux IP vus et part des appareils nommés dans le DNS inverse ; un administrateur choisit le serveur DNS de chaque réseau, le teste, ou lance **Tester tous les réseaux** (récapitulatif à la fin) ; filtre, tri et choix d'affichage sont gardés d'une visite à l'autre |
| **Trafic** | trafic total sur 7 jours, de tout le réseau ou d'une entité |
| Recherche (en haut) | switch, appareil (nom, IP, adresse MAC dans n'importe quel format, constructeur), description de port |
| **Mode TV** | bouton en forme de petite TV en haut de la page ; plein écran pour un écran mural ; cinq affichages, voir [plus bas](#mode-tv) ; « Données figées » si la collecte ne passe plus |
| **État de LibrePulse** | dernier passage du moteur, contrôle de la base LibreNMS, anomalies rencontrées |
| **Serveur** | services dont LibreNMS et LibrePulse ont besoin, relevés LibreNMS, certificat HTTPS, sauvegardes, demandes faites depuis la page |
| **Retour vers LibreNMS** (en haut à droite) | revient à LibreNMS ; adresse et logo trouvés seuls (adresse `APP_URL` de LibreNMS, logo personnalisé de LibreNMS s'il y en a un, sinon son logo officiel) ; une autre adresse et un autre logo (officiel, image choisie, aucun) se règlent dans Paramètres › Apparence |
| Onduleurs | dans le menu de « Équipements », présent dès que LibreNMS suit un onduleur (type d'appareil « power »), ou vignette « Onduleurs » : une ligne par onduleur (source, batterie, autonomie, température, alarmes, charge), agrandie d'un clic en un schéma (secteur, bypass, batterie, sortie, phase par phase), ce qui est à surveiller, la prise du switch. LibreNMS suit la batterie dans son ensemble, pas bloc par bloc, et donne le nombre d'alarmes sans dire lesquelles. Ceux vus sur le réseau mais absents de LibreNMS viennent à la fin de la liste, avec « Ajouter à LibreNMS » |
| Équipements | bouton de l'accueil. **Une seule page** : la liste de tout ce que LibreNMS suit ou que les switchs voient, ce qui est en défaut en premier, avec la raison. Un clic sur une vignette (à surveiller, ne répondent plus, pas encore dans LibreNMS) ou sur un type, à gauche, la réduit sur place, sans changer de page. **Recherche** par nom, lieu, adresse IP, MAC, marque, modèle, switch, port ou description, filtres par état, marque et entité, export CSV. Façades de nombreux modèles ; un modèle inconnu a un boîtier dessiné d'après ce que LibreNMS relève. Tous les types ont [une ligne par équipement](#lire-la-liste-des-équipements), avec ses boutons : **serveurs physiques** et **stockage** (avant et arrière dessinés pour les Dell PowerEdge 1U, PowerStore, Data Domain, Synology de bureau et QNAP 1U à quatre baies ; un schéma des composants pour les autres), **VM et systèmes** (icône du système, version, processeur, mémoire, débit, coupures, étendues DHCP, filtre par système), onduleurs, bornes Wi-Fi, imprimantes, et les appareils que seuls les switchs voient. Sur un dessin, les voyants viennent de LibreNMS, l'emplacement des cartes et le nombre de baies vides sont indicatifs. **Ports et liaisons** : la fiche dessine les câbles jusqu'aux ports des switchs ; un clic sur un port du dessin ou sur un câble ouvre sa fiche à droite (port du switch, débits, erreurs, VLAN, machines virtuelles vues). Un port est reconnu par son adresse MAC : deux cartes à la même adresse font un seul câble. Un serveur et sa carte de gestion (iDRAC, iLO…) ne font qu'une carte quand LibreNMS lit le même numéro de série sur les deux. Volume à surveiller dès 90 %, critique dès 97 %. **Modifier** (administrateurs), sur chaque fiche et chaque ligne, écrit à la main le nom, le lieu, la marque et le modèle affichés quand l'équipement ne les donne pas en SNMP, ou les donne mal : visible aussitôt sur tous les postes, retrouvé par la recherche, gardé dans la sauvegarde quotidienne, sans rien changer dans LibreNMS. Un champ vide reprend la valeur de LibreNMS. Le bouton existe aussi sur la page d'un switch, d'un pare-feu, d'un onduleur et des bornes Wi-Fi ; pour un appareil seulement vu par les switchs, il change aussi le type. Une machine suivie seulement par ping n'a pas de détail : ajoutez-la en SNMP dans LibreNMS. **Ignorer une alerte** (équipements, onduleurs, bornes Wi-Fi) : bouton « Ignorer » à côté de l'alerte, commentaire obligatoire ; un « i » bleu montre ensuite le commentaire, son auteur et sa date, avec « Modifier » et « Signaler à nouveau ». L'alerte revient d'elle-même si elle s'aggrave, touche un autre élément ou à la coupure suivante ; le choix d'un administrateur vaut pour tout le monde |
| Logos des marques | repris du LibreNMS installé. Une marque qu'il n'a pas est écrite en lettres : Paramètres › Apparence › Logos des marques permet de choisir une image, enregistrée pour tous avec les réglages communs |
| Tableau de bord (accueil) | widgets « À traiter maintenant » (un problème par ligne, le plus grave d'abord, pastille rouge avec le nombre), « Volume de données » (tout le réseau, une entité, un switch, un lien ou un port surveillé ; 24 h d'historique pour un switch, un lien ou un port), « Top 5 des liens chargés », « Ports surveillés ». Chaque widget se glisse par sa poignée et change de taille par son coin ; les autres glissent pour lui faire place, Échap annule. « Ajouter un widget » est à droite du titre. « Santé des onduleurs » montre ceux cochés dans sa liste ; « Réduire » n'en garde qu'une ligne chacun (état, batterie, autonomie). |
| **Mon tableau de bord** (à côté de la recherche) | un accueil par compte LibreNMS, voir [plus bas](#tableaux-de-bord-par-utilisateur) |
| **Bouton Paramètres** (engrenages, en haut) | ouvre un menu : Paramètres, thème (auto, clair, sombre), décor (aucun, hiver, printemps, été, automne ; propre à chaque compte, jamais au Mode TV ni pendant une alerte boucle), langue, relire les données LibreNMS ; à côté, la pastille d'état des données (détail au survol) |
| **Fenêtre Paramètres** (bouton Paramètres, puis « Paramètres… ») | menu à gauche en trois groupes (Affichage, Données, Serveur), réglages en cartes titrées : apparence (titre, description, logo — celui de LibrePulse par défaut, « Revenir au logo LibrePulse » après un logo personnalisé —, fond d'écran), actualisation, style des façades par modèle, icône des entités, conventions de nommage des appareils, réseaux et DNS, [maintenance LibreNMS](#maintenance-librenms), vérification des fichiers publiés, contrôle HTTPS, enregistrement des réglages communs sur le serveur, sauvegardes |

**Niveau de preuve** : chaque appareil branché porte un type (poste, téléphone, imprimante, borne…) et la force de
l'indice qui l'a donné : *manuel* (corrigé à la main), *certain*, *sûr*, *probable*, *à vérifier*, *inconnu*. Une
correction faite depuis la fiche d'un port l'emporte toujours sur la reconnaissance automatique ; une convention de nommage
validée dans **Paramètres › Appareils** s'applique à tous les appareils qui la suivent. `#` remplace un chiffre :
`pc-####` pour les postes, `mitel ####` pour les téléphones. Espaces, accents et autres signes sont acceptés, de 2 à
40 caractères.

**Boucles et tempêtes de broadcast** : quand un port se met à recevoir une tempête de broadcast, un bandeau rouge
« Alerte boucle » défile en haut de toutes les pages et du mode TV. Il nomme le port à débrancher, depuis quand, le débit
de broadcast et son niveau habituel. « Masquer 1 h » le retire de ce navigateur pour cette boucle seulement. La vignette
« Boucles » passe alors en tête de l'accueil avec le détail, et le port est entouré de rouge sur la façade. La vignette
du switch écrit « Boucle probable » (rouge) ou « Boucle possible » (orange) avec le port, et s'ouvre sur ce port. C'est un
indice à vérifier sur place, limité par ce que LibreNMS relève : l'alerte arrive au relevé suivant (5 minutes en
général), les switchs doivent compter le broadcast, et une boucle entre deux relevés passe inaperçue. Pendant la première
heure, LibrePulse ne connaît pas encore le niveau habituel des ports.

**Suivre une boucle en direct** : cliquez sur « Suivre la boucle » dans le bandeau rouge, ou sur la boucle dans la vignette « Boucles ».
La page dit d'abord où aller et quoi faire, en trois étapes, puis explique ce qu'est une boucle avec des mots simples et un petit
lexique. Elle montre ensuite :

- **le chemin de la boucle**, de switch en switch jusqu'au port, avec ce qui passe sur chaque liaison. Si la boucle est entre
  plusieurs switchs, leur anneau est dessiné, avec le câble à couper en premier (le dernier allumé juste avant, sinon le moins rapide) ;
- **la courbe** du broadcast et **le journal** de tout ce qui s'est passé : port allumé, switchs atteints, processeur qui sature… ;
- **ce qui est mesuré, ce qui est déduit, et ce qui ne se voit pas d'ici** : derrière un petit switch que LibreNMS ne suit pas, il faut aller voir.

Pendant une boucle probable, les ports du chemin (8 switchs au plus) sont lus toutes les 15 secondes environ, en lecture seule, par
LibreNMS lui-même : quand le bon câble est débranché, la page le dit en moins d'une minute. Les ports restent lus 10 minutes de plus,
le temps de rebrancher les câbles un par un. Au-delà de deux heures de boucle, une lecture par minute. `LOOP_WATCH = no` coupe cette
lecture : la page suit alors LibreNMS, toutes les 5 minutes. « Rapport PDF » imprime la page ; une boucle terminée reste consultable 24 h.

**Le réseau se réorganise sans arrêt** : le spanning tree protège les switchs contre les boucles. Quand il change sans arrêt,
la nuit comme le jour, la vignette orange « Réorganisations du réseau » paraît
en tête de l'accueil avec le nombre de signaux. Ce n'est pas une boucle : la vignette « Boucles »
ne compte que les boucles. Au clic, la vignette « Réorganisations du réseau » nomme le switch racine et donne les commandes de lecture à copier, marque par
marque, pour remonter de switch en switch jusqu'à la source. Rien n'est à régler : l'alerte paraît après 20 heures de relevés,
et s'efface seule deux à trois heures après la réparation. Pour ne plus voir la vignette, retirez-la avec « Organiser » (×) :
elle ne revient que si vous l'ajoutez de nouveau. L'alerte reste dans « À traiter maintenant ».

![Alerte boucle](captures/boucle.webp)

![Suivre une boucle en direct : où aller, quoi faire, le chemin et la courbe](captures/suivi-boucle.webp)

![Port en boucle, entouré sur la façade](captures/boucle-facade.webp)

**Switchs de bureau** : un petit switch repéré derrière une prise peut être confirmé ou rejeté (faux positif) par un
administrateur ; le choix est gardé.

**Façade d'un modèle inconnu** : elle est construite à partir du modèle et des noms de ports. Si elle ne ressemble pas au
switch, le rapport de **Paramètres › Façades** liste les modèles non reconnus, sans nom ni adresse.

Un pare-feu, une borne Wi-Fi ou un autre équipement dont LibrePulse n'a pas de façade est dessiné d'après le **catalogue NetBox**
(5 195 modèles, livré avec LibrePulse) : nombre et type des ports, place indicative, dite sous le dessin. Les façades de LibrePulse, les
ports relevés par LibreNMS et vos choix passent toujours avant. **Paramètres › Façades › Catalogue des façades** le coupe, ou le met à jour
depuis une adresse https ou un fichier `.json.gz` (serveur sans Internet). Rien sur le réseau n'est envoyé. Pour faire ce fichier :
`tools/build-catalogue.py`. Données de [netbox-community/devicetype-library](https://github.com/netbox-community/devicetype-library),
licence CC0 1.0, sans les photos.

Les réglages faits dans **Paramètres** sont gardés dans le navigateur. Un administrateur LibreNMS les enregistre sur le
serveur (page « Enregistrement ») pour qu'ils s'appliquent à tous les postes et à la TV ; chaque navigateur peut
ensuite les modifier pour lui seul. L'accueil, le thème, le décor, la langue et les ports surveillés suivent le compte :
voir [Tableaux de bord par utilisateur](#tableaux-de-bord-par-utilisateur).

Les demandes faites depuis la page (nouveau relevé, sauvegarde, relance d'un service, test DNS) sont exécutées sur le
serveur dans la minute par les tâches planifiées ; leur résultat apparaît dans **Serveur**.

![Fiche d'un port](captures/fiche-port.webp)

La **fiche d'intervention** (bouton sur la page d'un switch) s'imprime ou s'enregistre en PDF :

![Fiche d'intervention](captures/fiche-intervention.webp)

Le **décor** se choisit dans le menu du bouton Paramètres :

| Hiver | Automne, thème clair |
|---|---|
| ![Décor d'hiver](captures/decor.webp) | ![Décor d'automne](captures/decor-automne.webp) |

| Bornes Wi-Fi | VLAN | État de LibrePulse |
|---|---|---|
| ![Bornes Wi-Fi](captures/bornes-wifi.webp) | ![VLAN](captures/vlans.webp) | ![État](captures/etat.webp) |

| Équipements | Fiche d'un équipement | Modifier |
|---|---|---|
| ![Équipements](captures/equipements.webp) | ![Fiche d'un équipement](captures/fiche-equipement.webp) | ![Modifier](captures/modifier.webp) |

### Santé du réseau

![Santé du réseau : la météo, puis les points à corriger](captures/sante.webp)

Le bilan est prêt dès la première collecte et se refait à chaque passage, sans rien lancer. Un clic sur un point l'ouvre : une image de tous les jours pour
comprendre (« En clair »), ce que l'on voit, pourquoi c'est gênant, les étapes avec leur difficulté, et quand il est réglé. En haut, la météo du
réseau résume le tout et dit par quoi commencer ; en bas, un petit lexique explique les mots du réseau. Pas besoin d'être spécialiste.

| Groupe | Ce qu'il contient |
|---|---|
| **À corriger** | boucle, switch injoignable, pièce en panne, spanning tree qui change sans arrêt, ports qui perdent des paquets |
| **À améliorer** | switchs vus mais pas suivis, ports qui se coupent sans arrêt, ports bloqués à 10 Mb/s, half-duplex, racine du spanning tree choisie au hasard |
| **Données qui manquent** | modules coupés dans LibreNMS, switchs sans LLDP, sans table MAC ou sans spanning tree, lectures en retard, journaux absents, lieux vides |
| **En ordre** | les contrôles sans problème, et ceux qu'il a été impossible de faire |

- L'onglet **Par switch** donne l'état de chaque switch, le plus mal en point en premier, et par quoi commencer. « Pas lu » veut dire que LibreNMS n'a
  pas la donnée : ce n'est ni bon ni mauvais.
- Un port à 10 Mb/s n'est signalé que s'il n'a jamais changé de vitesse en 30 jours : un PC en veille descend à 10 Mb/s, c'est normal.
- LibreNMS ne dit pas d'où viennent les changements du spanning tree. Le bilan donne la commande de lecture à lancer, switch après switch.
- **LibrePulse ne change rien** : les commandes des switchs ne font que lire. Une étape qui modifie un réglage porte une étiquette orange.
- « Ignorer » demande un commentaire, comme pour un équipement ; le point revient s'il s'aggrave ou touche un autre switch ou port.
- « Exporter en PDF » imprime tout le bilan, étapes comprises.
- Un message sur l'accueil annonce le premier bilan, puis revient chaque semaine, le lundi à partir de 6 h (ou à la première visite de la semaine).
  Ouvrir le bilan ou cliquer sur « Plus tard » le retire jusqu'au lundi suivant, dans ce navigateur.
- « Comment c'est détecté ? », sous chaque point, donne [le seuil, le délai et les limites](DETECTION.md) de ce contrôle.

![Santé du réseau, switch par switch](captures/sante-switchs.webp)

### Ignorer une alerte ou un port

| | Alerte d'un équipement | Port à surveiller |
|---|---|---|
| **Où** | « Ignorer » à côté de l'alerte : fiches et pages de « Équipements », widgets « Santé » | « Ignorer » à côté du port : page du switch, fiche du port, détail de la vignette « Ports qui coupent » ; « Tout ignorer » pour ceux d'un switch |
| **Commentaire** | obligatoire ; un « i » bleu le montre, avec l'auteur et la date | non |
| **Ce qui reste signalé** | la pièce en défaut reste en couleur sur le dessin | les erreurs du port et une boucle |
| **Retour** | tout seul si l'alerte s'aggrave, touche un autre élément ou à la coupure suivante ; ou « Signaler à nouveau » | « Signaler à nouveau » |

Le choix d'un administrateur vaut pour tout le monde, Mode TV compris. Celui d'un compte en lecture globale ne vaut que dans son
navigateur. LibreNMS n'en sait rien : ses propres alertes (mail, etc.) continuent.

![Alerte ignorée, avec son commentaire](captures/alerte-ignoree.webp)

### Régler les seuils d'alerte

**Paramètres › Seuils d'alerte** : à partir de quand LibrePulse doit prévenir. Un seuil trop sensible sonne pour rien, un seuil trop calme laisse
passer un vrai problème.

- **Trois réglages tout prêts** : Calme (seulement ce qui presse), Normal (conseillé) et Vigilant (même les petits signes).
- **Ou un curseur par seuil.** Chaque point au-dessus d'un curseur est la pire mesure d'un port ou d'un appareil sur 7 jours. Dans la zone
  colorée, elle déclenche une alerte. Passer la souris sur un point dit de quel appareil il s'agit et quand.
- **L'aperçu** compte les alertes que ce réglage aurait données sur 7 jours, avant d'enregistrer. Après l'installation ou la mise à jour, il se
  remplit tout seul en une semaine.
- **Enregistrer** l'applique à tout le monde, au relevé suivant (5 minutes au plus). Seuls les administrateurs le peuvent ; les autres
  comptes voient les réglages.

| Seuil | Calme | Conseillé | Vigilant |
|---|---|---|---|
| Tempête sur un port (messages « broadcast » par seconde) | 1 500 | 1 000 | 500 |
| Port qui clignote (coupures en 24 heures) | 300 | 100 | 50 |
| Réseau qui se réorganise (signaux du spanning tree par heure) | 40 | 20 | 10 |
| Port resté à 10 Mb/s | 60 jours | 30 jours | 14 jours |
| Port plus bavard que d'habitude | 40 fois | 20 fois | 10 fois |
| Charge d'un onduleur | 90 % | 80 % | 70 % |
| Batterie d'un onduleur (orange, rouge) | 30 %, 10 % | 50 %, 15 % | 70 %, 25 % |
| Disque presque plein (orange, rouge) | 95 %, 98 % | 90 %, 97 % | 80 %, 95 % |
| Température d'un switch (orange, rouge) | 70 °C, 80 °C | 65 °C, 75 °C | 60 °C, 70 °C |
| Encre ou toner restant | 5 % | 10 % | 20 % |
| Place restante dans le bac de toner usagé | 5 % | 10 % | 20 % |
| Programme arrêté | 30 minutes | 10 minutes | 5 minutes |

Une limite propre à un appareil passe avant le curseur : celle que LibreNMS connaît pour un onduleur ou un switch, ou le délai choisi sur la
fiche d'un serveur.

![Seuils d'alerte](captures/seuils.webp)

### Surveiller les programmes d'un serveur

Sur la fiche d'un serveur, **Programmes surveillés › Choisir quoi surveiller** (administrateurs) montre ses services Windows, ses processus
et ses logiciels installés, lus par LibreNMS en SNMP, sans agent à installer. Cocher ce qui doit toujours être là, puis enregistrer.

| | Service Windows | Processus | Logiciel installé |
|---|---|---|---|
| **Relu** | à chaque collecte (5 minutes) | à chaque collecte | une fois par jour |
| **Signalé** | arrêté depuis 10 minutes (réglage commun des seuils d'alerte, ou 5 à 60 pour ce serveur) | arrêté depuis 10 minutes, ou au-dessus du seuil de mémoire choisi | absent |

- L'alerte apparaît sur la fiche et la page « Équipements », et dans « À traiter maintenant ». « Ignorer » marche comme pour les autres alertes ;
  un nouvel arrêt est de nouveau signalé.
- Un programme déjà arrêté n'est pas dans la liste : écrire son nom exact dans la recherche pour l'ajouter.
- « Surveiller les mêmes programmes sur d'autres machines » les ajoute partout où ils existent, d'après la dernière liste lue.
- Une machine qui ne répond pas n'est pas jugée : elle est déjà signalée elle-même.
- « Aucun arrêt vu depuis… » compte depuis le début de la surveillance. Un programme redémarré entre deux collectes passe inaperçu.
- **Linux** : le SNMP ne donne pas la liste des services, seulement les processus et les logiciels. Debian et Ubuntu cachent même
  cette partie : ajouter `view systemonly included .1.3.6.1.2.1.25` dans `/etc/snmp/snmpd.conf` du serveur, puis `systemctl restart snmpd`.
- **Relire maintenant** redemande la liste tout de suite, par exemple après une installation.

![Programmes surveillés d'un serveur](captures/programmes.webp)

![Choisir quoi surveiller](captures/programmes-choix.webp)

### Refacturer les copies

**Équipements › Imprimantes › Relevé des copies** compte les pages faites par chaque imprimante entre deux dates, site par site.

![Relevé des copies](captures/copies.webp)

1. Choisir la période : « Ce mois-ci », « Le mois dernier », « Cette année », ou deux dates.
2. Écrire le prix d'une page en noir et blanc et en couleur. Le montant se calcule tout seul. Le prix choisi par un administrateur est gardé
   pour tout le monde.
3. Choisir un site ou une seule imprimante, puis **Imprimer ou PDF**, **Excel** ou **CSV**.

Pour une seule imprimante, sa fiche a aussi un bouton **Imprimer les compteurs** : choisir la période à côté, le papier sort avec les compteurs, les
pages et le coût, aux prix écrits dans le relevé.

Sous chaque nombre, le compteur du début et celui de la fin permettent de vérifier sur l'écran de l'imprimante.

- **D'où viennent les chiffres** : des compteurs de l'imprimante elle-même, lus par LibreNMS en SNMP environ une fois par heure. LibrePulse garde
  le dernier relevé de chaque jour pendant 400 jours, puis celui de la fin de chaque mois pendant trois ans.
- **Rien avant l'installation** : une imprimante ne dit pas ce qu'elle avait compté le mois dernier. La mention « compté depuis le… » signale
  une période commencée avant le premier relevé.
- **Noir et couleur** : chaque marque les compte à sa façon. LibrePulse les montre seulement quand leur somme retombe sur le total ; sinon,
  l'imprimante n'a que son total et aucun montant.
- **Couleur faible** : des pages avec très peu de couleur, que certaines marques comptent à part. Laissé vide, son prix est celui de la couleur :
  regarder le contrat de location.
- **Le site** est celui du switch où l'imprimante est branchée. Si LibreNMS connaît le lieu des imprimantes, « Regrouper par » permet de l'utiliser.
- **Imprimante remplacée** : un compteur qui recule, ou un autre numéro de série, commence un nouveau compte. Les pages des deux sont additionnées.
- **Qui a imprimé** n'est pas connu : les compteurs sont ceux de la machine, pas des personnes.

### Lire la liste des équipements

Dans **Équipements**, choisissez un type dans le menu de gauche : un équipement par ligne, ceux à traiter en premier. Le chiffre orange du menu dit
combien sont en défaut.

![Serveurs physiques, une ligne agrandie](captures/serveurs.webp)

- **La couleur du bord** : rouge, il faut agir. Orange, à surveiller. Vert, tout va bien. Gris, pas de mesures : LibreNMS sait seulement si
  l'équipement répond (suivi par ping).
- **Les dessins** disent l'essentiel d'un coup d'œil : pièces en ordre (« 7/8 » : une des huit est en défaut), processeur, mémoire, température,
  batterie, volumes. Passez la souris dessus pour lire le détail. La légende est sous la liste.
- **Un clic sur la ligne** l'agrandit sur place : dessin de la machine, alertes avec « Ignorer », port du switch, et « Fiche complète » pour
  tout voir. Un second clic la referme. Au clavier : Tab, puis Entrée.
- **Les petits boutons au bout de la ligne** changent selon l'équipement : ignorer l'alerte (cloche barrée), imprimer les compteurs d'une
  imprimante, voir le port du switch, ouvrir la page web de l'appareil. Passez la souris dessus pour lire leur nom ; la ligne agrandie les
  montre avec leur nom, et ajoute « Modifier », « LibreNMS » et « Fiche complète ».
- **Le port du switch** s'ouvre dans un volet à droite : état, trafic, VLAN, commandes à copier. Échap le referme, la liste n'a pas bougé.
- **Appareils seulement vus par les switchs** (ordinateurs, téléphones, caméras…) : LibreNMS ne les suit pas, la ligne montre ce que dit leur
  port : vitesse, VLAN, alimentation PoE, coupures. « Port actif, appareil vu il y a… » : le port marche, mais l'appareil s'est tu.
- **Les vignettes du haut** ne gardent que ceux à surveiller, qui ne répondent plus, ou qui ne sont pas encore dans LibreNMS.
- **Les boutons au-dessus de la liste** affinent selon le type : une pièce en défaut, un volume presque plein, un même système. Un bouton n'apparaît que s'il y a quelque chose à montrer.
- Quand un équipement ne répond plus, ses dessins sont grisés : ce sont les valeurs du dernier relevé.

### Suivre les pièces d'usure des imprimantes

**Équipements › Imprimantes** montre une imprimante par ligne, celles à traiter en premier. Rouge : il faut y aller. Orange : à prévoir. Vert :
tout va bien. Gris : suivie par ping, sans niveaux. Chaque dessin est rempli selon ce qu'il reste. Le compteur de pages est dans la
ligne. Un clic l'agrandit : noms complets, messages de l'imprimante, port du switch. Les boutons au-dessus de la liste ne gardent que les
imprimantes avec un toner bas, sans papier, ou avec une pièce d'usure à changer, bientôt à changer ou à vérifier. Un bouton n'apparaît que s'il y a quelque chose à montrer.

![Imprimantes](captures/imprimantes.webp)

**Équipements › Imprimantes › Pièces d'usure à commander** réunit les tambours, fours, courroies, rouleaux, kits d'entretien et bacs de toner usagé.

![Pièces d'usure](captures/pieces-usure.webp)

- **En rouge, en premier** : les imprimantes avec une pièce à changer ou en panne. Elles sont aussi « à surveiller » dans Équipements.
- **En orange** : une pièce à prévoir bientôt (10 % ou moins).
- **À vérifier** : l'imprimante donne un chiffre très bas sans dire si la pièce est usée ou neuve. Regarder son écran ou sa page web. LibrePulse
  tranche seul quand le chiffre a bougé.
- **Par type de pièce** : combien en commander. **Imprimer ou PDF**, **Excel** ou **CSV** sortent le rapport, pour tous les sites ou un seul.

« Ce que dit l'imprimante » est le message affiché sur son écran, dans sa langue, relu environ une fois par heure. Toutes les marques ne donnent pas
toutes leurs pièces : une imprimante sans information est listée en bas de la page.

### Tableaux de bord par utilisateur

![Mon tableau de bord](captures/tableaux.webp)

Chacun se connecte avec son compte LibreNMS et retrouve son accueil sur tous ses postes. Le bouton à côté de la recherche
porte son nom et celui du tableau affiché ; son menu permet de changer de tableau, d'en créer un (vingt au plus) et de régler
celui de l'écran.

- **Personnaliser** : comme avant, avec « Organiser » et « Ajouter un widget ». Chaque changement s'enregistre tout seul dans le
  compte. L'accueil des autres ne change pas, même entre administrateurs.
- **Sites affichés** : limite l'accueil à certaines entités (vignettes, switchs, widgets). Les pare-feux, les onduleurs, la page
  Équipements, la recherche et les autres pages montrent toujours tout le réseau : ce choix allège l'écran, ce n'est pas un droit
  d'accès.
- **Qui peut le voir** : « Moi seul », ou « Tout le monde ». Un tableau partagé se regarde et se copie ; seul son
  propriétaire le modifie.
- **L'afficher quand j'ouvre LibrePulse** : le tableau ouvert en premier.

À la première connexion, l'accueil déjà arrangé dans le navigateur devient « Mon tableau de bord ». Le titre, le logo, le fond
d'écran et le Mode TV restent communs. Si un enregistrement échoue, un message le dit et la page réessaie tant qu'elle est ouverte.

### Mode TV

L'affichage se choisit dans **Paramètres › Mode TV**. L'adresse `#/tv?layout=…` fixe celui d'un écran, quel que soit ce
réglage.

| Affichage | Adresse | Ce qu'il montre |
|---|---|---|
| Sobre | `sober` | en ligne / hors ligne, un site après l'autre |
| Salle de contrôle | `control` | trafic et événements sur 24 h, charge des liaisons |
| Carte vivante (par défaut) | `map` | un hexagone par entité ; chacune s'ouvre à tour de rôle et montre ses switchs |
| Mur de sites | `wall` | une carte par site, tous à la fois |
| Classique | `classic` | cinq compteurs, une colonne par entité avec tous ses switchs, les coupures à surveiller sur 24 h |

Un switch qui vient de tomber met un bandeau rouge. En **Classique**, une fenêtre d'alerte s'ouvre à la place, aussi pour la
coupure d'un port à surveiller : elle se range seule après 5 minutes dans l'encart « Alertes », où elle se rouvre d'un
clic ; la croix la supprime pour de bon. La touche **T** affiche une alerte d'essai, et `#/tv?layout=classic&alerts=all`
alerte pour tous les ports.

![Mode TV Classique](captures/mode-tv-classique.webp)

| Carte vivante | Une entité ouverte |
|---|---|
| ![Carte vivante](captures/mode-tv.webp) | ![Une entité ouverte](captures/mode-tv-ouverture.webp) |

| Pendant une boucle | Réglages du Mode TV |
|---|---|
| ![Mode TV pendant une boucle](captures/mode-tv-boucle.webp) | ![Réglages du Mode TV](captures/parametres-tv.webp) |

**Carte vivante.** Les entités en rouge (switch hors ligne ou en panne, port en erreur) s'ouvrent d'abord, puis celles en
orange (port à surveiller), puis les autres. Ses options apparaissent dans **Paramètres › Mode TV** quand elle est
choisie : les effets (Aucun, Calme, Dynamique, Spectaculaire), le temps par entité et les entités ouvertes. Les effets baissent tout seuls sur un écran trop lent. Une
entité de plus de 30 switchs environ s'affiche en plusieurs pages, les problèmes sur la première ; ce nombre se règle au même
endroit (30, 45 ou 60). Au-delà de 30 entités, la carte montre des cercles reliés.

**Radio.** À activer dans **Paramètres › Mode TV**. L'écran lit la station directement chez la radio : il lui faut un accès à
Internet et du son. Une source qui ne répond plus se change avec **Modifier** (à la main ou par l'annuaire), et une source de
secours prend le relais toute seule. La radio se coupe quand un switch vient de tomber, et en dehors des horaires choisis : le
poste en haut de l'écran est alors gris, et la raison est écrite dans les Paramètres du même navigateur.

Un navigateur refuse le son d'une page ouverte sans aucun geste. Pour un écran TV :

- ouvrir le Mode TV par son bouton suffit, jusqu'au prochain rechargement de la page ;
- écran qui démarre seul : autoriser le son pour l'adresse de LibrePulse dans les paramètres du site du navigateur ;
- navigateur Chrome ou Chromium lancé par une commande : ajouter `--autoplay-policy=no-user-gesture-required` ;
- sinon, n'importe quelle touche du clavier ou de la télécommande lance le son.

Dans un lieu ouvert au public ou au personnel, la diffusion de musique se déclare (Sacem et Spré en France).

### Alertes de sécurité et actualités

Toutes les heures, le serveur lit les alertes et avis du **CERT-FR** (ANSSI), le catalogue des failles déjà exploitées de la
**CISA**, les **CVE critiques** du NVD et les actualités du **Monde Informatique**. Il met devant celles qui concernent une
marque trouvée sur le réseau.

- **Accueil** : un bandeau bleu défile sous l'en-tête. Il laisse sa place au bandeau rouge si une boucle est détectée.
  Il s'éteint et se rallume dans **Paramètres › Alertes et actualités**, interrupteur « Page d'accueil ».
- **Page « Alertes de sécurité »** (bouton du bandeau, ou bas de page) : le détail, les versions touchées, celles lues ici,
  « Marquer traitée ». Une alerte traitée revient si sa source la met à jour. La recherche regarde le nom, la marque, les CVE,
  les risques et les versions touchées ; le tri se fait par date, nom ou criticité, et les filtres par criticité, date ou marque.
  Survoler une marque montre ses alertes dans la liste, un clic les garde. Couleur et dessin à gauche disent la source et le
  type : alerte ou avis du CERT-FR, faille exploitée (CISA), CVE critique (NVD).
  « Plus critiques d'abord » : failles déjà exploitées, puis alertes CERT-FR en cours, puis note CVSS (souvent absente).
- **Mode TV** : bandeau en bas de l'écran, une faille puis une actualité ; il disparaît pendant une panne.
- **Paramètres › Alertes et actualités** : où les afficher, sources, autres flux RSS, proxy, et produits à suivre qui ne se
  voient pas sur le réseau (Exchange, un logiciel métier…).

« Marque vue ici » ne veut pas dire « vulnérable » : la version reste à vérifier sur chaque appareil.

**Rien de votre réseau n'est envoyé** : les listes demandées sont les mêmes pour tout le monde, le tri se fait sur le serveur.
Celui-ci doit joindre en HTTPS, directement ou par un proxy : `cert.cyber.gouv.fr`, `raw.githubusercontent.com`,
`services.nvd.nist.gov`, `www.lemondeinformatique.fr` et `api.github.com` (pour signaler une nouvelle version de LibrePulse à
côté du numéro de version, en bas de page). Sans Internet, tout le reste fonctionne ; `NEWS = no` dans
`librepulse.conf` arrête ces lectures. La première lecture complète prend quelques passages.

![Alertes de sécurité](captures/alertes.webp)

This product uses the NVD API but is not endorsed or certified by the NVD.

## Maintenance LibreNMS

**Paramètres › Maintenance LibreNMS**, pour les administrateurs. Chaque bouton lance une commande de LibreNMS sur le serveur,
dans la minute, une seule à la fois. Un terminal en lecture seule montre la commande, ce qu'elle répond et ce que cela veut
dire. Aucune ne supprime d'appareil ni ne change la configuration d'un switch.

| Bouton | Quand s'en servir |
|---|---|
| **Tester la joignabilité** | un switch est affiché injoignable : répond-il maintenant ? |
| **Réinterroger maintenant** | après un branchement ou une modification de port, pour ne pas attendre 5 minutes |
| **Relancer la découverte** | après un changement de module, un ajout dans une pile ou une mise à jour du switch |
| **Mettre à jour la liste des constructeurs** | des appareils restent « non identifiés » ; le serveur doit joindre `wireshark.org` |
| **Vérifier l'installation** | quelque chose ne va pas dans LibreNMS ; les corrections proposées ne sont pas appliquées |

![Maintenance LibreNMS](captures/maintenance.webp)

**Logs du serveur**, en bas de la même page : un menu déroulant choisit le log, les lignes les plus récentes sont en bas. On filtre
par niveau ou par mot (un switch, une adresse), on copie ou on télécharge ce qui est affiché.

| Groupe | Logs |
|---|---|
| **LibreNMS** | erreurs et avertissements (`logs/librenms.log`), mise à jour de la nuit (`logs/daily.log`) |
| **LibrePulse** | collecte, tâches, alertes et actualités, carte des switchs de bureau, installation (`/var/log/librepulse/`) |
| **Système** | serveur web, PHP, base de données, cron, avertissements et erreurs du système |

![Logs du serveur](captures/logs.webp)

Les logs du système arrivent dans la minute : seul root peut les lire, la tâche root de LibrePulse le fait à la demande et
efface sa copie au bout d'une heure. Mots de passe, jetons et communautés SNMP reconnus sont masqués ; relire tout de même un
log avant de le transmettre, il contient des adresses et des noms d'utilisateurs.

## Configuration

Tout ce qui est propre à votre organisation est dans **`/etc/librepulse/librepulse.conf`** (ou se règle depuis la
page), jamais dans le code. Le fichier est commenté ; chaque outil le relit à son passage suivant, il n'y a rien à
redémarrer. Les principales clés :

| Clé | Rôle |
|---|---|
| `ORGANISATION` | nom affiché en haut de la page |
| `ENTITY` | groupe de switchs : `nom court ; regex sur le nom du switch ; nom complet ; icône` (une ligne par groupe, dans l'ordre d'affichage) |
| `NAMING_PATTERN` | forme des noms de vos appareils → type (`pc-#### : workstation`) ; plus simple : les valider dans Paramètres |
| `VENDOR_TYPE` | constructeur qui ne fabrique qu'un type d'appareil, absent de la liste intégrée |
| `WATCH_KEYWORDS` | mots des descriptions de port qui rendent une coupure digne d'une alerte (liaison, serveur…) |
| `END_DEVICE_NEIGHBOURS` | début des noms LLDP/CDP d'appareils qui ne sont pas des équipements réseau |
| `POE`, `POE_MINUTES` | lecture de l'état PoE par LibreNMS, et son intervalle |
| `PROGRAMS` | lecture des services, processus et logiciels des serveurs par LibreNMS (`no` : rien n'est lu ni surveillé) |
| `PAGE_COUNTERS` | lecture du compteur de pages des imprimantes par LibreNMS, environ une fois par heure (`no` : rien n'est lu, l'historique reste) |
| `BROADCAST_STORM` | broadcast reçu par un port, en paquets par seconde, à partir duquel une boucle est suspectée (1000 par défaut) ; un port d'ordinaire calme est signalé dès 30 % de cette valeur (300), s'il reçoit au moins 20 fois son habitude ; plus simple : Paramètres › Seuils d'alerte, qui passe avant cette clé |
| `LOOP_WATCH` | pendant une boucle probable, lire en SNMP toutes les 15 secondes les ports par où elle passe (`yes` par défaut) |
| `UNUSED_DAYS` | nombre de jours après lequel un port éteint est compté inutilisé |
| `RESTART_SERVICES` | autorise les administrateurs à relancer un service arrêté depuis la page |
| `SYSTEM_LOGS` | autorise les administrateurs à lire la fin des logs du système depuis la page (`no` : seulement ceux de LibreNMS et de LibrePulse) |
| `SELF_UPDATE` | autorise les administrateurs à mettre à jour LibrePulse depuis la page (`no` : seulement à la main) |
| `CERTIFICATE_URL` | adresse HTTPS dont le certificat est contrôlé chaque heure (vide : celle de LibreNMS) |
| `DESK_MAP` | `yes` : dessine la carte « Switchs de bureau » dans LibreNMS (`no` par défaut) ; à changer avec `install.sh --desk-map` ou `--no-desk-map`, qui règle aussi les droits et la tâche |
| `NEWS`, `NEWS_PROXY` | lecture des alertes de sécurité et des actualités sur Internet (`no` : rien n'est lu) ; proxy, seulement s'il demande un mot de passe (sinon, le régler dans Paramètres) |
| `BACKUP_DAYS` | nombre de sauvegardes quotidiennes gardées |

La liste complète et les valeurs par défaut sont dans `librepulse/config.py`.

## Carte « Switchs de bureau »

Le logiciel repère les petits switchs non administrables branchés derrière une prise (plusieurs appareils ou un switch
annoncé sur un seul port). Il peut les dessiner, par site, dans une carte personnalisée de LibreNMS (menu *Maps*). C'est
sa **seule écriture dans LibreNMS** (tables `custom_map*`), et elle est **coupée par défaut** :

```sh
sudo ./install.sh --desk-map       # l'activer ; --no-desk-map pour la couper et retirer les droits d'écriture
```

Une fois activée, la carte est refaite chaque lundi à 7 h 40 ; pour la refaire
tout de suite, ou voir ce qui serait dessiné sans rien changer :

```sh
sudo -u librenms librepulse desk-map --config /etc/librepulse/librepulse.conf --lang fr
sudo -u librenms librepulse desk-map --config /etc/librepulse/librepulse.conf --lang fr --dry-run
```

Après `--no-desk-map`, la carte déjà dessinée reste dans LibreNMS : supprimez-la depuis *Maps*. Une mise à jour depuis la
3.0.3, où la carte était toujours active, la garde.

## Sauvegardes

Chaque jour, le logiciel sauvegarde ce qui ne peut pas être reconstruit depuis LibreNMS : la configuration, les
corrections manuelles, les réglages DNS, les tableaux de bord de chaque utilisateur et la mémoire du moteur (historique ARP, activité des ports, emplacements des
bornes). Archives : `/var/lib/librepulse/backups/librepulse-backup-AAAA-MM-JJ.tar.gz`, `BACKUP_DAYS` gardées. Un
administrateur peut en faire une tout de suite, la télécharger ou la supprimer depuis **Serveur**. Le mot de passe
du compte de base de données n'est **jamais** dans une sauvegarde.

Restaurer sur une nouvelle installation (après `sudo ./install.sh`) :

```sh
mkdir /tmp/restauration && tar xzf librepulse-backup-AAAA-MM-JJ.tar.gz -C /tmp/restauration
sudo install -o root -g librenms -m 640 /tmp/restauration/etc/librepulse.conf /etc/librepulse/librepulse.conf
sudo install -o librenms -g librenms -m 640 /tmp/restauration/data/*.json /var/lib/librepulse/data/
sudo install -o librenms -g librenms -m 640 /tmp/restauration/users/*.json /var/lib/librepulse/users/
sudo install -o librenms -g librenms -m 640 /tmp/restauration/state/*.json /var/lib/librepulse/state/
sudo ./install.sh --check
```

Si les chemins ont changé entre les deux serveurs, relisez la fin de `librepulse.conf` (*Where things are*).

## Mettre à jour, désinstaller

### Mettre à jour depuis la page

Quand une version plus récente est publiée, une pastille verte l'annonce en bas de page. Elle ouvre **Paramètres › Mise à jour**
(administrateurs de LibreNMS) : cliquer sur **Mettre à jour**, puis confirmer. Rien à taper sur le serveur.

![Mise à jour](captures/mise-a-jour.webp)

Le serveur commence dans la minute et fait quatre étapes, montrées une à une : télécharger, vérifier qu'il est prêt, installer,
contrôler. Vous pouvez fermer la page, la mise à jour continue.

- **Rien n'est perdu** : réglages, données et tableaux de bord sont gardés. Si une étape échoue, tout est remis comme avant et la
  page dit pourquoi.
- **Revenir** : la version d'avant reste gardée sur le serveur, le bouton **Revenir** la remet en place.
- **Seule la version officielle s'installe** : l'archive vient toujours de la page des versions de LibrePulse sur GitHub, et n'est installée
  que si son empreinte (SHA-256) est celle que GitHub publie. LibreNMS, lui, n'est pas mis à jour.
- **Accès à Internet** : le serveur doit joindre `api.github.com`, `github.com` et `release-assets.githubusercontent.com`,
  directement ou par le proxy réglé dans « Alertes et actualités ». Sinon, mettre à jour à la main, ci-dessous.
- `SELF_UPDATE = no` dans `librepulse.conf` retire cette possibilité.

Le bouton existe à partir de la 3.3.1 : pour y arriver depuis une version plus ancienne, une dernière mise à jour à la main suffit.

### Mettre à jour à la main

Les nouveautés de chaque version sont dans l'[historique](../CHANGELOG.md), qui commence par ce qu'il faut savoir avant de mettre à
jour. Un instantané de la machine avant l'opération reste une bonne habitude.

1. Télécharger l'archive et son fichier `.sha256` depuis la
   [dernière version](https://github.com/micasama/librepulse/releases/latest), les copier sur le serveur, puis contrôler et extraire :

   ```sh
   sha256sum -c librepulse-X.Y.Z.tar.gz.sha256      # doit répondre OK (ou RÉUSSI)
   tar xzf librepulse-X.Y.Z.tar.gz && cd librepulse
   ```

2. Vérifier, installer, contrôler. `--plugin` n'est pas à répéter, l'installateur garde la façon d'afficher la page :

   ```sh
   sudo ./install.sh --precheck
   sudo ./install.sh
   sudo ./install.sh --check
   ```

La configuration, les données, les tableaux de bord, les sauvegardes et le compte de base de données sont gardés. Si une étape
échoue, l'ancienne version reste en place. Une collecte en cours est attendue, cinq minutes au plus.

**Sur les postes**, rien à faire : les fichiers de la page ont une adresse nouvelle à chaque installation, et un onglet resté
ouvert se recharge tout seul (sauf pendant une saisie ou le Mode TV en plein écran). Seul un onglet ouvert avant la 3.1.1 est à
recharger une fois (F5).

**Revenir à la version précédente** : relancer `sudo ./install.sh` depuis le dossier de l'ancienne archive. Essayé de la 3.3.3 vers
la 3.3.2 ; ce que l'ancienne version ne connaît pas n'y est plus affiché.

### Désinstaller

```sh
sudo ./uninstall.sh            # logiciel, tâches, commande, configuration web ; garde réglages, données, journaux, compte
sudo ./uninstall.sh --purge    # et aussi réglages, données, sauvegardes, journaux et compte de base de données
```

La carte « Switchs de bureau » reste dans LibreNMS : supprimez-la depuis *Maps* si vous le souhaitez.

## Dépannage

| Symptôme | À regarder |
|---|---|
| L'installation s'est arrêtée | la ligne `[x]` dit pourquoi ; le serveur est comme avant ; détail dans `/var/log/librepulse-install-failed.log` |
| La page renvoie vers la connexion | normal sans session LibreNMS : connectez-vous à LibreNMS dans le même navigateur |
| Page vide ou « données absentes » | `/var/log/librepulse/collect.log` ; lancer un passage à la main : `sudo -u librenms librepulse collect --config /etc/librepulse/librepulse.conf --verbose` |
| Une fonction manque (voisins, VLAN, PoE…) | **État de LibrePulse** ou `check-schema` : il dit quelle table ou colonne de LibreNMS manque |
| Pas d'alertes de sécurité | **Paramètres › Alertes et actualités** dit quelle source ne répond pas ; détail dans `/var/log/librepulse/news.log` |
| Page en erreur après une mise à jour (« does not provide an export named… »), en plugin | défaut des versions d'avant la 3.2.1, où le navigateur mélangeait anciens et nouveaux fichiers : installer la 3.2.1 ou plus |
| Une nouveauté n'apparaît pas après une mise à jour | recharger la page (F5) : un onglet ouvert avant la 3.1.1 garde l'ancienne. Puis `sudo ./install.sh --check` : la version installée et celle des données doivent être les mêmes |
| Données anciennes | `/etc/cron.d/librepulse` présent ? `grep librepulse /var/log/syslog` ; un autre passage en cours garde le verrou (code 4) |
| Vignettes d'appareils à « – », bandeau « LibreNMS ne relève plus » ou « tables MAC » | LibreNMS lui-même a cessé de lire les switchs : poller et découverte (`./validate.php`, module `fdb-table`). Les appareils sont comptés sur 7 jours. Normal sur un LibreNMS de test rempli avec une copie |
| Demandes de la page sans effet | `/var/log/librepulse/tasks.log` ; les relances de services sont dans le journal système (`journalctl -t librepulse`) |
| Après une mise à jour de LibreNMS | `sudo ./install.sh --check` ; LibreNMS 26.11+ exige PHP 8.4 |

Toutes les commandes : `librepulse --help` et `librepulse <commande> --help`. Journaux : `/var/log/librepulse/`
(rotation automatique).

## Tests et contributions

Code et documentation technique en anglais, interface en français et en anglais (`ui/i18n/fr.json` et `en.json`,
mêmes clés). Avant de proposer une modification :

```sh
npm ci                                 # une fois : eslint, outil de développement (la page n'a pas d'étape de compilation)
bash tests/lint.sh                     # ruff (dont l'interdiction de « except Exception »), eslint, shellcheck, php -l
bash tests/run_tests.sh --quick        # tests rapides, quelques secondes, sans base ni réseau
bash tests/run_tests.sh                # et la page dans un navigateur (Playwright)
```

Après une modification de `README.md`, `CHANGELOG.md` ou d'un des guides de `docs/` (guide, fiche technique, notice, `install.md`), refaire les pages
« Code source » et « Guide » liées depuis le pied de la page : `python3 tools/build-docs.py` (paquet Debian
`python3-markdown`, jamais nécessaire sur le serveur).

Le banc de non-régression (fausse base LibreNMS riche, résultats de la 2.10.1 comme référence) a besoin d'une MariaDB
locale : voir [bench/README.md](../bench/README.md) et `BENCH_DB_TESTS=1`. Ces tests créent et suppriment des bases :
jamais sur un serveur de production.

La CI GitHub Actions (`.github/workflows/tests.yml`) lance à chaque proposition les linters, les tests rapides, le banc
sur MariaDB sous Debian 13 (Python 3.13, PHP 8.4) et les tests de la page dans Chromium.

Aucune donnée réelle dans le dépôt : adresses et noms fictifs seulement (le test `tests/test_privacy.py` le vérifie, avec
en plus la liste privée `tests/mots_interdits.local` si elle est présente, jamais publiée).
