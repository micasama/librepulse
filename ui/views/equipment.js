// equipment.js - servers, storage and Wi-Fi controllers followed by LibreNMS: one card each with its drawing
// (components/equipment-drawing.js), what is to be looked at first; one page per machine (#/equipment/<device_id>) with its
// probes, volumes, states and the switch ports it hangs from.
// micasama - GPL-3.0-or-later

import { html, render } from '../core/html.js';
import { t } from '../core/i18n.js';
import { loadOptional } from '../core/data.js';
import { link } from '../core/router.js';
import { dateTime, duration, number, time } from '../core/format.js';
import { tileIcon } from '../core/icons.js';
import { librenmsDevice } from '../core/settings.js';
import { placeOf } from '../core/ups.js';
import { KINDS, PICTURES, known, levelOf, loadEquipment, machineHealth, machineLink, machineModel, machineName, otherReasons, reasonText, sorted, systemOf, toWatch } from '../core/equipment.js';
import { applyWidths, chip, empty } from '../components/ui.js';
import { setHeader } from '../components/header.js';
import { machineDrawing, volumeGauge } from '../components/equipment-drawing.js';

const roleName = (x) => x.system || t(`equipment.role.${x.role}`);

function head(m, alone) {
  const health = machineHealth(m);
  const main = m.members[0];
  const about = [systemOf(m), ...m.members.filter((x) => x.role === 'card').map((x) => t('equipment.with_card', { card: roleName(x) })), main.address, m.location === main.address ? '' : m.location, main.uptime_seconds ? t('equipment.up_for', { duration: duration(main.uptime_seconds) }) : ''].filter(Boolean);
  return html`<div class="ups-head"><span class="ups-icon eq-icon ${m.kind}">${tileIcon(PICTURES[m.kind] || 'server', 19)}</span><h2>${alone ? machineName(m) : html`<a href="${machineLink(m)}">${machineName(m)}</a>`}</h2>
      <span class="ups-model">${machineModel(m)}</span>${chip(health.level, health.text)}${otherReasons(m).map((r) => chip(r.level, reasonText(r)))}</div>
    <p class="ups-facts">${about.join(' · ')}</p>`;
}

function old(m) {
  return m.members.filter((x) => !x.reachable).map((x) => html`<p class="ups-old">${t(x.down_since ? 'equipment.old_since' : 'equipment.old', { name: x.name, since: dateTime(x.down_since), ago: x.down_since ? duration(Date.now() / 1000 - x.down_since) : '', time: dateTime(x.polled_at) })}</p>`);
}

const card = (m) => html`<section class="card ups-card eq-card level-${levelOf(m.health)}">${head(m)}${machineDrawing(m)}</section>`;

// ---- the page of one machine

function facts(m) {
  const tile = (level, name, value, help = '') => html`<div class="ups-tile ${level}"><span>${name}</span><b>${value}</b>${help ? html`<small>${help}</small>` : ''}</div>`;
  const state = (s) => tile(s.level === 'info' || s.level === 'unknown' ? '' : s.level, s.name, s.text);
  const list = [
    ...m.temperatures.map((x) => tile(x.high && x.value > x.high ? 'warning' : 'ok', x.name || t('equipment.probe'), known(x.value, '°C', 1), x.high ? t('equipment.limit', { value: number(x.high) }) : t('equipment.probe'))),
    ...m.arrays.filter((a) => a.kind === 'controller').map(state), ...m.states.map(state),
    ...(m.swap_percent === null ? [] : [tile('', t('equipment.swap'), known(m.swap_percent, '%'))]),
  ];
  return list.length ? html`<h3 class="eq-title">${t('equipment.readings')}</h3><div class="ups-tiles">${list}</div>` : '';
}

function diskTable(m) {
  if (!m.disks.length) return '';
  const cols = ['disk', 'state', 'temperature', 'endurance', 'sectors'];
  const seen = { temperature: m.disks.some((d) => d.temperature_c !== null), endurance: m.disks.some((d) => d.endurance_percent !== null), sectors: m.disks.some((d) => d.bad_sectors !== null) };
  const shown = cols.filter((c) => seen[c] !== false);
  const cell = { disk: (d) => html`<b>${d.name || '—'}</b>`, state: (d) => chip(levelOf(d.level), d.text || t('common.unknown')), temperature: (d) => known(d.temperature_c, '°C'),
    endurance: (d) => known(d.endurance_percent, '%'), sectors: (d) => (d.bad_sectors === null ? '–' : number(d.bad_sectors)) };
  return html`<h3 class="eq-title">${t('equipment.part.disks')}</h3><div class="detail-scroll"><table class="detail-table ups-table eq-disks"><thead><tr>${shown.map((c) => html`<th>${t(`equipment.col.${c}`)}</th>`)}</tr></thead>
    <tbody>${m.disks.map((d) => html`<tr class="${['warning', 'critical'].includes(d.level) ? `row-${d.level}` : ''}">${shown.map((c) => html`<td>${cell[c](d)}</td>`)}</tr>`)}</tbody></table></div>`;
}

// Each address of the machine, and the port where a switch sees it. Several devices behind the port: the exact socket is unknown.
function members(m, endpoints) {
  return html`<h3 class="eq-title">${t('equipment.network')}</h3><div class="eq-members">${m.members.map((x) => {
    const place = placeOf(x, endpoints);
    const external = librenmsDevice(x.device_id);
    const to = place ? link(['switch', place.switch.device_id], { port: place.port_id }) : '';
    return html`<div class="ups-net${place ? '' : ' none'}"><div class="ups-net-card"><small>${[roleName(x), x.version].filter(Boolean).join(' · ')}</small><b>${x.name}</b><small>${[x.address === x.name ? '' : x.address, x.reachable ? '' : t('equipment.health.offline')].filter(Boolean).join(' · ')}</small></div>
      ${place ? html`<span class="ups-cable${place.shared ? ' shared' : ''}"></span><div class="ups-net-port"><small>${t(place.shared ? 'equipment.through' : 'equipment.plugged')}</small><a class="port-name" href="${to}"><b>${place.port}</b></a>${place.port_description ? html` <span>${place.port_description}</span>` : ''}${place.shared ? html`<small>${t('device.behind_port', { count: number(place.shared) })}</small>` : ''}</div>
        <div class="ups-net-switch"><small>${t('common.switch')}</small><a class="ups-switch" href="${to}">${place.switch.name} →</a></div>` : html`<span class="eq-unseen">${t('equipment.unseen')}</span>`}
      ${external ? html`<a class="button ghost small" href="${external}" target="_blank" rel="noopener">LibreNMS ↗</a>` : ''}</div>`;
  })}</div>`;
}

function page(m, endpoints) {
  return html`<section class="card ups-card eq-card eq-alone level-${levelOf(m.health)}">${head(m, true)}${old(m)}${m.detailed ? machineDrawing(m, true) : html`<p class="note">${t('equipment.ping_help')}</p>`}
    ${m.volumes.length ? html`<h3 class="eq-title">${t('equipment.volumes')}</h3><div class="eq-gauges">${m.volumes.map(volumeGauge)}</div>` : ''}
    ${diskTable(m)}${facts(m)}${members(m, endpoints)}
    ${m.serial || m.cpu_model ? html`<p class="ups-facts eq-foot">${[m.cpu_model, m.serial && t('equipment.serial', { serial: m.serial })].filter(Boolean).join(' · ')}</p>` : ''}</section>`;
}

// ---- the list

function stats(list) {
  const count = (test) => list.filter(test).length;
  const [watch, off, ping] = [count((m) => toWatch(m) && m.reachable), count((m) => !m.reachable), count((m) => m.reachable && !m.detailed)];
  const watts = list.filter((m) => m.reachable && m.power_w !== null).reduce((n, m) => n + m.power_w, 0);
  const cells = [[number(list.length), 'followed', ''], [number(watch), 'to_watch', watch ? 'warning' : ''], [number(off), 'offline', off ? 'warning' : ''], ...(ping ? [[number(ping), 'ping', 'info']] : []),
    ...(watts ? [[known(watts, 'W'), 'power', '']] : [])];
  return html`<div class="fw-stats">${cells.map(([value, key, level]) => html`<div class="fw-stat ${level}"><b>${value}</b><span>${t(`equipment.stat.${key}`)}</span></div>`)}</div>`;
}

function pingTable(list) {
  return html`<section class="card ups-others"><div class="ups-group off"><i></i>${t('equipment.ping_title')} <small>${number(list.length)} · ${t('equipment.ping_help')}</small></div>
    <div class="detail-scroll"><table class="detail-table ups-table off"><tbody>${list.map((m) => html`<tr data-href="${machineLink(m)}" tabindex="0"><td><b>${machineName(m)}</b><small class="sub">${machineModel(m)}</small></td><td>${m.members[0].address || '—'}</td><td>${t(`equipment.kind.${m.kind}`)}</td><td>${chip(machineHealth(m).level, machineHealth(m).text)}</td></tr>`)}</tbody></table></div></section>`;
}

export async function show(main, route) {
  const [doc, endpoints] = await Promise.all([loadEquipment(), loadOptional('endpoints')]);
  const list = doc ? doc.equipment : [];
  const asked = route.parts[1];
  if (asked) {
    const one = list.find((m) => m.members.some((x) => String(x.device_id) === asked));   // the card leads to its server
    const back = { href: link(['equipment']), text: t('equipment.back') };
    setHeader(one ? { title: machineName(one), subtitle: [machineModel(one), one.members[0].address, one.members[0].polled_at ? t('ups.read_at', { time: time(one.members[0].polled_at) }) : ''].filter(Boolean).join(' · '), back }
      : { title: t('nav.equipment'), subtitle: '', back });
    render(main, one ? page(one, endpoints) : html`<section class="card">${empty(t('equipment.gone'))}<a class="button ghost" href="${back.href}">${back.text}</a></section>`);
    applyWidths(main);
    return;
  }
  const kinds = KINDS.filter((k) => list.some((m) => m.kind === k));
  const kind = kinds.includes(route.query.get('kind')) ? route.query.get('kind') : '';
  const shown = sorted(list.filter((m) => !kind || m.kind === kind));
  const drawn = shown.filter((m) => m.detailed);
  const box = (m) => m.disks.length || m.fans.length || m.supplies.length || m.processors.length;   // the others only have gauges: smaller cards
  const others = shown.filter((m) => !m.detailed);
  setHeader({ title: t('nav.equipment'), subtitle: t('equipment.subtitle', { count: list.length }), back: true });
  const group = (some, small = '') => (some.length ? html`<div class="ups-list eq-list${small}">${some.map(card)}</div>` : '');
  const tab = (k, text) => html`<a class="${k === kind ? 'on' : ''}" href="${link(['equipment'], k ? { kind: k } : {})}"${k === kind ? html` aria-current="page"` : ''}>${text}</a>`;
  render(main, list.length ? html`${kinds.length > 1 ? html`<div class="ups-nav"><nav class="fw-tabs">${tab('', t('equipment.all'))}${kinds.map((k) => tab(k, `${t(`equipment.kinds.${k}`)} ${number(list.filter((m) => m.kind === k).length)}`))}</nav></div>` : ''}
      ${stats(shown)}${group(drawn.filter((m) => !box(m) && toWatch(m)), ' small')}${group(drawn.filter(box))}${group(drawn.filter((m) => !box(m) && !toWatch(m)), ' small')}${others.length ? pingTable(others) : ''}`
    : html`<section class="card">${empty(t('equipment.nothing'))}</section>`);
  applyWidths(main);
}
