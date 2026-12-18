// choices.js - choices made on alerts, as in 2.10.1: a test switch whose « unreachable » alert is ignored, a single
// power supply that is wanted (one switch or a whole model), the verdict on a slow port (« C'est normal », « À
// vérifier »). Kept in this browser's preferences (shared by every workstation with Paramètres › Enregistrement).
// micasama - GPL-3.0-or-later

import { pref, setPref } from './prefs.js';

const MAX = 2000;
const list = (name) => (Array.isArray(pref(name)) ? pref(name) : []);

// ---- unreachable switch ignored (test or out-of-service switch): no alert, shown as « ignoré »

export const isIgnored = (sw) => list('ignored_switches').includes(sw.device_id);
export const unreachableAlert = (sw) => !sw.reachable && !isIgnored(sw);

export function toggleIgnored(deviceId) {
  const ids = new Set(list('ignored_switches'));
  if (ids.has(deviceId)) ids.delete(deviceId);
  else ids.add(deviceId);
  setPref('ignored_switches', [...ids].slice(0, MAX));
}

// ---- single power supply wanted: only the reminder goes, a real failure is always shown

export const powerWantedForModel = (model) => Boolean(model) && list('single_power_models').includes(model);
export const powerWanted = (sw) => list('single_power_switches').includes(sw.device_id) || powerWantedForModel(sw.model);
export const powerReminder = (sw) => sw.health.info > 0 && !powerWanted(sw);
export const wantedSwitches = () => list('single_power_switches');
export const wantedModels = () => list('single_power_models');

export function setPowerWanted(kind, keys, wanted) {
  const name = kind === 'model' ? 'single_power_models' : 'single_power_switches';
  const items = new Set(list(name));
  keys.forEach((k) => (wanted ? items.add(k) : items.delete(k)));
  setPref(name, [...items].slice(0, MAX));
}

// ---- verdict on a slow port: '' (none), 'normal' (wanted slow: the marker goes) or 'check' (kept, on the sheet)

const verdicts = () => (pref('slow_verdicts') && typeof pref('slow_verdicts') === 'object' ? pref('slow_verdicts') : {});
export const slowVerdict = (deviceId, portId) => verdicts()[`${deviceId}|${portId}`] || '';
export const slowShown = (deviceId, p) => (p.slow_speed_mbps && slowVerdict(deviceId, p.port_id) !== 'normal' ? p.slow_speed_mbps : 0);

// The same button a second time takes the verdict away.
export function setSlowVerdict(deviceId, portId, verdict) {
  const all = { ...verdicts() };
  const key = `${deviceId}|${portId}`;
  if (!verdict || all[key] === verdict) delete all[key];
  else if (verdict === 'normal' || verdict === 'check') all[key] = verdict;
  setPref('slow_verdicts', Object.fromEntries(Object.entries(all).slice(0, MAX)));
}
