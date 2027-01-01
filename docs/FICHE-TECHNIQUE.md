# Fiche technique

LibrePulse 3.3.1 en une page. Installation : [notice courte](NOTICE.md) ou [guide](GUIDE.md).

| | |
|---|---|
| **Rôle** | montrer les switchs suivis par LibreNMS comme dans la baie : façades, ports, appareils branchés, liaisons ; et les autres équipements : serveurs, stockages, onduleurs, pare-feux, bornes Wi-Fi, imprimantes |
| **Où** | sur le serveur LibreNMS, à côté de lui ou en plugin ; page `https://<LibreNMS>/librepulse/` |
| **Licence** | GPL-3.0-or-later, sans garantie |
| **Langues** | français, anglais |

## Compatibilité

| Logiciel | Minimum, à côté de LibreNMS | Minimum, en plugin | Essayé jusqu'à |
|---|---|---|---|
| LibreNMS | 24.2 | 24.10 | 26.12.2 |
| Ubuntu | 22.04 | 24.04 | 26.04 |
| Debian | 12 | 12 | 13 |
| PHP | 8.1 | 8.2 | 8.5 |
| Python | 3.9 | 3.9 | 3.14 |
| PyMySQL | 1.0.2 | 1.0.2 | celui d'Ubuntu 26.04 |
| MariaDB, ou MySQL | 10.6, ou 8.0 | 10.6, ou 8.0 | 11.8, ou 8.4 |
| Serveur web | nginx 1.18 ou Apache 2.4, avec PHP-FPM | celui de LibreNMS | nginx et Apache |

Navigateurs : Chromium (Chrome, Edge) et Firefox ; Safari n'a pas été essayé. Aucun paquet pip, aucune compilation.

## Qui peut faire quoi

| Compte LibreNMS | Droits |
|---|---|
| Administrateur (`admin`) | tout voir ; corriger un appareil, ignorer une alerte ou un port pour tout le monde, régler les DNS, enregistrer les réglages communs, sauvegardes, maintenance LibreNMS, logs du serveur |
| Lecture globale (`global-read`) | tout voir, demander un nouveau relevé, arranger son accueil ; à donner au compte d'un écran TV |
| Autre compte, ou limité à quelques appareils | refusé (403) |
| Sans session | renvoyé vers la connexion de LibreNMS, second facteur compris |

Chacun a son propre accueil et peut le modifier à son goût, quel que soit son compte. Un tableau partagé ne donne aucun
accès de plus à celui qui le regarde.

## Ce qu'il lit, ce qu'il écrit

- **Base de LibreNMS** : lue toutes les 5 minutes par un compte qui n'a que `SELECT`. Seule exception, coupée par défaut :
  la carte « Switchs de bureau » (`--desk-map`), écrite dans les tables `custom_map*`.
- **Équipements** : aucune configuration n'est changée, aucun mot de passe n'est demandé. Les commandes de port sont à
  copier à la main.
- **Corrections et choix** : nom, lieu, marque et modèle écrits à la main, alertes et ports ignorés sont gardés par LibrePulse,
  jamais écrits dans LibreNMS.
- **Croisement des sources** : LLDP/CDP, spanning tree, tables MAC et ARP. Une liaison que personne n'annonce n'est tracée
  que si le spanning tree et les tables MAC sont d'accord.
- **Boucles et tempêtes de broadcast** : déduites des compteurs de broadcast que LibreNMS relève sur chaque port. Alerte au
  relevé suivant (5 minutes en général), seuil réglable ; un switch qui ne compte pas le broadcast n'est pas couvert.
  Page de suivi : chemin jusqu'au port ou anneau entre switchs, journal, courbe ; ports du chemin relus toutes les 15 secondes.
- **Seuils d'alerte** : onze seuils réglables par un administrateur (Paramètres › Seuils d'alerte), communs à tous. LibrePulse garde 7 jours de
  mesures pour montrer combien d'alertes chaque réglage aurait données ; la limite propre à un appareil reste prioritaire.
- **Agrégations de ports** : lues dans `ports_stack` de LibreNMS. Sur HPE Comware, LibreNMS n'y met que les câbles actifs :
  un port inactif de même description est montré comme « probable ». Sans cette table, les ports sont déduits (même
  description ou mêmes VLAN, débits qui s'additionnent exactement) et marqués « déduit ».
- **Noms des appareils** : DNS inverse, puis LLDP, sinon adresse MAC et constructeur.

## Flux réseau

| Vers | Pourquoi | Quand |
|---|---|---|
| Base de LibreNMS | collecte | toutes les 5 minutes |
| Serveurs DNS | noms des adresses vues | à la collecte |
| Switchs, en SNMP, par LibreNMS lui-même | état PoE (`POE = no` pour couper) | au plus une fois par `POE_MINUTES` |
| Switchs, en SNMP, par LibreNMS lui-même | broadcast et état des ports par où passe une boucle (`LOOP_WATCH = no` pour couper), 8 switchs au plus par boucle | toutes les 15 secondes pendant une boucle probable, jamais sinon |
| Imprimantes, en SNMP, par LibreNMS lui-même | compteur de pages, pièces d'usure et alertes de l'écran (`PAGE_COUNTERS = no` pour couper) | environ une fois par heure, 20 imprimantes au plus par collecte |
| Serveurs, en SNMP, par LibreNMS lui-même | services Windows, processus, logiciels (`PROGRAMS = no` pour couper) | liste une fois par jour ; programmes surveillés à chaque collecte |
| Switchs, par LibreNMS lui-même | rafraîchir les MAC, tester, réinterroger, redécouvrir | sur demande d'un administrateur |
| Internet | Composer (installation en plugin) ; liste des constructeurs (`wireshark.org`) | à l'installation ; sur demande d'un administrateur |
| Internet | alertes de sécurité et actualités : `cert.cyber.gouv.fr`, `raw.githubusercontent.com` (CISA), `services.nvd.nist.gov`, `www.lemondeinformatique.fr` ; nouvelle version de LibrePulse : `api.github.com` | toutes les heures (version : six heures) ; `NEWS = no` pour ne rien lire |

Rien d'autre ne sort du serveur, et la page ne charge rien depuis Internet, sauf la radio du Mode TV si elle est activée : le
navigateur de l'écran lit alors la station chez la radio, et les Paramètres interrogent l'annuaire `de1.api.radio-browser.info`.

## Équipements reconnus

- **Switchs** : tous ceux que LibreNMS suit. La façade est construite avec le modèle et les noms de ports ; elle est plus
  proche du vrai switch pour HPE (Comware, ProCurve), Aruba (dont CX), Extreme, Cisco, Netgear, Dell, Juniper, Ubiquiti et Allied Telesis.
  HPE est vérifié sur un vrai réseau ; les autres marques, avec des données d'essai et la documentation des fabricants, sans
  vrai switch à côté.
- **Pare-feux** : Stormshield, Fortinet, Palo Alto, Sophos, Netgate (pfSense), Deciso (OPNsense), avant et arrière. Ils sont
  regroupés par paire, et leur haute disponibilité est dite prouvée, déduite, coupée ou inconnue.
- **Serveurs et stockages** : toutes les marques. Façade dessinée pour de nombreux modèles (Dell, HPE, Lenovo, IBM, Cisco, Fujitsu,
  Huawei, Supermicro, Oracle, NetApp, Pure Storage, Synology, QNAP…) ; un modèle inconnu a un boîtier fait d'après ce que LibreNMS
  relève, et la page le dit. Dessin le plus détaillé pour les Dell PowerEdge 1U (R2x0 à R6xx), PowerStore et Data Domain, les Synology
  de bureau et les QNAP 1U à quatre baies. Emplacement des cartes et nombre de baies vides indicatifs.
- **Onduleurs, bornes Wi-Fi, imprimantes, routeurs et autres** : tout ce que LibreNMS suit, avec état et alertes.
- **Logos** : ceux du LibreNMS installé, jamais livrés avec LibrePulse. Les icônes de systèmes et les marques Dell et Synology
  des façades viennent de simple-icons (CC0) ; chaque marque appartient à son propriétaire.
- **Appareils branchés** : type donné avec son niveau de preuve ; conventions de nommage (`pc-####`, `mitel ####`…) au
  choix.

## Maintenance LibreNMS

Paramètres › Maintenance LibreNMS, pour les administrateurs. Une liste fermée de commandes, lancées par l'utilisateur de
LibreNMS, une à la fois, avec leur résultat à l'écran :

| Bouton | Commande |
|---|---|
| Tester la joignabilité | `lnms device:ping` |
| Réinterroger maintenant | `lnms device:poll` |
| Relancer la découverte | `lnms device:discover`, ou `discovery.php` avant LibreNMS 25.12 |
| Mettre à jour la liste des constructeurs | `lnms maintenance:fetch-ouis` |
| Vérifier l'installation | `validate.php` |

La même page montre, en lecture seule, la fin des logs du serveur (liste fermée, secrets masqués). Ceux du système sont lus
par la tâche root, à la demande ; `SYSTEM_LOGS = no` les désactive.

**Paramètres › Mise à jour** laisse une demande que la même tâche root exécute (`librepulse/server/update.py`) : dernière version
publiée sur GitHub (adresse fixe), empreinte SHA-256 vérifiée, fichiers simples seulement, puis `install.sh` de cette version
(`--precheck`, installation, `--check`). La version d'avant est gardée dans `ROOT_DIR/update/previous`. `SELF_UPDATE = no` coupe tout.

## Sur le serveur

| Quoi | Où |
|---|---|
| Logiciel (lecture seule) | `/opt/librepulse` |
| Réglages | `/etc/librepulse/librepulse.conf` |
| Compte de base, mot de passe tiré au hasard | `/etc/librepulse/db-account.env` |
| Données, tableaux de bord des utilisateurs, sauvegardes | `/var/lib/librepulse/` |
| Journaux | `/var/log/librepulse/` |
| Tâches | `/etc/cron.d/librepulse` : collecte toutes les 5 minutes, demandes de la page et suivi d'une boucle chaque minute |

Une collecte prend environ 8 secondes pour 94 switchs. Une installation qui échoue est entièrement annulée ;
`uninstall.sh --purge` retire tout.
