// printer-card.js - toners, drums and paper trays of a printer, as bars in the colour of the toner; its worn parts; its page counters.
// micasama - GPL-3.0-or-later

import { html } from '../core/html.js';
import { t } from '../core/i18n.js';
import { known } from '../core/equipment.js';
import { copyPrices, dayText } from '../core/copies.js';
import { dateTime, number } from '../core/format.js';
import { link } from '../core/router.js';
import { partLevel, partName, partState, partsOf } from '../core/parts.js';
import { priceList } from './copies-paper.js';
import { chip } from './ui.js';

// A waste box shows the room left in it, whichever way the printer counts; when that cannot be told, what the printer says.
const roomOf = (c) => (c.kind === 'waste' ? c.room_percent ?? null : null);
const level = (c) => (roomOf(c) === null ? known(c.percent, '%') : t('equipment.printer.room', { value: roomOf(c) }));
const hint = (c) => (c.kind === 'waste' && roomOf(c) === null ? t('equipment.printer.room_unknown', { value: c.percent }) : c.name);

export function supplies(m) {
  const group = (title, list) => (list.length ? html`<div class="pr-group"><h3>${title}</h3>${list.map((c) => html`<div class="pr-line level-${c.level}"><span title="${hint(c)}">${c.name || t(`equipment.printer.${c.kind}`)}</span><i class="pr-bar ${c.colour || c.kind}"><u data-w="${roomOf(c) ?? c.percent}"></u></i><b>${level(c)}</b></div>`)}</div>` : '');
  const of = (...kinds) => m.consumables.filter((c) => kinds.includes(c.kind));
  return m.consumables.length ? html`<div class="pr-supplies">${group(t('equipment.printer.toner'), of('toner'))}${group(t('equipment.printer.paper'), of('paper'))}${group(t('equipment.printer.parts'), of('drum', 'waste', 'other'))}</div>` : '';
}

// The wear parts that need a word: what the printer says of them, or a figure to be checked.
export function wornParts(m, every = false) {
  const list = partsOf(m).filter((p) => every || ['critical', 'warning', 'info'].includes(partLevel(p)));
  return list.length ? html`<div class="pr-worn${every ? ' all' : ''}"><h3 class="eq-title">${t('parts.title')}</h3>${list.map((p) => html`<p class="wear-${partLevel(p)}">${chip(partLevel(p), partState(p))} <b>${partName(p)}</b>${every && p.left_percent !== null ? html` <span>${number(p.left_percent)} %</span>` : ''}${p.message ? html` <span>«&nbsp;${p.message}&nbsp;»</span>` : ''}</p>`)}<a class="button ghost small" href="${link(['parts'])}">${t('parts.all')} →</a></div>` : '';
}

// Its page counters, with the pages of this month. A brand that does not count black and colour apart gives its total only.
const COUNTERS = [['mono', 'mono'], ['low', 'low'], ['colour', 'colour'], ['total', '']];

export function pageCounter(m) {
  const { pages } = m;
  if (!pages) return '';
  const added = (k) => (!pages.month || pages.month[k] === null ? '' : t(pages.month.since ? 'copies.added_since' : 'copies.added_month', { count: pages.month[k], n: number(pages.month[k]), day: pages.month.since ? dayText(pages.month.since) : '' }));
  const tiles = COUNTERS.filter(([k]) => pages[k] !== null);
  const uses = ['copies', 'prints'].filter((k) => pages[k] !== null).map((k) => t(`copies.use.${k}`, { count: pages[k], n: number(pages[k]) }));
  return html`<section class="cp"><h3 class="eq-title">${t('copies.counter')}</h3>
    <div class="cp-tiles">${tiles.map(([k, dot]) => html`<div class="cp-tile" data-count="${k}"><span>${dot ? html`<i class="cp-dot ${dot}"></i>` : ''}${t(`copies.kind.${k}`)}</span><b>${number(pages[k])}</b><small>${added(k)}</small></div>`)}</div>
    <p class="cp-uses">${uses.length ? html`${t('copies.uses', { list: uses.join(', ') })} · ` : ''}${t('copies.read_at', { date: dateTime(pages.read_at) })}${pages.mono === null ? html` · ${t('copies.total_only')}` : ''}</p>
    <div class="cp-bar"><label for="copies-period-${m.device_id}"><span>${t('copies.period_name')}</span><select id="copies-period-${m.device_id}" data-print-period>${['month', 'last_month', 'year'].map((k) => html`<option value="${k}">${t(`copies.usual_${k}`)}</option>`)}</select></label>
      <button type="button" class="button" data-print-counters>${t('copies.print_counters')}</button><a class="button ghost" href="${link(['copies'], { printer: m.device_id })}">${t('copies.more')} →</a></div>
    <p class="cp-uses">${priceList(copyPrices(), pages.low !== null) || t('copies.no_price')}</p><p class="cp-error" data-print-said role="status"></p></section>`;
}
