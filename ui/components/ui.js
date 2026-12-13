// ui.js - small pieces shared by the views: state chips, error boxes, bars, sortable tables.
// micasama - GPL-3.0-or-later

import { html } from '../core/html.js';
import { t, code } from '../core/i18n.js';
import { DataError } from '../core/data.js';
import { deviceSymbol } from '../core/icons.js';

// level: ok | warning | critical | muted | info
export function chip(level, text, title = '') {
  return html`<span class="chip chip-${level}" title="${title}">${text}</span>`;
}

export function healthLevel(state) {
  return { ok: 'ok', warning: 'warning', critical: 'critical', info: 'info' }[state] || 'muted';
}

export function loading() {
  return html`<div class="loading" role="status">${t('common.loading')}</div>`;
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

export function deviceName(device) {
  return device.name || device.dns_name || device.ip || device.mac || t('common.unknown');
}

export function proofLevel(level) {
  const tone = { manual: 'info', certain: 'ok', high: 'ok', probable: 'muted', to_check: 'warning', unknown: 'muted' }[level] || 'muted';
  return chip(tone, code('proof_level', level));
}

export function pageHeader(title, subtitle = '', actions = '') {
  return html`<div class="page-header"><div><h1>${title}</h1>${subtitle ? html`<p class="subtitle">${subtitle}</p>` : ''}</div>
    <div class="page-actions">${actions}</div></div>`;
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
  return { C: '°C', '%RH': '% HR' }[text] ?? text;
}
