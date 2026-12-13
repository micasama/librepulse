// networks.js - IP networks seen and how many of their devices have a name in the reverse DNS. Administrators choose
// the DNS server asked for each network (dns-settings.json), test a network against every server, and check that
// the servers answer; tests run on the server within a minute (server.json).
// micasama - GPL-3.0-or-later

import { html, render } from '../core/html.js';
import { t, code } from '../core/i18n.js';
import { load, loadOptional, forget } from '../core/data.js';
import { percent, relative } from '../core/format.js';
import { downloadCsv } from '../core/csv.js';
import { icon } from '../core/icons.js';
import { canWrite, setDns, request, validIpv4, ApiError } from '../core/api.js';
import { pageHeader, makeSortable, bar, empty, chip } from '../components/ui.js';

function coverage(n) {
  return n.devices ? (100 * n.named) / n.devices : null;
}

function serverLabel(servers, ip) {
  const s = servers.find((x) => x.ip === ip);
  return s && s.name ? `${s.name} (${ip})` : ip;
}

function serversCard(doc, settings, server, admin) {
  const servers = settings ? settings.servers : [];
  if (!admin) {
    return html`<section class="card"><h2>${t('networks.dns_servers')}</h2>
      ${doc.dns_servers.length ? html`<p>${doc.dns_servers.map((s) => html`<code class="pill">${s}</code> `)}</p>` : html`<p class="help">${t('networks.no_dns')}</p>`}</section>`;
  }
  const check = server && server.dns_check ? server.dns_check : null;
  const answers = (ip) => (check ? check.results.filter((r) => r.server === ip) : []);
  return html`<section class="card" id="dns-servers"><h2>${t('networks.dns_servers')}
      ${servers.length ? html`<button type="button" class="button small ghost" data-action="dns_check">${t('networks.check_servers')}</button>` : ''}</h2>
    ${servers.length ? html`<table class="data compact"><thead><tr><th>${t('networks.server')}</th><th>${t('networks.server_name')}</th>
      <th>${t('networks.replicas')}</th><th>${check ? t('networks.last_check', { ago: relative(check.checked_at) }) : ''}</th><th></th></tr></thead>
      <tbody>${servers.map((s) => html`<tr><td><code>${s.ip}</code></td><td>${s.name}</td><td>${s.replicas.map((r) => html`<code class="pill">${r}</code> `)}</td>
        <td>${answers(s.ip).map((a) => html`${chip(a.answered ? 'ok' : 'critical', a.answered ? `${a.address} ${a.ms} ms` : `${a.address} ${t('networks.silent')}`)} `)}</td>
        <td><button type="button" class="button small ghost" data-action="remove-server" data-ip="${s.ip}">${t('common.remove')}</button></td></tr>`)}</tbody></table>`
      : html`<p class="help">${t('networks.no_dns')}</p>`}
    <form class="settings-form inline" id="server-form"><label>${t('networks.server')} <input name="ip" required placeholder="10.98.0.53" maxlength="15"></label>
      <label>${t('networks.server_name')} <input name="name" maxlength="40"></label>
      <label>${t('networks.replicas')} <input name="replicas" placeholder="10.98.0.54" maxlength="60"></label>
      <button type="submit" class="button">${t('common.add')}</button></form>
    <p class="help">${t('networks.servers_help')}</p></section>`;
}

function testsCard(server, settings) {
  const tests = server && server.dns_tests ? server.dns_tests : [];
  if (!tests.length) return '';
  const servers = settings ? settings.servers : [];
  return html`<section class="card" id="dns-tests"><h2>${t('networks.tests')}</h2>
    ${tests.map((x) => html`<details><summary><code>${x.network}</code> · ${relative(x.tested_at)} ·
        ${x.advice ? t('networks.advice', { server: serverLabel(servers, x.advice) }) : x.addresses.length ? t('networks.no_advice') : t('networks.no_address')}
        ${x.no_server_answers ? chip('critical', t('networks.no_server_answers')) : ''}</summary>
      <table class="data compact"><thead><tr><th>${t('networks.resolver')}</th>${x.addresses.map((a) => html`<th><code>${a}</code></th>`)}</tr></thead>
        <tbody>${x.results.map((r) => html`<tr><td>${r.server ? serverLabel(servers, r.server) : t('networks.system_resolver')} (${r.score}/${x.addresses.length})</td>
          ${r.answers.map((a) => html`<td>${chip(a.state === 'real' ? 'ok' : a.state === 'silent' ? 'critical' : 'muted', code('dns_answer', a.state))}${a.name ? html`<br><small>${a.name}</small>` : ''}</td>`)}</tr>`)}</tbody></table></details>`)}
    </section>`;
}

function dnsCell(n, settings, admin) {
  if (!admin) {
    return n.dns_server ? html`<code>${n.dns_server}</code>` : n.inherited_dns_server ? html`<small>${t('networks.inherited', { server: n.inherited_dns_server })}</small>` : '';
  }
  const servers = settings ? settings.servers : [];
  const chosen = settings ? settings.networks[n.network] || '' : '';
  return html`<select data-network="${n.network}" aria-label="${t('networks.choose_server', { network: n.network })}">
      <option value="">${n.inherited_dns_server && !chosen ? t('networks.inherited', { server: n.inherited_dns_server }) : t('networks.system_resolver')}</option>
      ${servers.map((s) => html`<option value="${s.ip}"${s.ip === chosen ? ' selected' : ''}>${s.name || s.ip}</option>`)}</select>
    <button type="button" class="button small ghost" data-action="dns_test" data-network="${n.network}" title="${t('networks.test_help')}">${t('networks.test')}</button>`;
}

export async function show(main, route) {
  const admin = canWrite();
  const [doc, settings, server] = await Promise.all([load('networks'), admin ? loadOptional('dns_settings') : null,
    admin ? loadOptional('server') : null]);
  let current = { servers: settings ? settings.servers : [], networks: settings ? { ...settings.networks } : {} };
  const withDevices = route.query.get('all') === '1' ? doc.networks : doc.networks.filter((n) => n.devices > 0);
  render(main, html`${pageHeader(t('networks.title'), t('networks.subtitle', { count: doc.networks.length }),
      html`<button type="button" class="button ghost" data-action="export">${icon('download', 14)}${t('common.export_csv')}</button>`)}
    <p class="form-message" id="dns-message" role="status"></p>
    ${serversCard(doc, settings, server, admin)}
    ${testsCard(server, settings)}
    <div class="filters"><input type="search" class="quick-filter" id="net-filter" placeholder="${t('networks.filter')}" aria-label="${t('networks.filter')}">
      <a class="filter${route.query.get('all') === '1' ? ' on' : ''}" href="#/networks${route.query.get('all') === '1' ? '' : '?all=1'}">${t('networks.show_empty')}</a></div>
    ${withDevices.length ? html`<div class="card table-wrap"><table class="data" id="network-table"><thead><tr><th data-sort="text">${t('networks.network')}</th>
      <th data-sort="text">${t('networks.source')}</th><th data-sort="number">${t('networks.devices')}</th><th data-sort="number">${t('networks.named')}</th>
      <th data-sort="number">${t('networks.coverage')}</th><th data-sort="text">${t('networks.example')}</th><th data-sort="text">DNS</th></tr></thead>
      <tbody>${withDevices.map((n) => {
        const c = coverage(n);
        return html`<tr data-search="${`${n.network} ${n.example_name} ${n.dns_server} ${n.inherited_dns_server}`.toLowerCase()}">
          <td><code>${n.network}</code></td><td>${code('network_source', n.source)}</td><td data-value="${n.devices}">${n.devices}</td>
          <td data-value="${n.named}">${n.named}</td>
          <td data-value="${c ?? -1}">${c === null ? '' : html`<span class="coverage">${bar(c, c < 50 ? 'critical' : c < 80 ? 'warning' : 'ok')}${percent(c, 0)}</span>`}</td>
          <td>${n.example_name}</td><td>${dnsCell(n, settings, admin)}</td></tr>`;
      })}</tbody></table></div>` : empty(t('home.nothing'))}
    <p class="help">${t('networks.help')}</p>`);

  const message = (text, level) => {
    const m = main.querySelector('#dns-message');
    m.textContent = text;
    m.className = `form-message ${level}`;
  };
  const failed = (error) => {
    if (!(error instanceof ApiError)) throw error;
    message(t(`api.${error.code}`), 'critical');
  };
  const save = async (next) => {
    try {
      await setDns(next.servers, next.networks);
      current = next;
      forget('dns_settings');
      message(t('networks.saved'), 'ok');
      return true;
    } catch (error) {
      failed(error);
      return false;
    }
  };

  main.querySelector('#net-filter').addEventListener('input', (event) => {
    const q = event.target.value.trim().toLowerCase();
    main.querySelectorAll('#network-table tbody tr').forEach((r) => { r.hidden = q !== '' && !r.dataset.search.includes(q); });
  });
  main.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-action]');
    if (!button) return;
    const { action } = button.dataset;
    if (action === 'export') {
      downloadCsv('networks.csv', [t('networks.network'), t('networks.source'), t('networks.devices'), t('networks.named'), t('networks.example'), 'DNS'],
        doc.networks.map((n) => [n.network, code('network_source', n.source), n.devices, n.named, n.example_name, n.dns_server || n.inherited_dns_server]));
    } else if (action === 'remove-server') {
      const ip = button.dataset.ip;
      const networks = Object.fromEntries(Object.entries(current.networks).filter(([, s]) => s !== ip));
      if (await save({ servers: current.servers.filter((s) => s.ip !== ip), networks })) button.closest('tr').remove();
    } else if (action === 'dns_test' || action === 'dns_check') {
      try {
        await request(action, action === 'dns_test' ? { network: button.dataset.network } : {});
        message(t('networks.test_requested'), 'ok');
      } catch (error) {
        failed(error);
      }
    }
  });
  main.addEventListener('change', (event) => {
    const select = event.target.closest('select[data-network]');
    if (!select) return;
    const networks = { ...current.networks };
    if (select.value) networks[select.dataset.network] = select.value;
    else delete networks[select.dataset.network];
    save({ servers: current.servers, networks });
  });
  const form = main.querySelector('#server-form');
  if (form) {
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const data = new FormData(form);
      const ip = String(data.get('ip')).trim();
      const replicas = String(data.get('replicas')).split(/[\s,;]+/).filter(Boolean);
      if (!validIpv4(ip) || !replicas.every(validIpv4) || current.servers.some((s) => s.ip === ip)) {
        message(t('api.invalid'), 'critical');
        return;
      }
      const servers = [...current.servers, { ip, name: String(data.get('name')).trim(), replicas: replicas.slice(0, 3) }];
      if (await save({ servers, networks: current.networks })) window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
  }
  makeSortable(main.querySelector('#network-table') || main);
}
