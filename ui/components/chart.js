// chart.js - line chart in SVG (no library): series of {t, value} points, time on the x axis.
// micasama - GPL-3.0-or-later

import { html } from '../core/html.js';
import { bitRate, dateTime } from '../core/format.js';
import { language } from '../core/i18n.js';

const W = 900;
const H = 260;
const PAD = { left: 70, right: 12, top: 12, bottom: 28 };

export function lineChart(series, { label = '' } = {}) {
  const points = series.flatMap((s) => s.points);
  if (!points.length) return '';
  const t0 = Math.min(...points.map((p) => p.t));
  const t1 = Math.max(...points.map((p) => p.t));
  const top = Math.max(1, ...points.map((p) => p.value || 0)) * 1.1;
  const x = (tt) => PAD.left + ((tt - t0) / Math.max(1, t1 - t0)) * (W - PAD.left - PAD.right);
  const y = (v) => H - PAD.bottom - ((v || 0) / top) * (H - PAD.top - PAD.bottom);
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((k) => top * k);
  const days = [];
  const day = new Date(t0 * 1000);
  day.setHours(0, 0, 0, 0);
  for (let d = day.getTime() / 1000 + 86400; d < t1; d += 86400) days.push(d);
  const END_LABEL = 150;   // room of the date and time of the last point, at the end of the axis
  const dayLabel = (d) => new Intl.DateTimeFormat(language(), { weekday: 'short', day: 'numeric' }).format(new Date(d * 1000));
  return html`<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${label}">
    ${ticks.map((v) => html`<line class="grid" x1="${PAD.left}" x2="${W - PAD.right}" y1="${y(v)}" y2="${y(v)}"/><text class="axis" x="${PAD.left - 6}" y="${y(v) + 4}">${bitRate(v)}</text>`)}
    ${days.map((d) => html`<line class="grid" x1="${x(d)}" x2="${x(d)}" y1="${PAD.top}" y2="${H - PAD.bottom}"/>${x(d) < W - PAD.right - END_LABEL ? html`<text class="axis day" x="${x(d) + 4}" y="${H - 8}">${dayLabel(d)}</text>` : ''}`)}
    ${series.map((s, i) => html`<polyline class="series series-${i}" points="${s.points.map((p) => `${x(p.t).toFixed(1)},${y(p.value).toFixed(1)}`).join(' ')}"><title>${s.name}</title></polyline>`)}
    <text class="axis" x="${W - PAD.right}" y="${H - 8}" text-anchor="end">${dateTime(t1)}</text></svg>
    <ul class="chart-legend">${series.map((s, i) => html`<li><i class="series-${i}"></i>${s.name}</li>`)}</ul>`;
}
