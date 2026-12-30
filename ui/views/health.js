// health.js - « Santé du réseau » (3.3): what to fix, what to improve and what LibreNMS does not read, each with what is seen,
// why it matters and how to improve it, then the same thing by switch. The page only advises: it sends nothing to a switch.
// micasama - GPL-3.0-or-later

import { html, render } from '../core/html.js';
import { t } from '../core/i18n.js';
import { load } from '../core/data.js';
import { number } from '../core/format.js';
import { link, replaceQuery } from '../core/router.js';
import { icon } from '../core/icons.js';
import { chip, empty, howDetected, makeSortable } from '../components/ui.js';
import { setHeader } from '../components/header.js';
import { ignoreButton, noteBadge } from '../components/alert-notes.js';
import { copy } from '../components/commands.js';
import { printReport } from '../components/export.js';
import { AREAS, GROUPS, LEVELS, ORDER, bySwitch, loadHealth, noteRead, say, title, weather } from '../core/network-health.js';
import { changesOf, commandOf, effortOf, placeNote, stateOf, stepText, stepsOf, unknownTexts, where } from '../components/health-steps.js';
import { healthReport } from '../components/health-print.js';

const TABS = ['network', 'switches'];
const WORDS = ['switch', 'port', 'mac', 'ip', 'vlan', 'loop', 'stp', 'root', 'lldp', 'snmp', 'community', 'duplex', 'syslog', 'edge'];
// Section of docs/DETECTION.md about a check; all the others are data LibreNMS does not read.
const DETECTION = { loop: 'boucles', unreachable: 'switch-injoignable', hardware: 'matériel-des-switchs', stp_changes: 'spanning-tree', stp_root: 'spanning-tree', port_errors: 'erreurs',
  unfollowed: 'switchs-non-suivis', port_outages: 'coupures-de-ports', stuck_slow: 'ports-lents-ou-chargés', half_duplex: 'ports-lents-ou-chargés' };
const ROWS = 200;   // places listed under a check
function places(check) {
  const rows = check.places.filter((p) => p.switch);
  if (!rows.length || check.code === 'stp_changes') return '';
  const line = (p) => html`<tr><td>${p.device_id && check.code !== 'ping_only' ? html`<a href="${link(['switch', p.device_id], p.port_id ? { port: p.port_id } : {})}">${p.switch}</a>` : p.switch}</td>
    ${p.port_id ? html`<td class="nowrap">${p.port}</td>` : ''}<td>${[p.description, p.detail].filter((x, i, all) => x && all.indexOf(x) === i).join(' · ')}</td><td class="num">${placeNote(check, p)}</td></tr>`;
  return html`<div class="checkup-places" tabindex="0"><table>${rows.slice(0, ROWS).map(line)}</table></div>${check.places_total > ROWS ? html`<p class="muted-text">${t('health.more', { count: check.places_total - ROWS })}</p>` : ''}`;
}

// The days of the spanning tree: SVG, no inline style.
function days({ days: list }) {
  const top = Math.max(1, ...list);
  const width = 100 / list.length;
  return html`<svg class="checkup-days" viewBox="0 0 100 40" preserveAspectRatio="none" role="img" aria-label="${t('health.days_label', { list: list.map((n) => number(n)).join(', ') })}">${list.map((n, i) => {
    const height = n ? Math.max(1, (38 * n) / top) : 0;
    return html`<rect x="${(i * width + 0.4).toFixed(2)}" y="${(40 - height).toFixed(2)}" width="${(width - 0.8).toFixed(2)}" height="${height.toFixed(2)}"/>`;
  })}</svg><div class="checkup-axis"><span>${t('health.days_ago', { count: list.length })}</span><span>${t('health.days_top', { count: number(top) })}</span><span>${t('health.yesterday')}</span></div>`;
}

function terminal(command) {
  return html`<div class="terminal"><div class="terminal-bar"><span>${command.where}</span><button type="button" data-copy="${command.text}">${t('commands.copy')}</button></div><pre>${command.text}</pre></div><small class="checkup-run">${t(`health.run.${command.run}`)}</small>`;
}

function body(check, health, switches) {
  const tree = check.code === 'stp_changes' && health.history;
  const stepLine = (n) => {
    const { lead, rest } = stepText(check, n);
    const command = commandOf(check, n, switches);
    const changes = changesOf(check, n);
    return html`<li><b>${lead}</b> ${rest}${command ? terminal(command) : ''}${changes ? html`<span class="checkup-changes">${t(`health.changes.${changes}`)}</span>` : ''}</li>`;
  };
  const effort = effortOf(check);
  return html`<div class="checkup-body"><p class="checkup-plain">${icon('bulb', 22)}<span><b>${t('health.plain')}</b> ${say(check, 'plain')}</span></p><div><h3>${t('health.seen')}</h3>${tree ? html`<p>${t('health.days_on')} <b>${tree.switch}</b></p>${days(tree)}` : ''}
      <p>${say(check, 'seen')}${tree && check.values.at_night ? ` ${t('health.at_night')}` : ''}</p>${places(check)}
      <h3>${t(check.group === 'missing' ? 'health.empty' : 'health.why')}</h3><p>${say(check, 'why')}</p></div>
    <div><h3>${t('health.how')}</h3><p class="checkup-effort effort-${effort}"><b>${t(`health.effort.${effort}`)}</b> ${t(`health.effort_note.${effort}`)}</p><ol>${stepsOf(check).map(stepLine)}</ol><p class="checkup-done"><b>${t('health.done')}</b> ${say(check, 'done')}</p><p>${howDetected(DETECTION[check.code] || 'données-qui-manquent')}</p></div></div>`;
}

function item(check, health, switches, open) {
  return html`<article class="checkup-item level-${LEVELS[check.group]}${open ? ' open' : ''}" data-check="${check.code}">
    <div class="checkup-line"><button type="button" class="checkup-open" data-open="${check.code}" aria-expanded="${String(open)}"><b>${title(check)}</b><small>${say(check, 'detail')}</small></button>
      <span class="checkup-where">${where(check, health)}</span>${ignoreButton(health.network, check.code)}<span class="checkup-chevron">${icon('chevron', 17)}</span></div>
    ${open ? body(check, health, switches) : ''}</article>`;
}

// Sun, cloud, drops or lightning: one drawing, its parts shown by the class of the weather.
function sky(kind, first) {
  return html`<section class="checkup-sky sky-${kind}"><svg viewBox="0 0 96 72" aria-hidden="true"><g class="part-sun"><circle cx="36" cy="28" r="13"/><path d="M36 4v6M36 46v6M12 28h6M54 28h6M19 11l4 4M49 41l4 4M19 45l4-4M49 15l4-4"/></g>
      <path class="part-cloud" d="M34 54a12 12 0 0 1 1-24 17 17 0 0 1 32-3 14 14 0 0 1 3 27z"/><path class="part-rain" d="M40 59l-3 8M52 59l-3 8M64 59l-3 8"/><path class="part-bolt" d="M55 38l-9 15h7l-3 14 12-18h-7l4-11z"/></svg>
    <div><b>${t(`health.weather.${kind}`)}</b><p>${t(`health.weather_text.${kind}`)}</p>${first ? html`<p>${t('health.begin')} <button type="button" data-first="${first.code}">${title(first)}</button></p>` : ''}</div></section>`;
}

function networkTab(health, switches, open) {
  const box = (level, count, name, note) => html`<div class="level-${level}"><b>${count}</b><span>${t(`health.count.${name}`, { count })}</span><small>${note}</small></div>`;
  const groups = GROUPS.filter((g) => health.groups[g].length);
  const { ignored } = health.network;
  const unknown = unknownTexts(health);
  return html`${sky(weather(health), groups.length ? health.groups[groups[0]][0] : null)}<div class="checkup-counts">${GROUPS.map((g) => box(LEVELS[g], health.groups[g].length, g, t(`health.count_note.${g}`)))}
      ${box('ok', health.ok.length, 'ok', health.unknown.length ? t('health.count_unknown', { count: health.unknown.length }) : t('health.count_note.ok'))}</div>
    ${groups.map((g) => html`<section class="checkup-group"><h2>${t(`health.group.${g}`)} <small>${t(`health.group_note.${g}`)}</small></h2>${health.groups[g].map((c) => item(c, health, switches, open.has(c.code)))}</section>`)}
    ${ignored.length ? html`<p class="checkup-ignored">${noteBadge(health.network)} ${t('health.ignored', { count: ignored.length })}</p>` : ''}
    <section class="checkup-group"><h2>${t('health.group.ok')} <small>${t('health.count_checks', { count: health.ok.length })}</small></h2><div class="card">
      <ul class="checkup-ok">${health.ok.map((c) => html`<li>${say(c, 'ok')}</li>`)}</ul>${unknown.length ? html`<div class="checkup-unknown"><b>${t('health.unknown')}</b><ul>${unknown.map((x) => html`<li>${x}</li>`)}</ul></div>` : ''}</div></section>
    <details class="card checkup-words"><summary>${icon('bulb', 17)} ${t('health.words.title')}</summary><dl>${WORDS.map((w) => html`<div><dt>${t(`health.words.${w}.name`)}</dt><dd>${t(`health.words.${w}.text`)}</dd></div>`)}</dl></details>`;
}

const CELL_LEVEL = { ok: 'ok', seen: 'warning', unread: 'none', ...LEVELS };
const STATE_CHIP = { silent: 'critical', fix: 'critical', improve: 'warning', missing: 'info', ok: 'ok', partly: 'ok', unread: 'muted' };

function switchesTab(health, doc) {
  const entity = new Map(doc.entities.map((e) => [e.id, e.name]));
  const rows = bySwitch(health, doc);
  const cell = ({ state, texts }) => html`<td class="level-${CELL_LEVEL[state]}" data-value="${['fix', 'improve', 'seen', 'missing', 'unread', 'ok'].indexOf(state)}">${state === 'unread' ? html`<span class="checkup-quiet">${t('health.unread')}</span>`
    : html`<i class="checkup-dot"></i>${texts.length ? texts.join(', ') : html`<span class="checkup-quiet">${t('health.in_order')}</span>`}`}</td>`;
  return html`<section class="card"><div class="checkup-scroll" tabindex="0"><table class="detail-table checkup-table"><thead><tr><th data-sort="text">${t('health.col.switch')}</th><th data-sort="number">${t('health.col.health')}</th>
      ${AREAS.map((a) => html`<th data-sort="number">${t(`health.col.${a}`)}</th>`)}<th>${t('health.col.first')}</th></tr></thead><tbody>
    ${rows.map((r, i) => html`<tr><td data-value="${r.sw.name}"><a href="${link(['switch', r.sw.device_id])}"><b>${r.sw.name}</b></a><small>${[r.sw.model, entity.get(r.sw.entity)].filter(Boolean).join(' · ')}</small></td>
      <td data-value="${i}">${chip(STATE_CHIP[stateOf(r)], t(`health.state.${stateOf(r)}`))}</td>${AREAS.map((a) => cell(r.cells[a]))}<td class="checkup-first">${r.first}</td></tr>`)}
    </tbody></table></div><p class="muted-text">${t('health.table_note')}</p></section>`;
}

export async function show(main, route) {
  const doc = await load('switches');
  const health = await loadHealth(doc);
  setHeader({ title: t('health.title'), subtitle: t('health.subtitle', { count: doc.switches.length }), back: true });
  if (!health) {
    render(main, html`<section class="card">${empty(t('health.none'))}</section>`);
    return;
  }
  noteRead();   // the note of the home page has done its work
  let tab = route.query.get('tab') === 'switches' ? 'switches' : 'network';
  const asked = route.query.get('open');
  const all = GROUPS.flatMap((g) => health.groups[g]);
  // the first one is open: it shows what is behind a line
  const open = new Set(asked === null ? all.slice(0, 1).map((c) => c.code) : asked.split(',').filter((c) => c in ORDER));
  const draw = () => {
    render(main, html`<div class="checkup-top"><div class="checkup-tabs" role="tablist" aria-label="${t('health.title')}">${TABS.map((x) => html`<button type="button" role="tab" data-tab="${x}" aria-selected="${String(x === tab)}">${t(`health.tab.${x}`)}</button>`)}</div>
      <button type="button" class="button ghost" data-print>${icon('download', 15)}<span>${t('health.print')}</span></button></div>
      <div role="tabpanel">${tab === 'network' ? networkTab(health, doc.switches, open) : switchesTab(health, doc)}</div>`);
  };
  const remember = () => replaceQuery({ tab: tab === 'network' ? '' : tab, open: open.size ? [...open].join(',') : 'none' });
  draw();
  makeSortable(main);
  main.addEventListener('click', (event) => {
    const chosen = event.target.closest('[data-tab]');
    const copied = event.target.closest('.terminal [data-copy]');
    const line = event.target.closest('.checkup-line');
    if (chosen) {
      tab = chosen.dataset.tab;
      draw();
      main.querySelector(`[data-tab="${tab}"]`).focus();
      remember();
    } else if (copied) copy(copied.dataset.copy, copied);
    else if (event.target.closest('[data-print]')) printReport(healthReport(health, doc), t('health.title'));
    else if (event.target.closest('[data-first]')) {
      const { first } = event.target.closest('[data-first]').dataset;
      open.add(first);
      draw();
      remember();
      const button = main.querySelector(`[data-open="${first}"]`);
      button.focus({ preventScroll: true });
      button.closest('.checkup-item').scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    } else if (line && !event.target.closest('[data-alert-ignore]')) {
      const { check } = line.closest('[data-check]').dataset;
      if (!open.delete(check)) open.add(check);
      draw();
      main.querySelector(`[data-open="${check}"]`).focus({ preventScroll: true });
      remember();
    }
  });
}
