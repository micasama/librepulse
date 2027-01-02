# Historique des versions

Numérotation : `majeure.mineure.correctif`. Depuis la version 3, le numéro n'est écrit qu'à un endroit :
`librepulse/__init__.py` (la page le lit dans les données ; le contrat de données a son propre numéro).

## 3.3.3 — 02/01/2027

- **Tous les équipements sur une seule page** : plus d'onglets en haut. Le menu de gauche choisit le type, avec le nombre d'équipements et, en
  orange, combien sont en défaut. Quatre vignettes (tous, à surveiller, ne répondent plus, pas encore dans LibreNMS) réduisent la liste sur
  place, et tous les chiffres suivent la recherche. Imprimantes : deux vignettes de plus, les pièces d'usure à changer et les pages du mois.
- **La même ligne pour tout le monde** : ordinateurs, téléphones, caméras et autres appareils vus par les switchs ont maintenant une ligne comme
  les imprimantes : logo, nom, adresse, switch et port, vitesse, VLAN, PoE, coupures. Un clic l'agrandit. Les imprimantes montrent leur
  compteur de pages dans la ligne.
- **Des boutons au bout de chaque ligne**, selon l'équipement : ignorer l'alerte, imprimer les compteurs, voir le port du switch, ouvrir sa page
  web. Le port s'ouvre dans un volet à droite, avec ses commandes, sans quitter la liste.
- **Bornes Wi-Fi et imprimantes** : une borne qui a eu des coupures, ou une imprimante avec une pièce bientôt usée, compte maintenant dans
  « à surveiller ».
- **Archive plus légère** : les images de la documentation pèsent quatre fois moins lourd, la mise à jour se télécharge plus vite.

## 3.3.2 — 01/01/2027

- **Vignette « Réorganisations du réseau »** : elle se retire avec « Organiser » (×) et ne revient plus toute seule. Pour la revoir, ajoutez-la
  de nouveau. L'alerte reste dans « À traiter maintenant ».
- **Bac de toner usagé** : une alerte orange prévient quand le bac d'une imprimante est presque plein (10 % de place restante), avant qu'elle
  s'arrête. Le seuil se règle dans Paramètres › Seuils d'alerte. Certaines imprimantes comptent à l'envers : LibrePulse le comprend en voyant le
  chiffre bouger ; avant cela, une alerte peut être fausse et « Ignorer » la retire. Il faut que LibreNMS lise les consommables de l'imprimante (SNMP).
- **Où est l'imprimante** : sa fiche montre l'entité du switch où elle est branchée, et le lieu noté dans LibreNMS ou avec « Modifier », même si
  LibreNMS ne la suit que par ping.
- **Compteur de pages** : la fiche d'une imprimante montre ses pages en noir et blanc, en couleur et au total, avec celles du mois. Le noir et la
  couleur sont lus sur les Toshiba, Canon, Konica Minolta, Sharp, Lexmark, Brother, HP et Xerox, et affichés seulement si leur somme retombe
  sur le total ; les autres marques donnent leur total. `PAGE_COUNTERS = no` dans `librepulse.conf` coupe cette lecture.
- **Relevé des copies** (Équipements › Imprimantes) : les pages faites entre deux dates, site par site, avec le prix d'une page. À imprimer, ou à
  exporter en Excel ou en CSV, pour refacturer. LibrePulse garde un relevé par jour à partir de l'installation : il n'y a rien avant.
- **Imprimer les compteurs** : un bouton sur la fiche d'une imprimante sort ses compteurs, ses pages et leur coût, pour ce mois-ci, le mois dernier
  ou cette année. Le relevé des copies peut aussi ne garder qu'une imprimante, pour le papier, l'Excel et le CSV.
- **Liste des imprimantes** : une par ligne, avec le logo de la marque, le réseau, ce qui ne va pas, et en couleur ce qu'il reste de toner, de
  papier, de place dans le bac de toner usagé et de vie aux pièces d'usure. Celles à traiter viennent en premier, et un clic agrandit la ligne.
  Des filtres ne gardent que celles hors réseau, avec un toner bas, ou une pièce d'usure à changer, bientôt à changer ou à vérifier.
- **Tous les équipements en lignes** : serveurs, stockage, VM et systèmes, onduleurs et bornes Wi-Fi ont la même liste que les imprimantes. Une
  ligne basse par équipement, avec le logo, le nom, le lieu, ce qui ne va pas, et en couleur l'état des pièces, la charge, la température, la
  batterie ou le remplissage des volumes. Ceux à traiter viennent en premier, des filtres ne gardent qu'un problème ou un système, et un clic
  agrandit la ligne sur place, avec le dessin et le port du switch. La recherche et les listes des autres appareils ont la même présentation.
- **Pièces d'usure** (Équipements › Imprimantes) : tambours, fours, courroies, rouleaux, kits et bacs de toner usagé de toutes les imprimantes.
  Celles qui ont une pièce à changer ou en panne passent en premier, en rouge, et sont signalées « à surveiller ». À imprimer, ou à exporter en
  Excel ou en CSV, avec le nombre de pièces à commander par type. LibrePulse croise les niveaux de LibreNMS avec les messages affichés par
  l'imprimante. Un niveau très bas que rien n'explique est « à vérifier », sans alerte : les marques ne comptent pas toutes dans le même sens.
- **Corrigé** : un switch non suivi, entendu à travers un switch suivi, était compté plusieurs fois dans « Santé du réseau ». Il ne l'est plus
  qu'une fois, là où il est branché. Et un lien vers une agrégation ouvre maintenant l'un de ses ports, au lieu de la page du switch seule.
- **Corrigé** : sur un serveur en PHP 8.1 (Ubuntu 22.04), les tableaux de bord ne s'enregistraient pas.

## 3.3.1 — 30/12/2026

**Nouveau**
- **Mise à jour en un clic** : la pastille « Version … disponible » ouvre **Paramètres › Mise à jour**. Un administrateur clique, confirme, et le
  serveur télécharge la version publiée sur GitHub, vérifie son empreinte, contrôle qu'il est prêt, l'installe et vérifie le résultat. Les
  étapes s'affichent une à une. Si l'une échoue, tout est remis comme avant et la page dit pourquoi. La version d'avant reste gardée :
  le bouton **Revenir** la remet en place. `SELF_UPDATE = no` dans `librepulse.conf` désactive ce bouton.
  Cette version-ci s'installe encore à la main ; le bouton sert à partir de la suivante.
- **Comment LibrePulse détecte** : une page explique chaque alerte en langage simple (boucles, spanning tree, erreurs, coupures, onduleurs,
  équipements, programmes…) : ce qui est regardé dans LibreNMS, le seuil, le délai et les limites. Le lien « Comment c'est détecté ? » l'ouvre
  au bon endroit depuis le détail des vignettes et « Santé du réseau ».
- **Bilan du réseau** : le message de l'accueil revient chaque semaine, le lundi à partir de 6 h, au lieu d'une seule fois par navigateur.
- **Vignette « Boucles »** : elle ne compte de nouveau que les boucles. Les signaux du spanning tree, qui prenaient sa place, ont leur propre
  vignette, « Réorganisations du réseau » : elle paraît toute seule tant que l'alerte dure, avec les étapes pour trouver la cause.
- **Seuils d'alerte réglables** (Paramètres › Seuils d'alerte) : un curseur par seuil, pour les boucles, le spanning tree, les ports à 10 Mb/s, le
  débit inhabituel, les onduleurs, les équipements et les programmes. Une phrase dit ce que fait chaque réglage, la valeur conseillée est
  repérée, et la page montre combien d'alertes il aurait données sur 7 jours. Trois réglages tout prêts : Calme, Normal, Vigilant.
  Réservé aux administrateurs, commun à tous, appliqué au relevé suivant. Sans rien toucher, les alertes restent celles de la 3.3.0.
- **Programmes surveillés** : le délai d'un serveur suit le réglage commun, sauf si vous en choisissez un autre pour lui. Les serveurs restés à
  10 minutes, la valeur d'origine, passent au réglage commun, lui aussi à 10 minutes.

**Corrections**
- Après une mise à jour, une page laissée sur « Paramètres » passe à la nouvelle version dès que la fenêtre est fermée.

## 3.3.0 — 29/12/2026

**Nouveau**
- **Santé du réseau** : un bilan des switchs et du réseau, refait tout seul à chaque collecte, dès l'installation. Il range ce qu'il trouve en
  trois groupes, « À corriger », « À améliorer » et « Données qui manquent », et donne pour chaque point ce que l'on voit, pourquoi c'est
  gênant, la méthode pour l'améliorer (avec la commande à copier) et quand il est réglé. Un second onglet donne l'état de chaque switch et par quoi
  commencer. Une donnée absente s'affiche « pas lu », jamais « en ordre ». LibrePulse conseille, il ne change rien sur les switchs.
- Le bilan est écrit pour tout informaticien, spécialiste du réseau ou non : météo du réseau, explication « En clair » de chaque point, difficulté,
  façon de lancer une commande et petit lexique.
- Le bilan a sa vignette sur l'accueil (à ajouter avec « Organiser » si vos vignettes sont déjà choisies), son lien en bas de page, un export PDF et un
  bouton « Ignorer » par point, avec commentaire. Un message sur l'accueil annonce le premier bilan, une seule fois.
- **Façades des modèles inconnus, d'après le catalogue NetBox** : un pare-feu (Check Point, SonicWall, WatchGuard, Cisco, Juniper…), une borne
  Wi-Fi ou un autre équipement dont LibrePulse n'a pas de façade est dessiné avec le nombre et le type de ses ports. Leur place est
  indicative, c'est écrit sous le dessin. Les façades de LibrePulse, les ports relevés par LibreNMS et vos choix passent toujours avant : aucune façade actuelle ne change.
- **Paramètres › Façades › Catalogue des façades** : le couper, le mettre à jour depuis une adresse, ou importer un fichier sur un serveur
  sans Internet. Le catalogue (5 195 modèles) est livré avec LibrePulse ; données de la communauté NetBox, licence CC0, sans les photos.
- **Programmes surveillés sur les serveurs** : services Windows, processus et logiciels installés, lus en SNMP par LibreNMS, sans agent. Sur
  la fiche d'un serveur, « Choisir quoi surveiller » montre ce qui y tourne ; un administrateur coche ce qui doit toujours être là, avec un
  seuil de mémoire facultatif pour un processus, et peut le demander aussi sur les autres machines. Un programme arrêté depuis
  10 minutes (réglable) est signalé sur la fiche, la page « Équipements » et « À traiter maintenant », avec le bouton « Ignorer ».
  Linux : processus et logiciels seulement, après une ligne à ajouter à `snmpd.conf`. `PROGRAMS = no` dans les réglages coupe ces lectures.
- Contrat de données 1.8.0 : `catalogue` dans `firewalls.json`, `equipment.json` et `server.json` ; `device_catalogue` dans `settings.json` ;
  `programs` et ses alertes dans `equipment.json`, documents `programs/<id>.json` et `program-settings.json` ; document `network-health.json`.

**Boucles réseau** (réglages vérifiés sur 30 jours de mesures d'un vrai réseau)
- **Port d'ordinaire calme** : l'alerte rouge part dès 300 paquets de broadcast par seconde s'il reçoit au moins 20 fois son habitude, au lieu
  d'attendre 1 000. Les liaisons chargées gardent le seuil `BROADCAST_STORM`.
- **Suivre une boucle en direct** : un clic sur une boucle ouvre sa page. Où aller et quoi faire, le chemin de switch en switch jusqu'au
  port, la courbe, tout ce qui s'est passé, et un rapport PDF. Pendant la boucle, les ports du chemin sont lus toutes les 15 secondes
  environ (lecture seule, par LibreNMS) : la page dit si le câble débranché était le bon. `LOOP_WATCH = no` coupe cette lecture.
- **Boucle entre plusieurs switchs** : l'anneau est reconnu et dessiné, avec le câble à couper en premier.
- **« C'est quoi, une boucle ? »** : une explication animée, avec des mots simples, et un petit lexique sur la page de suivi.
- **« Boucle retenue par le spanning tree »** n'est plus annoncé pour un poste allumé après la dernière découverte de LibreNMS.
- **Compteurs qui sautent** sur plusieurs ports d'un switch à la fois : ces relevés impossibles ne déclenchent plus d'alerte.

- **« Le réseau se réorganise sans arrêt »** (spanning tree) : une alerte orange paraît quand la topologie change sans arrêt, la nuit comme le jour (au moins 20 changements
  reçus par heure sur les 24 dernières heures). Les postes allumés le matin ne la déclenchent pas, et rien n'est à régler : LibrePulse l'apprend en une journée
  de relevés. Elle nomme le switch racine et donne, marque par marque, les commandes de lecture à copier pour remonter à la source.

**Switchs non suivis**
- **« Switch à ajouter »** : un switch qui s'annonce (LLDP, CDP) sans être dans LibreNMS est signalé avec son port, son modèle et son adresse
  quand elle est connue, au lieu de passer pour un serveur. Un nom d'usine jamais changé est signalé aussi.
- **Module cuivre dans un port SFP** : le port n'est plus annoncé « optique » et n'a plus les conseils de la fibre.
- Contrat 1.8.0 : `spanning_tree` dans `loops.json` ; `copper_module` d'un port ; raisons `neighbour` et `copper_module`, et `neighbour`, dans `relay` ; documents `loop-details.json` et `loop-live.json`, `ring` d'une boucle.

**Corrections** (relecture complète du code)
- **Voisins** : le port d'un voisin suivi porte le nom que LibreNMS lui connaît, au lieu de l'identifiant ou de l'adresse MAC annoncés par
  certaines marques. Quelques liaisons de la carte qui manquaient pour cette raison apparaissent.
- **« Switch non suivi »** n'est plus annoncé sur un port optique relié à un serveur suivi (hôte de machines virtuelles, par exemple).
- **Équipements** : les équipements suivis par nom DNS sont reconnus aussi par leur adresse ; les noms des bornes Wi-Fi sont retrouvés de la même façon.
- **Arista, imprimantes, machines virtuelles** : modules optiques d'Arista mieux classés, niveaux d'encre inconnus laissés de côté au lieu
  d'être montrés comme vides, cartes réseau des machines virtuelles Nutanix et Microsoft (SCVMM) reconnues.
- **Mini-switchs** : un port à 10 Gb/s ou plus n'est plus soupçonné, quelle que soit la marque.
- **Accueil** : « coupé depuis » donne la date quand la coupure n'est pas du jour ; les widgets ne laissent plus rien tourner en quittant la page ;
  le bandeau d'actualités garde la bonne place après un déplacement.
- **VLAN** : le nom de l'entité est écrit à la place de son code.
- **Pare-feux** : après un choix de modèle enregistré pour tout le monde, le navigateur voit de nouveau les choix des autres administrateurs ;
  FortiGate reconnu aussi sous les écritures « FGT » et « FortiWiFi ».
- **Impression** : le bandeau d'actualités ne sort plus sur le papier.
- **Guide** (page « Documentation ») : les listes s'affichent en listes, elles étaient collées en un seul paragraphe.
- **Carte** : la recherche garde l'appareil trouvé en évidence quand la carte se redessine (nouvelles données, autre filtre).
- **Fiche d'un serveur** : elle s'ouvre même si le fichier des programmes à surveiller est illisible.
- **Suivi d'une boucle** : les heures de la courbe ne se répètent plus et la dernière n'est plus coupée.
- **Accueil** : les huit vignettes de départ tiennent sur une ligne ; « 1 erreur/s » s'écrit au singulier.

## 3.2.1 — 28/12/2026

**Nouveau**
- **Ignorer une alerte d'un équipement, avec un commentaire obligatoire** : bouton « Ignorer » à côté de chaque alerte des serveurs, stockages,
  onduleurs, bornes Wi-Fi, imprimantes et autres équipements suivis (widgets « Santé », page « Équipements », fiches). Un « i » bleu montre le
  commentaire, son auteur et sa date ; « Modifier » et « Signaler à nouveau » au clic. L'alerte revient d'elle-même si elle s'aggrave, si elle
  touche un autre élément ou à la coupure suivante. La pièce en défaut reste en couleur sur le dessin. Le choix d'un administrateur vaut pour tout le monde.
- **Ignorer un port à surveiller** : bouton « Ignorer » pour chaque port signalé (page du switch, fiche du port, détail de la vignette
  « Ports qui coupent »), et « Tout ignorer » pour les ports d'un switch. Ses coupures ne sont plus signalées nulle part, Mode TV compris ;
  ses erreurs et une boucle le restent. « Signaler à nouveau » pour revenir. Le choix d'un administrateur vaut pour tout le monde.
- Un clic sur « N ports à surveiller », sur la vignette d'un switch, ouvre le switch avec ces ports allumés sur la façade.

**Corrections**
- **Pages en erreur après une mise à jour, en plugin LibreNMS** (« does not provide an export named… », bouton « Équipements » absent) :
  le navigateur gardait d'anciens fichiers et les mélangeait avec ceux de la nouvelle version. Les fichiers de la page ont maintenant une
  adresse nouvelle à chaque installation (une copie, sans lien : Composer et les mises à jour de LibreNMS n'y butent pas). Rien n'est à vider ni à recharger de force sur les postes.
- **Onglet resté ouvert pendant une mise à jour** : une page qui ne se charge plus recharge LibrePulse toute seule, une fois.
- **Boucle visible sur la vignette du switch** : l'accueil écrit « Boucle possible » (orange) ou « Boucle probable » (rouge) et le port en
  cause sur la vignette du switch, qui s'ouvre sur ce port. Le site le dit aussi, et le filtre « Avec alertes » en tient compte.
- Un port décrit comme celui d'un hôte de machines virtuelles (ESXi, Hyper-V, Proxmox) n'est plus annoncé comme menant à un switch non suivi.
- **Câble débranché entre deux ports d'un même switch** : « relié au même switch » disparaît à la collecte qui suit, dès qu'un des deux ports est
  inactif, sans attendre la découverte de LibreNMS (toutes les 6 heures).
- **En-tête de la page d'un switch sur une seule bande** en Full HD, avec les boutons du switch à droite.
- **Listes déroulantes lisibles** : une fois ouvertes sous Windows, certaines montraient un texte clair sur fond blanc (choix du switch dans
  « Maintenance LibreNMS »). Fond plein et bordure plus nette, en sombre et en clair.

## 3.2.0 — 28/12/2026

**À savoir avant de mettre à jour**
- Mise à jour depuis la 3.0.x ou la 3.1.x : relancer `install.sh` depuis la nouvelle archive. Réglages, données et façon d'afficher la
  page (à côté de LibreNMS ou plugin) sont gardés. Mêmes versions minimum que la 3.1.
- Une page restée ouverte depuis une version d'avant la 3.1.1 est à recharger une fois (F5).

**Tableaux de bord par utilisateur**
- **Un accueil par compte LibreNMS** : vignettes, widgets, ordre, sites affichés, thème, décor, langue et ports surveillés
  suivent la personne sur tous ses postes. Ce que l'un change ne touche pas l'accueil des autres, même entre
  administrateurs.
- **Plusieurs tableaux par compte**, avec le nouveau bouton à côté de la recherche. Un tableau est privé ou partagé : les autres
  regardent et copient un tableau partagé, sans le modifier.
- **À la première connexion**, l'accueil du navigateur devient le premier tableau du compte. Si plusieurs personnes utilisaient
  le même navigateur, la première connectée le reprend, les autres partent de l'accueil commun.
- Le titre, le logo et le Mode TV restent communs. Les tableaux sont dans la sauvegarde quotidienne.

**Équipements**
- **Tout le réseau sur une page** : la vue d'ensemble a une vignette par sorte d'équipement, rangées en quatre familles
  (serveurs et infrastructure, postes et impression, bâtiment et sécurité, réseau), et ce qui est à regarder en premier. Y sont tous
  les appareils que LibreNMS suit, y compris ceux qui n'apparaissaient nulle part (routeurs, box, sites distants en ping), et tous
  ceux que les switchs voient. Un appareil présent des deux côtés n'est compté qu'une fois.
- **Recherche** par nom, lieu, adresse IP, MAC, marque, modèle, switch, port ou description, sans se soucier des accents, avec des
  filtres (état, marque, entité, sorte d'équipement). La recherche reste dans l'adresse de la page et s'exporte en CSV.
- **Nom, lieu, marque et modèle à la main** : le bouton « Modifier » (administrateurs) complète ou corrige ce que SNMP ne donne pas,
  pour tout appareil : serveur, stockage, onduleur, borne Wi-Fi, imprimante, pare-feu (nom et lieu), switch, et tout ce que les switchs
  voient. Le changement se voit aussitôt sur tous les postes et se retrouve dans la recherche. Un champ vide reprend la valeur de
  LibreNMS, qui n'est jamais modifié.
- **Imprimantes** : celles que LibreNMS suit montrent leurs toners et leur papier ; les autres sont en liste avec leur port.
- **Façades** pour les serveurs et stockages Dell, HPE, Lenovo, IBM, Cisco, Fujitsu, Huawei, Supermicro, Oracle, NetApp, Pure Storage,
  Synology, QNAP, Netgear, Buffalo, Asustor et d'autres, en rack, en tour, en lame ou de bureau. Un modèle qui n'est pas dans le catalogue a
  un boîtier dessiné d'après ce que LibreNMS relève (disques, alimentations, ventilateurs, ports), et la page le dit. Les
  imprimantes ont un dessin selon leur famille, avec leurs bacs et leurs toners, et les routeurs un boîtier avec leurs ports.
- **Ports et liaisons** : la fiche d'un serveur, d'un stockage ou d'un autre équipement dessine ses câbles jusqu'aux ports des switchs.
  Un clic sur un port de la façade arrière ou sur un câble ouvre une fiche à droite : port du switch, débits, erreurs et VLAN des
  deux côtés, machines virtuelles vues par ce port. Un trait en pointillés signale d'autres appareils sur le même port du switch.
- **Vignettes de l'accueil** : celles des appareils (serveurs, imprimantes, caméras…) ouvrent leur page dans Équipements.
- Les boutons « Onduleurs » et « Bornes Wi-Fi » quittent l'accueil ; leurs anciennes adresses ouvrent le bon onglet.
- **Avant et arrière plus vrais** pour les Dell PowerEdge 1U, PowerStore et Data Domain, les Synology de bureau et les QNAP 1U à
  quatre baies : disques à leur place, alimentations, ports réseau allumés ou éteints, et l'intérieur du serveur sur sa fiche.
  Un voyant rouge est un défaut signalé par LibreNMS. L'emplacement des cartes et le nombre de baies vides sont indicatifs.
  Les autres modèles gardent le schéma d'avant.
- **VM et systèmes** : icône et version du système, processeur, mémoire, débit, swap, coupures en 30 jours, port du switch,
  sessions et processus, étendues d'un serveur DHCP Windows ; les machines virtuelles d'un hôte (VMware, Proxmox, libvirt,
  XCP-ng) sur la fiche de cet hôte. Ce que LibreNMS ne relève pas n'est pas affiché. Filtre par système.
- **Logos des marques** : ceux que le LibreNMS de l'installation possède déjà. Pour une marque qu'il n'a pas, ou pour changer un
  logo : Paramètres › Apparence › Logos des marques.

**Ports**
- **Port qui mène à un switch non suivi** : un port optique ou très chargé, sans voisin annoncé, n'est plus présenté comme un
  téléphone ou un poste. Sa fiche dit qu'un switch ou un appareil intermédiaire est probable, nomme celui qui est vu derrière et explique
  comment l'ajouter dans LibreNMS. La fiche d'un onduleur le dit aussi. L'accueil donne la liste de ces ports.
- **Noms de ports de plus de marques** : TP-Link, FS, SONiC (Edgecore, Dell), Moxa, Extreme VOSS, 3Com, Siemens, Supermicro, Ruijie et ports
  2,5 Gbit/s. Les ports sont mieux comptés et mieux placés sur la façade ; ports console et RS-232 n'y sont plus.

**Marques**
- Vérifié sur 1 603 relevés publiés par LibreNMS (toutes marques confondues) : aucune erreur de lecture. Marques mieux reconnues pour les
  switchs, serveurs, stockages, onduleurs (ABB, Eltek, Generex, Ubiquiti, Delta) et imprimantes.

**Corrections**
- **Fausses alertes en moins** : bac d'alimentation manuelle vide d'une imprimante, emplacement inutilisé d'un serveur, ventilateur sans mesure,
  volumes internes d'une imprimante ou d'une borne.
- **Un appareil aux relevés inattendus** est laissé de côté et signalé dans « État », sans priver la page du reste.
- « Collecter maintenant » gardait en mémoire le trafic des ports surveillés par les réglages communs seulement ; ceux de chaque compte y sont.
- Une demande au serveur qui échoue est dite « en échec » : elle pouvait rester « en cours ».
- Corriger un appareil : le type reconnu automatiquement reste proposé. Changer seulement le nom d'un appareil non identifié en faisait un
  ordinateur.

**Données**
- Contrat de données 1.7.0 : document `brands.json`, nouvelles clés facultatives et nouvelles sortes dans `equipment.json`, `relay` sur les ports,
  `followed`, `brand` et `location` dans `corrections.json`.

**Interface**
- **Lien de retour plus visible** : « Tous les switchs », « Tous les onduleurs », « Pare-feux »… en pastille bleue avec sa flèche,
  en haut de chaque page ; la même sur les pages « Code source » et « Guide ».

## 3.1.1 — 27/12/2026

- **Onglet resté ouvert pendant une mise à jour** : il gardait l'ancienne page, avec de nouvelles données, et les nouveautés
  (bouton « Équipements » par exemple) n'y apparaissaient pas. La page se recharge maintenant toute seule quand LibrePulse
  change de version, sauf pendant une saisie, une fenêtre ouverte ou le Mode TV en plein écran.
- **Installation pendant une collecte** : `install.sh` attend la fin de la collecte en cours, cinq minutes au plus, puis lit
  les données avec la nouvelle version. Il ne la relançait pas : les nouveautés manquaient jusqu'au passage suivant.
- `install.sh --check` dit si les données de la page viennent de la version installée.

## 3.1.0 — 27/12/2026

**À savoir avant de mettre à jour**
- Mise à jour depuis la 3.0.x : relancer `install.sh` depuis la nouvelle archive. Réglages, données et façon d'afficher la
  page (à côté de LibreNMS ou plugin) sont gardés. Mêmes versions minimum que la 3.0.4.
- **Le serveur lit maintenant Internet toutes les heures** pour les alertes de sécurité et les actualités : `cert.cyber.gouv.fr`,
  `raw.githubusercontent.com`, `services.nvd.nist.gov`, `www.lemondeinformatique.fr`, et toutes les six heures
  `api.github.com` (nouvelle version de LibrePulse), en direct ou par un proxy. Rien du réseau n'est envoyé, le tri se fait sur le serveur. `NEWS = no` dans `librepulse.conf` l'arrête ; sans Internet, tout le
  reste fonctionne.
- La règle de sécurité de la page (CSP) change pour la radio du Mode TV : `install.sh` met à jour celle de nginx ou d'Apache.

**Boucles réseau**
- **Boucles réseau et tempêtes de broadcast** : LibrePulse trouve le port par lequel la tempête entre, avec les compteurs
  que LibreNMS relève déjà. Un bandeau rouge « Alerte boucle » défile en haut de toutes les pages et du mode TV : port à
  débrancher, depuis quand, broadcast par seconde et niveau habituel ; « Voir le port », « Masquer 1 h ». Vignette
  « Boucles » (en tête toute seule pendant une tempête), ligne dans « À traiter maintenant », port entouré sur la façade,
  broadcast reçu dans la fiche du port. Une liaison qui ne fait que transporter la tempête n'est jamais accusée. Seuil
  réglable : `BROADCAST_STORM` (1000 paquets par seconde).

**Onduleurs**
- **Page « Onduleurs »** : un schéma par onduleur suivi par LibreNMS, quelle que soit la marque. Entrée et sortie phase par
  phase (tension, courant, puissance, charge), bypass, source de la sortie, batterie en dix barres avec autonomie, température
  et tension, alarmes, dernier test, date de remplacement, prises et sondes. Une fiche par onduleur, avec la prise réseau, le
  switch et le VLAN où sa carte est branchée. Une valeur que LibreNMS ne relève pas est un tiret, jamais un zéro.
- **Vignette « Onduleurs »** : les onduleurs suivis d'abord, avec leur état et un lien vers leur fiche, puis ceux que les
  switchs voient sur le réseau sans que LibreNMS les suive. La fiche d'un port mène aussi à celle de l'onduleur branché dessus.
- **Widget « Santé des onduleurs »** : les onduleurs de votre choix en un coup d'œil. « Réduire » n'en garde qu'une ligne
  chacun : état, batterie, autonomie.

**Équipements**
- **Page « Équipements »** : les serveurs, stockages et contrôleurs Wi-Fi suivis par LibreNMS, quelle que soit la marque. Un
  schéma par machine : disques, grappes RAID, ventilateurs, processeurs, barrettes, alimentations, puis processeur, mémoire et
  volumes. Un serveur et sa carte de gestion (iDRAC, iLO…) sont réunis quand leur numéro de série est le même. Une fiche par
  machine, avec ses sondes et le port de switch où elle est branchée. Une valeur que LibreNMS ne relève pas n'est pas affichée,
  jamais remplacée par un zéro. Une machine seulement testée par ping est listée à part.
- La fiche d'un port et les vignettes « Serveurs », « Stockage » et « Contrôleurs Wi-Fi » mènent à cette page.
- **Widget « Santé des équipements »** : les machines de votre choix, une ligne chacune, à déplier pour voir les chiffres.

**Mise à jour disponible**
- Quand une version plus récente de LibrePulse est publiée, le bas de page l'indique à côté du numéro de version ; un clic
  ouvre la page de cette version. Lu toutes les six heures par le serveur ; rien n'est installé tout seul. Tant que les
  versions de LibrePulse ne sont pas publiques sur GitHub, rien ne s'affiche.

**Alertes de sécurité et actualités**
- **Alertes de sécurité** : CERT-FR (ANSSI), failles déjà exploitées de la CISA et CVE critiques, les marques trouvées sur le
  réseau d'abord. Bandeau bleu défilant sur l'accueil (il devient rouge pendant une boucle), page « Alertes de sécurité » avec
  les versions touchées et celles lues ici, « Marquer traitée », produits à suivre. « Marque vue ici » ne veut pas dire
  « vulnérable » : la version reste à vérifier. Recherche (nom, marque, CVE, version touchée), tri par date, nom ou criticité,
  filtres par criticité, date et marque ; l'adresse de la page garde les choix. Survoler une marque montre ses alertes, un
  clic les garde. Chaque type d'alerte a sa couleur, son dessin et le nom de l'organisme.
- **Actualités au Mode TV** : bandeau de chaîne d'information, failles et actualités tech à tour de rôle ; il disparaît pendant
  une panne. Réglages communs dans Paramètres › Alertes et actualités.

**Mode TV**
- **Mode TV, Carte vivante** : les entités sont des hexagones, aux couleurs et avec l'icône de leur carte d'accueil. Chacune
  s'ouvre à tour de rôle, celles qui ont un problème d'abord, avec un petit hexagone par switch : nom, état, ports actifs.
  Quand une entité tombe en panne, elle s'ouvre tout de suite. Une entité de plus de 30 switchs
  environ s'affiche en plusieurs pages, les problèmes sur la première (30, 45 ou 60 au choix). Au-delà de 30 entités, la carte garde ses
  cercles reliés.
- **Quatre niveaux d'effets** (Paramètres › Mode TV, quand la Carte vivante est choisie) : Aucun, Calme, Dynamique, Spectaculaire. Le niveau baisse tout seul si
  l'écran n'est pas assez puissant. Temps par entité et entités ouvertes au choix.
- **Radio au Mode TV**, désactivée par défaut : six stations de Radio France, d'autres à ajouter à la main ou par l'annuaire
  libre radio-browser.info, source modifiable et testable, source de secours, volume, horaires, coupure pendant une panne.
  Le navigateur lit la station directement chez la radio : la règle de sécurité de la page (CSP) autorise maintenant le son
  en `https:` et cet annuaire, rien d'autre. Relancer `install.sh` met à jour celle de nginx ou d'Apache.
- **Boutons « Plein écran » et « Quitter le mode TV »** plus grands et plus visibles, dans le panneau de gauche au lieu d'être
  collés à son bord. « Plein écran » disparaît quand l'écran l'est déjà.

**Pages**
- **Caméras sur la carte des liaisons** : un badge violet avec leur nombre sous chaque switch qui en porte, à côté de celui des
  bornes Wi-Fi ; total au-dessus de la carte, légende, et nombre dans l'encart du switch pointé. Badge plein : caméras branchées
  sur le switch. Badge en pointillé : caméras vues derrière un port qui mène à d'autres équipements, prise exacte inconnue.
- **Filtres « Avec alertes » et « Injoignables »** à côté du titre « Switchs », avec une icône et le nombre de switchs.
- **Bouton « Réseaux et DNS »** : le même nom que la page qu'il ouvre.
- **Recherche de l'accueil** : loupe dans une pastille aux couleurs du logo, barre plus haute, texte d'aide qui n'est plus coupé.
- **Page d'un switch** : la liste des ports s'affiche en entier, sans ascenseur à elle. Les titres des colonnes restent
  visibles sous l'en-tête quand la page défile (écrans d'au moins 1480 pixels de large).
- **Façade** : l'étiquette du port pointé ou sélectionné passe en jaune, comme le port, et les autres étiquettes s'estompent.
- **Fiche d'intervention** : le logo est en tête de la fiche, le logo personnalisé s'il y en a un, sinon celui de LibrePulse.
- **Ajouter un widget** : le menu indique les widgets déjà en place, et combien de fois ; ils peuvent toujours être ajoutés.
- **« À traiter maintenant »** : plus de bouton « Réduire », la liste est toujours affichée en entier.
- **Commandes utiles** : le titre, la croix et la recherche restent en place, seule la liste défile, avec un ascenseur
  arrondi ; croix bien visible ; un clic à côté ferme la fenêtre ; la touche Entrée dans la recherche ne la ferme plus.
- **Bouton « Haut de page »** en bas à droite de toutes les pages, sauf le mode TV, dès que la page a défilé.
- **Ascenseurs** aux couleurs de LibrePulse (dégradé bleu vers cyan, arrondis), dans toutes les pages, tableaux et fenêtres.
  Sous Firefox, qui ne permet pas le dégradé : fins et bleus.
- **Décor** dans le menu du bouton Paramètres : hiver, printemps, été ou automne sur toutes les pages (guirlande, logo habillé,
  neige, fleurs, sable ou feuilles sur les cartes). « Aucun » par défaut, choix gardé par chaque navigateur. Rien au Mode TV ni
  à l'impression, rien pendant une alerte boucle ; tout reste immobile si le système demande moins de mouvements.
- **Menu Paramètres** : « Mettre à jour maintenant » devient « Relire les données LibreNMS », en bas du menu.

**Serveur**
- **Logs du serveur** dans Paramètres › Maintenance LibreNMS, pour les administrateurs : un menu déroulant choisit le log
  (LibreNMS, LibrePulse, ou système : serveur web, PHP, base de données, cron, erreurs du système), avec niveau, recherche,
  suivi en direct, copie et téléchargement. Lecture seule, liste fermée, mots de passe et communautés SNMP masqués. Les logs
  du système sont lus par la tâche root de LibrePulse et arrivent dans la minute ; `SYSTEM_LOGS = no` les désactive.

**Compatibilité**
- **MySQL 8.0 et 8.4** essayés, mêmes données que sous MariaDB. L'installation échouait quand LibreNMS joint MySQL par
  l'adresse 127.0.0.1 (`DB_HOST`) : la connexion passe désormais en chiffré, sans paquet de plus.
- **Debian 12 et 13** essayés, avec nginx, avec Apache et en plugin.
- **Ubuntu 26.04** essayé, avec PHP 8.5, Python 3.14 et MariaDB 11.8. LibreNMS essayé de la 24.3 à la 26.12.2.
- **Firefox** essayé sur toutes les pages. Section « Compatibilité » dans le README : systèmes, versions, navigateurs, marques.

**Corrections de la relecture finale**
- Quand LibreNMS ne relève plus les switchs ou leurs tables MAC, la page le dit (bandeau, date du dernier relevé) et les
  vignettes d'appareils affichent « – » : elles affichaient 0 sous « Données à jour ».
- Alerte ouverte depuis le bandeau : elle pouvait perdre sa surbrillance quand une marque s'affichait sous la souris.
- Carte vivante : le tour des entités recommençait au début à chaque nouveau relevé ; il reprend où il en était.
- Réglages de la radio : une adresse en cours de saisie n'est plus perdue quand la fenêtre se redessine.
- Firefox : les ascenseurs restaient gris.
- Page « État de LibrePulse » : la version de la base de données était écrite à côté du nom LibreNMS.

## 3.0.4 — 22/12/2026

**À savoir avant de mettre à jour**
- LibrePulse ne fait plus que **lire** la base de LibreNMS par défaut. La carte « Switchs de bureau » dessinée dans
  LibreNMS s'active avec `install.sh --desk-map`. Une installation 3.0.3, où elle était toujours active, la garde.
- **Accès limité** : la page montre tout le réseau, elle ne s'ouvre donc plus qu'aux administrateurs de LibreNMS et aux
  comptes en lecture globale (`global-read`). Un compte limité à quelques appareils est refusé ; le compte d'un écran TV
  doit avoir ce rôle.
- Versions minimum : LibreNMS 24.2 et PHP 8.1 (24.10 et PHP 8.2 en plugin), MariaDB 10.6.

**Installation**
- **`install.sh --precheck`** dit si le serveur est prêt, sans rien modifier : versions, serveur web, droits, place,
  base de LibreNMS. Les mêmes contrôles passent avant toute installation.
- **Retour arrière complet** : si une étape échoue ou si l'installation est interrompue, fichiers, compte de base,
  serveur web, plugin et tâches sont remis comme avant, et l'installateur rend toujours la main.
- L'installateur n'écrit plus lui-même (root) dans le dossier des journaux, qui appartient à l'utilisateur de LibreNMS,
  reprend les journaux créés par root jusqu'à la 3.0.3, et refuse un nom de base de données inhabituel.
- La première collecte affiche son avancement et laisse le PoE et la plupart des noms DNS aux passages suivants.
- **La page s'ouvre avec toutes les versions de LibreNMS depuis la 24.2** : à côté de LibreNMS, elle répondait comme
  si personne n'était connecté sur les versions essayées avant la 26.12. Le plugin s'installe aussi sur les versions
  antérieures (réglage de Composer refusé), et demande le second facteur quand LibreNMS l'exige.
- Notice courte pour installer le plugin sur un LibreNMS en service (`docs/NOTICE.md`), et fiche technique d'une page
  (`docs/FICHE-TECHNIQUE.md`).

**Liaisons et carte**
- LLDP/CDP, spanning tree, tables MAC et ARP sont **croisés**. Une liaison que personne n'annonce est tracée en
  pointillé, « déduite », seulement si le spanning tree et les tables MAC sont d'accord ; sinon elle est signalée.
- Les ports d'une agrégation sont reconnus dans LibreNMS (`ports_stack` était lu à l'envers).
- Les switchs ne se chevauchent plus. Au survol, le switch et ses voisins restent nets, le reste s'estompe, et un
  panneau liste les voisins.
- **Bornes Wi-Fi** : pastille cyan (ambre si une borne est hors ligne) sur la carte, l'accueil, la façade et le tableau
  des ports. Elles ne sont plus comptées comme des liaisons.
- Appareils nommés par le DNS inverse d'abord (adresse trouvée par ARP), puis par LLDP, sinon par leur adresse MAC et
  leur constructeur.

**Équipements**
- **Façade automatique pour toute marque**, à partir du modèle et des noms de ports ; plus proche du vrai switch pour
  Aruba (dont CX), Extreme, Cisco, Netgear, Dell, Juniper, Ubiquiti et Allied Telesis. Un rapport des modèles non
  reconnus, sans nom ni adresse, se télécharge dans Paramètres › Façades.
- Commandes de port pour Extreme VOSS et ERS, Dell N-Series et OS10, Ubiquiti EdgeSwitch et Allied Telesis.
- **Pare-feux** : page dédiée (bouton en haut de la page), chaque boîtier une seule fois, regroupé par paire, avec
  l'avant et l'arrière et un modèle à confirmer ; haute disponibilité indiquée ; présents sur la carte. Boîtiers
  dessinés : Stormshield, Fortinet, Palo Alto, Sophos, Netgate (pfSense) et Deciso (OPNsense).

**Interface**
- **Accueil** : la recherche s'élargit quand on l'utilise ; une tuile « Organiser » termine chaque groupe et remplace le
  bouton de la barre ; tous les widgets se redimensionnent par leur coin (souris ou clavier) ; le « Top 5 des liens
  chargés » tient sans ascenseur ; « Rafraîchir les MAC » est dans Paramètres.
- **« À traiter maintenant »** : nouveau widget du tableau de bord. Un problème par ligne (switch, cause, entité), le
  plus grave d'abord ; la pastille donne leur nombre et « Réduire » le ramène à une ligne. Les listes montrent toutes leurs lignes, sans ascenseur tant que l'écran le permet. Tous les
  groupes ont la même largeur et les mêmes écarts, et une entité seule garde une largeur de carte normale.
- **Accueil plus rapide à lire** : les entités tiennent sur une ligne, celle qui a un problème d'abord (sauf ordre
  choisi à la main) et dit lequel en toutes lettres ; chaque vignette a un titre et un détail courts, grise à zéro. Sur
  « Volume de données », un pic isolé n'écrase plus la courbe : il est noté « hors échelle ». Le tracé du logo apparaît
  très léger, derrière toutes les pages, sauf au Mode TV ou si un fond est choisi dans « Paramètres ».
- **Trois groupes titrés** sur l'accueil : « Vue d'ensemble », « Switchs » et « Tableau de bord », avec ce que chacun
  contient.
- **Déplacements souples** : une vignette, une entité, un switch ou un widget suit la souris (ou le doigt, pour un widget),
  les autres glissent pour lui faire place et un cadre pointillé montre où il se posera ; Échap annule. La taille d'un
  widget suit aussi la souris.
- **« Organiser » ne déplace plus rien** : chaque vignette, entité et widget garde sa place avant, pendant et après ;
  « Ajouter une vignette » prend la place de la tuile « Organiser ».
- **Page d'un switch** : compteurs à zéro repliés dans « Rien à signaler », messages de santé identiques regroupés,
  boutons « Repérer » au-dessus de la façade, légende dessous.
- **Façade** : pastilles rondes au bord de chaque port, toutes dans le même style (borne Wi-Fi, PoE, liaison, switch de
  bureau, port désactivé) ; le numéro et la couleur du port restent visibles.
- **Façade** : les noms des voisins et des bornes ne se chevauchent plus, quel que soit leur nombre. Au
  survol d'un nom, son port s'illumine (et l'inverse).
- **Vignettes d'appareils** : des téléphones qui annoncent tous le nom de leur modèle (« Mitel 6920w ») sont comptés un
  par un. Si la liste des constructeurs est vide dans LibreNMS, la page et l'installateur le disent, avec la commande.
- **Appareils comptés en entier** : ceux qui sont derrière un port très fréquenté (switch non supervisé, autre site,
  borne chargée : plus de 30 appareils) manquaient dans les vignettes et la recherche. Ils y sont, une seule fois,
  avec la mention « N appareils derrière ce port ». La seconde adresse d'une borne n'est plus prise pour un client Wi-Fi.
- **« Rafraîchir les MAC » marche avec toutes les versions de LibreNMS** : avant la 25.12, la commande utilisée n'existe
  pas ; LibrePulse lance alors l'ancienne (`discovery.php`).
- Un fichier abîmé (corrections, historique du trafic) ou des réglages enregistrés avec les accents de Windows
  n'arrêtent plus la collecte. Un port retiré de LibreNMS n'est plus compté.
- **Conventions de nommage** : une forme de nom avec une espace, un accent ou un autre signe (« mitel #### ») se valide
  aussi ; elle était refusée (« Valeur invalide »).
- Bas de page : « Fait avec ❤ et Claude ».
- Un espace sépare le bouton « Exporter (CSV) » de ce qui est dessous (Bornes Wi-Fi, recherche).
- **VLAN** portés seulement par un agrégat listés ; **Réseaux et DNS** : chaque adresse comptée, même quand un appareil
  en a plusieurs ; une liste coupée à l'écran dit combien de lignes elle contient en tout.
- **Pare-feux** : bulle au survol de chaque port (interface, état, vitesse), ou la raison quand rien n'est connu.
- **Agrégations de ports** (LACP, Bridge-Aggregation, Trk, Port-channel) : contour rose autour des ports agrégés, avec
  sa légende ; survoler un port allume les autres de la même agrégation. Bouton « Agrégations » pour les repérer, ligne dans la fiche du port, liste sur la page du switch avec les
  câbles actifs et inactifs, un seul trait « ×2 » sur la carte. Le spanning tree d'un port agrégé est celui de
  l'agrégation. Ce que LibreNMS ne dit pas est marqué « déduit » ou « probable ».
- **Câbles de pile** : un câble entre deux membres d'une pile est écrit « pile : membre 2 » (et plus le nom du switch
  lui-même), avec sa pastille grise ; il n'est plus compté dans les liaisons réseau.
- **Ports** : colonne « État » en entier, adresse MAC mise en forme, ports libres écrits en plages.
- **VLAN** : noms sans `***`, filtres et tri, VLAN sans poste actif estompés. **Réseaux et DNS** : part des noms en
  barre neutre, serveur par défaut écrit « par défaut ».
- **Switchs de bureau** : un administrateur confirme ou rejette (faux positif), le choix est gardé partout.
- **Mode TV** : le logo s'affiche aussi en plugin LibreNMS ; cinq affichages au choix dans
  Paramètres › Mode TV (Sobre, Salle de contrôle, Carte vivante, Mur de sites, Classique) ; `#/tv?layout=…` fixe celui d'un écran. Lors d'une grosse panne, les switchs hors ligne qui ne tiennent pas
  à l'écran sont comptés (« … +12 »).
- **Mode TV « Classique »** : l'affichage de la 2.10 est de retour, avec ses compteurs, tous les switchs par entité, le
  bandeau des coupures et la fenêtre d'alerte. En plus : avec beaucoup d'entités, elles passent sur plusieurs rangées ; un
  switch en alerte est dit en haut de l'écran ; une nouvelle coupure d'un port alerte même si le total sur 24 h n'a pas
  changé.
- **Maintenance LibreNMS** (Paramètres, administrateurs) : tester, réinterroger ou redécouvrir un switch, mettre à jour la
  liste des constructeurs, vérifier l'installation de LibreNMS. Chaque bouton dit ce qu'il fait et quand s'en servir ; un
  terminal en lecture seule montre la commande, son résultat et ce qu'il veut dire.
- Petits écrans et tablettes : plus de débordement sur l'accueil et Réseaux et DNS.
- Un switch **ignoré** est écrit « 1 ignoré » au Mode TV, au lieu de « tous répondent ».
- **Trafic** : un compteur reparti de zéro (switch redémarré) ne dessine plus un pic impossible ; un débit très au-dessus
  de la vitesse du port est écarté. Les dates du graphique ne se chevauchent plus.
- **Petits écrans** : les pages « Serveur » et « État de LibrePulse » tiennent dans la largeur d'un téléphone.
- **Fenêtre Paramètres** : même taille, même place et même menu dans toutes les sections ; seule la page de droite défile.
- **Fiche d'un port** : elle commence par ce qui est **sur le câble**, puis ce qui est **derrière** (clients d'une borne, PC
  derrière un téléphone, appareils derrière un switch), chacun une seule fois. Seuls les appareils vus au dernier relevé
  des adresses MAC sont dits présents ; ceux des 7 derniers jours sont repliés, avec leur date.
- Une borne Wi-Fi suivie par LibreNMS mais muette en LLDP n'est plus prise pour un switch de bureau.
- **Bouton Paramètres** : son nom et deux engrenages qui tournent ; survolé ou menu ouvert, il passe au violet avec un grand
  engrenage derrière. **« Retour vers LibreNMS »** : au survol, le logo de LibreNMS remplit le fond du bouton.
- Paramètres › Sécurité HTTPS dit que LibreNMS n'est pas servi en HTTPS, au lieu de parler d'un fichier introuvable.

**Données** : contrat 1.2.0 (ajouts seulement), nouveaux documents `firewalls` et `maintenance`. Durée de collecte
inchangée (environ 8 s pour 94 switchs), avec tous les appareils comptés.

## 3.0.3 — 19/12/2026

**Corrections**
- Pages « Code source » et « Guide » : bouton **« ← Retour à LibrePulse »** en haut (et en bas) qui mène à la page,
  y compris en plugin LibreNMS ; l'adresse du dossier des fichiers de l'interface (`/plugins/librepulse/`) renvoie vers
  la page au lieu d'un « 403 Forbidden ».
- **Ports libres après un redémarrage** : un switch redémarré remet à zéro le « dernier changement » de ses ports ;
  un port tombé depuis le redémarrage est maintenant reconnu « libre depuis au moins le redémarrage ».
- **Switch injoignable** : bandeau rouge « Hors ligne depuis … » sur sa page, façade et vignettes estompées, santé
  « inconnue » ; sur l'accueil, carte grisée avec un badge HORS LIGNE.

**Interface**
- En-tête rangé : pastille d'état compacte (détail au survol), Mode TV, menu ⚙ (mettre à jour, Paramètres, thème,
  langue) et Retour vers LibreNMS ; le bouton ⓘ disparaît, « État de LibrePulse » en bas de page porte la couleur
  de l'état.
- Tableau des ports : colonnes de largeur fixe, plus de texte coupé sur deux lignes. Pastilles : *inactif* en rouge,
  *libre* en cyan avec sa durée, *désactivé* en gris.
- Façades larges (piles de 48 ports + QSFP) : moins de vide avant les ports rapides, ajustées à la largeur de l'écran.
- « Ajouter une vignette » : fenêtre par catégories (Ports, Switchs, Wi-Fi, Appareils) avec recherche.
- **Mode TV** : seulement en ligne / hors ligne ; tuiles de tous les sites, zone « Hors ligne » toujours visible,
  détail d'un site qui défile ; bandeau rouge et roulement en pause sur le site d'un switch qui vient de tomber ;
  « Données figées » quand la collecte ne passe plus.
- Tableau de bord : nouveaux widgets **« Top 5 des liens chargés »** et **« Ports surveillés »** (bouton « Surveiller »
  dans la fiche d'un port) ; « Volume de données » se règle sur tout le réseau, une entité, un switch, un lien ou un
  port surveillé.
- Réseaux et DNS : **« Tester tous les réseaux »** avec un récapitulatif ; filtre, tri et choix d'affichage gardés.

**Données** : contrat 1.1.0 (ajouts seulement) : le collecteur garde 24 h de trafic par switch et par port de
liaison ou surveillé ; les schémas acceptent toute version 1.x.

## 3.0.2 — 19/12/2026

**Corrections**
- Un voisin connu de LibreNMS mais non suivi par LibrePulse (une borne Wi-Fi, par exemple) n'est plus un lien qui
  menait à l'erreur « Document introuvable ». Une adresse vers un équipement non suivi (`#/switch/<n°>`) affiche un
  message clair ; la carte des liaisons et la page « État de LibrePulse » ne lient plus que les switchs suivis.
- **La collecte démarre bien après l'installation** : les journaux `collect.log` et `tasks.log` étaient créés au nom
  de root par la première collecte d'`install.sh`, si bien que les tâches planifiées (utilisateur de LibreNMS) ne
  tournaient jamais. Ils sont créés au nom de l'utilisateur de LibreNMS, et `--check` vérifie qu'il peut y écrire.
- `install.sh --check` suit la redirection vers HTTPS (plus de faux « 401 attendu » quand le serveur répond 301),
  sans passer par un éventuel proxy, et affiche l'adresse réellement testée.
- Passe sur les liens morts et les erreurs : aucune erreur dans la console du navigateur sur tous les écrans
  (français, anglais, thème clair et sombre), aucun avertissement PHP.

**Interface**
- **Logo LibrePulse par défaut** dans l'en-tête et comme icône d'onglet ; un autre logo se choisit toujours dans
  Paramètres › Apparence (« Revenir au logo LibrePulse » pour l'enlever).
- **Bouton « Retour vers LibreNMS »** en haut à droite, avec le logo du serveur LibreNMS lui-même. Il s'adapte à
  chaque installation : adresse lue dans `APP_URL` de LibreNMS (LibreNMS dans un sous-dossier compris) ou donnée par
  LibreNMS en plugin, logo personnalisé de LibreNMS (`title_image`) repris s'il y en a un. Paramètres › Apparence
  permet de donner une autre adresse (elle sert aussi aux liens vers LibreNMS et à ses graphes) et de choisir le logo
  du bouton : automatique, officiel, une image choisie, ou aucun.
- **Bouton Mode TV** en petite TV animée : sobre au repos, halo, lueur et pouls aux couleurs du logo au survol
  (animation coupée si le système demande moins de mouvements).
- **Écran Mode TV** plus sobre : logo à côté du titre, cartes nettes avec un liseré à la couleur de l'état, filet sous
  l'en-tête, durée lisible (« depuis 18 j 1 h »), date en minuscules ; les alertes battent toutes au même rythme.
- **Paramètres** : menu à gauche en trois groupes (Affichage, Données, Serveur), réglages en cartes titrées, menu
  au-dessus sur petit écran, navigation au clavier.
- Thème clair plus lisible : pastilles, noms en cyan, boutons sarcelle et icônes plus foncés.
- Vignettes : le texte ne passe plus sous la flèche, nombres avec séparateur de milliers (31 920).
- Champs de Réseaux et DNS arrondis, assortis au thème.
- Petit écran : en-tête compact, barre de boutons sur une ligne qui défile, façade ajustée à la largeur, ports d'un
  VLAN sur une ligne qui défile.

**Documentation** : capture du thème clair dans le README, captures et guide à jour.

## 3.0.1 — 18/12/2026

- **Changer la vitesse d'un port** : dans le panneau d'un port (et la fenêtre « Commandes », la fiche d'intervention),
  la commande qui force la vitesse (exemple : 100 Mb/s, duplex intégral) et celle qui revient en automatique, pour
  chaque famille de switchs.
- **Plus de grands constructeurs.**
  - Commandes du port pour six familles de plus : Cisco IOS / IOS-XE (Catalyst, Nexus, Cisco Business), Extreme
    Networks EXOS / Switch Engine, Netgear manageables, Juniper EX (Junos ELS), Ruckus ICX / Brocade FastIron,
    Huawei VRP. La famille est choisie d'après l'OS que LibreNMS donne au switch.
  - Marques reconnues en plus : Ruckus / Brocade, Alcatel-Lucent Enterprise, D-Link, Edgecore, LANCOM, Huawei
    YunShan ; trois styles de façade nouveaux (Ruckus, Alcatel-Lucent, D-Link) dans Paramètres › Façades.
  - Façades : ports des piles Extreme (`2:5`) dessinés ; cages Huawei (`XGigabitEthernet`, `10GE` à `100GE`)
    reconnues, port `MEth` écarté ; `Ap1/0/1` (Cisco), `ve` (Ruckus) et `ae` (Juniper) écartés ; nombre de ports
    cuivre lu dans plus de noms de modèles (ICX7150-48P, EX2300-24P, X440G2-48p-10G4, 5320-48P-8XE…).
- **Plugin LibreNMS sous Apache corrigé** : la page n'y affichait aucune donnée, car le `.htaccess` de LibreNMS ne passe
  jamais à LibreNMS une adresse contenant `.js` (donc `.json`). En plugin, la page demande désormais ses documents par
  `data?document=<nom>.json`. Rien ne change pour la page servie à côté de LibreNMS.
- Documentation : essayé avec LibreNMS 26.12.1 sous nginx et sous Apache, à côté de LibreNMS et en plugin.

## 3.0.0 — 18/12/2026

**Nouveau nom : LibrePulse** (anciennement Supervision Réseau). Paquet `librepulse/`, commande `librepulse`,
emplacements `/opt/librepulse`, `/etc/librepulse/librepulse.conf`, `/var/lib/librepulse/`, `/var/log/librepulse/`,
page `/librepulse/`, compte de base `librepulse`. La 2.10 garde ses noms : `tools/export-2.10.py` lit toujours
`/etc/supervision-reseau/` et `/opt/supervision-reseau`.

Refonte complète, installée à neuf (pas de mise à jour depuis la 2.10 : les réglages utiles se reprennent avec
`tools/export-2.10.py` puis `install.sh --import`). Code et documentation technique en anglais, README et guide en
français, page en français et en anglais.

- **Banc de non-régression** : fausse base LibreNMS riche (piles, LLDP, agrégats, bornes, vraies et fausses coupures),
  résultats de la 2.10.1 enregistrés comme référence ; chaque écart de la nouvelle version est listé et expliqué.
- **Moteur de collecte** en paquet Python : une seule couche d'accès à LibreNMS (PyMySQL, requêtes paramétrées,
  contrôle du schéma affiché), analyse en fonctions pures, anomalies typées et visibles au lieu d'erreurs masquées.
- **Contrat de données** écrit et versionné (JSON Schema 1.0.0) entre le moteur et la page, prêt pour un futur plugin
  LibreNMS.
- **Page** en modules JavaScript natifs sans compilation, affichage échappé par défaut, politique de sécurité stricte,
  une feuille de style par composant, thèmes clair et sombre.
- **Installation en une commande** (`install.sh`, nginx ou Apache, `--check`), `api.php` unique qui vérifie lui-même la
  session LibreNMS (plus besoin d'`auth_request`), actions du serveur limitées à une liste fermée.
- **Plugin LibreNMS** (`install.sh --plugin`) : seconde façon d'installer la page, servie par LibreNMS lui-même,
  avec une entrée **Plugins › LibrePulse** dans son menu, sans réglage nginx ou Apache ; ajouté par `lnms plugin:add`,
  donc gardé par les mises à jour de LibreNMS. Le code PHP est commun aux deux façons (`server/core.php`), désormais
  dans son propre espace de noms (plus de risque de collision avec les fonctions de Laravel, comme `route()`).
- **Qualité** : ruff (interdiction des `except Exception`), eslint, shellcheck, CI GitHub Actions sous Debian 13
  (Python 3.13, PHP 8.4, MariaDB) avec le banc et les tests de la page dans un navigateur.

## 2.10.1 — 13/12/2026

- **Coupures de ports : seules les vraies coupures comptent** (un port actif qui tombe, « ifOperStatus: up -> down » dans le journal
  LibreNMS). Quand une découverte lit mal un switch (timeout SNMP), LibreNMS note « ifOperStatus:  -> down » sans état de départ sur
  tous ses ports éteints : ces lignes ne sont plus prises pour des coupures (vignette, mode TV, ports à surveiller, dernière coupure).
- **Nouveau type d'appareil « ordinateur portable »** (vignette, liste des types de « Modifier », conventions de nommage de
  Paramètres › Appareils) ; reconnu d'office sur les noms LAPTOP-…, NOTEBOOK…, MACBOOK…, et par vos conventions de nommage
  (`MOTIF_NOM = nb-#### : ordinateur portable`).
- Textes, exemples de configuration et captures d'écran neutres, valables pour tout type d'organisation ; plus aucun outil ni réglage
  propre à une marque d'équipement : un contrôleur Wi-Fi est reconnu parce que LibreNMS lui rattache des bornes. `LISEZMOI.md` devient
  `README.md`.

## 2.10.0 — 12/12/2026

- **Reconnaissance des appareils sur preuve** (nouveau module `outils/reconnaissance.py`, commun à la collecte et aux outils) : chaque
  appareil branché porte son type et un **niveau de preuve** affiché dans les listes et la fiche du port : *manuel* (corrigé à la main),
  *certain* (suivi par LibreNMS, annoncé en LLDP, nom d'hôte du fabricant — MFP…, NPI…, SEP…, DESKTOP-… —, convention de nommage
  validée, préfixe MAC de virtualisation), *sûr* (constructeur qui ne fait que ce type), *probable* (constructeur à plusieurs métiers),
  *à vérifier* (nom et constructeur en désaccord : ancien enregistrement DNS…), *inconnu*. Liste des constructeurs complétée (anciens
  noms, filiales, marques : Tokyo Electric = Toshiba TEC, FUJIFILM Business Innovation = Fuji Xerox…), reconnus en mots entiers (plus de
  faux positif « oki » dans « Nokia »). Nouveaux types et vignettes : serveur, stockage, automate / GTB, terminal de paiement, contrôle
  d'accès, audiovisuel, pare-feu, box / routeur opérateur, objet connecté, équipement de bureau, mini-PC / industriel, carte de gestion,
  contrôleur Wi-Fi, clients Wi-Fi, appareils non identifiés. Une adresse MAC locale n'est plus prise pour un mobile ; le type
  « appliance » de LibreNMS est précisé par le constructeur.
- **Clients Wi-Fi à part** : ce qui est vu sur le port d'une borne prouvée (LLDP, ou borne suivie en ping) est un client Wi-Fi, compté à
  part des appareils branchés ; un poste reconnu reste un poste, marqué « Wi-Fi ».
- **Un appareil vu sur plusieurs ports** (port d'accès et liaisons montantes) n'est gardé qu'une fois, sur son port d'accès ; un poste à
  deux cartes réseau (Wi-Fi et Ethernet, station d'accueil) n'est compté qu'une fois dans les vignettes.
- **Corriger un appareil à la main** : bouton « Modifier » dans les listes des vignettes et dans la fiche du port (type et nom affiché),
  réservé aux administrateurs ; la correction prime toujours, suit l'appareil par son adresse MAC, est commune à tous les postes
  (`donnees/appareils_manuels.json`, incluse dans la sauvegarde) ; « Revenir à la détection automatique ».
- **Conventions de nommage** (Paramètres › Appareils) : la page détecte les formes de noms du parc (chiffres remplacés par #) portées
  par plusieurs appareils presque tous du même type ; une fois validée, une forme devient une preuve. Aussi dans la configuration
  (`MOTIF_NOM`), avec `CONSTRUCTEUR_TYPE` pour un constructeur propre à un parc. Rien de propre à un établissement dans le logiciel.
- **Bornes Wi-Fi** : emplacement **prouvé par le LLDP** de la borne, quel que soit le nombre d'adresses MAC du port (bornes très
  fréquentées, ports d'agrégats) ; plusieurs bornes vues sur un même port signalent un équipement intermédiaire ; **vrai nom** de la
  borne (celui de LibreNMS, sinon celui qu'elle annonce en LLDP, sinon le DNS) ; **pannes groupées** : plusieurs bornes hors ligne sur un
  même switch forment une seule ligne « regarder le switch, son PoE ou sa liaison montante ».
- **Voisins perdus** (vignette, carte des liaisons) : un switch qui perd d'un coup tous ses voisins LLDP/CDP après une découverte
  LibreNMS (lecture SNMP expirée) est signalé, avec la commande pour relancer la découverte.
- **Voisins réseau** : un voisin qui annonce son adresse MAC comme port (téléphone, borne, caméra) n'est plus pris pour une liaison,
  sans nom propre à un parc dans le code (page, collecte, carte des switchs de bureau).
- **Vignettes** : le texte « voir le détail › » est remplacé par une pastille ronde en bas à droite (› pour ouvrir, × pour fermer) ; le
  texte de la vignette ne passe plus dessous.
- **Mise à jour en une commande** : `sudo supervision-maj supervision-reseau-X.Y.Z.tar.gz [empreinte]` (installée par l'installeur) :
  contrôle l'empreinte, extrait dans un dossier temporaire, lance l'installeur, nettoie.
- Outils : `verifier_types.py` (lecture seule) résume la reconnaissance par type et niveau, les constructeurs probables ou inconnus, les
  conventions de nommage ; le rôle des outils est lu dans leur en-tête pour la documentation.
- Nettoyage : anciennes règles de types, constantes et styles inutilisés retirés.

## 2.9.2 — 12/12/2026

- **Bornes Wi-Fi** (vignette « Bornes Wi-Fi (ping) », à ajouter par Organiser) : les bornes suivies en ping par LibreNMS (type
  « wireless », sans SNMP). Pour chacune : en ligne ou non, depuis quand, coupures sur 24 h, le switch et le port où elle est
  branchée (adresse IP -> MAC par les tables ARP -> port d'accès ; dernier emplacement connu gardé 90 jours, une borne éteinte
  disparaissant vite des tables MAC), l'état de ce port et son PoE, et une piste : port coupé, défaut PoE, PoE non fourni, port
  actif et alimenté (la borne elle-même ou son VLAN), emplacement inconnu, borne qui coupe souvent. Hors ligne et instables en
  tête, les autres repliées. Une borne hors ligne est un avertissement : elle ne change ni l'état des switchs ni celui des entités.
- **Carte des liaisons** : pastille du nombre de bornes branchées sur chaque switch, en orange avec le nombre hors ligne.
- **Fiche du port** : la borne branchée, son état ping et la piste.
- **Jamais un équipement en ping seul parmi les switchs** : un équipement de type « network » sans SNMP (ni port ni MAC) est
  écarté de la collecte au lieu d'apparaître comme un switch vide.
- Nouvel outil `outils/verifier_remontees.py` (lecture seule) : compare LibreNMS et la supervision (switchs absents ou en trop,
  relevés ou découvertes en retard, switchs sans port, sans MAC, sans voisin LLDP, sans capteur, absents de la carte, bornes,
  autres types d'équipements) ; `--tout` : une ligne par switch.

## 2.9.1 — 12/12/2026

- **Carte des liaisons** (bouton « Carte », vue `?carte=`) : les switchs et leurs liens LLDP/CDP, dédoublonnés (chaque lien
  vu des deux côtés), colorés par vitesse (100 Mb/s, 1, 10, 25 Gb/s et plus), en pointillés s'ils sont coupés, en rose s'ils
  sont chargés (≥ 70 %) ou en erreur ; agrégats côte à côte. Disposition automatique par entité ; un switch glissé garde sa
  place (réglage du navigateur, commun à tous par Paramètres › Enregistrement) ; « Réorganiser » recalcule. Molette :
  zoom ; fond : déplacer ; survol d'un lien : ports des deux côtés, vitesse, charge, coupures ; survol d'un switch : ses liens
  ressortent ; clic : sa page. Filtres par entité, « liens coupés seulement », autres équipements suivis par LibreNMS
  (pare-feu…), recherche. Écrite par la collecte (`donnees/liaisons.json`).
- **Ports lents, 10 Mb/s et 100 Mb/s séparés partout, sans alerte** : liseré bleu (10 Mb/s) ou lilas en pointillés
  (100 Mb/s sur un port capable du Gigabit ; les ports 10/100 par construction ne sont pas marqués) sur la façade ; boutons
  « Repérer les ports à 10 Mb/s » et « … à 100 Mb/s » ; vignettes « Ports à 10 Mb/s » et « Ports à 100 Mb/s » (couleur neutre)
  avec appareil branché, duplex et piste (half duplex, câble à 2 paires, carte d'onduleur…). Verdict sur chaque port, depuis la
  liste ou la fiche du port : « C'est normal » retire le repère, « À vérifier » le garde et l'inscrit sur la fiche
  d'intervention PDF. Jamais compté dans les alertes, le mode TV ou la couleur des entités.
- **Alimentation unique voulue** : « C'est voulu » sur le rappel (page du switch, détail de la santé), « Tout le modèle »,
  « Tout valider » ; « Surveiller à nouveau » pour revenir. Seul le rappel disparaît : une vraie panne d'alimentation reste
  une alerte.
- **Graphes du port** dans sa fiche : trafic, paquets ou erreurs, sur 6 h, 24 h, 7 jours ou 30 jours (graphes de LibreNMS),
  clic : tous les graphes du port dans LibreNMS ; message clair si le graphe n'est pas disponible.
- **Réglages synchronisés entre onglets** : un onglet n'écrit plus que ce qu'il a changé lui-même, et les autres onglets ouverts
  reçoivent aussitôt le changement et se redessinent (fin des vignettes qui disparaissaient quand deux onglets étaient ouverts).
- Le démarrage de la page est dans son propre module (`web/js/99-demarrage.js`), chargé en dernier.

## 2.9.0 — 12/12/2026

Version de structure, **sans changement visible** : à installer seule pour vérifier que tout est identique.

- **Page découpée en modules** : `web/supervision.html` ne garde que la structure ; styles dans `web/css/supervision.css`,
  code dans `web/js/` (16 fichiers, un par partie : accueil, détail des vignettes, VLAN, Réseaux et DNS, page d'un switch,
  façade, export, commandes, fiche d'intervention, mode TV, paramètres, vignettes, tableau de bord, MAC et rangement,
  entités et services), chargés dans l'ordre de leur numéro. Code déplacé à l'identique (seul le démarrage de la page est
  regroupé à la fin du dernier module) ; captures de chaque écran comparées avant et après : identiques.
- **Fin des anciennes versions gardées en cache** : chaque module est appelé avec `?v=<version>`, et nginx demande au
  navigateur de toujours revalider la page et ses fichiers (`Cache-Control: no-cache`, réponse 304 si rien n'a changé).
- Installateur : copie des modules (un ancien module retiré n'est plus servi) ; contrôle d'installation : chaque module
  comparé à la version installée ; page « Code source » : rôle de chaque module.
- Préparation de la future version en plugin LibreNMS : les modules pourront être repris tels quels.

## 2.8.3 — 12/12/2026

- Vignettes : plus d'effet d'étirement au clic (l'onde du clic prenait la règle de mise en page des textes).
- **Logo** plus grand dans l'en-tête (54 px), **taille réglable** dans Paramètres › Apparence (32 à 80 px, aperçu en direct) ;
  un logo importé est gardé jusqu'à 160 px de haut pour rester net.
- **Export** : les **VLAN** en plus (case cochée par défaut) — Excel : onglets « VLAN » (synthèse : nom, switchs, ports
  d'accès, actifs, liaisons, appareils) et « Ports par VLAN » ; CSV : second fichier `…-vlans.csv` ; PDF : synthèse des VLAN.
  Filtré par l'entité choisie.
- **Appareils** (fiche du port, recherche, détail des vignettes) : pastille colorée selon le type (téléphone en vert, plus de
  rouge ; ordinateur en bleu ; imprimante, caméra, borne…) avec le **nom court du constructeur** en étiquette (Mitel, HP,
  Lenovo, Dell…, d'après le registre IEEE).
- **Ignorer l'alerte « injoignable » d'un switch** (switch de test, hors service) : bouton sur sa page et dans le détail des
  injoignables ; il n'est plus compté (vignette, entité, mode TV, filtre « Avec alertes »), reste visible en gris « ignoré » ;
  « Alerter à nouveau » pour revenir. Réglage du navigateur, commun à tous par Paramètres › Enregistrement.
- **Entités** au style des vignettes : couleur selon l'état (vert, pêche, rose), barre de couleur en haut, grande icône de
  l'entité inclinée en filigrane, même effet au survol ; une entité en alerte luit doucement.

## 2.8.2 — 11/12/2026

- **Santé : fin des fausses alertes.** Les limites de température que LibreNMS calcule à la découverte (valeur du moment à
  quelques degrés près, limite basse au-dessus de la valeur…) ne comptent plus : seule une limite haute plausible (55 °C et
  plus) est retenue, sinon attention à 65 °C et « trop chaud » à 75 °C ; le froid n'est jamais une alerte. Tension, courant,
  puissance : affichés seulement. Un « autre état » en défaut (pile, carte…) est « à surveiller », seules les alimentations et
  les ventilateurs peuvent être « en panne ». Processeur : attention à 85 %, saturé à 98 % ; mémoire : 90 % / 98 %.
- **Vignettes** : couleurs plus vives, grande icône inclinée en filigrane qui occupe le coin de la vignette, même effet au
  survol pour toutes (la vignette monte, l'icône se redresse) ; une vignette en alerte luit doucement.
- **Groupes de l'accueil** : espace régulier entre eux, quel que soit leur ordre.

## 2.8.1 — 11/12/2026

- **Alimentation inactive (« deactive », absente, éteinte) : simple rappel, plus une panne** : « le switch tourne sur une
  seule alimentation, vérifier que le cordon est branché ». Les capteurs des modules optiques (Te1/0/28 Bias Current,
  Module…) ne sont plus comptés comme composants du switch (ils sont sur la fiche du port).
- **Santé du switch plus sobre** : une ligne d'état, trois mesures fines (processeur, mémoire, température / limite), un
  résumé par catégorie (« Alimentation 1/2 en service », « Ventilateur 3/3 », « Température max 49 °C »), les messages utiles
  seulement, le détail des relevés replié.
- **Firmwares** : une ligne par modèle (versions installées avec leur nombre, la plus récente en vert, les switchs à mettre à
  jour en liens), sans le tableau en double.
- **Vignettes** : couleur pastel propre à chacune, icônes bicolores redessinées, effets au survol (icône qui s'incline,
  reflet, battement pour la santé) ; alerte en rose, à surveiller en pêche (plus de jaune vif).
- **Trois groupes sur l'accueil** (vignettes, entités, tableau de bord) : en mode « Organiser », des flèches les montent ou
  les descendent ; ordre gardé dans le navigateur, commun à tous par Paramètres › Enregistrement.

## 2.8.0 — 11/12/2026

- **Vignettes de l'accueil à la carte** : en mode « Organiser », elles se rangent par glisser-déposer, se retirent (×) et
  s'ajoutent (« Ajouter une vignette ») ; choix et ordre gardés dans le navigateur, communs à tous par Paramètres ›
  Enregistrement. Nouvelles vignettes, chacune avec son détail au clic :
  - **Santé des composants** (affichée par défaut) : alerte rouge dès qu'une alimentation, un ventilateur ou une température
    lâche, ou qu'un processeur sature ; détail par switch avec « que faire » ;
  - **Firmwares** : version de chaque switch par modèle, ceux qui ne sont pas à la version la plus récente du parc ;
  - **Switchs de bureau** : mini-switchs suspectés, avec la localité du switch, le port et la description de la prise ;
  - **Imprimantes, Ordinateurs, Téléphones, Caméras, Bornes Wi-Fi** : nombre, et au clic chaque appareil avec son switch et
    son port.
- **Santé des composants sur la page de chaque switch** : jauges processeur, mémoire et température (limite du constructeur),
  anneau bons / attention / en panne, composants par catégorie, bandeau d'alerte avec la conduite à tenir. Relevé par la
  collecte dans les tables de LibreNMS (processeurs, mémoire, capteurs et leurs états, en lecture seule) ; un capteur dont
  l'alerte est coupée dans LibreNMS est ignoré, un état inconnu (module absent) aussi.
- Un composant en panne marque aussi la tuile du switch, son entité et le mode TV (switch en rouge).

## 2.7.1 — 11/12/2026

- **Ports qui coupent : seuil relevé et réglable.** Un agent peut éteindre ou mettre en veille son PC plusieurs fois par jour :
  un port de poste n'est « à surveiller » qu'à partir de **10 coupures en 24 h** (au lieu de 3), réglable à 5, 10 ou 20 dans le
  détail des coupures de l'accueil (gardé dans le navigateur, commun à tous par Paramètres › Enregistrement). Liaisons, ports
  optiques ou 10G et descriptions importantes restent signalés dès la première coupure.
- **Mode TV** : le bandeau « Coupures sur 24 h » affiche l'**heure** de chaque coupure, les plus récentes d'abord, seulement
  celles à surveiller, avec « toujours coupé » ou « rétabli » ; sans rien à surveiller, il le dit et compte les postes.
- **Recherche de l'accueil** : le champ s'allonge dès le clic, et cherche aussi dans les **descriptions de ports**
  (résultats « Descriptions de ports », texte trouvé surligné, port actif ou non, clic : le port sur la façade).

## 2.7.0 — 11/12/2026

- **Ports en erreur, plus fiables et plus parlants** : seuls les ports actifs comptent (sur un port coupé, LibreNMS garde le
  débit d'erreurs de son dernier relevé actif : valeur figée, parfois énorme, qui faisait de fausses alertes ; ces ports sont
  listés à part, repliés, sans alerte). Tableau aligné : switch et entité, port, ce qui est branché, erreurs en entrée et en
  sortie, **part des paquets abîmés** (gravité forte au-delà de 1 %, moyenne au-delà de 0,05 %), vitesse et duplex, et une
  **piste** de cause (half duplex, optique et niveau dBm, réception ou émission).
- **Coupures expliquées** : pour chaque port, **pourquoi il est signalé** en une phrase (liaison vers tel équipement, port
  optique ou 10G, description importante, coupé N fois en 24 h), l'heure de la dernière coupure et l'état actuel (« coupé
  depuis 3 h » ou « rétabli depuis 20 min ») ; toujours coupés en premier ; les postes (arrêt, veille) repliés à part.
- **Tableau de bord** sur l'accueil, sous les entités : menu « Ajouter un widget », widgets déplaçables par leur poignée,
  personnalisables (titre, largeur, hauteur, données, couleurs des courbes, du texte, du quadrillage, du fond et de la bordure
  du cadre, opacité). Premier widget : **Volume de données** (débit total en direct, 6 h, 24 h ou 7 jours, pic, volume
  transféré ; ports d'accès seulement ou tous les ports ; une entité ou toutes ; reçu et émis, total ou une courbe par entité).
  Historique tenu par la collecte (`donnees/trafic.json`, un point toutes les 5 minutes, 7 jours). Configuration gardée dans
  le navigateur, commune à tous par Paramètres › Enregistrement (valeurs contrôlées par le serveur).

## 2.6.6 — 11/12/2026

- **Rafraîchir les adresses MAC à la demande** (administrateurs) : bouton sur la page d'un switch, ou sélection de plusieurs
  switchs depuis l'accueil (« Rafraîchir les MAC », tuiles à cocher, « Tout » par entité). La tâche planifiée traite la demande
  dans la minute : découverte LibreNMS des adresses MAC (`discovery.php -m fdb-table`) des switchs choisis, 4 à la fois, puis
  des tables ARP (`-m arp-table`) des 5 équipements qui en fournissent le plus (pare-feu, cœurs), puis collecte. Numéros
  d'équipement vérifiés dans la base, commande et arguments fixes, compte librenms ; avancement dans `donnees/rafraichir.json`
  (« MAC en attente », « MAC en cours », « MAC à jour » sur les tuiles), rechargement automatique à la fin.
- **Dernier relevé des adresses MAC** en haut à droite de l'accueil (le plus ancien en survol) et sur la page de chaque switch.
- **Organiser** : les entités et les switchs se rangent par glisser-déposer ; ordre gardé dans le navigateur, commun à tous les
  postes par Paramètres › Enregistrement (aussi appliqué au mode TV). « Ordre d'origine » pour revenir en arrière.
- Tuiles alignées : même hauteur sur une rangée, pastilles en bas.
- Pied de page toujours en bas de l'écran, quelle que soit la résolution.
- Paramètres : fenêtre agrandie, une icône par onglet, effet au survol.

## 2.6.5 — 11/12/2026

- **Réseaux et DNS : tri** des sous-réseaux par colonne (clic sur le titre, second clic = ordre inverse) : réseau (ordre des
  adresses), source, appareils, noms, exemple, DNS (serveurs déclarés d'abord, par libellé).
- **« Vérifier les serveurs »** : chaque serveur déclaré et chacun de ses réplicas reçoit une question (une adresse d'un réseau
  qui lui est attribué, sinon la sienne) ; la colonne « État » montre, adresse par adresse, ✓ et le temps de réponse ou ✗ ;
  résumé « répond », « un réplica ne répond pas », « réplica seulement » ou « ne répond pas ». Résultat dans la minute
  (`action=verifier_dns`, demande `V-…` traitée par la tâche planifiée).
- Plus de faux message « Configuration illisible » à la première ouverture, avant tout enregistrement.
- **« Modifier » un serveur** sans le retirer : libellé, adresse et réplicas dans la ligne (Entrée = enregistrer, Échap =
  annuler) ; si l'adresse change, les réseaux attribués suivent.

## 2.6.4 — 11/12/2026

- **Lecture des réponses DNS durcie** (repéré par les tests de l'installateur sur un serveur réel) : un pointeur de
  compression ne peut plus viser que plus haut dans le message, après l'en-tête ; une réponse piégée qui pointait vers
  l'en-tête donnait un nom fait d'octets quelconques (selon l'identifiant aléatoire de la question, d'où un test qui passait
  ou non selon les fois). Seuls les noms d'hôte (lettres, chiffres, point, tiret, souligné) sont retenus. Le test rejoue
  maintenant la réponse piégée 40 fois.

## 2.6.3 — 11/12/2026

- **Réseaux et DNS : réplicas.** Chaque serveur DNS déclaré peut avoir jusqu'à 3 réplicas : si le premier ne répond pas, la
  collecte et les tests interrogent les suivants, dans l'ordre. Colonne « Réplicas » modifiable (enregistrée en quittant le
  champ) ; le test indique quand c'est un réplica qui a répondu.
- **Symbole d'échec** à côté d'un réseau : ✗ rouge quand aucun DNS déclaré (ni ses réplicas) n'a répondu au dernier test, ou
  quand le DNS attribué au réseau n'a pas répondu au dernier passage de la collecte ; ? orange quand les DNS répondent mais ne
  connaissent pas les noms. Le détail est dans l'info-bulle.
- **État de chaque serveur** (dernier passage de la collecte) : répond, répond en partie, ne répond pas, ou par quel réplica.
  `etat/dns_etat.json`, repris dans `donnees/reseaux.json`.

## 2.6.2 — 11/12/2026

- **Réseaux et DNS : valider un test.** Sous le résultat d'un test, « Valider : <DNS conseillé> » attribue ce DNS au réseau et
  clôt le test ; « Clore sans changer » le clôt en gardant le DNS actuel (« Utiliser » sur une autre ligne fait de même avec
  ce DNS). Le test clos se replie : la ligne du réseau affiche « ✓ test validé (date) · voir » pour le relire. La clôture est
  enregistrée (`clos` dans `etat/dns_reseaux.json`) : elle tient au rechargement et pour les autres administrateurs ; un
  nouveau test du même réseau se rouvre.

## 2.6.1 — 11/12/2026

- **Réseaux et DNS** : les serveurs DNS ajoutés semblaient perdus au rechargement de la page, et un serveur ajouté ne pouvait
  pas être testé. La page lisait les serveurs dans la liste des réseaux, réécrite seulement par la collecte suivante. Elle lit
  maintenant la configuration enregistrée (`action=lire_dns`, administrateurs) ; chaque changement (serveur ajouté ou retiré,
  réseau attribué, « Utiliser ») est enregistré aussitôt, sans bouton « Enregistrer » ; un test enregistre d'abord ce qui ne
  l'est pas. Un refus du serveur s'affiche en clair (droits, débit, session).

## 2.6.0 — 11/12/2026

- **Réseaux et DNS** (Paramètres > Réseaux et DNS, ou `?dns=`) : les sous-réseaux découverts (configurés sur les équipements
  supervisés, table `ipv4_networks`, et adresses vues dans les tables ARP), avec le nombre d'appareils, la part qui a un vrai
  nom et un exemple. On y déclare ses serveurs DNS et on attribue à chaque réseau celui qui connaît ses noms (le réseau le plus
  précis l'emporte, un réseau plus large se transmet). « Tester » interroge chaque DNS déclaré et celui du système sur
  quelques adresses du réseau (dans la minute) et propose le meilleur ; « Utiliser » le retient. Modification réservée aux
  administrateurs LibreNMS (`/supervision/admin`), lecture pour les autres. Questions PTR en lecture seule, vers les DNS
  déclarés seulement ; rien n'est modifié sur le serveur ni sur les DNS.
- **Noms fabriqués ignorés** : un nom qui ne fait que recopier l'adresse (« syn-010-098-000-018 », « ip-10-98-0-1 »…) n'est
  plus affiché comme nom d'appareil ; l'étiquette montre alors l'IP et le constructeur.
- Vue par VLAN : son titre n'est plus remplacé par celui de l'accueil après le chargement des paramètres.
- Collecte : `outils/dns_reseaux.py` (bibliothèque standard seulement) ; un changement de DNS attribué relance la recherche des
  noms du réseau au passage suivant. Fichiers : `etat/dns_reseaux.json` (configuration), `etat/dns_tests/` (demandes),
  `donnees/reseaux.json`, `donnees/dns_tests.json`.

## 2.5.1 — 11/12/2026

- Bouton SSH retiré (et les scripts Windows qui l'accompagnaient) : seul l'aide-mémoire des commandes est gardé.

## 2.5.0 — 11/12/2026

- **Aide-mémoire des commandes** (bouton « Commandes ») : HPE Comware, ProCurve / Aruba OS-Switch et Aruba CX. Consulter
  (ports, MAC, LLDP, VLAN, PoE, optique, journal, IRF), gérer un port (désactiver, réactiver, description, VLAN d'accès ou
  tagué, PoE, test de câble), VLAN, enregistrer ; exemples avec le vrai nom de port et son VLAN, filtre, bouton Copier. La
  fiche d'un port propose ses commandes prêtes à copier ; la fiche d'intervention imprime les commandes utiles du modèle.
  La page n'envoie rien au switch.

## 2.4.8 — 11/12/2026

- Même contenu que la 2.4.7 finale, sous un numéro distinct (plusieurs archives 2.4.7 ont circulé pendant la vérification).
- Vérificateur : l'ancien rapport est effacé au lancement (jamais de rapport périmé si la vérification échoue) ; l'en-tête
  porte la date, l'heure et le dossier de l'archive vérifiée.

## 2.4.7 — 11/12/2026

- **Ports à surveiller en 3 catégories** sur la page d'un switch : **Coupures** (orange : liaison coupée ou 3 coupures et plus
  en 24 h), **Erreurs** (rouge) et **Autres alertes** (jaune : charge ≥ 70 %, switch de bureau suspecté, PoE en défaut).
  Chaque catégorie a son bouton avec son nombre, se repère seule sur la façade et filtre le tableau ; les puces du tableau
  et les tuiles font la même chose. Depuis l'accueil, la liste des erreurs ouvre le switch sur « Erreurs », celle des
  coupures sur « Coupures » (`?rep=er`, `?rep=cp`). La fiche d'intervention sépare aussi les trois catégories.
- **Formes physiques connues** : table `FORMATS` de la collecte (ProCurve/Aruba 2510, 2520, 2530, 2610, 2620, 2626, 2650,
  2810, 2900, 2910al, 2920, 2930F, 3500yl) : nombre exact de ports cuivre et ports mixtes (2626/2650 : 25-26 / 49-50).
- Table `FORMATS` complétée d'après la vérification d'un parc réel : 2824/2848 (mixtes 21-24 / 45-48), 2530-8G (mixtes 9-10),
  2530 10/100 (2 cuivre giga + 2 SFP), 2610-24-PWR (26 cuivre + 2 SFP, les ports 25-26 étaient dessinés en cages), 1920.
- Port de gestion hors bande `oobm0` (Aruba 2920, 2930…) écarté de la façade : il était compté comme un 49e port cuivre.
- Modèle tiré de la description SNMP quand LibreNMS n'en donne pas (1920 : « modèle inconnu » auparavant).
- **Vérification avant installation** : `outils/verifier_facades.py` lance la collecte de la version extraite sur la vraie
  base, dans un dossier temporaire (rien n'est publié), puis compare chaque switch à la forme physique de son modèle et à la
  page actuelle. Rapport dans `/tmp/verification-facades.txt`.

## 2.4.6 — 11/12/2026

- **Ports mixtes** (« dual personality » : ProCurve 2810, 2510G, 2910al, 2900, 3500yl) : les 4 derniers ports cuivre ont aussi
  une cage SFP, un seul des deux sert à la fois. La façade dessine maintenant ces cages SFP à droite. Le support en service
  est lu en SNMP (MAU-MIB, `ifMauType`) au rythme du relevé PoE, par LibreNMS : le côté utilisé est dessiné normalement,
  l'autre est grisé (« F » = la fibre sert, « C » = le cuivre sert, « ? » en pointillés = pas encore lu). Bulle, fiche du port
  et fiche d'intervention l'indiquent. État dans `etat/mau.json`.

## 2.4.5 — 11/12/2026

- **Façades à plusieurs centaines de ports (ProCurve/Aruba)** : sur ces switchs, une interface de VLAN porte le nom du VLAN ;
  un VLAN nommé « 402 » était pris pour le port 402 (façade « RJ45 1-402 » avec des emplacements vides, nombre de ports
  faux), et un VLAN nommé « SERVEURS 2 » pouvait doubler le port 2. Les interfaces sont maintenant triées par leur type SNMP
  (`ifType`) : interfaces de VLAN, agrégats, boucles et tunnels sont écartés de la façade, quel que soit leur nom.

## 2.4.4 — 11/12/2026

- **Même règle partout pour « port à surveiller »** : la collecte écrit pour chaque port sa raison d'être critique (liaison,
  optique, 10G, mot de `MOTS_CRITIQUES` dans la description) ; la page du switch, son bouton « Repérer les ports à surveiller »,
  sa tuile des coupures et la fiche d'intervention l'utilisent, comme l'accueil. Avant, une coupure sur un port critique par
  sa seule description (« borne », « caméra »…) était signalée à l'accueil mais pas sur la page du switch.
- Bouton « Fiche d'intervention (PDF) » déplacé dans l'en-tête du switch (à côté de « fiche LibreNMS ») : plus de ligne vide
  au-dessus des tuiles, qui faisait un décalage en escalier sur les grands écrans.
- Fiche d'intervention en **paysage** quand la façade est très large (48 SFP + QSFP, piles…), pour garder les numéros de
  ports lisibles ; portrait sinon. La raison d'un port critique est écrite dans le constat.

## 2.4.3 — 11/12/2026

- **Fiche d'intervention (PDF)** : bouton en haut de la page d'un switch. Fiche A4 à imprimer ou à enregistrer en PDF
  (« Enregistrer au format PDF » dans la fenêtre d'impression) : identité du switch (entité, lieu, IP, modèle, version, n° de
  série, temps de fonctionnement), façade avec les ports à surveiller (orange) et libres (tirets cyan), points d'attention avec
  leur constat, liaisons réseau, ports libres, tableau de tous les ports (description, état, vitesse, VLAN, PoE, voisin ou
  appareils branchés, colonne « Vérifié / note » à remplir sur place) et zone de notes (intervenant, date, ticket). Mention
  « document interne » en pied de page.

## 2.4.2 — 10/12/2026

- **Repérer les ports à surveiller** sur la façade d'un switch, comme les ports libres : bouton « Repérer les ports à surveiller (N) »
  de la légende, ou clic sur les tuiles coupures, erreurs, ports chargés, switchs de bureau, PoE en défaut. Les autres ports
  s'estompent, les ports à surveiller sont cerclés d'orange (clignement lent) et le tableau se filtre sur eux. Un port à
  surveiller : liaison coupée ou coupures répétées, erreurs, charge ≥ 70 %, switch de bureau suspecté, PoE en défaut. Les deux
  repérages s'excluent (un clic sur l'autre bascule). Depuis la liste des coupures ou des erreurs de l'accueil, la façade s'ouvre
  déjà en repérage. Adresse directe : `?sw=…&surv=1`.

## 2.4.1 — 10/12/2026

- Bouton « VLAN » collé à « Exporter », dans un vert d'eau plus doux.
- **Coupures recalibrées** : un poste éteint le soir ou mis en veille fait tomber son port, ce n'est pas une anomalie. Seuls les
  **ports à surveiller** passent en orange : liaison ou port critique coupé (voisin réseau, optique, 10G, description
  « serveur », « borne »…) ou port coupé 3 fois et plus en 24 h (câble, prise, carte réseau). La tuile de l'accueil compte ces
  ports et rappelle le total des coupures ; les entités et les switchs affichent « N ports à surveiller » en orange, les autres
  coupures en gris ; la liste détaillée met les ports à surveiller en premier ; le filtre « Avec alertes » et le mode TV suivent
  la même règle.

## 2.4.0 — 10/12/2026

- **Vue par VLAN** : bouton « VLAN » de l'accueil (ou `?vlan=` dans l'adresse) ; tous les VLAN avec leur nom, le nombre de
  switchs, de ports d'accès et de liaisons ; un VLAN choisi : tuiles (switchs, ports d'accès actifs, liaisons, appareils) et,
  par entité puis par switch, ses ports d'accès (pastille verte = actif) et les liaisons qui le transportent, avec le switch
  d'en face ; un clic ouvre le port sur la façade. La recherche de l'accueil propose le VLAN (« vlan 30 », ou une partie de son
  nom) ; dans la fiche d'un port, chaque VLAN mène à sa vue. Données de LibreNMS (`ports_vlans`, `vlans`) : `donnees/vlans.json`,
  écrit par la collecte toutes les 5 minutes.

## 2.3.2 — 10/12/2026

- État des services : les services facultatifs absents du serveur ne sont plus affichés (ils apparaissent d'eux-mêmes une fois
  installés) ; version du paquet de chaque service (suit les mises à jour apt), version de LibreNMS, système et noyau.
- Bouton « i » : vert plein avec le « i » en blanc quand tout fonctionne (orange ou rouge plein sinon).

## 2.3.1 — 10/12/2026

- État des services : la ligne « Équipements injoignables » est retirée (déjà visible sur l'accueil, tuile « injoignables »).

## 2.3.0 — 10/12/2026

- **État des services** : bouton « i » dans l'en-tête (pastille verte, orange ou rouge selon le plus mauvais état) qui ouvre la
  liste de tout ce dont LibreNMS et la supervision ont besoin : services du serveur (nginx, PHP-FPM, MariaDB, cron, rrdcached,
  Redis, syslog, snmpd, planificateur et distributeur de LibreNMS), relevés et découvertes de LibreNMS, collecte, PoE,
  sauvegarde, certificat, Rapports Réseau, disques, mémoire, charge, redémarrage en attente. Un bouton de couleur par élément
  (En service, À surveiller, Arrêté, Non installé) ; un clic montre la commande pour vérifier ou relancer. Vérifié par la
  collecte toutes les 5 minutes, en lecture seule (`donnees/services.json`). Le bouton entier change d'aspect : contour vert,
  orange plein, rouge plein qui pulse (aussi quand la collecte elle-même ne tourne plus).
- **Relance des services arrêtés depuis la page** (administrateurs LibreNMS, deux clics) : nginx, PHP-FPM, MariaDB, rrdcached,
  Redis, syslog, snmpd, services de LibreNMS (jamais cron). La page ne relance rien elle-même : elle dépose une demande, que
  `outils/relancer_services.py` (tâche planifiée en root, chaque minute) vérifie puis exécute ; au plus une relance par service
  toutes les 10 minutes. Chaque relance a un identifiant `R-AAAAMMJJ-HHMMSS-xxxx`, est notée dans
  `/var/log/supervision-reseau-relances.log` et le journal système, et apparaît dans « Dernières relances » (clé `RELANCE_SERVICES`).
- Listes fermées de `actions.php` : fin de chaîne stricte (une valeur suivie d'un retour à la ligne est refusée).

## 2.2.1 — 10/12/2026

- PoE : relevé par `lnms snmp:walk` (les identifiants SNMP ne sont plus dans la table `devices` des versions récentes de
  LibreNMS, d'où des « Timeout » en 2.2.0) ; l'installateur attend la fin d'une collecte en cours.

## 2.2.0 — 10/12/2026

- **PoE des ports** : petit éclair sur la façade pour chaque port qui alimente un appareil (rouge en cas de défaut), état PoE
  dans la bulle et la fiche du port, tuile « ports alimentés en PoE », filtre « PoE » de la liste, colonne de l'export, défaut
  PoE dans les points d'attention du PDF. LibreNMS ne relevant pas le PoE par port de toutes les marques (HPE Comware, ProCurve…),
  la collecte fait lire par LibreNMS (`lnms snmp:walk`, avec ses propres réglages SNMP) la table PoE standard des switchs
  (POWER-ETHERNET-MIB), en lecture seule, toutes les 15 minutes (`POE`, `POE_MINUTES` ; `collecte_switchs.py --poe` pour un
  relevé immédiat).
- L'installateur attend la fin d'une collecte en cours avant sa première collecte (verdict juste du contrôle).

## 2.1.1 — 10/12/2026

- Correction : une **mise à jour** rendait le dossier `etat/` à root, et la collecte s'arrêtait (« Permission denied » sur le
  verrou) ; elle rendait aussi `ancienne-version/` lisible par tous. L'installateur ne touche plus qu'aux fichiers du logiciel
  et répare ces deux dossiers ; le contrôle de l'installation vérifie leurs droits.
- L'installateur refuse un dossier d'installation qui contient des fichiers absents de la version publiée (reste d'une
  ancienne copie extraite au même endroit).

## 2.1.0 — 10/12/2026

- **Ports libres** : ports de façade inactifs depuis 30 ou 90 jours (seuil au choix), ou jamais vus actifs, sans voisin réseau.
  Tuile et détail par switch sur l'accueil (total par entité), pastille sur chaque entité et chaque switch, bouton « Repérer les
  ports libres » sur la façade (les autres ports s'estompent), filtre « Libres » dans la liste, durée d'inactivité dans la bulle
  et la fiche du port, colonnes dans l'export. LibreNMS ne garde le dernier changement d'état que depuis le démarrage du switch :
  la collecte tient sa propre mémoire (`etat/activite_ports.json`), amorcée avec le journal des événements de LibreNMS.

## 2.0.0 — 10/12/2026

Version publiable : logiciel indépendant de toute organisation, installable sur n'importe quel serveur LibreNMS.

- **Rapports séparés** : la détection des boucles et les bulletins de santé (réseau, infrastructure) deviennent un logiciel à
  part, **Rapports Réseau**, avec son dépôt, son installateur, sa configuration et ses tâches planifiées. Supervision Réseau
  se consacre à la page des switchs.
- **Nouveaux noms** : `outils/collecte_switchs.py` (ancien `facade_temps_reel.py`), `outils/recherche_appareil.py` (`trouve_pc.py`),
  `outils/controle_installation.py` (`verifier_installation.py`), `web/supervision.html` (`sw.html`), `web/actions.php`
  (`sw_actualiser.php`), `securite/durcir_nginx.sh` (`securiser_nginx.sh`).
- **Emplacements** : logiciel dans `/opt/supervision-reseau` (en lecture seule pour le compte librenms), configuration dans
  `/etc/supervision-reseau/`, page à l'adresse `/supervision/`, journaux dans `/var/log/supervision-reseau/`, une seule tâche
  planifiée `/etc/cron.d/supervision-reseau`. Plus rien dans les dossiers de LibreNMS en dehors de `html/supervision/`.
- **Fichier de configuration unique** (`supervision.conf`) : organisation, adresse de LibreNMS, entités (regroupement des switchs,
  noms complets et icônes), mots des ports critiques, Wi-Fi. Plus aucune valeur propre à un site dans le code.
- **Installateur** : assistant de configuration (3 questions), migration automatique depuis la version 1 (état, réglages,
  sauvegardes repris ; anciennes tâches planifiées retirées ; anciens fichiers rangés dans
  `/opt/supervision-reseau/ancienne-version/` ; rapports de boucle de la version 1 laissés en service et protégés, en attendant
  Rapports Réseau), première collecte et contrôle. **Désinstallateur** (`desinstaller.sh`).
- **Anciennes adresses** `/sw.html` et `/sw/` renvoyées vers `/supervision/` (favoris, écrans TV).
- **Sauvegarde** quotidienne refaite : logiciel avec son installateur, configuration, état, réglages ; restauration =
  `restaurer.sh`, qui relance l'installateur.
- **Tests** : contrôle de confidentialité (aucune adresse IP privée, adresse mail ou mot propre à un site dans les fichiers publiés).
- Corrections : outils Wi-Fi sans adresse en dur ; bilan serveur générique (`outils/bilan_serveur.sh`) ; mémoire ARP ou cache DNS
  abîmé : la collecte repart de zéro au lieu de s'arrêter.

## 1.x — décembre 2026 (version interne)

| Version | Contenu |
|---|---|
| 1.9.0 | Installateur en une commande avec contrôle d'intégrité SHA-256 et tests ; réglages communs enregistrés sur le serveur par un administrateur ; tests automatiques. |
| 1.8.1 | Contrôle du rôle administrateur fait dans le contrôleur de LibreNMS 26 (`settings.view`) reconnu. |
| 1.8.0 | Sécurité : actions réservées aux administrateurs LibreNMS, en-têtes de sécurité (CSP…), limitation de débit, compte MariaDB à droits limités. |
| 1.7.0 | Titre et description de l'en-tête modifiables. |
| 1.6.0 | Champ de recherche extensible ; suppression des sauvegardes depuis la page. |
| 1.5.0 | Bouton « Mettre à jour » (collecte immédiate). |
| 1.4.0 | Icône de chaque entité au choix dans un catalogue de 30 icônes. |
| 1.3.x | Sauvegarde complète quotidienne (7 jours) ; tuiles de l'accueil redessinées ; audit des insertions de données (XSS). |
| 1.2.0 | Façades toutes marques (HPE, Aruba, ProCurve, Cisco, Juniper, MikroTik, Ubiquiti, Dell, Fortinet…). |
| 1.1.x | Contrôle HTTPS dans les paramètres. |
| 1.0.0 | Première version : accueil par entité, façades, recherche de PC, export Excel/CSV/PDF, mode TV, paramètres. |

Les versions 1.x comprenaient aussi la détection des boucles et les bulletins (`rapport_boucle.py`, `bulletin_infra.py`),
reprises par Rapports Réseau.
