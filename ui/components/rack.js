// rack.js - front, rear and inside of a physical server or storage, drawn after its model, with what LibreNMS reads: disks, power
// supplies, network cards, processors, memory, fans. The models below are drawn from the guides of their makers; the others get the
// box of rack-chassis.js, or one made from what is read. The number of empty bays and the place of the cards are indicative.
// micasama - GPL-3.0-or-later

import { html } from '../core/html.js';
import { t } from '../core/i18n.js';
import { faceMark } from '../core/brands.js';
import { known, machineName } from '../core/equipment.js';
import { diskLevel, diskTitle, shortName } from './equipment-drawing.js';
import { chassisOf } from './rack-chassis.js';
import { blade, front, heightOf, nameplate, rear, towerFront, towerRear } from './rack-generic.js';
import { LIGHT, R, T, fan, led, lying, lying35, nicOf, psu, psuName, ring, rj45, screw, serial, sfp, standing, usb, vent, vga } from './rack-parts.js';

// ---- disks in their bays

// tapes and disks of another box, read through this server (« Tape Device 2:0 »), are not in its bays
const inBox = (m) => m.disks.filter((d) => !/\bdevice \d+:\d+$/i.test(d.name));

// Each disk in the bay of its number when the numbers say so (from `first`), else in the order LibreNMS gives.
function inBays(disks, count, first = 0) {
  const out = Array.from({ length: Math.max(count, disks.length) }, () => null);
  const numbers = disks.map((d, i) => Number(shortName(d.name, i)));
  const start = numbers.includes(0) ? 0 : numbers.includes(out.length) ? 1 : first;
  const sure = new Set(numbers).size === disks.length && numbers.every((n) => n >= start && n - start < out.length);
  disks.forEach((d, i) => { out[sure ? numbers[i] - start : i] = { n: numbers[i], level: diskLevel(d), title: diskTitle(d) }; });
  return out;
}

// ---- bodies

const ears = (h) => html`${R(0, 0, 1000, h, 'url(#rk-black)', 5, '#0B0E12')}${R(0, 0, 36, h, 'url(#rk-tray)', 5, '#0B0E12')}${R(964, 0, 36, h, 'url(#rk-tray)', 5, '#0B0E12')}`;
const frame = (w, h, body, m, side) => html`<svg class="rk" viewBox="-2 -2 ${w + 4} ${h + 4}" role="${side === 'rear' ? 'group' : 'img'}" aria-label="${`${machineName(m)} : ${t(`equipment.side.${side}`)}`}">${body}</svg>`;
const health = (m) => (m.health === 'ok' ? '#3B82F6' : m.health === 'unknown' ? '#475569' : '#FBBF24');
const dellEars = (m, h) => html`${ears(h)}<rect class="rk-led" x="9" y="14" width="5" height="26" rx="2.5" fill="${health(m)}"/>${R(8, h - 34, 20, 20, 'none', 10, '#64748B', 1.5)}${T(18, h - 20, 'i', 12, '#94A3B8', { w: 700 })}
  <circle cx="982" cy="22" r="9.5" fill="#1B2027" stroke="#34D399" stroke-width="1.8"/><path d="M982 17v5M978.6 19.6a4.4 4.4 0 1 0 6.8 0" stroke="#34D399" stroke-width="1.5" fill="none"/>${usb(970, h - 44)}${R(975, h - 22, 14, 6, '#0B0E12', 3, '#94A3B8')}`;

// The cards LibreNMS knows the place of (PCI bus of ESXi, « eth5a » of a Data Domain), four ports each at most.
const slotOf = (p) => p.slot || (/^eth(\d+)[a-d]$/.exec(p.name) || [])[1];
function cards(m) {
  const list = m.ports.filter(slotOf);
  return [...new Set(list.map(slotOf))].map((slot) => list.filter((p) => slotOf(p) === slot));
}
const wired = (m) => m.ports.filter((p) => /^eth\d+$/.test(p.name)).sort((a, b) => a.name.localeCompare(b.name));
const nic = (x, y, ports, w = 262) => html`${R(x, y, w, 34, 'url(#rk-steel)', 2, '#4B5563')}${screw(x + 10, y + 17)}${ports ? ports.slice(0, 4).map((p, i) => html`${sfp(x + 24 + i * 40, y + 5, p.up, p.name, p)}`) : ''}${ports ? '' : html`<rect x="${x + 22}" y="${y + 8}" width="${w - 40}" height="18" fill="url(#rk-slit)"/>`}
  ${ports ? html`<rect x="${x + 192}" y="${y + 8}" width="${w - 202}" height="18" fill="url(#rk-slit)"/>` : ''}`;

// ---- models

const isBoss = (m) => m.arrays.some((a) => /\bBOSS\b/.test(a.name)) && inBox(m).length <= 2;   // its two disks are cards at the rear
const isSmall = (m) => /R[23]\d0/.test(m.model);

function dell1u(m, side) {
  const disks = isBoss(m) ? [] : inBox(m);
  if (side === 'front') {
    const cols = isSmall(m) && disks.length <= 6 ? 3 : disks.length > 8 ? 5 : 4;
    const list = inBays(disks, cols * 2);
    const x = 54 + cols * 150;
    return frame(1000, 92, html`${dellEars(m, 92)}${list.map((d, i) => lying(48 + Math.floor(i / 2) * 150, 8 + (i % 2) * 40, 146, 36, d))}${vent(x, 8, 956 - x, 76)}
      ${cols === 5 ? '' : html`${faceMark('dell', x + 24, 24, 44, 44)}${R(x + 82, 32, 132, 28, '#14181D', 4, '#3B424B')}${T(x + 148, 51, m.model, 13.5, '#D5DBE3', { w: 700 })}`}`, m, side);
  }
  const [a, b] = cards(m);
  const small = isSmall(m);
  const ps = m.supplies;
  const card = m.members.find((x) => x.role === 'card');
  return frame(1000, 92, html`${R(0, 0, 1000, 92, 'url(#rk-steel)', 4, '#3B424B')}
    ${small ? '' : psu(8, 6, 178, 80, ps[0])}${psu(814, 6, 178, 80, small ? ps[0] : ps[1])}
    ${small ? html`${serial(24, 12)}${rj45(86, 12, null)}${rj45(114, 12, null)}${vent(150, 8, 240, 34, 'slit')}${nic(400, 7, null, 200)}${nic(606, 7, null, 200)}` : html`${nic(196, 7, a)}${vent(464, 7, 72, 34, 'slit')}${nic(542, 7, b)}`}
    ${vga(small ? 24 : 204, 57)}${usb(small ? 134 : 258, 54, false)}${usb(small ? 134 : 258, 68)}
    <g><title>iDRAC</title>${rj45(small ? 86 : 294, 56, card ? card.reachable : null, 26, card && nicOf(card))}${T(small ? 99 : 307, 53, 'iDRAC', 9.5, '#1F2937', { w: 700 })}</g>
    <circle cx="${small ? 180 : 338}" cy="66" r="6" fill="#1D4ED8" stroke="#1F2937"/>
    ${R(small ? 210 : 360, 52, 176, 32, '#2B313A', 3, '#1F2937')}${isBoss(m) ? inBays(inBox(m), 2).map((d, i) => d && html`<g><title>${d.title}</title>${R(366 + i * 84, 56, 80, 24, 'url(#rk-tray)', 3, '#0B0E12')}${led(376 + i * 84, 68, d.level)}${T(410 + i * 84, 73, `M.2 ${i}`, 12, '#F1F5F9', { w: 700 })}</g>`) : html`<rect x="${(small ? 210 : 360) + 6}" y="57" width="164" height="22" fill="url(#rk-slit)"/>`}
    ${small ? vent(400, 50, 400, 34, 'hex') : html`${R(546, 50, 258, 36, '#7B848E', 2, '#4B5563')}<rect x="556" y="57" width="238" height="22" fill="url(#rk-slit)"/>`}`, m, side);
}

function qnap1u(m, side) {
  const list = inBays(m.disks, 4);
  if (side === 'front') return frame(1000, 92, html`${ears(92)}${[0, 1, 2, 3].map((i) => lying35(44 + i * 208, 7, 204, 78, list[i], 'HDD '))}${R(880, 7, 78, 78, '#1B2027', 3, '#3B424B')}${T(919, 25, 'QNAP', 14, '#E5EAF3', { w: 800, s: 1 })}
    ${[m.reachable ? 'ok' : 'off', m.reachable && m.detailed ? 'ok' : 'off', 'off', 'off'].map((l, i) => led(894 + i * 16, 40, l, 2.8))}<circle cx="902" cy="66" r="10" fill="#20252B" stroke="#3B82F6" stroke-width="2"/>${usb(922, 60)}`, m, side);
  const up = wired(m);
  return frame(1000, 92, html`${R(0, 0, 1000, 92, 'url(#rk-steel)', 4, '#3B424B')}${psu(8, 6, 200, 80, null)}${vent(222, 8, 250, 76, 'hole')}${vent(484, 8, 160, 76, 'hole')}
    ${vga(664, 16)}${usb(664, 50)}${usb(664, 66)}${usb(696, 50)}${usb(696, 66)}${R(734, 52, 24, 12, '#0B0E12', 2, '#B91C1C', 2)}${rj45(780, 48, up[0] ? up[0].up : null, 30, up[0])}${rj45(818, 48, up[1] ? up[1].up : null, 30, up[1])}${T(795, 42, 'LAN 1', 11, '#1F2937', { w: 700 })}${T(833, 42, 'LAN 2', 11, '#1F2937', { w: 700 })}${vent(866, 8, 124, 76, 'slit')}`, m, side);
}

// Bays of a desktop model, from its name: DS920+ takes four disks, DS1522+ five. 0: not known.
const DS_BAYS = [[/^DS620slim/i, 6], [/^DS1\d\d(?!\d)/, 1], [/^DS[27]\d\d(?!\d)/, 2], [/^DS[49]\d\d(?!\d)/, 4], [/^DS(10|15)\d\d/, 5], [/^DS16\d\d/, 6], [/^DS18\d\d/, 8], [/^DS(2[14]|36)\d\d/, 12]];
function dsBays(m) {
  const found = DS_BAYS.find(([test]) => test.test(m.model));
  return found && m.disks.length <= found[1] ? found[1] : m.disks.length <= 8 ? m.disks.length : 0;
}

// a storage that stands on a desk, of any maker; bays: how many
function desktop(m, side, bays) {
  const slim = /slim/i.test(m.model);
  const list = inBays(m.disks, bays, 1);
  const [w, h] = slim ? [330, 290] : [Math.max(300, 88 + list.length * 88), 366];
  const inner = w - 88;
  if (side === 'front') {
    const bw = inner / list.length;
    return frame(w, h, html`${R(0, 0, w, h, 'url(#rk-black)', slim ? 16 : 12, '#0B0E12', 2)}${nameplate(m, 20, 11, 92, 27)}${T(w - 18, 30, m.model, 13, '#94A3B8', { a: 'end' })}
      ${list.map((d, i) => html`<g><title>${d ? d.title : ''}</title>${R(18 + i * bw, 46, bw - 6, h - 70, 'url(#rk-tray)', 4, '#050608')}<rect x="${24 + i * bw}" y="58" width="${bw - 18}" height="${h - 168}" fill="url(#rk-slit)" opacity=".9"/>${R(24 + i * bw, h - 98, bw - 18, 60, '#15191F', 4, '#4B5563')}${T(15 + i * bw + bw / 2, h - 62, d ? d.n : '', 20, '#E5EAF3', { w: 700 })}${led(15 + i * bw + bw / 2, h - 48, d ? d.level : 'off', 3)}${d ? ring(18 + i * bw, 46, bw - 6, h - 70, d.level) : ''}</g>`)}
      ${T(w - 30, 62, 'STATUS', 8.5)}${led(w - 30, 72, m.reachable ? 'ok' : 'off')}${list.slice(0, 5).map((d, i) => html`${T(w - 37, 97 + i * 21, `DISK ${i + 1}`, 8.5)}${led(w - 12, 94 + i * 21, m.reachable && d ? d.level : 'off')}`)}${usb(w - 42, h - 98)}<circle cx="${w - 30}" cy="${h - 48}" r="13" fill="#1B2027" stroke="${m.reachable ? '#3B82F6' : '#475569'}" stroke-width="2.5"/>`, m, side);
  }
  const eth = wired(m);
  const sockets = eth.length ? eth.slice(0, 4) : [null, null];
  const after = 36 + sockets.length * 38;
  const r = slim ? 78 : 88;
  const two = !slim && w > 400;
  return frame(w, h, html`${R(0, 0, w, h, 'url(#rk-black)', slim ? 16 : 12, '#0B0E12', 2)}${two ? html`${fan(w / 2 - 98, 112, r)}${fan(w / 2 + 98, 112, r)}` : fan(w / 2, slim ? 104 : 112, r)}
    ${sockets.map((p, i) => html`${rj45(24 + i * 38, h - 74, p ? p.up && m.reachable : null, 30, p)}${T(39 + i * 38, h - 80, `LAN ${i + 1}`, 10)}`)}${usb(after, h - 74)}${usb(after, h - 56)}
    <circle cx="${w - 40}" cy="${h - 62}" r="14" fill="#0B0E12" stroke="#94A3B8" stroke-width="2"/><circle cx="${w - 40}" cy="${h - 62}" r="4" fill="#B7BEC7"/>${T(w - 40, h - 80, 'DC IN', 10)}${vent(20, h - 36, w - 40, 22, 'slit')}`, m, side);
}

function dataDomain(m, side) {
  if (side === 'front') return frame(1000, 180, html`${ears(180)}${R(42, 6, 916, 168, '#0F1317', 6, '#3B424B')}<rect x="48" y="12" width="904" height="156" fill="url(#rk-hex)"/>${R(350, 60, 300, 60, '#14181D', 8, '#4B5563')}${faceMark('dell', 250, 52, 76, 76)}${T(500, 97, 'Data Domain', 25, '#E5EAF3', { w: 700 })}<rect class="rk-led" x="60" y="80" width="6" height="22" rx="3" fill="#3B82F6"/>`, m, side);
  const mgmt = m.ports.filter((p) => /^ethM/.test(p.name)).slice(0, 4);
  const slots = cards(m).slice(0, 3);
  return frame(1000, 180, html`${R(0, 0, 1000, 180, 'url(#rk-steel)', 4, '#3B424B')}${[0, 1, 2].map((r) => html`${nic(16, 10 + r * 40, null, 300)}`)}${[0, 1, 2].map((r) => nic(330, 10 + r * 40, slots[r], 300))}${[0, 1, 2].map((r) => nic(644, 10 + r * 40, null, 160))}
    ${psu(812, 8, 180, 80, null)}${psu(812, 94, 180, 80, null)}${vga(24, 146)}${serial(82, 146)}${usb(144, 142, false)}${usb(144, 157)}${rj45(182, 144, null, 26)}${T(195, 141, 'iDRAC', 9.5, '#1F2937', { w: 700 })}
    ${R(330, 134, 300, 40, 'url(#rk-zinc)', 3, '#4B5563')}${mgmt.map((p, i) => html`${rj45(352 + i * 36, 146, p.up, 28, p)}${T(366 + i * 36, 143, p.name.replace('eth', ''), 9.5, '#0B0E12', { w: 700 })}`)}`, m, side);
}

function powerStore(m, side) {
  const list = inBays(m.disks, 25);
  if (side === 'front') return frame(1000, 180, html`${ears(180)}${Array.from({ length: 25 }, (_, i) => standing(44 + i * 36.6, 8, 34, 164, list[i]))}`, m, side);
  const node = (y, name) => html`${R(4, y, 992, 84, 'url(#rk-zinc)', 3, '#2B313A')}${psu(12, y + 5, 190, 74, null)}${nic(214, y + 6, null, 250)}${nic(214, y + 44, null, 250)}${R(476, y + 6, 508, 72, 'url(#rk-steel)', 3, '#4B5563')}${[0, 1, 2, 3].map((i) => sfp(496 + i * 40, y + 28, null))}${rj45(680, y + 30, null, 28)}${rj45(714, y + 30, null, 28)}${usb(758, y + 35)}${vent(796, y + 12, 120, 60, 'hole')}${T(950, y + 50, name, 24, '#1F2937', { w: 800 })}`;
  return frame(1000, 180, html`${R(0, 0, 1000, 180, '#2B313A', 4)}${node(4, 'B')}${node(92, 'A')}`, m, side);
}

// ---- which drawing for which machine

const count = (m, max) => m.disks.length <= max;
const MODELS = [
  [(m) => m.brand === 'Dell' && /^PowerEdge R([2-4]\d0|6\d\d5?)(xs|xa)?$/.test(m.model) && inBox(m).length <= 10 && m.supplies.length <= 2, dell1u],
  [(m) => m.brand === 'Dell' && /^PowerStore/.test(m.model) && count(m, 25), powerStore],
  [(m) => m.brand === 'Dell' && m.members.some((x) => x.system === 'Data Domain'), dataDomain],
  [(m) => m.brand === 'QNAP' && /^TS-4\d\dU/.test(m.model) && count(m, 4), qnap1u],
];

// The box of a machine: { draw(m, side), tower, generated }, null when nothing is known of it. draw gives null for a side that is
// not to be seen (the rear of a blade).
function boxOf(m) {
  if (!['server', 'storage'].includes(m.kind)) return null;
  const known = MODELS.find(([test]) => test(m));
  if (known) return { draw: known[1] };
  if (m.brand === 'Synology' && /^DS\d/.test(m.model) && dsBays(m) > 0) return { draw: (x, side) => desktop(x, side, dsBays(x)), tower: true };
  const disks = inBox(m);
  const box = chassisOf(m, disks.length);
  if (!box) return null;
  if (box.nas) return { draw: (x, side) => desktop(x, side, box.nas), tower: true };
  const list = inBays(disks, box.count, 1);
  if (box.blade) return { draw: (x, side) => (side === 'front' ? frame(1000, 130, blade(x, list), x, side) : null) };
  if (!box.u) return { draw: (x, side) => frame(300, 420, side === 'front' ? towerFront(x, box, list) : towerRear(x, box), x, side), tower: true };
  return { draw: (x, side) => frame(1000, heightOf(box.u), side === 'front' ? front(x, box, list) : rear(x, box), x, side), generated: box.generated };
}
export const drawingOf = (m) => (boxOf(m) || {}).draw || null;
export const isTower = (m) => Boolean((boxOf(m) || {}).tower);
export const isGenerated = (m) => Boolean((boxOf(m) || {}).generated);
export const opens = (m) => m.kind === 'server' && Boolean(boxOf(m)) && !isTower(m) && m.processors.length > 0;   // inside() has something to show

export function inside(m) {
  const H = 470;
  const cpus = m.processors.slice(0, 2);
  const wide = 200 / cpus.length - (cpus.length - 1) * 4;
  const mods = m.modules;
  const half = Math.ceil(mods.length / 2);
  const gap = Math.min(24, 180 / Math.max(half, 1));
  const stick = (x, i) => html`<g><title>${mods[i].name}</title>${R(x, 168, 15, 142, '#0C5A3C', 2, '#06281B')}${[0, 1, 2, 3, 4].map((k) => R(x + 3, 176 + k * 26, 9, 20, '#111827', 1))}${R(x, 160, 15, 7, '#D5DBE3', 1)}${R(x, 311, 15, 7, '#D5DBE3', 1)}<circle class="rk-led" cx="${x + 7.5}" cy="328" r="3.4" fill="${LIGHT[mods[i].level]}"/>${T(x + 7.5, 345, mods[i].name.replace(/.*[. ]/, ''), 10.5, '#D1FAE5')}</g>`;
  const fans = m.fans;
  const step = 936 / Math.max(fans.length, 1);
  const [a, b] = cards(m);
  const slotCard = (x, ports) => html`${R(x, 12, 250, 116, '#134E3A', 4, '#0B3B2B')}${R(x, 6, 250, 12, 'url(#rk-steel)', 2)}${R(x + 88, 44, 72, 58, 'url(#rk-steel)', 3, '#4B5563')}${[0, 1, 2, 3, 4, 5].map((k) => R(x + 92 + k * 11.5, 46, 5, 54, '#5D6670', 1))}${ports.slice(0, 6).map((p, i) => html`${R(x + 14 + i * 40, 18, 30, 22, '#B7BEC7', 1)}${led(x + 29 + i * 40, 29, p.up ? 'ok' : 'off')}`)}${T(x + 125, 121, ports.map((p) => p.name).join('  '), 13, '#D1FAE5')}`;
  return frame(1000, H, html`${R(0, 0, 1000, H, 'url(#rk-zinc)', 6, '#2B313A', 2)}${R(12, 8, 976, H - 16, 'url(#rk-board)', 4)}
    ${m.supplies.slice(0, 2).map((s, i) => html`<g>${R(i ? 828 : 18, 12, 154, 132, 'url(#rk-steel)', 4, '#4B5563')}${vent((i ? 828 : 18) + 10, 90, 134, 44, 'hole')}${T(i ? 905 : 95, 42, psuName(s), 18, '#111827', { w: 800 })}${T(i ? 905 : 95, 64, [s.voltage_v && known(s.voltage_v, 'V'), s.current_a && known(s.current_a, 'A', 1)].filter(Boolean).join(' · '), 14, '#1F2937', { w: 600 })}${led(i ? 842 : 32, 28, s.level, 4.5)}</g>`)}
    ${a ? slotCard(212, a) : ''}${b ? slotCard(536, b) : ''}
    ${mods.slice(0, half).map((x, i) => stick(396 - (half - i) * gap, i))}${mods.slice(half).map((x, i) => stick(610 + i * gap, i + half))}
    ${isBoss(m) ? inBays(inBox(m), 2).map((d, i) => d && html`<g><title>${d.title}</title>${R(400 + i * 104, 130, 100, 22, 'url(#rk-steel)', 2, '#4B5563')}${led(411 + i * 104, 141, d.level)}${T(454 + i * 104, 146, `M.2 ${i}`, 12.5, '#111827', { w: 700 })}</g>`) : ''}
    ${cpus.map((cpu, i) => {
    const x = 402 + i * (wide + 8);
    return html`<g><title>${[cpu.name, cpu.model].filter(Boolean).join(' · ')}</title>${R(x, 158, wide, 172, 'url(#rk-steel)', 6, '#4B5563', 2)}${Array.from({ length: Math.floor((wide - 8) / 10.6) }, (_, n) => R(x + 7 + n * 10.6, 164, 5, 160, '#66707B', 1))}
      ${R(x + wide / 2 - 42, 202, 84, 84, '#0F1720', 8, LIGHT[cpu.level], 2.5)}${T(x + wide / 2, 230, cpu.name || t('equipment.cpu_n', { n: i + 1 }), 15)}${cpu.temperature_c === null ? '' : T(x + wide / 2, 262, known(cpu.temperature_c, '°C'), 21, '#F1F5F9', { w: 700 })}</g>`;
  })}
    ${fans.map((f, i) => html`<g><title>${f.name}</title>${R(34 + i * step, 356, step - 8, 64, '#1B2027', 5, '#0B0E12')}${fan(34 + i * step + (step - 8) / 2, 388, Math.min(27, step / 2 - 8))}</g>`)}
    ${R(12, 428, 976, 34, '#20252B', 3)}${(isBoss(m) ? [] : inBox(m)).slice(0, 6).map((d, i) => html`${R(48 + i * 150, 431, 146, 28, 'url(#rk-steel)', 2, '#4B5563')}${led(60 + i * 150, 445, diskLevel(d))}${T(126 + i * 150, 450, d.name.replace(/Solid State Disk/i, 'SSD').slice(0, 16), 12.5, '#111827', { w: 700 })}`)}`, m, 'inside');
}
