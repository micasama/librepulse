// access-points.js - access points monitored by ping, with the switch port they hang from: a tab of « Équipements »
// (views/equipment.js), which writes the page header.
// micasama - GPL-3.0-or-later

import { html, render } from '../core/html.js';
import { t, code } from '../core/i18n.js';
import { load } from '../core/data.js';
import { relative, dateTime } from '../core/format.js';
import { link } from '../core/router.js';
import { downloadCsv } from '../core/csv.js';
import { icon } from '../core/icons.js';
import { chip, makeSortable, empty } from '../components/ui.js';
import { bindFollowed, followedButton } from '../components/device-dialog.js';
import { canWrite } from '../core/api.js';
import { alertTools } from '../components/alert-notes.js';
import { offline as isOffline, pointsWithChoices } from '../core/alerts.js';

const FILTERS = {
  all: () => true,
  offline: (a) => !a.reachable,
  unlocated: (a) => !a.location,
  outages: (a) => a.outages_24h > 0,
};

export async function show(main, route) {
  const doc = pointsWithChoices(await load('access_points'));
  const filter = FILTERS[route.query.get('filter')] ? route.query.get('filter') : 'all';
  const items = doc.items.filter(FILTERS[filter]);
  const offline = doc.items.filter(isOffline).length;
  const unlocated = doc.items.filter((a) => !a.location).length;
  render(main, html`<div class="page-actions"><p class="note">${t('access_points.subtitle', { total: doc.items.length, offline, unlocated })}</p><button type="button" class="button ghost" data-action="export">${icon('download', 14)}${t('common.export_csv')}</button></div>
    <div class="filters">${Object.keys(FILTERS).map((f) => html`<a class="filter${f === filter ? ' on' : ''}" href="${link(['access-points'], f === 'all' ? {} : { filter: f })}">${t(`access_points.filter.${f}`)}</a>`)}</div>
    ${items.length ? html`<div class="card table-wrap"><table class="data"><thead><tr>
      <th data-sort="text">${t('access_points.name')}</th><th data-sort="text">IP</th><th data-sort="text">${t('port.status')}</th>
      <th data-sort="number">${t('port.outages_short')}</th><th data-sort="text">${t('common.switch')}</th><th data-sort="text">${t('common.port')}</th>
      <th data-sort="text">${t('access_points.source')}</th><th data-sort="text">PoE</th>${canWrite() ? html`<th></th>` : ''}</tr></thead>
      <tbody>${items.map((a) => html`<tr class="${isOffline(a) ? 'level-critical' : ''}">
        <td><b>${a.name}</b>${a.place || a.brand ? html`<br><small>${[a.brand, a.model, a.place].filter(Boolean).join(' · ')}</small>` : ''}${a.mac ? html`<br><small><code>${a.mac}</code></small>` : ''}</td><td><code>${a.ip}</code></td>
        <td data-value="${a.reachable ? 1 : 0}">${a.reachable ? chip('ok', t('access_points.online'))
          : chip(isOffline(a) ? 'critical' : 'muted', a.down_since ? t('access_points.down_since', { since: relative(a.down_since) }) : t('access_points.offline'), a.down_since ? dateTime(a.down_since) : '')}
          ${a.status_reason && !a.reachable ? html`<small>${a.status_reason}</small>` : ''} ${alertTools(a)}</td>
        <td data-value="${a.outages_24h}">${a.outages_24h || ''}</td>
        <td>${a.location ? html`<a href="${link(['switch', a.location.switch.device_id])}">${a.location.switch.name}</a>` : chip('warning', t('access_points.unlocated'))}</td>
        <td>${a.location && a.location.port_id !== null ? html`<a href="${link(['switch', a.location.switch.device_id], { port: a.location.port_id })}">${a.location.port}</a>` : a.location ? a.location.port : ''}
          ${a.location && a.location.other_lldp_devices ? html`<br><small>${t('access_points.others', { count: a.location.other_lldp_devices })}</small>` : ''}</td>
        <td>${a.location ? html`${code('location_source', a.location.source)}<br><small>${relative(a.location.last_seen)}</small>` : ''}</td>
        <td>${a.poe ? code('poe', a.poe) : ''}</td>${canWrite() ? html`<td>${followedButton(a, 'modify-button')}</td>` : ''}</tr>`)}</tbody></table></div>` : empty(t('home.nothing'))}`);
  main.addEventListener('click', (event) => {
    if (!event.target.closest('[data-action="export"]')) return;
    downloadCsv('access-points.csv', [t('access_points.name'), 'IP', 'MAC', t('port.status'), t('port.outages_short'), t('common.switch'), t('common.port'), 'PoE'],
      items.map((a) => [a.name, a.ip, a.mac || '', a.reachable ? t('access_points.online') : t('access_points.offline'), a.outages_24h,
        a.location ? a.location.switch.name : '', a.location ? a.location.port : '', a.poe ? code('poe', a.poe) : '']));
  });
  bindFollowed(main, (id) => {
    const a = doc.items.find((x) => String(x.device_id) === id);
    return { ...a, location: a.place || '', found: a.found };
  });
  makeSortable(main);
}
