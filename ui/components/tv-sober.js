// tv-sober.js - « Sobre », the TV mode of 3.0.3: a row of tiles, one per site; the switches offline on the left; on the
// right the switches of one site, each site in turn. The site of a switch that has just gone offline stays on screen.
// micasama - GPL-3.0-or-later

import { html, render } from '../core/html.js';
import { t } from '../core/i18n.js';
import { ago, offline, since } from './tv-model.js';
import { fitOffline, offlinePanel } from './tv-parts.js';

const ROTATE_MS = 12 * 1000;          // each site stays this long on screen
const SMALLEST = 0.6;                 // smallest text scale of the switches before scrolling

export function sober(zone) {
  let m = null;
  let current = 0;
  let shownAt = Date.now();
  let scroller = null;

  render(zone, html`<div class="tv-sites"></div>
    <div class="tv-main"><section class="tv-panel tv-offline"></section><section class="tv-panel tv-detail"></section></div>`);
  const [tiles, left, right] = ['.tv-sites', '.tv-offline', '.tv-detail'].map((s) => zone.querySelector(s));

  // The switches of a site: smaller text (more columns) until everything fits; otherwise a slow scroll.
  const fit = () => {
    clearInterval(scroller);
    fitOffline(zone);
    const box = zone.querySelector('.tv-switches');
    if (!box) return;
    box.classList.remove('scroll');
    box.scrollTop = 0;
    const attempt = (columns, scale) => {
      box.style.gridTemplateColumns = `repeat(${columns}, minmax(0, 1fr))`;
      box.style.setProperty('--e', String(scale));
      return box.scrollHeight <= box.clientHeight + 1;
    };
    for (let c = 3; c <= 6 && box.clientWidth / c >= 150; c += 1) {
      for (let e = 1; e >= SMALLEST - 1e-9; e = Math.round((e - 0.05) * 100) / 100) {
        if (attempt(c, e)) return;
      }
    }
    attempt(Math.max(3, Math.min(6, Math.floor(box.clientWidth / 150))), SMALLEST);
    box.classList.add('scroll');
    let direction = 1;
    let pause = 3000;
    let position = 0;
    let last = performance.now();
    scroller = setInterval(() => {
      const time = performance.now();
      const dt = Math.min(200, time - last);
      last = time;
      if (pause > 0) {
        pause -= dt;
        return;
      }
      const max = box.scrollHeight - box.clientHeight;
      position = Math.max(0, Math.min(max, position + direction * dt * 0.025));
      box.scrollTop = position;
      if ((direction > 0 && position >= max) || (direction < 0 && position <= 0)) {
        direction = -direction;
        pause = 3000;
      }
    }, 40);
  };

  const progress = () => {
    const bar = zone.querySelector('.tv-progress i');
    if (!bar) return;
    const done = Date.now() - shownAt;
    bar.style.width = `${Math.round(Math.min(1, done / ROTATE_MS) * 100)}%`;
    const next = zone.querySelector('[data-next]');
    next.textContent = t('tv.next', { site: next.dataset.next, seconds: Math.max(0, Math.ceil((ROTATE_MS - done) / 1000)) });
  };

  const draw = () => {
    if (m.alarm) current = Math.max(0, m.sites.findIndex((s) => s.switches.includes(m.alarm)));
    current %= Math.max(1, m.sites.length);
    render(tiles, html`${m.sites.map((s, i) => html`<div class="tv-site ${s.down.length ? 'ko' : 'ok'}${i === current ? ' current' : ''}" data-site="${i}" role="button" tabindex="0">
      <b class="tv-site-name">${s.name}</b><div class="tv-site-count"><strong>${s.up}</strong><small>/ ${s.total}</small></div>
      <div class="tv-site-bar"><i data-share="${Math.round((100 * s.up) / s.total)}"></i></div>
      <span>${s.down.length ? t('tv.offline_count', { count: s.down.length }) : t('tv.all_online_site')}</span></div>`)}`);
    tiles.querySelectorAll('.tv-site-bar i').forEach((bar) => { bar.style.width = `${bar.dataset.share}%`; });
    render(left, offlinePanel(m, t('tv.offline_help')));
    left.classList.toggle('quiet', !m.down.length);

    const site = m.sites[current];
    if (!site) {
      render(right, html``);
      return;
    }
    const next = m.sites.length > 1 && !m.alarm ? m.sites[(current + 1) % m.sites.length] : null;
    render(right, html`<div class="tv-panel-head"><h2>${t('tv.detail_title', { site: site.name })}</h2><span>${t('tv.detail_help', { count: site.total, up: site.up })}</span>
        ${m.alarm ? html`<em class="tv-tag ko">${t('tv.paused')}</em>` : site.down.length ? html`<em class="tv-tag ko">${t('tv.offline_count', { count: site.down.length })}</em>` : ''}</div>
      <div class="tv-switches">${[...site.switches].sort((a, b) => a.name.localeCompare(b.name)).map((sw) => {
        const state = offline(sw) ? 'ko' : sw.reachable ? 'ok' : 'ignored';
        return html`<div class="tv-switch ${state}" title="${sw.model}"><i></i><span>${sw.name}</span>${state === 'ko' ? html`<em>${since(sw) ? t('tv.offline_for', { duration: ago(since(sw)) }) : t('tv.offline_short')}</em>` : state === 'ignored' ? html`<em>${t('tv.ignored')}</em>` : ''}</div>`;
      })}</div>
      ${next ? html`<div class="tv-rotation"><div class="tv-progress"><i></i></div><span data-next="${next.name}"></span></div>` : ''}`);
    requestAnimationFrame(fit);
    progress();
  };

  const show = (index) => {
    current = index;
    shownAt = Date.now();
    draw();
  };
  zone.addEventListener('click', (event) => {   // a site chosen by hand: shown now, the rotation goes on from it
    const site = event.target.closest('[data-site]');
    if (site) show(Number(site.dataset.site));
  });

  return {
    alarmNote: () => t('tv.alarm_paused'),
    update(next) {
      m = next;
      draw();
    },
    tick() {
      if (!m || m.alarm) return;
      if (Date.now() - shownAt < ROTATE_MS) progress();
      else show(current + 1);
    },
    resized: fit,
    stop: () => clearInterval(scroller),
  };
}
