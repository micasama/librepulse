# Notice : LibrePulse en plugin sur un LibreNMS en service

Pour la personne qui installe LibrePulse sur un serveur LibreNMS déjà utilisé. LibreNMS n'est
pas arrêté. Résumé en une page : [fiche technique](FICHE-TECHNIQUE.md). Le détail est dans le [guide](GUIDE.md) et dans [install.md](install.md) (en anglais).

## Ce que LibrePulse fait, et ne fait pas

- Il **lit** la base de LibreNMS toutes les 5 minutes, avec un compte qui n'a que le droit de lecture.
- Il ne se connecte à aucun équipement et ne change la configuration d'aucun équipement. Les commandes affichées dans la
  fiche d'un port sont à copier à la main.
- Lectures sur le réseau : l'état PoE (`POE = no` dans les réglages la coupe), les services, processus et logiciels des
  serveurs (`PROGRAMS = no`), le compteur de pages et les pièces d'usure des imprimantes (`PAGE_COUNTERS = no`), et pendant une boucle le broadcast des quelques ports où elle passe (`LOOP_WATCH = no`),
  demandés par LibreNMS lui-même en SNMP ; et le DNS inverse des adresses vues.
- Sur demande d'un administrateur seulement, **Paramètres › Maintenance LibreNMS** fait tester, réinterroger ou redécouvrir
  un switch par LibreNMS, comme en ligne de commande.
- Le catalogue des façades est livré avec LibrePulse. Il n'est téléchargé que si un administrateur clique sur « Mettre à jour ».
- La page n'est ouverte qu'aux administrateurs de LibreNMS et aux comptes en lecture globale (`global-read`), parce
  qu'elle montre tout le réseau. Seuls les administrateurs peuvent changer un réglage.
- Toutes les heures, le serveur lit sur Internet des listes publiques d'alertes de sécurité et d'actualités (CERT-FR, CISA,
  NVD, Le Monde Informatique), et toutes les six heures la dernière version publiée de LibrePulse (GitHub).
  Rien du réseau n'est envoyé. `NEWS = no` dans les réglages arrête ces lectures ; sans Internet, tout le reste fonctionne.

## Avant

| Il faut au moins | Version |
|---|---|
| LibreNMS | 24.10 |
| PHP | 8.2 (8.4 à partir de LibreNMS 26.11) |
| Python | 3.9, avec le paquet `python3-pymysql` |
| MariaDB, ou MySQL | 10.6, ou 8.0 |
| Système | Ubuntu 24.04 ou Debian 12 |

- Un accès root au serveur, et une sauvegarde ou un instantané de la machine, comme avant toute intervention.
- Essayé jusqu'à LibreNMS 26.12.2, PHP 8.5, Ubuntu 26.04 et Debian 13.
- Un accès à Internet pour Composer (`repo.packagist.org`). Derrière un proxy, ajouter son adresse au début de la
  commande d'installation : `sudo HTTPS_PROXY=http://proxy:3128 ./install.sh --plugin`.

## 1. Vérifier sans rien installer

Décompresser l'archive, entrer dans son dossier, puis :

```sh
sudo ./install.sh --precheck --plugin
```

Chaque point est affiché : `[ok]`, `[!]` à savoir, `[x]` à régler avant d'installer. Rien n'est écrit sur le serveur.

## 2. Installer

```sh
sudo ./install.sh --plugin
```

L'avancement de la première collecte s'affiche. Si une étape échoue, ou si l'installation est interrompue (Ctrl + C),
tout ce qui a été changé est remis comme avant ; le détail est gardé dans `/var/log/librepulse-install-failed.log`.

## 3. Contrôler

```sh
sudo ./install.sh --check
```

La dernière ligne doit être `Installation in order.` Ouvrir ensuite LibreNMS, menu **Plugins › LibrePulse**.

Si l'installation signale que la liste des constructeurs est vide, beaucoup d'appareils (téléphones, imprimantes…)
resteront « non identifiés ». LibreNMS la télécharge depuis Internet :

```sh
sudo -u librenms /opt/librenms/lnms maintenance:fetch-ouis
```

Le même téléchargement se lance depuis la page : **Paramètres › Maintenance LibreNMS**. Le serveur doit pouvoir joindre
`wireshark.org`.

## 4. Donner accès

Les administrateurs de LibreNMS ont déjà accès. Aux autres personnes, et au compte d'un écran TV, donner le rôle **lecture
globale** (`global-read`) dans LibreNMS ; un compte limité à quelques appareils est refusé.

## Mettre à jour une version déjà installée

Depuis le dossier de la nouvelle archive, les mêmes commandes, sans `--plugin` :

```sh
sudo ./install.sh --precheck
sudo ./install.sh
sudo ./install.sh --check
```

Les réglages, les données et la façon d'afficher la page (plugin ou à côté de LibreNMS) sont gardés. Rien n'est à vider sur les
postes : un onglet resté ouvert se recharge tout seul (avant la 3.1.1, le recharger une fois avec F5). Le pas à pas complet et le
retour à la version précédente sont dans le [guide](GUIDE.md#mettre-à-jour).

`install.sh` ne met pas à jour la liste des constructeurs (OUI), qui relie une adresse MAC à son fabricant. Si des appareils
récents restent « non identifiés », la mettre à jour avec **Paramètres › Maintenance LibreNMS** ou la commande de l'étape 3.

En venant d'une version d'avant la 3.0.4, la page n'est plus ouverte qu'aux administrateurs et à la lecture globale : penser au
compte de l'écran TV.

## Couper ou retirer

- Couper sans retirer : LibreNMS, **Plugin Admin**, désactiver LibrePulse.
- Retirer : `sudo /opt/librepulse/uninstall.sh` (garde les réglages et les données), ou
  `sudo /opt/librepulse/uninstall.sh --purge` (retire tout, compte de base de données compris).

## Si un modèle de switch est mal dessiné

La façade est construite à partir du modèle et des noms de ports. Dans **Paramètres › Façades**, le bouton de rapport
télécharge un fichier avec les modèles non reconnus : il ne contient ni nom d'équipement, ni adresse, et peut être joint à
une [demande](https://github.com/micasama/librepulse/issues).
