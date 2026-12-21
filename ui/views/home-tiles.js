// home-tiles.js - tiles (« vignettes ») of the home page, as in 2.10.1: the catalogue offered by « Organiser »
// (switches, alerts, firmwares, slow ports, lost neighbours, one tile per type of connected device), the tiles
// themselves and the detail that opens under them.
// micasama - GPL-3.0-or-later

import { html } from '../core/html.js';
import { t } from '../core/i18n.js';
import { DEVICE_TYPES } from '../core/api.js';
import { icon } from '../core/icons.js';
import { deskText } from '../components/ui.js';
import { tile as pastelTile } from '../components/tiles.js';
import { outageToWatch } from '../components/faceplate.js';
import { isIgnored, unreachableAlert, powerReminder, slowVerdict, deskSwitches } from '../core/choices.js';
import { collect, findingsCsv } from './findings.js';
import { detail as detailCard, freeDays, freeFindings, firmwares, countDevices } from './home-details.js';

// Catalogue in the order of 2.10.1; device tiles are « device_<type> » (types of the data contract).
const BASE_TILES = ['switches', 'unreachable', 'ports', 'errors', 'outages', 'free', 'health', 'firmware', 'slow_10', 'slow_100',
  'access_points', 'desk_switch', 'lost_neighbours'];
export const CATALOGUE = [...BASE_TILES, ...DEVICE_TYPES.map((type) => `device_${type}`)];
export const DEFAULT_TILES = ['switches', 'unreachable', 'ports', 'errors', 'outages', 'free', 'health'];
const MAX_TILES = 24;
const BASE_PICTURES = { switches: 'switch', unreachable: 'error', ports: 'ports', errors: 'error', outages: 'outage', free: 'free', health: 'health',
  firmware: 'chip', slow_10: 'slow', slow_100: 'slow', access_points: 'wifi', desk_switch: 'desk', lost_neighbours: 'link' };
const DEVICE_PICTURES = {
  workstation: 'computer', laptop: 'laptop', phone: 'phone', printer: 'printer', camera: 'camera', access_point: 'wifi', server: 'server',
  storage: 'disk', virtual_machine: 'chip', virtual_host: 'server', building_automation: 'tuning', payment_terminal: 'payment', access_control: 'lock',
  audio_video: 'screen', firewall: 'shield', isp_router: 'box', switch: 'switch', ups: 'load', mobile: 'phone', iot: 'chip', office_equipment: 'desk',
  mini_pc: 'chip', management_card: 'tuning', wifi_controller: 'wifi', network_device: 'ports', wifi_client: 'wifi', unknown: 'ports',
};

export const deviceTypeOf = (id) => (id.startsWith('device_') ? id.slice(7) : '');
export const isTile = (id) => CATALOGUE.includes(id);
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

// One tile: value, text, picture; clickable (data-tile) when it has something to show, as in 2.10.1.
function tile(id, value, text, { level = '', suffix = '', open = '', clickable = false, organising = false } = {}) {
  const attributes = html`${clickable ? html` data-tile="${id}" tabindex="0" role="button" aria-expanded="${String(open === id)}"` : ''} data-tile-id="${id}"${organising ? html` draggable="true"` : ''}`;
  const classes = [clickable ? 'click' : '', open === id ? 'open' : '', id === 'slow_100' ? 'tile-slow-100' : ''].filter(Boolean).join(' ');
  return pastelTile(value, text, picture(id), { level, suffix, attributes, classes,
    extra: html`<button type="button" class="tile-remove" data-remove="${id}" title="${t('home.tile_remove')}" aria-label="${t('home.tile_remove_short')}">×</button>` });
}

function make(id, doc, { endpoints, firewalls }, open, organising) {
  const all = doc.switches;
  const sum = (fn) => all.reduce((n, sw) => n + fn(sw), 0);
  const options = (more = {}) => ({ open, organising, ...more });
  const type = deviceTypeOf(id);
  if (type) {
    const n = id === FIREWALL_TILE && firewalls ? firewalls.firewalls.flatMap((f) => f.members).length : countDevices(devicesOf(endpoints, type));
    const name = tileName(id);
    return tile(id, n, name.charAt(0).toLowerCase() + name.slice(1), options({ clickable: n > 0 }));
  }
  switch (id) {
    case 'switches':
      return tile(id, all.length, t('home.tile.switches', { count: all.length }), options());
    case 'unreachable': {
      const n = all.filter(unreachableAlert).length;
      const ignored = all.filter((s) => !s.reachable && isIgnored(s)).length;
      const text = t('home.tile.unreachable', { count: n }) + (ignored ? t('home.tile.unreachable_ignored', { count: ignored }) : '');
      return tile(id, n, text, options({ level: n ? 'alert' : '', clickable: n + ignored > 0 }));
    }
    case 'ports': {
      const up = sum((s) => s.ports_up);
      const total = sum((s) => s.ports_total);
      return tile(id, total ? Math.round((100 * up) / total) : 0, t('home.tile.ports', { up, total }), options({ suffix: ' %' }));
    }
    case 'errors': {
      const n = sum((s) => kindCount(s, 'errors'));
      return tile(id, n, t('home.tile.errors', { count: n }), options({ level: n ? 'alert' : '', clickable: n > 0 }));
    }
    case 'outages': {
      const n = sum(watched);
      const total = sum((s) => s.outages_24h || 0);
      return tile(id, n, t('home.tile.outages', { count: n, total }), options({ level: n ? 'warning' : '', clickable: total > 0 }));
    }
    case 'free': {
      const n = freeFindings(doc).length;
      return tile(id, n, t('home.tile.free', { count: n, days: freeDays() }), options({ clickable: n > 0 }));
    }
    case 'health': {
      const down = all.filter((s) => s.health.state === 'critical').length;
      const warn = all.filter((s) => s.health.state === 'warning').length;
      const info = all.filter(powerReminder).length;   // reminders count even on a failing switch, as in 2.10.1; not when wanted
      const text = [down ? t('home.tile.health_down', { count: down }) : t('home.tile.health_none', { count: all.filter((s) => s.health.state !== 'unknown').length }),
        warn ? t('home.tile.health_warning', { count: warn }) : '', info ? t('home.tile.health_info', { count: info }) : ''].filter(Boolean).join(' · ');
      return tile(id, down, text, options({ level: down ? 'alert' : warn ? 'warning' : '', clickable: down + warn + info > 0 }));
    }
    case 'firmware': {
      const models = firmwares(doc);
      const n = models.reduce((k, m) => k + m.late.length, 0);
      const versions = models.reduce((k, m) => k + m.versions.length, 0);
      return tile(id, n, t('home.tile.firmware', { count: n, versions }), options({ level: n ? 'warning' : '', clickable: n > 0 }));
    }
    case 'slow_10':
    case 'slow_100': {
      const n = slowRows(doc, id === 'slow_10' ? 10 : 100).length;
      const any = collect(doc, 'slow').some(({ f }) => f.speed_mbps === (id === 'slow_10' ? 10 : 100));
      return tile(id, n, t(`home.tile.${id}`), options({ clickable: any }));
    }
    case 'desk_switch': {
      const { check, confirmed, rejected } = deskSwitches(doc);
      const n = check.length + confirmed.length;
      return tile(id, n, deskText(n, check.length), options({ level: check.length ? 'warning' : '', clickable: n + rejected.length > 0 }));
    }
    case 'lost_neighbours': {
      const n = all.filter((s) => s.lost_neighbours > 0).length;
      return tile(id, n, t('home.tile.lost_neighbours', { count: n }), options({ level: n ? 'warning' : '', clickable: n > 0 }));
    }
    default: {   // access_points
      const ap = doc.access_points;
      if (!ap || !ap.total) return tile(id, 0, t('home.tile.access_points_none'), options({ clickable: true }));
      return ap.offline
        ? tile(id, ap.offline, t('home.tile.access_points_offline', { count: ap.offline, total: ap.total }), options({ level: 'warning', clickable: true }))
        : tile(id, ap.total, t('home.tile.access_points_online', { count: ap.total }), options({ clickable: true }));
    }
  }
}

// The tiles, then (« Organiser ») the tile that adds one from the catalogue.
export function tiles(doc, sources, chosen, open, organising) {
  return html`${chosen.map((id) => make(id, doc, sources, open, organising))}
    <div class="tile tile-add" role="button" tabindex="0" title="${t('home.tile_add')}">${icon('plus', 22)}<span>${t('home.tile_add')}</span></div>`;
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

export function detail(doc, endpoints, open, entityOrder) {
  if (!open) return '';
  const type = deviceTypeOf(open);
  return detailCard(doc, endpoints, open, { picture: picture(open), deviceTile: type ? { type, name: tileName(open) } : null,
    exportable: findingRows(doc, open) !== null, entityOrder });
}

export const needsEndpoints = (ids) => ids.some((id) => deviceTypeOf(id) !== '');
