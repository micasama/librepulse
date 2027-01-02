// inventory.js - one list of everything on the network beside the switches: what LibreNMS follows (equipment.json, ups.json,
// access-points.json) and what the switches see in their MAC tables (endpoints.json). A device in both is there once, as
// followed, with the port it was seen on. Used by the overview, the search and the lists of the page « Équipements ».
// micasama - GPL-3.0-or-later

import { code, t } from './i18n.js';
import { compare } from './format.js';
import { link } from './router.js';
import { machineHealth, machineLink, machineModel, machineName, otherReasons, reasonText, tabsOf } from './equipment.js';
import { offline } from './alerts.js';
import { printerLevel } from './parts.js';
import { reasonText as upsReasonText, upsHealth, upsLink, upsModel, upsName } from './ups.js';

// Families of the overview: tabs of the page first (drawn machines), then types of connected devices (data contract).
export const FAMILIES = {
  infra: ['physical', 'storage', 'system', 'ups', 'wifi'],
  desk: ['workstation', 'laptop', 'phone', 'printer', 'mobile', 'wifi_client', 'office_equipment'],
  building: ['camera', 'access_control', 'building_automation', 'payment_terminal', 'audio_video', 'iot', 'mini_pc'],
  network: ['other', 'switch', 'isp_router', 'firewall', 'network_device', 'unknown'],
};
// Types that are shown in a tab with machines LibreNMS follows.
const TAB_OF = { server: 'physical', virtual_host: 'physical', management_card: 'physical', virtual_machine: 'system', access_point: 'wifi', wifi_controller: 'wifi' };
export const kindOf = (type) => TAB_OF[type] || type;
export const KINDS = Object.values(FAMILIES).flat();
export const STATES = ['watch', 'offline', 'followed', 'seen'];

// Network cards that carry the same name are one device (a server, a laptop with its dock), unless the name names a model:
// many phones announce « Mitel 6920w » in LLDP, all the same. Not a name of its own: one with a space, one announced in
// LLDP by more than a few cards, and any name of a phone, which has a single card.
const CARDS_MAX = 4;
export function devicesOf(list) {   // [[cards of one device]]
  const named = new Map();
  const devices = [];
  for (const d of list) {
    if (!d.name || d.type === 'phone' || /\s/.test(d.name.trim())) devices.push([d]);
    else {
      const key = d.name.trim().toLowerCase();
      named.set(key, [...(named.get(key) || []), d]);
    }
  }
  for (const cards of named.values()) {
    if (cards.length > CARDS_MAX && cards.every((d) => d.name_source === 'lldp')) devices.push(...cards.map((d) => [d]));
    else devices.push(cards);
  }
  return devices;
}

const TYPE_OF_TAB = { physical: 'server', storage: 'storage', system: 'virtual_machine', printer: 'printer', wifi: 'wifi_controller', other: 'network_device' };
const whereOf = (d) => (d && d.switch ? { id: d.switch.device_id, name: d.switch.name, port: d.port, port_id: d.port_id, description: d.port_description || '', behind: d.port_devices > 1 ? d.port_devices : 0 } : null);
// Without accents nor capitals: « médiathèque » is found with « mediatheque ».
export const plain = (text) => String(text).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

// Entity of the switch a machine is plugged into, in words, '' when no followed switch has seen it: (machine) => name.
// machine: { members: [{ address }], ports: [{ mac }], switch_id } (the last one when its switch is already known).
export function siteFinder(endpoints, switches) {
  const names = new Map((switches ? switches.entities : []).map((e) => [e.id, e.full_name || e.name]));
  const entityOf = new Map((switches ? switches.switches : []).map((s) => [s.device_id, s.entity]));
  const nameOf = (id) => names.get(entityOf.get(id)) || '';
  const seen = (endpoints ? endpoints.items : []).filter((d) => d.switch);
  const [byIp, byMac] = [new Map(seen.filter((d) => d.ip).map((d) => [d.ip, d])), new Map(seen.map((d) => [d.mac, d]))];
  return (m) => {
    if (m.switch_id) return nameOf(m.switch_id);
    const at = m.members.map((x) => byIp.get(x.address)).find(Boolean) || m.ports.map((p) => byMac.get(p.mac)).find(Boolean);
    return at ? nameOf(at.switch.device_id) : '';
  };
}
// Where it is according to LibreNMS or « Modifier », unless it is only its own address.
export const locationOf = (m) => (m.location && !m.members.some((x) => x.address === m.location) ? m.location : '');

// [{ key, kind, type, name, addresses, macs, brand, model, place, entity, where, followed, state, level, stateText, why, href, device, own }]
// state: watch, offline, ok, seen. why: the first thing at fault, in words. quiet: does not answer, and someone chose to ignore it. device: the line of endpoints.json, own: the device LibreNMS follows, when they can be corrected.
export function inventory({ equipment, ups, points, endpoints, switches }) {
  const entities = new Map((switches ? switches.entities : []).map((e) => [e.id, e.full_name || e.name]));
  const entityOf = new Map((switches ? switches.switches : []).map((s) => [s.device_id, s.entity]));
  const seen = endpoints ? endpoints.items : [];
  const byIp = new Map(seen.filter((d) => d.ip && d.switch).map((d) => [d.ip, d]));
  const byMac = new Map(seen.map((d) => [d.mac, d]));
  const known = new Set();   // cards of the devices LibreNMS follows
  const out = [];
  const add = (x) => {
    const entity = x.where ? entityOf.get(x.where.id) || '' : '';
    const item = { model: '', place: '', why: '', device: null, own: null, ...x, entity };
    const where = item.where ? [item.where.name, item.where.port, item.where.description] : [];
    item.text = plain([item.name, ...item.addresses, ...item.macs, item.macs.join(' ').replace(/:/g, ''), item.brand, item.model, item.place, code('device_type', item.type), entities.get(entity) || '', ...where].join(' '));
    out.push(item);
  };
  const health = (h, reachable) => ({ state: !reachable ? 'offline' : ['critical', 'warning'].includes(h.level) ? 'watch' : 'ok', level: h.level, stateText: h.text });
  const seenAt = (addresses) => {
    const found = addresses.map((a) => byIp.get(a)).filter(Boolean);
    found.forEach((d) => known.add(d.mac));
    return found[0] || null;
  };
  for (const m of equipment ? equipment.equipment : []) {
    const addresses = m.members.map((x) => x.address).filter(Boolean);
    const at = seenAt(addresses);
    m.ports.forEach((p) => known.add(p.mac));
    const own = m.ports.map((p) => byMac.get(p.mac)).find((d) => d && d.switch);
    const kind = tabsOf(m)[0];
    const where = whereOf(at || own);
    add({ key: `m${m.device_id}`, kind, kinds: tabsOf(m), type: kind === 'other' && at && at.type !== 'unknown' ? at.type : TYPE_OF_TAB[kind], name: machineName(m), addresses, macs: at ? [at.mac] : m.ports.slice(0, 1).map((p) => p.mac), brand: m.brand, model: machineModel(m),
      place: locationOf(m), where, followed: true, quiet: !m.reachable && !m.reasons.length, own: m, why: m.reachable ? otherReasons(m).slice(0, 1).map(reasonText).join('') : '', href: machineLink(m), ...health({ ...machineHealth(m), ...(m.kind === 'printer' && m.reachable ? { level: printerLevel(m) } : {}) }, m.reachable) });
  }
  for (const u of ups ? ups.ups : []) {
    const at = seenAt([u.address].filter(Boolean));
    add({ key: `u${u.device_id}`, kind: 'ups', type: 'ups', name: upsName(u), addresses: [u.address].filter(Boolean), macs: at ? [at.mac] : [], brand: u.brand, model: upsModel(u), place: u.location || '', where: whereOf(at), followed: true, quiet: !u.reachable && !u.reasons.length, own: u, why: u.reachable ? u.reasons.slice(0, 1).map((r) => upsReasonText(r, u)).join('') : '', href: upsLink(u), ...health(upsHealth(u), u.reachable) });
  }
  for (const a of points) {
    if (a.mac) known.add(a.mac);
    const seenPort = a.location && a.location.switch ? { switch: a.location.switch, port: a.location.port, port_id: a.location.port_id } : null;
    const at = seenAt([a.ip].filter(Boolean));
    const where = whereOf(seenPort || at);
    add({ key: `a${a.device_id}`, kind: 'wifi', type: 'access_point', name: a.name, addresses: [a.ip].filter(Boolean), macs: a.mac ? [a.mac] : [], brand: a.brand || (at ? at.vendor : ''), model: a.model || '', place: a.place || '', where, followed: true, quiet: !a.reachable && !offline(a), own: { ...a, location: a.place || '', brand: a.brand || '', found: a.found }, point: a,
      href: where ? link(['switch', where.id], { port: where.port_id }) : link(['equipment'], { kind: 'wifi' }), state: !a.reachable ? 'offline' : a.outages_24h ? 'watch' : 'ok', level: a.reachable ? (a.outages_24h ? 'warning' : 'ok') : offline(a) ? 'critical' : 'muted', stateText: t(a.reachable ? 'equipment.find.answers' : 'equipment.health.offline') });
  }
  for (const cards of devicesOf(seen.filter((d) => !known.has(d.mac)))) {
    const d = cards.find((x) => x.switch) || cards[0];
    const where = whereOf(d);
    add({ key: `d${d.mac}`, kind: kindOf(d.type), type: d.type, name: d.name || '', addresses: cards.map((x) => x.ip).filter(Boolean), macs: cards.map((x) => x.mac), brand: d.vendor || '', place: d.place || '', where, followed: false,
      href: where ? link(['switch', where.id], { port: where.port_id }) : '', state: 'seen', level: 'muted', stateText: t('equipment.find.seen'), device: d });
  }
  return { items: out, entities };
}

export const inKind = (item, kind) => (item.kinds ? item.kinds.includes(kind) : item.kind === kind);
const inState = (item, state) => (state === 'followed' ? item.followed : state === 'seen' ? !item.followed : item.state === state);

// filters: { q, kind, state, brand, entity }; every word must be found, in any order.
export function search(items, { q = '', kind = '', state = '', brand = '', entity = '' }) {
  const words = plain(q).split(/\s+/).filter(Boolean);
  const mac = /^[0-9a-f]{2}([:.-]?[0-9a-f]{2}){2,5}$/i.test(q.trim()) ? q.trim().toLowerCase().replace(/[:.-]/g, '') : '';
  return items.filter((x) => (!kind || inKind(x, kind)) && (!state || inState(x, state)) && (!brand || x.brand === brand) && (!entity || x.entity === entity)
    && ((mac && x.macs.some((m) => m.replace(/:/g, '').includes(mac))) || words.every((w) => x.text.includes(w))));
}

const ORDER = { offline: 0, watch: 1, ok: 2, seen: 3 };
const rank = (x) => (x.quiet ? ORDER.ok : ORDER[x.state] - (x.state === 'watch' && x.level === 'critical' ? 0.5 : 0));   // an outage someone ignored does not stay on top
export const ordered = (items) => [...items].sort((a, b) => rank(a) - rank(b) || Number(!a.name) - Number(!b.name) || compare(a.name, b.name) || compare(a.addresses[0] || '', b.addresses[0] || ''));
