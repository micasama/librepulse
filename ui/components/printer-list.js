// printer-list.js - the printers, one low box each (row-list.js): brand, name, network, place and what is wrong, then what is left
// of each toner, the waste box, the paper and the wear parts. Filters: off the network, low toner, parts to replace...
// micasama - GPL-3.0-or-later

import { html } from '../core/html.js';
import { t } from '../core/i18n.js';
import { number } from '../core/format.js';
import { brandPlate } from '../core/brands.js';
import { tileIcon } from '../core/icons.js';
import { machineModel, machineName, reasonText } from '../core/equipment.js';
import { locationOf } from '../core/inventory.js';
import { LEVELS, partLevel, partName, partState, partsOf, printerLevel, worst } from '../core/parts.js';
import { LAN, bar, bars, cell, filled, firstOf, line, percent, silent, toned, zone } from './row-list.js';

const FIRST = ['offline', 'worn_part', 'toner', 'waste_toner', 'paper'];   // the reason written in the box
const INKS = { black: '#64748b', cyan: '#06b6d4', magenta: '#db2777', yellow: '#eab308', '': '#94a3b8' };

const has = (m, code) => m.reasons.some((r) => r.code === code);
const offline = (m) => has(m, 'offline');
const partsAre = (level) => (m) => partsOf(m).some((p) => p.kind !== 'waste' && partLevel(p) === level);

// those at fault and those off the network have their tiles above the list
export const printerFilters = {
  all: () => true,
  toner: (m) => has(m, 'toner'),
  replace: (m) => partsAre('critical')(m) || has(m, 'worn_part'),
  soon: partsAre('warning'),
  check: partsAre('info'),
  paper: (m) => has(m, 'paper'),
};

// ---- what is left

const toner = (c) => cell(filled('drop', c.percent, INKS[c.colour] || INKS['']), percent(c.percent), c.level === 'warning' ? (c.percent === 0 ? 'critical' : 'warning') : '', `${c.name} : ${percent(c.percent)}`);
const waste = (c, m) => {
  // « there is room », without a figure: LibreNMS writes 50 %, which means nothing
  const part = partsOf(m).find((p) => p.kind === 'waste' && p.name === c.name);
  if (part && part.percent === null && part.state === 'ok') return cell(filled('bin', 0, '#94a3b8'), 'OK', '', `${c.name} : ${partState(part)}`);
  const full = c.room_percent === null ? null : 100 - c.room_percent;
  return cell(filled('bin', full, c.level === 'warning' ? '#f59e0b' : '#94a3b8'), percent(c.room_percent), c.level === 'warning' ? 'warning' : '', c.room_percent === null ? c.name : `${c.name} : ${t('equipment.printer.room', { value: c.room_percent })}`);
};
const paper = (c) => cell(filled('tray', c.percent, '#60a5fa'), c.percent === 0 ? t('equipment.list.no_paper') : percent(c.percent), c.level === 'warning' ? 'warning' : '', `${c.name} : ${percent(c.percent)}`);

function wear(m) {
  const list = partsOf(m).filter((p) => p.kind !== 'waste');
  if (!list.length) return '';
  const level = LEVELS[worst(list)];
  const title = list.map((p) => `${partName(p)} : ${partState(p)}`).join('\n');
  const left = (p) => bar(partName(p), p.left_percent, partLevel(p), p.message || `${partName(p)} : ${partState(p)}`, partState(p));
  return html`<span class="pl-gear">${toned('gear', t(`equipment.list.wear.${level}`), level, title)}</span>${bars(list.map(left))}`;
}

// ---- one printer

function problem(m, level) {
  const list = [...m.reasons].sort((a, b) => (FIRST.indexOf(a.code) + 1 || 9) - (FIRST.indexOf(b.code) + 1 || 9));
  if (offline(m) && m.members[0].down_since) return firstOf([silent(m.members[0].down_since), ...list.slice(1)]);
  if (list.length) return firstOf(list.map(reasonText));
  const soon = partsOf(m).find((p) => partLevel(p) === 'warning');
  if (soon) return `${partName(soon)} : ${partState(soon)}`;
  return t(level === 'muted' ? 'equipment.list.ping' : 'equipment.list.fine');
}

// What it has printed since it is in service, and this month.
function counted(m) {
  const { pages } = m;
  if (!pages || pages.total === null) return '';
  const kinds = ['mono', 'low', 'colour'].filter((k) => pages[k] !== null).map((k) => `${t(`copies.kind.${k}`)} : ${number(pages[k])}`);
  const month = pages.month && pages.month.total !== null ? t('equipment.list.month', { n: number(pages.month.total) }) : '';
  return html`<span class="pl-count" title="${[t('copies.counter'), ...kinds, month].filter(Boolean).join('\n')}"><b>${number(pages.total)}</b><small>${t('equipment.list.pages', { count: pages.total })}</small>${month ? html`<em>${month}</em>` : ''}</span>`;
}

export function printerRow(m, siteOf) {
  const level = printerLevel(m);
  const of = (kind) => m.consumables.filter((c) => c.kind === kind);
  return {
    list: 'printer', level, answers: m.reachable, name: machineName(m), say: problem(m, level),
    plate: brandPlate(m.brand, html`<span class="brand-plate words">${tileIcon('printer', 22)}</span>`),
    place: [m.model || machineModel(m), m.members[0].address, siteOf(m), locationOf(m)].filter(Boolean).join(' · '),
    zones: html`${zone(of('toner').map(toner), 'inks')}${zone(of('waste').map((c) => waste(c, m)))}${zone(of('paper').map(paper), 'trays')}${zone(counted(m), 'counts')}${zone(wear(m), 'wears')}`,
  };
}

export const printerLegend = () => html`<span>${filled('drop', 60, INKS.cyan)}${t('equipment.list.key.toner')}</span><span>${filled('bin', 40, '#94a3b8')}${t('equipment.list.key.waste')}</span><span>${filled('tray', 60, '#60a5fa')}${t('equipment.list.key.paper')}</span><span>${line('gear')}${t('equipment.list.key.parts')}</span><span>${LAN(false)}${t('equipment.list.key.network')}</span>`;
