// port-who.js - who is on a port (3.0.4), at the top of its sheet: what hangs from the cable, then what is seen behind it.
// Only what the last reading of the MAC table still saw is said to be there; the rest of the 7 days is folded, dated.
// micasama - GPL-3.0-or-later

import { html } from '../core/html.js';
import { t, code } from '../core/i18n.js';
import { dateTime, shortDate } from '../core/format.js';
import { link } from '../core/router.js';
import { icon } from '../core/icons.js';
import { canWrite } from '../core/api.js';
import { librenmsAdd } from '../core/settings.js';
import { chip, proofLevel, deviceBadge, deskButtons, normaliseMac } from './ui.js';
import { deskToCheck } from '../core/choices.js';
import { accessPoints, ownCable } from './faceplate.js';
import { upsLink } from '../core/ups.js';
import { machineLink } from '../core/equipment.js';

const SHOWN = 6;  // devices shown before « see the others »
const HOSTS = ['virtual_host', 'server'];
const isThere = (d) => d.present !== false;  // null: LibreNMS gives no date; undefined: document of an earlier engine
const isPhone = ({ device, neighbour }) => (device ? device.type === 'phone' : /phone/i.test(neighbour.platform || ''));
const same = (a, b) => Boolean(a && b) && a.toLowerCase() === b.toLowerCase();

// {kind, cable: [{device, neighbour, point}], behind: [device], passing: number of addresses of other access points}
// kind: link (another switch), relay (something LibreNMS does not follow, several devices behind), host (virtual machines), ap, phone, desk (small switch), one, several, none.
export function whoIsThere(p) {
  const rest = [...p.devices];
  const take = (test) => { const i = rest.findIndex(test); return i < 0 ? null : rest.splice(i, 1)[0]; };
  const deviceOf = (n) => take((d) => same(normaliseMac(n.port), d.mac)) || (n.device_id ? null : take((d) => same(d.name, n.name)));
  const network = p.neighbours.filter((n) => n.network).map((neighbour) => ({ neighbour, device: deviceOf(neighbour) }));
  if (network.length) {
    const host = network.every((c) => c.device && HOSTS.includes(c.device.type));
    return { kind: host ? 'host' : 'link', cable: network, behind: rest, passing: 0 };
  }
  const points = accessPoints(p).map((point) => {
    const neighbour = p.neighbours.find((n) => n.access_point && (same(n.name, point.name) || same(n.port, point.name)));
    return { point, neighbour, device: (neighbour && deviceOf(neighbour)) || take((d) => d.type === 'access_point' && (same(d.ip, point.ip) || same(d.name, point.name))) };
  });
  const ends = p.neighbours.filter((n) => !n.access_point).map((neighbour) => ({ neighbour, device: deviceOf(neighbour) }));
  const announced = [...points, ...ends];
  if (p.desk_switch) {
    const box = take((d) => d.type === 'switch');
    return { kind: 'desk', cable: [{ desk: true, device: box }], behind: [...announced.map((c) => c.device || standIn(c)), ...rest], passing: 0 };
  }
  if (p.relay) {
    const box = p.relay.switches.length === 1 ? take((d) => same(d.mac, p.relay.switches[0].mac)) : null;
    return { kind: 'relay', cable: [{ relay: true, device: box }], behind: [...announced.map((c) => c.device || standIn(c)), ...rest], passing: 0 };
  }
  if (announced.length > 1) return { kind: 'several', cable: [], behind: [...announced.map((c) => c.device || standIn(c)), ...rest], passing: 0 };
  if (points.length) {
    const others = rest.filter((d) => d.type === 'access_point' && !d.ip && !d.name);
    return { kind: 'ap', cable: points, behind: rest.filter((d) => !others.includes(d)), passing: others.length };
  }
  const one = (c, kind) => ({ kind, cable: [c], behind: rest, passing: 0 });
  if (ends.length) return one(ends[0], isPhone(ends[0]) ? 'phone' : 'one');
  const there = rest.filter(isThere);
  const host = take((d) => isThere(d) && d.type === 'virtual_host');
  if (host) return one({ device: host }, 'host');
  if (there.length > 1 && there.filter((d) => d.type === 'phone').length === 1) return one({ device: take((d) => isThere(d) && d.type === 'phone') }, 'phone');
  if (there.length === 1) {
    const [device] = there;
    take((d) => d === device);
    return one({ device }, device.type === 'phone' ? 'phone' : 'one');
  }
  return { kind: there.length ? 'several' : 'none', cable: [], behind: rest, passing: 0 };
}

// what LLDP announces and the MAC table does not hold
function standIn({ point, neighbour }) {
  return { mac: normaliseMac(neighbour && neighbour.port) || '', ip: (point && point.ip) || null, name: point ? point.name : neighbour.name, vendor: '',
    type: point ? 'access_point' : 'unknown', proof_level: 'certain', proof: { source: 'lldp', detail: '' }, last_seen: null, present: true, announced: true };
}

// as in 2.10.1, the maker's default host name is its own proof: no detail after it
const proofText = (d) => `${code('proof_source', d.proof.source)}${d.proof.detail && d.proof.source !== 'default_hostname' ? ` : ${d.proof.detail}` : ''}`;
const sure = (d) => ['certain', 'manual', 'high'].includes(d.proof_level);
const facts = (list) => html`<div class="muted-small">${list.filter(Boolean).join(' · ')}</div>`;
const editButton = (d) => (canWrite() && d.mac && !d.announced ? html`<button type="button" class="small-button" data-action="edit-device" data-mac="${d.mac}" title="${t('device.correct')}" aria-label="${t('device.correct')}">${icon('edit', 13)}<span>${t('device.edit')}</span></button>` : '');
const here = (d) => (isThere(d) ? chip('ok', t('who.present')) : chip('muted', t('who.gone', { date: shortDate(d.last_seen) })));

function deviceCard(d, { small = false, state = null, title = null } = {}) {
  const name = d.name || d.ip || d.mac;
  const followed = d.ip && upsByAddress.get(d.ip);
  const machine = d.ip && machinesByAddress.get(d.ip);
  return html`<div class="who-device${small ? ' small' : ''}${isThere(d) ? '' : ' gone'}" data-mac="${d.mac}">
    ${small ? html`<i class="who-dot"></i>` : deviceBadge(d.type, d.vendor)}
    <div class="neighbour-text"><b>${title || name}</b> <span class="muted-small">${code('device_type', d.type)}</span> ${small ? '' : state || here(d)}${sure(d) ? '' : html` ${proofLevel(d.proof_level, proofText(d))}`}
      ${facts([d.name ? d.ip : '', name === d.mac ? '' : d.mac, d.vendor])}${followed ? html`<a class="ups-open" href="${upsLink(followed)}">${t('ups.open_from_port')} →</a>` : ''}${machine ? html`<a class="ups-open" href="${machineLink(machine)}">${t('equipment.open_from_port')} →</a>` : ''}</div>
    ${small && !isThere(d) ? html`<span class="who-date">${t('port.seen', { date: shortDate(d.last_seen) })}</span>` : ''}${editButton(d)}</div>`;
}

// UPSs LibreNMS follows: their card leads to their page (given by the page of the switch).
let upsByAddress = new Map();
export function noteUps(doc) {
  upsByAddress = new Map((doc ? doc.ups : []).filter((u) => u.address).map((u) => [u.address, u]));
}

// Servers, storage and Wi-Fi controllers LibreNMS follows, by the address of the system and of its management card.
let machinesByAddress = new Map();
export function noteEquipment(doc) {
  machinesByAddress = new Map((doc ? doc.equipment : []).flatMap((m) => m.members.filter((x) => x.address).map((x) => [x.address, m])));
}

const plate = (name, tone = '') => html`<span class="who-icon ${tone}">${icon(name, 24)}</span>`;

// What stands between this port and the devices behind it, how it is known, and how to know more.
function relayCard(doc, p) {
  const { reason, announced, switches, switches_total: total } = p.relay;
  const add = librenmsAdd();
  const one = (s) => html`<li><b>${s.name || s.ip || s.mac}</b> ${facts([s.ip && s.ip !== (s.name || s.ip) ? s.ip : '', s.ip || s.name ? s.mac : '', s.vendor])}</li>`;
  const first = switches.find((s) => s.ip);
  return html`<div class="who-device">${plate('switch', 'warn')}<div class="neighbour-text"><b>${t(reason === 'announced' ? 'who.relay.between' : 'who.relay.switch')}</b> ${chip('warning', t('who.relay.likely'))}
      ${facts([t(`who.relay.${reason}`, { count: reason === 'announced' ? announced : p.mac_count })])}</div></div>
    ${switches.length ? html`<div class="who-relay"><b>${t('who.relay.candidates', { count: total })}</b><ul>${switches.map(one)}</ul></div>` : ''}
    <details class="who-how"${switches.length ? '' : html` open`}><summary>${t('who.relay.how')}</summary><ol>
      ${first ? html`<li>${t('who.relay.add', { ip: first.ip })} ${add ? html`<a href="${add}" target="_blank" rel="noopener">${t('who.relay.add_link')} ↗</a>` : ''}<code>lnms device:add --v2c -c ${t('who.relay.community')} ${first.ip}</code></li>` : html`<li>${t('who.relay.find')}</li>`}
      <li>${t('who.relay.ask', { switch: doc.device.name || t('common.switch') })}</li><li>${t('who.relay.then')}</li></ol></details>
    <div class="verdict-line">${deskButtons(doc.device.device_id, p, p.short_name || p.name)}</div>`;
}

// The switch announced on the cable, that LibreNMS does not follow (3.3): its address when it is known, and how to add it.
function toAdd(doc, p) {
  const { neighbour: n, switches } = p.relay;
  const add = librenmsAdd();
  const known = switches.find((s) => s.ip);
  return html`<div class="who-relay"><b>${t('who.relay.to_add')}</b> ${facts([known ? known.ip : t('who.relay.no_address'), known && known.mac])}
      ${n.factory_name ? html`<div class="muted-small">${t('who.relay.factory_name', { name: n.name })}</div>` : ''}</div>
    <details class="who-how"><summary>${t('who.relay.how_add')}</summary><ol>
      <li>${t('who.relay.add', { ip: known ? known.ip : t('who.relay.its_address') })} ${add ? html`<a href="${add}" target="_blank" rel="noopener">${t('who.relay.add_link')} ↗</a>` : ''}<code>lnms device:add --v2c -c ${t('who.relay.community')} ${known ? known.ip : `<${t('who.relay.its_address')}>`}</code><div class="muted-small">${t('who.relay.snmp')}</div></li>
      ${n.factory_name ? html`<li>${t('who.relay.rename')}</li>` : ''}</ol></details>
    <div class="verdict-line">${deskButtons(doc.device.device_id, p, p.short_name || p.name)}</div>`;
}

function cableCard(c, kind, doc, p, switchLink) {
  const n = c.neighbour;
  if (c.relay) return relayCard(doc, p);
  if (c.desk) {
    const checked = !deskToCheck(p);
    const d = c.device;
    return html`<div class="who-device">${plate('switch', checked ? '' : 'warn')}<div class="neighbour-text"><b>${d && d.vendor ? t('who.desk_vendor', { vendor: d.vendor }) : t('who.desk')}</b>
      ${chip(checked ? 'ok' : 'warning', checked ? t('desk.confirmed') : code('desk_switch_level', p.desk_switch.level))}
      ${facts([d && d.ip, d && d.mac, t(d ? 'who.desk_by_mac' : 'who.desk_by_count', { count: p.mac_count }), checked ? '' : t('port.check_on_site')])}</div></div>
      <div class="verdict-line">${deskButtons(doc.device.device_id, p, p.short_name || p.name)}</div>`;
  }
  if (c.point) {
    const { name, ip, reachable } = c.point;
    const state = reachable === null ? null : reachable ? chip('ok', t('access_points.online')) : chip('critical', t('access_points.offline'));
    const known = html`<a href="${link(['access-points'])}">${name}</a>`;
    const d = c.device || { ...standIn(c), ip: ip !== name ? ip : null };
    return html`${deviceCard(d, { state, title: known })}<div class="who-proof">✓ ${t(n ? (reachable === null ? 'who.by_lldp' : 'who.by_lldp_librenms') : 'who.by_librenms')}</div>`;
  }
  if (n && n.network) {
    const own = ownCable(doc, p);
    const to = !own && n.device_id && switchLink(n.device_id);
    const host = kind === 'host';
    return html`<div class="who-device">${host ? deviceBadge(c.device.type, c.device.vendor) : plate('switch')}<div class="neighbour-text"><b>${to ? html`<a href="${to}">${n.name}</a>` : own ? own.text : n.name}</b>
      <span class="muted-small">${host ? code('device_type', c.device.type) : ''}</span>
      ${facts([n.port && t('who.its_port', { port: n.port }), n.protocol === 'STP' ? t('who.by_stp') : t('who.by_protocol', { protocol: n.protocol }), c.device && c.device.ip])}
      ${n.platform ? html`<div class="muted-tiny">${n.platform}</div>` : ''}</div></div>${p.relay && p.relay.neighbour && p.relay.neighbour.name === n.name ? toAdd(doc, p) : ''}`;
  }
  const d = c.device || standIn(c);
  return html`${deviceCard(d)}<div class="who-proof">${n ? html`✓ ${t('who.by_protocol', { protocol: n.protocol })}` : proofText(d)}</div>`;
}

function list(devices, kind, doc) {
  const there = devices.filter(isThere);
  const gone = devices.filter((d) => !isThere(d)).sort((a, b) => (b.last_seen || 0) - (a.last_seen || 0));
  const small = kind === 'link' || kind === 'relay' || kind === 'host' || there.length > SHOWN;
  const some = (items, compact) => html`${items.slice(0, SHOWN).map((d) => deviceCard(d, { small: compact }))}
    ${items.length > SHOWN ? html`<details class="who-more"><summary>${t('who.others', { count: items.length - SHOWN })}</summary>${items.slice(SHOWN).map((d) => deviceCard(d, { small: compact }))}</details>` : ''}`;
  return html`${some(there, small)}${gone.length ? html`<details class="who-gone"><summary>${t(there.length ? 'who.gone_others' : 'who.gone_list', { count: gone.length, date: dateTime(doc.device.mac_table_read_at) })}</summary>${some(gone, true)}</details>` : ''}`;
}

export function whoSection(doc, p, switchLink) {
  const { kind, cable, behind, passing } = whoIsThere(p);
  const there = behind.filter(isThere).length;
  const up = p.oper_status === 'up';
  const read = doc.device.mac_table_read_at;
  const nothing = kind === 'none' ? t(!up ? 'who.down' : p.mac_count && !p.devices.length ? 'who.not_detailed' : 'who.nobody', { count: p.mac_count || 0 }) : '';
  const count = !there && ['one', 'none'].includes(kind) ? '' : kind === 'ap' ? t(there ? 'who.clients' : 'who.no_client', { count: there }) : t(there ? 'who.count' : 'who.no_one', { count: there });
  const summary = !p.devices.length && p.mac_count && cable.length ? t('port.devices_not_detailed', { count: p.mac_count }) : '';
  return html`<section class="who devices">
    ${cable.length || nothing ? html`<h3>${t('who.cable')}</h3><div class="who-card main">${cable.map((c) => cableCard(c, kind, doc, p, switchLink))}${nothing ? html`<div class="muted-text">${nothing}</div>` : ''}</div>` : ''}
    ${behind.length || summary || passing ? html`<h3>${t(`who.behind.${kind}`)} <span class="who-count">${summary ? '' : count}</span></h3>
      <div class="who-card">${summary ? html`<div class="muted-text">${summary}</div>` : list(behind, kind, doc)}
      ${['link', 'relay'].includes(kind) && behind.length ? html`<div class="who-note">${t('who.link_note')}</div>` : ''}
      ${passing ? html`<div class="who-note">${t('who.passing', { count: passing })}</div>` : ''}</div>` : ''}
    ${read && (p.devices.length || nothing) ? html`<div class="who-read">${t('who.read', { date: dateTime(read) })}</div>` : ''}</section>`;
}
