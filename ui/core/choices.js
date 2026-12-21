// choices.js - choices made on alerts, as in 2.10.1: a test switch whose « unreachable » alert is ignored, a single
// power supply that is wanted (one switch or a whole model), the verdict on a slow port (« C'est normal », « À
// vérifier »). Kept in this browser's preferences (shared by every workstation with Paramètres › Enregistrement).
// micasama - GPL-3.0-or-later

import { pref, setPref, sharedPrefs, setShared } from './prefs.js';
import { canWrite, saveSettings, ApiError } from './api.js';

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

// ---- ports chosen for the « Ports surveillés » widget (« Surveiller » in the port sheet), « deviceId|portId »,
// with the name shown in the widget (switch · port). An administrator's choice is also saved on the server: the
// collector then keeps the traffic of the port for 24 h (traffic.json by_port).

const MAX_WATCHED = 200;
const WATCH_KEY = /^[0-9]{1,9}\|[0-9]{1,12}$/;

export function watchedPorts() {
  const names = pref('watched_names') && typeof pref('watched_names') === 'object' ? pref('watched_names') : {};
  return list('watched_ports').filter((k) => typeof k === 'string' && WATCH_KEY.test(k)).slice(0, MAX_WATCHED).map((key) => {
    const [device, port] = key.split('|').map(Number);
    return { key, device_id: device, port_id: port, label: typeof names[key] === 'string' ? names[key].slice(0, 80) : '' };
  });
}

export const isWatched = (deviceId, portId) => list('watched_ports').includes(`${deviceId}|${portId}`);

// Returns the new list and names, for the server.
export function toggleWatched(deviceId, portId, label) {
  const key = `${deviceId}|${portId}`;
  const on = !isWatched(deviceId, portId);
  const keys = list('watched_ports').filter((k) => k !== key);
  const names = { ...(pref('watched_names') || {}) };
  if (on) {
    keys.push(key);
    names[key] = String(label).slice(0, 80);
  } else delete names[key];
  setPref('watched_ports', keys.slice(-MAX_WATCHED));
  setPref('watched_names', names);
  return { watched_ports: keys.slice(-MAX_WATCHED), watched_names: names };
}

// ---- model of a firewall confirmed in front of its drawing (« Pare-feux »): { box id: { model, modules, at } };
// model '' when none of the catalogue is the right one

export function firewallChoice(boxId) {
  const choice = (pref('firewall_models') || {})[boxId];
  return choice && typeof choice.model === 'string' ? { modules: null, at: 0, ...choice } : null;
}

// Returns the new choices, for the server.
export function setFirewallChoice(boxId, choice) {
  const all = { ...pref('firewall_models') };
  delete all[boxId];
  if (choice) all[boxId] = choice;
  setPref('firewall_models', Object.fromEntries(Object.entries(all).slice(-MAX)));
  return { firewall_models: pref('firewall_models') };
}

// ---- an administrator's choice also goes to the common settings of the server (the other settings are sent back as
// they are): every computer sees it, and the collector keeps the traffic of the watched ports. Nothing happens for the
// other users.
export async function saveForAll(values) {
  if (!canWrite()) return false;
  const all = { ...sharedPrefs(), ...values };
  try {
    await saveSettings(all);
  } catch (error) {
    if (error instanceof ApiError) return false;
    throw error;
  }
  setShared(all);
  return true;
}
