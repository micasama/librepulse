<?php
// routeur.php - Supervision Réseau - banc de test : imite nginx pour « php -S » (tests/, jamais utilisé en production)
//  /supervision/action : session (cookie role=user|admin ; absent = pas de session -> 302)
//  /supervision/admin  : réservé au rôle admin (403 sinon), pose SUPERVISION_ROLE=admin comme nginx
//  /supervision/…      : fichiers du dossier public, avec les en-têtes de sécurité lus dans securite/nginx-supervision.conf
$racine = getenv('SW_RACINE');           // faux /opt/supervision-reseau
$public = getenv('SW_PUBLIC');           // faux <LibreNMS>/html/supervision
$uri = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH);
$role = $_COOKIE['role'] ?? '';
if (in_array($uri, ['/supervision/action', '/supervision/admin'], true)) {
    if ($role === '') { header('Location: /login', true, 302); return true; }
    if ($_SERVER['REQUEST_METHOD'] !== 'POST') { http_response_code(403); return true; }
    if ($uri === '/supervision/admin') {
        if ($role !== 'admin') { http_response_code(403); echo 'Forbidden'; return true; }
        $_SERVER['SUPERVISION_ROLE'] = 'admin';
    }
    $_SERVER['SUPERVISION_PUBLIC'] = $public;
    $_SERVER['SUPERVISION_ETAT'] = "$racine/etat";
    require "$racine/web/actions.php";
    return true;
}
if (strpos($uri, '/supervision/') !== 0) { http_response_code(404); echo 'absent'; return true; }
$base = realpath($public);
$f = realpath($base . substr($uri, strlen('/supervision')));
if ($f && is_dir($f)) $f = realpath("$f/index.html");
if (!$f || strpos($f, $base) !== 0 || !is_file($f)) { http_response_code(404); echo 'absent'; return true; }
$conf = @file_get_contents(getenv('SW_NGINX')) ?: '';
if (preg_match_all('/add_header\s+([A-Za-z-]+)\s+("([^"]*)"|(\S+))\s+always;/', $conf, $m, PREG_SET_ORDER))
    foreach ($m as $h) header($h[1] . ': ' . ($h[3] !== '' ? $h[3] : $h[4]));
$types = ['html' => 'text/html; charset=utf-8', 'json' => 'application/json', 'png' => 'image/png', 'svg' => 'image/svg+xml',
          'gz' => 'application/gzip', 'js' => 'text/javascript', 'css' => 'text/css'];
header('Content-Type: ' . ($types[pathinfo($f, PATHINFO_EXTENSION)] ?? 'application/octet-stream'));
readfile($f);
return true;
