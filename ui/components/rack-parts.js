// rack-parts.js - the parts of the drawn faceplates (components/rack.js): sheets, grilles, ports, power supplies, fans, disk trays,
// in SVG. x, y: top left corner; a level gives the colour of a light; a disk is { n, level, title } or null for an empty bay.
// micasama - GPL-3.0-or-later

import { html } from '../core/html.js';

export const LIGHT = { ok: '#34D399', warning: '#FBBF24', critical: '#F87171', unknown: '#475569', off: '#334155' };
export const T = (x, y, s, size = 14, fill = '#94A3B8', more = {}) => html`<text x="${x}" y="${y}" font-size="${size}" fill="${fill}" text-anchor="${more.a || 'middle'}" font-weight="${more.w || 500}" letter-spacing="${more.s || 0}">${s}</text>`;
export const R = (x, y, w, h, fill, r = 2, stroke = '', sw = 1) => html`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}" stroke="${stroke || 'none'}" stroke-width="${sw}"/>`;
export const led = (x, y, level, r = 3.2) => html`<circle class="${level === 'off' ? '' : 'rk-led'}" cx="${x}" cy="${y}" r="${r}" fill="${LIGHT[level] || LIGHT.off}"/>`;

// Shared by every drawing of the page: to put once in it.
export const rackDefs = html`<svg class="shared-defs" aria-hidden="true" focusable="false"><defs>
  <linearGradient id="rk-steel" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#C9CFD6"/><stop offset=".5" stop-color="#9AA3AD"/><stop offset="1" stop-color="#737C87"/></linearGradient>
  <linearGradient id="rk-zinc" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8B949E"/><stop offset="1" stop-color="#5D6670"/></linearGradient>
  <linearGradient id="rk-black" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#343A42"/><stop offset=".12" stop-color="#23282F"/><stop offset="1" stop-color="#14171C"/></linearGradient>
  <linearGradient id="rk-tray" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3A414A"/><stop offset="1" stop-color="#20252B"/></linearGradient>
  <linearGradient id="rk-latch" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#DDE2E8"/><stop offset="1" stop-color="#8C96A1"/></linearGradient>
  <linearGradient id="rk-board" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#14402F"/><stop offset="1" stop-color="#0C2A20"/></linearGradient>
  <pattern id="rk-hex" width="9" height="15.6" patternUnits="userSpaceOnUse"><path d="M4.5 .8l3.3 1.9v3.8L4.5 8.4 1.2 6.5V2.7z M0 8.6l3.3 1.9v3.8L0 16.2M9 8.6l-3.3 1.9v3.8L9 16.2" fill="#07090C" stroke="#4B5563" stroke-width=".7"/></pattern>
  <pattern id="rk-hole" width="7" height="7" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1.7" fill="#0B0E12"/><circle cx="5.5" cy="5.5" r="1.7" fill="#0B0E12"/></pattern>
  <pattern id="rk-slit" width="6" height="8" patternUnits="userSpaceOnUse"><rect x="1" y="1" width="3" height="6" rx="1.5" fill="#0B0E12"/></pattern>
</defs></svg>`;
export const vent = (x, y, w, h, kind = 'hex') => html`${R(x, y, w, h, '#15191F', 3)}<rect x="${x + 2}" y="${y + 2}" width="${w - 4}" height="${h - 4}" fill="url(#rk-${kind})"/>`;

// ---- small parts

// A port of the machine is a button that opens its sheet (components/machine-links.js); without one, only a drawing.
export const nicOf = (member) => ({ key: `member-${member.device_id}`, name: member.system || member.name });
const jack = (x, y, w, port, body) => (port ? html`<g class="nic" data-nic="${port.key || port.name}" tabindex="0" role="button" aria-label="${port.name}">${body}<rect class="nic-ring" x="${x - 3}" y="${y - 3}" width="${w + 6}" height="30" rx="4"/></g>` : body);
export const rj45 = (x, y, up, w = 24, port = null) => jack(x, y, w, port, html`${R(x, y, w, 21, '#C3C9D0', 2, '#4B5563')}${R(x + 3, y + 4, w - 6, 14, '#0B0E12', 1)}${R(x + w / 2 - 4, y + 1, 8, 5, '#0B0E12', 0)}${up === null ? '' : R(x + 3, y + 1, 5, 3, up ? '#34D399' : '#475569', 0)}${up ? R(x + w - 8, y + 1, 5, 3, '#FBBF24', 0) : ''}`);
export const sfp = (x, y, up, title, port = null) => jack(x, y, 32, port, html`<g><title>${title || ''}</title>${R(x, y, 32, 20, '#D3D8DE', 1.5, '#4B5563')}${R(x + 3, y + 3, 26, 14, '#0B0E12', 1)}${up ? html`${R(x + 5, y + 5, 22, 10, '#3B82F6', 1)}${R(x + 13, y + 8, 6, 4, '#0B0E12', 1)}` : ''}<path d="M${x + 12} ${y + 25}l4 -4 4 4z" fill="${up ? '#34D399' : '#3B4654'}"/></g>`);
export const usb = (x, y, blue = true) => html`${R(x, y, 24, 10, '#C3C9D0', 1, '#4B5563')}${R(x + 2, y + 2, 20, 6, '#0B0E12', 0)}${R(x + 4, y + 5, 16, 2, blue ? '#2563EB' : '#E5E7EB', 0)}`;
export const vga = (x, y) => html`<path d="M${x} ${y}h44l-4 18h-36z" fill="#1D4ED8" stroke="#C3C9D0" stroke-width="2"/>${[0, 1, 2].map((r) => [0, 1, 2, 3, 4].map((c) => html`<circle cx="${x + 10 + c * 6 - r}" cy="${y + 4.5 + r * 4.5}" r="1.2" fill="#0B1220"/>`))}`;
export const serial = (x, y) => html`<path d="M${x} ${y}h44l-4 18h-36z" fill="#0B0E12" stroke="#C3C9D0" stroke-width="2"/>${[0, 1].map((r) => [0, 1, 2, 3, 4].slice(r).map((c) => html`<circle cx="${x + 10 + c * 6 - r * 3}" cy="${y + 6 + r * 6}" r="1.3" fill="#D1D5DB"/>`))}`;
export const inlet = (x, y) => html`<path d="M${x} ${y + 5}l6 -5h26l6 5v22h-38z" fill="#0B0E12" stroke="#4B5563"/>${[8, 17, 26].map((d, i) => R(x + d, y + (i === 1 ? 8 : 12), 3.5, 9, '#B7BEC7', 0.5))}`;
export const screw = (x, y) => html`<circle cx="${x}" cy="${y}" r="3.4" fill="#A6AEB8" stroke="#4B5563"/><path d="M${x - 2} ${y}h4M${x} ${y - 2}v4" stroke="#4B5563"/>`;

// « Power Supply 2 »: PS2
export const psuName = (s) => (s.name.length <= 4 ? s.name : `PS${(/(\d+)\D*$/.exec(s.name) || ['', ''])[1]}`);
export function psu(x, y, w, h, s) {
  return html`<g><title>${s ? [s.name, s.text].filter(Boolean).join(' · ') : ''}</title>${R(x, y, w, h, 'url(#rk-zinc)', 3, '#2B313A')}${vent(x + 5, y + 5, w - 62, h - 10)}${inlet(x + w - 50, y + h / 2 - 15)}
    ${R(x + w - 9, y + 6, 6, h - 12, '#D9480F', 2)}${s ? led(x + w - 50, y + h - 9, s.level, 3.6) : ''}${s ? html`${R(x + 10, y + h / 2 - 11, 46, 22, '#0B0E12', 4, '#4B5563')}${T(x + 33, y + h / 2 + 5, psuName(s), 13, '#E5EAF3', { w: 700 })}` : ''}</g>`;
}
export const fan = (x, y, r) => html`<circle cx="${x}" cy="${y}" r="${r}" fill="#0E1116" stroke="#4B5563" stroke-width="2"/><g>${[0, 1, 2, 3, 4, 5, 6].map((i) => html`<path transform="rotate(${i * 51.4} ${x} ${y})" d="M${x} ${y - r * 0.24}c${r * 0.1} ${-r * 0.3} ${r * 0.3} ${-r * 0.55} ${r * 0.48} ${-r * 0.56}c${r * 0.06} ${r * 0.3} ${-r * 0.1} ${r * 0.55} ${-r * 0.3} ${r * 0.68}z" fill="#59636F"/>`)}</g><circle cx="${x}" cy="${y}" r="${r * 0.26}" fill="#2B313A" stroke="#64748B"/>${[0.45, 0.66, 0.86].map((k) => html`<circle cx="${x}" cy="${y}" r="${r * k}" fill="none" stroke="#8B949E" stroke-width="1.4" opacity=".75"/>`)}<path d="M${x - r} ${y}h${2 * r}M${x} ${y - r}v${2 * r}" stroke="#8B949E" stroke-width="1.4" opacity=".55"/>`;

// ---- disks: a tray with its number and its light, circled when LibreNMS reports a fault

export const ring = (x, y, w, h, level) => (['critical', 'warning'].includes(level) ? html`<rect class="rk-fault" x="${x - 1}" y="${y - 1}" width="${w + 2}" height="${h + 2}" rx="4" fill="${LIGHT[level]}" fill-opacity=".22" stroke="${LIGHT[level]}" stroke-width="3"/>` : '');

const active = (d) => (d.level === 'unknown' ? 'off' : 'ok');

// 2.5-inch lying down, as in a server of one unit
export function lying(x, y, w, h, d) {
  if (!d) return html`${R(x, y, w, h, '#171B21', 3, '#2B313A')}<rect x="${x + 4}" y="${y + 4}" width="${w - 8}" height="${h - 8}" fill="url(#rk-hex)" opacity=".75"/>`;
  return html`<g><title>${d ? d.title : ''}</title>${R(x, y, w, h, 'url(#rk-tray)', 3, '#0B0E12')}<rect x="${x + 30}" y="${y + 5}" width="${w - 62}" height="${h - 10}" fill="url(#rk-hex)"/>
    ${R(x + w - 26, y + 3, 22, h - 6, 'url(#rk-latch)', 3, '#4B5563')}${R(x + w - 19, y + h / 2 - 5, 8, 10, '#5D6670', 2)}
    ${led(x + 9, y + 10, d.level)}${led(x + 9, y + h - 10, active(d), 2.4)}${T(x + 21, y + h / 2 + 5, d.n, 14, '#F1F5F9', { w: 700 })}${ring(x, y, w, h, d.level)}</g>`;
}
// 3.5-inch lying down
export const lying35 = (x, y, w, h, d, label) => (!d ? lying(x, y, w, h, null) : html`<g><title>${d.title}</title>${R(x, y, w, h, 'url(#rk-tray)', 3, '#0B0E12')}<rect x="${x + 12}" y="${y + 10}" width="${w - 62}" height="${h - 34}" fill="url(#rk-slit)"/>
    ${R(x + w - 42, y + 8, 32, h - 16, '#2B313A', 4, '#55606D')}${R(x + w - 36, y + 14, 20, 12, '#59636F', 3)}
    ${led(x + 17, y + h - 13, d.level)}${led(x + 28, y + h - 13, active(d), 2.4)}${T(x + 42, y + h - 8, `${label}${d.n}`, 13, '#F1F5F9', { a: 'start', w: 700 })}${ring(x, y, w, h, d.level)}</g>`);
// standing up
export function standing(x, y, w, h, d) {
  return html`<g><title>${d ? d.title : ''}</title>${R(x, y, w, h, 'url(#rk-tray)', 3, '#0B0E12')}<rect x="${x + 4}" y="${y + 24}" width="${w - 8}" height="${h - 58}" fill="url(#rk-hex)" opacity="${d ? 1 : 0.8}"/>
    ${R(x + 4, y + h - 30, w - 8, 24, d ? 'url(#rk-latch)' : '#3B424B', 3)}${d ? html`${led(x + w / 2 - 5, y + 12, d.level)}${T(x + w / 2, y + h - 13, d.n, 12, '#111827', { w: 700 })}` : html`${led(x + w / 2, y + 12, 'off', 2.6)}`}${d ? ring(x, y, w, h, d.level) : ''}</g>`;
}
