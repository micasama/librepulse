// home-widgets.js - dashboard of the home page (2.10.1): widgets added from a menu, moved by their handle,
// customised (data, size, colours down to the frame), kept in this browser.
// micasama - GPL-3.0-or-later

import { html, render } from '../core/html.js';
import { t, language } from '../core/i18n.js';
import { pref, setPref } from '../core/prefs.js';
import { bitRate, number } from '../core/format.js';
import { icon, tileIcon, grip } from '../core/icons.js';

// Kinds of widget (2.10.1 has one; the menu says others will come).
const KINDS = {
  traffic: {
    picture: 'load',
    defaults: () => ({ width: 'full', height: 'm', title: '', options: { period: '24h', scope: 'access', entity: '', mode: 'direction' }, colors: {}, opacity: 100 }),
  },
};
const WIDTHS = ['third', 'half', 'two_thirds', 'full'];
const HEIGHTS = { s: 170, m: 260, l: 400 };
const PERIODS = { '6h': 6 * 3600, '24h': 86400, '7d': 7 * 86400 };
const MODES = ['direction', 'total', 'entities'];
// colours of the widget, with the default of the series (the frame and texts follow the theme by default)
const COLORS = { in: '#22d3ee', out: '#a78bfa', total: '#4f8cff', title: '', text: '', grid: '', background: '', border: '' };
const PICKER_DEFAULTS = { background: '#111827', border: '#334155', grid: '#334155', title: '#f1f5f9', text: '#94a3b8' };
const PALETTE = ['#4f8cff', '#22d3ee', '#a78bfa', '#f59e0b', '#34d399', '#f472b6', '#fb7185', '#facc15', '#60a5fa', '#2dd4bf'];
const GAP = 900;   // seconds without a point: the line is broken
const MAX_WIDGETS = 20;

const safeColor = (v) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : '');
const safeText = (v, max) => String(v ?? '').replace(/\p{Cc}/gu, '').trim().slice(0, max);

// A saved configuration: only known values are kept.
function safeWidget(w, i) {
  if (!w || typeof w !== 'object' || !KINDS[w.type]) return null;
  const d = KINDS[w.type].defaults();
  const o = w.options && typeof w.options === 'object' ? w.options : {};
  const colors = {};
  Object.keys(COLORS).forEach((k) => {
    const c = safeColor((w.colors || {})[k]);
    if (c) colors[k] = c;
  });
  const opacity = Number(w.opacity);
  return {
    id: /^w[0-9a-z]{1,12}$/.test(w.id) ? w.id : `w${i + 1}`,
    type: w.type,
    width: WIDTHS.includes(w.width) ? w.width : d.width,
    height: HEIGHTS[w.height] ? w.height : d.height,
    title: safeText(w.title, 60),
    colors,
    opacity: Number.isFinite(opacity) ? Math.max(0, Math.min(100, Math.round(opacity))) : 100,
    options: {
      period: PERIODS[o.period] ? o.period : d.options.period,
      scope: o.scope === 'all' ? 'all' : 'access',
      entity: safeText(o.entity, 60),
      mode: MODES.includes(o.mode) ? o.mode : d.options.mode,
    },
  };
}

export function widgetList() {
  const saved = pref('widgets');
  if (!Array.isArray(saved)) return [{ id: 'w1', type: 'traffic', ...KINDS.traffic.defaults() }];   // by default: the data volume
  const ids = new Set();
  return saved.slice(0, MAX_WIDGETS).map(safeWidget).filter((w) => w && !ids.has(w.id) && ids.add(w.id));
}

const saveWidgets = (list) => setPref('widgets', list);
const kindName = (type) => t(`home.widget.kinds.${type}.name`);

// ---- the group of the home page

export function dashboardBlock() {
  return html`<section class="dashboard">
    <div class="dashboard-head"><h2>${t('home.dashboard')}</h2><small id="widget-count"></small>
      <span class="dashboard-add push"><button type="button" class="button" data-wg-add>${icon('plus', 15)}${t('home.widget.add')}</button>
        <div class="add-menu widget-menu" id="widget-menu" hidden></div></span></div>
    <div class="widgets" id="widgets"></div></section>`;
}

function frame(w) {
  const periods = Object.keys(PERIODS).map((p) => html`<button type="button" class="${w.options.period === p ? 'active' : ''}" data-wg-period="${p}">${t(`home.period.${p}`)}</button>`);
  return html`<article class="widget widget-${w.width}" data-widget="${w.id}" draggable="true">
    <div class="widget-head"><span class="widget-grip" title="${t('home.widget.grip')}">${grip()}</span>
      <span class="widget-icon">${tileIcon(KINDS[w.type].picture, 16)}</span><h3>${w.title || kindName(w.type)}</h3><div class="widget-figures"></div>
      <div class="widget-periods">${periods}</div>
      <button type="button" class="widget-button" data-wg-action="custom" title="${t('home.widget.custom')}" aria-label="${t('home.widget.custom')}">${tileIcon('tuning', 15)}</button>
      <button type="button" class="widget-button" data-wg-action="remove" title="${t('home.widget.remove')}" aria-label="${t('home.widget.remove')}">×</button></div>
    <div class="widget-body"></div><div class="widget-foot"></div></article>`;
}

// Colours and opacity of the frame, as CSS variables (set through the CSSOM: no inline style in the markup).
function paint(article, w) {
  const c = w.colors;
  const set = (name, value) => (value ? article.style.setProperty(name, value) : article.style.removeProperty(name));
  set('--widget-bg', c.background ? `color-mix(in srgb, ${c.background} ${w.opacity}%, transparent)`
    : w.opacity < 100 ? `color-mix(in srgb, var(--card) ${w.opacity}%, transparent)` : '');
  set('--widget-border', c.border);
  set('--widget-title', c.title);
  set('--widget-text', c.text);
  set('--widget-grid', c.grid);
  article.querySelector('.widget-body').style.height = `${HEIGHTS[w.height]}px`;
}

// ---- the « Volume de données » widget

function entityNames(traffic) {
  return [...new Set((traffic ? traffic.points : []).flatMap((p) => Object.keys(p.by_entity || {})))];
}

// Series of the widget: [{name, color, area, v: [[t, bit/s]]}]
function series(w, traffic, end, order) {
  const o = w.options;
  const start = end - PERIODS[o.period];
  const points = (traffic ? traffic.points : []).filter((p) => p.t >= start && p.t <= end);
  const scope = o.scope === 'all' ? 'all' : 'access';
  const value = (p, dir) => {
    const source = o.entity ? (p.by_entity || {})[o.entity] : p;
    return source ? Number(source[`${scope}_${dir}_bps`]) || 0 : 0;
  };
  const c = w.colors;
  if (o.mode === 'entities') {
    const names = order(entityNames(traffic)).filter((e) => points.some((p) => (p.by_entity || {})[e]));
    return names.map((e, i) => ({
      name: e, color: PALETTE[i % PALETTE.length],
      v: points.map((p) => {
        const x = (p.by_entity || {})[e] || {};
        return [p.t, (Number(x[`${scope}_in_bps`]) || 0) + (Number(x[`${scope}_out_bps`]) || 0)];
      }),
    }));
  }
  if (o.mode === 'total') return [{ name: t('home.widget.colors.total'), color: c.total || COLORS.total, area: true, v: points.map((p) => [p.t, value(p, 'in') + value(p, 'out')]) }];
  return [
    { name: t('home.widget.colors.in'), color: c.in || COLORS.in, area: true, v: points.map((p) => [p.t, value(p, 'in')]) },
    { name: t('home.widget.colors.out'), color: c.out || COLORS.out, area: true, v: points.map((p) => [p.t, value(p, 'out')]) },
  ];
}

function bytes(n) {
  const units = t('home.widget.bytes').split(',');
  let value = n;
  let i = 0;
  while (value >= 1000 && i < units.length - 1) {
    value /= 1000;
    i += 1;
  }
  return `${number(value, value >= 100 ? 0 : 1)} ${units[i]}`;
}

function when(seconds, now) {
  const d = new Date(seconds * 1000);
  const today = new Date(now * 1000);
  const hour = d.toLocaleTimeString(language(), { hour: '2-digit', minute: '2-digit' });
  if (d.toDateString() === today.toDateString()) return hour;
  today.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return `${t('home.widget.yesterday')} ${hour}`;
  return `${d.toLocaleDateString(language(), { weekday: 'short' })} ${hour}`;
}

// segments of a series, broken where points are missing
function segments(v) {
  const out = [];
  let current = [];
  v.forEach((p, i) => {
    if (i && p[0] - v[i - 1][0] > GAP) {
      out.push(current);
      current = [];
    }
    current.push(p);
  });
  out.push(current);
  return out.filter((s) => s.length);
}

function fill(article, w, traffic, order) {
  const body = article.querySelector('.widget-body');
  const figures = article.querySelector('.widget-figures');
  const foot = article.querySelector('.widget-foot');
  const end = traffic ? traffic.generated_at : Date.now() / 1000;
  const list = series(w, traffic, end, order);
  const n = list.length ? list[0].v.length : 0;
  foot.textContent = `${t(`home.widget.scope.${w.options.scope}`)} · ${w.options.entity || t('home.widget.all_entities')}`;
  if (n < 2) {
    render(figures, html``);
    const more = traffic && traffic.points.length > n ? ` ${t('home.widget.longer')}` : '';
    render(body, html`<div class="widget-empty">${tileIcon('load', 22)}<span>${t('home.widget.building', { minutes: traffic ? Math.round(traffic.step_seconds / 60) : 5 })}
${n ? t('home.widget.first_line') : t('home.widget.first_point')}${more}</span></div>`);
    return;
  }
  // figures: now, peak, data moved over the period (rate × time)
  const total = list[0].v.map((p, i) => [p[0], list.reduce((a, s) => a + (s.v[i] ? s.v[i][1] : 0), 0)]);
  const last = total[total.length - 1];
  const peak = total.reduce((a, p) => (p[1] > a[1] ? p : a), total[0]);
  let volume = 0;
  for (let i = 1; i < total.length; i += 1) volume += ((total[i][1] + total[i - 1][1]) / 2) * Math.min(total[i][0] - total[i - 1][0], GAP) / 8;
  render(figures, html`<span title="${t('home.widget.last', { when: when(last[0], end) })}"><small>${t('home.widget.now')}</small><b>${bitRate(last[1])}</b></span>
    <span title="${t('home.widget.peak_help')}"><small>${t('home.widget.peak', { when: when(peak[0], end) })}</small><b>${bitRate(peak[1])}</b></span>
    <span title="${t('home.widget.volume_help')}"><small>${t('home.widget.volume', { period: t(`home.period.${w.options.period}`) })}</small><b>${bytes(volume)}</b></span>`);
  // chart
  const lw = Math.max(260, body.clientWidth);
  const lh = HEIGHTS[w.height];
  const g = { l: 70, r: 12, t: 10, b: 24 };
  const t1 = end;
  const t0 = end - PERIODS[w.options.period];
  const vmax = Math.max(1, ...list.flatMap((s) => s.v.map((p) => p[1])));
  const step = 10 ** Math.floor(Math.log10(vmax));
  const ymax = Math.ceil((vmax / step) * 1.1) * step;
  const X = (tt) => g.l + ((tt - t0) / (t1 - t0)) * (lw - g.l - g.r);
  const Y = (v) => lh - g.b - (v / ymax) * (lh - g.t - g.b);
  const hm = (tt) => new Date(tt * 1000).toLocaleString(language(), w.options.period === '7d' ? { weekday: 'short', hour: '2-digit', minute: '2-digit' } : { hour: '2-digit', minute: '2-digit' });
  const ticks = Math.max(2, Math.min(8, Math.floor((lw - g.l) / 110)));
  const gradient = (i) => `wg-${w.id}-${i}`;
  const path = (sg) => sg.map((p, j) => `${j ? 'L' : 'M'}${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join('');
  render(body, html`<svg width="${lw}" height="${lh}" viewBox="0 0 ${lw} ${lh}" class="widget-svg" role="img" aria-label="${w.title || kindName(w.type)}">
    <defs>${list.map((s, i) => html`<linearGradient id="${gradient(i)}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${s.color}" stop-opacity=".38"/><stop offset="1" stop-color="${s.color}" stop-opacity="0"/></linearGradient>`)}</defs>
    ${[0, 1, 2, 3, 4].map((k) => html`<line x1="${g.l}" x2="${lw - g.r}" y1="${Y((ymax * k) / 4)}" y2="${Y((ymax * k) / 4)}" class="widget-grid"/><text x="${g.l - 8}" y="${Y((ymax * k) / 4) + 4}" text-anchor="end" class="widget-axis">${bitRate((ymax * k) / 4)}</text>`)}
    ${Array.from({ length: ticks + 1 }, (_, k) => html`<text x="${X(t0 + ((t1 - t0) * k) / ticks)}" y="${lh - 6}" text-anchor="${k === 0 ? 'start' : k === ticks ? 'end' : 'middle'}" class="widget-axis">${hm(t0 + ((t1 - t0) * k) / ticks)}</text>`)}
    ${list.map((s, i) => segments(s.v).map((sg) => html`${s.area ? html`<path d="${path(sg)}L${X(sg[sg.length - 1][0]).toFixed(1)},${Y(0)}L${X(sg[0][0]).toFixed(1)},${Y(0)}Z" fill="url(#${gradient(i)})"/>` : ''}<path d="${path(sg)}" fill="none" stroke="${s.color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`))}
    <line class="widget-cursor" y1="${g.t}" y2="${lh - g.b}" x1="-10" x2="-10"/>${list.map((s, i) => html`<circle class="widget-point" data-s="${i}" r="4" cx="-10" cy="-10" fill="${s.color}"/>`)}</svg>
    <div class="widget-legend">${list.map((s) => html`<span><i data-color="${s.color}"></i>${s.name}</span>`)}</div><div class="widget-bubble"></div>`);
  body.querySelectorAll('i[data-color]').forEach((i) => i.style.setProperty('background', i.dataset.color));
  const svg = body.querySelector('svg');
  const bubble = body.querySelector('.widget-bubble');
  const cursor = svg.querySelector('.widget-cursor');
  svg.addEventListener('mousemove', (event) => {
    const r = svg.getBoundingClientRect();
    const at = t0 + ((event.clientX - r.left - g.l) / (lw - g.l - g.r)) * (t1 - t0);
    let j = 0;
    let best = Infinity;
    list[0].v.forEach((p, i) => {
      const d = Math.abs(p[0] - at);
      if (d < best) {
        best = d;
        j = i;
      }
    });
    const xj = X(list[0].v[j][0]);
    cursor.setAttribute('x1', xj);
    cursor.setAttribute('x2', xj);
    svg.querySelectorAll('.widget-point').forEach((c) => {
      const p = list[Number(c.dataset.s)].v[j];
      c.setAttribute('cx', xj);
      c.setAttribute('cy', p ? Y(p[1]) : -10);
    });
    const stamp = new Date(list[0].v[j][0] * 1000).toLocaleString(language(), { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
    render(bubble, html`<b>${stamp}</b>${list.map((s) => html`<div><i data-color="${s.color}"></i>${s.name} <b>${bitRate(s.v[j] ? s.v[j][1] : 0)}</b></div>`)}
      ${list.length > 1 ? html`<div class="widget-bubble-total">${t('home.widget.colors.total')} <b>${bitRate(list.reduce((a, s) => a + (s.v[j] ? s.v[j][1] : 0), 0))}</b></div>` : ''}`);
    bubble.querySelectorAll('i[data-color]').forEach((i) => i.style.setProperty('background', i.dataset.color));
    bubble.classList.add('visible');
    const bw = bubble.offsetWidth;
    bubble.style.left = `${Math.min(Math.max(xj + 14, 0), lw - bw - 4) - (xj + 14 + bw > lw ? bw + 28 : 0)}px`;
  });
  svg.addEventListener('mouseleave', () => {
    bubble.classList.remove('visible');
    cursor.setAttribute('x1', -10);
    cursor.setAttribute('x2', -10);
    svg.querySelectorAll('.widget-point').forEach((c) => c.setAttribute('cy', -10));
  });
}

// ---- customisation dialog

function customDialog(w, entities) {
  const select = (id, values, current, label) => html`<select id="${id}" class="dialog-select">${values.map((v) => html`<option value="${v}" ${v === current ? html`selected` : ''}>${label(v)}</option>`)}</select>`;
  return html`<form method="dialog">
    <div class="dialog-head"><h2>${t('home.widget.dialog.title')}</h2><button class="dialog-close" value="close" title="${t('common.close')}">×</button></div>
    <p class="dialog-note">${t('home.widget.dialog.note')}</p>
    <div class="widget-form">
      <label>${t('home.widget.dialog.name')}<input id="wg-title" maxlength="60" autocomplete="off" value="${w.title}" placeholder="${kindName(w.type)}"></label>
      <label>${t('home.widget.dialog.width')}${select('wg-width', WIDTHS, w.width, (v) => t(`home.widget.widths.${v}`))}</label>
      <label>${t('home.widget.dialog.height')}${select('wg-height', Object.keys(HEIGHTS), w.height, (v) => t(`home.widget.heights.${v}`))}</label>
      <label>${t('home.widget.dialog.period')}${select('wg-period', Object.keys(PERIODS), w.options.period, (v) => t(`home.widget.periods.${v}`))}</label>
      <label>${t('home.widget.dialog.scope')}${select('wg-scope', ['access', 'all'], w.options.scope, (v) => t(`home.widget.scopes.${v}`))}</label>
      <label>${t('home.widget.dialog.entity')}${select('wg-entity', ['', ...entities], w.options.entity, (v) => v || t('home.widget.dialog.all_entities'))}</label>
      <label>${t('home.widget.dialog.mode')}${select('wg-mode', MODES, w.options.mode, (v) => t(`home.widget.modes.${v}`))}</label>
    </div>
    <div class="dialog-label">${t('home.widget.dialog.colors')}</div>
    <div class="widget-colors">${Object.keys(COLORS).map((k) => html`<label class="widget-color"><input type="color" data-color-key="${k}" value="${w.colors[k] || COLORS[k] || PICKER_DEFAULTS[k]}">
      <span>${t(`home.widget.colors.${k}`)}${w.colors[k] ? '' : html` <small>${t('home.widget.dialog.theme')}</small>`}</span></label>`)}</div>
    <div class="widget-form widget-opacity"><label>${t('home.widget.dialog.opacity')} <span id="wg-opacity-value">${w.opacity} %</span><input type="range" id="wg-opacity" min="0" max="100" step="5" value="${w.opacity}"></label></div>
    <div class="dialog-foot"><button type="button" class="button ghost" id="wg-reset">${t('home.widget.dialog.reset')}</button><button class="button" value="close">${t('home.widget.dialog.done')}</button></div>
  </form>`;
}

// ---- drawing and events

// Draws the widgets in the dashboard group and handles them; order(names) puts entity names in the order of the page.
export function mountDashboard(root, traffic, order) {
  const zone = root.querySelector('#widgets');
  const menu = root.querySelector('#widget-menu');
  let dragged = null;
  let byHandle = false;

  const draw = () => {
    const list = widgetList();
    root.querySelector('#widget-count').textContent = list.length ? t('home.widgets', { count: list.length }) : '';
    render(zone, list.length ? html`${list.map(frame)}` : html`<div class="widget-none">${t('home.widget.none')}</div>`);
    list.forEach((w) => {
      const article = zone.querySelector(`[data-widget="${w.id}"]`);
      paint(article, w);
      fill(article, w, traffic, order);
    });
  };
  const change = (id, apply) => {
    const list = widgetList();
    const w = list.find((x) => x.id === id);
    if (!w) return;
    apply(w);
    saveWidgets(list);
    const article = zone.querySelector(`[data-widget="${id}"]`);
    if (!article) return;
    const fresh = safeWidget(w, 0);
    const holder = document.createElement('div');
    render(holder, frame(fresh));
    const next = holder.firstElementChild;
    article.replaceWith(next);
    paint(next, fresh);
    fill(next, fresh, traffic, order);
  };
  const customise = (id) => {
    const w = widgetList().find((x) => x.id === id);
    if (!w) return;
    let dialog = document.getElementById('widget-dialog');
    if (!dialog) {
      dialog = document.createElement('dialog');
      dialog.id = 'widget-dialog';
      dialog.className = 'modal widget-dialog';
      document.body.append(dialog);
    }
    render(dialog, customDialog(w, order(entityNames(traffic))));
    const on = (selector, type, apply) => dialog.querySelector(selector).addEventListener(type, (event) => change(id, (x) => apply(x, event.target.value)));
    on('#wg-title', 'input', (x, v) => (x.title = safeText(v, 60)));
    on('#wg-width', 'change', (x, v) => (x.width = v));
    on('#wg-height', 'change', (x, v) => (x.height = v));
    on('#wg-period', 'change', (x, v) => (x.options.period = v));
    on('#wg-scope', 'change', (x, v) => (x.options.scope = v));
    on('#wg-entity', 'change', (x, v) => (x.options.entity = v));
    on('#wg-mode', 'change', (x, v) => (x.options.mode = v));
    on('#wg-opacity', 'input', (x, v) => {
      dialog.querySelector('#wg-opacity-value').textContent = `${v} %`;
      x.opacity = Number(v);
    });
    dialog.querySelectorAll('[data-color-key]').forEach((input) => input.addEventListener('input', () => {
      input.nextElementSibling.querySelector('small')?.remove();
      change(id, (x) => (x.colors[input.dataset.colorKey] = input.value));
    }));
    dialog.querySelector('#wg-reset').addEventListener('click', () => {
      change(id, (x) => {
        x.colors = {};
        x.opacity = 100;
      });
      customise(id);
    });
    if (!dialog.open) dialog.showModal();
  };
  const openMenu = () => {
    if (!menu.hidden) {
      menu.hidden = true;
      return;
    }
    render(menu, html`${Object.keys(KINDS).map((k) => html`<button type="button" class="add-choice" data-wg-kind="${k}"><span class="widget-icon">${tileIcon(KINDS[k].picture, 18)}</span>
      <span><b>${kindName(k)}</b><small>${t(`home.widget.kinds.${k}.help`)}</small></span><span class="add-word">${t('home.widget.add_word')}</span></button>`)}
      <div class="add-note">${t('home.widget.more_later')}</div>`);
    menu.hidden = false;
  };

  root.addEventListener('pointerdown', (event) => {
    byHandle = Boolean(event.target.closest('.widget-grip'));
  }, true);
  root.addEventListener('click', (event) => {
    if (event.target.closest('[data-wg-add]')) {
      event.stopPropagation();
      openMenu();
      return;
    }
    const kind = event.target.closest('[data-wg-kind]');
    if (kind) {
      const list = widgetList();
      let n = list.length + 1;
      while (list.some((w) => w.id === `w${n}`)) n += 1;
      list.push({ id: `w${n}`, type: kind.dataset.wgKind, ...KINDS[kind.dataset.wgKind].defaults() });
      saveWidgets(list);
      menu.hidden = true;
      draw();
      const added = zone.querySelector(`[data-widget="w${n}"]`);
      added.scrollIntoView({ behavior: 'smooth', block: 'center' });
      added.classList.add('pop');
      return;
    }
    const article = event.target.closest('[data-widget]');
    if (!article) return;
    const id = article.dataset.widget;
    const period = event.target.closest('[data-wg-period]');
    if (period) {
      change(id, (w) => (w.options.period = period.dataset.wgPeriod));
      return;
    }
    const action = event.target.closest('[data-wg-action]');
    if (!action) return;
    if (action.dataset.wgAction === 'custom') customise(id);
    else if (!action.classList.contains('confirm')) {   // two clicks: no removal by mistake
      action.classList.add('confirm');
      action.textContent = t('home.widget.remove_confirm');
      setTimeout(() => {
        if (action.isConnected) {
          action.classList.remove('confirm');
          action.textContent = '×';
        }
      }, 3500);
    } else {
      saveWidgets(widgetList().filter((w) => w.id !== id));
      draw();
    }
  });
  document.addEventListener('click', (event) => {
    if (!menu.hidden && !event.target.closest('#widget-menu')) menu.hidden = true;
  });

  // moved by their handle (the rest of the frame keeps text selection)
  zone.addEventListener('dragstart', (event) => {
    const article = event.target.closest && event.target.closest('[data-widget]');
    if (!article) return;
    if (!byHandle) {
      event.preventDefault();
      return;
    }
    dragged = article;
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', '');
    setTimeout(() => article.classList.add('dragging'), 0);
  });
  zone.addEventListener('dragover', (event) => {
    if (!dragged) return;
    event.preventDefault();
    let target = event.target.closest('[data-widget]');
    if (!target) {   // between two frames: the nearest one
      let best = Infinity;
      zone.querySelectorAll('[data-widget]').forEach((x) => {
        const r = x.getBoundingClientRect();
        const d = Math.max(r.left - event.clientX, 0, event.clientX - r.right) + Math.max(r.top - event.clientY, 0, event.clientY - r.bottom);
        if (d < best) {
          best = d;
          target = x;
        }
      });
    }
    if (!target || target === dragged) return;
    const r = target.getBoundingClientRect();
    const after = event.clientY > r.bottom - r.height / 4 || (event.clientY > r.top + r.height / 4 && event.clientX > r.left + r.width / 2);
    zone.insertBefore(dragged, after ? target.nextSibling : target);
  });
  const drop = () => {
    if (!dragged) return;
    dragged.classList.remove('dragging');
    dragged = null;
    const list = widgetList();
    saveWidgets([...zone.querySelectorAll('[data-widget]')].map((a) => list.find((w) => w.id === a.dataset.widget)).filter(Boolean));
  };
  zone.addEventListener('drop', (event) => {
    if (dragged) {
      event.preventDefault();
      drop();
    }
  });
  zone.addEventListener('dragend', drop);

  // width changed: charts drawn again at the right size
  if (window.ResizeObserver) {
    let width = zone.clientWidth;
    let timer = null;
    new ResizeObserver(() => {
      if (Math.abs(zone.clientWidth - width) < 8) return;
      width = zone.clientWidth;
      clearTimeout(timer);
      timer = setTimeout(() => widgetList().forEach((w) => {
        const article = zone.querySelector(`[data-widget="${w.id}"]`);
        if (article) fill(article, w, traffic, order);
      }), 150);
    }).observe(zone);
  }
  draw();
}
