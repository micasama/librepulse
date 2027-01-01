// ups-rows.js - the UPSs, one low box each (row-list.js): what feeds the output, battery, runtime, temperature, alarms, and the
// load of each phase.
// micasama - GPL-3.0-or-later

import { html } from '../core/html.js';
import { code, t } from '../core/i18n.js';
import { number } from '../core/format.js';
import { brandPlate } from '../core/brands.js';
import { tileIcon } from '../core/icons.js';
import { SOURCE_LEVELS, batteryLevel, known, minutes, reasonText, upsHealth, upsLink, upsLoad, upsModel, upsName } from '../core/ups.js';
import { LAN, bar, bars, cell, filled, firstOf, line, mountRows, percent, silent, toned, zone } from './row-list.js';

const COLOURS = { ok: '#34d399', warning: '#fbbf24', critical: '#f87171', muted: '#94a3b8' };
const AWAY = ['battery', 'bypass', 'off'];
const PICTURES = { battery: 'power', bypass: 'traffic' };
const alarming = (level) => (['critical', 'warning'].includes(level) ? level : '');

const loadLevel = (value, limit) => (value >= 100 ? 'critical' : limit !== null && value >= limit ? 'warning' : 'ok');
function loads(ups) {
  const phases = ups.output.filter((p) => p.load_percent !== null);
  if (!phases.length) return '';
  const name = (p) => (phases.length > 1 ? t('ups.phase', { n: p.phase }) : t('ups.col.load'));
  const say = (p) => [`${name(p)} : ${t('ups.load_of', { percent: number(p.load_percent) })}`, p.power_w === null ? '' : known(p.power_w, 'W')].filter(Boolean).join(' · ');
  const most = phases.find((p) => p.load_percent === upsLoad(ups));
  const level = loadLevel(most.load_percent, most.load_limit);
  return html`<span class="pl-gear">${cell(filled('badge', most.load_percent, COLOURS[level]), percent(Math.round(most.load_percent)), alarming(level), say(most))}</span>
    ${bars(phases.map((p) => bar(name(p), Math.round(p.load_percent), loadLevel(p.load_percent, p.load_limit), say(p))))}`;
}

function state(ups) {
  const { battery: b } = ups;
  const level = batteryLevel(ups);
  const source = ups.reachable ? SOURCE_LEVELS[ups.source] || 'muted' : 'muted';
  return html`<span class="pl-wide">${toned(PICTURES[ups.source] || 'plug', t(`ups.list.source.${ups.source}`), source, code('ups_source', ups.source))}</span>
    ${cell(filled('battery', b.percent, COLOURS[level]), percent(b.percent), alarming(level), `${t('ups.battery')} : ${known(b.percent, '%')}`)}
    ${b.runtime_minutes === null ? '' : html`<span class="pl-wide">${cell(line('clock'), minutes(b.runtime_minutes), '', `${t('ups.runtime')} : ${minutes(b.runtime_minutes)}`)}</span>`}`;
}

function probes(ups) {
  const { temperature_c: heat, temperature_low: low, temperature_high: high } = ups.battery;
  const out = heat !== null && ((high !== null && heat > high) || (low !== null && heat < low));
  return html`${heat === null ? '' : toned('heat', known(heat, '°C'), out ? 'warning' : 'ok', `${t('ups.temperature')} : ${known(heat, '°C', 1)}`)}
    ${ups.alarms === null ? '' : toned('bell', number(ups.alarms), ups.alarms ? 'warning' : 'ok', `${t('ups.fact.alarms')} : ${ups.alarms ? t('ups.alarms_count', { count: ups.alarms }) : t('ups.none_f')}`)}`;
}

function say(ups) {
  const list = [...ups.reasons].sort((a, b) => (b.level === 'critical') - (a.level === 'critical'));
  const text = (r) => reasonText(r, ups);
  if (!ups.reachable) return firstOf([silent(ups.down_since), ...list.filter((r) => r.code !== 'offline').map(text)]);
  if (list.length) return firstOf(list.map(text));
  if (ups.ignored.length) return t('ignored_alerts.count', { count: ups.ignored.length });
  return ups.alert === 'ok' ? t('equipment.list.fine') : upsHealth(ups).text;
}

const FILTERS = {
  all: () => true,
  act: (ups, level) => ['critical', 'warning'].includes(level),
  away: (ups) => ups.reachable && AWAY.includes(ups.source),
  offline: (ups) => !ups.reachable,
};

export function mountUps(root, list, { siteOf, body }) {
  const runtimes = list.filter((u) => u.reachable && u.battery.runtime_minutes !== null).map((u) => u.battery.runtime_minutes);
  mountRows(root, list, {
    list: 'ups', filters: FILTERS, label: (key) => t(`ups.list.filter.${key}`), sheet: upsLink, body,
    row: (ups) => ({
      level: upsHealth(ups).level, answers: ups.reachable, away: !ups.reachable, name: upsName(ups), say: say(ups),
      plate: brandPlate(ups.brand, html`<span class="brand-plate words">${tileIcon('battery', 22)}</span>`),
      place: [ups.model || upsModel(ups), ups.address || ups.hostname, siteOf(ups), ups.location.length > 1 ? ups.location : ''].filter(Boolean).join(' · '),
      zones: html`${zone(state(ups))}${zone(probes(ups))}${zone(loads(ups), 'wears')}`,
    }),
    note: runtimes.length > 1 ? html`${t('ups.stat.shortest')} <b>${minutes(Math.min(...runtimes))}</b>` : '',
    legend: html`<span>${line('plug')}${t('ups.list.key.source')}</span><span>${filled('battery', 80, COLOURS.ok)}${t('ups.list.key.battery')}</span><span>${line('clock')}${t('ups.runtime')}</span><span>${line('heat')}${t('ups.temperature')}</span><span>${line('bell')}${t('ups.fact.alarms')}</span><span>${LAN(false)}${t('equipment.list.key.network')}</span>`,
  });
}
