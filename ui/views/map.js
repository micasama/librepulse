// map.js - map of the links between switches (LLDP/CDP, links.json), as in 2.10.1: laid out by forces (links are
// springs, switches push each other, each entity pulls its switches to its own centre), positions moved by hand kept
// in this browser, colour by speed, dashed when down, pink when loaded or in error, Wi-Fi access points as a badge.
// Wheel: zoom; drag the background: move; drag a switch: place it; click: open it.
// micasama - GPL-3.0-or-later

import { html, render } from '../core/html.js';
import { t } from '../core/i18n.js';
import { load, loadOptional } from '../core/data.js';
import { dateTime } from '../core/format.js';
import { link } from '../core/router.js';
import { pref, setPref } from '../core/prefs.js';
import { isIgnored } from '../core/choices.js';
import { icon } from '../core/icons.js';
import { chip, empty } from '../components/ui.js';
import { setHeader } from '../components/header.js';

const PALETTE_SIZE = 10;   // entity colours: classes pal-0 ... pal-9 of map.css

const linkColour = (l) => (l.oper_status !== 'up' ? '#94A3B8' : (l.utilisation_percent || 0) >= 70 || l.has_errors ? '#FB7185'
  : l.speed_bps >= 25e9 ? '#C084FC' : l.speed_bps >= 1e10 ? '#60A5FA' : l.speed_bps >= 1e9 ? '#4ADE80' : '#FB923C');
const linkWidth = (l) => (l.speed_bps >= 25e9 ? 4.2 : l.speed_bps >= 1e10 ? 3.2 : l.speed_bps >= 1e9 ? 2 : 1.4);
const speedText = (v) => (!v ? '?' : v >= 1e9 ? `${v / 1e9} Gb/s` : `${v / 1e6} Mb/s`);

// Same layout every time (seeded), then the positions placed by hand.
export function layout(nodes, links, entities, saved = {}) {
  const R = 420;
  const centre = (entity) => {
    const i = Math.max(0, entities.indexOf(entity));
    const angle = (i / Math.max(1, entities.length)) * 2 * Math.PI;
    return [Math.cos(angle) * R, Math.sin(angle) * R];
  };
  let seed = 7;
  const random = () => {
    seed = (seed * 9301 + 49297) % 233280;
    return seed / 233280;
  };
  const P = {};
  nodes.forEach((n) => {
    const kept = saved[n.id];
    if (Array.isArray(kept) && kept.length === 2) P[n.id] = { x: Number(kept[0]), y: Number(kept[1]), fixed: true };
    else {
      const [cx, cy] = centre(n.entity);
      P[n.id] = { x: cx + (random() - 0.5) * 200, y: cy + (random() - 0.5) * 200, fixed: false };
    }
  });
  const ids = Object.keys(P);
  const L = links.filter((l) => P[l.a.node] && P[l.b.node]);
  if (ids.some((i) => !P[i].fixed)) {
    for (let it = 0; it < 420; it += 1) {
      const f = Object.fromEntries(ids.map((i) => [i, [0, 0]]));
      for (let i = 0; i < ids.length; i += 1) {
        for (let j = i + 1; j < ids.length; j += 1) {
          const A = P[ids[i]];
          const B = P[ids[j]];
          const dx = A.x - B.x;
          const dy = A.y - B.y;
          const d2 = dx * dx + dy * dy || 0.01;
          if (d2 > 250000) continue;
          const k = 9000 / d2;
          const d = Math.sqrt(d2);
          f[ids[i]][0] += (dx / d) * k; f[ids[i]][1] += (dy / d) * k;
          f[ids[j]][0] -= (dx / d) * k; f[ids[j]][1] -= (dy / d) * k;
        }
      }
      L.forEach((l) => {
        const A = P[l.a.node];
        const B = P[l.b.node];
        const dx = B.x - A.x;
        const dy = B.y - A.y;
        const d = Math.sqrt(dx * dx + dy * dy) || 0.01;
        const k = (d - 130) * 0.02;
        f[l.a.node][0] += (dx / d) * k; f[l.a.node][1] += (dy / d) * k;
        f[l.b.node][0] -= (dx / d) * k; f[l.b.node][1] -= (dy / d) * k;
      });
      nodes.forEach((n) => {
        const [cx, cy] = centre(n.entity);
        f[n.id][0] += (cx - P[n.id].x) * 0.012;
        f[n.id][1] += (cy - P[n.id].y) * 0.012;
      });
      const step = 1 - it / 460;
      ids.forEach((i) => {
        if (P[i].fixed) return;
        P[i].x += Math.max(-30, Math.min(30, f[i][0])) * step;
        P[i].y += Math.max(-30, Math.min(30, f[i][1])) * step;
      });
    }
  }
  return P;
}

export async function show(main) {
  const doc = await load('links');
  const switches = await loadOptional('switches');
  const entities = switches ? switches.entities.map((e) => e.id) : [...new Set(doc.nodes.map((n) => n.entity).filter(Boolean))];
  const state = { external: false, onlyDown: false, filters: new Set(), view: { x: 0, y: 0, k: 1 } };
  let positions = layout(doc.nodes, doc.links, entities, pref('map_positions') || {});
  const palette = (entity) => `pal-${Math.max(0, entities.indexOf(entity)) % PALETTE_SIZE}`;
  const nodeOf = (id) => doc.nodes.find((n) => n.id === id) || {};
  // a faceplate opens only for a followed switch (links.json and switches.json may be from two different runs)
  const followed = (deviceId) => Boolean(deviceId) && (!switches || switches.switches.some((s) => s.device_id === deviceId));

  setHeader({ title: t('map.title'), subtitle: t('map.subtitle', { switches: doc.nodes.filter((n) => !n.external).length, links: doc.links.length, date: dateTime(doc.generated_at) }), status: '', back: true });
  if (!doc.nodes.length) {
    render(main, empty(t('map.empty')));
    return undefined;
  }
  render(main, html`<div class="map-bar">
      <div class="field">${icon('search', 14)}<input id="map-search" type="search" autocomplete="off" placeholder="${t('map.search')}" aria-label="${t('map.search')}"></div>
      <div class="map-entities" id="map-entities"></div>
      <label class="ex-check"><input type="checkbox" id="map-external"> ${t('map.external')}</label>
      <label class="ex-check"><input type="checkbox" id="map-down"> ${t('map.only_down')}</label>
      <button type="button" class="ex-button secondary" data-action="fit" title="${t('map.fit')}">${t('map.fit')}</button>
      <button type="button" class="ex-button secondary" data-action="reset" title="${t('map.reset_help')}">${t('map.reset')}</button></div>
    <div class="map-stats" id="map-stats"></div>
    <div class="map-frame" id="map-frame"><svg class="map" id="map-svg" width="100%" height="100%" role="img" aria-label="${t('map.title')}"><g id="map-view"></g></svg>
      <div class="map-bubble" id="map-bubble" hidden></div></div>
    <div class="map-legend"><span><i class="l-1g"></i>1 Gb/s</span><span><i class="l-10g"></i>10 Gb/s</span><span><i class="l-25g"></i>${t('map.legend_25g')}</span>
      <span><i class="l-slow"></i>${t('map.legend_slow')}</span><span><i class="l-down"></i>${t('map.down')}</span><span><i class="l-alarm"></i>${t('map.alarm')}</span>
      <span><i class="l-ap"></i>${t('map.legend_ap')}</span><span>${t('map.help')}</span></div>`);

  const svg = main.querySelector('#map-svg');
  const view = main.querySelector('#map-view');
  const bubble = main.querySelector('#map-bubble');

  const visible = () => {
    const N = doc.nodes.filter((n) => (state.external || !n.external) && (!state.filters.size || state.filters.has(n.entity) || n.external));
    const ids = new Set(N.map((n) => n.id));
    const L = doc.links.filter((l) => ids.has(l.a.node) && ids.has(l.b.node) && (!state.onlyDown || l.oper_status !== 'up'));
    const linked = new Set(L.flatMap((l) => [l.a.node, l.b.node]));
    return { N: N.filter((n) => !n.external || linked.has(n.id)), L };
  };
  const applyView = () => view.setAttribute('transform', `translate(${state.view.x},${state.view.y}) scale(${state.view.k})`);
  const draw = () => {
    const { N, L } = visible();
    const pairs = {};
    const lines = L.map((l) => {
      const key = [l.a.node, l.b.node].sort().join('§');
      pairs[key] = (pairs[key] || 0) + 1;
      return { l, rank: pairs[key] - 1, key };
    }).map(({ l, rank, key }) => {
      const A = positions[l.a.node];
      const B = positions[l.b.node];
      const shift = (rank - (pairs[key] - 1) / 2) * 14;   // parallel links (aggregates) side by side
      const mx = (A.x + B.x) / 2;
      const my = (A.y + B.y) / 2;
      const dx = B.x - A.x;
      const dy = B.y - A.y;
      const d = Math.sqrt(dx * dx + dy * dy) || 1;
      const cx = mx - (dy / d) * shift * 2;
      const cy = my + (dx / d) * shift * 2;
      return html`<path class="map-link${l.oper_status !== 'up' ? ' down' : ''}" data-link="${doc.links.indexOf(l)}"
        d="M${A.x.toFixed(1)},${A.y.toFixed(1)} Q${cx.toFixed(1)},${cy.toFixed(1)} ${B.x.toFixed(1)},${B.y.toFixed(1)}" stroke="${linkColour(l)}" stroke-width="${linkWidth(l)}" fill="none"/>`;
    });
    const boxes = N.map((n) => {
      const p = positions[n.id];
      const w = Math.max(60, n.name.length * 7.2 + 26);
      const alert = (!n.reachable && !isIgnored(n)) || n.health_critical;   // an ignored test switch raises no alert (2.10.1)
      const ap = n.access_points;
      return html`<g class="map-node ${n.external ? 'other' : palette(n.entity)}${alert ? ' alert' : ''}" data-node="${n.id}" transform="translate(${p.x.toFixed(1)},${p.y.toFixed(1)})">
        <rect x="${-w / 2}" y="-14" width="${w}" height="28" rx="9"/><circle cx="${-w / 2 + 11}" cy="0" r="4" class="${n.reachable ? 'ok' : 'down'}"/>
        <text x="${-w / 2 + 21}" y="4">${n.name}</text>
        ${ap && ap.total ? html`<g class="map-ap${ap.offline ? ' down' : ''}" transform="translate(${w / 2 - 6},-14)"><rect x="-4" y="-9" width="${ap.offline ? 44 : 30}" height="16" rx="8"/>
          <text x="${ap.offline ? 18 : 11}" y="3">${ap.total}${ap.offline ? ` · ${ap.offline}✕` : ''}</text></g>` : ''}</g>`;
    });
    render(view, html`<g>${lines}</g><g>${boxes}</g>`);
    const cut = L.filter((l) => l.oper_status !== 'up').length;
    const loaded = L.filter((l) => l.oper_status === 'up' && ((l.utilisation_percent || 0) >= 70 || l.has_errors)).length;
    const lost = N.filter((n) => n.lost_neighbours);
    render(main.querySelector('#map-stats'), html`${chip('muted', t('map.stat_switches', { count: N.filter((n) => !n.external).length }))}
      ${chip('muted', t('map.stat_links', { count: L.length }))}
      ${cut ? chip('critical', t('map.stat_cut', { count: cut })) : chip('ok', t('map.stat_none_cut'))}
      ${loaded ? chip('warning', t('map.stat_loaded', { count: loaded })) : ''}
      ${lost.length ? chip('warning', t('map.stat_lost', { count: lost.length, names: lost.map((n) => n.name).slice(0, 3).join(', ') }), t('map.stat_lost_help')) : ''}`);
    render(main.querySelector('#map-entities'), html`${entities.map((e) => html`<button type="button" class="map-entity ${palette(e)}${state.filters.has(e) ? ' on' : ''}" data-entity="${e}"><i></i>${e}</button>`)}`);
    applyView();
  };
  const fit = () => {
    const { N } = visible();
    if (!N.length) return;
    const xs = N.map((n) => positions[n.id].x);
    const ys = N.map((n) => positions[n.id].y);
    const W = svg.clientWidth || 1000;
    const H = svg.clientHeight || 600;
    const x0 = Math.min(...xs) - 90;
    const x1 = Math.max(...xs) + 90;
    const y0 = Math.min(...ys) - 40;
    const y1 = Math.max(...ys) + 40;
    const k = Math.min(2, W / (x1 - x0), H / (y1 - y0));
    state.view = { k, x: W / 2 - ((x0 + x1) / 2) * k, y: H / 2 - ((y0 + y1) / 2) * k };
    applyView();
  };

  let grip = null;   // { kind: 'background' | 'node', id, x0, y0, moved }
  const point = (event) => {
    const r = svg.getBoundingClientRect();
    return { x: (event.clientX - r.left - state.view.x) / state.view.k, y: (event.clientY - r.top - state.view.y) / state.view.k };
  };
  svg.addEventListener('pointerdown', (event) => {
    const g = event.target.closest('.map-node');
    grip = g ? { kind: 'node', id: g.dataset.node, x0: event.clientX, y0: event.clientY, moved: false }
      : { kind: 'background', x0: event.clientX, y0: event.clientY, vx: state.view.x, vy: state.view.y, moved: false };
    svg.setPointerCapture(event.pointerId);
  });
  svg.addEventListener('pointermove', (event) => {
    if (!grip) {
      const line = event.target.closest('.map-link');
      const node = event.target.closest('.map-node');
      if (line) {
        const l = doc.links[Number(line.dataset.link)];
        render(bubble, html`<b>${nodeOf(l.a.node).name}</b> ${l.a.port} ↔ <b>${nodeOf(l.b.node).name}</b> ${l.b.port || '?'}<br>${speedText(l.speed_bps)} ·
          ${l.oper_status === 'up' ? t('map.up') : html`<b class="pink">${t('map.cut')}</b>`}${l.oper_status === 'up' ? ` · ${t('map.load', { value: Math.round(l.utilisation_percent || 0) })}` : ''}
          ${l.has_errors ? html` · <b class="pink">${t('map.errors')}</b>` : ''}${l.outages_24h ? ` · ${t('map.outages', { count: l.outages_24h })}` : ''}`);
      } else if (node) {
        const n = nodeOf(node.dataset.node);
        const count = doc.links.filter((x) => x.a.node === n.id || x.b.node === n.id).length;
        const ap = n.access_points;
        render(bubble, html`<b>${n.name}</b>${n.model ? html`<br>${n.model}` : ''}${n.entity ? html`<br>${n.entity}` : ''}<br>${t('map.node_links', { count })}
          ${!n.reachable ? html` · <b class="pink">${t('map.unreachable')}</b>` : ''}
          ${ap && ap.total ? html`<br>${t('map.node_ap', { count: ap.total })}${ap.offline ? html` · <b class="amber">${t('map.node_ap_offline', { count: ap.offline })}</b>` : ` · ${t('map.node_ap_online')}`}` : ''}
          ${n.external ? html`<br>${t('map.other_device')}` : ''}`);
        svg.querySelectorAll('.map-link').forEach((p) => {
          const x = doc.links[Number(p.dataset.link)];
          p.classList.toggle('pale', x.a.node !== n.id && x.b.node !== n.id);
        });
      } else {
        bubble.hidden = true;
        svg.querySelectorAll('.map-link.pale').forEach((p) => p.classList.remove('pale'));
        return;
      }
      const r = main.querySelector('#map-frame').getBoundingClientRect();
      bubble.hidden = false;
      bubble.style.left = `${Math.min(event.clientX - r.left + 14, r.width - bubble.offsetWidth - 6)}px`;
      bubble.style.top = `${event.clientY - r.top + 14}px`;
      return;
    }
    if (Math.abs(event.clientX - grip.x0) + Math.abs(event.clientY - grip.y0) > 4) grip.moved = true;
    if (!grip.moved) return;
    bubble.hidden = true;
    if (grip.kind === 'background') {
      state.view.x = grip.vx + event.clientX - grip.x0;
      state.view.y = grip.vy + event.clientY - grip.y0;
      applyView();
    } else {
      const p = point(event);
      positions[grip.id] = { x: p.x, y: p.y, fixed: true };
      draw();
    }
  });
  svg.addEventListener('pointerup', () => {
    if (!grip) return;
    if (grip.kind === 'node') {
      const n = nodeOf(grip.id);
      if (!grip.moved) {
        if (!n.external && followed(n.device_id)) window.location.hash = link(['switch', n.device_id]);
      } else {
        const saved = { ...(pref('map_positions') || {}) };
        saved[grip.id] = [Math.round(positions[grip.id].x), Math.round(positions[grip.id].y)];
        setPref('map_positions', saved);
      }
    }
    grip = null;
  });
  svg.addEventListener('wheel', (event) => {
    event.preventDefault();
    const r = svg.getBoundingClientRect();
    const v = state.view;
    const k = Math.max(0.15, Math.min(4, v.k * (event.deltaY < 0 ? 1.15 : 1 / 1.15)));
    const mx = event.clientX - r.left;
    const my = event.clientY - r.top;
    state.view = { k, x: mx - ((mx - v.x) * k) / v.k, y: my - ((my - v.y) * k) / v.k };
    applyView();
  }, { passive: false });

  main.addEventListener('click', (event) => {
    const entity = event.target.closest('[data-entity]');
    if (entity) {
      if (state.filters.has(entity.dataset.entity)) state.filters.delete(entity.dataset.entity);
      else state.filters.add(entity.dataset.entity);
      draw();
      fit();
      return;
    }
    const action = event.target.closest('[data-action]');
    if (!action) return;
    if (action.dataset.action === 'fit') fit();
    if (action.dataset.action === 'reset') {
      setPref('map_positions', {});
      positions = layout(doc.nodes, doc.links, entities, {});
      draw();
      fit();
    }
  });
  main.querySelector('#map-external').addEventListener('change', (event) => {
    state.external = event.target.checked;
    draw();
    fit();
  });
  main.querySelector('#map-down').addEventListener('change', (event) => {
    state.onlyDown = event.target.checked;
    draw();
  });
  main.querySelector('#map-search').addEventListener('input', (event) => {
    const q = event.target.value.trim().toLowerCase();
    event.target.parentElement.classList.toggle('filled', q !== '');
    svg.querySelectorAll('.map-node').forEach((g) => {
      const n = nodeOf(g.dataset.node);
      const found = Boolean(q) && [n.name, n.model, n.entity].join(' ').toLowerCase().includes(q);
      g.classList.toggle('found', found);
      g.classList.toggle('pale', Boolean(q) && !found);
    });
  });
  const resize = () => fit();
  window.addEventListener('resize', resize);
  draw();
  fit();
  return () => window.removeEventListener('resize', resize);
}
