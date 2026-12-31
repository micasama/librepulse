// copies.js - report of the copies (#/copies): pages made by each printer between two days, by site, with their price; printed,
// or exported to Excel and CSV, to charge them to those who made them. Dates, site and grouping are in the address.
// micasama - GPL-3.0-or-later

import { html, render } from '../core/html.js';
import { t, language } from '../core/i18n.js';
import { loadOptional } from '../core/data.js';
import { link, replaceQuery } from '../core/router.js';
import { dateTime, number } from '../core/format.js';
import { loadEquipment } from '../core/equipment.js';
import { setCopyPrices } from '../core/choices.js';
import { downloadCsv } from '../core/csv.js';
import { download } from '../core/download.js';
import { workbook } from '../core/xlsx.js';
import { COLOURS, copyPrices, dayOf, dayText, groupNames, hasPrices, isDay, periods, printersOf, readPrice, report, uncounted } from '../core/copies.js';
import { empty } from '../components/ui.js';
import { printReport } from '../components/export.js';
import { setHeader } from '../components/header.js';

const NONE = '-';   // group without a name, in the address
const euros = (v, digits = 2) => (v === null ? '–' : new Intl.NumberFormat(language(), { style: 'currency', currency: 'EUR', minimumFractionDigits: digits, maximumFractionDigits: Math.max(digits, 6) }).format(v));
const count = (v) => (v === null ? '–' : number(v));
const groupName = (name) => name || t('copies.no_site');
const priceText = (v) => (v === null ? '' : new Intl.NumberFormat(language(), { maximumFractionDigits: 6 }).format(v));

// What the reader must know of a line before charging it.
const remarks = (r) => [
  r.since ? t('copies.since', { day: dayText(r.since) }) : '',
  r.stale ? t('copies.stale', { day: dayText(r.stale) }) : '',
  r.restarted ? t('copies.restarted') : '',
  r.pages.mono === null ? t('copies.total_only') : '',
  r.gone ? t('copies.gone') : '',
].filter(Boolean);

function table(found, shown) {
  const { low, priced } = shown;
  const kinds = COLOURS.filter((k) => k !== 'low' || low);
  const cell = (r, k) => html`<td class="num"><b>${count(r.pages[k])}</b>${r.pages[k] === null || r.restarted ? '' : html`<small>${number(r.start[k])} → ${number(r.end[k])}</small>`}</td>`;
  const sums = (x) => html`${kinds.map((k) => html`<td class="num">${count(x.pages[k])}</td>`)}<td class="num">${number(x.pages.total)}</td>${priced ? html`<td class="num">${euros(x.amount)}</td>` : ''}`;
  const width = kinds.length + (priced ? 2 : 1);
  return html`<table class="ct"><thead><tr><th>${t('copies.printer')}</th>${kinds.map((k) => html`<th class="num">${t(`copies.short.${k}`)}</th>`)}<th class="num">${t('copies.kind.total')}</th>${priced ? html`<th class="num">${t('copies.amount')}</th>` : ''}</tr></thead>
    <tbody>${found.groups.map((g) => html`<tr class="site"><td>${groupName(g.name)}</td><td colspan="${width}"></td></tr>${g.rows.map((r) => html`<tr class="machine"><td>${r.name}<small>${[r.model, r.serial].filter(Boolean).join(' · ')}</small>${remarks(r).map((x) => html`<small class="remark">${x}</small>`)}</td>
      ${kinds.map((k) => cell(r, k))}${r.pages.mono === null ? cell(r, 'total') : html`<td class="num"><b>${number(r.pages.total)}</b></td>`}${priced ? html`<td class="num">${euros(r.amount)}</td>` : ''}</tr>`)}
      <tr class="sub"><td>${t('copies.subtotal', { name: groupName(g.name) })}</td>${sums(g.total)}</tr>`)}</tbody>
    <tfoot><tr><td>${t('copies.kind.total')}</td>${sums(found.total)}</tr></tfoot></table>`;
}

function paper(found, shown, { from, to, only, prices, now }) {
  const priceList = COLOURS.filter((k) => prices[k] !== null && (k !== 'low' || shown.low)).map((k) => `${t(`copies.short.${k}`)} ${euros(prices[k], 3)}`).join(' · ');
  return html`<div class="copies"><div class="head"><div><h1>${t('copies.title')}</h1><p>${[t('copies.period', { from: dayText(from), to: dayText(to) }), only === null ? t('copies.all_sites') : groupName(only), t('copies.printers', { count: found.rows.length })].join(' · ')}</p></div>
    <div class="right"><p>${t('copies.printed_at', { date: dateTime(now) })}</p><p>${t('copies.by_librepulse')}</p></div></div>
    ${table(found, shown)}<p class="note">${shown.priced && priceList ? html`${t('copies.price_list', { list: priceList })} ` : ''}${t('copies.legend')}</p>
    <div class="sign"><div>${t('copies.signature')}</div><div>${t('copies.charged')}</div></div></div>`;
}

const FIELDS = ['site', 'printer', 'model', 'serial', ...COLOURS.flatMap((k) => [`${k}_start`, `${k}_end`, k]), 'total_start', 'total_end', 'total', 'copies', 'prints', 'amount', 'remarks'];
const WIDTHS = { site: 24, printer: 26, model: 28, serial: 18, remarks: 50 };

function lines(found, { low, priced }) {
  const fields = FIELDS.filter((f) => (low || !f.startsWith('low')) && (priced || f !== 'amount'));
  const value = (r) => ({
    site: groupName(r.group), printer: r.name, model: r.model, serial: r.serial, ...Object.fromEntries([...COLOURS, 'total'].flatMap((k) => [[`${k}_start`, r.start[k]], [`${k}_end`, r.end[k]]])),
    ...r.pages, amount: r.amount, remarks: remarks(r).join(' ; '),
  });
  const total = { site: t('copies.kind.total'), ...found.total.pages, amount: found.total.amount };
  return { fields, heads: fields.map((f) => t(`copies.col.${f}`)), rows: [...found.rows.map(value), total].map((v) => fields.map((f) => v[f] ?? '')) };
}

export async function show(main, route) {
  const [doc, equipment, endpoints, switches] = await Promise.all([loadOptional('page_counters'), loadEquipment(), loadOptional('endpoints'), loadOptional('switches')]);
  const back = { href: link(['equipment'], { kind: 'printer' }), text: t('copies.back') };
  const printers = doc && Array.isArray(doc.printers) ? printersOf(doc, equipment, endpoints, switches) : [];
  setHeader({ title: t('copies.title'), subtitle: printers.length ? t('copies.subtitle', { count: printers.length }) : '', back });
  if (!printers.length) {
    render(main, html`<section class="card">${empty(t('copies.nothing'))}<p class="note">${t('copies.nothing_help')}</p></section>`);
    return undefined;
  }
  const today = dayOf(new Date(doc.generated_at * 1000));
  const usual = periods(today);
  const { query } = route;
  const state = {
    from: isDay(query.get('from')) ? query.get('from') : usual.month[0], to: isDay(query.get('to')) ? query.get('to') : today,
    by: query.get('by') === 'location' ? 'location' : 'site', only: query.get('site'), prices: copyPrices(),
  };
  if (state.only === NONE) state.only = '';
  const [sites, places] = [new Set(printers.map((p) => p.site)), new Set(printers.map((p) => p.location))].map((s) => { s.delete(''); return s.size; });
  const missing = doc.printers && equipment ? uncounted(doc, equipment) : [];
  const names = () => groupNames(printers, state.by);

  const compute = () => {
    if (state.only !== null && !names().includes(state.only)) state.only = null;
    const found = report(printers, { ...state, today });
    return { found, shown: { low: found.total.pages.low !== null, priced: hasPrices(state.prices) } };
  };
  const field = (id, name, body) => html`<label for="${id}"><span>${name}</span>${body}</label>`;
  const price = (k) => field(`copies-price-${k}`, t(`copies.price.${k}`), html`<input id="copies-price-${k}" class="cp-price" data-price="${k}" inputmode="decimal" autocomplete="off" maxlength="12" value="${priceText(state.prices[k])}" placeholder="${k === 'low' ? t('copies.as_colour') : '0,000'}">`);
  const choices = () => html`<option value="">${t('copies.all_sites')}</option>${names().map((n) => html`<option value="${n || NONE}"${n === state.only ? html` selected` : ''}>${groupName(n)}</option>`)}`;
  const lowCounted = printers.some((p) => p.readings.low.some((n) => n !== null));

  render(main, html`<section class="card copies-card"><h2>${t('copies.title')}</h2><p class="note">${t('copies.intro')}</p>
    <div class="cp-usual" role="group" aria-label="${t('copies.usual')}">${Object.keys(usual).map((k) => html`<button type="button" class="button ghost small" data-period="${k}">${t(`copies.usual_${k}`)}</button>`)}</div>
    <div class="cp-bar">${field('copies-from', t('copies.from'), html`<input id="copies-from" type="date" max="${today}">`)}${field('copies-to', t('copies.to'), html`<input id="copies-to" type="date" max="${today}">`)}
      ${sites && places ? field('copies-by', t('copies.by'), html`<select id="copies-by"><option value="site">${t('copies.by_site')}</option><option value="location"${state.by === 'location' ? html` selected` : ''}>${t('copies.by_location')}</option></select>`) : ''}
      ${field('copies-site', t('copies.site'), html`<select id="copies-site"></select>`)}${price('mono')}${lowCounted ? price('low') : ''}${price('colour')}
      <div class="end"><button type="button" class="button ghost" data-export="excel">Excel</button><button type="button" class="button ghost" data-export="csv">CSV</button><button type="button" class="button" data-export="print">${t('copies.print')}</button></div></div>
    <p class="cp-error" id="copies-error" role="alert" hidden></p><div id="copies-table" class="cp-table"></div>
    <p class="note">${t('copies.legend')}${lowCounted ? html` ${t('copies.low_help')}` : ''}</p>
    ${missing.length ? html`<details class="note"><summary>${t('copies.missing', { count: missing.length })}</summary><p>${t('copies.missing_help')}</p><p>${missing.join(', ')}</p></details>` : ''}</section>`);

  const get = (id) => main.querySelector(`#${id}`);
  const draw = () => {
    const { found, shown } = compute();
    get('copies-from').value = state.from;
    get('copies-to').value = state.to;
    render(get('copies-site'), choices());
    render(get('copies-table'), found.rows.length ? table(found, shown) : html`${empty(t('copies.none_here'))}`);
    main.querySelectorAll('[data-export]').forEach((b) => { b.disabled = !found.rows.length; });
    main.querySelectorAll('[data-period]').forEach((b) => b.setAttribute('aria-pressed', String(usual[b.dataset.period].join() === [state.from, state.to].join())));
  };
  const changed = () => {
    if (state.from > state.to) [state.from, state.to] = [state.to, state.from];
    draw();
    replaceQuery({ from: state.from, to: state.to, by: state.by === 'site' ? '' : state.by, site: state.only === '' ? NONE : state.only });
  };
  const exported = {
    print: (found, shown) => printReport(paper(found, shown, { ...state, now: Date.now() / 1000 }), fileName()),
    csv: (found, shown) => {
      const { heads, rows } = lines(found, shown);
      const decimal = new Intl.NumberFormat(language(), { useGrouping: false, maximumFractionDigits: 2 });   // Excel in French reads « 0,5 »
      downloadCsv(`${fileName()}.csv`, heads, rows.map((r) => r.map((v) => (typeof v === 'number' ? decimal.format(v) : v))));
    },
    excel: (found, shown) => {
      const { fields, heads, rows } = lines(found, shown);
      const title = `${t('copies.title')} · ${t('copies.period', { from: dayText(state.from), to: dayText(state.to) })}`;
      download(workbook([{ name: t('copies.title'), title, columns: heads.map((h, i) => [h, WIDTHS[fields[i]] || 13]), rows, total: (r) => r === rows[rows.length - 1] }]), `${fileName()}.xlsx`);
    },
  };
  const fileName = () => `${t('copies.file')}_${state.from}_${state.to}`;

  main.firstElementChild.addEventListener('change', (event) => {
    const { target } = event;
    if (target.id === 'copies-from' || target.id === 'copies-to') {
      if (isDay(target.value)) state[target.id === 'copies-from' ? 'from' : 'to'] = target.value;
    } else if (target.id === 'copies-site') state.only = target.value === '' ? null : target.value === NONE ? '' : target.value;
    else if (target.id === 'copies-by') [state.by, state.only] = [target.value, null];
    else if (target.dataset.price) {
      const n = readPrice(target.value);
      const wrong = Number.isNaN(n);
      get('copies-error').hidden = !wrong;
      get('copies-error').textContent = wrong ? t('copies.price_wrong') : '';
      target.setAttribute('aria-invalid', String(wrong));
      if (wrong) return;
      state.prices = { ...state.prices, [target.dataset.price]: n };
      setCopyPrices(Object.fromEntries(Object.entries(state.prices).filter(([, v]) => v !== null)));
    }
    changed();
  });
  main.firstElementChild.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.dataset.period) {
      [state.from, state.to] = usual[button.dataset.period];
      changed();
    } else if (button.dataset.export) {
      const { found, shown } = compute();
      exported[button.dataset.export](found, shown);
    }
  });
  draw();
  return undefined;
}
