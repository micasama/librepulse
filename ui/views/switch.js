// switch.js - one switch, laid out as in 2.10.1: header line with the state on the right, tiles (a click highlights the
// ports on the faceplate), health card, legend with the highlight buttons, drawn faceplate, table of the ports, and the
// sheet of a port sliding in from the right.
// micasama - GPL-3.0-or-later

import { html, render } from '../core/html.js';
import { t, code, language, hasKey } from '../core/i18n.js';
import { load, loadFaceplate } from '../core/data.js';
import { loadLoops, loopOnPort, loopWord, loopTodo } from '../core/loops.js';
import { loadUps } from '../core/ups.js';
import { loadEquipment } from '../core/equipment.js';
import { bitRate, speed, number, duration, shortDate } from '../core/format.js';
import { link } from '../core/router.js';
import { icon, tileIcon, deviceSymbol } from '../core/icons.js';
import { pref, setPref } from '../core/prefs.js';
import { isIgnored, toggleIgnored, powerWanted, powerWantedForModel, wantedSwitches, setPowerWanted, slowShown, setSlowVerdict, withDeskVerdicts, deskToCheck, isPortIgnored } from '../core/choices.js';
import { librenmsDevice } from '../core/settings.js';
import { downloadCsv } from '../core/csv.js';
import { accessPointChip, componentLabel, unit, chip, makeSortable, deviceName, ripple, applyWidths, deskButtonClicked, deskText, ignorePortsButton, ignorePortsClicked } from '../components/ui.js';
import { portBubble } from '../components/bubble.js';
import { setHeader } from '../components/header.js';
import { followedButton, openFollowedDialog } from '../components/device-dialog.js';
import { tile as pastelTile, countUp } from '../components/tiles.js';
import { accessPoints, faceplate, aggregateRing, ownCable, portBadge, portSummary, isFree, ALERTS, outageWatchCount } from '../components/faceplate.js';
import { aggregateOf, aggregatesCard } from '../components/aggregates.js';
import { portSheet, bindSheet } from './port-sheet.js';
import { noteEquipment, noteUps } from '../components/port-who.js';
import { family } from '../components/commands.js';
import { printReport } from '../components/report.js';
import { canWrite, request, ApiError } from '../core/api.js';

const MARKS = ['free', 'ap', 'lag', 'cp', 'er', 'au', 'l10', 'l100'];   // highlights of the faceplate, also filters of the table
const LOOP_CHIP = { probable: 'critical', possible: 'warning', held: 'muted' };
let firstDraw = true;

function tile(id, value, text, picture, { level = '', clickable = false, mark = '' } = {}) {
  const attributes = clickable ? html` data-mark="${id}" tabindex="0" role="button" aria-pressed="${mark === id}" title="${t(`switch.tile_help.${id}`)}"` : '';
  return pastelTile(value, text, picture, { level, attributes, classes: [clickable ? 'click' : '', mark === id ? 'open' : ''].filter(Boolean).join(' ') });
}

function tiles(doc, mark, freeDays) {
  const P = doc.ports.filter((p) => p.medium !== 'management');
  const up = P.filter((p) => p.oper_status === 'up').length;
  const links = P.filter((p) => p.neighbours.some((n) => n.network) && !ownCable(doc, p)).length;
  const points = P.flatMap(accessPoints);
  const pointsOffline = points.filter((a) => a.reachable === false).length;
  const pointsState = pointsOffline ? ` · ${t('switch.tile.ap_offline', { count: pointsOffline })}`
    : points.every((a) => a.reachable) ? ` · ${t('switch.tile.ap_online', { count: points.length })}` : '';
  const outages = P.reduce((n, p) => n + (p.outages_24h || 0), 0);
  const watch = P.filter(ALERTS.cp).length;
  const errors = P.filter(ALERTS.er).length;
  const busy = P.filter((p) => (p.utilisation_percent || 0) >= 70).length;
  const desk = P.filter((p) => p.desk_switch).length;
  const check = P.filter(deskToCheck).length;
  const free = P.filter((p) => isFree(p, freeDays)).length;
  const traffic = P.reduce((n, p) => n + (p.oper_status === 'up' ? (p.traffic_in_bps || 0) + (p.traffic_out_bps || 0) : 0), 0);
  const poe = P.some((p) => p.poe);
  const delivering = P.filter((p) => p.poe === 'delivering').length;
  const fault = P.filter((p) => p.poe === 'fault').length;
  // [id, number, text, picture, options]; quiet: said in the line « Rien à signaler » when the number is 0 (3.0.4)
  const all = [
    ['up', up, t('switch.tile.up', { total: P.length }), 'ports'],
    ['links', links, t('switch.tile.links', { count: links }), 'link', { quiet: true }],
    points.length && ['ap', points.length, `${t('switch.tile.ap', { count: points.length })}${pointsState}`, 'wifi', { level: pointsOffline ? 'warning' : '', clickable: true }],
    ['traffic', Math.round(traffic / 1e6), t('switch.tile.traffic'), 'load'],
    ['cp', outages, watch ? t('switch.tile.outages_watch', { count: watch }) : t('switch.tile.outages'), 'outage', { level: watch ? 'warning' : '', clickable: watch > 0, quiet: true }],
    ['er', errors, t('switch.tile.errors'), 'error', { level: 'alert', clickable: true, quiet: true }],
    ['au', busy, t('switch.tile.busy'), 'load', { level: 'warning', clickable: true, quiet: true }],
    desk && ['au', desk, deskText(desk, check), 'desk', { level: check ? 'warning' : '', clickable: check > 0 }],
    ['free', free, t('switch.tile.free', { days: freeDays }), 'free', { clickable: true, quiet: true }],
    poe && ['au', delivering, `${t('switch.tile.poe')}${fault ? ` · ${t('switch.tile.poe_fault', { count: fault })}` : ''}`, 'poe', { level: fault ? 'warning' : '', clickable: fault > 0, quiet: !fault }],
  ].filter(Boolean);
  const isQuiet = ([, value, , , options]) => !value && options?.quiet;
  const quiet = all.filter(isQuiet);
  return {
    tiles: html`${all.filter((x) => !isQuiet(x)).map(([id, value, text, picture, options]) => tile(id, value, text, picture, { ...options, mark }))}`,
    quiet: quiet.length ? html`<b>${t('switch.quiet')}</b>${quiet.map(([, , text]) => chip('ok', `0 ${text}`))}` : '',
  };
}

// Ports to watch by name, each with « Ignorer », then those ignored with « Signaler à nouveau ».
function watchLine(doc) {
  const id = doc.device.device_id;
  const P = doc.ports.filter((p) => p.medium !== 'management');
  const watch = P.filter(ALERTS.cp);
  const ignored = P.filter(isPortIgnored);
  const port = (p, off) => html`<span class="watch-port${off ? ' ignored' : ''}"><button type="button" class="watch-name" data-open-port="${p.port_id}" title="${p.description || t('switch.port_sheet')}"><b>${p.short_name || p.name}</b>${off ? '' : html` <small>${t('switch.signal.outages', { count: p.outages_24h })}</small>`}</button>${ignorePortsButton(id, [p], off)}</span>`;
  return html`${watch.length ? html`<div class="watch-line"><b>${t('home.ports_to_watch', { count: watch.length })}</b>${watch.map((p) => port(p, false))}${watch.length > 1 ? ignorePortsButton(id, watch, false, t('ignored_ports.ignore_all')) : ''}</div>` : ''}
    ${ignored.length ? html`<div class="watch-line quiet"><b>${t('ignored_ports.count', { count: ignored.length })}</b>${ignored.map((p) => port(p, true))}</div>` : ''}`;
}

// Health card (« Santé du switch »): measures, one chip per category, a message per failing component, details.
function healthMetric(label, value, max, suffix, thresholds, limit = '') {
  const level = value === null ? 'ok' : value >= thresholds[1] ? 'critical' : value >= thresholds[0] ? 'warning' : 'ok';
  const width = value === null ? 0 : Math.min(100, Math.round((value / max) * 100));
  return html`<div class="health-metric ${level}" title="${label}${limit ? ` (${t('switch.limit', { value: limit })})` : ''}"><small>${label}</small>
    <span class="health-bar"><i data-w="${width}"></i></span><b>${value === null ? '—' : `${number(value)}${suffix}`}</b></div>`;
}

// Single power supply (2.10.1): « C'est voulu » for this switch or its whole model takes the reminder away;
// a real failure is always shown.
function powerMessages(d, messages) {
  const sw = { device_id: d.device_id, model: d.model };
  if (powerWanted(sw)) {
    return html`<div class="health-message muted">${icon('status', 14)}<span>${t('switch.health.power_wanted')}${powerWantedForModel(d.model) && !wantedSwitches().includes(d.device_id) ? t('switch.health.power_wanted_model', { model: d.model }) : ''}. ${t('switch.health.power_real_failure')}</span>
      <button type="button" class="detail-button" data-power="off">${t('home.health.watch_again')}</button></div>`;
  }
  return html`${messages}
    <div class="detail-buttons health-buttons"><button type="button" class="detail-button" data-power="switch">${t('home.health.wanted')}</button>
      ${d.model ? html`<button type="button" class="detail-button" data-power="model" title="${t('switch.health.power_model_help')}">${t('switch.health.power_model', { model: d.model })}</button>` : ''}</div>`;
}

// Components that say the same thing (same category, state and value), together in one message (3.0.4).
function alike(components) {
  const groups = new Map();
  components.forEach((c) => {
    const key = [c.category, c.state, c.value, c.text].join('|');
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(c);
  });
  return [...groups.values()];
}

// « n° 1, 3, 5 » when every name is the same word and a number, else the names.
function namesOf(list) {
  const parts = list.map((c) => c.name.match(/^(.*?)(\d+)\D*$/));
  if (parts.some((m) => !m || m[1] !== parts[0][1])) return list.map((c) => `« ${c.name} »`).join(', ');
  return t('switch.health.numbers', { list: parts.map((m) => Number(m[2])).sort((a, b) => a - b).join(', ') });
}

// Two supplies per member of the stack, and exactly one of each pair in the list.
function onePerMember(list, supplies, members) {
  const pairs = new Set(list.map((c) => Math.ceil(Number((c.name.match(/\d+/) || [0])[0]) / 2)));
  return members > 1 && supplies === 2 * members && list.length === members && pairs.size === members;
}

function healthCard(doc) {
  const h = doc.health;
  const C = h.components;
  const failing = C.filter((c) => c.state === 'critical').sort((a, b) => (a.category === 'processor' ? -1 : 0) - (b.category === 'processor' ? -1 : 0));
  const warning = C.filter((c) => c.state === 'warning');
  const info = C.filter((c) => c.state === 'info');
  const overall = !doc.device.reachable ? ['muted', t('switch.health.offline')] : failing.length ? ['critical', failing.every((c) => c.category === 'temperature') ? t('switch.health.too_hot') : t('switch.health.down', { count: failing.length })]
    : warning.length ? ['warning', t('switch.health.watch')] : C.length ? ['ok', t('switch.health.good')] : ['muted', t('switch.health.no_sensor')];
  const limit = h.temperature_limit_c ? Math.round(h.temperature_limit_c) : 75;
  const groups = {};
  C.filter((c) => c.category !== 'processor' && c.category !== 'memory').forEach((c) => { (groups[c.category] = groups[c.category] || []).push(c); });
  const worst = (list) => (list.some((c) => c.state === 'critical') ? 'critical' : list.some((c) => c.state === 'warning') ? 'warning' : list.some((c) => c.state === 'info') ? 'info' : 'ok');
  const summary = (category, list) => (category === 'temperature' ? t('switch.health.max', { value: Math.round(Math.max(...list.map((c) => Number(c.value) || 0))) })
    : category === 'power_supply' || category === 'fan' ? t('switch.health.running', { ok: list.filter((c) => c.state === 'ok').length, total: list.length })
      : t('switch.health.sensors', { count: list.length }));
  const value = (c) => (c.value !== null ? `${c.value.toFixed(c.unit === 'C' || c.unit === '%' ? 0 : 1)} ${unit(c.unit)}`.trim() : c.text || '');
  const adviceKey = (c) => {
    const key = `switch.health.advice.${c.category}${c.category === 'processor' && c.state !== 'critical' ? '_warning' : ''}`;
    return hasKey(key) ? key : 'switch.health.advice.other';
  };
  const members = new Set(doc.ports.map((p) => p.member)).size;
  const message = (list) => {
    const [c] = list;
    if (c.state !== 'info') return `${code('health_category', c.category)} ${list.length > 1 ? namesOf(list) : `« ${c.name} »`} : ${value(c)} — ${t(adviceKey(c))}`;
    if (list.length === 1) return t('switch.health.single_power', { name: c.name });
    return t(onePerMember(list, groups.power_supply.length, members) ? 'switch.health.single_power_stack' : 'switch.health.single_power_many', { total: list.length, names: namesOf(list) });
  };
  const messages = (components, picture) => alike(components).map((list) => html`<div class="health-message ${list[0].state}">${icon(picture, 14)}<span>${message(list)}</span></div>`);
  return html`<section class="card appear health-card">
    <div class="health-head"><span class="health-icon">${tileIcon('health', 18)}</span><h2>${t('switch.health.title')}</h2>${chip(overall[0], overall[1])}
      <div class="health-metrics">${healthMetric(code('health_category', 'processor'), h.cpu_percent, 100, ' %', [85, 98])}
        ${healthMetric(code('health_category', 'memory'), h.memory_percent, 100, ' %', [90, 98])}
        ${healthMetric(code('health_category', 'temperature'), h.temperature_c, limit, ' °C', [limit - 10, limit], `${limit} °C`)}</div></div>
    ${Object.keys(groups).length ? html`<div class="health-cats">${Object.entries(groups).map(([category, list]) => html`<span class="health-cat ${worst(list)}"><i></i>${code('health_category', category)}<em>${summary(category, list)}</em></span>`)}</div>` : ''}
    ${!doc.device.reachable ? html`<div class="health-message muted"><span>${t('switch.health.offline_text', { time: doc.device.last_polled_at ? when(doc.device.last_polled_at) : '—' })}</span></div>` : ''}
    ${messages([...failing, ...warning], 'alert')}
    ${info.length ? powerMessages(doc.device, messages(info, 'status')) : ''}
    ${C.length ? html`<details class="health-detail"><summary>${t('switch.health.detail', { count: C.length })}</summary><div class="health-list">${C.map((c) => html`<span class="health-item ${c.state}" title="${code('health_category', c.category)} · ${code('health_state', c.state)}"><i></i>${componentLabel(c)}<em>${value(c)}</em></span>`)}</div></details>`
      : html`<div class="health-message muted"><span>${t('switch.health.none')}</span></div>`}</section>`;
}

// Buttons over the faceplate (« Repérer ») and, under it, the keys to read it (3.0.4).
function highlightBar(doc, mark, names, freeDays) {
  const P = doc.ports;
  const counts = Object.fromEntries(Object.entries(ALERTS).map(([k, test]) => [k, P.filter(test).length]));
  const slow10 = P.filter((p) => slowShown(doc.device.device_id, p) === 10).length;
  const slow100 = P.filter((p) => slowShown(doc.device.device_id, p) === 100).length;
  const button = (id, text, count) => html`<button type="button" class="filter${mark === id ? ' on' : ''}" data-mark="${id}" title="${t(`switch.mark_help.${id}`, { count: outageWatchCount() })}">${text}${count !== undefined ? html`<span class="count">${count}</span>` : ''}</button>`;
  return html`<span class="legend-title">${t('switch.legend.highlight')}</span>
    ${['cp', 'er', 'au'].filter((k) => counts[k]).map((k) => button(k, t(`switch.legend.${k}`), counts[k]))}
    ${P.some((p) => accessPoints(p).length) ? button('ap', t('switch.legend.ap'), P.flatMap(accessPoints).length) : ''}
    ${P.some((p) => p.aggregate) ? button('lag', t('switch.legend.lag'), new Set(P.map((p) => p.aggregate).filter(Boolean)).size) : ''}
    ${button('free', t('switch.legend.free'))}
    <span class="threshold" title="${t('switch.legend.threshold')}">${[30, 90].map((d) => html`<button type="button" class="${freeDays === d ? 'on' : ''}" data-days="${d}">${t('switch.legend.days', { count: d })}</button>`)}</span>
    ${slow10 ? button('l10', t('switch.legend.l10'), slow10) : ''}${slow100 ? button('l100', t('switch.legend.l100'), slow100) : ''}
    <button type="button" class="filter push${names ? ' on' : ''}" data-action="names">${t('switch.legend.names')}</button>`;
}

function readingKeys(doc) {
  const slow = doc.ports.some((p) => slowShown(doc.device.device_id, p));
  const marks = [['link', t('switch.legend.neighbour')], ['desk_check', t('switch.legend.desk')]];
  if (doc.ports.some((p) => ownCable(doc, p)?.stack)) marks.splice(1, 0, ['stack', t('switch.legend.stack')]);
  if (doc.ports.some((p) => p.poe)) marks.unshift(['poe', t('switch.legend.poe')]);
  if (doc.ports.some((p) => accessPoints(p).length)) marks.unshift(['ap', t('switch.legend.ap_mark')], ['ap_down', t('switch.legend.ap_down')]);
  return html`<span class="legend-title">${t('switch.legend.read')}</span>
    ${[['s100', '10/100M'], ['s1g', '1G'], ['s10g', '10G'], ['s25g', t('switch.legend.25g')], ['off', t('switch.legend.off')], ['disabled', t('switch.legend.disabled')]]
    .map(([c, text]) => html`<span><i class="sw-${c}"></i>${text}</span>`)}
    ${slow ? html`<span><i class="sw-slow10"></i>10 Mb/s</span><span><i class="sw-slow100"></i>${t('switch.legend.slow100')}</span>` : ''}
    <span><i class="sw-errors"></i>${t('switch.legend.errors')}</span><span>${t('switch.legend.activity')}</span>${marks.map(([kind, text]) => html`<span><svg class="badge-swatch" width="16" height="16">${portBadge(kind, 8, 8)}</svg>${text}</span>`)}
    ${[true, false].filter((on) => doc.ports.some((p) => p.aggregate && (p.oper_status === 'up') === on))
    .map((on) => html`<span><svg class="badge-swatch" width="18" height="18">${aggregateRing(3, 3, 12, 12, on)}</svg>${t(on ? 'switch.legend.lag_mark' : 'switch.legend.lag_off')}</span>`)}`;
}

const SPEED_SWATCH = (p) => (p.admin_status === 'down' ? 'disabled' : p.oper_status !== 'up' ? 'off'
  : ({ 10: 's100', 100: 's100', 1000: 's1g', 10000: 's10g' }[Math.round((p.speed_bps || 0) / 1e6)] || ((p.speed_bps || 0) > 1e10 ? 's25g' : (p.speed_bps || 0) >= 1e9 ? 's1g' : 's100')));

function searchText(p, aggregate) {
  return [p.name, p.short_name, p.description, aggregate ? aggregate.name : '', ...p.vlans.map((v) => v.vlan), ...p.neighbours.map((n) => n.name), ...accessPoints(p).map((a) => a.name),
    ...p.devices.flatMap((d) => [d.name, d.ip, d.mac, d.dns_name, d.vendor, code('device_type', d.type)])].join(' ').toLowerCase();
}

// 45 jours, 4 mois, plus d'un an... as in 2.10.1
function age(seconds) {
  const days = Math.floor((seconds || 0) / 86400);
  return days < 1 ? t('switch.idle_less_day') : days < 60 ? t('switch.idle_days', { count: days }) : days < 365 ? t('switch.idle_months', { count: Math.floor(days / 30) })
    : days < 730 ? t('switch.idle_year') : t('switch.idle_years', { count: Math.floor(days / 365) });
}

const idleText = (p) => (p.idle_since_restart ? t('switch.idle_restart', { age: age(p.idle_seconds) }) : p.never_up ? t('switch.never_up') : age(p.idle_seconds));
const idleHelp = (p) => (p.idle_since_restart ? t('switch.idle_restart_help', { age: age(p.idle_seconds) })
  : p.never_up ? t('switch.idle_never_help', { age: age(p.idle_seconds) }) : t('switch.idle_help', { age: age(p.idle_seconds) }));

// State of a port in the table (3.0.3): active in green, inactive (down for less than the threshold) in red, free
// (down for the threshold or more, as the « ports libres » tile) in cyan with how long, disabled by the admin in grey.
export function stateChip(p, freeDays) {
  if (p.admin_status === 'down') return chip('muted', t('switch.state.disabled'), t('switch.state_help.disabled'));
  if (p.oper_status === 'up') return chip('ok', t('switch.state.up'));
  if (isFree(p, freeDays)) return chip('free', `${t('switch.signal.free')} · ${idleText(p)}`, idleHelp(p));
  return chip('critical', t('switch.state.down'), p.idle_seconds ? t('switch.state_help.down', { age: age(p.idle_seconds) }) : '');
}

// Neighbours of a port, an access point under the name it has in « Bornes Wi-Fi ».
const neighbourNames = (doc, p) => [...accessPoints(p), ...p.neighbours.filter((n) => !n.access_point)].map((x) => (x.device_id === doc.device.device_id ? ownCable(doc, p)?.text : '') || x.name);

function portRows(doc, ports, freeDays, loopOf) {
  return ports.map((p) => {
    const up = p.oper_status === 'up';
    const load = Math.min(100, Math.round(p.utilisation_percent || 0));
    const native = p.vlans.find((v) => !v.tagged);
    const points = accessPoints(p);
    const offline = points.filter((a) => a.reachable === false).length;
    const loop = loopOf(p);
    const signals = [loop ? chip(LOOP_CHIP[loop.level], t('switch.signal.loop'), `${loopWord(loop)} · ${loopTodo(loop)}`) : '', points.length ? accessPointChip({ total: points.length, offline }, points.length === 1 && !offline ? t('switch.signal.ap') : '') : '',
      ALERTS.er(p) ? chip('critical', t('switch.signal.errors')) : '', p.outages_24h ? chip('warning', t('switch.signal.outages', { count: p.outages_24h })) : '',
      load >= 70 ? chip('warning', t('switch.signal.busy')) : '', p.desk_switch ? (deskToCheck(p) ? chip('warning', t('switch.signal.desk')) : chip('info', t('switch.signal.desk_confirmed'))) : '',
      p.poe === 'delivering' ? chip('warning', '⚡ PoE', t('switch.poe_help')) : p.poe === 'fault' ? chip('critical', t('switch.signal.poe_fault')) : ''];
    return html`<tr data-port="${p.port_id}" data-search="${searchText(p, aggregateOf(doc, p))}">
      <td class="nowrap" data-value="${p.member * 10000 + (p.number || 0)}" title="${p.name}"><span class="port-swatch sw-${SPEED_SWATCH(p)}"></span><b>${p.short_name || p.name}</b></td>
      <td class="nowrap" title="${p.description}">${p.description}</td>
      <td>${stateChip(p, freeDays)}</td>
      <td class="nowrap" data-value="${up ? p.speed_bps || 0 : 0}">${up ? speed(p.speed_bps) : ''}</td>
      <td class="nowrap" data-value="${up ? p.traffic_in_bps || 0 : 0}">${up ? bitRate(p.traffic_in_bps) : ''}</td>
      <td class="nowrap" data-value="${up ? p.traffic_out_bps || 0 : 0}">${up ? bitRate(p.traffic_out_bps) : ''}</td>
      <td class="nowrap" data-value="${up ? load : -1}">${up ? html`<span class="gauge"><i data-w="${load}" class="g-${load >= 90 ? 'critical' : load >= 70 ? 'warning' : 'ok'}"></i></span>${load} %` : ''}</td>
      <td>${native ? native.vlan : ''}</td>
      <td class="nowrap" title="${neighbourNames(doc, p).join(', ')}">${neighbourNames(doc, p).map((name, i) => html`${i ? html`<br>` : ''}${name}`)}</td>
      <td>${p.devices.length ? html`${p.devices.slice(0, 2).map((d, i) => html`${i ? html`<br>` : ''}${d.present === false ? html`<span class="muted-text" title="${t('who.gone', { date: shortDate(d.last_seen) })}">${deviceSymbol(d.type)} ${deviceName(d)}</span>` : html`${deviceSymbol(d.type)} ${deviceName(d)}`}`)}${p.devices.length > 2 ? html`<br><span class="muted-text">+${p.devices.length - 2}</span>` : ''}` : p.mac_count || ''}</td>
      <td class="signals">${signals}</td></tr>`;
  });
}

function exportPorts(doc) {
  const header = [t('common.port'), t('port.status'), t('common.description'), t('port.vlans'), t('port.speed'), 'PoE', t('port.outages'), t('aggregates.one'),
    t('device.name'), t('device.address'), 'MAC', t('device.type')];
  const rows = [];
  for (const p of doc.ports) {
    const base = [p.short_name || p.name, code('oper_status', p.oper_status), p.description, p.vlans.map((v) => v.vlan).join(' '),
      p.oper_status === 'up' ? speed(p.speed_bps) : '', p.poe ? code('poe', p.poe) : '', p.outages_24h, aggregateOf(doc, p)?.name || ''];
    if (!p.devices.length) rows.push([...base, neighbourNames(doc, p).join(' '), '', '', '']);
    p.devices.forEach((d) => rows.push([...base, deviceName(d), d.ip || '', d.mac, code('device_type', d.type)]));
  }
  downloadCsv(`${doc.device.name}-ports.csv`, header, rows);
}

function headerOf(doc) {
  const d = doc.device;
  const commands = family(d);
  const first = doc.ports.find((p) => p.medium !== 'management');
  const example = first ? { name: first.name, native: (first.vlans.find((v) => !v.tagged) || {}).vlan } : null;
  const external = librenmsDevice(d.device_id);
  const subtitle = html`${[d.model, d.hostname, d.location, d.version ? t('switch.version', { version: d.version }) : ''].filter(Boolean).join(' · ')}
    ${external ? html` · <a href="${external}" target="_blank" rel="noopener">${t('switch.librenms_sheet')} ↗</a>` : ''}`;
  const actions = html`${commands ? html`<button type="button" class="header-button secondary" data-commands="${commands}" data-switch="${d.name}" data-port="${example ? example.name : ''}" data-vlan="${example && example.native ? example.native : ''}" title="${t('commands.button_help')}">${icon('book', 13)}<span>${t('commands.button')}</span></button>` : ''}
    ${followedButton(d, 'header-button secondary')}
    ${canWrite() ? html`<button type="button" class="header-button secondary" data-action="mac_refresh" data-device="${d.device_id}" title="${t('switch.mac_refresh_help')}">${icon('refresh', 13)}<span>${t('switch.mac_refresh_short')}</span></button>` : ''}
    <button type="button" class="header-button" data-action="report" title="${t('report.button_help')}">${icon('print', 13)}<span>${t('report.button')}</span></button>
    <button type="button" class="header-button secondary" data-action="export" title="${t('switch.export_help')}">${icon('download', 13)}<span>${t('switch.export')}</span></button>`;
  const polled = d.last_polled_at ? new Intl.DateTimeFormat(language(), { hour: '2-digit', minute: '2-digit' }).format(new Date(d.last_polled_at * 1000)) : '—';
  const old = d.last_polled_at ? (Date.now() / 1000 - d.last_polled_at) / 60 > 15 : true;
  const mac = d.mac_table_read_at ? new Intl.DateTimeFormat(language(), { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(d.mac_table_read_at * 1000)) : '—';
  const ignored = isIgnored(d);
  const status = html`${d.reachable ? chip('ok', t('switch.reachable')) : chip(ignored ? 'muted' : 'critical', `${t('switch.unreachable')}${d.status_reason ? ` ${d.status_reason}` : ''}`)}
    ${!d.reachable || ignored ? html`<button type="button" class="detail-button" data-ignore="${d.device_id}" title="${t('switch.ignore_help')}">${ignored ? t('home.alert_again') : t('home.ignore')}</button>` : ''}
    <div class="header-line">${t('switch.polled_at', { time: polled })}${old ? html` ${chip('warning', t('switch.old'))}` : ''}${d.uptime_seconds !== null ? ` · ${t('switch.in_service', { value: duration(d.uptime_seconds) })}` : ''}</div>
    <div class="header-line">${t('switch.mac_read', { date: mac })}</div>`;
  const compact = { level: d.reachable ? 'ok' : ignored ? 'muted' : 'critical',
    text: html`<b>${d.reachable ? t('switch.reachable') : t('switch.unreachable')}</b> · ${t('header.polled', { time: polled })}`,
    late: d.reachable && old ? t('header.polled_old') : '' };
  setHeader({ title: d.name, subtitle, status, compact, back: true, actions });
}

// When the switch is unreachable (3.0.3, choice A): a red banner over the page, everything under it dimmed, as what
// is shown is the last successful reading of LibreNMS, not the present.
function when(seconds) {
  const date = new Date(seconds * 1000);
  const today = new Date().toDateString() === date.toDateString();
  return new Intl.DateTimeFormat(language(), today ? { hour: '2-digit', minute: '2-digit' }
    : { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(date);
}

function offlineBanner(d) {
  if (d.reachable) return '';
  const external = librenmsDevice(d.device_id);
  const at = d.last_polled_at;
  const ago = at ? duration(Math.max(60, Math.round(Date.now() / 1000 - at))) : '';
  return html`<section class="offline-banner appear" role="alert"><span class="offline-mark">!</span>
    <div><strong>${at ? t('switch.offline.title', { time: when(at), ago }) : t('switch.offline.title_unknown')}</strong>
      <p>${t('switch.offline.text')}${d.status_reason ? ` (${d.status_reason})` : ''}. ${at ? t('switch.offline.data', { time: when(at) }) : ''}</p></div>
    <div class="offline-actions">${external ? html`<a class="detail-button" href="${external}" target="_blank" rel="noopener">${t('switch.offline.open')} ↗</a>` : ''}
      <button type="button" class="detail-button" data-ignore="${d.device_id}" title="${t('switch.ignore_help')}">${isIgnored(d) ? t('home.alert_again') : t('home.ignore')}</button></div></section>`;
}


export async function show(main, route) {
  const id = Number.parseInt(route.parts[1], 10);
  const list = await load('switches');
  const summary = list.switches.find((s) => s.device_id === id);
  if (!summary) {   // an address of a device that LibrePulse does not follow (or no longer): no faceplate to show
    render(main, html`<div class="error-box" role="alert"><strong>${t('errors.not_followed', { id: route.parts[1] || '' })}</strong>
      <p>${t('errors.not_followed_help')}</p><a href="#/">${t('nav.home')}</a></div>`);
    return undefined;
  }
  const read = await loadFaceplate(summary.path);
  let doc = withDeskVerdicts(read);
  const [loops, ups, equipment] = await Promise.all([loadLoops(), loadUps(), loadEquipment()]);
  noteUps(ups);
  noteEquipment(equipment);
  const loopOf = (p) => loopOnPort(loops, p.port_id);
  // links to a neighbour only when LibrePulse follows it (an access point known to LibreNMS has no faceplate)
  const followed = new Set(list.switches.map((s) => s.device_id));
  const switchLink = (deviceId) => (followed.has(deviceId) ? link(['switch', deviceId]) : null);
  let selected = Number.parseInt(route.query.get('port'), 10);
  // a link may lead to an aggregate (VLANs, devices seen behind it), which has no socket: its first member is shown
  const aggregate = (doc.aggregates || []).find((a) => a.port_id === selected);
  if (aggregate && aggregate.ports.length) [selected] = aggregate.ports;
  if (!doc.ports.some((p) => p.port_id === selected)) selected = null;
  let mark = MARKS.includes(route.query.get('mark')) ? route.query.get('mark') : '';
  let names = false;
  let freeDays = pref('free_days') === 90 ? 90 : 30;
  const filters = new Set(mark ? [mark] : []);
  const FILTERS = {
    up: (p) => p.oper_status === 'up',
    neighbours: (p) => p.neighbours.length > 0,
    ap: (p) => accessPoints(p).length > 0,
    lag: (p) => Boolean(p.aggregate),
    cp: ALERTS.cp, er: ALERTS.er, au: ALERTS.au,
    free: (p) => isFree(p, freeDays),
    poe: (p) => p.poe === 'delivering',
    l10: (p) => slowShown(id, p) === 10,
    l100: (p) => slowShown(id, p) === 100,
  };

  headerOf(doc);
  const offline = !doc.device.reachable;
  main.classList.toggle('switch-offline', offline);
  const lastKnown = offline && doc.device.last_polled_at ? when(doc.device.last_polled_at) : '';
  render(main, html`${offlineBanner(doc.device)}<div class="tiles" id="switch-tiles"></div><div class="quiet-line" id="switch-quiet"></div><div id="switch-watch"></div>
    ${offline ? html`<div class="offline-note">${t('switch.offline.tiles', { time: lastKnown || '—' })}</div>` : ''}
    <div id="health">${healthCard(doc)}</div>
    <section class="card appear"><div class="legend" id="legend"></div>
      ${offline ? html`<div class="offline-tag">${t('switch.offline.last_state', { time: lastKnown || '—' })}</div>` : ''}<div class="faceplates" id="faceplates"></div>
      <div class="legend legend-keys">${readingKeys(doc)}</div>
      <div class="note">${t('switch.faceplate_help')}</div></section>
    ${aggregatesCard(doc)}
    <section class="card appear delay-table">
      <div class="toolbar"><div class="field">${icon('search', 14)}<input type="search" id="port-search" autocomplete="off" placeholder="${t('switch.port_search')}" aria-label="${t('switch.port_search')}"></div>
        <span id="port-filters">${['up', 'neighbours', ...(doc.ports.some((p) => accessPoints(p).length) ? ['ap'] : []), ...(doc.ports.some((p) => p.aggregate) ? ['lag'] : []), 'cp', 'er', 'au', 'free', 'poe'].map((f) => html`<button type="button" class="filter" data-filter="${f}" title="${t(`switch.filter_help.${f}`)}">${t(`switch.filter.${f}`)}</button>`)}</span></div>
      <div class="table-wrap ports-wrap"><table class="data ports" id="ports">
        <colgroup><col class="c-port"><col class="c-desc"><col class="c-state"><col class="c-speed"><col class="c-rate"><col class="c-rate"><col class="c-use"><col class="c-vlan"><col class="c-neighbour"><col class="c-devices"><col class="c-signals"></colgroup><thead><tr>
        <th data-sort="number">${t('common.port')}</th><th data-sort="text">${t('common.description')}</th><th data-sort="text">${t('port.status')}</th>
        <th data-sort="number">${t('port.speed')}</th><th data-sort="number">↓ ${t('switch.in')}</th><th data-sort="number">↑ ${t('switch.out')}</th>
        <th data-sort="number">${t('switch.use')}</th><th data-sort="number">VLAN</th><th data-sort="text">${t('port.neighbour')}</th>
        <th data-sort="text">${t('switch.devices')}</th><th>${t('switch.signal_title')}</th></tr></thead><tbody id="port-rows"></tbody></table></div>
    </section>`);

  // sheet of a port: fixed panel sliding from the right over a veil, as in 2.10.1
  const veil = document.createElement('div');
  veil.className = 'veil';
  const panel = document.createElement('aside');
  panel.className = 'panel';
  panel.setAttribute('aria-label', t('switch.port_sheet'));
  document.body.append(veil, panel);
  const removeBubble = portBubble(main, (key) => portSummary(doc.ports.find((p) => p.port_id === Number(key)), doc, loopOnPort(loops, Number(key))));

  const drawTiles = () => {
    const shown = tiles(doc, mark, freeDays);
    render(main.querySelector('#switch-tiles'), shown.tiles);
    render(main.querySelector('#switch-quiet'), html`${shown.quiet}`);
    render(main.querySelector('#switch-watch'), watchLine(doc));
    if (firstDraw) countUp(main.querySelector('#switch-tiles'));
  };
  const drawFaceplate = () => {
    const box = main.querySelector('#faceplates');
    MARKS.forEach((m) => box.classList.toggle(`highlight-${m}`, mark === m));
    render(box, faceplate(doc, { selectedId: selected, names, freeDays, switchLink, loopOf }));
    // fits the width of the screen (3.0.3), never below 60 % of its drawn size: a scroll bar beyond
    box.querySelectorAll('svg.faceplate').forEach((svg) => { svg.style.minWidth = `${Math.round(Number(svg.getAttribute('width')) * 0.6)}px`; });
  };
  const drawLegend = () => render(main.querySelector('#legend'), highlightBar(doc, mark, names, freeDays));
  const drawRows = () => {
    render(main.querySelector('#port-rows'), html`${portRows(doc, doc.ports.filter((p) => p.medium !== 'management'), freeDays, loopOf)}`);
    applyWidths(main.querySelector('#port-rows'));
    applyFilters();
  };
  const applyFilters = () => {
    const q = main.querySelector('#port-search').value.trim().toLowerCase();
    main.querySelectorAll('#port-filters .filter').forEach((b) => b.classList.toggle('on', filters.has(b.dataset.filter)));
    main.querySelectorAll('#port-rows tr').forEach((r) => {
      const port = doc.ports.find((p) => p.port_id === Number(r.dataset.port));
      r.hidden = [...filters].some((f) => !FILTERS[f](port)) || (q !== '' && !r.dataset.search.includes(q));
      r.classList.toggle('selected', port.port_id === selected);
    });
  };
  const drawAll = () => {
    drawTiles();
    drawLegend();
    drawFaceplate();
    drawRows();
  };
  const setMark = (m) => {
    mark = mark === m ? '' : m;
    MARKS.forEach((k) => filters.delete(k));
    if (mark) filters.add(mark);
    window.history.replaceState(null, '', link(['switch', id], { port: selected, mark }));
    drawAll();
  };
  const open = (portId) => {
    selected = portId;
    const port = doc.ports.find((p) => p.port_id === portId);
    if (port) render(panel, portSheet(doc, port, switchLink, { loop: loopOf(port), threshold: loops ? loops.threshold_per_second : null }));
    panel.classList.toggle('open', Boolean(port));
    veil.classList.toggle('open', Boolean(port));
    drawFaceplate();
    applyFilters();
    window.history.replaceState(null, '', link(['switch', id], { port: port ? portId : null, mark }));
  };

  drawAll();
  applyWidths(main);
  firstDraw = false;

  const ignoreClick = (button) => {
    ignorePortsClicked(button);
    if (mark === 'cp' && !doc.ports.some(ALERTS.cp)) setMark('cp');   // nothing left to light up
    else drawAll();
    if (selected) open(selected);
  };

  main.addEventListener('click', async (event) => {
    const ignoreButton = event.target.closest('[data-ignore-ports]');
    if (ignoreButton) {
      ignoreClick(ignoreButton);
      return;
    }
    const markButton = event.target.closest('[data-mark]');
    if (markButton) {
      if (markButton.classList.contains('tile')) ripple(event, markButton);
      setMark(markButton.dataset.mark);
      return;
    }
    const member = event.target.closest('[data-open-port]');
    if (member) {
      open(Number(member.dataset.openPort));
      return;
    }
    const port = event.target.closest('g[data-port], tr[data-port]');
    if (port) {
      open(Number(port.dataset.port));
      return;
    }
    const filter = event.target.closest('[data-filter]');
    if (filter) {
      const f = filter.dataset.filter;
      if (filters.has(f)) filters.delete(f);
      else filters.add(f);
      if (MARKS.includes(f)) setMark(f);
      else applyFilters();
      return;
    }
    const days = event.target.closest('[data-days]');
    if (days) {
      freeDays = Number(days.dataset.days);
      setPref('free_days', freeDays);
      drawAll();
      return;
    }
    const power = event.target.closest('[data-power]');
    if (power) {
      const d = doc.device;
      if (power.dataset.power === 'switch') setPowerWanted('switch', [d.device_id], true);
      else if (power.dataset.power === 'model') setPowerWanted('model', [d.model], true);
      else if (wantedSwitches().includes(d.device_id)) setPowerWanted('switch', [d.device_id], false);
      else setPowerWanted('model', [d.model], false);
      render(main.querySelector('#health'), healthCard(doc));
      return;
    }
    const action = event.target.closest('[data-action]');
    if (action && action.dataset.action === 'names') {
      names = !names;
      drawLegend();
      drawFaceplate();
    }
  });
  main.addEventListener('keydown', (event) => {
    const target = event.target.closest('g[data-port], .tile[data-mark]');
    if (!target || (event.key !== 'Enter' && event.key !== ' ')) return;
    event.preventDefault();
    if (target.dataset.mark) setMark(target.dataset.mark);
    else open(Number(target.dataset.port));
  });
  main.querySelector('#port-search').addEventListener('input', (event) => {
    event.target.parentElement.classList.toggle('filled', event.target.value.trim() !== '');
    applyFilters();
  });

  // header buttons (outside main)
  const headerClick = async (event) => {
    const ignore = event.target.closest('[data-ignore]');
    if (ignore && Number(ignore.dataset.ignore) === doc.device.device_id) {
      toggleIgnored(doc.device.device_id);
      headerOf(doc);
      const banner = main.querySelector('.offline-banner');
      if (banner) {
        const fresh = document.createElement('div');
        render(fresh, offlineBanner(doc.device));
        banner.replaceWith(...fresh.childNodes);
      }
      return;
    }
    if (event.target.closest('#header-actions [data-followed]')) openFollowedDialog(doc.device);
    const button = event.target.closest('#header-actions [data-action]');
    if (!button) return;
    if (button.dataset.action === 'export') exportPorts(doc);
    if (button.dataset.action === 'report') await printReport(doc, freeDays);
    if (button.dataset.action === 'mac_refresh') {
      button.disabled = true;
      const text = button.querySelector('span');
      try {
        await request('mac_refresh', { device_ids: [Number(button.dataset.device)] });
        text.textContent = t('switch.mac_refresh_requested');
      } catch (error) {
        if (!(error instanceof ApiError)) throw error;
        text.textContent = t(`api.${error.code}`);
        button.disabled = false;
      }
    }
  };
  const close = () => open(null);
  const escape = (event) => { if (event.key === 'Escape') close(); };
  document.addEventListener('click', headerClick);
  document.addEventListener('keydown', escape);
  veil.addEventListener('click', close);
  bindSheet(panel, () => doc.ports.find((p) => p.port_id === selected), close);
  panel.addEventListener('click', (event) => {
    const ignoreButton = event.target.closest('[data-ignore-ports]');
    if (ignoreButton) ignoreClick(ignoreButton);
    const member = event.target.closest('[data-open-port]');   // another port of the same aggregate
    if (member) open(Number(member.dataset.openPort));
  });
  panel.addEventListener('click', (event) => {   // verdict on a slow port (2.10.1) or a desk switch (3.0.4): faceplate, legend and sheet follow
    const verdict = event.target.closest('[data-slow], [data-desk]');
    if (!verdict) return;
    if (verdict.dataset.desk) {
      deskButtonClicked(verdict);
      doc = withDeskVerdicts(read);
    } else {
      const [device, port, value] = verdict.dataset.slow.split('|');
      setSlowVerdict(Number(device), Number(port), value);
    }
    drawAll();
    open(selected);
  });
  makeSortable(main.querySelector('#ports'));
  if (selected) open(selected);

  return () => {
    document.removeEventListener('click', headerClick);
    document.removeEventListener('keydown', escape);
    veil.remove();
    panel.remove();
    removeBubble();
  };
}
