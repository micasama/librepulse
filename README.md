# LibrePulse

**Tableau de bord des switchs pour LibreNMS** : la façade de chaque switch telle qu'on la voit dans la baie, l'état de
tous les ports d'un coup d'œil, la recherche d'un appareil par son nom, son IP ou son adresse MAC, la carte des liaisons
et un mode TV pour l'écran de supervision.

LibrePulse **lit** la base de LibreNMS et ne modifie aucun équipement. Seules exceptions : l'état PoE des ports,
lu sur les switchs par LibreNMS lui-même (`lnms snmp:walk`, lecture seule), et la carte LibreNMS « Switchs de bureau »,
que le logiciel redessine chaque semaine.

> LibrePulse est le nouveau nom de **Supervision Réseau** (versions 1 et 2).
>
> Version 3.0.0 (refonte complète, 18/12/2026). Elle s'installe à neuf : ce n'est pas une mise à jour de la 2.10.
> Les réglages utiles de la 2.10 se reprennent avec `tools/export-2.10.py` (voir le [guide](docs/GUIDE.md#reprendre-les-réglages-de-la-210)).

![Accueil : compteurs et switchs regroupés par entité](docs/captures/accueil.png)

| Façade d'un switch et fiche d'un port | Mode TV |
|---|---|
| ![Façade](docs/captures/facade.png) | ![Mode TV](docs/captures/mode-tv.png) |

| Recherche d'un appareil | Carte des liaisons |
|---|---|
| ![Recherche](docs/captures/recherche.png) | ![Carte](docs/captures/carte.png) |

*(captures réalisées sur des données fictives)*

## Ce que fait LibrePulse

- **Accueil** : compteurs (switchs joignables, alertes matériel, coupures sur 24 h, ports en erreur, switchs de bureau,
  ports lents, ports inutilisés, bornes Wi-Fi) ; un clic sur un compteur liste les ports concernés ; switchs regroupés
  par entité (sites, bâtiments, services).
- **Façade de chaque switch**, quelle que soit sa marque, piles comprises : état, vitesse, charge, erreurs, PoE, VLAN de
  chaque port ; **fiche du port** avec les appareils branchés, leur type et le **niveau de preuve** de ce type (manuel,
  certain, sûr, probable, à vérifier), les voisins LLDP/CDP et ce qu'il faut vérifier sur place.
- **Recherche** d'un switch, d'un appareil (nom, IP, adresse MAC sous toutes ses formes, constructeur) ou d'une
  description de port.
- **Carte des liaisons** entre équipements réseau, **bornes Wi-Fi** et le port où chacune est branchée, **VLAN** (tous
  les ports d'un VLAN sur tous les switchs), **réseaux IP** et leur DNS inverse, **trafic** sur 7 jours.
- **Mode TV** : écran mural, compteurs et problèmes en cours, pages qui défilent seules.
- **État** de LibrePulse (dernier passage, contrôle de la base LibreNMS, anomalies) et **état du serveur**
  (services, certificat HTTPS, sauvegardes) ; un administrateur peut relancer un service arrêté.
- **Corrections à la main** du nom ou du type d'un appareil et conventions de nommage, depuis la page.
- **Export CSV** de chaque liste. Interface en **français et en anglais** (langue du navigateur), thèmes clair et sombre.
- **Sécurisé** : réservé aux utilisateurs connectés à LibreNMS, actions sensibles réservées à ses administrateurs,
  compte de base de données en lecture seule (sauf la carte qu'il dessine), sauvegarde quotidienne.

## Installation rapide

Sur le serveur LibreNMS (Debian ou Ubuntu, nginx ou Apache), en root, depuis le dossier du logiciel :

```sh
git clone https://github.com/<compte>/librepulse.git
cd librepulse
sudo ./install.sh            # installe, ou réinstalle par-dessus en gardant réglages et données
sudo ./install.sh --check    # vérifie une installation, ne modifie rien
```

Puis ouvrir **`https://<votre serveur LibreNMS>/librepulse/`** en étant connecté à LibreNMS.

Ou **en plugin LibreNMS** : `sudo ./install.sh --plugin`. La page est alors servie par LibreNMS lui-même (aucun réglage
nginx ou Apache), avec une entrée **Plugins › LibrePulse** dans son menu, et reste en place après ses mises à jour.

Pas à pas, options, reprise des réglages de la 2.10, utilisation et dépannage : **[docs/GUIDE.md](docs/GUIDE.md)**.

## Prérequis

- LibreNMS (dossier `/opt/librenms` par défaut) servi par nginx ou Apache avec PHP-FPM, sur Debian ou Ubuntu
  (système de référence : Debian 13 ; essayé au labo sur Ubuntu 24.04 avec LibreNMS 26.10, et sur Ubuntu 25.10
  avec LibreNMS 26.12.1 en PHP 8.4, à côté de LibreNMS et en plugin).
  **LibreNMS 26.11 et suivants exigent PHP 8.4** (Debian 13 l'a d'origine).
- `python3` 3.9 ou plus et le paquet Debian `python3-pymysql` (l'installateur propose de l'installer ; jamais de pip).
- MariaDB ou MySQL : sur le même serveur pour que l'installateur crée le compte du logiciel, sinon à créer à la main
  (voir le guide).

## Organisation des fichiers

| Dossier | Contenu |
|---|---|
| `install.sh`, `uninstall.sh` | installation en une commande, vérification, retrait |
| `librepulse/` | moteur de collecte (paquet Python) : lecture de LibreNMS, analyse, documents JSON, tâches du serveur |
| `ui/` | la page : modules JavaScript natifs, sans compilation ni ressource extérieure |
| `server/` | `core.php` (le code PHP, commun) et `api.php` (page à côté de LibreNMS), modèles nginx, Apache, cron, logrotate |
| `librenms-plugin/` | le plugin LibreNMS (`install.sh --plugin`) : entrée de menu, page servie par LibreNMS |
| `contract/` | contrat de données entre moteur et page : schémas JSON versionnés et exemples |
| `config/` | exemple commenté du fichier de configuration |
| `tools/` | `export-2.10.py` : export des réglages d'une installation 2.10 |
| `tests/`, `bench/` | tests automatiques, banc de non-régression (fausse base LibreNMS) |
| `docs/` | guide (français), documentation technique (anglais), captures |

Documentation technique (en anglais) : [installation](docs/install.md), [moteur](docs/engine.md),
[contrat de données](docs/data-contract.md), [interface](docs/web-interface.md).

## Contribuer

Le code et la documentation technique sont en anglais, l'interface en français et en anglais. Avant de proposer une
modification :

```sh
npm ci                        # une fois : eslint (outil de développement seulement)
bash tests/lint.sh            # ruff, eslint, shellcheck, php -l
bash tests/run_tests.sh       # tests rapides, sans base de données ni réseau
```

La CI GitHub Actions relance ces contrôles à chaque proposition, plus le banc de non-régression sur MariaDB et les tests
de la page dans un navigateur, sous Debian 13 (Python 3.13, PHP 8.4). Détails : [docs/GUIDE.md](docs/GUIDE.md#tests-et-contributions).

## Licence et auteur

© 2026 micasama — licence **GPL-3.0-or-later** (voir [LICENCE](LICENCE)). Logiciel libre fourni sans garantie : à
relire et à tester avant une mise en production. Réalisé avec l'assistance d'une IA.

LibreNMS est un projet indépendant ([librenms.org](https://www.librenms.org/)) : LibrePulse n'en fait pas partie et
s'installe à côté, sans modifier son code.
