// equipment.js - every equipment of the network beside the switches. The overview has one tile per kind and a search over all of
// them (components/equipment-finder.js); each kind has its page: physical servers and storage drawn front and rear
// (components/rack.js, or the diagram of components/equipment-drawing.js), virtual machines and systems (components/system-card.js),
// UPSs (views/ups.js), access points (views/access-points.js), printers, the other devices LibreNMS follows, and one list per
// type of device the switches see. One page per machine: #/equipment/<device_id>. The addresses
// #/ups and #/access-points open their tab.
// micasama - GPL-3.0-or-later

import { html, render } from '../core/html.js';
import { t } from '../core/i18n.js';
import { load, loadOptional, DataError } from '../core/data.js';
import { link } from '../core/router.js';
import { bitRate, dateTime, duration, number, speed, time } from '../core/format.js';
import { icon, tileIcon } from '../core/icons.js';
import { brandPlate, loadBrands } from '../core/brands.js';
import { osIcon } from '../core/os-icons.js';
import { librenmsAdd, librenmsDevice } from '../core/settings.js';
import { loadUps, placeOf } from '../core/ups.js';
import { loadPoints, offline } from '../core/alerts.js';
import { PICTURES, TABS, known, levelOf, loadEquipment, machineHealth, machineLink, machineModel, machineName, otherReasons, reasonText, size, sorted, systemOf, tabsOf, toWatch } from '../core/equipment.js';
import { picture as devicePicture, tileName } from './home-tiles.js';
import { FAMILIES, KINDS, inKind, inventory, kindOf, locationOf, siteFinder } from '../core/inventory.js';
import { applyWidths, chip, empty } from '../components/ui.js';
import { alertChips, noteBadge, stateChip } from '../components/alert-notes.js';
import { bindFollowed, followedButton } from '../components/device-dialog.js';
import { mountFinder } from '../components/equipment-finder.js';
import { bindCounterPrint } from '../components/copies-paper.js';
import { partsOf } from '../core/parts.js';
import { mountPrinters } from '../components/printer-list.js';
import { pageCounter, supplies, wornParts } from '../components/printer-card.js';
import { setHeader } from '../components/header.js';
import { gauges, machineDrawing, volumeGauge } from '../components/equipment-drawing.js';
import { drawingOf, inside, isGenerated, isTower, opens } from '../components/rack.js';
import { boxDrawing, hasBox, isAccessPoint, isListed, printerDrawing } from '../components/device-drawing.js';
import { bindLinks, cables, linesOf } from '../components/machine-links.js';
import { rackDefs } from '../components/rack-parts.js';
import { dhcpScopes, guestList, meters, osDetail, osName, systemCard, systemFacts, virtualTag } from '../components/system-card.js';
import { bindPrograms, programsPart } from '../components/programs.js';
import { show as showUps } from './ups.js';
import { show as showAccessPoints } from './access-points.js';

const TAB_PICTURES = { physical: 'server', storage: 'disk', system: 'screen', ups: 'battery', wifi: 'wifi', printer: 'printer', other: 'ports' };
const kindPicture = (kind) => TAB_PICTURES[kind] || devicePicture(`device_${kind}`);
const kindName = (kind) => (TABS.includes(kind) ? t(`equipment.tab.${kind}`) : tileName(`device_${kind}`));
const roleName = (x) => x.system || t(`equipment.role.${x.role}`);
const dot = (level) => html`<i class="ups-dot ${level}"></i>`;

// ---- a machine: its name, what is to be looked at, its drawing

const osLine = (m) => (m.os ? html`<span class="rk-os" title="${osDetail(m.os)}">${osIcon(m.os.family, 15)}<b>${[osName(m.os), m.os.release].filter(Boolean).join(' ')}</b></span>` : '');

// Where a printer is: the entity of its switch, then the place set in LibreNMS or by hand; nothing when neither is known.
let siteOf = () => '';
function printerPlace(m) {
  const found = [[t('equipment.printer.entity'), siteOf(m)], [t('equipment.printer.place'), locationOf(m)]].filter(([, name]) => name);
  return found.length ? html`<p class="ups-facts pr-place">${found.map(([label, name], i) => html`${i ? ' · ' : ''}${label} <b>${name}</b>`)}</p>` : '';
}

function head(m, alone) {
  const main = m.members[0];
  const about = [m.os ? '' : systemOf(m), ...m.members.filter((x) => x.role === 'card').map((x) => t('equipment.with_card', { card: roleName(x) })), main.address, m.kind === 'printer' ? '' : locationOf(m), main.uptime_seconds && main.reachable ? t('equipment.up_for', { duration: duration(main.uptime_seconds) }) : ''].filter(Boolean);
  return html`<div class="ups-head">${brandPlate(m.brand, html`<span class="ups-icon eq-icon ${m.kind}">${tileIcon(PICTURES[m.kind] || 'server', 19)}</span>`)}<h2>${alone ? machineName(m) : html`<a href="${machineLink(m)}">${machineName(m)}</a>`}</h2>
      <span class="ups-model">${machineModel(m)}</span>${stateChip(m, machineHealth(m), 'offline')}${alertChips(m, otherReasons(m), reasonText)}${osLine(m)}</div>
    <p class="ups-facts">${about.join(' · ')} ${followedButton(m, 'modify-button')}</p>${m.kind === 'printer' ? printerPlace(m) : ''}`;
}

const worst = (list) => ['critical', 'warning', 'ok'].find((level) => list.some((x) => x.level === level)) || 'muted';

// What the drawing shows, in figures.
function pills(m) {
  const read = m.members.some((x) => x.device_id === m.hardware_from && x.reachable);
  const pill = (level, name, value) => html`<span class="rk-pill">${level ? dot(read ? level : 'muted') : ''}${name} <b>${value}</b></span>`;
  const parts = (key) => (m[key].length ? pill(worst(m[key]), t(`equipment.part.${key}`), `${number(m[key].filter((x) => x.level === 'ok').length)}/${number(m[key].length)}`) : '');
  const hottest = m.processors.filter((p) => p.temperature_c !== null).sort((a, b) => b.temperature_c - a.temperature_c)[0];
  const cards = m.ports.filter((p) => !p.aggregate);
  return html`<div class="rk-pills">${parts('disks')}${parts('supplies')}${parts('fans')}${m.modules.length ? pill(worst(m.modules), t('equipment.part.modules'), t('equipment.modules', { count: m.modules.filter((x) => x.level !== 'unknown').length })) : ''}
    ${hottest ? pill(hottest.level, t('equipment.cpu'), known(hottest.temperature_c, '°C')) : ''}${m.cpu_percent === null ? '' : pill('', t('equipment.load'), known(m.cpu_percent, '%'))}
    ${m.memory_percent === null ? '' : pill('', t('equipment.memory'), m.memory_bytes ? t('equipment.os.share', { percent: number(m.memory_percent), size: size(m.memory_bytes, 1024) }) : known(m.memory_percent, '%'))}
    ${m.power_w === null ? '' : pill('', t('equipment.power'), known(m.power_w, 'W'))}${cards.length ? pill('', t('equipment.ports'), t('equipment.ports_up', { up: number(cards.filter((p) => p.up).length), total: number(cards.length) })) : ''}</div>`;
}

function drawing(m, alone = false) {
  const draw = drawingOf(m);
  const side = (name, picture) => (picture ? html`<figure>${picture}<figcaption>${t(`equipment.side.${name}`)}${isGenerated(m) ? ` · ${t('equipment.made')}` : ''}</figcaption></figure>` : '');
  if (m.kind === 'printer') return html`<div class="pr-machine">${printerDrawing(m)}<div>${supplies(m)}</div></div>${alone ? html`${wornParts(m)}${pageCounter(m)}` : ''}`;
  if (hasBox(m)) return html`<div class="rk-views${isAccessPoint(m) ? ' small' : ''}${m.reachable ? '' : ' away'}">${boxDrawing(m)}</div>${isListed(m) ? html`<p class="note">${t('firewalls.source.netbox')}</p>` : ''}${machineDrawing(m, alone)}`;
  if (!draw) return m.detailed ? machineDrawing(m, alone) : '';
  return html`<div class="rk-views${isTower(m) ? ' tower' : ''}${m.reachable ? '' : ' away'}">${['front', 'rear'].map((name) => side(name, draw(m, name)))}</div>
    ${m.detailed ? pills(m) : ''}${alone ? '' : volumes(m, 3)}`;
}

const volumes = (m, most) => (m.volumes.length ? html`<div class="eq-gauges">${m.volumes.slice(0, most).map(volumeGauge)}</div>` : '');
const card = (m) => html`<section data-machine="${m.device_id}" class="card ups-card eq-card rk-card level-${levelOf(m.alert)}">${head(m)}${drawing(m)}${m.detailed ? '' : html`<p class="note">${t(drawingOf(m) ? 'equipment.ping_drawn' : 'equipment.ping_help')}</p>`}</section>`;

// ---- the page of one machine

function old(m) {
  return m.members.filter((x) => !x.reachable).map((x) => html`<p class="ups-old">${t(x.down_since ? 'equipment.old_since' : 'equipment.old', { name: x.name, since: dateTime(x.down_since), ago: x.down_since ? duration(Date.now() / 1000 - x.down_since) : '', time: dateTime(x.polled_at) })}</p>`);
}

function facts(m) {
  const tile = (level, name, value, help = '') => html`<div class="ups-tile ${level}"><span>${name}</span><b>${value}</b>${help ? html`<small>${help}</small>` : ''}</div>`;
  const state = (s) => tile(s.level === 'info' || s.level === 'unknown' ? '' : s.level, s.name, s.text);
  const list = [
    ...m.temperatures.map((x) => tile(x.high && x.value > x.high ? 'warning' : 'ok', x.name || t('equipment.probe'), known(x.value, '°C', 1), x.high ? t('equipment.limit', { value: number(x.high) }) : t('equipment.probe'))),
    ...m.arrays.filter((a) => a.kind === 'controller').map(state), ...m.states.map(state),
    ...(m.swap_percent === null || m.os ? [] : [tile('', t('equipment.swap'), known(m.swap_percent, '%'))]),
  ];
  return list.length ? html`<h3 class="eq-title">${t('equipment.readings')}</h3><div class="ups-tiles">${list}</div>` : '';
}

function diskTable(m) {
  if (!m.disks.length) return '';
  const cols = ['disk', 'state', 'temperature', 'endurance', 'sectors'];
  const seen = { temperature: m.disks.some((d) => d.temperature_c !== null), endurance: m.disks.some((d) => d.endurance_percent !== null), sectors: m.disks.some((d) => d.bad_sectors !== null) };
  const shown = cols.filter((c) => seen[c] !== false);
  const cell = { disk: (d) => html`<b>${d.name || '—'}</b>`, state: (d) => chip(levelOf(d.level), d.text || t('common.unknown')), temperature: (d) => known(d.temperature_c, '°C'),
    endurance: (d) => known(d.endurance_percent, '%'), sectors: (d) => (d.bad_sectors === null ? '–' : number(d.bad_sectors)) };
  return html`<h3 class="eq-title">${t('equipment.part.disks')}</h3><div class="detail-scroll"><table class="detail-table ups-table eq-disks"><thead><tr>${shown.map((c) => html`<th>${t(`equipment.col.${c}`)}</th>`)}</tr></thead>
    <tbody>${m.disks.map((d) => html`<tr class="${['warning', 'critical'].includes(d.level) ? `row-${d.level}` : ''}">${shown.map((c) => html`<td>${cell[c](d)}</td>`)}</tr>`)}</tbody></table></div>`;
}

function portTable(m) {
  if (!m.ports.length) return '';
  const cols = ['card', 'state', 'speed', 'received', 'sent', 'errors', 'mac'];
  const cell = { card: (p) => html`<b>${p.name}</b>${p.description ? html`<small class="sub">${p.description}</small>` : ''}`, state: (p) => chip(p.up ? 'ok' : 'muted', t(p.up ? 'equipment.port_up' : 'equipment.port_down')),
    speed: (p) => (p.speed_bps ? speed(p.speed_bps) : '–'), received: (p) => (p.up ? bitRate(p.in_bps) : '–'), sent: (p) => (p.up ? bitRate(p.out_bps) : '–'),
    errors: (p) => (p.errors_per_second === null ? '–' : t('equipment.per_second', { value: number(p.errors_per_second, p.errors_per_second ? 2 : 0) })), mac: (p) => html`<code>${p.mac}</code>` };
  return html`<h3 class="eq-title">${t('equipment.cards')}</h3><div class="detail-scroll"><table class="detail-table ups-table eq-disks eq-ports"><thead><tr>${cols.map((c) => html`<th>${t(`equipment.col.${c}`)}</th>`)}</tr></thead>
    <tbody>${m.ports.map((p) => html`<tr>${cols.map((c) => html`<td>${cell[c](p)}</td>`)}</tr>`)}</tbody></table></div>`;
}

// Each address of the machine, and the port where a switch sees it. Several devices behind the port: the exact socket is unknown.
function members(m, endpoints) {
  return html`<h3 class="eq-title">${t('equipment.network')}</h3><div class="eq-members">${m.members.map((x) => {
    const place = placeOf(x, endpoints);
    const external = librenmsDevice(x.device_id);
    const to = place ? link(['switch', place.switch.device_id], { port: place.port_id }) : '';
    return html`<div class="ups-net${place ? '' : ' none'}"><div class="ups-net-card"><small>${[roleName(x), x.version].filter(Boolean).join(' · ')}</small><b>${x.name}</b><small>${[x.address === x.name ? '' : x.address, x.reachable ? '' : t('equipment.health.offline')].filter(Boolean).join(' · ')}</small></div>
      ${place ? html`<span class="ups-cable${place.shared ? ' shared' : ''}"></span><div class="ups-net-port"><small>${t(place.shared ? 'equipment.through' : 'equipment.plugged')}</small><a class="port-name" href="${to}"><b>${place.port}</b></a>${place.port_description ? html` <span>${place.port_description}</span>` : ''}${place.shared ? html`<small>${t('device.behind_port', { count: number(place.shared) })}</small>` : ''}</div>
        <div class="ups-net-switch"><small>${t('common.switch')}</small><a class="ups-switch" href="${to}">${place.switch.name} →</a></div>` : html`<span class="eq-unseen">${t('equipment.unseen')}</span>`}
      ${external ? html`<a class="button ghost small" href="${external}" target="_blank" rel="noopener">LibreNMS ↗</a>` : ''}</div>`;
  })}</div>`;
}

// « Windows Server 2022 · 21H2 · build 20348 », its meters and its facts
const systemPart = (m, endpoints) => (m.os && m.detailed ? html`<div class="eq-system"><header>${osIcon(m.os.family, 30)}<div class="os-id"><b>${osName(m.os)}</b><small>${osDetail(m.os)}</small></div>${virtualTag(m.os)}</header>${meters(m)}${systemFacts(m, placeOf(m.members[0], endpoints))}</div>` : '');

function page(m, endpoints, settings) {
  const drawn = drawingOf(m);
  const lines = linesOf(m, endpoints);
  return html`<section class="card ups-card eq-card eq-alone level-${levelOf(m.alert)}">${head(m, true)}${old(m)}${m.detailed ? '' : html`<p class="note">${t(drawn ? 'equipment.ping_drawn' : 'equipment.ping_help')}</p>`}
    ${drawing(m, true)}${drawn ? html`<p class="note rk-note">${t(isGenerated(m) ? 'equipment.made_note' : 'equipment.indicative')}</p>` : ''}${lines.some((l) => l.place) ? cables(m, lines) : ''}${opens(m) ? html`<div class="rk-views eq-inside${m.reachable ? '' : ' away'}"><figure>${inside(m)}<figcaption>${t('equipment.side.inside')}</figcaption></figure></div>` : ''}${drawn && !m.os ? gauges(m, true) : ''}
    ${systemPart(m, endpoints)}${programsPart(m, settings)}${dhcpScopes(m, true)}${guestList(m)}
    ${m.volumes.length ? html`<h3 class="eq-title">${t('equipment.volumes')}</h3>${volumes(m)}` : ''}
    ${diskTable(m)}${portTable(m)}${facts(m)}${lines.some((l) => l.place) ? '' : members(m, endpoints)}
    ${m.serial || m.cpu_model ? html`<p class="ups-facts eq-foot">${[m.cpu_model, m.serial && t('equipment.serial', { serial: m.serial })].filter(Boolean).join(' · ')}</p>` : ''}</section>`;
}

// The wear parts have their own lines below: not a second time beside the drawing.
const withoutParts = (m) => (partsOf(m).length ? { ...m, consumables: m.consumables.filter((c) => ['toner', 'paper'].includes(c.kind)) } : m);

// A printer unfolded in the list: its alerts, its drawing and levels, its counters, where it is plugged.
const unfolded = (m, endpoints) => html`<p class="pl-alerts">${stateChip(m, machineHealth(m), 'offline')}${alertChips(m, otherReasons(m), reasonText)} ${followedButton(m, 'modify-button')}</p>${old(m)}${m.detailed ? html`${drawing(withoutParts(m))}${wornParts(m, true)}${pageCounter(m)}` : html`<p class="note">${t('equipment.ping_help')}</p>`}${members(m, endpoints)}`;

async function showOne(main, asked, list, endpoints) {
  const one = list.find((m) => m.members.some((x) => String(x.device_id) === asked));   // the card leads to its server
  const back = { href: link(['equipment'], one ? { kind: tabsOf(one)[0] } : {}), text: t('equipment.back') };
  const settings = one && one.programs ? await loadOptional('program_settings').catch((error) => { if (!(error instanceof DataError)) throw error; return null; }) : null;
  setHeader(one ? { title: machineName(one), subtitle: [machineModel(one), one.members[0].address, one.members[0].polled_at ? t('ups.read_at', { time: time(one.members[0].polled_at) }) : ''].filter(Boolean).join(' · '), back }
    : { title: t('nav.equipment'), subtitle: '', back });
  render(main, one ? html`${page(one, endpoints, settings)}${rackDefs}` : html`<section class="card">${empty(t('equipment.gone'))}<a class="button ghost" href="${back.href}">${back.text}</a></section>`);
  applyWidths(main);
  bindFollowed(main, () => one);
  if (one) bindCounterPrint(main, one);
  if (one) bindPrograms(main, one, list);
  return one ? bindLinks(main, () => one, endpoints) : undefined;
}

// ---- the tabs

function stats(list) {
  const count = (test) => list.filter(test).length;
  const [watch, off, ping] = [count((m) => toWatch(m) && m.reachable), count(offline), count((m) => m.reachable && !m.detailed)];
  const watts = list.filter((m) => m.reachable && m.power_w !== null).reduce((n, m) => n + m.power_w, 0);
  const cells = [[number(list.length), 'followed', ''], [number(watch), 'to_watch', watch ? 'warning' : ''], [number(off), 'offline', off ? 'warning' : ''], ...(ping ? [[number(ping), 'ping', 'info']] : []),
    ...(watts ? [[known(watts, 'W'), 'power', '']] : [])];
  return html`<div class="fw-stats">${cells.map(([value, key, level]) => html`<div class="fw-stat ${level}"><b>${value}</b><span>${t(`equipment.stat.${key}`)}</span></div>`)}</div>`;
}

function pingTable(list) {
  return html`<section class="card ups-others"><div class="ups-group off"><i></i>${t('equipment.ping_title')} <small>${number(list.length)} · ${t('equipment.ping_help')}</small></div>
    <div class="detail-scroll"><table class="detail-table ups-table off"><tbody>${list.map((m) => html`<tr data-href="${machineLink(m)}" tabindex="0"><td><span class="os-line">${m.os ? osIcon(m.os.family, 13) : ''}<b>${machineName(m)}</b></span><small class="sub">${m.os ? osName(m.os) : machineModel(m)}</small></td><td>${m.members[0].address || '—'}</td><td>${t(`equipment.kind.${m.kind}`)}</td><td>${chip(machineHealth(m).level, machineHealth(m).text)}</td></tr>`)}</tbody></table></div></section>`;
}

const group = (some, name) => (some.length ? html`<div class="${name}">${some}</div>` : '');

// The rack machines first, then the desktop ones; those LibreNMS only pings are at the end, drawn when their model is known.
function drawnList(list) {
  const rank = (m) => (!m.detailed ? 2 : isTower(m) ? 1 : 0);
  const [cards, lines] = [list.filter((m) => m.detailed || drawingOf(m)), list.filter((m) => !m.detailed && !drawingOf(m))];
  return html`${stats(list)}${group([0, 1, 2].flatMap((n) => cards.filter((m) => rank(m) === n)).map(card), 'ups-list eq-list')}${lines.length ? pingTable(lines) : ''}${rackDefs}`;
}

function systemList(list, endpoints, asked) {
  const [full, others] = [list.filter((m) => m.detailed), list.filter((m) => !m.detailed)];
  const families = [...new Map(full.filter((m) => m.os).map((m) => [m.os.family, m.os.family])).keys()].sort();
  const family = families.includes(asked) ? asked : '';
  const shown = full.filter((m) => !family || (m.os && m.os.family === family));
  const choice = (key, body, some) => html`<a class="${key === family ? 'on' : ''}" href="${link(['equipment'], { kind: 'system', os: key })}"${key === family ? html` aria-current="true"` : ''}>${body} <b>${number(some.length)}</b></a>`;
  return html`${stats(list)}${families.length > 1 ? html`<nav class="os-families" aria-label="${t('equipment.os.families')}">${choice('', t('equipment.all'), full)}${families.map((f) => choice(f, html`${osIcon(f, 15)}${t(`equipment.os.family.${f}`)}`, full.filter((m) => m.os && m.os.family === f)))}</nav>` : ''}
    ${group(shown.map((m) => systemCard(m, placeOf(m.members[0], endpoints))), 'os-list')}${others.length && !family ? pingTable(others) : ''}`;
}

// The controller in one line above the access points it drives.
function controller(m) {
  const cell = (value, text) => html`<span><b>${value}</b><small>${text}</small></span>`;
  const { wifi } = m;
  return html`<section class="card wf-control">${brandPlate(m.brand, html`<span class="ups-icon eq-icon wifi_controller">${tileIcon('wifi', 19)}</span>`)}<div><h2><a href="${machineLink(m)}">${machineName(m)}</a> <small>${t('equipment.kind.wifi_controller')} ${machineModel(m)}</small></h2><p>${stateChip(m, machineHealth(m), 'offline')} ${alertChips(m, otherReasons(m), reasonText)}</p></div>
    ${followedButton(m, 'modify-button')}${wifi && wifi.access_points !== null ? cell(number(wifi.access_points), t('equipment.access_points', { count: wifi.access_points })) : ''}${wifi && wifi.licences_total ? cell(t('equipment.licences_used', { used: number(wifi.licences_used), total: number(wifi.licences_total) }), t('equipment.licences')) : ''}
    ${m.cpu_percent === null ? '' : cell(known(m.cpu_percent, '%'), t('equipment.cpu'))}${m.memory_percent === null ? '' : cell(known(m.memory_percent, '%'), t('equipment.memory'))}</section>`;
}

// ---- the overview: what needs a look, then one tile per kind

function toLook(items) {
  const list = items.filter((x) => x.followed && !x.quiet && ['watch', 'offline'].includes(x.state)).sort((a, b) => (a.state === 'offline') - (b.state === 'offline'));
  const ignored = items.filter((x) => x.own && x.own.ignored && x.own.ignored.length);
  const quiet = ignored.length ? html`<p class="eq-quiet">${t('ignored_alerts.title_list')}${ignored.map((x) => html`<span><a href="${x.href}">${x.name}</a>${noteBadge(x.own)}</span>`)}</p>` : '';
  if (!list.length) return html`<section class="card eq-calm">${chip('ok', t('equipment.home.calm'))}${quiet}</section>`;
  return html`<section class="card eq-look"><h2>${t('equipment.home.look')} <small>${number(list.length)}</small></h2><div class="eq-look-list">${list.slice(0, 12).map((x) => html`<a href="${x.href}" class="level-${x.level}">${dot(x.level)}<span><b>${x.name || x.addresses[0]}</b><small>${[kindName(x.kind), x.stateText].join(' · ')}</small></span></a>`)}</div>
    ${list.length > 12 ? html`<a class="ups-open" href="${link(['equipment'], { state: list.some((x) => x.state === 'watch') ? 'watch' : 'offline' })}">${t('equipment.home.look_all', { count: list.length })} →</a>` : ''}${quiet}</section>`;
}

function overview({ items }, doc, firewalls) {
  const followed = items.filter((x) => x.followed).length;
  const tileOf = (kind) => {
    const list = items.filter((x) => inKind(x, kind));
    if (!list.length) return '';
    const own = list.filter((x) => x.followed);
    const [bad, watch] = [own.filter((x) => x.state === 'offline' && !x.quiet).length, own.filter((x) => x.state === 'watch').length];
    const note = [own.length ? t('equipment.home.followed', { count: own.length }) : '', bad ? t('equipment.home.offline', { count: bad }) : '', watch ? t('equipment.home.watch', { count: watch }) : ''].filter(Boolean).join(' · ') || t('equipment.home.seen');
    return html`<a class="eq-kind${bad ? ' alert' : watch ? ' alert watch' : ''}" data-kind="${kind}" href="${link(['equipment'], { kind })}"><i>${tileIcon(kindPicture(kind), 26)}</i><span><b>${number(list.length)}</b><em>${kindName(kind)}</em><small>${note}</small></span></a>`;
  };
  const page = (href, picture, n, name) => (n ? html`<a class="eq-kind" href="${href}"><i>${tileIcon(picture, 26)}</i><span><b>${number(n)}</b><em>${name}</em><small>${t('equipment.home.own_page')}</small></span></a>` : '');
  const more = { network: [page('#/', 'switch', doc.switches.length, t('equipment.home.switches')), page(link(['firewalls']), 'shield', firewalls ? firewalls.firewalls.length : 0, t('nav.firewalls'))] };
  const family = (name) => {
    const tiles = [...(more[name] || []), ...FAMILIES[name].map((k) => (k === 'firewall' && firewalls && firewalls.firewalls.length ? '' : tileOf(k)))].filter((x) => x !== '');
    return tiles.length ? html`<section class="eq-family"><h2>${t(`equipment.home.family.${name}`)}</h2><div class="eq-kinds">${tiles}</div></section>` : '';
  };
  const cells = [[items.length, 'all'], [followed, 'followed'], [items.length - followed, 'seen']];
  return html`<div class="fw-stats">${cells.map(([n, key]) => html`<div class="fw-stat"><b>${number(n)}</b><span>${t(`equipment.home.stat.${key}`)}</span></div>`)}</div>${toLook(items)}${Object.keys(FAMILIES).map(family)}`;
}

const OLD_KINDS = { server: 'physical', wifi_controller: 'wifi' };   // addresses of LibrePulse 3.1

export async function show(main, route) {
  if (route.parts[0] === 'ups' && route.parts[1]) return showUps(main, route);
  const [doc, endpoints, ups, aps, switches, firewalls] = await Promise.all([loadEquipment(), loadOptional('endpoints'), loadUps(), loadPoints(), load('switches'), loadOptional('firewalls'), loadBrands()]);
  const list = sorted(doc ? doc.equipment : []);
  siteOf = siteFinder(endpoints, switches);
  if (route.parts[0] === 'equipment' && route.parts[1]) return showOne(main, route.parts[1], list, endpoints);
  const points = aps ? aps.items : [];
  const stock = inventory({ equipment: doc, ups, points, endpoints, switches });
  const raw = route.query.get('kind') || '';
  const asked = { ups: 'ups', 'access-points': 'wifi' }[route.parts[0]] || OLD_KINDS[raw] || kindOf(raw);
  const kind = KINDS.includes(asked) ? asked : '';
  const of = Object.fromEntries(TABS.map((tab) => [tab, list.filter((m) => tabsOf(m).includes(tab))]));
  const total = (k) => stock.items.filter((x) => inKind(x, k)).length;
  const watch = (k) => ['offline', 'watch'].find((state) => stock.items.some((x) => x.followed && !x.quiet && inKind(x, k) && x.state === state));
  setHeader({ title: t('nav.equipment'), subtitle: kind ? `${kindName(kind)} · ${number(total(kind))}` : t('equipment.home.subtitle'), back: kind ? { href: link(['equipment']), text: t('equipment.back') } : true });
  if (!stock.items.length) {
    render(main, html`<section class="card">${empty(t('equipment.nothing'))}</section>`);
    return undefined;
  }

  const family = Object.keys(FAMILIES).find((f) => FAMILIES[f].includes(kind));
  const tabs = kind ? FAMILIES[family].filter((k) => k === kind || (total(k) && !(k === 'firewall' && firewalls && firewalls.firewalls.length))) : [];
  const tab = (k) => html`<a class="${k === kind ? 'on' : ''}" href="${link(['equipment'], { kind: k })}"${k === kind ? html` aria-current="page"` : ''}>${tileIcon(kindPicture(k), 18)}<span>${kindName(k)}</span><b>${number(total(k))}</b>${watch(k) ? html`<i class="rk-alert ${watch(k)}" title="${t('equipment.stat.to_watch')}"></i>` : ''}</a>`;
  const bodies = { physical: () => drawnList(of.physical), storage: () => drawnList(of.storage), system: () => systemList(of.system, endpoints, route.query.get('os')), wifi: () => of.wifi.map(controller), printer: () => html`${of.printer.some((m) => partsOf(m).length) ? html`<section class="card eq-others"><b>${t('parts.about')}</b> <a class="button ghost small" href="${link(['parts'])}">${t('parts.title')} →</a></section>` : ''}${of.printer.some((m) => m.pages) ? html`<section class="card eq-others"><b>${t('copies.about')}</b> <a class="button ghost small" href="${link(['copies'])}">${t('copies.title')} →</a></section>` : ''}<div id="printer-list"></div>`, other: () => drawnList(of.other) };
  const drawn = kind && (kind === 'ups' ? ups && ups.ups.length : kind === 'wifi' ? of.wifi.length || points.length : kind === 'printer' ? of.printer.length : TABS.includes(kind) && of[kind].some((m) => m.detailed || drawingOf(m) || kind !== 'other'));
  render(main, html`${kind ? html`<nav class="rk-tabs${tabs.length > 5 ? ' many' : ''}" aria-label="${t('nav.equipment')}"><a href="${link(['equipment'])}">${icon('organise', 18)}<span>${t('equipment.home.title')}</span></a>${tabs.map(tab)}</nav>` : ''}
    ${kind === 'switch' ? html`<section class="card eq-others"><span>${t('equipment.add_switches')}</span>${librenmsAdd() ? html`<a class="button ghost small" href="${librenmsAdd()}" target="_blank" rel="noopener">${t('who.relay.add_link')} ↗</a>` : ''}</section>` : ''}<div id="equipment-finder"></div>${endpoints && endpoints.items.length && !endpoints.items.some((d) => d.vendor) ? html`<p class="note">${t('home.devices.no_vendors')}</p>` : ''}<div id="equipment-body">${kind ? (drawn && bodies[kind] ? bodies[kind]() : '') : overview(stock, switches, firewalls)}<div id="equipment-tab"></div></div>`);
  applyWidths(main);
  const body = main.querySelector('#equipment-body');
  const below = main.querySelector('#equipment-tab');
  if (drawn && kind === 'ups') await showUps(below, { parts: ['ups'], query: route.query });
  if (drawn && kind === 'wifi' && aps) await showAccessPoints(below, { parts: ['access-points'], query: route.query });
  mountFinder(main.querySelector('#equipment-finder'), stock, { kind, kindName, always: Boolean(kind) && !drawn, query: route.query, onSearch: (on) => { body.hidden = on; } });
  if (drawn && kind === 'printer') {
    mountPrinters(main.querySelector('#printer-list'), of.printer, {
      siteOf, body: (m) => unfolded(m, endpoints), onOpen: (element, m) => bindCounterPrint(element, m),
    });
  }
  bindFollowed(body, (id) => list.find((m) => String(m.device_id) === id));
  const open = (event) => {
    const row = event.target.closest('tr[data-href]');
    if (row && !event.target.closest('a, button')) window.location.hash = row.dataset.href;
  };
  main.addEventListener('click', open);
  main.addEventListener('keydown', (event) => event.key === 'Enter' && open(event));
  // what the switches see of this kind and LibreNMS does not follow, above the machines it follows
  const others = drawn && kind !== 'ups' ? stock.items.filter((x) => inKind(x, kind) && !x.followed).length : 0;
  if (others) {
    const more = document.createElement('div');
    render(more, html`<section class="card eq-others"><b>${t('equipment.home.others', { count: others })}</b> <a class="button ghost small" href="${link(['equipment'], { kind, state: 'seen' })}">${t('equipment.home.others_show')} →</a></section>`);
    body.prepend(...more.childNodes);
  }
  return bindLinks(body, (element) => {
    const box = element.closest('[data-machine]');
    return box && list.find((m) => String(m.device_id) === box.dataset.machine);
  }, endpoints);
}
