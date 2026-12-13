// faceplate.js - draws the front of a switch (one drawing per stack member) in SVG: copper ports in two rows (odd on
// top, even below, blocks of six), cages (SFP, QSFP...) on the right. Colours come from faceplate.css classes.
// micasama - GPL-3.0-or-later

import { html } from '../core/html.js';
import { t, code } from '../core/i18n.js';
import { speed, bitRate } from '../core/format.js';

const W = 30;          // copper port pitch
const H = 26;
const GAP = 12;        // between blocks of six columns
const X0 = 176;        // ports start after the label area
const ROWS = [34, 34 + H + 18];

export function portState(p) {
  if (p.admin_status === 'down') return 'disabled';
  if (p.oper_status !== 'up') return 'down';
  if ((p.errors_in_per_second || 0) + (p.errors_out_per_second || 0) > 0) return 'errors';
  if (p.outages_24h > 0) return 'flapping';
  if ((p.utilisation_percent || 0) >= 70) return 'busy';
  return 'up';
}

export function portTitle(p) {
  const lines = [`${p.short_name || p.name}${p.description ? ` · ${p.description}` : ''}`,
    `${code('oper_status', p.oper_status)}${p.oper_status === 'up' ? ` · ${speed(p.speed_bps)}` : ''}`];
  if (p.oper_status === 'up') lines.push(`↓ ${bitRate(p.traffic_in_bps)} · ↑ ${bitRate(p.traffic_out_bps)}`);
  const network = p.neighbours.find((n) => n.network);
  if (network) lines.push(`${t('port.neighbour')} : ${network.name}`);
  else if (p.devices.length) lines.push(`${p.devices[0].name || p.devices[0].mac}${p.devices.length > 1 ? ` +${p.devices.length - 1}` : ''}`);
  if (p.poe) lines.push(`PoE : ${code('poe', p.poe)}`);
  if (p.desk_switch) lines.push(t('port.desk_switch_short'));
  return lines.join('\n');
}

function portShape(p, x, y, w, selected) {
  const state = portState(p);
  const classes = ['port', `p-${state}`, selected ? 'selected' : '', p.watch ? 'watched' : '', p.desk_switch ? 'desk' : ''].filter(Boolean).join(' ');
  const cage = p.medium !== 'rj45' || p.mixed_medium === 'fiber';
  const label = p.number ?? '';
  return html`<g class="${classes}" data-port="${p.port_id}" tabindex="0" role="button" aria-label="${p.short_name || p.name}">
    <title>${portTitle(p)}</title>
    <rect class="port-body${cage ? ' cage' : ''}" x="${x}" y="${y}" width="${w}" height="${H}" rx="3"/>
    ${cage ? '' : html`<rect class="port-latch" x="${x + w / 2 - 5}" y="${y + H - 7}" width="10" height="5" rx="1"/>`}
    <circle class="led" cx="${x + 5}" cy="${y + 5}" r="2.6"/>
    ${p.poe === 'delivering' ? html`<circle class="poe" cx="${x + w - 5}" cy="${y + 5}" r="2.2"/>` : ''}
    ${p.desk_switch ? html`<text class="desk-mark" x="${x + w / 2}" y="${y + H / 2 + 3}">D</text>` : ''}
    <text class="port-number" x="${x + w / 2}" y="${y > ROWS[0] ? y + H + 11 : y - 4}">${label}</text></g>`;
}

function memberDrawing(device, member, ports, selectedId, stacked) {
  const copper = ports.filter((p) => p.medium === 'rj45' && p.mixed_medium !== 'fiber');
  const cages = ports.filter((p) => p.medium !== 'rj45' || p.mixed_medium === 'fiber');
  const numbered = copper.filter((p) => Number.isInteger(p.number));
  const loose = copper.filter((p) => !Number.isInteger(p.number));
  const highest = Math.max(member.copper_ports || 0, ...numbered.map((p) => p.number), 0);
  const columns = Math.ceil(highest / 2) + Math.ceil(loose.length / 2);
  const blocks = Math.ceil(columns / 6);
  const copperWidth = columns * W + Math.max(0, blocks - 1) * GAP;
  const cageCols = cages.length > 2 ? Math.ceil(cages.length / 2) : cages.length;
  const cageWidth = cageCols * 38;
  const width = X0 + copperWidth + (cages.length ? 30 + cageWidth : 0) + 24;
  const height = 120;
  const byNumber = new Map(numbered.map((p) => [p.number, p]));
  const shapes = [];
  const place = (col) => X0 + col * W + Math.floor(col / 6) * GAP;
  for (let n = 1; n <= Math.ceil(highest / 2) * 2; n += 1) {
    const col = Math.ceil(n / 2) - 1;
    const row = n % 2 ? 0 : 1;
    const p = byNumber.get(n);
    shapes.push(p ? portShape(p, place(col), ROWS[row], W - 4, p.port_id === selectedId)
      : html`<rect class="port-empty" x="${place(col)}" y="${ROWS[row]}" width="${W - 4}" height="${H}" rx="3"/>`);
  }
  loose.forEach((p, i) => {
    const col = Math.ceil(highest / 2) + Math.floor(i / 2);
    shapes.push(portShape(p, place(col), ROWS[i % 2], W - 4, p.port_id === selectedId));
  });
  const xc = X0 + copperWidth + 30;
  cages.forEach((p, i) => {
    const two = cages.length > 2;
    const col = two ? Math.floor(i / 2) : i;
    const row = two ? i % 2 : 0;
    shapes.push(portShape(p, xc + col * 38, two ? ROWS[row] : ROWS[0] + 22, 34, p.port_id === selectedId));
  });
  const model = String(device.model || '').slice(0, 26);
  return html`<svg class="faceplate" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="group"
      aria-label="${t('switch.faceplate_of', { name: device.name })}${stacked ? ` ${t('switch.member', { member: member.member })}` : ''}">
    <rect class="chassis" x="1" y="1" width="${width - 2}" height="${height - 2}" rx="8"/>
    <rect class="chassis-line" x="10" y="${height - 6}" width="${width - 20}" height="2.5" rx="1"/>
    <text class="brand-text" x="16" y="36">${String(device.brand || '').toUpperCase().slice(0, 13)}</text>
    <text class="model-text" x="16" y="54">${model}</text>
    ${stacked ? html`<text class="member-text" x="16" y="72">${t('switch.member', { member: member.member })}</text>` : ''}
    <circle class="${device.reachable ? 'sys-led on' : 'sys-led'}" cx="20" cy="94" r="4"/><text class="sys-text" x="30" y="98">SYS</text>
    ${shapes}</svg>`;
}

export function faceplate(doc, selectedId = null) {
  const ports = doc.ports.filter((p) => p.medium !== 'management');
  const members = doc.members.length ? doc.members : [{ member: 1, copper_ports: 0 }];
  const stacked = members.length > 1;
  return html`${members.map((m) => {
    const own = ports.filter((p) => (stacked ? p.member === m.member : true));
    return own.length || !stacked ? html`<div class="faceplate-wrap">${memberDrawing(doc.device, m, own, selectedId, stacked)}</div>` : '';
  })}`;
}

export function legend() {
  const items = ['up', 'busy', 'flapping', 'errors', 'down', 'disabled'];
  return html`<ul class="faceplate-legend">${items.map((s) => html`<li><span class="swatch p-${s}"></span>${t(`faceplate.${s}`)}</li>`)}
    <li><span class="swatch poe-swatch"></span>${t('faceplate.poe')}</li><li><span class="swatch desk-swatch">D</span>${t('faceplate.desk')}</li>
    <li><span class="swatch watch-swatch"></span>${t('faceplate.watched')}</li></ul>`;
}
