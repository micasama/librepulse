// parts.js - wear parts of the printers (equipment.json, `wear`): the printers to look at first, and what to buy, by kind of part.
// The states come from the engine (librepulse/analysis/printer_parts.py).
// micasama - GPL-3.0-or-later

import { compare } from './format.js';
import { t } from './i18n.js';

export const STATES = ['fault', 'replace', 'soon', 'check', 'unknown', 'ok'];   // the worst first
export const LEVELS = { fault: 'critical', replace: 'critical', soon: 'warning', check: 'info', unknown: 'muted', ok: 'ok' };
export const PART_KINDS = ['drum', 'fuser', 'transfer', 'developer', 'roller', 'kit', 'waste', 'other'];

const stateOf = (p) => (STATES.includes(p.state) ? p.state : 'unknown');
export const partKind = (p) => t(`parts.kind.${PART_KINDS.includes(p.kind) ? p.kind : 'other'}`);
export const partName = (p) => p.name || partKind(p);
export const partState = (p) => t(`parts.state.${stateOf(p)}`);
export const partLevel = (p) => LEVELS[stateOf(p)];
export const partsOf = (m) => (m.wear ? m.wear.parts : []);
// Level of a printer. critical: somebody has to go there; warning: something to plan for; muted: followed by ping only.
export function printerLevel(m) {
  const has = (code) => m.reasons.some((r) => r.code === code);
  const emptyToner = has('toner') && m.consumables.some((c) => c.kind === 'toner' && c.level === 'warning' && c.percent === 0);
  if (has('offline') || has('worn_part') || emptyToner) return 'critical';
  if (m.reasons.length || partsOf(m).some((p) => p.kind !== 'waste' && partLevel(p) === 'warning')) return 'warning';
  return m.detailed ? 'ok' : 'muted';
}
export const isBad = (p) => partLevel(p) === 'critical';
export const worst = (parts) => STATES.find((s) => parts.some((p) => stateOf(p) === s)) || null;

// rows: [{ m, site, location, parts, state }] of the printers with at least one part known, those to repair first.
// kinds: [{ kind, critical, warning, info, ok }], printers: how many of them by level; none: those without any part known.
export function summary(printers, siteOf, locationOf, name, { site = null, watch = false } = {}) {
  const all = printers.map((m) => ({ m, site: siteOf(m), location: locationOf(m) || '', parts: partsOf(m), state: worst(partsOf(m)) }));
  const here = all.filter((r) => site === null || (r.site || r.location) === site);
  const known = here.filter((r) => r.parts.length);
  const by = (level) => known.filter((r) => LEVELS[r.state] === level).length;
  const kinds = PART_KINDS.map((kind) => {
    const list = known.flatMap((r) => r.parts).filter((p) => (PART_KINDS.includes(p.kind) ? p.kind : 'other') === kind);
    const n = (...levels) => list.filter((p) => levels.includes(partLevel(p))).length;
    return { kind, total: list.length, critical: n('critical'), warning: n('warning'), info: n('info', 'muted'), ok: n('ok') };
  }).filter((k) => k.total);
  const rows = known.filter((r) => !watch || ['critical', 'warning'].includes(LEVELS[r.state]))
    .sort((a, b) => STATES.indexOf(a.state) - STATES.indexOf(b.state) || compare(name(a.m), name(b.m)));
  return {
    rows, kinds, printers: { critical: by('critical'), warning: by('warning'), info: by('info'), ok: by('ok') + by('muted') },
    none: here.filter((r) => !r.parts.length).map((r) => name(r.m)).sort(compare),
    sites: [...new Set(all.map((r) => r.site || r.location))].sort((a, b) => (a === '') - (b === '') || compare(a, b)),
  };
}
