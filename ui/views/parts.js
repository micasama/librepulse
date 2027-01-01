// parts.js - wear parts of the printers (#/parts): the printers with a part to replace first, what to buy by kind of part; printed,
// or exported to Excel and CSV. Site and choice are in the address.
// micasama - GPL-3.0-or-later

import { html, render } from '../core/html.js';
import { t } from '../core/i18n.js';
import { loadOptional } from '../core/data.js';
import { link, replaceQuery } from '../core/router.js';
import { dateTime, number } from '../core/format.js';
import { known, loadEquipment, machineLink, machineModel, machineName } from '../core/equipment.js';
import { locationOf, siteFinder } from '../core/inventory.js';
import { downloadCsv } from '../core/csv.js';
import { download } from '../core/download.js';
import { workbook } from '../core/xlsx.js';
import { LEVELS, partKind, partLevel, partName, partState, summary } from '../core/parts.js';
import { chip, empty } from '../components/ui.js';
import { printReport } from '../components/export.js';
import { setHeader } from '../components/header.js';

const NONE = '-';   // site without a name, in the address
const siteName = (name) => name || t('copies.no_site');
const COLUMNS = ['critical', 'warning', 'info', 'ok'];
const left = (p) => (p.left_percent !== null ? known(p.left_percent, '%') : p.percent !== null ? t('parts.says', { value: number(p.percent) }) : '–');

const kindTable = (kinds) => html`<table class="ct wear-kinds"><thead><tr><th>${t('parts.part')}</th>${COLUMNS.map((c) => html`<th class="num">${t(`parts.count.${c}`)}</th>`)}</tr></thead>
  <tbody>${kinds.map((k) => html`<tr><td>${partKind(k)}</td>${COLUMNS.map((c) => html`<td class="num${k[c] && c !== 'ok' ? ` is-${c}` : ''}">${k[c] ? number(k[c]) : '–'}</td>`)}</tr>`)}</tbody></table>`;

// Each printer: its line, its parts to look at, then the good ones on one line.
function printerTable(rows, linked) {
  const place = (r) => [r.site, r.location].filter(Boolean).join(' · ');
  return html`<table class="ct wear"><thead><tr><th>${t('parts.part')}</th><th>${t('parts.state_title')}</th><th class="num">${t('parts.left')}</th><th>${t('parts.message')}</th></tr></thead>
    ${rows.map(({ m, parts, state, ...r }) => {
    const good = parts.filter((p) => partLevel(p) === 'ok');
    return html`<tbody class="wear-${LEVELS[state]}"><tr class="machine"><td colspan="4">${linked ? html`<a href="${machineLink(m)}">${machineName(m)}</a>` : html`<b>${machineName(m)}</b>`} <span>${[machineModel(m), m.members[0].address, place(r)].filter(Boolean).join(' · ')}</span>${m.reachable ? '' : html` <span class="remark">${t('parts.offline')}</span>`}</td></tr>
      ${parts.filter((p) => partLevel(p) !== 'ok').map((p) => html`<tr><td>${partName(p)}${p.name ? html`<small>${partKind(p)}</small>` : ''}</td><td>${chip(partLevel(p), partState(p))}</td><td class="num">${left(p)}</td><td>${p.message}</td></tr>`)}
      ${good.length ? html`<tr class="good"><td colspan="4">${t('parts.good', { list: good.map((p) => `${partName(p)}${p.left_percent === null ? '' : ` ${known(p.left_percent, '%')}`}`).join(', ') })}</td></tr>` : ''}</tbody>`;
  })}</table>`;
}

const FIELDS = ['site', 'location', 'printer', 'model', 'serial', 'address', 'kind', 'part', 'state', 'left', 'message'];
const WIDTHS = { site: 24, location: 26, printer: 26, model: 28, serial: 18, address: 16, kind: 24, part: 30, state: 22, message: 50 };

export async function show(main, route) {
  const [equipment, endpoints, switches] = await Promise.all([loadEquipment(), loadOptional('endpoints'), loadOptional('switches')]);
  const printers = (equipment ? equipment.equipment : []).filter((m) => m.kind === 'printer');
  setHeader({ title: t('parts.title'), subtitle: t('parts.subtitle', { count: printers.length }), back: { href: link(['equipment'], { kind: 'printer' }), text: t('copies.back') } });
  const siteOf = siteFinder(endpoints, switches);
  const { query } = route;
  const state = { site: query.get('site') === NONE ? '' : query.get('site'), watch: query.get('show') === 'watch' };
  const compute = () => summary(printers, siteOf, locationOf, machineName, state);
  if (!printers.some((m) => m.wear && m.wear.parts.length)) {
    render(main, html`<section class="card">${empty(t('parts.nothing'))}<p class="note">${t('parts.nothing_help')}</p></section>`);
    return undefined;
  }
  const { sites } = compute();
  if (!sites.includes(state.site)) state.site = null;

  render(main, html`<section class="card copies-card"><h2>${t('parts.title')}</h2><p class="note">${t('parts.intro')}</p><div id="parts-stats"></div>
    <div class="cp-bar"><label for="parts-site"><span>${t('copies.site')}</span><select id="parts-site"><option value="">${t('copies.all_sites')}</option>${sites.map((n) => html`<option value="${n || NONE}"${n === state.site ? html` selected` : ''}>${siteName(n)}</option>`)}</select></label>
      <label for="parts-show"><span>${t('parts.show')}</span><select id="parts-show"><option value="">${t('parts.show_all')}</option><option value="watch"${state.watch ? html` selected` : ''}>${t('parts.show_watch')}</option></select></label>
      <div class="end"><button type="button" class="button ghost" data-export="excel">Excel</button><button type="button" class="button ghost" data-export="csv">CSV</button><button type="button" class="button" data-export="print">${t('copies.print')}</button></div></div>
    <div id="parts-list" class="cp-table"></div><p class="note">${t('parts.legend')}</p><div id="parts-none"></div></section>`);

  const get = (id) => main.querySelector(`#${id}`);
  const draw = () => {
    const found = compute();
    render(get('parts-stats'), html`<div class="fw-stats">${COLUMNS.map((c) => html`<div class="fw-stat ${found.printers[c] && c !== 'ok' ? c : ''}" data-level="${c}"><b>${number(found.printers[c])}</b><span>${t(`parts.printers.${c}`, { count: found.printers[c] })}</span></div>`)}</div>`);
    render(get('parts-list'), found.rows.length ? html`${printerTable(found.rows, true)}<h3 class="eq-title">${t('parts.by_kind')}</h3>${kindTable(found.kinds)}` : empty(t(state.watch ? 'parts.all_good' : 'parts.nothing')));
    render(get('parts-none'), found.none.length ? html`<details class="note"><summary>${t('parts.none', { count: found.none.length })}</summary><p>${t('parts.none_help')}</p><p>${found.none.join(', ')}</p></details>` : html``);
    main.querySelectorAll('[data-export]').forEach((b) => { b.disabled = !found.rows.length; });
  };
  const fileName = () => {
    const now = new Date();
    return `${t('parts.file')}_${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  };
  const lines = (found) => {
    const value = (r, p) => ({
      site: r.site, location: r.location, printer: machineName(r.m), model: machineModel(r.m), serial: r.m.serial || '', address: r.m.members[0].address || '',
      kind: partKind(p), part: p.name, state: partState(p), left: p.left_percent ?? '', message: p.message,
    });
    return { heads: FIELDS.map((f) => t(`parts.col.${f}`)), rows: found.rows.flatMap((r) => r.parts.map((p) => value(r, p))).map((v) => FIELDS.map((f) => v[f])) };
  };
  const exported = {
    print: (found) => printReport(html`<div class="copies"><div class="head"><div><h1>${t('parts.title')}</h1><p>${[state.site === null ? t('copies.all_sites') : siteName(state.site), t('copies.printers', { count: found.rows.length }), ...COLUMNS.slice(0, 2).filter((c) => found.printers[c]).map((c) => `${number(found.printers[c])} ${t(`parts.printers.${c}`, { count: found.printers[c] })}`)].join(' · ')}</p></div>
      <div class="right"><p>${t('copies.printed_at', { date: dateTime(Date.now() / 1000) })}</p><p>${t('copies.by_librepulse')}</p></div></div>
      <h2>${t('parts.by_kind')}</h2>${kindTable(found.kinds)}<h2>${t('parts.by_printer')}</h2>${printerTable(found.rows, false)}<p class="note">${t('parts.legend')}</p></div>`, fileName()),
    csv: (found) => {
      const { heads, rows } = lines(found);
      downloadCsv(`${fileName()}.csv`, heads, rows);
    },
    excel: (found) => {
      const { heads, rows } = lines(found);
      download(workbook([{ name: t('parts.title'), title: t('parts.title'), columns: heads.map((h, i) => [h, WIDTHS[FIELDS[i]] || 12]), rows }]), `${fileName()}.xlsx`);
    },
  };

  main.firstElementChild.addEventListener('change', ({ target }) => {
    if (target.id === 'parts-site') state.site = target.value === '' ? null : target.value === NONE ? '' : target.value;
    else state.watch = target.value === 'watch';
    draw();
    replaceQuery({ site: state.site === '' ? NONE : state.site, show: state.watch ? 'watch' : '' });
  });
  main.firstElementChild.addEventListener('click', (event) => {
    const button = event.target.closest('[data-export]');
    if (button) exported[button.dataset.export](compute());
  });
  draw();
  return undefined;
}
