// choices.js - choices made on alerts, as in 2.10.1: a test switch whose « unreachable » alert is ignored, a single
// power supply that is wanted (one switch or a whole model), the verdict on a slow port (« C'est normal », « À
// vérifier »), a port whose outages are ignored, or the verdict on a suspected desk switch (« Confirmer », « Faux positif »). Kept in this browser's preferences (shared by every workstation with Paramètres › Enregistrement).
// micasama - GPL-3.0-or-later

import { pref, setPref, resetPref, setShared } from './prefs.js';
import { loadOptional, forget, DataError } from './data.js';
import { accountActive } from './account.js';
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

// Returns the new list and names, for the server; null when the account keeps them.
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
  // 3.2: the list belongs to the account, the collector reads it there: nobody else's list changes
  if (accountActive()) return null;
  return { watched_ports: keys.slice(-MAX_WATCHED), watched_names: names };
}

// ---- port whose outages are ignored (« Ignorer »): never « à surveiller » again, on any page, until « Signaler à
// nouveau ». Its outages stay counted; its errors and its loops are still reported. « deviceId|portId »:
// { port, description, at }. An administrator's choice is saved on the server for everybody.

const ignoredPortsPref = () => (pref('ignored_ports') && typeof pref('ignored_ports') === 'object' ? pref('ignored_ports') : {});
// Asked for every port of every switch: the ids are read again only when the preference changes.
let ignoredIds = { of: null, ids: new Set() };

// Works on ports and findings: LibreNMS never gives the same port_id to two switches.
export function isPortIgnored(p) {
  const all = ignoredPortsPref();
  if (ignoredIds.of !== all) ignoredIds = { of: all, ids: new Set(Object.keys(all).filter((k) => WATCH_KEY.test(k)).map((k) => Number(k.split('|')[1]))) };
  return ignoredIds.ids.has(p.port_id);
}

// [{ device_id, port_id, port, description }], those without any outage today too.
export function ignoredPorts() {
  return Object.entries(ignoredPortsPref()).filter(([key, v]) => WATCH_KEY.test(key) && v && typeof v === 'object').map(([key, v]) => {
    const [device, port] = key.split('|').map(Number);
    return { device_id: device, port_id: port, port: String(v.port || ''), description: String(v.description || '') };
  });
}

// ports: [{ port_id, port, description }]
export async function setPortsIgnored(deviceId, ports, ignored) {
  const at = Math.floor(Date.now() / 1000);
  const chosen = Object.fromEntries(ports.map((p) => [`${deviceId}|${p.port_id}`, { port: String(p.port || '').slice(0, 60), description: String(p.description || '').slice(0, 120), at }]));
  const change = (all) => {
    const others = Object.entries(all || {}).filter(([key]) => !(key in chosen));
    return Object.fromEntries([...(ignored ? Object.entries(chosen) : []), ...others].slice(0, MAX));
  };
  setPref('ignored_ports', change(ignoredPortsPref()));
  if (await saveCommon((values) => ({ ignored_ports: change(values.ignored_ports) })) && !waiting) resetPref('ignored_ports');
}

// ---- alert of an equipment ignored with a comment (« Ignorer »): machine, UPS or access point, « deviceId|code »:
// { level, count, names, comment, by, at }. It comes back by itself when it gets worse: more serious, more parts, another part
// than those seen that day, or a new outage (`since` after the choice). Without a comment, nothing is ignored. An administrator's choice is saved on the server for everybody.

const ALERT_KEY = /^[0-9]{1,9}\|[a-z_]{1,30}$/;
const ALERT_LEVELS = ['warning', 'critical'];
export const COMMENT_MIN = 3;
export const COMMENT_MAX = 300;
const CLOCKS_S = 300;   // the clocks of the server and of the computer that chose may differ
const ignoredAlerts = () => (pref('ignored_alerts') && typeof pref('ignored_alerts') === 'object' ? pref('ignored_alerts') : {});

// The choice that covers this reason ({ code, level, count, names, since }), or null.
export function ignoredAlert(deviceId, reason) {
  const saved = ignoredAlerts()[`${deviceId}|${reason.code}`];
  if (!saved || typeof saved.comment !== 'string' || saved.comment.trim().length < COMMENT_MIN || !Array.isArray(saved.names)) return null;
  const same = ALERT_LEVELS.indexOf(reason.level) <= ALERT_LEVELS.indexOf(saved.level) && reason.count <= saved.count && reason.names.every((n) => saved.names.includes(n));
  const again = reason.since && reason.since > (Number(saved.at) || 0) + CLOCKS_S;
  return same && !again ? { comment: saved.comment, by: String(saved.by || ''), at: Number(saved.at) || 0 } : null;
}

// reasons: those of the machine; comment '' : reported again
export async function setAlertsIgnored(deviceId, reasons, comment, by = '') {
  const text = String(comment).trim().slice(0, COMMENT_MAX);
  const at = Math.floor(Date.now() / 1000);
  const chosen = Object.fromEntries(reasons.map((r) => [`${deviceId}|${r.code}`, { level: r.level, count: r.count, names: r.names, comment: text, by, at }]).filter(([key]) => ALERT_KEY.test(key)));
  const change = (all) => Object.fromEntries([...(text.length >= COMMENT_MIN ? Object.entries(chosen) : []), ...Object.entries(all || {}).filter(([key]) => !(key in chosen))].slice(0, MAX));
  setPref('ignored_alerts', change(ignoredAlerts()));
  if (await saveCommon((values) => ({ ignored_alerts: change(values.ignored_alerts) })) && !waiting) resetPref('ignored_alerts');
}

// ---- verdict on a suspected desk switch (3.0.4): 'confirmed' (seen on site: listed even when nothing betrays it any
// more) or 'rejected' (false positive: no mark, no alert). « deviceId|portId »: { verdict, port, description }.
// An administrator's verdict is saved on the server for everybody.

const DESK_VERDICTS = ['confirmed', 'rejected'];

function deskVerdicts() {
  const all = pref('desk_verdicts');
  return Object.fromEntries(Object.entries(all && typeof all === 'object' ? all : {})
    .filter(([key, v]) => WATCH_KEY.test(key) && v && DESK_VERDICTS.includes(v.verdict)));
}

export const deskVerdict = (deviceId, portId) => deskVerdicts()[`${deviceId}|${portId}`]?.verdict || '';
export const deskToCheck = (p) => Boolean(p.desk_switch) && p.desk_switch.level !== 'confirmed';

// The same button a second time takes the verdict away.
export async function setDeskVerdict(deviceId, portId, verdict, { port = '', description = '' } = {}) {
  const key = `${deviceId}|${portId}`;
  const again = deskVerdict(deviceId, portId) === verdict;
  const change = (all) => {
    const { [key]: old, ...others } = all || {};
    return again || !DESK_VERDICTS.includes(verdict) ? others
      : Object.fromEntries([[key, { ...old, verdict, port: String(port).slice(0, 60), description: String(description).slice(0, 120) }], ...Object.entries(others)].slice(0, MAX));
  };
  setPref('desk_verdicts', change(deskVerdicts()));
  // saved: this browser follows the server again, and sees the verdicts of the other administrators
  if (await saveCommon((values) => ({ desk_verdicts: change(values.desk_verdicts) })) && !waiting) resetPref('desk_verdicts');
}

// Faceplate with the verdicts applied to its ports: rejected ones lose their mark (desk_rejected keeps it).
export function withDeskVerdicts(doc) {
  const verdicts = deskVerdicts();
  return { ...doc, ports: doc.ports.map((p) => {
    const verdict = verdicts[`${doc.device.device_id}|${p.port_id}`]?.verdict;
    if (verdict === 'rejected') return { ...p, desk_switch: null, relay: null, desk_rejected: p.desk_switch || p.relay };
    return verdict === 'confirmed' ? { ...p, desk_switch: { hint: '', ...p.desk_switch, level: 'confirmed' } } : p;
  }) };
}

// The switches LibreNMS does not follow, on the desks (desk_switch) or behind a link (relay): to check, confirmed (detected or not today) and rejected, as rows { sw, f }.
export function deskSwitches(switchesDoc) {
  const verdicts = deskVerdicts();
  const out = { check: [], confirmed: [], rejected: [] };
  const place = (sw, f, verdict) => out[verdict || 'check'].push({ sw, f: verdict === 'confirmed' ? { ...f, level: 'confirmed' } : f });
  switchesDoc.switches.forEach((sw) => {
    const found = sw.findings.filter((f) => f.kind === 'desk_switch' || f.kind === 'relay');
    found.forEach((f) => place(sw, f, verdicts[`${sw.device_id}|${f.port_id}`]?.verdict));
    const seen = new Set(found.map((f) => `${sw.device_id}|${f.port_id}`));
    Object.entries(verdicts).filter(([key, v]) => key.startsWith(`${sw.device_id}|`) && v.verdict === 'confirmed' && !seen.has(key)).forEach(([key, v]) => place(sw,
      { kind: 'desk_switch', port_id: Number(key.split('|')[1]), port: String(v.port || ''), description: String(v.description || ''), connected_to: '', mac_count: 0, hint: '' }, v.verdict));
  });
  return out;
}

// ---- model of a firewall confirmed in front of its drawing (3.0.4): { box id: { model, modules, at } }; model '' when
// the drawing is not the right one. An administrator's choice is saved on the server for everybody.

export function firewallChoice(boxId) {
  const choice = (pref('firewall_models') || {})[boxId];
  return choice && typeof choice.model === 'string' ? choice : null;
}

export async function setFirewallChoice(boxId, choice) {
  const change = (all) => Object.fromEntries(Object.entries({ ...all, [boxId]: choice }).slice(-MAX));
  setPref('firewall_models', change(pref('firewall_models')));
  // saved: this browser follows the server again, and sees the choices of the other administrators
  if (await saveCommon((values) => ({ firewall_models: change(values.firewall_models) })) && !waiting) resetPref('firewall_models');
}

// ---- common settings of the server

// ---- prices of the report of the copies: { mono, low, colour }. Those of an administrator are saved on the server for everybody.

export async function setCopyPrices(prices) {
  setPref('copy_prices', prices);
  if (await saveCommon(() => ({ copy_prices: prices })) && !waiting) resetPref('copy_prices');
}

// An administrator's choice also goes to the common settings: change(values) gives the settings that change, the
// others are sent back as they are on the server at that moment, one save after the other. Nothing happens for the
// other users.
let saving = Promise.resolve(false);
let waiting = 0;

export function saveCommon(change) {
  if (!canWrite()) return Promise.resolve(false);
  waiting += 1;
  const next = () => save(change).finally(() => { waiting -= 1; });
  saving = saving.then(next, next);
  return saving;
}

async function save(change) {
  try {
    forget('settings');
    const doc = await loadOptional('settings');
    const values = doc ? doc.values : {};
    const all = { ...values, ...change(values) };
    await saveSettings(all);
    setShared(all);
    return true;
  } catch (error) {
    if (error instanceof ApiError || error instanceof DataError) return false;
    throw error;
  }
}
