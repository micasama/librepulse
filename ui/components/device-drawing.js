// device-drawing.js - drawings of what is not a server nor a storage: printers, after the family of their model, with their paper
// trays and their toners, and the box of a router or of any other device, with its network ports.
// micasama - GPL-3.0-or-later

import { html } from '../core/html.js';
import { t } from '../core/i18n.js';
import { machineName } from '../core/equipment.js';
import { pref } from '../core/prefs.js';
import { LIGHT, R, T, led, vent } from './rack-parts.js';
import { nameplate, socket, sockets } from './rack-generic.js';

const svg = (m, w, h, body, role = 'img') => html`<svg class="rk" viewBox="-2 -2 ${w + 4} ${h + 4}" role="${role}" aria-label="${`${machineName(m)} : ${t('equipment.side.front')}`}">${body}</svg>`;

// ---- printers

const LABELS = /zebra|label|\bZ[TDQM]\d|\bG[KXC]\d{3}|\bQL-/i;
const LARGE = /designjet|plotter|image ?prograf|\bi?PF-?\d|surecolor|plotwave|colorwave/i;
const COPIER = /\bi[rm][ -]?adv|imagerunner|imagepress|bizhub|taskalfa|aficio|\b(MP|IM|SP) ?C?\d{4}|workcentre[ -]?(5[3-9]|7)|altalink|versalink [bc]7|e-?studio|\b(MX|BP)-|laserjet.*\b(M7|M8|E7|E8)|WF-C(17|2)\d{4}/i;
const SCANNER = /\bMFP|\bMFC|\bDCP|\bMF\d|\bM\d{4}(cidn|idn|dn)|\b[CM]X\d{3}|\bMC\d{3}|laserjet.*\bM\d+[a-z]*f|officejet|\bWF-/i;
export function printerShape(m) {
  const text = `${m.brand} ${m.model}`;
  return LABELS.test(text) ? 'label' : LARGE.test(text) ? 'large' : COPIER.test(text) ? 'copier' : SCANNER.test(text) ? 'mfp' : 'desk';
}

const INKS = { black: '#111827', cyan: '#06B6D4', magenta: '#DB2777', yellow: '#FACC15' };
const inks = (m) => m.consumables.filter((c) => c.kind === 'toner' && INKS[c.colour]);
const trays = (m) => m.consumables.filter((c) => c.kind === 'paper');
const light = (m) => (!m.reachable ? 'off' : m.health === 'ok' ? 'ok' : LIGHT[m.health] ? m.health : 'unknown');

const WHITE = '#E8ECF1';
const GREY = '#C3CAD3';
const DARK = '#2B313A';
const screen = (x, y, w, h, m) => html`${R(x, y, w, h, DARK, 4, '#111827')}${R(x + 4, y + 4, w - 20, h - 8, '#1D4ED8', 2)}${led(x + w - 9, y + h / 2, light(m), 4)}`;
const tray = (x, y, w, h, c) => html`<g><title>${c ? c.name : ''}</title>${R(x, y, w, h, WHITE, 4, '#94A3B8')}${R(x + w / 2 - 28, y + h / 2 - 5, 56, 10, '#94A3B8', 5)}${c ? led(x + w - 16, y + h / 2, c.level, 4.5) : ''}${c && c.percent !== null ? html`${R(x + 10, y + h - 9, 60, 5, '#CBD5E1', 2)}${R(x + 10, y + h - 9, (60 * c.percent) / 100, 5, '#3B82F6', 2)}` : ''}</g>`;
// each cartridge as high as what is left in it
const cartridges = (m, x, y, h) => inks(m).slice(0, 4).map((c, i) => html`<g><title>${c.name}</title>${R(x + i * 18, y, 14, h, '#F8FAFC', 2, '#94A3B8')}${c.percent === null ? '' : R(x + i * 18 + 2, y + 2 + ((h - 4) * (100 - c.percent)) / 100, 10, ((h - 4) * c.percent) / 100, INKS[c.colour], 1)}</g>`);
const mark = (m, x, y, w) => T(x + w / 2, y, m.brand, 15, '#1F2937', { w: 800 });

const SHAPES = {
  copier(m) {
    const paper = trays(m).slice(0, 4);
    const list = paper.length ? paper : [null, null];
    const h = 172 / list.length;
    return svg(m, 300, 400, html`${R(20, 8, 260, 34, DARK, 8, '#111827')}${R(12, 40, 276, 22, WHITE, 4, '#94A3B8')}${screen(196, 64, 90, 34, m)}
      ${R(12, 62, 180, 40, WHITE, 0, '#94A3B8')}${mark(m, 12, 88, 180)}${R(26, 102, 246, 40, '#1B2027', 3)}<path d="M40 136h190l16 -12H60z" fill="#F8FAFC"/>
      ${R(12, 142, 276, 58, WHITE, 3, '#94A3B8')}${cartridges(m, 26, 150, 42)}${T(270, 176, m.model.slice(0, 20), 12, '#475569', { a: 'end', w: 600 })}
      ${list.map((c, i) => tray(12, 202 + i * h, 276, h - 3, c))}${[34, 266].map((x) => html`<circle cx="${x}" cy="386" r="9" fill="${DARK}"/>`)}`);
  },
  mfp(m) {
    const paper = trays(m).slice(0, 3);
    const list = paper.length ? paper : [null];
    return svg(m, 300, 190 + list.length * 46, html`${R(24, 4, 252, 26, DARK, 7, '#111827')}${R(14, 28, 272, 24, WHITE, 4, '#94A3B8')}${screen(188, 54, 92, 34, m)}
      ${R(14, 52, 170, 38, WHITE, 0, '#94A3B8')}${mark(m, 14, 77, 170)}${R(30, 90, 236, 32, '#1B2027', 3)}<path d="M50 118h170l12 -10H64z" fill="#F8FAFC"/>
      ${R(14, 122, 272, 62, WHITE, 3, '#94A3B8')}${cartridges(m, 28, 132, 42)}${T(270, 158, m.model.slice(0, 20), 12, '#475569', { a: 'end', w: 600 })}${list.map((c, i) => tray(14, 186 + i * 46, 272, 43, c))}`);
  },
  desk(m) {
    const paper = trays(m).slice(0, 3);
    const list = paper.length ? paper : [null];
    return svg(m, 300, 142 + list.length * 46, html`<path d="M40 8h220l26 30H14z" fill="${GREY}" stroke="#94A3B8"/><path d="M70 30h160l-10 -16H80z" fill="#1B2027"/><path d="M86 26h128l-6 -14H92z" fill="#F8FAFC"/>
      ${R(14, 38, 272, 98, WHITE, 5, '#94A3B8')}${mark(m, 24, 64, 110)}${screen(196, 46, 80, 28, m)}${cartridges(m, 28, 84, 42)}${T(270, 112, m.model.slice(0, 20), 12, '#475569', { a: 'end', w: 600 })}${list.map((c, i) => tray(14, 138 + i * 46, 272, 43, c))}`);
  },
  label: (m) => svg(m, 260, 230, html`${R(10, 10, 240, 200, 'url(#rk-tray)', 10, '#0B0E12', 2)}${R(24, 24, 130, 120, '#0E1116', 6, '#4B5563')}<circle cx="88" cy="84" r="46" fill="#F8FAFC" stroke="#94A3B8"/><circle cx="88" cy="84" r="14" fill="#1B2027"/>
    ${screen(168, 28, 72, 40, m)}${T(204, 96, m.brand, 14, '#E5EAF3', { w: 800 })}${T(204, 114, m.model.slice(0, 14), 10, '#94A3B8')}${R(24, 158, 212, 14, '#0B0E12', 3)}<path d="M50 166h120v52H50z" fill="#F8FAFC" stroke="#94A3B8"/>${[0, 1, 2, 3, 4, 5, 6, 7].map((i) => R(66 + i * 11, 180, i % 3 ? 3 : 6, 26, '#111827', 0))}`),
  large: (m) => svg(m, 440, 300, html`${R(10, 20, 420, 92, WHITE, 12, '#94A3B8')}${R(40, 86, 300, 14, '#0B0E12', 3)}<path d="M60 92h260v120q-130 40 -260 0z" fill="#F8FAFC" stroke="#94A3B8"/><path d="M80 170l50 -40 40 30 50 -50 70 60" fill="none" stroke="#3B82F6" stroke-width="3"/>
    ${screen(350, 32, 70, 34, m)}${mark(m, 40, 58, 110)}${T(170, 58, m.model.slice(0, 22), 12, '#475569', { a: 'start', w: 600 })}${cartridges(m, 352, 70, 38)}${R(44, 112, 12, 160, GREY, 2)}${R(384, 112, 12, 160, GREY, 2)}${R(20, 270, 60, 10, DARK, 4)}${R(360, 270, 60, 10, DARK, 4)}`),
};
export const printerDrawing = (m) => SHAPES[printerShape(m)](m);

// ---- any other device whose ports are read: a box of one unit

const PORTS = 32;
const known = (m) => (pref('device_catalogue') && m.catalogue && m.catalogue.sockets.length ? m.catalogue : null);
const PORT_SPEED = { 'sfp+': 10e9, sfp28: 25e9, qsfp: 40e9, sfp: 10e9 };   // drawn as a cage
// the ports of the NetBox catalogue, when LibreNMS reads none: nothing says if they are used
const listed = (m) => known(m).sockets.flatMap(({ kind, names }) => names.map((name) => ({ name, description: '', up: false, speed_bps: PORT_SPEED[kind] || null })));
export const hasBox = (m) => ['other', 'wifi_controller'].includes(m.kind) && (sockets(m).length > 0 || Boolean(known(m)));
// the drawing owes something to the catalogue: said under it
export const isListed = (m) => hasBox(m) && Boolean(known(m)) && (isAccessPoint(m) || !sockets(m).length);

// A Wi-Fi access point seen from below, its ports on the edge.
function accessPoint(m, ports) {
  const w = Math.max(220, ports.length * 44 + 40);
  const x = (300 - ports.length * 44) / 2;
  return svg(m, 300, 300, html`${R(10, 6, 280, 232, '#E8ECF1', 44, '#94A3B8', 2)}${R(26, 22, 248, 200, '#F8FAFC', 34, '#CBD5E1')}${[24, 40, 56].map((r) => html`<path d="M${150 - r} ${112 - r / 3}a${r * 1.25} ${r * 1.25} 0 0 1 ${2 * r} 0" fill="none" stroke="#94A3B8" stroke-width="5" stroke-linecap="round"/>`)}
    ${led(150, 124, light(m), 6)}${T(150, 164, m.brand, 17, '#1F2937', { w: 800 })}${T(150, 186, m.model.slice(0, 24), 12, '#475569', { w: 600 })}
    ${R((300 - w) / 2, 242, w, 54, 'url(#rk-zinc)', 8, '#4B5563')}${ports.map((p, i) => socket(x + i * 44, 248, p))}`, 'group');
}

const portsOf = (m) => (sockets(m).length ? sockets(m) : listed(m));
export const isAccessPoint = (m) => hasBox(m) && Boolean(known(m)) && known(m).radio && !known(m).units && portsOf(m).length <= 5;

export function boxDrawing(m) {
  const all = portsOf(m);
  if (isAccessPoint(m)) return accessPoint(m, all);
  const ports = all.slice(0, PORTS);
  const rows = ports.length > 16 ? 2 : 1;
  const cols = Math.ceil(ports.length / rows);
  const h = rows === 2 ? 124 : 92;
  const x = 956 - cols * 44;
  return svg(m, 1000, h, html`${R(0, 0, 1000, h, 'url(#rk-black)', 6, '#0B0E12')}${R(0, 0, 32, h, 'url(#rk-tray)', 5, '#0B0E12')}${R(968, 0, 32, h, 'url(#rk-tray)', 5, '#0B0E12')}${led(16, 18, light(m), 4.5)}
    ${m.brand ? nameplate(m, 50, h / 2 - 28, 100, 34) : ''}${T(50, h / 2 + 26, (m.model || machineName(m)).slice(0, 26), 12, '#CBD5E1', { a: 'start', w: 600 })}${x > 260 ? vent(240, 10, x - 256, h - 20, 'slit') : ''}
    ${R(x - 6, h / 2 - 26 * rows, cols * 44 + 8, 52 * rows, 'url(#rk-zinc)', 3, '#4B5563')}${ports.map((p, i) => socket(x + Math.floor(i / rows) * 44, h / 2 - 26 * rows + 5 + (i % rows) * 50, p))}`, 'group');
}
