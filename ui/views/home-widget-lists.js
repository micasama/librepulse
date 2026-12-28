// home-widget-lists.js - the list widgets of the dashboard (3.0.3): « Top 5 des liens chargés » (links between
// switches, links.json, by load at the last run) and « Ports surveillés » (ports chosen by the user with « Surveiller »
// in the port sheet). The 24 h line of each row is the traffic the collector kept for that port (traffic.json
// by_port): real readings only, nothing estimated; no line until the history has two points.
// micasama - GPL-3.0-or-later

import { html, render } from '../core/html.js';
import { t } from '../core/i18n.js';
import { pref } from '../core/prefs.js';
import { bitRate, shortDate, speed, time } from '../core/format.js';
import { link } from '../core/router.js';
import { loadFaceplate, DataError } from '../core/data.js';
import { tileIcon } from '../core/icons.js';
import { chip } from '../components/ui.js';
import { watchedPorts } from '../core/choices.js';
import { stateChip } from './switch.js';

const HOT = 70;        // « au-dessus de 70 % »: same threshold as « ports chargés » on the switch page
const TOP = 5;
const DAY = 86400;

export const watchedList = watchedPorts;

const today = (unixSeconds) => new Date(unixSeconds * 1000).toDateString() === new Date().toDateString();   // an hour alone means today
const level = (pct) => (pct >= 80 ? 'hot' : pct >= 60 ? 'warm' : 'ok');

// Links between devices, most loaded first: [{key: "device|port" of side a, a: {name, port, device_id}, b, ...}]
export function linkRows(ctx) {
  const doc = ctx.links;
  if (!doc) return [];
  const nodes = new Map(doc.nodes.map((n) => [n.id, n]));
  const side = (s) => {
    const n = nodes.get(s.node) || {};
    return { name: n.name || s.node, port: s.port, port_id: s.port_id ?? null, device_id: n.device_id ?? null, external: Boolean(n.external) };
  };
  return doc.links.map((l) => {
    const a = side(l.a);
    const b = side(l.b);
    return {
      key: a.device_id !== null && a.port_id !== null ? `${a.device_id}|${a.port_id}` : '',
      a, b, speed_bps: l.speed_bps, up: l.oper_status === 'up', load: l.utilisation_percent || 0,
    };
  }).sort((x, y) => y.load - x.load || y.speed_bps - x.speed_bps);
}

export const linkName = (r) => `${r.a.name} ${r.a.port} ↔ ${r.b.name} ${r.b.port}`;

// Traffic kept for a port: [[t, in + out]] over the last 24 h.
function history(traffic, key) {
  if (!traffic || !key) return [];
  const end = traffic.generated_at;
  return traffic.points.filter((p) => p.t > end - DAY && p.by_port && p.by_port[key])
    .map((p) => [p.t, (Number(p.by_port[key][0]) || 0) + (Number(p.by_port[key][1]) || 0)]);
}

// Small line of the last 24 h, or a dash while the history is being built.
function spark(v, tone) {
  if (v.length < 2) return html`<span class="wl-nospark" title="${t('home.widget.lists.no_history')}">—</span>`;
  const w = 140;
  const h = 30;
  const t0 = v[0][0];
  const t1 = v[v.length - 1][0];
  const max = Math.max(1, ...v.map((p) => p[1]));
  const X = (tt) => (t1 > t0 ? ((tt - t0) / (t1 - t0)) * w : 0);
  const Y = (x) => h - 2 - (x / max) * (h - 4);
  const line = v.map((p, i) => `${i ? 'L' : 'M'}${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join('');
  const peak = v.reduce((a, p) => (p[1] > a[1] ? p : a), v[0]);
  return html`<svg class="wl-spark wl-${tone}" width="${w}" height="${h}" preserveAspectRatio="none" viewBox="0 0 ${w} ${h}" role="img"
    aria-label="${t('home.widget.lists.peak', { rate: bitRate(peak[1]), time: time(peak[0]) })}"><title>${t('home.widget.lists.peak', { rate: bitRate(peak[1]), time: time(peak[0]) })}</title>
    <path class="wl-area" d="${line}L${w},${h}L0,${h}Z"/><path class="wl-line" d="${line}"/></svg>`;
}

function bar(pct, tone) {
  return html`<span class="wl-bar"><i class="wl-${tone}" data-width="${Math.max(pct > 0 ? 2 : 0, Math.min(100, pct))}"></i></span>`;
}

// widths of the bars set through the CSSOM (no inline style in the markup)
function sizeBars(body) {
  body.querySelectorAll('.wl-bar i[data-width]').forEach((i) => i.style.setProperty('width', `${i.dataset.width}%`));
}

const figures = (article, items) => render(article.querySelector('.widget-figures'),
  html`${items.map(([label, value, tone]) => html`<span><small>${label}</small><b class="${tone ? `wl-${tone}-text` : ''}">${value}</b></span>`)}`);

const empty = (body, picture, text) => render(body, html`<div class="widget-empty">${tileIcon(picture, 22)}<span>${text}</span></div>`);

// ---- « Top 5 des liens chargés »

export function fillTopLinks(article, w, ctx) {
  const body = article.querySelector('.widget-body');
  const rows = linkRows(ctx).filter((r) => r.up);
  const hot = rows.filter((r) => r.load >= HOT).length;
  figures(article, [[t('home.widget.lists.above', { pct: HOT }), t('home.widget.lists.links', { count: hot }), hot ? 'warm' : '']]);
  article.querySelector('.widget-foot').textContent = t('home.widget.lists.top_foot');
  if (!rows.length) {
    empty(body, 'link', t('home.widget.lists.no_links'));
    return;
  }
  render(body, html`<div class="wl-table wl-links">
    <div class="wl-row wl-headrow"><span>#</span><span>${t('home.widget.lists.link')}</span><span class="wl-num">${t('home.widget.lists.load')}</span><span></span><span>${t('home.widget.lists.day')}</span></div>
    ${rows.slice(0, TOP).map((r, i) => {
      const pct = Math.round(r.load);
      const tone = level(pct);
      const target = r.a.device_id !== null && !r.a.external ? link(['switch', r.a.device_id], r.a.port_id !== null ? { port: r.a.port_id } : {}) : '#/';
      return html`<a class="wl-row" href="${target}" title="${linkName(r)}"><span class="wl-rank">${i + 1}</span>
        <span class="wl-name"><b>${r.a.name}</b><small>${r.a.port} → ${r.b.name} ${r.b.port} · ${speed(r.speed_bps)}</small></span>
        <span class="wl-num wl-${tone}-text"><b>${pct} %</b></span>${bar(pct, tone)}${spark(history(ctx.traffic, r.key), tone)}</a>`;
    })}</div>`);
  sizeBars(body);
}

// ---- « Ports surveillés »

export async function fillWatchedPorts(article, w, ctx) {
  const body = article.querySelector('.widget-body');
  const list = watchedPorts();
  article.querySelector('.widget-foot').textContent = t('home.widget.lists.watched_foot');
  if (!list.length) {
    figures(article, []);
    empty(body, 'ports', t('home.widget.lists.none_watched'));
    return;
  }
  const docs = new Map();
  await Promise.all([...new Set(list.map((x) => x.device_id))].map(async (id) => {
    const sw = ctx.switches.find((s) => s.device_id === id);
    try {
      docs.set(id, sw ? await loadFaceplate(sw.path) : null);
    } catch (error) {
      if (!(error instanceof DataError)) throw error;
      docs.set(id, null);
    }
  }));
  if (!article.isConnected) return;
  const rows = list.map((x) => {
    const doc = docs.get(x.device_id);
    const p = doc ? doc.ports.find((q) => q.port_id === x.port_id) : null;
    return { ...x, doc, p };
  });
  const check = rows.filter((r) => !r.p || (r.p.oper_status !== 'up' && r.p.admin_status !== 'down') || r.p.outages_24h > 0 || (r.p.errors_in_per_second || 0) + (r.p.errors_out_per_second || 0) > 0).length;
  figures(article, [[t('home.widget.lists.ports'), String(rows.length), ''], [t('home.widget.lists.to_check'), String(check), check ? 'hot' : '']]);
  render(body, html`<div class="wl-table wl-ports">
    <div class="wl-row wl-headrow"><span>${t('home.widget.lists.port')}</span><span>${t('home.widget.lists.state')}</span><span>${t('home.widget.lists.speed')}</span><span>${t('home.widget.lists.load')}</span><span class="wl-num">${t('home.widget.lists.outages')}</span><span>${t('home.widget.lists.day')}</span><span></span></div>
    ${rows.map((r) => {
      const p = r.p;
      const name = r.doc ? `${r.doc.device.name} · ${p ? p.short_name || p.name : `#${r.port_id}`}` : r.label || r.key;
      if (!p) {
        return html`<div class="wl-row"><span class="wl-name"><b>${name}</b><small>${t('home.widget.lists.gone')}</small></span><span>${chip('muted', t('home.widget.lists.unknown'))}</span>
          <span>—</span><span></span><span class="wl-num">—</span><span></span><button type="button" class="wl-unwatch" data-unwatch="${r.key}" title="${t('home.widget.lists.unwatch')}" aria-label="${t('home.widget.lists.unwatch')}">×</button></div>`;
      }
      const up = p.oper_status === 'up';
      const pct = up ? Math.round(p.utilisation_percent || 0) : 0;
      const tone = level(pct);
      const offline = !r.doc.device.reachable;
      return html`<a class="wl-row" href="${link(['switch', r.device_id], { port: r.port_id })}"><span class="wl-name"><b>${name}</b><small>${p.description || (p.neighbours[0] ? p.neighbours[0].name : '') || '—'}</small></span>
        <span>${offline ? chip('muted', t('home.offline_badge')) : stateChip(p, pref('free_days'))}</span>
        <span>${up ? speed(p.speed_bps) : '—'}${up && p.slow_speed_mbps ? html` <small class="wl-warm-text">${t('home.widget.lists.slow')}</small>` : ''}</span>
        <span>${up ? bar(pct, tone) : bar(0, tone)}</span>
        <span class="wl-num ${p.outages_24h ? 'wl-warm-text' : ''}"><b>${p.outages_24h}</b></span>
        <span>${up ? spark(history(ctx.traffic, r.key), tone) : html`<small>${p.status_changed_at ? t('home.widget.lists.down_since', { time: today(p.status_changed_at) ? time(p.status_changed_at) : shortDate(p.status_changed_at) }) : '—'}</small>`}</span>
        <button type="button" class="wl-unwatch" data-unwatch="${r.key}" title="${t('home.widget.lists.unwatch')}" aria-label="${t('home.widget.lists.unwatch')}">×</button></a>`;
    })}</div>`);
  sizeBars(body);
}
