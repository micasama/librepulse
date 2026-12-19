// tv.js - TV mode (kiosk), as in 2.10.1: full screen, clock, « weather » of the network, counters, one column per
// entity (ring of the active ports, every switch as a coloured dot, sized so that all of them fit, or scrolling
// slowly when they cannot), and a band with the outages of the last 24 h. A new outage on a port to watch, or a
// switch that becomes unreachable, opens an alert window that shrinks by itself after 5 minutes into the « Alerts »
// box (it can be opened again); the cross removes it for good. Alerts are kept by the browser (TV reloaded).
// Key T: test alert. Escape: leave.
// micasama - GPL-3.0-or-later

import { html, render } from '../core/html.js';
import { t, code, language } from '../core/i18n.js';
import { load, forget, DataError } from '../core/data.js';
import { pref } from '../core/prefs.js';
import { duration } from '../core/format.js';
import { unreachableAlert } from '../core/choices.js';
import { link } from '../core/router.js';
import { entityIcon, icon } from '../core/icons.js';
import { outageToWatch } from '../components/faceplate.js';
import { entityIconName, appTitle, applyAppearance } from '../core/appearance.js';

const STORE = 'librepulse.tv.v1';
const SHRINK_MS = 5 * 60 * 1000;
const MEMORY_MS = 6 * 3600 * 1000;   // a previous state older than this is not compared (TV switched off overnight)
const SMALLEST = 0.6;                // smallest text scale of the switch dots before scrolling

const allOutages = (sw) => sw.findings.filter((f) => f.kind === 'outages');
const outagesOf = (sw) => allOutages(sw).filter(outageToWatch);   // ports to watch, as in 2.10.1
const errorsOf = (sw) => sw.findings.filter((f) => f.kind === 'errors').length;
const unreachable = unreachableAlert;   // an ignored test switch raises no alert (2.10.1)
const clock = (ms, seconds = false) => new Intl.DateTimeFormat(language(), { hour: '2-digit', minute: '2-digit', ...(seconds ? { second: '2-digit' } : {}) }).format(new Date(ms));

function readStore() {
  try {
    const saved = JSON.parse(window.localStorage.getItem(STORE) || '{}');
    return { alerts: saved.alerts || [], dismissed: new Set(saved.dismissed || []), previous: saved.previous || null };
  } catch (error) {
    if (error instanceof SyntaxError || error instanceof DOMException) return { alerts: [], dismissed: new Set(), previous: null };
    throw error;
  }
}

export async function show(main) {
  const tv = { doc: null, ...readStore(), timers: [], scrollers: [] };
  const save = () => {
    try {
      window.localStorage.setItem(STORE, JSON.stringify({ alerts: tv.alerts.slice(-200), dismissed: [...tv.dismissed].slice(-500), previous: tv.previous }));
    } catch (error) {
      if (!(error instanceof DOMException)) throw error;   // storage disabled: alerts last until the page is closed
    }
  };

  render(main, html`<div id="tv" class="tv">
    <div class="tv-top">
      <div class="tv-brand"><img class="tv-logo" id="tv-logo" alt=""><div><h1 class="tv-title" id="tv-title"></h1><p id="tv-date"></p></div></div>
      <div class="tv-weather ok" id="tv-weather"></div>
      <div class="tv-live" id="tv-live"><i></i><span>${t('tv.live')}</span></div>
      <div class="tv-time"><b id="tv-clock"></b><span id="tv-fresh"></span></div>
    </div>
    <div class="tv-kpis" id="tv-kpis"></div>
    <div class="tv-entities" id="tv-entities"></div>
    <div class="tv-bottom"><div class="tv-bottom-title">${t('tv.outages_title')}</div><div class="tv-band-frame"><div class="tv-band" id="tv-band"></div></div></div>
    <div class="tv-commands"><button type="button" data-tv="full">${t('tv.full_screen')}</button><button type="button" data-tv="leave">${t('tv.leave')}</button></div>
    <div class="tv-popup" id="tv-popup" hidden role="alertdialog" aria-live="assertive">
      <div class="tv-popup-head"><i class="tv-siren"></i><b>${t('tv.alarm')}</b><span id="tv-popup-count"></span><button type="button" data-tv="shrink">${t('tv.shrink')}</button></div>
      <div class="tv-popup-list" id="tv-popup-list"></div>
    </div>
    <div class="tv-box" id="tv-box" hidden>
      <div class="tv-box-head"><b>${t('tv.alerts')}</b><span class="tv-box-count" id="tv-box-count">0</span><button type="button" data-tv="reopen-all">${t('tv.reopen')}</button></div>
      <div class="tv-box-list" id="tv-box-list"></div>
    </div>
    <svg class="shared-defs" aria-hidden="true" focusable="false"><defs>
      <linearGradient id="tv-ring-gradient" x1="0" y1="0" x2="1" y2="1"><stop class="tv-stop-blue" offset="0"/><stop class="tv-stop-cyan" offset="1"/></linearGradient>
    </defs></svg></div>`);
  applyAppearance();
  const $ = (id) => main.querySelector(`#${id}`);
  $('tv-logo').src = pref('logo') || 'img/logo.svg';   // the logo chosen in « Apparence », else the LibrePulse one

  const alert = (a) => {
    if (tv.dismissed.has(a.id) || tv.alerts.some((b) => b.id === a.id)) return;
    tv.alerts.push({ ...a, at: Date.now(), opened: Date.now(), shrunk: false });
    const popup = $('tv-popup');
    popup.classList.remove('shake');
    void popup.offsetWidth;   // restart the animation
    popup.classList.add('shake');
  };

  // Compares with the previous reading: switch newly unreachable, new outage on a port to watch; then what came back.
  const detect = (doc) => {
    const state = {};
    doc.switches.forEach((sw) => {
      state[`sw:${sw.device_id}`] = sw.reachable ? 1 : 0;
      outagesOf(sw).forEach((f) => { state[`cp:${sw.device_id}:${f.port_id}`] = [f.outages_24h, f.oper_status]; });
    });
    const before = tv.previous;
    const now = Date.now();
    if (before && now - before.t < MEMORY_MS) {
      doc.switches.forEach((sw) => {
        if (before.e[`sw:${sw.device_id}`] === 1 && unreachable(sw)) {
          alert({ id: `down:${sw.device_id}:${now}`, kind: 'switch', title: t('tv.alert_switch'), device: sw.device_id, name: sw.name, entity: sw.entity,
            detail: [sw.model, sw.hostname, sw.location].filter(Boolean).join(' · ') });
        }
        outagesOf(sw).forEach((f) => {
          const old = before.e[`cp:${sw.device_id}:${f.port_id}`];
          const more = f.outages_24h - (old ? old[0] : 0);
          if (more > 0) {
            alert({ id: `cp:${sw.device_id}:${f.port_id}:${f.outages_24h}`, kind: 'port', title: t('tv.alert_port', { count: more }), device: sw.device_id, name: sw.name,
              entity: sw.entity, port: f.port, port_id: f.port_id, reason: f.watch ? t('tv.reason', { reason: code('watch', f.watch.reason) }) : '',
              detail: f.description || f.connected_to, count: f.outages_24h, state: f.oper_status });
          }
        });
      });
    }
    tv.alerts.forEach((a) => {
      const sw = doc.switches.find((s) => s.device_id === a.device);
      if (!sw) return;
      if (a.kind === 'switch') a.restored = Boolean(sw.reachable);
      else if (a.port_id) {
        const f = outagesOf(sw).find((x) => x.port_id === a.port_id);
        a.restored = (f ? f.oper_status : 'up') === 'up';
      }
    });
    tv.previous = { t: now, e: state };
    save();
  };

  const countdowns = () => {
    let changed = false;
    tv.alerts.forEach((a) => {
      if (!a.shrunk && Date.now() - a.opened >= SHRINK_MS) {
        a.shrunk = true;
        changed = true;
      }
    });
    if (changed) {
      save();
      drawAlerts();
    }
    main.querySelectorAll('[data-left]').forEach((element) => {
      const a = tv.alerts.find((b) => b.id === element.dataset.left);
      if (!a) return;
      const left = Math.max(0, SHRINK_MS - (Date.now() - a.opened));
      element.textContent = t('tv.shrinks_in', { left: `${Math.floor(left / 60000)}:${String(Math.floor((left % 60000) / 1000)).padStart(2, '0')}` });
    });
  };

  const weather = () => {
    const doc = tv.doc;
    if (!doc) return;
    const S = doc.switches;
    const down = S.filter(unreachable).length;
    const errors = S.reduce((n, sw) => n + errorsOf(sw), 0);
    const watch = S.reduce((n, sw) => n + outagesOf(sw).length, 0);
    const going = tv.alerts.filter((a) => !a.restored).length;
    const [level, text, detail] = down || going
      ? ['ko', down ? t('tv.weather_unreachable', { count: down }) : t('tv.weather_outages', { count: going }), t('tv.weather_act')]
      : errors || watch ? ['av', t('tv.weather_watch'), t('tv.weather_watch_detail', { errors, watch })] : ['ok', t('tv.weather_ok'), t('tv.weather_ok_detail')];
    const box = $('tv-weather');
    box.className = `tv-weather ${level}`;
    render(box, html`<div class="tv-weather-icon">${level === 'ok' ? '✓' : '!'}</div><div><b>${text}</b><span>${detail}</span></div>`);
    const age = (Date.now() / 1000 - doc.generated_at) / 60;
    const fresh = $('tv-fresh');
    fresh.className = age > 15 ? 'stale' : '';
    fresh.textContent = age > 15 ? t('tv.stale_for', { duration: duration(age * 60) }) : t('tv.fresh', { time: clock(doc.generated_at * 1000) });
  };

  function drawAlerts() {
    const open = tv.alerts.filter((a) => !a.shrunk);
    const shrunk = tv.alerts.filter((a) => a.shrunk);
    const card = (a) => html`<div class="tv-alert${a.restored ? ' ok' : ''}">
      <div class="tv-alert-icon">${icon(a.kind === 'switch' ? 'switch' : 'bolt', 30)}</div>
      <div class="tv-alert-text"><div class="tv-alert-title">${a.title} <span class="tv-badge ${a.restored ? 'ok' : 'ko'}">${a.restored ? t('tv.restored') : t('tv.running')}</span></div>
        <div class="tv-alert-where"><b>${a.name}</b>${a.port ? html` · ${t('tv.port')} <b>${a.port}</b>` : ''} <span>${a.entity}</span></div>
        <div class="tv-alert-detail">${[a.reason, a.detail, a.count ? t('tv.outages_day', { count: a.count }) : ''].filter(Boolean).join(' · ')}</div>
        <div class="tv-alert-time">${t('tv.detected', { time: clock(a.at) })} · <span data-left="${a.id}"></span></div></div>
      <a class="tv-alert-open" href="${link(['switch', a.device], a.port_id ? { port: a.port_id } : {})}" target="_blank" rel="noopener" title="${t('tv.open_switch')}">↗</a>
      <button type="button" class="tv-x" data-dismiss="${a.id}" title="${t('tv.dismiss')}">×</button></div>`;
    $('tv-popup').hidden = !open.length;
    render($('tv-popup-list'), html`${open.slice().reverse().map(card)}`);
    $('tv-popup-count').textContent = t('tv.alarm_count', { count: open.length });
    $('tv-box').hidden = !shrunk.length;
    $('tv-box-count').textContent = String(shrunk.length);
    render($('tv-box-list'), html`${shrunk.slice().reverse().slice(0, 6).map((a) => html`<div class="tv-chip${a.restored ? ' ok' : ''}" data-reopen="${a.id}" title="${t('tv.reopen_one')}">
        <i></i><span><b>${a.name}</b>${a.port ? ` · ${a.port}` : ''}</span><small>${clock(a.at)}</small><button type="button" class="tv-x" data-dismiss="${a.id}" title="${t('tv.dismiss')}">×</button></div>`)}
      ${shrunk.length > 6 ? html`<div class="tv-box-more">${t('tv.more', { count: shrunk.length - 6 })}</div>` : ''}`);
    countdowns();
    weather();
  }

  // Each entity shows all its switches: smaller dots (more columns) until everything fits; otherwise a slow scroll.
  const fit = () => {
    tv.scrollers.forEach(clearInterval);
    tv.scrollers = [];
    main.querySelectorAll('.tv-switches').forEach((zone) => {
      zone.classList.remove('scroll', 'small');
      zone.scrollTop = 0;
      const fits = () => zone.scrollHeight <= zone.clientHeight + 1 && [...zone.querySelectorAll('.tv-switch span')].every((n) => n.scrollWidth <= n.clientWidth + 1);
      const attempt = (columns, scale) => {
        zone.style.gridTemplateColumns = `repeat(${columns}, minmax(0, 1fr))`;
        zone.style.setProperty('--e', String(scale));
        zone.classList.toggle('small', scale < 0.8);
        return fits();
      };
      let best = null;
      for (let c = 1; c <= 4 && (c === 1 || zone.clientWidth / c >= 105); c += 1) {
        for (let e = 1; e >= SMALLEST - 1e-9; e = Math.round((e - 0.04) * 100) / 100) {
          if (attempt(c, e)) {
            if (!best || e > best.e) best = { c, e };
            break;
          }
        }
        if (best && best.e === 1) break;
      }
      if (best) {
        attempt(best.c, best.e);
        return;
      }
      attempt(Math.max(1, Math.min(4, Math.floor(zone.clientWidth / 105))), SMALLEST);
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
        position = Math.max(0, Math.min(max, position + direction * dt * 0.025));   // about 25 pixels a second
        zone.scrollTop = position;
        if ((direction > 0 && position >= max) || (direction < 0 && position <= 0)) {
          direction = -direction;
          pause = 3000;
        }
      }, 40));
    });
  };

  const draw = (doc) => {
    const S = doc.switches;
    const down = S.filter(unreachable).length;
    const errors = S.reduce((n, sw) => n + errorsOf(sw), 0);
    const outages = S.reduce((n, sw) => n + sw.outages_24h, 0);
    const watch = S.reduce((n, sw) => n + outagesOf(sw).length, 0);
    const up = S.reduce((n, sw) => n + sw.ports_up, 0);
    const total = S.reduce((n, sw) => n + sw.ports_total, 0);
    const kpi = (value, text, level = '', suffix = '') => html`<div class="tv-kpi ${level}"><b>${value}${suffix ? html`<small>${suffix}</small>` : ''}</b><span>${text}</span></div>`;
    $('tv-title').textContent = appTitle(doc.organisation);
    render($('tv-kpis'), html`${kpi(S.length - down, t('tv.kpi_online'), down ? 'ko' : 'ok', `/${S.length}`)}
      ${kpi(total ? Math.round((100 * up) / total) : 0, t('tv.kpi_active', { up, total }), '', '%')}
      ${kpi(errors, t('tv.kpi_errors'), errors ? 'ko' : '')}${kpi(watch, t('tv.kpi_watch', { count: outages }), watch ? 'av' : '')}
      ${kpi(down, t('tv.kpi_unreachable'), down ? 'ko' : 'ok')}`);

    const entities = doc.entities.filter((e) => S.some((sw) => sw.entity === e.id));
    const zone = $('tv-entities');
    // a large entity gets more room, with a minimum for its heading
    zone.style.gridTemplateColumns = entities.map((e) => `minmax(18em, ${Math.max(1.6, Math.sqrt(S.filter((sw) => sw.entity === e.id).length)).toFixed(2)}fr)`).join(' ');
    const R = 34;
    const C = 2 * Math.PI * R;
    render(zone, html`${entities.map((e, i) => {
      const L = S.filter((sw) => sw.entity === e.id);
      const a = L.reduce((n, sw) => n + sw.ports_up, 0);
      const p = L.reduce((n, sw) => n + sw.ports_total, 0);
      const share = p ? Math.round((100 * a) / p) : 0;
      const k = L.filter(unreachable).length;
      const er = L.reduce((n, sw) => n + errorsOf(sw), 0);
      const w = L.reduce((n, sw) => n + outagesOf(sw).length, 0);
      const level = k || er ? 'ko' : w ? 'av' : 'ok';
      return html`<section class="tv-entity ${level} delay-${Math.min(i, 9)}">
        <div class="tv-entity-head"><div class="tv-entity-icon">${entityIcon(entityIconName(e), 30)}</div><div class="tv-entity-name"><b>${e.name}</b><span>${e.full_name}</span></div>
          <svg class="tv-ring" viewBox="0 0 84 84"><circle cx="42" cy="42" r="${R}" class="back"/><circle cx="42" cy="42" r="${R}" class="value" stroke-dasharray="${((C * share) / 100).toFixed(1)} ${C.toFixed(1)}"/><text x="42" y="47">${share}%</text></svg></div>
        <div class="tv-entity-summary">${t('tv.entity_summary', { count: L.length, up: a, total: p })}${k ? html` · <em class="ko">${t('tv.entity_unreachable', { count: k })}</em>` : ''}${er ? html` · <em class="ko">${t('tv.entity_errors', { count: er })}</em>` : ''}${w ? html` · <em class="av">${t('tv.entity_watch', { count: w })}</em>` : ''}</div>
        <div class="tv-switches">${L.map((sw) => {
          const alerted = tv.alerts.some((x) => x.device === sw.device_id && !x.restored);
          const c = unreachable(sw) || sw.health.state === 'critical' ? 'ko blink' : errorsOf(sw) ? 'ko' : alerted ? 'av blink' : outagesOf(sw).length ? 'av' : 'ok';
          return html`<div class="tv-switch ${c}" title="${sw.model}"><i></i><span>${sw.name}<small>${t('tv.switch_ports', { up: sw.ports_up, total: sw.ports_total })}</small></span></div>`;
        })}</div></section>`;
    })}`);

    // band: outages to watch, most recent first, with the time
    const list = S.flatMap((sw) => outagesOf(sw).map((f) => ({ sw: sw.name, f }))).sort((a, b) => (b.f.last_outage_at || 0) - (a.f.last_outage_at || 0) || b.f.outages_24h - a.f.outages_24h).slice(0, 25);
    const when = (unix) => {
      if (!unix) return '';
      const d = new Date(unix * 1000);
      const today = new Date();
      const h = clock(unix * 1000);
      if (d.toDateString() === today.toDateString()) return h;
      today.setDate(today.getDate() - 1);
      return d.toDateString() === today.toDateString() ? t('tv.yesterday', { time: h }) : h;
    };
    const band = $('tv-band');
    const quiet = S.reduce((n, sw) => n + allOutages(sw).length, 0);
    const items = list.length ? list.map(({ sw, f }) => html`<span class="${f.oper_status !== 'up' ? 'ko' : ''}">${f.last_outage_at ? html`<em class="tv-hour">${when(f.last_outage_at)}</em>` : ''}${f.watch ? '⚠ ' : ''}<b>${sw}</b> ${f.port} · ${t('tv.outage', { count: f.outages_24h })}${f.description ? ` · ${f.description}` : ''} · ${f.oper_status !== 'up' ? t('tv.still_down') : t('tv.back_up')}</span>`)
      : [html`<span class="ok">${t('tv.no_outage')}${quiet ? ` ${t('tv.no_outage_desk', { count: quiet })}` : ''}</span>`];
    render(band, html`${items}${list.length > 3 ? items : ''}`);
    band.classList.toggle('scroll', list.length > 3);
    band.style.setProperty('--duration', `${list.length * 6}s`);
    weather();
    requestAnimationFrame(fit);
    tv.timers.push(setTimeout(fit, 1500));   // second pass once the layout is stable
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
    $('tv-live').lastChild.textContent = t('tv.live');
    tv.doc = doc;
    detect(doc);
    draw(doc);
    drawAlerts();
  };

  const tick = () => {
    const now = new Date();
    $('tv-clock').textContent = clock(now.getTime(), true);
    $('tv-date').textContent = new Intl.DateTimeFormat(language(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(now);
    countdowns();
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
    const dismiss = event.target.closest('[data-dismiss]');
    if (dismiss) {
      event.stopPropagation();
      tv.dismissed.add(dismiss.dataset.dismiss);
      tv.alerts = tv.alerts.filter((a) => a.id !== dismiss.dataset.dismiss);
      save();
      drawAlerts();
      return;
    }
    const reopen = event.target.closest('[data-reopen]');
    if (reopen) {
      const a = tv.alerts.find((b) => b.id === reopen.dataset.reopen);
      if (a) Object.assign(a, { shrunk: false, opened: Date.now() });
      save();
      drawAlerts();
      return;
    }
    const command = event.target.closest('[data-tv]');
    if (!command) return;
    const action = command.dataset.tv;
    if (action === 'reopen-all') tv.alerts.forEach((a) => { if (a.shrunk) Object.assign(a, { shrunk: false, opened: Date.now() }); });
    if (action === 'shrink') tv.alerts.forEach((a) => { a.shrunk = true; });
    if (action === 'reopen-all' || action === 'shrink') {
      save();
      drawAlerts();
    }
    if (action === 'leave') leave();
    if (action === 'full' && document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(() => {});
  });
  const keys = (event) => {
    if (event.key === 'Escape' && !document.fullscreenElement) leave();
    if ((event.key === 't' || event.key === 'T') && tv.doc && tv.doc.switches.length) {
      const sw = tv.doc.switches[0];
      alert({ id: `test:${Date.now()}`, kind: 'port', title: t('tv.alert_test'), device: sw.device_id, name: sw.name, entity: sw.entity, port: 'GE1/0/1',
        port_id: null, detail: t('tv.alert_test_detail'), count: 1, state: 'down' });
      save();
      drawAlerts();
    }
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
