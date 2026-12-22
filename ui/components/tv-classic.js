// tv-classic.js - « Classique », the TV mode of 2.10.1: five counters, one column per entity (ring of the active ports,
// every switch as a dot, sized so that all of them fit, or scrolling slowly when they cannot), the outages of the
// last 24 hours running along the bottom, and the alert window (tv-alerts.js). micasama - GPL-3.0-or-later

import { html, render } from '../core/html.js';
import { t } from '../core/i18n.js';
import { entityIcon } from '../core/icons.js';
import { entityIconName } from '../core/appearance.js';
import { offline } from './tv-model.js';
import { clock } from './tv-parts.js';
import { outagesOf, tvAlerts } from './tv-alerts.js';
import { outageToWatch } from './faceplate.js';

const SMALLEST = 0.6;          // smallest text scale of the switches before scrolling
const NARROWEST = 105;         // narrowest column of switches, in pixels
const ENTITY_WIDTH = 18;       // an entity is at least this wide and high, in em
const ENTITY_HEIGHT = 16;
const MAX_OUTAGES = 25;
const RUNS_FROM = 4;           // outages from which the band runs
const RING = 34;

const watchedOutages = (sw) => outagesOf(sw).filter(outageToWatch);
const errorsOf = (sw) => sw.findings.filter((f) => f.kind === 'errors').length;
const inAlert = (sw) => sw.health.state === 'critical';
const sum = (list, value) => list.reduce((n, item) => n + value(item), 0);
const share = (up, total) => (total ? Math.round((100 * up) / total) : 0);

function totals(switches) {
  return { up: sum(switches, (sw) => sw.ports_up), total: sum(switches, (sw) => sw.ports_total), errors: sum(switches, errorsOf),
    watch: sum(switches, (sw) => watchedOutages(sw).length), outages: sum(switches, (sw) => sw.outages_24h), down: switches.filter(offline).length,
    alerts: switches.filter((sw) => inAlert(sw) && !offline(sw)).length };
}

function counters(m, all) {
  const counter = (value, text, level = '', suffix = '') => html`<div class="tv-kpi ${level}"><b>${value}${suffix ? html`<small>${suffix}</small>` : ''}</b><span>${text}</span></div>`;
  return html`${counter(m.up, t('tv.classic.online'), all.down ? 'ko' : 'ok', `/${m.doc.switches.length}`)}
    ${counter(share(all.up, all.total), t('tv.classic.active', { up: all.up, total: all.total }), '', '%')}
    ${counter(all.errors, t('tv.classic.errors'), all.errors ? 'ko' : '')}
    ${counter(all.watch, t('tv.classic.watch', { count: all.outages }), all.watch ? 'av' : '')}
    ${counter(all.down, t('tv.classic.unreachable'), all.down ? 'ko' : 'ok')}`;
}

function entity(site, details, index, alerted) {
  const n = totals(site.switches);
  const length = 2 * Math.PI * RING;
  const active = share(n.up, n.total);
  const facts = [[n.down, 'ko', 'entity_unreachable'], [n.errors, 'ko', 'entity_errors'], [n.watch, 'av', 'entity_watch']].filter(([count]) => count);
  const level = (sw) => {
    if (!sw.reachable && !offline(sw)) return 'ignored';
    if (offline(sw) || inAlert(sw)) return 'ko blink';
    if (errorsOf(sw)) return 'ko';
    if (alerted.has(sw.device_id)) return 'av blink';
    return watchedOutages(sw).length ? 'av' : 'ok';
  };
  return html`<section class="tv-entity ${n.down || n.errors ? 'ko' : n.watch ? 'av' : 'ok'} delay-${Math.min(index, 9)}">
    <div class="tv-entity-head"><div class="tv-entity-icon">${entityIcon(entityIconName(details), 30)}</div><div class="tv-entity-name"><b>${site.name}</b><span>${details.full_name}</span></div>
      <svg class="tv-ring" viewBox="0 0 84 84"><circle cx="42" cy="42" r="${RING}" class="back"/><circle cx="42" cy="42" r="${RING}" class="value" stroke-dasharray="${((length * active) / 100).toFixed(1)} ${length.toFixed(1)}"/><text x="42" y="47">${active}%</text></svg></div>
    <div class="tv-entity-summary">${t('tv.classic.entity', { count: site.total, up: n.up, total: n.total })}${facts.map(([count, name, key]) => html` · <em class="${name}">${t(`tv.classic.${key}`, { count })}</em>`)}</div>
    <div class="tv-dots">${site.switches.map((sw) => html`<div class="tv-dot ${level(sw)}" title="${sw.model}"><i></i><span>${sw.name}<small>${t('tv.classic.ports', { up: sw.ports_up, total: sw.ports_total })}</small></span></div>`)}</div></section>`;
}

// « 14:05 » today, « hier 14:05 » the day before.
function hour(unix) {
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  const time = clock(unix * 1000);
  return new Date(unix * 1000).toDateString() === yesterday.toDateString() ? t('tv.classic.yesterday', { time }) : time;
}

// Outages to watch, the most recent first; the band loops when there are several.
function drawBand(band, switches) {
  const list = switches.flatMap((sw) => watchedOutages(sw).map((f) => ({ name: sw.name, f })))
    .sort((a, b) => (b.f.last_outage_at || 0) - (a.f.last_outage_at || 0) || b.f.outages_24h - a.f.outages_24h).slice(0, MAX_OUTAGES);
  const quiet = sum(switches, (sw) => outagesOf(sw).length);
  const items = list.map(({ name, f }) => html`<span class="${f.oper_status === 'up' ? '' : 'ko'}">${f.last_outage_at ? html`<em>${hour(f.last_outage_at)}</em>` : ''}${f.watch ? '⚠ ' : ''}<b>${name}</b> ${[f.port, t('tv.classic.outage', { count: f.outages_24h }), f.description, t(`tv.classic.${f.oper_status === 'up' ? 'back_up' : 'still_down'}`)].filter(Boolean).join(' · ')}</span>`);
  const runs = list.length >= RUNS_FROM;
  render(band, list.length ? html`${items}${runs ? items : ''}`
    : html`<span class="ok">${t('tv.classic.no_outage')}${quiet ? ` ${t('tv.classic.no_outage_desk', { count: quiet })}` : ''}</span>`);
  band.classList.toggle('runs', runs);
  band.style.setProperty('--seconds', `${list.length * 6}s`);
}

// Rows of entities: only one when the screen is wide enough (2.10.1), else as many as needed, smaller if they are too low.
function arrange(count, width, height, em) {
  for (let scale = 1; ; scale -= 0.05) {
    const each = Math.max(1, Math.floor(width / (ENTITY_WIDTH * em * scale + em)));
    const rows = Math.ceil(count / each);
    if (rows <= 1 || scale < SMALLEST || rows * ENTITY_HEIGHT * em * scale <= height) return { rows: Math.max(1, rows), scale: rows > 1 ? scale : 1 };
  }
}

// Shows every switch of an entity: from 1 to 4 columns, the largest text with which all fit. A name is cut only at its
// hyphens, anywhere if there is no other way.
function fitDots(box) {
  box.classList.remove('scroll', 'small', 'cut');
  const names = [...box.querySelectorAll('span')];
  const attempt = (columns, scale) => {
    box.style.gridTemplateColumns = `repeat(${columns}, minmax(0, 1fr))`;
    box.style.setProperty('--e', String(scale));
    box.classList.toggle('small', scale < 0.8);
    return box.scrollHeight <= box.clientHeight + 1 && names.every((name) => name.scrollWidth <= name.clientWidth + 1);
  };
  const most = Math.max(1, Math.min(4, Math.floor(box.clientWidth / NARROWEST)));
  for (const cut of [false, true]) {
    box.classList.toggle('cut', cut);
    let best = null;
    for (let columns = 1; columns <= most && best?.scale !== 1; columns += 1) {
      for (let step = 0; step <= 10; step += 1) {
        const scale = Math.round((1 - step * 0.04) * 100) / 100;
        if (scale <= (best?.scale || 0)) break;
        if (attempt(columns, scale)) best = { columns, scale };
        if (best?.columns === columns) break;
      }
    }
    if (best) {
      attempt(best.columns, best.scale);
      return;
    }
  }
  attempt(most, SMALLEST);
  box.classList.add('scroll');
}

// Slow way down then up again, about 25 pixels a second, with 3 seconds at each end. The position is kept with its
// decimals: on a zoomed screen, scrollTop is rounded and would not move.
function scroller(box) {
  let direction = 1;
  let pause = 3000;
  let position = 0;
  let last = performance.now();
  return () => {
    const elapsed = Math.min(200, performance.now() - last);
    last = performance.now();
    if (pause > 0) {
      pause -= elapsed;
      return;
    }
    const end = box.scrollHeight - box.clientHeight;
    position = Math.max(0, Math.min(end, position + direction * elapsed * 0.025));
    box.scrollTop = position;
    if (position === (direction > 0 ? end : 0)) {
      direction = -direction;
      pause = 3000;
    }
  };
}

export function classic(zone, { redrawFrame, query }) {
  let m = null;
  let scrolling = [];
  let second = null;
  let shown = '';        // switches with an alert when the columns were drawn
  render(zone, html`<div class="tv-kpis"></div><div class="tv-entities"></div>
    <div class="tv-bottom"><div class="tv-bottom-title">${t('tv.classic.outages_title')}</div><div class="tv-band-frame"><div class="tv-band"></div></div></div>`);
  const entities = zone.querySelector('.tv-entities');
  const alerts = tvAlerts(zone, { onChange: () => redrawFrame(), all: query.get('alerts') === 'all' });

  const fit = () => {
    entities.querySelectorAll('.tv-entity-name b').forEach((name) => {   // may run a little into the gap, else cut
      name.classList.remove('long');
      name.classList.toggle('long', name.scrollWidth > name.clientWidth + 12);
    });
    const boxes = [...entities.querySelectorAll('.tv-dots')];
    boxes.forEach(fitDots);
    scrolling = boxes.filter((box) => box.classList.contains('scroll')).map(scroller);
  };

  const drawEntities = () => {
    const alerted = new Set(alerts.running().map((a) => a.device));
    shown = [...alerted].join();
    const details = new Map(m.doc.entities.map((e) => [e.id, e]));
    const n = m.sites.length;
    entities.style.fontSize = '';
    const { rows, scale } = arrange(n, entities.clientWidth, entities.clientHeight, parseFloat(getComputedStyle(entities).fontSize));
    if (scale < 1) entities.style.fontSize = `${scale}em`;
    const each = Math.ceil(n / rows) || 1;
    const cut = Array.from({ length: rows }, (_, i) => m.sites.slice(i * each, (i + 1) * each));
    render(entities, html`${cut.map((row, i) => html`<div class="tv-entity-row">${row.map((site, j) => entity(site, details.get(site.id) || { id: null, name: site.name, full_name: '' }, i * each + j, alerted))}</div>`)}`);
    // a large entity gets more room, with a minimum for its heading
    entities.querySelectorAll('.tv-entity-row').forEach((row, i) => {
      row.style.gridTemplateColumns = cut[i].map((site) => `minmax(${rows > 1 ? 0 : `min(${ENTITY_WIDTH}em, 100%)`}, ${Math.max(1.6, Math.sqrt(site.total)).toFixed(2)}fr)`).join(' ');
    });
    requestAnimationFrame(fit);
    clearTimeout(second);
    second = setTimeout(fit, 1500);   // once the page is stable (fonts, entrance of the columns)
  };

  const timer = setInterval(() => scrolling.forEach((move) => move()), 40);

  return {
    // Weather of the network, in the header, in place of the number of switches online.
    header(next) {
      const n = totals(next.doc.switches);
      const running = alerts.running().length;
      if (n.down || running) {
        return { level: 'ko', title: n.down ? t('tv.classic.weather_unreachable', { count: n.down }) : t('tv.classic.weather_outages', { count: running }), note: t('tv.classic.weather_act') };
      }
      if (n.errors || n.watch || n.alerts) {   // a switch in alert (red below) was not told here in 2.10.1
        const facts = [[n.alerts, 'weather_alerts'], [n.errors, 'weather_errors'], [n.watch, 'weather_outage_ports']].filter(([count]) => count);
        return { level: 'av', title: t('tv.classic.weather_watch'), note: facts.map(([count, key]) => t(`tv.classic.${key}`, { count })).join(' · ') };
      }
      return { level: 'ok', title: t('tv.classic.weather_ok'), note: t('tv.classic.weather_ok_note') };
    },
    update(next, changed) {
      m = next;
      if (!m.frozen) alerts.update(m);
      if (changed) {
        render(zone.querySelector('.tv-kpis'), counters(m, totals(m.doc.switches)));
        drawBand(zone.querySelector('.tv-band'), m.doc.switches);
      }
      if (changed || shown !== [...new Set(alerts.running().map((a) => a.device))].join()) drawEntities();
    },
    tick: () => alerts.tick(),
    resized: () => m && drawEntities(),
    stop() {
      clearInterval(timer);
      clearTimeout(second);
      alerts.stop();
    },
  };
}
