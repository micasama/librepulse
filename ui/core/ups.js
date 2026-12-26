// ups.js - UPSs of the network (ups.json): their state in words and colours, the figures every view shows (page, list,
// widget, tile), and the switch port each one hangs from, found by its address among the connected devices.
// micasama - GPL-3.0-or-later

import { t, code } from './i18n.js';
import { loadOptional, DataError } from './data.js';
import { number } from './format.js';
import { link } from './router.js';

export async function loadUps() {
  try {
    const doc = await loadOptional('ups');
    return doc && Array.isArray(doc.ups) ? doc : null;
  } catch (error) {
    if (!(error instanceof DataError)) throw error;
    return null;
  }
}

export const upsLink = (ups) => link(['ups', ups.device_id]);
export const upsName = (ups) => ups.name || ups.hostname || t('ups.unnamed');
export const upsModel = (ups) => [ups.brand, ups.model].filter(Boolean).join(' ');

const SOURCE_LEVELS = { normal: 'ok', boost: 'info', trim: 'info', battery: 'critical', off: 'critical', bypass: 'warning', other: 'info', unknown: 'muted' };
// What feeds the output, in a chip; a UPS that does not answer says nothing about now.
export function upsState(ups) {
  if (!ups.reachable) return { level: 'critical', text: t('ups.offline') };
  return { level: SOURCE_LEVELS[ups.source] || 'muted', text: code('ups_source', ups.source) };
}

export const HEALTH_LEVELS = { ok: 'ok', warning: 'warning', critical: 'critical', unknown: 'muted' };
export const upsHealth = (ups) => ({ level: ups.reachable ? HEALTH_LEVELS[ups.health] || 'muted' : 'critical', text: t(`ups.health.${ups.reachable ? ups.health : 'offline'}`) });

const REASONS = ['offline', 'output_off', 'on_battery', 'battery_low', 'battery_failed', 'overload', 'bypass', 'alarms', 'battery_replace', 'test_failed',
  'charge', 'temperature', 'state'];
export const reasonText = (reason, ups) => (REASONS.includes(reason.code) ? t(`ups.reason.${reason.code}`, { count: ups.alarms || 0 }) : reason.code);
// The reasons beside the chip of the source: « Sur batterie » is not said twice.
const SAID = ['offline', 'output_off', 'on_battery', 'bypass'];
export const otherReasons = (ups) => ups.reasons.filter((r) => !SAID.includes(r.code));

export const toWatch = (ups) => ups.reasons.length > 0;
export const worst = (list) => (list.some((u) => u.reasons.some((r) => r.level === 'critical')) ? 'critical' : list.some(toWatch) ? 'warning' : '');

export const batteryLevel = (ups) => {
  const { percent, state } = ups.battery;
  if (percent === null || !ups.reachable) return 'muted';   // an old charge is not a state
  if (state === 'low' || state === 'depleted' || percent < 15) return 'critical';
  return percent < 50 ? 'warning' : 'ok';
};
// The most loaded phase: the one that stops the UPS first.
export function upsLoad(ups) {
  const loads = ups.output.map((p) => p.load_percent).filter((v) => v !== null);
  return loads.length ? Math.max(...loads) : null;
}

export const known = (value, unit, digits = 0) => (value === null || value === undefined ? '–' : `${number(value, digits)} ${unit}`);
// « 11 h 52 », « 9 min »: the hours stay hours above a day, as on the front of the boxes.
export function minutes(value) {
  if (value === null || value === undefined) return '–';
  const m = Math.round(value);
  return m < 60 ? t('ups.minutes', { count: number(m) }) : t('ups.hours_minutes', { hours: number(Math.floor(m / 60)), minutes: String(m % 60).padStart(2, '0') });
}

// Several devices behind the port: it leads to other equipment, the exact socket is unknown. The engine says it for the ports of
// unfollowed switches (port_devices); elsewhere they are counted here. 0: the device is alone on its port.
function sharing(device, endpoints) {
  const there = new Set(endpoints.items.filter((d) => d.port_id === device.port_id && d.port_id !== null && !d.wifi_client).map((d) => d.mac));
  const count = Math.max(device.port_devices || 0, there.size);
  return count > 1 ? count : 0;
}

// Where it is plugged: its line in endpoints.json, by address, whatever type its network card was given; null: not seen.
export function placeOf(ups, endpoints) {
  if (!endpoints || !ups.address) return null;
  const found = endpoints.items.filter((d) => d.ip === ups.address && d.switch);
  const place = found.find((d) => d.type === 'ups') || found[0];
  return place ? { ...place, shared: sharing(place, endpoints) } : null;
}

// UPSs seen in the MAC tables that LibreNMS does not follow.
export function unfollowed(doc, endpoints) {
  const addresses = new Set((doc ? doc.ups : []).map((u) => u.address).filter(Boolean));
  return (endpoints ? endpoints.items : []).filter((d) => d.type === 'ups' && !(d.ip && addresses.has(d.ip))).map((d) => ({ ...d, shared: sharing(d, endpoints) }));
}
