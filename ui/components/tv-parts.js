// tv-parts.js - pieces shared by the layouts of the TV mode: ring, curves, list of the switches offline, events.
// Colours and sizes go through SVG attributes or the CSSOM (strict CSP). micasama - GPL-3.0-or-later

import { html, render } from '../core/html.js';
import { t, language } from '../core/i18n.js';
import { bitRate, percent, shortDate } from '../core/format.js';
import { link } from '../core/router.js';
import { ago, ignoredCount, since } from './tv-model.js';

export const clock = (ms, seconds = false) => new Intl.DateTimeFormat(language(), { hour: '2-digit', minute: '2-digit', ...(seconds ? { second: '2-digit' } : {}) }).format(new Date(ms));
// « since 10:31 », with its date beyond a day.
const sinceText = (at) => (Date.now() / 1000 - at < 86400 ? clock(at * 1000) : shortDate(at));
export const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
export const OK = '#10b981';
export const KO = '#ef4444';
const HOUR = 3600;
// Load of a link: « < 1 % » rather than « 0 % » when something does go through it.
export const loadText = (load) => (load > 0 && load < 1 ? t('tv.under_one') : percent(load, 0));

export function ring(cx, cy, r, width, share, colour) {
  const length = 2 * Math.PI * r;
  return html`<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#94a3b8" stroke-opacity=".16" stroke-width="${width}"/>
    <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${colour}" stroke-width="${width}"${share < 1 ? html` stroke-linecap="round"` : ''} stroke-dasharray="${(length * share).toFixed(1)} ${length.toFixed(1)}" transform="rotate(-90 ${cx} ${cy})"/>`;
}

// Ring with a figure inside and a text on its right.
export function gauge(label, share, colour, value, note, inside = percent(100 * share, 0)) {
  return html`<div class="tv-gauge"><svg viewBox="0 0 100 100">${ring(50, 50, 41, 10, share, colour)}<text x="50" y="58" text-anchor="middle" font-size="${inside.length > 4 ? 21 : 25}" font-weight="800" fill="#fff">${inside}</text></svg>
    <div><small class="tv-label">${label}</small><b>${value}</b><span>${note}</span></div></div>`;
}

// Highest value of the axis: one isolated burst does not flatten the rest of the day (cut on top, its value written).
export function scale(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const top = sorted[sorted.length - 1] || 0;
  const usual = sorted[Math.floor((sorted.length - 1) * 0.98)] || 0;
  return usual && top > usual * 4 ? { max: usual * 1.6, burst: top } : { max: top * 1.08 || 1, burst: 0 };
}

// The axis stops on a round figure (1, 2, 2.5, 5 or 7.5 per line).
function rounded(max) {
  const unit = 10 ** Math.floor(Math.log10(max / 4));
  return 4 * unit * [1, 2, 2.5, 5, 7.5, 10].find((n) => n * unit * 4 >= max * 0.999);
}

export function curve(points, key, max, width, height) {
  if (points.length < 2) return { line: '', area: '', end: null };
  const first = points[0].t;
  const span = points[points.length - 1].t - first || 1;
  const at = (p) => [((p.t - first) / span) * width, height - (Math.min(p[key], max) / max) * height];
  const line = points.map((p, i) => `${i ? 'L' : 'M'}${at(p).map((v) => v.toFixed(1)).join(' ')}`).join('');
  return { line, area: `${line}L${width} ${height}L0 ${height}Z`, end: at(points[points.length - 1]) };
}

// Fills an <svg> with one or several curves, at the size it has on screen. series: [[key, colour]...]
export function drawCurves(svg, points, series, { axis = false } = {}) {
  const W = Math.max(40, svg.clientWidth);
  const foot = axis ? 26 : 0;
  const H = Math.max(30, svg.clientHeight - foot);
  const top = scale(points.flatMap((p) => series.map(([key]) => p[key])));
  const { burst } = top;
  const max = axis ? rounded(top.max) : top.max;
  svg.setAttribute('viewBox', `0 0 ${W} ${H + foot}`);
  const hours = [];
  if (axis && points.length > 1) {
    const first = points[0].t;
    const span = points[points.length - 1].t - first || 1;
    for (let at = Math.ceil(first / (3 * HOUR)) * 3 * HOUR; at < first + span; at += 3 * HOUR) hours.push([((at - first) / span) * W, clock(at * 1000)]);
  }
  const peak = burst ? points.findIndex((p) => series.some(([key]) => p[key] === burst)) : -1;
  const peakX = peak < 0 ? 0 : ((points[peak].t - points[0].t) / (points[points.length - 1].t - points[0].t || 1)) * W;
  render(svg, html`<defs>${series.map(([key, colour]) => html`<linearGradient id="${svg.id}-${key}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${colour}" stop-opacity=".5"/><stop offset="1" stop-color="${colour}" stop-opacity="0"/></linearGradient>`)}</defs>
    ${axis ? [0, 1, 2, 3].map((i) => html`<line x1="0" x2="${W}" y1="${(i * H) / 4}" y2="${(i * H) / 4}" stroke="#94a3b8" stroke-opacity=".12"/>`) : ''}
    ${hours.filter(([x]) => x > 24 && x < W - 24).map(([x, text]) => html`<text x="${x.toFixed(1)}" y="${H + 20}" text-anchor="middle" font-size="13" fill="#8b98ae">${text}</text>`)}
    ${series.map(([key, colour]) => {
      const c = curve(points, key, max, W, H);
      return c.end ? html`<path d="${c.area}" fill="url(#${svg.id}-${key})"/><path d="${c.line}" fill="none" stroke="${colour}" stroke-width="2.5" stroke-linejoin="round"/>
        <circle class="tv-beat" cx="${c.end[0]}" cy="${c.end[1]}" r="11" fill="${colour}" fill-opacity=".3"/><circle cx="${c.end[0]}" cy="${c.end[1]}" r="5" fill="#fff" stroke="${colour}" stroke-width="2.5"/>` : '';
    })}
    ${axis ? [0, 1, 2, 3].map((i) => html`<text x="4" y="${(i * H) / 4 + 15}" font-size="13" fill="#b6c2d6" stroke="#0b1426" stroke-width="5" stroke-linejoin="round" paint-order="stroke">${bitRate(max * (1 - i / 4))}</text>`) : ''}
    ${burst && axis ? html`<text x="${Math.max(90, Math.min(W - 110, peakX + 8)).toFixed(1)}" y="14" font-size="13" font-weight="700" fill="#fbbf24">${t('tv.peak', { value: bitRate(burst) })}</text>` : ''}`);
}

// Current traffic: received and sent on the access ports.
export function rates(points) {
  const last = points[points.length - 1];
  return last ? html`<span class="tv-rates"><span class="in">↓ <b>${bitRate(last.in)}</b></span><span class="out">↑ <b>${bitRate(last.out)}</b></span></span>` : '';
}

// Words under a figure: « 2 hors ligne », « 1 ignoré », or what to say when everything answers.
export function stateText(group, allOnline) {
  const ignored = ignoredCount(group);
  return group.down.length ? t('tv.offline_count', { count: group.down.length }) : ignored ? t('tv.ignored_count', { count: ignored }) : allOnline;
}

export function offlinePanel(m, help = '') {
  return html`<div class="tv-panel-head"><h2>${t('tv.offline_title')}</h2><span>${help}</span>${m.down.length ? html`<em class="tv-count">${m.down.length}</em>` : ''}</div>
    ${m.down.length ? html`<div class="tv-offline-list">${m.down.map((sw) => html`<a class="tv-down" href="${link(['switch', sw.device_id])}" target="_blank" rel="noopener">
      <span class="tv-down-icon">!</span><div class="tv-down-name"><b>${sw.name}</b><span>${m.siteName(sw)}</span></div>
      <div class="tv-down-time">${since(sw) ? html`<b>${ago(since(sw))}</b><span>${t('tv.since', { time: sinceText(since(sw)) })}</span>` : html`<b>${t('tv.offline_short')}</b>`}</div></a>`)}</div>`
    : html`<div class="tv-all-ok"><span>✓</span>${stateText(m, t('tv.nothing_offline'))}</div>`}`;
}

// Nobody scrolls a wall screen: the lines that do not fit are counted on the last one (« … +12 »).
export function fitLines(box, selector, total = box.querySelectorAll(selector).length) {
  box.querySelectorAll('.tv-more').forEach((e) => e.remove());
  const lines = [...box.querySelectorAll(selector)];
  lines.forEach((e) => { e.hidden = false; });
  const cut = () => box.scrollHeight > box.clientHeight + 1;
  if (!box.clientHeight || lines.length < 2 || !cut()) return;
  const more = document.createElement('div');
  more.className = 'tv-more';
  lines[lines.length - 1].after(more);
  for (let i = lines.length - 1; i > 0 && cut(); i -= 1) {
    lines[i].hidden = true;
    more.textContent = t('tv.more', { count: total - i });
  }
}

export function fitOffline(zone) {
  const list = zone.querySelector('.tv-offline-list');
  if (list) fitLines(list, '.tv-down');
}

const EVENT_LEVEL = { down: 'ko', link_down: 'ko', ap_down: 'ko', back: 'ok', link_back: 'av' };
export const eventLevel = (e) => EVENT_LEVEL[e.kind];
export const eventText = (e) => t(`tv.event.${e.kind}`, { name: e.name, count: e.count || 0 });

export function eventLines(list) {
  return list.length ? html`<ul class="tv-events">${list.map((e) => html`<li class="${eventLevel(e)}"><i></i><time>${clock(e.at * 1000)}</time><span>${eventText(e)}${e.site ? html` <small>${e.site}</small>` : ''}</span></li>`)}</ul>`
    : html`<div class="tv-quiet">${t('tv.no_event')}</div>`;
}
