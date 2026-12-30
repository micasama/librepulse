// network-health.js - « Santé du réseau » (3.3): the checks of the engine (network-health.json) with the choices of the
// people taken out (an alert ignored elsewhere is not reported here again), and what they say of each switch. A piece of data
// nobody read is « not read », never « in order ».
// micasama - GPL-3.0-or-later

import { t } from './i18n.js';
import { number } from './format.js';
import { loadOptional, DataError } from './data.js';
import { withChoices } from './alerts.js';
import { pref, setPref } from './prefs.js';
import { deskVerdict, isIgnored, isPortIgnored, slowVerdict } from './choices.js';

export const NETWORK = 0;   // « device » of the checks ignored with a comment: LibreNMS starts at 1
export const GROUPS = ['fix', 'improve', 'missing'];
export const LEVELS = { fix: 'critical', improve: 'warning', missing: 'info', ok: 'ok' };
export const AREAS = ['links', 'ports', 'stp', 'hardware', 'readings'];

// A place that someone already judged on another page, or whose location was written by hand.
function judged(code, p, byId) {
  const sw = byId.get(p.device_id);
  if (code === 'unreachable') return isIgnored(p);
  if (code === 'port_outages') return isPortIgnored(p);
  if (code === 'stuck_slow') return slowVerdict(p.device_id, p.port_id) === 'normal';
  if (code === 'unfollowed') return deskVerdict(p.device_id, p.port_id) === 'rejected';
  return code === 'no_location' && Boolean(sw && sw.location);
}

export const placeName = (p) => [p.switch, p.port].filter(Boolean).join(' ');
export const known = (check) => check.code in ORDER;
// Every check of this version, with the number of its steps: one of a newer engine has no text here, it is left out.
export const ORDER = {
  loop: 2, unreachable: 3, hardware: 3, stp_changes: 3, port_errors: 3, unfollowed: 3, port_outages: 2, stuck_slow: 3, half_duplex: 2, stp_root: 2,
  module_discovery_protocols: 2, module_fdb_table: 2, module_arp_table: 2, module_vlans: 2, module_stp: 2, module_sensors: 2, module_printer_supplies: 3,
  no_neighbours: 2, no_mac_table: 3, no_stp: 2, late_readings: 2, no_vendors: 1, no_syslog: 2, ping_only: 1, no_location: 1,
};

// Numbers and names of the sentences of a check.
export function words(check) {
  const [first] = check.places;
  const values = Object.fromEntries(Object.entries(check.values).filter(([, v]) => typeof v === 'number').map(([k, v]) => [k, number(v)]));
  return { ...values, count: check.places_total, switch: first ? first.switch : '', port: first ? first.port : '', detail: first ? first.detail : '' };
}

export const say = (check, text) => t(`health.check.${check.code}.${text}`, words(check));
export const title = (check) => say(check, 'title');

// { groups: { fix, improve, missing: [check] }, ok, unknown: [check], network: what the « Ignorer » dialog knows, history }
export function report(doc, switchesDoc) {
  const byId = new Map(switchesDoc.switches.map((s) => [s.device_id, s]));
  const checks = doc.checks.filter(known).map((check) => {
    const places = check.places.filter((p) => !judged(check.code, p, byId)).map((p) => ({ ...p, switch: byId.get(p.device_id)?.name || p.switch }));
    return { ...check, places, places_total: check.places_total - (check.places.length - places.length) };
  });
  const found = checks.filter((c) => c.state === 'found' && c.places_total);
  const reasons = found.map((check) => ({ code: check.code, level: check.group === 'fix' ? 'critical' : 'warning', count: check.places_total, names: check.places.map(placeName), since: null, check }));
  const network = withChoices({ device_id: NETWORK, health: 'ok', reachable: true, reasons, alone: true }, () => ({ name: t('health.title'), text: (r) => title(r.check) }));
  const left = network.reasons.map((r) => r.check);
  return {
    groups: Object.fromEntries(GROUPS.map((g) => [g, left.filter((c) => c.group === g)])),
    ok: checks.filter((c) => c.state === 'ok'), unknown: checks.filter((c) => c.state === 'unknown'), network, history: doc.topology_history,
  };
}

// The weather of the network, said at the top of the page: a loop is a storm, a point to fix is a shower.
export function weather({ groups }) {
  if (groups.fix.some((c) => c.code === 'loop')) return 'storm';
  if (groups.fix.length) return 'rain';
  return groups.improve.length || groups.missing.length ? 'fair' : 'sun';
}

// The report, or null: no document (older engine, first run still going) or one in error, which does not take the page with it.
export async function loadHealth(switchesDoc) {
  try {
    const doc = await loadOptional('network_health');
    return doc && report(doc, switchesDoc);
  } catch (error) {
    if (!(error instanceof DataError)) throw error;
    return null;
  }
}

// ---- note of the home page: once the first report is ready, then every week from Monday at NOTE_HOUR, in the time of the browser

const NOTE_HOUR = 6;
function noteWeek() {
  const day = new Date();
  day.setHours(day.getHours() - NOTE_HOUR);   // before that hour, Monday still belongs to the week before
  day.setDate(day.getDate() - ((day.getDay() + 6) % 7));
  return [day.getFullYear(), day.getMonth() + 1, day.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
}
// '' when it was read or put off this week, else first | weekly
export const noteDue = () => (pref('health_note_week') === noteWeek() ? '' : pref('health_note_seen') ? 'weekly' : 'first');
export function noteRead() {
  if (!noteDue()) return;
  setPref('health_note_seen', true);
  setPref('health_note_week', noteWeek());
}

// ---- table by switch

const rank = (group) => (group ? GROUPS.indexOf(group) : GROUPS.length);

// [{ sw, group, cells: { area: { state: ok | unread | fix | improve | missing, texts } }, first }], the worst first.
export function bySwitch(health, switchesDoc) {
  const lines = GROUPS.flatMap((g) => health.groups[g]);
  const stpRead = !health.unknown.some((c) => c.code === 'no_stp');
  const moving = new Map((health.history ? health.history.seen : []).map((x) => [x.device_id, x.per_day]));
  const rows = switchesDoc.switches.map((sw) => {
    const mine = lines.map((check) => ({ check, places: check.places.filter((p) => p.device_id === sw.device_id) })).filter((x) => x.places.length && AREAS.includes(x.check.area));
    const silent = !sw.reachable;
    const unread = { links: silent, ports: silent || !sw.ports_total, stp: silent || !stpRead, hardware: silent || !sw.health.state || sw.health.state === 'unknown', readings: false };
    const cells = Object.fromEntries(AREAS.map((area) => {
      const here = mine.filter((x) => x.check.area === area);
      if (!here.length) {
        if (unread[area]) return [area, { state: 'unread', texts: [] }];
        // sees the changes of the spanning tree without being the place to begin with
        if (area === 'stp' && moving.has(sw.device_id)) return [area, { state: 'seen', texts: [t('health.cell.stp_seen', { count: number(moving.get(sw.device_id)) })] }];
        return [area, { state: 'ok', texts: [] }];
      }
      return [area, { state: here[0].check.group, texts: here.map((x) => t(`health.cell.${x.check.code}`, { count: x.places.length })) }];
    }));
    const [first] = mine;
    return { sw, group: first ? first.check.group : '', silent, cells,
      first: first ? t(`health.first.${first.check.code}`, { port: first.places[0].port, detail: first.places[0].detail }) : t(`health.first.${silent ? 'unread' : cells.stp.state === 'seen' ? 'stp_seen' : 'nothing'}`), weight: mine.length };
  });
  return rows.sort((a, b) => (b.silent && b.group === 'fix') - (a.silent && a.group === 'fix') || rank(a.group) - rank(b.group) || b.weight - a.weight || a.sw.name.localeCompare(b.sw.name, undefined, { numeric: true }));
}
