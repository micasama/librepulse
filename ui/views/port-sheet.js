// port-sheet.js - everything known about one port: state, traffic, errors, PoE, VLANs, connected devices with the
// proof of their type, neighbours, and what to check on site. Connected devices can be corrected by hand when the
// server accepts corrections (api.js).
// micasama - GPL-3.0-or-later

import { html, render } from '../core/html.js';
import { t, code } from '../core/i18n.js';
import { bitRate, speed, number, percent, dateTime, duration } from '../core/format.js';
import { link } from '../core/router.js';
import { broadcast, followed, followLink, loopSigns, loopTodo, loopWord, startedAt } from '../core/loops.js';
import { librenmsPort, librenmsDevice, librenmsGraph } from '../core/settings.js';
import { setDevice, DEVICE_TYPES, ApiError } from '../core/api.js';
import { chip, normaliseMac, verdictButtons, deskButtons, ignorePortsButton } from '../components/ui.js';
import { slowVerdict, isWatched, toggleWatched, saveCommon, deskToCheck, isPortIgnored } from '../core/choices.js';
import { aggregateFacts, aggregateOf, stpFacts } from '../components/aggregates.js';
import { whoSection } from '../components/port-who.js';
import { outageToWatch } from '../components/faceplate.js';
import { family, portCommands } from '../components/commands.js';

// LibreNMS graphs of the port, as in 2.10.1: kind and period kept while the page is open.
const GRAPH_TYPES = [['port_bits', 'port.graph_bits'], ['port_upkts', 'port.graph_packets'], ['port_errors', 'port.graph_errors']];
const GRAPH_PERIODS = [[6 * 3600, 'port.graph_6h'], [86400, 'port.graph_24h'], [7 * 86400, 'port.graph_7d'], [30 * 86400, 'port.graph_30d']];
const graphChoice = { type: 'port_bits', period: 86400 };

function graphs(deviceId, p, width = 520) {
  const external = librenmsPort(deviceId, p.port_id);
  return html`<div class="graph-choice">${GRAPH_TYPES.map(([type, key]) => html`<button type="button" data-graph-type="${type}" class="${graphChoice.type === type ? 'on' : ''}">${t(key)}</button>`)}</div>
    <div class="graph-choice">${GRAPH_PERIODS.map(([seconds, key]) => html`<button type="button" data-graph-period="${seconds}" class="${graphChoice.period === seconds ? 'on' : ''}">${t(key)}</button>`)}</div>
    <a class="graph-image" href="${external}" target="_blank" rel="noopener" title="${t('port.graph_open')}"><img alt="${t('port.graph_alt')}" src="${librenmsGraph(graphChoice.type, p.port_id, graphChoice.period, width)}"></a>
    <div class="graph-error" hidden>${t('port.graph_error')} <a href="${external}" target="_blank" rel="noopener">${t('port.open_librenms')} ↗</a></div>`;
}

// reasons to watch a port that the top of the sheet already says: a line of the table is enough
const KNOWN_ABOVE = ['uplink', 'access_point'];

function row(label, value) {
  return value === '' || value === null || value === undefined ? '' : html`<tr><td>${label}</td><td>${value}</td></tr>`;
}

// What a technician should look at, in plain words, from the facts of the port.
export function advice(p) {
  const list = [];
  if (p.admin_status === 'down') list.push(t('advice.disabled'));
  if ((p.errors_in_per_second || 0) + (p.errors_out_per_second || 0) > 0) list.push(t('advice.errors'));
  if (p.duplex === 'half' && p.oper_status === 'up') list.push(t('advice.half_duplex'));
  if (p.slow_speed_mbps) list.push(t('advice.slow', { speed: p.slow_speed_mbps }));
  if (p.outages_24h > 0) list.push(t('advice.outages', { count: p.outages_24h }));
  if (deskToCheck(p)) list.push(t('advice.desk_switch'));
  if (p.poe === 'fault') list.push(t('advice.poe_fault'));
  if (p.optical_dbm !== null && p.optical_dbm < -20) list.push(t('advice.optical_low', { dbm: number(p.optical_dbm, 1) }));
  if (p.stale_errors_per_second > 0 && p.oper_status !== 'up') list.push(t('advice.stale_errors'));
  return list;
}

function editForm(d) {
  const options = DEVICE_TYPES.map((type) => html`<option value="${type}"${type === d.type ? ' selected' : ''}>${code('device_type', type)}</option>`);
  return html`<form class="device-form" data-mac="${d.mac}">
    <p><b>${t('device.correct_title', { mac: d.mac })}</b></p>
    <label>${t('device.name')} <input name="name" maxlength="64" value="${d.name}"></label>
    <label>${t('device.type')} <select name="type">${options}</select></label>
    <button type="submit" class="button">${t('common.save')}</button><button type="button" class="button ghost" data-action="cancel-edit">${t('common.cancel')}</button>
    <p class="form-message" role="status"></p></form>`;
}

// Desk switch suspected, confirmed or judged a false positive, with the buttons that say so (3.0.4).
function deskBox(deviceId, p) {
  if (!p.desk_switch && !p.desk_rejected) return '';
  const text = p.desk_rejected ? html`<b>${t('desk.rejected')}</b>` : deskToCheck(p)
    ? html`<b>${t('port.desk_switch_short')}</b> : ${code('desk_switch_level', p.desk_switch.level)}. ${t('port.check_on_site')}` : html`<b>${t('desk.confirmed')}</b>`;
  return html`<div class="alert-box${deskToCheck(p) ? '' : ' quiet'}">${text}<div class="verdict-line">${deskButtons(deviceId, p, p.short_name || p.name)}</div></div>`;
}

// Port to watch for its outages, or ignored, with the button that changes it.
function outageBox(deviceId, p) {
  const ignored = isPortIgnored(p);
  if (!ignored && !outageToWatch(p)) return '';
  return html`<div class="alert-box outage-box${ignored ? ' quiet' : ''}"><b>${t(ignored ? 'ignored_ports.sheet_ignored' : 'ignored_ports.sheet_watch')}</b>${ignored ? '' : ` : ${t('report.reason.outages', { count: p.outages_24h })}`}
    <div class="verdict-line"><span class="detail-buttons">${ignorePortsButton(deviceId, [p], ignored)}</span></div></div>`;
}

// Loop on this port (3.1): since when, the other signs and what to do.
function loopBox(x) {
  const facts = [x.since ? `${t('loops.since')} ${startedAt(x.since)}` : '', x.broadcast_per_second ? `${broadcast(x.broadcast_per_second)} ${t('loops.incoming')}` : '', ...loopSigns(x)];
  return html`<div class="alert-box${x.level === 'held' ? ' quiet' : ' loop-box'}"><b>${loopWord(x)}</b>${facts.filter(Boolean).map((f) => ` · ${f}`)}<br>${t('loops.to_do')} ${loopTodo(x)}${followed(x) ? html`<br><a class="text-link" href="${followLink(x)}">${t('loops.follow')} →</a>` : ''}</div>`;
}

function broadcastFacts(p, threshold) {
  const text = `${number(p.broadcast_in_per_second, p.broadcast_in_per_second < 10 ? 1 : 0)} ${t('port.per_second')}`;
  return threshold && p.broadcast_in_per_second >= threshold ? html`<b class="critical-text">${text}</b>` : text;
}

// switchLink(deviceId): address of a followed switch, null for any other device (no faceplate to open).
// loop: the loop on this port (core/loops.js), threshold: broadcast/s from which a storm is seen.
export function portSheet(doc, p, switchLink = () => null, { loop = null, threshold = null } = {}) {
  const vlans = p.vlans.map((v, i) => html`${i ? ', ' : ''}<a href="${link(['vlans', v.vlan])}">${v.vlan}</a>${v.tagged ? html` <small>${t('port.tagged')}</small>` : ''}`);
  const native = p.vlans.find((v) => !v.tagged);
  const commands = family(doc.device);
  const network = p.neighbours.some((n) => n.network);
  const tips = advice(p);
  const external = librenmsPort(doc.device.device_id, p.port_id);
  const device = librenmsDevice(doc.device.device_id);
  const up = p.oper_status === 'up';
  const state = p.admin_status === 'down' ? chip('critical', t('switch.state.disabled')) : up ? chip('ok', t('switch.state.up')) : chip('warning', t('switch.state.down'));
  return html`<div class="panel-head"><button type="button" data-action="close-sheet" title="${t('common.close')}" aria-label="${t('common.close')}">×</button>
      <h2>${p.short_name || p.name}</h2><div class="panel-sub">${p.description || t('port.no_description')} · ${doc.device.name}</div>
      ${watchButton(doc, p)}</div>
    <div class="panel-body">
    ${loop ? loopBox(loop) : ''}
    ${whoSection(doc, p, switchLink)}
    ${outageBox(doc.device.device_id, p)}
    ${p.desk_switch && !network ? '' : deskBox(doc.device.device_id, p)}
    ${p.watch && !KNOWN_ABOVE.includes(p.watch.reason) ? html`<div class="alert-box">${t('port.watched')} : ${code('watch', p.watch.reason)}${p.watch.detail ? ` (${p.watch.detail})` : ''}</div>` : ''}
    ${tips.length ? html`<div class="alert-box"><b>${t('advice.title')}</b><ul>${tips.map((x) => html`<li>${x}</li>`)}</ul></div>` : ''}
    <div class="kpis"><div class="kpi"><b>${up ? bitRate(p.traffic_in_bps) : '—'}</b><span>${t('port.incoming')}</span></div>
      <div class="kpi"><b>${up ? bitRate(p.traffic_out_bps) : '—'}</b><span>${t('port.outgoing')}</span></div>
      <div class="kpi"><b>${up ? `${Math.round(p.utilisation_percent || 0)} %` : '—'}</b><span>${t('port.utilisation')}</span></div></div>
    <table class="panel-facts"><tbody>
      ${row(t('port.status'), state)}
      ${aggregateOf(doc, p) ? row(t('aggregates.one'), aggregateFacts(doc, p)) : ''}
      ${row(t('port.speed_duplex'), up ? html`${speed(p.speed_bps)} ${p.duplex ? code('duplex', p.duplex) : ''}${p.slow_speed_mbps ? html` ${chip('info', t('port.slow', { speed: p.slow_speed_mbps }))}${slowVerdict(doc.device.device_id, p.port_id) ? html` ${chip('muted', t(`port.verdict.${slowVerdict(doc.device.device_id, p.port_id)}`))}` : ''}<div class="verdict-line">${verdictButtons(doc.device.device_id, p.port_id)}</div>` : ''}` : '—')}
      ${p.mixed_medium ? row(t('port.mixed'), code('mixed_medium', p.mixed_medium)) : ''}
      ${row(t('port.errors_short'), (p.errors_in_per_second || 0) + (p.errors_out_per_second || 0) > 0
        ? html`<b class="critical-text">${number(p.errors_in_per_second, 2)} / ${number(p.errors_out_per_second, 2)} ${t('port.per_second')}</b>${p.error_ratio_percent !== null ? ` · ${percent(p.error_ratio_percent, 2)}` : ''}` : t('port.no_errors'))}
      ${p.stale_errors_per_second ? row(t('port.stale_errors'), `${number(p.stale_errors_per_second, 1)} ${t('port.per_second')}`) : ''}
      ${typeof p.broadcast_in_per_second === 'number' ? row(t('port.broadcast'), broadcastFacts(p, threshold)) : ''}
      ${row(t('port.outages'), p.outages_24h ? `${p.outages_24h} · ${t('port.last_outage', { date: dateTime(p.last_outage_at) })}` : '0')}
      ${row(t('port.last_change'), p.status_changed_at ? html`<span title="${dateTime(p.status_changed_at)}">${t('port.ago', { value: duration(Math.max(0, Date.now() / 1000 - p.status_changed_at)) })}</span>` : '—')}
      ${!up && p.idle_seconds ? row(t('port.idle'), p.never_up ? t('port.never_up') : duration(p.idle_seconds)) : ''}
      ${row(t('port.native_vlan'), native ? html`<a href="${link(['vlans', native.vlan])}">${native.vlan}</a>` : '—')}
      ${row(t('port.vlans'), vlans.length ? vlans : '—')}
      ${row(t('port.stp'), stpFacts(doc, p))}
      ${row(t('port.macs'), !p.mac_count ? '—' : p.devices.length ? t('port.mac_seen', { present: p.devices.filter((d) => d.present !== false).length, count: p.mac_count }) : t('port.behind_count', { count: p.mac_count }))}
      ${p.watch && KNOWN_ABOVE.includes(p.watch.reason) ? row(t('port.watched'), code('watch', p.watch.reason)) : ''}
      ${row(t('port.kind'), `${code('medium', p.medium)}${p.copper_module ? ` · ${t('port.copper_module')}` : ''}${p.transceiver ? ` · ${p.transceiver}` : ''}`)}
      ${row('PoE', p.poe === 'delivering' ? chip('warning', `⚡ ${t('port.poe_delivering')}`) : p.poe === 'fault' ? chip('critical', code('poe', p.poe)) : p.poe ? code('poe', p.poe) : t('port.no_poe'))}
      ${row(t('port.optical'), p.optical_dbm !== null ? `${number(p.optical_dbm, 1)} dBm` : '—')}
      ${row('MTU', p.mtu ?? '—')}
      ${row(t('port.mac'), p.mac_address ? html`<code>${normaliseMac(p.mac_address) || p.mac_address}</code>` : '—')}
    </tbody></table>
    <div class="note">${t('port.devices_note')}</div>
    ${commands ? html`<h3>${t('commands.port_title')}</h3>${portCommands(commands, p, native ? native.vlan : '')}
      <button type="button" class="link-button" data-commands="${commands}" data-switch="${doc.device.name}" data-port="${p.name}" data-vlan="${native ? native.vlan : ''}">${t('commands.all')} ↗</button>` : ''}
    ${external ? html`<h3>${t('port.graphs')}</h3><div class="port-graphs" data-device="${doc.device.device_id}">${graphs(doc.device.device_id, p)}</div>` : ''}
    ${external ? html`<a class="link-button" href="${external}" target="_blank" rel="noopener">${t('port.open_librenms')} ↗</a>` : ''}
    ${device ? html`<a class="link-button" href="${device}" target="_blank" rel="noopener">${t('port.switch_sheet')} ↗</a>` : ''}
    </div>`;
}

// « Surveiller »: the port goes in the « Ports surveillés » widget of the home page (3.0.3).
function watchButton(doc, p) {
  const on = isWatched(doc.device.device_id, p.port_id);
  return html`<button type="button" class="small-button watch-button${on ? ' on' : ''}" data-action="watch" data-device="${doc.device.device_id}" data-port-id="${p.port_id}"
    data-label="${doc.device.name} · ${p.short_name || p.name}" aria-pressed="${on ? 'true' : 'false'}" title="${t(on ? 'port.watch_help_on' : 'port.watch_help')}">${on ? '★' : '☆'} ${t(on ? 'port.watching' : 'port.watch')}</button>`;
}

// Click and submit handling of the sheet (edit a device); `container` is the element holding the sheet.
export function bindSheet(container, getPort, onClose) {
  // a graph LibreNMS cannot draw (no such graph, LibreNMS session expired): message instead of a broken image
  container.addEventListener('error', (event) => {
    const image = event.target.closest && event.target.closest('.graph-image');
    if (!image) return;
    image.hidden = true;
    image.parentElement.querySelector('.graph-error').hidden = false;
  }, true);
  container.addEventListener('click', (event) => {
    const choice = event.target.closest('[data-graph-type], [data-graph-period]');
    if (choice) {
      if (choice.dataset.graphType) graphChoice.type = choice.dataset.graphType;
      if (choice.dataset.graphPeriod) graphChoice.period = Number(choice.dataset.graphPeriod);
      const zone = choice.closest('.port-graphs');
      render(zone, graphs(Number(zone.dataset.device), getPort(), Math.max(320, Math.min(560, zone.clientWidth - 4))));
      return;
    }
    const button = event.target.closest('[data-action]');
    if (!button) return;
    const action = button.dataset.action;
    if (action === 'close-sheet') onClose();
    if (action === 'watch') {
      const values = toggleWatched(Number(button.dataset.device), Number(button.dataset.portId), button.dataset.label);
      const on = isWatched(Number(button.dataset.device), Number(button.dataset.portId));
      button.classList.toggle('on', on);
      button.setAttribute('aria-pressed', on ? 'true' : 'false');
      button.title = t(on ? 'port.watch_help_on' : 'port.watch_help');
      button.textContent = `${on ? '★' : '☆'} ${t(on ? 'port.watching' : 'port.watch')}`;
      if (values) saveCommon(() => values);
    }
    if (action === 'edit-device') {
      const device = getPort().devices.find((d) => d.mac === button.dataset.mac);
      const holder = document.createElement('div');
      render(holder, editForm(device));
      const old = container.querySelector('.device-form');
      if (old) old.remove();
      button.closest('.who-device').after(holder.firstElementChild);
    }
    if (action === 'cancel-edit') button.closest('form').remove();
  });
  container.addEventListener('submit', async (event) => {
    const form = event.target.closest('.device-form');
    if (!form) return;
    event.preventDefault();
    const data = new FormData(form);
    const message = form.querySelector('.form-message');
    try {
      await setDevice(form.dataset.mac, String(data.get('name')), String(data.get('type')));
      message.textContent = t('device.saved');
      message.className = 'form-message ok';
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      message.textContent = t(`api.${error.code}`);
      message.className = 'form-message critical';
    }
  });
}
