// tv.js - TV mode (kiosk). The frame is the same for every layout: number of switches online, clock, freshness, a red
// banner when a switch has just gone offline (less than an hour), the screen dimmed when LibreNMS no longer refreshes
// the data (no run for more than 15 minutes). Under it, the layout chosen in « Paramètres > Mode TV » (3.0.4) or, for
// one screen, in its address (#/tv?layout=wall). Escape: leave.
// micasama - GPL-3.0-or-later
//
// A layout is a function that fills the zone it receives and returns { documents, update(model, changed), tick, resized,
// stop, alarmNote, header }: documents = what it reads besides switches.json; changed = new data since its last update;
// header(model) = its own state in the header, for a layout with its own alerts (no red banner then). It also receives
// { redrawFrame, query }: draws the header again, address of the screen.

import { html, render } from '../core/html.js';
import { t, language } from '../core/i18n.js';
import { load, loadOptional, forget, DataError } from '../core/data.js';
import { pref, setShared, TV_LAYOUTS } from '../core/prefs.js';
import { duration } from '../core/format.js';
import { pointsWithChoices } from '../core/alerts.js';
import { icon } from '../core/icons.js';
import { link } from '../core/router.js';
import { appTitle, applyAppearance, DEFAULT_LOGO } from '../core/appearance.js';
import { ago, model, noteReturns, since } from '../components/tv-model.js';
import { clock, stateText } from '../components/tv-parts.js';
import { sober } from '../components/tv-sober.js';
import { control } from '../components/tv-control.js';
import { liveMap } from '../components/tv-map.js';
import { wall } from '../components/tv-wall.js';
import { classic } from '../components/tv-classic.js';
import { tvRadio } from '../components/tv-radio.js';
import { tvNews } from '../components/tv-news.js';

const LAYOUTS = { sober, control, map: liveMap, wall, classic };

export async function show(main, route) {
  let docs = null;       // last documents read
  let layout = null;
  let layoutName = '';
  let drawn = null;      // time of the data last given to the layout
  const asked = route.query.get('layout');

  render(main, html`<div id="tv" class="tv">
    <div class="tv-top">
      <div class="tv-brand"><img class="tv-logo" id="tv-logo" alt=""><div><h1 class="tv-title" id="tv-title"></h1><p id="tv-date"></p></div></div>
      <div class="tv-weather ok" id="tv-weather"></div>
      <div class="tv-side"><div class="tv-radio" id="tv-radio" hidden></div><div class="tv-live" id="tv-live"><i></i><span>${t('tv.live')}</span></div></div>
      <div class="tv-time"><b id="tv-clock"></b><span id="tv-fresh"></span></div>
    </div>
    <div class="tv-banner" id="tv-banner" hidden></div>
    <div class="tv-zone" id="tv-zone"></div>
    <div class="tv-commands"><button type="button" data-tv="full">${icon('expand', 20)}${t('tv.full_screen')}</button><button type="button" data-tv="leave">${icon('leave', 20)}${t('tv.leave')}</button></div></div>`);
  applyAppearance();
  const $ = (id) => main.querySelector(`#${id}`);
  $('tv-logo').src = pref('logo') || DEFAULT_LOGO;   // the logo chosen in « Apparence », else the LibrePulse one

  const radio = tvRadio($('tv-radio'));
  const news = tvNews($('tv'), () => layout?.resized?.());

  const chosen = () => (TV_LAYOUTS.includes(asked) ? asked : pref('tv_layout'));
  const mount = () => {
    if (layout && layoutName === chosen()) return;
    layout?.stop?.();
    layoutName = chosen();
    const zone = document.createElement('div');   // a new one: the listeners of the former layout go with it
    zone.id = 'tv-zone';
    zone.className = `tv-zone tv-layout-${layoutName}`;
    $('tv-zone').replaceWith(zone);
    $('tv').dataset.layout = layoutName;
    layout = LAYOUTS[layoutName](zone, { redrawFrame: () => docs && drawFrame(model(docs)), query: route.query });
    drawn = null;
  };

  const drawFrame = (m) => {
    const { doc, frozen, alarm } = m;
    const age = duration(m.age);
    $('tv').classList.toggle('frozen', frozen);
    $('tv-title').textContent = appTitle(doc.organisation);
    const state = frozen ? { level: 'unknown', title: t('tv.unknown_state'), note: t('tv.no_reading_for', { duration: age }) }
      : layout.header?.(m) || { level: m.down.length ? 'ko' : 'ok', title: t('tv.online_count', { up: m.up, total: doc.switches.length }),
        note: stateText(m, t('tv.all_online')) };
    const weather = $('tv-weather');
    weather.className = `tv-weather ${state.level}`;
    render(weather, html`<div class="tv-weather-icon">${{ ok: '✓', unknown: '?' }[state.level] || '!'}</div><div><b>${state.title}</b><span>${state.note}</span></div>`);
    $('tv-live').className = `tv-live${frozen ? ' frozen' : ''}`;
    $('tv-live').lastChild.textContent = frozen ? t('tv.frozen') : t('tv.live');
    $('tv-fresh').className = frozen ? 'stale' : '';
    $('tv-fresh').textContent = frozen ? t('tv.stale_for', { duration: age }) : t('tv.fresh', { time: clock(doc.generated_at * 1000) });

    // banner: data frozen, else a switch that has just gone offline
    const banner = $('tv-banner');
    banner.hidden = !frozen && (!alarm || Boolean(layout.header));
    banner.className = `tv-banner ${frozen ? 'unknown' : 'ko'}`;
    if (frozen) {
      render(banner, html`<div class="tv-banner-icon">?</div><div><b>${t('tv.frozen_title', { duration: age })}</b><span>${t('tv.frozen_text')}</span></div>`);
    } else if (!banner.hidden) {
      const facts = [t('tv.alarm_text', { site: m.siteName(alarm), time: clock(since(alarm) * 1000), ago: ago(since(alarm)) }), layout.alarmNote?.()];
      render(banner, html`<div class="tv-banner-icon">!</div><div><b>${t('tv.alarm_title', { name: alarm.name })}</b><span>${facts.filter(Boolean).join(' · ')}</span></div>`);
    }
  };

  const draw = () => {
    const m = model(docs);
    drawFrame(m);
    const state = `${docs.doc.generated_at} ${m.frozen}`;
    layout.update(m, state !== drawn);
    radio.update(m);
    news.update(m);
    drawn = state;
  };

  const optional = async (name) => {
    if (!(layout.documents || []).includes(name)) return null;
    forget(name);
    return loadOptional(name);
  };

  const refresh = async () => {
    let next;
    try {
      forget('settings');
      const settings = await loadOptional('settings');   // the layout may have been changed from another computer
      if (settings) setShared(settings.values);
      if (!main.isConnected || !$('tv-zone')) return;
      mount();
      forget('switches');
      const [doc, links, traffic, accessPoints] = await Promise.all([load('switches'), ...['links', 'traffic', 'access_points'].map(optional)]);
      next = { doc, links, traffic, accessPoints: pointsWithChoices(accessPoints) };
    } catch (error) {
      if (!(error instanceof DataError) && !(error instanceof TypeError)) throw error;
      if (!$('tv-live')) return;
      $('tv-live').className = 'tv-live lost';
      $('tv-live').lastChild.textContent = t('tv.lost');
      return;
    }
    if (!main.isConnected || !$('tv-zone')) return;
    noteReturns(docs && docs.doc, next.doc);
    docs = next;
    draw();
  };

  const tick = () => {
    const now = new Date();
    $('tv-clock').textContent = clock(now.getTime(), true);
    $('tv-date').textContent = new Intl.DateTimeFormat(language(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(now);
    layout?.tick?.();
    if (docs) radio.tick();
    news.tick();
  };

  // the commands disappear with the mouse pointer after 3.5 s
  let calm = null;
  const moved = () => {
    $('tv').classList.remove('calm');
    clearTimeout(calm);
    calm = setTimeout(() => $('tv')?.classList.add('calm'), 3500);
  };
  const leave = () => {
    if (window.history.length > 1) window.history.back();
    else window.location.hash = link([]);
  };
  main.addEventListener('mousemove', moved);
  main.addEventListener('click', (event) => {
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
    resizing = setTimeout(() => layout?.resized?.(), 300);
  };
  window.addEventListener('resize', resized);

  let wakeLock = null;
  if (navigator.wakeLock) navigator.wakeLock.request('screen').then((w) => { wakeLock = w; }).catch(() => {});
  if (!document.fullscreenElement && document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(() => {});

  mount();
  tick();
  moved();
  await refresh();
  const timers = [setInterval(tick, 1000), setInterval(refresh, Math.max(15, Number(pref('tv_refresh_seconds')) || 30) * 1000)];
  return () => {
    timers.forEach(clearInterval);
    radio.stop();
    news.stop();
    layout?.stop?.();
    clearTimeout(calm);
    clearTimeout(resizing);
    document.removeEventListener('keydown', keys);
    window.removeEventListener('resize', resized);
    if (wakeLock) wakeLock.release().catch(() => {});
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  };
}
