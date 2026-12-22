// home.js - home page, laid out as in 2.10.1: search and tool bar, then three groups (pastel tiles with their
// detail, one card per entity that opens on its switches, dashboard), put in order with « Organiser ».
// micasama - GPL-3.0-or-later

import { html, render } from '../core/html.js';
import { t, code } from '../core/i18n.js';
import { load, loadOptional } from '../core/data.js';
import { duration } from '../core/format.js';
import { link, replaceQuery, parseHash } from '../core/router.js';
import { pref, setPref, resetPref, isChanged } from '../core/prefs.js';
import { canWrite, request, ApiError } from '../core/api.js';
import { entityIcon, icon, grip } from '../core/icons.js';
import { downloadCsv } from '../core/csv.js';
import { accessPointChip, chip, makeSortable, ripple, followPointer, applyWidths, deskButtonClicked } from '../components/ui.js';
import { setHeader } from '../components/header.js';
import { countUp } from '../components/tiles.js';
import { outageToWatch, outageWatchCount } from '../components/faceplate.js';
import { openExport } from '../components/export.js';
import { tiles, detail, describeTile, CATALOGUE, chosenTiles, isTile, needsEndpoints, FIREWALL_TILE, exportFindings } from './home-tiles.js';
import { openTileDialog } from '../components/tile-dialog.js';
import { freeDays } from './home-details.js';
import { isIgnored, unreachableAlert, toggleIgnored, setPowerWanted, setSlowVerdict } from '../core/choices.js';
import { dashboardBlock, mountDashboard, topZone } from './home-widgets.js';
import { entityIconName, appSubtitle, appTitle } from '../core/appearance.js';
import { openDeviceDialog } from '../components/device-dialog.js';

let firstDraw = true;   // numbers count up on the first display only, as in 2.10.1
// « Organiser » (org: blocks, tiles, entities and switches put in order), started by the tile at the end of each group, or
// « Rafraîchir les MAC » (sel: switches chosen), started from « Paramètres > Actualisation » (address #/?mode=mac);
// kept while the page is drawn again with new data, left with Escape, « Terminé » or another page.
let mode = '';
const picked = new Set();
const BLOCKS = ['tiles', 'entities', 'dashboard'];

const kindCount = (sw, kind) => sw.findings.filter((f) => f.kind === kind).length;
const watched = (sw) => sw.findings.filter((f) => f.kind === 'outages' && outageToWatch(f)).length;
const healthDown = (sw) => sw.health.state === 'critical';
const freeCount = (sw, days) => sw.findings.filter((f) => f.kind === 'unused' && f.idle_days >= days).length;
// minutes for the MAC tables of n switches, then the ARP tables (2.10.1)
const macMinutes = (n) => Math.round(Math.max(1, Math.ceil(n / 4) * 0.5 + 1));

function hasAlert(sw) {
  return unreachableAlert(sw) || healthDown(sw) || kindCount(sw, 'errors') > 0 || watched(sw) > 0;
}

function blockOrder() {
  const saved = pref('home_blocks');
  return Array.isArray(saved) && saved.length === BLOCKS.length && BLOCKS.every((b) => saved.includes(b)) ? saved : BLOCKS;
}

// Entities and switches placed by hand come first, in their order; the others keep the order of the data.
function byOrder(list, key, saved) {
  const order = Array.isArray(saved) ? saved : [];
  const rank = new Map(list.map((x, i) => [x, i]));
  const place = (x) => { const i = order.indexOf(key(x)); return i < 0 ? 1e6 + rank.get(x) : i; };
  return [...list].sort((a, b) => place(a) - place(b));
}
const entityOrder = (ids) => byOrder(ids, (id) => id, pref('entity_order'));

function blockBar(id, index) {
  return html`<div class="block-bar"><span class="block-name">${t(`home.blocks.${id}`)}</span>
    <button type="button" class="block-move" data-move="-1" title="${t('home.block_up')}" aria-label="${t('home.block_up')}"${index === 0 ? ' disabled' : ''}>${icon('chevron_up', 15)}</button>
    <button type="button" class="block-move" data-move="1" title="${t('home.block_down')}" aria-label="${t('home.block_down')}"${index === BLOCKS.length - 1 ? ' disabled' : ''}>${icon('chevron', 15)}</button></div>`;
}

// See-through tile at the end of each group (3.0.4): it starts « Organiser ».
const organiseTile = () => html`<button type="button" class="organise-tile" data-mode="org" title="${t('home.button_help.organise')}">${icon('organise', 22)}<span>${t('home.organise')}</span></button>`;
// While organising, « Ajouter une vignette » takes its place in the first group: no tile moves.
const addTileButton = () => html`<button type="button" class="tile-add" title="${t('home.tile_add')}">${icon('plus', 22)}<span>${t('home.tile_add')}</span></button>`;

function switchCard(sw, days) {
  const used = sw.ports_total ? Math.round((100 * sw.ports_up) / sw.ports_total) : 0;
  const errors = kindCount(sw, 'errors');
  const watch = watched(sw);
  const free = freeCount(sw, days);
  const outages = sw.outages_24h || 0;
  const problems = sw.health_issues.filter((h) => h.state === 'critical').map((h) => `${code('health_category', h.category)} : ${h.name}`).join(' · ');
  // unreachable switch (3.0.3, choice B): card greyed with an « OFFLINE » badge, its chips grey (last reading)
  const offline = !sw.reachable && !isIgnored(sw);
  if (offline) {
    const ago = sw.last_polled_at ? duration(Math.max(60, Math.round(Date.now() / 1000 - sw.last_polled_at))) : '';
    return html`<a class="sw offline${picked.has(sw.device_id) ? ' chosen' : ''}" href="${link(['switch', sw.device_id])}" data-id="${sw.device_id}"${mode === 'org' ? html` draggable="true"` : ''} data-search="${[sw.name, sw.hostname, sw.location, sw.model].join(' ').toLowerCase()}">
    <div class="sw-head">${grip()}<span class="dot ignored"></span><span class="name">${sw.name}</span><span class="offline-badge">${t('home.offline_badge')}</span><i class="check"></i></div>
    <div class="info">${sw.model || ' '}</div><div class="info">${sw.hostname}${sw.location ? ` · ${sw.location}` : ''}</div>
    <div class="mini"><i data-w="${used}"></i></div>
    <div class="bottom"><span>${t('home.ports_up', { up: sw.ports_up, total: sw.ports_total })}</span>
      ${ago ? chip('muted', t('home.offline_since', { ago }), t('home.unreachable_short')) : ''}
      ${free ? chip('muted', t('home.free', { count: free }), t('home.chip_help.free', { count: days })) : ''}</div></a>`;
  }
  return html`<a class="sw${picked.has(sw.device_id) ? ' chosen' : ''}" href="${link(['switch', sw.device_id])}" data-id="${sw.device_id}"${mode === 'org' ? html` draggable="true"` : ''} data-search="${[sw.name, sw.hostname, sw.location, sw.model].join(' ').toLowerCase()}">
    <div class="sw-head">${grip()}<span class="dot ${sw.reachable ? 'ok' : isIgnored(sw) ? 'ignored' : 'down'}"></span><span class="name">${sw.name}</span><span class="arrow">→</span><i class="check"></i></div>
    <div class="info">${sw.model || ' '}</div><div class="info">${sw.hostname}${sw.location ? ` · ${sw.location}` : ''}</div>
    <div class="mini"><i data-w="${used}"></i></div>
    <div class="bottom"><span>${t('home.ports_up', { up: sw.ports_up, total: sw.ports_total })}</span>
      ${sw.reachable ? '' : isIgnored(sw) ? chip('muted', t('home.unreachable_ignored'), t('home.chip_help.ignored')) : chip('critical', t('home.unreachable_short'))}
      ${healthDown(sw) ? chip('critical', t('home.component_down'), problems) : ''}
      ${errors ? chip('critical', t('home.in_error', { count: errors })) : ''}
      ${watch ? chip('warning', t('home.ports_to_watch', { count: watch }), t('home.chip_help.watch_total', { count: outageWatchCount(), total: outages }))
    : outages ? chip('muted', t('home.outages', { count: outages }), t('home.chip_help.outages')) : ''}
      ${free ? chip('free', t('home.free', { count: free }), t('home.chip_help.free', { count: days })) : ''}
      ${sw.lost_neighbours ? chip('warning', t('home.lost_neighbours', { count: sw.lost_neighbours })) : ''}
      ${sw.access_points ? accessPointChip(sw.access_points) : ''}</div></a>`;
}

function entityCards(doc, query, filters, opened) {
  const switches = byOrder(doc.switches, (s) => s.device_id, pref('switch_order'));
  const entities = byOrder(doc.entities, (e) => e.id, pref('entity_order'));
  const groups = entities.map((e) => ({ e, list: switches.filter((s) => s.entity === e.id) }));
  const known = new Set(doc.entities.map((e) => e.id));
  const orphans = switches.filter((s) => !known.has(s.entity));
  if (orphans.length) groups.push({ e: { id: '', name: t('home.other_entity'), full_name: '', icon: 'site' }, list: orphans });
  const searching = query !== '' || filters.size > 0;
  const days = freeDays();
  const cards = groups.filter((g) => g.list.length).map(({ e, list }) => {
    const shown = list.filter((s) => (!query || [s.name, s.hostname, s.location, s.model].join(' ').toLowerCase().includes(query))
      && (!filters.has('alerts') || hasAlert(s)) && (!filters.has('unreachable') || unreachableAlert(s)));
    if (!shown.length) return null;
    const sum = (fn) => list.reduce((n, sw) => n + fn(sw), 0);
    const down = list.filter(unreachableAlert).length;
    const broken = list.filter(healthDown).length;
    const errors = sum((s) => kindCount(s, 'errors'));
    const watch = sum(watched);
    const outages = sum((s) => s.outages_24h || 0);
    const free = sum((s) => freeCount(s, days));
    const up = sum((s) => s.ports_up);
    const total = sum((s) => s.ports_total);
    const used = total ? Math.round((100 * up) / total) : 0;
    const state = down || broken || errors ? 'critical' : watch ? 'warning' : 'ok';
    const open = searching || opened.has(e.id) || mode === 'sel';
    const facts = [down ? t('home.unreachable_count', { count: down }) : '', broken ? t('home.components_down', { count: broken }) : '',
      errors ? t('home.ports_in_error', { count: errors }) : '', watch ? t('home.ports_to_watch', { count: watch }) : ''].filter(Boolean).join(', ');
    const word = facts || t('home.all_good');
    const card = (index) => html`<section class="entity state-${state}${open ? ' open' : ''}${firstDraw ? ' appear' : ''} delay-${Math.min(index, 9)}" data-entity="${e.id}"${mode === 'org' ? html` draggable="true"` : ''}>
      <div class="entity-head" tabindex="0" role="button" aria-expanded="${open}" title="${t('home.entity_toggle')}">
        <div class="entity-icon ${state}">${entityIcon(entityIconName(e), 20)}</div>
        <div class="entity-text"><h2>${e.name}${e.full_name && e.full_name.toLowerCase() !== e.name.toLowerCase() ? html` <span class="entity-name" title="${e.full_name}">${e.full_name}</span>` : ''}</h2></div>
        <button type="button" class="mode-button secondary entity-all" title="${t('home.entity_all_help')}">${t('home.entity_all')}</button>
        <span class="chevron">${icon('chevron', 18)}</span>
        <div class="entity-facts"><div class="entity-state"${watch ? html` title="${t('home.chip_help.watch', { count: outageWatchCount() })}"` : ''}><i></i><span>${word.charAt(0).toUpperCase() + word.slice(1)}</span></div>
          <div class="mini"><i data-w="${used}"></i></div>
          <div class="entity-summary"><span title="${t('home.entity_summary_help', { count: list.length, percent: used })}">${t('home.entity_summary', { count: list.length, percent: used })}</span>
            <span>${free ? html`<span title="${t('home.chip_help.free', { count: days })}">${t('home.free_ports', { count: free })}</span>` : ''}${free && outages ? ' · ' : ''}${outages
    ? html`<span title="${t('home.chip_help.outages')}">${t('home.outages', { count: outages })}</span>` : ''}</span></div></div>
      </div>
      <div class="entity-body"><div><div class="grid">${shown.map((sw) => switchCard(sw, days))}</div></div></div></section>`;
    return { rank: ['critical', 'warning', 'ok'].indexOf(state), card };
  }).filter(Boolean);
  // what needs someone comes first, unless the entities were placed by hand
  if (!pref('entity_order').length) cards.sort((a, b) => a.rank - b.rank);
  return cards.length ? html`<div class="entities">${cards.map((c, index) => c.card(index))}</div>` : query ? '' : html`<div class="card muted-text">${t('home.no_match')}</div>`;
}

function searchMore(query) {
  if (query.length < 2) return '';
  return html`<a class="card search-more appear" href="${link(['search'], { q: query })}">${icon('search', 16)}
    <span>${t('home.search_more', { q: query })}</span><span class="arrow">→</span></a>`;
}

// Message at the bottom of the page for a while (2.10.1 « toast »): ok, warning or waiting.
function toast(text, level, ms) {
  let box = document.getElementById('home-toast');
  if (!box) {
    box = document.createElement('div');
    box.id = 'home-toast';
    box.setAttribute('role', 'status');
    document.body.append(box);
  }
  box.className = `visible ${level}`;
  render(box, html`<i></i><span>${text}</span>`);
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => box.classList.remove('visible'), ms);
}

function modeBar(bar) {
  if (!mode) {
    bar.classList.remove('visible');
    return;
  }
  if (mode === 'sel') {
    const n = picked.size;
    render(bar, html`<span class="mode-text"><b>${n}</b> ${t('home.mode.selected', { count: n })}${n ? t('home.mode.minutes', { minutes: macMinutes(n) }) : t('home.mode.click_switches')}</span>
      <button type="button" class="mode-button secondary" data-mode-action="all">${t('home.mode.all')}</button>
      <button type="button" class="mode-button secondary" data-mode-action="none">${t('home.mode.none')}</button>
      <button type="button" class="mode-button" data-mode-action="go"${n ? '' : ' disabled'}>${t('home.mode.go')}</button>
      <button type="button" class="mode-button secondary" data-mode-action="done">${t('home.mode.cancel')}</button>`);
  } else {
    const changed = ['home_blocks', 'home_tiles', 'entity_order', 'switch_order'].some(isChanged);
    render(bar, html`<span class="mode-text">${t('home.mode.organise_text')}</span>
      <button type="button" class="mode-button secondary" data-mode-action="reset" title="${t('home.mode.reset_help')}"${changed ? '' : ' disabled'}>${t('home.mode.reset')}</button>
      <button type="button" class="mode-button" data-mode-action="done">${t('home.mode.done')}</button>`);
  }
  bar.classList.add('visible');
}

export async function show(main, route) {
  const doc = await load('switches');
  const asked = route.query.get('show') || '';
  let open = asked === 'unused' ? 'free' : isTile(asked) ? asked : '';   // « unused »: name of the finding
  let chosen = chosenTiles(pref('home_tiles'));
  const [schema, traffic, links, firewalls] = await Promise.all(['schema', 'traffic', 'links', 'firewalls'].map(loadOptional));
  let endpoints = needsEndpoints([...chosen, open]) ? await loadOptional('endpoints') : null;
  setHeader({ title: appTitle(doc.organisation), subtitle: appSubtitle(doc.switches.length), back: false });
  let query = (route.query.get('q') || '').trim().toLowerCase();
  const filters = new Set((route.query.get('filter') || '').split(',').filter((f) => f === 'alerts' || f === 'unreachable'));
  const opened = new Set(pref('open_entities'));
  if (route.query.get('mode') === 'mac') mode = 'sel';
  if (mode === 'sel' && !canWrite()) mode = '';
  if (mode === 'org') {
    query = '';
    filters.clear();
  }

  const warning = schema && schema.status !== 'ok'
    ? html`<a class="banner banner-${schema.status === 'blocking' ? 'critical' : 'warning'}" href="${link(['status'])}">${t(`status.schema_${schema.status}`)}</a>` : '';
  const filterChip = (id) => html`<button type="button" class="filter${filters.has(id) ? ' on' : ''}" data-filter="${id}">${t(`home.filter.${id}`)}</button>`;
  const remember = () => replaceQuery({ show: open, q: query, filter: [...filters].join(',') });
  const blocks = {
    tiles: html`<div class="group-row"><div class="tiles" id="tiles">${tiles(doc, { endpoints, firewalls }, chosen, open, mode === 'org')}</div>${organiseTile()}${addTileButton()}</div>
      <div class="tile-detail${open ? ' open' : ''}" id="tile-detail"><div id="tile-detail-in">${detail(doc, endpoints, open, entityOrder)}</div></div>`,
    entities: html`<div id="search-more">${searchMore(query)}</div><div class="group-row"><div id="entities">${entityCards(doc, query, filters, opened)}</div>${organiseTile()}</div>`,
    dashboard: html`<div id="dashboard">${dashboardBlock(organiseTile())}</div>`,
  };

  render(main, html`${warning}
    <div class="toolbar home-toolbar">
      <div class="field grow${query ? ' filled' : ''}">${icon('search', 14)}
        <input id="home-search" type="search" autocomplete="off" value="${query}" placeholder="${t('home.search')}" aria-label="${t('search.label')}">
        <button type="button" class="clear" data-action="clear" title="${t('home.clear')}" aria-label="${t('home.clear')}">×</button></div>
      ${filterChip('alerts')}${filterChip('unreachable')}
      <span class="toolbar-buttons">
        <a class="button teal" href="${link(['vlans'])}" title="${t('home.button_help.vlans')}">${icon('vlan', 15)}<span class="label">${t('nav.vlans')}</span></a>
        <a class="button teal" href="${link(['map'])}" title="${t('home.button_help.map')}">${icon('map', 15)}<span class="label">${t('nav.map')}</span></a>
        <a class="button teal" href="${link(['access-points'])}" title="${t('home.button_help.access_points')}">${icon('wifi', 15)}<span class="label">${t('nav.access_points')}</span></a>
        <a class="button teal" href="${link(['networks'])}" title="${t('home.button_help.networks')}">${icon('network', 15)}<span class="label">${t('nav.networks')}</span></a>
        <button type="button" class="button" data-action="export-all" title="${t('home.button_help.export')}">${icon('download', 15)}<span class="label">${t('home.export')}</span></button>
      </span>
    </div>
    ${topZone(organiseTile())}
    <div class="blocks" id="blocks">${blockOrder().map((id, index) => html`<section class="block" data-block="${id}">${blockBar(id, index)}${blocks[id]}</section>`)}</div>`);
  // the « Organiser » tile of the tiles goes up to the top of « À traiter maintenant »: height of that row and the gap
  const [top, groups] = ['.top-row', '#blocks'].map((x) => main.querySelector(x));
  new ResizeObserver(() => groups.style.setProperty('--top-room', top.querySelector('.widget') ? `${groups.offsetTop - top.offsetTop}px` : '0px')).observe(top);
  const drawTodo = mountDashboard(main, { traffic, links, switches: doc.switches, entities: doc.entities }, entityOrder);
  if (firstDraw) countUp(main);
  applyWidths(main);
  firstDraw = false;

  let bar = document.getElementById('mode-bar');
  if (!bar) {
    bar = document.createElement('div');
    bar.id = 'mode-bar';
    bar.setAttribute('role', 'toolbar');
    document.body.append(bar);
  }
  const applyMode = () => {
    document.body.classList.toggle('mode-org', mode === 'org');
    document.body.classList.toggle('mode-sel', mode === 'sel');
    modeBar(bar);
  };

  const drawTiles = () => {
    render(main.querySelector('#tiles'), tiles(doc, { endpoints, firewalls }, chosen, open, mode === 'org'));
    main.querySelectorAll('#tiles .appear').forEach((x) => x.classList.remove('appear'));   // they arrive once, with the page
    const box = main.querySelector('#tile-detail');
    if (open) render(main.querySelector('#tile-detail-in'), detail(doc, endpoints, open, entityOrder));
    box.classList.toggle('open', open !== '');
  };
  const drawEntities = () => {
    render(main.querySelector('#entities'), html`${entityCards(doc, query, filters, opened)}`);
    render(main.querySelector('#search-more'), html`${searchMore(query)}`);
    applyWidths(main.querySelector('#entities'));
  };
  // The names of the groups appear above them: the page scrolls by as much, so the tiles stay under the eyes.
  const keepInPlace = (change) => {
    const rows = [...main.querySelectorAll('#blocks .group-row')];
    const row = rows.find((r) => r.getBoundingClientRect().bottom > 0) || rows[0];
    const top = row.getBoundingClientRect().top;
    change();
    window.scrollBy({ top: row.getBoundingClientRect().top - top, behavior: 'instant' });
  };
  const setMode = (next) => keepInPlace(() => {
    mode = mode === next ? '' : next;
    if (mode === 'org') {
      query = '';
      filters.clear();
      main.querySelector('#home-search').value = '';
      main.querySelector('.toolbar .field').classList.remove('filled');
      main.querySelectorAll('[data-filter]').forEach((f) => f.classList.remove('on'));
      remember();
    }
    if (!mode) picked.clear();
    applyMode();
    drawTiles();
    drawEntities();
  });
  const saveTiles = (list) => {
    chosen = chosenTiles(list);
    setPref('home_tiles', chosen);
    if (open && !chosen.includes(open)) {   // tile taken away: its detail closes
      open = '';
      remember();
    }
  };
  const openTile = (id) => {
    const page = { access_points: 'access-points', [FIREWALL_TILE]: 'firewalls' }[id];
    if (page) {
      window.location.hash = link([page]);
      return;
    }
    open = open === id ? '' : id;
    drawTiles();
    remember();
  };
  const toggleEntity = (section, event) => {
    if (query || filters.size || mode === 'sel') return;   // while searching or choosing every entity stays open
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
  const markPicked = () => {
    main.querySelectorAll('.sw[data-id]').forEach((a) => a.classList.toggle('chosen', picked.has(Number(a.dataset.id))));
    modeBar(bar);
  };
  const moveBlock = (button) => {
    const order = [...blockOrder()];
    const id = button.closest('.block').dataset.block;
    const i = order.indexOf(id);
    const j = i + Number(button.dataset.move);
    if (j < 0 || j >= order.length) return;
    [order[i], order[j]] = [order[j], order[i]];
    setPref('home_blocks', order);
    const zone = main.querySelector('#blocks');
    order.forEach((b, k) => {
      const section = zone.querySelector(`[data-block="${b}"]`);
      zone.append(section);
      section.querySelector('[data-move="-1"]').disabled = k === 0;
      section.querySelector('[data-move="1"]').disabled = k === order.length - 1;
    });
    const moved = zone.querySelector(`[data-block="${id}"]`);
    moved.classList.remove('moved');
    void moved.offsetWidth;   // restarts the animation
    moved.classList.add('moved');
    modeBar(bar);
  };
  const addTile = async (id) => {
    saveTiles([...chosen, id]);
    if (!endpoints && needsEndpoints([id])) endpoints = await loadOptional('endpoints');
    drawTiles();
    modeBar(bar);
  };

  main.addEventListener('click', (event) => {
    const remove = event.target.closest('[data-remove]');
    if (remove) {
      event.stopPropagation();
      saveTiles(chosen.filter((id) => id !== remove.dataset.remove));
      drawTiles();
      modeBar(bar);
      return;
    }
    if (event.target.closest('.tile-add')) {   // 3.0.3: a dialog by categories with a search field
      openTileDialog({ catalogue: CATALOGUE, describe: describeTile, chosen: () => chosen, onAdd: addTile });
      return;
    }
    const days = event.target.closest('[data-free-days]');
    const threshold = event.target.closest('[data-outage-threshold]');
    if (days || threshold) {   // thresholds of 2.10.1, kept in this browser: tiles, entities and detail drawn again
      if (days) setPref('free_days', Number(days.dataset.freeDays));
      else setPref('outage_threshold', Number(threshold.dataset.outageThreshold));
      drawTiles();
      drawEntities();
      drawTodo();
      return;
    }
    const choice = event.target.closest('[data-ignore], [data-power-switch], [data-power-model], [data-power-all], [data-power-switch-off], [data-power-model-off], [data-slow], [data-desk]');
    if (choice) {   // choices on alerts (2.10.1): tiles, entities and detail drawn again
      event.preventDefault();
      event.stopPropagation();
      const d = choice.dataset;
      if (d.ignore) toggleIgnored(Number(d.ignore));
      else if (d.powerSwitch) setPowerWanted('switch', [Number(d.powerSwitch)], true);
      else if (d.powerModel) setPowerWanted('model', [d.powerModel], true);
      else if (d.powerAll) setPowerWanted('switch', d.powerAll.split(',').map(Number), true);
      else if (d.powerSwitchOff) setPowerWanted('switch', [Number(d.powerSwitchOff)], false);
      else if (d.powerModelOff) setPowerWanted('model', [d.powerModelOff], false);
      else if (d.desk) deskButtonClicked(choice);
      else {
        const [device, port, verdict] = d.slow.split('|');
        setSlowVerdict(Number(device), Number(port), verdict);
      }
      drawTiles();
      drawEntities();
      drawTodo();
      return;
    }
    const modify = event.target.closest('[data-modify]');
    if (modify) {   // « Modifier » of 2.10.1: type and name of a device, kept for every computer
      event.stopPropagation();
      openDeviceDialog({ mac: modify.dataset.modify, type: modify.dataset.type, name: modify.dataset.name, manual: Boolean(modify.dataset.manual) });
      return;
    }
    const rowLink = event.target.closest('tr[data-href]');
    if (rowLink && !event.target.closest('a, button')) {
      window.location.hash = rowLink.dataset.href;
      return;
    }
    const tileElement = event.target.closest('[data-tile]');
    if (tileElement) {
      ripple(event, tileElement);
      openTile(tileElement.dataset.tile);
      return;
    }
    const all = event.target.closest('.entity-all');
    if (all) {
      event.stopPropagation();
      const ids = [...all.closest('.entity').querySelectorAll('.sw[data-id]')].map((a) => Number(a.dataset.id));
      const every = ids.every((i) => picked.has(i));
      ids.forEach((i) => (every ? picked.delete(i) : picked.add(i)));
      markPicked();
      return;
    }
    const card = event.target.closest('.sw');
    if (card && mode) {
      event.preventDefault();   // the switch page does not open while organising or choosing
      if (mode === 'sel') {
        const id = Number(card.dataset.id);
        if (picked.has(id)) picked.delete(id);
        else picked.add(id);
        markPicked();
      }
      return;
    }
    const head = event.target.closest('.entity-head');
    if (head) {
      toggleEntity(head.closest('.entity'), event);
      return;
    }
    const move = event.target.closest('[data-move]');
    if (move) {
      moveBlock(move);
      return;
    }
    const modeButton = event.target.closest('[data-mode]');
    if (modeButton) {
      setMode(modeButton.dataset.mode);
      return;
    }
    const filter = event.target.closest('[data-filter]');
    if (filter) {
      if (mode === 'org') return;
      const id = filter.dataset.filter;
      if (filters.has(id)) filters.delete(id);
      else filters.add(id);
      filter.classList.toggle('on', filters.has(id));
      remember();
      drawEntities();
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
      const csv = exportFindings(doc, open);
      downloadCsv(`${open}.csv`, csv.header, csv.rows);
    } else if (button.dataset.action === 'export-all') {
      openExport();
    }
  });
  main.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    if (event.key === 'Enter' && event.target.matches('tr[data-href]')) {
      window.location.hash = event.target.dataset.href;
      return;
    }
    const target = event.target.closest('[data-tile], .entity-head');
    if (!target) {
      if (event.key === 'Enter' && event.target.id === 'home-search' && query) window.location.hash = link(['search'], { q: query });
      return;
    }
    if (event.target.closest('#tile-menu')) return;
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

  // « Organiser »: tiles, entities and switches are dragged into place (a switch stays in its entity), as in 2.10.1.
  let dragged = null;
  const saveOrder = () => {
    if (dragged.dataset.tileId) {
      saveTiles([...main.querySelectorAll('#tiles [data-tile-id]')].map((x) => x.dataset.tileId));
    } else if (dragged.classList.contains('entity')) {
      setPref('entity_order', [...main.querySelectorAll('#entities .entity')].map((x) => x.dataset.entity));
    } else {
      const seen = [...main.querySelectorAll('#entities .sw[data-id]')].map((x) => Number(x.dataset.id));
      const rest = byOrder(doc.switches, (x) => x.device_id, pref('switch_order')).map((x) => x.device_id).filter((id) => !seen.includes(id));
      setPref('switch_order', [...seen, ...rest]);
    }
  };
  main.addEventListener('dragstart', (event) => {
    if (mode !== 'org') return;
    dragged = event.target.closest('[data-tile-id], .sw, .entity');
    if (!dragged) return;
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', '');
    setTimeout(() => dragged && dragged.classList.add('dragged'), 0);
  });
  main.addEventListener('dragover', (event) => {
    if (!dragged) return;
    event.preventDefault();
    const selector = dragged.dataset.tileId ? '[data-tile-id]' : dragged.classList.contains('sw') ? '.sw' : '.entity';
    const target = event.target.closest(selector);
    if (!target || target === dragged || target.parentNode !== dragged.parentNode) return;
    const r = target.getBoundingClientRect();
    const after = dragged.dataset.tileId ? event.clientX > r.left + r.width / 2
      : event.clientY > r.bottom - r.height / 4 || (event.clientY > r.top + r.height / 4 && event.clientX > r.left + r.width / 2);
    target.parentNode.insertBefore(dragged, after ? target.nextSibling : target);
  });
  const dropped = () => {
    if (!dragged) return;
    dragged.classList.remove('dragged');
    saveOrder();
    dragged = null;
    modeBar(bar);
  };
  main.addEventListener('drop', (event) => {
    if (dragged) event.preventDefault();
    dropped();
  });
  main.addEventListener('dragend', dropped);

  bar.onclick = async (event) => {
    const button = event.target.closest('[data-mode-action]');
    if (!button) return;
    const action = button.dataset.modeAction;
    if (action === 'done') {
      setMode(mode);
    } else if (action === 'all') {
      doc.switches.forEach((s) => picked.add(s.device_id));
      markPicked();
    } else if (action === 'none') {
      picked.clear();
      markPicked();
    } else if (action === 'reset') {
      ['home_blocks', 'home_tiles', 'entity_order', 'switch_order'].forEach(resetPref);
      chosen = chosenTiles(pref('home_tiles'));
      const zone = main.querySelector('#blocks');
      BLOCKS.forEach((b, k) => {
        const section = zone.querySelector(`[data-block="${b}"]`);
        zone.append(section);
        section.querySelector('[data-move="-1"]').disabled = k === 0;
        section.querySelector('[data-move="1"]').disabled = k === BLOCKS.length - 1;
      });
      drawTiles();
      drawEntities();
      modeBar(bar);
    } else if (action === 'go') {
      const ids = [...picked].slice(0, 200);
      button.disabled = true;
      try {
        await request('mac_refresh', { device_ids: ids });
      } catch (error) {
        if (!(error instanceof ApiError)) throw error;
        toast(t('home.mac_refused', { reason: t(`api.${error.code}`) }), 'warning', 8000);
        button.disabled = false;
        return;
      }
      toast(t('home.mac_requested', { count: ids.length, minutes: macMinutes(ids.length) }), 'waiting', 9000);
      setMode(mode);
    }
  };
  const escape = (event) => {
    if (event.key === 'Escape' && mode && !document.querySelector('dialog[open]')) setMode(mode);
  };
  document.addEventListener('keydown', escape);
  applyMode();
  if (route.query.get('mode')) remember();   // the address says it once: a new run does not start it again
  followPointer(main, '.sw');
  makeSortable(main);
  return () => {
    document.removeEventListener('keydown', escape);
    if (parseHash().parts.length) {   // another page: the mode ends (a new run draws the home page again and keeps it)
      mode = '';
      picked.clear();
    }
    document.body.classList.remove('mode-org', 'mode-sel');
    bar.classList.remove('visible');
  };
}
