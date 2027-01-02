![Logo](docs/captures/social-preview.webp)

*[English version](README.en.md)*

**Les switchs vus par LibreNMS, comme dans la baie.** La façade de chaque switch, l'état de chaque port et
l'appareil branché dessus, sur une seule page.

LibrePulse lit la base de LibreNMS. Il ne change la configuration d'aucun équipement.

![Accueil : compteurs et switchs regroupés par entité](docs/captures/accueil.webp)

*Le même accueil en thème clair :*

![Accueil en thème clair](docs/captures/accueil-clair.webp)

| Santé du réseau : le bilan et la méthode, point par point | Suivre une boucle en direct, jusqu'au port |
|---|---|
| ![Santé du réseau](docs/captures/sante.webp) | ![Suivi d'une boucle](docs/captures/suivi-boucle.webp) |

| Façade d'un switch | Mode TV |
|---|---|
| ![Façade](docs/captures/facade.webp) | ![Mode TV](docs/captures/mode-tv.webp) |

| Fiche d'un port | Carte des liaisons |
|---|---|
| ![Fiche d'un port](docs/captures/fiche-port.webp) | ![Carte](docs/captures/carte.webp) |

| Pare-feux | Recherche d'un appareil |
|---|---|
| ![Pare-feux](docs/captures/pare-feux.webp) | ![Recherche](docs/captures/recherche.webp) |

| Alerte boucle : le port à débrancher | Alertes de sécurité |
|---|---|
| ![Alerte boucle](docs/captures/boucle.webp) | ![Alertes de sécurité](docs/captures/alertes.webp) |

| Mode TV : une entité ouverte | Décor d'hiver et menu Paramètres |
|---|---|
| ![Mode TV, entité ouverte](docs/captures/mode-tv-ouverture.webp) | ![Décor d'hiver](docs/captures/decor.webp) |

| Mode TV « Classique » | Logs du serveur |
|---|---|
| ![Mode TV Classique](docs/captures/mode-tv-classique.webp) | ![Logs du serveur](docs/captures/logs.webp) |

| Onduleurs : une ligne chacun, un clic ouvre le schéma | Bornes Wi-Fi |
|---|---|
| ![Onduleurs](docs/captures/onduleurs.webp) | ![Bornes Wi-Fi](docs/captures/bornes-wifi.webp) |

| Équipements : tout retrouver d'un coup | Serveurs physiques : une ligne chacun, un clic ouvre le dessin |
|---|---|
| ![Équipements](docs/captures/equipements.webp) | ![Serveurs physiques](docs/captures/serveurs.webp) |

| Imprimantes : toner, papier, pièces d'usure | Relevé des copies, avec leur prix |
|---|---|
| ![Imprimantes](docs/captures/imprimantes.webp) | ![Relevé des copies](docs/captures/copies.webp) |

| Fiche d'un équipement | Nom, lieu, marque et modèle à la main |
|---|---|
| ![Fiche d'un équipement](docs/captures/fiche-equipement.webp) | ![Modifier un équipement](docs/captures/modifier.webp) |

| Un accueil par compte | Alerte ignorée, avec son commentaire |
|---|---|
| ![Tableaux de bord par utilisateur](docs/captures/tableaux.webp) | ![Alerte ignorée](docs/captures/alerte-ignoree.webp) |

| Programmes surveillés d'un serveur | Choisir quoi surveiller |
|---|---|
| ![Programmes surveillés](docs/captures/programmes.webp) | ![Choisir quoi surveiller](docs/captures/programmes-choix.webp) |

| Seuils d'alerte : un curseur par seuil | Mise à jour en un clic |
|---|---|
| ![Seuils d'alerte](docs/captures/seuils.webp) | ![Mise à jour](docs/captures/mise-a-jour.webp) |

*(captures réalisées sur des données fictives)*

## Fonctions

- **Accueil** en trois groupes : vue d'ensemble (alertes, coupures, erreurs, ports libres ou lents…), switchs par entité
  et tableau de bord, dont « À traiter maintenant », un problème par ligne. Un clic sur un compteur affiche la liste des
  ports concernés. Tout se déplace et se redimensionne à la souris.
- **Un accueil par compte LibreNMS** : chacun arrange le sien, avec plusieurs tableaux de bord, privés ou partagés, et le retrouve
  sur tous ses postes.
- **Santé du réseau** : un bilan refait tout seul à chaque collecte, écrit pour tout informaticien. La météo du réseau, puis pour chaque
  point : ce que l'on voit, pourquoi c'est gênant et la méthode pas à pas. LibrePulse conseille, il ne change rien sur les switchs.
- **Façade** de chaque switch, piles comprises, quelle que soit la marque : elle est construite à partir du modèle et des
  noms de ports, au plus près du vrai switch pour HPE, Aruba, Extreme, Cisco, Netgear, Dell, Juniper, Ubiquiti et Allied
  Telesis. Elle montre l'état, la vitesse, le PoE et le VLAN de chaque port, et les ports agrégés.
- **Fiche d'un port** : appareils branchés, leur nom (DNS inverse, puis LLDP) et leur type avec un niveau de preuve,
  voisins, graphes LibreNMS, commandes à copier pour la marque du switch. On peut aussi imprimer une fiche
  d'intervention.
- **Carte des liaisons** : LLDP/CDP, spanning tree, tables MAC et ARP sont croisés. Une liaison que personne n'annonce
  n'est tracée que si le spanning tree et les tables MAC sont d'accord. Une agrégation est un seul trait, avec son nombre
  de câbles. Sous chaque switch, le nombre de bornes Wi-Fi et de caméras.
- **Pare-feux** regroupés par paire, avec leur haute disponibilité (prouvée, déduite, coupée ou inconnue) et leur boîtier,
  avant et arrière : Stormshield, Fortinet, Palo Alto, Sophos, Netgate, Deciso ; les autres modèles d'après le catalogue NetBox, livré avec
  LibrePulse.
- **Onduleurs** suivis par LibreNMS, quelle que soit la marque : une ligne chacun, agrandie d'un clic en un schéma, avec le secteur, le bypass, la charge par
  phase, la batterie et son autonomie. Une valeur que LibreNMS ne relève pas est un tiret.
- **Équipements** : tout ce que LibreNMS suit et tout ce que les switchs voient, sur une page, ce qui est en défaut en premier avec
  la raison. Quatre vignettes et un menu des types réduisent la liste sur place, avec une recherche et des filtres (état, marque, entité).
  Une ligne par équipement, ses boutons au bout (ignorer, compteurs, port du switch, page web), agrandie d'un clic.
  Serveurs physiques et stockages dessinés avant et arrière pour de nombreuses marques, VM et systèmes avec l'icône de leur système, onduleurs, bornes Wi-Fi, imprimantes avec leurs toners et leur papier quand LibreNMS les suit.
  Disques, alimentations, ventilateurs, processeurs, mémoire et volumes de chaque machine. Chaque port mène à celui du switch :
  câbles dessinés, fiche au clic. Nom, lieu, marque et modèle s'écrivent à la main quand SNMP ne les donne pas. Un serveur et sa
  carte de gestion (iDRAC, iLO…) sont réunis quand leur numéro de série est le même.
- **Imprimantes** : ce qu'il reste de toner, de papier, de place dans le bac de toner usagé, et les pièces d'usure à changer. Relevé des copies
  entre deux dates, par site, avec le prix d'une page, à imprimer ou à exporter pour refacturer.
- **Programmes des serveurs** : services Windows, processus et logiciels à surveiller, choisis dans la liste lue en SNMP, sans agent.
  Un programme arrêté est signalé sur la fiche du serveur et sur l'accueil.
- **Seuils d'alerte réglables** : un curseur par seuil, trois réglages tout prêts (Calme, Normal, Vigilant) et le nombre d'alertes que
  chaque réglage aurait données sur 7 jours.
- **« Comment c'est détecté ? »** : pour chaque alerte, ce qui est regardé, le seuil, le délai et les limites, en langage simple.
- **Alertes et ports à ignorer** : une panne connue s'ignore avec un commentaire obligatoire, gardé avec son auteur et sa date ;
  elle revient si elle s'aggrave. Un port qui coupe normalement s'ignore aussi : ses erreurs et une boucle restent signalées.
- **Switchs non suivis** : un port qui mène à un switch absent de LibreNMS est signalé, avec la façon de l'ajouter.
- **Boucles et tempêtes de broadcast** : un bandeau rouge nomme le port à débrancher, avec les compteurs que LibreNMS relève
  déjà. Un clic ouvre le suivi en direct : où aller, quoi faire, le chemin de switch en switch, et la page dit si le bon câble est débranché.
- **Alertes de sécurité** : CERT-FR (ANSSI), failles déjà exploitées de la CISA et CVE critiques, les marques trouvées sur le
  réseau d'abord ; recherche, tri et filtres. Rien du réseau n'est envoyé.
- **Recherche** d'un appareil par son nom, son IP ou son adresse MAC.
- **Vues** : bornes Wi-Fi, VLAN, réseaux IP et DNS inverse, trafic.
- **Mode TV** pour l'écran de supervision, cinq affichages au choix, dont la carte vivante en hexagones ; bandeau d'actualités et
  radio en option.
- **Conventions de nommage** : une forme de nom validée (`pc-####`, `mitel ####`) donne leur type à tous les appareils
  qui la suivent.
- **Mise à jour en un clic** : une nouvelle version s'installe depuis la page, avec retour possible à celle d'avant (administrateurs).
- **Maintenance LibreNMS** : tester, réinterroger ou redécouvrir un switch, mettre à jour la liste des constructeurs,
  vérifier l'installation et lire les logs du serveur, depuis la page (administrateurs).
- **Export** Excel, CSV ou PDF.
- **Interface** en français et en anglais, thème clair ou sombre, décors de saison au choix.
- **Sécurité** : seuls les administrateurs de LibreNMS et les comptes en lecture globale ouvrent la page, et seuls les
  administrateurs peuvent modifier. La base de LibreNMS est seulement lue.

## Compatibilité

Chaque ligne a été essayée avec succès, de l'installation à la page ouverte. `sudo ./install.sh --precheck` dit en une
minute si votre serveur convient, sans rien modifier.

| | Minimum, page à côté de LibreNMS | Minimum, plugin LibreNMS | Essayé jusqu'à |
|---|---|---|---|
| **LibreNMS** | 24.2 | 24.10 | 26.12.2 |
| **Ubuntu** | 22.04 | 24.04 | 26.04 |
| **Debian** | 12 | 12 | 13 |
| **PHP** | 8.1 | 8.2 | 8.5 |
| **Python** | 3.9 (essayé à partir de 3.10) | 3.9 (essayé à partir de 3.10) | 3.14 |
| **PyMySQL** (`python3-pymysql`) | 1.0.2 | 1.0.2 | celui d'Ubuntu 26.04 |
| **MariaDB** | 10.6 | 10.6 | 11.8 |
| **ou MySQL** | 8.0 | 8.0 | 8.4 |
| **Serveur web** | nginx 1.18 ou Apache 2.4, avec PHP-FPM | celui de LibreNMS | nginx et Apache |

LibreNMS a ses propres exigences : PHP 8.2 depuis la 25.6 au plus tard, PHP 8.4 depuis la 26.11. Le détail des serveurs
essayés est dans [docs/install.md](docs/install.md#minimum-versions).

**Navigateurs** : Chrome, Edge et les autres navigateurs à base de Chromium (essais automatiques), Firefox (essayé avec la version
ESR 153). Safari n'a pas été essayé. Le Mode TV est fait pour un grand écran, pas pour un téléphone.

**Équipements** : LibrePulse ne parle pas aux équipements, il lit LibreNMS. Tout switch suivi par LibreNMS est affiché.

| Équipement | Ce qui est reconnu | Comment c'est vérifié |
|---|---|---|
| Switchs HPE (Comware, ProCurve) | façade proche du vrai switch, commandes à copier | sur un vrai réseau en service |
| Switchs Aruba (dont CX), Extreme, Cisco (Catalyst, Nexus, Business), Juniper, Dell, Netgear, Ubiquiti, Allied Telesis | façade proche du vrai switch, commandes à copier | données d'essai et documentation des fabricants, sans vrai switch à côté |
| Autre marque ou modèle inconnu | façade construite avec les noms de ports | données d'essai |
| Pare-feux Stormshield, Fortinet, Palo Alto, Sophos, Netgate (pfSense), Deciso (OPNsense) | boîtier avant et arrière, paires, haute disponibilité | données d'essai et documentation des fabricants ; le modèle se confirme sur la page |
| Serveurs, stockages, onduleurs, bornes Wi-Fi, imprimantes et autres appareils suivis par LibreNMS | état, composants, alertes, port du switch ; dessin du modèle, ou boîtier fait d'après ce que LibreNMS relève | données d'essai et relevés publiés par LibreNMS |

Un switch mal dessiné ? **Paramètres › Façades** prépare un rapport sans nom ni adresse, à joindre à une
[demande](https://github.com/micasama/librepulse/issues).

## Installer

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
installation à tout moment. Pour le retirer : `sudo ./uninstall.sh`.

### Mettre à jour

Depuis le dossier de la nouvelle archive, les mêmes commandes. Réglages, données et façon d'afficher la page (à côté de
LibreNMS ou plugin) sont gardés ; rien n'est à vider sur les postes.

```sh
sudo ./install.sh --precheck && sudo ./install.sh && sudo ./install.sh --check
```

Le pas à pas, avec le contrôle de l'archive et le retour en arrière, est dans le [guide](docs/GUIDE.md#mettre-à-jour).

## Documentation

- [Nouveautés et historique des versions](CHANGELOG.md).
- [Notice courte](docs/NOTICE.md) : installer le plugin sur un LibreNMS en service, vérifier, retirer.
- [Fiche technique](docs/FICHE-TECHNIQUE.md) : versions, droits, flux réseau, équipements, fichiers, en une page.
- [Guide](docs/GUIDE.md) : installation pas à pas, utilisation, réglages, dépannage (en français).
- [Comment LibrePulse détecte](docs/DETECTION.md) : pour chaque alerte, ce qui est regardé, le seuil, le délai et les limites.
- Documentation technique (en anglais) : [installation](docs/install.md), [moteur](docs/engine.md),
  [contrat de données](docs/data-contract.md), [interface](docs/web-interface.md).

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
