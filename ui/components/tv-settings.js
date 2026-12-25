// tv-settings.js - « Paramètres > Mode TV » (3.1): effects of the live map and radio. micasama - GPL-3.0-or-later

import { html, render } from '../core/html.js';
import { t } from '../core/i18n.js';
import { pref, TV_EFFECTS, TV_HIVE_OPEN, TV_HIVE_PAGES, TV_HIVE_SECONDS, TV_RADIO_DAYS } from '../core/prefs.js';
import { answering, free, isBuiltIn, probe, radioState, searchDirectory, stations, station, validSource, withoutStation, withStation } from '../core/radio.js';
import { dateTime } from '../core/format.js';
import { MAX_SITES } from './tv-hive.js';

const options = (list, chosen, text) => html`${list.map((v) => html`<option value="${v}"${v === chosen ? html` selected` : ''}>${text(v)}</option>`)}`;

// ------------------------------------------------------------------ effects of the live map

const GREEN = '#34d399';
const RED = '#fb7185';
function hexagon(x, y, r, colour, opacity = 1, fill = 0.35) {
  const points = Array.from({ length: 6 }, (_, i) => Math.PI / 6 + (i * Math.PI) / 3).map((a) => `${(x + r * Math.cos(a)).toFixed(1)},${(y + r * Math.sin(a)).toFixed(1)}`).join(' ');
  return html`<polygon points="${points}" fill="${colour}" fill-opacity="${fill * opacity}" stroke="${colour}" stroke-opacity="${opacity}" stroke-width="1.4"/>`;
}
const crown = (distance, r, opacity) => html`${Array.from({ length: 6 }, (_, i) => (i * Math.PI) / 3).map((a) => hexagon(60 + distance * Math.cos(a), 35 + distance * Math.sin(a), r, GREEN, opacity))}`;
const SPARKS = [[12, 12], [24, 55], [100, 14], [108, 48], [92, 60], [16, 36], [36, 8], [84, 6]];
const EFFECT_SKETCHES = {
  none: () => html`${crown(22, 9.5, 1)}${hexagon(60, 35, 11, RED)}`,
  calm: () => html`${crown(22, 9.5, 0.45)}${hexagon(60, 35, 11, RED)}`,
  dynamic: () => html`${hexagon(60, 35, 31, RED, 0.6, 0)}${crown(20, 8, 0.9)}${hexagon(60, 35, 11, RED)}`,
  spectacular: () => html`${hexagon(60, 35, 33, RED, 0.9, 0)}${hexagon(60, 35, 27, '#ffffff', 0.7, 0)}${crown(19, 7, 1)}${hexagon(60, 35, 11, RED)}
    ${SPARKS.map(([x, y]) => html`<circle cx="${x}" cy="${y}" r="1.6" fill="#7de2ff"/>`)}`,
};

export function effects(box, { change, message }) {
  render(box, html`<p class="settings-note">${t('settings.effects.help', { sites: MAX_SITES })}</p>
    <div class="tv-effects" role="radiogroup" aria-label="${t('settings.effects.title')}">${TV_EFFECTS.map((name) => html`<button type="button" class="icon-choice${pref('tv_effects') === name ? ' active' : ''}" role="radio" aria-checked="${pref('tv_effects') === name}" data-tv-effects="${name}">
      <svg viewBox="0 0 120 70" aria-hidden="true">${EFFECT_SKETCHES[name]()}</svg><b>${t(`settings.effects.name.${name}`)}</b><small>${t(`settings.effects.what.${name}`)}</small></button>`)}</div>
    <div class="settings-pair"><label>${t('settings.effects.seconds')}<select id="set-hive-seconds" class="settings-select">${options(TV_HIVE_SECONDS, pref('tv_hive_seconds'), (count) => t('settings.effects.duration', { count }))}</select></label>
      <label>${t('settings.effects.page')}<select id="set-hive-page" class="settings-select">${options(TV_HIVE_PAGES, pref('tv_hive_page'), String)}</select></label>
      <label>${t('settings.effects.open')}<select id="set-hive-open" class="settings-select">${options(TV_HIVE_OPEN, pref('tv_hive_open'), (v) => t(`settings.effects.opened.${v}`))}</select></label></div>
    <label class="settings-check"><input type="checkbox" id="set-effects-auto"${pref('tv_effects_auto') ? html` checked` : ''}> ${t('settings.effects.auto')}</label>`);
  const done = () => message(t('settings.effects.applied'));
  box.querySelectorAll('[data-tv-effects]').forEach((button) => button.addEventListener('click', () => {
    change('tv_effects', button.dataset.tvEffects);
    box.querySelectorAll('[data-tv-effects]').forEach((other) => {
      other.classList.toggle('active', other === button);
      other.setAttribute('aria-checked', String(other === button));
    });
    done();
  }));
  box.querySelector('#set-hive-seconds').addEventListener('change', (event) => {
    change('tv_hive_seconds', Number(event.target.value));
    done();
  });
  box.querySelector('#set-hive-page').addEventListener('change', (event) => {
    change('tv_hive_page', Number(event.target.value));
    done();
  });
  box.querySelector('#set-hive-open').addEventListener('change', (event) => {
    change('tv_hive_open', event.target.value);
    done();
  });
  box.querySelector('#set-effects-auto').addEventListener('change', (event) => {
    change('tv_effects_auto', event.target.checked);
    done();
  });
}

// ------------------------------------------------------------------ radio

const ANSWERS = { main: 'ok', backup: 'warning', none: 'critical', asking: 'muted' };
const hours = (n) => t('settings.radio.hour', { hour: n });

// What the TV mode of this browser last did, and whether the sound starts by itself there.
function soundState() {
  const seen = radioState();
  if (!seen) return html`<div class="radio-sound muted"><b>${t('settings.radio.sound.unknown')}</b><small>${t('settings.radio.sound.unknown_help')}</small></div>`;
  const sound = seen.alone === true ? ['ok', 'alone'] : seen.alone === false ? ['critical', 'refused']
    : ['muted', ['playing', 'backup', 'closed'].includes(seen.state) ? 'after_click' : 'unknown'];
  return html`<div class="radio-sound ${sound[0]}"><b>${t(`settings.radio.sound.${sound[1]}`)}</b><small>${t('settings.radio.last', { state: t(`settings.radio.state.${seen.state}`), date: dateTime(seen.at) })}</small></div>`;
}

export function radio(box, { change, message, closing }) {
  let edited = null;       // id of the station whose source is open, « new » for one being added
  let found = null;        // null: closed; { for, name, list, error, busy }: search in the directory
  let playing = null;      // { id, audio }: station being listened to
  const asking = new AbortController();
  const answers = new Map();   // source(s) of a station → answer
  const key = (s) => `${s.url} ${s.backup}`;
  const $ = (s) => box.querySelector(s);

  const quiet = () => {
    if (playing) free(playing.audio);
    playing = null;
  };
  const alive = () => box.isConnected;

  const ask = async (s, signal) => {
    if (answers.has(key(s))) return;
    answers.set(key(s), 'asking');
    const answer = await answering(s, signal);
    if (signal.aborted) return;
    answers.set(key(s), answer);
    if (alive()) states();
  };
  const askAll = () => {
    if (pref('tv_radio')) stations().forEach((s) => ask(s, asking.signal));
    states();
  };
  // Only the badges: what is being typed stays.
  const states = () => stations().forEach((s) => {
    const badge = box.querySelector(`[data-answer="${CSS.escape(s.id)}"]`);
    const answer = answers.get(key(s));
    if (!badge) return;
    badge.className = `radio-answer ${ANSWERS[answer] || 'muted'}`;
    badge.textContent = answer ? t(`settings.radio.answer.${answer}`) : '';
  });

  const editor = (s) => html`<div class="radio-editor" data-editor="${s.id}">
    ${isBuiltIn(s.id) ? '' : html`<label>${t('settings.radio.name')}<input type="text" id="radio-name" maxlength="60" value="${s.name}"></label>`}
    <label>${t('settings.radio.source')}<input type="url" id="radio-url" maxlength="500" spellcheck="false" placeholder="https://" value="${s.url}"></label>
    <label>${t('settings.radio.backup')}<input type="url" id="radio-backup" maxlength="500" spellcheck="false" placeholder="${t('settings.radio.backup_help')}" value="${s.backup}"></label>
    <div class="settings-actions inline"><button type="button" class="dialog-button secondary" data-radio="test">${t('settings.radio.test')}</button>
      ${s.id === 'new' ? '' : html`<button type="button" class="dialog-button secondary" data-radio="other">${t('settings.radio.other_source')}</button>`}
      ${isBuiltIn(s.id) ? (s.changed ? html`<button type="button" class="dialog-button secondary" data-radio="restore">${t('settings.radio.restore')}</button>` : '')
    : s.id === 'new' ? '' : html`<button type="button" class="dialog-button secondary danger" data-radio="restore">${t('settings.radio.remove')}</button>`}
      <button type="button" class="dialog-button" data-radio="save">${t('common.save')}</button></div>
    ${found && found.for === s.id ? directory() : ''}</div>`;

  const directory = () => html`<div class="radio-directory"><div class="radio-search"><input type="search" id="radio-search" maxlength="60" value="${found.name}" placeholder="${t('settings.radio.search_name')}" aria-label="${t('settings.radio.search_name')}">
      <button type="button" class="dialog-button secondary" data-radio="search">${t('settings.radio.search')}</button></div>
    <p class="settings-note">${t('settings.radio.directory_help')}</p>
    ${found.busy ? html`<p class="settings-note">${t('settings.radio.searching')}</p>` : found.error ? html`<p class="radio-none">${t('settings.radio.directory_failed')}</p>`
    : found.list && !found.list.length ? html`<p class="radio-none">${t('settings.radio.nothing_found')}</p>`
      : (found.list || []).map((s, i) => html`<div class="radio-found"><div class="radio-name"><b>${s.name}</b><small>${s.note}</small></div>
        <button type="button" class="dialog-button secondary" data-listen="${s.id}" data-found="${i}">${t(playing?.id === s.id ? 'settings.radio.stop' : 'settings.radio.listen')}</button>
        <button type="button" class="dialog-button secondary" data-take="${i}">${t(found.for === 'list' ? 'settings.radio.add_this' : 'settings.radio.take')}</button></div>`)}</div>`;

  const draw = () => {
    const [on, days] = [pref('tv_radio'), pref('tv_radio_days')];
    const list = stations();
    const chosen = list.some((s) => s.id === pref('tv_radio_station')) ? pref('tv_radio_station') : list[0].id;
    render(box, html`<p class="settings-note">${t('settings.radio.help')}</p>
      <label class="settings-check"><input type="checkbox" id="set-radio-on"${on ? html` checked` : ''}> <b>${t('settings.radio.on')}</b></label>
      ${!on ? '' : html`<div class="radio-check">${soundState()}<div class="settings-actions inline"><button type="button" class="dialog-button secondary" data-radio="sound">${t('settings.radio.check')}</button>
          <button type="button" class="dialog-button secondary" data-radio="how" aria-expanded="false">${t('settings.radio.how')}</button></div>
          <ul class="radio-how" hidden>${['click', 'site', 'key', 'kiosk'].map((k) => html`<li>${t(`settings.radio.how_to.${k}`)}</li>`)}</ul></div>
        <h5>${t('settings.radio.station')}</h5>
        <div class="radio-list" role="radiogroup" aria-label="${t('settings.radio.station')}">${list.map((s) => html`<div class="radio-line${s.id === chosen ? ' active' : ''}">
            <input type="radio" name="radio-station" id="radio-${s.id}" value="${s.id}"${s.id === chosen ? html` checked` : ''}><label class="radio-name" for="radio-${s.id}"><b>${s.name}</b><small>${s.note}</small></label>
            <span class="radio-answer muted" data-answer="${s.id}"></span>
            <button type="button" class="dialog-button secondary" data-listen="${s.id}">${t(playing?.id === s.id ? 'settings.radio.stop' : 'settings.radio.listen')}</button>
            <button type="button" class="dialog-button secondary" data-edit="${s.id}" aria-expanded="${edited === s.id}">${t('settings.radio.edit')}</button></div>${edited === s.id ? editor(s) : ''}`)}
          ${edited === 'new' ? editor({ id: 'new', name: '', url: '', backup: '' }) : ''}</div>
        <div class="settings-actions inline"><button type="button" class="dialog-button secondary" data-radio="add">${t('settings.radio.add')}</button><button type="button" class="dialog-button secondary" data-radio="directory">${t('settings.radio.directory')}</button></div>
        ${found && found.for === 'list' ? directory() : ''}
        <div class="settings-pair"><label>${t('settings.radio.volume')}<span class="settings-slider"><input type="range" id="set-radio-volume" min="0" max="100" step="5" value="${pref('tv_radio_volume')}"><b id="set-radio-volume-value">${pref('tv_radio_volume')} %</b></span></label>
          <label>${t('settings.radio.fault')}<select id="set-radio-fault" class="settings-select">${options(['cut', 'keep'], pref('tv_radio_fault'), (v) => t(`settings.radio.faults.${v}`))}</select></label>
          <label>${t('settings.radio.days')}<select id="set-radio-days" class="settings-select">${options(TV_RADIO_DAYS, days, (v) => t(`settings.radio.day.${v}`))}</select></label>
          ${days === 'always' ? '' : html`<span class="radio-hours"><label>${t('settings.radio.from')}<select id="set-radio-from" class="settings-select">${options(Array.from({ length: 24 }, (_, i) => i), pref('tv_radio_from'), hours)}</select></label>
            <label>${t('settings.radio.to')}<select id="set-radio-to" class="settings-select">${options(Array.from({ length: 24 }, (_, i) => i + 1), pref('tv_radio_to'), hours)}</select></label></span>`}</div>
        <p class="settings-note">${t('settings.radio.fault_help')} ${t('settings.radio.rights')}</p>`}`);
    states();
  };

  const listen = async (s) => {
    const same = playing?.id === s.id;
    quiet();
    if (!same) {
      const audio = new Audio(s.url);
      audio.volume = pref('tv_radio_volume') / 100;
      playing = { id: s.id, audio };
      draw();
      try {
        await audio.play();
      } catch (error) {
        if (!(error instanceof DOMException)) throw error;
        if (playing?.audio !== audio) return;
        quiet();
        message(t('settings.radio.not_heard', { name: s.name }), 'critical');
      }
    }
    if (alive()) keep(draw);   // the answer comes later: what was typed meanwhile stays
  };

  // What is typed in the editor, checked. null: something is missing (said in the message line).
  const typed = () => {
    const known = stations().find((s) => s.id === edited);
    const name = $('#radio-name') ? $('#radio-name').value.trim() : known.name;
    const [url, backup] = [$('#radio-url').value.trim(), $('#radio-backup').value.trim()];
    if (!name) message(t('settings.radio.name_missing'), 'critical');
    else if (!validSource(url) || (backup && !validSource(backup))) message(t('settings.radio.bad_source'), 'critical');
    else return station({ id: edited === 'new' ? `c-${Date.now().toString(36)}` : edited, name, note: known ? known.note : '', url, backup });
    return null;
  };

  const save = (list, text) => {
    change('tv_radio_stations', list);
    edited = null;
    found = null;
    draw();
    askAll();
    message(text);
  };

  const search = async () => {
    const mine = found;
    Object.assign(mine, { name: $('#radio-search').value.trim(), busy: true, error: false, list: null });
    keep(draw);
    try {
      mine.list = await searchDirectory(mine.name);
    } catch (error) {
      if (!(error instanceof TypeError) && !(error instanceof DOMException) && !(error instanceof SyntaxError)) throw error;   // network, delay, unreadable answer
      mine.error = true;
    }
    mine.busy = false;
    if (found === mine && alive()) keep(draw);
  };

  // Draws again without losing what is typed in the editor.
  const keep = (redraw) => {
    const before = ['#radio-name', '#radio-url', '#radio-backup'].map((id) => [id, $(id)?.value]);
    redraw();
    before.forEach(([id, value]) => {
      if (value !== undefined && $(id)) $(id).value = value;
    });
  };

  const actions = {
    sound: () => {
      draw();
      message(t(radioState() ? 'settings.radio.checked' : 'settings.radio.sound.unknown_help'), radioState() ? 'ok' : '');
    },
    how: (button) => {
      const list = $('.radio-how');
      list.hidden = !list.hidden;
      button.setAttribute('aria-expanded', String(!list.hidden));
    },
    add: () => {
      edited = 'new';
      found = null;
      draw();
      $('#radio-name').focus();
    },
    directory: () => {
      found = found?.for === 'list' ? null : { for: 'list', name: '' };
      edited = null;
      draw();
      $('#radio-search')?.focus();
    },
    other: () => {
      found = { for: edited, name: stations().find((s) => s.id === edited).name };
      keep(draw);
      search();
    },
    search,
    test: async (button) => {
      const s = typed();
      if (!s) return;
      button.disabled = true;
      message(t('settings.radio.answer.asking'), '');
      const [main, backup] = await Promise.all([probe(s.url), s.backup ? probe(s.backup) : null]);
      button.disabled = false;
      const texts = [t(main ? 'settings.radio.tested_ok' : 'settings.radio.tested_ko')];
      if (backup !== null) texts.push(t(backup ? 'settings.radio.backup_ok' : 'settings.radio.backup_ko'));
      message(texts.join(' '), main && backup !== false ? 'ok' : 'critical');
    },
    restore: () => save(withoutStation(edited), t('settings.radio.saved')),
    save: () => {
      const s = typed();
      if (s) save(withStation(s), t('settings.radio.saved'));
    },
  };

  box.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    const { radio: action, listen: heard, found: at, edit, take } = button.dataset;
    if (action) actions[action](button);
    else if (heard) keep(() => listen(at ? found.list[at] : stations().find((s) => s.id === heard)));
    else if (edit) {
      edited = edited === edit ? null : edit;
      found = null;
      draw();
    } else if (take && found.for === 'list') save(withStation(found.list[take]), t('settings.radio.added', { name: found.list[take].name }));
    else if (take) {
      const { url } = found.list[take];
      found = null;
      keep(draw);
      $('#radio-url').value = url;
      message(t('settings.radio.taken'));
    }
  });
  box.addEventListener('keydown', (event) => {   // Enter would close the window (the dialog is a form)
    if (event.key !== 'Enter' || !event.target.matches('input[type="text"], input[type="url"], input[type="search"]')) return;
    event.preventDefault();
    if (event.target.id === 'radio-search') search();
    else actions.save();
  });
  box.addEventListener('input', (event) => {
    if (event.target.id !== 'set-radio-volume') return;
    $('#set-radio-volume-value').textContent = `${event.target.value} %`;
    if (playing) playing.audio.volume = event.target.value / 100;
  });
  box.addEventListener('change', (event) => {
    const { id, value, checked, name } = event.target;
    const numbers = { 'set-radio-volume': 'tv_radio_volume', 'set-radio-from': 'tv_radio_from', 'set-radio-to': 'tv_radio_to' };
    if (id === 'set-radio-on') {
      change('tv_radio', checked);
      quiet();
      draw();
      askAll();
    } else if (name === 'radio-station') {
      change('tv_radio_station', value);
      box.querySelectorAll('.radio-line').forEach((l) => l.classList.toggle('active', l.contains(event.target)));
    } else if (id === 'set-radio-fault') change('tv_radio_fault', value);
    else if (id === 'set-radio-days') {
      change('tv_radio_days', value);
      keep(draw);
    } else if (numbers[id]) change(numbers[id], Number(value));
    else return;
    message(t('settings.radio.applied'));
  });
  // The page goes (another tab, window closed): nothing is heard or asked any more.
  const end = () => {
    asking.abort();
    quiet();
  };
  closing(end);
  new MutationObserver((_, observer) => {
    if (alive()) return;
    observer.disconnect();
    end();
  }).observe(document.body, { childList: true, subtree: true });

  draw();
  askAll();
}
