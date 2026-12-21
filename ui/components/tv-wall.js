// tv-wall.js - « Mur de sites »: one card per site with a square per switch and its traffic, and the events of the day
// running along the bottom. micasama - GPL-3.0-or-later

import { html, render } from '../core/html.js';
import { t } from '../core/i18n.js';
import { bitRate } from '../core/format.js';
import { ago, offline, since, trafficOf } from './tv-model.js';
import { fitLines, clock, drawCurves, eventLevel, eventText, ring, still, OK, KO } from './tv-parts.js';

const MAX_EVENTS = 12;
const MAX_NAMES = 3;     // switches offline named in a card

export function wall(zone) {
  let m = null;
  render(zone, html`<div class="tv-wall"></div><section class="tv-panel tv-plain tv-ticker"><small class="tv-label">${t('tv.day')}</small><div><p></p></div></section>`);
  const cards = zone.querySelector('.tv-wall');
  const ticker = zone.querySelector('.tv-ticker p');

  const curves = () => cards.querySelectorAll('svg.tv-spark').forEach((svg) => {
    const site = m.sites[svg.dataset.site];
    drawCurves(svg, trafficOf(m.traffic, site.id), [['in', site.colour]]);
  });

  const news = () => {
    const list = m.events.slice(0, MAX_EVENTS);
    const items = list.map((e) => html`<span class="${eventLevel(e)}"><i></i>${clock(e.at * 1000)} · ${eventText(e)}${e.site ? ` (${e.site})` : ''}</span>`);
    render(ticker, list.length ? html`${items}` : html`<span>${t('tv.no_event')}</span>`);
    ticker.classList.remove('runs');
    const width = ticker.scrollWidth;
    if (still() || width <= ticker.parentElement.clientWidth) return;
    render(ticker, html`${items}${items}`);   // twice: it loops without a gap
    ticker.style.setProperty('--seconds', `${Math.round(width / 60)}s`);
    ticker.classList.add('runs');
  };

  const fit = () => cards.querySelectorAll('.tv-card').forEach((card, i) => fitLines(card, '.tv-card-down', m.sites[i].down.length));

  const heavy = () => {
    curves();
    news();
  };

  return {
    documents: ['traffic', 'access_points'],
    update(next, changed) {
      m = next;
      const n = m.sites.length;
      const columns = n <= 3 ? n || 1 : n <= 8 ? Math.ceil(n / 2) : Math.ceil(Math.sqrt(n * 1.6));
      const last = n % columns || columns;   // a last row that is not full shares the whole width
      cards.style.gridTemplateColumns = `repeat(${columns * last}, minmax(0, 1fr))`;
      const sparks = changed ? [] : [...cards.querySelectorAll('svg.tv-spark')];
      render(cards, html`${m.sites.map((s, i) => {
        const points = trafficOf(m.traffic, s.id);
        const now = points[points.length - 1];
        return html`<section class="tv-panel tv-card${s.down.length ? ' ko' : ''}" data-colour="${s.colour}"><div class="tv-card-head"><svg viewBox="0 0 80 80">${ring(40, 40, 32, 9, s.up / s.total, s.down.length ? KO : OK)}<text x="40" y="48" text-anchor="middle" font-size="22" font-weight="800" fill="#fff">${s.up}</text></svg>
            <div><h2>${s.name}</h2><span>${s.down.length ? t('tv.offline_count', { count: s.down.length }) : t('tv.all_online_site')} · ${s.up}/${s.total}</span></div></div>
          <div class="tv-squares">${s.switches.map((sw) => html`<i class="${offline(sw) ? 'ko' : sw.reachable ? 'ok' : 'ignored'}" title="${sw.name}"></i>`)}</div>
          ${s.down.slice(0, MAX_NAMES).map((sw) => html`<div class="tv-card-down"><b>${sw.name}</b><span>${since(sw) ? ago(since(sw)) : t('tv.offline_short')}</span></div>`)}
          ${now ? html`<div class="tv-card-foot"><small class="tv-label">${t('tv.traffic')}</small><b>${bitRate(now.in)}</b></div><svg class="tv-spark" id="tv-spark-${i}" data-site="${i}"></svg>` : ''}</section>`;
      })}`);
      cards.querySelectorAll('.tv-card').forEach((card, i) => {
        card.style.setProperty('--site', card.dataset.colour);
        card.style.gridColumn = `span ${i < n - last ? last : columns}`;
      });
      requestAnimationFrame(fit);
      if (changed) requestAnimationFrame(heavy);
      else cards.querySelectorAll('svg.tv-spark').forEach((svg, i) => sparks[i] && svg.replaceWith(sparks[i]));
    },
    resized() {
      if (!m) return;
      heavy();
      fit();
    },
  };
}
