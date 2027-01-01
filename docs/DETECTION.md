# Comment LibrePulse détecte

Pour chaque alerte : ce qui est regardé dans LibreNMS, à partir de quand cela devient une alerte, en combien de temps elle
paraît, et ce qu'elle ne peut pas voir. Pas besoin d'être spécialiste du réseau.

**Sommaire** : [En une page](#en-une-page) · [D'où viennent les données](#doù-viennent-les-données) · [Boucles](#boucles) ·
[Spanning tree](#spanning-tree) · [Erreurs](#erreurs) · [Coupures de ports](#coupures-de-ports) · [Ports lents ou chargés](#ports-lents-ou-chargés) ·
[Switch injoignable](#switch-injoignable) · [Matériel des switchs](#matériel-des-switchs) · [Switchs non suivis](#switchs-non-suivis) ·
[Onduleurs](#onduleurs) · [Équipements](#équipements) · [Programmes](#programmes) · [Alertes de sécurité](#alertes-de-sécurité) ·
[Données qui manquent](#données-qui-manquent) · [Serveur](#serveur) · [Régler un seuil](#régler-un-seuil)

## En une page

Valeurs d'origine, avant tout réglage de votre part dans [Paramètres › Seuils d'alerte](#régler-un-seuil).

| Alerte | Se déclenche quand | Délai habituel |
|---|---|---|
| [Boucle probable](#boucles) | un port reçoit 1 000 paquets de broadcast par seconde ou plus (dès 300 sur un port d'ordinaire calme) | 5 à 10 minutes |
| [Le réseau se réorganise sans arrêt](#spanning-tree) | au moins 20 changements par heure en moyenne, la nuit comme le jour | 20 heures de relevés |
| [Port en erreur](#erreurs) | le port, allumé, a perdu ou abîmé des paquets depuis le relevé d'avant | 5 à 10 minutes |
| [Port qui coupe](#coupures-de-ports) | 10 coupures en 24 heures, ou dès la première sur une liaison | 5 à 10 minutes |
| [Port bloqué à 10 Mb/s](#ports-lents-ou-chargés) | jamais plus vite en 30 jours | 7 jours de journal |
| [Switch injoignable](#switch-injoignable) | LibreNMS n'obtient plus de réponse | 5 à 10 minutes |
| [Pièce en panne](#matériel-des-switchs) | le switch signale une alimentation ou un ventilateur en défaut, ou une température trop haute | 5 à 10 minutes |
| [Onduleur](#onduleurs) | sur batterie, sortie coupée, batterie faible ou en défaut, charge à 80 % ou plus… | 5 à 10 minutes |
| [Équipement](#équipements) | disque en défaut, volume rempli à 90 %, toner à 10 %, bac de toner usagé presque plein… | 5 à 10 minutes |
| [Programme arrêté](#programmes) | absent depuis 10 minutes | 10 à 15 minutes |

## D'où viennent les données

LibreNMS interroge les appareils. LibrePulse lit ce que LibreNMS a noté, et en tire des alertes. Il n'invente rien : ce que
LibreNMS ne lit pas, LibrePulse ne peut pas le voir.

| Quoi | Quand |
|---|---|
| Compteurs, états, capteurs (le *relevé*, « poller ») | par LibreNMS, toutes les 5 minutes |
| Voisins, adresses MAC, spanning tree des ports (la *découverte*) | par LibreNMS, toutes les 6 heures |
| Calcul des alertes | par LibrePulse, toutes les 5 minutes |

Les deux passages de 5 minutes se suivent sans s'attendre : une panne paraît donc en 5 à 10 minutes. Si votre LibreNMS relève
moins souvent, comptez son rythme à la place.

Trois règles valent partout :

- **Une donnée absente n'est jamais « en ordre ».** Elle s'affiche « pas lu ».
- **Un appareil qui ne répond plus n'est pas jugé** sur ses anciennes valeurs : il est seulement signalé injoignable.
- **Une alerte est un indice, à vérifier sur place.** LibrePulse ne change rien sur les switchs.

Vos alertes LibreNMS (mails, etc.) sont à part : elles ont leurs propres règles et ne changent pas.

## Boucles

**En clair** : un câble ramène au réseau ce qui vient d'en partir. Les messages adressés à tout le monde (le *broadcast*)
tournent alors sans fin, de plus en plus nombreux. C'est ce nombre qui trahit la boucle.

**Ce qui est regardé** : le nombre de paquets de broadcast que chaque port reçoit par seconde, comparé à l'habitude de ce port
sur 7 jours environ.

| Niveau | Se déclenche quand | Ce que vous voyez |
|---|---|---|
| **Probable** | 1 000 paquets par seconde ou plus, et au moins 3 fois l'habitude du port | bandeau rouge sur toutes les pages |
| **Probable**, port calme | 300 paquets par seconde ou plus, et au moins 20 fois l'habitude | bandeau rouge |
| **Possible** | 200 paquets par seconde ou plus, et au moins 20 fois l'habitude | orange, sans bandeau |
| **Possible** | un port est relié à un autre port du même switch (hors câbles de pile), ou il s'est remis en service 100 fois en 24 heures | orange, sans bandeau |
| **Retenue** | le spanning tree bloque une prise en cuivre allumée, sans switch connu derrière | une ligne dans le détail de la vignette « Boucles » |

**Quel port est nommé** : celui par où la tempête entre. Les liaisons entre switchs la transportent, elles ne sont pas nommées
comme source. Si seules des liaisons la portent, LibrePulse remonte de switch en switch, ou dessine l'anneau de switchs.

**Délai** : 5 à 10 minutes. Une fois la boucle probable trouvée, ses ports sont relus toutes les 15 secondes : quand le bon câble
est débranché, la page le dit en moins d'une minute. La boucle terminée reste visible 24 heures.

**Limites** :

- le switch doit compter le broadcast, et LibreNMS le lire ;
- une boucle qui commence et finit entre deux relevés passe inaperçue ;
- l'habitude d'un port est connue après une heure environ. Avant, seul le seuil de 1 000 compte, et une liaison entre
  switchs n'est alors signalée que comme « possible » ;
- derrière un petit switch que LibreNMS ne suit pas, la page donne le port d'arrivée, pas le câble fautif ;
- un envoi massif de broadcast par un appareil en panne ressemble à une boucle. Le port à débrancher est le même ;
- l'état du spanning tree vient de la découverte : une boucle « retenue » peut mettre 6 heures à paraître ou à disparaître.

**Réglage** : Paramètres › Seuils d'alerte, « Tempête sur un port » (1 000 à l'origine ; les seuils de 300 et de la fin d'alerte suivent),
« Port qui clignote » et « Port bien plus bavard que d'habitude ». `LOOP_WATCH` pour la lecture toutes les 15 secondes.

## Spanning tree

**En clair** : le *spanning tree* est le GPS des switchs. Il choisit les chemins et ferme ceux qui tourneraient en rond.
Quand il recalcule sans arrêt, les switchs oublient où sont les appareils, et le réseau ralentit par à-coups.

**Ce qui est regardé** : le compteur de changements de chaque switch. Deux contrôles se complètent.

| Contrôle | Se déclenche quand | S'efface quand |
|---|---|---|
| **« Le réseau se réorganise sans arrêt »** (accueil) | sur 24 heures, au moins 20 changements par heure en moyenne, et au moins 5 changements dans 9 heures sur 10 | 2 à 3 heures sans agitation |
| **« Le réseau recalcule ses chemins »** (Santé du réseau) | en moyenne sur les 2 derniers jours entiers : 20 par jour, « à améliorer » ; 100 par jour, « à corriger » | moins de 20 par jour pendant 2 jours |

Le premier demande que cela bouge aussi la nuit. Des PC qu'on allume le matin ne le déclenchent donc pas.

**Pourquoi les deux nombres sont différents** : le premier compte tous les signaux, et un seul évènement en donne souvent
plusieurs. Le second compte les lignes du journal de LibreNMS, qui en écrit une au plus toutes les 5 minutes. Aucun des deux
n'est le nombre exact de pannes : ils disent si le réseau est calme ou agité.

**Délai** : 20 heures de relevés pour le premier, pour être sûr d'avoir vu une nuit.

**Limites** : LibreNMS ne dit pas de quel port vient le changement. La page donne donc les commandes de lecture à lancer, en
partant du switch racine. Un switch dont LibreNMS ne lit pas le spanning tree n'est pas compté.

**La racine choisie au hasard** : le bilan le signale quand le switch racine a gardé la priorité d'usine, 32768.

## Erreurs

**En clair** : comme une conversation avec de la friture, il faut répéter. Souvent un câble ou une prise abîmés.

**Ce qui est regardé** : les paquets en erreur, reçus et envoyés, entre les deux derniers relevés de LibreNMS.

**Seuil** : la première erreur suffit. La couleur dit la gravité :

| Gravité | Part des paquets en erreur | Si cette part n'est pas connue |
|---|---|---|
| Forte (rouge) | 1 % ou plus | 100 erreurs par seconde ou plus |
| Moyenne (orange) | 0,05 % ou plus | 5 erreurs par seconde ou plus |
| Faible | en dessous | en dessous |

**Délai** : 5 à 10 minutes, pour paraître comme pour disparaître. Des erreurs qui reviennent dans les 24 heures sont considérées
comme la même panne : le bilan garde la date du début.

**Limites** : quelques erreurs isolées entre deux relevés donnent une alerte faible qui disparaît au suivant. Un port éteint n'est pas
compté, car LibreNMS y garde sa dernière valeur ; elle est montrée à part. Le compteur ne donne pas la cause, la « piste »
proposée est une déduction.

## Coupures de ports

**En clair** : le lien tombe, puis revient. Un PC qu'on éteint le soir ne fait qu'une ou deux coupures.

**Ce qui est regardé** : les passages de « allumé » à « éteint » dans le journal de LibreNMS, sur les dernières 24 heures.

| Port | Signalé à partir de |
|---|---|
| Liaison vers un switch ou une borne Wi-Fi, port optique ou 10 Gb/s, port dont la description contient un mot surveillé (« serveur », « uplink »…) | la première coupure |
| Toute autre prise | 10 coupures (5, 10 ou 20 au choix) |

Le bilan « Santé du réseau » ne retient que les ports à 10 coupures ou plus, quel que soit ce choix.

**Délai** : 5 à 10 minutes. L'alerte s'efface quand les coupures ont plus de 24 heures.

**Limites** : une coupure plus courte que l'écart entre deux relevés peut passer inaperçue. Un port sur lequel vous avez choisi
« Ignorer » n'est plus signalé pour ses coupures, mais ses erreurs et une boucle le restent.

## Ports lents ou chargés

**En clair** : un câble réseau est une route à plusieurs voies. Quand un fil est coupé, tout le monde roule au pas.

| Contrôle | Se déclenche quand |
|---|---|
| **Marque à 10 Mb/s** (façade, vignette) | un port allumé est à 10 Mb/s |
| **Marque à 100 Mb/s** (façade, vignette) | un port capable de 1 Gb/s est à 100 Mb/s |
| **« Reste à 10 Mb/s »** (Santé du réseau) | un port à 10 Mb/s n'a jamais changé de vitesse en 30 jours |
| **« Parle à tour de rôle »** (Santé du réseau) | un port allumé est en half-duplex : il parle ou écoute, jamais les deux |
| **Port ou liaison chargés** (couleur sur la façade et la carte) | le trafic atteint 70 % de la vitesse du port, au dernier relevé |

Un PC en veille descend à 10 Mb/s puis remonte : c'est normal, et c'est pourquoi le bilan regarde 30 jours en arrière.

**Délai** : pour « Reste à 10 Mb/s », il faut au moins 7 jours de journal dans LibreNMS. Avant, le bilan répond « impossible à vérifier ».

**Limites** : certains appareils (badgeuse, automate, vieille imprimante) ne vont pas plus vite. « C'est normal », sur la fiche du port,
retire l'alerte.

## Switch injoignable

**En clair** : LibreNMS prend des nouvelles de chaque switch, comme on passe un coup de fil. Celui-ci ne décroche plus.

**Ce qui est regardé** : l'état que LibreNMS donne au switch, d'après le ping et le SNMP. LibrePulse le reprend tel quel, sans seuil en plus.

**Délai** : 5 à 10 minutes. **Limites** : muet ne veut pas dire en panne. Le switch peut marcher et être seulement coupé de LibreNMS
(liaison, adresse, identifiants SNMP). Il en va de même pour une borne Wi-Fi « hors ligne ».

## Matériel des switchs

**En clair** : le voyant allumé au tableau de bord. Le switch roule encore, mieux vaut ouvrir le capot.

| Ce qui est regardé | Orange | Rouge |
|---|---|---|
| Alimentation, ventilateur | le switch le signale en avertissement | le switch le signale en panne |
| Température | 10 °C avant la limite, jamais sous 65 °C | la limite de LibreNMS si elle est d'au moins 55 °C, sinon 75 °C |
| Processeur | 85 % | 98 % |
| Mémoire | 90 % | 98 % |

- Quand LibreNMS donne lui-même un seuil d'avertissement crédible pour la température, c'est lui qui sert.
- Une alimentation éteinte ou débranchée n'est qu'un rappel (bleu) : le switch tourne sur l'autre.
- Un processeur ou une mémoire saturés ne comptent pas comme une pièce en panne dans le bilan « Santé du réseau ».
- Pare-feux : mêmes règles, avec deux différences. La mémoire n'est jamais une alerte (LibreNMS y compte le cache), et une alimentation éteinte
  ou débranchée est orange : il n'en reste qu'une pour tout ce qui passe par lui.

**Délai** : 5 à 10 minutes. **Limites** : tout vient des capteurs du switch. Certains modèles n'en ont pas, ou ne les donnent pas à LibreNMS.
Tensions et courants sont affichés sans alerte, leurs limites automatiques n'étant pas fiables.

## Switchs non suivis

**En clair** : une porte donne sur une pièce qui n'est pas sur le plan.

**Ce qui est regardé** : qui s'annonce sur chaque port (LLDP, CDP) et combien d'adresses MAC y sont vues.

| Signalé | Quand |
|---|---|
| **Switch à ajouter dans LibreNMS** | un switch s'annonce sur le port, et LibreNMS ne le suit pas |
| **Quelque chose entre les deux** | 3 appareils ou plus s'annoncent sur un même port ; plusieurs appareils derrière un port optique ; ou plus de 30 adresses derrière une prise en cuivre |
| **Petit switch de bureau, très probable** | l'adresse d'un petit switch du commerce, ou au moins 2 téléphones ou caméras |
| **Petit switch de bureau, probable** | 5 adresses ou plus, ou 4 marques différentes |
| **Petit switch de bureau, possible** | 3 ou 4 adresses, d'au moins 2 marques |

Un switch inconnu peut être entendu à travers un switch suivi qui laisse passer son annonce. Il n'est alors compté qu'une fois, sur le port où il
est vraiment branché.

Les liaisons connues, les bornes Wi-Fi et les serveurs de machines virtuelles sont écartés : il est normal d'y voir beaucoup d'adresses.

**Délai** : la découverte de LibreNMS, 6 heures au plus. **Limites** : c'est une déduction. « Confirmer » ou « Faux positif », sur la fiche
du port, tranche une fois pour toutes. Un petit switch avec un seul appareil allumé derrière ne se voit pas.

## Onduleurs

**Ce qui est regardé** : les capteurs que LibreNMS lit sur l'onduleur.

| Alerte | Se déclenche quand | Gravité |
|---|---|---|
| Ne répond plus | LibreNMS n'obtient plus de réponse | rouge |
| Sur batterie, sortie coupée | l'onduleur le dit | rouge |
| Batterie faible | l'onduleur le dit, ou charge à 15 % ou moins | rouge |
| Batterie en défaut | l'onduleur le dit | rouge |
| Batterie pas pleine | charge sous 50 % | orange |
| Charge trop haute | une phase à 80 % ou plus | orange |
| Température | hors des limites données par LibreNMS | orange |
| Bypass, alarmes, batterie à remplacer, dernier test en échec | l'onduleur le dit | orange |

Quand LibreNMS a ses propres limites pour cet onduleur (batterie, charge), elles passent avant les 15, 50 et 80 % ci-dessus.

**Délai** : 5 à 10 minutes. **Limites** : une coupure de courant plus courte que l'écart entre deux relevés peut passer inaperçue. Chaque marque
ne donne pas les mêmes mesures : ce qui n'est pas lu n'est pas jugé. LibreNMS voit la batterie en entier, pas chaque bloc.

## Équipements

**Ce qui est regardé** : les capteurs et les volumes que LibreNMS lit sur les serveurs, baies de stockage, imprimantes et contrôleurs Wi-Fi.

| Alerte | Se déclenche quand | Gravité |
|---|---|---|
| Ne répond plus | LibreNMS n'obtient plus de réponse | rouge (orange pour la seule carte de gestion) |
| Disque, RAID, alimentation, ventilateur, mémoire, processeur en défaut | la machine le signale | celle donnée par la machine |
| Volume presque plein | 90 % | orange, rouge à 97 % |
| SSD en fin de vie | 10 % d'écritures restantes ou moins | orange |
| Disque avec secteurs défectueux | dès le premier | orange |
| Température trop haute | au-dessus de la limite donnée par LibreNMS | orange |
| Toner | 10 % ou moins | orange |
| Bac de toner usagé | 10 % de place restante ou moins | orange |
| Pièce d'usure (tambour, four, courroie, rouleau…) | l'imprimante demande de la remplacer ou la dit en panne, ou son niveau est descendu à 0 % | orange |
| Papier | bac vide (sauf le bac manuel) | orange |
| Licences de bornes Wi-Fi | plus aucune de libre | orange |

**Délai** : 5 à 10 minutes. **Limites** : sans limite de température dans LibreNMS, aucune alerte de température. Un processeur ou une mémoire très
occupés sont affichés, jamais signalés.

**Le bac de toner usagé** recueille le toner tombé à côté de la feuille. Plein, il arrête l'imprimante. La plupart des imprimantes donnent la place
qui reste, quelques-unes le remplissage. LibrePulse retient le sens dans lequel le chiffre bouge et affiche toujours la place libre. Quand il
hésite, ou si l'imprimante répond 0 % depuis le premier jour, il montre le chiffre sans alerte. Au début, un bac presque vide d'une imprimante
qui compte à l'envers peut être signalé à tort : « Ignorer » retire l'alerte.

**Les pièces d'usure** sont celles qui s'abîment avec les pages : tambours, four (unité de fusion), courroie de transfert, développeur, rouleaux, kit
d'entretien. LibrePulse croise deux sources : les niveaux lus par LibreNMS, et les messages que l'imprimante affiche sur son écran, relus environ
une fois par heure. Les marques ne s'accordent pas sur le sens des niveaux : pour l'une 0 % veut dire « à changer », pour une autre « toute neuve ».
Un niveau très bas que rien n'explique est donc montré « à vérifier », sans alerte, jusqu'à ce que le chiffre bouge ou que l'imprimante en parle.
`PAGE_COUNTERS = no` coupe la lecture des messages : il ne reste que les niveaux.

## Programmes

**Ce qui est regardé** : les services Windows et processus que vous avez cochés, relus toutes les 5 minutes, et les logiciels installés, relus
une fois par jour.

| Alerte | Se déclenche quand | Gravité |
|---|---|---|
| Programme arrêté | absent depuis 10 minutes (5 à 60 au choix) | rouge |
| Mémoire haute | au-dessus du seuil que vous avez fixé, pendant le même délai | orange |
| Logiciel absent | il n'est plus dans la liste du jour | orange |

**Limites** : un programme redémarré entre deux passages ne se voit pas. Un programme bloqué mais toujours présent est vu comme en marche. Linux
ne donne pas la liste de ses services, seulement ses processus. Une machine qui ne répond pas n'est pas jugée.

## Alertes de sécurité

**Ce qui est regardé** : une fois par heure, les listes publiques du CERT-FR, de la CISA (failles déjà exploitées) et du NVD (CVE critiques).
Celles d'une marque vue sur votre réseau passent devant.

**Limites** : « Marque vue ici » ne veut pas dire « vulnérable ». La version est à vérifier sur chaque appareil. Rien de votre réseau n'est envoyé.

## Données qui manquent

Le bilan « Santé du réseau » dit aussi ce que LibreNMS ne lit pas. Ce n'est pas une panne, mais une panne pourrait s'y cacher.

| Signalé | Quand |
|---|---|
| Module coupé | le module est coupé dans LibreNMS et il n'a aucune donnée de ce type |
| Switch sans voisins | il n'annonce ni ne voit personne (LLDP, CDP), alors que d'autres switchs le font |
| Table MAC non lue | rien depuis 2 jours |
| Spanning tree non lu | LibreNMS le lit sur d'autres switchs, pas sur celui-ci |
| Lectures en retard | relevé de plus de 15 minutes, ou découverte de plus de 26 heures |
| Journaux absents | la réception des journaux est activée, et rien n'arrive depuis 7 jours |

## Serveur

La page « Serveur » surveille LibreNMS et LibrePulse eux-mêmes.

| Ce qui est regardé | Orange | Rouge |
|---|---|---|
| Dernière collecte de LibrePulse | plus de 15 minutes | plus d'une heure |
| Disque du serveur | 90 % | 97 % |
| Certificat HTTPS | moins de 30 jours | moins de 7 jours |
| Dernière sauvegarde | plus de 26 heures | |

**Limite** : si le serveur lui-même est arrêté, plus personne ne prévient. Un autre outil doit surveiller le serveur LibreNMS.

## Régler un seuil

| Seuil | Où le régler |
|---|---|
| Boucles, spanning tree, ports à 10 Mb/s, débit inhabituel, onduleurs, disques, température des switchs, encre, programmes arrêtés | [Paramètres › Seuils d'alerte](GUIDE.md#régler-les-seuils-dalerte), un curseur par seuil |
| Coupures d'un port (5, 10 ou 20) | accueil, vignette « Ports qui coupent », en haut du détail |
| Port libre (30 ou 90 jours) | accueil, vignette « Ports libres », en haut du détail |
| Un serveur précis : délai et mémoire de ses programmes | fiche du serveur, « Choisir quoi surveiller » |
| Mots des ports surveillés : `WATCH_KEYWORDS` | `/etc/librepulse/librepulse.conf`, voir [Configuration](GUIDE.md#configuration) |
| Un appareil précis : température, batterie et charge d'un onduleur | dans LibreNMS, sur le capteur de l'appareil ; cette limite passe avant le curseur |

Les autres seuils sont fixes. Pour faire taire une seule alerte sans toucher au seuil, utiliser
[« Ignorer »](GUIDE.md#ignorer-une-alerte-ou-un-port).
