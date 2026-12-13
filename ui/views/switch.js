// switch.js - one switch: identity, health, faceplate, table of ports, sheet of the selected port.
// micasama - GPL-3.0-or-later

import { html, render } from '../core/html.js';
import { t, code } from '../core/i18n.js';
import { load, loadFaceplate, DataError } from '../core/data.js';
import { bitRate, speed, number, percent, duration, relative } from '../core/format.js';
import { link } from '../core/router.js';
import { icon } from '../core/icons.js';
import { librenmsDevice } from '../core/settings.js';
import { downloadCsv } from '../core/csv.js';
import { componentLabel, unit, chip, healthLevel, makeSortable, pageHeader, deviceName, deviceType, bar } from '../components/ui.js';
import { faceplate, legend, portState } from '../components/faceplate.js';
import { portSheet, bindSheet } from './port-sheet.js';
import { canWrite, request, ApiError } from '../core/api.js';

const FILTERS = {
  all: () => true,
  up: (p) => p.oper_status === 'up',
  neighbours: (p) => p.neighbours.length > 0,
  outages: (p) => p.outages_24h > 0,
  errors: (p) => (p.errors_in_per_second || 0) + (p.errors_out_per_second || 0) > 0 || p.stale_errors_per_second > 0,
  alerts: (p) => Boolean(p.desk_switch || p.slow_speed_mbps || p.poe === 'fault' || (p.utilisation_percent || 0) >= 70),
  free: (p) => p.oper_status !== 'up' && p.admin_status === 'up',
  poe: (p) => p.poe === 'delivering',
};

function connected(p) {
  const network = p.neighbours.find((n) => n.network);
  if (network) return network.device_id ? html`<a href="${link(['switch', network.device_id])}">${network.name}</a>` : network.name;
  if (p.devices.length) {
    const d = p.devices[0];
    return html`${deviceType(d.type)} ${deviceName(d)}${p.devices.length > 1 ? html` <small>+${p.devices.length - 1}</small>` : ''}`;
  }
  if (p.neighbours.length) return p.neighbours[0].name;
  return p.mac_count ? t('port.mac_count', { count: p.mac_count }) : '';
}

function searchText(p) {
  return [p.name, p.short_name, p.description, ...p.vlans.map((v) => v.vlan), ...p.neighbours.map((n) => n.name),
    ...p.devices.flatMap((d) => [d.name, d.ip, d.mac, d.dns_name, d.vendor])].join(' ').toLowerCase();
}

function portRows(ports) {
  return ports.map((p) => {
    const state = portState(p);
    return html`<tr data-port="${p.port_id}" data-search="${searchText(p)}" class="state-${state}">
      <td data-value="${p.member * 10000 + (p.number || 0)}"><button type="button" class="link" data-port="${p.port_id}">${p.short_name || p.name}</button></td>
      <td><span class="state-dot p-${state}"></span>${code('oper_status', p.oper_status)}</td>
      <td>${p.description}</td>
      <td>${p.vlans.map((v) => `${v.vlan}${v.tagged ? 't' : ''}`).join(' ')}</td>
      <td data-value="${p.oper_status === 'up' ? p.speed_bps || 0 : 0}">${p.oper_status === 'up' ? speed(p.speed_bps) : ''}</td>
      <td data-value="${(p.traffic_in_bps || 0) + (p.traffic_out_bps || 0)}">${p.oper_status === 'up' ? html`↓ ${bitRate(p.traffic_in_bps)}<br>↑ ${bitRate(p.traffic_out_bps)}` : ''}</td>
      <td>${connected(p)}</td>
      <td>${p.poe ? code('poe', p.poe) : ''}</td>
      <td data-value="${p.outages_24h}">${p.outages_24h || ''}</td></tr>`;
  });
}

function healthCard(doc) {
  const h = doc.health;
  const temp = h.temperature_c;
  const hot = temp !== null && h.temperature_limit_c ? temp >= h.temperature_limit_c - 5 : false;
  const metrics = [
    h.cpu_percent !== null ? html`<div class="metric-box"><span>CPU</span><b>${percent(h.cpu_percent, 0)}</b>${bar(h.cpu_percent, h.cpu_percent >= 80 ? 'critical' : 'ok')}</div>` : '',
    h.memory_percent !== null ? html`<div class="metric-box"><span>${t('switch.memory')}</span><b>${percent(h.memory_percent, 0)}</b>${bar(h.memory_percent, h.memory_percent >= 90 ? 'critical' : 'ok')}</div>` : '',
    temp !== null ? html`<div class="metric-box"><span>${t('switch.temperature')}</span><b>${number(temp)} °C</b>${h.temperature_limit_c ? html`<small>${t('switch.limit', { value: number(h.temperature_limit_c) })}</small>` : ''}${bar(h.temperature_limit_c ? (100 * temp) / h.temperature_limit_c : 0, hot ? 'critical' : 'ok')}</div>` : '',
  ];
  const issues = h.components.filter((c) => c.state !== 'ok');
  return html`<section class="card health"><div class="metrics">${metrics}</div>
    ${issues.length ? html`<ul class="components">${issues.map((c) => html`<li>${chip(healthLevel(c.state), code('health_state', c.state))}
      <b>${componentLabel(c)}</b>${c.value !== null ? ` · ${number(c.value, 1)} ${unit(c.unit)}` : ''}${c.text ? ` · ${c.text}` : ''}</li>`)}</ul>` : ''}
    ${h.components.length ? html`<details><summary>${t('switch.all_components', { count: h.components.length })}</summary>
      <table class="data compact"><tbody>${h.components.map((c) => html`<tr><td>${code('health_category', c.category)}</td><td>${c.name}</td>
        <td>${c.value !== null ? `${number(c.value, 1)} ${unit(c.unit)}` : c.text}</td><td>${chip(healthLevel(c.state), code('health_state', c.state))}</td></tr>`)}</tbody></table></details>` : ''}
  </section>`;
}

function identity(doc) {
  const d = doc.device;
  const external = librenmsDevice(d.device_id);
  const facts = [
    d.hostname, `${d.os} ${d.version}`.trim(), d.serial ? `${t('switch.serial')} ${d.serial}` : '',
    d.uptime_seconds !== null ? t('switch.uptime', { value: duration(d.uptime_seconds) }) : '',
    t('switch.polled', { value: relative(d.last_polled_at) }),
  ].filter(Boolean).join(' · ');
  const state = d.reachable ? chip('ok', t('switch.reachable')) : chip('critical', `${t('switch.unreachable')}${d.status_reason ? ` (${d.status_reason})` : ''}`);
  const actions = html`${state}${external ? html`<a class="button ghost" href="${external}" target="_blank" rel="noopener">${icon('external', 14)} LibreNMS</a>` : ''}
    <button type="button" class="button ghost" data-action="export">${icon('download', 14)}${t('common.export_csv')}</button>
    ${canWrite() ? html`<button type="button" class="button ghost" data-action="mac_refresh" data-device="${d.device_id}" title="${t('switch.mac_refresh_help')}">${icon('refresh', 14)}${t('switch.mac_refresh')}</button>` : ''}`;
  return pageHeader(d.name, html`${d.model}${d.location ? ` · ${d.location}` : ''}<br><small>${facts}</small>`, actions);
}

function exportPorts(doc) {
  const header = [t('common.port'), t('port.status'), t('common.description'), t('port.vlans'), t('port.speed'), 'PoE', t('port.outages'),
    t('device.name'), t('device.address'), 'MAC', t('device.type')];
  const rows = [];
  for (const p of doc.ports) {
    const base = [p.short_name || p.name, code('oper_status', p.oper_status), p.description, p.vlans.map((v) => v.vlan).join(' '),
      p.oper_status === 'up' ? speed(p.speed_bps) : '', p.poe ? code('poe', p.poe) : '', p.outages_24h];
    if (!p.devices.length) rows.push([...base, p.neighbours.map((n) => n.name).join(' '), '', '', '']);
    p.devices.forEach((d) => rows.push([...base, deviceName(d), d.ip || '', d.mac, code('device_type', d.type)]));
  }
  downloadCsv(`${doc.device.name}-ports.csv`, header, rows);
}

export async function show(main, route) {
  const id = Number.parseInt(route.parts[1], 10);
  const list = await load('switches');
  const summary = list.switches.find((s) => s.device_id === id);
  if (!summary) throw new DataError('missing', `devices/${route.parts[1]}.json`);
  const doc = await loadFaceplate(summary.path);
  let selected = Number.parseInt(route.query.get('port'), 10);
  if (!doc.ports.some((p) => p.port_id === selected)) selected = null;
  let filter = 'all';

  render(main, html`<a class="back" href="${link([])}">${icon('back', 14)}${t('switch.back')}</a>
    ${identity(doc)}
    ${healthCard(doc)}
    <div class="switch-layout">
      <section class="card faceplates"><div id="faceplates"></div>${legend()}
        <p class="help">${t('switch.faceplate_help')}</p></section>
      <aside class="card port-sheet" id="sheet" hidden></aside>
    </div>
    <section class="card">
      <div class="filters" id="port-filters">${Object.keys(FILTERS).map((f) => html`<button type="button" class="filter${f === 'all' ? ' on' : ''}" data-filter="${f}">${t(`switch.filter.${f}`)}</button>`)}
        <input type="search" class="quick-filter" id="port-search" placeholder="${t('switch.port_search')}" aria-label="${t('switch.port_search')}"></div>
      <div class="table-wrap"><table class="data" id="ports"><thead><tr>
        <th data-sort="number">${t('common.port')}</th><th data-sort="text">${t('port.status')}</th><th data-sort="text">${t('common.description')}</th>
        <th data-sort="text">VLAN</th><th data-sort="number">${t('port.speed')}</th><th data-sort="number">${t('port.traffic')}</th>
        <th data-sort="text">${t('switch.connected')}</th><th data-sort="text">PoE</th><th data-sort="number">${t('port.outages_short')}</th></tr></thead>
        <tbody>${portRows(doc.ports)}</tbody></table></div>
    </section>`);

  const sheet = main.querySelector('#sheet');
  const drawFaceplate = () => render(main.querySelector('#faceplates'), faceplate(doc, selected));
  const select = (portId) => {
    selected = portId;
    const port = doc.ports.find((p) => p.port_id === portId);
    sheet.hidden = !port;
    if (port) render(sheet, portSheet(doc, port));
    main.querySelectorAll('#ports tr.selected').forEach((r) => r.classList.remove('selected'));
    if (port) main.querySelector(`#ports tr[data-port="${portId}"]`).classList.add('selected');
    drawFaceplate();
    window.history.replaceState(null, '', link(['switch', id], { port: port ? portId : null }));
  };
  const applyFilter = () => {
    const q = main.querySelector('#port-search').value.trim().toLowerCase();
    main.querySelectorAll('#ports tbody tr').forEach((r) => {
      const port = doc.ports.find((p) => p.port_id === Number(r.dataset.port));
      r.hidden = !FILTERS[filter](port) || (q !== '' && !r.dataset.search.includes(q));
    });
  };

  main.addEventListener('click', (event) => {
    const target = event.target.closest('[data-port], [data-filter], [data-action="export"]');
    if (!target || target.closest('#sheet')) return;
    if (target.dataset.action === 'export') exportPorts(doc);
    else if (target.dataset.filter) {
      filter = target.dataset.filter;
      main.querySelectorAll('#port-filters .filter').forEach((b) => b.classList.toggle('on', b === target));
      applyFilter();
    } else {
      select(Number(target.dataset.port));
      if (target.closest('#ports')) sheet.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  });
  main.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-action="mac_refresh"]');
    if (!button) return;
    button.disabled = true;
    try {
      await request('mac_refresh', { device_ids: [Number(button.dataset.device)] });
      button.lastChild.textContent = t('switch.mac_refresh_requested');
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      button.lastChild.textContent = t(`api.${error.code}`);
      button.disabled = false;
    }
  });
  main.addEventListener('keydown', (event) => {
    const g = event.target.closest('g[data-port]');
    if (g && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault();
      select(Number(g.dataset.port));
    }
  });
  main.querySelector('#port-search').addEventListener('input', applyFilter);
  bindSheet(sheet, () => doc.ports.find((p) => p.port_id === selected), () => select(null));
  makeSortable(main.querySelector('#ports'));
  select(selected);
  if (selected) sheet.scrollIntoView({ block: 'nearest' });
}
