// tv-map.js - « Carte vivante »: the sites as hexagons that open one after the other (3.1, tv-hive.js), the switches
// offline and what happened on the left, traffic and totals on the right. With more sites than the hexagons can show, the
// map of 3.0.4: the most linked site in the middle, the others around it, dots running along the links at the pace of
// their load. micasama - GPL-3.0-or-later

import { html, render } from '../core/html.js';
import { t } from '../core/i18n.js';
import { number } from '../core/format.js';
import { pref } from '../core/prefs.js';
import { hive, MAX_SITES } from './tv-hive.js';
import { HOT, trafficOf } from './tv-model.js';
import { drawCurves, eventLines, fitOffline, gauge, loadText, offlinePanel, rates, ring, still, OK, KO } from './tv-parts.js';

const MAX_DOTS = 70;   // on the whole map: a small TV computer keeps up
const MAX_EVENTS = 8;

const text = (x, y, size, colour, value) => html`<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" text-anchor="middle" font-size="${size}" font-weight="700" fill="${colour}">${value}</text>`;
const short = (name, max) => (name.length > max ? `${name.slice(0, max - 1)}…` : name);

export function liveMap(zone) {
  let m = null;
  let hexagons = null;   // null: the map with dots
  render(zone, html`<div class="tv-main tv-live-map">
    <div class="tv-column"><section class="tv-panel tv-offline"></section><section class="tv-panel tv-plain tv-news"></section></div>
    <section class="tv-panel tv-plain tv-map-panel"><small class="tv-label"></small><svg class="tv-map" id="tv-map"></svg></section>
    <div class="tv-column"><section class="tv-panel tv-plain"><small class="tv-label">${t('tv.traffic')}</small><div class="tv-now"></div>
        <svg class="tv-spark" id="tv-in"></svg><svg class="tv-spark" id="tv-out"></svg></section>
      <section class="tv-panel tv-plain tv-totals"></section></div></div>`);
  const $ = (s) => zone.querySelector(s);

  const map = () => {
    const svg = $('.tv-map');
    const { centre, around, pairs, bySite } = m.network;
    const W = Math.max(320, svg.clientWidth);
    const H = Math.max(260, svg.clientHeight);
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    if (!centre) {
      render(svg, html``);
      return;
    }
    const n = around.length;
    const R = Math.max(16, Math.min(Math.min(W, H) * 0.085, (Math.PI * Math.min(W, H) * 0.36) / Math.max(1, n) * 0.62));
    const size = Math.max(11, R * 0.33);
    const [cx, cy] = [W / 2, H / 2];
    const [rx, ry] = [W / 2 - R * 1.9, H / 2 - R * 1.25 - size * 2.2];
    const places = new Map([[centre.id, [cx, cy]]]);
    around.forEach((node, i) => {
      const angle = -Math.PI / 2 + ((i + (n === 2 ? 0.5 : 0)) * 2 * Math.PI) / n;
      places.set(node.id, [cx + rx * Math.cos(angle), cy + ry * Math.sin(angle)]);
    });
    const colours = new Map(around.map((node) => [node.id, node.colour]));
    const moving = !m.frozen && !still();
    const perLink = Math.max(2, Math.floor(MAX_DOTS / Math.max(1, pairs.filter((p) => !p.cut).length)));

    const links = pairs.map((p) => {
      const [[x1, y1], [x2, y2]] = [places.get(p.a), places.get(p.b)];
      const straight = p.a === centre.id || p.b === centre.id;
      // a link between two sites of the ring goes round the centre
      const [mx, my] = [(x1 + x2) / 2, (y1 + y2) / 2];
      const bend = straight ? [mx, my] : [mx + (mx - cx) * 0.25 + (y2 - y1) * 0.12, my + (my - cy) * 0.25 - (x2 - x1) * 0.12];
      const path = `M${x1.toFixed(1)} ${y1.toFixed(1)}Q${bend.map((v) => v.toFixed(1)).join(' ')} ${x2.toFixed(1)} ${y2.toFixed(1)}`;
      // the load is written in the middle of what is seen of the link: the central ring is larger than the others
      const shift = straight ? (0.15 * R * (p.a === centre.id ? 1 : -1)) / (Math.hypot(x2 - x1, y2 - y1) || 1) : 0;
      const [lx, ly] = [0.25 * x1 + 0.5 * bend[0] + 0.25 * x2 + shift * (x2 - x1), 0.25 * y1 + 0.5 * bend[1] + 0.25 * y2 + shift * (y2 - y1)];
      const colour = p.cut ? KO : p.load >= HOT ? '#f59e0b' : colours.get(p.a) || colours.get(p.b) || '#22d3ee';
      const value = p.cut ? t('tv.cut') : loadText(p.load);
      const half = value.length * size * 0.32 + size * 0.7;
      const dots = p.cut || !moving ? 0 : Math.min(perLink, 2 + Math.round(p.load / 12));
      const seconds = (9 - Math.min(6.5, p.load / 12)).toFixed(1);
      return { path: html`<path d="${path}" fill="none" stroke="${colour}" stroke-opacity="${p.cut ? 0.9 : 0.4}" stroke-width="${p.cut ? 3 : (2.5 + p.load / 14).toFixed(1)}"${p.cut ? html` stroke-dasharray="9 9"` : ''} stroke-linecap="round"/>
          ${Array.from({ length: dots }, (_, k) => html`<circle r="${k % 2 ? 2.8 : 4}" fill="${k % 2 ? colour : '#fff'}"><animateMotion dur="${seconds}s" begin="-${((k * seconds) / dots).toFixed(2)}s" repeatCount="indefinite" path="${path}"${k % 2 ? html` keyPoints="1;0" keyTimes="0;1" calcMode="linear"` : ''}/></circle>`)}`,
        label: html`<rect x="${(lx - half).toFixed(1)}" y="${(ly - size * 0.95).toFixed(1)}" width="${(2 * half).toFixed(1)}" height="${(size * 1.9).toFixed(1)}" rx="${(size * 0.95).toFixed(1)}" fill="${p.cut ? '#3a0d14' : '#0b1426'}" stroke="${colour}" stroke-opacity=".8"/>${text(lx, ly + size * 0.35, size, p.cut ? '#fca5a5' : p.load >= HOT ? '#fbbf24' : '#e5eaf3', value)}` };
    });

    const site = (node, r, main) => {
      const [x, y] = places.get(node.id);
      const bad = node.down.length > 0;
      const inside = bySite ? html`${node.up}<tspan font-size="${(r * 0.32).toFixed(1)}" fill="#8b98ae">/${node.total}</tspan>` : bad ? '!' : node.up ? '✓' : '–';
      return html`<g class="tv-node${bad ? ' ko' : ''}" data-node="${node.id ?? ''}">${bad ? html`<circle class="tv-beat" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${(r * 1.38).toFixed(1)}" fill="${KO}" fill-opacity=".28"/>` : ''}
        <circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${(r * 1.18).toFixed(1)}" fill="#0b1426" stroke="${main ? '#22d3ee' : node.colour}" stroke-opacity=".45" stroke-width="2"/>
        ${ring(x.toFixed(1), y.toFixed(1), r.toFixed(1), (r * 0.18).toFixed(1), node.total ? node.up / node.total : 0, bad ? KO : OK)}
        ${text(x, y + r * (main ? 0.06 : 0.18), (r * 0.52).toFixed(1), bad ? '#fca5a5' : '#fff', inside)}
        ${main ? text(x, y + r * 0.42, Math.min(size, (r * 2.4) / short(node.name, 18).length).toFixed(1), '#e5eaf3', short(node.name, 18))
    : text(x, y < cy - R ? y - r * 1.18 - size * 0.7 : y + r * 1.18 + size * 1.5, (size * 1.15).toFixed(1), node.colour, short(node.name, 22))}</g>`;
    };
    render(svg, html`${moving ? [0, 1, 2].map((k) => html`<circle cx="${cx}" cy="${cy}" r="${R}" fill="none" stroke="#22d3ee" stroke-width="2" stroke-opacity="0"><animate attributeName="r" from="${R}" to="${Math.min(rx, ry)}" dur="6s" begin="-${2 * k}s" repeatCount="indefinite"/><animate attributeName="stroke-opacity" from=".22" to="0" dur="6s" begin="-${2 * k}s" repeatCount="indefinite"/></circle>`) : ''}
      ${links.map((l) => l.path)}${links.map((l) => l.label)}${site(centre, R * 1.3, true)}${around.map((node) => site(node, R, false))}`);
  };

  const heavy = () => {
    if (!hexagons) map();
    const points = trafficOf(m.traffic);
    drawCurves($('#tv-in'), points, [['in', '#22d3ee']]);
    drawCurves($('#tv-out'), points, [['out', '#a855f7']]);
  };

  return {
    documents: ['links', 'traffic', 'access_points'],
    update(next, changed) {
      m = next;
      const ap = m.accessPoints;
      render($('.tv-offline'), offlinePanel(m));
      $('.tv-offline').classList.toggle('quiet', !m.down.length);
      render($('.tv-news'), html`<div class="tv-panel-head"><h2>${t('tv.day')}</h2></div>${eventLines(m.events.slice(0, MAX_EVENTS))}`);
      if (m.sites.length > 0 && m.sites.length <= MAX_SITES) {
        if (!hexagons) {
          render($('.tv-map'), html``);
          hexagons = hive(zone, $('.tv-main'), $('.tv-map'));
        }
        hexagons.update(m);
      } else if (hexagons) {
        hexagons.stop();
        hexagons = null;
        changed = true;
      }
      $('.tv-map-panel .tv-label').textContent = hexagons ? t(pref('tv_hive_open') === 'none' ? 'tv.hive.help_closed' : 'tv.hive.help')
        : t('tv.map_help') + (m.network.hidden ? ` · ${t('tv.map_hidden', { count: m.network.hidden })}` : '');
      render($('.tv-now'), html`${rates(trafficOf(m.traffic))}`);
      render($('.tv-totals'), html`${ap ? gauge(t('tv.kpi.access_points'), (ap.total - ap.offline) / ap.total, ap.offline ? '#f59e0b' : '#22d3ee', `${ap.total - ap.offline} / ${ap.total}`, ap.offline ? t('tv.offline_count', { count: ap.offline }) : t('tv.all_online_site')) : ''}
        ${gauge(t('tv.kpi.ports'), m.ports.total ? m.ports.up / m.ports.total : 0, '#3b82f6', number(m.ports.up), t('tv.of', { total: number(m.ports.total) }))}`);
      requestAnimationFrame(() => fitOffline(zone));
      if (changed) requestAnimationFrame(heavy);   // the dots do not start again when nothing changed
    },
    resized() {
      if (!m) return;
      heavy();
      fitOffline(zone);
    },
    stop() {
      hexagons?.stop();
    },
  };
}
