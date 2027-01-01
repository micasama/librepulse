// row-list.js - equipment in a list, one low box each: brand, name, network, place and what is wrong, then small coloured pictures
// that say how it is. Those to look at come first. A click unfolds the box where it is, like the entities of the home page.
// Filters above. What a kind of equipment shows in its box is in printer-list.js, machine-list.js, ups-rows.js and
// views/access-points.js; here, what they share.
// micasama - GPL-3.0-or-later

import { html, render } from '../core/html.js';
import { t } from '../core/i18n.js';
import { compare, duration, number } from '../core/format.js';
import { applyWidths, empty } from './ui.js';

const RANK = ['critical', 'warning', 'ok', 'muted'];

// ---- the small pictures

// outline, top and bottom of what can be filled
const SHAPES = {
  drop: ['M12 2.5C12 2.5 5.5 10 5.5 15a6.5 6.5 0 0 0 13 0C18.5 10 12 2.5 12 2.5z', 2.5, 21.5],
  bin: ['M5 7h14l-1.4 14H6.4zM4 3.5h16V7H4z', 3.5, 21],
  tray: ['M3 6h18v13H3z', 6, 19],
  battery: ['M9.5 2.5h5V5H18v16.5H6V5h3.5z', 5, 21.5],
  chip: ['M5 5h14v14H5z', 5, 19],
  memory: ['M2.5 6.5h19v11h-19z', 6.5, 17.5],
  disk: ['M4 6c0-2 3.6-3.2 8-3.2S20 4 20 6v12c0 2-3.6 3.2-8 3.2S4 20 4 18z', 2.8, 21.2],
  badge: ['M3 4.5h18v15H3z', 4.5, 19.5],
};
const PINS = { chip: 'M9 2v3M15 2v3M9 19v3M15 19v3M2 9h3M2 15h3M19 9h3M19 15h3', memory: 'M6 17.5v2.5M10 17.5v2.5M14 17.5v2.5M18 17.5v2.5' };
let drawn = 0;
// filled up to a percentage
export function filled(shape, percent, colour) {
  drawn += 1;
  const id = `pl-${drawn}`;
  const [outline, top, bottom] = SHAPES[shape];
  const height = ((bottom - top) * Math.min(percent || 0, 100)) / 100;
  return html`<svg viewBox="0 0 24 24" aria-hidden="true"><clipPath id="${id}"><path d="${outline}"/></clipPath><path d="${outline}" fill="currentColor" opacity=".13"/>
    <rect x="0" y="${bottom - height}" width="24" height="${height}" fill="${colour}" clip-path="url(#${id})"/><path d="${outline}" fill="none" stroke="${colour}" stroke-width="1.5"/>${PINS[shape] ? html`<path d="${PINS[shape]}" stroke="${colour}" stroke-width="1.5"/>` : ''}</svg>`;
}

const LINES = {
  gear: html`<circle cx="12" cy="12" r="6.3"/><circle cx="12" cy="12" r="2.6"/><path d="M12 2.8v2.6M12 18.6v2.6M2.8 12h2.6M18.6 12h2.6M5.5 5.5l1.8 1.8M16.7 16.7l1.8 1.8M5.5 18.5l1.8-1.8M16.7 7.3l1.8-1.8"/>`,
  network: html`<path d="M9 3h6v5H9zM3 16h6v5H3zM15 16h6v5h-6zM12 8v4M6 16v-4h12v4"/>`,
  drive: html`<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 14h18M7 16.6h4M17 16.6h.01"/>`,
  plug: html`<path d="M9 2.5V8M15 2.5V8M6 8h12v3.5a6 6 0 0 1-12 0zM12 17.5v4"/>`,
  fan: html`<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="1.8"/><path d="M12 10.2c-2-2.2-1.4-4.6.6-5M13.6 12.9c2.9-.6 4.7 1.1 4 3M10.4 12.9c-.9 2.8-3.3 3.5-4.6 1.9"/>`,
  memory: html`<path d="M2.5 7h19v10h-19zM6 17v3M10 17v3M14 17v3M18 17v3M7 10.5v3M12 10.5v3M17 10.5v3"/>`,
  heat: html`<path d="M14 13.6V5a2 2 0 0 0-4 0v8.6a4.5 4.5 0 1 0 4 0zM12 9v8"/>`,
  power: html`<path d="M13 2.5 5 13.5h6l-1 8 8-11h-6z"/>`,
  port: html`<path d="M3.5 4.5h17v15h-17zM8 19.5V15h8v4.5M8.5 8v2.5M12 8v2.5M15.5 8v2.5"/>`,
  guests: html`<rect x="3" y="3" width="12" height="12" rx="2"/><path d="M19 8.5h.5A1.5 1.5 0 0 1 21 10v9.5a1.5 1.5 0 0 1-1.5 1.5H10a1.5 1.5 0 0 1-1.5-1.5V19"/>`,
  programs: html`<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M7 14l2.5 2L7 18M12 18h4"/>`,
  traffic: html`<path d="M8 4v15M4 15l4 4 4-4M16 20V5M12 9l4-4 4 4"/>`,
  clock: html`<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>`,
  bell: html`<path d="M6 17V11a6 6 0 0 1 12 0v6l1.5 2h-15zM10 21.5h4"/>`,
  wifi: html`<path d="M3 9.5a13 13 0 0 1 18 0M6.2 13a8.5 8.5 0 0 1 11.6 0M9.3 16.4a4 4 0 0 1 5.4 0M12 19.8h.01"/>`,
  outage: html`<path d="M2.5 12H8l2-5 3 10 2-5h1.5M19 9.5l3 5M22 9.5l-3 5"/>`,
};
export const line = (name) => html`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${LINES[name]}</svg>`;
export const LAN = (off) => html`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${LINES.network}${off ? html`<path d="M3 3l18 18"/>` : ''}</svg>`;

export const percent = (v) => (v === null ? '?' : `${number(v)} %`);
// A picture over its figure; level: '' (nothing to say), ok, info, warning, critical or muted.
export const cell = (picture, text, level, title) => html`<span class="pl-ic${level ? ` is-${level}` : ''}" title="${title}">${picture}<b>${text}</b></span>`;
// The same, its picture in the colour of the level.
export const toned = (name, text, level, title) => html`<span class="pl-tone">${cell(line(name), text, level, title)}</span>`;
// A name, a bar and a percentage; word: instead of the bar, when there is no figure.
export const bar = (name, value, level, title, word = '') => html`<span class="pl-part is-${level}" title="${title}"><em>${name}</em>${value === null ? html`<b class="wide">${word}</b>` : html`<i><u data-w="${Math.min(Math.max(value, 3), 100)}"></u></i><b>${percent(value)}</b>`}</span>`;
const MAX_BARS = 6;
export function bars(list) {
  const more = list.length - MAX_BARS;
  return html`<span class="pl-parts">${list.slice(0, more > 0 ? MAX_BARS - 1 : MAX_BARS)}${more > 0 ? html`<span class="pl-part more">${t('equipment.list.more', { count: more + 1 })}</span>` : ''}</span>`;
}
export const zone = (content, name = '') => html`<span class="pl-zone${name ? ` ${name}` : ''}">${content}</span>`;

export const silent = (since) => (since ? t('equipment.list.silent', { duration: duration(Date.now() / 1000 - since) }) : t('equipment.health.offline'));
// « 1 disque en défaut · et 2 autres alertes »
export const firstOf = (texts) => `${texts[0]}${texts.length > 1 ? ` · ${t('equipment.list.others', { count: texts.length - 1 })}` : ''}`;

// ---- the list

const opened = new Set();   // kept while the page is drawn again: an ignored alert, a new reading
const chosen = new Map();   // filter of each list, kept the same way

/* items: devices of LibreNMS (device_id). spec:
   list      name of the list: its columns in equipment-home.css
   row       (item) => { level, plate, answers, name, place, say, zones, slim, away }; slim: nothing measured, on one line
   filters   { key: (item, level) => shown }, the first one shows everything; label(key): its text
   sheet     (item) => address of its page, or ''
   body      (item) => what an unfolded box shows; onOpen(element, item) once it is drawn
   legend    what the pictures mean; note: at the end of the line of the filters
   filter    the filter asked by the address of the page, onFilter(key) when another is chosen
   page      number of boxes shown at first */
export function mountRows(root, items, { list, row, filters, label, sheet, body, onOpen = () => {}, legend = '', note = '', filter: asked, onFilter = () => {}, page = Infinity }) {
  const order = items.map((item) => ({ item, ...row(item) })).sort((a, b) => RANK.indexOf(a.level) - RANK.indexOf(b.level) || compare(a.name, b.name));
  const find = (section) => order.find((x) => String(x.item.device_id) === section.dataset.machine);
  const [all] = Object.keys(filters);
  const test = (key) => (x) => filters[key](x.item, x.level);
  let filter = asked || chosen.get(list);
  if (!filters[filter] || (!asked && !order.some(test(filter)))) filter = all;
  let shown = page;
  root.classList.add('pl-root');

  const inside = ({ item }) => html`${body(item)}${sheet(item) ? html`<p class="pl-foot"><a class="button ghost small" href="${sheet(item)}">${t('equipment.list.sheet')} →</a></p>` : ''}`;
  const box = (x) => {
    const open = opened.has(x.item.device_id);
    return html`<section class="pl level-${x.level}${open ? ' open' : ''}${x.slim ? ' slim' : ''}${x.away ? ' away' : ''}" data-machine="${x.item.device_id}">
    <div class="pl-head" role="button" tabindex="0" aria-expanded="${String(open)}" title="${t('equipment.list.toggle')}">
      ${x.plate}
      <span class="pl-who"><span class="pl-name"><i class="pl-net${x.answers ? '' : ' off'}" title="${t(x.answers ? 'equipment.list.net_on' : 'equipment.list.net_off')}">${LAN(!x.answers)}</i><b title="${x.name}">${x.name}</b></span>
        <span class="pl-place" title="${x.place}">${x.place}</span><span class="pl-say" title="${x.say}">${x.say}</span></span>
      ${x.zones || ''}
      <span class="pl-chevron" aria-hidden="true">▾</span></div>
    <div class="pl-body">${open ? inside(x) : ''}</div></section>`;
  };
  const ready = (section) => {
    applyWidths(section);
    if (section.classList.contains('open')) onOpen(section.querySelector('.pl-body'), find(section).item);
  };
  const draw = () => {
    const chips = Object.keys(filters).map((key) => [key, order.filter(test(key)).length]).filter(([key, n]) => n || key === all || key === filter);
    const found = order.filter(test(filter));
    render(root, html`${chips.length > 1 || note ? html`<div class="pl-filters" role="group" aria-label="${t('equipment.list.filters')}">${chips.map(([key, n]) => html`<button type="button" class="filter${key === filter ? ' on' : ''}" data-rows="${key}" aria-pressed="${String(key === filter)}">${label(key)} <b>${number(n)}</b></button>`)}${note ? html`<span class="pl-note">${note}</span>` : ''}</div>` : ''}
      ${found.length ? html`<div class="pl-list ${list}">${found.slice(0, shown).map(box)}</div>` : empty(t('equipment.list.none'))}
      ${found.length > shown ? html`<button type="button" class="button ghost eq-more" data-rows-more>${t('equipment.find.more', { count: Math.min(page * 3, found.length - shown), left: found.length - shown })}</button>` : ''}
      ${legend ? html`<p class="note pl-key">${legend}</p>` : ''}`);
    root.querySelectorAll('.pl').forEach(ready);
  };
  const toggle = (section) => {
    const x = find(section);
    const now = !section.classList.contains('open');
    section.classList.toggle('open', now);
    section.querySelector('.pl-head').setAttribute('aria-expanded', String(now));
    if (now) opened.add(x.item.device_id);
    else opened.delete(x.item.device_id);
    render(section.querySelector('.pl-body'), now ? inside(x) : html``);
    ready(section);
  };
  root.addEventListener('click', (event) => {
    const chip = event.target.closest('[data-rows]');
    const head = event.target.closest('.pl-head');
    if (chip) {
      filter = chip.dataset.rows;
      chosen.set(list, filter);
      shown = page;
      onFilter(filter);
      draw();
      root.querySelector(`[data-rows="${filter}"]`).focus();
    } else if (head) toggle(head.parentNode);
    else if (event.target.closest('[data-rows-more]')) {
      const first = shown;
      shown += page * 3;
      draw();
      root.querySelectorAll('.pl-head')[first].focus({ preventScroll: true });
    }
  });
  root.addEventListener('keydown', (event) => {
    if (!['Enter', ' '].includes(event.key) || !event.target.classList.contains('pl-head')) return;
    event.preventDefault();
    toggle(event.target.parentNode);
  });
  draw();
}
