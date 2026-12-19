// tv.js - TV mode (kiosk), redrawn in 3.0.3 (choice 2 + 3a + 3b): only whether each switch answers or not. On top the
// number of switches online; a row of tiles, one per site (entity); on the left the switches offline, always shown
// whatever the site on screen; on the right the switches of one site, each site in turn. A switch that has just gone
// offline (less than an hour) puts a red banner on top and keeps its site on screen while it is offline (3a). Data
// that LibreNMS no longer refreshes (no run for more than 15 minutes) is said, the screen dimmed, rather than shown
// as the present (3b). Errors and outages of ports are left to the normal page. Escape: leave.
// micasama - GPL-3.0-or-later

import { html, render } from '../core/html.js';
import { t, language } from '../core/i18n.js';
import { load, forget, DataError } from '../core/data.js';
import { pref } from '../core/prefs.js';
import { duration } from '../core/format.js';
import { isIgnored } from '../core/choices.js';
import { link } from '../core/router.js';
import { appTitle, applyAppearance } from '../core/appearance.js';

const ROTATE_MS = 12 * 1000;          // each site stays this long on screen
const NEW_OFFLINE_S = 60 * 60;        // a switch offline for less than this is « new »: banner, its site kept on screen
const FROZEN_S = 15 * 60;             // no run of the engine for longer than this: the data is frozen
const SMALLEST = 0.6;                 // smallest text scale of the switches before scrolling
const clock = (ms, seconds = false) => new Intl.DateTimeFormat(language(), { hour: '2-digit', minute: '2-digit', ...(seconds ? { second: '2-digit' } : {}) }).format(new Date(ms));
const offline = (sw) => !sw.reachable && !isIgnored(sw);
const since = (sw) => sw.last_polled_at || null;   // last successful reading: the switch went offline after it
const ago = (unix) => duration(Math.max(60, Math.round(Date.now() / 1000 - unix)));

export async function show(main) {
  const tv = { doc: null, site: 0, siteSince: Date.now(), timers: [], scrollers: [] };

  render(main, html`<div id="tv" class="tv tv3">
    <div class="tv-top">
      <div class="tv-brand"><img class="tv-logo" id="tv-logo" alt=""><div><h1 class="tv-title" id="tv-title"></h1><p id="tv-date"></p></div></div>
      <div class="tv-weather ok" id="tv-weather"></div>
      <div class="tv-live" id="tv-live"><i></i><span>${t('tv.live')}</span></div>
      <div class="tv-time"><b id="tv-clock"></b><span id="tv-fresh"></span></div>
    </div>
    <div class="tv-banner" id="tv-banner" hidden></div>
    <div class="tv-sites" id="tv-sites"></div>
    <div class="tv-main">
      <section class="tv-panel tv-offline" id="tv-offline"></section>
      <section class="tv-panel tv-detail" id="tv-detail"></section>
    </div>
    <div class="tv-commands"><button type="button" data-tv="full">${t('tv.full_screen')}</button><button type="button" data-tv="leave">${t('tv.leave')}</button></div></div>`);
  applyAppearance();
  const $ = (id) => main.querySelector(`#${id}`);
  $('tv-logo').src = pref('logo') || 'img/logo.svg';   // the logo chosen in « Apparence », else the LibrePulse one

  const sites = (doc) => doc.entities.filter((e) => doc.switches.some((sw) => sw.entity === e.id))
    .concat(doc.switches.some((sw) => !doc.entities.some((e) => e.id === sw.entity)) ? [{ id: null, name: t('home.other_entity') }] : []);
  const members = (doc, site) => doc.switches.filter((sw) => (site.id === null ? !doc.entities.some((e) => e.id === sw.entity) : sw.entity === site.id));
  const siteName = (doc, sw) => (doc.entities.find((e) => e.id === sw.entity) || { name: sw.entity || '' }).name;
  const frozenFor = (doc) => Math.max(0, Date.now() / 1000 - doc.generated_at);

  // The switches of a site: smaller text (more columns) until everything fits; otherwise a slow scroll.
  const fit = () => {
    tv.scrollers.forEach(clearInterval);
    tv.scrollers = [];
    const zone = main.querySelector('.tv-switches');
    if (!zone) return;
    zone.classList.remove('scroll');
    zone.scrollTop = 0;
    const fits = () => zone.scrollHeight <= zone.clientHeight + 1;
    const attempt = (columns, scale) => {
      zone.style.gridTemplateColumns = `repeat(${columns}, minmax(0, 1fr))`;
      zone.style.setProperty('--e', String(scale));
      return fits();
    };
    for (let c = 3; c <= 6 && zone.clientWidth / c >= 150; c += 1) {
      for (let e = 1; e >= SMALLEST - 1e-9; e = Math.round((e - 0.05) * 100) / 100) {
        if (attempt(c, e)) return;
      }
    }
    attempt(Math.max(3, Math.min(6, Math.floor(zone.clientWidth / 150))), SMALLEST);
    zone.classList.add('scroll');
    let direction = 1;
    let pause = 3000;
    let position = 0;
    let last = performance.now();
    tv.scrollers.push(setInterval(() => {
      const now = performance.now();
      const dt = Math.min(200, now - last);
      last = now;
      if (pause > 0) {
        pause -= dt;
        return;
      }
      const max = zone.scrollHeight - zone.clientHeight;
      position = Math.max(0, Math.min(max, position + direction * dt * 0.025));
      zone.scrollTop = position;
      if ((direction > 0 && position >= max) || (direction < 0 && position <= 0)) {
        direction = -direction;
        pause = 3000;
      }
    }, 40));
  };

  // the newest switch offline for less than an hour (3a): its site stays on screen
  const newest = (doc) => doc.switches.filter((sw) => offline(sw) && since(sw) && Date.now() / 1000 - since(sw) < NEW_OFFLINE_S)
    .sort((a, b) => since(b) - since(a))[0] || null;

  const draw = () => {
    const doc = tv.doc;
    if (!doc) return;
    const S = doc.switches;
    const down = S.filter(offline);
    const online = S.filter((sw) => sw.reachable).length;
    const frozen = frozenFor(doc) > FROZEN_S;
    const list = sites(doc);
    const alarm = frozen ? null : newest(doc);
    if (alarm) tv.site = Math.max(0, list.findIndex((s) => s.id === alarm.entity));
    tv.site %= Math.max(1, list.length);
    const site = list[tv.site] || null;
    $('tv').classList.toggle('frozen', frozen);
    $('tv-title').textContent = appTitle(doc.organisation);

    // global state
    const weather = $('tv-weather');
    weather.className = `tv-weather ${frozen ? 'unknown' : down.length ? 'ko' : 'ok'}`;
    render(weather, frozen
      ? html`<div class="tv-weather-icon">?</div><div><b>${t('tv.unknown_state')}</b><span>${t('tv.no_reading_for', { duration: duration(frozenFor(doc)) })}</span></div>`
      : html`<div class="tv-weather-icon">${down.length ? '!' : '✓'}</div><div><b>${t('tv.online_count', { up: online, total: S.length })}</b><span>${down.length ? t('tv.offline_count', { count: down.length }) : t('tv.all_online')}</span></div>`);
    $('tv-live').classList.toggle('frozen', frozen);
    $('tv-live').lastChild.textContent = frozen ? t('tv.frozen') : t('tv.live');
    const fresh = $('tv-fresh');
    fresh.className = frozen ? 'stale' : '';
    fresh.textContent = frozen ? t('tv.stale_for', { duration: duration(frozenFor(doc)) }) : t('tv.fresh', { time: clock(doc.generated_at * 1000) });

    // banner: data frozen (3b), else a switch that has just gone offline (3a)
    const banner = $('tv-banner');
    banner.hidden = !frozen && !alarm;
    banner.className = `tv-banner ${frozen ? 'unknown' : 'ko'}`;
    if (frozen) {
      render(banner, html`<div class="tv-banner-icon">?</div><div><b>${t('tv.frozen_title', { duration: duration(frozenFor(doc)) })}</b><span>${t('tv.frozen_text')}</span></div>`);
    } else if (alarm) {
      render(banner, html`<div class="tv-banner-icon">!</div><div><b>${t('tv.alarm_title', { name: alarm.name })}</b><span>${t('tv.alarm_text', { site: siteName(doc, alarm), time: clock(since(alarm) * 1000), ago: ago(since(alarm)) })}</span></div>`);
    }

    // one tile per site
    render($('tv-sites'), html`${list.map((s, i) => {
      const L = members(doc, s);
      const k = L.filter(offline).length;
      const up = L.filter((sw) => sw.reachable).length;
      return html`<div class="tv-site ${k ? 'ko' : 'ok'}${i === tv.site ? ' current' : ''}" data-site="${i}" role="button" tabindex="0">
        <b class="tv-site-name">${s.name}</b><div class="tv-site-count"><strong>${up}</strong><small>/ ${L.length}</small></div>
        <div class="tv-site-bar"><i data-share="${L.length ? Math.round((100 * up) / L.length) : 0}"></i></div>
        <span>${k ? t('tv.offline_count', { count: k }) : t('tv.all_online_site')}</span></div>`;
    })}`);
    main.querySelectorAll('.tv-site-bar i').forEach((bar) => { bar.style.width = `${bar.dataset.share}%`; });

    // switches offline, always shown
    const offlineList = down.slice().sort((a, b) => (since(b) || 0) - (since(a) || 0));
    render($('tv-offline'), html`<div class="tv-panel-head"><h2>${t('tv.offline_title')}</h2><span>${t('tv.offline_help')}</span>${offlineList.length ? html`<em class="tv-count">${offlineList.length}</em>` : ''}</div>
      ${offlineList.length ? html`<div class="tv-offline-list">${offlineList.map((sw) => html`<a class="tv-down" href="${link(['switch', sw.device_id])}" target="_blank" rel="noopener">
        <span class="tv-down-icon">!</span><div class="tv-down-name"><b>${sw.name}</b><span>${siteName(doc, sw)}</span></div>
        <div class="tv-down-time">${since(sw) ? html`<b>${ago(since(sw))}</b><span>${t('tv.since', { time: clock(since(sw) * 1000) })}</span>` : html`<b>${t('tv.offline_short')}</b>`}</div></a>`)}</div>`
    : html`<div class="tv-all-ok"><span>✓</span>${t('tv.nothing_offline')}</div>`}`);
    $('tv-offline').classList.toggle('quiet', !offlineList.length);

    // the site on screen
    if (!site) {
      render($('tv-detail'), html``);
      return;
    }
    const L = members(doc, site).slice().sort((a, b) => a.name.localeCompare(b.name));
    const k = L.filter(offline).length;
    const next = list.length > 1 ? list[(tv.site + 1) % list.length] : null;
    render($('tv-detail'), html`<div class="tv-panel-head"><h2>${t('tv.detail_title', { site: site.name })}</h2><span>${t('tv.detail_help', { count: L.length, up: L.filter((sw) => sw.reachable).length })}</span>
        ${alarm ? html`<em class="tv-tag ko">${t('tv.paused')}</em>` : k ? html`<em class="tv-tag ko">${t('tv.offline_count', { count: k })}</em>` : ''}</div>
      <div class="tv-switches">${L.map((sw) => {
        const state = offline(sw) ? 'ko' : sw.reachable ? 'ok' : 'ignored';
        return html`<div class="tv-switch ${state}" title="${sw.model}"><i></i><span>${sw.name}</span>${state === 'ko' ? html`<em>${since(sw) ? t('tv.offline_for', { duration: ago(since(sw)) }) : t('tv.offline_short')}</em>` : state === 'ignored' ? html`<em>${t('tv.ignored')}</em>` : ''}</div>`;
      })}</div>
      ${next && !alarm ? html`<div class="tv-rotation"><div class="tv-progress"><i id="tv-progress"></i></div><span id="tv-next" data-next="${next.name}"></span></div>` : ''}`);
    requestAnimationFrame(fit);
    progress();
  };

  const progress = () => {
    const bar = main.querySelector('#tv-progress');
    if (!bar) return;
    const done = Math.min(1, (Date.now() - tv.siteSince) / ROTATE_MS);
    bar.style.width = `${Math.round(done * 100)}%`;
    const next = main.querySelector('#tv-next');
    next.textContent = t('tv.next', { site: next.dataset.next, seconds: Math.max(0, Math.ceil((ROTATE_MS - (Date.now() - tv.siteSince)) / 1000)) });
  };

  const rotate = () => {
    if (!tv.doc || (newest(tv.doc) && frozenFor(tv.doc) <= FROZEN_S)) return;   // paused on the site of a new offline switch
    if (Date.now() - tv.siteSince < ROTATE_MS) {
      progress();
      return;
    }
    tv.site += 1;
    tv.siteSince = Date.now();
    draw();
  };

  const refresh = async () => {
    let doc;
    try {
      forget('switches');
      doc = await load('switches');
    } catch (error) {
      if (!(error instanceof DataError) && !(error instanceof TypeError)) throw error;
      $('tv-live').classList.add('lost');
      $('tv-live').lastChild.textContent = t('tv.lost');
      return;
    }
    if (!main.isConnected) return;
    $('tv-live').classList.remove('lost');
    tv.doc = doc;
    draw();
  };

  const tick = () => {
    const now = new Date();
    $('tv-clock').textContent = clock(now.getTime(), true);
    $('tv-date').textContent = new Intl.DateTimeFormat(language(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(now);
    rotate();
  };

  // the commands disappear with the mouse pointer after 3.5 s
  let still = null;
  const moved = () => {
    $('tv').classList.remove('calm');
    clearTimeout(still);
    still = setTimeout(() => $('tv').classList.add('calm'), 3500);
  };
  const leave = () => {
    if (window.history.length > 1) window.history.back();
    else window.location.hash = link([]);
  };
  main.addEventListener('mousemove', moved);
  main.addEventListener('click', (event) => {
    const site = event.target.closest('[data-site]');
    if (site) {   // a site chosen by hand: shown now, the rotation goes on from it
      tv.site = Number(site.dataset.site);
      tv.siteSince = Date.now();
      draw();
      return;
    }
    const command = event.target.closest('[data-tv]');
    if (!command) return;
    if (command.dataset.tv === 'leave') leave();
    if (command.dataset.tv === 'full' && document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(() => {});
  });
  const keys = (event) => {
    if (event.key === 'Escape' && !document.fullscreenElement) leave();
  };
  document.addEventListener('keydown', keys);
  let resizing = null;
  const resized = () => {
    clearTimeout(resizing);
    resizing = setTimeout(fit, 300);
  };
  window.addEventListener('resize', resized);

  let wakeLock = null;
  if (navigator.wakeLock) navigator.wakeLock.request('screen').then((w) => { wakeLock = w; }).catch(() => {});
  if (!document.fullscreenElement && document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(() => {});

  tick();
  moved();
  await refresh();
  tv.timers.push(setInterval(tick, 1000));
  tv.timers.push(setInterval(refresh, Math.max(15, Number(pref('tv_refresh_seconds')) || 30) * 1000));
  return () => {
    tv.timers.forEach((id) => { clearInterval(id); clearTimeout(id); });
    tv.scrollers.forEach(clearInterval);
    clearTimeout(still);
    clearTimeout(resizing);
    document.removeEventListener('keydown', keys);
    window.removeEventListener('resize', resized);
    if (wakeLock) wakeLock.release().catch(() => {});
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  };
}
