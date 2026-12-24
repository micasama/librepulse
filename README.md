![Logo](docs/captures/social-preview.png)

*[English version](README.en.md)*

**Les switchs vus par LibreNMS, comme dans la baie.** La façade de chaque switch, l'état de chaque port et
l'appareil branché dessus, sur une seule page.

LibrePulse lit la base de LibreNMS. Il ne change la configuration d'aucun équipement.

![Accueil : compteurs et switchs regroupés par entité](docs/captures/accueil.png)

*Le même accueil en thème clair :*

![Accueil en thème clair](docs/captures/accueil-clair.png)

| Façade d'un switch | Mode TV |
|---|---|
| ![Façade](docs/captures/facade.png) | ![Mode TV](docs/captures/mode-tv.png) |

| Fiche d'un port | Carte des liaisons |
|---|---|
| ![Fiche d'un port](docs/captures/fiche-port.png) | ![Carte](docs/captures/carte.png) |

| Pare-feux | Recherche d'un appareil |
|---|---|
| ![Pare-feux](docs/captures/pare-feux.png) | ![Recherche](docs/captures/recherche.png) |

| Mode TV « Classique » | Maintenance LibreNMS |
|---|---|
| ![Mode TV Classique](docs/captures/mode-tv-classique.png) | ![Maintenance LibreNMS](docs/captures/maintenance.png) |

*(captures réalisées sur des données fictives)*

## Fonctions

- **Accueil** en trois groupes : vue d'ensemble (alertes, coupures, erreurs, ports libres ou lents…), switchs par entité
  et tableau de bord, dont « À traiter maintenant », un problème par ligne. Un clic sur un compteur affiche la liste des
  ports concernés. Tout se déplace et se redimensionne à la souris.
- **Façade** de chaque switch, piles comprises, quelle que soit la marque : elle est construite à partir du modèle et des
  noms de ports, au plus près du vrai switch pour HPE, Aruba, Extreme, Cisco, Netgear, Dell, Juniper, Ubiquiti et Allied
  Telesis. Elle montre l'état, la vitesse, le PoE et le VLAN de chaque port, et les ports agrégés.
- **Fiche d'un port** : appareils branchés, leur nom (DNS inverse, puis LLDP) et leur type avec un niveau de preuve,
  voisins, graphes LibreNMS, commandes à copier pour la marque du switch. On peut aussi imprimer une fiche
  d'intervention.
- **Carte des liaisons** : LLDP/CDP, spanning tree, tables MAC et ARP sont croisés. Une liaison que personne n'annonce
  n'est tracée que si le spanning tree et les tables MAC sont d'accord. Une agrégation est un seul trait, avec son nombre
  de câbles.
- **Pare-feux** regroupés par paire, avec leur haute disponibilité (prouvée, déduite, coupée ou inconnue) et leur boîtier,
  avant et arrière : Stormshield, Fortinet, Palo Alto, Sophos, Netgate, Deciso.
- **Recherche** d'un appareil par son nom, son IP ou son adresse MAC.
- **Vues** : bornes Wi-Fi, VLAN, réseaux IP et DNS inverse, trafic.
- **Mode TV** pour l'écran de supervision, cinq affichages au choix.
- **Conventions de nommage** : une forme de nom validée (`pc-####`, `mitel ####`) donne leur type à tous les appareils
  qui la suivent.
- **Maintenance LibreNMS** : tester, réinterroger ou redécouvrir un switch, mettre à jour la liste des constructeurs et
  vérifier l'installation, depuis la page (administrateurs).
- **Export** Excel, CSV ou PDF.
- **Interface** en français et en anglais.
- **Sécurité** : seuls les administrateurs de LibreNMS et les comptes en lecture globale ouvrent la page, et seuls les
  administrateurs peuvent modifier. La base de LibreNMS est seulement lue.

## Installer

### Prérequis minimum

Versions les plus anciennes essayées avec succès (détail : [docs/install.md](docs/install.md#minimum-versions)).

| Logiciel | Page à côté de LibreNMS | Plugin LibreNMS |
|---|---|---|
| LibreNMS | 24.2 | 24.10 |
| PHP | 8.1 | 8.2 |
| Python | 3.9 (essayé à partir de 3.10) | 3.9 (essayé à partir de 3.10) |
| PyMySQL (`python3-pymysql`) | 1.0.2 | 1.0.2 |
| MariaDB | 10.6 | 10.6 |
| ou MySQL | 8.0 | 8.0 |
| Serveur web | nginx 1.18 ou Apache 2.4, avec PHP-FPM | celui de LibreNMS |
| Système | Ubuntu 22.04 | Ubuntu 24.04 |

Debian 12 et 13 fournissent ces versions et ont été essayés. LibreNMS a ses propres exigences : PHP 8.2 depuis la 25.6 au plus tard, PHP 8.4 depuis la 26.11.

### En quatre étapes

1. Récupérer le logiciel sur le serveur LibreNMS : l'archive de la [dernière version](https://github.com/micasama/librepulse/releases/latest),
   ou `git clone https://github.com/micasama/librepulse.git`.
2. Vérifier que le serveur est prêt, sans rien modifier : `sudo ./install.sh --precheck` (ou `--precheck --plugin`).
3. Depuis le même dossier, choisir **une** des deux façons :

   ```sh
   sudo ./install.sh            # page servie à côté de LibreNMS, par nginx ou Apache (détecté)
   sudo ./install.sh --plugin   # ou : plugin LibreNMS, menu Plugins › LibrePulse
   ```

4. Ouvrir `https://<serveur LibreNMS>/librepulse/` en étant connecté à LibreNMS.

Si une étape échoue, l'installateur remet le serveur comme il était. `sudo ./install.sh --check` contrôle une
installation à tout moment. Relancer `install.sh` met à jour le logiciel sans toucher aux réglages ni aux données. Pour
le retirer : `sudo ./uninstall.sh`.

## Documentation

- [Notice courte](docs/NOTICE.md) : installer le plugin sur un LibreNMS en service, vérifier, retirer.
- [Fiche technique](docs/FICHE-TECHNIQUE.md) : versions, droits, flux réseau, équipements, fichiers, en une page.
- [Guide](docs/GUIDE.md) : installation pas à pas, utilisation, réglages, dépannage (en français).
- Documentation technique (en anglais) : [installation](docs/install.md), [moteur](docs/engine.md),
  [contrat de données](docs/data-contract.md), [interface](docs/web-interface.md).
- [Historique des versions](CHANGELOG.md).

## Contribuer

```sh
npm ci                     # une fois : eslint
bash tests/lint.sh         # ruff, eslint, shellcheck, php -l
bash tests/run_tests.sh    # tests rapides
```

La CI refait ces contrôles à chaque proposition, et lance en plus le banc de non-régression et les tests dans un
navigateur. Le code et la documentation technique sont en anglais.

## Licence

© 2026 micasama, licence **GPL-3.0-or-later** ([LICENCE](LICENCE)). Logiciel fourni sans garantie, réalisé avec
l'assistance d'une IA. LibreNMS ([librenms.org](https://www.librenms.org/)) est un projet indépendant.
