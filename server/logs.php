<?php
/*
 * logs.php - « Paramètres > Maintenance LibreNMS > Logs du serveur » (3.1): the end of one log of a closed list, for
 * administrators. The page gives a name, never a path.
 *
 *   - logs of LibreNMS and LibrePulse: read here, at once (they belong to the LibreNMS user);
 *   - logs of the system: this account may not read them. A request is left for `librepulse restarts` (root, every
 *     minute; librepulse/server/system_logs.py), which writes the end of the log in ROOT_DIR/logs/; read here.
 *
 * Passwords, tokens and SNMP communities are hidden, here and in system_logs.py with the same rules (tests/server
 * compares both).
 *
 * micasama - GPL-3.0-or-later
 */
declare(strict_types=1);

namespace LibrePulse;

const LOG_FILES = [                 // name => [folder setting, file]
    'librenms' => ['LIBRENMS_DIR', 'logs/librenms.log'],
    'daily' => ['LIBRENMS_DIR', 'logs/daily.log'],
    'collect' => ['LOG_DIR', 'collect.log'],
    'tasks' => ['LOG_DIR', 'tasks.log'],
    'news' => ['LOG_DIR', 'news.log'],
    'loops' => ['LOG_DIR', 'loops.log'],
    'desk_map' => ['LOG_DIR', 'desk-map.log'],
    'install' => ['LOG_DIR', 'install.log'],
];
const SYSTEM_LOGS = ['web', 'php', 'database', 'cron', 'system'];
const LOG_LINES = [200, 500, 1000];
const LOG_TAIL = 524288;            // bytes read at the end of a file
const LOG_LINE_MAX = 2000;          // characters
const SYSTEM_LOG_FRESH = 55;        // seconds: older, it is asked again

// [pattern, replacement], in this order. The same list as SECRETS of librepulse/server/system_logs.py.
const SECRETS = [
    ['/(\bSQL: insert\b.*?\bvalues\b).*/i', '$1 ***'],
    ['/(\bcookie\\\\?["\']?\s*[:=]).*/i', '$1 ***'],
    ['/((?:passw(?:or)?d|passphrase|pwd|secret|token|api[_-]?key|app[_-]?key|private[_-]?key|community|authpass|cryptopass|authorization)[\w.-]*\\\\?["\'`]?\s*(?:=>|=|:)\s*)(?!(?:YES|NO)\b)(?:\\\\"[^"]*"?|"(?:[^"\\\\]|\\\\.)*"?|\'(?:[^\'\\\\]|\\\\.)*\'?|(?:Bearer |Basic )?[^\s,;&)}\]"\']+)/i', '$1***'],
    ['/\b(Bearer\s+)[A-Za-z0-9._~+\/=-]{8,}/i', '$1***'],
    ['/(:\/\/[^\s\/:@]*:)[^\s\/]+@/', '$1***@'],
];
const SECRET_SNMP = ['/((?:^|[\s\'"])-[cAX][\'"]?\s*)(?:\'[^\']*\'?|"[^"]*"?|[^\s\'"]+)/', '$1***'];   // lines about SNMP
const SECRET_FRAME = ['/\'[^\']*\'?/', "'***'"];                                                       // arguments of a PHP call trace

function hide_secrets(string $line): string
{
    foreach (SECRETS as [$pattern, $by]) {
        $line = preg_replace($pattern, $by, $line) ?? '***';
    }
    if (stripos($line, 'snmp') !== false) {
        $line = preg_replace(SECRET_SNMP[0], SECRET_SNMP[1], $line) ?? '***';
    }
    if (preg_match('/^\s*#\d+ /', $line)) {
        $line = preg_replace(SECRET_FRAME[0], SECRET_FRAME[1], $line) ?? '***';
    }
    return $line;
}

/** One line as it is shown: valid UTF-8, no colour nor control character, no secret, not endless. */
function log_line(string $raw): string
{
    $text = mb_convert_encoding(substr($raw, 0, 4 * LOG_LINE_MAX), 'UTF-8', 'UTF-8');
    $text = preg_replace(['/\x1b\[[0-9;?]*[A-Za-z]/', '/[\x00-\x08\x0b-\x1f\x7f]/'], '', $text) ?? '';
    return mb_substr(hide_secrets(rtrim($text)), 0, LOG_LINE_MAX);
}

/** The last $count lines of a file, completed with the one put aside by logrotate (.1); null: it cannot be read. */
function log_tail(string $path, int $count): ?array
{
    $lines = [];
    foreach ([$path, "$path.1"] as $i => $file) {
        $fd = is_file($file) && !is_link($file) ? @fopen($file, 'rb') : false;
        if ($fd === false) {
            if ($i === 0) {
                return null;
            }
            break;
        }
        $size = (int)fstat($fd)['size'];
        fseek($fd, max(0, $size - LOG_TAIL));
        $part = explode("\n", rtrim((string)stream_get_contents($fd, LOG_TAIL), "\n"));
        fclose($fd);
        if ($size > LOG_TAIL) {
            array_shift($part);                      // begins in the middle of a line
        }
        $lines = array_merge($part === [''] ? [] : $part, $lines);
        if (count($lines) >= $count) {
            break;
        }
    }
    return array_map(fn ($line) => log_line($line), array_slice($lines, -$count));
}

/** Answer of the `log` action: state (ok | absent | unreadable | waiting | off), source, read_at, pending, lines. */
function server_log(array $s, array $body, string $user): array
{
    $name = $body['log'] ?? null;
    $count = $body['lines'] ?? null;
    if (!is_string($name) || !in_array($count, LOG_LINES, true) || (!isset(LOG_FILES[$name]) && !in_array($name, SYSTEM_LOGS, true))) {
        reply(400, ['error' => 'invalid']);
    }
    $answer = ['log' => $name, 'state' => 'ok', 'source' => '', 'read_at' => time(), 'pending' => false, 'lines' => []];
    if (isset(LOG_FILES[$name])) {
        [$folder, $file] = LOG_FILES[$name];
        $answer['source'] = $path = $s[$folder] . '/' . $file;
        clearstatcache();
        $lines = log_tail($path, $count);
        if ($lines === null) {
            return ['state' => is_readable(dirname($path)) && !file_exists($path) ? 'absent' : 'unreadable'] + $answer;
        }
        return ['lines' => $lines] + $answer;
    }
    if (!in_array($s['SYSTEM_LOGS'], ['yes', 'true', '1', 'on'], true)) {
        return ['state' => 'off'] + $answer;
    }
    $file = "{$s['ROOT_DIR']}/logs/$name.json";
    $doc = is_file($file) ? json_decode((string)@file_get_contents($file), true) : null;
    if (is_array($doc) && is_int($doc['read_at'] ?? null) && is_array($doc['lines'] ?? null)) {
        $answer = ['state' => $doc['state'] === 'ok' ? 'ok' : 'absent', 'source' => (string)$doc['source'], 'read_at' => $doc['read_at'],
            'lines' => array_slice($doc['lines'], -$count)] + $answer;
    } else {
        $answer = ['state' => 'waiting', 'read_at' => null] + $answer;
    }
    if ($answer['read_at'] === null || time() - $answer['read_at'] > SYSTEM_LOG_FRESH) {
        queue($s, 'system_log', ['log' => $name], $user);
        $answer['pending'] = true;
    }
    return $answer;
}
