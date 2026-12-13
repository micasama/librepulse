<?php
// actions.php - Supervision Réseau v2.10.1 - micasama - licence GPL-3.0-or-later - réalisé avec assistance IA, à relire avant mise en production
// Côté serveur des boutons de la page /supervision/, appelé par nginx à deux adresses (securite/nginx-supervision.conf) :
//  /supervision/action (toute session LibreNMS) :
//    - sans paramètre : bouton « Mettre à jour », dépose une demande de collecte immédiate
//      (traitée dans la minute par la tâche planifiée « collecte_switchs.py --si-demande ») ;
//  /supervision/admin (administrateurs LibreNMS seulement : nginx vérifie le rôle et pose SUPERVISION_ROLE=admin) :
//    - action=role : répond si l'utilisateur est administrateur (la page masque sinon les boutons réservés) ;
//    - action=supprimer_sauvegarde&fichier=supervision-reseau-sauvegarde-AAAA-MM-JJ.tar.gz : supprime cette archive
//      (nom vérifié strictement, dossier des sauvegardes uniquement) et sa fiche dans info.json ;
//    - action=enregistrer_parametres&parametres={...} : écrit donnees/parametres.json (réglages communs à tous les postes)
//      après contrôle de chaque valeur (liste fermée de clés, types, tailles, images seulement) ; ancien fichier gardé
//      dans parametres.json.precedent ;
//    - action=retirer_parametres : retire donnees/parametres.json (chaque poste revient à ses réglages ou aux défauts) ;
//    - action=relancer_service&unite=nginx.service : dépose une demande de relance d'un service arrêté dans etat/relances/
//      (liste fermée de services) ; elle est vérifiée puis exécutée dans la minute, en root, par outils/relancer_services.py,
//      et notée avec son identifiant (journal /var/log/supervision-reseau-relances.log et donnees/relances.json).
//    - action=enregistrer_dns&config={"serveurs":[{"ip","nom"}],"reseaux":{"10.98.10.0/24":"ip"}} : page « Réseaux et DNS »,
//      écrit etat/dns_reseaux.json (adresses IPv4 et réseaux contrôlés, un réseau ne peut viser qu'un serveur déclaré)
//      puis demande une collecte pour que les noms suivent ;
//    - action=lire_dns : renvoie la configuration enregistrée (la page s'en sert à l'ouverture, sans attendre la collecte) ;
//    - action=verifier_dns : demande à la collecte d'interroger chaque serveur déclaré et ses réplicas (état, temps de réponse) ;
//    - action=tester_dns&reseau=10.98.10.0/24 : dépose une demande de test dans etat/dns_tests/ ; la collecte (cron, chaque
//      minute) interroge les DNS déclarés sur quelques adresses du réseau et publie donnees/dns_tests.json ;
//    - action=modifier_appareil&mac=aa:bb:cc:dd:ee:ff&type=imprimante&nom=Copieur accueil : type et nom d'un appareil corrigés
//      à la main (type=auto : retour à la détection automatique), dans donnees/appareils_manuels.json ;
//    - action=motif_nom&forme=pc-####&type=poste : convention de nommage validée (type=auto : retirée), même fichier ;
//      la collecte s'en sert comme preuve (outils/reconnaissance.py) ;
//    - action=rafraichir_mac&switchs=12,15,40 : dépose une demande dans etat/rafraichir/ ; la collecte (cron, chaque minute,
//      compte librenms) relance la découverte LibreNMS des adresses MAC de ces switchs puis des tables ARP, et publie
//      l'avancement dans donnees/rafraichir.json (numéros d'équipement vérifiés dans la base par la collecte).
//
// Ce fichier reste dans /opt/supervision-reseau/web/ : nginx ne le sert jamais comme fichier, il l'exécute seulement par
// ces deux adresses. Il n'exécute aucune commande ; chaque paramètre lu est contrôlé strictement avant usage.
// SUPERVISION_ROLE, SUPERVISION_PUBLIC et SUPERVISION_ETAT sont posés par nginx : un navigateur ne peut pas les fournir
// (ses en-têtes arrivent sous le nom HTTP_…).

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');

// POST uniquement, avec l'en-tête posé par la page : une autre page web ne peut pas déclencher la demande à ta place
if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST' || ($_SERVER['HTTP_X_REQUESTED_WITH'] ?? '') !== 'SupervisionReseau') {
    http_response_code(405);
    echo '{"ok":false,"motif":"methode"}';
    exit;
}

$etat = $_SERVER['SUPERVISION_ETAT'] ?? (dirname(__DIR__) . '/etat');
$public = $_SERVER['SUPERVISION_PUBLIC'] ?? '/opt/librenms/html/supervision';
$action = (string)($_POST['action'] ?? '');
$admin = ($_SERVER['SUPERVISION_ROLE'] ?? '') === 'admin';

if ($action !== '' && !in_array($action, ['role', 'supprimer_sauvegarde', 'enregistrer_parametres', 'retirer_parametres', 'relancer_service', 'lire_dns', 'enregistrer_dns', 'tester_dns', 'verifier_dns', 'rafraichir_mac', 'modifier_appareil', 'motif_nom'], true)) {
    http_response_code(400); echo '{"ok":false,"motif":"action"}'; exit;
}
if ($action !== '' && !$admin) {                       // actions réservées : seulement par /supervision/admin
    http_response_code(403); echo '{"ok":false,"motif":"admin"}'; exit;
}
if ($action === 'role') {
    echo '{"ok":true,"admin":true}'; exit;
}

// ---- réglages communs (donnees/parametres.json) : seules les clés et valeurs connues de la page sont gardées
function texte_sur($v, int $max): string {
    if (!is_string($v)) return '';
    $v = preg_replace('/[\x00-\x1f\x7f]+/u', ' ', $v);
    return mb_substr(trim(preg_replace('/\s+/u', ' ', (string)$v)), 0, $max);
}
function image_sure($v): string {
    if (!is_string($v)) return '';
    if (preg_match('#^data:image/(png|jpeg|webp|gif|svg\+xml);base64,[A-Za-z0-9+/=]+$#', $v) && strlen($v) <= 4000000) return $v;
    if (preg_match('#^(donnees/)?[A-Za-z0-9._-]+\.(png|jpe?g|webp|svg)$#', $v)) return $v;
    return '';
}
function nombre($v, int $min, int $max): ?int {
    return is_numeric($v) && (int)$v >= $min && (int)$v <= $max ? (int)$v : null;
}
function table_sure($v, string $motif_valeur, int $max = 500): array {
    $r = [];
    if (!is_array($v)) return $r;
    foreach ($v as $k => $x) {
        $k = texte_sur((string)$k, 120);
        if ($k !== '' && is_string($x) && preg_match($motif_valeur, $x) && count($r) < $max) $r[$k] = $x;
    }
    return $r;
}
function widgets_surs(array $L): array {         // tableau de bord de l'accueil : liste fermée de types, d'options et de couleurs
    $r = []; $ids = [];
    foreach (array_slice(array_values($L), 0, 20) as $w) {
        if (!is_array($w) || !in_array($w['type'] ?? '', ['trafic'], true)) continue;
        $id = is_string($w['id'] ?? null) && preg_match('/^w[0-9a-z]{1,12}$/D', $w['id']) ? $w['id'] : '';
        if ($id === '' || isset($ids[$id])) continue;
        $ids[$id] = true;
        $o = is_array($w['options'] ?? null) ? $w['options'] : [];
        $c = [];
        foreach (['recu', 'emis', 'total', 'titre', 'texte', 'grille', 'fond', 'bord'] as $k)
            if (is_string($w['couleurs'][$k] ?? null) && preg_match('/^#[0-9a-fA-F]{6}$/D', $w['couleurs'][$k])) $c[$k] = strtolower($w['couleurs'][$k]);
        $r[] = ['id' => $id, 'type' => $w['type'],
            'largeur' => in_array($w['largeur'] ?? '', ['tiers', 'moitie', 'deux-tiers', 'pleine'], true) ? $w['largeur'] : 'pleine',
            'hauteur' => in_array($w['hauteur'] ?? '', ['s', 'm', 'l'], true) ? $w['hauteur'] : 'm',
            'titre' => texte_sur($w['titre'] ?? '', 60), 'couleurs' => (object)$c,
            'opacite' => nombre($w['opacite'] ?? 100, 0, 100) ?? 100,
            'options' => ['periode' => in_array($o['periode'] ?? '', ['6h', '24h', '7j'], true) ? $o['periode'] : '24h',
                          'mesure' => ($o['mesure'] ?? '') === 'tous' ? 'tous' : 'acces', 'entite' => texte_sur($o['entite'] ?? '', 60),
                          'mode' => in_array($o['mode'] ?? '', ['sens', 'total', 'entites'], true) ? $o['mode'] : 'sens']];
    }
    return $r;
}
function parametres_surs(array $p): array {
    $r = [];
    foreach (['logo', 'fond'] as $k) if (isset($p[$k]) && ($i = image_sure($p[$k])) !== '') $r[$k] = $i;
    if (isset($p['logoBlanc']) && is_bool($p['logoBlanc'])) $r['logoBlanc'] = $p['logoBlanc'];
    if (isset($p['fondOu']) && in_array($p['fondOu'], ['tous', 'page', 'tv'], true)) $r['fondOu'] = $p['fondOu'];
    if (isset($p['libresJours']) && in_array($p['libresJours'], [30, 90], true)) $r['libresJours'] = $p['libresJours'];
    if (isset($p['coupuresSeuil']) && in_array($p['coupuresSeuil'], [5, 10, 20], true)) $r['coupuresSeuil'] = $p['coupuresSeuil'];
    if (isset($p['logoTaille']) && is_int($p['logoTaille']) && $p['logoTaille'] >= 32 && $p['logoTaille'] <= 80) $r['logoTaille'] = $p['logoTaille'];
    if (isset($p['cartePos']) && is_array($p['cartePos'])) {         // carte des liaisons : positions placées à la main
        $l = [];
        foreach ($p['cartePos'] as $k => $v) if (is_string($k) && preg_match('/^(ext:)?[\p{L}\p{N}._ -]{1,120}$/uD', $k) && is_array($v) && count($v) === 2
            && is_int($v[0] ?? null) && is_int($v[1] ?? null) && abs($v[0]) < 100000 && abs($v[1]) < 100000 && count($l) < 3000) $l[$k] = [$v[0], $v[1]];
        $r['cartePos'] = (object)$l;
    }
    if (isset($p['lents']) && is_array($p['lents'])) {               // verdicts sur les ports lents : « fichier|id » => normal | verif
        $l = [];
        foreach ($p['lents'] as $k => $v) if (is_string($k) && preg_match('/^[\p{L}\p{N}._ -]{1,120}\|\d{1,12}$/uD', $k) && in_array($v, ['normal', 'verif'], true) && count($l) < 5000) $l[$k] = $v;
        $r['lents'] = (object)$l;
    }
    if (isset($p['alimUnique']) && is_array($p['alimUnique'])) {     // switchs dont l'alimentation unique est voulue
        $l = [];
        foreach ($p['alimUnique'] as $f) if (is_string($f) && preg_match('/^[\p{L}\p{N}._ -]{1,120}$/uD', $f) && count($l) < 2000) $l[] = $f;
        $r['alimUnique'] = array_values(array_unique($l));
    }
    if (isset($p['alimModeles']) && is_array($p['alimModeles'])) {   // modèles dont l'alimentation unique est voulue
        $l = [];
        foreach ($p['alimModeles'] as $m) if (is_string($m) && ($t = texte_sur($m, 80)) !== '' && count($l) < 200) $l[] = $t;
        $r['alimModeles'] = array_values(array_unique($l));
    }
    if (isset($p['ignores']) && is_array($p['ignores'])) {           // switchs dont l'alerte « injoignable » est ignorée (switch de test)
        $l = [];
        foreach ($p['ignores'] as $f) if (is_string($f) && preg_match('/^[\p{L}\p{N}._ -]{1,120}$/uD', $f) && count($l) < 500) $l[] = $f;
        $r['ignores'] = array_values(array_unique($l));
    }
    foreach ([['fondSombre', 0, 95], ['fondFlou', 0, 30], ['actuPage', 15, 3600], ['actuTv', 10, 3600]] as [$k, $a, $b])
        if (isset($p[$k]) && ($n = nombre($p[$k], $a, $b)) !== null) $r[$k] = $n;
    if (isset($p['titre']) && ($t = texte_sur($p['titre'], 60)) !== '') $r['titre'] = $t;
    if (isset($p['sousTitre']) && ($t = texte_sur($p['sousTitre'], 120)) !== '') $r['sousTitre'] = $t;
    if (isset($p['facades'])) $r['facades'] = table_sure($p['facades'], '/^[a-z0-9_-]{1,24}$/D');
    if (isset($p['icones'])) $r['icones'] = table_sure($p['icones'], '/^[a-z0-9_]{1,32}$/D');
    if (isset($p['widgets']) && is_array($p['widgets'])) $r['widgets'] = widgets_surs($p['widgets']);
    if (isset($p['blocs']) && is_array($p['blocs'])) {                  // ordre des trois groupes de l'accueil
        $b = array_values($p['blocs']); $ref = ['vignettes', 'entites', 'tableau'];
        if (count($b) === 3 && count(array_unique($b)) === 3 && !array_diff($ref, $b) && !array_diff($b, $ref)) $r['blocs'] = $b;
    }
    if (isset($p['vignettes']) && is_array($p['vignettes'])) {          // vignettes de l'accueil : liste fermée, sans doublon
        $ok = array_merge(['switchs', 'ko', 'actifs', 'pe', 'pc', 'pl', 'sa', 'fw', 'sb', 'l10', 'l100', 'wf', 'vp'], CLES_APPAREILS);
        $r['vignettes'] = array_values(array_unique(array_filter($p['vignettes'], fn($k) => is_string($k) && in_array($k, $ok, true))));
    }
    foreach ([['ordreEntites', 60, 100], ['ordreSwitchs', 120, 3000]] as [$k, $long, $max]) {   // ordre des tuiles de l'accueil
        if (!isset($p[$k]) || !is_array($p[$k])) continue;
        $l = [];
        foreach ($p[$k] as $x) if (is_string($x) && ($t = texte_sur($x, $long)) !== '' && count($l) < $max) $l[] = $t;
        if ($l) $r[$k] = array_values(array_unique($l));
    }
    return $r;
}

// ---- appareils corrigés à la main et conventions de nommage (donnees/appareils_manuels.json)
// types : même liste que outils/reconnaissance.py (contrôlé par les tests)
const TYPES_APPAREILS = ['poste', 'ordinateur portable', 'téléphone', 'imprimante', 'caméra', 'borne Wi-Fi', 'serveur', 'stockage', 'machine virtuelle', 'automate / GTB', 'terminal de paiement', 'contrôle d\'accès', 'audiovisuel', 'pare-feu', 'box / routeur opérateur', 'switch', 'onduleur', 'mobile', 'objet connecté', 'équipement de bureau', 'mini-PC / industriel', 'carte de gestion', 'contrôleur Wi-Fi', 'équipement', 'client Wi-Fi', 'appareil'];
const CLES_APPAREILS = ['ap_poste', 'ap_portable', 'ap_telephone', 'ap_imprimante', 'ap_camera', 'ap_wifi', 'ap_serveur', 'ap_stockage', 'ap_vm', 'ap_gtb', 'ap_paiement', 'ap_acces', 'ap_av', 'ap_parefeu', 'ap_box', 'ap_switch', 'ap_onduleur', 'ap_mobile', 'ap_iot', 'ap_bureautique', 'ap_industriel', 'ap_gestion', 'ap_controleur', 'ap_equipement', 'ap_clients', 'ap_inconnu'];
if ($action === 'modifier_appareil' || $action === 'motif_nom') {
    $fichier = $public . '/donnees/appareils_manuels.json';
    $type = (string)($_POST['type'] ?? '');
    if ($type !== 'auto' && !in_array($type, TYPES_APPAREILS, true)) { http_response_code(400); echo '{"ok":false,"motif":"type"}'; exit; }
    if ($action === 'modifier_appareil') {
        $mac = strtolower((string)($_POST['mac'] ?? ''));
        if (!preg_match('/^([0-9a-f]{2}:){5}[0-9a-f]{2}$/D', $mac)) { http_response_code(400); echo '{"ok":false,"motif":"mac"}'; exit; }
        $nom = texte_sur($_POST['nom'] ?? '', 60);
    } else {
        $forme = strtolower((string)($_POST['forme'] ?? ''));
        if (!preg_match('/^[a-z0-9#._-]{2,40}$/D', $forme) || strpos($forme, '#') === false) { http_response_code(400); echo '{"ok":false,"motif":"forme"}'; exit; }
    }
    $h = @fopen($etat . '/appareils_manuels.verrou', 'c');
    if (!$h || !flock($h, LOCK_EX)) { http_response_code(500); echo '{"ok":false,"motif":"droits"}'; exit; }
    $d = is_file($fichier) ? json_decode((string)file_get_contents($fichier), true) : [];
    $A = is_array($d['appareils'] ?? null) ? $d['appareils'] : [];
    $F = is_array($d['motifs'] ?? null) ? $d['motifs'] : [];
    if ($action === 'modifier_appareil') {
        if ($type === 'auto') unset($A[$mac]);
        elseif (count($A) < 20000 || isset($A[$mac])) $A[$mac] = ['t' => $type, 'n' => $nom];
    } else {
        if ($type === 'auto') unset($F[$forme]);
        elseif (count($F) < 500 || isset($F[$forme])) $F[$forme] = $type;
    }
    $json = json_encode(['appareils' => (object)$A, 'motifs' => (object)$F, 'modifie' => date('c')], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    $ok = $json !== false && @file_put_contents($fichier . '.tmp', $json, LOCK_EX) !== false && @rename($fichier . '.tmp', $fichier);
    @chmod($fichier, 0644);
    flock($h, LOCK_UN); fclose($h);
    if (!$ok) { http_response_code(500); echo '{"ok":false,"motif":"droits"}'; exit; }
    echo json_encode(['ok' => true, 'appareils' => count($A), 'motifs' => count($F)]);
    exit;
}

if ($action === 'enregistrer_parametres' || $action === 'retirer_parametres') {
    $fichier = $public . '/donnees/parametres.json';
    if ($action === 'retirer_parametres') {
        if (is_file($fichier) && !@rename($fichier, $fichier . '.precedent')) { http_response_code(500); echo '{"ok":false,"motif":"droits"}'; exit; }
        echo '{"ok":true}'; exit;
    }
    $brut = (string)($_POST['parametres'] ?? '');
    $p = strlen($brut) <= 6000000 ? json_decode($brut, true) : null;
    if (!is_array($p)) { http_response_code(400); echo '{"ok":false,"motif":"parametres"}'; exit; }
    $r = parametres_surs($p);
    foreach (['facades', 'icones'] as $k) if (isset($r[$k])) $r[$k] = (object)$r[$k];   // {} et non [] pour les tables vides
    $json = json_encode((object)$r, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT);   // listes d'ordre : de vraies listes
    $tmp = $fichier . '.tmp';
    if ($json === false || @file_put_contents($tmp, $json . "\n", LOCK_EX) === false) { http_response_code(500); echo '{"ok":false,"motif":"droits"}'; exit; }
    @chmod($tmp, 0644);
    if (is_file($fichier)) @copy($fichier, $fichier . '.precedent');
    if (!@rename($tmp, $fichier)) { @unlink($tmp); http_response_code(500); echo '{"ok":false,"motif":"droits"}'; exit; }
    echo json_encode(['ok' => true, 'cles' => array_keys($r), 'ignorees' => array_values(array_diff(array_keys($p), array_keys($r)))]);
    exit;
}

if ($action === 'relancer_service') {
    $unite = (string)($_POST['unite'] ?? '');
    if (!preg_match('/^(nginx|php[0-9.]*-fpm|mariadb|mysql|rrdcached|redis-server|redis|syslog-ng|rsyslog|snmpd|librenms)\.service$|^librenms-scheduler\.timer$/D', $unite)) {
        http_response_code(400); echo '{"ok":false,"motif":"service"}'; exit;
    }
    $dossier = $etat . '/relances';
    if (!is_dir($dossier) && !@mkdir($dossier, 0750)) { http_response_code(500); echo '{"ok":false,"motif":"droits"}'; exit; }
    $attente = glob($dossier . '/*.demande') ?: [];
    if (count($attente) >= 5) { http_response_code(429); echo '{"ok":false,"motif":"attente"}'; exit; }
    foreach ($attente as $f) {
        $d = json_decode((string)@file_get_contents($f, false, null, 0, 2048), true);
        if (is_array($d) && ($d['unite'] ?? '') === $unite) { echo json_encode(['ok' => true, 'id' => $d['id'] ?? '', 'deja' => true]); exit; }
    }
    $id = 'R-' . date('Ymd-His') . '-' . bin2hex(random_bytes(2));
    $ip = preg_match('/^[0-9A-Fa-f:.]{2,45}$/D', (string)($_SERVER['REMOTE_ADDR'] ?? '')) ? $_SERVER['REMOTE_ADDR'] : '?';
    $json = json_encode(['id' => $id, 'unite' => $unite, 'demande' => date('c'), 'ip' => $ip]);
    if (@file_put_contents($dossier . '/' . $id . '.demande', $json, LOCK_EX) === false) { http_response_code(500); echo '{"ok":false,"motif":"droits"}'; exit; }
    echo json_encode(['ok' => true, 'id' => $id]);
    exit;
}

// ---- page « Réseaux et DNS »
function ipv4_sure($v): string {
    return (is_string($v) && filter_var($v, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4) !== false && preg_match('/^[0-9.]{7,15}$/D', $v)) ? $v : '';
}
function secours_surs($l, string $principal): array {    // réplicas d'un serveur DNS : 3 adresses IPv4 au plus, sans doublon
    $res = [];
    foreach (is_array($l) ? array_slice($l, 0, 3) : [] as $a) {
        $a = ipv4_sure($a);
        if ($a !== '' && $a !== $principal && !in_array($a, $res, true)) $res[] = $a;
    }
    return $res;
}
function clos_surs($c): array {                       // tests validés : réseau -> date du test (ISO 8601)
    $res = [];
    foreach (is_array($c) ? array_slice($c, 0, 2000, true) : [] as $rz => $d) {
        $rz = reseau_sur((string)$rz);
        if ($rz !== '' && is_string($d) && preg_match('/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}([+-]\d{2}:\d{2})?$/D', $d)) $res[$rz] = $d;
    }
    return $res;
}
function reseau_sur($v): string {
    if (!is_string($v) || !preg_match('#^(\d{1,3}(?:\.\d{1,3}){3})/(\d{1,2})$#D', $v, $m)) return '';
    $l = (int)$m[2];
    if (ipv4_sure($m[1]) === '' || $l < 8 || $l > 32) return '';
    $masque = $l === 0 ? 0 : (~0 << (32 - $l)) & 0xFFFFFFFF;
    return long2ip(ip2long($m[1]) & $masque) . '/' . $l;                 // adresse de réseau canonique
}
if ($action === 'lire_dns') {
    $c = @json_decode((string)@file_get_contents($etat . '/dns_reseaux.json'), true);
    $serveurs = []; $vus = []; $reseaux = [];
    foreach (is_array($c['serveurs'] ?? null) ? array_slice($c['serveurs'], 0, 20) : [] as $s) {
        $ip = is_array($s) ? ipv4_sure($s['ip'] ?? '') : '';
        if ($ip !== '' && !isset($vus[$ip])) { $vus[$ip] = true; $serveurs[] = ['ip' => $ip, 'nom' => texte_sur($s['nom'] ?? '', 40), 'secours' => secours_surs($s['secours'] ?? null, $ip)]; }
    }
    foreach (is_array($c['reseaux'] ?? null) ? $c['reseaux'] : [] as $rz => $ip) {
        $rz = reseau_sur((string)$rz); $ip = ipv4_sure($ip);
        if ($rz !== '' && isset($vus[$ip])) $reseaux[$rz] = $ip;
    }
    echo json_encode(['ok' => true, 'serveurs' => $serveurs, 'reseaux' => (object)$reseaux, 'clos' => (object)clos_surs($c['clos'] ?? null),
                      'modifie' => is_string($c['modifie'] ?? null) ? $c['modifie'] : ''],
                     JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}
if ($action === 'enregistrer_dns') {
    $c = json_decode((string)($_POST['config'] ?? ''), true);
    if (!is_array($c) || strlen((string)($_POST['config'] ?? '')) > 200000) { http_response_code(400); echo '{"ok":false,"motif":"format"}'; exit; }
    $serveurs = []; $vus = [];
    foreach (array_slice(is_array($c['serveurs'] ?? null) ? $c['serveurs'] : [], 0, 20) as $s) {
        $ip = is_array($s) ? ipv4_sure($s['ip'] ?? '') : '';
        if ($ip === '' || isset($vus[$ip])) continue;
        $vus[$ip] = true;
        $serveurs[] = ['ip' => $ip, 'nom' => texte_sur($s['nom'] ?? '', 40), 'secours' => secours_surs($s['secours'] ?? null, $ip)];
    }
    $reseaux = [];
    foreach (array_slice(is_array($c['reseaux'] ?? null) ? $c['reseaux'] : [], 0, 2000, true) as $r => $ip) {
        $r = reseau_sur((string)$r); $ip = ipv4_sure($ip);
        if ($r !== '' && $ip !== '' && isset($vus[$ip])) $reseaux[$r] = $ip;
    }
    $f = $etat . '/dns_reseaux.json';
    if (is_file($f)) @copy($f, $f . '.precedent');
    $json = json_encode(['serveurs' => $serveurs, 'reseaux' => (object)$reseaux, 'clos' => (object)clos_surs($c['clos'] ?? null), 'modifie' => date('c')],
                        JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    if (@file_put_contents($f . '.tmp', $json, LOCK_EX) === false || !@rename($f . '.tmp', $f)) { http_response_code(500); echo '{"ok":false,"motif":"droits"}'; exit; }
    @chmod($f, 0640);
    @touch($etat . '/mise_a_jour.demande');                 // collecte dans la minute : liste des réseaux et noms à jour
    echo json_encode(['ok' => true, 'serveurs' => count($serveurs), 'reseaux' => count($reseaux), 'modifie' => date('c')]);
    exit;
}
if ($action === 'rafraichir_mac') {
    // liste de numéros d'équipement LibreNMS (1 à 200) ; la collecte vérifie qu'ils existent avant toute commande
    $brut = (string)($_POST['switchs'] ?? '');
    if (!preg_match('/^\d{1,9}(,\d{1,9}){0,199}$/D', $brut)) { http_response_code(400); echo '{"ok":false,"motif":"format"}'; exit; }
    $ids = array_values(array_unique(array_map('intval', explode(',', $brut))));
    $ids = array_values(array_filter($ids, fn($i) => $i > 0));
    if (!$ids) { http_response_code(400); echo '{"ok":false,"motif":"format"}'; exit; }
    $dossier = $etat . '/rafraichir';
    if (!is_dir($dossier) && !@mkdir($dossier, 0750)) { http_response_code(500); echo '{"ok":false,"motif":"droits"}'; exit; }
    if (count(glob($dossier . '/*.demande') ?: []) >= 5) { http_response_code(429); echo '{"ok":false,"motif":"attente"}'; exit; }
    $id = 'M-' . date('Ymd-His') . '-' . bin2hex(random_bytes(2));
    if (@file_put_contents($dossier . '/' . $id . '.demande', json_encode(['switchs' => $ids, 'demande' => date('c')]), LOCK_EX) === false) {
        http_response_code(500); echo '{"ok":false,"motif":"droits"}'; exit;
    }
    echo json_encode(['ok' => true, 'id' => $id, 'switchs' => count($ids)]);
    exit;
}

if ($action === 'tester_dns' || $action === 'verifier_dns') {
    // tester_dns : un réseau ; verifier_dns : chaque serveur déclaré et ses réplicas répondent-ils (collecte, dans la minute)
    $r = $action === 'tester_dns' ? reseau_sur((string)($_POST['reseau'] ?? '')) : '';
    if ($action === 'tester_dns' && $r === '') { http_response_code(400); echo '{"ok":false,"motif":"reseau"}'; exit; }
    $dossier = $etat . '/dns_tests';
    if (!is_dir($dossier) && !@mkdir($dossier, 0750)) { http_response_code(500); echo '{"ok":false,"motif":"droits"}'; exit; }
    $attente = glob($dossier . '/*.demande') ?: [];
    if (count($attente) >= 5) { http_response_code(429); echo '{"ok":false,"motif":"attente"}'; exit; }
    $id = ($r === '' ? 'V-' : 'T-') . date('Ymd-His') . '-' . bin2hex(random_bytes(2));
    $contenu = $r === '' ? ['verifier' => true, 'demande' => date('c')] : ['reseau' => $r, 'demande' => date('c')];
    if (@file_put_contents($dossier . '/' . $id . '.demande', json_encode($contenu), LOCK_EX) === false) {
        http_response_code(500); echo '{"ok":false,"motif":"droits"}'; exit;
    }
    echo json_encode(['ok' => true, 'id' => $id, 'reseau' => $r]);
    exit;
}

if ($action === 'supprimer_sauvegarde') {
    $dossier = $public . '/sauvegardes';
    $f = (string)($_POST['fichier'] ?? '');
    if (!preg_match('/^supervision-reseau-sauvegarde-(\d{4}-\d{2}-\d{2})\.tar\.gz$/D', $f, $m)) {
        http_response_code(400); echo '{"ok":false,"motif":"nom"}'; exit;
    }
    $chemin = $dossier . '/' . $f;
    if (!is_file($chemin) || dirname(realpath($chemin)) !== realpath($dossier)) {
        http_response_code(404); echo '{"ok":false,"motif":"absente"}'; exit;
    }
    if (!@unlink($chemin)) { http_response_code(500); echo '{"ok":false,"motif":"droits"}'; exit; }
    // la sauvegarde automatique ne doit pas recréer aussitôt l'archive du jour supprimée
    @file_put_contents($etat . '/sauvegardes_supprimees', $m[1] . "\n", FILE_APPEND | LOCK_EX);
    $info = $dossier . '/info.json';
    $I = is_file($info) ? json_decode((string)file_get_contents($info), true) : null;
    if (is_array($I) && isset($I['archives']) && is_array($I['archives'])) {
        $I['archives'] = array_values(array_filter($I['archives'], fn($a) => is_array($a) && ($a['fichier'] ?? '') !== $f));
        $tmp = $info . '.tmp';
        if (@file_put_contents($tmp, json_encode($I, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES)) !== false) @rename($tmp, $info);
    }
    echo json_encode(['ok' => true, 'supprimee' => $f]);
    exit;
}

$demande  = $etat . '/mise_a_jour.demande';
$verrou   = $etat . '/collecte.verrou';

$deja = is_file($demande);
$ok = $deja || @touch($demande);

// mise à jour déjà en cours ? (le verrou est tenu par collecte_switchs.py pendant sa collecte)
$en_cours = false;
if (is_file($verrou) && ($h = @fopen($verrou, 'r'))) {
    $en_cours = !flock($h, LOCK_SH | LOCK_NB);
    if (!$en_cours) flock($h, LOCK_UN);
    fclose($h);
}

if (!$ok) http_response_code(500);
echo json_encode(['ok' => $ok, 'deja' => $deja, 'en_cours' => $en_cours]);
