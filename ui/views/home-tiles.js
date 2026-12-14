// home-tiles.js - tiles (« vignettes ») of the home page, as in 2.10.1: the catalogue offered by « Organiser »
// (switches, alerts, firmwares, slow ports, lost neighbours, one tile per type of connected device), the tiles
// themselves and the detail that opens under them.
// micasama - GPL-3.0-or-later

import { html } from '../core/html.js';
import { t, code } from '../core/i18n.js';
import { link } from '../core/router.js';
import { compare } from '../core/format.js';
import { DEVICE_TYPES } from '../core/api.js';
import { icon, tileIcon } from '../core/icons.js';
import { componentLabel, chip, healthLevel, empty, deviceBadge, proofLevel } from '../components/ui.js';
import { tile as pastelTile } from '../components/tiles.js';
import { outageToWatch } from '../components/faceplate.js';
import { collect, findingsTable, findingsCsv } from './findings.js';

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
const slowRows = (doc, mbps) => collect(doc, 'slow').filter(({ f }) => f.speed_mbps === mbps);

export function freeDays(doc) {
  // threshold of the configuration, 30 or 90 days as in 2.10.1, seen through the shortest idle time listed
  const days = collect(doc, 'unused').map(({ f }) => f.idle_days);
  return days.length && Math.min(...days) >= 90 ? 90 : 30;
}

// Per model: the newest version installed in the network, and the switches behind it (2.10.1 « Firmwares »).
export function firmwares(doc) {
  const models = new Map();
  for (const sw of doc.switches) {
    if (!sw.version) continue;
    const model = sw.model || '?';
    if (!models.has(model)) models.set(model, []);
    models.get(model).push(sw);
  }
  return [...models].map(([model, list]) => {
    const versions = [...new Set(list.map((s) => s.version))].sort(compare).reverse();
    const newest = versions[0];
    return { model, list, newest, versions, late: list.filter((s) => compare(s.version, newest) < 0) };
  });
}

// One device = one MAC address; a computer with two network cards carries the same name: counted once (2.10.1).
const deviceKey = (d) => (d.name ? `n:${d.name.toLowerCase()}` : `m:${d.mac}`);
const countDevices = (list) => new Set(list.map(deviceKey)).size;
const proofText = (p) => `${code('proof_source', p.source)}${p.detail && p.source !== 'default_hostname' ? ` ${p.detail}` : ''}`;
const devicesOf = (endpoints, type) => (endpoints ? endpoints.items.filter((d) => d.type === type) : []);

// One tile: value, text, picture; clickable (data-tile) when it has something to show, as in 2.10.1.
function tile(id, value, text, { level = '', suffix = '', open = '', clickable = false, organising = false } = {}) {
  const attributes = html`${clickable ? html` data-tile="${id}" tabindex="0" role="button" aria-expanded="${String(open === id)}"` : ''} data-tile-id="${id}"${organising ? html` draggable="true"` : ''}`;
  const classes = [clickable ? 'click' : '', open === id ? 'open' : '', id === 'slow_100' ? 'tile-slow-100' : ''].filter(Boolean).join(' ');
  return pastelTile(value, text, picture(id), { level, suffix, attributes, classes,
    extra: html`<button type="button" class="tile-remove" data-remove="${id}" title="${t('home.tile_remove')}" aria-label="${t('home.tile_remove_short')}">×</button>` });
}

function make(id, doc, endpoints, open, organising) {
  const all = doc.switches;
  const sum = (fn) => all.reduce((n, sw) => n + fn(sw), 0);
  const options = (more = {}) => ({ open, organising, ...more });
  const type = deviceTypeOf(id);
  if (type) {
    const n = countDevices(devicesOf(endpoints, type));
    const name = tileName(id);
    return tile(id, n, name.charAt(0).toLowerCase() + name.slice(1), options({ clickable: n > 0 }));
  }
  switch (id) {
    case 'switches':
      return tile(id, all.length, t('home.tile.switches', { count: all.length }), options());
    case 'unreachable': {
      const n = all.filter((s) => !s.reachable).length;
      return tile(id, n, t('home.tile.unreachable', { count: n }), options({ level: n ? 'alert' : '', clickable: n > 0 }));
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
      const n = sum((s) => kindCount(s, 'unused'));
      return tile(id, n, t('home.tile.free', { count: n, days: freeDays(doc) }), options({ clickable: n > 0 }));
    }
    case 'health': {
      const down = all.filter((s) => s.health.state === 'critical').length;
      const warn = all.filter((s) => s.health.state === 'warning').length;
      const info = all.filter((s) => s.health.info > 0).length;   // reminders count even on a failing switch, as in 2.10.1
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
      return tile(id, n, t(`home.tile.${id}`), options({ clickable: n > 0 }));
    }
    case 'desk_switch': {
      const n = sum((s) => kindCount(s, 'desk_switch'));
      return tile(id, n, t('home.tile.desk_switch', { count: n }), options({ level: n ? 'warning' : '', clickable: n > 0 }));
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
export function tiles(doc, endpoints, chosen, open, organising) {
  return html`${chosen.map((id) => make(id, doc, endpoints, open, organising))}
    <div class="tile tile-add" role="button" tabindex="0" title="${t('home.tile_add')}">${icon('plus', 22)}<span>${t('home.tile_add')}</span>
      <div class="add-menu" id="tile-menu" hidden></div></div>`;
}

export function catalogueMenu(chosen) {
  const free = CATALOGUE.filter((id) => !chosen.includes(id));
  if (!free.length) return html`<div class="add-none">${t('home.tile_all_shown')}</div>`;
  return html`${free.map((id) => html`<button type="button" class="add-choice" data-add="${id}">
    <span class="add-icon">${tileIcon(picture(id), 18)}</span><span><b>${tileName(id)}</b><small>${tileDescription(id)}</small></span>
    <span class="add-plus">${t('home.tile_add_one')}</span></button>`)}`;
}

// ---- details

function switchLines(list, chips) {
  return list.length ? html`${list.map((s) => html`<a class="detail-line" href="${link(['switch', s.device_id])}">
    <b>${s.name}</b><small>${s.hostname}${s.location ? ` · ${s.location}` : ''}</small>
    <span class="detail-chips">${chips(s)}</span><span class="detail-arrow">→</span></a>`)}` : empty(t('home.nothing'));
}

function firmwareBody(doc) {
  const models = firmwares(doc).sort((a, b) => b.late.length - a.late.length || compare(a.model, b.model));
  const late = models.reduce((k, m) => k + m.late.length, 0);
  const switches = models.reduce((k, m) => k + m.list.length, 0);
  return html`<div class="detail-summary">${late ? chip('warning', t('home.firmware.to_update', { count: late })) : chip('ok', t('home.firmware.all_latest'))}
      ${chip('muted', t('home.firmware.models', { count: models.length, switches }))}<span class="detail-legend">${t('home.firmware.legend')}</span></div>
    <div class="table-wrap"><table class="data"><thead><tr><th>${t('home.firmware.model')}</th><th class="num">${t('home.firmware.switches')}</th>
      <th>${t('home.firmware.versions')}</th><th>${t('home.firmware.late')}</th></tr></thead>
    <tbody>${models.map((m) => html`<tr class="${m.late.length ? 'level-warning' : ''}"><td><b>${m.model}</b></td><td class="num">${m.list.length}</td>
      <td>${m.versions.map((v, i) => html`<span class="fw-version${i ? ' old' : ''}" title="${t(i ? 'home.firmware.older' : 'home.firmware.newest')}">${v}<small>× ${m.list.filter((s) => s.version === v).length}</small></span>`)}</td>
      <td>${m.late.length ? m.late.map((s) => html`<a class="fw-switch" href="${link(['switch', s.device_id])}" title="${s.version} → ${m.newest}">${s.name}</a>`)
    : html`<span class="muted-text">—</span>`}</td></tr>`)}</tbody></table></div>`;
}

function deviceBody(doc, endpoints, type, entityOrder) {
  const list = devicesOf(endpoints, type).sort((a, b) => compare(a.switch ? a.switch.name : '', b.switch ? b.switch.name : '') || compare(a.port, b.port));
  if (!list.length) return empty(t('home.devices.none'));
  const switches = new Map(doc.switches.map((s) => [s.device_id, s]));
  const names = new Map(doc.entities.map((e) => [e.id, e.name]));
  const byEntity = new Map();
  for (const d of list) {
    const sw = d.switch ? switches.get(d.switch.device_id) : null;
    const entity = sw ? sw.entity : '';
    byEntity.set(entity, (byEntity.get(entity) || 0) + 1);
  }
  const byLevel = new Map();
  for (const d of list) byLevel.set(d.proof_level, (byLevel.get(d.proof_level) || 0) + 1);
  const devices = countDevices(list);
  const levels = [...byLevel].map(([level, n]) => `${code('proof_level', level)} : ${n}`).join(' · ');
  return html`<div class="detail-summary">${entityOrder([...byEntity.keys()]).map((e) => chip('muted', `${names.get(e) || t('home.other_entity')} : ${byEntity.get(e)}`))}
      <span class="detail-legend">${t('home.devices.levels', { levels })}${list.length !== devices ? ` — ${t('home.devices.cards', { cards: list.length, devices })}` : ''}</span></div>
    <div class="table-wrap"><table class="data"><thead><tr><th>${tileName(`device_${type}`)}</th><th>${t('home.devices.ip_mac')}</th>
      <th>${t('home.devices.vendor_proof')}</th><th>${t('common.switch')}</th><th>${t('common.port')}</th><th></th></tr></thead>
    <tbody>${list.slice(0, 800).map((d) => {
    const where = d.switch ? link(['switch', d.switch.device_id], { port: d.port_id }) : '';
    return html`<tr><td><span class="device-cell">${deviceBadge(d.type, d.vendor, 28)}<span><b>${d.name || d.ip || d.mac}</b>${d.wifi_client ? html` ${chip('muted', t('device.wifi_client'))}` : ''}
        <small class="sub">${proofLevel(d.proof_level)}</small></span></span></td>
      <td class="nowrap">${d.ip || '—'}<small class="sub">${d.mac}</small></td><td>${d.vendor || '—'}<small class="sub">${d.proof ? proofText(d.proof) : ''}</small></td>
      <td>${d.switch ? html`<a href="${link(['switch', d.switch.device_id])}">${d.switch.name}</a>` : '—'}</td>
      <td>${where ? html`<a href="${where}"><b>${d.port}</b></a>` : d.port}${d.port_description ? html`<small class="sub">${d.port_description}</small>` : ''}</td>
      <td class="detail-arrow">${where ? html`<a href="${where}" aria-label="${t('home.devices.open_port')}">→</a>` : ''}</td></tr>`;
  })}</tbody></table></div>`;
}

const FINDING_OF = { free: 'unused', desk_switch: 'desk_switch', outages: 'outages' };

// Rows of a detail made of findings (exportable as CSV), or null.
export function findingRows(doc, open) {
  if (open === 'errors') return [...collect(doc, 'errors'), ...collect(doc, 'stale_errors')];
  if (open === 'slow_10' || open === 'slow_100') return slowRows(doc, open === 'slow_10' ? 10 : 100);
  return FINDING_OF[open] ? collect(doc, FINDING_OF[open]) : null;
}

export function exportFindings(doc, open) {
  return findingsCsv(findingRows(doc, open) || []);
}

function detailBody(doc, endpoints, open, entityOrder) {
  if (open === 'unreachable') return switchLines(doc.switches.filter((s) => !s.reachable), () => chip('critical', t('switch.unreachable')));
  if (open === 'health') {
    return switchLines(doc.switches.filter((s) => s.health.state !== 'ok' && s.health.state !== 'unknown'),
      (s) => s.health_issues.map((h) => chip(healthLevel(h.state), `${componentLabel(h)}${h.text ? ` : ${h.text}` : ''}`)));
  }
  if (open === 'lost_neighbours') {
    return switchLines(doc.switches.filter((s) => s.lost_neighbours > 0), (s) => chip('warning', t('home.lost_neighbours_chip', { count: s.lost_neighbours })));
  }
  if (open === 'firmware') return firmwareBody(doc);
  const type = deviceTypeOf(open);
  if (type) return deviceBody(doc, endpoints, type, entityOrder);
  const rows = findingRows(doc, open) || [];
  return rows.length ? findingsTable(rows, { showKind: open === 'errors' }) : empty(t('home.nothing'));
}

export function detail(doc, endpoints, open, entityOrder) {
  if (!open) return '';
  const type = deviceTypeOf(open);
  const exportable = findingRows(doc, open) !== null;
  return html`<div class="detail-card">
    <div class="detail-head"><h2>${type ? tileName(open) : t(`home.detail.${open}`)}</h2><p class="help">${type ? t('home.help.device') : t(`home.help.${open}`)}</p>
      ${exportable ? html`<button type="button" class="button small" data-action="export">${icon('download', 14)}${t('common.export_csv')}</button>` : ''}</div>
    ${detailBody(doc, endpoints, open, entityOrder)}</div>`;
}

export const needsEndpoints = (ids) => ids.some((id) => deviceTypeOf(id) !== '');
