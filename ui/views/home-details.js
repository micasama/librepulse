// home-details.js - detail that opens under a tile of the home page, laid out as in 2.10.1: a title with its count,
// a help line, a summary of chips, then aligned rows (switch, port, what is plugged, a lead to the cause) that open
// the switch on the port; quiet rows (« rien à faire ») stay folded under the table.
// micasama - GPL-3.0-or-later

import { html } from '../core/html.js';
import { t, code, hasKey } from '../core/i18n.js';
import { link } from '../core/router.js';
import { number, compare, portRanges } from '../core/format.js';
import { pref } from '../core/prefs.js';
import { icon, tileIcon } from '../core/icons.js';
import { chip, howDetected, deviceBadge, deviceName, proofLevel, unit, verdictButtons, deskButtons, ignorePortsButton } from '../components/ui.js';
import { outageToWatch, outageWatchCount, OUTAGE_THRESHOLDS } from '../components/faceplate.js';
import { broadcast, followLink, loopLink, loopNotes, loopTodo, loopsToSee, restlessTrees, startedAt } from '../core/loops.js';
import { treeAlert } from '../components/tree-alert.js';
import { collect, suspicion } from './findings.js';
import { isIgnored, powerWanted, wantedSwitches, wantedModels, slowVerdict, deskSwitches, ignoredPorts, isPortIgnored } from '../core/choices.js';
import { canWrite } from '../core/api.js';
import { upsBody } from './ups-list.js';
import { followedLink } from '../core/equipment.js';
import { devicesOf } from '../core/inventory.js';

// An SFP cage with a copper module is no more an optical port than a socket.
const onFibre = (f) => Boolean(f.medium) && f.medium !== 'rj45' && !f.copper_module;

export const freeDays = () => (pref('free_days') === 90 ? 90 : 30);

// ---- helpers shared by the details

const now = () => Date.now() / 1000;
// « 5 min », « 3 h », « 2 j » (2.10.1)
function age(seconds) {
  if (seconds === null || seconds === undefined || seconds < 0) return '';
  if (seconds < 90) return t('home.age.now');
  if (seconds < 3600) return t('home.age.minutes', { n: Math.round(seconds / 60) });
  if (seconds < 86400) return t('home.age.hours', { n: Math.round(seconds / 3600) });
  return t('home.age.days', { n: Math.round(seconds / 86400) });
}
const ago = (at) => (at ? (now() - at < 90 ? t('home.age.now') : t('home.age.ago', { age: age(now() - at) })) : '—');
const speedShort = (bps) => (!bps ? '—' : bps >= 1e9 ? `${number(bps / 1e9, 1)}G` : `${number(bps / 1e6, 0)}M`);

function entityName(doc, sw) {
  const e = doc.entities.find((x) => x.id === sw.entity);
  return e ? e.name : '';
}

function switchCell(doc, sw) {
  return html`<td><a href="${link(['switch', sw.device_id])}"><b>${sw.name}</b></a><small class="sub">${entityName(doc, sw)}</small></td>`;
}

const portLink = (sw, f, mark = '') => link(['switch', sw.device_id], { port: f.port_id, mark });
const portCell = (f) => html`<td><b class="port-name">${f.port}</b></td>`;
// « Branché sur »: the neighbour, else the description; the description under the neighbour
const pluggedCell = (f) => html`<td>${f.connected_to || f.description || '—'}${f.connected_to && f.description ? html`<small class="sub">${f.description}</small>` : ''}</td>`;
const go = html`<td class="go">→</td>`;

function row(href, level, cells) {
  return html`<tr data-href="${href}" tabindex="0" class="${level ? `row-${level}` : ''}">${cells}${go}</tr>`;
}

// total: when the list is longer than the rows shown, said under the table.
function table(head, rows, total = 0) {
  return html`<div class="detail-scroll"><table class="detail-table"><thead><tr>${head.map(([text, cls]) => html`<th class="${cls || ''}">${text}</th>`)}<th></th></tr></thead>
    <tbody>${rows}</tbody></table></div>${total > rows.length ? html`<p class="note">${t('home.first_rows', { shown: rows.length, count: total })}</p>` : ''}`;
}

function folded(summary, note, head, rows, total = 0) {
  return html`<details class="detail-more"><summary>${summary}</summary>${note ? html`<p class="detail-note">${note}</p>` : ''}${table(head, rows, total)}</details>`;
}

const summaryLine = (chips, legend) => html`<div class="detail-summary">${chips}${legend ? html`<span class="detail-legend">${legend}</span>` : ''}</div>`;
const nothing = (text) => html`<div class="muted-text">${text}</div>`;

// One line per switch (unreachable, lost neighbours, free ports): name, second word, small text, value and arrow.
function lines(items) {
  return items.length ? html`${items.slice(0, 200).map((l, i) => html`<a class="detail-line delay-${Math.min(i, 15)}" href="${l.href}"><b>${l.name}</b><span>${l.second}</span>
    <small>${l.small}</small><span class="detail-value">${l.value} →</span></a>`)}${items.length > 200 ? html`<p class="note">${t('home.first_rows', { shown: 200, count: items.length })}</p>` : ''}` : nothing(t('home.nothing'));
}

// ---- loops and broadcast storms (3.1): where to unplug first, then the links that only carry the storm

const LOOP_CHIPS = { probable: 'critical', possible: 'warning', held: 'muted' };

function loopRow(x) {
  const ended = x.state === 'ended';
  const level = ended ? 'muted' : LOOP_CHIPS[x.level];
  const flaps = x.forward_transitions_24h ? t('home.loops.transitions', { count: x.forward_transitions_24h }) : '';
  const notes = loopNotes(x);
  const time = ended ? t('home.loops.over', { from: startedAt(x.since), to: startedAt(x.ended_at) }) : x.since ? `${t('loops.since')} ${startedAt(x.since)}` : '';
  return row(followLink(x), level, html`<td><a href="${followLink(x)}"><b>${x.switch}</b></a><small class="sub">${x.port_id ? `${t('loops.port', { port: x.port })}${x.description ? ` · ${x.description}` : ''}` : t('home.loops.port_unknown')}</small></td>
    <td>${x.connected_to || (x.desk_switch ? t('home.loops.desk') : '—')}${x.mac_count ? html`<small class="sub">${t('home.loops.macs', { count: x.mac_count })}</small>` : ''}</td>
    <td class="num nowrap">${x.broadcast_per_second ? chip(level, broadcast(x.broadcast_per_second)) : '—'}${x.usual_broadcast_per_second !== null ? html`<small class="sub">${t('loops.usual', { rate: number(x.usual_broadcast_per_second, 0) })}</small>` : ''}</td>
    <td>${x.topology_changes_1h ? t('loops.topology', { count: x.topology_changes_1h }) : '—'}${flaps ? html`<small class="sub">${flaps}</small>` : ''}</td>
    <td>${x.stranger ? html`${t(`home.loops.role.${x.stranger.role}`)}<small class="sub">${x.stranger.name}</small>` : '—'}</td>
    <td class="nowrap">${chip(level, t(ended ? 'home.loops.ended' : `home.loops.chip.${x.level}`))}${time ? html`<small class="sub">${time}</small>` : ''}</td>
    <td class="lead">${ended ? t('home.loops.ended_lead') : loopTodo(x)}${notes.length ? html`<small class="sub">${notes.join(' · ')}</small>` : ''}</td>`);
}

function transitRow(x) {
  return row(loopLink(x), 'muted', html`<td><a href="${loopLink(x)}"><b>${x.switch}</b></a><small class="sub">${x.port}${x.to ? ` → ${x.to}` : ''}</small></td>
    <td>${t('home.loops.link')}</td><td class="num nowrap">${broadcast(x.broadcast_per_second)}</td><td>—</td><td>—</td>
    <td>${chip('muted', t('home.loops.transit'))}</td><td class="lead">${t('home.loops.transit_lead')}</td>`);
}

function loopsBody(doc) {
  const seen = loopsToSee(doc);
  const list = doc ? doc.loops : [];
  const held = list.filter((x) => x.state === 'active' && x.level === 'held');
  const ended = list.filter((x) => x.state === 'ended');
  const count = (level) => seen.filter((x) => x.level === level).length;
  const head = [[t('home.loops.where')], [t('home.loops.behind')], [t('home.loops.broadcast'), 'num'], [t('home.loops.stp')], [t('home.loops.addresses')], [t('home.col.hint')], [t('home.col.lead')]];
  const rows = [...seen.map(loopRow), ...(doc ? doc.transit : []).map(transitRow), ...ended.map(loopRow), ...held.map(loopRow)];
  const chips = html`${['probable', 'possible'].map((level) => (count(level) ? chip(LOOP_CHIPS[level], t(`home.loops.count.${level}`, { count: count(level) })) : ''))}
    ${held.length ? chip('muted', t('home.loops.count.held', { count: held.length })) : ''}${ended.length ? chip('muted', t('home.loops.count.ended', { count: ended.length })) : ''}
    ${seen.length ? '' : chip('ok', t('home.loops.none'))}`;
  return {
    count: seen.length,
    body: html`${summaryLine(chips, doc ? t('home.loops.legend', { rate: broadcast(doc.threshold_per_second) }) : '')}
      ${doc && !doc.ports_counted ? html`<p class="note">${t('home.loops.uncounted')}</p>` : ''}${rows.length ? table(head, rows.slice(0, 200), rows.length) : ''}`,
  };
}

// Signals of the spanning tree: apart from the loops, since they are not one.
function treeBody(doc, switches) {
  const trees = restlessTrees(doc);
  return { count: trees.length ? number(trees[0].changes_24h) : 0, body: trees.length ? html`${trees.map((x) => treeAlert(x, switches))}` : summaryLine(chip('ok', t('home.nothing')), '') };
}

// ---- errors

export function errorLevel(f) {
  const r = f.error_ratio_percent;
  if (r !== null && r !== undefined) return r >= 1 ? 'critical' : r >= 0.05 ? 'warning' : 'muted';
  return f.errors_per_second >= 100 ? 'critical' : f.errors_per_second >= 5 ? 'warning' : 'muted';
}

function errorLead(f) {
  if (f.duplex === 'half') return t('home.lead.error_half_duplex');
  if (onFibre(f)) {
    return t('home.lead.error_optical') + (f.optical_dbm !== null && f.optical_dbm !== undefined ? ` (${number(f.optical_dbm, 1)} dBm)` : '');
  }
  const input = f.in_per_second ?? f.errors_per_second;
  const output = f.out_per_second ?? 0;
  if (input > 3 * output) return t('home.lead.error_in');
  if (output > 3 * input) return t('home.lead.error_out');
  return t('home.lead.error_other');
}

function errorsBody(doc) {
  const rank = { critical: 0, warning: 1, muted: 2 };
  const active = collect(doc, 'errors').map((r) => ({ ...r, level: errorLevel(r.f) }))
    .sort((a, b) => rank[a.level] - rank[b.level] || (b.f.error_ratio_percent ?? -1) - (a.f.error_ratio_percent ?? -1) || b.f.errors_per_second - a.f.errors_per_second);
  const stale = collect(doc, 'stale_errors').sort((a, b) => b.f.errors_per_second - a.f.errors_per_second);
  const count = (level) => active.filter((r) => r.level === level).length;
  const strength = { critical: 'strong', warning: 'medium', muted: 'weak' };
  const chips = ['critical', 'warning', 'muted'].map((level) => (count(level) ? chip(level, t(`home.errors.${strength[level]}`, { count: count(level) })) : ''));
  const head = [[t('common.switch')], [t('common.port')], [t('home.col.plugged')], [t('home.col.errors'), 'num'], [t('home.col.ratio'), 'num'], [t('home.col.link')], [t('home.col.lead')]];
  const rows = active.slice(0, 200).map(({ sw, f, level }) => row(portLink(sw, f, 'er'), level, html`${switchCell(doc, sw)}${portCell(f)}${pluggedCell(f)}
    <td class="num"><b>${number(f.errors_per_second, f.errors_per_second < 10 ? 2 : 0)} err/s</b><small class="sub">${t('home.errors.in_out', { in: number(f.in_per_second ?? f.errors_per_second, 2), out: number(f.out_per_second ?? 0, 2) })}</small></td>
    <td class="num">${f.error_ratio_percent !== null && f.error_ratio_percent !== undefined ? chip(level, `${number(f.error_ratio_percent, f.error_ratio_percent < 0.1 ? 3 : 2)} %`) : chip(level, t(`home.errors.${strength[level]}_word`))}</td>
    <td class="nowrap">${speedShort(f.speed_bps)}${f.duplex ? html`<small class="sub">${code('duplex', f.duplex)}</small>` : ''}</td>
    <td class="lead">${errorLead(f)}</td>`));
  const staleHead = [[t('common.switch')], [t('common.port')], [t('home.col.plugged')], [t('home.col.last_value'), 'num'], [t('home.col.down_since')]];
  const staleRows = stale.slice(0, 200).map(({ sw, f }) => row(portLink(sw, f), '', html`${switchCell(doc, sw)}${portCell(f)}<td>${f.connected_to || f.description || '—'}</td>
    <td class="num">${number(f.errors_per_second, 0)} err/s</td><td>${f.status_changed_at ? age(now() - f.status_changed_at) : '—'}</td>`));
  return {
    count: active.length,
    body: html`${summaryLine(html`${chips}${active.length ? '' : chip('ok', t('home.errors.none'))}`, t('home.errors.legend'))}
      ${active.length ? table(head, rows, active.length) : ''}
      ${stale.length ? folded(t('home.errors.stale', { count: stale.length }), t('home.errors.stale_note'), staleHead, staleRows, stale.length) : ''}`,
  };
}

// ---- outages

function outageReasons(f, threshold) {
  const reasons = [];
  const w = f.watch;
  if (w && w.reason === 'uplink') reasons.push(t('home.lead.outage_uplink', { name: w.detail || '' }));
  else if (w && w.reason === 'access_point') reasons.push(t('home.lead.outage_access_point', { name: w.detail || '' }));
  else if (w && ['optical', 'copper_module'].includes(w.reason)) reasons.push(t(`home.lead.outage_${w.reason}`));
  else if (w && w.reason === 'high_speed') reasons.push(t('home.lead.outage_high_speed'));
  else if (w && w.reason === 'flagged') reasons.push(t('home.lead.outage_flagged', { word: w.detail || '' }));
  if (f.outages_24h >= threshold) reasons.push(t('home.lead.outage_often', { count: f.outages_24h, threshold }));
  return reasons.length ? reasons : [t('home.lead.outage_desk')];
}

// Ports ignored on the switches of the page, with the button to report them again; found here even without any outage.
function ignoredPortsList(doc) {
  const rows = ignoredPorts().map((p) => ({ p, sw: doc.switches.find((s) => s.device_id === p.device_id) })).filter(({ sw }) => sw).map(({ p, sw }) => {
    const f = sw.findings.find((x) => x.kind === 'outages' && x.port_id === p.port_id) || { ...p, outages_24h: 0 };
    return row(portLink(sw, f), '', html`${switchCell(doc, sw)}${portCell(f)}${pluggedCell(f)}<td class="num">${chip('muted', String(f.outages_24h))}</td>
      <td class="nowrap">${ago(f.last_outage_at)}</td><td class="nowrap">${ignorePortsButton(sw.device_id, [f], true)}</td>`);
  });
  const head = [[t('common.switch')], [t('common.port')], [t('home.col.plugged')], [t('home.col.outages'), 'num'], [t('home.col.last')], [t('home.col.verdict')]];
  return { count: rows.length, list: rows.length ? folded(t('ignored_ports.count', { count: rows.length }), t('ignored_ports.note'), head, rows) : '' };
}

function outagesBody(doc) {
  const threshold = outageWatchCount();
  const all = collect(doc, 'outages').filter((r) => !isPortIgnored(r.f)).map((r) => ({ ...r, watched: outageToWatch(r.f), down: r.f.oper_status !== 'up' }));
  const watched = all.filter((r) => r.watched)
    .sort((a, b) => (b.down && Boolean(b.f.watch)) - (a.down && Boolean(a.f.watch)) || Boolean(b.f.watch) - Boolean(a.f.watch) || b.f.outages_24h - a.f.outages_24h);
  const quiet = all.filter((r) => !r.watched).sort((a, b) => b.f.outages_24h - a.f.outages_24h);
  const stillDown = watched.filter((r) => r.down).length;
  const head = [[t('common.switch')], [t('common.port')], [t('home.col.plugged')], [t('home.col.why')], [t('home.col.outages'), 'num'], [t('home.col.last')], [t('home.col.now')], [t('home.col.verdict')]];
  const ignored = ignoredPortsList(doc);
  const line = ({ sw, f, watched: w, down }) => {
    const since = f.status_changed_at ? age(now() - f.status_changed_at) : '';
    return row(portLink(sw, f, w ? 'cp' : ''), w && down ? 'critical' : w ? 'warning' : '', html`${switchCell(doc, sw)}${portCell(f)}${pluggedCell(f)}
      <td class="lead">${outageReasons(f, threshold).map((r, i) => html`${i ? html`<br>` : ''}${r}`)}</td>
      <td class="num">${chip(w ? 'warning' : 'muted', String(f.outages_24h))}</td><td class="nowrap">${ago(f.last_outage_at)}</td>
      <td class="nowrap">${down ? chip('critical', since ? t('home.outage.down_since', { age: since }) : t('home.outage.down'))
    : chip('ok', since ? t('home.outage.up_since', { age: since }) : t('home.outage.up'))}</td>
      <td class="nowrap">${w ? ignorePortsButton(sw.device_id, [f], false) : ''}</td>`);
  };
  return {
    count: all.length,
    body: html`${summaryLine(html`${watched.length ? chip('warning', t('home.outage.to_watch', { count: watched.length })) : chip('ok', t('home.outage.none'))}
        ${stillDown ? chip('critical', t('home.outage.still_down', { count: stillDown })) : ''}${quiet.length ? chip('muted', t('home.outage.quiet', { count: quiet.length })) : ''}${ignored.count ? chip('muted', t('ignored_ports.count', { count: ignored.count })) : ''}`,
      t('home.outage.legend', { threshold }))}
      ${watched.length ? table(head, watched.slice(0, 200).map(line), watched.length) : ''}
      ${quiet.length ? folded(t('home.outage.quiet_more', { count: quiet.length, threshold }), '', head, quiet.slice(0, 300).map(line), quiet.length) : ''}
      ${ignored.list}`,
  };
}

// ---- free ports, one line per switch

export function freeFindings(doc, days = freeDays()) {
  return collect(doc, 'unused').filter(({ f }) => f.idle_days >= days);
}

// « GE1/0/ 4–13, 15 · XGE1/0/ 3 »
const ranges = (list) => portRanges(list.map((f) => f.port)).map(({ prefix, text }, i) => html`${i ? ' · ' : ''}<span class="port-range">${prefix ? html`<i>${prefix}</i>${text ? ' ' : ''}` : ''}${text}</span>`);
// The ports that were already up, then the ones never seen up.
function portList(list) {
  const seen = list.filter((f) => !f.never_up);
  const never = list.filter((f) => f.never_up);
  return html`${ranges(seen)}${seen.length && never.length ? html`<br>` : ''}${never.length ? html`<em>${t('home.free_never')}</em> ${ranges(never)}` : ''}`;
}

function freeBody(doc, entityOrder) {
  const days = freeDays();
  const bySwitch = new Map();
  for (const { sw, f } of freeFindings(doc, days)) {
    if (!bySwitch.has(sw)) bySwitch.set(sw, []);
    bySwitch.get(sw).push(f);
  }
  const perEntity = new Map();
  for (const [sw, list] of bySwitch) perEntity.set(sw.entity, (perEntity.get(sw.entity) || 0) + list.length);
  const order = entityOrder([...doc.entities.map((e) => e.id), ...perEntity.keys()].filter((v, i, a) => a.indexOf(v) === i));
  const rank = (sw) => order.indexOf(sw.entity);
  const items = [...bySwitch].sort(([a, la], [b, lb]) => rank(a) - rank(b) || lb.length - la.length).map(([sw, list]) => ({
    href: link(['switch', sw.device_id], { mark: 'free' }), name: sw.name, second: entityName(doc, sw),
    small: portList(list),
    value: chip('free', t('home.free', { count: list.length })),
  }));
  const names = new Map(doc.entities.map((e) => [e.id, e.name]));
  const total = [...bySwitch.values()].reduce((n, list) => n + list.length, 0);
  return {
    count: t('home.free_detail_count', { ports: total, switches: items.length }),
    body: html`<div class="detail-summary">${order.filter((e) => perEntity.get(e)).map((e) => chip('free', `${names.get(e) || t('home.other_entity')} : ${perEntity.get(e)}`))}</div>${lines(items)}`,
  };
}

// ---- unreachable switches, lost neighbours

function unreachableBody(doc) {
  // an ignored switch (test, out of service) stays listed, last, with the button to alert again (2.10.1)
  const items = doc.switches.filter((s) => !s.reachable).sort((a, b) => isIgnored(a) - isIgnored(b)).map((s) => ({
    href: link(['switch', s.device_id]), name: s.name, second: s.hostname, small: [s.model, s.location].filter(Boolean).join(' · '),
    value: html`${isIgnored(s) ? chip('muted', t('home.ignored')) : chip('critical', t('switch.unreachable'))}
      <button type="button" class="detail-button" data-ignore="${s.device_id}">${isIgnored(s) ? t('home.alert_again') : t('home.ignore')}</button>`,
  }));
  return { count: items.length, body: lines(items) };
}

function lostNeighboursBody(doc) {
  const items = doc.switches.filter((s) => s.lost_neighbours > 0).map((s) => ({ href: link(['switch', s.device_id]), name: s.name, second: s.hostname,
    small: s.model || '', value: chip('warning', t('home.lost_neighbours_chip', { count: s.lost_neighbours })) }));
  return { count: items.length, body: lines(items) };
}

// ---- component health

export function healthWord(c) {
  if (c.state === 'info') return code('health_state', 'info');
  if (c.state === 'warning') return code('health_state', 'warning');
  const word = `home.health.down_${c.category}`;
  return hasKey(word) ? t(word) : code('health_state', 'critical');
}

function healthAdvice(c) {
  if (c.state === 'info') return t('home.health.single_power_advice');
  const key = `switch.health.advice.${c.category}${c.category === 'processor' && c.state !== 'critical' ? '_warning' : ''}`;
  return hasKey(key) ? t(key) : t('switch.health.advice.other');
}

const healthValue = (c) => (c.value !== null && c.value !== undefined ? `${number(c.value, 1)}${c.unit ? ` ${unit(c.unit)}` : ''}` : c.text || '—');

function healthBody(doc) {
  const followed = doc.switches.filter((s) => s.health.state);
  const reminder = (s) => s.health.info > 0 && !powerWanted(s);
  const listed = followed.filter((s) => s.health.state !== 'ok' || reminder(s))
    .sort((a, b) => b.health.critical - a.health.critical || b.health.warning - a.health.warning || b.health.info - a.health.info);
  const down = listed.filter((s) => s.health.state === 'critical').length;
  const warn = listed.filter((s) => s.health.state === 'warning').length;
  const info = listed.filter(reminder).length;
  const without = doc.switches.length - followed.length;
  const level = { critical: 'critical', warning: 'warning', info: 'info' };
  // « C'est voulu » / « Tout le modèle » on a reminder: only the reminder goes, a real failure stays (2.10.1)
  const wantButtons = (sw) => html`<span class="detail-buttons"><button type="button" class="detail-button" data-power-switch="${sw.device_id}">${t('home.health.wanted')}</button>
    ${sw.model ? html`<button type="button" class="detail-button" data-power-model="${sw.model}" title="${t('home.health.whole_model_help', { model: sw.model })}">${t('home.health.whole_model')}</button>` : ''}</span>`;
  const rows = listed.flatMap((sw) => sw.health_issues.filter((c) => level[c.state] && (c.state !== 'info' || !powerWanted(sw))).map((c) => row(link(['switch', sw.device_id]), level[c.state],
    html`${switchCell(doc, sw)}<td><b>${code('health_category', c.category)}</b><small class="sub">${c.name}</small></td>
      <td>${chip(level[c.state], healthWord(c))}</td><td class="num">${healthValue(c)}</td><td class="lead">${healthAdvice(c)}${c.state === 'info' ? wantButtons(sw) : ''}</td>`)));
  const reminders = listed.filter(reminder);
  const validated = doc.switches.filter((s) => s.health.info > 0 && powerWanted(s));
  const own = validated.filter((s) => wantedSwitches().includes(s.device_id));
  const banner = reminders.length ? html`<div class="detail-notice">${icon('status', 14)}<span>${t('home.health.single_power_notice')}</span>
    <button type="button" class="detail-button" data-power-all="${reminders.map((s) => s.device_id).join(',')}">${t('home.health.validate_all', { count: reminders.length })}</button></div>` : '';
  const kept = validated.length || wantedModels().length ? html`<details class="detail-more"><summary>${t('home.health.validated', { count: validated.length })}</summary>
    <div class="detail-chips">${wantedModels().map((m) => html`<span class="chip muted">${t('home.health.model', { model: m })} <button type="button" class="detail-button" data-power-model-off="${m}">${t('home.health.watch_again')}</button></span>`)}
      ${own.map((s) => html`<span class="chip muted">${s.name} <button type="button" class="detail-button" data-power-switch-off="${s.device_id}">${t('home.health.watch_again')}</button></span>`)}</div></details>` : '';
  const head = [[t('common.switch')], [t('home.col.component')], [t('home.col.state')], [t('home.col.value'), 'num'], [t('home.col.todo')]];
  return {
    count: listed.length,
    body: html`${summaryLine(html`${down ? chip('critical', t('home.health.down', { count: down })) : chip('ok', t('home.health.none_down'))}
        ${warn ? chip('warning', t('home.health.to_watch', { count: warn })) : ''}${info ? chip('info', t('home.health.single_power', { count: info })) : ''}`,
      `${t('home.health.followed', { count: followed.length })}${without ? t('home.health.without', { count: without }) : ''}`)}
      ${banner}${rows.length ? table(head, rows) : ''}${kept}`,
  };
}

// ---- desk switches, and the other switches LibreNMS does not follow

const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1);

function deskBody(doc) {
  const { check, confirmed, rejected } = deskSwitches(doc);
  const head = [[t('common.switch')], [t('home.col.location')], [t('common.port')], [t('home.col.socket')], [t('home.col.devices'), 'num'], [t('home.col.hint')], [t('home.col.verdict')]];
  const line = (level) => ({ sw, f }) => row(portLink(sw, f), level, html`${switchCell(doc, sw)}<td>${sw.location || '—'}</td>${portCell(f)}<td>${f.description || '—'}</td>
    <td class="num">${f.mac_count || '—'}</td><td class="lead">${[capital(code('desk_switch_level', f.level)), suspicion(f)].filter(Boolean).join(' · ')}</td>
    <td class="nowrap">${deskButtons(sw.device_id, f)}</td>`);
  const rows = [...check.map(line('warning')), ...confirmed.map(line(''))];
  return {
    count: rows.length,
    body: html`${summaryLine(html`${check.length ? chip('warning', t('desk.count.check', { count: check.length })) : chip('ok', t('desk.count.none'))}
        ${confirmed.length ? chip('info', t('desk.count.confirmed', { count: confirmed.length })) : ''}`, t('desk.legend'))}
      ${rows.length ? table(head, rows) : ''}
      ${rejected.length ? folded(t('desk.count.rejected', { count: rejected.length }), '', head, rejected.map(line(''))) : ''}`,
  };
}

// ---- slow ports (10 Mb/s, Gigabit at 100 Mb/s): a marker, never an alert

const UPS_VENDORS = /apc|eaton|schneider|riello|socomec/i;   // vendor detection table: network cards of UPS

function slowLead(f, mbps) {
  if (f.duplex === 'half') return t('home.lead.slow_half_duplex');
  if (f.device_type === 'ups' || UPS_VENDORS.test(f.vendor || '')) return t('home.lead.slow_ups');
  if (f.device_type === 'printer' && mbps === 10) return t('home.lead.slow_printer');
  if (onFibre(f)) return t('home.lead.slow_optical');
  return mbps === 100 ? t('home.lead.slow_100') : t('home.lead.slow_other');
}

function slowBody(doc, mbps) {
  const all = collect(doc, 'slow').filter(({ f }) => f.speed_mbps === mbps).map((e) => ({ ...e, v: slowVerdict(e.sw.device_id, e.f.port_id) }));
  const list = all.filter((e) => e.v !== 'normal').sort((a, b) => (b.v === 'check') - (a.v === 'check') || compare(a.sw.name, b.sw.name));
  const normal = all.filter((e) => e.v === 'normal');
  const checked = list.filter((e) => e.v === 'check').length;
  const head = [[t('common.switch')], [t('common.port')], [t('home.col.plugged')], [t('home.col.duplex')], [t('home.col.lead')], [t('home.col.verdict')]];
  const line = ({ sw, f, v }) => row(portLink(sw, f, mbps === 10 ? 'l10' : 'l100'), v === 'check' ? 'check' : '', html`${switchCell(doc, sw)}${portCell(f)}
    <td><span class="device-cell">${f.device_type ? deviceBadge(f.device_type, f.vendor, 28) : ''}<span>${f.connected_to || f.description || '—'}${f.connected_to && f.description ? html`<small class="sub">${f.description}</small>` : ''}</span></span></td>
    <td class="nowrap">${f.duplex ? code('duplex', f.duplex) : '—'}</td><td class="lead">${slowLead(f, mbps)}</td><td class="nowrap">${verdictButtons(sw.device_id, f.port_id)}</td>`);
  return {
    count: list.length,
    body: html`${summaryLine(html`${chip(mbps === 10 ? 'info' : 'muted', t('home.slow.count', { count: list.length, speed: mbps }))}${checked ? chip('muted', t('home.slow.checked', { count: checked })) : ''}`, t('home.slow.legend'))}
      ${list.length ? table(head, list.slice(0, 400).map(line), list.length) : nothing(t('home.slow.none'))}
      ${normal.length ? folded(t('home.slow.normal_folded', { count: normal.length }), '', head, normal.map(line)) : ''}`,
  };
}

// ---- firmwares

export function firmwares(doc) {
  const models = new Map();
  for (const sw of doc.switches) {
    if (!sw.version) continue;
    const model = sw.model || '?';
    if (!models.has(model)) models.set(model, []);
    models.get(model).push(sw);
  }
  return [...models].map(([model, list]) => {
    const versions = [...new Set(list.map((s) => s.version))].sort(compare).reverse();
    const newest = versions[0];
    return { model, list, newest, versions, late: list.filter((s) => compare(s.version, newest) < 0) };
  });
}

function firmwareBody(doc) {
  const models = firmwares(doc).sort((a, b) => b.late.length - a.late.length || compare(a.model, b.model));
  const late = models.reduce((k, m) => k + m.late.length, 0);
  const switches = models.reduce((k, m) => k + m.list.length, 0);
  return {
    count: t('home.firmware.models_count', { count: models.length }),
    body: html`${summaryLine(html`${late ? chip('warning', t('home.firmware.to_update', { count: late })) : chip('ok', t('home.firmware.all_latest'))}
        ${chip('muted', t('home.firmware.models', { count: models.length, switches }))}`, t('home.firmware.legend'))}
      <div class="detail-scroll"><table class="detail-table static"><thead><tr><th>${t('home.firmware.model')}</th><th class="num">${t('home.firmware.switches')}</th>
        <th>${t('home.firmware.versions')}</th><th>${t('home.firmware.late')}</th></tr></thead>
      <tbody>${models.map((m) => html`<tr class="${m.late.length ? 'row-warning' : ''}"><td><b>${m.model}</b></td><td class="num">${m.list.length}</td>
        <td>${m.versions.map((v, i) => html`<span class="fw-version${i ? ' old' : ''}" title="${t(i ? 'home.firmware.older' : 'home.firmware.newest')}">${v}<small>× ${m.list.filter((s) => s.version === v).length}</small></span>`)}</td>
        <td>${m.late.length ? m.late.map((s) => html`<a class="fw-switch" href="${link(['switch', s.device_id])}" title="${s.version} → ${m.newest}">${s.name}</a>`)
    : html`<span class="muted-text">—</span>`}</td></tr>`)}</tbody></table></div>`,
  };
}

// ---- connected devices of one type

const ROWS_MAX = 800;
export const countDevices = (list) => devicesOf(list).length;
// {device_id of a switch: { plugged, behind, ports }} for the devices of that type: `plugged` on its own access ports,
// `behind` those only seen through a port that leads to other equipment (names in `ports`), where the exact socket is
// unknown. All together they add up to the figure of the tile.
export function countBySwitch(endpoints, type) {
  const counts = new Map();
  for (const [d] of devicesOf(endpoints ? endpoints.items.filter((e) => e.type === type) : [])) {
    if (!d.switch) continue;
    const c = counts.get(d.switch.device_id) || { plugged: 0, behind: 0, ports: [] };
    counts.set(d.switch.device_id, c);
    if (!d.port_devices) c.plugged += 1;
    else {
      c.behind += 1;
      if (!c.ports.includes(d.port)) c.ports.push(d.port);
    }
  }
  return counts;
}
// LibreNMS has not downloaded the list of the makers of network cards: most devices cannot be told apart.
const noVendors = (endpoints) => endpoints.items.length > 0 && !endpoints.items.some((d) => d.vendor);
const proofText = (p) => `${code('proof_source', p.source)}${p.detail && p.source !== 'default_hostname' ? ` ${p.detail}` : ''}`;

function devicesBody(doc, endpoints, type, name, entityOrder) {
  const list = (endpoints ? endpoints.items.filter((d) => d.type === type) : [])
    .sort((a, b) => compare(a.switch ? a.switch.name : '', b.switch ? b.switch.name : '') || compare(a.port, b.port));
  const each = devicesOf(list);
  const devices = each.length;
  if (!list.length) return { count: 0, body: nothing(t('home.devices.none')) };
  const switches = new Map(doc.switches.map((s) => [s.device_id, s]));
  const names = new Map(doc.entities.map((e) => [e.id, e.name]));
  const byEntity = new Map();
  for (const [d] of each) {   // by device, as on the tile: the figures add up
    const sw = d.switch ? switches.get(d.switch.device_id) : null;
    const entity = sw ? sw.entity : '';
    byEntity.set(entity, (byEntity.get(entity) || 0) + 1);
  }
  const byLevel = new Map();
  for (const [d] of each) byLevel.set(d.proof_level, (byLevel.get(d.proof_level) || 0) + 1);
  const levels = [...byLevel].map(([level, n]) => `${code('proof_level', level)} : ${n}`).join(' · ');
  const editable = canWrite();
  const head = [[name], [t('home.devices.ip_mac')], [t('home.devices.vendor_proof')], [t('common.switch')], [t('common.port')], ['']];
  const rows = list.slice(0, ROWS_MAX).map((d) => {
    const sw = d.switch ? switches.get(d.switch.device_id) : null;
    const where = d.switch ? link(['switch', d.switch.device_id], { port: d.port_id }) : '';
    return html`<tr${where ? html` data-href="${where}" tabindex="0"` : ''}><td><span class="device-cell">${deviceBadge(d.type, d.vendor, 28)}<span><b>${deviceName(d)}</b>${d.wifi_client ? html` ${chip('muted', t('device.wifi_client'))}` : ''}
        <small class="sub">${proofLevel(d.proof_level)}</small></span></span></td>
      <td class="nowrap">${d.ip || '—'}<small class="sub">${d.mac}</small></td><td>${d.vendor || '—'}<small class="sub">${d.proof ? proofText(d.proof) : ''}</small></td>
      ${sw ? switchCell(doc, sw) : html`<td>${d.switch ? d.switch.name : '—'}</td>`}
      <td><b class="port-name">${d.port}</b>${d.port_description ? html`<small class="sub">${d.port_description}</small>` : ''}${d.port_devices ? html`<small class="sub">${t('device.behind_port', { count: d.port_devices })}</small>` : ''}</td>
      <td class="nowrap">${editable && d.mac ? html`<button type="button" class="modify-button" data-modify="${d.mac}" data-type="${d.type}" data-name="${d.name || ''}" data-vendor="${d.vendor || ''}" title="${t('device.correct')}">${t('device.edit')}</button>` : ''}</td>${where ? go : html`<td></td>`}</tr>`;
  });
  return {
    count: devices,
    body: html`${summaryLine(entityOrder([...byEntity.keys()]).map((e) => chip('muted', `${names.get(e) || t('home.other_entity')} : ${byEntity.get(e)}`)),
      `${t('home.devices.levels', { levels })}${list.length !== devices ? ` — ${t('home.devices.cards', { cards: list.length, devices })}` : ''}`)}
      ${noVendors(endpoints) ? html`<p class="note">${t('home.devices.no_vendors')}</p>` : ''}${table(head, rows, list.length)}`,
  };
}

// ---- the card

function thresholds(open) {
  if (open === 'free') {
    return html`<span class="threshold" title="${t('home.threshold.free_help')}">${[30, 90].map((d) => html`<button type="button" class="${freeDays() === d ? 'on' : ''}" aria-pressed="${String(freeDays() === d)}" data-free-days="${d}">${t('home.threshold.days', { count: d })}</button>`)}</span>`;
  }
  if (open === 'outages') {
    return html`<span class="threshold" title="${t('home.threshold.outages_help')}">${OUTAGE_THRESHOLDS.map((n) => html`<button type="button" class="${outageWatchCount() === n ? 'on' : ''}" aria-pressed="${String(outageWatchCount() === n)}" data-outage-threshold="${n}">${t('home.threshold.outages', { count: n })}</button>`)}</span>`;
  }
  return '';
}

// Section of docs/DETECTION.md about a tile; the others list, they do not judge.
const DETECTION = { loops: 'boucles', tree_changes: 'spanning-tree', errors: 'erreurs', outages: 'coupures-de-ports', unreachable: 'switch-injoignable', health: 'matériel-des-switchs',
  desk_switch: 'switchs-non-suivis', slow_10: 'ports-lents-ou-chargés', slow_100: 'ports-lents-ou-chargés' };

// { title, picture, help, body, count } of a detail; deviceTile: { type, name } for a tile of connected devices.
export function detail(doc, endpoints, open, { picture, deviceTile, exportable, entityOrder, loops, ups, equipment }) {
  if (!open) return '';
  let part;
  const followed = deviceTile && deviceTile.type === 'ups' ? upsBody(ups, endpoints) : null;
  if (followed) part = followed;
  else if (deviceTile) part = devicesBody(doc, endpoints, deviceTile.type, deviceTile.name, entityOrder);
  else if (open === 'loops') part = loopsBody(loops);
  else if (open === 'tree_changes') part = treeBody(loops, doc.switches);
  else if (open === 'errors') part = errorsBody(doc);
  else if (open === 'outages') part = outagesBody(doc);
  else if (open === 'free') part = freeBody(doc, entityOrder);
  else if (open === 'unreachable') part = unreachableBody(doc);
  else if (open === 'lost_neighbours') part = lostNeighboursBody(doc);
  else if (open === 'health') part = healthBody(doc);
  else if (open === 'desk_switch') part = deskBody(doc);
  else if (open === 'slow_10' || open === 'slow_100') part = slowBody(doc, open === 'slow_10' ? 10 : 100);
  else if (open === 'firmware') part = firmwareBody(doc);
  else return '';
  const title = deviceTile ? deviceTile.name : t(`home.detail.${open}`);
  const help = followed ? t('home.help.ups') : deviceTile ? t('home.help.device') : open === 'free' ? t('home.help.free', { days: freeDays() }) : t(`home.help.${open}`);
  const section = followed ? 'onduleurs' : DETECTION[open];
  const machines = deviceTile ? followedLink(equipment, deviceTile.type) : null;
  return html`<div class="detail-card">
    <div class="detail-title">${tileIcon(picture, 18)}<h2>${title}</h2><small>${part.count}</small>${thresholds(open)}
      ${exportable ? html`<button type="button" class="button small push" data-action="export">${icon('download', 14)}${t('common.export_csv')}</button>` : ''}</div>
    <div class="detail-help">${help}${followed || open === 'tree_changes' ? '' : html` ${t('home.help.click_row')}`}${section ? html` ${howDetected(section)}` : ''}</div>
    ${machines ? html`<p class="eq-followed"><a class="ups-open" href="${machines.href}">${machines.text} →</a></p>` : ''}${part.body}</div>`;
}
