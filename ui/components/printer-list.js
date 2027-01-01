// printer-list.js - the printers, one low box each (row-list.js): brand, name, network, place and what is wrong, then what is left
// of each toner, the waste box, the paper and the wear parts. Filters: off the network, low toner, parts to replace...
// micasama - GPL-3.0-or-later

import { html } from '../core/html.js';
import { t } from '../core/i18n.js';
import { brandPlate } from '../core/brands.js';
import { tileIcon } from '../core/icons.js';
import { machineLink, machineModel, machineName, reasonText } from '../core/equipment.js';
import { locationOf } from '../core/inventory.js';
import { LEVELS, partLevel, partName, partState, partsOf, worst } from '../core/parts.js';
import { LAN, bar, bars, cell, filled, firstOf, line, mountRows, percent, silent, toned, zone } from './row-list.js';

const FIRST = ['offline', 'worn_part', 'toner', 'waste_toner', 'paper'];   // the reason written in the box
const INKS = { black: '#64748b', cyan: '#06b6d4', magenta: '#db2777', yellow: '#eab308', '': '#94a3b8' };

const has = (m, code) => m.reasons.some((r) => r.code === code);
const offline = (m) => has(m, 'offline');
const emptyToner = (m) => has(m, 'toner') && m.consumables.some((c) => c.kind === 'toner' && c.level === 'warning' && c.percent === 0);
const partsAre = (level) => (m) => partsOf(m).some((p) => p.kind !== 'waste' && partLevel(p) === level);

// critical: somebody has to go there; warning: something to plan for; muted: followed by ping only, no level
function levelOf(m) {
  if (offline(m) || has(m, 'worn_part') || emptyToner(m)) return 'critical';
  if (m.reasons.length || partsAre('warning')(m)) return 'warning';
  return m.detailed ? 'ok' : 'muted';
}
const FILTERS = {
  all: () => true,
  act: (m) => ['critical', 'warning'].includes(levelOf(m)),
  offline,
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

function row(m, siteOf) {
  const level = levelOf(m);
  const of = (kind) => m.consumables.filter((c) => c.kind === kind);
  return {
    level, answers: m.reachable, name: machineName(m), say: problem(m, level),
    plate: brandPlate(m.brand, html`<span class="brand-plate words">${tileIcon('printer', 22)}</span>`),
    place: [m.model || machineModel(m), m.members[0].address, siteOf(m), locationOf(m)].filter(Boolean).join(' · '),
    zones: html`${zone(of('toner').map(toner), 'inks')}${zone(of('waste').map((c) => waste(c, m)))}${zone(of('paper').map(paper), 'trays')}${zone(wear(m), 'wears')}`,
  };
}

const legend = () => html`<span>${filled('drop', 60, INKS.cyan)}${t('equipment.list.key.toner')}</span><span>${filled('bin', 40, '#94a3b8')}${t('equipment.list.key.waste')}</span><span>${filled('tray', 60, '#60a5fa')}${t('equipment.list.key.paper')}</span><span>${line('gear')}${t('equipment.list.key.parts')}</span><span>${LAN(false)}${t('equipment.list.key.network')}</span>`;

// body: (machine) => what an unfolded box shows; onOpen: (element, machine) once it is drawn
export function mountPrinters(root, printers, { siteOf, body, onOpen }) {
  mountRows(root, printers, { list: 'printer', row: (m) => row(m, siteOf), filters: FILTERS, label: (key) => t(`equipment.list.filter.${key}`), sheet: machineLink, body, onOpen, legend: legend() });
}
