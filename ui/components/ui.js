// ui.js - small pieces shared by the views: state chips, error boxes, bars, sortable tables.
// micasama - GPL-3.0-or-later

import { html } from '../core/html.js';
import { slowVerdict, deskVerdict, setDeskVerdict, setPortsIgnored } from '../core/choices.js';
import { t, code } from '../core/i18n.js';
import { DataError } from '../core/data.js';
import { UI_URL } from '../core/settings.js';
import { deviceSymbol, icon, tileIcon } from '../core/icons.js';
import { setHeader } from './header.js';

// level: ok | warning | critical | muted | info
export function chip(level, text, title = '') {
  return html`<span class="chip chip-${level}" title="${title}">${text}</span>`;
}

// Wi-Fi access points hanging from a switch or a port, amber as soon as one is offline: never counted as links.
export function accessPointChip({ total, offline }, text = '') {
  const label = text || (offline ? t('access_points.badge_offline', { count: offline, total }) : t('access_points.badge', { count: total }));
  return html`<span class="chip chip-ap${offline ? ' down' : ''}" title="${t('access_points.badge_help')}">${icon('wifi_small', 13)}${label}</span>`;
}

// Cameras plugged into a switch, or (behind) only seen through a port that leads to other equipment. No state:
// LibrePulse knows them from the MAC tables, nothing pings them.
export function cameraChip(count, { behind = false, text = '' } = {}) {
  const key = behind ? 'map.cameras_behind' : 'map.cameras';
  return html`<span class="chip chip-camera${behind ? ' behind' : ''}" title="${t(`${key}_help`)}">${icon('camera_small', 13)}${text || t(key, { count })}</span>`;
}

// « Comment c'est détecté ? » (3.3.1): what is read, the threshold, the delay and the limits of an alert, in docs/DETECTION.md
// (ui/docs/detection.html). section: anchor of its title there.
export function howDetected(section) {
  return html`<a class="text-link how-detected" href="${new URL(`docs/detection.html#d-${section}`, UI_URL).href}">${t('common.how_detected')}</a>`;
}

export function loading() {
  return html`<div class="loading" role="status"><span class="sr-only">${t('common.loading')}</span><div class="skeleton"></div><div class="skeleton short"></div></div>`;
}

export function empty(text) {
  return html`<p class="empty">${text}</p>`;
}

export function errorBox(error) {
  if (error instanceof DataError) {
    return html`<div class="error-box" role="alert"><strong>${t(`errors.${error.kind}`, { path: error.path, detail: error.detail })}</strong>
      <p>${t(`errors.${error.kind}_help`)}</p></div>`;
  }
  return html`<div class="error-box" role="alert"><strong>${t('errors.unexpected')}</strong><p>${String(error && error.message)}</p></div>`;
}

// Horizontal bar 0-100 %, drawn in SVG (no inline style: the page runs under a strict Content-Security-Policy).
export function bar(percentValue, level = 'ok') {
  const p = Math.max(0, Math.min(100, Number(percentValue) || 0));
  return html`<svg class="bar bar-${level}" viewBox="0 0 100 6" preserveAspectRatio="none" aria-hidden="true">
    <rect class="bar-track" x="0" y="0" width="100" height="6" rx="3"/><rect class="bar-fill" x="0" y="0" width="${p}" height="6" rx="3"/></svg>`;
}

export function deviceType(type) {
  return html`<span class="device-type" title="${code('device_type', type)}">${deviceSymbol(type)}</span>`;
}

// Its name (fixed by hand, reverse DNS, or announced in LLDP), else its MAC address and vendor: never an invented name.
export function deviceName(device) {
  return device.name || [device.mac, device.vendor && `(${device.vendor})`].filter(Boolean).join(' ') || t('common.unknown');
}

export function proofLevel(level, why = '') {
  const tone = { manual: 'info', certain: 'ok', high: 'ok', probable: 'muted', to_check: 'warning', unknown: 'muted' }[level] || 'muted';
  return chip(tone, code('proof_level', level), why);
}

// Title and subtitle of a view go to the page header (as in 2.10.1); only the actions stay in the view.
export function pageHeader(title, subtitle = '', actions = '') {
  setHeader({ title, subtitle, back: true });
  return actions ? html`<div class="page-actions">${actions}</div>` : '';
}

// Sortable tables: <th data-sort="text|number"> and <td data-value="..."> (optional, else the cell text).
export function makeSortable(root) {
  root.addEventListener('click', (event) => {
    const th = event.target.closest('th[data-sort]');
    if (!th || !root.contains(th)) return;
    const table = th.closest('table');
    const index = [...th.parentElement.children].indexOf(th);
    const numeric = th.dataset.sort === 'number';
    const ascending = th.getAttribute('aria-sort') !== 'ascending';
    table.querySelectorAll('th[aria-sort]').forEach((h) => h.removeAttribute('aria-sort'));
    th.setAttribute('aria-sort', ascending ? 'ascending' : 'descending');
    const body = table.tBodies[0];
    const value = (row) => {
      const c = row.children[index];
      const v = c ? (c.dataset.value ?? c.textContent.trim()) : '';
      return numeric ? Number(v) || 0 : v;
    };
    const rows = [...body.rows].sort((a, b) => {
      const x = value(a);
      const y = value(b);
      const r = numeric ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true, sensitivity: 'base' });
      return ascending ? r : -r;
    });
    body.append(...rows);
  });
}

// Normalises a MAC address typed in any common form (aa-bb-..., aabb.ccdd.eeff, AABBCCDDEEFF).
export function normaliseMac(text) {
  const hex = String(text).toLowerCase().replace(/[^0-9a-f]/g, '');
  return hex.length === 12 ? hex.match(/../g).join(':') : null;
}

// "Fan 1" rather than "Fan Fan 1": the category is said only when the name does not say it already.
export function componentLabel(c) {
  const category = code('health_category', c.category);
  return String(c.name).toLowerCase().includes(category.toLowerCase()) ? c.name : `${category} ${c.name}`;
}

// Unit of a health component, as the contract writes it ("C", "%RH"...), for display.
export function unit(text) {
  return code('unit', text);
}

// Ripple from the point clicked (tiles, entity heads), as in 2.10.1. Position set through the CSSOM: allowed by the CSP.
export function ripple(event, element) {
  const box = element.getBoundingClientRect();
  const size = Math.max(box.width, box.height) * 2;
  const wave = document.createElement('span');
  wave.className = 'ripple';
  const x = event.clientX ? event.clientX - box.left : box.width / 2;   // keyboard: from the middle
  const y = event.clientY ? event.clientY - box.top : 30;
  wave.style.setProperty('--x', `${x}px`);
  wave.style.setProperty('--y', `${y}px`);
  wave.style.setProperty('--size', `${size}px`);
  element.append(wave);
  wave.addEventListener('animationend', () => wave.remove());
}

// Light that follows the mouse on a card (switch cards of the home page), as in 2.10.1.
export function followPointer(root, selector) {
  root.addEventListener('pointermove', (event) => {
    const card = event.target.closest(selector);
    if (!card) return;
    const box = card.getBoundingClientRect();
    card.style.setProperty('--px', `${event.clientX - box.left}px`);
    card.style.setProperty('--py', `${event.clientY - box.top}px`);
  });
}

// Widths in percent written as data-w="42" (gauges, mini bars): applied through the CSSOM, allowed by the CSP.
export function applyWidths(root) {
  root.querySelectorAll('[data-w]').forEach((element) => {
    element.style.width = `${Math.max(0, Math.min(100, Number(element.dataset.w) || 0))}%`;
  });
}

// Badge of a device as in 2.10.1: picture of its type in a soft colour, short vendor name as a tag underneath.
const TYPE_PICTURES = {
  workstation: 'computer', laptop: 'laptop', phone: 'phone', printer: 'printer', camera: 'camera', access_point: 'wifi', server: 'server',
  storage: 'disk', virtual_machine: 'chip', virtual_host: 'server', building_automation: 'tuning', payment_terminal: 'payment', access_control: 'lock',
  audio_video: 'screen', firewall: 'shield', isp_router: 'box', switch: 'switch', ups: 'battery', mobile: 'phone', iot: 'chip', office_equipment: 'desk',
  mini_pc: 'chip', management_card: 'tuning', wifi_controller: 'wifi', network_device: 'ports', wifi_client: 'wifi', unknown: 'ports',
};
// Vendor detection table: a short, readable name for the tag of the badge.
const VENDOR_MARKS = [[/mitel|aastra/i, 'Mitel'], [/hewlett|\bhp\b|hp inc/i, 'HP'], [/lenovo/i, 'Lenovo'], [/\bdell\b/i, 'Dell'], [/apple/i, 'Apple'],
  [/cisco/i, 'Cisco'], [/aruba/i, 'Aruba'], [/ruckus/i, 'Ruckus'], [/hikvision/i, 'Hikvision'], [/\baxis\b/i, 'Axis'], [/brother/i, 'Brother'],
  [/canon/i, 'Canon'], [/xerox/i, 'Xerox'], [/kyocera/i, 'Kyocera'], [/ricoh/i, 'Ricoh'], [/samsung/i, 'Samsung'], [/intel/i, 'Intel'],
  [/microsoft/i, 'Microsoft'], [/vmware/i, 'VMware'], [/yealink/i, 'Yealink'], [/polycom|\bpoly\b/i, 'Poly'], [/asus/i, 'Asus'], [/fujitsu/i, 'Fujitsu'],
  [/\bacer\b/i, 'Acer'], [/\bapc\b|schneider|american power/i, 'APC'], [/eaton/i, 'Eaton'], [/epson/i, 'Epson'], [/lexmark/i, 'Lexmark'], [/konica/i, 'Konica'],
  [/sharp/i, 'Sharp'], [/synology/i, 'Synology'], [/raspberry/i, 'Raspberry']];

export function deviceBadge(type, vendor = '', size = 40) {
  const found = VENDOR_MARKS.find(([re]) => re.test(vendor || ''));
  return html`<span class="device-badge type-${TYPE_PICTURES[type] ? type : 'unknown'} size-${size}" title="${code('device_type', type)}${vendor ? ` · ${vendor}` : ''}">
    ${tileIcon(TYPE_PICTURES[type] || 'ports', Math.round(size * 0.56))}${found ? html`<em>${found[1]}</em>` : ''}</span>`;
}

// « Confirmer » and « Faux positif » on a suspected desk switch; the same button again takes the verdict back
export function deskButtons(deviceId, p, port = p.port) {
  const v = deskVerdict(deviceId, p.port_id);
  const button = (verdict) => html`<button type="button" class="detail-button${v === verdict ? ' on' : ''}" data-desk="${deviceId}|${p.port_id}|${verdict}" data-port-name="${port}" data-description="${p.description || ''}"
    aria-pressed="${v === verdict}" title="${t(`desk.help.${verdict}`)}">${t(`desk.button.${verdict}`)}</button>`;
  return html`<span class="detail-buttons">${button('confirmed')}${button('rejected')}</span>`;
}

// Text of the « switchs de bureau » tiles: how many are still to check among them.
export const deskText = (total, check) => (check === total ? t('desk.tile_suspected') : check ? t('desk.tile_mixed', { check }) : t('desk.tile_confirmed'));

// Click on one of these buttons. The page is drawn again at once; the server is told meanwhile.
export function deskButtonClicked(button) {
  const [device, port, verdict] = button.dataset.desk.split('|');
  setDeskVerdict(Number(device), Number(port), verdict, { port: button.dataset.portName, description: button.dataset.description });
}

// « C'est normal » (wanted slow: the marker goes) and « À vérifier » (kept, on the intervention sheet); the same button again takes it back
export function verdictButtons(deviceId, portId) {
  const v = slowVerdict(deviceId, portId);
  const button = (verdict, label, help) => html`<button type="button" class="detail-button${v === verdict ? ' on' : ''}" data-slow="${deviceId}|${portId}|${verdict}" title="${help}">${label}</button>`;
  return html`<span class="detail-buttons">${button('normal', t('home.slow.normal'), t('home.slow.normal_help'))}${button('check', t('home.slow.check'), t('home.slow.check_help'))}</span>`;
}

// « Ignorer » (the outages of these ports are not reported any more) or « Signaler à nouveau »; ports: ports or findings.
export function ignorePortsButton(deviceId, ports, ignored, text = t(ignored ? 'ignored_ports.again' : 'ignored_ports.ignore')) {
  const list = ports.map((p) => ({ port_id: p.port_id, port: p.port || p.short_name || p.name, description: p.description || '' }));
  return html`<button type="button" class="detail-button" data-ignore-ports="${deviceId}" data-ports="${JSON.stringify(list)}" data-ignored="${ignored ? 'no' : 'yes'}"
    title="${t(ignored ? 'ignored_ports.again_help' : 'ignored_ports.ignore_help')}">${text}</button>`;
}

// Click on this button. The page is drawn again at once; the server is told meanwhile.
export function ignorePortsClicked(button) {
  setPortsIgnored(Number(button.dataset.ignorePorts), JSON.parse(button.dataset.ports), button.dataset.ignored === 'yes');
}
