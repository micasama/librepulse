<?php
// index.php - the folder of the interface files asked as a page. As a LibreNMS plugin these files are served from
// <LibreNMS>/plugins/librepulse/ and the page itself is <LibreNMS>/librepulse/: the folder address (an old link,
// « ../ » from the « Code source » and « Guide » pages of 3.0.2) is sent to the page instead of a « 403 Forbidden ».
// Nothing is read or written. micasama - GPL-3.0-or-later
$uri = (string)($_SERVER['REQUEST_URI'] ?? '/');
$at = strpos($uri, '/plugins/librepulse');
$base = $at === false ? '' : substr($uri, 0, $at);
if (preg_match('#^(/[A-Za-z0-9._~-]+)*$#', $base) !== 1) {
    $base = '';
}
header('Location: ' . $base . '/librepulse/', true, 302);
header('Cache-Control: no-store');
