// tv-alerts.js - alert window of the « Classique » layout of the TV mode, as in 2.10.1. A switch that becomes
// unreachable, or a new outage on a port to watch, opens a window; after 5 minutes it shrinks by itself into the
// « Alerts » box, where it can be opened again; the cross removes it for good. The browser keeps the alerts (TV
// reloaded). Key T: test alert. micasama - GPL-3.0-or-later

import { html, render } from '../core/html.js';
import { t, code } from '../core/i18n.js';
import { icon } from '../core/icons.js';
import { link } from '../core/router.js';
import { offline } from './tv-model.js';
import { clock } from './tv-parts.js';
import { outageToWatch } from './faceplate.js';
import { isPortIgnored } from '../core/choices.js';

const STORE = 'librepulse.tv.v1';
const SHRINK_MS = 5 * 60 * 1000;
const MEMORY_MS = 6 * 3600 * 1000;   // a former state older than this is not compared (TV switched off overnight)
const MAX_IN_BOX = 6;
const TEST = 'test:';

export const outagesOf = (sw) => sw.findings.filter((f) => f.kind === 'outages');

function readStore() {
  let saved = null;
  try {
    saved = JSON.parse(window.localStorage.getItem(STORE) || '{}');
  } catch (error) {
    if (!(error instanceof SyntaxError) && !(error instanceof DOMException)) throw error;
  }
  const listOf = (value) => (Array.isArray(value) ? value : []);
  const previous = saved?.previous;
  return {
    list: listOf(saved?.alerts).filter((a) => a && typeof a.id === 'string' && Number.isFinite(a.at)),
    dismissed: new Set(listOf(saved?.dismissed)),
    previous: Number.isFinite(previous?.t) && previous.e ? previous : null,
  };
}

// zone: where the window and the box go. onChange: called when the alerts change. all: alerts for every port.
export function tvAlerts(zone, { onChange, all = false }) {
  const kept = readStore();
  let { list, previous } = kept;
  const { dismissed } = kept;
  let m = null;          // last reading

  const popup = document.createElement('div');
  popup.className = 'tv-popup';
  popup.hidden = true;
  popup.setAttribute('role', 'alertdialog');
  popup.setAttribute('aria-live', 'assertive');
  render(popup, html`<div class="tv-popup-head"><i class="tv-siren"></i><b>${t('tv.classic.alarm')}</b><span></span><button type="button" data-alerts="shrink">${t('tv.classic.shrink')}</button></div><div class="tv-popup-list"></div>`);
  const box = document.createElement('div');
  box.className = 'tv-box';
  box.hidden = true;
  zone.append(popup, box);

  const save = () => {
    try {
      window.localStorage.setItem(STORE, JSON.stringify({ alerts: list.slice(-200), dismissed: [...dismissed].slice(-500), previous }));
    } catch (error) {
      if (!(error instanceof DOMException)) throw error;   // storage refused: the alerts last until the page is closed
    }
  };

  const countdowns = () => popup.querySelectorAll('[data-left]').forEach((element) => {
    const a = list.find((b) => b.id === element.dataset.left);
    if (!a) return;
    const left = Math.max(0, SHRINK_MS - (Date.now() - a.opened));
    element.textContent = t('tv.classic.shrinks_in', { left: `${Math.floor(left / 60000)}:${String(Math.floor((left % 60000) / 1000)).padStart(2, '0')}` });
  });

  const cross = (a) => html`<button type="button" class="tv-x" data-dismiss="${a.id}" title="${t('tv.classic.dismiss')}" aria-label="${t('tv.classic.dismiss')}">×</button>`;
  const card = (a) => html`<div class="tv-alert${a.restored ? ' ok' : ''}">
    <div class="tv-alert-icon">${icon(a.kind === 'switch' ? 'switch' : 'bolt', 30)}</div>
    <div class="tv-alert-text"><div class="tv-alert-title">${a.title} <span class="tv-badge ${a.restored ? 'ok' : 'ko'}">${a.restored ? t('tv.classic.restored') : t('tv.classic.running')}</span></div>
      <div class="tv-alert-where"><b>${a.name}</b>${a.port ? html` · ${t('tv.classic.port')} <b>${a.port}</b>` : ''} <span>${a.site || ''}</span></div>
      <div class="tv-alert-detail">${[a.reason, a.detail, a.count ? t('tv.classic.outages_day', { count: a.count }) : ''].filter(Boolean).join(' · ')}</div>
      <div class="tv-alert-time">${t('tv.classic.detected', { time: clock(a.at) })} · <span data-left="${a.id}"></span></div></div>
    <a class="tv-alert-open" href="${link(['switch', a.device], a.port_id ? { port: a.port_id } : {})}" target="_blank" rel="noopener" title="${t('tv.classic.open_switch')}">↗</a>${cross(a)}</div>`;

  const draw = () => {
    const open = list.filter((a) => !a.shrunk).reverse();
    const shrunk = list.filter((a) => a.shrunk).reverse();
    popup.hidden = !open.length;
    popup.querySelector('.tv-popup-head span').textContent = t('tv.classic.alarm_count', { count: open.length });
    render(popup.querySelector('.tv-popup-list'), html`${open.map(card)}`);
    box.hidden = !shrunk.length;
    render(box, html`<div class="tv-box-head"><b>${t('tv.classic.alerts')}</b><span class="tv-box-count">${shrunk.length}</span><button type="button" data-alerts="reopen">${t('tv.classic.reopen')}</button></div>
      <div class="tv-box-list">${shrunk.slice(0, MAX_IN_BOX).map((a) => html`<div class="tv-chip${a.restored ? ' ok' : ''}" data-reopen="${a.id}" title="${t('tv.classic.reopen')}"><i></i><span><b>${a.name}</b>${a.port ? ` · ${a.port}` : ''}</span><small>${clock(a.at)}</small>${cross(a)}</div>`)}
      ${shrunk.length > MAX_IN_BOX ? html`<div class="tv-box-more">${t('tv.classic.others', { count: shrunk.length - MAX_IN_BOX })}</div>` : ''}</div>`);
    countdowns();
  };

  const changed = () => {
    save();
    draw();
    onChange();
  };

  const raise = (alert) => {
    if (dismissed.has(alert.id) || list.some((a) => a.id === alert.id)) return;
    list.push({ ...alert, at: Date.now(), opened: Date.now(), shrunk: false, restored: false });
    popup.classList.remove('shake');
    void popup.offsetWidth;   // restarts the animation
    popup.classList.add('shake');
  };

  // Compared with the former reading: switch newly unreachable, new outage of a port; then what came back.
  const detect = () => {
    const { doc, siteName } = m;
    const at = Date.now();
    const before = previous && at - previous.t < MEMORY_MS ? previous.e : null;
    const state = {};
    doc.switches.forEach((sw) => {
      const common = { device: sw.device_id, name: sw.name, site: siteName(sw) };
      state[`sw:${sw.device_id}`] = sw.reachable ? 1 : 0;
      if (before?.[`sw:${sw.device_id}`] === 1 && offline(sw)) {
        raise({ ...common, id: `down:${sw.device_id}:${at}`, kind: 'switch', title: t('tv.classic.alert_switch'), detail: [sw.model, sw.hostname, sw.location].filter(Boolean).join(' · ') });
      }
      outagesOf(sw).forEach((f) => {
        const key = `port:${sw.device_id}:${f.port_id}`;
        const last = f.last_outage_at || 0;
        state[key] = [f.outages_24h, last];
        if (!before || isPortIgnored(f) || !(all || outageToWatch(f))) return;
        const [count, time] = before[key] || [0, 0];
        // the same number with a later time: an old outage has left the 24 hours, a new one has come
        const more = Math.max(f.outages_24h - count, last > time ? 1 : 0);
        if (more > 0) {
          raise({ ...common, id: `${key}:${last || f.outages_24h}`, kind: 'port', title: t('tv.classic.alert_port', { count: more }), port: f.port, port_id: f.port_id,
            reason: f.watch ? t('tv.classic.reason', { reason: code('watch', f.watch.reason) }) : '', detail: f.description || f.connected_to, count: f.outages_24h });
        }
      });
    });
    const switches = new Map(doc.switches.map((sw) => [sw.device_id, sw]));
    list = list.filter((a) => {
      const sw = switches.get(a.device);
      if (!sw) return false;   // no longer in LibreNMS
      if (a.kind === 'switch') a.restored = Boolean(sw.reachable);
      else if (a.id.startsWith(TEST)) a.restored = true;
      else {
        const f = outagesOf(sw).find((x) => x.port_id === a.port_id);
        if (!f) return false;   // its outages are more than 24 hours old: nothing more is known of it
        a.restored = f.oper_status === 'up';
      }
      return true;
    });
    previous = { t: at, e: state };
  };

  const open = (a) => Object.assign(a, { shrunk: false, opened: Date.now() });
  zone.addEventListener('click', (event) => {
    const button = event.target.closest('[data-dismiss], [data-reopen], [data-alerts]');
    if (!button) return;
    const { dismiss, reopen, alerts } = button.dataset;
    if (dismiss) {
      dismissed.add(dismiss);
      list = list.filter((a) => a.id !== dismiss);
    } else if (reopen) list.filter((a) => a.id === reopen).forEach(open);
    else if (alerts === 'reopen') list.filter((a) => a.shrunk).forEach(open);
    else list.forEach((a) => { a.shrunk = true; });
    changed();
  });
  const keys = (event) => {
    if (event.key.toLowerCase() !== 't' || event.ctrlKey || event.metaKey || event.altKey || !m?.doc.switches.length) return;
    const sw = m.doc.switches[0];
    raise({ id: `${TEST}${Date.now()}`, kind: 'port', title: t('tv.classic.alert_test'), device: sw.device_id, name: sw.name, site: m.siteName(sw), port: 'GE1/0/1', port_id: null, reason: '', detail: t('tv.classic.alert_test_detail'), count: 1 });
    changed();
  };
  document.addEventListener('keydown', keys);

  return {
    running: () => list.filter((a) => !a.restored),
    update(next) {
      m = next;
      detect();
      changed();
    },
    tick() {
      const old = list.filter((a) => !a.shrunk && Date.now() - a.opened >= SHRINK_MS);
      old.forEach((a) => { a.shrunk = true; });
      if (old.length) changed();
      else countdowns();
    },
    stop: () => document.removeEventListener('keydown', keys),
  };
}
