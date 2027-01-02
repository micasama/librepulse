// equipment-finder.js - the page « Équipements » under its header: a field that finds a device by its name, address, MAC, brand,
// model, switch, port or description, three filters, the states and what there is to do as tiles, the menu of the types
// (components/equipment-browse.js) and the list, one line per equipment (components/row-list.js). Everything is chosen here, the
// page never changes; what is asked stays in the address, so that a search can be bookmarked or sent.
// micasama - GPL-3.0-or-later

import { html, render } from '../core/html.js';
import { code, t } from '../core/i18n.js';
import { compare, number } from '../core/format.js';
import { icon } from '../core/icons.js';
import { downloadCsv } from '../core/csv.js';
import { replaceQuery } from '../core/router.js';
import { STATES, ordered, search } from '../core/inventory.js';
import { kindMenu, stateTiles } from './equipment-browse.js';
import { openDeviceDialog, openFollowedDialog } from './device-dialog.js';
import { rowList } from './row-list.js';

const FILTERS = ['q', 'state', 'brand', 'entity'];

const count = (items, of) => {
  const n = new Map();
  items.forEach((x) => of(x) && n.set(of(x), (n.get(of(x)) || 0) + 1));
  return n;
};

// kind: the type asked by the address; line: the filter of its list (row-list.js). look(kind, items): what goes with a type,
// { filters, label, legend, note, tiles }. rows: row, body, actions, fill and onOpen of row-list.js. browse: kindPicture, pages, hidden.
export function mountFinder(root, { items, entities }, { kind = '', line = '', kindName, query, browse, look, rows }) {
  const asked = Object.fromEntries(FILTERS.map((k) => [k, query.get(k) || '']));
  asked.kind = kind;
  if (line === 'offline' && !asked.state) asked.state = line;   // addresses of LibrePulse 3.3
  let only = line === 'offline' ? '' : line;   // the line of filters over the list
  render(root, html`<section class="card eq-find"><div class="eq-find-line"><div class="field">${icon('search', 18)}<input type="search" id="equipment-search" autocomplete="off" value="${asked.q}" aria-label="${t('equipment.find.label')}"></div>
      <div class="eq-find-filters" id="equipment-filters"></div></div></section>
    <div class="tiles eq-shortcuts eq-states" id="equipment-states"></div>
    <div class="eq-browse"><nav class="card eq-menu" id="equipment-kinds" aria-label="${t('equipment.browse.types')}"></nav>
      <section class="card eq-list"><div class="detail-title"><h2 id="equipment-title"></h2><button type="button" class="button small push" data-find-export>${icon('download', 14)}${t('common.export_csv')}</button></div><div id="equipment-rows"></div></section></div>`);
  const input = root.querySelector('#equipment-search');
  const found = (without = '') => search(items, { ...asked, ...(without ? { [without]: '' } : {}) });
  const keep = () => replaceQuery({ ...asked, filter: only });
  const list = rowList(root.querySelector('#equipment-rows'), { ...rows, onFilter: (key) => {
    only = key;
    keep();
    drawTiles();
  } });

  const choice = (key, options, title) => html`<label class="eq-choice${asked[key] ? ' on' : ''}"><span>${title}</span><select data-find="${key}"><option value="">${t('equipment.find.every')}</option>
    ${options.map(([value, text, n]) => html`<option value="${value}"${value === asked[key] ? ' selected' : ''}>${text} (${number(n)})</option>`)}</select></label>`;
  const kept = (n, key, name) => [...n].map(([value, k]) => [value, name(value), k]).concat(asked[key] && !n.has(asked[key]) ? [[asked[key], name(asked[key]), 0]] : []);
  const drawFilters = () => {
    const [states, brands, sites] = ['state', 'brand', 'entity'].map((k) => found(k));
    const stateCount = STATES.map((s) => [s, t(`equipment.find.state.${s}`), search(states, { state: s }).length]).filter(([s, , n]) => n || s === asked.state);
    render(root.querySelector('#equipment-filters'), html`${choice('state', stateCount, t('equipment.find.by_state'))}
      ${choice('brand', kept(count(brands, (x) => x.brand), 'brand', (b) => b).sort((a, b) => b[2] - a[2] || compare(a[1], b[1])), t('equipment.find.by_brand'))}
      ${entities.size > 1 ? choice('entity', kept(count(sites, (x) => x.entity), 'entity', (e) => entities.get(e) || e).sort((a, b) => compare(a[1], b[1])), t('equipment.find.by_entity')) : ''}
      ${FILTERS.some((k) => asked[k]) ? html`<button type="button" class="button ghost small" data-find-clear>${t('equipment.find.clear')}</button>` : ''}`);
  };
  const again = (draw) => {   // drawn again under the keyboard: the focus stays where it was
    const at = document.activeElement;
    const key = root.contains(at) ? ['findState', 'findKind', 'findLine'].find((k) => k in at.dataset) : '';
    const old = key ? `[data-${key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}="${at.dataset[key]}"]` : '';
    draw();
    if (old && root.querySelector(old)) root.querySelector(old).focus();
  };
  let first = true;
  const drawTiles = () => again(() => {
    const tiles = root.querySelector('#equipment-states');
    render(tiles, html`${stateTiles(found('state'), asked.state)}${look(asked.kind, found('state')).tiles(only)}`);
    if (!first) tiles.querySelectorAll('.appear').forEach((x) => x.classList.remove('appear'));
    first = false;
  });
  const drawKinds = () => again(() => render(root.querySelector('#equipment-kinds'), kindMenu(search(items, { ...asked, kind: '' }), asked.kind, !FILTERS.some((k) => asked[k]), { kindName, ...browse })));
  const draw = () => {
    const shown = found();
    root.querySelector('.eq-find .field').classList.toggle('filled', asked.q.trim() !== '');
    input.placeholder = asked.kind ? t('equipment.find.placeholder_kind', { name: kindName(asked.kind).toLowerCase() }) : t('equipment.find.placeholder');
    render(root.querySelector('#equipment-title'), asked.kind ? html`${kindName(asked.kind)} <small>${number(shown.length)}</small>` : html`${t('equipment.find.found', { count: shown.length, n: number(shown.length) })}`);
    drawFilters();
    drawTiles();
    drawKinds();
    list.show(shown, { ...look(asked.kind, shown), kind: asked.kind, filter: only });
  };
  const change = (key, value) => {
    if (key === 'kind' && value !== asked.kind) only = '';
    asked[key] = value;
    keep();
    draw();
  };

  input.addEventListener('input', () => change('q', input.value));
  root.addEventListener('change', (event) => {
    if (event.target.dataset.find) change(event.target.dataset.find, event.target.value);
  });
  const pickTile = (target) => {
    const tile = target.closest('[data-find-state], [data-find-line]');
    if (!tile) return false;
    const { findState, findLine } = tile.dataset;
    if (findLine) list.choose(only === findLine ? '' : findLine);
    else change('state', asked.state === findState ? '' : findState);
    return true;
  };
  root.addEventListener('keydown', (event) => {
    if (['Enter', ' '].includes(event.key) && pickTile(event.target)) event.preventDefault();
  });
  root.addEventListener('click', (event) => {
    if (pickTile(event.target)) return;
    const button = event.target.closest('button');
    if (!button) return;
    const d = button.dataset;
    if ('findKind' in d) {
      change('kind', d.findKind);
      const top = root.querySelector('.eq-browse').getBoundingClientRect().top;   // far down a long list: back to its start
      if (top < 0) window.scrollBy({ top: top - 90 });
    } else if ('findClear' in d) {
      FILTERS.forEach((k) => { asked[k] = ''; });
      input.value = '';
      change('q', '');
      input.focus();
    } else if ('findExport' in d) {
      downloadCsv(`${asked.kind || 'equipment'}.csv`, ['device', 'type', 'address', 'mac', 'brand', 'switch', 'port', 'description', 'entity', 'place', 'state'].map((c) => t(`equipment.find.csv.${c}`)),
        ordered(found()).map((x) => [x.name, code('device_type', x.type), x.addresses.join(' '), x.macs.join(' '), x.brand, x.where ? x.where.name : '', x.where ? x.where.port : '', x.where ? x.where.description : '', entities.get(x.entity) || '', x.place, x.stateText]));
    } else if (d.modify) {
      openDeviceDialog(items.find((x) => x.device && x.device.mac === d.modify).device);
    } else if (d.followed) openFollowedDialog(items.find((x) => x.own && String(x.own.device_id) === d.followed).own);
  });
  draw();
}
