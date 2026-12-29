// loop-parts.js - drawings of the page « Suivi de la boucle » (3.3): the way from switch to switch, the ring between
// switches, the broadcast since the beginning, the story and the table of the ports.
// micasama - GPL-3.0-or-later

import { html } from '../core/html.js';
import { t, language } from '../core/i18n.js';
import { icon } from '../core/icons.js';
import { number, dateTime } from '../core/format.js';
import { link } from '../core/router.js';
import { chip } from './ui.js';

export const rate = (v) => (v === null || v === undefined ? '—' : number(v, v > 0 && v < 10 ? 1 : 0));
const switchLink = (s) => html`<a href="${link(['switch', s.device_id])}">${s.switch}</a>`;
export const clock = (at, seconds = false) => {
  const old = Date.now() / 1000 - at > 86400;
  return new Intl.DateTimeFormat(language(), { ...(old ? { day: '2-digit', month: '2-digit' } : {}), hour: '2-digit', minute: '2-digit', ...(seconds && !old ? { second: '2-digit' } : {}) }).format(new Date(at * 1000));
};

const cpu = (s) => (s.answers ? (s.cpu_percent === null ? '' : t('loop_page.cpu', { value: Math.round(s.cpu_percent) })) : t('loop_page.silent'));
const wire = (calm) => html`<svg class="loop-wire${calm ? ' calm' : ''}" viewBox="0 0 160 14" preserveAspectRatio="none" aria-hidden="true"><line x1="0" x2="160" y1="7" y2="7"/>${calm ? '' : [30, 80, 130].map((x) => html`<path d="M${x + 5} 0 L${x - 3} 7 L${x + 5} 14"/>`)}</svg>`;

function wireBox(left, right, value, quiet, off, note) {
  return html`<li class="loop-link${quiet ? ' calm' : ''}"><div class="ends"><span title="${left}">${left}</span><span title="${right}">${right}</span></div>${wire(quiet)}
    <b>${off ? t('loop_page.unplugged') : `${rate(value)}/s`}</b><small>${note}</small></li>`;
}

// From the core of the network to the port the storm comes in by, then what is known of what is behind it.
export function wayDrawing(m, port) {
  const { loop } = m;
  const devices = port ? port.devices.map((d) => d.name || d.ip || d.mac) : [];
  const seen = devices.length ? t('loop_page.behind_devices', { names: devices.slice(0, 2).join(', ') + (devices.length > 2 ? `, +${devices.length - 2}` : '') }) : '';
  const behind = loop.desk_switch ? t('loop_page.desk_switch') : loop.connected_to || t('loop_page.unknown_device');
  const boxes = m.switches.map((s, i) => {
    const last = i === m.switches.length - 1;
    const into = m.links[i] && m.links[i].ends[0].port;
    return html`<li class="loop-switch${last && !m.over ? ' hot' : ''}${s.answers ? '' : ' silent'}"><div class="name">${icon(i ? 'switch' : 'server', 18)}${switchLink(s)}</div>
      ${s.location ? html`<small>${s.location}</small>` : ''}
      ${last ? (loop.port_id ? html`<a class="loop-port${m.over ? ' calm' : ''}" href="${link(['switch', loop.device_id], { port: loop.port_id })}">${t(m.portOff ? 'loop_page.port_off' : m.over ? 'loops.port' : 'loop_page.comes_in', { port: loop.port })}</a>`
        : html`<span class="loop-port${m.over ? ' calm' : ''}">${t('home.loops.port_unknown')}</span>`) : html`<div>${chip(m.over ? 'ok' : 'muted', t(m.over ? 'loop_page.quiet' : 'loop_page.receives'))}</div>`}
      <small class="foot">${[m.over && s.answers ? '' : cpu(s), into && !m.over ? t('loop_page.receives_on', { port: into }) : ''].filter(Boolean).join(' · ')}</small></li>`;
  });
  const wires = m.links.map((x) => wireBox(x.ends[0].port || '?', x.ends[1].port || '?', x.rate, m.over, x.ends.some((e) => e.off), t(x.ends.every((e) => e.received !== null) ? 'loop_page.both_ends' : 'loop_page.one_end')));
  return html`<ol class="loop-way${m.switches.length > 3 ? ' long' : ''}">${boxes.map((b, i) => html`${b}${wires[i] || ''}`)}
    ${wireBox(loop.port_id ? loop.port : '?', '', m.received, m.over, m.portOff, '')}
    <li class="loop-switch behind${m.over ? '' : ' hot'}"><div class="name">${icon('refresh', 18)}<span>${behind}</span></div>${loop.description ? html`<small>${loop.description}</small>` : ''}
      <div>${chip(m.over ? 'muted' : 'critical', t(m.over ? 'loop_page.to_check' : loop.port_id ? 'loop_page.cable_behind' : 'loop_page.cable_somewhere'))}</div><small class="foot">${seen}</small></li></ol>
    ${m.spread.length ? html`<div class="loop-spread"><span>${t(m.over ? 'loop_page.spread_over' : 'loop_page.spread')}</span>${m.spread.slice(0, 8).map((s) => html`<a href="${link(['switch', s.device_id])}">${s.switch}${m.over ? '' : html` <b>${rate(s.broadcast_per_second)}</b>/s`}</a>`)}
      ${m.spreadCount > 8 ? html`<span>${t('loop_page.more', { count: m.spreadCount - Math.min(8, m.spread.length) })}</span>` : ''}${m.over ? '' : html`<span>${t('loop_page.not_there')}</span>`}</div>` : ''}`;
}

// ---- ring between switches: boxes on an ellipse, each link between two of them
const BOX = { w: 214, h: 72 };
const cutText = (text, size) => (text.length > size ? `${text.slice(0, size - 1)}…` : text);

function places(count) {
  if (count === 2) return [[150, 200], [810, 200]];
  if (count === 3) return [[195, 90], [765, 90], [480, 330]];
  return Array.from({ length: count }, (_, i) => {
    const angle = (2 * Math.PI * i) / count - Math.PI * (count === 4 ? 0.75 : 0.5);
    return [580 + 440 * Math.cos(angle), 270 + 205 * Math.sin(angle)];
  });
}

// Where the line from a to b leaves the box of a.
function edge([ax, ay], [bx, by]) {
  const [dx, dy] = [bx - ax, by - ay];
  const k = Math.min(BOX.w / 2 / Math.max(1e-6, Math.abs(dx)), BOX.h / 2 / Math.max(1e-6, Math.abs(dy)));
  return [ax + dx * k, ay + dy * k];
}

export function ringDrawing(m) {
  const at = places(m.switches.length);
  const n = m.switches.length;
  const [cx, cy] = n > 3 ? [580, 270] : [480, 215];   // middle of the drawing
  const lines = m.links.map((x, i) => {
    let a = edge(at[i], at[(i + 1) % n]);
    let b = edge(at[(i + 1) % n], at[i]);
    if (n === 2) {   // two cables between the same switches: one above, one below
      const y = i ? 226 : 174;
      [a, b] = i ? [[a[0], y], [b[0], y]].map(([px, py]) => [960 - px, py]) : [[a[0], y], [b[0], y]];
      if (i) a[0] = 810 - BOX.w / 2;
      if (i) b[0] = 150 + BOX.w / 2;
    }
    const [mx, my] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const angle = (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI;
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const flat = Math.abs(b[1] - a[1]) < 30;
    // beside the line, on the side away from the middle of the drawing
    const out = flat ? [0, my > cy - 15 ? 21 : 25] : [mx > cx ? 26 : -26, 0];
    const anchor = flat ? 'middle' : mx > cx ? 'start' : 'end';
    const near = (p, q) => {
      const k = Math.min(0.3, 30 / length);
      return flat ? [p[0] + Math.sign(q[0] - p[0]) * 8, p[1] + (my > cy - 15 ? 20 : -9)] : [p[0] + (q[0] - p[0]) * k + (mx > cx ? 12 : -12), p[1] + (q[1] - p[1]) * k + (n > 3 && my < cy ? -5 : 5)];
    };
    const label = (end, p, q) => {
      const [x0, y0] = near(p, q);
      return html`<text x="${x0}" y="${y0}" text-anchor="${flat ? (q[0] > p[0] ? 'start' : 'end') : anchor}">${cutText(end.port || '?', 14)}</text>`;
    };
    const value = x.ends.some((e) => e.off) ? t('loop_page.unplugged') : `${rate(x.rate)}/s`;
    return html`<g class="ring-link${x.cut ? ' cut' : ''}${m.over ? ' calm' : ''}"><line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}"/>
      ${m.over ? '' : html`<path transform="translate(${mx} ${my}) rotate(${angle})" d="M8 -10l20 10-20 10zM-8 -10l-20 10 20 10z"/>`}
      ${label(x.ends[0], a, b)}${label(x.ends[1], b, a)}
      <text class="value" x="${mx + out[0]}" y="${my + out[1] + (flat ? 0 : 4)}" text-anchor="${anchor}">${x.cut && !m.over ? `${t('loop_page.cut_first')} · ${value}` : value}</text></g>`;
  });
  const boxes = m.switches.map((s, i) => html`<a href="${link(['switch', s.device_id])}"><title>${s.switch}</title><g class="ring-switch${s.answers ? '' : ' silent'}"><rect x="${at[i][0] - BOX.w / 2}" y="${at[i][1] - BOX.h / 2}" width="${BOX.w}" height="${BOX.h}" rx="14"/>
    <text class="name" x="${at[i][0]}" y="${at[i][1] - 3}" text-anchor="middle">${cutText(s.switch, 21)}</text><text class="sub" x="${at[i][0]}" y="${at[i][1] + 19}" text-anchor="middle">${cpu(s)}</text></g></a>`);
  return html`<svg class="loop-ring" viewBox="${n > 3 ? '0 20 1160 500' : n === 2 ? '0 140 960 120' : '0 40 960 340'}" role="img" aria-label="${t('loop_page.ring_way')}">${lines}${boxes}</svg>`;
}

// ---- broadcast since the beginning
const C = { w: 760, h: 250, left: 62, right: 14, top: 14, bottom: 26 };
const STEPS = [15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 10800, 21600, 43200, 86400];

function niceTop(value) {
  const unit = 10 ** Math.floor(Math.log10(Math.max(1, value)));
  return unit * [1, 2, 2.5, 5, 10].find((k) => k * unit >= value);
}

export function scale(series, threshold) {
  const points = series.flatMap((s) => s.points);
  const t0 = Math.min(...points.map((p) => p.t));
  const t1 = Math.max(...points.map((p) => p.t), t0 + 60);
  const top = niceTop(Math.max(threshold, ...points.map((p) => p.value)));
  return { t0, t1, top, x: (at) => C.left + ((at - t0) / (t1 - t0)) * (C.w - C.left - C.right), y: (v) => C.h - C.bottom - (v / top) * (C.h - C.top - C.bottom) };
}

export function stormChart(m, threshold) {
  if (!m.series.length) return html`<p class="note">${t('loop_page.no_reading')}</p>`;
  const { t0, t1, top, x, y } = scale(m.series, threshold);
  const step = STEPS.find((s) => (t1 - t0) / s <= 6) || 172800;
  const offset = new Date(t0 * 1000).getTimezoneOffset() * 60;
  const ticks = [];
  for (let at = Math.ceil((t0 - offset) / step) * step + offset; at <= t1; at += step) ticks.push(at);
  const label = (at) => clock(at, step < 60);
  const named = ticks.filter((at, i) => !i || label(at) !== label(ticks[i - 1]));   // the days before today are written without seconds
  const edge = label(t1).length > 8 ? 38 : 24;
  const path = (s) => (s.points.length === 1 ? html`<circle class="${s.main ? 'main' : 'other'}" cx="${x(s.points[0].t)}" cy="${y(s.points[0].value)}" r="4"/>`
    : html`<polyline class="${s.main ? 'main' : 'other'}" points="${s.points.map((p) => `${x(p.t).toFixed(1)},${y(p.value).toFixed(1)}`).join(' ')}"/>`);
  const main = m.series.filter((s) => s.main);
  const others = m.series.filter((s) => !s.main);
  return html`<div class="loop-chart"><svg viewBox="0 0 ${C.w} ${C.h}" role="img" aria-label="${t('loop_page.chart')}">
    ${[0, 0.25, 0.5, 0.75, 1].map((k) => html`<line class="grid" x1="${C.left}" x2="${C.w - C.right}" y1="${y(top * k)}" y2="${y(top * k)}"/><text x="${C.left - 8}" y="${y(top * k) + 4}" text-anchor="end">${number(top * k)}</text>`)}
    ${named.map((at) => html`<text x="${Math.min(C.w - edge, x(at))}" y="${C.h - 7}" text-anchor="middle">${label(at)}</text>`)}
    <line class="limit" x1="${C.left}" x2="${C.w - C.right}" y1="${y(threshold)}" y2="${y(threshold)}"/>
    ${others.map(path)}${main.map(path)}<line class="cursor" y1="${C.top}" y2="${C.h - C.bottom}" x1="-9" x2="-9"/></svg><div class="loop-tip" hidden></div></div>
    <ul class="loop-legend">${main.map((s) => html`<li><i class="main"></i>${m.ring ? t('loop_page.legend_cut', { link: s.name }) : t('loop_page.legend_port', { port: s.name })}</li>`)}
      ${others.length ? html`<li><i class="other"></i>${t(m.ring ? 'loop_page.legend_ring' : 'loop_page.legend_links', { count: others.length })}</li>` : ''}<li><i class="limit"></i>${t('loop_page.legend_limit', { rate: number(threshold) })}</li></ul>`;
}

// Value of each line at the moment under the pointer.
export function chartPointer(root, current, renderInto) {
  root.addEventListener('pointermove', (event) => {
    const box = event.target.closest('.loop-chart');
    root.querySelectorAll('.loop-tip').forEach((tip) => { tip.hidden = !box; });
    const { m, threshold } = current();
    if (!box || !m || !m.series.length) return;
    const svg = box.querySelector('svg');
    const frame = svg.getBoundingClientRect();
    const s = scale(m.series, threshold);
    const at = s.t0 + ((((event.clientX - frame.left) / frame.width) * C.w - C.left) / (C.w - C.left - C.right)) * (s.t1 - s.t0);
    const nearest = (points) => points.reduce((a, b) => (Math.abs(b.t - at) < Math.abs(a.t - at) ? b : a));
    const moment = nearest(m.series.flatMap((line) => line.points)).t;
    const cursor = svg.querySelector('.cursor');
    cursor.setAttribute('x1', s.x(moment));
    cursor.setAttribute('x2', s.x(moment));
    const tip = box.querySelector('.loop-tip');
    const rows = m.series.map((line) => ({ line, p: line.points.find((p) => p.t === moment) })).filter(({ p }) => p);
    renderInto(tip, html`<b>${clock(moment, true)}</b>${rows.slice(0, 8).map(({ line, p }) => html`<div><i class="${line.main ? 'main' : 'other'}"></i>${line.name}<span>${rate(p.value)}/s</span></div>`)}`);
    const left = (s.x(moment) / C.w) * frame.width;
    tip.style.left = `${left > frame.width / 2 ? left - tip.offsetWidth - 12 : left + 12}px`;
  });
  root.addEventListener('pointerleave', () => root.querySelectorAll('.loop-tip').forEach((tip) => { tip.hidden = true; }));
}

// ---- the story
const LEVEL = { started: 'red', again: 'red', silent: 'red', stranger: 'red', switch_down: 'red', calm: 'green', ended: 'green', answers: 'green', switch_up: 'green' };
const KINDS = ['started', 'reached', 'cpu', 'topology', 'stranger', 'ended', 'port_up', 'port_down', 'switch_up', 'switch_down', 'silent', 'answers', 'calm', 'again'];

export function storyList(events) {
  const known = events.filter((e) => KINDS.includes(e.kind));
  if (!known.length) return html`<p class="note">${t('loop_page.no_event')}</p>`;
  return html`<ol class="loop-story">${known.slice(0, 40).map((e) => html`<li><time title="${dateTime(e.at)}">${clock(e.at, e.exact)}</time><i class="${LEVEL[e.kind] || 'orange'}"></i>
    <span>${t(`loop_page.event.${e.kind}${['started', 'calm', 'again', 'ended'].includes(e.kind) && !e.port ? '_switch' : ''}`, { switch: e.switch, port: e.port, name: e.name, count: e.value || 0, value: rate(e.value) })}</span></li>`)}</ol>`;
}

// ---- port by port
export function portTable(m) {
  const { loop } = m;
  const rows = [];
  if (loop.port_id && !m.ring) rows.push({ device: loop.device_id, name: loop.switch, port: loop.port, id: loop.port_id, to: loop.connected_to, received: m.received, sent: m.sent, usual: loop.usual_broadcast_per_second, off: m.portOff, role: 'source' });
  [...m.links].reverse().forEach((x) => x.ends.forEach((e, i) => {
    const other = x.ends[1 - i];
    const name = (d) => m.switches.find((s) => s.device_id === d)?.switch || '';
    rows.push({ device: e.device_id, name: name(e.device_id), port: e.port || '?', id: e.port_id, to: name(other.device_id), received: e.received, sent: e.sent, usual: e.usual_per_second, off: e.off, role: x.cut ? 'cut' : m.ring ? 'ring' : 'link' });
  }));
  const role = (r) => (r.off ? chip('ok', t('loop_page.role.off')) : m.over ? chip('ok', t('loop_page.quiet')) : chip(r.role === 'source' || r.role === 'cut' ? 'critical' : 'muted', t(`loop_page.role.${r.role}`)));
  return html`<div class="detail-scroll"><table class="loop-ports"><thead><tr><th>${t('loop_page.col.port')}</th><th class="num">${t('loop_page.col.received')}</th><th class="num">${t('loop_page.col.sent')}</th><th class="num">${t('loop_page.col.usual')}</th><th>${t('loop_page.col.role')}</th></tr></thead>
    <tbody>${rows.map((r) => html`<tr class="${r.role === 'source' && !m.over ? 'hot' : ''}"><td><a href="${link(['switch', r.device], r.id ? { port: r.id } : {})}"><b>${r.name}</b> · ${r.port}</a>${r.to ? html`<small>→ ${r.to}</small>` : ''}</td>
      <td class="num">${rate(r.received)}</td><td class="num">${rate(r.sent)}</td><td class="num">${rate(r.usual)}</td><td>${role(r)}</td></tr>`)}</tbody></table></div>`;
}

// ---- « C'est quoi, une boucle ? »: for a reader who is not a network specialist. The messages go round and round between
// two switches joined by one cable too many; nothing moves when the system asks for less movement.
const WORDS = ['switch', 'port', 'broadcast', 'storm', 'spanning_tree'];

export function learn(open) {
  const box = (x) => html`<rect class="box" x="${x}" y="44" width="70" height="42" rx="9"/>${[0, 1, 2, 3].map((i) => html`<rect class="socket" x="${x + 11 + i * 13}" y="60" width="9" height="9" rx="2"/>`)}`;
  return html`<details class="card loop-learn"${open ? html` open` : ''}><summary>${icon('book', 18)} <b>${t('loop_page.learn.title')}</b><small>${t('loop_page.learn.hint')}</small></summary>
    <div class="learn-body"><svg viewBox="0 0 300 134" role="img" aria-label="${t('loop_page.learn.picture')}"><path class="cable" d="M85 44C105 8 195 8 215 44"/><path class="cable extra" d="M215 86C195 124 105 124 85 86"/>
      ${box(50)}${box(180)}<g class="packets">${[0, 1, 2, 3, 4, 5].map((i) => html`<circle class="packet p${i}" r="5"/>`)}</g><text class="extra-text" x="150" y="128" text-anchor="middle">${t('loop_page.learn.extra')}</text></svg>
      <ol>${['cable', 'turn', 'choke'].map((k) => html`<li><b>${t(`loop_page.learn.${k}`)}</b> ${t(`loop_page.learn.${k}_text`)}</li>`)}</ol>
      <p class="good">${icon('check', 16)}<span>${t('loop_page.learn.good')}</span></p></div>
    <dl class="learn-words">${WORDS.map((w) => html`<div><dt>${t(`loop_page.word.${w}`)}</dt><dd>${t(`loop_page.word.${w}_text`)}</dd></div>`)}</dl></details>`;
}
