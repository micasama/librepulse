<?php
/*
 * api.php - server side of the web interface, one file for every web server (nginx or Apache) and, later, for the
 * LibreNMS plugin. It never trusts the browser: every request goes through the LibreNMS session check first.
 *
 *   GET  <base>                 the interface (ui/index.html), for a user signed in to LibreNMS; otherwise the
 *                               LibreNMS sign-in page
 *   GET  <base>data/<document>  a document of the data contract (DATA_DIR), signed-in users
 *   GET  <base>backups/<file>   a backup archive, administrators
 *   POST <base>api              a JSON request {"action": ...}, header X-LibrePulse-Request: 1 (a cross-site form
 *                               cannot send it), same origin. See docs/web-interface.md for the actions.
 *
 * Signed-in check: LibreNMS itself is booted (its Laravel application, its session cookie, its middleware: disabled
 * user, two-factor...) and asked an internal route that needs a session. Administrators are the users with the
 * LibreNMS "admin" role. Nothing here depends on the web server, so nginx and Apache behave the same.
 *
 * Changes go to two places only: the input documents of the data folder (corrections.json, dns-settings.json,
 * settings.json), rewritten atomically under a lock, and the requests folder, one JSON file per request, done every minute by
 * `python3 -m librepulse tasks` (LibreNMS user) or `restarts` (root, service restarts only), which check them again.
 *
 * Settings: the KEY = VALUE file named by the LIBREPULSE_CONFIG server variable (fastcgi_param or SetEnv),
 * default /etc/librepulse/librepulse.conf: LIBRENMS_DIR, DATA_DIR, REQUESTS_DIR, BACKUP_DIR, UI_DIR, RESTART_SERVICES.
 *
 * micasama - GPL-3.0-or-later
 */
declare(strict_types=1);

const CONTRACT_VERSION = '1.0.0';
const DEVICE_TYPES = [
    'workstation', 'laptop', 'phone', 'printer', 'camera', 'access_point', 'server', 'storage', 'virtual_machine',
    'virtual_host', 'building_automation', 'payment_terminal', 'access_control', 'audio_video', 'firewall',
    'isp_router', 'switch', 'ups', 'mobile', 'iot', 'office_equipment', 'mini_pc', 'management_card',
    'wifi_controller', 'network_device', 'wifi_client', 'unknown',
];
const USER_ACTIONS = ['whoami', 'collect'];
const ADMIN_ACTIONS = ['set_device', 'remove_device', 'set_naming_pattern', 'remove_naming_pattern', 'set_dns', 'set_settings', 'remove_settings',
    'mac_refresh', 'dns_test', 'dns_check', 'backup', 'delete_backup', 'ssl_check', 'restart'];
const QUEUED = ['collect', 'mac_refresh', 'dns_test', 'dns_check', 'backup', 'delete_backup', 'ssl_check', 'restart'];
const RESTARTABLE = '/^(nginx|apache2|httpd|php[0-9.]*-fpm|mariadb|mysql|mysqld|rrdcached|redis-server|redis|snmpd|librenms)\.service$|^librenms-scheduler\.timer$/';
const MAX_BODY = 3145728;          // 3 MiB: the common settings may carry a logo and a background picture
// Common settings of every browser (« Paramètres > Enregistrement »): name => type. The page checks them again.
const SETTINGS = [
    'refresh_seconds' => 'int', 'tv_refresh_seconds' => 'int', 'free_days' => 'int', 'outage_threshold' => 'int',
    'logo_size' => 'int', 'background_dark' => 'int', 'background_blur' => 'int', 'logo_white' => 'bool',
    'title' => 'text', 'subtitle' => 'text', 'background_where' => 'text', 'logo' => 'image', 'background' => 'image',
    'home_tiles' => 'list', 'home_blocks' => 'list', 'entity_order' => 'list', 'switch_order' => 'list',
    'ignored_switches' => 'list', 'single_power_switches' => 'list', 'single_power_models' => 'list', 'widgets' => 'list',
    'map_positions' => 'object', 'slow_verdicts' => 'object', 'faceplate_styles' => 'object', 'entity_icons' => 'object',
];
const MAX_PENDING = 50;
const MAX_DEVICES = 20000;
const MAX_PATTERNS = 500;

function settings(): array
{
    $file = $_SERVER['LIBREPULSE_CONFIG'] ?? '/etc/librepulse/librepulse.conf';
    $s = ['LIBRENMS_DIR' => '/opt/librenms', 'DATA_DIR' => '/var/lib/librepulse/data',
        'REQUESTS_DIR' => '/var/lib/librepulse/requests', 'BACKUP_DIR' => '/var/lib/librepulse/backups',
        'UI_DIR' => dirname(__DIR__) . '/ui', 'RESTART_SERVICES' => 'yes'];
    $text = is_readable($file) ? (string)file_get_contents($file) : '';
    foreach (preg_split('/\R/', $text) as $line) {
        if (preg_match('/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/', $line, $m) && array_key_exists($m[1], $s) && $m[2] !== '') {
            $s[$m[1]] = $m[1] === 'RESTART_SERVICES' ? strtolower($m[2]) : rtrim($m[2], '/');
        }
    }
    return $s;
}

function reply(int $status, array $body = []): never
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    echo json_encode($body + ['ok' => $status === 200], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    exit;
}

function security_headers(): void
{
    header('X-Content-Type-Options: nosniff');
    header('X-Frame-Options: SAMEORIGIN');
    header('Referrer-Policy: same-origin');
}

/**
 * The LibreNMS user of this request: ['name' => ..., 'admin' => bool], or null when not signed in.
 * Cookies LibreNMS sets on the way (session renewed) are passed on, so an open page keeps its session.
 */
function librenms_user(string $librenms): ?array
{
    if (!is_file("$librenms/vendor/autoload.php") || !is_file("$librenms/bootstrap/app.php")) {
        reply(500, ['error' => 'librenms_not_found']);
    }
    $cwd = getcwd();
    chdir("$librenms/html");
    require "$librenms/vendor/autoload.php";
    $app = require "$librenms/bootstrap/app.php";
    $kernel = $app->make(Illuminate\Contracts\Http\Kernel::class);
    $server = $_SERVER;
    foreach (['PATH_INFO', 'PATH_TRANSLATED', 'CONTENT_LENGTH', 'CONTENT_TYPE', 'HTTP_CONTENT_LENGTH', 'HTTP_CONTENT_TYPE', 'HTTP_ORIGIN', 'QUERY_STRING'] as $k) {
        unset($server[$k]);
    }
    $server = array_replace($server, ['HTTP_ACCEPT' => 'application/json', 'HTTP_X_REQUESTED_WITH' => 'XMLHttpRequest',
        'SCRIPT_NAME' => '/index.php', 'SCRIPT_FILENAME' => "$librenms/html/index.php", 'PHP_SELF' => '/index.php']);
    // a route that needs a signed-in user and answers 401 otherwise (used since version 2 of this software)
    $request = Illuminate\Http\Request::create('/ajax/search/devices', 'GET', ['search' => 'zzzz'], $_COOKIE, [], $server);
    $response = $kernel->handle($request);
    $user = $response->getStatusCode() === 200 ? $request->user() : null;
    foreach ($response->headers->getCookies() as $cookie) {
        header('Set-Cookie: ' . $cookie, false);
    }
    $result = null;
    if ($user) {
        $admin = false;
        try {
            if (method_exists($user, 'hasRole')) {
                $admin = (bool)$user->hasRole('admin');
            }
            if (!$admin && method_exists($user, 'isAdmin')) {
                $admin = (bool)$user->isAdmin();
            }
        } catch (Throwable $e) {
            $admin = false;
        }
        $result = ['name' => (string)($user->username ?? ''), 'admin' => $admin];
    }
    $kernel->terminate($request, $response);
    chdir($cwd ?: '/');
    return $result;
}

function route(): array
{
    $path = (string)parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH);
    $base = $_SERVER['LIBREPULSE_BASE'] ?? '/librepulse/';
    if (!str_starts_with($path, $base)) {
        return ['', ''];
    }
    $rest = substr($path, strlen($base));
    if ($rest === '' || $rest === 'index.html') {
        return ['index', ''];
    }
    if ($rest === 'api') {
        return ['api', ''];
    }
    if (str_starts_with($rest, 'data/')) {
        return ['data', substr($rest, 5)];
    }
    if (str_starts_with($rest, 'backups/')) {
        return ['backup', substr($rest, 8)];
    }
    return ['', ''];
}

function send_file(string $path, string $type, string $download = ''): never
{
    $fd = @fopen($path, 'rb');
    if ($fd === false || !is_file($path) || is_link($path)) {
        reply(404, ['error' => 'missing']);
    }
    header("Content-Type: $type");
    header('Cache-Control: no-cache');
    header('Content-Length: ' . filesize($path));
    if ($download !== '') {
        header('Content-Disposition: attachment; filename="' . $download . '"');
    }
    fpassthru($fd);
    exit;
}

// ------------------------------------------------------------------------------------------------ validation
function mac(mixed $v): string
{
    return is_string($v) && preg_match('/^[0-9a-f]{2}(:[0-9a-f]{2}){5}$/', strtolower($v)) ? strtolower($v) : '';
}

function ipv4(mixed $v): string
{
    return is_string($v) && filter_var($v, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4) !== false ? $v : '';
}

function network(mixed $v): string
{
    if (!is_string($v) || !preg_match('#^(\d{1,3}(?:\.\d{1,3}){3})/(\d{1,2})$#', $v, $m) || !ipv4($m[1]) || (int)$m[2] > 32) {
        return '';
    }
    $bits = (int)$m[2];
    $mask = $bits === 0 ? 0 : (~0 << (32 - $bits)) & 0xFFFFFFFF;
    return long2ip(ip2long($m[1]) & $mask) . '/' . $bits;
}

function text(mixed $v, int $max): ?string
{
    if (!is_string($v)) {
        return null;
    }
    $v = trim(preg_replace('/[\x00-\x1f\x7f]/u', ' ', $v) ?? '');
    return mb_strlen($v) <= $max ? $v : null;
}

// ------------------------------------------------------------------------------------------------ input documents
/**
 * Reads, changes and rewrites an input document of the data folder under an exclusive lock.
 * $keys: ['key' => 'object' | 'list'] the document body.
 */
function update_document(string $data, string $file, string $name, array $keys, callable $change): void
{
    $path = "$data/$file";
    $lock = fopen("$data/.$file.lock", 'c');
    if ($lock === false || !flock($lock, LOCK_EX)) {
        reply(500, ['error' => 'lock']);
    }
    $doc = is_file($path) ? json_decode((string)file_get_contents($path), true) : null;
    $doc = is_array($doc) ? $doc : [];
    foreach (array_keys($keys) as $k) {
        if (!isset($doc[$k]) || !is_array($doc[$k])) {
            $doc[$k] = [];
        }
    }
    $doc = $change($doc);
    $out = ['contract_version' => CONTRACT_VERSION, 'document' => $name, 'generated_at' => time()];
    foreach ($keys as $k => $type) {
        $out[$k] = $type === 'object' ? (object)$doc[$k] : array_values($doc[$k]);
    }
    $tmp = "$data/.$file." . bin2hex(random_bytes(4));
    $json = json_encode($out, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    if ($json === false || file_put_contents($tmp, $json) === false || !chmod($tmp, 0644) || !rename($tmp, $path)) {
        @unlink($tmp);
        reply(500, ['error' => 'write']);
    }
    flock($lock, LOCK_UN);
    fclose($lock);
}

function corrections(string $data, array $body): void
{
    $action = $body['action'];
    if ($action === 'set_device' || $action === 'remove_device') {
        $m = mac($body['mac'] ?? null);
        $name = $action === 'set_device' ? text($body['name'] ?? '', 64) : '';
        $type = $action === 'set_device' ? ($body['type'] ?? '') : '';
        if ($m === '' || $name === null || !is_string($type) || ($type !== '' && !in_array($type, DEVICE_TYPES, true))) {
            reply(400, ['error' => 'invalid']);
        }
        update_document($data, 'corrections.json', 'corrections', ['devices' => 'object', 'naming_patterns' => 'object'],
            function (array $doc) use ($m, $name, $type) {
                unset($doc['devices'][$m]);
                if ($name !== '' || $type !== '') {
                    if (count($doc['devices']) >= MAX_DEVICES) {
                        reply(400, ['error' => 'too_many']);
                    }
                    $doc['devices'][$m] = $type === '' ? ['name' => $name] : ['name' => $name, 'type' => $type];
                }
                ksort($doc['devices']);
                return $doc;
            });
        return;
    }
    $pattern = is_string($body['pattern'] ?? null) ? strtolower($body['pattern']) : '';
    $type = $action === 'set_naming_pattern' ? ($body['type'] ?? '') : '';
    if (!preg_match('/^[a-z0-9#._-]{2,40}$/', $pattern) || ($action === 'set_naming_pattern'
            && (!str_contains($pattern, '#') || !in_array($type, DEVICE_TYPES, true)))) {
        reply(400, ['error' => 'invalid']);
    }
    update_document($data, 'corrections.json', 'corrections', ['devices' => 'object', 'naming_patterns' => 'object'],
        function (array $doc) use ($pattern, $type) {
            unset($doc['naming_patterns'][$pattern]);
            if ($type !== '') {
                if (count($doc['naming_patterns']) >= MAX_PATTERNS) {
                    reply(400, ['error' => 'too_many']);
                }
                $doc['naming_patterns'][$pattern] = $type;
            }
            ksort($doc['naming_patterns']);
            return $doc;
        });
}

function shared_settings(string $data, array $body): array
{
    $path = "$data/settings.json";
    if ($body['action'] === 'remove_settings') {
        if (is_file($path) && !rename($path, "$path.previous")) {
            reply(500, ['error' => 'write']);
        }
        return [];
    }
    $values = $body['values'] ?? null;
    if (!is_array($values) || ($values !== [] && array_is_list($values))) {
        reply(400, ['error' => 'invalid']);
    }
    $clean = [];
    $ignored = [];
    foreach ($values as $name => $v) {
        $type = SETTINGS[$name] ?? '';
        $ok = match ($type) {
            'int' => is_int($v) && $v >= 0 && $v <= 3600,
            'bool' => is_bool($v),
            'text' => is_string($v) && mb_strlen($v) <= 120 && !preg_match('/[\x00-\x1f\x7f]/', $v),
            'image' => $v === '' || (is_string($v) && preg_match('#^data:image/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$#', $v) === 1),
            'list' => $v === null || (is_array($v) && array_is_list($v) && count($v) <= 5000),
            'object' => is_array($v) && count($v) <= 5000,
            default => null,
        };
        if ($ok === null) {
            $ignored[] = substr((string)$name, 0, 40);
        } elseif (!$ok) {
            reply(400, ['error' => 'invalid']);
        } else {
            $clean[$name] = $type === 'object' ? (object)$v : $v;
        }
    }
    if (is_file($path)) {
        @copy($path, "$path.previous");
    }
    update_document($data, 'settings.json', 'settings', ['values' => 'object'], fn (array $doc) => ['values' => $clean]);
    return $ignored;
}

function dns_settings(string $data, array $body): void
{
    $servers = $body['servers'] ?? null;
    $networks = $body['networks'] ?? null;
    if (!is_array($servers) || !array_is_list($servers) || count($servers) > 20 || !is_array($networks) || count($networks) > 2000) {
        reply(400, ['error' => 'invalid']);
    }
    $clean = [];
    foreach ($servers as $s) {
        $ip = is_array($s) ? ipv4($s['ip'] ?? null) : '';
        $name = is_array($s) ? text($s['name'] ?? '', 40) : null;
        $replicas = is_array($s) && is_array($s['replicas'] ?? []) ? ($s['replicas'] ?? []) : null;
        if ($ip === '' || $name === null || $replicas === null || count($replicas) > 3 || isset($clean[$ip])) {
            reply(400, ['error' => 'invalid']);
        }
        $r = [];
        foreach ($replicas as $a) {
            if (ipv4($a) === '' || $a === $ip || in_array($a, $r, true)) {
                reply(400, ['error' => 'invalid']);
            }
            $r[] = $a;
        }
        $clean[$ip] = ['ip' => $ip, 'name' => $name, 'replicas' => $r];
    }
    $nets = [];
    foreach ($networks as $cidr => $server) {
        $n = network((string)$cidr);
        if ($n === '' || !is_string($server) || !isset($clean[$server])) {
            reply(400, ['error' => 'invalid']);
        }
        $nets[$n] = $server;
    }
    ksort($nets);
    update_document($data, 'dns-settings.json', 'dns_settings', ['servers' => 'list', 'networks' => 'object'],
        fn (array $doc) => ['servers' => array_values($clean), 'networks' => $nets]);
}

function queue(array $s, string $action, array $args, string $user): string
{
    $folder = $s['REQUESTS_DIR'];
    $pending = glob("$folder/*.json") ?: [];
    if (count($pending) >= MAX_PENDING) {
        reply(429, ['error' => 'busy']);
    }
    foreach ($pending as $f) {                       // the same request waiting already: nothing more to do
        $r = json_decode((string)@file_get_contents($f), true);
        if (is_array($r) && ($r['action'] ?? '') === $action && ($r['args'] ?? []) == $args) {
            return (string)$r['id'];
        }
    }
    $id = gmdate('Ymd-His') . '-' . bin2hex(random_bytes(4));
    $json = json_encode(['id' => $id, 'action' => $action, 'args' => $args === [] ? new stdClass() : $args,
        'user' => $user, 'requested_at' => time()], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    $tmp = "$folder/.$id.tmp";
    if (file_put_contents($tmp, $json) === false || !rename($tmp, "$folder/$id.json")) {
        @unlink($tmp);
        reply(500, ['error' => 'write']);
    }
    return $id;
}

function queued_args(array $s, array $body): array
{
    switch ($body['action']) {
        case 'mac_refresh':
            $ids = $body['device_ids'] ?? null;
            if (!is_array($ids) || !array_is_list($ids) || $ids === [] || count($ids) > 200) {
                reply(400, ['error' => 'invalid']);
            }
            foreach ($ids as $i) {
                if (!is_int($i) || $i <= 0) {
                    reply(400, ['error' => 'invalid']);
                }
            }
            return ['device_ids' => array_values(array_unique($ids))];
        case 'dns_test':
            $n = network($body['network'] ?? null);
            return $n === '' ? reply(400, ['error' => 'invalid']) : ['network' => $n];
        case 'delete_backup':
            $f = $body['file'] ?? null;
            return is_string($f) && preg_match('/^librepulse-backup-\d{4}-\d\d-\d\d\.tar\.gz$/', $f)
                ? ['file' => $f] : reply(400, ['error' => 'invalid']);
        case 'restart':
            if (!in_array($s['RESTART_SERVICES'], ['yes', 'true', '1', 'on'], true)) {
                reply(403, ['error' => 'restarts_off']);
            }
            $u = $body['unit'] ?? null;
            return is_string($u) && preg_match(RESTARTABLE, $u) ? ['unit' => $u] : reply(400, ['error' => 'invalid']);
        default:
            return [];
    }
}

// ------------------------------------------------------------------------------------------------ main
security_headers();
$s = settings();
[$kind, $rest] = route();
if ($kind === '') {
    reply(404, ['error' => 'not_found']);
}
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
if (($kind === 'api') !== ($method === 'POST')) {
    header('Allow: ' . ($kind === 'api' ? 'POST' : 'GET'));
    reply(405, ['error' => 'method']);
}
$user = librenms_user($s['LIBRENMS_DIR']);

if ($kind === 'index') {
    if ($user === null) {
        header('Location: /login', true, 302);
        exit;
    }
    header("Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'self'");
    send_file($s['UI_DIR'] . '/index.html', 'text/html; charset=utf-8');
}
if ($user === null) {
    reply(401, ['error' => 'session']);
}
if ($kind === 'data') {
    if (!preg_match('#^(?:[a-z][a-z-]{1,30}|devices/\d{1,9})\.json$#', $rest)) {
        reply(404, ['error' => 'missing']);
    }
    send_file($s['DATA_DIR'] . '/' . $rest, 'application/json; charset=utf-8');
}
if ($kind === 'backup') {
    if (!$user['admin']) {
        reply(403, ['error' => 'admin']);
    }
    if (!preg_match('/^librepulse-backup-\d{4}-\d\d-\d\d\.tar\.gz$/', $rest)) {
        reply(404, ['error' => 'missing']);
    }
    send_file($s['BACKUP_DIR'] . '/' . $rest, 'application/gzip', $rest);
}

// POST api
$origin = $_SERVER['HTTP_ORIGIN'] ?? '';
$host = $_SERVER['HTTP_HOST'] ?? '';
if (($_SERVER['HTTP_X_LIBREPULSE_REQUEST'] ?? '') !== '1'
    || ($origin !== '' && $host !== '' && parse_url($origin, PHP_URL_HOST) . (parse_url($origin, PHP_URL_PORT) ? ':' . parse_url($origin, PHP_URL_PORT) : '') !== $host)) {
    reply(403, ['error' => 'origin']);
}
if (!str_starts_with(strtolower($_SERVER['CONTENT_TYPE'] ?? ''), 'application/json')) {
    reply(400, ['error' => 'content_type']);
}
$raw = file_get_contents('php://input', false, null, 0, MAX_BODY + 1);
if (is_string($raw) && strlen($raw) > MAX_BODY) {
    reply(413, ['error' => 'too_large']);
}
$body = is_string($raw) ? json_decode($raw, true) : null;
if (!is_array($body) || !is_string($body['action'] ?? null)) {
    reply(400, ['error' => 'invalid']);
}
$action = $body['action'];
if (!in_array($action, USER_ACTIONS, true) && !in_array($action, ADMIN_ACTIONS, true)) {
    reply(400, ['error' => 'action']);
}
if (in_array($action, ADMIN_ACTIONS, true) && !$user['admin']) {
    reply(403, ['error' => 'admin']);
}
if ($action === 'whoami') {
    reply(200, ['user' => $user['name'], 'admin' => $user['admin'],
        'restart_enabled' => in_array($s['RESTART_SERVICES'], ['yes', 'true', '1', 'on'], true)]);
}
if (in_array($action, ['set_device', 'remove_device', 'set_naming_pattern', 'remove_naming_pattern'], true)) {
    corrections($s['DATA_DIR'], $body);
    reply(200);
}
if ($action === 'set_settings' || $action === 'remove_settings') {
    reply(200, ['ignored' => shared_settings($s['DATA_DIR'], $body)]);
}
if ($action === 'set_dns') {
    dns_settings($s['DATA_DIR'], $body);
    reply(200);
}
reply(200, ['request' => queue($s, $action, queued_args($s, $body), $user['name'])]);
