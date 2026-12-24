// tv-news.js - news band at the bottom of the TV mode (3.1), in the way of a news channel: one big title at a time, flaw
// (amber) and technology (cyan) in turn, over a thin « En bref » line that scrolls. Red stays for the network: during an
// outage, a loop or when the data is frozen, the news leave the screen.
// micasama - GPL-3.0-or-later

import { html, render } from '../core/html.js';
import { t } from '../core/i18n.js';
import { forget } from '../core/data.js';
import { dateTime } from '../core/format.js';
import { pref } from '../core/prefs.js';
import { alertTitle, brandOf, loadNews, newsDate, sourceName, staleSince, tvTitles } from '../core/news.js';

const PIXELS_PER_SECOND = 95;

// root: the #tv element; changed(): the room left to the layout is no longer the same.
export function tvNews(root, changed) {
  const box = document.createElement('section');
  box.id = 'tv-news';
  box.hidden = true;
  box.setAttribute('aria-label', t('alerts.tv_label'));
  root.append(box);
  let doc = null;
  let titles = [];
  let at = -1;
  let since = 0;
  let quiet = true;     // a fault on the network: no news
  let ticker = '';

  const show = (visible) => {
    if (box.hidden === !visible) return;
    box.hidden = !visible;
    root.classList.toggle('with-news', visible);
    changed();
  };

  const headline = (n) => {
    if (n.tech) return html`<b>${n.tech.title}</b><span class="from">${n.tech.source} · ${newsDate(n.tech.published_at)}</span>`;
    const brand = brandOf(doc, n.flaw);
    return html`<b>${alertTitle(n.flaw)}</b>${brand ? html`<span class="chip-mine">${t('alerts.brand_here', { name: brand.name })}</span>` : n.flaw.product ? html`<span class="chip-mine">${t('alerts.followed_short')}</span>` : ''}
      ${n.flaw.exploited ? html`<span class="chip-used">${t('alerts.exploited')}</span>` : ''}<span class="from">${sourceName(n.flaw.source)} · ${newsDate(n.flaw.updated_at)}</span>`;
  };

  const next = () => {
    at = (at + 1) % titles.length;
    since = Date.now();
    const n = titles[at];
    box.className = n.flaw ? 'flaw' : 'tech';
    box.querySelector('.kind').textContent = t(n.flaw ? 'alerts.kind_flaw' : 'alerts.kind_tech');
    const line = document.createElement('div');   // a new one: its entrance plays again
    line.className = 'headline';
    render(line, headline(n));
    box.querySelector('.headline').replaceWith(line);
  };

  const run = () => {
    const line = box.querySelector('.run');
    const text = line?.firstElementChild;
    if (!text || box.hidden) return;
    while (line.children.length > 1) line.lastElementChild.remove();
    const width = text.getBoundingClientRect().width;
    if (!width) return;
    const half = Math.max(1, Math.ceil(line.parentElement.clientWidth / width));
    for (let i = 1; i < 2 * half; i += 1) {
      const copy = text.cloneNode(true);
      copy.setAttribute('aria-hidden', 'true');
      line.append(copy);
    }
    line.style.animationDuration = `${Math.round((half * width) / PIXELS_PER_SECOND)}s`;
  };
  const resized = new ResizeObserver(run);
  resized.observe(root);

  const draw = () => {
    if (!box.isConnected) return;
    titles = doc && pref('news_tv_on') ? tvTitles(doc) : [];
    const visible = titles.length > 0 && !quiet && !document.body.classList.contains('has-loop');
    if (!visible) {
      show(false);
      return;
    }
    const stale = staleSince(doc);
    const brief = html`${titles.map((n) => html`<span>${n.flaw ? alertTitle(n.flaw) : n.tech.title}<i>${n.flaw ? sourceName(n.flaw.source) : n.tech.source}</i></span>`)}
      ${stale ? html`<span>${t('alerts.tv_stale', { date: dateTime(stale) })}</span>` : ''}`;
    if (ticker !== String(brief)) {
      ticker = String(brief);
      render(box, html`<div class="top"><div class="kind"></div><div class="headline"></div></div>
        <div class="bottom"><div class="label">${t('alerts.tv_brief')}</div><div class="track"><div class="run"><div class="text">${brief}</div></div></div></div>`);
      at = -1;
      next();
    }
    show(true);
    run();
  };
  document.addEventListener('librepulse:loop', draw);

  return {
    async update(m) {
      quiet = m.frozen || Boolean(m.alarm);
      forget('news');
      doc = await loadNews();
      draw();
    },
    tick() {
      if (!box.hidden && titles.length > 1 && Date.now() - since >= pref('news_tv_seconds') * 1000) next();
    },
    stop() {
      document.removeEventListener('librepulse:loop', draw);
      resized.disconnect();
    },
  };
}
