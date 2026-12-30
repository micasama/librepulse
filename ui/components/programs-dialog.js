// programs-dialog.js - « Que surveiller sur … ? »: the services, processes and software read on a server (programs/<id>.json), to
// tick, with what is to be reported. For administrators; the choices are kept by the server in program-settings.json and used
// by the next reading.
// micasama - GPL-3.0-or-later

import { html, render } from '../core/html.js';
import { t } from '../core/i18n.js';
import { dateTime, number } from '../core/format.js';
import { forget, loadOptional, loadPrograms, DataError } from '../core/data.js';
import { ApiError, PROGRAM_MINUTES, request, setPrograms } from '../core/api.js';
import { machineName, size } from '../core/equipment.js';

const POLL_SECONDS = 5;
const SHOWN = 120;       // lines drawn at once, the search finds the others
const MAX_ITEMS = 50;    // server/core.php
const GB = 1024;         // the limits are kept in MB
const LISTS = { service: 'services', process: 'processes', software: 'software' };
const key = (i) => `${i.kind}|${i.name}`;

async function quietly(promise) {
  try {
    return await promise;
  } catch (error) {
    if (!(error instanceof DataError)) throw error;
    return null;
  }
}
const readSettings = async () => {
  forget('program_settings');
  const doc = await quietly(loadOptional('program_settings'));
  const machines = (doc && doc.machines) || {};
  // Before the contract 1.9.0, 10 minutes meant that nobody had chosen: the common threshold now.
  if (doc && Number(doc.contract_version.split('.')[1]) < 9) Object.values(machines).forEach((x) => { if (x.minutes === 10) x.minutes = null; });
  return machines;
};

export async function openPrograms(m, machines, readNow = false) {
  const [first, all, thresholds] = await Promise.all([quietly(loadPrograms(m.device_id, true)), readSettings(), quietly(loadOptional('thresholds'))]);
  const common = thresholds && thresholds.thresholds.find((x) => x.id === 'program_stopped');
  let doc = first;
  const mine = all[m.device_id] || { minutes: null, items: [] };
  const chosen = new Map(mine.items.map((i) => [key(i), { ...i }]));
  const states = new Map(m.programs.items.map((i) => [key(i), i.state]));
  const windows = m.os && m.os.family === 'windows';
  const tabs = [...(windows ? ['service'] : []), 'process', 'software', 'chosen'];
  const alike = machines.filter((x) => x.device_id !== m.device_id && x.programs && x.programs.list_read_at && x.os && (x.os.family === 'windows') === windows);
  let tab = chosen.size ? 'chosen' : tabs[0];
  let word = '';
  let everywhere = false;
  let minutes = mine.minutes;

  const dialog = document.createElement('dialog');
  dialog.className = 'modal pg-dialog';
  document.body.append(dialog);
  const say = (text, level = 'ok') => {
    const box = dialog.querySelector('#pg-message');
    box.textContent = text;
    box.className = `settings-message ${level}`;
  };
  const listOf = (kind) => (kind === 'chosen' ? [...chosen.values()] : ((doc && doc[LISTS[kind]]) || []).map((i) => ({ ...i, kind })));
  const find = (i) => ((doc && doc[LISTS[i.kind]]) || []).find((x) => x.name === i.name);

  function about(i) {
    const seen = find(i);
    if (['stopped', 'missing'].includes(states.get(key(i)))) return html`<small class="bad">${t(`equipment.programs.state.${states.get(key(i))}`)}</small>`;
    if (!seen) return html`<small>${t('equipment.programs.not_listed')}</small>`;
    const text = { service: () => t(seen.running ? 'equipment.programs.state.running' : 'equipment.programs.paused'), software: () => seen.version,
      process: () => [t('equipment.programs.count', { count: seen.count }), seen.memory_bytes ? size(seen.memory_bytes, 1024) : ''].filter(Boolean).join(' · ') }[i.kind]();
    return html`<small>${text}</small>`;
  }

  function line(i) {
    const mark = chosen.get(key(i));
    const limit = mark && i.kind === 'process' ? html`<span class="pg-limit">${t('equipment.programs.limit_label')} <input type="number" min="0.1" max="16000" step="0.1" data-limit="${key(i)}" value="${mark.memory_limit_mb ? Math.round((mark.memory_limit_mb / GB) * 10) / 10 : ''}" placeholder="–" aria-label="${t('equipment.programs.limit_help', { name: i.name })}"> ${t('equipment.unit.gb')}</span>` : '';
    return html`<div class="pg-choice${mark ? ' on' : ''}"><label><input type="checkbox" data-choice="${key(i)}"${mark ? html` checked` : ''}><b>${i.name}</b>${tab === 'chosen' ? html`<small>${t(`equipment.programs.kind.${i.kind}`)}</small>` : ''}</label>${limit}${about(i)}</div>`;
  }

  function drawList() {
    const list = listOf(tab);
    const asked = word.trim().toLowerCase();
    const found = list.filter((i) => i.name.toLowerCase().includes(asked));
    const add = asked && tab !== 'chosen' && !list.some((i) => i.name.toLowerCase() === asked) && !chosen.has(key({ kind: tab, name: word.trim() }));
    render(dialog.querySelector('#pg-choices'), html`${add ? html`<button type="button" class="pg-add" data-add>+ ${t(`equipment.programs.add.${tab}`, { name: word.trim() })}</button>` : ''}
      ${found.slice(0, SHOWN).map(line)}${found.length > SHOWN ? html`<p class="note">${t('equipment.programs.more', { count: found.length - SHOWN })}</p>` : ''}
      ${found.length || add ? '' : html`<p class="note">${t(tab === 'chosen' ? 'equipment.programs.none_chosen' : asked ? 'equipment.programs.not_found' : 'equipment.programs.empty_list')}</p>`}`);
    dialog.querySelectorAll('[data-tab]').forEach((b) => {
      b.classList.toggle('on', b.dataset.tab === tab);
      b.setAttribute('aria-pressed', String(b.dataset.tab === tab));
      b.querySelector('i').textContent = number(listOf(b.dataset.tab).length);
    });
    dialog.querySelector('#pg-read').textContent = doc && doc.read_at ? t('equipment.programs.read_at', { time: dateTime(doc.read_at) }) : t('equipment.programs.never_read');
  }

  render(dialog, html`<form method="dialog"><div class="dialog-head"><h2>${t('equipment.programs.dialog_title', { name: machineName(m) })}</h2><button type="button" class="dialog-close" data-close title="${t('common.close')}">×</button></div>
    <div class="pg-tabs">${tabs.map((k) => html`<button type="button" data-tab="${k}">${t(`equipment.programs.tab.${k}`)} <i></i></button>`)}</div>
    <input type="search" class="pg-search" maxlength="200" autocomplete="off" spellcheck="false" placeholder="${t('equipment.programs.search')}" aria-label="${t('equipment.programs.search')}">
    <div class="pg-choices" id="pg-choices"></div>
    <div class="pg-rules"><label><span>${t('equipment.programs.rule_minutes')}</span><select class="dialog-select" id="pg-minutes"><option value="">${t('equipment.programs.common_minutes', { minutes: t('time.minutes', { count: common ? common.used[0] : 10 }) })}</option>${PROGRAM_MINUTES.map((n) => html`<option value="${n}"${n === minutes ? html` selected` : ''}>${t('time.minutes', { count: n })}</option>`)}</select></label>
      ${alike.length ? html`<label><span>${t('equipment.programs.rule_where')}</span><select class="dialog-select" id="pg-where"><option value="">${t('equipment.programs.only_here', { name: machineName(m) })}</option><option value="all">${t('equipment.programs.where_seen', { count: alike.length })}</option></select></label>` : ''}</div>
    <div class="settings-message" id="pg-message" role="status"></div>
    <div class="dialog-foot"><small><span id="pg-read"></span> · <button type="button" class="pg-reread" id="pg-reread">${t('equipment.programs.reread')}</button></small>
      <button type="button" class="dialog-button secondary" data-close>${t('common.cancel')}</button><button type="button" class="dialog-button" id="pg-save">${t('common.save')}</button></div></form>`);

  // The same programs on the machines that have them already: added to what is watched there.
  async function elsewhere(settings) {
    const out = {};
    const lists = await Promise.all(alike.map((x) => quietly(loadPrograms(x.device_id, true))));
    alike.forEach((x, n) => {
      const list = lists[n];
      const old = settings[x.device_id] || { minutes, items: [] };
      const known = new Set(old.items.map(key));
      const more = list ? [...chosen.values()].filter((i) => !known.has(key(i)) && list[LISTS[i.kind]].some((s) => s.name === i.name)) : [];
      if (more.length) out[x.device_id] = { minutes: old.minutes, items: [...old.items, ...more].slice(0, MAX_ITEMS) };
    });
    return out;
  }

  async function failed(error) {
    if (!(error instanceof ApiError)) throw error;
    say(t(`api.${error.code}`), 'critical');
  }

  async function save() {
    const button = dialog.querySelector('#pg-save');
    if (chosen.size > MAX_ITEMS) {
      say(t('equipment.programs.too_many', { count: MAX_ITEMS }), 'critical');
      return;
    }
    button.disabled = true;
    try {
      const others = everywhere ? await elsewhere(await readSettings()) : {};
      await setPrograms({ ...others, [m.device_id]: { minutes, items: [...chosen.values()] } });
      const count = Object.keys(others).length;
      say(count ? t('equipment.programs.saved_elsewhere', { count }) : t('equipment.programs.saved'));
      await request('collect').catch((error) => { if (!(error instanceof ApiError)) throw error; });   // read at the next collection anyway
      forget();
      document.dispatchEvent(new CustomEvent('librepulse:settings'));   // the page is drawn again with the choices
      setTimeout(() => dialog.close(), 1400);
    } catch (error) {
      button.disabled = false;
      failed(error);
    }
  }

  // The end of « Relire maintenant », read in the state of the server.
  async function follow(id) {
    if (!dialog.isConnected) return;
    forget('server');
    const state = await quietly(loadOptional('server'));
    const done = state && state.requests.find((r) => r.id === id && ['done', 'failed', 'refused'].includes(r.state));
    if (!done) {
      setTimeout(() => follow(id), POLL_SECONDS * 1000);
      return;
    }
    doc = (await quietly(loadPrograms(m.device_id, true))) || doc;
    if (!dialog.isConnected) return;
    dialog.querySelector('#pg-reread').disabled = false;
    drawList();
    if (done.state === 'done') say(t('equipment.programs.reread_done'));
    else say(t(done.message.startsWith('hidden') ? 'equipment.programs.reread_hidden' : 'equipment.programs.reread_failed'), 'critical');
  }

  async function reread(button) {
    button.disabled = true;
    try {
      const id = await request('programs_read', { device_id: m.device_id });
      say(t('equipment.programs.waiting'));
      follow(id);
    } catch (error) {
      button.disabled = false;
      failed(error);
    }
  }

  const parse = (text) => ({ kind: text.slice(0, text.indexOf('|')), name: text.slice(text.indexOf('|') + 1), memory_limit_mb: null });
  dialog.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    if ('close' in button.dataset) dialog.close();
    else if (button.dataset.tab) {
      tab = button.dataset.tab;
      drawList();
    } else if ('add' in button.dataset) {
      const item = { kind: tab, name: word.trim().replace(/\s+/g, ' '), memory_limit_mb: null };
      chosen.set(key(item), item);
      word = dialog.querySelector('.pg-search').value = '';
      tab = 'chosen';
      drawList();
    } else if (button.id === 'pg-save') save();
    else if (button.id === 'pg-reread') reread(button);
  });
  dialog.addEventListener('input', (event) => {
    const { target } = event;
    if (target.matches('.pg-search')) {
      word = target.value;
      drawList();
    } else if (target.dataset.limit) {
      const value = Math.round(Number(target.value) * GB);
      chosen.get(target.dataset.limit).memory_limit_mb = value > 0 && target.validity.valid ? value : null;
    }
  });
  dialog.addEventListener('change', ({ target }) => {
    if (target.dataset.choice) {
      if (target.checked) chosen.set(target.dataset.choice, parse(target.dataset.choice));
      else chosen.delete(target.dataset.choice);
      const top = dialog.querySelector('#pg-choices').scrollTop;
      const { choice } = target.dataset;
      drawList();
      dialog.querySelector('#pg-choices').scrollTop = top;
      const again = [...dialog.querySelectorAll('[data-choice]')].find((x) => x.dataset.choice === choice);
      if (again) again.focus({ preventScroll: true });
    } else if (target.id === 'pg-minutes') minutes = Number(target.value) || null;
    else if (target.id === 'pg-where') everywhere = target.value === 'all';
  });
  dialog.querySelector('form').addEventListener('keydown', (event) => event.key === 'Enter' && event.target.matches('input') && event.preventDefault());
  dialog.addEventListener('close', () => dialog.remove());
  drawList();
  dialog.showModal();
  if (readNow) reread(dialog.querySelector('#pg-reread'));
}
