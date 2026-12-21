// tv-control.js - « Salle de contrôle »: four gauges, the traffic of the last 24 hours with what happened under it,
// the switches offline and the load of the links between sites. micasama - GPL-3.0-or-later

import { html, render } from '../core/html.js';
import { t } from '../core/i18n.js';
import { number } from '../core/format.js';
import { HOT, trafficOf } from './tv-model.js';
import { fitLines, fitOffline, drawCurves, eventLevel, eventText, clock, gauge, loadText, offlinePanel, rates, OK, KO } from './tv-parts.js';

const EVENT_COLOUR = { ko: KO, ok: OK, av: '#f59e0b' };
const MAX_LINKS = 8;

export function control(zone) {
  let m = null;
  render(zone, html`<div class="tv-gauges"></div>
    <div class="tv-main tv-control"><section class="tv-panel tv-plain"><div class="tv-panel-head"><h2>${t('tv.traffic')}</h2><span>${t('tv.traffic_help')}</span><div class="tv-now"></div></div>
        <svg class="tv-chart" id="tv-chart"></svg><small class="tv-label">${t('tv.day')}</small><svg class="tv-line" id="tv-line"></svg>
        <div class="tv-keys">${['down', 'back', 'link_back'].map((k) => html`<span class="${eventLevel({ kind: k })}"><i></i>${t(`tv.key.${k}`)}</span>`)}</div></section>
      <div class="tv-column"><section class="tv-panel tv-offline"></section><section class="tv-panel tv-plain tv-links"></section></div></div>`);
  const $ = (s) => zone.querySelector(s);

  const line = () => {
    const svg = $('.tv-line');
    const W = Math.max(40, svg.clientWidth);
    svg.setAttribute('viewBox', `0 0 ${W} 40`);
    const end = m.doc.generated_at;
    render(svg, html`<line x1="0" x2="${W}" y1="20" y2="20" stroke="#94a3b8" stroke-opacity=".3" stroke-width="2"/>
      ${[...m.events].reverse().map((e) => html`<circle cx="${(Math.max(0, Math.min(1, 1 - (end - e.at) / 86400)) * (W - 16) + 8).toFixed(1)}" cy="20" r="8" fill="${EVENT_COLOUR[eventLevel(e)]}" stroke="#0b1426" stroke-width="2"><title>${clock(e.at * 1000)} · ${eventText(e)}</title></circle>`)}`);
  };

  const curves = () => {
    drawCurves($('.tv-chart'), trafficOf(m.traffic), [['in', '#22d3ee'], ['out', '#a855f7']], { axis: true });
    line();
  };

  const fit = () => {
    fitOffline(zone);
    fitLines($('.tv-links'), '.tv-load');
  };

  return {
    documents: ['links', 'traffic', 'access_points'],
    update(next, changed) {
      m = next;
      const { pairs, centre, around } = m.network;
      const names = new Map([centre, ...around].filter(Boolean).map((n) => [n.id, n.name]));
      const busiest = pairs.filter((p) => !p.cut)[0];
      const ap = m.accessPoints;
      const total = m.doc.switches.length;
      render($('.tv-gauges'), html`${gauge(t('tv.kpi.switches'), total ? m.up / total : 0, m.down.length ? KO : OK, `${m.up} / ${total}`, m.down.length ? t('tv.offline_count', { count: m.down.length }) : t('tv.all_online'))}
        ${ap ? gauge(t('tv.kpi.access_points'), (ap.total - ap.offline) / ap.total, ap.offline ? '#f59e0b' : '#22d3ee', `${ap.total - ap.offline} / ${ap.total}`, ap.offline ? t('tv.offline_count', { count: ap.offline }) : t('tv.all_online_site')) : ''}
        ${gauge(t('tv.kpi.ports'), m.ports.total ? m.ports.up / m.ports.total : 0, '#3b82f6', number(m.ports.up), t('tv.of', { total: number(m.ports.total) }))}
        ${busiest ? gauge(t('tv.kpi.busiest'), Math.min(1, busiest.load / 100), busiest.load >= HOT ? '#f59e0b' : '#a855f7', loadText(busiest.load), `${names.get(busiest.a)} ↔ ${names.get(busiest.b)}`, loadText(busiest.load)) : ''}`);
      render($('.tv-offline'), offlinePanel(m));
      $('.tv-offline').classList.toggle('quiet', !m.down.length);
      render($('.tv-now'), html`${rates(trafficOf(m.traffic))}`);
      render($('.tv-links'), html`<div class="tv-panel-head"><h2>${t(m.network.bySite ? 'tv.site_links' : 'tv.switch_links')}</h2><span>${t('tv.link_load')}</span></div>
        ${pairs.length ? pairs.slice(0, MAX_LINKS).map((p) => html`<div class="tv-load${p.cut ? ' ko' : p.load >= HOT ? ' av' : ''}"><span>${names.get(p.a)} ↔ ${names.get(p.b)}</span><div><i data-share="${p.cut ? 100 : Math.min(100, Math.round(p.load))}"></i></div><b>${p.cut ? t('tv.cut') : loadText(p.load)}</b></div>`)
    : html`<div class="tv-quiet">${t('tv.no_link')}</div>`}`);
      zone.querySelectorAll('.tv-load i').forEach((bar) => { bar.style.width = `${bar.dataset.share}%`; });
      requestAnimationFrame(fit);
      if (changed) requestAnimationFrame(curves);
    },
    resized() {
      if (!m) return;
      curves();
      fit();
    },
  };
}
