// equipment-browse.js - the overview of the page « Équipements », around the list of the search (components/equipment-finder.js):
// four tiles for the states under the field, and the menu of the types beside the list. Every number follows the search.
// micasama - GPL-3.0-or-later

import { html } from '../core/html.js';
import { t } from '../core/i18n.js';
import { number } from '../core/format.js';
import { icon, tileIcon } from '../core/icons.js';
import { link } from '../core/router.js';
import { FAMILIES, inKind, search } from '../core/inventory.js';
import { noteBadge } from './alert-notes.js';
import { tile } from './tiles.js';

const atFault = (x) => x.followed && !x.quiet && ['watch', 'offline'].includes(x.state);

// items: what the other filters leave; chosen: the state asked for, '' for all.
export function stateTiles(items, chosen) {
  const one = (state, picture, level) => {
    const list = search(items, { state });
    const key = state || 'all';
    const loud = state === 'seen' || !state ? list.length : list.some(atFault);   // an ignored outage is counted, in grey
    const on = state === chosen;
    return tile(list.length, t(`equipment.browse.${key}`, { count: list.length }), picture, { note: t(`equipment.browse.${key}_note`), level: loud ? level : 'calm', classes: `click${on ? ' open' : ''}${state ? '' : ' eq-every'}`,
      attributes: html` role="button" tabindex="0" data-find-state="${state}" aria-pressed="${String(on)}"` });
  };
  return html`${one('', 'network', '')}${one('watch', 'health', 'warning')}${one('offline', 'outage', 'alert')}${one('seen', 'ports', '')}`;
}

// items: what the other filters leave; chosen: the kind asked for; whole: nothing is asked for.
// pages: { network: [{ href, picture, name, count }], … } things that have their own page, shown while nothing is searched; hidden: kinds one of them stands for.
export function kindMenu(items, chosen, whole, { kindName, kindPicture, pages = {}, hidden = [] }) {
  const mixed = items.some((x) => !atFault(x));   // once only the faulty ones are left, their number says nothing more
  const entry = (kind, picture, text, list) => {
    const bad = list.filter(atFault).length;
    return html`<button type="button" class="${kind === chosen ? 'on' : ''}" data-find-kind="${kind}" aria-pressed="${String(kind === chosen)}">${picture}<span>${text}</span>${kind && bad && mixed ? html`<i class="eq-bad" title="${t('equipment.browse.at_fault', { count: bad })}">${number(bad)}</i>` : ''}<b>${number(list.length)}</b></button>`;
  };
  const family = (name) => {
    const own = whole ? (pages[name] || []).filter((p) => p.count) : [];
    const kinds = FAMILIES[name].map((kind) => [kind, items.filter((x) => inKind(x, kind))]).filter(([kind, list]) => kind === chosen || (list.length && !(whole && hidden.includes(kind))));
    return own.length || kinds.length ? html`<h3>${t(`equipment.home.family.${name}`)}</h3>${own.map((p) => html`<a href="${p.href}">${tileIcon(p.picture, 18)}<span>${p.name}</span><b>${number(p.count)} ↗</b></a>`)}${kinds.map(([kind, list]) => entry(kind, tileIcon(kindPicture(kind), 18), kindName(kind), list))}` : '';
  };
  const ignored = whole ? items.filter((x) => x.own && x.own.ignored && x.own.ignored.length) : [];
  return html`${entry('', icon('organise', 18), t('equipment.browse.every_type'), items)}${Object.keys(FAMILIES).map(family)}
    ${ignored.length ? html`<h3>${t('ignored_alerts.title_list')}</h3><p class="eq-quiet">${ignored.map((x) => html`<span><a href="${x.href}">${x.name}</a>${noteBadge(x.own)}</span>`)}</p>` : ''}`;
}

export const kindPageLink = (kind) => html`<a class="ups-open" href="${link(['equipment'], { kind })}">${t('equipment.browse.open_page')} →</a>`;
