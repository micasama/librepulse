// equipment-drawing.js - drawing of a machine: the parts LibreNMS reads, in the order of the air through a server: disks, fans,
// processors and memory modules, power supplies. A part that is not read is not drawn; it is a diagram, not the exact place of
// each part in the box. Red or orange: what LibreNMS reports. Then its gauges: processor, memory, volumes.
// micasama - GPL-3.0-or-later

import { html } from '../core/html.js';
import { t } from '../core/i18n.js';
import { number } from '../core/format.js';
import { gaugeLevel, known, machineName, size } from '../core/equipment.js';

const VOLUMES = 3;   // volumes beside the drawing; all of them are on the page of the machine

const partTitle = (part, ...more) => [part.name, part.text, ...more].filter(Boolean).join(' · ');
const hot = (part) => part.temperature_c !== null && part.temperature_high && part.temperature_c > part.temperature_high;
// « Disk 3 EXAMPLE-4000 »: 3; « Port 1I Box 6 Bay 4 »: 4; « Solid State Disk 0:1:5 »: 5
export const shortName = (name, i) => (/\b(?:disk|bay|slot|drive|hdd|ssd)\s*#?(\d+)(?![\d:])/i.exec(name) || /(\d+)$/.exec(name) || [0, i + 1])[1];

function panel(kind, title, note, body) {
  return html`<div class="eq-panel eq-${kind}"><div class="eq-panel-title"><span>${title}</span>${note ? html`<small>${note}</small>` : ''}</div>${body}</div>`;
}

export function diskLevel(d) {
  if (d.level === 'ok' && (hot(d) || d.bad_sectors || (d.endurance_percent !== null && d.endurance_percent <= 10))) return 'warning';
  return d.level;
}

export const diskTitle = (d) => partTitle(d, d.temperature_c === null ? '' : known(d.temperature_c, '°C'), d.endurance_percent === null ? '' : t('equipment.endurance', { percent: number(d.endurance_percent) }), d.bad_sectors ? t('equipment.sectors', { count: d.bad_sectors }) : '');

function disks(m) {
  if (!m.disks.length) return '';
  const bay = (d, i) => html`<span class="eq-bay level-${diskLevel(d)}" title="${diskTitle(d)}"><i></i><b>${shortName(d.name, i)}</b>${d.temperature_c === null ? '' : html`<small>${number(d.temperature_c)}°</small>`}</span>`;
  const arrays = m.arrays.filter((a) => a.kind === 'array');
  return panel('disks', t('equipment.part.disks'), number(m.disks.length), html`<div class="eq-bays${m.disks.length > 12 ? ' many' : ''}">${m.disks.map(bay)}</div>
    ${arrays.length ? html`<div class="eq-arrays">${arrays.map((a) => html`<span class="level-${a.level}" title="${partTitle(a)}"><i></i>${a.name}</span>`)}</div>` : ''}`);
}

const blades = html`<svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="18"/><g><path d="M20 20C14 14 15 6 21 5c4 3 3 10-1 15z"/><path d="M20 20c8-3 15 2 13 8-5 3-11-2-13-8z"/><path d="M20 20c-2 8-10 12-14 7 0-5 8-8 14-7z"/></g></svg>`;

function fans(m) {
  if (!m.fans.length) return '';
  const speeds = m.fans.filter((f) => f.speed !== null);
  const mean = speeds.length ? Math.round(speeds.reduce((n, f) => n + f.speed, 0) / speeds.length) : null;
  const note = mean === null ? number(m.fans.length) : t(speeds[0].unit === '%' ? 'equipment.fan_percent' : 'equipment.fan_rpm', { value: number(mean) });
  return panel('fans', t('equipment.part.fans'), note, html`<div class="eq-fan-grid">${m.fans.map((f) => html`<span class="eq-fan level-${f.level}${f.speed === 0 ? ' still' : ''}" title="${partTitle(f, f.speed === null ? '' : known(f.speed, f.unit === '%' ? '%' : t('equipment.unit.rpm')))}">${blades}</span>`)}</div>`);
}

function board(m) {
  const sockets = m.processors.filter((p) => p.level !== 'unknown' || p.temperature_c !== null);
  if (!sockets.length && !m.modules.length) return '';
  const used = m.modules.filter((x) => x.level !== 'unknown').length;
  return panel('board', t(sockets.length ? 'equipment.part.board' : 'equipment.part.modules'), used ? t('equipment.modules', { count: used }) : '', html`<div class="eq-board-row">
    ${sockets.map((p, i) => html`<span class="eq-cpu level-${hot(p) ? 'warning' : p.level}" title="${partTitle(p, p.model)}"><small>${p.name || t('equipment.cpu_n', { n: i + 1 })}</small><b>${p.temperature_c === null ? '' : `${number(p.temperature_c)} °C`}</b></span>`)}
    ${m.modules.length ? html`<span class="eq-modules">${m.modules.map((x) => html`<i class="level-${x.level}" title="${x.level === 'unknown' ? t('equipment.empty_slot', { name: x.name }) : partTitle(x)}"></i>`)}</span>` : ''}</div>`);
}

function supplies(m) {
  if (!m.supplies.length) return '';
  const values = (s) => [s.voltage_v === null ? '' : known(s.voltage_v, 'V'), s.current_a === null ? '' : known(s.current_a, 'A', 1), s.power_w === null ? '' : known(s.power_w, 'W')].filter(Boolean).join(' · ');
  return panel('supplies', t('equipment.part.supplies'), m.power_w === null ? '' : known(m.power_w, 'W'), html`<div class="eq-supply-row">${m.supplies.map((s) => html`<span class="eq-supply level-${s.level}" title="${partTitle(s)}"><i></i><b>${s.name}</b><small>${values(s) || s.text}</small></span>`)}</div>`);
}

const gauge = (name, percent, note, level = gaugeLevel(percent)) => html`<div class="eq-gauge level-${level}"><span title="${name}">${name}</span><b>${known(percent, '%')}</b><div><i data-w="${percent || 0}"></i></div><small>${note}</small></div>`;

export const volumeGauge = (v) => gauge(v.name, v.percent, t('equipment.used_of', { used: size(v.used_bytes), size: size(v.size_bytes) }));

export function gauges(m, all) {
  const list = [];
  // a busy processor or a memory well used are not faults: never red
  if (m.cpu_percent !== null) list.push(gauge(t('equipment.cpu'), m.cpu_percent, m.cpu_count ? t('equipment.cpus', { count: m.cpu_count }) : '', 'load'));
  if (m.memory_percent !== null) list.push(gauge(t('equipment.memory'), m.memory_percent, m.memory_bytes ? size(m.memory_bytes, 1024) : '', 'load'));
  if (m.wifi && m.wifi.licences_total) list.push(gauge(t('equipment.licences'), Math.round((100 * m.wifi.licences_used) / m.wifi.licences_total), t('equipment.licences_used', { used: number(m.wifi.licences_used), total: number(m.wifi.licences_total) }), m.wifi.licences_left === 0 ? 'warning' : 'load'));
  if (!all) list.push(...m.volumes.slice(0, VOLUMES).map(volumeGauge));
  return list.length ? html`<div class="eq-gauges">${list}</div>` : '';
}

// all: the volumes have a list of their own on the page of the machine
export function machineDrawing(m, all = false) {
  const parts = [disks(m), fans(m), board(m), supplies(m)].filter(Boolean);
  const aps = m.wifi && m.wifi.access_points !== null ? html`<p class="eq-aps"><b>${number(m.wifi.access_points)}</b> ${t('equipment.access_points', { count: m.wifi.access_points })}</p>` : '';
  return html`${parts.length ? html`<div class="eq-box${m.members.some((x) => x.device_id === m.hardware_from && x.reachable) ? '' : ' old'}" role="group" aria-label="${t('equipment.drawing', { name: machineName(m) })}">${parts}</div>` : ''}${aps}${gauges(m, all)}`;
}
