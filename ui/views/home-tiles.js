// home-tiles.js - tiles (« vignettes ») of the home page, as in 2.10.1: the catalogue offered by « Organiser »
// (switches, alerts, firmwares, slow ports, lost neighbours, one tile per type of connected device), the tiles
// themselves and the detail that opens under them.
// micasama - GPL-3.0-or-later

import { html } from '../core/html.js';
import { t } from '../core/i18n.js';
import { number } from '../core/format.js';
import { pref } from '../core/prefs.js';
import { DEVICE_TYPES } from '../core/api.js';
import { deskText } from '../components/ui.js';
import { tile as pastelTile } from '../components/tiles.js';
import { outageToWatch } from '../components/faceplate.js';
import { isIgnored, unreachableAlert, powerReminder, slowVerdict, deskSwitches, ignoredPorts } from '../core/choices.js';
import { macNote, stopped } from '../core/age.js';
import { toWatch, unfollowed, worst } from '../core/ups.js';
import { loopTitle, loopsToSee, probableLoops, restlessTrees } from '../core/loops.js';
import { collect, findingsCsv } from './findings.js';
import { detail as detailCard, freeDays, freeFindings, firmwares, countDevices } from './home-details.js';

// Catalogue in the order of 2.10.1; device tiles are « device_<type> » (types of the data contract).
const BASE_TILES = ['switches', 'unreachable', 'ports', 'loops', 'tree_changes', 'errors', 'outages', 'free', 'health', 'firmware', 'slow_10', 'slow_100',
  'access_points', 'desk_switch', 'lost_neighbours', 'network_health'];
export const CATALOGUE = [...BASE_TILES, ...DEVICE_TYPES.map((type) => `device_${type}`)];
export const DEFAULT_TILES = ['switches', 'unreachable', 'ports', 'errors', 'outages', 'free', 'health', 'network_health'];
const MAX_TILES = 24;
const BASE_PICTURES = { switches: 'switch', unreachable: 'error', ports: 'ports', loops: 'loop', tree_changes: 'tree', errors: 'error', outages: 'outage', free: 'free', health: 'health',
  firmware: 'chip', slow_10: 'slow', slow_100: 'slow', access_points: 'wifi', desk_switch: 'desk', lost_neighbours: 'link', network_health: 'pulse' };
const DEVICE_PICTURES = {
  workstation: 'computer', laptop: 'laptop', phone: 'phone', printer: 'printer', camera: 'camera', access_point: 'wifi', server: 'server',
  storage: 'disk', virtual_machine: 'chip', virtual_host: 'server', building_automation: 'tuning', payment_terminal: 'payment', access_control: 'lock',
  audio_video: 'screen', firewall: 'shield', isp_router: 'box', switch: 'switch', ups: 'battery', mobile: 'phone', iot: 'chip', office_equipment: 'desk',
  mini_pc: 'chip', management_card: 'tuning', wifi_controller: 'wifi', network_device: 'ports', wifi_client: 'wifi', unknown: 'ports',
};

export const deviceTypeOf = (id) => (id.startsWith('device_') ? id.slice(7) : '');
export const isTile = (id) => CATALOGUE.includes(id);
// Two tiles come first by themselves, even when they were not chosen: « Boucles » while a storm goes on, « Réorganisations du
// réseau » while the spanning tree keeps changing. One never speaks for the other: signals are not loops.
// The second can last for weeks: once taken away it stays away until it is added again (« À traiter maintenant » still says it).
export const REMOVABLE = ['tree_changes'];
export function shownTiles(chosen, loops) {
  const alone = [loopsToSee(loops).some((x) => x.since) ? 'loops' : '', restlessTrees(loops).length ? 'tree_changes' : ''];
  const hidden = pref('hidden_tiles');
  return [...alone.filter((id) => id && !chosen.includes(id) && !(REMOVABLE.includes(id) && hidden.includes(id))), ...chosen];
}
export const picture = (id) => BASE_PICTURES[id] || DEVICE_PICTURES[deviceTypeOf(id)] || 'switch';

// Tiles chosen in this browser, in their order (2.10.1: at most 24, unknown ones dropped).
export function chosenTiles(saved) {
  return Array.isArray(saved) ? [...new Set(saved.filter(isTile))].slice(0, MAX_TILES) : DEFAULT_TILES;
}

export function tileName(id) {
  const type = deviceTypeOf(id);
  return type ? t(`home.device_tiles.${type}`) : t(`home.catalogue.${id}.name`);
}

export function tileDescription(id) {
  const type = deviceTypeOf(id);
  if (!type) return t(`home.catalogue.${id}.desc`);
  const what = type === 'wifi_client' ? t('home.device_tile_desc_wifi_client') : type === 'unknown' ? t('home.device_tile_desc_unknown')
    : t('home.device_tile_desc', { name: tileName(id) });
  return `${what}${t('home.device_tile_desc_end')}`;
}

const kindCount = (sw, kind) => sw.findings.filter((f) => f.kind === kind).length;
const watched = (sw) => sw.findings.filter((f) => f.kind === 'outages' && outageToWatch(f)).length;
// slow ports still to look at: « C'est normal » takes the marker away (2.10.1)
const slowRows = (doc, mbps) => collect(doc, 'slow').filter(({ sw, f }) => f.speed_mbps === mbps && slowVerdict(sw.device_id, f.port_id) !== 'normal');

// Firewalls have their own page, where a box is counted once (firewalls.json): their tile leads to it.
export const FIREWALL_TILE = 'device_firewall';
const devicesOf = (endpoints, type) => (endpoints ? endpoints.items.filter((d) => d.type === type) : []);

// « Onduleurs »: those LibreNMS follows, whose state is known, and those only seen on the network (ups.json, endpoints.json).
export const UPS_TILE = 'device_ups';
function upsTile(id, { endpoints, ups }, options) {
  const others = countDevices(unfollowed(ups, endpoints));
  const n = ups.ups.length + others;
  const watch = ups.ups.filter(toWatch).length;
  const note = [t('home.tile.note.ups_followed', { count: ups.ups.length }), watch ? t('home.tile.note.ups_watch', { count: watch }) : ''].filter(Boolean).join(' · ');
  return tile(id, n, t('home.tile.ups', { count: n }), options({ note, level: { critical: 'alert', warning: 'warning' }[worst(ups.ups)] || '', clickable: true }));
}

// One tile: value, title, short note under it, picture; grey at zero (nothing to look at); clickable (data-tile) when it has something to show, as in 2.10.1.
function tile(id, value, text, { note = '', level = '', suffix = '', open = '', clickable: something = false, fixed = false, classes: more = '' } = {}) {
  const clickable = something || open === id;   // open with nothing left to show: a click still closes it
  const attributes = html`${clickable ? html` data-tile="${id}" tabindex="0" role="button" aria-expanded="${String(open === id)}"` : ''} data-tile-id="${id}"`;
  const classes = [clickable ? 'click' : '', open === id ? 'open' : '', id === 'slow_100' ? 'tile-slow-100' : '', value || level ? '' : 'calm', more].filter(Boolean).join(' ');
  return pastelTile(value, text, picture(id), { note, level, suffix, attributes, classes,
    extra: fixed ? '' : html`<button type="button" class="tile-remove" data-remove="${id}" title="${t('home.tile_remove')}" aria-label="${t('home.tile_remove_short')}">×</button>` });
}

// Not a 0: without a recent MAC table nobody knows how many there are.
const uncounted = (id, doc, text, options) => tile(id, '–', text, options({ note: macNote(doc), classes: 'calm' }));

const nothing = () => t('home.tile.note.nothing');

function make(id, doc, { endpoints, firewalls, health, loops, ups }, open, fixed) {
  const all = doc.switches;
  const sum = (fn) => all.reduce((n, sw) => n + fn(sw), 0);
  const options = (more = {}) => ({ open, fixed, ...more });
  const type = deviceTypeOf(id);
  if (id === UPS_TILE && ups && ups.ups.length) return upsTile(id, { endpoints, ups }, options);
  if (type) {
    const n = id === FIREWALL_TILE && firewalls ? firewalls.firewalls.flatMap((f) => f.members).length : countDevices(devicesOf(endpoints, type));
    const name = tileName(id);
    const text = name.charAt(0).toLowerCase() + name.slice(1);
    if (!n && !(endpoints && endpoints.items.length)) return uncounted(id, doc, text, options);
    return tile(id, n, text, options({ clickable: n > 0 }));
  }
  switch (id) {
    case 'switches':
      return tile(id, all.length, t('home.tile.switches', { count: all.length }), options({ note: t('home.tile.note.switches') }));
    case 'unreachable': {
      const n = all.filter(unreachableAlert).length;
      const ignored = all.filter((s) => !s.reachable && isIgnored(s)).length;
      const note = [n === 1 ? all.find(unreachableAlert).name : n ? t('home.tile.note.of_switches', { count: all.length }) : '',
        ignored ? t('home.tile.note.ignored', { count: ignored }) : ''].filter(Boolean).join(' · ') || nothing();
      return tile(id, n, t('home.tile.unreachable', { count: n }), options({ note,  level: n ? 'alert' : '', clickable: n + ignored > 0 }));
    }
    case 'ports': {
      const up = sum((s) => s.ports_up);
      const total = sum((s) => s.ports_total);
      return tile(id, total ? Math.round((100 * up) / total) : 0, t('home.tile.ports'), options({ note: t('home.tile.note.ports', { up: number(up), total: number(total) }), suffix: ' %' }));
    }
    case 'loops': {
      const list = loopsToSee(loops);
      const probable = probableLoops(loops);
      const seen = probable.length ? probable : list;
      const text = t(`home.tile.${probable.length ? 'loops' : 'loops_possible'}`, { count: seen.length });
      const note = !loops ? t('home.tile.note.loops_unknown') : !loops.ports_counted && !list.length ? t('home.tile.note.loops_uncounted')
        : seen.length === 1 ? loopTitle(seen[0], true) : seen.length ? t('home.tile.note.on_switches', { count: new Set(seen.map((x) => x.device_id)).size }) : nothing();
      return tile(id, seen.length, text, options({ note, level: probable.length ? 'alert' : list.length ? 'warning' : '', clickable: Boolean(loops && loops.loops.length + loops.transit.length) }));
    }
    case 'tree_changes': {
      const [tree] = restlessTrees(loops);
      if (!tree) return tile(id, 0, t('home.tile.tree_calm'), options({ note: loops ? nothing() : t('home.tile.note.loops_unknown') }));
      return tile(id, tree.changes_24h, t('home.tile.tree_changes', { count: tree.changes_24h }), options({ note: t('home.tile.note.tree_changes'), level: 'warning', clickable: true }));
    }
    case 'errors': {
      const n = sum((s) => kindCount(s, 'errors'));
      return tile(id, n, t('home.tile.errors', { count: n }), options({ note: n ? t('home.tile.note.on_switches', { count: all.filter((s) => kindCount(s, 'errors')).length }) : nothing(), level: n ? 'alert' : '', clickable: n > 0 }));
    }
    case 'outages': {
      const n = sum(watched);
      const total = sum((s) => s.outages_24h || 0);
      return tile(id, n, t('home.tile.outages', { count: n }), options({ note: t('home.tile.note.outages', { count: total }), level: n ? 'warning' : '',
        clickable: total > 0 || ignoredPorts().some((p) => all.some((s) => s.device_id === p.device_id)) }));
    }
    case 'free': {
      const n = freeFindings(doc).length;
      return tile(id, n, t('home.tile.free', { count: n }), options({ note: t('home.tile.note.free', { days: freeDays() }), clickable: n > 0 }));
    }
    case 'health': {
      const down = all.filter((s) => s.health.state === 'critical').length;
      const warn = all.filter((s) => s.health.state === 'warning').length;
      const info = all.filter(powerReminder).length;   // reminders count even on a failing switch, as in 2.10.1; not when wanted
      const note = [warn ? t('home.tile.note.health_warning', { count: warn }) : '', info ? t('home.tile.note.health_info', { count: info }) : ''].filter(Boolean).join(' · ')
        || (down ? t('home.tile.note.of_switches', { count: all.filter((s) => s.health.state).length }) : nothing());
      return tile(id, down, t('home.tile.health', { count: down }), options({ note, level: down ? 'alert' : warn ? 'warning' : '', clickable: down + warn + info > 0 }));
    }
    case 'firmware': {
      const models = firmwares(doc);
      const n = models.reduce((k, m) => k + m.late.length, 0);
      const versions = models.reduce((k, m) => k + m.versions.length, 0);
      return tile(id, n, t('home.tile.firmware', { count: n }), options({ note: t('home.tile.note.firmware', { count: versions }), level: n ? 'warning' : '', clickable: n > 0 }));
    }
    case 'slow_10':
    case 'slow_100': {
      const n = slowRows(doc, id === 'slow_10' ? 10 : 100).length;
      const any = collect(doc, 'slow').some(({ f }) => f.speed_mbps === (id === 'slow_10' ? 10 : 100));
      return tile(id, n, t(`home.tile.${id}`), options({ note: n ? t(`home.tile.note.${id}`) : nothing(), clickable: any }));
    }
    case 'desk_switch': {
      const { check, confirmed, rejected } = deskSwitches(doc);
      const n = check.length + confirmed.length;
      if (!n && stopped(doc).mac) return uncounted(id, doc, deskText(0, 0), options);
      return tile(id, n, deskText(n, check.length), options({ level: check.length ? 'warning' : '', clickable: n + rejected.length > 0 }));
    }
    case 'lost_neighbours': {
      const n = all.filter((s) => s.lost_neighbours > 0).length;
      return tile(id, n, t('home.tile.lost_neighbours', { count: n }), options({ note: n ? t('home.tile.note.lost_neighbours') : nothing(), level: n ? 'warning' : '', clickable: n > 0 }));
    }
    case 'network_health': {
      if (!health) return tile(id, '–', t('home.tile.network_health', { count: 2 }), options({ note: t('home.tile.note.network_health_none'), classes: 'calm' }));
      const { fix, improve, missing } = health.groups;
      const note = fix.length || improve.length || missing.length ? t('home.tile.note.network_health', { count: improve.length + missing.length }) : t('home.tile.note.network_health_ok');
      return tile(id, fix.length, t('home.tile.network_health', { count: fix.length }), options({ note, level: fix.length ? 'alert' : improve.length ? 'warning' : '', clickable: true }));
    }
    default: {   // access_points
      const ap = doc.access_points;
      if (!ap || !ap.total) return tile(id, 0, t('home.tile.access_points', { count: 0 }), options({ note: t('home.tile.note.access_points_none'), clickable: true }));
      return ap.offline
        ? tile(id, ap.offline, t('home.tile.access_points_offline', { count: ap.offline }), options({ note: t('home.tile.note.of_access_points', { count: ap.total }), level: 'warning', clickable: true }))
        : tile(id, ap.total, t('home.tile.access_points', { count: ap.total }), options({ note: t('home.tile.note.access_points_online'), clickable: true }));
    }
  }
}

export function tiles(doc, sources, chosen, open) {
  return html`${shownTiles(chosen, sources.loops).map((id) => make(id, doc, sources, open, !chosen.includes(id) && !REMOVABLE.includes(id)))}`;
}

// what the « Ajouter une vignette » dialog shows of a tile
export function describeTile(id) {
  return { name: tileName(id), description: tileDescription(id), picture: picture(id) };
}

// ---- detail of the open tile (home-details.js) and its CSV export

// Rows of a detail made of findings (exportable as CSV), or null.
export function findingRows(doc, open) {
  if (open === 'errors') return [...collect(doc, 'errors'), ...collect(doc, 'stale_errors')];
  if (open === 'slow_10' || open === 'slow_100') return slowRows(doc, open === 'slow_10' ? 10 : 100);
  if (open === 'free') return freeFindings(doc);
  if (open === 'desk_switch') {
    const { check, confirmed } = deskSwitches(doc);
    return [...check, ...confirmed];
  }
  return open === 'outages' ? collect(doc, 'outages') : null;
}

export function exportFindings(doc, open) {
  return findingsCsv(findingRows(doc, open) || []);
}

export function detail(doc, { endpoints, loops, ups, equipment }, open, entityOrder) {
  if (!open) return '';
  const type = deviceTypeOf(open);
  return detailCard(doc, endpoints, open, { picture: picture(open), deviceTile: type ? { type, name: tileName(open) } : null,
    exportable: findingRows(doc, open) !== null, entityOrder, loops, ups, equipment });
}

export const needsEndpoints = (ids) => ids.some((id) => deviceTypeOf(id) !== '');
