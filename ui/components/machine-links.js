// machine-links.js - where each network port of a machine goes: the drawing of its cables, and the sheet of a port sliding from the
// right, as on the page of a switch. A port is recognised on the switches by its MAC address, a management card by its IP address.
// Two cards with one address (a bond, a team) make one cable: nothing says which one a switch sees.
// micasama - GPL-3.0-or-later

import { html, render } from '../core/html.js';
import { t } from '../core/i18n.js';
import { DataError, load, loadFaceplate } from '../core/data.js';
import { bitRate, number, speed } from '../core/format.js';
import { link } from '../core/router.js';
import { librenmsDevice } from '../core/settings.js';
import { placeOf } from '../core/ups.js';
import { machineLink, machineName, known } from '../core/equipment.js';
import { chip } from './ui.js';
import { sockets } from './rack-generic.js';
import { nicOf } from './rack-parts.js';

const COLOURS = 5;   // .ml-c0 to .ml-c4
// What stands between the machine and the switch, in words; '': nothing seen.
const between = (l) => (l.virtual ? t('equipment.links.virtual') : l.count ? t('equipment.links.shared', { count: l.count }) : '');
const cut = (text, most) => (text.length > most ? `${text.slice(0, most - 1)}…` : text);
// « NIC 1 Port 2… + 2 »: the number of cards stays in sight
const short = (line, most) => (line.more ? `${cut(line.first, most - line.more.length)}${line.more}` : cut(line.name, most));
const switchId = (line) => line.place.switch.device_id;

// Windows lists each driver laid over a card as one more card: « NIC 1 », then « NIC 1-QoS Packet Scheduler-0000 ».
const isDriver = (p, all) => all.some((o) => o !== p && o.description.length > 3 && p.description.startsWith(`${o.description}-`));
const labelOf = (p) => (/^ethernet_\d+$/.test(p.name) && p.description ? p.description : p.name);

// The other devices seen on the port, virtual machines apart: above none, the cable does not go straight to the switch.
function behind(m, line, endpoints) {
  const own = new Set([...m.ports.map((p) => p.mac), ...m.members.map((x) => x.address)].filter(Boolean));
  const seen = endpoints.items.filter((d) => d.port_id !== null && d.port_id === line.place.port_id && d.switch && !d.wifi_client && !own.has(d.mac) && !own.has(d.ip));
  const guests = seen.filter((d) => d.type === 'virtual_machine');
  const others = seen.filter((d) => d.type !== 'virtual_machine');
  const virtual = Boolean(m.os && m.os.hypervisor) || line.place.type === 'virtual_machine'
    || (!line.member && !(m.os && m.os.family === 'vmware') && /vmware|qemu|xensource|virtualbox/i.test(line.place.vendor || ''));   // plugged through the machine that hosts it
  return { virtual, guests: virtual ? [] : guests, others: virtual ? [] : others, count: virtual ? 0 : Math.max(others.length, guests.length ? 0 : (line.place.port_devices || 1) - 1) };
}

// One line per cable or free port: { key, keys, name, ports, member, up, place, virtual, guests, others, count }
export function linesOf(m, endpoints) {
  const items = endpoints ? endpoints.items : [];
  const real = sockets(m).filter((p, i, all) => !isDriver(p, all));
  const groups = [];
  real.forEach((p) => {
    const twin = p.up && p.mac && groups.find((g) => g.up && g.ports[0].mac === p.mac);
    if (twin) twin.ports.push(p);
    else groups.push({ up: p.up, ports: [p], member: null, place: (p.up && p.mac && items.find((d) => d.mac === p.mac && d.switch && !d.wifi_client)) || null });
  });
  const lines = groups.map((g) => {
    const names = g.ports.map(labelOf);
    return { ...g, key: g.ports[0].name, keys: g.ports.map((p) => p.name), first: names[0], more: names.length > 1 ? ` + ${names.length - 1}` : '', name: names.length > 2 ? `${names[0]} + ${names.length - 1}` : names.join(' + ') };
  });
  const cabled = lines.some((l) => l.place);
  m.members.filter((x) => x.role === 'card' || !cabled).forEach((x) => {
    const place = placeOf(x, endpoints);
    if (x.role !== 'card' && real.length && !place) return;   // its ports are listed already
    const nic = nicOf(x);
    lines.push({ key: nic.key, keys: [nic.key], name: x.role === 'card' ? nic.name : t('equipment.links.network'), ports: [], member: x, up: Boolean(place) || (x.reachable && null), place });
  });
  return lines.map((l) => (l.place ? { ...l, ...behind(m, l, endpoints) } : { ...l, virtual: false, guests: [], others: [], count: 0 }));
}

const fastest = (line) => Math.max(0, ...line.ports.map((p) => p.speed_bps || 0));

export function cables(m, lines) {
  const wired = lines.filter((l) => l.place);
  const rest = lines.filter((l) => !l.place);
  const ids = [...new Set(wired.map(switchId))];
  const row = 46;
  const spot = new Map();
  let y = 8;
  const boxes = ids.map((id, i) => {
    const mine = wired.filter((l) => switchId(l) === id);
    const box = { top: y, high: 38 + mine.length * row, name: mine[0].place.switch.name, colour: i % COLOURS };
    mine.forEach((l, k) => spot.set(l.key, y + 51 + k * row));
    y += box.high + 14;
    return box;
  });
  const high = Math.max(y, wired.length * 50 + 12);
  const step = high / Math.max(1, wired.length);
  const chips = (list, title) => (list.length ? html`<p class="ml-rest">${title} ${list.map((l) => html`<button type="button" class="ml-chip" data-nic="${l.key}">${l.name}</button>`)}</p>` : '');
  const draw = (l, i) => {
    const [a, b] = [step * (i + 0.5), spot.get(l.key)];
    const path = `M306 ${a}C470 ${a} 520 ${b} 690 ${b}`;
    const state = between(l) ? ' shared' : l.member ? ' thin' : '';
    const figure = fastest(l) ? speed(fastest(l)) : l.member ? l.member.address : '';
    return html`<g class="ml-line ml-c${ids.indexOf(switchId(l)) % COLOURS}" data-nic="${l.key}" tabindex="0" role="button" aria-label="${t('equipment.links.cable', { port: l.name, switch: l.place.switch.name, other: l.place.port })}">
      <title>${[l.name, between(l)].filter(Boolean).join(' · ')}</title><path class="ml-hit" d="${path}"/><path class="ml-cable${state}" d="${path}"/>
      <rect class="ml-port" x="6" y="${a - 19}" width="300" height="38" rx="9"/><circle class="ml-up" cx="24" cy="${a}" r="4.5"/><text class="ml-name" x="38" y="${a + 5}">${short(l, figure ? 21 : 30)}</text><text class="ml-sub" x="294" y="${a + 4}" text-anchor="end">${figure}</text>
      <rect class="ml-port" x="690" y="${b - 17}" width="294" height="34" rx="8"/><circle class="ml-dot" cx="708" cy="${b}" r="4.5"/><text class="ml-name" x="722" y="${b + 5}">${cut(l.place.port, 22)}</text><text class="ml-sub" x="974" y="${b + 4}" text-anchor="end">${cut(l.place.port_description || '', Math.max(0, 34 - Math.min(22, l.place.port.length)))}</text></g>`;
  };
  return html`<h3 class="eq-title">${t('equipment.links.title')} <small>${[t('equipment.links.wired', { count: wired.length }), t('equipment.links.help')].join(' · ')}</small></h3>
    <div class="ml">${wired.length ? html`<svg class="ml-svg" viewBox="0 0 1000 ${high}" role="group" aria-label="${t('equipment.links.title')}">
      ${boxes.map((b) => html`<rect class="ml-box ml-c${b.colour}" x="680" y="${b.top}" width="314" height="${b.high}" rx="12"/><text class="ml-switch" x="696" y="${b.top + 22}">${cut(b.name, 34)}</text>`)}${wired.map(draw)}</svg>` : ''}
    ${wired.some((l) => l.virtual) ? html`<p class="note">${t('equipment.links.virtual')}</p>` : wired.some((l) => l.count) ? html`<p class="note">${t('equipment.links.dashed')}</p>` : ''}
    ${chips(rest.filter((l) => l.up !== false), t('equipment.links.unseen'))}${chips(rest.filter((l) => l.up === false), t('equipment.links.free'))}
    ${m.members.some((x) => librenmsDevice(x.device_id)) ? html`<p class="ml-rest">${m.members.filter((x) => librenmsDevice(x.device_id)).map((x) => html`<a class="button ghost small" href="${librenmsDevice(x.device_id)}" target="_blank" rel="noopener">${x.name} · LibreNMS ↗</a>`)}</p>` : ''}</div>`;
}

// ---- the sheet

const row = (name, value) => (value === '' || value === null || value === undefined ? '' : html`<tr><td>${name}</td><td>${value}</td></tr>`);
const facts = (rows) => html`<table class="panel-facts"><tbody>${rows}</tbody></table>`;

function machineSide(line) {
  const busiest = [...line.ports].sort((a, b) => (b.in_bps || 0) + (b.out_bps || 0) - (a.in_bps || 0) - (a.out_bps || 0))[0];
  // faster than the link: a reading gone wrong
  const rate = (value) => (value === null || (busiest.speed_bps && value > busiest.speed_bps) ? '–' : bitRate(value));
  const kpi = (value, name) => html`<div class="kpi"><b>${value}</b><span>${name}</span></div>`;
  const macs = [...new Set(line.ports.map((p) => p.mac).filter(Boolean))];
  return html`<h3>${t('equipment.links.machine_side')}</h3>
    ${busiest && line.up ? html`<div class="kpis">${kpi(rate(busiest.in_bps), `↓ ${t('equipment.col.received')}`)}${kpi(rate(busiest.out_bps), `↑ ${t('equipment.col.sent')}`)}${kpi(busiest.errors_per_second === null ? '–' : number(busiest.errors_per_second, busiest.errors_per_second ? 2 : 0), t('equipment.links.errors'))}</div>` : ''}
    ${facts([row(t('port.status'), line.up === null ? '' : chip(line.up ? 'ok' : 'muted', t(line.up ? 'equipment.port_up' : 'equipment.port_down'))),
      row(t('port.speed'), fastest(line) ? speed(fastest(line)) : ''), row(t('equipment.links.address'), line.member ? line.member.address : ''),
      row('MAC', macs.length ? html`<code>${macs.join(', ')}</code>` : line.member && line.place ? html`<code>${line.place.mac}</code>` : ''),
      row(t('common.description'), line.ports.length === 1 ? line.ports[0].description : ''),
      row(t('equipment.links.same_address'), line.ports.length > 1 ? html`${line.ports.map((p) => html`<div>${labelOf(p)}${p.speed_bps ? html` <small class="muted-tiny">${speed(p.speed_bps)}</small>` : ''}</div>`)}` : '')])}`;
}

const VLANS = 12;
function switchSide(doc, line) {
  const id = line.place.port_id;
  const p = doc && doc.ports.find((x) => x.port_id === id);
  const lag = doc && !p && (doc.aggregates || []).find((x) => x.port_id === id);
  if (!p && !lag) return '';
  const one = p || lag;
  const state = chip(one.oper_status === 'up' ? 'ok' : 'warning', t(one.oper_status === 'up' ? 'switch.state.up' : 'switch.state.down'));
  const vlan = (v) => html`<a class="ml-vlan" href="${link(['vlans', v.vlan])}">${v.vlan}</a>`;
  const native = p && p.vlans.find((v) => !v.tagged);
  const tagged = p ? p.vlans.filter((v) => v.tagged) : [];
  const errors = p ? (p.errors_in_per_second || 0) + (p.errors_out_per_second || 0) : 0;
  return html`<h3>${t('equipment.links.switch_side')}</h3>${lag ? html`<div class="alert-box quiet">${t('equipment.links.aggregate', { name: lag.name })}</div>` : ''}
    ${facts([row(t('common.description'), one.description), row(t('port.status'), state), row(t('port.speed'), one.speed_bps ? speed(one.speed_bps) : ''),
      ...(p ? [row(t('port.traffic'), p.oper_status === 'up' ? `↓ ${bitRate(p.traffic_in_bps)} · ↑ ${bitRate(p.traffic_out_bps)}` : ''),
        row(t('port.errors_short'), errors ? html`<b class="critical-text">${number(errors, 2)} ${t('port.per_second')}</b>` : t('port.no_errors')), row(t('port.outages'), number(p.outages_24h)),
        row(t('port.native_vlan'), native ? vlan(native) : ''), row(t('equipment.links.tagged'), tagged.length ? html`${tagged.slice(0, VLANS).map(vlan)}${tagged.length > VLANS ? ` + ${tagged.length - VLANS}` : ''}` : ''),
        row(t('port.optical'), p.optical_dbm === null ? '' : known(p.optical_dbm, 'dBm', 1))] : [])])}`;
}

function neighbours(title, list) {
  const most = 10;
  return list.length ? html`<h3>${title} <span class="who-count">${number(list.length)}</span></h3><div class="ml-devices">${list.slice(0, most).map((d) => html`<span><b>${d.name || d.ip || d.mac}</b><small>${d.name ? d.ip || d.mac : d.vendor || ''}</small></span>`)}</div>
    ${list.length > most ? html`<p class="note">${t('equipment.links.more', { count: list.length - most })}</p>` : ''}` : '';
}

function sheet(m, line, doc) {
  const { place } = line;
  const to = place ? link(['switch', switchId(line)], { port: place.port_id }) : '';
  const slot = line.ports.length === 1 && line.ports[0].slot;
  const about = [machineName(m), slot ? t('equipment.links.slot', { slot }) : line.member && line.member.role === 'card' ? t('equipment.links.management') : ''].filter(Boolean).join(' · ');
  return html`<div class="panel-head"><button type="button" data-close title="${t('common.close')}" aria-label="${t('common.close')}">×</button><h2>${line.name}</h2><div class="panel-sub">${about}</div></div>
    <div class="panel-body">
    ${place ? html`<h3>${t('equipment.links.plugged')}</h3><div class="ml-pair${between(line) ? ' shared' : ''}"><a class="ml-end" href="${machineLink(m)}"><small>${machineName(m)}</small><b>${line.name}</b></a><span>${fastest(line) ? speed(fastest(line)) : ''}</span><a class="ml-end to" href="${to}"><small>${place.switch.name}</small><b>${place.port}</b></a></div>
      ${between(line) ? html`<div class="alert-box quiet">${between(line)}</div>` : ''}<a class="link-button" href="${to}">${t('equipment.links.open_port')} →</a>`
      : html`<div class="alert-box quiet">${t(line.up === false ? 'equipment.links.nothing' : 'equipment.links.not_seen')}</div>`}
    ${machineSide(line)}${place ? switchSide(doc, line) : ''}
    ${neighbours(t('equipment.links.guests'), line.guests)}${line.count ? neighbours(t('equipment.links.others'), line.others) : ''}</div>`;
}

async function switchOf(line) {
  if (!line.place) return null;
  try {
    const one = (await load('switches')).switches.find((s) => s.device_id === switchId(line));
    return one ? await loadFaceplate(one.path) : null;
  } catch (error) {
    if (!(error instanceof DataError)) throw error;
    return null;   // the sheet does without the side of the switch
  }
}

// A click on a port, on the drawing of a machine or on its cable, opens its sheet. machineOf(element): the machine it is on.
// Returns what takes the sheet away with the view.
export function bindLinks(main, machineOf, endpoints) {
  const veil = Object.assign(document.createElement('div'), { className: 'veil light' });
  const panel = Object.assign(document.createElement('aside'), { className: 'panel' });
  panel.setAttribute('aria-label', t('equipment.links.sheet'));
  document.body.append(veil, panel);
  let asked = null;   // the element that opened the sheet; null: closed
  const mark = (scope, keys) => scope.querySelectorAll('[data-nic]').forEach((x) => x.classList.toggle('nic-on', keys.includes(x.dataset.nic)));
  const close = () => {
    if (!asked) return;
    mark(main, []);
    [veil, panel].forEach((x) => x.classList.remove('open'));
    if (panel.contains(document.activeElement)) asked.focus({ preventScroll: true });
    asked = null;
  };
  const open = async (element) => {
    const m = machineOf(element);
    const line = m && linesOf(m, endpoints).find((l) => l.keys.includes(element.dataset.nic));
    if (!line) return;
    asked = element;
    const doc = await switchOf(line);
    if (asked !== element) return;   // closed or changed meanwhile
    mark(main, []);
    mark(element.closest('.eq-card, .pl') || main, line.keys);
    render(panel, sheet(m, line, doc));
    panel.scrollTop = 0;
    [veil, panel].forEach((x) => x.classList.add('open'));
    panel.querySelector('[data-close]').focus({ preventScroll: true });
  };
  const click = (event) => {
    const hit = event.target.closest('[data-nic]');
    if (hit) open(hit);
  };
  const key = (event) => {
    const hit = event.target.closest('g[data-nic]');   // a button has its own keys
    if (!hit || !['Enter', ' '].includes(event.key)) return;
    event.preventDefault();
    open(hit);
  };
  const escape = (event) => event.key === 'Escape' && close();
  main.addEventListener('click', click);
  main.addEventListener('keydown', key);
  document.addEventListener('keydown', escape);
  veil.addEventListener('click', close);
  panel.addEventListener('click', (event) => event.target.closest('[data-close], a') && close());
  return () => {
    main.removeEventListener('click', click);
    main.removeEventListener('keydown', key);
    document.removeEventListener('keydown', escape);
    veil.remove();
    panel.remove();
  };
}
