// chassis.js - the front or the rear of a firewall drawn in SVG from a short description of its parts
// (firewall-models.js), in the spirit of the switch faceplates: state of each socket, labels over the ports.
// micasama - GPL-3.0-or-later
//
// A side is a list of parts, from left to right: [kind, count, options]. Each kind is one function of PARTS that
// draws at `c.x` and returns the width it takes; `c.socket()` gives the next socket of the box, with its interface.
// Colours are SVG presentation attributes (allowed by the Content-Security-Policy), glows come from faceplate.css.

import { html } from '../core/html.js';
import { t } from '../core/i18n.js';

const INK = '#0B1118';
const METAL = '#64748B';
const PALE = '#CBD5E1';
const GREEN = '#22C55E';
const AMBER = '#FBBF24';

// Body and accent of each brand; `light`: white box, dark texts.
export const BODIES = {
  stormshield: { body: ['#3A4350', '#2A313B', '#1E242C'], accent: '#2BA6DE', label: 'STORMSHIELD' },
  fortinet: { body: ['#3E4247', '#2D3035', '#222428'], accent: '#EE3124', label: 'FORTINET' },
  paloalto: { body: ['#343A42', '#262B32', '#1B1F25'], accent: '#FA582D', label: 'PALO ALTO' },
  sophos: { body: ['#2F3A4C', '#212A39', '#171E2A'], accent: '#2A7DE1', label: 'SOPHOS' },
  pfsense: { body: ['#3A3F46', '#2A2E34', '#1E2125'], accent: '#1475CF', label: 'NETGATE' },
  opnsense: { body: ['#3B4148', '#2B3036', '#1F2328'], accent: '#D94F00', label: 'OPNsense' },
  // drawn from the catalogue only (catalogue-models.js)
  checkpoint: { body: ['#3A3F46', '#2A2E34', '#1E2125'], accent: '#E45785', label: 'CHECK POINT' },
  sonicwall: { body: ['#3A3F46', '#2A2E34', '#1E2125'], accent: '#FF791A', label: 'SONICWALL' },
  watchguard: { body: ['#4A2226', '#35191C', '#241113'], accent: '#E1261C', label: 'WATCHGUARD' },
  cisco: { body: ['#35424C', '#263038', '#1A2127'], accent: '#049FD9', label: 'CISCO' },
  juniper: { body: ['#3A3F46', '#2A2E34', '#1E2125'], accent: '#84B135', label: 'JUNIPER' },
};
const PLAIN = { body: ['#3A3F46', '#2A2E34', '#1E2125'], accent: '#64748B', label: '' };
const EDGE = '#12161B';

const HEIGHT = { '1u': 96, '2u': 186, desktop: 96 };
export const heightOf = (model) => model.h || HEIGHT[model.form];
export const widthOf = (model) => model.w || 960;

const text = (x, y, value, { size = 8, fill = '#94A3B8', anchor = 'middle', weight = 400, spacing = 0 } = {}) =>
  html`<text x="${x}" y="${y}" font-size="${size}" fill="${fill}" text-anchor="${anchor}" font-weight="${weight}" letter-spacing="${spacing}">${value}</text>`;

// ---- sockets

const FAST = { rj45: '', sfp: '', 'sfp+': 's10g', sfp28: 's25g', qsfp: 's25g' };
const COLOURS = { s100: '#F59E0B', s1g: GREEN, s10g: '#3B82F6', s25g: '#A78BFA' };

// [colour, glow class] of a socket: `state` is up, down, disabled or unknown (box not followed by LibreNMS).
function light(kind, socket) {
  if (socket.state === 'disabled') return ['#5B2333', ''];
  if (socket.state === 'unknown') return ['#334155', ''];
  if (socket.state !== 'up') return ['#1E2733', ''];
  const mb = (socket.speed || 0) / 1e6;
  const name = mb ? (mb > 10000 ? 's25g' : mb > 5000 ? 's10g' : mb >= 1000 ? 's1g' : 's100') : FAST[kind] || 's1g';
  return [COLOURS[name], `glow ${name}`];
}

const activity = (socket, x, y) => (socket.state === 'up' ? html`<rect class="led glow-led blink d-${(socket.index % 5) + 1}" x="${x}" y="${y}" width="5" height="3" rx="1" fill="#A3E635"/>` : '');
// `tip`: lines of the bubble shown over the socket (components/bubble.js), none on a drawing of the catalogue
const wrap = (socket, shape) => html`<g class="port socket-${socket.state}"${socket.tip ? html` data-key="${socket.key}" data-tip="${socket.tip.join('\n')}"` : ''}>${shape}</g>`;

function rj45(socket, x, y, w = 26, h = 22, below = false) {
  const [fill, glow] = light('rj45', socket);
  return wrap(socket, html`<rect class="frame ${glow}" x="${x}" y="${y}" width="${w}" height="${h}" rx="3" fill="${fill}" stroke="${INK}"/>
    <rect x="${x + w / 2 - 4}" y="${below ? y + h - 5 : y + 1}" width="8" height="4.5" fill="${INK}"/>${activity(socket, x + 3, y + 3)}`);
}

function cage(kind, socket, x, y, w = 30, h = 20) {
  const [fill, glow] = light(kind, socket);
  return wrap(socket, html`<rect class="frame" x="${x}" y="${y}" width="${w}" height="${h}" rx="2.5" fill="#3B4654" stroke="${PALE}" stroke-width="1.3"/>
    <rect class="${glow}" x="${x + 3}" y="${y + 5}" width="${w - 6}" height="${h - 10}" rx="1.5" fill="${fill}"/>${activity(socket, x + 3, y + 1.2)}`);
}

const CAGE_WIDTH = { sfp: 30, 'sfp+': 30, sfp28: 30, qsfp: 40 };
const KIND_NAMES = { rj45: 'RJ45', sfp: 'SFP', 'sfp+': 'SFP+', sfp28: 'SFP28', qsfp: 'QSFP' };

// ---- small parts

const led = (x, y, on, colour = GREEN) => html`<circle class="${on ? 'glow-sys' : ''}" cx="${x}" cy="${y}" r="2.6" fill="${on ? colour : '#334155'}"/>`;
const caption = (c, x, value, dy = 14) => text(x, c.mid + dy, value, { size: 6.5, fill: c.muted });

const LOGOS = {
  stormshield: (x, y, s) => html`<path d="M${x} ${y - 9 * s} l${7 * s} ${2.5 * s} v${5 * s} c0 ${5 * s} ${-3 * s} ${8 * s} ${-7 * s} ${10 * s} c${-4 * s} ${-2 * s} ${-7 * s} ${-5 * s} ${-7 * s} ${-10 * s} v${-5 * s} z" fill="#2BA6DE"/>
    <path d="M${x - 3 * s} ${y - s} l${2.5 * s} ${2.5 * s} l${4 * s} ${-5 * s}" stroke="#fff" stroke-width="${1.4 * s}" fill="none" stroke-linecap="round"/>`,
};

// Name of the brand and of the model. Other brands than the shield above: a plain bar in the colour of the brand.
function nameplate(c, x, y, size) {
  const shield = LOGOS[c.model.brand];
  return html`${shield ? shield(x + 8, y, size) : html`<rect x="${x}" y="${y - 8 * size}" width="${4 * size}" height="${15 * size}" rx="1.5" fill="${c.accent}"/>`}
    ${text(x + (shield ? 19 : 9) * size, y + 3.5 * size, c.brand, { size: 11 * size, fill: c.ink, weight: 700, anchor: 'start', spacing: 0.8 })}
    ${text(x, y + 19, c.label, { size: 9.5, anchor: 'start', fill: c.soft })}`;
}

const PARTS = {
  gap: (c, width) => { c.x += width; },
  logo(c) {
    const big = c.model.form !== '1u';
    c.draw(nameplate(c, c.x + 1, c.mid - (c.model.form === '2u' ? 20 : big ? 8 : 14), big ? 1.1 : 0.85));
    c.x += big ? 150 : 110;
  },
  leds(c, names) {
    const top = c.mid - 16 - (names.length > 3 ? 6 : 0);
    names.forEach((name, i) => c.draw(led(c.x + 4, top + i * 11, c.powered && !(c.dead.includes(name)), i > 3 ? AMBER : GREEN), text(c.x + 10, top + 3 + i * 11, name, { size: 7, anchor: 'start', fill: c.muted })));
    c.x += 48;
  },
  lcd(c) {
    c.draw(html`<rect x="${c.x}" y="${c.mid - 14}" width="70" height="24" rx="2" fill="#0F2A1E" stroke="${INK}"/>`, text(c.x + 35, c.mid + 2, 'LCD', { size: 9, fill: '#4ADE80', weight: 700 }));
    c.x += 80;
  },
  usb(c, count) {
    for (let i = 0; i < count; i += 1) c.draw(html`<rect x="${c.x}" y="${c.mid - 18 + i * 13}" width="15" height="8" rx="1.5" fill="${INK}" stroke="${METAL}"/><rect x="${c.x + 3}" y="${c.mid - 16 + i * 13}" width="9" height="2.5" fill="#2563EB"/>`);
    c.draw(caption(c, c.x + 7.5, 'USB', count > 1 ? 18 : 4));
    c.x += 24;
  },
  usbc(c, name = 'USB-C') {
    c.draw(html`<rect x="${c.x}" y="${c.mid - 6}" width="12" height="5" rx="2.5" fill="${INK}" stroke="${METAL}"/>`, caption(c, c.x + 6, name, 10));
    c.x += 26;
  },
  console(c) {
    c.draw(html`<rect x="${c.x}" y="${c.mid - 12}" width="20" height="17" rx="2" fill="#1E293B" stroke="${INK}"/><rect x="${c.x + 6}" y="${c.mid - 12}" width="8" height="4" fill="${INK}"/>`, caption(c, c.x + 10, 'console', 15));
    c.x += 30;
  },
  sd(c, name = 'SD') {
    c.draw(html`<rect x="${c.x}" y="${c.mid - 4}" width="${name === 'SD' ? 18 : 12}" height="4" rx="1" fill="${INK}" stroke="${METAL}" stroke-width=".8"/>`, caption(c, c.x + 8, name, 10));
    c.x += 26;
  },
  button(c, name) {
    const label = t(`chassis.${name}`);
    c.draw(html`<circle cx="${c.x + 6}" cy="${c.mid - 3}" r="4" fill="${INK}" stroke="${METAL}"/><circle cx="${c.x + 6}" cy="${c.mid - 3}" r="1.6" fill="#94A3B8"/>`, caption(c, c.x + 6, label, 11));
    c.x += Math.max(22, label.length * 4.2 + 6);
  },
  switch(c) {
    c.draw(html`<rect x="${c.x}" y="${c.mid - 10}" width="14" height="20" rx="2" fill="${INK}" stroke="${METAL}"/><circle cx="${c.x + 7}" cy="${c.mid}" r="4" fill="none" stroke="#94A3B8" stroke-width="1.2"/>`, caption(c, c.x + 7, t('chassis.power'), 20));
    c.x += 28;
  },
  power(c, name = 'DC') {
    c.draw(html`<circle cx="${c.x + 9}" cy="${c.mid - 2}" r="7" fill="${INK}" stroke="${METAL}"/><circle cx="${c.x + 9}" cy="${c.mid - 2}" r="2" fill="#94A3B8"/>`, caption(c, c.x + 9, name));
    c.x += 28;
  },
  hdmi(c) {
    c.draw(html`<path d="M${c.x} ${c.mid - 6} h20 v5 l-3 3 h-14 l-3 -3 z" fill="${INK}" stroke="${METAL}"/>`, caption(c, c.x + 10, 'HDMI', 12));
    c.x += 30;
  },
  vga(c) {
    c.draw(html`<path d="M${c.x} ${c.mid - 7} h30 l-3 12 h-24 z" fill="#1E3A8A" stroke="${INK}"/>`, caption(c, c.x + 15, 'VGA'));
    c.x += 40;
  },
  ground(c) {
    c.draw(html`<circle cx="${c.x + 6}" cy="${c.mid}" r="4.5" fill="#A8A29E" stroke="#44403C"/><path d="M${c.x + 3} ${c.mid} h6 M${c.x + 6} ${c.mid - 3} v6" stroke="#44403C"/>`, caption(c, c.x + 6, '⏚', 15));
    c.x += 22;
  },
  antenna(c) {
    c.draw(html`<circle cx="${c.x + 8}" cy="${c.mid}" r="7" fill="#C9A227" stroke="#78350F"/><circle cx="${c.x + 8}" cy="${c.mid}" r="2.5" fill="#1F2937"/>`);
    c.x += 24;
  },
  terminal(c, poles) {
    const width = poles * 9 + 6;
    c.draw(html`<rect x="${c.x}" y="${c.mid - 9}" width="${width}" height="18" rx="2" fill="#15803D" stroke="${INK}"/>`,
      Array.from({ length: poles }, (_, i) => html`<circle cx="${c.x + 7.5 + i * 9}" cy="${c.mid}" r="3" fill="#D1D5DB"/>`), caption(c, c.x + width / 2, '24 V DC', 20));
    c.x += width + 12;
  },
  grille(c, width) {
    c.draw(html`<rect x="${c.x}" y="15" width="${width}" height="${c.height - 30}" rx="4" fill="url(#${c.id}g)" opacity=".9"/>`);
    c.x += width + 10;
  },
  fans(c, count) {
    const r = Math.min(c.model.form === '2u' ? 34 : 30, (c.height - 24) / 2);
    for (let i = 0; i < count; i += 1) {
      const cx = c.x + r + 2;
      c.draw(html`<circle cx="${cx}" cy="${c.mid}" r="${r}" fill="${INK}" stroke="#475569"/><circle cx="${cx}" cy="${c.mid}" r="${r - 4}" fill="url(#${c.id}g)"/><circle cx="${cx}" cy="${c.mid}" r="${r / 4}" fill="#1F2937" stroke="#475569"/>`);
      c.x += r * 2 + 8;
    }
    c.x += 6;
  },
  // Power supplies: [count, { free: empty bays at the end, narrow }]
  psu(c, count, { free = 0, narrow = false } = {}) {
    const w = c.model.form === '2u' ? 150 : narrow ? 120 : 130;
    const h = c.height - (c.model.form === '2u' ? 60 : 24);
    const y = c.mid - h / 2;
    for (let i = 0; i < count; i += 1) {
      if (i >= count - free) {
        c.draw(html`<rect x="${c.x}" y="${y}" width="${w}" height="${h}" rx="3" fill="${c.body[2]}" stroke="${INK}" stroke-dasharray="4 3"/>`, text(c.x + w / 2, c.mid + 3, t('chassis.free_bay')));
      } else {
        const on = c.powered && !c.deadSupplies.includes(i);
        const plug = c.x + w * 0.58;
        c.draw(html`<rect x="${c.x}" y="${y}" width="${w}" height="${h}" rx="3" fill="#252C35" stroke="${INK}"/><rect x="${c.x + 6}" y="${y + 6}" width="${w * 0.45}" height="${h - 12}" rx="2" fill="url(#${c.id}g)"/>
          <rect x="${plug}" y="${c.mid - 9}" width="24" height="18" rx="3" fill="${INK}" stroke="${METAL}"/><rect x="${plug + 6}" y="${c.mid - 4}" width="3" height="8" fill="#94A3B8"/><rect x="${plug + 15}" y="${c.mid - 4}" width="3" height="8" fill="#94A3B8"/>
          ${led(c.x + w - 12, c.mid - 8, on)}`, text(c.x + w / 2, y + h + 9, `PSU ${i + 1}${c.deadSupplies.includes(i) ? ` · ${t('chassis.off')}` : ''}`, { size: 7, fill: c.deadSupplies.includes(i) ? '#FCA5A5' : c.muted }));
      }
      c.x += w + 8;
    }
  },
  ssd(c, count, { upright = false } = {}) {
    for (let i = 0; i < count; i += 1) {
      if (upright) {
        c.draw(html`<rect x="${c.x}" y="12" width="22" height="${c.height - 24}" rx="2" fill="#252C35" stroke="${INK}"/><rect x="${c.x + 4}" y="18" width="14" height="${c.height - 46}" rx="1" fill="url(#${c.id}f)"/>`, led(c.x + 11, c.height - 20, c.powered, AMBER));
        c.x += 28;
      } else {
        const y = c.mid - 22 + i * 24;
        c.draw(html`<rect x="${c.x}" y="${y}" width="70" height="20" rx="2" fill="#252C35" stroke="${INK}"/><rect x="${c.x + 4}" y="${y + 4}" width="48" height="12" rx="1" fill="url(#${c.id}f)"/>`, led(c.x + 62, y + 10, c.powered, AMBER));
      }
    }
    if (upright) return;
    if (count === 1) c.draw(caption(c, c.x + 35, 'SSD', 16));
    c.x += 78;
  },
  // Management sockets, apart from the numbered ones: their interface is found by name
  mgmt(c, names, { kind = 'rj45' } = {}) {
    names.forEach((name, i) => {
      const x = c.x + Math.floor(i / 2) * 32;
      const y = names.length > 1 ? c.mid - 24 + (i % 2) * 26 : c.mid - 13;
      const socket = c.named(name);
      c.draw(kind === 'rj45' ? rj45(socket, x, y, 26, 20) : cage(kind, socket, x, y, 28, 20));
    });
    c.draw(names.length > 2 ? '' : caption(c, c.x + 13, names.join(' / '), names.length > 1 ? 34 : 18));
    c.x += Math.ceil(names.length / 2) * 32 + 8;
  },
  // Copper ports: [count, { rows, names }], odd ports on top when there are two rows
  rj45(c, count, { rows = 1, names = [] } = {}) {
    const top = rows === 2 ? c.mid - 26 : c.mid - 13;
    for (let i = 0; i < count; i += 1) {
      const row = rows === 2 ? i % 2 : 0;
      const column = rows === 2 ? Math.floor(i / 2) : i;
      const x = c.x + column * 30 + Math.floor(column / 4) * 6;
      const y = top + row * 30;
      const socket = c.socket(names[i]);
      c.draw(rj45(socket, x, y, 26, 22, row === 1), text(x + 13, row ? y + 32 : y - 4, socket.label, { size: 7.5, fill: c.soft }));
      c.mark(socket, x + 13, row ? y - 30 : y);
    }
    const columns = Math.ceil(count / rows);
    c.x += columns * 30 + Math.floor((columns - 1) / 4) * 6 + 8;
  },
  // Cages in columns of two: [count, { kind, names }]
  cages(c, count, { kind = 'sfp', names = [] } = {}) {
    const w = CAGE_WIDTH[kind];
    for (let i = 0; i < count; i += 1) {
      const x = c.x + Math.floor(i / 2) * (w + 4);
      const y = count === 1 ? c.mid - 12 : c.mid - 24 + (i % 2) * 28;
      const socket = c.socket(names[i]);
      c.draw(cage(kind, socket, x, y, w));
      c.mark(socket, x + w / 2, i % 2 ? y - 28 : y);
    }
    const width = Math.ceil(count / 2) * (w + 4);
    c.draw(caption(c, c.x + width / 2 - 2, KIND_NAMES[kind], count === 1 ? 18 : 34));
    c.x += width + 6;
  },
  // A port with a copper socket and a cage, one of them in use (LibreNMS does not say which)
  combo(c, count, { names = [] } = {}) {
    for (let i = 0; i < count; i += 1) {
      const socket = c.socket(names[i]);
      c.draw(html`<rect x="${c.x - 2}" y="${c.mid - 28}" width="34" height="52" rx="4" fill="none" stroke="${METAL}" stroke-dasharray="3 2"/>`, rj45(socket, c.x + 2, c.mid - 26),
        cage('sfp', { ...socket, state: 'down' }, c.x, c.mid), text(c.x + 15, c.mid - 31, socket.label, { size: 7.5, fill: c.soft }));
      c.mark(socket, c.x + 15, c.mid - 26);
      c.x += 38;
    }
    c.draw(caption(c, c.x - count * 19 - 4, 'RJ45 / SFP', 34));
    c.x += 6;
  },
  // Bays for modules: [count, { rows, radio: they take a radio, not ports }]; what they hold comes from c.modules ('sfp+x4', 'rj45x8', 'qsfpx2', '' when free, nothing when unknown)
  bays(c, count, { rows = 1, radio = false } = {}) {
    const perRow = Math.ceil(count / rows);
    const tall = c.model.form === '2u';
    const w = Math.min(tall ? 150 : 118, (c.width - c.pad - 6 - c.x) / perRow - 6);
    const h = tall ? (c.height - 40) / 2 : c.height - 26;
    for (let i = 0; i < count; i += 1) {
      const x = c.x + (i % perRow) * (w + 6);
      const y = (tall ? 14 : 13) + Math.floor(i / perRow) * (h + 6);
      const module = c.modules[i] || '';
      c.draw(html`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="3" fill="${module ? '#252C35' : c.body[2]}" stroke="${INK}" stroke-dasharray="${module ? 'none' : '4 3'}"/>`, text(x + 6, y + 9, `${t('chassis.module')} ${i + 1}`, { size: 6.5, anchor: 'start' }));
      if (!module) c.draw(text(x + w / 2, y + h / 2 + 4, radio ? 'Wi-Fi / 5G' : t(c.modules[i] === '' ? 'chassis.free' : 'common.unknown')));
      else moduleSockets(c, module, x, y, w, h);
    }
    c.x += perRow * (w + 6) + 4;
  },
};

function moduleSockets(c, module, x, y, w, h) {
  const [kind, number] = module.split('x');
  const count = Number(number);
  const two = count > 4;
  const columns = two ? count / 2 : count;
  const socketWidth = Math.min(kind === 'rj45' ? 22 : CAGE_WIDTH[kind] - 6, (w - 8) / columns - 4);
  const left = x + (w - columns * (socketWidth + 4)) / 2 + 2;
  for (let i = 0; i < count; i += 1) {
    const row = two ? i % 2 : 0;
    const sx = left + (two ? Math.floor(i / 2) : i) * (socketWidth + 4);
    const sy = two ? y + h / 2 - 16 + row * 21 : y + h / 2 - 6;
    const socket = c.socket();
    c.draw(kind === 'rj45' ? rj45(socket, sx, sy, socketWidth, 18, row === 1) : cage(kind, socket, sx, sy, socketWidth, 18));
    c.mark(socket, sx + socketWidth / 2, sy);
  }
  c.draw(text(x + w - 6, y + 9, `${count} × ${KIND_NAMES[kind]}`, { size: 6.5, anchor: 'end' }));
}

// ---- boxes that are not racks: DIN rail (rows) and rugged (round connectors)

const DIN_ROWS = {
  terminal(c, poles) {
    const y = c.row(46);
    const width = poles * 11 + 8;
    const x = c.width - width - 14;
    c.draw(html`<rect x="${x}" y="${y}" width="${width}" height="20" rx="2" fill="#15803D" stroke="${INK}"/>`,
      Array.from({ length: poles }, (_, i) => html`<circle cx="${x + 9.5 + i * 11}" cy="${y + 10}" r="3.4" fill="#D1D5DB"/>`), text(x + width / 2, y + 30, '24 V DC', { size: 6.5 }), nameplate(c, 16, y + 10, 0.65));
  },
  leds(c, names) {
    const y = c.row(22);
    const step = (c.width - 30) / names.length;
    names.forEach((name, i) => c.draw(led(18 + i * step, y + 6, c.powered && !/^BP|Bypass/.test(name)), text(23 + i * step, y + 9, name, { size: 6.5, anchor: 'start' })));
  },
  rj45(c, count, { names = [], bypass = 0 } = {}) {
    const perRow = count <= 5 ? count : Math.ceil(count / 2);
    const y = c.row(Math.ceil(count / perRow) * 36 + 6);
    for (let i = 0; i < count; i += 1) {
      const x = (c.width - perRow * 32) / 2 + (i % perRow) * 32 + 2;
      const py = y + 10 + Math.floor(i / perRow) * 36;
      const socket = c.socket(names[i]);
      c.draw(rj45(socket, x, py), text(x + 13, py - 3, socket.label, { size: 7, fill: i < bypass ? AMBER : PALE }));
    }
  },
  cages(c, count, { kind = 'sfp' } = {}) {
    const y = c.row(34);
    const x = c.width / 2 - 36;
    for (let i = 0; i < count; i += 1) c.draw(cage(kind, c.socket(), x + i * 38, y + 4, 32, 20));
    c.draw(text(x + count * 38 + 4, y + 18, KIND_NAMES[kind], { size: 6.5, anchor: 'start' }));
  },
};

function dinSide(c, parts, front) {
  for (let i = 0; i < 10; i += 1) {
    const step = (c.width - 40) / 10;
    c.draw([6, c.height - 9].map((y) => html`<rect x="${20 + i * step}" y="${y}" width="${step - 6}" height="3" rx="1.5" fill="${INK}"/>`));
  }
  if (!front) {
    c.draw(html`<rect x="${c.width / 2 - 70}" y="${c.mid - 18}" width="140" height="36" rx="4" fill="#9CA3AF" stroke="#4B5563"/><rect x="${c.width / 2 - 70}" y="${c.mid - 4}" width="140" height="8" fill="#6B7280"/>`, text(c.width / 2, c.mid + 34, t('chassis.din_clip'), { size: 10 }));
    return;
  }
  let y = 30;
  c.row = (height) => { y += height; return y - height; };
  parts.filter(([kind]) => DIN_ROWS[kind]).forEach(([kind, ...rest]) => DIN_ROWS[kind](c, ...rest));
  c.x = 18;
  c.mid = Math.max(y + 16, c.height - 48);
  parts.filter(([kind]) => !DIN_ROWS[kind]).forEach(([kind, ...rest]) => PARTS[kind](c, ...rest));
}

function ruggedSide(c, parts, front) {
  if (!front) {
    c.draw(Array.from({ length: 26 }, (_, i) => html`<rect x="${30 + i * ((c.width - 60) / 26)}" y="20" width="${(c.width - 60) / 26 - 6}" height="${c.height - 40}" rx="2" fill="${INK}" opacity=".5"/>`), text(c.width / 2, c.height - 6, t('chassis.fins')));
    return;
  }
  c.draw(nameplate(c, 22, 22, 0.8));
  parts[0][1].forEach((name, i) => {
    const cx = 70 + i * ((c.width - 120) / 3);
    const cy = c.mid + 8;
    c.draw(html`<circle cx="${cx}" cy="${cy}" r="34" fill="#4B5320" stroke="#1A1D0B" stroke-width="2"/><circle cx="${cx}" cy="${cy}" r="25" fill="${INK}" stroke="#9CA3AF" stroke-width="2"/>`,
      Array.from({ length: 12 }, (_, k) => html`<circle cx="${cx + Math.cos((k / 6) * Math.PI) * 15}" cy="${cy + Math.sin((k / 6) * Math.PI) * 15}" r="2" fill="#D4AF37"/>`), text(cx, cy + 50, name, { fill: PALE }));
  });
}

// ---- body of the box

function shell(c) {
  const { width: W, height: H, model, id, body, accent } = c;
  const rack = model.form === '1u' || model.form === '2u';
  const radius = { desktop: 12, din: 10, rugged: 14 }[model.form] || 4;
  const ears = rack ? [1, W - 25].map((x) => html`<rect x="${x}" y="1" width="24" height="${H - 2}" rx="3" fill="${body[2]}" stroke="${EDGE}"/>${(model.form === '2u' ? [22, H - 22] : [H / 2]).map((y) => html`<rect x="${x + 7}" y="${y - 7}" width="8" height="14" rx="4" fill="${INK}"/>`)}`) : '';
  const strip = c.front && (rack || model.form === 'desktop') ? html`<rect x="${rack ? 26 : 14}" y="${H - 6}" width="${W - (rack ? 52 : 28)}" height="3" fill="${accent}" opacity=".85"/>` : '';
  return html`<defs><linearGradient id="${id}b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${body[0]}"/><stop offset=".55" stop-color="${body[1]}"/><stop offset="1" stop-color="${body[2]}"/></linearGradient>
      <pattern id="${id}g" width="6" height="6" patternUnits="userSpaceOnUse"><circle cx="3" cy="3" r="1.4" fill="${INK}"/></pattern>
      <pattern id="${id}f" width="5" height="5" patternUnits="userSpaceOnUse"><path d="M0 2.5 H5" stroke="${INK}" stroke-width="2"/></pattern></defs>
    <rect x="1" y="1" width="${W - 2}" height="${H - 2}" rx="${radius}" fill="url(#${id}b)" stroke="${EDGE}" stroke-width="2"/>${ears}${strip}`;
}

// Labels over the box, joined to their port, on a few levels: [{ x, y, text, kind: link | ha | wan }].
const LABEL_COLOURS = { link: ['#1D4ED8', '#60A5FA'], ha: ['#7C2D12', '#FDBA74'], wan: ['#334155', '#94A3B8'] };
const LEVELS = 4;

function labels(marks, width) {
  const ends = new Array(LEVELS).fill(-1e9);
  const lines = [];
  const bubbles = marks.sort((a, b) => a.x - b.x).map((m) => {
    const shown = m.text.length > 26 ? `${m.text.slice(0, 25)}…` : m.text;
    const w = Math.round(shown.length * 6.1 + 18);
    const x = Math.max(2, Math.min(m.x - 8, width - w - 2));
    let level = ends.findIndex((end) => x >= end + 6);
    if (level < 0) level = ends.indexOf(Math.min(...ends));
    ends[level] = x + w;
    const y = -14 - level * 21;
    const [fill, stroke] = LABEL_COLOURS[m.kind];
    lines.push(html`<line class="flow" data-label="${m.key}" x1="${m.x}" y1="${m.y}" x2="${m.x}" y2="${y + 4}" stroke="${stroke}" stroke-width="1.5"/>`);
    return html`<g class="label" data-label="${m.key}"><rect x="${x}" y="${y - 13}" width="${w}" height="18" rx="9" fill="${fill}" stroke="${stroke}"/><text x="${x + 9}" y="${y}" font-size="11" fill="#F8FAFC">${shown}</text></g>`;
  });
  return html`${lines}${bubbles}`;
}

let drawn = 0;

// One side of a box. `sockets`: what socketsOf() (firewall-models.js) says of each numbered socket, in the order of the
// box; `named`: of the management ones, by name; `labelled`: names over the ports; `unread`: why a socket has no interface.
export function chassis(model, side, { sockets = [], named = {}, modules = [], label = '', powered = true, dead = [], deadSupplies = [], labelled = false, unread = '' } = {}) {
  drawn += 1;
  const { body, accent, label: brand } = BODIES[model.brand] || PLAIN;
  const front = side === 'front';
  const rack = model.form === '1u' || model.form === '2u';
  const shapes = [];
  const marks = [];
  const height = heightOf(model);
  const c = {
    model, front, body, accent, brand, modules, powered, dead, deadSupplies, height, id: `fw${drawn}`, width: widthOf(model), mid: height / 2, pad: rack ? 34 : 14,
    ink: '#F1F5F9', soft: PALE, muted: '#94A3B8', label: label || model.name,
    draw: (...items) => shapes.push(...items),
    named: (name) => ({ tip: unread && [name, unread], key: name, ...(named[name.toLowerCase()] || { state: powered && sockets.length ? 'down' : 'unknown', index: 0 }) }),
    mark: (socket, x, y) => { if (labelled && socket.note) marks.push({ x, y, key: socket.key, text: socket.note, kind: socket.kind || 'link' }); },
  };
  // the sockets of the box are numbered over the front, then the rear
  let next = front ? 0 : socketCount(model.front, modules);
  c.socket = (name) => {
    const index = next;
    next += 1;
    const known = sockets[index] || { state: 'unknown' };
    const shown = name || String(index + 1);
    return { tip: unread && [`${t('common.port')} ${shown}`, unread], ...known, index, key: `n${index}`, label: shown };
  };
  c.x = c.pad + 6;
  const parts = model[side];
  if (model.form === 'din') dinSide(c, parts, front);
  else if (model.form === 'rugged') ruggedSide(c, parts, front);
  else {
    const split = parts.findIndex(([kind]) => kind === 'right');
    const run = (list) => list.forEach(([kind, ...rest]) => PARTS[kind](c, ...rest));
    run(split < 0 ? parts : parts.slice(0, split));
    if (split >= 0) {   // the last parts are against the right edge
      const left = c.x;
      const kept = shapes.length;
      run(parts.slice(split + 1));
      const shift = Math.max(0, c.width - c.pad - 4 - c.x);
      const moved = shapes.splice(kept);
      shapes.push(html`<g transform="translate(${shift},0)">${moved}</g>`);
      marks.filter((m) => m.x >= left).forEach((m) => { m.x += shift; });
    }
  }
  const top = marks.length ? 14 + 21 * Math.min(LEVELS, marks.length) : 0;
  return html`<svg class="faceplate fw-face" viewBox="0 ${-top} ${c.width} ${height + top}" width="${c.width}" height="${height + top}" role="img" aria-label="${c.label} · ${t(`firewalls.${side}`)}">${shell(c)}${shapes}${labels(marks, c.width)}</svg>`;
}

const NUMBERED = ['rj45', 'cages', 'combo'];

// Kind of each numbered socket of a side, bays included.
export function socketKinds(parts, modules) {
  return parts.flatMap(([kind, count, options = {}]) => {
    if (kind === 'bays') return modules.slice(0, count).flatMap((m) => (m ? new Array(Number(m.split('x')[1])).fill(m.split('x')[0]) : []));
    if (!NUMBERED.includes(kind)) return [];
    return Array.from({ length: count }, () => (kind === 'cages' ? options.kind || 'sfp' : 'rj45'));
  });
}
const socketCount = (parts, modules) => socketKinds(parts, modules).length;

// Width a front needs for its name and its ports: the boxes of the catalogue have as many as they want.
export function widthNeeded(parts, form) {
  const width = {
    logo: () => (form === '1u' ? 110 : 150),
    gap: (pixels) => pixels,
    mgmt: (names) => Math.ceil(names.length / 2) * 32 + 8,
    rj45: (count, { rows = 1 } = {}) => { const columns = Math.ceil(count / rows); return columns * 30 + Math.floor((columns - 1) / 4) * 6 + 8; },
    cages: (count, { kind = 'sfp' } = {}) => Math.ceil(count / 2) * (CAGE_WIDTH[kind] + 4) + 6,
  };
  return parts.reduce((sum, [kind, ...rest]) => sum + width[kind](...rest), form === 'desktop' ? 44 : 84);
}
