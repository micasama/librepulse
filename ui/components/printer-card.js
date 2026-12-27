// printer-card.js - toners, drums and paper trays of a printer, as bars in the colour of the toner.
// micasama - GPL-3.0-or-later

import { html } from '../core/html.js';
import { t } from '../core/i18n.js';
import { known } from '../core/equipment.js';

export function supplies(m) {
  const group = (title, list) => (list.length ? html`<div class="pr-group"><h3>${title}</h3>${list.map((c) => html`<div class="pr-line level-${c.level}"><span title="${c.name}">${c.name || t(`equipment.printer.${c.kind}`)}</span><i class="pr-bar ${c.colour || c.kind}"><u data-w="${c.percent}"></u></i><b>${known(c.percent, '%')}</b></div>`)}</div>` : '');
  const of = (...kinds) => m.consumables.filter((c) => kinds.includes(c.kind));
  return m.consumables.length ? html`<div class="pr-supplies">${group(t('equipment.printer.toner'), of('toner'))}${group(t('equipment.printer.paper'), of('paper'))}${group(t('equipment.printer.parts'), of('drum', 'waste', 'other'))}</div>` : '';
}
