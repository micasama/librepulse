// equipment-finder.js - the search of the page « Équipements »: a field that finds a device by its name, address, MAC, brand,
// model, switch, port or description, four filters, and the list of what is found. mountFinder() keeps the filters in the
// address of the page, so that a search can be bookmarked or sent.
// micasama - GPL-3.0-or-later

import { html, render } from '../core/html.js';
import { code, t } from '../core/i18n.js';
import { canWrite } from '../core/api.js';
import { compare, number } from '../core/format.js';
import { brandPlate } from '../core/brands.js';
import { icon, tileIcon } from '../core/icons.js';
import { tile } from './tiles.js';
import { downloadCsv } from '../core/csv.js';
import { link, replaceQuery } from '../core/router.js';
import { FAMILIES, STATES, inKind, ordered, search } from '../core/inventory.js';
import { reasonText } from '../core/equipment.js';
import { chip, deviceBadge, empty } from './ui.js';
import { followedButton, openDeviceDialog, openFollowedDialog } from './device-dialog.js';

const PAGE = 60;
const FILTERS = ['q', 'state', 'brand', 'entity'];

function line(x, entities, editable) {
  const at = x.where;
  const port = at ? link(['switch', at.id], { port: at.port_id }) : '';
  const d = x.device;
  return html`<tr class="level-${x.level}"${x.href ? html` data-href="${x.href}" tabindex="0"` : ''}>
    <td><span class="device-cell">${deviceBadge(x.type, x.brand, 34)}<span><b>${x.name || x.addresses[0] || x.macs[0] || t('equipment.unnamed')}</b><small class="sub">${[code('device_type', x.type), x.model].filter(Boolean).join(' · ')}</small></span></span></td>
    <td class="nowrap">${x.addresses[0] || '—'}<small class="sub">${x.macs[0] || ''}</small></td>
    <td>${brandPlate(x.brand, '—')}</td>
    <td>${at ? html`<a href="${port}"><b class="port-name">${at.port}</b> · ${at.name}</a><small class="sub">${[at.description, at.behind ? t('device.behind_port', { count: at.behind }) : ''].filter(Boolean).join(' · ')}</small>` : '—'}</td>
    <td>${entities.get(x.entity) || x.place || '—'}${entities.get(x.entity) && x.place ? html`<small class="sub">${x.place}</small>` : ''}</td>
    <td>${chip(x.level, x.stateText)}${x.state === 'watch' && x.key[0] === 'm' ? html`<small class="sub">${x.own.reasons.slice(0, 1).map(reasonText)}</small>` : ''}</td>
    <td>${editable && d ? html`<button type="button" class="modify-button" data-modify="${d.mac}" data-type="${d.type}" title="${t('device.correct')}">${t('device.edit')}</button>` : x.own ? followedButton(x.own, 'modify-button') : ''}</td></tr>`;
}

const count = (items, of) => {
  const n = new Map();
  items.forEach((x) => of(x) && n.set(of(x), (n.get(of(x)) || 0) + 1));
  return n;
};

// kind: the list of one tab or type, '' for everything. always: the list is shown even without a search. onSearch(on): the page
// hides what is under the field while something is asked.
export function mountFinder(root, { items, entities }, { kind = '', kindName = () => '', always = false, query, onSearch = () => {}, home = '', kindPicture = () => '', pages = {} }) {
  const all = kind ? items.filter((x) => inKind(x, kind)) : items;
  const asked = Object.fromEntries(FILTERS.map((k) => [k, query.get(k) || '']));
  asked.find = kind ? '' : query.get('find') || '';
  let shown = PAGE;
  const editable = canWrite();
  render(root, html`<section class="card eq-find"><div class="eq-find-line"><div class="field">${icon('search', 18)}<input type="search" id="equipment-search" autocomplete="off" value="${asked.q}" placeholder="${kind ? t('equipment.find.placeholder_kind', { name: kindName(kind).toLowerCase() }) : t('equipment.find.placeholder')}" aria-label="${t('equipment.find.label')}"></div>
      <div class="eq-find-filters" id="equipment-filters"></div></div>${home ? '' : html`<div class="eq-find-kinds" id="equipment-kinds"></div>`}</section>${home ? html`<div class="tiles eq-shortcuts eq-states" id="equipment-states"></div>` : ''}
    ${home === 'B' ? html`<div class="eq-browse"><nav class="card eq-menu" id="equipment-kinds" aria-label="${t('equipment.browse.types')}"></nav><div id="equipment-found"></div></div>` : html`${home ? html`<div id="equipment-kinds" class="eq-find-kinds"></div>` : ''}<div id="equipment-found"></div>`}`);
  const input = root.querySelector('#equipment-search');
  const active = () => Object.values(asked).some(Boolean);
  const found = (without = '') => search(all, { ...asked, kind: asked.find, ...(without ? { [without]: '' } : {}) });

  const choice = (key, options, title) => html`<label class="eq-choice${asked[key] ? ' on' : ''}"><span>${title}</span><select data-find="${key}"><option value="">${t('equipment.find.every')}</option>
    ${options.map(([value, text, n]) => html`<option value="${value}"${value === asked[key] ? ' selected' : ''}>${text} (${number(n)})</option>`)}</select></label>`;
  const kept = (n, key, name) => [...n].map(([value, k]) => [value, name(value), k]).concat(asked[key] && !n.has(asked[key]) ? [[asked[key], name(asked[key]), 0]] : []);
  const drawFilters = () => {
    const [states, brands, sites] = ['state', 'brand', 'entity'].map((k) => found(k));
    const stateCount = STATES.map((s) => [s, t(`equipment.find.state.${s}`), search(states, { state: s }).length]).filter(([s, , n]) => n || s === asked.state);
    render(root.querySelector('#equipment-filters'), html`${choice('state', stateCount, t('equipment.find.by_state'))}
      ${choice('brand', kept(count(brands, (x) => x.brand), 'brand', (b) => b).sort((a, b) => b[2] - a[2] || compare(a[1], b[1])), t('equipment.find.by_brand'))}
      ${entities.size > 1 ? choice('entity', kept(count(sites, (x) => x.entity), 'entity', (e) => entities.get(e) || e).sort((a, b) => compare(a[1], b[1])), t('equipment.find.by_entity')) : ''}
      ${active() ? html`<button type="button" class="button ghost small" data-find-clear>${t('equipment.find.clear')}</button>` : ''}`);
  };
  const drawStates = () => {
    if (!home) return;
    const n = (state) => search(found('state'), { state }).length;
    const one = (state, value, picture, level = '') => tile(value, t(`equipment.browse.${state || 'all'}`, { count: value }), picture, { note: t(`equipment.browse.${state || 'all'}_note`), level: value ? level : 'calm', classes: `click${asked.state === state && (state || home === 'B') ? ` open${state ? '' : ' eq-every'}` : ''}`,
      attributes: html` role="button" tabindex="0" data-find-state="${state}" aria-pressed="${String(asked.state === state)}"` });
    render(root.querySelector('#equipment-states'), html`${one('', n(''), 'network')}${one('watch', n('watch'), 'health', 'warning')}${one('offline', n('offline'), 'outage', 'alert')}${one('seen', n('seen'), 'ports')}`);
  };
  const menu = () => {
    const n = count(found(), (x) => x.kind);
    const bad = count(found().filter((x) => x.followed && !x.quiet && ['watch', 'offline'].includes(x.state)), (x) => x.kind);
    const item = (k, text, value, pic, alert) => html`<button type="button" class="${k === asked.find ? 'on' : ''}" data-find-kind="${k}" aria-pressed="${String(k === asked.find)}">${pic}<span>${text}</span>${alert && alert !== value ? html`<i class="eq-bad" title="${t('equipment.browse.watch')}">${number(alert)}</i>` : ''}<b>${number(value)}</b></button>`;
    const every = search(all, { ...asked, kind: '' });
    const m = count(every, (x) => x.kind);
    return html`${item('', t('equipment.browse.every_type'), every.length, icon('organise', 18), 0)}${Object.entries(FAMILIES).map(([family, kinds]) => {
      const shownKinds = kinds.filter((k) => m.get(k) || k === asked.find);
      return shownKinds.length || (pages[family] && !active()) ? html`<h3>${t(`equipment.home.family.${family}`)}</h3>${active() ? '' : pages[family] || ''}${shownKinds.map((k) => item(k, kindName(k), m.get(k) || 0, tileIcon(kindPicture(k), 18), (asked.find ? count(every.filter((x) => x.followed && !x.quiet && ['watch', 'offline'].includes(x.state)), (x) => x.kind) : bad).get(k)))}` : '';
    })}${active() ? '' : pages.foot || ''}`;
  };
  const drawList = () => {
    const list = active() || always ? ordered(found()) : null;
    root.querySelector('.eq-find .field').classList.toggle('filled', asked.q.trim() !== '');
    onSearch(active());
    const box = root.querySelector('#equipment-found');
    const kinds = root.querySelector('#equipment-kinds');
    if (!list) {
      render(box, html``);
      render(kinds, html``);
      return;
    }
    if (home === 'B') render(kinds, menu());
    const byKind = kind || home === 'B' ? [] : [...count(search(all, { ...asked, kind: '' }), (x) => x.kind)].sort((a, b) => b[1] - a[1]);
    if (home !== 'B') render(kinds, byKind.length > 1 || asked.find ? html`${[['', byKind.reduce((n, [, k]) => n + k, 0)], ...byKind].map(([k, n]) => html`<button type="button" class="filter${k === asked.find ? ' on' : ''}" data-find-kind="${k}" aria-pressed="${String(k === asked.find)}">${k ? kindName(k) : t('equipment.all')} <b>${number(n)}</b></button>`)}` : html``);
    render(box, list.length ? html`<section class="card eq-found"><div class="detail-title"><h2>${asked.find && home ? html`${kindName(asked.find)} <small>${number(list.length)}</small>` : t('equipment.find.found', { count: list.length }).replace(String(list.length), number(list.length))}</h2>${asked.find && home ? html`<a class="ups-open" href="${link(['equipment'], { kind: asked.find })}">${t('equipment.browse.open_page')} →</a>` : ''}
        <button type="button" class="button small push" data-find-export>${icon('download', 14)}${t('common.export_csv')}</button></div>
      <div class="detail-scroll"><table class="detail-table"><thead><tr>${['device', 'address', 'brand', 'place', 'entity', 'state'].map((c) => html`<th>${t(`equipment.find.col.${c}`)}</th>`)}<th></th></tr></thead>
        <tbody>${list.slice(0, shown).map((x) => line(x, entities, editable))}</tbody></table></div>
      ${list.length > shown ? html`<button type="button" class="button ghost eq-more" data-find-more>${t('equipment.find.more', { count: Math.min(PAGE * 3, list.length - shown), left: list.length - shown })}</button>` : ''}</section>`
      : html`<section class="card">${empty(t('equipment.find.nothing'))}</section>`);
  };
  const draw = () => {
    drawFilters();
    drawStates();
    drawList();
  };
  const change = (key, value) => {
    asked[key] = value;
    shown = PAGE;
    replaceQuery({ ...(kind ? { kind } : {}), ...asked });
    draw();
  };

  input.addEventListener('input', () => change('q', input.value));
  root.addEventListener('change', (event) => {
    if (event.target.dataset.find) change(event.target.dataset.find, event.target.value);
  });
  root.addEventListener('click', (event) => {
    const state = event.target.closest('[data-find-state]');
    if (state) {
      change('state', asked.state === state.dataset.findState ? '' : state.dataset.findState);
      return;
    }
    const button = event.target.closest('button');
    if (!button) return;
    const d = button.dataset;
    if ('findKind' in d) change('find', d.findKind);
    else if ('findMore' in d) {
      shown += PAGE * 3;
      drawList();
    } else if ('findClear' in d) {
      Object.keys(asked).forEach((k) => { asked[k] = ''; });
      input.value = '';
      change('q', '');
      input.focus();
    } else if ('findExport' in d) {
      downloadCsv(`${kind || 'equipment'}.csv`, ['device', 'type', 'address', 'mac', 'brand', 'switch', 'port', 'description', 'entity', 'place', 'state'].map((c) => t(`equipment.find.csv.${c}`)),
        ordered(found()).map((x) => [x.name, code('device_type', x.type), x.addresses.join(' '), x.macs.join(' '), x.brand, x.where ? x.where.name : '', x.where ? x.where.port : '', x.where ? x.where.description : '', entities.get(x.entity) || '', x.place, x.stateText]));
    } else if (d.modify) {
      const { device } = all.find((x) => x.device && x.device.mac === d.modify);
      openDeviceDialog(device);
    } else if (d.followed) openFollowedDialog(all.find((x) => x.own && String(x.own.device_id) === d.followed).own);
  });
  draw();
}
