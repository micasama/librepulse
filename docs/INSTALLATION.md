# Installer Supervision Réseau, pas à pas

Durée : une dizaine de minutes. Toutes les commandes se tapent **sur le serveur LibreNMS, en root** (ou avec `sudo`).
Rien n'est modifié dans LibreNMS lui-même : Supervision Réseau s'installe à côté et peut être retiré à tout moment.

---

## Étape 1 — Vérifier les prérequis

```bash
ls /opt/librenms/.env                          # LibreNMS est bien là
python3 -V                                     # Python 3.9 ou plus
nginx -V 2>&1 | grep -o http_auth_request      # doit afficher : http_auth_request
command -v mysql curl openssl                  # trois chemins doivent s'afficher
```

S'il manque quelque chose : `apt install python3 mariadb-client curl openssl`.
LibreNMS ailleurs que dans `/opt/librenms` : ajouter `LIBRENMS_DIR=/chemin` devant les commandes de l'étape 3
(par exemple `sudo LIBRENMS_DIR=/srv/librenms bash installer.sh`).

Dans LibreNMS, deux réglages rendent la page plus riche (recommandés, non obligatoires) :

```bash
sudo -u librenms /opt/librenms/lnms config:set mac_oui.enabled true    # constructeur des appareils (registre IEEE)
```

et les modules de relevé `fdb-table`, `arp-table`, `discovery-protocols` (LLDP/CDP), `stp`, `vlans` actifs sur les switchs
(ils le sont par défaut).

## Étape 2 — Récupérer le logiciel

Avec git :

```bash
cd /tmp && git clone https://github.com/<compte>/supervision-reseau.git
```

ou avec l'archive d'une version (page *Releases* du dépôt) copiée dans `/tmp` :

```bash
cd /tmp && tar xzf supervision-reseau-2.0.0.tar.gz
```

## Étape 3 — Lancer l'installateur

D'abord une simulation, qui affiche tout ce qui sera fait sans rien modifier :

```bash
cd /tmp/supervision-reseau
sudo bash installer.sh --simulation
```

Puis l'installation :

```bash
sudo bash installer.sh
```

L'installateur pose **trois questions** (Entrée = valeur proposée) :

| Question | Exemple |
|---|---|
| Nom de votre organisation (affiché dans l'export PDF) | `Ville de Sainte-Exemple - Service informatique` |
| Adresse de LibreNMS (liens vers les équipements) | `https://librenms.exemple.fr` (proposée d'après LibreNMS) |
| Adresse d'une image PNG pour le logo (facultatif) | `https://www.exemple.fr/logo.png` |

Il fait ensuite, dans l'ordre, et s'arrête au moindre problème en disant pourquoi :

1. contrôle des prérequis et de l'intégrité des fichiers (empreintes SHA-256) ;
2. tests automatiques (dans un dossier temporaire, sur des données fictives) ;
3. création de la configuration `/etc/supervision-reseau/supervision.conf` ;
4. installation du logiciel dans `/opt/supervision-reseau` (en lecture seule pour le compte librenms) ;
5. reprise d'une version 1 si elle existe (voir plus bas) ;
6. publication de la page dans le dossier de LibreNMS (`html/supervision/`) ;
7. tâches planifiées (`/etc/cron.d/supervision-reseau`) et journaux (`/var/log/supervision-reseau/`) ;
8. bloc nginx : page réservée aux utilisateurs connectés à LibreNMS, actions sensibles réservées aux administrateurs,
   en-têtes de sécurité (copie du site nginx avant modification, retour arrière automatique en cas d'erreur) ;
9. compte de base de données `supervision` à droits limités (lecture seule ou presque) ;
10. première collecte, puis contrôle complet avec un verdict **CONFORME**.

Tout est noté dans `/var/log/supervision-reseau/installation.log`.

> **Configuration préparée à l'avance** (plusieurs serveurs, ou réinstallation) : déposez votre fichier avant de lancer
> l'installateur ; il ne pose alors aucune question et le garde tel quel.
>
> ```bash
> sudo install -d -m 750 -o root -g librenms /etc/supervision-reseau
> sudo install -m 640 -o root -g librenms supervision.conf /etc/supervision-reseau/supervision.conf
> ```

## Étape 4 — Ouvrir la page

Dans un navigateur, **connecté à LibreNMS** : `https://<votre serveur LibreNMS>/supervision/`

Sans session LibreNMS, la page renvoie vers l'écran de connexion de LibreNMS : c'est normal.
Les droits sont ceux de LibreNMS : un administrateur LibreNMS voit en plus les actions réservées (supprimer une sauvegarde,
enregistrer les réglages pour tous les postes).

## Étape 5 — Adapter la configuration

Un seul fichier, commenté ligne par ligne :

```bash
sudo nano /etc/supervision-reseau/supervision.conf
```

Le réglage à faire en premier :

**Les entités** — comment regrouper les switchs sur l'accueil. Une ligne par entité, d'après le nom des switchs :

```
ENTITE = Mairie  ; ^sw-mairie|^coeur    ; Hôtel de ville        ; i_mairie
ENTITE = Écoles  ; ecole                ; Groupes scolaires     ; i_ecole
ENTITE = Sports  ; piscine|gymnase      ; Équipements sportifs  ; i_sport
ENTITE = Autres  ; .                    ; Autres sites          ; site
```

Format : nom court ; motif cherché dans le nom du switch (expression régulière, sans tenir compte des majuscules) ;
nom complet ; icône. Le premier motif qui correspond l'emporte : garder en dernier une entité « `.` » qui prend tous les
autres switchs. La liste des icônes est dans le fichier ; elles se changent aussi depuis la page (Paramètres > Entités).

Les changements sont pris en compte au passage suivant des outils (5 minutes au plus). Pour les voir tout de suite :
bouton ⟳ de la page, ou

```bash
sudo -u librenms /opt/supervision-reseau/outils/collecte_switchs.py --tous
```

## Étape 6 — Vérifier

```bash
sudo -u librenms /opt/supervision-reseau/outils/controle_installation.py
```

Verdict attendu : **CONFORME**. Chaque point à corriger est suivi de la commande à lancer.

---

## Facultatif

### Passer LibreNMS en HTTPS

Si LibreNMS est encore en HTTP, deux scripts le font proprement (avec retour arrière). Avec un certificat d'une autorité
locale créée pour l'occasion :

```bash
sudo bash /opt/supervision-reseau/https/creer_certificat.sh     # autorité locale + certificat du serveur
sudo bash /opt/supervision-reseau/https/activer_https.sh        # nginx en HTTPS, HTTP redirigé, LibreNMS adapté
```

Le certificat de l'autorité (`/etc/ssl/librenms/ca-locale.crt`) est à diffuser sur les postes (GPO, racines de confiance).
Avec un certificat existant : le copier en `/etc/ssl/librenms/serveur.crt` et `serveur.key`, puis lancer seulement
`activer_https.sh`. Noms et adresse du certificat : clés `SERVEUR_NOMS` et `SERVEUR_IP` de la configuration.

### Détection des boucles et bulletins par mail

C'est le logiciel compagnon **Rapports Réseau**, séparé : il s'installe de la même façon (`installer.sh` de son dépôt).

### Bornes Wi-Fi Ruckus

Renseigner `WIFI_CONTROLEUR` dans la configuration, puis : `sudo python3 /opt/supervision-reseau/outils/wifi/ajout_bornes_ruckus.py`
(analyse seule, puis `--ajouter`).

---

## Mettre à jour

Récupérer la nouvelle version (`git pull`, ou la nouvelle archive), puis relancer l'installateur depuis son dossier :

```bash
cd /tmp/supervision-reseau && git pull && sudo bash installer.sh
```

La configuration, l'état et les réglages sont conservés ; une sauvegarde est faite avant de remplacer les fichiers.

## Venir de la version 1

La version 1 (scripts `facade_temps_reel.py`… dans `/opt/librenms/scripts`, page `/sw.html`) est reconnue et reprise par
`installer.sh` :

- mémoires (adresses MAC/IP, DNS), réglages communs de la page, logo et sauvegardes repris ;
- anciennes tâches planifiées de la page retirées (ou mises en commentaire si leur fichier contient autre chose) ;
- ancien bloc nginx remplacé ; les anciennes adresses `/sw.html` et `/sw/` renvoient vers `/supervision/` (favoris, écrans TV) ;
- anciens fichiers rangés dans `/opt/supervision-reseau/ancienne-version/` (à supprimer quand tout fonctionne).

**Les rapports de boucle et bulletins de la version 1** (`rapport_boucle.py`, `bulletin_infra.py`) ne sont pas touchés : ils
continuent de tourner, et `/rapports-boucle/` reste réservé aux sessions LibreNMS. Les reprendre ensuite avec **Rapports
Réseau** (son installateur migre leurs réglages, mails compris, et leurs historiques).

Seules les entités sont à réécrire dans la configuration (lignes `ENTITE`), puisqu'elles étaient écrites dans le code.
Le plus simple : préparer le fichier de configuration avec vos entités et le déposer **avant** de lancer l'installateur
(voir l'encadré de l'étape 3).

## Restaurer une sauvegarde

Chaque archive de *Paramètres > Sauvegarde* contient le logiciel, la configuration, l'état et
les fichiers système utiles. Sur le serveur (même neuf, avec LibreNMS déjà installé) :

```bash
mkdir /tmp/restauration && cd /tmp/restauration
tar xzf supervision-reseau-sauvegarde-AAAA-MM-JJ.tar.gz
sudo bash supervision-reseau-sauvegarde/restaurer.sh
```

Le script remet la configuration et l'état, puis relance `installer.sh --sans-tests --sans-integrite` sur le logiciel
sauvegardé (le contrôle d'intégrité est sauté car ce logiciel a pu être modifié sur place).

## Désinstaller

```bash
sudo bash /opt/supervision-reseau/desinstaller.sh            # garde la configuration
sudo bash /opt/supervision-reseau/desinstaller.sh --tout     # retire aussi la configuration et le compte de base
```

Une copie de la configuration, de l'état et des sauvegardes est gardée dans `/root/supervision-reseau-retire-<date>/`.

## En cas de problème

| Symptôme | Que faire |
|---|---|
| L'installateur s'arrête | Lire le message (`[!!]`) : il dit quoi corriger ; rien n'est modifié après le point d'arrêt. Journal : `/var/log/supervision-reseau/installation.log` |
| « Module nginx auth_request absent » | Installer un paquet nginx qui le contient (`nginx`, `nginx-full` ou `nginx-extras` sur Debian/Ubuntu) |
| « Site nginx de LibreNMS introuvable » | Indiquer le fichier : `sudo VHOST=/etc/nginx/sites-enabled/<fichier> bash installer.sh` |
| La page renvoie toujours vers la connexion | Se connecter à LibreNMS dans le même navigateur, puis recharger (Ctrl+F5) |
| Page vide ou « Liste des switchs introuvable » | Attendre 5 minutes, ou cliquer ⟳ ; sinon lire `/var/log/supervision-reseau/collecte.log` |

Plus de détails : [GUIDE.md](GUIDE.md), partie « Dépannage ».
