// home.js - home page: counters (tiles), the notable ports behind each tile, every switch grouped by entity.
// micasama - GPL-3.0-or-later

import { html, render } from '../core/html.js';
import { t, code } from '../core/i18n.js';
import { load, loadOptional } from '../core/data.js';
import { number, percent } from '../core/format.js';
import { link } from '../core/router.js';
import { pref, setPref } from '../core/prefs.js';
import { entitySymbol, icon } from '../core/icons.js';
import { downloadCsv } from '../core/csv.js';
import { componentLabel, chip, bar, healthLevel, makeSortable, pageHeader, empty } from '../components/ui.js';
import { collect, findingsTable, findingsCsv, FINDING_KINDS } from './findings.js';

function hasAlert(sw) {
  return !sw.reachable || sw.health.state === 'critical' || sw.health.state === 'warning'
    || sw.findings.some((f) => f.kind !== 'unused');
}

function tiles(doc, show) {
  const all = doc.switches;
  const count = (kind) => collect(doc, kind).length;
  const unreachable = all.filter((s) => !s.reachable).length;
  const health = all.filter((s) => s.health.state === 'critical').length;
  const ap = doc.access_points;
  const list = [
    { id: 'unreachable', value: `${all.length - unreachable} / ${all.length}`, label: t('home.tiles.reachable'), level: unreachable ? 'critical' : 'ok' },
    { id: 'health', value: number(health), label: t('home.tiles.health'), level: health ? 'critical' : 'ok' },
    { id: 'outages', value: number(count('outages')), label: t('home.tiles.outages'), level: count('outages') ? 'warning' : 'ok' },
    { id: 'errors', value: number(count('errors') + count('stale_errors')), label: t('home.tiles.errors'), level: count('errors') ? 'critical' : 'ok' },
    { id: 'desk_switch', value: number(count('desk_switch')), label: t('home.tiles.desk_switch'), level: count('desk_switch') ? 'warning' : 'ok' },
    { id: 'slow', value: number(count('slow')), label: t('home.tiles.slow'), level: count('slow') ? 'warning' : 'ok' },
    { id: 'unused', value: number(count('unused')), label: t('home.tiles.unused'), level: 'muted' },
  ];
  const apTile = ap
    ? html`<a class="tile tile-${ap.offline ? 'critical' : 'ok'}" href="${link(['access-points'], ap.offline ? { filter: 'offline' } : {})}">
        <b>${ap.total - ap.offline} / ${ap.total}</b><span>${t('home.tiles.access_points')}</span>
        ${ap.unlocated ? html`<small>${t('home.tiles.unlocated', { count: ap.unlocated })}</small>` : ''}</a>`
    : '';
  return html`<div class="tiles">${list.map((tile) => html`<a class="tile tile-${tile.level}${show === tile.id ? ' selected' : ''}"
      href="${link([], show === tile.id ? {} : { show: tile.id })}" data-tile="${tile.id}" aria-pressed="${show === tile.id}">
      <b>${tile.value}</b><span>${tile.label}</span></a>`)}${apTile}</div>`;
}

function detail(doc, show) {
  if (!show) return '';
  let body;
  if (show === 'unreachable' || show === 'health') {
    const list = doc.switches.filter((s) => (show === 'unreachable' ? !s.reachable : s.health.state === 'critical' || s.health.state === 'warning'));
    body = list.length ? html`<ul class="detail-list">${list.map((s) => html`<li><a href="${link(['switch', s.device_id])}">${s.name}</a>
        <small>${s.hostname} · ${s.location}</small>
        ${s.health_issues.map((h) => chip(healthLevel(h.state), `${componentLabel(h)}${h.text ? ` : ${h.text}` : ''}`))}</li>`)}</ul>`
      : empty(t('home.nothing'));
  } else {
    const rows = show === 'errors' ? [...collect(doc, 'errors'), ...collect(doc, 'stale_errors')] : collect(doc, show);
    body = rows.length ? findingsTable(rows, { showKind: show === 'errors' }) : empty(t('home.nothing'));
  }
  const exportable = FINDING_KINDS.includes(show) || show === 'errors';
  return html`<section class="card detail" id="detail" aria-live="polite">
    <div class="card-head"><h2>${t(`home.tiles.${show}`)}</h2><p class="help">${t(`home.help.${show}`)}</p>
      ${exportable ? html`<button type="button" class="button" data-action="export">${icon('download', 14)}${t('common.export_csv')}</button>` : ''}
      <a class="button ghost" href="${link([])}">${t('common.close')}</a></div>${body}</section>`;
}

function switchCard(sw) {
  const kinds = {};
  sw.findings.forEach((f) => { kinds[f.kind] = (kinds[f.kind] || 0) + 1; });
  const state = !sw.reachable ? chip('critical', t('switch.unreachable'))
    : sw.health.state !== 'ok' ? chip(healthLevel(sw.health.state), code('health_state', sw.health.state)) : chip('ok', t('switch.ok'));
  const used = sw.ports_total ? (100 * sw.ports_up) / sw.ports_total : 0;
  const marks = ['outages', 'errors', 'desk_switch', 'slow'].filter((k) => kinds[k])
    .map((k) => chip(k === 'errors' ? 'critical' : 'warning', t(`home.marks.${k}`, { count: kinds[k] })));
  return html`<a class="switch-card${sw.reachable ? '' : ' down'}" href="${link(['switch', sw.device_id])}" data-name="${sw.name.toLowerCase()}">
    <div class="switch-card-head"><b>${sw.name}</b>${state}</div>
    <small>${sw.model}${sw.location ? ` · ${sw.location}` : ''}</small>
    <div class="ports-line">${bar(used)}<span>${t('home.ports_up', { up: sw.ports_up, total: sw.ports_total })}</span></div>
    <div class="marks">${marks}${sw.lost_neighbours ? chip('critical', t('home.lost_neighbours', { count: sw.lost_neighbours })) : ''}
      ${sw.health.temperature_c !== null ? html`<span class="metric">${number(sw.health.temperature_c)} °C</span>` : ''}
      ${sw.health.cpu_percent !== null ? html`<span class="metric">CPU ${percent(sw.health.cpu_percent, 0)}</span>` : ''}</div></a>`;
}

function entities(doc, filter) {
  const hidden = new Set(pref('hidden_entities'));
  const groups = doc.entities.map((e) => ({ e, list: doc.switches.filter((s) => s.entity === e.id) }));
  const known = new Set(doc.entities.map((e) => e.id));
  const orphans = doc.switches.filter((s) => !known.has(s.entity));
  if (orphans.length) groups.push({ e: { id: '', name: t('home.other_entity'), full_name: '', icon: '' }, list: orphans });
  return groups.filter((g) => g.list.length).map(({ e, list }) => {
    const shown = list.filter((s) => (filter === 'alerts' ? hasAlert(s) : filter === 'unreachable' ? !s.reachable : true));
    if (!shown.length && filter) return '';
    const down = list.filter((s) => !s.reachable).length;
    const folded = hidden.has(e.id);
    return html`<section class="entity" data-entity="${e.id}">
      <button type="button" class="entity-head" data-action="fold" data-entity="${e.id}" aria-expanded="${!folded}">
        <span class="entity-icon">${entitySymbol(e.icon)}</span><h2>${e.name}</h2><small>${e.full_name !== e.name ? e.full_name : ''}</small>
        <span class="entity-count">${t('home.switch_count', { count: list.length })}</span>${down ? chip('critical', t('home.unreachable_count', { count: down })) : ''}</button>
      ${folded ? '' : html`<div class="switch-grid">${shown.map(switchCard)}</div>`}</section>`;
  });
}

export async function show(main, route) {
  const doc = await load('switches');
  const schema = await loadOptional('schema');
  const showTile = route.query.get('show') || '';
  const filter = route.query.get('filter') || '';
  const filters = ['', 'alerts', 'unreachable'].map((f) => html`<a class="filter${filter === f ? ' on' : ''}" href="${link([], { show: showTile, filter: f })}">${t(`home.filter.${f || 'all'}`)}</a>`);
  const warning = schema && schema.status !== 'ok'
    ? html`<a class="banner banner-${schema.status === 'blocking' ? 'critical' : 'warning'}" href="${link(['status'])}">${t(`status.schema_${schema.status}`)}</a>` : '';
  const draw = () => render(main, html`${pageHeader(t('home.title'), t('home.subtitle', { count: doc.switches.length }))}
    ${warning}${tiles(doc, showTile)}${detail(doc, showTile)}
    <div class="filters">${filters}<input class="quick-filter" type="search" id="quick-filter" placeholder="${t('home.quick_filter')}" aria-label="${t('home.quick_filter')}"></div>
    <div id="entities">${entities(doc, filter)}</div>`);
  draw();

  main.addEventListener('click', (event) => {
    const button = event.target.closest('[data-action]');
    if (!button) return;
    if (button.dataset.action === 'fold') {
      const hidden = new Set(pref('hidden_entities'));
      if (hidden.has(button.dataset.entity)) hidden.delete(button.dataset.entity);
      else hidden.add(button.dataset.entity);
      setPref('hidden_entities', [...hidden]);
      render(main.querySelector('#entities'), html`${entities(doc, filter)}`);
    } else if (button.dataset.action === 'export') {
      const rows = showTile === 'errors' ? [...collect(doc, 'errors'), ...collect(doc, 'stale_errors')] : collect(doc, showTile);
      const csv = findingsCsv(rows);
      downloadCsv(`${showTile}.csv`, csv.header, csv.rows);
    }
  });
  main.addEventListener('input', (event) => {
    if (event.target.id !== 'quick-filter') return;
    const q = event.target.value.trim().toLowerCase();
    main.querySelectorAll('.switch-card').forEach((card) => { card.hidden = q !== '' && !card.dataset.name.includes(q); });
  });
  makeSortable(main);
}
