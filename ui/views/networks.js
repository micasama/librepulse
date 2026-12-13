// networks.js - IP networks seen and how many of their devices have a name in the reverse DNS.
// Choosing DNS servers per network is done by the server side (step 4); this view reads networks.json only.
// micasama - GPL-3.0-or-later

import { html, render } from '../core/html.js';
import { t, code } from '../core/i18n.js';
import { load } from '../core/data.js';
import { percent } from '../core/format.js';
import { downloadCsv } from '../core/csv.js';
import { icon } from '../core/icons.js';
import { pageHeader, makeSortable, bar, empty } from '../components/ui.js';

function coverage(n) {
  return n.devices ? (100 * n.named) / n.devices : null;
}

export async function show(main, route) {
  const doc = await load('networks');
  const withDevices = route.query.get('all') === '1' ? doc.networks : doc.networks.filter((n) => n.devices > 0);
  render(main, html`${pageHeader(t('networks.title'), t('networks.subtitle', { count: doc.networks.length }),
      html`<button type="button" class="button ghost" data-action="export">${icon('download', 14)}${t('common.export_csv')}</button>`)}
    <section class="card"><h2>${t('networks.dns_servers')}</h2>
      ${doc.dns_servers.length ? html`<p>${doc.dns_servers.map((s) => html`<code class="pill">${s}</code> `)}</p>` : html`<p class="help">${t('networks.no_dns')}</p>`}</section>
    <div class="filters"><input type="search" class="quick-filter" id="net-filter" placeholder="${t('networks.filter')}" aria-label="${t('networks.filter')}">
      <a class="filter${route.query.get('all') === '1' ? ' on' : ''}" href="#/networks${route.query.get('all') === '1' ? '' : '?all=1'}">${t('networks.show_empty')}</a></div>
    ${withDevices.length ? html`<div class="card table-wrap"><table class="data"><thead><tr><th data-sort="text">${t('networks.network')}</th>
      <th data-sort="text">${t('networks.source')}</th><th data-sort="number">${t('networks.devices')}</th><th data-sort="number">${t('networks.named')}</th>
      <th data-sort="number">${t('networks.coverage')}</th><th data-sort="text">${t('networks.example')}</th><th data-sort="text">DNS</th></tr></thead>
      <tbody>${withDevices.map((n) => {
        const c = coverage(n);
        return html`<tr data-search="${`${n.network} ${n.example_name} ${n.dns_server} ${n.inherited_dns_server}`.toLowerCase()}">
          <td><code>${n.network}</code></td><td>${code('network_source', n.source)}</td><td data-value="${n.devices}">${n.devices}</td>
          <td data-value="${n.named}">${n.named}</td>
          <td data-value="${c ?? -1}">${c === null ? '' : html`<span class="coverage">${bar(c, c < 50 ? 'critical' : c < 80 ? 'warning' : 'ok')}${percent(c, 0)}</span>`}</td>
          <td>${n.example_name}</td><td>${n.dns_server ? html`<code>${n.dns_server}</code>` : n.inherited_dns_server ? html`<small>${t('networks.inherited', { server: n.inherited_dns_server })}</small>` : ''}</td></tr>`;
      })}</tbody></table></div>` : empty(t('home.nothing'))}
    <p class="help">${t('networks.help')}</p>`);
  main.querySelector('#net-filter').addEventListener('input', (event) => {
    const q = event.target.value.trim().toLowerCase();
    main.querySelectorAll('tbody tr').forEach((r) => { r.hidden = q !== '' && !r.dataset.search.includes(q); });
  });
  main.addEventListener('click', (event) => {
    if (!event.target.closest('[data-action="export"]')) return;
    downloadCsv('networks.csv', [t('networks.network'), t('networks.source'), t('networks.devices'), t('networks.named'), t('networks.example'), 'DNS'],
      doc.networks.map((n) => [n.network, code('network_source', n.source), n.devices, n.named, n.example_name, n.dns_server || n.inherited_dns_server]));
  });
  makeSortable(main);
}
