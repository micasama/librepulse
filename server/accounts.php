<?php
/*
 * accounts.php - the dashboards of each LibreNMS user (3.2): one file per account, <USERS_DIR>/<user_id>.json, never
 * in the data folder (every reader can read that one) nor in the database of LibreNMS.
 *
 *   {"user_id", "name", "opening": <board id>, "boards": {<id>: {"name", "shared", "entities": [], "values": {}}}, "prefs": {}}
 *
 * An account writes its own file only: the user id comes from the LibreNMS session, never from the request. The
 * boards an account shares are given to the others, who cannot change them. "entities" is what a board shows, a comfort;
 * it gives and removes no right (what a user may see is decided in handle()).
 *
 * micasama - GPL-3.0-or-later
 */
declare(strict_types=1);

namespace LibrePulse;

const MAX_BOARDS = 20;
const MAX_ACCOUNT = 524288;        // 512 KiB
// Preferences kept by a board and by the account (ui/core/prefs.js, which checks their values again): name => type
const BOARD_VALUES = ['home_tiles' => 'list', 'hidden_tiles' => 'list', 'home_blocks' => 'list', 'entity_order' => 'list', 'switch_order' => 'list', 'widgets' => 'list'];
const ACCOUNT_PREFS = ['language' => 'text', 'theme' => 'text', 'decor' => 'text', 'open_entities' => 'list', 'watched_ports' => 'list', 'watched_names' => 'object'];
const BOARD_ID = '/^b[0-9a-f]{8}\z/';

/** What the page reads at start: the account (null: nothing saved yet) and the boards shared by the others. */
function account_state(array $s, array $user): array
{
    if ($user['id'] < 1) {
        return [];
    }
    $doc = read_account($s['USERS_DIR'] . "/{$user['id']}.json");
    return ['user_id' => $user['id'], 'account' => $doc === null ? null : account_out($doc),
        'shared_boards' => shared_boards($s['USERS_DIR'], $user['id'])];
}

function read_account(string $path): ?array
{
    $doc = is_file($path) && !is_link($path) ? json_decode((string)file_get_contents($path), true) : null;
    return is_array($doc) && is_array($doc['boards'] ?? null) && is_array($doc['prefs'] ?? null) ? $doc : null;
}

/** Empty objects stay objects in JSON. */
function board_out(array $board): array
{
    return ['name' => (string)($board['name'] ?? ''), 'shared' => ($board['shared'] ?? false) === true,
        'entities' => array_values((array)($board['entities'] ?? [])), 'values' => (object)($board['values'] ?? [])];
}

function prefs_out(array $prefs): object
{
    if (isset($prefs['watched_names'])) {
        $prefs['watched_names'] = (object)$prefs['watched_names'];
    }
    return (object)$prefs;
}

function account_out(array $doc): array
{
    return ['opening' => (string)($doc['opening'] ?? ''), 'boards' => (object)array_map(fn (array $b): array => board_out($b), $doc['boards']), 'prefs' => prefs_out($doc['prefs'])];
}

/** Boards the other accounts share: [{owner, owner_name, id, name, entities, values}]. */
function shared_boards(string $folder, int $me): array
{
    $found = [];
    foreach (glob("$folder/*.json") ?: [] as $path) {
        $owner = (int)basename($path, '.json');
        if ($owner < 1 || $owner === $me || ($doc = read_account($path)) === null) {
            continue;
        }
        foreach ($doc['boards'] as $id => $board) {
            if (is_array($board) && ($board['shared'] ?? false) === true) {
                $found[] = ['owner' => $owner, 'owner_name' => (string)($doc['name'] ?? ''), 'id' => (string)$id] + board_out($board);
            }
        }
    }
    $present = $found === [] ? null : librenms_users(array_values(array_unique(array_column($found, 'owner'))));
    return $present === null ? $found : array_values(array_filter($found, fn (array $b) => in_array($b['owner'], $present, true)));
}

/** Those of these users LibreNMS still has (a removed account shares nothing); null when it cannot be asked. */
function librenms_users(array $ids): ?array
{
    try {
        return class_exists('App\\Models\\User') ? array_map(fn ($id): int => (int)$id, \App\Models\User::query()->whereIn('user_id', $ids)->pluck('user_id')->all()) : null;
    } catch (\Throwable $e) {
        return null;
    }
}

function account_value(string $type, mixed $v): bool
{
    return match ($type) {
        'text' => is_string($v) && mb_strlen($v) <= 40 && !preg_match('/[\x00-\x1f\x7f]/', $v),
        'list' => is_array($v) && array_is_list($v) && count($v) <= 5000,
        'object' => is_array($v) && count($v) <= 5000 && ($v === [] || !array_is_list($v)),
        default => false,
    };
}

/** Changes of a list of values, by name: null takes one away (back to the common setting or the default). */
function change_values(array $old, mixed $changes, array $types): array
{
    if (!is_array($changes)) {
        reply(400, ['error' => 'invalid']);
    }
    foreach ($changes as $name => $v) {
        if (!isset($types[$name]) || ($v !== null && !account_value($types[$name], $v))) {
            reply(400, ['error' => 'invalid']);
        }
        if ($v === null) {
            unset($old[$name]);
        } else {
            $old[$name] = $v;
        }
    }
    return $old;
}

/**
 * {"boards": {<id>: {"name", "shared", "entities", "values"} | null}, "opening", "prefs"}: only what changes is sent, so that
 * two open pages of one account do not undo each other. A board that is not known is created when it comes with "create".
 */
function change_account(array $s, array $user, array $body): void
{
    $boards = $body['boards'] ?? [];
    if ($user['id'] < 1 || !is_array($boards) || count($boards) > MAX_BOARDS || !is_string($body['opening'] ?? '')) {
        reply(400, ['error' => 'invalid']);
    }
    $folder = $s['USERS_DIR'];
    if (!is_dir($folder) && !@mkdir($folder, 0750)) {
        reply(500, ['error' => 'write']);
    }
    $keys = ['user_id' => 'text', 'name' => 'text', 'opening' => 'text', 'boards' => 'object', 'prefs' => 'object'];
    update_document($folder, "{$user['id']}.json", 'account', $keys, function (array $doc) use ($user, $boards, $body) {
        foreach ($boards as $id => $change) {
            if (preg_match(BOARD_ID, (string)$id) !== 1 || ($change !== null && !is_array($change))) {
                reply(400, ['error' => 'invalid']);
            }
            if ($change === null) {
                unset($doc['boards'][$id]);
                continue;
            }
            if (!isset($doc['boards'][$id]) && ($change['create'] ?? false) !== true) {
                continue;                              // removed meanwhile from another page
            }
            $board = (array)($doc['boards'][$id] ?? []) + ['name' => '', 'shared' => false, 'entities' => [], 'values' => []];
            if (array_key_exists('name', $change)) {
                $name = text($change['name'], 40);
                if ($name === null || $name === '') {
                    reply(400, ['error' => 'invalid']);
                }
                $board['name'] = $name;
            }
            if (array_key_exists('shared', $change)) {
                $board['shared'] = $change['shared'] === true;
            }
            if (array_key_exists('entities', $change)) {
                $e = $change['entities'];
                if (!account_value('list', $e) || array_filter($e, fn ($x) => !is_string($x) || mb_strlen($x) > 200) !== []) {
                    reply(400, ['error' => 'invalid']);
                }
                $board['entities'] = $e;
            }
            $board['values'] = change_values((array)$board['values'], $change['values'] ?? [], BOARD_VALUES);
            $doc['boards'][$id] = $board;
        }
        $doc['prefs'] = change_values($doc['prefs'], $body['prefs'] ?? [], ACCOUNT_PREFS);
        $opening = $body['opening'] ?? ($doc['opening'] ?? '');
        $doc['opening'] = isset($doc['boards'][$opening]) ? $opening : (string)(array_key_first($doc['boards']) ?? '');
        $doc = ['user_id' => $user['id'], 'name' => $user['name']] + $doc;
        $doc['name'] = $user['name'];
        $doc['boards'] = array_map(fn (array $b): array => board_out($b), $doc['boards']);
        $doc['prefs'] = (array)prefs_out($doc['prefs']);
        if (count($doc['boards']) > MAX_BOARDS || strlen((string)json_encode($doc)) > MAX_ACCOUNT) {
            reply(400, ['error' => 'too_many']);
        }
        return $doc;
    });
}
