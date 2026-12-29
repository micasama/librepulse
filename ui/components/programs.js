// programs.js - the programs watched on a server (equipment.json, `programs`): Windows services, processes and installed software,
// each with its state since when. Whole list on the page of the machine, only what is wrong on its card; the choice of what to
// watch is in programs-dialog.js.
// micasama - GPL-3.0-or-later

import { html } from '../core/html.js';
import { t } from '../core/i18n.js';
import { canWrite } from '../core/api.js';
import { duration } from '../core/format.js';
import { programFaulty, size } from '../core/equipment.js';
import { chip } from './ui.js';
import { ignoreButton } from './alert-notes.js';
import { openPrograms } from './programs-dialog.js';

const PICTURES = {
  service: html`<path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1"/><circle cx="12" cy="12" r="4"/>`,
  process: html`<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M7 14l2.5 2L7 18M12 18h4"/>`,
  software: html`<path d="M12 2.5 21 7v10l-9 4.5L3 17V7z"/><path d="M3 7l9 4.5L21 7M12 11.5v10"/>`,
};
const LEVELS = { running: 'ok', present: 'ok', waiting: 'info', stopped: 'critical', memory: 'warning', missing: 'warning', unknown: 'muted' };
const CODES = { stopped: 'program', memory: 'program_memory', missing: 'software' };
const ORDER = ['stopped', 'memory', 'missing', 'waiting', 'unknown', 'running', 'present'];
const key = (i) => `${i.kind}|${i.name}`;

// The choices of the settings, with what the last reading says of them: one just chosen has not been read yet.
function shown(m, settings) {
  const mine = settings && settings.machines ? settings.machines[m.device_id] || { items: [] } : null;
  if (!mine) return m.programs.items;
  const read = new Map(m.programs.items.map((i) => [key(i), i]));
  return mine.items.map((i) => read.get(key(i)) || { ...i, state: 'unknown', since: null, count: null, memory_bytes: null, memory_limit_bytes: null, version: '', fresh: true });
}

function figures(i) {
  const memory = i.memory_bytes === null ? '' : size(i.memory_bytes, 1024);
  return [i.count && t('equipment.programs.count', { count: i.count }), memory, i.memory_limit_bytes && t('equipment.programs.limit', { size: size(i.memory_limit_bytes, 1024) }), i.version && t('equipment.programs.version', { version: i.version })].filter(Boolean).join(' · ');
}

function since(m, i) {
  if (i.fresh) return t('equipment.programs.first_reading');
  if (i.since === null) return t(m.reachable ? 'equipment.programs.not_read' : 'equipment.health.offline');
  return t(`equipment.programs.since.${i.state}`, { duration: duration(Math.max(60, Date.now() / 1000 - i.since)) });
}

function row(m, i, brief = false) {
  const level = LEVELS[i.state] || 'muted';
  const reported = m.reasons.some((r) => r.code === CODES[i.state]);
  return html`<div class="pg-row ${level}"><span class="pg-icon"><svg viewBox="0 0 24 24" aria-hidden="true">${PICTURES[i.kind]}</svg></span><span class="pg-name"><b title="${i.name}">${i.name}</b><small>${t(`equipment.programs.kind.${i.kind}`)}</small></span>
    ${brief ? '' : html`<span class="pg-figures">${figures(i)}</span>`}<span>${since(m, i)}</span><span class="pg-end">${chip(level, t(`equipment.programs.state.${i.state}`))}${reported && !brief ? ignoreButton(m, CODES[i.state]) : ''}</span></div>`;
}

// The machine answers LibreNMS and hides its programs, or does not answer this question.
function help(m) {
  const linux = !m.os || m.os.family !== 'windows';
  return html`<div class="pg-help"><b>${t('equipment.programs.none')}</b> ${t(m.programs.list === 'silent' ? 'equipment.programs.silent' : linux ? 'equipment.programs.hidden_linux' : 'equipment.programs.hidden_windows')}${m.programs.list === 'hidden' && linux ? html`<code>view systemonly included .1.3.6.1.2.1.25</code>` : ''}</div>`;
}

// On the page of the machine. settings: program-settings.json, or null.
export function programsPart(m, settings) {
  if (!m.programs) return '';
  const items = shown(m, settings).sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state));
  if (!items.length && !canWrite()) return '';
  const bad = items.filter(programFaulty).length;
  const about = [items.length ? t('equipment.programs.watched', { count: items.length }) : '', bad ? t('equipment.programs.wrong', { count: bad }) : ''].filter(Boolean).join(', ');
  const mute = ['hidden', 'silent'].includes(m.programs.list) && !m.programs.list_read_at;
  return html`<section class="pg"><h3 class="eq-title">${t('equipment.programs.title')} <small>${about}</small>${canWrite() && !(mute && !items.length) ? html`<button type="button" class="dialog-button" data-programs="${m.device_id}">${t('equipment.programs.choose')}</button>` : ''}</h3>
    ${mute ? help(m) : ''}${items.length ? html`<div class="pg-list">${items.map((i) => row(m, i))}</div><p class="note">${t('equipment.programs.foot')}</p>` : mute ? html`<button type="button" class="button ghost small" data-programs="${m.device_id}" data-read>${t('equipment.programs.reread')}</button>` : html`<p class="note">${t('equipment.programs.nothing')}</p>`}</section>`;
}

// On the card of the machine: how many are in order, and the others.
export function programsBrief(m) {
  if (!m.programs || !m.programs.items.length) return '';
  const { items } = m.programs;
  const right = items.filter((i) => ['running', 'present'].includes(i.state)).length;
  const bad = items.filter(programFaulty);
  return html`<h3 class="os-sub">${t('equipment.programs.title')} <small>${t('equipment.programs.in_order', { count: right, total: items.length })}</small></h3>${bad.length ? html`<div class="pg-list">${bad.map((i) => row(m, i, true))}</div>` : ''}`;
}

// machines: every machine, to watch the same programs elsewhere. « Relire maintenant » asks for the list at once.
export function bindPrograms(root, m, machines) {
  root.addEventListener('click', (event) => {
    const button = event.target.closest('[data-programs]');
    if (button) openPrograms(m, machines, 'read' in button.dataset);
  });
}
