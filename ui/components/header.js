// header.js - the page header of 2.10.1: logo, back link, title, subtitle, state of the data on the right.
// micasama - GPL-3.0-or-later
//
// The frame (app.js) draws the header once; each view then sets its own title and subtitle with setHeader().
// Since 3.0.3 the state on the right is compact: one pill (coloured dot and a few words), the full state shown when
// the pill is hovered or focused (#header-status).

import { html, render } from '../core/html.js';
import { t, language } from '../core/i18n.js';
import { icon } from '../core/icons.js';

let defaults = { title: '', subtitle: '', status: '', compact: null };

function slot(id, content) {
  const element = document.getElementById(id);
  if (element) render(element, html`${content}`);
}

// compact = { level: 'ok' | 'warning' | 'critical' | 'muted', text, late }: the pill of the header.
function drawCompact(compact) {
  const c = compact || defaults.compact;
  const box = document.getElementById('header-state');
  if (box) box.hidden = !c;
  if (!c) return;
  slot('header-compact', html`<i class="state-dot ${c.level}"></i><span>${c.text}</span>${c.late ? html`<i class="state-dot warning small" title="${c.late}"></i>` : ''}<span class="caret">▾</span>`);
}

// Inside of a link back to the page above (class « back-link »): the arrow and the name of that page.
export const backLabel = (text) => html`${icon('arrow_left', 15)}<span>${text}</span>`;

// back: true shows the link « All switches » above the title (every view but the home page); { href, text }: another page above.
// status: null keeps the state, '' puts back the state of the data, else the full state of this view (with `compact`).
// actions: buttons of this view, in a row of their own under the buttons of the header.
export function setHeader({ title = defaults.title, subtitle = defaults.subtitle, status = null, compact = null, back = false, actions = '' } = {}) {
  slot('header-title', title);
  slot('header-subtitle', subtitle);
  slot('header-actions', actions);
  const row = document.getElementById('header-actions');
  if (row) row.hidden = !actions;
  const box = document.getElementById('header-state');
  if (status === '') {
    if (box) delete box.dataset.own;
    slot('header-status', defaults.status);
    drawCompact(null);
  } else if (status !== null) {
    if (box) box.dataset.own = '1';
    slot('header-status', status);
    drawCompact(compact);
  }
  const link = document.getElementById('header-back');
  if (link) {
    link.hidden = !back;
    render(link, backLabel(back && back.text ? back.text : t('switch.back')));
    link.setAttribute('href', back && back.href ? back.href : '#/');
  }
  if (title) document.title = `${title} · ${t('app.name')}`;
}

// Called by the frame once the switches document is read: organisation name and the global state line.
export function setHeaderDefaults(values) {
  defaults = { ...defaults, ...values };
  if (values.status !== undefined && !document.querySelector('#header-state[data-own]')) {
    slot('header-status', values.status);
    drawCompact(null);
  }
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

// Pill of the data state: « Données à jour · 01/12 12:00 », orange once the last run is more than 15 minutes old,
// or when LibreNMS itself stopped reading the switches (polledAt: its last reading).
export function dataCompact(generatedAt, polledAt = 0) {
  if (!generatedAt) return { level: 'muted', text: t('header.no_data_short') };
  const fresh = !polledAt && Date.now() / 1000 - generatedAt < 15 * 60;
  const when = format(polledAt || generatedAt, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  return { level: fresh ? 'ok' : 'warning', text: html`<b>${t(fresh ? 'header.data_fresh' : 'header.data_old')}</b> · ${when}` };
}

// « Updated / 01/12/2026 12:00 » on two lines, for the views without MAC addresses (VLAN, networks), as in 2.10.1.
export function updatedState(generatedAt) {
  const updated = generatedAt ? format(generatedAt, { dateStyle: 'short', timeStyle: 'short' }) : t('common.unknown');
  return html`${t('header.updated')}<br><b>${updated}</b>`;
}
