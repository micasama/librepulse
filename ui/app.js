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
import { errorBox, loading } from './components/ui.js';
import { loadSession, canRequest, request, ApiError } from './core/api.js';
import { setHeader, setHeaderDefaults, dataState } from './components/header.js';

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

let leaveView = null;
let drawing = 0;

function applyTheme() {
  const choice = pref('theme');
  const dark = choice === 'dark' || (choice === 'auto' && !window.matchMedia('(prefers-color-scheme: light)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
}

function frame() {
  render(document.body, html`
    <a class="skip" href="#view">${t('nav.skip')}</a>
    <header class="app-header">
      <a class="logo" href="#/" title="${t('nav.home')}">${icon('switch', 20)}</a>
      <div class="header-titles">
        <a class="header-back" id="header-back" href="#/" hidden>← ${t('switch.back')}</a>
        <h1 id="header-title">${t('app.name')}</h1><div class="subtitle" id="header-subtitle"></div>
      </div>
      <div class="header-right">
        <div class="header-status" id="header-status"></div>
        <a class="round info" id="status-link" href="${link(['status'])}" data-nav="status" title="${t('header.info')}">${icon('status', 17)}</a>
        <button type="button" class="round refresh" data-action="collect" title="${t('header.collect')}">${icon('refresh', 17)}</button>
        <a class="round settings" href="${link(['settings'])}" data-nav="settings" title="${t('nav.settings')}">${icon('settings', 17)}</a>
        <a class="tv-button" href="${link(['tv'])}" data-nav="tv" title="${t('header.tv')}"><i></i>${t('nav.tv')}</a>
        <button type="button" class="round theme" data-action="theme" title="${t('settings.theme')}">${icon('moon', 16)}</button>
        <button type="button" class="round lang" data-action="language" title="${t('settings.language')}">${language() === 'fr' ? 'EN' : 'FR'}</button>
      </div>
    </header>
    <main id="view" tabindex="-1"></main>
    <svg class="shared-defs" aria-hidden="true" focusable="false"><defs>
      <linearGradient id="bar-gradient" x1="0" x2="1" y1="0" y2="0"><stop class="stop-accent" offset="0"/><stop class="stop-accent2" offset="1"/></linearGradient>
      <linearGradient id="chassis-gradient" x1="0" y1="0" x2="0" y2="1"><stop class="chassis-a" offset="0"/><stop class="chassis-b" offset=".5"/><stop class="chassis-c" offset="1"/></linearGradient>
      <linearGradient id="chassis-sheen" x1="0" y1="0" x2="1" y2="0"><stop class="sheen-edge" offset="0"/><stop class="sheen-mid" offset=".5"/><stop class="sheen-edge" offset="1"/></linearGradient>
      <linearGradient id="cage-gradient" x1="0" y1="0" x2="0" y2="1"><stop class="cage-a" offset="0"/><stop class="cage-b" offset="1"/></linearGradient>
    </defs></svg>
    <footer class="app-footer" id="footer"></footer>`);

  document.querySelector('.header-right').addEventListener('click', async (event) => {
    const button = event.target.closest('button[data-action]');
    if (!button) return;
    if (button.dataset.action === 'theme') {
      setPref('theme', document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
      applyTheme();
    } else if (button.dataset.action === 'language') {
      setPref('language', language() === 'fr' ? 'en' : 'fr');
      await start();
    } else if (button.dataset.action === 'collect') {
      // Read LibreNMS now instead of waiting for the next run; the server page follows the request.
      if (canRequest()) {
        button.classList.add('busy');
        try {
          await request('collect');
        } catch (error) {
          if (!(error instanceof ApiError)) throw error;
        } finally {
          button.classList.remove('busy');
        }
      }
      window.location.hash = link(['server']);
    }
  });
}

function footer(version) {
  return html`<div>© micasama · <b>${t('app.name')}</b> ${version ? html`<span class="version">${version}</span>` : ''}
      · ${t('footer.from')} <a class="text-link" href="https://www.librenms.org/" target="_blank" rel="noopener noreferrer">LibreNMS</a></div>
    <nav><a href="${link(['server'])}" data-nav="server">${icon('server', 14)}${t('nav.server')}</a>
      <a href="https://github.com/micasama/librepulse" target="_blank" rel="noopener noreferrer">${icon('code', 14)}${t('footer.source')}</a>
      <a href="https://github.com/micasama/librepulse/blob/main/docs/GUIDE.md" target="_blank" rel="noopener noreferrer">${icon('book', 14)}${t('footer.guide')}</a></nav>`;
}

async function updateFrame() {
  const box = document.getElementById('footer');
  try {
    const [switches, meta] = await Promise.all([load('switches'), loadOptional('meta')]);
    const macRead = Math.max(0, ...switches.switches.map((s) => s.mac_table_read_at || 0));
    setHeaderDefaults({ title: switches.organisation || t('app.name'), status: dataState(switches.generated_at, macRead) });
    const counts = meta ? meta.anomalies : null;
    const level = !meta ? 'muted'
      : meta.librenms.schema_status === 'blocking' || counts.fatal ? 'critical'
        : counts.error || meta.librenms.schema_status === 'degraded' ? 'warning' : 'ok';
    document.getElementById('status-link').dataset.state = level;
    render(box, footer(meta ? meta.generator.version : ''));
  } catch (error) {
    if (!(error instanceof DataError)) throw error;
    render(box, footer(''));
    setHeaderDefaults({ status: html`${t('footer.no_data')}` });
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
  if (!keepScroll) setHeader({ back: name !== '' });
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
document.addEventListener('librepulse:preferences', () => start());
start();
