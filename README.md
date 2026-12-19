![Logo](docs/captures/social-preview.png)

*[English version](README.en.md)*

**Les switchs vus par LibreNMS, comme dans la baie.** La façade de chaque switch, l'état de chaque port et
l'appareil branché dessus, sur une seule page.

LibrePulse lit la base de LibreNMS. Il ne change la configuration d'aucun équipement.

![Accueil : compteurs et switchs regroupés par entité](docs/captures/accueil.png)

*Le même accueil en thème clair :*

![Accueil en thème clair](docs/captures/accueil-clair.png)

| Façade d'un switch et fiche d'un port | Mode TV |
|---|---|
| ![Façade](docs/captures/facade.png) | ![Mode TV](docs/captures/mode-tv.png) |

| Recherche d'un appareil | Carte des liaisons |
|---|---|
| ![Recherche](docs/captures/recherche.png) | ![Carte](docs/captures/carte.png) |

*(captures réalisées sur des données fictives)*

## Fonctions

- **Accueil** : compteurs (alertes, coupures, erreurs, ports libres ou lents…) et switchs regroupés par entité.
  Un clic sur un compteur affiche la liste des ports concernés.
- **Façade** de chaque switch, piles comprises, quelle que soit la marque. Elle montre l'état, la vitesse, le PoE et
  le VLAN de chaque port.
- **Fiche d'un port** : appareils branchés, leur type avec un niveau de preuve, voisins LLDP/CDP, graphes LibreNMS.
  On peut aussi imprimer une fiche d'intervention.
- **Recherche** d'un appareil par son nom, son IP ou son adresse MAC.
- **Vues** : carte des liaisons, bornes Wi-Fi, VLAN, réseaux IP et DNS inverse, trafic.
- **Mode TV** pour l'écran de supervision.
- **Export** Excel, CSV ou PDF.
- **Interface** en français et en anglais.
- **Sécurité** : seuls les utilisateurs connectés à LibreNMS ont accès à la page, et seuls ses administrateurs peuvent
  modifier.

## Installer

Prérequis : LibreNMS sur Debian ou Ubuntu (nginx ou Apache, PHP-FPM, MariaDB ou MySQL), Python 3.9 ou plus.
LibreNMS 26.11 et suivants exigent PHP 8.4.

1. Récupérer le logiciel sur le serveur LibreNMS : l'archive de la [dernière version](https://github.com/micasama/librepulse/releases/latest),
   ou `git clone https://github.com/micasama/librepulse.git`.
2. Depuis son dossier, en root, choisir **une** des deux façons :

   ```sh
   sudo ./install.sh            # page servie à côté de LibreNMS, par nginx ou Apache (détecté)
   sudo ./install.sh --plugin   # ou : plugin LibreNMS, menu Plugins › LibrePulse
   ```

3. Vérifier : `sudo ./install.sh --check`.
4. Ouvrir `https://<serveur LibreNMS>/librepulse/` en étant connecté à LibreNMS.

Relancer `install.sh` met à jour le logiciel sans toucher aux réglages ni aux données. Pour le retirer :
`sudo ./uninstall.sh`.

## Documentation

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
