// map.js - map of the links between switches (links.json): one zone per entity, no switch on top of another
// (core/map-layout.js), positions moved by hand kept in this browser, colour by speed, dashed when down, pink when loaded
// or in error, dotted when deduced (spanning tree and MAC tables, not LLDP/CDP), Wi-Fi access points and
// cameras as badges.
// Pointing at a switch keeps only its neighbours sharp and lists them.
// Firewalls (core/map-firewalls.js) stand in the zone of their switch, the two boxes of a pair as one node.
// Wheel: zoom; drag the background: move; drag a switch: place it; click: open it.
// micasama - GPL-3.0-or-later

import { html, render } from '../core/html.js';
import { t } from '../core/i18n.js';
import { load, loadOptional } from '../core/data.js';
import { dateTime } from '../core/format.js';
import { boxWidth, layout, linkMiddle, linkPath } from '../core/map-layout.js';
import { bundles } from '../core/map-bundles.js';
import { withFirewalls } from '../core/map-firewalls.js';
import { link } from '../core/router.js';
import { pref, setPref } from '../core/prefs.js';
import { isIgnored } from '../core/choices.js';
import { fireWall, icon } from '../core/icons.js';
import { accessPointChip, cameraChip, chip, empty } from '../components/ui.js';
import { setHeader } from '../components/header.js';
import { countBySwitch } from './home-details.js';

const PALETTE_SIZE = 10;   // entity colours: classes pal-0 ... pal-9 of map.css

const linkColour = (l) => (l.oper_status !== 'up' ? '#94A3B8' : (l.utilisation_percent || 0) >= 70 || l.has_errors ? '#FB7185'
  : l.speed_bps >= 25e9 ? '#C084FC' : l.speed_bps >= 1e10 ? '#60A5FA' : l.speed_bps >= 1e9 ? '#4ADE80' : '#FB923C');
const linkWidth = (l) => (l.cables > 1 ? 5.2 : l.speed_bps >= 25e9 ? 4.2 : l.speed_bps >= 1e10 ? 3.2 : l.speed_bps >= 1e9 ? 2 : 1.4);
const end = (l, node) => (l.a.node === node ? l.a : l.b);
const speedText = (v) => (!v ? '?' : v >= 1e9 ? `${v / 1e9} Gb/s` : `${v / 1e6} Mb/s`);

const PANEL_ROWS = 16;
const PARALLEL_GAP = 7;   // between two links of the same two switches, drawn side by side

// Number of active cables of an aggregate, in the middle of its line; amber when one of them is down.
function cablesPill(l, index, d) {
  if (l.cables < 2) return '';
  const [x, y] = linkMiddle(d);
  const text = l.cables_up < l.cables ? `${l.cables_up}/${l.cables}` : `×${l.cables}`;
  const w = 10 + text.length * 6.4;
  return html`<g class="map-lag${l.cables_up < l.cables ? ' short' : ''}" data-link="${index}" transform="translate(${x.toFixed(1)},${y.toFixed(1)})">
    <rect x="${(-w / 2).toFixed(1)}" y="-8" width="${w.toFixed(1)}" height="16" rx="8"/><text y="4">${text}</text></g>`;
}

// « Bridge-Aggregation1 ↔ Bridge-Aggregation2 »: what is known at each end.
const aggregateNames = (l) => [l.a, l.b].map((end) => end.aggregate).filter(Boolean).map((g) => g.name).join(' ↔ ');

// What hangs from a switch: badges under its right corner, the access points (amber as soon as one is offline), then the
// cameras on their left: solid when plugged into it, in outline when seen through a port that leads to other equipment.
const BADGE_GAP = 4;
const NO_CAMERA = { plugged: 0, behind: 0, ports: [] };
function badges(ap, cameras, width) {
  const list = [];
  if (ap && ap.total) {
    const label = ap.offline ? `${ap.total} · ${t('map.node_ap_offline', { count: ap.offline })}` : String(ap.total);
    list.push({ kind: `map-ap${ap.offline ? ' down' : ''}`, picture: 'wifi', label, w: 30 + label.length * (ap.offline ? 6.6 : 7.6) });
  }
  [['map-camera', cameras.plugged], ['map-camera behind', cameras.behind]].filter(([, count]) => count).forEach(([kind, count]) => {
    list.push({ kind, picture: 'camera_small', label: String(count), w: 30 + String(count).length * 7.6 });
  });
  let right = width / 2 + 14;
  return list.map(({ kind, picture, label, w }) => {
    const x = right - w;
    right = x - BADGE_GAP;
    return html`<g class="${kind}" transform="translate(${x.toFixed(1)},11)">
    <rect width="${w}" height="21" rx="10.5"/><g transform="translate(6,3)">${icon(picture, 15)}</g><text x="25" y="15">${label}</text></g>`;
  });
}

export async function show(main) {
  const [cabling, switches, firewalls, endpoints] = await Promise.all([load('links'), loadOptional('switches'), loadOptional('firewalls'), loadOptional('endpoints')]);
  const cameras = countBySwitch(endpoints, 'camera');
  const camerasOf = (n) => (!n.external && cameras.get(n.device_id)) || NO_CAMERA;
  const doc = withFirewalls(cabling, firewalls ? firewalls.firewalls : []);
  const isSwitch = (n) => !n.external && !n.firewall;
  const entities = switches ? switches.entities.map((e) => e.id) : [...new Set(doc.nodes.map((n) => n.entity).filter(Boolean))];
  const state = { external: false, onlyDown: false, filters: new Set(), view: { x: 0, y: 0, k: 1 } };
  let positions = {};
  let zones = [];
  const place = () => {
    ({ positions, zones } = layout(doc.nodes.filter((n) => state.external || !n.external), doc.links, entities, pref('map_places')));
  };
  place();
  const palette = (entity) => `pal-${Math.max(0, entities.indexOf(entity)) % PALETTE_SIZE}`;
  const nodeOf = (id) => doc.nodes.find((n) => n.id === id) || {};
  const doubtText = (d) => `${nodeOf(d.a.node).name} ${d.a.port} → ${nodeOf(d.b.node).name} : ${t(`map.doubt.${d.reason}`)}`;
  // a faceplate opens only for a followed switch (links.json and switches.json may be from two different runs)
  const followed = (deviceId) => Boolean(deviceId) && (!switches || switches.switches.some((s) => s.device_id === deviceId));

  setHeader({ title: t('map.title'), subtitle: t('map.subtitle', { switches: doc.nodes.filter(isSwitch).length, links: bundles(doc.links.filter((l) => !nodeOf(l.a.node).external && !nodeOf(l.b.node).external)).length, date: dateTime(doc.generated_at) }), status: '', back: true });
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
      <div class="map-bubble" id="map-bubble" hidden></div><aside class="map-panel" id="map-panel" hidden></aside></div>
    <div class="map-legend"><span><i class="l-1g"></i>1 Gb/s</span><span><i class="l-10g"></i>10 Gb/s</span><span><i class="l-25g"></i>${t('map.legend_25g')}</span>
      <span><i class="l-slow"></i>${t('map.legend_slow')}</span><span><i class="l-down"></i>${t('map.down')}</span><span><i class="l-alarm"></i>${t('map.alarm')}</span>
      <span><i class="l-deduced"></i>${t('map.legend_deduced')}</span>
      ${doc.links.some((l) => l.a.aggregate || l.b.aggregate) ? html`<span><b class="lag-pill">×2</b> ${t('map.legend_aggregate')}</span>` : ''}
      ${doc.nodes.some((n) => n.firewall) ? html`<span class="l-firewall">${fireWall()} ${t('map.legend_firewall')}</span>` : ''}
      <span>${accessPointChip({ total: 4, offline: 0 }, '4')} ${t('map.legend_ap')}</span>
      ${doc.nodes.some((n) => camerasOf(n).plugged) ? html`<span>${cameraChip(4, { text: '4' })} ${t('map.legend_cameras')}</span>` : ''}
      ${doc.nodes.some((n) => camerasOf(n).behind) ? html`<span>${cameraChip(4, { text: '4', behind: true })} ${t('map.legend_cameras_behind')}</span>` : ''}<span>${t('map.help')}</span></div>`);

  const svg = main.querySelector('#map-svg');
  const view = main.querySelector('#map-view');
  const bubble = main.querySelector('#map-bubble');
  const panel = main.querySelector('#map-panel');

  const visible = () => {
    const N = doc.nodes.filter((n) => (state.external || !n.external) && (!state.filters.size || state.filters.has(n.entity) || n.external));
    const ids = new Set(N.map((n) => n.id));
    const L = doc.links.filter((l) => ids.has(l.a.node) && ids.has(l.b.node) && (!state.onlyDown || l.oper_status !== 'up'));
    const linked = new Set(L.flatMap((l) => [l.a.node, l.b.node]));
    return { N: N.filter((n) => !n.external || linked.has(n.id)), L };
  };
  const applyView = () => view.setAttribute('transform', `translate(${state.view.x},${state.view.y}) scale(${state.view.k})`);
  let shown = [];   // lines on the map: one per link, one for all the cables of an aggregate
  // the devices that match the search, the others pale; done again after each drawing
  const highlight = () => {
    const box = main.querySelector('#map-search');
    const q = box.value.trim().toLowerCase();
    box.parentElement.classList.toggle('filled', q !== '');
    svg.querySelectorAll('.map-node').forEach((g) => {
      const n = nodeOf(g.dataset.node);
      const found = Boolean(q) && [n.name, n.model, n.entity].join(' ').toLowerCase().includes(q);
      g.classList.toggle('found', found);
      g.classList.toggle('pale', Boolean(q) && !found);
    });
  };
  const draw = () => {
    const { N, L } = visible();
    const pairs = {};
    const pills = [];
    shown = bundles(L);
    const lines = shown.map((l) => {
      const key = [l.a.node, l.b.node].sort().join('§');
      pairs[key] = (pairs[key] || 0) + 1;
      return { l, rank: pairs[key] - 1, key };
    }).map(({ l, rank, key }, index) => {
      const shift = (rank - (pairs[key] - 1) / 2) * PARALLEL_GAP;
      const d = linkPath(positions[l.a.node], positions[l.b.node], boxWidth(nodeOf(l.a.node)), boxWidth(nodeOf(l.b.node)), shift);
      pills.push(cablesPill(l, index, d));
      return html`<path class="map-link${l.oper_status !== 'up' ? ' down' : l.deduced ? ' deduced' : l.indirect ? ' indirect' : ''}" data-link="${index}"
        d="${d}" stroke="${linkColour(l)}" stroke-width="${linkWidth(l)}" fill="none"/>`;
    });
    const areas = zones.filter((z) => z.entity && (!state.filters.size || state.filters.has(z.entity))).map((z) => html`<g class="map-zone ${palette(z.entity)}">
        <rect x="${z.x.toFixed(1)}" y="${z.y.toFixed(1)}" width="${z.w.toFixed(1)}" height="${z.h.toFixed(1)}" rx="22"/>
        <text x="${(z.x + 20).toFixed(1)}" y="${(z.y + 28).toFixed(1)}">${z.entity}</text></g>`);
    const boxes = N.map((n) => {
      const p = positions[n.id];
      const w = boxWidth(n);
      const alert = (!n.reachable && !isIgnored(n)) || n.health_critical;   // an ignored test switch raises no alert (2.10.1)
      return html`<g class="map-node ${n.external ? 'other' : n.firewall ? 'firewall' : palette(n.entity)}${alert ? ' alert' : ''}" data-node="${n.id}" transform="translate(${p.x.toFixed(1)},${p.y.toFixed(1)})">
        ${n.firewall && n.firewall.members.length > 1 ? html`<rect x="${-w / 2 + 4}" y="-18" width="${w}" height="28" rx="9"/>` : ''}
        <rect x="${-w / 2}" y="-14" width="${w}" height="28" rx="9"/><circle cx="${-w / 2 + 11}" cy="0" r="4" class="${n.unknown ? 'unknown' : n.reachable ? 'ok' : 'down'}"/>
        ${n.firewall ? html`<g transform="translate(${-w / 2 + 19},-10) scale(.72)">${fireWall()}</g>` : ''}
        <text x="${-w / 2 + (n.firewall ? 43 : 21)}" y="4">${n.name}</text>
        ${badges(n.access_points, camerasOf(n), w)}</g>`;
    });
    render(view, html`<g>${areas}</g><g>${lines}</g><g>${pills}</g><g>${boxes}</g>`);
    highlight();
    const whole = shown.filter((l) => l.a.aggregate || l.b.aggregate).length;
    const cut = L.filter((l) => l.oper_status !== 'up').length;
    const loaded = L.filter((l) => l.oper_status === 'up' && ((l.utilisation_percent || 0) >= 70 || l.has_errors)).length;
    const lost = N.filter((n) => n.lost_neighbours);
    const deduced = L.filter((l) => l.deduced).length;
    const doubts = doc.doubts || [];
    const ap = N.reduce((sum, n) => ({ total: sum.total + (n.access_points?.total || 0), offline: sum.offline + (n.access_points?.offline || 0) }), { total: 0, offline: 0 });
    const [plugged, behind] = ['plugged', 'behind'].map((k) => N.reduce((sum, n) => sum + camerasOf(n)[k], 0));
    render(main.querySelector('#map-stats'), html`${chip('muted', t('map.stat_switches', { count: N.filter(isSwitch).length }))}
      ${chip('muted', t('map.stat_links', { count: shown.length }))}
      ${whole ? chip('muted', t('map.stat_aggregates', { count: whole }), t('map.stat_aggregates_help')) : ''}
      ${N.some((n) => n.firewall) ? chip('muted', t('map.stat_firewalls', { count: N.filter((n) => n.firewall).reduce((sum, n) => sum + n.firewall.members.length, 0) })) : ''}
      ${cut ? chip('critical', t('map.stat_cut', { count: cut })) : chip('ok', t('map.stat_none_cut'))}
      ${loaded ? chip('warning', t('map.stat_loaded', { count: loaded })) : ''}
      ${deduced ? chip('info', t('map.stat_deduced', { count: deduced }), t('map.stat_deduced_help')) : ''}
      ${doubts.length ? chip('warning', t('map.stat_doubts', { count: doubts.length }), doubts.map(doubtText).join('\n')) : ''}
      ${ap.total ? accessPointChip(ap) : ''}
      ${plugged ? cameraChip(plugged) : ''} ${behind ? cameraChip(behind, { behind: true }) : ''}
      ${lost.length ? chip('warning', t('map.stat_lost', { count: lost.length, names: lost.map((n) => n.name).slice(0, 3).join(', ') }), t('map.stat_lost_help')) : ''}`);
    render(main.querySelector('#map-entities'), html`${entities.map((e) => html`<button type="button" class="map-entity ${palette(e)}${state.filters.has(e) ? ' on' : ''}" data-entity="${e}"><i></i>${e}</button>`)}`);
    applyView();
  };
  const fit = () => {
    const { N } = visible();
    if (!N.length) return;
    const W = svg.clientWidth || 1000;
    const H = svg.clientHeight || 600;
    const boxes = [
      ...N.map((n) => [positions[n.id].x - boxWidth(n) / 2, positions[n.id].y - 14, positions[n.id].x + boxWidth(n) / 2, positions[n.id].y + 34]),
      ...zones.filter((z) => !state.filters.size || state.filters.has(z.entity)).map((z) => [z.x, z.y, z.x + z.w, z.y + z.h]),
    ];
    const x0 = Math.min(...boxes.map((b) => b[0])) - 16;
    const y0 = Math.min(...boxes.map((b) => b[1])) - 16;
    const x1 = Math.max(...boxes.map((b) => b[2])) + 16;
    const y1 = Math.max(...boxes.map((b) => b[3])) + 16;
    const k = Math.min(2, W / (x1 - x0), H / (y1 - y0));
    state.view = { k, x: W / 2 - ((x0 + x1) / 2) * k, y: H / 2 - ((y0 + y1) / 2) * k };
    applyView();
  };

  // Pointed switch: its neighbours stay sharp, the rest fades, and a panel lists them (away from the pointer).
  let pointed = null;
  const focus = (id) => {
    if (pointed === id) return;
    pointed = id;
    svg.classList.toggle('focused', Boolean(id));
    const mine = id ? doc.links.filter((l) => l.a.node === id || l.b.node === id) : [];
    const near = new Set([id, ...mine.flatMap((l) => [l.a.node, l.b.node])]);
    svg.querySelectorAll('.map-node').forEach((g) => g.classList.toggle('near', near.has(g.dataset.node)));
    svg.querySelectorAll('.map-link, .map-lag').forEach((p) => {
      const l = shown[Number(p.dataset.link)];
      p.classList.toggle('near', l.a.node === id || l.b.node === id);
    });
    panel.hidden = !id;
    if (!id) return;
    const n = nodeOf(id);
    const ap = n.access_points;
    const seen = camerasOf(n);
    const rows = [...near].filter((x) => x !== id).map(nodeOf).sort((a, b) => Number(a.external) - Number(b.external) || a.name.localeCompare(b.name));
    const ports = (other) => mine.filter((l) => l.a.node === other.id || l.b.node === other.id).map((l) => (l.a.node === id && !l.firewall ? l.a : l.b).port).filter(Boolean).join(', ');
    render(panel, html`<h3>${n.name}</h3><p>${[n.model, n.entity].filter(Boolean).join(' · ')}</p>
      ${!n.reachable ? html`<p><b class="pink">${t('map.unreachable')}</b></p>` : ''}${n.external ? html`<p>${t('map.other_device')}</p>` : ''}
      ${n.firewall ? html`<p>${t(n.firewall.members.length > 1 ? 'map.firewall_pair' : 'map.firewall_alone')}</p>` : ''}
      <p>${t('map.neighbours', { count: rows.length })}</p>
      <ul>${rows.slice(0, PANEL_ROWS).map((x) => html`<li><b>${x.name}</b> <small>${ports(x)}</small></li>`)}</ul>
      ${rows.length > PANEL_ROWS ? html`<p>${t('map.more_neighbours', { count: rows.length - PANEL_ROWS })}</p>` : ''}
      ${ap && ap.total ? accessPointChip(ap) : ''} ${seen.plugged ? cameraChip(seen.plugged) : ''}
      ${seen.behind ? html`<p>${cameraChip(seen.behind, { behind: true })}<br><small>${t('map.cameras_ports', { ports: seen.ports.join(', ') })}</small></p>` : ''}`);
    panel.classList.toggle('left', positions[id].x * state.view.k + state.view.x > svg.clientWidth / 2);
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
      const line = event.target.closest('.map-link, .map-lag');
      const node = event.target.closest('.map-node');
      if (line) {
        const l = shown[Number(line.dataset.link)];
        const many = l.links.length > 1;
        const whole = l.a.aggregate || l.b.aggregate;
        render(bubble, html`<b>${nodeOf(l.a.node).name}</b> ${many ? '' : l.a.port} ↔ <b>${nodeOf(l.b.node).name}</b> ${many ? '' : l.b.port || '?'}<br>
          ${whole ? html`${t('aggregates.one')} ${aggregateNames(l)}${many || !whole.ports ? '' : ` · ${t('aggregates.active', { count: whole.ports_up })}${whole.ports > whole.ports_up ? `, ${t('aggregates.inactive', { count: whole.ports - whole.ports_up })}` : ''}`}<br>` : ''}${l.firewall ? `${l.ports.length} × ` : ''}${speedText(l.speed_bps)} ·
          ${l.oper_status === 'up' ? t('map.up') : html`<b class="pink">${t('map.cut')}</b>`}${l.oper_status === 'up' && !l.firewall ? ` · ${t(many ? 'map.most_loaded' : 'map.load', { value: Math.round(l.utilisation_percent || 0) })}` : ''}
          ${l.has_errors ? html` · <b class="pink">${t('map.errors')}</b>` : ''}${l.outages_24h ? ` · ${t('map.outages', { count: l.outages_24h })}` : ''}
          ${many ? l.links.map((x) => html`<br>${end(x, l.a.node).port} ↔ ${end(x, l.b.node).port || '?'} · ${x.oper_status === 'up' ? speedText(x.speed_bps) : html`<b class="pink">${t('map.cut')}</b>`}`) : ''}
          ${l.indirect ? html`<br>${t('firewalls.through')}` : ''}${l.sources ? html`<br>${t(l.deduced ? 'map.deduced_from' : 'map.seen_by', { sources: l.sources.map((x) => t(`map.source.${x}`)).join(', ') })}` : ''}`);
        focus(null);
      } else {
        bubble.hidden = true;
        focus(node ? node.dataset.node : null);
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
    focus(null);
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
  svg.addEventListener('pointerleave', () => {
    if (!grip) focus(null);
  });
  svg.addEventListener('pointerup', () => {
    if (!grip) return;
    if (grip.kind === 'node') {
      const n = nodeOf(grip.id);
      if (!grip.moved) {
        if (n.firewall) window.location.hash = link(['firewalls', n.firewall.members[0].id]);
        else if (!n.external && followed(n.device_id)) window.location.hash = link(['switch', n.device_id]);
      } else {
        const saved = { ...pref('map_places') };
        saved[grip.id] = [Math.round(positions[grip.id].x), Math.round(positions[grip.id].y)];
        setPref('map_places', saved);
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
      setPref('map_places', {});
      place();
      draw();
      fit();
    }
  });
  main.querySelector('#map-external').addEventListener('change', (event) => {
    state.external = event.target.checked;
    place();
    draw();
    fit();
  });
  main.querySelector('#map-down').addEventListener('change', (event) => {
    state.onlyDown = event.target.checked;
    draw();
  });
  main.querySelector('#map-search').addEventListener('input', highlight);
  const resize = () => fit();
  window.addEventListener('resize', resize);
  draw();
  fit();
  return () => window.removeEventListener('resize', resize);
}
