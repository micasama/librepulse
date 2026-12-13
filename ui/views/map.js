// map.js - map of the links between network devices (LLDP/CDP, links.json): layered from the most connected device,
// colour by speed, dashed when down, red when loaded or in error. Wheel: zoom; drag the background: move.
// micasama - GPL-3.0-or-later

import { html, render } from '../core/html.js';
import { t } from '../core/i18n.js';
import { load } from '../core/data.js';
import { speed, percent } from '../core/format.js';
import { link } from '../core/router.js';
import { pref, setPref } from '../core/prefs.js';
import { pageHeader, empty } from '../components/ui.js';

const NODE_W = 132;
const NODE_H = 40;
const LAYER_GAP = 130;
const NODE_GAP = 26;

export function layout(nodes, links) {
  const neighbours = new Map(nodes.map((n) => [n.id, new Set()]));
  links.forEach((l) => {
    if (neighbours.has(l.a.node) && neighbours.has(l.b.node)) {
      neighbours.get(l.a.node).add(l.b.node);
      neighbours.get(l.b.node).add(l.a.node);
    }
  });
  const layer = new Map();
  const byDegree = [...nodes].sort((x, y) => neighbours.get(y.id).size - neighbours.get(x.id).size || x.name.localeCompare(y.name));
  let base = 0;
  for (const start of byDegree) {           // one BFS per connected group, groups one under the other
    if (layer.has(start.id)) continue;
    const queue = [start.id];
    layer.set(start.id, base);
    let deepest = base;
    while (queue.length) {
      const id = queue.shift();
      for (const next of neighbours.get(id)) {
        if (!layer.has(next)) {
          layer.set(next, layer.get(id) + 1);
          deepest = Math.max(deepest, layer.get(next));
          queue.push(next);
        }
      }
    }
    base = deepest + 1;
  }
  const rows = [];
  nodes.forEach((n) => { (rows[layer.get(n.id)] ||= []).push(n); });
  const order = new Map();
  rows.forEach((row) => row.sort((x, y) => x.name.localeCompare(y.name)).forEach((n, i) => order.set(n.id, i)));
  for (let pass = 0; pass < 4; pass += 1) {   // barycentre ordering: fewer crossings
    rows.forEach((row, depth) => {
      if (!depth) return;
      const weight = (n) => {
        const up = [...neighbours.get(n.id)].filter((m) => layer.get(m) === depth - 1).map((m) => order.get(m));
        return up.length ? up.reduce((a, b) => a + b, 0) / up.length : order.get(n.id);
      };
      row.sort((x, y) => weight(x) - weight(y)).forEach((n, i) => order.set(n.id, i));
    });
  }
  const widest = Math.max(1, ...rows.map((r) => (r ? r.length : 0)));
  const width = widest * (NODE_W + NODE_GAP);
  const position = new Map();
  rows.forEach((row, depth) => {
    if (!row) return;
    const offset = (width - row.length * (NODE_W + NODE_GAP)) / 2;
    row.forEach((n, i) => position.set(n.id, { x: offset + i * (NODE_W + NODE_GAP) + NODE_GAP / 2, y: 30 + depth * LAYER_GAP }));
  });
  return { position, width, height: rows.length * LAYER_GAP + 40 };
}

function linkClass(l) {
  const s = l.speed_bps || 0;
  const tier = s >= 25e9 ? 's25' : s >= 10e9 ? 's10' : s >= 1e9 ? 's1' : 'slow';
  const alarm = l.has_errors || (l.utilisation_percent || 0) >= 70 ? ' alarm' : '';
  return `link ${tier}${l.oper_status === 'up' ? '' : ' down'}${alarm}`;
}

function drawing(doc, showExternal, onlyDown) {
  const nodes = doc.nodes.filter((n) => showExternal || !n.external);
  const ids = new Set(nodes.map((n) => n.id));
  const links = doc.links.filter((l) => ids.has(l.a.node) && ids.has(l.b.node) && (!onlyDown || l.oper_status !== 'up'));
  const { position, width, height } = layout(nodes, doc.links.filter((l) => ids.has(l.a.node) && ids.has(l.b.node)));
  const centre = (id) => {
    const p = position.get(id);
    return { x: p.x + NODE_W / 2, y: p.y + NODE_H / 2 };
  };
  const lines = links.map((l) => {
    const a = centre(l.a.node);
    const b = centre(l.b.node);
    return html`<line class="${linkClass(l)}" x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}"><title>${l.a.port} ↔ ${l.b.port} · ${speed(l.speed_bps)} · ${percent(l.utilisation_percent)}${l.outages_24h ? ` · ${t('map.outages', { count: l.outages_24h })}` : ''}</title></line>`;
  });
  const boxes = nodes.map((n) => {
    const p = position.get(n.id);
    const state = !n.reachable ? 'down' : n.health_critical || n.lost_neighbours ? 'warning' : 'ok';
    const box = html`<g class="node node-${state}${n.external ? ' external' : ''}" data-node="${n.id}">
      <title>${n.name} · ${n.model}${n.entity ? ` · ${n.entity}` : ''}</title>
      <rect x="${p.x}" y="${p.y}" width="${NODE_W}" height="${NODE_H}" rx="8"/>
      <text class="node-name" x="${p.x + NODE_W / 2}" y="${p.y + 17}">${n.name.length > 18 ? `${n.name.slice(0, 17)}…` : n.name}</text>
      <text class="node-sub" x="${p.x + NODE_W / 2}" y="${p.y + 31}">${n.entity || String(n.model || "").slice(0, 20)}${n.access_points ? ` · ${n.access_points.total - n.access_points.offline}/${n.access_points.total} AP` : ''}</text></g>`;
    return n.external ? box : html`<a href="${link(['switch', n.device_id])}">${box}</a>`;
  });
  return { markup: html`<svg class="map" id="map-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="${t('map.title')}"><g>${lines}${boxes}</g></svg>`, width, height, count: links.length };
}

export async function show(main, route) {
  const doc = await load('links');
  const onlyDown = route.query.get('down') === '1';
  const showExternal = Boolean(pref('map_external'));
  const down = doc.links.filter((l) => l.oper_status !== 'up').length;
  const { markup, width, height } = drawing(doc, showExternal, onlyDown);
  render(main, html`${pageHeader(t('map.title'), t('map.subtitle', { nodes: doc.nodes.length, links: doc.links.length, down }))}
    <div class="filters">
      <label class="check"><input type="checkbox" id="map-external"${showExternal ? ' checked' : ''}> ${t('map.external')}</label>
      <a class="filter${onlyDown ? ' on' : ''}" href="${link(['map'], onlyDown ? {} : { down: 1 })}">${t('map.only_down')}</a>
      <button type="button" class="button ghost" data-action="fit">${t('map.fit')}</button></div>
    ${doc.nodes.length ? html`<div class="card map-frame">${markup}</div>` : empty(t('map.empty'))}
    <ul class="map-legend"><li><i class="s1"></i>1 Gb/s</li><li><i class="s10"></i>10 Gb/s</li><li><i class="s25"></i>≥ 25 Gb/s</li>
      <li><i class="slow"></i>≤ 100 Mb/s</li><li><i class="down"></i>${t('map.down')}</li><li><i class="alarm"></i>${t('map.alarm')}</li></ul>
    <p class="help">${t('map.help')}</p>`);

  main.querySelector('#map-external').addEventListener('change', (event) => {
    setPref('map_external', event.target.checked);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
  const svg = main.querySelector('#map-svg');
  if (!svg) return;
  let box = { x: 0, y: 0, w: width, h: height };
  const apply = () => svg.setAttribute('viewBox', `${box.x} ${box.y} ${box.w} ${box.h}`);
  svg.addEventListener('wheel', (event) => {
    event.preventDefault();
    const k = event.deltaY > 0 ? 1.15 : 1 / 1.15;
    const r = svg.getBoundingClientRect();
    const fx = (event.clientX - r.left) / r.width;
    const fy = (event.clientY - r.top) / r.height;
    const w = box.w * k;
    const h = box.h * k;
    box = { x: box.x + (box.w - w) * fx, y: box.y + (box.h - h) * fy, w, h };
    apply();
  }, { passive: false });
  let drag = null;
  svg.addEventListener('pointerdown', (event) => {
    if (event.target.closest('a')) return;
    drag = { x: event.clientX, y: event.clientY, box };
    svg.setPointerCapture(event.pointerId);
  });
  svg.addEventListener('pointermove', (event) => {
    if (!drag) return;
    const r = svg.getBoundingClientRect();
    box = { ...drag.box, x: drag.box.x - ((event.clientX - drag.x) * drag.box.w) / r.width, y: drag.box.y - ((event.clientY - drag.y) * drag.box.h) / r.height };
    apply();
  });
  svg.addEventListener('pointerup', () => { drag = null; });
  main.querySelector('[data-action="fit"]').addEventListener('click', () => {
    box = { x: 0, y: 0, w: width, h: height };
    apply();
  });
}
