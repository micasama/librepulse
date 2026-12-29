// health-steps.js - « Santé du réseau »: the steps of each check with their command, where it is found and what could not be
// checked, for the page (views/health.js) and the printed report (health-print.js). The commands of the switches only read; a
// step that changes a configuration says so, and nothing is ever sent.
// micasama - GPL-3.0-or-later

import { t, hasKey } from '../core/i18n.js';
import { dateTime, number, relative } from '../core/format.js';
import { ORDER, say } from '../core/network-health.js';
import { family, familyName, lookCommand, treeCommand } from './commands.js';

const MODULE = /^module_/;
// Steps with a command, or that change something: { code: { step: { look | tree | librenms, changes } } }
const STEPS = {
  loop: { 2: { look: 'stp' } },
  hardware: { 1: { look: 'log' } },
  stp_changes: { 1: { look: 'tree' }, 3: { changes: 'switch' } },
  port_errors: { 1: { look: 'port' } },
  unfollowed: { 1: { look: 'lldp' }, 2: { changes: 'librenms' } },
  port_outages: { 1: { look: 'log' } },
  stuck_slow: { 3: { changes: 'switch' } },
  half_duplex: { 1: { look: 'port' }, 2: { changes: 'switch' } },
  stp_root: { 1: { look: 'stp' }, 2: { changes: 'switch' } },
  no_neighbours: { 1: { look: 'lldp' }, 2: { changes: 'switch' } },
  no_mac_table: { 2: { librenms: './validate.php' } },
  no_stp: { 1: { look: 'stp' } },
  late_readings: { 1: { librenms: './validate.php' } },
  no_vendors: { 1: { librenms: 'lnms maintenance:fetch-ouis' } },
  no_syslog: { 2: { changes: 'switch' } },
  ping_only: { 1: { changes: 'librenms' } },
  no_location: { 1: { changes: 'librenms' } },
};
const step = (code, n) => (MODULE.test(code) && n === 1
  ? { librenms: `lnms config:set discovery_modules.${code.slice(7).replaceAll('_', '-')} true`, changes: 'librenms' } : (STEPS[code] || {})[n] || {});

// The command of a step, on the first switch concerned; null when the page knows none for its brand.
export function commandOf(check, n, switches) {
  const { look, librenms } = step(check.code, n);
  if (librenms) return { where: t('health.on_librenms'), text: librenms, run: 'librenms' };
  const [place] = check.places;
  const sw = look && switches.find((s) => s.device_id === place.device_id);
  const name = sw && family(sw);
  const text = name && (look === 'tree' ? treeCommand(name) : lookCommand(name, look, place.port));
  return text ? { where: t('health.on_switch', { name: sw.name, family: familyName(name).split(' (')[0] }), text, run: 'switch' } : null;
}

// « Lead :: rest »: the first words in bold.
export function stepText(check, n) {
  const [lead, ...rest] = say(check, `step${n}`).split(' :: ');
  return { lead, rest: rest.join(' ') };
}
export const changesOf = (check, n) => step(check.code, n).changes || '';
// How hard it is, for someone whose job is not the network: a setting of a switch, a few clicks in LibreNMS, or only hands.
export function effortOf(check) {
  const steps = stepsOf(check).map((n) => step(check.code, n));
  if (steps.some((s) => s.changes === 'switch')) return 'switch';
  return steps.some((s) => s.changes) || (check.group === 'missing' && check.code !== 'no_stp') ? 'librenms' : 'hands';
}
export const stepsOf = (check) => Array.from({ length: ORDER[check.code] }, (_, i) => i + 1);

// Where it is: a few switches, or everything.
export function where(check, health) {
  if (check.code === 'stp_changes') return t('health.where.seen', { count: health.history ? health.history.seen.length : 1 });
  const names = [...new Set(check.places.map((p) => p.switch).filter(Boolean))];
  if (!names.length) return t('health.where.librenms');
  return names.length > 3 ? t('health.where.more', { names: names.slice(0, 2).join(', '), count: names.length - 2 }) : names.join(', ');
}

// What the last column of the places says: a rate, a date...
export function placeValue(check, p) {
  if (p.value !== null && hasKey(`health.value.${check.code}`)) return t(`health.value.${check.code}`, { count: p.value, value: number(p.value, 1) });
  if (p.since && check.code !== 'loop') return t(check.code === 'unreachable' ? 'health.value.since' : 'health.value.read', { ago: relative(p.since), date: dateTime(p.since) });
  return '';
}
export const placeNote = (check, p) => [placeValue(check, p), check.code === 'port_errors' && p.since ? t('health.value.since', { date: dateTime(p.since) }) : ''].filter(Boolean).join(' · ');

// Things the page could not check, the modules of LibreNMS in one line.
export function unknownTexts(health) {
  const modules = health.unknown.filter((c) => MODULE.test(c.code));
  return [...health.unknown.filter((c) => !MODULE.test(c.code)).map((c) => say(c, 'unknown')), ...(modules.length ? [t('health.modules_unknown')] : [])];
}

// How a line of the table by switch is summed up.
export const stateOf = (row) => (row.silent && row.group === 'fix' ? 'silent' : row.group || (row.silent ? 'unread' : Object.values(row.cells).some((c) => c.state === 'unread') ? 'partly' : 'ok'));
