// equipment.js - servers, storage, printers and the other devices followed by LibreNMS (equipment.json): state in words and colours, and
// the figures every view shows (page, widget, list of a tile, port of a switch).
// micasama - GPL-3.0-or-later

import { t } from './i18n.js';
import { loadOptional, DataError } from './data.js';
import { compare, number } from './format.js';
import { link } from './router.js';
import { ignoredAlert } from './choices.js';

// Keys of the contract 1.6.0, absent from the document of an older engine.
const SINCE_1_6 = { os: null, memory_pools: [], ports: [], outages_30d: null, dhcp: [], guests: [], sessions: null, processes: null, consumables: [] };

// Two reasons of the same code (overall state and state of a part) are one alert.
function merged(reasons) {
  const byCode = new Map();
  reasons.forEach((r) => {
    const same = byCode.get(r.code);
    byCode.set(r.code, same ? { ...same, level: [same.level, r.level].includes('critical') ? 'critical' : same.level, count: same.count + r.count, names: [...same.names, ...r.names] } : r);
  });
  return [...byCode.values()];
}

// `reasons` keeps what is still reported, `ignored` what someone chose to ignore (with its comment in `note`), `alert` the level that
// remains. `health` stays what the machine says: its drawing shows the faulty part all the same.
function withChoices(m) {
  const all = merged(m.reasons).map((r) => ({ ...r, note: ignoredAlert(m.device_id, r) }));
  const [reasons, ignored] = [all.filter((r) => !r.note), all.filter((r) => r.note)];
  const left = reasons.some((r) => r.level === 'critical') ? 'critical' : reasons.length ? 'warning' : m.reachable ? 'ok' : 'unknown';
  return { ...m, reasons, ignored, alert: ignored.length ? left : m.health };
}

let machines = new Map();
export const machineById = (id) => machines.get(Number(id));

export async function loadEquipment() {
  try {
    const doc = await loadOptional('equipment');
    if (!doc || !Array.isArray(doc.equipment)) return null;
    const equipment = doc.equipment.map((m) => withChoices({ ...SINCE_1_6, ...m }));
    machines = new Map(equipment.map((m) => [m.device_id, m]));
    return { ...doc, equipment };
  } catch (error) {
    if (!(error instanceof DataError)) throw error;
    return null;
  }
}

// The tabs of the page. A server is a physical one when its parts are read, or when it hosts virtual machines; it is among the
// systems when its operating system is known, and when nothing says it is a physical one. So one can be in both.
export const TABS = ['physical', 'storage', 'system', 'ups', 'wifi', 'printer', 'other'];
const hosts = (m) => m.guests.length > 0 || (m.os !== null && m.os.family === 'vmware' && m.os.name.endsWith('ESXi'));
const isPhysical = (m) => hosts(m) || m.members.some((x) => x.role === 'card') || ['disks', 'supplies', 'fans', 'processors', 'modules'].some((k) => m[k].length);
export function tabsOf(m) {
  if (m.kind !== 'server') return [m.kind === 'wifi_controller' ? 'wifi' : m.kind];
  const physical = isPhysical(m);
  return [...(physical ? ['physical'] : []), ...(!physical || (m.os && !hosts(m)) ? ['system'] : [])];
}
export const PICTURES = { server: 'server', storage: 'disk', wifi_controller: 'wifi', printer: 'printer', other: 'ports' };

export const machineLink = (m) => link(['equipment', m.device_id]);
export const machineName = (m) => m.name || m.model || t('equipment.unnamed');
const ORDER = { critical: 0, warning: 1, ok: 2, unknown: 3 };
// the most serious first, then by name
export const sorted = (list) => [...list].sort((a, b) => (ORDER[a.alert] ?? 4) - (ORDER[b.alert] ?? 4) || compare(machineName(a), machineName(b)));
export const machineModel = (m) => [m.brand, m.model].filter(Boolean).join(' ');
export const systemOf = (m) => m.members.filter((x) => x.role === 'system').map((x) => x.system).find(Boolean) || '';

const LEVELS = { ok: 'ok', warning: 'warning', critical: 'critical', unknown: 'muted' };
export const levelOf = (health) => LEVELS[health] || 'muted';
// Not answering, and nobody chose to ignore it.
export const offline = (m) => m.reasons.some((r) => r.code === 'offline');
// A machine that only answers ping is there, nobody knows how it is.
export function machineHealth(m) {
  if (!m.reachable) return { level: offline(m) ? 'critical' : 'muted', text: t('equipment.health.offline') };
  return { level: levelOf(m.alert), text: t(`equipment.health.${m.detailed || m.alert !== 'unknown' ? m.alert : 'ping'}`) };
}

const REASONS = ['offline', 'card_offline', 'disk', 'array', 'supply', 'fan', 'module', 'processor', 'sectors', 'endurance', 'temperature', 'volume', 'licences', 'toner', 'paper', 'state'];
// « 1 disque en défaut : Disk 3 »
export function reasonText(reason) {
  if (!REASONS.includes(reason.code)) return reason.code;
  const text = t(`equipment.reason.${reason.code}`, { count: reason.count });
  if (reason.code.endsWith('offline') || !reason.names.length) return text;
  return t('equipment.reason_names', { reason: text, names: `${reason.names.join(', ')}${reason.count > reason.names.length ? '…' : ''}` });
}
export const otherReasons = (m) => m.reasons.filter((r) => r.code !== 'offline');
export const toWatch = (m) => m.reasons.length > 0;

export const gaugeLevel = (percent, high = 90, full = 97) => (percent >= full ? 'critical' : percent >= high ? 'warning' : 'ok');
export const known = (value, unit, digits = 0) => (value === null || value === undefined ? '–' : `${number(value, digits)} ${unit}`);

// Decimal for disks and volumes, as their makers count; binary for the memory.
export function size(bytes, step = 1000) {
  if (bytes === null) return '–';
  const units = ['mb', 'gb', 'tb', 'pb'];
  let [value, i] = [bytes / step ** 2, 0];
  while (value >= step && i < units.length - 1) [value, i] = [value / step, i + 1];
  return `${number(value, value < 10 ? 1 : 0)} ${t(`equipment.unit.${units[i]}`)}`;
}

// Tiles of the home page whose devices may be followed machines: the way to their page, with how many there are.
const TILE_KINDS = { server: 'server', virtual_host: 'server', management_card: 'server', storage: 'storage', wifi_controller: 'wifi_controller' };
export function followedLink(doc, type) {
  const kind = TILE_KINDS[type];
  const count = doc && kind ? doc.equipment.filter((m) => m.kind === kind).length : 0;
  return count ? { href: link(['equipment'], { kind: type === 'virtual_host' || type === 'management_card' ? 'physical' : kind }), text: t(`equipment.followed.${kind}`, { count }) } : null;
}
