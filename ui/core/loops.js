// loops.js - what the pages say of a loop (document loops.json, contract 1.3.0): where it is, what gives it away,
// what to do. Shared by the red band, the « Boucles » tile, the « À traiter maintenant » widget and the switch page.
// micasama - GPL-3.0-or-later

import { t, language } from './i18n.js';
import { loadOptional, DataError } from './data.js';
import { number, shortDate } from './format.js';
import { link } from './router.js';

// The document, or null: an engine older than 3.1 does not write it, and a bad one must not stop the page.
export async function loadLoops() {
  try {
    const doc = await loadOptional('loops');
    return doc && Array.isArray(doc.loops) ? doc : null;
  } catch (error) {
    if (!(error instanceof DataError)) throw error;
    return null;
  }
}

const active = (doc) => (doc ? doc.loops.filter((x) => x.state === 'active') : []);
// Loops of the red band, and the ones that call for a look (tile, widget, faceplate).
export const probableLoops = (doc) => active(doc).filter((x) => x.level === 'probable');
export const loopsToSee = (doc) => active(doc).filter((x) => x.level === 'probable' || x.level === 'possible');
export const loopOnPort = (doc, portId) => active(doc).find((x) => x.port_id === portId) || null;

// Spanning trees that keep changing, day and night (3.3).
export const restlessTrees = (doc) => (doc && Array.isArray(doc.spanning_tree) ? doc.spanning_tree : []);

export const loopLink = (x) => link(['switch', x.device_id], x.port_id ? { port: x.port_id } : {});
// A storm has its own page, where it is followed (views/loop.js, 3.3); the other loops open the port.
export const followed = (x) => x.reason === 'storm';
export const followLink = (x) => (followed(x) ? link(['loop', x.id]) : loopLink(x));

// « 18 400 broadcast/s »
export const broadcast = (value) => t('loops.rate', { rate: number(value, value < 10 ? 1 : 0) });

// Time of the beginning, with its date beyond a day.
export const startedAt = (at) => (Date.now() / 1000 - at < 86400
  ? new Intl.DateTimeFormat(language(), { hour: '2-digit', minute: '2-digit' }).format(new Date(at * 1000)) : shortDate(at));

// « Boucle probable sur sw-1, port 7 »; short: « sw-1, port 7 ».
export function loopTitle(x, short = false) {
  if (short) return x.port_id ? t('loops.at_port', { switch: x.switch, port: x.port }) : x.switch;
  const key = x.level === 'probable' ? 'probable' : 'possible';
  if (x.ring) return t(`loops.title.${key}_ring`, { switches: new Intl.ListFormat(language(), { type: 'conjunction' }).format(x.ring) });
  return x.port_id ? t(`loops.title.${key}`, { switch: x.switch, port: x.port }) : t(`loops.title.${key}_switch`, { switch: x.switch });
}

// « Boucle probable », « Boucle possible », « Boucle bloquée »
export const loopWord = (x) => t(`loops.level.${x.level}`);

// What to do on site, for one loop.
export function loopTodo(x) {
  if (x.reason === 'own_cable' || x.own_cable) return t('loops.todo.own_cable', { port: x.port, other: x.own_cable });
  if (x.level === 'held') return t('loops.todo.held');
  if (x.reason === 'flapping') return t('loops.todo.flapping', { port: x.port });
  if (x.ring) return t('loops.todo.ring', { switch: x.switch, port: x.port });
  if (!x.port_id) return t('loops.todo.switch', { switch: x.switch });
  return t(x.level === 'probable' ? 'loops.todo.unplug' : 'loops.todo.watch', { port: x.port });
}

// Where the storm was measured when it is not on the port itself, and whether the values are old.
export function loopNotes(x) {
  return [x.seen_on ? t('loops.seen_on', { switch: x.seen_on.switch, port: x.seen_on.port }) : '', x.reading_lost ? t('loops.reading_lost') : ''].filter(Boolean);
}

// The other signs seen with the storm: gateway behind the port, topology changes.
export function loopSigns(x) {
  return [
    x.stranger ? t(`loops.stranger.${x.stranger.role}`, { name: x.stranger.name }) : '',
    x.topology_changes_1h ? t('loops.topology', { count: x.topology_changes_1h }) : '',
    ...loopNotes(x),
  ].filter(Boolean);
}
