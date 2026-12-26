// ups-drawing.js - drawing of a UPS (SVG): mains, phase by phase, on the left; the box with its bypass, what feeds the output
// and the battery in ten bars; the output, phase by phase, on the right. Only what LibreNMS reads: a value it does not have is
// a dash. LibreNMS follows no rectifier, no inverter and no battery block: none is drawn.
// micasama - GPL-3.0-or-later

import { html } from '../core/html.js';
import { t, code } from '../core/i18n.js';
import { number } from '../core/format.js';
import { batteryLevel, known, minutes, upsName, upsState } from '../core/ups.js';

const BARS = 10;
const LOAD_LIMIT = 80;
const FED = ['normal', 'boost', 'trim'];
const TONES = { normal: 'ok', boost: 'ok', trim: 'ok', battery: 'battery', bypass: 'bypass' };
const middle = (count) => ({ 1: [175], 2: [135, 215] }[count] || [95, 175, 255]);
const sum = (phases, key) => (phases.length && phases.every((p) => p[key] !== null) ? phases.reduce((n, p) => n + p[key], 0) : null);
const cut = (text, length) => (text.length > length ? `${text.slice(0, length - 1)}…` : text);

const wire = (path, on, tone, inside = false) => (on
  ? html`<path d="${path}" class="ups-wire ${tone}"/><path d="${path}" class="ups-flow"/>`
  : html`<path d="${path}" class="ups-wire ${inside ? 'idle' : 'off'}"/>`);
const facts = (list) => list.filter((x) => x !== '–').join('  ·  ');

// Under the lowest limit of LibreNMS by half, or at zero: no current comes in. Not read: what the UPS says of its source.
function live(phase, source) {
  if (phase.voltage_v === null) return FED.includes(source) || source === 'bypass';
  return phase.voltage_v > (phase.voltage_low || 0) / 2 && phase.voltage_v > 0;
}

function inputPhase(p, y, several, on) {
  const { voltage_v: volts, voltage_low: low, voltage_high: high } = p;
  const out = volts !== null && ((low !== null && volts < low) || (high !== null && volts > high));
  const range = low !== null && high !== null && high > low;
  const X = (v) => 16 + 298 * Math.min(1, Math.max(0, (v - low + 25) / (high - low + 50)));
  return html`<rect class="ups-box" x="0" y="${y - 35}" width="330" height="70" rx="12"/><text x="16" y="${y - 9}" class="ups-m s13">${several ? t('ups.phase', { n: p.phase }) : t('ups.input')}</text>
    <text x="16" y="${y + 14}" class="ups-t s21${out ? ' bad' : ''}">${known(volts, 'V')}</text>
    <text x="314" y="${y + 13}" class="ups-t s14 end">${facts([known(p.current_a, 'A', 1), known(p.power_w, 'W'), known(p.frequency_hz, 'Hz', 1)])}</text>
    ${range ? html`<rect class="ups-rail" x="16" y="${y + 23}" width="298" height="4" rx="2"/><rect class="ups-range" x="${X(low)}" y="${y + 23}" width="${X(high) - X(low)}" height="4" rx="2"/>
      ${volts === null ? '' : html`<circle class="ups-mark${out ? ' bad' : ''}" cx="${X(volts)}" cy="${y + 25}" r="5"/>`}` : ''}${wire(`M336 ${y} H412`, on, 'ok')}`;
}

function outputPhase(p, y, several, on, tone) {
  const load = p.load_percent;
  const limit = p.load_limit || LOAD_LIMIT;
  return html`${wire(`M1028 ${y} H1104`, on, tone)}<rect class="ups-box" x="1110" y="${y - 35}" width="330" height="70" rx="12"/>
    <text x="1126" y="${y - 9}" class="ups-m s13">${several ? t('ups.phase', { n: p.phase }) : t('ups.output')}</text><text x="1126" y="${y + 14}" class="ups-t s21">${known(p.voltage_v, 'V')}</text>
    <text x="1424" y="${y - 9}" class="ups-t s14 end">${facts([known(p.current_a, 'A', 1), known(p.power_w, 'W')])}</text>
    ${load === null ? '' : html`<text x="1424" y="${y + 14}" class="ups-t s14 end strong">${t('ups.load_of', { percent: number(load) })}</text>
      <rect class="ups-rail" x="1126" y="${y + 22}" width="298" height="6" rx="3"/>${load > 0 ? html`<rect class="ups-load${load >= limit ? ' bad' : ''}" x="1126" y="${y + 22}" width="${2.98 * Math.min(100, load)}" height="6" rx="3"/>` : ''}
      <rect class="ups-limit" x="${1126 + 2.98 * limit}" y="${y + 19}" width="2" height="12"/>`}`;
}

const missing = (x, text) => html`<rect class="ups-box none" x="${x}" y="140" width="330" height="70" rx="12"/><text x="${x + 165}" y="180" class="ups-m s13 mid">${text}</text>`;

// The battery as ten bars, the last one filled in part, and its charge in figures over them.
function bars(percent) {
  if (percent === null) return '';
  return Array.from({ length: BARS }, (_, i) => {
    const full = Math.max(0, Math.min(1, percent / BARS - i));
    const x = 477 + i * 20.4;
    return html`<rect class="ups-cell" x="${x}" y="261" width="17.6" height="78" rx="3"/>${full > 0 ? html`<rect class="ups-cell-full" x="${x}" y="261" width="${(17.6 * full).toFixed(2)}" height="78" rx="3"/>` : ''}`;
  });
}

function battery(ups) {
  const b = ups.battery;
  const cell = (x, y, label, value, extra = '') => html`<text x="${x}" y="${y}" class="ups-g s12">${label}</text><text x="${x}" y="${y + 22}" class="ups-w s18 ${extra}">${value}</text>`;
  const limits = b.temperature_low !== null && b.temperature_high !== null ? t('ups.limits', { low: number(b.temperature_low), high: number(b.temperature_high) }) : '';
  return html`<g class="ups-battery level-${batteryLevel(ups)}"><rect class="ups-panel" x="454" y="218" width="532" height="146" rx="12"/><text x="470" y="241" class="ups-g s12 caps">${t('ups.battery')}</text>
    <rect class="ups-case" x="470" y="254" width="216" height="92" rx="10"/><rect class="ups-pole" x="688" y="282" width="9" height="36" rx="3"/>${bars(b.percent)}
    <rect class="ups-badge" x="534" y="281" width="88" height="38" rx="9"/><text x="578" y="308" class="ups-w s22 mid">${known(b.percent, '%')}</text>
    ${cell(712, 246, t('ups.runtime'), minutes(b.runtime_minutes))}${cell(856, 246, t(ups.brand === 'APC' ? 'ups.temperature_inside' : 'ups.temperature'), known(b.temperature_c, '°C', 1))}
    ${limits ? html`<text x="856" y="284" class="ups-g s11">${limits}</text>` : ''}
    ${cell(712, 306, t('ups.voltage'), known(b.voltage_v, 'V', 1))}${b.voltage_doubtful ? html`<text x="712" y="346" class="ups-warn s11">${t('ups.doubtful')}</text>` : ''}
    ${cell(856, 306, t('ups.battery_state_label'), code('ups_battery', b.state), `s15${b.state === 'ok' || b.state === 'unknown' ? '' : ' bad'}`)}</g>`;
}

export function upsDrawing(ups) {
  const input = ups.input.slice(0, 3);
  const output = ups.output.slice(0, 3);
  const { source } = ups;
  const tone = TONES[source] || 'idle';
  const mains = FED.includes(source);
  const powered = Boolean(TONES[source]);
  const lines = input.map((p) => live(p, source));
  const present = lines.length ? lines.some(Boolean) : mains || source === 'bypass';
  const [left, right] = [middle(input.length || 1), middle(output.length || 1)];
  const M = 136;   // height of the inner line
  const rail = (x, ys, name) => html`<path d="M${x} ${Math.min(M, ...ys)} V${Math.max(M, ...ys)}" class="ups-bus ${name}"/>`;
  const lamp = (x, name, on, kind) => html`${on ? html`<circle cx="${x}" cy="29" r="9" class="ups-halo ${kind}"/>` : ''}<circle cx="${x}" cy="29" r="5.5" class="ups-lamp ${on ? kind : ''}"/><text x="${x + 12}" y="33" class="${on ? 'ups-w' : 'ups-g'} s12 plain">${name}</text>`;
  const under = (count) => ({ 1: 232, 2: 272 }[count] || 314);
  const [watts, given] = [sum(ups.input, 'power_w'), sum(ups.output, 'power_w')];
  const frequency = output.length ? output[0].frequency_hz : null;
  const ranges = input.some((p) => p.voltage_low !== null && p.voltage_high !== null);
  const totalOut = [given === null ? '' : t('ups.total', { power: number(given) }), frequency === null ? '' : known(frequency, 'Hz', 1)].filter(Boolean).join('  ·  ');
  const brand = ups.brand || t('ups.one');
  const gradient = `ups-case-${ups.device_id}`;
  return html`<svg class="ups-svg${ups.reachable ? '' : ' old'}" viewBox="-4 0 1448 390" role="img" aria-label="${t('ups.drawing', { name: upsName(ups), state: upsState(ups).text })}">
    <defs><linearGradient id="${gradient}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#334155"/><stop offset="1" stop-color="#1e293b"/></linearGradient></defs>
    <text x="0" y="28" class="ups-m s12 caps">${t('ups.input_title')}</text>
    ${input.length ? input.map((p, i) => inputPhase(p, left[i], input.length > 1, lines[i])) : html`${missing(0, t('ups.not_read'))}${wire('M336 175 H412', present, 'ok')}`}
    <rect x="414" y="8" width="612" height="374" rx="14" fill="url(#${gradient})" class="ups-cabinet"/><rect x="414" y="8" width="612" height="40" rx="14" class="ups-top"/>
    <text x="434" y="34" class="ups-w s16">${brand.toUpperCase()}<tspan dx="10" class="ups-g s13 plain">${cut(ups.model, Math.max(6, 34 - Math.round(brand.length * 1.6)))}</tspan></text>
    ${lamp(770, t('ups.lamp.mains'), present, 'ok')}${lamp(858, t('ups.lamp.battery'), source === 'battery', 'battery')}${lamp(946, t('ups.lamp.bypass'), source === 'bypass', 'bypass')}
    ${rail(430, left, present ? 'ok' : 'idle')}${rail(1010, right, powered ? tone : 'idle')}
    ${wire(`M430 ${M} V${M - 26} Q430 78 446 78 H994 Q1010 78 1010 94 V${M}`, source === 'bypass', 'bypass', true)}<text x="446" y="70" class="ups-g s12">${t('ups.lamp.bypass')}</text>
    ${wire(`M430 ${M} H620`, mains, 'ok', true)}${wire('M720 218 V166', source === 'battery', 'battery', true)}${wire(`M820 ${M} H1010`, powered && source !== 'bypass', tone, true)}
    <rect x="620" y="106" width="200" height="60" rx="12" class="ups-source ${source === 'bypass' ? 'idle' : tone}"/><text x="720" y="127" class="ups-g s12 mid">${t('ups.fed_by')}</text>
    <text x="720" y="151" class="ups-from ${tone} s17 mid">${t(`ups.fed.${TONES[source] || ['off', 'other'].includes(source) ? source : 'unknown'}`)}</text>
    ${battery(ups)}
    <text x="1110" y="28" class="ups-m s12 caps">${t('ups.output_title')}</text>
    ${output.length ? output.map((p, i) => outputPhase(p, right[i], output.length > 1, powered, tone)) : html`${wire('M1028 175 H1104', powered, tone)}${missing(1110, t('ups.not_read'))}`}
    ${watts === null ? '' : html`<text x="0" y="${under(input.length)}" class="ups-t s14 strong">${t('ups.total', { power: number(watts) })}</text>`}
    ${ranges ? html`<text x="0" y="${under(input.length) + (watts === null ? 0 : 20)}" class="ups-m s12">${t('ups.range_key')}</text>` : ''}
    ${totalOut ? html`<text x="1110" y="${under(output.length)}" class="ups-t s14 strong">${totalOut}</text>` : ''}
    ${output.some((p) => p.load_percent !== null) ? html`<text x="1110" y="${under(output.length) + (totalOut ? 20 : 0)}" class="ups-m s12">${t('ups.limit_key', { percent: number(output[0].load_limit || LOAD_LIMIT) })}</text>` : ''}</svg>`;
}
