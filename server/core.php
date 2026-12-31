<?php
/*
 * core.php - what the server side of the web interface does, shared by its two ways of being served:
 *   - server/api.php, beside LibreNMS (nginx or Apache, install.sh --web nginx|apache), which boots LibreNMS to
 *     check the session;
 *   - the LibreNMS plugin (librenms-plugin/, install.sh --web plugin), where LibreNMS itself has checked it.
 *
 *   GET  <base>                 the interface (ui/index.html), for a user signed in to LibreNMS; otherwise the
 *                               LibreNMS sign-in page
 *   GET  <base>data/<document>  a document of the data contract (DATA_DIR), signed-in users (maintenance.json and programs/: administrators)
 *   GET  <base>backups/<file>   a backup archive, administrators
 *   POST <base>api              a JSON request {"action": ...}, header X-LibrePulse-Request: 1 (a cross-site form
 *                               cannot send it), same origin. See docs/web-interface.md for the actions.
 *
 * Administrators are the users with the LibreNMS "admin" role. Every answer is a Reply (an exception carrying the
 * status, the headers and the body or the file): each way of serving sends it in its own manner. Everything lives
 * in the LibrePulse namespace, so that nothing clashes with the global helpers of LibreNMS and Laravel.
 *
 * Changes go to three places only: the dashboards of the user himself (accounts.php), the input documents of the data folder (corrections.json, dns-settings.json,
 * settings.json, news-settings.json, program-settings.json, threshold-settings.json), rewritten atomically under a lock, and the requests folder, one JSON file per request, done every
 * minute by `python3 -m librepulse tasks` (LibreNMS user) or `restarts` (root: service restarts, the end of a
 * system log and the update of LibrePulse, nothing else), which check them again.
 *
 * Settings: the KEY = VALUE file /etc/librepulse/librepulse.conf, or the one named by the LIBREPULSE_CONFIG server
 * variable (fastcgi_param or SetEnv): LIBRENMS_DIR, DATA_DIR, USERS_DIR, REQUESTS_DIR, BACKUP_DIR, ROOT_DIR, LOG_DIR, UI_DIR,
 * RESTART_SERVICES, SYSTEM_LOGS, SELF_UPDATE.
 *
 * micasama - GPL-3.0-or-later
 */
declare(strict_types=1);

namespace LibrePulse;

require_once __DIR__ . '/logs.php';
require_once __DIR__ . '/accounts.php';

const CONTRACT_VERSION = '1.11.0';
const DEVICE_TYPES = [
    'workstation', 'laptop', 'phone', 'printer', 'camera', 'access_point', 'server', 'storage', 'virtual_machine',
    'virtual_host', 'building_automation', 'payment_terminal', 'access_control', 'audio_video', 'firewall',
    'isp_router', 'switch', 'ups', 'mobile', 'iot', 'office_equipment', 'mini_pc', 'management_card',
    'wifi_controller', 'network_device', 'wifi_client', 'unknown',
];
const USER_ACTIONS = ['whoami', 'collect', 'set_account'];
const ADMIN_ACTIONS = ['set_device', 'remove_device', 'set_followed', 'set_naming_pattern', 'remove_naming_pattern', 'set_dns', 'set_news', 'set_settings', 'remove_settings',
    'mac_refresh', 'dns_test', 'dns_check', 'backup', 'delete_backup', 'ssl_check', 'maintenance', 'restart', 'log', 'update',
    'catalogue_update', 'catalogue_import', 'set_programs', 'programs_read', 'set_thresholds'];
const QUEUED = ['collect', 'mac_refresh', 'dns_test', 'dns_check', 'backup', 'delete_backup', 'ssl_check', 'maintenance', 'restart',
    'catalogue_update', 'catalogue_import', 'programs_read'];
// LibreNMS commands an administrator may run (librepulse/server/maintenance.py): name => takes a switch
const MAINTENANCE = ['ping' => true, 'poll' => true, 'discover' => true, 'fetch_ouis' => false, 'validate' => false];
const RESTARTABLE = '/^(nginx|apache2|httpd|php[0-9.]*-fpm|mariadb|mysql|mysqld|rrdcached|redis-server|redis|snmpd|librenms)\.service$|^librenms-scheduler\.timer$/';
const MAX_CATALOGUE = 1500000;     // of a catalogue file, as librepulse/sources/catalogue.py
const MAX_BODY = 3145728;          // 3 MiB: the common settings may carry a logo and a background picture
// Common settings of every browser (« Paramètres > Enregistrement »): name => type. The page checks them again.
const SETTINGS = [
    'refresh_seconds' => 'int', 'tv_refresh_seconds' => 'int', 'free_days' => 'int', 'outage_threshold' => 'int',
    'logo_size' => 'int', 'background_dark' => 'int', 'background_blur' => 'int', 'logo_white' => 'bool',
    'title' => 'text', 'subtitle' => 'text', 'background_where' => 'text', 'logo' => 'image', 'background' => 'image',
    'home_tiles' => 'list', 'hidden_tiles' => 'list', 'home_blocks' => 'list', 'entity_order' => 'list', 'switch_order' => 'list',
    'ignored_switches' => 'list', 'watched_ports' => 'list', 'single_power_switches' => 'list', 'single_power_models' => 'list', 'widgets' => 'list',
    'map_places' => 'object', 'slow_verdicts' => 'object', 'desk_verdicts' => 'object', 'ignored_ports' => 'object', 'ignored_alerts' => 'object', 'watched_names' => 'object', 'faceplate_styles' => 'object', 'entity_icons' => 'object',
    'brand_logos' => 'images', 'firewall_models' => 'object', 'device_catalogue' => 'bool', 'copy_prices' => 'object', 'tv_layout' => 'text', 'librenms_url' => 'text', 'librenms_logo' => 'text', 'librenms_logo_image' => 'image',
    'news_home_on' => 'bool', 'news_home' => 'text', 'news_home_speed' => 'text', 'news_tv_on' => 'bool', 'news_tv' => 'text',
    'news_tv_seconds' => 'int', 'news_filter' => 'text', 'news_done' => 'list',
    'tv_effects' => 'text', 'tv_effects_auto' => 'bool', 'tv_hive_seconds' => 'int', 'tv_hive_page' => 'int', 'tv_hive_open' => 'text',
    'tv_radio' => 'bool', 'tv_radio_station' => 'text', 'tv_radio_stations' => 'list', 'tv_radio_volume' => 'int',
    'tv_radio_days' => 'text', 'tv_radio_from' => 'int', 'tv_radio_to' => 'int', 'tv_radio_fault' => 'text',
];
// Sources of « Paramètres > Alertes et actualités » (librepulse/server/news.py)
const NEWS_SOURCES = ['certfr', 'cisa', 'cve', 'lmi'];
const MAX_PENDING = 50;
const MAX_DEVICES = 20000;
// corrections.json: devices by MAC address, devices of LibreNMS by id, naming patterns validated
const CORRECTIONS = ['devices' => 'object', 'followed' => 'object', 'naming_patterns' => 'object'];
// program-settings.json: programs watched on the servers (librepulse/sources/inputs.py)
const PROGRAM_KINDS = ['service', 'process', 'software'];
const PROGRAM_MINUTES = [5, 10, 15, 30, 60, null];   // null: the common delay of « Seuils d'alerte »
// threshold-settings.json: alert thresholds (librepulse/analysis/thresholds.py): lowest and highest value; how the second value
// of those that have two (warning, critical) compares with the first one
const THRESHOLDS = [
    'broadcast_storm' => [200, 5000], 'port_flapping' => [20, 1000], 'stp_changes' => [5, 100], 'slow_port_days' => [7, 60],
    'unusual_broadcast' => [5, 100], 'ups_load' => [50, 100], 'ups_battery' => [5, 95, 'below'], 'volume' => [60, 100, 'above'],
    'switch_temperature' => [40, 90, 'above'], 'toner' => [1, 40], 'waste_toner' => [1, 40], 'program_stopped' => [5, 60],
];
const MAX_MACHINES = 1000;
const MAX_PROGRAMS = 50;
const MAX_PATTERNS = 500;
const MAX_LOGOS = 60;

const DEFAULT_CONFIG = '/etc/librepulse/librepulse.conf';
const CSP = "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self' https://de1.api.radio-browser.info; media-src 'self' https:; "
    . "object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'self'";

/** An answer: thrown by reply() and send_file(), sent by whoever serves the interface. */
final class Reply extends \Exception
{
    /** @param array<string, string> $headers */
    public function __construct(public readonly int $status, public readonly array $headers = [],
        public readonly string $body = '', public readonly string $path = '')
    {
        parent::__construct("reply $status");
    }

    /** Sends it with the functions of PHP (server/api.php). */
    public function send(): void
    {
        $fd = $this->path !== '' ? @fopen($this->path, 'rb') : null;
        if ($fd === false) {
            reply_now(404, ['error' => 'missing']);
            return;
        }
        http_response_code($this->status);
        foreach ($this->headers as $name => $value) {
            header("$name: $value");
        }
        if ($fd !== null) {
            fpassthru($fd);
            fclose($fd);
        } else {
            echo $this->body;
        }
    }
}

function reply_now(int $status, array $body): void
{
    try {
        reply($status, $body);
    } catch (Reply $r) {
        $r->send();
    }
}

function settings(string $file = DEFAULT_CONFIG): array
{
    $s = ['LIBRENMS_DIR' => '/opt/librenms', 'DATA_DIR' => '/var/lib/librepulse/data', 'USERS_DIR' => '/var/lib/librepulse/users',
        'REQUESTS_DIR' => '/var/lib/librepulse/requests', 'BACKUP_DIR' => '/var/lib/librepulse/backups',
        'UI_DIR' => dirname(__DIR__) . '/ui', 'RESTART_SERVICES' => 'yes', 'SYSTEM_LOGS' => 'yes', 'SELF_UPDATE' => 'yes',
        'ROOT_DIR' => '/var/lib/librepulse/root', 'LOG_DIR' => '/var/log/librepulse'];
    $text = is_readable($file) ? (string)file_get_contents($file) : '';
    foreach (preg_split('/\R/', $text) as $line) {
        if (preg_match('/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/', $line, $m) && array_key_exists($m[1], $s) && $m[2] !== '') {
            $s[$m[1]] = in_array($m[1], ['RESTART_SERVICES', 'SYSTEM_LOGS', 'SELF_UPDATE'], true) ? strtolower($m[2]) : rtrim($m[2], '/');
        }
    }
    return $s;
}

function reply(int $status, array $body = []): never
{
    $json = json_encode($body + ['ok' => $status === 200], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    throw new Reply($status, ['Content-Type' => 'application/json; charset=utf-8', 'Cache-Control' => 'no-store'],
        (string)$json);
}

/** @return array<string, string> */
function security_headers(): array
{
    return ['X-Content-Type-Options' => 'nosniff', 'X-Frame-Options' => 'SAMEORIGIN', 'Referrer-Policy' => 'same-origin'];
}

/** [kind, rest] of a path: index, api, data, backup, or '' (not ours). */
function route(string $path, string $base): array
{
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

function send_file(string $path, string $type, string $download = '', array $headers = []): never
{
    if (!is_file($path) || is_link($path) || !is_readable($path)) {
        reply(404, ['error' => 'missing']);
    }
    $headers += ['Content-Type' => $type, 'Cache-Control' => 'no-cache', 'Content-Length' => (string)filesize($path)];
    if ($download !== '') {
        $headers['Content-Disposition'] = 'attachment; filename="' . $download . '"';
    }
    throw new Reply(200, $headers, '', $path);
}

/** The method allowed for a kind of request (405 otherwise). */
function check_method(string $kind, string $method): void
{
    if (($kind === 'api') !== ($method === 'POST')) {
        throw new Reply(405, ['Allow' => $kind === 'api' ? 'POST' : 'GET', 'Content-Type' => 'application/json; charset=utf-8',
            'Cache-Control' => 'no-store'], '{"error":"method","ok":false}');
    }
}

/** Page shown to a signed-in user who may not see the whole network, in French or English like the interface. */
function no_access(string $languages): never
{
    [$lang, $title, $text, $back] = str_starts_with(strtolower($languages), 'fr')
        ? ['fr', 'Accès non autorisé', 'LibrePulse montre tout le réseau. Il est réservé aux administrateurs de LibreNMS et aux comptes en '
            . 'lecture globale (« global-read »). Un administrateur de LibreNMS peut vous donner ce rôle.', 'Retour à LibreNMS']
        : ['en', 'Access not allowed', 'LibrePulse shows the whole network. It is for LibreNMS administrators and global read accounts '
            . '(“global-read”). A LibreNMS administrator can give you this role.', 'Back to LibreNMS'];
    throw new Reply(403, ['Content-Type' => 'text/html; charset=utf-8', 'Cache-Control' => 'no-store', 'Vary' => 'Accept-Language',
        'Content-Security-Policy' => CSP],
        "<!DOCTYPE html>\n<html lang=\"$lang\"><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width\"><title>LibrePulse</title>"
        . "<h1>$title</h1><p>$text</p><p><a href=\"../\">$back</a></p></html>\n");
}

/**
 * Answers one request of a signed-in user (user_of()): never returns, always throws a Reply. The documents tell the
 * whole network: only for those who see every device in LibreNMS (3.0.4).
 * $index: the page, already prepared by the caller. $server: the request headers ($_SERVER style).
 * $body: reads at most n bytes of the request body.
 */
function handle(array $s, string $kind, string $rest, array $user, array $server, callable $body, callable $index): never
{
    if (!$user['reader']) {
        $kind === 'index' ? no_access($server['HTTP_ACCEPT_LANGUAGE'] ?? '') : reply(403, ['error' => 'rights']);
    }
    if ($kind === 'index') {
        $index();
    }
    if ($kind === 'data') {
        if (!preg_match('#^(?:[a-z][a-z-]{1,30}|(?:devices|programs)/\d{1,9})\.json$#', $rest)) {
            reply(404, ['error' => 'missing']);
        }
        // output of commands run on the server; what is installed on each server
        if (($rest === 'maintenance.json' || str_starts_with($rest, 'programs/')) && !$user['admin']) {
            reply(403, ['error' => 'admin']);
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
    api($s, $user, $server, $body);
}

function api(array $s, array $user, array $server, callable $read): never
{
    $origin = $server['HTTP_ORIGIN'] ?? '';
    $host = $server['HTTP_HOST'] ?? '';
    if (($server['HTTP_X_LIBREPULSE_REQUEST'] ?? '') !== '1'
        || ($origin !== '' && $host !== '' && parse_url($origin, PHP_URL_HOST) . (parse_url($origin, PHP_URL_PORT) ? ':' . parse_url($origin, PHP_URL_PORT) : '') !== $host)) {
        reply(403, ['error' => 'origin']);
    }
    if (!str_starts_with(strtolower($server['CONTENT_TYPE'] ?? ''), 'application/json')) {
        reply(400, ['error' => 'content_type']);
    }
    $raw = $read(MAX_BODY + 1);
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
            'restart_enabled' => in_array($s['RESTART_SERVICES'], ['yes', 'true', '1', 'on'], true),
            'librenms_logo' => librenms_logo()] + account_state($s, $user));
    }
    if ($action === 'set_account') {
        change_account($s, $user, $body);
        reply(200);
    }
    if ($action === 'set_followed') {
        followed($s['DATA_DIR'], $body);
        reply(200);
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
    if ($action === 'set_news') {
        news_settings($s['DATA_DIR'], $body);
        reply(200);
    }
    if ($action === 'set_programs') {
        program_settings($s['DATA_DIR'], $body);
        reply(200);
    }
    if ($action === 'set_thresholds') {
        threshold_settings($s['DATA_DIR'], $body);
        reply(200);
    }
    if ($action === 'log') {
        reply(200, server_log($s, $body, $user['name']));
    }
    if ($action === 'update') {
        reply(200, update($s, $body, $user['name']));
    }
    reply(200, ['request' => queue($s, $action, queued_args($s, $body), $user['name'])]);
}

/**
 * Custom logo of LibreNMS (its « title_image » setting: a picture of LibreNMS or an address), '' when none, for
 * « Back to LibreNMS ». LibreNMS is booted at this point (session check, or the plugin); elsewhere: ''.
 */
function librenms_logo(): string
{
    try {
        $v = null;
        if (class_exists('App\\Facades\\LibrenmsConfig')) {
            $v = \App\Facades\LibrenmsConfig::get('title_image');
        } elseif (class_exists('LibreNMS\\Config')) {   // LibreNMS before the LibrenmsConfig facade
            $v = \LibreNMS\Config::get('title_image');
        }
        return is_string($v) && strlen($v) <= 500 ? trim($v) : '';
    } catch (\Throwable $e) {
        return '';
    }
}

/**
 * ['id' => LibreNMS user id (0: unknown), 'name' => ..., 'admin' => bool, 'reader' => bool] of a LibreNMS user (App\Models\User). reader: sees every device in
 * LibreNMS, by its own ability "global-read" (administrators and global read accounts). In doubt: no.
 */
function user_of(object $user): array
{
    $admin = false;
    try {
        if (method_exists($user, 'hasRole')) {
            $admin = (bool)$user->hasRole('admin');
        }
        if (!$admin && method_exists($user, 'isAdmin')) {
            $admin = (bool)$user->isAdmin();
        }
        $reader = $admin || (method_exists($user, 'can') && $user->can('global-read'));
    } catch (\Throwable $e) {
        $admin = $reader = false;
    }
    return ['id' => (int)($user->user_id ?? 0), 'name' => (string)($user->username ?? ''), 'admin' => $admin, 'reader' => $reader];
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
 * $keys: ['key' => 'object' | 'list' | 'text'] the document body.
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
    foreach ($keys as $k => $type) {
        if ($type !== 'text' && (!isset($doc[$k]) || !is_array($doc[$k]))) {
            $doc[$k] = [];
        }
    }
    $doc = $change($doc);
    $out = ['contract_version' => CONTRACT_VERSION, 'document' => $name, 'generated_at' => time()];
    foreach ($keys as $k => $type) {
        $out[$k] = match ($type) {
            'object' => (object)$doc[$k],
            'list' => array_values($doc[$k]),
            default => (string)$doc[$k],
        };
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
        // brand and location: kept as they are when the page does not send them (form of a port, older page)
        $brand = $action === 'set_device' ? text($body['brand'] ?? '', 40) : '';
        $location = $action === 'set_device' ? text($body['location'] ?? '', 120) : '';
        if ($m === '' || $name === null || $brand === null || $location === null || !is_string($type) || ($type !== '' && !in_array($type, DEVICE_TYPES, true))) {
            reply(400, ['error' => 'invalid']);
        }
        update_document($data, 'corrections.json', 'corrections', CORRECTIONS,
            function (array $doc) use ($m, $name, $type, $brand, $location, $body, $action) {
                $old = $action === 'set_device' && is_array($doc['devices'][$m] ?? null) ? $doc['devices'][$m] : [];
                $more = array_filter(['type' => $type, 'brand' => isset($body['brand']) ? $brand : (string)($old['brand'] ?? ''),
                    'location' => isset($body['location']) ? $location : (string)($old['location'] ?? '')], fn (string $v) => $v !== '');
                unset($doc['devices'][$m]);
                if ($name !== '' || $more !== []) {
                    if (count($doc['devices']) >= MAX_DEVICES) {
                        reply(400, ['error' => 'too_many']);
                    }
                    $doc['devices'][$m] = ['name' => $name] + $more;
                }
                ksort($doc['devices']);
                return $doc;
            });
        return;
    }
    $pattern = is_string($body['pattern'] ?? null) ? strtolower($body['pattern']) : '';
    $type = $action === 'set_naming_pattern' ? ($body['type'] ?? '') : '';
    // the shapes the page offers, whatever the names of the devices hold: « mitel #### » (valid_shape() of the engine)
    if (!preg_match('/^\P{Cc}{2,40}\z/u', $pattern) || $pattern !== trim($pattern) || ($action === 'set_naming_pattern'
            && (!str_contains($pattern, '#') || !in_array($type, DEVICE_TYPES, true)))) {
        reply(400, ['error' => 'invalid']);
    }
    update_document($data, 'corrections.json', 'corrections', CORRECTIONS,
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

/** Name, location, brand and model of a device LibreNMS follows, when SNMP gives none or a wrong one. All empty: back to LibreNMS. */
function followed(string $data, array $body): void
{
    $id = $body['device_id'] ?? null;
    $values = [];
    foreach (['name' => 64, 'location' => 120, 'brand' => 40, 'model' => 80] as $key => $max) {
        $values[$key] = text($body[$key] ?? '', $max);
    }
    if (!is_int($id) || $id <= 0 || $id >= 1000000000 || in_array(null, $values, true)) {
        reply(400, ['error' => 'invalid']);
    }
    $values = array_filter($values, fn (string $v) => $v !== '');
    update_document($data, 'corrections.json', 'corrections', CORRECTIONS,
        function (array $doc) use ($id, $values) {
            unset($doc['followed'][$id]);
            if ($values !== []) {
                if (count($doc['followed']) >= MAX_DEVICES) {
                    reply(400, ['error' => 'too_many']);
                }
                $doc['followed'][$id] = $values;
            }
            ksort($doc['followed']);
            return $doc;
        });
}

// Data address of a picture the page may show. SVG is refused: it can hold scripts.
function is_image(string $v): bool
{
    return preg_match('#^data:image/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$#', $v) === 1;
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
            'image' => is_string($v) && ($v === '' || is_image($v)),
            'list' => $v === null || (is_array($v) && array_is_list($v) && count($v) <= 5000),
            'images' => is_array($v) && count($v) <= MAX_LOGOS && array_filter($v, fn ($image) => !is_string($image) || $image === '' || !is_image($image)) === [],
            'object' => is_array($v) && count($v) <= 5000,
            default => null,
        };
        if ($ok === null) {
            $ignored[] = substr((string)$name, 0, 40);
        } elseif (!$ok) {
            reply(400, ['error' => 'invalid']);
        } else {
            $clean[$name] = in_array($type, ['object', 'images'], true) ? (object)$v : $v;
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

/** What `librepulse news` reads: sources, RSS addresses, products to follow, proxy (without password: every reader sees it). */
function news_settings(string $data, array $body): void
{
    $lists = [];
    foreach (['sources' => count(NEWS_SOURCES), 'feeds' => 10, 'products' => 50] as $key => $max) {
        $v = $body[$key] ?? null;
        if (!is_array($v) || !array_is_list($v) || count($v) > $max) {
            reply(400, ['error' => 'invalid']);
        }
        $lists[$key] = $v;
    }
    $clean = ['sources' => [], 'feeds' => [], 'products' => []];
    foreach ($lists as $key => $values) {
        foreach ($values as $v) {
            $v = text($v, $key === 'feeds' ? 500 : 60);
            $ok = match ($key) {
                'sources' => in_array($v, NEWS_SOURCES, true),
                'feeds' => $v !== null && preg_match('#^https://[^\s/@"<>\\\\]+\.[^\s/@"<>\\\\]+(/[^\s"<>\\\\]*)?$#', $v) === 1,
                default => $v !== null && preg_match('/[A-Za-z0-9].*[A-Za-z0-9]/', $v) === 1,
            };
            if (!$ok) {
                reply(400, ['error' => 'invalid']);
            }
            $clean[$key][] = $v;
        }
        $clean[$key] = array_values(array_unique($clean[$key]));
    }
    $proxy = $body['proxy'] ?? '';
    if (!is_string($proxy) || ($proxy !== '' && !preg_match('#^http://[A-Za-z0-9.\-]{1,253}(:\d{1,5})?/?\z#', $proxy))) {
        reply(400, ['error' => 'invalid']);
    }
    update_document($data, 'news-settings.json', 'news_settings', ['sources' => 'list', 'feeds' => 'list', 'products' => 'list', 'proxy' => 'text'],
        fn (array $doc) => $clean + ['proxy' => $proxy]);
}

/** Programs to watch: ['machines' => [device id => ['minutes' => 10, 'items' => [...]]]] replaces these machines only; no item: nothing is watched there. */
function program_settings(string $data, array $body): void
{
    $machines = $body['machines'] ?? null;
    if (!is_array($machines) || $machines === [] || count($machines) > MAX_MACHINES) {
        reply(400, ['error' => 'invalid']);
    }
    $clean = [];
    foreach ($machines as $id => $m) {
        $items = is_array($m) ? ($m['items'] ?? null) : null;
        if (!preg_match('/^[1-9][0-9]{0,8}$/D', (string)$id) || !is_array($items) || !array_is_list($items) || count($items) > MAX_PROGRAMS
            || !in_array($m['minutes'] ?? null, PROGRAM_MINUTES, true)) {
            reply(400, ['error' => 'invalid']);
        }
        $kept = [];
        foreach ($items as $i) {
            $name = is_array($i) ? text($i['name'] ?? null, 200) : null;
            $limit = is_array($i) ? ($i['memory_limit_mb'] ?? null) : null;
            if ($name === null || $name === '' || !in_array($i['kind'] ?? null, PROGRAM_KINDS, true)
                || ($limit !== null && ($i['kind'] !== 'process' || !is_int($limit) || $limit < 1 || $limit > 16777216))) {
                reply(400, ['error' => 'invalid']);
            }
            $kept[$i['kind'] . '|' . $name] = ['kind' => $i['kind'], 'name' => $name, 'memory_limit_mb' => $limit];
        }
        $clean[(string)$id] = ['minutes' => $m['minutes'], 'items' => array_values($kept)];
    }
    update_document($data, 'program-settings.json', 'program_settings', ['machines' => 'object'], function (array $doc) use ($clean): array {
        if (version_compare((string)($doc['contract_version'] ?? CONTRACT_VERSION), '1.9.0', '<')) {   // 10 was written for everybody: nobody chose it
            foreach ($doc['machines'] as &$m) {
                if (is_array($m) && ($m['minutes'] ?? null) === 10) {
                    $m['minutes'] = null;
                }
            }
            unset($m);
        }
        $all = array_filter($clean + $doc['machines'], fn ($m) => is_array($m) && ($m['items'] ?? []) !== []);   // the keys are numbers: + keeps them
        if (count($all) > MAX_MACHINES) {
            reply(400, ['error' => 'invalid']);
        }
        ksort($all);
        return ['machines' => $all];
    });
}

/** Alert thresholds: ['values' => ['volume' => [90, 97], ...]] replaces them all; one that is left out goes back to its usual value. */
function threshold_settings(string $data, array $body): void
{
    $values = $body['values'] ?? null;
    if (!is_array($values)) {
        reply(400, ['error' => 'invalid']);
    }
    foreach ($values as $id => $v) {
        [$low, $high, $second] = (THRESHOLDS[$id] ?? [0, 0]) + [2 => null];
        $ok = $high > 0 && is_array($v) && array_is_list($v) && count($v) === ($second === null ? 1 : 2);
        foreach ($ok ? $v : [] as $n) {
            $ok = $ok && is_int($n) && $n >= $low && $n <= $high;
        }
        if (!$ok || ($second === 'above' && $v[1] <= $v[0]) || ($second === 'below' && $v[1] >= $v[0])) {
            reply(400, ['error' => 'invalid']);
        }
    }
    ksort($values);
    update_document($data, 'threshold-settings.json', 'threshold_settings', ['values' => 'object'], fn (array $doc) => ['values' => $values]);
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
    $json = json_encode(['id' => $id, 'action' => $action, 'args' => $args === [] ? new \stdClass() : $args,
        'user' => $user, 'requested_at' => time()], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    $tmp = "$folder/.$id.tmp";
    if (file_put_contents($tmp, $json) === false || !rename($tmp, "$folder/$id.json")) {
        @unlink($tmp);
        reply(500, ['error' => 'write']);
    }
    return $id;
}

/**
 * « Paramètres > Mise à jour »: `what` = state (only reads), check, install or back, done by root within a minute
 * (librepulse/server/update.py). Answer: enabled, request ('' for state), update (what root wrote, null before the first time).
 */
function update(array $s, array $body, string $user): array
{
    $what = $body['what'] ?? null;
    if (!in_array($what, ['state', 'check', 'install', 'back'], true)) {
        reply(400, ['error' => 'invalid']);
    }
    $enabled = in_array($s['SELF_UPDATE'], ['yes', 'true', '1', 'on'], true);
    if (!$enabled && $what !== 'state') {
        reply(403, ['error' => 'update_off']);
    }
    $request = $what === 'state' ? '' : queue($s, 'update', ['what' => $what], $user);
    $file = $s['ROOT_DIR'] . '/update.json';
    $doc = is_file($file) ? json_decode((string)@file_get_contents($file), true) : null;
    return ['enabled' => $enabled, 'request' => $request, 'update' => is_array($doc) ? $doc : null];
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
            if (($body['network'] ?? null) === 'all') {   // « Tester tous les réseaux »
                return ['network' => 'all'];
            }
            $n = network($body['network'] ?? null);
            return $n === '' ? reply(400, ['error' => 'invalid']) : ['network' => $n];
        case 'delete_backup':
            $f = $body['file'] ?? null;
            return is_string($f) && preg_match('/^librepulse-backup-\d{4}-\d\d-\d\d\.tar\.gz$/', $f)
                ? ['file' => $f] : reply(400, ['error' => 'invalid']);
        case 'catalogue_update':
            $u = $body['url'] ?? null;
            return is_string($u) && preg_match('#^https://[^\s"<>]{4,290}$#D', $u) ? ['url' => $u] : reply(400, ['error' => 'invalid']);
        case 'catalogue_import':                     // the file goes beside the request, which only has its name
            $c = $body['content'] ?? null;
            $raw = is_string($c) ? base64_decode($c, true) : false;
            if ($raw === false || strlen($raw) > MAX_CATALOGUE || !str_starts_with($raw, "\x1f\x8b")) {
                reply(400, ['error' => 'invalid']);
            }
            $name = 'catalogue-' . hash('sha256', $raw) . '.gz';
            $waiting = glob($s['REQUESTS_DIR'] . '/catalogue-*.gz') ?: [];
            foreach ($waiting as $f) {               // left by a request that was never done
                if ((int)@filemtime($f) < time() - 3600) {
                    @unlink($f);
                }
            }
            if (count($waiting) >= 5) {
                reply(429, ['error' => 'busy']);
            }
            if (file_put_contents($s['REQUESTS_DIR'] . "/$name", $raw) !== strlen($raw)) {
                reply(500, ['error' => 'write']);
            }
            return ['file' => $name];
        case 'programs_read':
            $i = $body['device_id'] ?? null;
            return is_int($i) && $i > 0 && $i < 1000000000 ? ['device_id' => $i] : reply(400, ['error' => 'invalid']);
        case 'maintenance':
            $c = $body['command'] ?? null;
            if (!is_string($c) || !isset(MAINTENANCE[$c])) {
                reply(400, ['error' => 'invalid']);
            }
            if (!MAINTENANCE[$c]) {
                return ['command' => $c];
            }
            $i = $body['device_id'] ?? null;
            return is_int($i) && $i > 0 && $i < 1000000000 ? ['command' => $c, 'device_id' => $i] : reply(400, ['error' => 'invalid']);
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

