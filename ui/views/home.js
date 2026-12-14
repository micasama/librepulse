// home.js - home page, laid out as in 2.10.1: search and tool bar, pastel tiles (a detail opens under them),
// one card per entity (opens on its switches), dashboard with the traffic of the network.
// micasama - GPL-3.0-or-later

import { html, render } from '../core/html.js';
import { t, code } from '../core/i18n.js';
import { load, loadOptional } from '../core/data.js';
import { link, replaceQuery } from '../core/router.js';
import { pref, setPref } from '../core/prefs.js';
import { entityIcon, icon } from '../core/icons.js';
import { downloadCsv } from '../core/csv.js';
import { componentLabel, chip, healthLevel, makeSortable, empty, ripple, followPointer, applyWidths } from '../components/ui.js';
import { setHeader, headerDefaults } from '../components/header.js';
import { tile as pastelTile, countUp } from '../components/tiles.js';
import { outageToWatch, OUTAGE_WATCH_COUNT } from '../components/faceplate.js';
import { lineChart } from '../components/chart.js';
import { collect, findingsTable, findingsCsv } from './findings.js';

const TILE_KINDS = ['switches', 'unreachable', 'ports', 'errors', 'outages', 'free', 'health', 'desk_switch', 'slow', 'access_points'];
let firstDraw = true;   // numbers count up on the first display only, as in 2.10.1

const kindCount = (sw, kind) => sw.findings.filter((f) => f.kind === kind).length;
const watched = (sw) => sw.findings.filter((f) => f.kind === 'outages' && outageToWatch(f)).length;
const healthDown = (sw) => sw.health.state === 'critical';

function hasAlert(sw) {
  return !sw.reachable || healthDown(sw) || kindCount(sw, 'errors') > 0 || watched(sw) > 0;
}

// One tile: value, text, watermark picture, colour (class), clickable when it has a detail.
function tile(id, value, text, picture, { level = '', suffix = '', open = '', clickable = false } = {}) {
  const attributes = clickable ? html` data-tile="${id}" tabindex="0" role="button" aria-expanded="${open === id}"` : '';
  return pastelTile(value, text, picture, { level, suffix, attributes, classes: [clickable ? 'click' : '', open === id ? 'open' : ''].filter(Boolean).join(' ') });
}

function freeDays(doc) {
  // threshold of the configuration, 30 or 90 days as in 2.10.1, seen through the shortest idle time listed
  const days = collect(doc, 'unused').map(({ f }) => f.idle_days);
  return days.length && Math.min(...days) >= 90 ? 90 : 30;
}

function tiles(doc, open) {
  const all = doc.switches;
  const sum = (fn) => all.reduce((n, sw) => n + fn(sw), 0);
  const ap = doc.access_points;
  const make = {
    switches: () => tile('switches', all.length, t('home.tile.switches', { count: all.length }), 'switch'),
    unreachable: () => {
      const n = all.filter((s) => !s.reachable).length;
      return tile('unreachable', n, t('home.tile.unreachable', { count: n }), 'error', { level: n ? 'alert' : '', open, clickable: n > 0 });
    },
    ports: () => {
      const up = sum((s) => s.ports_up);
      const total = sum((s) => s.ports_total);
      return tile('ports', total ? Math.round((100 * up) / total) : 0, t('home.tile.ports', { up, total }), 'ports', { suffix: ' %' });
    },
    errors: () => {
      const n = sum((s) => kindCount(s, 'errors'));
      return tile('errors', n, t('home.tile.errors', { count: n }), 'error', { level: n ? 'alert' : '', open, clickable: n > 0 });
    },
    outages: () => {
      const n = sum(watched);
      const total = sum((s) => s.outages_24h || 0);
      return tile('outages', n, t('home.tile.outages', { count: n, total }), 'outage', { level: n ? 'warning' : '', open, clickable: total > 0 });
    },
    free: () => {
      const n = sum((s) => kindCount(s, 'unused'));
      return tile('free', n, t('home.tile.free', { count: n, days: freeDays(doc) }), 'free', { open, clickable: n > 0 });
    },
    health: () => {
      const down = all.filter(healthDown).length;
      const warn = all.filter((s) => s.health.state === 'warning').length;
      const info = all.filter((s) => s.health.info > 0).length;   // reminders count even on a failing switch, as in 2.10.1
      const text = [down ? t('home.tile.health_down', { count: down }) : t('home.tile.health_none', { count: all.filter((s) => s.health.state !== 'unknown').length }),
        warn ? t('home.tile.health_warning', { count: warn }) : '', info ? t('home.tile.health_info', { count: info }) : ''].filter(Boolean).join(' · ');
      return tile('health', down, text, 'health', { level: down ? 'alert' : warn ? 'warning' : '', open, clickable: down + warn + info > 0 });
    },
    desk_switch: () => {
      const n = sum((s) => kindCount(s, 'desk_switch'));
      return tile('desk_switch', n, t('home.tile.desk_switch', { count: n }), 'desk', { level: n ? 'warning' : '', open, clickable: n > 0 });
    },
    slow: () => {
      const n = sum((s) => kindCount(s, 'slow'));
      return tile('slow', n, t('home.tile.slow', { count: n }), 'slow', { open, clickable: n > 0 });
    },
    access_points: () => {
      if (!ap || !ap.total) return tile('access_points', 0, t('home.tile.access_points_none'), 'wifi');
      return ap.offline
        ? tile('access_points', ap.offline, t('home.tile.access_points_offline', { count: ap.offline, total: ap.total }), 'wifi', { level: 'warning', open, clickable: true })
        : tile('access_points', ap.total, t('home.tile.access_points_online', { count: ap.total }), 'wifi', { open, clickable: true });
    },
  };
  const chosen = pref('home_tiles').filter((id) => TILE_KINDS.includes(id));
  return html`${chosen.map((id) => make[id]())}`;
}

function detailBody(doc, open) {
  if (open === 'unreachable' || open === 'health') {
    const list = doc.switches.filter((s) => (open === 'unreachable' ? !s.reachable : s.health.state !== 'ok' && s.health.state !== 'unknown'));
    return list.length ? html`${list.map((s) => html`<a class="detail-line" href="${link(['switch', s.device_id])}">
        <b>${s.name}</b><small>${s.hostname}${s.location ? ` · ${s.location}` : ''}</small>
        <span class="detail-chips">${open === 'unreachable' ? chip('critical', t('switch.unreachable'))
          : s.health_issues.map((h) => chip(healthLevel(h.state), `${componentLabel(h)}${h.text ? ` : ${h.text}` : ''}`))}</span>
        <span class="detail-arrow">→</span></a>`)}` : empty(t('home.nothing'));
  }
  const rows = open === 'errors' ? [...collect(doc, 'errors'), ...collect(doc, 'stale_errors')]
    : open === 'free' ? collect(doc, 'unused') : collect(doc, open);
  return rows.length ? findingsTable(rows, { showKind: open === 'errors' }) : empty(t('home.nothing'));
}

function detail(doc, open) {
  if (!open) return '';
  const exportable = !['unreachable', 'health'].includes(open);
  return html`<div class="detail-card">
    <div class="detail-head"><h2>${t(`home.detail.${open}`)}</h2><p class="help">${t(`home.help.${open}`)}</p>
      ${exportable ? html`<button type="button" class="button small" data-action="export">${icon('download', 14)}${t('common.export_csv')}</button>` : ''}</div>
    ${detailBody(doc, open)}</div>`;
}

function switchCard(sw, days) {
  const used = sw.ports_total ? Math.round((100 * sw.ports_up) / sw.ports_total) : 0;
  const errors = kindCount(sw, 'errors');
  const watch = watched(sw);
  const free = kindCount(sw, 'unused');
  const outages = sw.outages_24h || 0;
  const problems = sw.health_issues.filter((h) => h.state === 'critical').map((h) => `${code('health_category', h.category)} : ${h.name}`).join(' · ');
  return html`<a class="sw" href="${link(['switch', sw.device_id])}" data-search="${[sw.name, sw.hostname, sw.location, sw.model].join(' ').toLowerCase()}">
    <div class="sw-head"><span class="dot ${sw.reachable ? 'ok' : 'down'}"></span><span class="name">${sw.name}</span><span class="arrow">→</span></div>
    <div class="info">${sw.model || ' '}</div><div class="info">${sw.hostname}${sw.location ? ` · ${sw.location}` : ''}</div>
    <div class="mini"><i data-w="${used}"></i></div>
    <div class="bottom"><span>${t('home.ports_up', { up: sw.ports_up, total: sw.ports_total })}</span>
      ${sw.reachable ? '' : chip('critical', t('home.unreachable_short'))}
      ${healthDown(sw) ? chip('critical', t('home.component_down'), problems) : ''}
      ${errors ? chip('critical', t('home.in_error', { count: errors })) : ''}
      ${watch ? chip('warning', t('home.ports_to_watch', { count: watch }), t('home.chip_help.watch_total', { count: OUTAGE_WATCH_COUNT, total: outages }))
    : outages ? chip('muted', t('home.outages', { count: outages }), t('home.chip_help.outages')) : ''}
      ${free ? chip('free', t('home.free', { count: free }), t('home.chip_help.free', { count: days })) : ''}
      ${sw.lost_neighbours ? chip('warning', t('home.lost_neighbours', { count: sw.lost_neighbours })) : ''}</div></a>`;
}

function entityCards(doc, query, filters, opened) {
  const groups = doc.entities.map((e) => ({ e, list: doc.switches.filter((s) => s.entity === e.id) }));
  const known = new Set(doc.entities.map((e) => e.id));
  const orphans = doc.switches.filter((s) => !known.has(s.entity));
  if (orphans.length) groups.push({ e: { id: '', name: t('home.other_entity'), full_name: '', icon: 'site' }, list: orphans });
  const searching = query !== '' || filters.size > 0;
  const days = freeDays(doc);
  const cards = groups.filter((g) => g.list.length).map(({ e, list }, index) => {
    const shown = list.filter((s) => (!query || [s.name, s.hostname, s.location, s.model].join(' ').toLowerCase().includes(query))
      && (!filters.has('alerts') || hasAlert(s)) && (!filters.has('unreachable') || !s.reachable));
    if (!shown.length) return '';
    const sum = (fn) => list.reduce((n, sw) => n + fn(sw), 0);
    const down = list.filter((s) => !s.reachable).length;
    const broken = list.filter(healthDown).length;
    const errors = sum((s) => kindCount(s, 'errors'));
    const watch = sum(watched);
    const outages = sum((s) => s.outages_24h || 0);
    const free = sum((s) => kindCount(s, 'unused'));
    const up = sum((s) => s.ports_up);
    const total = sum((s) => s.ports_total);
    const used = total ? Math.round((100 * up) / total) : 0;
    const state = down || broken || errors ? 'critical' : watch ? 'warning' : 'ok';
    const open = searching || opened.has(e.id);
    return html`<section class="entity state-${state}${open ? ' open' : ''}${firstDraw ? ' appear' : ''} delay-${Math.min(index, 9)}" data-entity="${e.id}">
      <i class="entity-watermark" aria-hidden="true">${entityIcon(e.icon, 26)}</i>
      <div class="entity-head" tabindex="0" role="button" aria-expanded="${open}" title="${t('home.entity_toggle')}">
        <div class="entity-icon ${state}">${entityIcon(e.icon, 26)}</div>
        <div class="entity-text"><h2>${e.name}${e.full_name && e.full_name.toLowerCase() !== e.name.toLowerCase() ? html` <span class="entity-name">${e.full_name}</span>` : ''}</h2>
          <div class="entity-summary">${t('home.entity_summary', { count: list.length, percent: used })}</div>
          <div class="mini"><i data-w="${used}"></i></div>
          <div class="entity-state">${down ? chip('critical', t('home.unreachable_count', { count: down })) : ''}
            ${broken ? chip('critical', t('home.components_down', { count: broken })) : ''}
            ${errors ? chip('critical', t('home.in_error', { count: errors })) : ''}
            ${watch ? chip('warning', t('home.ports_to_watch', { count: watch }), t('home.chip_help.watch', { count: OUTAGE_WATCH_COUNT }))
    : outages ? chip('muted', t('home.outages', { count: outages }), t('home.chip_help.outages')) : ''}
            ${!down && !errors && !watch && !broken ? chip('ok', t('home.all_good')) : ''}
            ${free ? chip('free', t('home.free_ports', { count: free }), t('home.chip_help.free', { count: days })) : ''}</div></div>
        <span class="chevron">${icon('chevron', 18)}</span>
      </div>
      <div class="entity-body"><div><div class="grid">${shown.map((sw) => switchCard(sw, days))}</div></div></div></section>`;
  });
  const any = cards.some((c) => c !== '');
  return any ? html`<div class="entities">${cards}</div>` : query ? '' : html`<div class="card muted-text">${t('home.no_match')}</div>`;
}

function searchMore(query) {
  if (query.length < 2) return '';
  return html`<a class="card search-more appear" href="${link(['search'], { q: query })}">${icon('search', 16)}
    <span>${t('home.search_more', { q: query })}</span><span class="arrow">→</span></a>`;
}

// Traffic of the whole network, as the « Data volume » widget of the 2.10.1 dashboard.
function dashboard(traffic, period) {
  const hours = { '6h': 6, '24h': 24, '7d': 168 }[period] || 24;
  const points = traffic ? traffic.points.filter((p) => p.t >= traffic.generated_at - hours * 3600) : [];
  const series = [
    { name: t('traffic.in'), points: points.map((p) => ({ t: p.t, value: p.access_in_bps })) },
    { name: t('traffic.out'), points: points.map((p) => ({ t: p.t, value: p.access_out_bps })) },
  ];
  const periods = ['6h', '24h', '7d'].map((p) => html`<button type="button" class="${p === period ? 'active' : ''}" data-period="${p}">${t(`home.period.${p}`)}</button>`);
  return html`<section class="dashboard">
    <div class="dashboard-head"><h2>${t('home.dashboard')}</h2><small>${t('home.widgets', { count: 1 })}</small>
      <a class="button push" href="${link(['traffic'])}">${icon('plus', 15)}${t('home.dashboard_more')}</a></div>
    <div class="widgets"><div class="widget">
      <div class="widget-head"><span class="widget-icon">${icon('chart', 16)}</span><h3>${t('home.widget_traffic')}</h3>
        <div class="widget-periods">${periods}</div></div>
      <div class="widget-body">${points.length > 1 ? lineChart(series, { label: t('home.widget_traffic') })
        : html`<div class="widget-empty">${icon('chart', 22)}<span>${t('home.widget_building', { minutes: traffic ? Math.round(traffic.step_seconds / 60) : 5 })}</span></div>`}</div>
      <div class="widget-foot">${t('home.widget_scope')}</div></div></div></section>`;
}


export async function show(main, route) {
  const doc = await load('switches');
  const [schema, traffic] = await Promise.all([loadOptional('schema'), loadOptional('traffic')]);
  setHeader({ title: headerDefaults().title, subtitle: t('home.subtitle', { count: doc.switches.length }), back: false });
  const asked = route.query.get('show') || '';
  let open = asked === 'unused' ? 'free' : TILE_KINDS.includes(asked) ? asked : '';   // « unused »: name of the finding
  let query = (route.query.get('q') || '').trim().toLowerCase();
  const filters = new Set((route.query.get('filter') || '').split(',').filter((f) => f === 'alerts' || f === 'unreachable'));
  let period = '24h';
  const opened = new Set(pref('open_entities'));

  const warning = schema && schema.status !== 'ok'
    ? html`<a class="banner banner-${schema.status === 'blocking' ? 'critical' : 'warning'}" href="${link(['status'])}">${t(`status.schema_${schema.status}`)}</a>` : '';
  const filterChip = (id) => html`<button type="button" class="filter${filters.has(id) ? ' on' : ''}" data-filter="${id}">${t(`home.filter.${id}`)}</button>`;
  const remember = () => replaceQuery({ show: open, q: query, filter: [...filters].join(',') });

  render(main, html`${warning}
    <div class="toolbar">
      <div class="field grow${query ? ' filled' : ''}">${icon('search', 14)}
        <input id="home-search" type="search" autocomplete="off" value="${query}" placeholder="${t('home.search')}" aria-label="${t('search.label')}">
        <button type="button" class="clear" data-action="clear" title="${t('home.clear')}" aria-label="${t('home.clear')}">×</button></div>
      ${filterChip('alerts')}${filterChip('unreachable')}
      <span class="toolbar-buttons">
        <a class="button teal" href="${link(['vlans'])}" title="${t('home.button_help.vlans')}">${icon('vlan', 15)}${t('nav.vlans')}</a>
        <a class="button teal" href="${link(['map'])}" title="${t('home.button_help.map')}">${icon('map', 15)}${t('nav.map')}</a>
        <a class="button teal" href="${link(['access-points'])}" title="${t('home.button_help.access_points')}">${icon('wifi', 15)}${t('nav.access_points')}</a>
        <a class="button teal" href="${link(['networks'])}" title="${t('home.button_help.networks')}">${icon('network', 15)}${t('nav.networks')}</a>
        <button type="button" class="button" data-action="export-all" title="${t('home.button_help.export')}">${icon('download', 15)}${t('home.export')}</button>
      </span>
    </div>
    <div class="tiles" id="tiles">${tiles(doc, open)}</div>
    <div class="tile-detail${open ? ' open' : ''}" id="tile-detail"><div id="tile-detail-in">${detail(doc, open)}</div></div>
    <div id="search-more">${searchMore(query)}</div>
    <div id="entities">${entityCards(doc, query, filters, opened)}</div>
    <div id="dashboard">${dashboard(traffic, period)}</div>`);
  if (firstDraw) countUp(main);
  applyWidths(main);
  firstDraw = false;

  const drawEntities = () => {
    render(main.querySelector('#entities'), html`${entityCards(doc, query, filters, opened)}`);
    render(main.querySelector('#search-more'), html`${searchMore(query)}`);
    applyWidths(main.querySelector('#entities'));
  };
  const openTile = (id) => {
    if (id === 'access_points') {
      window.location.hash = link(['access-points']);
      return;
    }
    open = open === id ? '' : id;
    render(main.querySelector('#tiles'), html`${tiles(doc, open)}`);
    const box = main.querySelector('#tile-detail');
    if (open) render(main.querySelector('#tile-detail-in'), detail(doc, open));
    box.classList.toggle('open', open !== '');
    remember();
  };
  const toggleEntity = (section, event) => {
    if (query || filters.size) return;   // while searching every entity stays open
    ripple(event, section);
    const id = section.dataset.entity;
    const now = !section.classList.contains('open');
    section.classList.toggle('open', now);
    section.querySelector('.entity-head').setAttribute('aria-expanded', String(now));
    if (now) opened.add(id);
    else opened.delete(id);
    setPref('open_entities', [...opened]);
    section.classList.remove('pop');
    void section.offsetWidth;   // restarts the animation
    section.classList.add('pop');
    if (now) setTimeout(() => section.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 250);
  };

  main.addEventListener('click', (event) => {
    const tileElement = event.target.closest('[data-tile]');
    if (tileElement) {
      ripple(event, tileElement);
      openTile(tileElement.dataset.tile);
      return;
    }
    const head = event.target.closest('.entity-head');
    if (head) {
      toggleEntity(head.closest('.entity'), event);
      return;
    }
    const filter = event.target.closest('[data-filter]');
    if (filter) {
      const id = filter.dataset.filter;
      if (filters.has(id)) filters.delete(id);
      else filters.add(id);
      filter.classList.toggle('on', filters.has(id));
      remember();
      drawEntities();
      return;
    }
    const periodButton = event.target.closest('[data-period]');
    if (periodButton) {
      period = periodButton.dataset.period;
      render(main.querySelector('#dashboard'), dashboard(traffic, period));
      return;
    }
    const button = event.target.closest('[data-action]');
    if (!button) return;
    if (button.dataset.action === 'clear') {
      const input = main.querySelector('#home-search');
      input.value = '';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.focus();
    } else if (button.dataset.action === 'export') {
      const rows = open === 'errors' ? [...collect(doc, 'errors'), ...collect(doc, 'stale_errors')] : collect(doc, open === 'free' ? 'unused' : open);
      const csv = findingsCsv(rows);
      downloadCsv(`${open}.csv`, csv.header, csv.rows);
    } else if (button.dataset.action === 'export-all') {
      const header = ['entity', 'name', 'hostname', 'model', 'location', 'reachable', 'health', 'ports_up', 'ports_total', 'outages_24h'];
      downloadCsv('switches.csv', header, doc.switches.map((s) => [s.entity, s.name, s.hostname, s.model, s.location, s.reachable ? 'yes' : 'no',
        code('health_state', s.health.state), s.ports_up, s.ports_total, s.outages_24h || 0]));
    }
  });
  main.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    const target = event.target.closest('[data-tile], .entity-head');
    if (!target) {
      if (event.key === 'Enter' && event.target.id === 'home-search' && query) window.location.hash = link(['search'], { q: query });
      return;
    }
    event.preventDefault();
    if (target.dataset.tile) openTile(target.dataset.tile);
    else toggleEntity(target.closest('.entity'), event);
  });
  main.addEventListener('input', (event) => {
    if (event.target.id !== 'home-search') return;
    query = event.target.value.trim().toLowerCase();
    event.target.parentElement.classList.toggle('filled', query !== '');   // the field grows to the right
    remember();
    drawEntities();
  });
  followPointer(main, '.sw');
  makeSortable(main);
}
