// equipment.js - every equipment of the network beside the switches, on one page: a search, the states as tiles, the menu of the types
// and the list (components/equipment-finder.js), one line each, unfolded by a click: physical servers and storage drawn front and rear
// (components/rack.js, or the diagram of components/equipment-drawing.js), virtual machines and systems (components/system-card.js), UPSs
// (views/ups.js), access points (components/point-rows.js), printers, the other devices LibreNMS follows, and what only the switches
// see (components/seen-rows.js). One page per machine: #/equipment/<device_id>. #/ups and #/access-points ask for their type.
// micasama - GPL-3.0-or-later

import { html, render } from '../core/html.js';
import { t } from '../core/i18n.js';
import { load, loadOptional, DataError } from '../core/data.js';
import { link } from '../core/router.js';
import { bitRate, dateTime, duration, number, speed, time } from '../core/format.js';
import { tileIcon } from '../core/icons.js';
import { brandPlate, loadBrands } from '../core/brands.js';
import { osIcon } from '../core/os-icons.js';
import { librenmsDevice } from '../core/settings.js';
import { loadUps, placeOf } from '../core/ups.js';
import { loadPoints } from '../core/alerts.js';
import { PICTURES, TABS, known, levelOf, loadEquipment, machineHealth, machineModel, machineName, otherReasons, reasonText, size, sorted, systemOf, tabsOf } from '../core/equipment.js';
import { picture as devicePicture, tileName } from './home-tiles.js';
import { KINDS, inventory, kindOf, locationOf, siteFinder } from '../core/inventory.js';
import { applyWidths, chip, empty } from '../components/ui.js';
import { alertChips, stateChip } from '../components/alert-notes.js';
import { bindFollowed, followedButton } from '../components/device-dialog.js';
import { mountFinder } from '../components/equipment-finder.js';
import { bindCounterPrint } from '../components/copies-paper.js';
import { partLevel, partsOf } from '../core/parts.js';
import { tile } from '../components/tiles.js';
import { actionBar, bindActions, rowActions } from '../components/equipment-actions.js';
import { machineFilters, machineLabel, machineLegend, machineRow, powerNote } from '../components/machine-list.js';
import { pointFilters, pointRow, unfoldedPoint } from '../components/point-rows.js';
import { printerFilters, printerLegend, printerRow } from '../components/printer-list.js';
import { fillSeen, seenLegend, seenRow, unfoldedSeen } from '../components/seen-rows.js';
import { runtimeNote, upsFilters, upsLegend, upsRow } from '../components/ups-rows.js';
import { pageCounter, supplies, wornParts } from '../components/printer-card.js';
import { setHeader } from '../components/header.js';
import { gauges, machineDrawing, volumeGauge } from '../components/equipment-drawing.js';
import { drawingOf, inside, isGenerated, isTower, opens } from '../components/rack.js';
import { boxDrawing, hasBox, isAccessPoint, isListed, printerDrawing } from '../components/device-drawing.js';
import { bindLinks, cables, linesOf } from '../components/machine-links.js';
import { rackDefs } from '../components/rack-parts.js';
import { dhcpScopes, guestList, meters, osDetail, osName, systemBody, systemFacts, virtualTag } from '../components/system-card.js';
import { bindPrograms, programsPart } from '../components/programs.js';
import { placesOf, show as showUps, unfoldedUps } from './ups.js';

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

function about(m) {
  const main = m.members[0];
  return [m.os ? '' : systemOf(m), ...m.members.filter((x) => x.role === 'card').map((x) => t('equipment.with_card', { card: roleName(x) })), main.address, m.kind === 'printer' ? '' : locationOf(m), main.uptime_seconds && main.reachable ? t('equipment.up_for', { duration: duration(main.uptime_seconds) }) : ''].filter(Boolean);
}

function head(m) {
  return html`<div class="ups-head">${brandPlate(m.brand, html`<span class="ups-icon eq-icon ${m.kind}">${tileIcon(PICTURES[m.kind] || 'server', 19)}</span>`)}<h2>${machineName(m)}</h2>
      <span class="ups-model">${machineModel(m)}</span>${stateChip(m, machineHealth(m), 'offline')}${alertChips(m, otherReasons(m), reasonText)}${osLine(m)}</div>
    <p class="ups-facts">${about(m).join(' · ')} ${followedButton(m, 'modify-button')}</p>${m.kind === 'printer' ? printerPlace(m) : ''}`;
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
  return html`<section class="card ups-card eq-card eq-alone level-${levelOf(m.alert)}">${head(m)}${old(m)}${m.detailed ? '' : html`<p class="note">${t(drawn ? 'equipment.ping_drawn' : 'equipment.ping_help')}</p>`}
    ${drawing(m, true)}${drawn ? html`<p class="note rk-note">${t(isGenerated(m) ? 'equipment.made_note' : 'equipment.indicative')}</p>` : ''}${lines.some((l) => l.place) ? cables(m, lines) : ''}${opens(m) ? html`<div class="rk-views eq-inside${m.reachable ? '' : ' away'}"><figure>${inside(m)}<figcaption>${t('equipment.side.inside')}</figcaption></figure></div>` : ''}${drawn && !m.os ? gauges(m, true) : ''}
    ${systemPart(m, endpoints)}${programsPart(m, settings)}${dhcpScopes(m, true)}${guestList(m)}
    ${m.volumes.length ? html`<h3 class="eq-title">${t('equipment.volumes')}</h3>${volumes(m)}` : ''}
    ${diskTable(m)}${portTable(m)}${facts(m)}${lines.some((l) => l.place) ? '' : members(m, endpoints)}
    ${m.serial || m.cpu_model ? html`<p class="ups-facts eq-foot">${[m.cpu_model, m.serial && t('equipment.serial', { serial: m.serial })].filter(Boolean).join(' · ')}</p>` : ''}</section>`;
}

// The wear parts have their own lines below: not a second time beside the drawing.
const withoutParts = (m) => (partsOf(m).length ? { ...m, consumables: m.consumables.filter((c) => ['toner', 'paper'].includes(c.kind)) } : m);

// Unfolded in the list: its alerts, its drawing and levels, where it is plugged.
const alerts = (m) => html`<p class="pl-alerts">${stateChip(m, machineHealth(m), 'offline')}${alertChips(m, otherReasons(m), reasonText)}</p>${old(m)}`;
const unfoldedPrinter = (m, endpoints) => html`${alerts(m)}${m.detailed ? html`${pageCounter(m)}${drawing(withoutParts(m))}${wornParts(m, true)}` : html`<p class="note">${t('equipment.ping_help')}</p>`}${members(m, endpoints)}`;
const unfoldedMachine = (m, endpoints) => html`${alerts(m)}<p class="ups-facts">${about(m).join(' · ')}</p>${drawing(m)}${m.detailed ? '' : html`<p class="note">${t(drawingOf(m) ? 'equipment.ping_drawn' : 'equipment.ping_help')}</p>`}${members(m, endpoints)}`;
const unfoldedSystem = (m, endpoints) => (m.detailed ? html`${alerts(m)}${m.os ? html`<p class="ups-facts">${[osName(m.os), osDetail(m.os)].filter(Boolean).join(' · ')} ${virtualTag(m.os)}</p>` : ''}${systemBody(m, placeOf(m.members[0], endpoints))}` : unfoldedMachine(m, endpoints));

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

// ---- the list

// What goes with a type: the filters over its list and what its pictures mean. Printers have two more tiles: what has to be changed,
// which filters the list, and the pages of the month, which lead to their report.
const plain = { filters: { all: () => true }, label: () => t('equipment.all'), tiles: () => '' };
const own = (filters) => Object.fromEntries(Object.entries(filters).map(([key, test]) => [key, key === 'all' ? test : (x, level) => x.followed && test(x.point || x.own, level)]));
function printerTiles(list, chosen) {
  const printers = list.filter((x) => x.own).map((x) => x.own);
  const worn = printers.flatMap(partsOf);
  const count = (level) => worn.filter((p) => partLevel(p) === level).length;
  const [bad, soon] = [count('critical'), count('warning')];
  const counted = printers.filter((m) => m.pages);
  const pages = counted.reduce((n, m) => n + ((m.pages.month && m.pages.month.total) || 0), 0);
  const asked = bad ? 'replace' : 'soon';
  return html`${worn.length ? tile(bad, t('equipment.shortcut.parts', { count: bad }), 'tuning', { note: soon ? t('equipment.shortcut.parts_soon', { count: soon }) : t('equipment.shortcut.parts_note'), level: bad ? 'alert' : soon ? 'warning' : 'calm',
    classes: `click${chosen === asked ? ' open' : ''}`, attributes: html` role="button" tabindex="0" data-find-line="${asked}" aria-pressed="${String(chosen === asked)}"` }) : ''}
    ${counted.length ? tile(pages, t('equipment.shortcut.copies', { count: pages }), 'load', { note: t('equipment.shortcut.copies_note'), href: link(['copies']) }) : ''}`;
}
function lookOf(kind, items) {
  const list = items.filter((x) => x.followed).map((x) => x.point || x.own);
  if (!kind) return plain;
  if (!list.length) return { ...plain, legend: seenLegend() };
  if (kind === 'printer') return { filters: own(printerFilters), label: (key) => t(`equipment.list.filter.${key}`), legend: printerLegend(), note: list.some((m) => partsOf(m).length) ? html`<a href="${link(['parts'])}">${t('equipment.list.order_parts')} →</a>` : '', tiles: (chosen) => printerTiles(items, chosen) };
  if (kind === 'ups') return { ...plain, filters: own(upsFilters), label: (key) => t(`ups.list.filter.${key}`), legend: upsLegend(), note: runtimeNote(list) };
  if (kind === 'wifi') return { ...plain, filters: own(pointFilters), label: (key) => t(`access_points.filter.${key}`) };
  return { ...plain, filters: own(machineFilters(list, kind)), label: machineLabel, legend: machineLegend(list, kind), note: powerNote(list) };
}

const OLD_KINDS = { server: 'physical', wifi_controller: 'wifi' };   // addresses of LibrePulse 3.1

export async function show(main, route) {
  if (route.parts[0] === 'ups' && route.parts[1]) return showUps(main, route);
  const [doc, endpoints, ups, aps, switches, firewalls] = await Promise.all([loadEquipment(), loadOptional('endpoints'), loadUps(), loadPoints(), load('switches'), loadOptional('firewalls'), loadBrands()]);
  const list = sorted(doc ? doc.equipment : []);
  siteOf = siteFinder(endpoints, switches);
  if (route.parts[0] === 'equipment' && route.parts[1]) return showOne(main, route.parts[1], list, endpoints);
  const stock = inventory({ equipment: doc, ups, points: aps ? aps.items : [], endpoints, switches });
  const raw = route.query.get('kind') || route.query.get('find') || '';
  const asked = { ups: 'ups', 'access-points': 'wifi' }[route.parts[0]] || OLD_KINDS[raw] || kindOf(raw);
  setHeader({ title: t('nav.equipment'), subtitle: t('equipment.home.subtitle'), back: true });
  if (!stock.items.length) {
    render(main, html`<section class="card">${empty(t('equipment.nothing'))}</section>`);
    return undefined;
  }
  const places = await placesOf(ups ? ups.ups : [], endpoints);
  render(main, html`${endpoints && endpoints.items.length && !endpoints.items.some((d) => d.vendor) ? html`<p class="note">${t('home.devices.no_vendors')}</p>` : ''}<div id="equipment-finder"></div>${rackDefs}`);

  const entityOf = (x) => stock.entities.get(x.entity) || '';
  const kindOfLine = (x, kind) => (x.kinds && x.kinds.includes(kind) ? kind : x.kind);   // a server is in two types: drawn as in the one that is asked
  let now = KINDS.includes(asked) ? asked : '';
  const row = (x) => {
    if (x.point) return pointRow(x.point, siteOf);
    if (!x.own) return seenRow(x, { entity: entityOf(x), picture: kindPicture(x.kind) });
    if (x.kind === 'ups') return upsRow(x.own, (u) => siteOf({ members: [u], ports: [] }));
    return x.own.kind === 'printer' ? printerRow(x.own, siteOf) : machineRow(x.own, kindOfLine(x, now), siteOf);
  };
  const inside = (x) => {
    if (x.point) return unfoldedPoint(x.point);
    if (!x.own) return unfoldedSeen(x, { entity: entityOf(x) });
    if (x.kind === 'ups') return unfoldedUps(x.own, places);
    if (x.own.kind === 'printer') return unfoldedPrinter(x.own, endpoints);
    return (kindOfLine(x, now) === 'system' ? unfoldedSystem : unfoldedMachine)(x.own, endpoints);
  };
  const walls = firewalls ? firewalls.firewalls.length : 0;   // they have their own page, where a box is counted once
  const system = route.query.get('os');   // addresses of LibrePulse 3.3
  mountFinder(main.querySelector('#equipment-finder'), stock, {
    kind: now, line: system ? `os-${system}` : route.query.get('filter') || '', kindName, query: route.query,
    look: (kind, items) => {
      now = kind;
      return lookOf(kind, items);
    },
    rows: { row, actions: rowActions, fill: fillSeen, body: (x) => html`${actionBar(x)}${inside(x)}`, onOpen: (element, x) => x.own && x.kind === 'printer' && bindCounterPrint(element, x.own) },
    browse: { kindPicture, hidden: walls ? ['firewall'] : [],
      pages: { network: [{ href: '#/', picture: 'switch', name: t('equipment.home.switches'), count: switches.switches.length }, { href: link(['firewalls']), picture: 'shield', name: t('nav.firewalls'), count: walls }] } },
  });
  const leave = [bindActions(main, (key) => stock.items.find((x) => x.key === key)),
    bindLinks(main, (element) => {
      const box = element.closest('[data-machine]');
      return box && list.find((m) => String(m.device_id) === box.dataset.machine);
    }, endpoints)];
  return () => leave.forEach((f) => f());
}
