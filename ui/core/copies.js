// copies.js - pages made by each printer between two days (page-counters.json), gathered by site and priced: the report of the
// copies. The engine counts the same way (librepulse/analysis/page_counters.py, pages_between).
// micasama - GPL-3.0-or-later

import { language } from './i18n.js';
import { compare } from './format.js';
import { placeOf } from './ups.js';
import { pref } from './prefs.js';
import { machineModel, machineName } from './equipment.js';

export const COLOURS = ['mono', 'low', 'colour'];
export const COUNTS = [...COLOURS, 'total', 'copies', 'prints'];

const two = (n) => String(n).padStart(2, '0');
// Days are texts, « 2026-12-31 »: they compare as they are.
export const dayOf = (date) => `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
export const isDay = (text) => /^\d{4}-\d\d-\d\d$/.test(text || '') && !Number.isNaN(new Date(`${text}T00:00:00`).getTime());
export function dayText(day) {
  const [y, m, d] = day.split('-').map(Number);
  return new Intl.DateTimeFormat(language(), { day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(y, m - 1, d));
}

// [first day, last day] of the usual periods
export function periods(today) {
  const [y, m] = today.split('-').map(Number);
  return {
    month: [`${y}-${two(m)}-01`, today],
    last_month: [dayOf(new Date(y, m - 2, 1)), dayOf(new Date(y, m - 1, 0))],
    year: [`${y}-01-01`, today],
  };
}

// Pages made from the day `first` to the day `last`, both included, from the last reading before `first`; null without a reading.
// { start, end, pages: { mono... }, since: first reading when it is later than `first`, restarted }; null count: not known.
export function pagesBetween(readings, first, last) {
  const days = readings.day;
  const end = days.findLastIndex((d) => d <= last);
  if (end < 0) return null;
  const before = days.findLastIndex((d) => d < first);
  const start = Math.max(before, 0);
  const at = (i) => Object.fromEntries(COUNTS.map((k) => [k, readings[k][i]]));
  const pages = Object.fromEntries(COUNTS.map((k) => {
    let n = readings[k][end] === null ? null : 0;
    for (let i = start + 1; i <= end && n !== null; i += 1) {
      const [was, now] = [readings[k][i - 1], readings[k][i]];
      if (now === null || (was === null && !readings.restart[i])) n = null;
      else if (!readings.restart[i]) n += Math.max(0, now - was);
    }
    return [k, n];
  }));
  return { start: at(start), end: at(end), pages, since: before < 0 ? days[start] : null, restarted: readings.restart.slice(start + 1, end + 1).includes(1) };
}

// ---- prices of one page: { mono, low, colour }, null when not chosen; light colour without a price is charged as colour

export function copyPrices() {
  const saved = pref('copy_prices');
  return Object.fromEntries(COLOURS.map((k) => [k, typeof saved[k] === 'number' && saved[k] >= 0 && saved[k] <= 1000 ? saved[k] : null]));
}

export function readPrice(text) {
  const clean = text.replace(/[\s€]/g, '').replace(',', '.');
  if (clean === '') return null;
  const n = /^\d{1,4}(\.\d{1,6})?$/.test(clean) ? Number(clean) : NaN;
  return n <= 1000 ? n : NaN;
}

export const hasPrices = (prices) => COLOURS.some((k) => prices[k] !== null);

// Rounded to the cent for each printer, so that the totals of the paper are the sums of its lines. null: cannot be told.
export function amount(pages, prices) {
  const price = { ...prices, low: prices.low ?? prices.colour };
  if (pages.mono === null || pages.colour === null) return null;
  const used = COLOURS.filter((k) => pages[k]);
  return used.some((k) => price[k] === null) ? null : Math.round(used.reduce((n, k) => n + pages[k] * price[k], 0) * 100) / 100;
}

// ---- the report

// Every printer with a counter: where it is, whatever the period. The site is the one of the switch it is plugged into.
export function printersOf(doc, equipment, endpoints, switches) {
  const machines = new Map((equipment ? equipment.equipment : []).map((m) => [m.device_id, m]));
  const sites = new Map((switches ? switches.entities : []).map((e) => [e.id, e.full_name || e.name || e.id]));
  const siteOf = new Map((switches ? switches.switches : []).map((s) => [s.device_id, sites.get(s.entity) || '']));
  return doc.printers.filter((p) => p.readings.day.length).map((p) => {
    const m = machines.get(p.device_id);
    const place = m ? placeOf(m.members[0], endpoints) : null;
    return { ...p, name: m ? machineName(m) : p.name, model: m ? machineModel(m) : p.model, location: m ? m.location : p.location, gone: !m, site: (place && siteOf.get(place.switch.device_id)) || '' };
  });
}

// Printers LibreNMS reads by SNMP and that gave no counter.
export const uncounted = (doc, equipment) => {
  const known = new Set(doc.printers.filter((p) => p.readings.day.length).map((p) => p.device_id));
  return (equipment ? equipment.equipment : []).filter((m) => m.kind === 'printer' && !known.has(m.device_id)).map(machineName).sort(compare);
};

// Without any printer that counts the light colour apart, there is no light colour.
const add = (list, k) => (k === 'low' && list.every((x) => x === null) ? null : list.reduce((n, x) => n + (x || 0), 0));

export function totals(rows) {
  const pages = Object.fromEntries(COUNTS.map((k) => [k, add(rows.map((r) => r.pages[k]), k)]));
  return { pages, amount: Math.round(rows.reduce((n, r) => n + (r.amount || 0), 0) * 100) / 100 };
}

// Where a printer is counted, by: 'site' or 'location'. One stands for the other when it is not known.
const groupOf = (p, by) => (by === 'location' ? p.location || p.site : p.site || p.location) || '';
const byName = (a, b) => (a === '') - (b === '') || compare(a, b);
export const groupNames = (printers, by) => [...new Set(printers.map((p) => groupOf(p, by)))].sort(byName);

// groups: [{ name, rows, total }], those without a name at the end.
export function report(printers, { from, to, by, only, prices, today }) {
  const rows = printers.filter((p) => only === null || groupOf(p, by) === only).map((p) => {
    const found = pagesBetween(p.readings, from, to);
    const read = p.read_at ? dayOf(new Date(p.read_at * 1000)) : '';
    return found && { ...p, ...found, group: groupOf(p, by), amount: amount(found.pages, prices), stale: read && read < (to < today ? to : today) ? read : null };
  }).filter((r) => r && !(r.gone && !r.pages.total));
  const names = [...new Set(rows.map((r) => r.group))].sort(byName);
  const groups = names.map((name) => {
    const own = rows.filter((r) => r.group === name).sort((a, b) => compare(a.name, b.name));
    return { name, rows: own, total: totals(own) };
  });
  return { groups, rows: groups.flatMap((g) => g.rows), total: totals(rows) };
}
