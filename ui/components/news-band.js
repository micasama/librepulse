// news-band.js - blue scrolling band « Alertes sécurité » under the header of the home page (3.1): alerts of CERT-FR in
// progress and exploited flaws of the brands seen here. It gives its place to the red band of a loop (loop-band.js,
// class « has-loop » of <body>). Movement paused under the pointer or the focus, none with reduced motion.
// micasama - GPL-3.0-or-later

import { html, render } from '../core/html.js';
import { t } from '../core/i18n.js';
import { icon } from '../core/icons.js';
import { number } from '../core/format.js';
import { pref, setPref } from '../core/prefs.js';
import { link } from '../core/router.js';
import { alertTitle, bandAlerts, brandOf, loadNews, newsDate, sourceName } from '../core/news.js';

const NOTE_SECONDS = 12;   // how long « bandeau masqué » says how to put the band back
const SPEEDS = { slow: 26, normal: 42, fast: 68 };   // pixels per second
const TECH_ITEMS = 5;
let band = null;
let drawn = '';
let resize = null;
let wanted = false;
let timer = null;

function flaw(doc, a) {
  const brand = brandOf(doc, a);
  return html`<span class="it"><a href="${link(['alerts'], { id: a.id })}">${alertTitle(a)}</a>${brand ? html`<i class="seen">${t('alerts.seen_short', { count: brand.devices, devices: number(brand.devices) })}</i>`
    : a.product ? html`<i class="seen">${t('alerts.followed_short')}</i>` : ''}${a.exploited ? html`<i>${t('alerts.exploited')}</i>` : ''}<em>${sourceName(a.source)} · ${newsDate(a.updated_at)}</em></span>`;
}
const tech = (n) => html`<span class="it"><a href="${n.url}" target="_blank" rel="noopener noreferrer">${n.title}</a><em>${n.source} · ${newsDate(n.published_at)}</em></span>`;

// Repeated until it fills the band twice, at the same speed whatever its length; goes on from where it was.
function run() {
  const track = band.querySelector('.news-track');
  const line = band.querySelector('.news-run');
  const first = line.firstElementChild;
  while (line.children.length > 1) line.lastElementChild.remove();
  const width = first.getBoundingClientRect().width;
  if (!width) return;   // hidden behind the red band: measured again when it comes back
  const half = Math.max(1, Math.ceil(track.clientWidth / width));
  for (let i = 1; i < 2 * half; i += 1) {
    const copy = first.cloneNode(true);
    copy.setAttribute('aria-hidden', 'true');
    copy.querySelectorAll('a').forEach((a) => { a.tabIndex = -1; });
    line.append(copy);
  }
  const seconds = Math.max(1, Math.round((half * width) / SPEEDS[pref('news_home_speed')]));
  line.style.animationDuration = `${seconds}s`;
  line.style.animationDelay = `-${(performance.now() / 1000) % seconds}s`;
}

function remove() {
  if (resize) resize.disconnect();
  resize = null;
  if (band) band.remove();
  band = null;
  drawn = '';
}

// « Masquer » turns off the switch « Page d'accueil » of the settings: the band is there, or it is off, nothing between.
// Before leaving, it says where to turn it on again.
function hide() {
  setPref('news_home_on', false);
  wanted = false;
  render(band, html`<p class="news-note" role="status">${t('alerts.hidden')}</p><div class="news-actions"><a href="${link(['settings', 'news'])}">${t('alerts.settings')}</a><button type="button">${t('alerts.put_back')}</button></div>`);
  drawn = '';
  if (resize) resize.disconnect();
  resize = null;
  band.querySelector('button').addEventListener('click', () => {
    setPref('news_home_on', true);
    showNewsBand(true);
  });
  timer = setTimeout(remove, NOTE_SECONDS * 1000);
}

// Draws the band on the home page (`home`), or takes it away. Called after each page, each run and each setting.
export async function showNewsBand(home) {
  wanted = home && pref('news_home_on');
  clearTimeout(timer);
  if (!wanted) {
    remove();
    return;
  }
  const doc = await loadNews();
  if (!wanted) return;   // another page meanwhile
  const alerts = doc ? bandAlerts(doc) : [];
  const news = doc && pref('news_home') === 'all' ? doc.tech.slice(0, TECH_ITEMS) : [];
  const header = document.querySelector('.app-header');
  if (!header || !(alerts.length + news.length)) {
    remove();
    return;
  }
  const content = html`<div class="news-label">${icon('shield', 17)}<span>${t(news.length ? 'alerts.band_all' : 'alerts.band')}</span></div>
    <div class="news-track"><div class="news-run"><div class="news-text">${alerts.map((a) => flaw(doc, a))}${news.map(tech)}</div></div></div>
    <div class="news-actions"><a href="${link(['alerts'])}">${t('alerts.see')} →</a><button type="button">${t('alerts.hide')}</button></div>`;
  if (!band) {
    band = document.createElement('section');
    band.className = 'news-band';
    band.setAttribute('aria-label', t('alerts.band'));
  }
  const text = `${pref('news_home_speed')} ${content}`;
  const changed = text !== drawn;
  if (changed) {
    drawn = text;
    render(band, content);
    band.querySelector('button').addEventListener('click', () => {
      hide();
    });
  }
  const loop = header.parentElement.querySelector(':scope > .lp-loop-band');   // the red band stays right under the header
  const before = loop || header;
  const moved = before.nextElementSibling !== band;
  if (moved) before.after(band);
  if (!resize) {
    resize = new ResizeObserver(() => {
      if (!band) return;
      band.style.top = `${header.getBoundingClientRect().height}px`;
      run();
    });
    resize.observe(header);
  }
  if (moved || changed) run();
}

document.addEventListener('librepulse:loop', () => {
  if (band && drawn) run();
});
