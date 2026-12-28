// home-widgets.js - dashboard of the home page (2.10.1): widgets added from a menu, moved by their handle,
// customised (data, size, colours down to the frame), resized by their corner (3.0.4), kept in this browser. 3.0.3: « Top 5 des liens chargés »,
// « Ports surveillés » (home-widget-lists.js) and the perimeter of « Volume de données » (network, entity, switch,
// link or port: the traffic by switch and by port is kept 24 h by the collector, traffic.json by_device / by_port).
// 3.0.4: « À traiter maintenant » (home-todo.js). 3.1: « Santé des onduleurs » (home-widget-ups.js).
// 3.1: « Santé des équipements » (home-widget-equipment.js).
// micasama - GPL-3.0-or-later

import { html, render } from '../core/html.js';
import { t, language } from '../core/i18n.js';
import { pref, setPref } from '../core/prefs.js';
import { bitRate, number } from '../core/format.js';
import { icon, tileIcon, grip } from '../core/icons.js';
import { linkRows, linkName, fillTopLinks, fillWatchedPorts, watchedList } from './home-widget-lists.js';
import { toggleWatched, saveCommon } from '../core/choices.js';
import { fillTodo } from './home-todo.js';
import { chosenUps, fillUps, upsTools } from './home-widget-ups.js';
import { chosenMachines, equipmentTools, fillEquipment } from './home-widget-equipment.js';
import { glide, grow, landing, sortable } from '../core/motion.js';

// Kinds of widget.
const OPTIONS = { period: '24h', scope: 'access', entity: '', mode: 'direction', target: '', ups: null, machines: null, folded: false };
const KINDS = {
  todo: {
    picture: 'error',
    defaults: () => ({ width: 'full', height: 'm', title: '', options: { ...OPTIONS }, colors: {}, opacity: 100 }),
  },
  traffic: {
    picture: 'load',
    defaults: () => ({ width: 'full', height: 'm', title: '', options: { ...OPTIONS }, colors: {}, opacity: 100 }),
  },
  top_links: {
    picture: 'link',
    defaults: () => ({ width: 'half', height: 'm', title: '', options: { ...OPTIONS }, colors: {}, opacity: 100 }),
  },
  watched_ports: {
    picture: 'ports',
    defaults: () => ({ width: 'half', height: 'm', title: '', options: { ...OPTIONS }, colors: {}, opacity: 100 }),
  },
  ups: {
    picture: 'battery',
    defaults: () => ({ width: 'full', height: 'm', title: '', options: { ...OPTIONS }, colors: {}, opacity: 100 }),
  },
  equipment: {   // often many of them: one line each to begin with
    picture: 'server',
    defaults: () => ({ width: 'full', height: 'm', title: '', options: { ...OPTIONS, folded: true }, colors: {}, opacity: 100 }),
  },
};
// perimeter of « Volume de données »: '' (network), entity:<name>, device:<id>, link:<device|port>, port:<device|port>
const TARGET = /^(entity:.{1,60}|device:[0-9]{1,9}|(link|port):[0-9]{1,9}\|[0-9]{1,12})$/u;
const WIDTHS = ['third', 'half', 'two_thirds', 'full'];
const SPANS = { third: 1 / 3, half: 1 / 2, two_thirds: 2 / 3, full: 1 };
const HEIGHTS = { s: 170, m: 260, l: 400 };   // or a number of pixels, when resized by the corner
const HEIGHT_MIN = 120;
const HEIGHT_MAX = 900;
const HEIGHT_STEP = 10;
const PERIODS = { '6h': 6 * 3600, '24h': 86400, '7d': 7 * 86400 };
const MODES = ['direction', 'total', 'entities'];
// colours of the widget, with the default of the series (the frame and texts follow the theme by default)
const COLORS = { in: '#22d3ee', out: '#a78bfa', total: '#4f8cff', title: '', text: '', grid: '', background: '', border: '' };
const PICKER_DEFAULTS = { background: '#111827', border: '#334155', grid: '#334155', title: '#f1f5f9', text: '#94a3b8' };
const PALETTE = ['#4f8cff', '#22d3ee', '#a78bfa', '#f59e0b', '#34d399', '#f472b6', '#fb7185', '#facc15', '#60a5fa', '#2dd4bf'];
const GAP = 900;   // seconds without a point: the line is broken
const MAX_WIDGETS = 20;
const MAX_CHOSEN = 100;
// widgets that show the devices chosen in their list: the option that keeps them, and how they are drawn
const CHOICES = {
  ups: { option: 'ups', chosen: chosenUps, tools: upsTools, fill: fillUps },
  equipment: { option: 'machines', chosen: chosenMachines, tools: equipmentTools, fill: fillEquipment },
};
const safeIds = (list) => (Array.isArray(list) ? [...new Set(list.filter((x) => Number.isInteger(x) && x > 0))].slice(0, MAX_CHOSEN) : null);   // null: all

const safeColor = (v) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : '');
const safeText = (v, max) => String(v ?? '').replace(/\p{Cc}/gu, '').trim().slice(0, max);

const heightOf = (w) => HEIGHTS[w.height] || w.height;
const roundHeight = (px) => Math.max(HEIGHT_MIN, Math.min(HEIGHT_MAX, Math.round(px / HEIGHT_STEP) * HEIGHT_STEP));
const validHeight = (h) => Boolean(HEIGHTS[h]) || (Number.isInteger(h) && h >= HEIGHT_MIN && h <= HEIGHT_MAX);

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
    since: '3.0.4',   // saved by this version: « À traiter maintenant » missing from the list was taken away on purpose
    width: WIDTHS.includes(w.width) ? w.width : d.width,
    height: validHeight(w.height) ? w.height : d.height,
    title: safeText(w.title, 60),
    colors,
    opacity: Number.isFinite(opacity) ? Math.max(0, Math.min(100, Math.round(opacity))) : 100,
    options: {
      period: PERIODS[o.period] ? o.period : d.options.period,
      scope: o.scope === 'all' ? 'all' : 'access',
      entity: safeText(o.entity, 60),
      mode: MODES.includes(o.mode) ? o.mode : d.options.mode,
      target: typeof o.target === 'string' && TARGET.test(o.target) ? o.target : '',
      ups: safeIds(o.ups),
      machines: safeIds(o.machines),
      folded: o.folded === true,
    },
  };
}

export function widgetList() {
  const saved = pref('widgets');
  const todo = { id: 'w0', type: 'todo' };
  // by default: what is to be handled, then the data volume
  const list = Array.isArray(saved) ? saved.slice(0, MAX_WIDGETS) : [todo, { id: 'w1', type: 'traffic' }];
  // « À traiter maintenant » joins once a list saved before 3.0.4 (`place`: written by its test versions)
  if (list.length && !list.some((w) => w && (w.since || w.place)) && !list.some((w) => w && w.type === 'todo')) list.unshift(todo);
  const ids = new Set();
  return list.map(safeWidget).filter((w) => w && !ids.has(w.id) && ids.add(w.id));
}

const saveWidgets = (list) => setPref('widgets', list);
const kindName = (type) => t(`home.widget.kinds.${type}.name`);

// ---- the group of the home page

// « Ajouter un widget », in the title of the group.
export const addWidget = () => html`<span class="dashboard-add"><button type="button" class="button" data-wg-add>${icon('plus', 15)}${t('home.widget.add')}</button>
    <div class="add-menu widget-menu" id="widget-menu" hidden></div></span>`;

// Everything the dashboard shows: the whole network, or the entities chosen for it.
const networkName = (ctx) => t(ctx.limited ? 'boards.shown_entities' : 'home.widget.target.network');

// Choices of the perimeter of « Volume de données »: network, entities, switches, links, ports followed.
function targetOptions(w, ctx, order) {
  const current = w.options.target || (w.options.entity ? `entity:${w.options.entity}` : '');
  const opt = (v, label) => html`<option value="${v}" ${v === current ? html`selected` : ''}>${label}</option>`;
  const group = (key, items) => (items.length ? html`<optgroup label="${t(`home.widget.target.${key}`)}">${items}</optgroup>` : '');
  const switches = [...ctx.switches].sort((a, b) => a.name.localeCompare(b.name, language(), { numeric: true }));
  const links = linkRows(ctx).filter((r) => r.key).sort((a, b) => linkName(a).localeCompare(linkName(b), language(), { numeric: true }));
  return html`${opt('', networkName(ctx))}
    ${group('entities', order(entityNames(ctx.traffic)).map((e) => opt(`entity:${e}`, e)))}
    ${group('devices', switches.map((x) => opt(`device:${x.device_id}`, x.name)))}
    ${group('links', links.map((r) => opt(`link:${r.key}`, linkName(r))))}
    ${group('ports', watchedList().map((x) => opt(`port:${x.key}`, x.label || x.key)))}`;
}

function frame(w, ctx, order) {
  const count = w.type === 'todo' ? html`<span class="todo-count"></span>` : '';
  const periods = w.type !== 'traffic' ? [] : Object.keys(PERIODS).map((p) => html`<button type="button" class="${w.options.period === p ? 'active' : ''}" data-wg-period="${p}">${t(`home.period.${p}`)}</button>`);
  const target = w.type === 'traffic' ? html`<label class="widget-target" title="${t('home.widget.target.help')}">${tileIcon('link', 14)}<select data-wg-target aria-label="${t('home.widget.target.label')}">${targetOptions(w, ctx, order)}</select></label>` : '';
  return html`<article class="widget widget-${w.width}${CHOICES[w.type] ? ' widget-ups' : ''}" data-widget="${w.id}">
    <div class="widget-head"><span class="widget-grip" title="${t('home.widget.grip')}">${grip()}</span>
      <span class="widget-icon">${tileIcon(KINDS[w.type].picture, 16)}</span><h3>${w.title || kindName(w.type)}</h3><div class="widget-figures"></div>${target}
      ${periods.length ? html`<div class="widget-periods">${periods}</div>` : html`<span class="push"></span>`}${count}${CHOICES[w.type] ? CHOICES[w.type].tools(w, ctx) : ''}
      <div class="widget-tools"><button type="button" class="widget-button" data-wg-action="custom" title="${t('home.widget.custom')}" aria-label="${t('home.widget.custom')}">${tileIcon('tuning', 15)}</button>
      <button type="button" class="widget-button" data-wg-action="remove" title="${t('home.widget.remove')}" aria-label="${t('home.widget.remove')}">×</button></div></div>
    <div class="widget-body"></div><div class="widget-foot"></div>
    <button type="button" class="widget-resize" title="${t('home.widget.resize')}" aria-label="${t('home.widget.resize')}">${icon('resize', 14)}</button></article>`;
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
  article.style.setProperty('--widget-height', `${heightOf(w)}px`);
}

// ---- the « Volume de données » widget

function entityNames(traffic) {
  return [...new Set((traffic ? traffic.points : []).flatMap((p) => Object.keys(p.by_entity || {})))];
}

// The perimeter chosen: {kind: network|entity|device|link|port, key}; an entity chosen before 3.0.3 is kept.
function perimeter(o) {
  if (o.target) {
    const i = o.target.indexOf(':');
    return { kind: o.target.slice(0, i), key: o.target.slice(i + 1) };
  }
  return o.entity ? { kind: 'entity', key: o.entity } : { kind: 'network', key: '' };
}

// Name of the perimeter, for the button of the widget and its foot.
function perimeterName(o, ctx) {
  const { kind, key } = perimeter(o);
  if (kind === 'network') return networkName(ctx);
  if (kind === 'entity') return `${t('home.widget.target.entity')} : ${key}`;
  if (kind === 'device') {
    const sw = ctx.switches.find((x) => String(x.device_id) === key);
    return `${t('home.widget.target.device')} : ${sw ? sw.name : key}`;
  }
  if (kind === 'link') {
    const row = linkRows(ctx).find((r) => r.key === key);
    return `${t('home.widget.target.link')} : ${row ? linkName(row) : key}`;
  }
  const watched = watchedList().find((x) => x.key === key);
  return `${t('home.widget.target.port')} : ${watched && watched.label ? watched.label : key}`;
}

// Series of the widget: [{name, color, area, v: [[t, bit/s]]}]
function series(w, traffic, end, order) {
  const o = w.options;
  const start = end - PERIODS[o.period];
  const where = perimeter(o);
  if (where.kind === 'device' || where.kind === 'link' || where.kind === 'port') {
    const field = where.kind === 'device' ? 'by_device' : 'by_port';
    const points = (traffic ? traffic.points : []).filter((p) => p.t >= start && p.t <= end && p[field] && p[field][where.key]);
    const v = (i) => points.map((p) => [p.t, Number(p[field][where.key][i]) || 0]);
    const c = w.colors;
    if (o.mode === 'total') return [{ name: t('home.widget.colors.total'), color: c.total || COLORS.total, area: true, v: points.map((p) => [p.t, (Number(p[field][where.key][0]) || 0) + (Number(p[field][where.key][1]) || 0)]) }];
    return [
      { name: t('home.widget.colors.in'), color: c.in || COLORS.in, area: true, v: v(0) },
      { name: t('home.widget.colors.out'), color: c.out || COLORS.out, area: true, v: v(1) },
    ];
  }
  const entity = where.kind === 'entity' ? where.key : '';
  const points = (traffic ? traffic.points : []).filter((p) => p.t >= start && p.t <= end);
  const scope = o.scope === 'all' ? 'all' : 'access';
  const value = (p, dir) => {
    const source = entity ? (p.by_entity || {})[entity] : p;
    return source ? Number(source[`${scope}_${dir}_bps`]) || 0 : 0;
  };
  const c = w.colors;
  if (o.mode === 'entities' && !entity) {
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

// Top of the scale: a short isolated peak (at most 1 % of the points) far above the rest does not flatten the line; it is
// drawn up to the top and said in words. Otherwise the highest value.
function scaleTop(list) {
  const high = list[0].v.map((_, i) => Math.max(...list.map((s) => (s.v[i] ? s.v[i][1] : 0)))).sort((a, b) => b - a);
  const rest = high[Math.max(1, Math.floor(high.length / 100))] || 0;
  return rest > 0 && high[0] > 4 * rest ? rest : Math.max(1, high[0]);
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

function fill(article, w, ctx, order) {
  if (w.type === 'todo') {
    fillTodo(article, w, ctx);
    return;
  }
  if (w.type === 'top_links') {
    fillTopLinks(article, w, ctx);
    return;
  }
  if (CHOICES[w.type]) {
    CHOICES[w.type].fill(article, w, ctx);
    return;
  }
  if (w.type === 'watched_ports') {
    fillWatchedPorts(article, w, ctx);
    return;
  }
  const { traffic } = ctx;
  const body = article.querySelector('.widget-body');
  const figures = article.querySelector('.widget-figures');
  const foot = article.querySelector('.widget-foot');
  const end = traffic ? traffic.generated_at : Date.now() / 1000;
  const list = series(w, traffic, end, order);
  const n = list.length ? list[0].v.length : 0;
  const where = perimeter(w.options).kind;
  const select = article.querySelector('[data-wg-target]');
  if (select) select.value = w.options.target || (w.options.entity ? `entity:${w.options.entity}` : '');
  foot.textContent = where === 'network' || where === 'entity'
    ? `${t(`home.widget.scope.${w.options.scope}`)} · ${perimeterName(w.options, ctx)}`
    : `${perimeterName(w.options, ctx)} · ${t('home.widget.detail_24h')}`;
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
  const lh = heightOf(w);
  const g = { l: 70, r: 12, t: 10, b: 24 };
  const t1 = end;
  const t0 = end - PERIODS[w.options.period];
  const vmax = scaleTop(list);
  const step = 10 ** Math.floor(Math.log10(vmax));
  const ymax = Math.ceil((vmax / step) * 1.1) * step;
  const X = (tt) => g.l + ((tt - t0) / (t1 - t0)) * (lw - g.l - g.r);
  const Y = (v) => lh - g.b - (Math.min(v, ymax) / ymax) * (lh - g.t - g.b);
  const off = list.some((s) => s.v.some((p) => p[1] > ymax));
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
    <div class="widget-legend">${list.map((s) => html`<span><i data-color="${s.color}"></i>${s.name}</span>`)}</div>${off ? html`<div class="widget-off">▲ ${t('home.widget.off_scale', { rate: bitRate(peak[1]), time: when(peak[0], end) })}</div>` : ''}<div class="widget-bubble"></div>`);
  const said = body.querySelector('.widget-off');
  if (said) {   // beside the peak, on the side that has room
    const x = X(peak[0]);
    said.style.left = `${x + 12 + said.offsetWidth < lw ? x + 12 : Math.max(0, x - 12 - said.offsetWidth)}px`;
  }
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

function customDialog(w, ctx, order) {
  const traffic = w.type === 'traffic';
  const select = (id, values, current, label) => html`<select id="${id}" class="dialog-select">${values.map((v) => html`<option value="${v}" ${v === current ? html`selected` : ''}>${label(v)}</option>`)}</select>`;
  return html`<form method="dialog">
    <div class="dialog-head"><h2>${t('home.widget.dialog.title')}</h2><button class="dialog-close" value="close" title="${t('common.close')}">×</button></div>
    <p class="dialog-note">${t('home.widget.dialog.note')}</p>
    <div class="widget-form">
      <label>${t('home.widget.dialog.name')}<input id="wg-title" maxlength="60" autocomplete="off" value="${w.title}" placeholder="${kindName(w.type)}"></label>
      <label>${t('home.widget.dialog.width')}${select('wg-width', WIDTHS, w.width, (v) => t(`home.widget.widths.${v}`))}</label>
      <label>${t('home.widget.dialog.height')}${select('wg-height', HEIGHTS[w.height] ? Object.keys(HEIGHTS) : [w.height, ...Object.keys(HEIGHTS)], w.height, (v) => (HEIGHTS[v] ? t(`home.widget.heights.${v}`) : t('home.widget.height_px', { px: v })))}</label>
      ${traffic ? html`<label>${t('home.widget.dialog.period')}${select('wg-period', Object.keys(PERIODS), w.options.period, (v) => t(`home.widget.periods.${v}`))}</label>
      <label>${t('home.widget.target.label')}<select id="wg-target" class="dialog-select">${targetOptions(w, ctx, order)}</select></label>
      <label>${t('home.widget.dialog.scope')}${select('wg-scope', ['access', 'all'], w.options.scope, (v) => t(`home.widget.scopes.${v}`))}</label>
      <label>${t('home.widget.dialog.mode')}${select('wg-mode', MODES, w.options.mode, (v) => t(`home.widget.modes.${v}`))}</label>` : ''}
    </div>
    <div class="dialog-label">${t('home.widget.dialog.colors')}</div>
    <div class="widget-colors">${Object.keys(COLORS).filter((k) => traffic || !['in', 'out', 'total'].includes(k)).map((k) => html`<label class="widget-color"><input type="color" data-color-key="${k}" value="${w.colors[k] || COLORS[k] || PICKER_DEFAULTS[k]}">
      <span>${t(`home.widget.colors.${k}`)}${w.colors[k] ? '' : html` <small>${t('home.widget.dialog.theme')}</small>`}</span></label>`)}</div>
    <div class="widget-form widget-opacity"><label>${t('home.widget.dialog.opacity')} <span id="wg-opacity-value">${w.opacity} %</span><input type="range" id="wg-opacity" min="0" max="100" step="5" value="${w.opacity}"></label></div>
    <div class="dialog-foot"><button type="button" class="button ghost" id="wg-reset">${t('home.widget.dialog.reset')}</button><button class="button" value="close">${t('home.widget.dialog.done')}</button></div>
  </form>`;
}

// ---- drawing and events

// Draws the widgets in the dashboard group and handles them; root: the home page;
// ctx = {traffic, links, switches, entities} (documents of the run); order(names) puts entity names in the order of the
// page. Returns the function that draws « À traiter maintenant » again, after a choice on an alert.
export function mountDashboard(root, ctx, order) {
  const zone = root.querySelector('#widgets');
  const find = (id) => root.querySelector(`[data-widget="${id}"]`);
  const menu = root.querySelector('#widget-menu');

  const draw = () => {
    const list = widgetList();
    root.querySelector('#widget-count').textContent = list.length ? t('home.widgets', { count: list.length }) : '';
    render(zone, list.length ? html`${list.map((w) => frame(w, ctx, order))}` : html`<div class="widget-none">${t('home.widget.none')}</div>`);
    list.forEach((w) => {
      const article = find(w.id);
      paint(article, w);
      fill(article, w, ctx, order);
    });
  };
  const change = (id, apply) => {
    const list = widgetList();
    const w = list.find((x) => x.id === id);
    if (!w) return;
    apply(w);
    saveWidgets(list);
    const article = find(id);
    if (!article) return;
    const fresh = safeWidget(w, 0);
    const holder = document.createElement('div');
    render(holder, frame(fresh, ctx, order));
    const next = holder.firstElementChild;
    const from = { width: article.offsetWidth, height: article.offsetHeight };
    glide(() => zone.querySelectorAll('[data-widget]'), () => {
      article.replaceWith(next);
      paint(next, fresh);
      fill(next, fresh, ctx, order);
    }, { key: (x) => x.dataset.widget });
    grow(next, from);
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
    render(dialog, customDialog(w, ctx, order));
    const on = (selector, type, apply) => dialog.querySelector(selector)?.addEventListener(type, (event) => change(id, (x) => apply(x, event.target.value)));
    on('#wg-title', 'input', (x, v) => (x.title = safeText(v, 60)));
    on('#wg-width', 'change', (x, v) => (x.width = v));
    on('#wg-height', 'change', (x, v) => (x.height = HEIGHTS[v] ? v : Number(v)));
    on('#wg-period', 'change', (x, v) => (x.options.period = v));
    on('#wg-scope', 'change', (x, v) => (x.options.scope = v));
    on('#wg-target', 'change', (x, v) => {
      x.options.target = v;
      x.options.entity = '';
    });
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
    const placed = widgetList();
    const count = (k) => placed.filter((w) => w.type === k).length;   // already on the dashboard: said, never refused (3.1)
    const badge = (n) => (n ? html`<em class="add-placed">✓ ${n > 1 ? t('home.widget.placed_many', { count: n }) : t('home.widget.placed')}</em>` : '');
    render(menu, html`${Object.keys(KINDS).map((k) => html`<button type="button" class="add-choice" data-wg-kind="${k}"><span class="widget-icon">${tileIcon(KINDS[k].picture, 18)}</span>
      <span><b>${kindName(k)}</b>${badge(count(k))}<small>${t(`home.widget.kinds.${k}.help`)}</small></span><span class="add-word">${t(count(k) ? 'home.widget.add_again' : 'home.widget.add_word')}</span></button>`)}
`);
    menu.hidden = false;
  };

  // the list of the devices of a widget: open or closed, and one of them chosen or not (the list stays open)
  const showPicker = (article, open) => {
    article.querySelector('.ups-menu').hidden = !open;
    article.querySelector('[data-ups-pick]').setAttribute('aria-expanded', String(open));
  };
  const closePickers = (except = null) => root.querySelectorAll('.ups-menu:not([hidden])').forEach((x) => x !== except && showPicker(x.closest('[data-widget]'), false));
  root.addEventListener('change', (event) => {
    const choice = event.target.closest('[data-ups-choice]');
    if (!choice) return;
    const { widget } = choice.closest('[data-widget]').dataset;
    const id = Number(choice.dataset.upsChoice);
    change(widget, (x) => {
      const { option, chosen } = CHOICES[x.type];
      const now = chosen(x, ctx).map((u) => u.device_id);
      x.options[option] = choice.checked ? [...now, id] : now.filter((k) => k !== id);
    });
    showPicker(find(widget), true);
    find(widget).querySelector(`[data-ups-choice="${id}"]`).focus();
  });
  root.addEventListener('keydown', (event) => {
    const picker = event.key === 'Escape' && event.target.closest('.ups-pick');
    if (!picker) return;
    closePickers();
    picker.querySelector('[data-ups-pick]').focus();
  });

  root.addEventListener('change', (event) => {
    const select = event.target.closest('[data-wg-target]');
    if (!select) return;
    change(select.closest('[data-widget]').dataset.widget, (x) => {
      x.options.target = select.value;
      x.options.entity = '';
    });
  });
  root.addEventListener('click', (event) => {
    const unwatch = event.target.closest('[data-unwatch]');
    if (unwatch) {
      event.preventDefault();
      const [device, port] = unwatch.dataset.unwatch.split('|').map(Number);
      const values = toggleWatched(device, port, '');
      if (values) saveCommon(() => values);
      draw();
      return;
    }
    if (event.target.closest('[data-wg-add]')) {
      event.stopPropagation();
      openMenu();
      return;
    }
    const kind = event.target.closest('[data-wg-kind]');
    if (kind) {
      const list = widgetList();
      let n = 1;
      while (list.some((w) => w.id === `w${n}`)) n += 1;
      list.push({ id: `w${n}`, type: kind.dataset.wgKind, ...KINDS[kind.dataset.wgKind].defaults() });
      saveWidgets(list);
      menu.hidden = true;
      draw();
      const added = find(`w${n}`);
      added.scrollIntoView({ behavior: 'smooth', block: 'center' });
      added.classList.add('pop');
      return;
    }
    const article = event.target.closest('[data-widget]');
    if (!article) return;
    const id = article.dataset.widget;
    const pick = event.target.closest('[data-ups-pick]');
    closePickers(event.target.closest('.ups-pick')?.querySelector('.ups-menu'));
    if (pick) {
      showPicker(pick.closest('[data-widget]'), pick.getAttribute('aria-expanded') !== 'true');
      return;
    }
    const fold = event.target.closest('[data-ups-fold]');
    if (fold) {
      const { widget } = fold.closest('[data-widget]').dataset;
      change(widget, (x) => (x.options.folded = !x.options.folded));
      find(widget).querySelector('[data-ups-fold]').focus();
      return;
    }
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
      glide(() => zone.querySelectorAll('[data-widget]'), draw, { key: (x) => x.dataset.widget });
    }
  });
  const clickOutside = (event) => {
    if (!menu.hidden && !event.target.closest('#widget-menu')) menu.hidden = true;
    if (!event.target.closest('#widgets')) closePickers();
  };
  document.addEventListener('click', clickOutside);

  // resized by the corner: the frame follows the pointer while the others make room, then settles in the nearest of the four
  // widths of the grid (dashed frame), the height by steps of 10 px; arrows on the keyboard
  root.addEventListener('pointerdown', (event) => {
    const handle = event.target.closest('.widget-resize');
    if (!handle || event.button !== 0) return;
    event.preventDefault();
    const article = handle.closest('[data-widget]');
    const body = article.querySelector('.widget-body');
    const w = widgetList().find((x) => x.id === article.dataset.widget);
    const start = { x: event.clientX, y: event.clientY, width: article.offsetWidth, height: body.offsetHeight };
    const narrow = start.width >= zone.clientWidth - 1 && w.width !== 'full';   // small screen: one column, the width stays
    const pointer = { x: start.x, y: start.y };
    let size = null;
    let frameId = 0;
    const follow = () => {
      frameId = 0;
      const [across, down] = [pointer.x - start.x, pointer.y - start.y];
      const share = (start.width + across) / zone.clientWidth;
      const width = narrow ? w.width : WIDTHS.reduce((a, b) => (Math.abs(SPANS[b] - share) < Math.abs(SPANS[a] - share) ? b : a));
      // moved sideways only: the height chosen before stays (a list shows its rows, its frame may be higher or lower)
      const height = Math.abs(down) < HEIGHT_STEP ? w.height : roundHeight(start.height + down);
      if (!size || size.width !== width) {
        glide(() => zone.querySelectorAll('[data-widget]'), () => WIDTHS.forEach((name) => article.classList.toggle(`widget-${name}`, name === width)), { except: article });
      }
      size = { width, height };
      article.style.removeProperty('width');
      article.style.setProperty('--widget-height', `${heightOf(size)}px`);
      const r = article.getBoundingClientRect();
      landing({ x: r.left + r.width / 2, y: r.top + r.height / 2, width: r.width, height: r.height });
      if (Math.abs(down) >= HEIGHT_STEP) article.style.setProperty('--widget-height', `${Math.max(HEIGHT_MIN, Math.min(HEIGHT_MAX, start.height + down))}px`);
      if (!narrow) article.style.setProperty('width', `${Math.max(zone.clientWidth / 4, Math.min(zone.clientWidth, start.width + across))}px`);
      if (w.type === 'traffic') fill(article, { ...w, height: body.offsetHeight }, ctx, order);
    };
    const move = (e) => {
      Object.assign(pointer, { x: e.clientX, y: e.clientY });
      if (!frameId) frameId = requestAnimationFrame(follow);
    };
    const end = () => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', end);
      handle.removeEventListener('pointercancel', end);
      if (frameId) {
        cancelAnimationFrame(frameId);
        follow();
      }
      landing(null);
      article.classList.remove('resizing');
      if (size) change(w.id, (x) => Object.assign(x, size));
    };
    handle.setPointerCapture(event.pointerId);
    article.classList.add('resizing');
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
  });
  root.addEventListener('keydown', (event) => {
    const handle = event.target.closest('.widget-resize');
    const [wide, high] = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] }[event.key] || [0, 0];
    if (!handle || (!wide && !high)) return;
    event.preventDefault();
    const id = handle.closest('[data-widget]').dataset.widget;
    change(id, (x) => {
      x.width = WIDTHS[Math.max(0, Math.min(WIDTHS.length - 1, WIDTHS.indexOf(x.width) + wide))];
      if (high) x.height = roundHeight(heightOf(x) + high * 2 * HEIGHT_STEP);
    });
    find(id).querySelector('.widget-resize').focus();
  });

  // moved by their handle (the rest of the frame keeps text selection)
  sortable(zone, {
    pick: (event) => (event.target.closest('.widget-grip') ? event.target.closest('[data-widget]') : null),
    group: () => zone.querySelectorAll('[data-widget]'),
    dropped: () => {
      const list = widgetList();
      saveWidgets([...zone.querySelectorAll('[data-widget]')].map((a) => list.find((w) => w.id === a.dataset.widget)));
    },
  });

  // width changed: charts drawn again at the right size
  let resize = null;
  if (window.ResizeObserver) {
    let width = zone.clientWidth;
    let timer = null;
    resize = new ResizeObserver(() => {
      if (Math.abs(zone.clientWidth - width) < 8) return;
      width = zone.clientWidth;
      clearTimeout(timer);
      timer = setTimeout(() => widgetList().forEach((w) => {
        const article = find(w.id);
        if (article) fill(article, w, ctx, order);
      }), 150);
    });
    resize.observe(zone);
  }
  draw();
  return {
    drawTodo: () => widgetList().filter((w) => w.type === 'todo').forEach((w) => fill(find(w.id), w, ctx, order)),
    leave() {   // the page is drawn again at each run: nothing of the old one may stay behind
      document.removeEventListener('click', clickOutside);
      if (resize) resize.disconnect();
    },
  };
}
