// copies-paper.js - table and paper of the report of the copies: for the report (views/copies.js) and for the button of the page
// of a printer, which prints its counters and what they cost.
// micasama - GPL-3.0-or-later

import { html } from '../core/html.js';
import { t, language } from '../core/i18n.js';
import { loadOptional } from '../core/data.js';
import { loadEquipment } from '../core/equipment.js';
import { dateTime, number } from '../core/format.js';
import { plain } from '../core/inventory.js';
import { COLOURS, copyPrices, dayOf, dayText, hasPrices, periods, printersOf, report } from '../core/copies.js';
import { printReport } from './export.js';

const euros = (v, digits = 2) => (v === null ? '–' : new Intl.NumberFormat(language(), { style: 'currency', currency: 'EUR', minimumFractionDigits: digits, maximumFractionDigits: Math.max(digits, 6) }).format(v));
const count = (v) => (v === null ? '–' : number(v));
export const groupName = (name) => name || t('copies.no_site');

// What the reader must know of a line before charging it.
export const remarks = (r) => [
  r.since ? t('copies.since', { day: dayText(r.since) }) : '',
  r.stale ? t('copies.stale', { day: dayText(r.stale) }) : '',
  r.restarted ? t('copies.restarted') : '',
  r.pages.mono === null ? t('copies.total_only') : '',
  r.gone ? t('copies.gone') : '',
].filter(Boolean);

export function table(found, shown) {
  const { low, priced } = shown;
  const kinds = COLOURS.filter((k) => k !== 'low' || low);
  const cell = (r, k) => html`<td class="num"><b>${count(r.pages[k])}</b>${r.pages[k] === null || r.restarted ? '' : html`<small>${number(r.start[k])} → ${number(r.end[k])}</small>`}</td>`;
  const sums = (x) => html`${kinds.map((k) => html`<td class="num">${count(x.pages[k])}</td>`)}<td class="num">${number(x.pages.total)}</td>${priced ? html`<td class="num">${euros(x.amount)}</td>` : ''}`;
  const alone = found.rows.length === 1;   // its line says it all: no subtotal, and the counter under its total
  const width = kinds.length + (priced ? 2 : 1);
  return html`<table class="ct"><thead><tr><th>${t('copies.printer')}</th>${kinds.map((k) => html`<th class="num">${t(`copies.short.${k}`)}</th>`)}<th class="num">${t('copies.kind.total')}</th>${priced ? html`<th class="num">${t('copies.amount')}</th>` : ''}</tr></thead>
    <tbody>${found.groups.map((g) => html`${alone && !g.name ? '' : html`<tr class="site"><td>${groupName(g.name)}</td><td colspan="${width}"></td></tr>`}${g.rows.map((r) => html`<tr class="machine"><td>${r.name}<small>${[r.model, r.serial].filter(Boolean).join(' · ')}</small>${remarks(r).map((x) => html`<small class="remark">${x}</small>`)}</td>
      ${kinds.map((k) => cell(r, k))}${alone || r.pages.mono === null ? cell(r, 'total') : html`<td class="num"><b>${number(r.pages.total)}</b></td>`}${priced ? html`<td class="num">${euros(r.amount)}</td>` : ''}</tr>`)}
      ${alone ? '' : html`<tr class="sub"><td>${t('copies.subtotal', { name: groupName(g.name) })}</td>${sums(g.total)}</tr>`}`)}</tbody>
    <tfoot><tr><td>${t('copies.kind.total')}</td>${sums(found.total)}</tr></tfoot></table>`;
}

// « Prix par page : N&B 0,004 € · Couleur 0,04 €. »; '' without a price
export function priceList(prices, low) {
  const list = COLOURS.filter((k) => prices[k] !== null && (k !== 'low' || low)).map((k) => `${t(`copies.short.${k}`)} ${euros(prices[k], 3)}`);
  return list.length ? t('copies.price_list', { list: list.join(' · ') }) : '';
}

function paper(found, shown, { from, to, only, printer, prices }) {
  const one = printer === null ? null : found.rows[0];
  const about = one ? [one.name, one.site && `${t('equipment.printer.entity')} ${one.site}`, one.location && `${t('equipment.printer.place')} ${one.location}`]
    : [only === null ? t('copies.all_sites') : groupName(only), t('copies.printers', { count: found.rows.length })];
  return html`<div class="copies"><div class="head"><div><h1>${t('copies.title')}</h1><p>${[t('copies.period', { from: dayText(from), to: dayText(to) }), ...about].filter(Boolean).join(' · ')}</p></div>
    <div class="right"><p>${t('copies.printed_at', { date: dateTime(Date.now() / 1000) })}</p><p>${t('copies.by_librepulse')}</p></div></div>
    ${table(found, shown)}<p class="note">${priceList(prices, shown.low)} ${t('copies.legend')}</p>
    <div class="sign"><div>${t('copies.signature')}</div><div>${t('copies.charged')}</div></div></div>`;
}

export const shownIn = (found, prices) => ({ low: found.total.pages.low !== null, priced: hasPrices(prices) });

// « releve-copies_printer-1_2026-12-01_2026-12-31 »
export function fileName(found, { from, to, printer }) {
  const name = printer === null || !found.rows.length ? '' : plain(found.rows[0].name).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return [t('copies.file'), name, from, to].filter(Boolean).join('_');
}

export const printCopies = (found, state) => printReport(paper(found, shownIn(found, state.prices), state), fileName(found, state));

// Its counters over a period (month, last_month, year), with the prices of the report. Returns what went wrong, in words.
export async function printCounters(m, period) {
  try {
    const [doc, equipment, endpoints, switches] = await Promise.all([loadOptional('page_counters'), loadEquipment(), loadOptional('endpoints'), loadOptional('switches')]);
    const today = dayOf(doc ? new Date(doc.generated_at * 1000) : new Date());
    const [from, to] = periods(today)[period];
    const state = { from, to, by: 'site', only: null, printer: m.device_id, prices: copyPrices() };
    const found = report(doc ? printersOf(doc, equipment, endpoints, switches) : [], { ...state, today });
    if (!found.rows.length) return t('copies.none_here');
    printCopies(found, state);
    return '';
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    return error.message;
  }
}

// The button of the page of a printer, with the period chosen beside it.
export function bindCounterPrint(main, m) {
  const button = main.querySelector('[data-print-counters]');
  if (!button) return;
  button.addEventListener('click', async () => {
    const said = main.querySelector('[data-print-said]');
    button.disabled = true;
    said.textContent = '';
    said.textContent = await printCounters(m, main.querySelector('[data-print-period]').value);
    button.disabled = false;
  });
}
