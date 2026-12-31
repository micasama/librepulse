// printer-list.js - the printers, one low box each: brand, name, network, place and what is wrong, then what is left of each toner,
// the waste box, the paper and the wear parts, as small coloured pictures. Those to look at come first. A click unfolds the box
// where it is, like the entities of the home page. Filters above: off the network, low toner, parts to replace...
// micasama - GPL-3.0-or-later

import { html, render } from '../core/html.js';
import { t } from '../core/i18n.js';
import { compare, duration, number } from '../core/format.js';
import { brandPlate } from '../core/brands.js';
import { tileIcon } from '../core/icons.js';
import { machineLink, machineModel, machineName, reasonText } from '../core/equipment.js';
import { locationOf } from '../core/inventory.js';
import { LEVELS, partLevel, partName, partState, partsOf, worst } from '../core/parts.js';
import { applyWidths, empty } from './ui.js';

const RANK = ['critical', 'warning', 'ok', 'muted'];
const FIRST = ['offline', 'worn_part', 'toner', 'waste_toner', 'paper'];   // the reason written in the box
const MAX_PARTS = 6;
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

// ---- the small pictures: each is filled up to what is left

// outline, top and bottom of what can be filled
const SHAPES = {
  drop: ['M12 2.5C12 2.5 5.5 10 5.5 15a6.5 6.5 0 0 0 13 0C18.5 10 12 2.5 12 2.5z', 2.5, 21.5],
  bin: ['M5 7h14l-1.4 14H6.4zM4 3.5h16V7H4z', 3.5, 21],
  tray: ['M3 6h18v13H3z', 6, 19],
};
let drawn = 0;
function filled(shape, percent, colour) {
  drawn += 1;
  const id = `pl-${drawn}`;
  const [outline, top, bottom] = SHAPES[shape];
  const height = ((bottom - top) * (percent || 0)) / 100;
  return html`<svg viewBox="0 0 24 24" aria-hidden="true"><clipPath id="${id}"><path d="${outline}"/></clipPath><path d="${outline}" fill="currentColor" opacity=".13"/>
    <rect x="0" y="${bottom - height}" width="24" height="${height}" fill="${colour}" clip-path="url(#${id})"/><path d="${outline}" fill="none" stroke="${colour}" stroke-width="1.5"/></svg>`;
}
const GEAR = html`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="6.3"/><circle cx="12" cy="12" r="2.6"/><path d="M12 2.8v2.6M12 18.6v2.6M2.8 12h2.6M18.6 12h2.6M5.5 5.5l1.8 1.8M16.7 16.7l1.8 1.8M5.5 18.5l1.8-1.8M16.7 7.3l1.8-1.8"/></svg>`;
const LAN = (off) => html`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 3h6v5H9zM3 16h6v5H3zM15 16h6v5h-6zM12 8v4M6 16v-4h12v4"/>${off ? html`<path d="M3 3l18 18"/>` : ''}</svg>`;

const percent = (v) => (v === null ? '?' : `${number(v)} %`);
const cell = (picture, text, level, title) => html`<span class="pl-ic${level ? ` is-${level}` : ''}" title="${title}">${picture}<b>${text}</b></span>`;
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
  const bar = (p) => html`<span class="pl-part is-${partLevel(p)}" title="${p.message || `${partName(p)} : ${partState(p)}`}"><em>${partName(p)}</em>${p.left_percent === null ? html`<b class="wide">${partState(p)}</b>` : html`<i><u data-w="${Math.max(p.left_percent, 3)}"></u></i><b>${percent(p.left_percent)}</b>`}</span>`;
  const more = list.length - MAX_PARTS;
  return html`<span class="pl-gear">${cell(GEAR, t(`equipment.list.wear.${level}`), level, title)}</span><span class="pl-parts">${list.slice(0, more > 0 ? MAX_PARTS - 1 : MAX_PARTS).map(bar)}${more > 0 ? html`<span class="pl-part more">${t('equipment.list.more', { count: more + 1 })}</span>` : ''}</span>`;
}

// ---- one printer

function problem(m, level) {
  const list = [...m.reasons].sort((a, b) => (FIRST.indexOf(a.code) + 1 || 9) - (FIRST.indexOf(b.code) + 1 || 9));
  if (list.length) {
    const down = offline(m) && m.members[0].down_since;
    const text = down ? t('equipment.list.silent', { duration: duration(Date.now() / 1000 - down) }) : reasonText(list[0]);
    return `${text}${list.length > 1 ? ` · ${t('equipment.list.others', { count: list.length - 1 })}` : ''}`;
  }
  const soon = partsOf(m).find((p) => partLevel(p) === 'warning');
  if (soon) return `${partName(soon)} : ${partState(soon)}`;
  return t(level === 'muted' ? 'equipment.list.ping' : 'equipment.list.fine');
}

function box(m, siteOf, open, body) {
  const level = levelOf(m);
  const of = (kind) => m.consumables.filter((c) => c.kind === kind);
  const place = [m.model || machineModel(m), m.members[0].address, siteOf(m), locationOf(m)].filter(Boolean).join(' · ');
  const text = problem(m, level);
  return html`<section class="pl level-${level}${open ? ' open' : ''}" data-machine="${m.device_id}">
    <div class="pl-head" role="button" tabindex="0" aria-expanded="${String(open)}" title="${t('equipment.list.toggle')}">
      ${brandPlate(m.brand, html`<span class="brand-plate words">${tileIcon('printer', 22)}</span>`)}
      <span class="pl-who"><span class="pl-name"><i class="pl-net${m.reachable ? '' : ' off'}" title="${t(m.reachable ? 'equipment.list.net_on' : 'equipment.list.net_off')}">${LAN(!m.reachable)}</i><b title="${machineName(m)}">${machineName(m)}</b></span>
        <span class="pl-place" title="${place}">${place}</span><span class="pl-say" title="${text}">${text}</span></span>
      <span class="pl-zone inks">${of('toner').map(toner)}</span><span class="pl-zone">${of('waste').map((c) => waste(c, m))}</span><span class="pl-zone trays">${of('paper').map(paper)}</span><span class="pl-zone wears">${wear(m)}</span>
      <span class="pl-chevron" aria-hidden="true">▾</span></div>
    <div class="pl-body">${open ? body(m) : ''}</div></section>`;
}

const opened = new Set();   // kept while the page is drawn again: an ignored alert, a new reading
let filter = 'all';

// body: (machine) => what an unfolded box shows; onOpen: (element, machine) once it is drawn
export function mountPrinters(root, printers, { siteOf, body, onOpen }) {
  const order = printers.map((m) => ({ m, level: levelOf(m) })).sort((a, b) => RANK.indexOf(a.level) - RANK.indexOf(b.level) || compare(machineName(a.m), machineName(b.m))).map((x) => x.m);
  const find = (section) => order.find((m) => String(m.device_id) === section.dataset.machine);
  const inside = (m) => html`${body(m)}<p class="pl-foot"><a class="button ghost small" href="${machineLink(m)}">${t('equipment.list.sheet')} →</a></p>`;
  if (!order.some(FILTERS[filter])) filter = 'all';

  const ready = (section) => {
    applyWidths(section);
    if (section.classList.contains('open')) onOpen(section.querySelector('.pl-body'), find(section));
  };
  const draw = () => {
    const chips = Object.entries(FILTERS).map(([key, test]) => [key, order.filter(test).length]).filter(([key, n]) => n || key === 'all');
    const list = order.filter(FILTERS[filter]);
    render(root, html`<div class="pl-filters" role="group" aria-label="${t('equipment.list.filters')}">${chips.map(([key, n]) => html`<button type="button" class="filter${key === filter ? ' on' : ''}" data-printers="${key}" aria-pressed="${String(key === filter)}">${t(`equipment.list.filter.${key}`)} <b>${number(n)}</b></button>`)}</div>
      ${list.length ? html`<div class="pl-list">${list.map((m) => box(m, siteOf, opened.has(m.device_id), inside))}</div>` : empty(t('equipment.nothing'))}
      <p class="note pl-key"><span>${filled('drop', 60, INKS.cyan)}${t('equipment.list.key.toner')}</span><span>${filled('bin', 40, '#94a3b8')}${t('equipment.list.key.waste')}</span><span>${filled('tray', 60, '#60a5fa')}${t('equipment.list.key.paper')}</span><span>${GEAR}${t('equipment.list.key.parts')}</span><span>${LAN(false)}${t('equipment.list.key.network')}</span></p>`);
    root.querySelectorAll('.pl').forEach(ready);
  };
  const toggle = (section) => {
    const m = find(section);
    const now = !section.classList.contains('open');
    section.classList.toggle('open', now);
    section.querySelector('.pl-head').setAttribute('aria-expanded', String(now));
    if (now) opened.add(m.device_id);
    else opened.delete(m.device_id);
    render(section.querySelector('.pl-body'), now ? inside(m) : html``);
    ready(section);
  };
  root.addEventListener('click', (event) => {
    const chosen = event.target.closest('[data-printers]');
    const head = event.target.closest('.pl-head');
    if (chosen) {
      filter = chosen.dataset.printers;
      draw();
      root.querySelector(`[data-printers="${filter}"]`).focus();
    } else if (head) toggle(head.parentNode);
  });
  root.addEventListener('keydown', (event) => {
    if (!['Enter', ' '].includes(event.key) || !event.target.classList.contains('pl-head')) return;
    event.preventDefault();
    toggle(event.target.parentNode);
  });
  draw();
}
