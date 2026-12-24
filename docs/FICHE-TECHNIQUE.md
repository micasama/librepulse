# Fiche technique

LibrePulse 3.0.4 en une page. Installation : [notice courte](NOTICE.md) ou [guide](GUIDE.md).

| | |
|---|---|
| **Rôle** | montrer les switchs suivis par LibreNMS comme dans la baie : façades, ports, appareils branchés, liaisons, pare-feux, bornes Wi-Fi |
| **Où** | sur le serveur LibreNMS, à côté de lui ou en plugin ; page `https://<LibreNMS>/librepulse/` |
| **Licence** | GPL-3.0-or-later, sans garantie |
| **Langues** | français, anglais |

## Versions minimum

| Logiciel | À côté de LibreNMS | En plugin |
|---|---|---|
| LibreNMS | 24.2 | 24.10 |
| PHP | 8.1 | 8.2 |
| Python, PyMySQL | 3.9, 1.0.2 | 3.9, 1.0.2 |
| MariaDB | 10.6 | 10.6 |
| Serveur web | nginx 1.18 ou Apache 2.4, avec PHP-FPM | celui de LibreNMS |
| Système | Ubuntu 22.04 | Ubuntu 24.04 |

Essayé jusqu'à LibreNMS 26.12, PHP 8.4 et Ubuntu 25.10. Debian 12 et 13 fournissent les versions voulues, mais
l'installation n'y a pas été essayée. MySQL n'a pas été essayé non plus. Aucun paquet pip, aucune compilation.

## Qui peut faire quoi

| Compte LibreNMS | Droits |
|---|---|
| Administrateur (`admin`) | tout voir ; corriger un appareil, régler les DNS, enregistrer les réglages communs, sauvegardes, maintenance LibreNMS |
| Lecture globale (`global-read`) | tout voir, demander un nouveau relevé ; à donner au compte d'un écran TV |
| Autre compte, ou limité à quelques appareils | refusé (403) |
| Sans session | renvoyé vers la connexion de LibreNMS, second facteur compris |

## Ce qu'il lit, ce qu'il écrit

- **Base de LibreNMS** : lue toutes les 5 minutes par un compte qui n'a que `SELECT`. Seule exception, coupée par défaut :
  la carte « Switchs de bureau » (`--desk-map`), écrite dans les tables `custom_map*`.
- **Équipements** : aucune configuration n'est changée, aucun mot de passe n'est demandé. Les commandes de port sont à
  copier à la main.
- **Croisement des sources** : LLDP/CDP, spanning tree, tables MAC et ARP. Une liaison que personne n'annonce n'est tracée
  que si le spanning tree et les tables MAC sont d'accord.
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
| Switchs, par LibreNMS lui-même | rafraîchir les MAC, tester, réinterroger, redécouvrir | sur demande d'un administrateur |
| Internet | Composer (installation en plugin) ; liste des constructeurs (`wireshark.org`) | à l'installation ; sur demande d'un administrateur |
| Internet | alertes de sécurité et actualités : `cert.cyber.gouv.fr`, `raw.githubusercontent.com` (CISA), `services.nvd.nist.gov`, `www.lemondeinformatique.fr` | toutes les heures ; `NEWS = no` pour ne rien lire |

Rien d'autre ne sort du serveur, et la page ne charge rien depuis Internet, sauf la radio du Mode TV si elle est activée : le
navigateur de l'écran lit alors la station chez la radio, et les Paramètres interrogent l'annuaire `de1.api.radio-browser.info`.

## Équipements reconnus

- **Switchs** : tous ceux que LibreNMS suit. La façade est construite avec le modèle et les noms de ports ; elle est plus
  proche du vrai switch pour HPE (Comware, ProCurve), Aruba (dont CX), Extreme, Cisco, Netgear, Dell, Juniper, Ubiquiti et Allied Telesis.
  Les façades des autres marques que HPE sont faites d'après la documentation des fabricants, sans vrai switch à côté.
- **Pare-feux** : Stormshield, Fortinet, Palo Alto, Sophos, Netgate (pfSense), Deciso (OPNsense), avant et arrière. Ils sont
  regroupés par paire, et leur haute disponibilité est dite prouvée, déduite, coupée ou inconnue.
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

## Sur le serveur

| Quoi | Où |
|---|---|
| Logiciel (lecture seule) | `/opt/librepulse` |
| Réglages | `/etc/librepulse/librepulse.conf` |
| Compte de base, mot de passe tiré au hasard | `/etc/librepulse/db-account.env` |
| Données, sauvegardes | `/var/lib/librepulse/` |
| Journaux | `/var/log/librepulse/` |
| Tâches | `/etc/cron.d/librepulse` : collecte toutes les 5 minutes, demandes de la page chaque minute |

Une collecte prend environ 8 secondes pour 94 switchs. Une installation qui échoue est entièrement annulée ;
`uninstall.sh --purge` retire tout.
