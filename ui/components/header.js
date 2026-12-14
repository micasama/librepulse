// header.js - the page header of 2.10.1: logo, back link, title, subtitle, state of the data on the right.
// micasama - GPL-3.0-or-later
//
// The frame (app.js) draws the header once; each view then sets its own title and subtitle with setHeader().

import { html, render } from '../core/html.js';
import { t, language } from '../core/i18n.js';

let defaults = { title: '', subtitle: '', status: '' };

function slot(id, content) {
  const element = document.getElementById(id);
  if (element) render(element, html`${content}`);
}

// back: true shows « ← All switches » above the title (every view but the home page).
export function setHeader({ title = defaults.title, subtitle = defaults.subtitle, status = null, back = false } = {}) {
  slot('header-title', title);
  slot('header-subtitle', subtitle);
  if (status !== null) slot('header-status', status);
  const link = document.getElementById('header-back');
  if (link) link.hidden = !back;
  if (title) document.title = `${title} · ${t('app.name')}`;
}

// Called by the frame once the switches document is read: organisation name and the global state line.
export function setHeaderDefaults(values) {
  defaults = { ...defaults, ...values };
  if (values.status !== undefined) slot('header-status', values.status);
}

export function headerDefaults() {
  return defaults;
}

function format(unixSeconds, options) {
  return new Intl.DateTimeFormat(language(), options).format(new Date(unixSeconds * 1000));
}

// « Updated 01/12/2026 12:00 / MAC addresses: last read 01/12 11:50 », as in 2.10.1.
// `oldest` = { at, names }: the oldest MAC table reading and its switches, shown on hover as in 2.10.1.
export function dataState(generatedAt, macReadAt, oldest = null) {
  const updated = generatedAt ? format(generatedAt, { dateStyle: 'short', timeStyle: 'short' }) : t('common.unknown');
  const short = { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' };
  const mac = macReadAt ? t('header.mac_last', { date: format(macReadAt, short) }) : '—';
  const help = oldest ? t('header.mac_oldest', { date: format(oldest.at, short), names: oldest.names.join(', ') }) : '';
  return html`${t('header.updated')} <b>${updated}</b><div class="header-mac" title="${help}">${t('header.mac')} <b>${mac}</b></div>`;
}

// « Updated / 01/12/2026 12:00 » on two lines, for the views without MAC addresses (VLAN, networks), as in 2.10.1.
export function updatedState(generatedAt) {
  const updated = generatedAt ? format(generatedAt, { dateStyle: 'short', timeStyle: 'short' }) : t('common.unknown');
  return html`${t('header.updated')}<br><b>${updated}</b>`;
}
