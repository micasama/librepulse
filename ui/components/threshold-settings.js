// threshold-settings.js - « Paramètres > Seuils d'alerte » (3.3.1): one slider for each threshold of the engine, three ready-made
// settings, and what the values shown would have reported over the last 7 days. Above each slider, one dot for each place
// measured (thresholds.json): in the coloured part of the slider, it is an alert.
// The thresholds are the same for everybody: an administrator saves them on the server (threshold-settings.json), and the next
// collection uses them.
// micasama - GPL-3.0-or-later

import { html, render } from '../core/html.js';
import { t } from '../core/i18n.js';
import { loadOptional, forget } from '../core/data.js';
import { dateTime, number } from '../core/format.js';
import { ApiError, canWrite, request, setThresholds } from '../core/api.js';
import { icon } from '../core/icons.js';

const PRESETS = { calm: 'moon', recommended: 'pulse', vigilant: 'eye' };   // and their pictures
const UNITS = { ups_load: 'percent', ups_battery: 'percent', volume: 'percent', toner: 'percent', waste_toner: 'percent', switch_temperature: 'celsius' };
const NOTES = ['broadcast_storm', 'unusual_broadcast', 'ups_load', 'switch_temperature', 'waste_toner', 'program_stopped'];
const QUIET_SHARE = 0.3;   // librepulse/analysis/loops.py
const DAYS = 7;
const DAY = 86400;
const SCALE = 1000;        // positions of a slider
const BAR = 60;            // px of the highest day
const ROWS = 3;            // dots drawn above each other

const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const T = (key, params) => t(`settings.thresholds.${key}`, params);

// ---- position on the slider <-> value
const position = (x, v) => Math.min(1, Math.max(0, x.logarithmic ? Math.log(v / x.minimum) / Math.log(x.maximum / x.minimum) : (v - x.minimum) / (x.maximum - x.minimum)));
function valueAt(x, place) {
  const v = x.logarithmic ? x.minimum * (x.maximum / x.minimum) ** place : x.minimum + place * (x.maximum - x.minimum);
  const step = x.logarithmic && v >= 1000 ? Math.max(100, x.step) : x.step;
  return Math.min(x.maximum, Math.max(x.minimum, Math.round(v / step) * step));
}

// ---- what a value reports, as the engine does: a battery is orange under its first value, not at it
const passed = (x, measure, limit) => (x.below ? measure <= limit : measure >= limit);
function levelOf(x, measure, value) {
  if (value.length === 2 && passed(x, measure, value[1])) return 'critical';
  if (!passed(x, measure, value[0]) || (x.id === 'ups_battery' && measure === value[0])) return '';
  return value.length === 2 ? 'warning' : x.level;
}
const alerts = (x, value) => x.points.map((p) => ({ at: p.at, level: levelOf(x, p.value, value) })).filter((p) => p.level);

const withUnit = (x, v) => (UNITS[x.id] ? T(`unit.${UNITS[x.id]}`, { value: number(v) }) : number(v));
const spoken = (x, v) => T(`value.${x.id}`, { count: v, value: number(v) });
// The sentence of a threshold, its values in colour.
function sentence(x, value) {
  const colours = value.length === 2 ? ['warning', 'critical'] : [x.level];
  return T(`say.${x.id}`, { value: '⟦0⟧', critical: '⟦1⟧' }).split(/(⟦\d⟧)/).map((part) => {
    const at = /^⟦(\d)⟧$/.exec(part);
    return at ? html`<strong class="${colours[at[1]]}">${spoken(x, value[at[1]])}</strong>` : part;
  });
}

export async function thresholdSettings(box, { message, apiFailed }) {
  const [doc, settings] = await Promise.all([loadOptional('thresholds'), loadOptional('threshold_settings')]);
  if (!doc || !Array.isArray(doc.thresholds)) {
    render(box, html`<div class="sl"><p class="settings-note">${T('not_read')}</p></div>`);
    return;
  }
  const all = doc.thresholds;
  const live = all.filter((x) => x.available);
  const admin = canWrite();
  const chosen = (settings && settings.values) || {};
  const preset = (name) => Object.fromEntries(all.map((x) => [x.id, [...x[name]]]));
  let saved = Object.fromEntries(all.map((x) => [x.id, [...(chosen[x.id] || x.base)]]));
  let current = structuredClone(saved);
  const themes = [...new Set(all.map((x) => x.theme))];

  // ---- the last 7 days, the ones before the first measurement left empty
  const midnight = new Date(doc.generated_at * 1000).setHours(0, 0, 0, 0);
  const days = Array.from({ length: DAYS }, (_, n) => {
    const day = new Date(midnight);
    day.setDate(day.getDate() - (DAYS - 1 - n));
    return day;
  });
  const dayOf = (at) => Math.max(0, days.findLastIndex((d) => d.getTime() <= at * 1000));
  const measured = Math.min(DAYS, Math.max(1, Math.ceil((doc.generated_at - doc.measured_since) / DAY)));
  const first = measured < DAYS ? dayOf(doc.measured_since) : 0;
  const weekday = new Intl.DateTimeFormat(document.documentElement.lang || undefined, { weekday: 'short' });

  const row = (x) => html`<div class="sl-row" data-id="${x.id}">
    <div class="sl-head"><div><b>${T(`title.${x.id}`)}</b><p></p></div><div class="sl-count"></div></div>
    <div class="sl-box"><div class="sl-track"></div>
      ${x.points.map((p) => html`<i class="sl-dot" title="${[p.name, p.detail, spoken(x, p.reading ?? p.value), dateTime(p.at)].filter(Boolean).join(' · ')}"></i>`)}
      <span class="sl-end">${withUnit(x, x.minimum)}</span><span class="sl-end right">${withUnit(x, x.maximum)}</span>
      ${x.recommended.map((v, i) => html`<span class="sl-advice">${i && Math.abs(position(x, v) - position(x, x.recommended[0])) < 0.25 ? '' : T('advised')}</span>`)}
      ${x.recommended.map((v, i) => html`<input type="range" min="0" max="${SCALE}" id="sl-${x.id}-${i}" data-slider="${x.id}" data-index="${i}" class="${x.recommended.length === 2 ? ['warning', 'critical'][i] : x.level}"
        aria-label="${T(`title.${x.id}`)}${x.recommended.length === 2 ? ` (${T(i ? 'red' : 'orange')})` : ''}"${admin ? '' : html` disabled`}>`)}</div>
    <p class="sl-hint"><span></span>${admin ? html`<button type="button" data-reset="${x.id}">${T('reset_one')}</button>` : ''}</p>
    ${NOTES.includes(x.id) ? html`<p class="sl-note"></p>` : ''}</div>`;

  const theme = (name) => {
    const mine = all.filter((x) => x.theme === name);
    const some = mine.some((x) => x.available);
    return html`<section class="settings-card sl-theme" data-theme-name="${name}"><h4>${T(`theme.${name}`)}</h4><p>${T(`about.${name}`)}</p>
      ${some ? mine.map((x) => (x.available ? row(x) : html`<p class="sl-empty">${T('nothing', { name: T(`title.${x.id}`) })}</p>`)) : html`<p class="sl-empty">${T(`empty.${name}`)}</p>`}</section>`;
  };

  render(box, html`<div class="sl"><p class="sl-intro"><b>${T('intro_title')}</b> ${T(admin ? 'intro' : 'intro_reader')}</p>
    <div class="sl-presets">${Object.keys(PRESETS).map((name) => html`<button type="button" data-preset="${name}"${admin ? '' : html` disabled`}>${icon(PRESETS[name], 30)}<b>${T(`preset.${name}`)}${name === 'recommended' ? html`<small>${T('advised')}</small>` : ''}</b><span>${T(`preset_note.${name}`)}</span><em></em></button>`)}</div>
    <div class="sl-week"><p aria-live="polite"></p><div class="sl-days" aria-hidden="true"></div></div>
    <div class="sl-nav">${themes.map((name) => html`<button type="button" data-go="${name}">${T(`theme.${name}`)} <i></i></button>`)}</div>
    <p class="sl-key"><i class="sl-dot"></i><i class="sl-dot warning"></i><i class="sl-dot critical"></i><span>${T('key')}</span></p>
    ${themes.map(theme)}
    <div class="sl-foot"><span></span>${admin ? html`<button type="button" class="dialog-button secondary" data-do="advised">${T('reset_all')}</button><button type="button" class="dialog-button" data-do="save">${t('common.save')}</button>` : ''}</div></div>`);
  const $ = (selector, root = box) => root.querySelector(selector);
  const rowOf = (x) => $(`[data-id="${x.id}"]`);

  // What does not move (the policy of the page refuses style attributes)
  live.forEach((x) => {
    const stacked = {};
    rowOf(x).querySelectorAll('.sl-dot').forEach((dot, n) => {
      const place = position(x, x.points[n].value) * 100;
      const column = Math.round(place / 1.4);
      const height = stacked[column] = (stacked[column] ?? -1) + 1;
      dot.style.left = `${place}%`;
      dot.style.top = `${22 - (height % ROWS) * 10}px`;
    });
    rowOf(x).querySelectorAll('.sl-advice').forEach((mark, i) => { mark.style.left = `${position(x, x.recommended[i]) * 100}%`; });
  });

  function drawWeek(now, before) {
    const reds = now.filter((a) => a.level === 'critical').length;
    const more = now.length - before.length;
    let compared = more ? T(more > 0 ? 'more' : 'less', { count: Math.abs(more) }) : T('as_saved');
    if (measured < DAYS) compared += ` ${T('filling')}`;
    render($('.sl-week p'), html`<b>${T('total', { count: now.length })} ${measured < DAYS ? T('since', { count: measured }) : T('week')}</b>
      <span class="critical">${T('reds', { count: reds })}</span>, <span class="warning">${T('oranges', { count: now.length - reds })}</span>. ${compared}`);
    const byDay = days.map((_, n) => ['warning', 'critical'].map((level) => now.filter((a) => a.level === level && dayOf(a.at) === n).length));
    const unit = Math.min(9, BAR / Math.max(1, ...byDay.map(([a, b]) => a + b)));
    render($('.sl-days'), html`${days.map((d, n) => html`<div>${n < first ? html`<i class="gap"></i>` : html`<i class="warning"></i><i class="critical"></i>`}${weekday.format(d)}</div>`)}`);
    $('.sl-days').querySelectorAll('div').forEach((column, n) => {
      if (n < first) return;
      [...column.children].forEach((bar, i) => {
        bar.style.height = `${byDay[n][i] * unit}px`;
        bar.hidden = !byDay[n][i];
      });
      column.classList.toggle('none', !byDay[n][0] && !byDay[n][1]);
    });
  }

  function drawRow(x) {
    const line = rowOf(x);
    const value = current[x.id];
    const count = alerts(x, value).length;
    const more = count - alerts(x, saved[x.id]).length;
    const places = value.map((v) => position(x, v) * 100);
    render($('.sl-head p', line), html`${sentence(x, value)}`);
    render($('.sl-count', line), html`<strong>${number(count)}</strong>${T('alerts_in', { count, days: T('days', { count: measured }) })}${more ? html`<br><span class="${more > 0 ? 'up' : 'down'}">${more > 0 ? '+' : '−'}${number(Math.abs(more))}</span>` : ''}`);
    // from the left: [colour, where it ends]
    const colours = value.length === 2 ? ['warning', 'critical'] : [x.level];
    const parts = x.below ? [...colours].reverse().map((c, i) => [c, [...places].reverse()[i]]).concat([['calm', 100]])
      : [['calm', places[0]], ...colours.map((c, i) => [c, places[i + 1] ?? 100])];
    let from = 0;
    $('.sl-track', line).style.background = `linear-gradient(90deg, ${parts.map(([c, to]) => {
      const text = `var(--sl-${c}) ${from}% ${to}%`;
      from = to;
      return text;
    }).join(', ')})`;
    line.querySelectorAll('.sl-dot').forEach((dot, n) => { dot.className = `sl-dot ${levelOf(x, x.points[n].value, value)}`; });
    line.querySelectorAll('input').forEach((slider, i) => {
      if (!slider.matches(':active')) slider.value = places[i] * (SCALE / 100);
      slider.setAttribute('aria-valuetext', spoken(x, value[i]));
    });
    const advised = same(value, x.recommended);
    const beyond = (limit, sensitive) => (x.below === sensitive ? value[0] >= limit[0] : value[0] <= limit[0]);
    const mood = advised ? 'advised' : beyond(x.vigilant, true) ? 'sensitive' : beyond(x.calm, false) ? 'quiet' : 'between';
    const hint = $('.sl-hint', line);
    hint.classList.toggle('warn', mood === 'sensitive' || mood === 'quiet');
    render($('span', hint), html`<b>${T(`mood.${mood}`)}</b> ${T(`${mood === 'sensitive' || mood === 'quiet' ? mood : 'why'}.${x.id}`)}`);
    if (admin) $('button', hint).hidden = advised;
    if (NOTES.includes(x.id)) $('.sl-note', line).textContent = T(`note.${x.id}`, { value: number(Math.round(value[0] * QUIET_SHARE)) });
  }

  function draw() {
    const now = live.flatMap((x) => alerts(x, current[x.id]));
    Object.keys(PRESETS).forEach((name) => {
      const values = preset(name);
      const button = $(`[data-preset="${name}"]`);
      const count = live.reduce((sum, x) => sum + alerts(x, values[x.id]).length, 0);
      button.setAttribute('aria-pressed', String(all.every((x) => same(current[x.id], values[x.id]))));
      render($('em', button), html`${T('total', { count })} ${T('over', { days: T('days', { count: measured }) })}`);
    });
    drawWeek(now, live.flatMap((x) => alerts(x, saved[x.id])));
    themes.forEach((name) => {
      const mine = live.filter((x) => x.theme === name);
      $(`[data-go="${name}"] i`).textContent = mine.length ? number(mine.reduce((sum, x) => sum + alerts(x, current[x.id]).length, 0)) : '';
    });
    live.forEach(drawRow);
    const changed = all.filter((x) => !same(current[x.id], saved[x.id])).length;
    render($('.sl-foot span'), html`${admin ? (changed ? html`<b>${T('changed', { count: changed })}</b> ${T('when')}` : T('unchanged')) : T('admin')}`);
    if (admin) {
      $('[data-do="save"]').disabled = !changed;
      $('[data-do="advised"]').hidden = all.every((x) => same(current[x.id], x.recommended));
    }
  }

  // The two values of a slider never cross.
  function move(slider, wanted) {
    const x = all.find((y) => y.id === slider.dataset.slider);
    const i = Number(slider.dataset.index);
    const value = [...current[x.id]];
    let v = Math.min(x.maximum, Math.max(x.minimum, wanted(x, value[i])));
    if (value.length === 2) {
      const lower = x.below ? i === 1 : i === 0;
      const other = value[1 - i];
      v = lower ? Math.min(v, other - x.step) : Math.max(v, other + x.step);
    }
    value[i] = v;
    current = { ...current, [x.id]: value };
    draw();
    return position(x, v) * SCALE;
  }

  async function save(button) {
    button.disabled = true;
    try {
      const values = Object.fromEntries(all.filter((x) => !same(current[x.id], x.base)).map((x) => [x.id, current[x.id]]));
      await setThresholds(values);
      saved = structuredClone(current);
      forget('threshold_settings');
      message(T('saved'));
      await request('collect').catch((error) => { if (!(error instanceof ApiError)) throw error; });   // used by the next collection anyway
    } catch (error) {
      apiFailed(error);
    }
    if (box.isConnected) draw();
  }

  draw();
  box.addEventListener('input', ({ target }) => {
    if (!target.dataset.slider) return;
    const place = move(target, (x) => valueAt(x, target.value / SCALE));
    if (current[target.dataset.slider].length === 2) target.value = place;
  });
  box.addEventListener('change', ({ target }) => { if (target.dataset.slider) draw(); });
  // From the keyboard, one step of the threshold, not one of the drawing.
  box.addEventListener('keydown', (event) => {
    if (!event.target.dataset.slider) return;
    const steps = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 10, PageDown: -10 }[event.key];
    const wanted = steps ? (x, v) => v + steps * x.step : { Home: (x) => x.minimum, End: (x) => x.maximum }[event.key];
    if (!wanted) return;
    event.preventDefault();
    move(event.target, wanted);
  });
  box.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    const { preset: name, reset, go, do: action } = button.dataset;
    if (go) {
      const top = $(`[data-theme-name="${go}"]`).getBoundingClientRect().top - box.getBoundingClientRect().top;
      box.scrollTo({ top: box.scrollTop + top - $('.sl-nav').offsetHeight - 4, behavior: 'smooth' });
    } else if (action === 'save') {
      save(button);
    } else if (name || reset || action) {
      current = reset ? { ...current, [reset]: preset('recommended')[reset] } : preset(name || 'recommended');
      draw();
    }
  });
}
