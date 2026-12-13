// app.js - entry point: preferences, language, page frame, views by address, new runs of the engine.
// micasama - GPL-3.0-or-later
//
// Native ES modules, no build step, no global variable. Each view is a module of views/ that exports
// show(main, route) and may return a function called when the view is left.

import { html, render } from './core/html.js';
import { loadLanguage, t, language } from './core/i18n.js';
import { loadPrefs, pref, setPref } from './core/prefs.js';
import { parseHash, link } from './core/router.js';
import { load, loadOptional, watchRuns, DataError } from './core/data.js';
import { icon } from './core/icons.js';
import { dateTime, relative } from './core/format.js';
import { errorBox, loading } from './components/ui.js';
import { loadSession } from './core/api.js';

const VIEWS = {
  '': () => import('./views/home.js'),
  switch: () => import('./views/switch.js'),
  search: () => import('./views/search.js'),
  map: () => import('./views/map.js'),
  'access-points': () => import('./views/access-points.js'),
  vlans: () => import('./views/vlans.js'),
  networks: () => import('./views/networks.js'),
  traffic: () => import('./views/traffic.js'),
  status: () => import('./views/status.js'),
  server: () => import('./views/server.js'),
  tv: () => import('./views/tv.js'),
  settings: () => import('./views/settings.js'),
};

const NAV = [
  ['', 'home', 'nav.home'],
  ['map', 'map', 'nav.map'],
  ['access-points', 'wifi', 'nav.access_points'],
  ['vlans', 'vlan', 'nav.vlans'],
  ['networks', 'network', 'nav.networks'],
  ['traffic', 'traffic', 'nav.traffic'],
];

let leaveView = null;
let drawing = 0;

function applyTheme() {
  const choice = pref('theme');
  const dark = choice === 'dark' || (choice === 'auto' && !window.matchMedia('(prefers-color-scheme: light)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
}

function frame() {
  const nav = NAV.map(([path, iconName, key]) => html`<a href="${link(path ? [path] : [])}" data-nav="${path}">${icon(iconName)}<span>${t(key)}</span></a>`);
  render(document.body, html`
    <a class="skip" href="#view">${t('nav.skip')}</a>
    <header class="app-header">
      <a class="brand" href="#/">${icon('switch', 20)}<span id="organisation">${t('app.name')}</span></a>
      <nav class="app-nav" aria-label="${t('nav.label')}">${nav}</nav>
      <form class="global-search" id="global-search" role="search">
        ${icon('search', 14)}<input name="q" type="search" autocomplete="off" placeholder="${t('search.placeholder')}" aria-label="${t('search.label')}">
      </form>
      <div class="header-tools">
        <a href="${link(['status'])}" class="tool status-link" id="status-link" data-nav="status" title="${t('nav.status')}">${icon('status')}<span class="dot" id="status-dot"></span></a>
        <a href="${link(['server'])}" class="tool" data-nav="server" title="${t('nav.server')}">${icon('server')}</a>
        <a href="${link(['tv'])}" class="tool" data-nav="tv" title="${t('nav.tv')}">${icon('tv')}</a>
        <a href="${link(['settings'])}" class="tool" data-nav="settings" title="${t('nav.settings')}">${icon('settings')}</a>
        <button type="button" class="tool" data-action="theme" title="${t('settings.theme')}">${icon('moon')}</button>
        <button type="button" class="tool lang" data-action="language" title="${t('settings.language')}">${language() === 'fr' ? 'EN' : 'FR'}</button>
      </div>
    </header>
    <main id="view" tabindex="-1"></main>
    <footer class="app-footer" id="footer"></footer>`);

  document.getElementById('global-search').addEventListener('submit', (event) => {
    event.preventDefault();
    const q = new FormData(event.target).get('q').trim();
    if (q) window.location.hash = link(['search'], { q });
  });
  document.querySelector('.header-tools').addEventListener('click', async (event) => {
    const button = event.target.closest('button[data-action]');
    if (!button) return;
    if (button.dataset.action === 'theme') {
      setPref('theme', document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
      applyTheme();
    } else if (button.dataset.action === 'language') {
      setPref('language', language() === 'fr' ? 'en' : 'fr');
      await start();
    }
  });
}

async function updateFrame() {
  const footer = document.getElementById('footer');
  try {
    const [switches, meta] = await Promise.all([load('switches'), loadOptional('meta')]);
    document.getElementById('organisation').textContent = switches.organisation || t('app.name');
    document.title = `${switches.organisation || t('app.name')} · ${t('app.name')}`;
    const counts = meta ? meta.anomalies : null;
    const level = !meta ? 'muted'
      : meta.librenms.schema_status === 'blocking' || counts.fatal ? 'critical'
        : counts.error || meta.librenms.schema_status === 'degraded' ? 'warning' : 'ok';
    document.getElementById('status-dot').className = `dot dot-${level}`;
    render(footer, html`<span>${t('footer.data', { date: dateTime(switches.generated_at), ago: relative(switches.generated_at) })}</span>
      ${meta ? html`<span>${meta.generator.name} ${meta.generator.version}</span>` : ''}
      <span>${t('footer.contract', { version: switches.contract_version })}</span>`);
  } catch (error) {
    if (!(error instanceof DataError)) throw error;
    render(footer, html`<span>${t('footer.no_data')}</span>`);
  }
}

function markNav(parts) {
  const current = parts[0] || '';
  document.querySelectorAll('[data-nav]').forEach((a) => {
    if (a.dataset.nav === current) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
}

async function draw({ keepScroll = false } = {}) {
  const route = parseHash();
  const name = route.parts[0] || '';
  const old = document.getElementById('view');
  const main = old.cloneNode(false);   // a fresh element: listeners of the previous view go with the old one
  old.replaceWith(main);
  const ticket = ++drawing;
  const scroll = window.scrollY;
  if (leaveView) leaveView();
  leaveView = null;
  document.body.classList.toggle('tv-mode', name === 'tv');
  markNav(route.parts);
  if (keepScroll) main.append(...old.childNodes);   // old content stays visible until the new one is ready
  else render(main, loading());
  const loader = VIEWS[name];
  if (!loader) {
    render(main, html`<div class="error-box"><strong>${t('errors.no_view')}</strong> <a href="#/">${t('nav.home')}</a></div>`);
    return;
  }
  try {
    const view = await loader();
    if (ticket !== drawing) return;
    const leave = await view.show(main, route);
    if (ticket !== drawing) {
      if (typeof leave === 'function') leave();
      return;
    }
    leaveView = typeof leave === 'function' ? leave : null;
    if (keepScroll) window.scrollTo(0, scroll);
  } catch (error) {
    if (ticket === drawing) render(main, errorBox(error));
  }
}

let stopWatching = null;

async function start() {
  loadPrefs();
  applyTheme();
  await Promise.all([loadLanguage(pref('language')), loadSession()]);
  frame();
  updateFrame();
  await draw();
  if (stopWatching) stopWatching();
  stopWatching = watchRuns(Number(pref('refresh_seconds')) || 60, () => {
    updateFrame();
    draw({ keepScroll: true });
  });
}

window.addEventListener('hashchange', () => draw());
window.matchMedia('(prefers-color-scheme: light)').addEventListener('change', applyTheme);
document.addEventListener('supervision:preferences', () => start());
start();
