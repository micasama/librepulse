// rack-generic.js - front and rear of a box described by rack-chassis.js, whatever its maker: bays, power supplies, network ports
// and management card, with what LibreNMS reads. A desktop NAS is drawn by rack.js.
// micasama - GPL-3.0-or-later

import { html } from '../core/html.js';
import { hasFace, faceMark } from '../core/brands.js';
import { R, T, fan, led, lying, lying35, nicOf, psu, ring, rj45, serial, sfp, standing, usb, vent, vga } from './rack-parts.js';

const UNIT = 88;
export const heightOf = (u) => 4 + u * UNIT;
const ACCENTS = { Dell: '#0076CE', HPE: '#01A982', Lenovo: '#E2231A', IBM: '#4589FF', Cisco: '#049FD9', Fujitsu: '#E60012', Supermicro: '#16A34A', Huawei: '#CF0A2C', Oracle: '#C74634', NetApp: '#0067C5', 'Pure Storage': '#FE5000', Synology: '#94A3B8', QNAP: '#3B82F6' };
const accent = (m) => ACCENTS[m.brand] || '#64748B';
const health = (m) => (!m.reachable ? 'off' : m.health === 'ok' ? 'ok' : ['warning', 'critical'].includes(m.health) ? m.health : 'unknown');

// The mark of the maker, or its name in letters.
export const nameplate = (m, x, y, w, h) => (hasFace(m.brand) ? faceMark(m.brand.toLowerCase(), x, y, w, h) : T(x + w / 2, y + h / 2 + 5, m.brand, Math.min(17, (1.7 * w) / Math.max(m.brand.length, 1)), '#E5EAF3', { w: 800 }));

function ears(m, h) {
  return html`${R(0, 0, 1000, h, 'url(#rk-black)', 5, '#0B0E12')}${R(0, 0, 36, h, 'url(#rk-tray)', 5, '#0B0E12')}${R(964, 0, 36, h, 'url(#rk-tray)', 5, '#0B0E12')}${R(0, 6, 4, h - 12, accent(m), 2)}${R(996, 6, 4, h - 12, accent(m), 2)}
    ${led(20, 16, health(m), 4)}<circle cx="980" cy="20" r="9" fill="#1B2027" stroke="${m.reachable ? '#34D399' : '#475569'}" stroke-width="1.8"/>${usb(970, h - 22)}
    ${h > 100 && m.brand ? html`<g transform="rotate(-90 20 ${h / 2 + 8})">${T(20, h / 2 + 12, m.brand, 12, '#CBD5E1', { w: 700 })}</g>` : ''}`;
}

// What is left beside the bays: grille, mark and name of the model.
function plate(m, x, y, w, h) {
  if (w < 40) return '';
  const named = w >= 170;
  return html`${vent(x, y, w, h)}${named ? html`${R(x + w / 2 - 80, y + h / 2 - 27, 160, 54, '#14181D', 5, '#3B424B')}${m.brand ? nameplate(m, x + w / 2 - 34, y + h / 2 - 23, 68, 24) : ''}${T(x + w / 2, y + h / 2 + (m.brand ? 18 : 5), m.model.length > 22 ? `${m.model.slice(0, 21)}…` : m.model, m.model.length > 15 ? 10 : 13, '#D5DBE3', { w: 700 })}` : ''}`;
}

// A drawer opened from above: its disks cannot be seen from the front, one light for each.
function drawer(m, list, h) {
  const cols = Math.min(20, Math.ceil(list.length / Math.max(3, Math.floor((h - 90) / 34))));
  const step = 880 / cols;
  return html`${R(42, 6, 916, h - 12, 'url(#rk-tray)', 5, '#0B0E12')}${R(440, h - 34, 120, 16, '#59636F', 8)}${nameplate(m, 430, 14, 140, 30)}
    ${list.map((d, i) => html`<g><title>${d ? d.title : ''}</title>${R(60 + (i % cols) * step, 52 + Math.floor(i / cols) * 34, step - 6, 28, '#15191F', 3, '#3B424B')}${led(60 + (i % cols) * step + (step - 6) / 2, 66 + Math.floor(i / cols) * 34, d ? d.level : 'off', 3.6)}${d ? ring(60 + (i % cols) * step, 52 + Math.floor(i / cols) * 34, step - 6, 28, d.level) : ''}</g>`)}`;
}

function bays(m, box, list, h) {
  const n = list.length;
  if (!n) return plate(m, 44, 8, 912, h - 16);
  if (n > 60 || (box.form === 'lff' && n > 24)) return drawer(m, list, h);
  if (box.form === 'lff') {
    const rows = Math.ceil(n / 4);
    const high = Math.min(78, (h - 14) / rows - 4);
    const cols = Math.min(n, 4);
    const w = box.u === 1 ? 204 : 225;
    const end = 44 + cols * (w + 4);
    const top = 7 + rows * (high + 4);
    return html`${list.map((d, i) => lying35(44 + (i % 4) * (w + 4), 7 + Math.floor(i / 4) * (high + 4), w, high, d, ''))}
      ${plate(m, end, 7, 956 - end, h - 14)}${h - top > 40 ? plate(m, 44, top, 912, h - top - 7) : ''}`;
  }
  if (box.u === 1) {
    const cols = Math.ceil(n / 2);
    const step = Math.min(150, 912 / cols);
    const end = 48 + cols * step;
    return html`${list.map((d, i) => lying(44 + Math.floor(i / 2) * step, 8 + (i % 2) * 40, step - 4, 36, d))}${plate(m, end, 8, 956 - end, h - 16)}`;
  }
  const rows = Math.ceil(n / 26);
  const cols = Math.ceil(n / rows);
  const step = Math.min(36.4, 912 / cols);
  const high = Math.min(164, (h - 14) / rows - 4);
  const end = 48 + cols * step;
  const top = 8 + rows * (high + 4);
  return html`${list.map((d, i) => standing(44 + (i % cols) * step, 8 + Math.floor(i / cols) * (high + 4), step - 2.4, high, d))}
    ${h - top > 40 ? (956 - end < 40 ? '' : vent(end, 8, 956 - end, top - 12)) : plate(m, end, 8, 956 - end, top - 12)}${h - top > 40 ? plate(m, 44, top, 912, h - top - 8) : ''}`;
}

export const front = (m, box, list) => html`${ears(m, heightOf(box.u))}${bays(m, box, list, heightOf(box.u))}`;

// ---- rear

// The ports of the box, not those that only exist in its system.
const INNER = /^(lo|br|veth|docker|bond|team|tun|tap|virbr|vlan|vmk|vswitch|fwbr|fwln|fwpr|cni|flannel|wg)|\.\d+$/i;
export const sockets = (m) => m.ports.filter((p) => !p.aggregate && !INNER.test(p.name));
const isFibre = (p) => /sfp|fibre|fiber|\bfc\d/i.test(`${p.name} ${p.description}`) || (p.speed_bps || 0) >= 10e9;
// 44 wide, 40 high with the name
export function socket(x, y, p) {
  const name = p.name.length > 7 ? p.name.replace(/^.*?(\d[\d/]*)$/, '$1').slice(-7) : p.name;
  return html`<g><title>${[p.name, p.description].filter(Boolean).join(' · ')}</title>${isFibre(p) ? sfp(x + 5, y, p.up, p.name, p) : rj45(x + 8, y, p.up, 27, p)}${T(x + 21, y + 36, name, 9, '#111827', { w: 700 })}</g>`;
}

export function rear(m, box) {
  const h = heightOf(box.u);
  const perColumn = Math.max(1, box.u === 1 ? 1 : Math.floor((h - 8) / 84));
  const columns = Math.ceil(box.psus / perColumn);
  const wide = box.u === 1 && columns > 2 ? 130 : 168;
  const left = 992 - columns * (wide + 4);
  const card = m.members.find((x) => x.role === 'card');
  const base = h - 48;
  const start = card ? 236 : 190;
  const room = Math.max(0, Math.floor((left - start - 8) / 44));
  const ports = sockets(m);
  const low = ports.slice(0, room);
  const high = box.u > 1 ? ports.slice(room, room + Math.floor((left - 24) / 44)) : [];
  const fans = box.u > 1 && !high.length ? m.fans.slice(0, Math.min(8, Math.floor((left - 20) / 84))) : [];
  const top = h - 60;
  const slots = html`${Array.from({ length: Math.floor(top / 34) }, (_, r) => [0, 1].map((c) => vent(10 + (c * (left - 10)) / 2, 8 + r * 34, (left - 22) / 2, 26, 'slit')))}`;
  return html`${R(0, 0, 1000, h, 'url(#rk-steel)', 4, '#3B424B')}
    ${Array.from({ length: box.psus }, (_, i) => psu(left + 4 + Math.floor(i / perColumn) * (wide + 4), 6 + (i % perColumn) * 84, wide, 78, m.supplies[i]))}
    ${box.u === 1 ? vent(10, 7, left - 14, 26, 'slit') : fans.length ? html`${box.u > 2 ? slots : ''}${box.u > 2 ? R(8, top / 2 - 40, 16 + fans.length * 84, 88, 'url(#rk-zinc)', 5, '#4B5563') : ''}${fans.map((f, i) => html`<g><title>${f.name}</title>${fan(54 + i * 84, top / 2 + 4, Math.min(38, top / 2 - 4))}${led(54 + i * 84, top / 2 + 4, f.level, 4)}</g>`)}` : slots}
    ${high.length ? html`${R(8, 46, left - 12, 48, 'url(#rk-zinc)', 3, '#4B5563')}${high.map((p, i) => socket(14 + i * 44, 52, p))}` : ''}
    ${serial(12, base + 14)}${m.kind === 'storage' ? '' : vga(64, base + 14)}${usb(118, base + 9)}${usb(118, base + 23)}${usb(148, base + 9)}${usb(148, base + 23)}
    ${card ? html`<g><title>${card.system || card.name}</title>${rj45(188, base + 4, card.reachable, 27, nicOf(card))}${T(202, base + 40, card.system || 'MGMT', 9.5, '#111827', { w: 700 })}</g>` : ''}
    ${low.map((p, i) => socket(start + i * 44, base + 4, p))}`;
}

// ---- tower: 300 x 420

export function towerFront(m, box, list) {
  const cols = box.form === 'lff' ? (list.length > 9 ? 2 : 1) : Math.min(8, Math.max(list.length, 1));
  const rows = Math.ceil(list.length / cols);
  const bay = (d, i) => {
    if (box.form === 'lff') {
      const [w, h] = [256 / cols, Math.min(38, 230 / rows)];
      return lying(22 + (i % cols) * w, 156 + Math.floor(i / cols) * h, w - 4, h - 3, d);
    }
    const [w, h] = [256 / 8, 236 / Math.max(rows, 2)];
    return standing(22 + (i % 8) * w, 156 + Math.floor(i / 8) * h, w - 3, h - 4, d);
  };
  return html`${R(0, 0, 300, 420, 'url(#rk-black)', 10, '#0B0E12', 2)}${R(0, 0, 300, 6, accent(m), 3)}${nameplate(m, 100, 18, 100, 34)}${T(150, 72, m.model.slice(0, 26), 12.5, '#94A3B8')}
    ${R(22, 86, 196, 26, 'url(#rk-tray)', 3, '#0B0E12')}${R(22, 118, 196, 26, 'url(#rk-tray)', 3, '#0B0E12')}<circle cx="256" cy="102" r="13" fill="#1B2027" stroke="${m.reachable ? '#34D399' : '#475569'}" stroke-width="2.5"/>${led(256, 130, health(m), 4)}
    ${list.length ? list.map(bay) : vent(22, 156, 256, 236)}`;
}

export function towerRear(m, box) {
  const psus = Math.min(Math.max(box.psus, 1), 2);
  const card = m.members.find((x) => x.role === 'card');
  return html`${R(0, 0, 300, 420, 'url(#rk-steel)', 10, '#3B424B', 2)}${Array.from({ length: psus }, (_, i) => psu(16, 14 + i * 74, 268, 68, m.supplies[i]))}
    ${fan(222, 230, 52)}${vga(20, 176)}${usb(74, 172)}${usb(74, 187)}${serial(20, 204)}${card ? html`<g><title>${card.system || card.name}</title>${rj45(112, 172, card.reachable, 27, nicOf(card))}</g>` : ''}
    ${sockets(m).slice(0, 6).map((p, i) => socket(16 + (i % 3) * 46, 232 + Math.floor(i / 3) * 44, p))}
    ${[0, 1, 2, 3].map((i) => vent(20, 328 + i * 21, 262, 15, 'slit'))}`;
}

// ---- blade: its front only, the rest is inside the enclosure

export function blade(m, list) {
  return html`${R(0, 0, 1000, 130, 'url(#rk-black)', 6, '#0B0E12', 2)}${R(0, 0, 1000, 5, accent(m), 2)}${R(12, 22, 26, 86, 'url(#rk-latch)', 5, '#4B5563')}${R(962, 22, 26, 86, 'url(#rk-latch)', 5, '#4B5563')}
    ${list.map((d, i) => lying(56 + Math.floor(i / 2) * 174, 20 + (i % 2) * 46, 168, 42, d))}${plate(m, 62 + Math.ceil(list.length / 2) * 174, 18, 780 - Math.ceil(list.length / 2) * 174, 94)}
    ${led(880, 40, health(m), 5)}<circle cx="880" cy="84" r="13" fill="#1B2027" stroke="${m.reachable ? '#34D399' : '#475569'}" stroke-width="2.5"/>${usb(912, 60)}`;
}
