// tile-dialog.js - « Ajouter une vignette » (3.0.3): a dialog in the style of « Paramètres », the catalogue of tiles
// grouped by category in a menu on the left, a search field, one card per tile with its « Ajouter » button; the tiles
// already on the page are marked. Replaces the long drop-down list of 2.10.1.
// micasama - GPL-3.0-or-later

import { html, render } from '../core/html.js';
import { t } from '../core/i18n.js';
import { icon, tileIcon } from '../core/icons.js';

// Categories of the menu: the base tiles by subject, then the tiles of connected devices (« device_<type> »).
const BASE = {
  ports: ['ports', 'loops', 'tree_changes', 'errors', 'outages', 'free', 'slow_10', 'slow_100'],
  switches: ['switches', 'unreachable', 'health', 'firmware', 'lost_neighbours', 'desk_switch'],
  wifi: ['access_points', 'device_access_point', 'device_wifi_client', 'device_wifi_controller'],
};
const PICTURES = { all: 'organise', ports: 'plug', switches: 'switch', wifi: 'wifi', devices: 'workstation' };

function categoryOf(id) {
  const found = Object.entries(BASE).find(([, list]) => list.includes(id));
  return found ? found[0] : 'devices';
}

// catalogue: ids in their order; describe(id) -> { name, description, picture }; chosen(): ids on the page now;
// onAdd(id): adds the tile (the dialog stays open, the card says it is added).
export function openTileDialog({ catalogue, describe, chosen, onAdd, max = 24 }) {
  const dialog = document.createElement('dialog');
  dialog.className = 'modal settings-dialog tile-dialog';
  dialog.setAttribute('aria-labelledby', 'tile-dialog-title');
  document.body.append(dialog);
  const categories = ['all', 'ports', 'switches', 'wifi', 'devices'];
  let category = 'all';
  render(dialog, html`<form method="dialog">
    <div class="dialog-head"><h2 id="tile-dialog-title">${t('home.tile_dialog.title')}</h2><button class="dialog-close" value="close" title="${t('common.close')}">×</button></div>
    <div class="settings-tabs" role="tablist" aria-orientation="vertical" aria-label="${t('home.tile_dialog.categories')}"><div class="settings-group" role="presentation">
      ${categories.map((c) => html`<button type="button" role="tab" data-category="${c}">${icon(PICTURES[c], 17)}<span>${t(`home.tile_dialog.category.${c}`)}</span><em class="tile-count" data-count="${c}"></em></button>`)}</div></div>
    <div class="settings-crumb tile-search"><div class="field">${icon('search', 14)}<input type="search" id="tile-search" autocomplete="off" placeholder="${t('home.tile_dialog.search')}" aria-label="${t('home.tile_dialog.search')}"></div></div>
    <div class="settings-page" id="tile-page" role="tabpanel"></div>
    <div class="settings-message" id="tile-message" role="status"></div></form>`);
  const page = dialog.querySelector('#tile-page');
  const search = dialog.querySelector('#tile-search');

  const draw = () => {
    const q = search.value.trim().toLowerCase();
    const on = new Set(chosen());
    const full = on.size >= max;
    const matches = (id) => {
      const d = describe(id);
      return q === '' || `${d.name} ${d.description}`.toLowerCase().includes(q);
    };
    dialog.querySelectorAll('[data-category]').forEach((b) => {
      b.classList.toggle('active', b.dataset.category === category);
      b.setAttribute('aria-selected', String(b.dataset.category === category));
    });
    categories.forEach((c) => {
      const n = catalogue.filter((id) => (c === 'all' || categoryOf(id) === c) && matches(id)).length;
      dialog.querySelector(`[data-count="${c}"]`).textContent = String(n);
    });
    const list = catalogue.filter((id) => (category === 'all' || categoryOf(id) === category) && matches(id));
    render(page, list.length ? html`<div class="tile-cards">${list.map((id) => {
      const d = describe(id);
      const added = on.has(id);
      return html`<div class="settings-card tile-card${added ? ' added' : ''}" data-card="${id}"><span class="add-icon">${tileIcon(d.picture, 20)}</span>
        <div><h4>${d.name}</h4><p>${d.description}</p></div>
        ${added ? html`<span class="chip chip-ok tile-added">${t('home.tile_dialog.added')}</span>`
          : html`<button type="button" class="dialog-button" data-add="${id}"${full ? ' disabled' : ''}>${icon('plus', 13)}${t('home.tile_add_one')}</button>`}</div>`;
    })}</div>` : html`<p class="settings-note">${t('home.tile_dialog.none')}</p>`);
    render(dialog.querySelector('#tile-message'), html`${full ? t('home.tile_dialog.full', { count: max }) : ''}`);
  };

  dialog.addEventListener('click', (event) => {
    const tab = event.target.closest('[data-category]');
    if (tab) {
      category = tab.dataset.category;
      draw();
      return;
    }
    const add = event.target.closest('[data-add]');
    if (add && !add.disabled) {
      onAdd(add.dataset.add);
      draw();
    }
  });
  search.addEventListener('input', () => {
    search.parentElement.classList.toggle('filled', search.value.trim() !== '');
    if (search.value.trim()) category = 'all';
    draw();
  });
  dialog.addEventListener('close', () => dialog.remove());
  draw();
  dialog.showModal();
  search.focus();
  return dialog;
}
