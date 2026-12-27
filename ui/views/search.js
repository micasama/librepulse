// search.js - finds a switch, a connected device (name, IP, MAC, vendor) or a port description anywhere.
// micasama - GPL-3.0-or-later

import { html, render } from '../core/html.js';
import { t, code } from '../core/i18n.js';
import { load, loadOptional } from '../core/data.js';
import { ageBanner } from '../core/age.js';
import { link } from '../core/router.js';
import { downloadCsv } from '../core/csv.js';
import { icon } from '../core/icons.js';
import { chip, deviceType, proofLevel, pageHeader, empty, makeSortable, normaliseMac } from '../components/ui.js';

const LIMIT = 300;

function matcher(query) {
  const q = query.trim().toLowerCase();
  const mac = normaliseMac(q);
  const words = q.split(/\s+/).filter(Boolean);
  return (...fields) => {
    const text = fields.filter((f) => f !== null && f !== undefined).join(' ').toLowerCase();
    if (mac && text.includes(mac)) return true;
    return words.every((w) => text.includes(w));
  };
}

export async function show(main, route) {
  const query = route.query.get('q') || '';
  const input = document.querySelector('#global-search input');
  if (input) input.value = query;
  const [switchesDoc, endpointsDoc] = await Promise.all([load('switches'), loadOptional('endpoints')]);
  const match = matcher(query);
  const switches = query ? switchesDoc.switches.filter((s) => match(s.name, s.hostname, s.model, s.location, s.serial)) : [];
  const devices = query && endpointsDoc ? endpointsDoc.items.filter((d) => match(d.name, d.ip, d.mac, d.vendor, code('device_type', d.type), d.port_description)) : [];
  const ports = query && endpointsDoc ? endpointsDoc.port_descriptions.filter((p) => match(p.description, p.port, p.switch.name)) : [];
  const shown = devices.slice(0, LIMIT);

  render(main, html`${pageHeader(t('search.title'), query ? t('search.results_for', { query }) : t('search.help'),
      devices.length ? html`<button type="button" class="button ghost" data-action="export">${icon('download', 14)}${t('common.export_csv')}</button>` : '')}
    <form class="search-page" id="search-page" role="search"><div class="field${query ? ' filled' : ''}">${icon('search', 14)}<input name="q" type="search" value="${query}" placeholder="${t('search.placeholder')}" aria-label="${t('search.label')}"></div>
      <button class="button" type="submit">${icon('search', 14)}${t('search.go')}</button></form>
    ${ageBanner(switchesDoc)}${!endpointsDoc ? html`<p class="help">${t('search.no_endpoints')}</p>` : ''}
    ${query && !switches.length && !devices.length && !ports.length ? empty(t('search.nothing')) : ''}
    ${switches.length ? html`<section class="card"><h2>${t('search.switches', { count: switches.length })}</h2><ul class="result-list">
      ${switches.map((s) => html`<li><a href="${link(['switch', s.device_id])}">${s.name}</a> <small>${s.hostname} · ${s.model} · ${s.location}</small></li>`)}</ul></section>` : ''}
    ${devices.length ? html`<section class="card"><h2>${t('search.devices', { count: devices.length })}</h2>
      ${devices.length > LIMIT ? html`<p class="help">${t('search.limited', { count: LIMIT })}</p>` : ''}
      <div class="table-wrap"><table class="data"><thead><tr><th></th><th data-sort="text">${t('device.name')}</th><th data-sort="text">IP</th><th data-sort="text">MAC</th>
        <th data-sort="text">${t('device.vendor')}</th><th data-sort="text">${t('device.proof')}</th><th data-sort="text">${t('common.switch')}</th><th data-sort="text">${t('common.port')}</th></tr></thead>
      <tbody>${shown.map((d) => html`<tr><td>${deviceType(d.type)}</td><td><b>${d.name || ''}</b>${d.wifi_client ? html` ${chip('info', t('device.wifi_client'))}` : ''}<br><small>${code('device_type', d.type)}</small></td>
        <td><code>${d.ip || ''}</code></td><td><code>${d.mac}</code></td><td>${d.vendor}</td><td>${proofLevel(d.proof_level)}</td>
        <td>${d.switch ? html`<a href="${link(['switch', d.switch.device_id])}">${d.switch.name}</a>` : ''}</td>
        <td>${d.switch && d.port_id !== null ? html`<a href="${link(['switch', d.switch.device_id], { port: d.port_id })}">${d.port}</a>` : d.port || ''}
          ${d.port_description ? html`<br><small>${d.port_description}</small>` : ''}${d.port_devices ? html`<br><small>${t('device.behind_port', { count: d.port_devices })}</small>` : ''}</td></tr>`)}</tbody></table></div></section>` : ''}
    ${ports.length ? html`<section class="card"><h2>${t('search.ports', { count: ports.length })}</h2><ul class="result-list">
      ${ports.slice(0, LIMIT).map((p) => html`<li><a href="${link(['switch', p.switch.device_id], { port: p.port_id })}">${p.switch.name} · ${p.port}</a>
        <small>${p.description} · ${code('oper_status', p.oper_status)}</small></li>`)}</ul></section>` : ''}`);

  main.querySelector('#search-page').addEventListener('submit', (event) => {
    event.preventDefault();
    const q = new FormData(event.target).get('q').trim();
    window.location.hash = link(['search'], { q });
  });
  main.addEventListener('click', (event) => {
    if (!event.target.closest('[data-action="export"]')) return;
    downloadCsv('devices.csv', [t('device.name'), 'IP', 'MAC', t('device.type'), t('device.vendor'), t('device.proof'), t('common.switch'), t('common.port'), t('common.description')],
      devices.map((d) => [d.name, d.ip, d.mac, code('device_type', d.type), d.vendor, code('proof_level', d.proof_level), d.switch ? d.switch.name : '', d.port, d.port_description]));
  });
  makeSortable(main);
}
