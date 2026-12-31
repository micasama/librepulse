// printer-card.js - toners, drums and paper trays of a printer, as bars in the colour of the toner.
// micasama - GPL-3.0-or-later

import { html } from '../core/html.js';
import { t } from '../core/i18n.js';
import { known } from '../core/equipment.js';

// A waste box shows the room left in it, whichever way the printer counts; when that cannot be told, what the printer says.
const roomOf = (c) => (c.kind === 'waste' ? c.room_percent ?? null : null);
const level = (c) => (roomOf(c) === null ? known(c.percent, '%') : t('equipment.printer.room', { value: roomOf(c) }));
const hint = (c) => (c.kind === 'waste' && roomOf(c) === null ? t('equipment.printer.room_unknown', { value: c.percent }) : c.name);

export function supplies(m) {
  const group = (title, list) => (list.length ? html`<div class="pr-group"><h3>${title}</h3>${list.map((c) => html`<div class="pr-line level-${c.level}"><span title="${hint(c)}">${c.name || t(`equipment.printer.${c.kind}`)}</span><i class="pr-bar ${c.colour || c.kind}"><u data-w="${roomOf(c) ?? c.percent}"></u></i><b>${level(c)}</b></div>`)}</div>` : '');
  const of = (...kinds) => m.consumables.filter((c) => kinds.includes(c.kind));
  return m.consumables.length ? html`<div class="pr-supplies">${group(t('equipment.printer.toner'), of('toner'))}${group(t('equipment.printer.paper'), of('paper'))}${group(t('equipment.printer.parts'), of('drum', 'waste', 'other'))}</div>` : '';
}
