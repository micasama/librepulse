// faceplate.js - the front of a switch drawn in SVG as in 2.10.1: chassis in the colours of its brand, copper ports in
// two rows (odd on top, even below, blocks of six), cages (SFP, QSFP...) on the right, activity lights that blink faster
// when the port is busier, neighbour labels on several levels joined to their port by a flowing dashed line.
// micasama - GPL-3.0-or-later
//
// Colours are SVG presentation attributes (fill, stroke, stop-color), allowed by the Content-Security-Policy; glows and
// animations come from classes of faceplate.css. No inline style.

import { pref } from '../core/prefs.js';
import { slowShown, slowVerdict, deskToCheck, isPortIgnored } from '../core/choices.js';
import { html } from '../core/html.js';
import { t, code } from '../core/i18n.js';
import { speed, bitRate } from '../core/format.js';
import { deviceSymbol, icon, badgePicture } from '../core/icons.js';
import { loopWord } from '../core/loops.js';
import { deviceName } from './ui.js';
import { aggregateOf, aggregateText } from './aggregates.js';

// Chassis colours by family (vendor detection table of the engine: device.family); `name` in « Paramètres > Façades ».
export const FAMILIES = {
  hpe: { name: 'HPE (Comware)', body: ['#4A5868', '#36424F', '#2A333D'], edge: '#1B232C', frame: '#56667A', text: '#F1F5F9', accent: '#01A982', label: 'HPE' },
  aruba: { name: 'Aruba', body: ['#3F4650', '#2E333A', '#23272D'], edge: '#16191D', frame: '#5A626C', text: '#FFFFFF', accent: '#FF8300', label: 'aruba' },
  procurve: { name: 'HPE ProCurve', body: ['#5E6B78', '#4A5561', '#3A434C'], edge: '#252B31', frame: '#7A8794', text: '#F8FAFC', accent: '#0096D6', label: 'ProCurve' },
  cisco: { name: 'Cisco', body: ['#3C4A57', '#2C3743', '#212A33'], edge: '#151B21', frame: '#4F6274', text: '#FFFFFF', accent: '#049FD9', label: 'cisco' },
  juniper: { name: 'Juniper', body: ['#3A4048', '#2A2F36', '#1F2328'], edge: '#121417', frame: '#555C66', text: '#FFFFFF', accent: '#84B135', label: 'JUNIPER' },
  mikrotik: { name: 'MikroTik', body: ['#4B5058', '#383C42', '#2A2D32'], edge: '#1A1C1F', frame: '#666B73', text: '#FFFFFF', accent: '#E03A3E', label: 'MikroTik' },
  ubiquiti: { name: 'Ubiquiti', body: ['#EEF1F4', '#DDE2E7', '#C9D0D7'], edge: '#9AA4AE', frame: '#B8C1CA', text: '#1F2937', accent: '#006FFF', label: 'UBIQUITI' },
  dell: { name: 'Dell', body: ['#3B4149', '#2B3037', '#20242A'], edge: '#14171A', frame: '#565D66', text: '#FFFFFF', accent: '#0076CE', label: 'DELL' },
  fortinet: { name: 'Fortinet', body: ['#3E4247', '#2D3035', '#222428'], edge: '#151618', frame: '#5A5E64', text: '#FFFFFF', accent: '#EE3124', label: 'FORTINET' },
  extreme: { name: 'Extreme', body: ['#40354F', '#30283D', '#241E2E'], edge: '#17131E', frame: '#5C5070', text: '#FFFFFF', accent: '#9B59D0', label: 'EXTREME' },
  zyxel: { name: 'Zyxel', body: ['#3D4652', '#2D343D', '#22272E'], edge: '#15191E', frame: '#58636F', text: '#FFFFFF', accent: '#00A3E0', label: 'ZYXEL' },
  netgear: { name: 'Netgear', body: ['#3A3F46', '#2B2F35', '#202328'], edge: '#141619', frame: '#565C64', text: '#FFFFFF', accent: '#7B2CBF', label: 'NETGEAR' },
  tplink: { name: 'TP-Link', body: ['#3B4047', '#2C3036', '#212429'], edge: '#141619', frame: '#575C64', text: '#FFFFFF', accent: '#4ACBD6', label: 'tp-link' },
  allied: { name: 'Allied Telesis', body: ['#394452', '#2A333E', '#1F262E'], edge: '#13181D', frame: '#54606E', text: '#FFFFFF', accent: '#1E9BD7', label: 'Allied Telesis' },
  huawei: { name: 'Huawei', body: ['#454A50', '#33373C', '#26292D'], edge: '#17191B', frame: '#5F646B', text: '#FFFFFF', accent: '#CF0A2C', label: 'HUAWEI' },
  ruckus: { name: 'Ruckus / Brocade', body: ['#3E434A', '#2E3237', '#22252A'], edge: '#151719', frame: '#595F67', text: '#FFFFFF', accent: '#F58025', label: '' },
  alcatel: { name: 'Alcatel-Lucent Enterprise', body: ['#3D4352', '#2D323E', '#22262F'], edge: '#15181E', frame: '#585F70', text: '#FFFFFF', accent: '#6E2C91', label: 'Alcatel·Lucent' },
  dlink: { name: 'D-Link', body: ['#3B4148', '#2C3036', '#212429'], edge: '#141619', frame: '#575D65', text: '#FFFFFF', accent: '#00A6B4', label: 'D-Link' },
  generic: { name: '', body: ['#4A5868', '#36424F', '#2A333D'], edge: '#1B232C', frame: '#56667A', text: '#F1F5F9', accent: '#94A3B8', label: '' },
};
// Family of a switch: the style chosen for its model in « Paramètres > Façades », else the detected one.
export function familyName(device) {
  const chosen = (pref('faceplate_styles') || {})[device.model || ''];
  return FAMILIES[chosen] ? chosen : FAMILIES[device.family] ? device.family : 'generic';
}

const BRAND_PREFIX = /^(HPE|HP|Aruba|Cisco|Juniper|Dell|MikroTik|Ubiquiti|Netgear|Zyxel|Huawei|TP-Link)\s*/i;

// Port colour by speed as in 2.10.1; the class gives the matching glow in faceplate.css.
const SPEEDS = { 10: 's100', 100: 's100', 1000: 's1g', 10000: 's10g', 25000: 's25g', 40000: 's25g', 100000: 's100g' };
const COLOURS = { s100: '#F59E0B', s1g: '#22C55E', s10g: '#3B82F6', s25g: '#A78BFA', s100g: '#C084FC' };

function speedClass(p) {
  if (p.admin_status === 'down') return ['#5B2333', 'disabled'];
  if (p.oper_status !== 'up') return ['#1E2733', 'off'];
  const mb = Math.round((p.speed_bps || 0) / 1e6);
  const name = SPEEDS[mb] || (mb > 10000 ? 's25g' : mb >= 1000 ? 's1g' : 's100');
  return [COLOURS[name], name];
}

const hasErrors = (p) => (p.errors_in_per_second || 0) + (p.errors_out_per_second || 0) > 0;
const networkNeighbour = (p) => p.neighbours.find((n) => n.network);
// Cable from the switch to itself: between two members of its stack, or a loop on one of them. null for any other port.
export function ownCable(doc, p) {
  const n = networkNeighbour(p);
  if (!n || n.device_id !== doc.device.device_id) return null;
  const end = doc.ports.find((x) => x.name === n.port || x.short_name === n.port);
  return end && end.member !== p.member ? { stack: true, text: t('faceplate.stack', { member: end.member }) }
    : { stack: false, text: t('faceplate.loop', { port: end ? end.short_name || end.name : n.port }) };
}
// Wi-Fi access points plugged into the port: never a link between switches (3.0.4).
export const accessPoints = (p) => p.access_points || [];
const accessPointDown = (p) => accessPoints(p).some((a) => a.reachable === false);
const apColours = (down) => (down ? { fill: '#FBBF24', stroke: '#92400E', text: '#451A03' } : { fill: '#22D3EE', stroke: '#0E7490', text: '#083344' });
// Port to watch for its outages, as in 2.10.1: a link, optical, 10G or flagged port (`watch`) from the first outage,
// any other port (a desk PC switched off or put to sleep) from 5, 10 (default) or 20 outages in 24 h, chosen in the detail
// of the tile « Ports qui coupent ». Never a port that someone chose to ignore. Works on ports and findings.
export const OUTAGE_THRESHOLDS = [5, 10, 20];
export const outageWatchCount = () => (OUTAGE_THRESHOLDS.includes(pref('outage_threshold')) ? pref('outage_threshold') : 10);
export const outageToWatch = (p) => p.outages_24h > 0 && !isPortIgnored(p) && (Boolean(p.watch) || p.outages_24h >= outageWatchCount());
export const isFree = (p, days) => p.oper_status !== 'up' && p.medium !== 'management' && !p.neighbours.length && (p.idle_seconds || 0) >= days * 86400;
// Highlights of 2.10.1: ports that drop (« cp »), with errors (« er »), other alerts (« au »), slow ports (« l10 », « l100 »).
export const ALERTS = {
  cp: outageToWatch,
  er: hasErrors,
  au: (p) => (p.utilisation_percent || 0) >= 70 || deskToCheck(p) || p.poe === 'fault',
};

function portClasses(p, selectedId, freeDays, deviceId) {
  const slow = slowShown(deviceId, p);
  return ['port', p.port_id === selectedId ? 'selected' : '', isFree(p, freeDays) ? 'free' : '', accessPoints(p).length ? 'ap' : '', p.aggregate ? 'lag' : '',
    ...Object.entries(ALERTS).filter(([, test]) => test(p)).map(([k]) => `a-${k}`),
    slow === 10 ? 'slow10' : slow === 100 ? 'slow100' : '', slow && slowVerdict(deviceId, p.port_id) === 'check' ? 'slow-check' : ''].filter(Boolean).join(' ');
}

// Round badges on the edge of a port (3.0.4), all in one style, also drawn in the legend: [disc, picture, its colour].
const BADGES = {
  ap: ['#22D3EE', 'wifi', '#083344'],
  ap_down: ['#FBBF24', 'wifi', '#451A03'],
  poe: ['#FDE047', 'bolt', '#422006'],
  poe_fault: ['#F87171', 'bolt', '#450A0A'],
  link: ['#2563EB', 'link', '#FFFFFF'],
  stack: ['#94A3B8', 'link', '#0F172A'],
  desk: ['#E2E8F0', 'switch', '#1E293B'],
  desk_check: ['#FDBA74', 'switch', '#431407'],
  disabled: ['#7F1D1D', 'cross', '#FECACA'],
};
export function portBadge(kind, cx, cy) {
  const [disc, picture, colour] = BADGES[kind];
  return html`<g class="badge badge-${kind}"><circle cx="${cx}" cy="${cy}" r="6.8" fill="${disc}" stroke="#0B1118" stroke-width="1.2"/><g transform="translate(${cx - 4.8},${cy - 4.8}) scale(.4)" fill="${colour}" color="${colour}">${badgePicture(picture)}</g></g>`;
}

// Pink outline of a port that belongs to an aggregate (3.0.4), also drawn in the legend; dashed when nothing is up on it.
export const aggregateRing = (x, y, w, h, up = true) => html`<rect class="lag-ring" x="${x - 1.6}" y="${y - 1.6}" width="${w + 3.2}" height="${h + 3.2}" rx="4.4" fill="none" stroke="#D946EF" stroke-width="2.6" stroke-dasharray="${up ? 'none' : '4 3'}"/>`;
// Red ring of a port in a loop (3.1), orange when it is only possible; around the number too, as wide as the port allows.
const loopRing = (p, x, y, w, h, below, options) => {
  const loop = options.loopOf(p);
  return loop && loop.level !== 'held'
    ? html`<rect class="loop-ring ${loop.level}" x="${x - 5}" y="${below ? y - 5 : y - 18}" width="${w + 10}" height="${h + 23}" rx="6"/>` : '';
};
const ring = (p, x, y, w, h) => (p.aggregate ? aggregateRing(x, y, w, h, p.oper_status === 'up') : '');

// What is at the end of the cable, one badge at most: disabled port, access point, stack cable, link, desk switch.
function endBadge(p, options) {
  if (p.admin_status === 'down') return 'disabled';
  if (accessPoints(p).length) return accessPointDown(p) ? 'ap_down' : 'ap';
  if (options.ownCable(p)?.stack) return 'stack';
  if (networkNeighbour(p)) return 'link';
  if (p.desk_switch) return deskToCheck(p) ? 'desk_check' : 'desk';
  return p.neighbours.length || p.relay ? 'link' : null;
}

// Marks on a port: activity light and load bar on the side of its number, badges on the other edge, where the two rows
// face each other: power (PoE) on the left, what is plugged on the right.
function marks(p, x, y, w, h, below, options) {
  const out = [];
  const load = p.utilisation_percent || 0;
  if (p.oper_status === 'up') {
    // activity light: blinks faster when the port is busier (2.10.1: 1.4 s down to 0.12 s)
    const step = load > 0 ? Math.min(6, Math.max(1, Math.round((1.4 - Math.max(0.12, 1.4 - load / 70)) / 0.22) + 1)) : 0;
    out.push(html`<rect class="led glow-led${step ? ` blink d-${step}` : ''}" x="${x + 3}" y="${below ? y + h - 6 : y + 3}" width="5" height="3" rx="1" fill="#A3E635"/>`);
    if (load > 0) {
      const colour = load >= 90 ? '#F87171' : load >= 70 ? '#FBBF24' : '#E2E8F0';
      out.push(html`<rect x="${x + 2}" y="${below ? y + h - 11 : y + 8}" width="${Math.max(2, ((w - 4) * Math.min(load, 100)) / 100)}" height="3" rx="1" fill="${colour}"/>`);
    }
  }
  const edge = below ? y + 1.5 : y + h - 1.5;
  if (p.poe === 'delivering' || p.poe === 'fault') out.push(portBadge(p.poe === 'fault' ? 'poe_fault' : 'poe', x + 5, edge));
  const end = endBadge(p, options);
  if (end) out.push(portBadge(end, x + w - 5, edge));
  return out;
}

function number(p, x, y, w, h, below) {
  return html`<text class="port-number" x="${x + w / 2}" y="${below ? y + h + 12 : y - 4}" text-anchor="middle">${p.number ?? p.short_name}</text>`;
}

function rj45(p, x, y, w, h, below, options) {
  const [fill, speedName] = speedClass(p);
  const errors = hasErrors(p);
  const latchY = below ? y + h - 6 : y + 1;
  return html`<g class="${portClasses(p, options.selectedId, options.freeDays, options.deviceId)}" data-port="${p.port_id}" data-key="${p.port_id}"${p.aggregate ? html` data-group="${p.aggregate}"` : ''} tabindex="0" role="button" aria-label="${p.short_name || p.name}">
    <rect class="frame${p.oper_status === 'up' ? ` glow ${speedName}` : ''}" x="${x}" y="${y}" width="${w}" height="${h}" rx="3" fill="${fill}"
      stroke="${errors ? '#F87171' : '#0B1118'}" stroke-width="${errors ? 2.4 : 1}"/>
    <rect x="${x + w / 2 - 4}" y="${latchY}" width="8" height="5" fill="#0B1118"/>${ring(p, x, y, w, h)}${loopRing(p, x, y, w, h, below, options)}${marks(p, x, y, w, h, below, options)}${number(p, x, y, w, h, below)}</g>`;
}

function cage(p, x, y, w, h, below, id, options) {
  const [fill, speedName] = speedClass(p);
  const errors = hasErrors(p);
  return html`<g class="${portClasses(p, options.selectedId, options.freeDays, options.deviceId)}" data-port="${p.port_id}" data-key="${p.port_id}"${p.aggregate ? html` data-group="${p.aggregate}"` : ''} tabindex="0" role="button" aria-label="${p.short_name || p.name}">
    <rect class="frame" x="${x}" y="${y}" width="${w}" height="${h}" rx="3" fill="url(#c${id})" stroke="${errors ? '#F87171' : '#CBD5E1'}" stroke-width="${errors ? 2.4 : 1.5}"/>
    <rect class="${p.oper_status === 'up' ? `glow ${speedName}` : ''}" x="${x + 3}" y="${y + 6}" width="${w - 6}" height="${h - 12}" rx="1.5" fill="${fill}"/>
    ${ring(p, x, y, w, h)}${loopRing(p, x, y, w, h, below, options)}${marks(p, x, y, w, h, below, options)}${number(p, x, y, w, h, below)}</g>`;
}

// Unused side of a mixed port (copper or cage): greyed, same port on click.
function mixedUnused(p, x, y, w, h, below, isCage, options) {
  const letter = p.mixed_medium === 'fiber' ? 'F' : p.mixed_medium === 'copper' ? 'C' : '?';
  return html`<g class="port mixed-unused${p.port_id === options.selectedId ? ' selected' : ''}" data-port="${p.port_id}" data-key="${p.port_id}">
    <rect class="frame" x="${x}" y="${y}" width="${w}" height="${h}" rx="3" fill="${isCage ? '#2A3441' : '#1E2733'}" stroke="#64748B" stroke-width="1"
      stroke-dasharray="${p.mixed_medium ? 'none' : '3 2'}" opacity=".75"/>
    <text x="${x + w / 2}" y="${y + h / 2 + 3.5}" text-anchor="middle" font-size="9" font-weight="700" fill="#94A3B8">${letter}</text>${number(p, x, y, w, h, below)}</g>`;
}

let measure = null;
function textWidth(text, bold = false) {
  measure = measure || document.createElement('canvas').getContext('2d');
  measure.font = `${bold ? 'bold ' : ''}11px Arial`;
  return measure.measureText(text).width;
}

const LABEL_COLOURS = {
  switch: { fill: '#1D4ED8', stroke: '#60A5FA', text: '#F8FAFC' },
  device: { fill: '#0F3D3A', stroke: '#2DD4BF', text: '#F8FAFC' },
  network: { fill: '#334155', stroke: '#64748B', text: '#F8FAFC' },
};

// Labels over (top row) and under (bottom row) the chassis: measured, never cut at the edge, on as many levels as it
// takes for none to cover another; lines first so that no label is crossed by the line of another port. Returns the
// markup and the height it takes.
const LEVEL = 19;
function labels(list, top, width, options) {
  const ends = [];   // right end of the last label of each level
  const lines = [];
  const bubbles = [];
  list.forEach(([p, x, y]) => {
    const network = networkNeighbour(p);
    const points = accessPoints(p);
    let text;
    let kind;
    let target = null;
    const own = options.ownCable(p);
    if (own) {
      text = own.text;
      kind = 'network';
    } else if (network) {
      text = network.name;
      kind = network.device_id ? 'switch' : 'network';
      target = network.device_id ? options.switchLink(network.device_id) : null;
    } else if (points.length) {
      text = t('faceplate.access_point', { name: points[0].name }) + (points.length > 1 ? ` +${points.length - 1}` : '');
      kind = 'ap';
    } else if (options.names && p.devices.length) {
      const d = p.devices[0];
      text = `${deviceSymbol(d.type)} ${deviceName(d)}${p.devices.length > 1 ? ` +${p.devices.length - 1}` : ''}`;
      kind = 'device';
    } else return;
    const shown = text.length > 48 ? `${text.slice(0, 47)}…` : text;
    const indent = kind === 'ap' ? 23 : 9;   // room for the Wi-Fi icon
    const lw = Math.ceil(textWidth(shown, kind === 'ap')) + indent + 9;
    const gx = Math.max(2, Math.min(x - 6, width - 4 - lw));
    let level = ends.findIndex((end) => gx >= end + 6);
    if (level < 0) level = ends.length;
    ends[level] = gx + lw;
    const yy = top ? -16 - level * LEVEL : 176 + level * LEVEL;
    const chosen = p.port_id === options.selectedId ? ' chosen' : '';   // its port is the selected one
    lines.push(html`<line data-label="${p.port_id}" class="${p.oper_status === 'up' ? 'flow' : ''}${chosen}" x1="${x}" y1="${y}" x2="${x}" y2="${top ? yy + 4 : yy - 13}" stroke="${p.oper_status === 'up' ? '#60A5FA' : '#64748B'}" stroke-width="1.5"/>`);
    const colours = kind === 'ap' ? apColours(accessPointDown(p)) : LABEL_COLOURS[kind];
    const bubble = html`<rect x="${gx}" y="${yy - 13}" width="${lw}" height="18" rx="9" fill="${colours.fill}" stroke="${colours.stroke}"/>
      ${kind === 'ap' ? html`<g transform="translate(${gx + 7},${yy - 10.5})" color="${colours.text}">${icon('wifi_small', 12)}</g>` : ''}
      <text x="${gx + indent}" y="${yy}" font-size="11"${kind === 'ap' ? html` font-weight="700"` : ''} fill="${colours.text}">${shown}</text>`;
    bubbles.push(html`<g class="label${chosen}" data-label="${p.port_id}">${target ? html`<a href="${target}">${bubble}</a>` : bubble}</g>`);
  });
  return { markup: html`${lines}${bubbles}`, height: 16 + ends.length * LEVEL };
}

function memberDrawing(doc, member, ports, options) {
  const device = doc.device;
  const copper = ports.filter((p) => p.medium === 'rj45');
  // combo ports: those whose medium is known, and the ports between them (medium not read yet, drawn with a dashed cage)
  const known = copper.filter((p) => p.mixed_medium && Number.isInteger(p.number)).map((p) => p.number);
  const mixed = copper.filter((p) => p.mixed_medium || (known.length && p.number >= Math.min(...known) && p.number <= Math.max(...known)));
  const cages = [...ports.filter((p) => p.medium !== 'rj45'), ...mixed.map((p) => ({ ...p, cageSide: true }))];
  const W = 30;
  const H = 26;
  const G = 12;
  const numbered = copper.filter((p) => Number.isInteger(p.number));
  const columns = Math.ceil(Math.max(numbered.length ? Math.max(...numbered.map((p) => p.number)) : 0, member.copper_ports || 0) / 2);
  const blocks = Math.ceil(columns / 6);
  const copperWidth = columns * W + Math.max(0, blocks - 1) * G;
  // cages in columns of two (one row up to two cages); each column as wide as its own cages (SFP 32, QSFP 44), a small
  // gap where the kind changes: no more wide empty columns of QSFP width under SFP cages (3.0.3)
  const cageWidthOf = (p) => (String(p.medium).startsWith('qsfp') ? 44 : 32);
  const cageCols = cages.length > 2 ? Math.ceil(cages.length / 2) : cages.length;
  const columnWidths = Array.from({ length: cageCols }, (_, c) => Math.max(...cages.filter((p, i) => (cages.length > 2 ? Math.floor(i / 2) : i) === c).map(cageWidthOf)));
  const columnX = [];
  columnWidths.reduce((x, w, c) => {
    const x1 = c && w !== columnWidths[c - 1] ? x + 10 : x;
    columnX.push(x1);
    return x1 + w + 4;
  }, 0);
  const cageWidth = cageCols ? columnX[cageCols - 1] + columnWidths[cageCols - 1] + 4 : 0;
  const x0 = 160;
  const tall = 156;
  const width = x0 + copperWidth + (cages.length ? (copperWidth ? 34 : 0) + cageWidth : 0) + 44 + (mixed.length ? 40 : 0);
  const rows = [50, 50 + H + 18];
  const above = [];
  const below = [];
  const id = `m${options.index}`;
  const family = FAMILIES[familyName(device)];
  const label = family.label || String(device.brand || '').toUpperCase();
  const light = Number.parseInt(family.body[0].slice(1, 3), 16) > 180;   // white chassis: dark texts
  const shapes = [];

  const byNumber = new Map(numbered.map((p) => [p.number, p]));
  for (let n = 1; n <= columns * 2; n += 1) {
    const c = Math.ceil(n / 2) - 1;
    const r = n % 2 ? 0 : 1;
    const x = x0 + c * W + Math.floor(c / 6) * G;
    const y = rows[r];
    const p = byNumber.get(n);
    if (!p) shapes.push(html`<rect x="${x}" y="${y}" width="${W - 4}" height="${H}" rx="2" fill="#1E2733" opacity=".45"/>`);
    else if (p.mixed_medium === 'fiber') shapes.push(mixedUnused(p, x, y, W - 4, H, r, false, options));
    else shapes.push(rj45(p, x, y, W - 4, H, r, options));
    if (p && p.mixed_medium !== 'fiber') (r ? below : above).push([p, x + (W - 4) / 2, r ? y + H + 4 : y - 4]);
  }
  const xc = x0 + copperWidth + (copperWidth ? 34 : 0);
  cages.forEach((p, i) => {
    const w = cageWidthOf(p);
    const c = cages.length > 2 ? Math.floor(i / 2) : i;
    const r = cages.length > 2 ? i % 2 : 0;
    const x = xc + columnX[c] + (columnWidths[c] - w) / 2;
    const y = cages.length > 2 ? rows[r] : rows[0] + 22;
    if (p.cageSide && p.mixed_medium !== 'fiber') {
      shapes.push(mixedUnused(p, x, y, w, H, r, true, options));
      return;
    }
    shapes.push(cage(p, x, y, w, H, r, id, options));
    (r ? below : above).push([p, x + w / 2, r ? y + H + 4 : y - 4]);
  });

  // over and under the chassis, the room that the labels take
  const upper = labels(above, true, width, options);
  const lower = labels(below, false, width, options);
  const words = String(device.model || '').replace(BRAND_PREFIX, '').split(/\s+/).filter(Boolean);
  const modelLines = [''];
  words.forEach((word) => {
    if (`${modelLines[modelLines.length - 1]} ${word}`.trim().length > 17 && modelLines.length < 2) modelLines.push('');
    modelLines[modelLines.length - 1] = `${modelLines[modelLines.length - 1]} ${word}`.trim();
  });
  let yb = 66 + modelLines.length * 13;
  const version = device.version ? `${device.os || ''} ${device.version}`.trim().slice(0, 26) : '';
  if (version) yb += 12;
  const labelSize = label.length > 9 ? 15 : label.length > 6 ? 18 : 21;
  const labelColour = light ? '#475569' : '#94A3B8';
  const legendText = (x, text) => html`<text x="${x}" y="${rows[1] + H + 30}" fill="${labelColour}" font-size="10">${text}</text>`;
  const copperNumbers = copper.filter((p) => Number.isInteger(p.number)).map((p) => p.number);
  const cageKinds = [...new Set(cages.filter((p) => !p.cageSide).map((p) => String(p.medium).toUpperCase()))].join(' / ');
  const mixedNumbers = mixed.map((p) => p.number).filter(Number.isInteger);

  return html`<svg class="faceplate${light ? ' light' : ''}" width="${width}" height="${tall + upper.height + lower.height + 6}" viewBox="0 -${upper.height} ${width} ${tall + upper.height + lower.height + 6}"
      role="group" aria-label="${t('switch.faceplate_of', { name: device.name })}${options.stacked ? ` ${t('switch.member', { member: member.member })}` : ''}">
    <defs><linearGradient id="g${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${family.body[0]}"/><stop offset=".5" stop-color="${family.body[1]}"/><stop offset="1" stop-color="${family.body[2]}"/></linearGradient>
      <linearGradient id="r${id}" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#ffffff" stop-opacity="0"/><stop offset=".5" stop-color="#ffffff" stop-opacity=".07"/><stop offset="1" stop-color="#ffffff" stop-opacity="0"/></linearGradient>
      <linearGradient id="c${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#E2E8F0"/><stop offset="1" stop-color="#94A3B8"/></linearGradient></defs>
    <rect x="2" y="2" width="${width - 4}" height="${tall}" rx="10" fill="url(#g${id})" stroke="${family.edge}" stroke-width="2"/>
    <rect x="2" y="2" width="${width - 4}" height="${tall}" rx="10" fill="url(#r${id})"/>
    <rect x="12" y="12" width="${width - 24}" height="${tall - 20}" rx="6" fill="none" stroke="${family.frame}" stroke-opacity=".6"/>
    <rect x="14" y="${tall - 3}" width="${width - 28}" height="3" rx="1.5" fill="${family.accent}" opacity=".9"/>
    ${[0, 1, 2, 3, 4, 5].map((k) => html`<rect x="${width - 30}" y="${30 + k * 16}" width="10" height="3" rx="1.5" fill="#1F2730"/>`)}
    <text x="24" y="46" fill="${family.text}" font-size="${labelSize}" font-weight="800" letter-spacing="1">${label}</text>
    <rect x="24" y="50" width="${Math.min(110, label.length * labelSize * 0.62)}" height="2.5" rx="1" fill="${family.accent}"/>
    ${modelLines.map((line, i) => html`<text x="24" y="${66 + i * 13}" fill="${family.text}" fill-opacity=".8" font-size="10.5">${line.slice(0, 20)}</text>`)}
    ${version ? html`<text x="24" y="${66 + modelLines.length * 13}" fill="${family.text}" fill-opacity=".55" font-size="9.5">${version}</text>` : ''}
    ${options.stacked ? html`<text x="24" y="${Math.min(yb, 102)}" fill="#FDE68A" font-size="11">${t('switch.member', { member: member.member })}</text>` : ''}
    ${['SYS', 'PWR'].map((name, i) => html`<circle class="${device.reachable ? 'glow-sys' : ''}" cx="30" cy="${112 + i * 16}" r="4" fill="${device.reachable ? '#22C55E' : '#64748B'}"/>
      <text x="40" y="${116 + i * 16}" fill="#94A3B8" font-size="10">${name}</text>`)}
    ${shapes}
    ${copperNumbers.length ? legendText(x0, `RJ45 ${Math.min(...copperNumbers)}-${Math.max(...copperNumbers)}`) : ''}
    ${cages.length ? legendText(xc, `${cageKinds}${mixedNumbers.length ? `${cageKinds ? ' · ' : 'SFP '}${t('faceplate.mixed')} ${Math.min(...mixedNumbers)}-${Math.max(...mixedNumbers)}` : ''}`) : ''}
    ${upper.markup}${lower.markup}</svg>`;
}

// options: selectedId, names (devices shown on the faceplate), freeDays (30 or 90), switchLink(deviceId) -> href,
// loopOf(port) -> its loop (core/loops.js) or null.
export function faceplate(doc, options = {}) {
  const ports = doc.ports.filter((p) => p.medium !== 'management');
  const members = doc.members.length ? doc.members : [{ member: 1, copper_ports: 0 }];
  const stacked = members.length > 1;
  const settings = { selectedId: null, names: false, freeDays: 30, switchLink: () => null, loopOf: () => null, ...options, deviceId: doc.device.device_id, stacked,
    ownCable: (p) => ownCable(doc, p) };
  return html`${members.map((m, index) => {
    const own = ports.filter((p) => (stacked ? p.member === m.member : true));
    return own.length || !stacked ? memberDrawing(doc, m, own, { ...settings, index }) : '';
  })}`;
}

// Summary shown in the bubble that follows the mouse over a port.
export function portSummary(p, doc, loop = null) {
  const aggregate = aggregateOf(doc, p);
  const network = networkNeighbour(p);
  const state = p.admin_status === 'down' ? t('faceplate.summary_disabled')
    : p.oper_status === 'up' ? `${t('faceplate.summary_up')} · ${speed(p.speed_bps)} ${p.duplex || ''}` : t('faceplate.summary_down');
  return html`<b>${p.short_name || p.name}</b>${p.description ? ` · ${p.description}` : ''}${loop ? html`<br><b>${loopWord(loop)}</b>` : ''}<br>${state}
    ${p.oper_status === 'up' ? html`<br>↓ ${bitRate(p.traffic_in_bps)} · ↑ ${bitRate(p.traffic_out_bps)}` : ''}
    ${accessPoints(p).map((a) => html`<br>${t('faceplate.access_point', { name: a.name })}${a.reachable === false ? ` · ${t('access_points.offline')}` : ''}`)}
    ${network ? html`<br>${ownCable(doc, p) ? `${ownCable(doc, p).text} (${network.port})` : `${t('port.neighbour')} : ${network.name}${network.port ? ` (${network.port})` : ''}`}`
      : p.devices.length && !accessPoints(p).length ? html`<br>${deviceSymbol(p.devices[0].type)} ${deviceName(p.devices[0])}${p.devices.length > 1 ? ` +${p.devices.length - 1}` : ''}` : ''}
    ${aggregate ? html`<br>${t('aggregates.one')} : ${aggregateText(doc, aggregate)}` : ''}
    ${p.poe ? html`<br>${p.poe === 'delivering' ? '⚡ ' : ''}PoE : ${code('poe', p.poe)}` : ''}
    ${p.desk_switch ? html`<br>▲ ${t(deskToCheck(p) ? 'port.desk_switch_short' : 'desk.confirmed')}` : ''}
    ${hasErrors(p) ? html`<br>${t('faceplate.errors')}` : ''}`;
}
