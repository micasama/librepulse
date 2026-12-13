# Supervision Réseau

**Tableau de bord des switchs pour LibreNMS** : la façade de chaque switch telle qu'on la voit dans la baie, l'état de tous
les ports en un coup d'œil, la recherche d'un poste par son nom, son IP ou son adresse MAC, et un mode TV pour l'écran de
supervision.

Tout repose sur les données que LibreNMS relève déjà : Supervision Réseau **lit** sa base et ne modifie aucun équipement.
Seule exception, facultative : l'état PoE de chaque port, que LibreNMS ne relève pas pour toutes les marques, est lu
sur les switchs par LibreNMS lui-même (`lnms snmp:walk`, lecture seule).

![Accueil : switchs regroupés par entité](docs/captures/accueil.png)

| Façade d'un switch | Mode TV |
|---|---|
| ![Façade](docs/captures/facade.png) | ![Mode TV](docs/captures/mode-tv.png) |

| Recherche d'un appareil | Bornes Wi-Fi |
|---|---|
| ![Recherche](docs/captures/recherche.png) | ![Bornes Wi-Fi](docs/captures/bornes-wifi.png) |

![Paramètres › Appareils : type de chaque appareil branché, avec son niveau de preuve](docs/captures/appareils.png)

*(captures réalisées sur des données fictives)*

## Ce que fait Supervision Réseau

- **Accueil** : les switchs regroupés par entité (sites, bâtiments, services), switchs injoignables, ports en erreur, coupures sur 24 h.
- **Façade de chaque switch**, quelle que soit sa marque (HPE/Aruba, ProCurve, Cisco, Juniper, MikroTik, Ubiquiti, Dell,
  Fortinet, Extreme, Zyxel, Netgear, TP-Link, Allied Telesis, Huawei…) : état, vitesse et charge de chaque port, voisins
  LLDP/CDP, VLAN, appareils branchés (nom, IP, adresse MAC, constructeur), puissance optique, PoE, switchs de bureau suspectés.
- **Ports libres** : ports inactifs depuis 30 ou 90 jours, par switch et par entité, repérés sur la façade.
- **Réseaux et DNS** : sous-réseaux découverts et DNS qui connaît les noms de chacun (autres domaines de l'organisation).
- **Aide-mémoire des commandes** : commandes utiles par marque (Comware, ProCurve, Aruba CX), avec le vrai nom de port.
- **Fiche d'intervention** : fiche A4 (PDF) d'un switch pour partir sur place.
- **Vue par VLAN** : un VLAN choisi, tous les ports qui le portent sur tous les switchs (accès et liaisons).
- **Recherche** d'un switch, d'un poste, d'une IP ou d'une adresse MAC : switch et port où l'appareil est branché.
- **Export** Excel, CSV ou PDF, de toutes les entités ou d'une seule.
- **État des services** : un bouton qui montre d'un coup d'œil si tout ce dont LibreNMS et la supervision ont besoin tourne.
- **Mode TV** : écran de supervision en direct, alerte sur coupure d'un port critique (liaison, serveur, borne, caméra…).
- **Carte LibreNMS** des switchs de bureau (petits switchs branchés sous un bureau), par site.
- **Sécurisé** : réservé aux utilisateurs connectés à LibreNMS, actions sensibles réservées aux administrateurs, en-têtes de
  sécurité, compte de base de données à droits limités, sauvegarde quotidienne.

## Installation rapide

Sur le serveur LibreNMS (Debian ou Ubuntu, nginx), en root :

```bash
git clone https://github.com/<compte>/supervision-reseau.git
cd supervision-reseau
sudo bash installer.sh --simulation     # facultatif : affiche ce qui sera fait, sans rien modifier
sudo bash installer.sh                  # installation : 3 questions, puis tout est automatique
```

Puis ouvrir **`https://<votre serveur LibreNMS>/supervision/`** en étant connecté à LibreNMS.

L'installateur vérifie les prérequis et l'intégrité des fichiers, lance les tests, crée la configuration, installe le
logiciel, pose les tâches planifiées et le bloc nginx, crée un compte de base de données à droits limités, fait une
première collecte et termine par un contrôle complet. Une version 1 déjà installée est reprise automatiquement.

**Guide pas à pas : [docs/INSTALLATION.md](docs/INSTALLATION.md)** · Utilisation, configuration, sécurité, dépannage :
[docs/GUIDE.md](docs/GUIDE.md) · Historique : [CHANGELOG.md](CHANGELOG.md)

## Prérequis

- LibreNMS installé (dossier `/opt/librenms` par défaut), avec nginx et PHP-FPM, sur Debian 11+ ou Ubuntu 22.04+.
- `python3` 3.9 ou plus (bibliothèque standard uniquement : rien à installer), client `mysql`, `curl`, `openssl`.
- MariaDB ou MySQL sur le même serveur (pour le compte à droits limités ; sinon option `--sans-compte`).
- Module nginx `auth_request` (présent dans les paquets nginx de Debian et Ubuntu).

## Organisation des fichiers

| Dossier | Contenu |
|---|---|
| `installer.sh`, `desinstaller.sh` | installation, mise à jour, migration ; retrait propre |
| `outils/` | outils en Python : collecte des switchs, carte, recherche, contrôle |
| `web/` | la page (`supervision.html`), ses styles (`css/`), ses modules (`js/`, un par partie) et ses actions côté serveur (`actions.php`) |
| `config/` | exemple commenté du fichier de configuration |
| `securite/` | bloc nginx, limitation de débit, compte de base de données à droits limités |
| `https/` | passage de LibreNMS en HTTPS (certificat d'une autorité locale, configuration nginx) |
| `systeme/` | tâches planifiées et rotation des journaux |
| `tests/` | tests automatiques (lancés par l'installateur) |
| `docs/` | guides et captures |

## Logiciel compagnon : Rapports Réseau

La détection des boucles réseau (rapport d'incident et alerte par mail) et les bulletins de santé quotidiens du réseau et de
l'infrastructure forment un logiciel séparé, **Rapports Réseau**, qui s'installe indépendamment, avant ou après celui-ci.
Installés ensemble, les rapports de boucle citent les switchs de bureau repérés par Supervision Réseau.

## Licence et auteur

© 2026 micasama — licence **GPL-3.0-or-later** (voir [LICENCE](LICENCE)). Logiciel libre fourni sans garantie : à
relire et à tester avant une mise en production. Réalisé avec l'assistance d'une IA.

LibreNMS est un projet indépendant ([librenms.org](https://www.librenms.org/)) : Supervision Réseau n'en fait pas partie et
s'installe à côté, sans modifier son code.
