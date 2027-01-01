// machine-list.js - servers, storage, systems, Wi-Fi controllers and other devices, one low box each (row-list.js): what is wrong,
// the state of the disks, power supplies, fans and memory modules, the load, and the volumes, the fullest first.
// micasama - GPL-3.0-or-later

import { html } from '../core/html.js';
import { t } from '../core/i18n.js';
import { bitRate, number } from '../core/format.js';
import { brandPlate } from '../core/brands.js';
import { osIcon } from '../core/os-icons.js';
import { tileIcon } from '../core/icons.js';
import { PICTURES, gaugeLevel, known, machineHealth, machineLink, machineModel, machineName, programFaulty, programsToWatch, reasonText, size } from '../core/equipment.js';
import { locationOf } from '../core/inventory.js';
import { LAN, bar, bars, cell, filled, firstOf, line, mountRows, percent, silent, toned, zone } from './row-list.js';
import { busiest, osName } from './system-card.js';

const LOAD = '#4f8cff';
const MEMORY = '#a78bfa';
const AMBER = '#f59e0b';
const LEVELS = ['critical', 'warning', 'ok'];
const HARDWARE = ['card_offline', 'disk', 'array', 'supply', 'fan', 'module', 'processor', 'sectors', 'endurance', 'temperature'];
const worst = (list) => LEVELS.find((level) => list.some((x) => x.level === level)) || 'muted';
const has = (m, codes) => m.reasons.some((r) => codes.includes(r.code));

// ---- what it shows

const PARTS = { disks: 'drive', supplies: 'plug', fans: 'fan', modules: 'memory' };
function part(m, key) {
  const there = m[key].filter((x) => x.level !== 'unknown');
  const list = there.length ? there : m[key];
  if (!list.length) return '';
  const wrong = list.filter((x) => ['critical', 'warning'].includes(x.level));
  const title = `${t(`equipment.part.${key}`)} : ${wrong.length ? wrong.map((x) => `${x.name} (${x.text || t('common.unknown')})`).join(', ') : t('equipment.list.in_order', { count: list.length })}`;
  return toned(PARTS[key], there.length ? `${number(list.length - wrong.length)}/${number(list.length)}` : '?', worst(list), there.length ? title : `${t(`equipment.part.${key}`)} : ${t('common.unknown')}`);
}

const over = (value, high) => Boolean(high) && value > high;
// The hottest probe: a processor when they are read, else the box.
function heat(m) {
  const probes = [...m.processors.filter((p) => p.temperature_c !== null).map((p) => ({ value: p.temperature_c, level: over(p.temperature_c, p.temperature_high) ? 'warning' : p.level, name: t('equipment.cpu') })),
    ...(m.processors.some((p) => p.temperature_c !== null) ? [] : m.temperatures.map((x) => ({ value: x.value, level: over(x.value, x.high) ? 'warning' : 'ok', name: x.name || t('equipment.probe') })))];
  const top = probes.sort((a, b) => LEVELS.indexOf(a.level) - LEVELS.indexOf(b.level) || b.value - a.value)[0];
  return top ? toned('heat', known(top.value, '°C'), ['critical', 'warning'].includes(top.level) ? top.level : 'ok', `${top.name} : ${known(top.value, '°C', 1)}`) : '';
}

function load(m) {
  const memory = m.memory_percent !== null && m.memory_bytes ? t('equipment.os.share', { percent: number(m.memory_percent), size: size(m.memory_bytes, 1024) }) : percent(m.memory_percent);
  return html`${m.cpu_percent === null ? '' : cell(filled('chip', m.cpu_percent, LOAD), percent(Math.round(m.cpu_percent)), '', `${t('equipment.cpu')} : ${percent(m.cpu_percent)}${m.cpu_count ? ` · ${t('equipment.cpus', { count: m.cpu_count })}` : ''}`)}
    ${m.memory_percent === null ? '' : cell(filled('memory', m.memory_percent, m.memory_percent >= 90 ? AMBER : MEMORY), percent(Math.round(m.memory_percent)), '', `${t('equipment.memory')} : ${memory}`)}${heat(m)}
    ${m.power_w === null ? '' : cell(line('power'), known(m.power_w, 'W'), '', `${t('equipment.power')} : ${known(m.power_w, 'W')}`)}`;
}

const COLOURS = { ok: '#34d399', warning: '#fbbf24', critical: '#f87171' };
function volumes(m) {
  const list = [...m.volumes].sort((a, b) => b.percent - a.percent);
  const say = (v) => `${v.name} : ${percent(v.percent)} · ${t('equipment.used_of', { used: size(v.used_bytes), size: size(v.size_bytes) })}`;
  const level = gaugeLevel(list[0].percent);
  return html`<span class="pl-gear">${cell(filled('disk', list[0].percent, COLOURS[level]), percent(Math.round(list[0].percent)), level === 'ok' ? '' : level, `${t('equipment.fullest')} : ${say(list[0])}`)}</span>${bars(list.map((v) => bar(v.name, Math.round(v.percent), gaugeLevel(v.percent), say(v))))}`;
}

// What it serves, when it has no volume of its own.
function around(m) {
  const cards = m.ports.filter((p) => !p.aggregate);
  const up = cards.filter((p) => p.up).length;
  const on = m.guests.filter((g) => g.state === 'on').length;
  return html`${cards.length ? cell(line('port'), `${number(up)}/${number(cards.length)}`, '', `${t('equipment.ports')} : ${t('equipment.ports_up', { up: number(up), total: number(cards.length) })}`) : ''}
    ${m.guests.length ? cell(line('guests'), `${number(on)}/${number(m.guests.length)}`, '', `${t('equipment.os.guests')} : ${t('equipment.os.guests_on', { on: number(on), total: number(m.guests.length) })}`) : ''}`;
}

function programs(m) {
  const list = m.programs ? m.programs.items : [];
  if (!list.length) return '';
  const wrong = list.filter(programFaulty);
  const reported = programsToWatch(m);
  const level = !wrong.length ? 'ok' : !reported.length ? 'muted' : reported.some((x) => x.code === 'program') ? 'critical' : 'warning';
  return toned('programs', `${number(list.length - wrong.length)}/${number(list.length)}`, level, `${t('equipment.programs.title')} : ${wrong.length ? wrong.map((i) => `${i.name} (${t(`equipment.programs.state.${i.state}`)})`).join(', ') : t('equipment.list.in_order', { count: list.length })}`);
}

function traffic(m) {
  const main = busiest(m);
  if (!main || main.in_bps === null || main.out_bps === null) return '';
  return html`<span class="pl-flow" title="${`${t('equipment.cards')} : ${main.name}`}">${line('traffic')}<b>↓ ${bitRate(main.in_bps)}</b><b>↑ ${bitRate(main.out_bps)}</b></span>`;
}

function points(m) {
  const { access_points: count = null, licences_total: total, licences_used: used, licences_left: left } = m.wifi || {};
  return html`${count === null ? '' : cell(line('wifi'), number(count), '', `${number(count)} ${t('equipment.access_points', { count })}`)}
    ${total ? cell(filled('badge', (100 * used) / total, left === 0 ? AMBER : LOAD), `${number(used)}/${number(total)}`, left === 0 ? 'warning' : '', `${t('equipment.licences')} : ${t('equipment.licences_used', { used: number(used), total: number(total) })}`) : ''}`;
}

// ---- one machine

function say(m) {
  const list = [...m.reasons].sort((a, b) => LEVELS.indexOf(a.level) - LEVELS.indexOf(b.level));
  if (!m.reachable) return firstOf([silent(m.members[0].down_since), ...list.filter((r) => r.code !== 'offline').map(reasonText)]);
  if (list.length) return firstOf(list.map(reasonText));
  if (m.ignored.length) return t('ignored_alerts.count', { count: m.ignored.length });
  if (!m.detailed) return t('equipment.list.ping_only');
  return m.alert === 'ok' ? t('equipment.list.fine') : machineHealth(m).text;
}

function row(m, kind, siteOf) {
  const { level } = machineHealth(m);
  const system = kind === 'system';
  const mark = m.os ? html`<span class="pl-os">${osIcon(m.os.family, 30)}</span>` : '';
  const other = html`<span class="brand-plate words">${tileIcon(PICTURES[m.kind] || 'server', 22)}</span>`;
  const about = system ? [m.os ? [osName(m.os), m.os.release].filter(Boolean).join(' ') : machineModel(m)] : [m.model || machineModel(m), m.os ? osName(m.os) : ''];
  const first = system ? html`${programs(m)}${traffic(m)}` : m.kind === 'wifi_controller' ? points(m) : Object.keys(PARTS).map((key) => part(m, key));
  return {
    level, answers: m.reachable, away: !m.reachable, slim: !m.detailed, name: machineName(m), say: say(m),
    plate: system && mark ? mark : brandPlate(m.brand, mark || other),
    place: [...about, m.members[0].address === machineName(m) ? '' : m.members[0].address, siteOf(m), locationOf(m)].filter(Boolean).join(' · '),
    zones: m.detailed ? html`${zone(first)}${zone(load(m))}${zone(m.volumes.length ? volumes(m) : around(m), 'wears')}` : '',
  };
}

const FILTERS = {
  all: () => true,
  act: (m, level) => ['critical', 'warning'].includes(level),
  offline: (m) => !m.reachable,
  hardware: (m) => has(m, HARDWARE),
  full: (m) => has(m, ['volume']),
  programs: (m) => programsToWatch(m).length > 0,
  ping: (m) => m.reachable && !m.detailed,
};

function legend(list, kind) {
  const some = (test) => list.some((m) => m.detailed && test(m));
  const keys = [
    ...(kind === 'system' ? [] : Object.entries(PARTS).map(([key, picture]) => [some((m) => m[key].length), line(picture), t(`equipment.part.${key}`)])),
    [kind === 'system' && some((m) => m.programs && m.programs.items.length), line('programs'), t('equipment.programs.title')],
    [some((m) => m.cpu_percent !== null), filled('chip', 40, LOAD), t('equipment.cpu')], [some((m) => m.memory_percent !== null), filled('memory', 50, MEMORY), t('equipment.list.key.memory')],
    [some((m) => heat(m)), line('heat'), t('equipment.list.key.heat')], [some((m) => m.power_w !== null), line('power'), t('equipment.power')],
    [some((m) => !m.volumes.length && m.ports.length), line('port'), t('equipment.ports')], [some((m) => !m.volumes.length && m.guests.length), line('guests'), t('equipment.os.guests')],
  ].filter(([there]) => there);
  return keys.length ? html`${keys.map(([, picture, text]) => html`<span>${picture}${text}</span>`)}<span>${LAN(false)}${t('equipment.list.key.network')}</span>` : '';
}

// kind: the tab. family: the system asked by the address (tab « VM et systèmes »), onFamily(family) when another is chosen.
export function mountMachines(root, list, { kind, siteOf, body, family = '', onFamily = () => {} }) {
  const families = kind === 'system' ? [...new Set(list.filter((m) => m.os).map((m) => m.os.family))].sort() : [];
  const filters = { ...FILTERS, ...(families.length > 1 ? Object.fromEntries(families.map((f) => [`os-${f}`, (m) => m.os !== null && m.os.family === f])) : {}) };
  const watts = list.filter((m) => m.reachable && m.power_w !== null).reduce((n, m) => n + m.power_w, 0);
  mountRows(root, list, {
    list: kind, row: (m) => row(m, kind, siteOf), filters, sheet: machineLink, body, legend: kind === 'wifi' ? '' : legend(list, kind),
    label: (key) => (key.startsWith('os-') ? html`${osIcon(key.slice(3), 15)}${t(`equipment.os.family.${key.slice(3)}`)}` : t(`equipment.list.machines.${key}`)),
    note: watts ? html`${t('equipment.power')} <b>${known(watts, 'W')}</b>` : '',
    filter: family ? `os-${family}` : '', onFilter: (key) => onFamily(key.startsWith('os-') ? key.slice(3) : ''),
  });
}
