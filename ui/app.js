// app.js - entry point: preferences, language, page frame, views by address, new runs of the engine.
// micasama - GPL-3.0-or-later
//
// Native ES modules, no build step, no global variable. Each view is a module of views/ that exports
// show(main, route) and may return a function called when the view is left.

import { html, render } from './core/html.js';
import { loadLanguage, t, language } from './core/i18n.js';
import { loadPrefs, pref, setPref, setShared } from './core/prefs.js';
import { applyAppearance, appTitle, DEFAULT_LOGO } from './core/appearance.js';
import { parseHash, link } from './core/router.js';
import { load, loadOptional, forget, watchRuns, DataError } from './core/data.js';
import { icon } from './core/icons.js';
import { errorBox, loading } from './components/ui.js';
import { openAccount, flushAccount } from './core/account.js';
import { toast } from './components/toast.js';
import { loadSession, canRequest, canWrite, request, ApiError } from './core/api.js';
import { backLabel, setHeader, setHeaderDefaults, dataState, dataCompact } from './components/header.js';
import { librenmsBase, UI_URL } from './core/settings.js';
import { openSettings } from './components/settings-dialog.js';
import { addBackToTop } from './components/back-to-top.js';
import { applyDecor, decorChoices } from './components/decor.js';
import { showLoopBand } from './components/loop-band.js';
import { showNewsBand } from './components/news-band.js';
import { stopped } from './core/age.js';
import { loadNews, newerRelease } from './core/news.js';
import { drawLibrenmsButton, firewallButton, settingsButton, tvButton } from './components/header-buttons.js';

const RELOADED = 'librepulse.reloaded';   // time of the last automatic reload of this tab
const VIEWS = {
  '': () => import('./views/home.js'),
  switch: () => import('./views/switch.js'),
  loop: () => import('./views/loop.js'),
  search: () => import('./views/search.js'),
  map: () => import('./views/map.js'),
  'access-points': () => import('./views/equipment.js'),
  firewalls: () => import('./views/firewalls.js'),
  ups: () => import('./views/equipment.js'),
  equipment: () => import('./views/equipment.js'),
  copies: () => import('./views/copies.js'),
  parts: () => import('./views/parts.js'),
  vlans: () => import('./views/vlans.js'),
  networks: () => import('./views/networks.js'),
  traffic: () => import('./views/traffic.js'),
  health: () => import('./views/health.js'),
  alerts: () => import('./views/alerts.js'),
  status: () => import('./views/status.js'),
  server: () => import('./views/server.js'),
  tv: () => import('./views/tv.js'),
  settings: () => import('./views/settings.js'),
};

let leaveView = null;
let drawing = 0;
let headerSize = null;

function applyTheme() {
  const choice = pref('theme');
  const dark = choice === 'dark' || (choice === 'auto' && !window.matchMedia('(prefers-color-scheme: light)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
}

function frame() {
  render(document.body, html`
    <div class="background-picture" id="background-picture" hidden></div>
    <a class="skip" href="#view">${t('nav.skip')}</a>
    <header class="app-header">
      <a class="logo-custom" href="#/" title="${t('nav.home')}"><img class="custom-logo" alt="${t('settings.logo_alt')}" hidden></a>
      <a class="logo" href="#/" title="${t('nav.home')}"><img class="default-logo" src="${DEFAULT_LOGO}" alt="${t('app.name')}"></a>
      <div class="header-titles">
        <a class="back-link" id="header-back" href="#/" hidden>${backLabel(t('switch.back'))}</a>
        <h1 id="header-title">${t('app.name')}</h1><div class="subtitle" id="header-subtitle"></div>
      </div>
      <div class="header-side">
        <div class="header-right">
          <div class="header-state" id="header-state" tabindex="0">
            <span class="header-compact" id="header-compact"></span>
            <div class="header-status" id="header-status" role="tooltip"></div>
          </div>
          ${firewallButton()}
          ${tvButton()}
          <div class="header-menu-wrap">
            ${settingsButton()}
            <div class="header-menu" id="header-menu" role="menu" hidden>
              <button type="button" role="menuitem" data-action="settings">${icon('settings', 15)}<span>${t('header.settings')}</span></button>
              <div class="menu-row">${icon('moon', 15)}<span>${t('header.theme_label')}</span><span class="segmented">${['auto', 'light', 'dark'].map((v) => html`<button type="button" data-theme-choice="${v}" aria-pressed="${pref('theme') === v}">${t(`header.theme_${v}`)}</button>`)}</span></div>
              <div class="menu-row decor-row">${icon('sparkles', 15)}<span>${t('header.decor')}</span><span class="segmented">${decorChoices()}</span></div>
              <div class="menu-row"><b class="menu-lang">${language().toUpperCase()}</b><span>${t('settings.language')}</span><span class="segmented">${['fr', 'en'].map((v) => html`<button type="button" data-lang-choice="${v}" aria-pressed="${language() === v}">${v.toUpperCase()}</button>`)}</span></div>
              <button type="button" role="menuitem" data-action="collect" title="${t('header.collect')}">${icon('refresh', 15)}<span>${t('header.collect_short')}</span><em id="menu-polled"></em></button>
            </div>
          </div>
          <span class="librenms-slot" id="librenms-slot"></span>
        </div>
        <div class="header-actions" id="header-actions" hidden></div>
      </div>
    </header>
    <main id="view" tabindex="-1"></main>
    <svg class="shared-defs" aria-hidden="true" focusable="false"><defs>
      <linearGradient id="bar-gradient" x1="0" x2="1" y1="0" y2="0"><stop class="stop-accent" offset="0"/><stop class="stop-accent2" offset="1"/></linearGradient>
    </defs></svg>
    <footer class="app-footer" id="footer"></footer>`);
  drawLibrenmsButton(document.querySelector('.app-header'));
  addBackToTop();
  applyDecor();
  if (headerSize) headerSize.disconnect();
  headerSize = new ResizeObserver(([entry]) => {   // the titles of a long table stop under the header (table of the ports)
    document.documentElement.style.setProperty('--header-height', `${Math.floor(entry.target.getBoundingClientRect().height)}px`);
  });
  headerSize.observe(document.querySelector('.app-header'));

  const menu = document.getElementById('header-menu');
  const menuButton = document.querySelector('[data-action="menu"]');
  const showMenu = (open) => {
    menu.hidden = !open;
    menuButton.setAttribute('aria-expanded', String(open));
  };
  document.addEventListener('click', (event) => {
    if (!menu.hidden && !event.target.closest('.header-menu-wrap')) showMenu(false);
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !menu.hidden) {
      showMenu(false);
      menuButton.focus();
    }
  });

  document.querySelector('.header-right').addEventListener('click', async (event) => {
    const theme = event.target.closest('[data-theme-choice]');
    if (theme) {
      setPref('theme', theme.dataset.themeChoice);
      applyTheme();
      menu.querySelectorAll('[data-theme-choice]').forEach((b) => b.setAttribute('aria-pressed', String(b === theme)));
      return;
    }
    const decor = event.target.closest('[data-decor-choice]');
    if (decor) {
      setPref('decor', decor.dataset.decorChoice);
      applyDecor();
      menu.querySelectorAll('[data-decor-choice]').forEach((b) => b.setAttribute('aria-pressed', String(b === decor)));
      return;
    }
    const lang = event.target.closest('[data-lang-choice]');
    if (lang) {
      if (lang.dataset.langChoice !== language()) {
        setPref('language', lang.dataset.langChoice);
        await flushAccount();
        await start();
      }
      return;
    }
    const button = event.target.closest('button[data-action]');
    if (!button) return;
    if (button.dataset.action === 'menu') {
      showMenu(menu.hidden);
      return;
    }
    showMenu(false);
    if (button.dataset.action === 'settings') {
      openSettings();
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

// « Fait avec ❤ et Claude »: the heart is drawn as text (not as an emoji), so that it takes its colour.
function madeWith() {
  const [before, after] = t('footer.made', { heart: '\n' }).split('\n');
  return html`<span class="made">${before}<span class="love">❤\ufe0e</span>${after}</span>`;
}

// The pill next to the version: an administrator goes to the button that installs it, the others read what changes.
function updateLink(release) {
  const text = html`${icon('download', 12)}${t('footer.update', { version: release.version })}`;
  return canWrite() ? html`<a class="update" href="${link(['settings', 'update'])}" title="${t('footer.update_admin')}">${text}</a>`
    : html`<a class="update" href="${release.url}" target="_blank" rel="noopener noreferrer" title="${t('footer.update_help')}">${text}</a>`;
}

function footer(version, level = 'muted', release = null) {
  const base = librenmsBase();
  const librenms = base ? html`<a class="text-link" href="${base.href}">LibreNMS</a>` : html`<b>LibreNMS</b>`;
  return html`<div>© micasama · <b>${t('app.name')}</b> ${version ? html`<span class="version">${version}</span>` : ''}${release ? html` ${updateLink(release)}` : ''} · ${t('footer.from')} ${librenms} · ${madeWith()}</div>
    <nav><a href="${new URL('docs/index.html', UI_URL).href}">${icon('code', 14)}${t('footer.source')}</a>
      <a href="${new URL('docs/guide.html', UI_URL).href}">${icon('book', 14)}${t('footer.guide')}</a>
      <a href="${link(['health'])}" data-nav="health">${icon('pulse', 14)}${t('nav.health')}</a>
      <a href="${link(['alerts'])}" data-nav="alerts">${icon('shield', 14)}${t('nav.alerts')}</a>
      <a href="${link(['server'])}" data-nav="server">${icon('server', 14)}${t('nav.server')}</a>
      <a href="${link(['status'])}" class="status-link" id="status-link" data-nav="status" data-state="${level}" title="${t('header.info')}"><i class="state-dot"></i>${t('nav.status')}</a></nav>`;
}

async function updateFrame() {
  const box = document.getElementById('footer');
  try {
    const [switches, meta, news] = await Promise.all([load('switches'), loadOptional('meta'), loadNews()]);
    const readings = switches.switches.filter((s) => s.mac_table_read_at);
    const macRead = Math.max(0, ...readings.map((s) => s.mac_table_read_at));
    const first = Math.min(...readings.map((s) => s.mac_table_read_at));
    const oldest = readings.length ? { at: first, names: readings.filter((s) => s.mac_table_read_at === first).map((s) => s.name) } : null;
    setHeaderDefaults({ title: appTitle(switches.organisation), status: dataState(switches.generated_at, macRead, oldest),
      compact: dataCompact(switches.generated_at, stopped(switches).polled) });
    const polled = document.getElementById('menu-polled');
    if (polled && switches.generated_at) polled.textContent = t('header.read_at', { time: new Intl.DateTimeFormat(language(), { hour: '2-digit', minute: '2-digit' }).format(new Date(switches.generated_at * 1000)) });
    const counts = meta ? meta.anomalies : null;
    const level = !meta ? 'muted'
      : meta.librenms.schema_status === 'blocking' || counts.fatal ? 'critical'
        : counts.error || meta.librenms.schema_status === 'degraded' ? 'warning' : 'ok';
    const version = meta ? meta.generator.version : '';
    program = program || version;
    latest = version;
    render(box, footer(version, level, newerRelease(news, version)));
  } catch (error) {
    if (!(error instanceof DataError)) throw error;
    render(box, footer(''));
    setHeaderDefaults({ status: html`${t('footer.no_data')}`, compact: { level: 'muted', text: t('footer.no_data') } });
  }
}

function markNav(parts) {
  const current = parts[0] || '';
  document.querySelectorAll('[data-nav]').forEach((a) => {
    if (a.dataset.nav === current) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
}

// The script of a view. One that does not load, or not with the others, most often means that LibrePulse was updated since
// this page was opened: it is loaded again, once a minute at most, so that a real error is still shown.
async function loadView(loader) {
  try {
    return await loader();
  } catch (error) {
    const last = Number(window.sessionStorage.getItem(RELOADED)) || 0;
    if (Date.now() - last < 60000) throw error;
    window.sessionStorage.setItem(RELOADED, String(Date.now()));
    window.location.reload();
    return new Promise(() => {});   // nothing more is drawn: the page is leaving
  }
}

async function draw({ keepScroll = false } = {}) {
  const route = parseHash();
  const name = route.parts[0] || '';
  const old = document.getElementById('view');
  if (!old) return;   // the frame is not drawn yet: start() draws the view once it is
  const main = old.cloneNode(false);   // a fresh element: listeners of the previous view go with the old one
  old.replaceWith(main);
  const ticket = ++drawing;
  const scroll = window.scrollY;
  if (leaveView) leaveView();
  leaveView = null;
  document.body.classList.toggle('tv-mode', name === 'tv');
  showNewsBand(name === '');   // home page only
  if (name !== 'tv') showLoopBand();   // the TV mode has it under its own top line, once drawn
  applyAppearance();
  markNav(route.parts);
  if (!keepScroll) setHeader({ back: name !== '', status: '' });
  if (keepScroll) main.append(...old.childNodes);   // old content stays visible until the new one is ready
  else render(main, loading());
  const loader = VIEWS[name];
  if (!loader) {
    render(main, html`<div class="error-box"><strong>${t('errors.no_view')}</strong> <a href="#/">${t('nav.home')}</a></div>`);
    return;
  }
  try {
    const view = await loadView(loader);
    if (ticket !== drawing) return;
    const leave = await view.show(main, route);
    if (ticket !== drawing) {
      if (typeof leave === 'function') leave();
      return;
    }
    leaveView = typeof leave === 'function' ? leave : null;
    if (name === 'tv') showLoopBand();
    if (keepScroll) window.scrollTo(0, scroll);
  } catch (error) {
    if (ticket === drawing) render(main, errorBox(error));
  }
}

let stopWatching = null;
let program = '';   // version that wrote the first data read by this tab
let latest = '';    // and the last ones

// LibrePulse was updated while this tab was open: it still runs the old page, without the new functions, over new data.
// True when the page is loaded again. Not while someone types, has a window open, or shows the TV mode in full screen
// (the browser would leave it): the next run asks again, or « Paramètres » when it closes, since the update is asked there.
function renewed(version) {
  if (!program || !version || version === program) return false;
  const active = document.activeElement;
  if (document.querySelector('dialog[open]') || document.fullscreenElement || (active && active.matches('input, textarea, select'))) return false;
  window.location.reload();
  return true;
}

function watch() {
  if (stopWatching) stopWatching();
  stopWatching = watchRuns(Number(pref('refresh_seconds')) || 60, (meta) => {
    if (renewed(meta.generator.version)) return;
    updateFrame();
    draw({ keepScroll: true });
  });
}

// Common settings saved on the server by an administrator (« Enregistrement »), below those of this browser.
async function loadShared() {
  forget('settings');
  try {
    const doc = await loadOptional('settings');
    setShared(doc ? doc.values : {});
  } catch (error) {
    if (!(error instanceof DataError)) throw error;
    setShared({});
  }
}

// Address of this page, for « Retour à LibrePulse » of the « Code source » and « Guide » pages (ui/docs/back.js):
// as a LibreNMS plugin they are served from another folder than the page.
function notePageAddress() {
  try {
    window.localStorage.setItem('librepulse.page_url', window.location.origin + window.location.pathname);
  } catch (error) {
    if (!(error instanceof DOMException)) throw error;
  }
}

async function start() {
  notePageAddress();
  loadPrefs();
  await loadShared();
  applyTheme();
  const known = pref('language');
  const [session] = await Promise.all([loadSession(), loadLanguage(known)]);
  openAccount(session);   // its look and its dashboards, instead of those of this browser
  applyTheme();
  if (pref('language') !== known) await loadLanguage(pref('language'));
  frame();
  applyAppearance();
  updateFrame();
  await draw();
  watch();
}

window.addEventListener('hashchange', () => draw());
document.addEventListener('close', (event) => { if (event.target.matches('.settings-dialog')) renewed(latest); }, true);   // does not bubble
window.matchMedia('(prefers-color-scheme: light)').addEventListener('change', applyTheme);
document.addEventListener('librepulse:preferences', () => start());
document.addEventListener('librepulse:account', (event) => event.detail.state === 'failed' && toast(t('boards.not_saved'), 'warning', 8000));
// A setting changed in the « Paramètres » dialog: the frame and the view are drawn again, the dialog stays open.
document.addEventListener('librepulse:settings', (event) => {
  if (event.detail && event.detail.shared) loadShared().then(() => document.dispatchEvent(new CustomEvent('librepulse:settings')));
  applyAppearance();
  drawLibrenmsButton(document.querySelector('.app-header'));
  updateFrame();
  watch();
  draw({ keepScroll: true });
});
start();
