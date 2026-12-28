// alerts.js - the alerts of the followed equipment (machines, UPSs, access points) that someone chose to ignore, taken out of what
// is reported: every document goes through withChoices() when it is read, so all the views agree. The dialog and the « i »
// (components/alert-notes.js) find here the device behind a button.
// micasama - GPL-3.0-or-later

import { t } from './i18n.js';
import { loadOptional, DataError } from './data.js';
import { ignoredAlert } from './choices.js';

const devices = new Map();   // device_id: { name, text(reason), ... }, LibreNMS never gives the same id twice
export const alertDevice = (id) => devices.get(Number(id));

// Two reasons of the same code (overall state and state of a part) are one alert.
function merged(reasons) {
  const byCode = new Map();
  reasons.forEach((r) => {
    const same = byCode.get(r.code);
    byCode.set(r.code, same ? { ...same, level: [same.level, r.level].includes('critical') ? 'critical' : same.level, count: same.count + r.count, names: [...same.names, ...r.names] } : r);
  });
  return [...byCode.values()];
}

// reasons: [{ code, level, count, names, since }], since: when it began, when it is known. `reasons` keeps what is still reported,
// `ignored` what someone chose to ignore (its comment in `note`), `alert` the level that remains. `health` stays what the device
// says: its drawing shows the faulty part all the same. describe: { name, text(reason) }, for the dialog and the bubble.
export function withChoices(device, describe) {
  const all = merged(device.reasons.map((r) => ({ count: 1, names: [], since: null, ...r }))).map((r) => ({ ...r, note: ignoredAlert(device.device_id, r) }));
  const [reasons, ignored] = [all.filter((r) => !r.note), all.filter((r) => r.note)];
  const left = reasons.some((r) => r.level === 'critical') ? 'critical' : reasons.length ? 'warning' : device.reachable ? 'ok' : 'unknown';
  const out = { ...device, reasons, ignored, alert: ignored.length ? left : device.health };
  devices.set(device.device_id, { ...out, ...describe(out) });
  return out;
}

export const reported = (device, code) => device.reasons.some((r) => r.code === code);
// Not answering, and nobody chose to ignore it.
export const offline = (device) => reported(device, 'offline');

// ---- access points (access-points.json): their only alert is « ne répond plus »

const describePoint = (a) => ({ name: a.name, text: () => t('equipment.reason.offline') });
export const pointsWithChoices = (doc) => (doc ? { ...doc, items: doc.items.map((a) => withChoices({ ...a, health: a.reachable ? 'ok' : 'critical', reasons: a.reachable ? [] : [{ code: 'offline', level: 'critical', since: a.down_since }] }, describePoint)) } : null);
// null: none, or a list in error, which does not take the rest of the page with it
export async function loadPoints() {
  try {
    return pointsWithChoices(await loadOptional('access_points'));
  } catch (error) {
    if (!(error instanceof DataError)) throw error;
    return null;
  }
}

// Totals of switches.json ({ total, offline }) without the access points ignored; ids: those of the switches shown, null for all.
export function pointTotals(totals, points, ids = null) {
  if (!totals || !points) return totals;
  const quiet = points.items.filter((a) => !a.reachable && !offline(a) && (!ids || (a.location && ids.has(a.location.switch.device_id)))).length;
  return { ...totals, offline: Math.max(0, totals.offline - quiet) };
}
