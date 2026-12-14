// networks.js - « Networks and DNS », as in 2.10.1: the DNS servers asked for the names of the devices (with their
// replicas and their state), then the networks discovered with the share of named devices and the DNS server of each.
// Administrators add, edit or remove servers, choose the server of a network, test a network against every server
// and check that the servers answer (done by the server within a minute: server.json). Each change is saved at once.
// micasama - GPL-3.0-or-later

import { html, render } from '../core/html.js';
import { t, code } from '../core/i18n.js';
import { load, loadOptional, forget } from '../core/data.js';
import { dateTime, shortDate, time } from '../core/format.js';
import { icon } from '../core/icons.js';
import { pref, setPref } from '../core/prefs.js';
import { canWrite, setDns, request, validIpv4, ApiError } from '../core/api.js';
import { chip } from '../components/ui.js';
import { setHeader } from '../components/header.js';

const SHOWN = 400;          // networks listed before « filter to see the others »
const POLL_SECONDS = 4;     // the queued requests run within a minute: server.json read again meanwhile
const POLL_TIMES = 30;

const ipNumber = (cidr) => cidr.split('/')[0].split('.').reduce((a, o) => a * 256 + Number(o), 0);

function replicasOf(text, main) {
  const list = text.split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean);
  if (list.length > 3 || !list.every(validIpv4)) return null;
  return [...new Set(list)].filter((x) => x !== main);
}

export async function show(main) {
  const admin = canWrite();
  const doc = await load('networks');
  const settings = admin ? await loadOptional('dns_settings') : null;
  let server = admin ? await loadOptional('server') : null;
  const state = {
    servers: settings ? settings.servers.map((s) => ({ ...s, replicas: [...s.replicas] }))
      : doc.dns_servers.map((ip) => ({ ip, name: '', replicas: [] })),
    networks: settings ? { ...settings.networks } : Object.fromEntries(doc.networks.filter((n) => n.dns_server).map((n) => [n.network, n.dns_server])),
    editing: null,
    sort: { column: 'devices', direction: -1 },
    waiting: new Set(),
    shown: new Set(),       // closed tests opened again
    checking: false,
  };
  const closed = () => pref('dns_closed') || {};
  const tests = () => Object.fromEntries(((server && server.dns_tests) || []).map((x) => [x.network, x]));
  const label = (ip) => {
    const s = state.servers.find((x) => x.ip === ip);
    return s ? (s.name ? `${s.name} (${s.ip})` : s.ip) : ip;
  };

  setHeader({ title: t('networks.title'), subtitle: t('networks.subtitle'), status: '', back: true });
  render(main, html`<div class="card appear dns-card">
      <div class="dns-head"><h2>${t('networks.dns_servers')}</h2>${chip(admin ? 'ok' : 'warning', admin ? t('networks.role_admin') : t('networks.role_read'))}
        ${admin ? html`<button type="button" class="ex-button secondary dns-check" data-action="check" title="${t('networks.check_help')}">${t('networks.check_servers')}</button>` : ''}</div>
      <p class="note dns-note">${t('networks.servers_intro')}</p>
      <div id="dns-servers"></div>
      <div class="dns-add"><input id="dns-ip" placeholder="${t('networks.add_ip')}" maxlength="15" autocomplete="off"${admin ? '' : ' disabled'}>
        <input id="dns-name" placeholder="${t('networks.add_name')}" maxlength="40" autocomplete="off"${admin ? '' : ' disabled'}>
        <input id="dns-replicas" class="dns-replicas" placeholder="${t('networks.add_replicas')}" maxlength="60" autocomplete="off" title="${t('networks.replicas_help')}"${admin ? '' : ' disabled'}>
        <button type="button" class="ex-button secondary" data-action="add"${admin ? '' : ' disabled'}>${t('common.add')}</button><span class="dns-error" id="dns-error" role="alert"></span></div>
    </div>
    <div class="card appear dns-card">
      <div class="dns-head"><h2>${t('networks.discovered')}</h2>
        <div class="field dns-filter">${icon('search', 14)}<input id="dns-filter" type="search" placeholder="${t('networks.filter')}" autocomplete="off" aria-label="${t('networks.filter')}"></div>
        <label class="ex-check"><input type="checkbox" id="dns-empty"> ${t('networks.show_empty')}</label></div>
      <p class="note dns-note">${t('networks.intro')}</p>
      <div id="dns-networks"></div>
      <div class="dns-foot"><span class="dns-state" id="dns-state" role="status"></span></div>
    </div>`);

  const say = (text) => { main.querySelector('#dns-state').textContent = text; };
  const error = (text) => { main.querySelector('#dns-error').textContent = text; };
  const refused = (err, what) => {
    if (!(err instanceof ApiError)) throw err;
    say(t('networks.refused', { what, reason: t(`api.${err.code}`) }));
  };

  const serverState = (s) => {
    const check = server && server.dns_check;
    const answers = check ? check.results.filter((r) => r.server === s.ip) : [];
    if (!answers.length) return html`<span class="note">${t('networks.not_asked')}</span>`;
    const ok = answers.filter((a) => a.answered).length;
    const first = answers.find((a) => a.role === 'main');
    const [level, text] = !ok ? ['critical', t('networks.silent')] : first && first.answered
      ? [ok === answers.length ? 'ok' : 'warning', ok === answers.length ? t('networks.answers') : t('networks.replica_silent')] : ['warning', t('networks.replica_only')];
    return html`${chip(level, text, t('networks.checked_at', { date: dateTime(check.checked_at) }))}<div class="dns-addresses">${answers.map((a) => html`<div>
      <span class="${a.answered ? 'ok' : 'critical'}">${a.answered ? '✓' : '✗'}</span> <code>${a.address}</code>${a.role === 'replica' ? html` <span class="note">${t('networks.replica')}</span>` : ''}
      · ${a.answered ? `${a.ms} ms` : t('networks.no_answer')}</div>`)}</div>`;
  };

  const drawServers = () => {
    const count = (ip) => Object.values(state.networks).filter((v) => v === ip).length;
    render(main.querySelector('#dns-servers'), state.servers.length ? html`<table class="dns"><thead><tr><th>${t('networks.server_name')}</th><th>${t('networks.server')}</th>
      <th>${t('networks.replicas')}</th><th>${t('networks.state')}</th><th class="num">${t('networks.networks')}</th><th></th></tr></thead>
      <tbody>${state.servers.map((s, i) => (state.editing === i ? html`<tr class="dns-editing">
        <td><input class="dns-edit" id="edit-name" value="${s.name}" maxlength="40" placeholder="${t('networks.server_name')}"></td>
        <td><input class="dns-edit" id="edit-ip" value="${s.ip}" maxlength="15" placeholder="${t('networks.add_ip')}"></td>
        <td><input class="dns-edit dns-replicas" id="edit-replicas" value="${s.replicas.join(', ')}" maxlength="60" placeholder="${t('networks.replicas_none')}"></td>
        <td>${serverState(s)}</td><td class="num">${count(s.ip)}</td>
        <td class="dns-actions"><button type="button" class="ex-button" data-action="edit-ok">${t('common.save')}</button>
          <button type="button" class="ex-button secondary" data-action="edit-cancel">${t('common.cancel')}</button></td></tr>`
        : html`<tr><td>${s.name || '—'}</td><td><code>${s.ip}</code></td><td>${s.replicas.join(', ') || '—'}</td><td>${serverState(s)}</td><td class="num">${count(s.ip)}</td>
        <td class="dns-actions">${admin ? html`<button type="button" class="ex-button secondary" data-action="edit" data-index="${i}" title="${t('networks.edit_help')}">${t('networks.edit')}</button>
          <button type="button" class="ex-button secondary" data-action="remove" data-index="${i}" title="${t('networks.remove_help')}">${t('common.remove')}</button>` : ''}</td></tr>`))}</tbody></table>`
      : html`<p class="note">${t('networks.no_dns')}</p>`);
    const name = main.querySelector('#edit-name');
    if (name) name.focus();
  };

  const testBlock = (network, x) => {
    if (!x.addresses.length) return html`<span class="note">${t('networks.test_empty', { date: dateTime(x.tested_at) })}</span>`;
    const isClosed = closed()[network] >= x.tested_at;
    const advice = x.advice === null ? null : x.advice || '';
    const change = advice !== null && (state.networks[network] || '') !== advice;
    const buttons = admin && !isClosed ? html`<span class="dns-validate">${change
      ? html`<button type="button" class="ex-button" data-action="validate" data-network="${network}" title="${t('networks.validate_help')}">${t('networks.validate', { server: advice ? label(advice) : t('networks.system_resolver') })}</button>
        <button type="button" class="ex-button secondary" data-action="close" data-network="${network}" title="${t('networks.close_help')}">${t('networks.close')}</button>`
      : html`<button type="button" class="ex-button" data-action="validate" data-network="${network}" title="${t('networks.keep_help')}">${t('networks.keep')}</button>`}</span>` : '';
    return html`${x.no_server_answers ? html`<div class="dns-alarm">${chip('critical', t('networks.no_server_answers'))}</div>` : ''}
      <div class="dns-test-head"><span class="note">${t('networks.test_on', { date: dateTime(x.tested_at), addresses: x.addresses.join(', ') })}
        ${advice !== null ? html` · ${t('networks.advice')} <b>${advice ? label(advice) : t('networks.system_resolver')}</b>` : ` · ${t('networks.no_advice')}`}</span>${buttons}</div>
      <table><tbody>${x.results.map((r) => html`<tr><td class="dns-resolver"><b>${r.name || r.server || t('networks.system_resolver')}</b> <span class="note">${r.score}/${r.answers.length}</span></td>
        ${r.answers.map((a) => html`<td class="answer-${a.state}" title="${a.ip} : ${code('dns_answer', a.state)}">${a.name || code('dns_answer', a.state)}</td>`)}
        <td class="dns-actions">${admin && !isClosed && r.score && (r.server === '' || state.servers.some((s) => s.ip === r.server)) && (state.networks[network] || '') !== r.server
          ? html`<button type="button" class="ex-button secondary" data-action="use" data-network="${network}" data-server="${r.server}">${t('networks.use')}</button>` : ''}</td></tr>`)}</tbody></table>`;
  };

  const drawNetworks = () => {
    const filter = main.querySelector('#dns-filter').value.trim().toLowerCase();
    const empty = main.querySelector('#dns-empty').checked;
    const byTest = tests();
    const effective = (n) => state.networks[n.network] || n.inherited_dns_server;
    const list = doc.networks.filter((n) => (empty || n.devices || state.networks[n.network])
      && (!filter || (filter === t('networks.unnamed').toLowerCase() ? n.devices && !n.named
        : [n.network, n.example_name, code('network_source', n.source), label(state.networks[n.network] || '')].join(' ').toLowerCase().includes(filter))));
    const keys = {
      network: (n) => ipNumber(n.network), source: (n) => n.source, devices: (n) => n.devices, named: (n) => (n.devices ? n.named / n.devices : -1),
      example: (n) => (n.example_name || '￿').toLowerCase(), dns: (n) => (effective(n) ? label(effective(n)).toLowerCase() : '￿'),
    };
    const { column, direction } = state.sort;
    list.sort((a, b) => {
      const u = keys[column](a);
      const v = keys[column](b);
      return (u < v ? -1 : u > v ? 1 : 0) * direction || ipNumber(a.network) - ipNumber(b.network);
    });
    const th = (key, text, number = false) => html`<th class="sort${number ? ' num' : ''}${column === key ? ' on' : ''}" data-sort-key="${key}" title="${t('networks.sort')}">${text}<span class="arrow">${column === key ? (direction > 0 ? '▲' : '▼') : '↕'}</span></th>`;
    render(main.querySelector('#dns-networks'), html`<p class="note">${t('networks.shown', { count: list.length, total: doc.networks.length, date: dateTime(doc.generated_at) })}</p>
      <table class="dns"><thead><tr>${th('network', t('networks.network'))}${th('source', t('networks.source'))}${th('devices', t('networks.devices'), true)}
        ${th('named', t('networks.named'), true)}${th('example', t('networks.example'))}${th('dns', t('networks.dns'))}<th></th></tr></thead>
      <tbody>${list.slice(0, SHOWN).map((n) => {
        const x = byTest[n.network];
        const isClosed = x && closed()[n.network] >= x.tested_at;
        const showTest = x && (!isClosed || state.shown.has(n.network));
        const share = n.devices ? Math.round((100 * n.named) / n.devices) : null;
        const bad = x && x.no_server_answers ? t('networks.bad', { date: dateTime(x.tested_at) }) : '';
        const doubt = !bad && x && x.advice === null && x.addresses.length ? t('networks.doubt') : '';
        const chosen = state.networks[n.network] || '';
        return html`<tr><td><code>${n.network}</code>${bad ? html`<span class="dns-bad" title="${bad}" aria-label="${bad}">✗</span>` : doubt ? html`<span class="dns-doubt" title="${doubt}" aria-label="${doubt}">?</span>` : ''}</td>
          <td>${code('network_source', n.source)}</td><td class="num">${n.devices}</td>
          <td class="num">${n.devices ? chip(share >= 50 ? 'ok' : share > 0 ? 'warning' : 'critical', `${n.named} · ${share} %`) : '—'}</td><td>${n.example_name}</td>
          <td><select data-network="${n.network}" aria-label="${t('networks.choose_server', { network: n.network })}"${admin ? '' : ' disabled'}>
              <option value="">${t('networks.system_resolver')}</option>${state.servers.map((s) => html`<option value="${s.ip}"${s.ip === chosen ? ' selected' : ''}>${s.name || s.ip}</option>`)}</select>
            ${!chosen && n.inherited_dns_server ? html`<div class="note dns-under">${t('networks.inherited', { server: label(n.inherited_dns_server) })}</div>` : ''}
            ${isClosed ? html`<div class="note dns-under"><span class="answer-real">✓</span> ${t('networks.test_closed', { date: shortDate(x.tested_at) })} ·
              <a href="#" data-action="toggle" data-network="${n.network}">${state.shown.has(n.network) ? t('networks.hide') : t('networks.see')}</a></div>` : ''}</td>
          <td class="dns-actions">${admin && n.devices ? html`<button type="button" class="ex-button secondary" data-action="test" data-network="${n.network}" title="${t('networks.test_help')}">${state.waiting.has(n.network) ? t('networks.testing') : t('networks.test')}</button>` : ''}</td></tr>
          ${showTest ? html`<tr class="dns-test"><td colspan="7">${testBlock(n.network, x)}</td></tr>` : ''}`;
      })}</tbody></table>${list.length > SHOWN ? html`<p class="note">${t('networks.first', { count: SHOWN })}</p>` : ''}`);
  };

  const save = async () => {
    say(t('networks.saving'));
    try {
      await setDns(state.servers, state.networks);
      forget('dns_settings');
      say(t('networks.saved', { time: time(Date.now() / 1000), servers: state.servers.length, networks: Object.keys(state.networks).length }));
      return true;
    } catch (err) {
      if (!(err instanceof ApiError)) throw err;
      say(t('networks.not_saved', { reason: t(`api.${err.code}`) }));
      return false;
    }
  };
  const changed = () => { drawServers(); drawNetworks(); save(); };
  const closeTest = (network) => {
    const x = tests()[network];
    setPref('dns_closed', { ...closed(), [network]: x.tested_at });
    state.shown.delete(network);
  };
  const wait = async (done) => {
    for (let i = 0; i < POLL_TIMES; i += 1) {
      await new Promise((ok) => { setTimeout(ok, POLL_SECONDS * 1000); });
      if (!main.isConnected) return false;
      forget('server');
      server = await loadOptional('server');
      if (done()) return true;
    }
    return false;
  };

  const addServer = () => {
    const ip = main.querySelector('#dns-ip').value.trim();
    if (!validIpv4(ip)) return error(t('networks.error_ip'));
    if (state.servers.some((s) => s.ip === ip)) return error(t('networks.error_twice'));
    if (state.servers.length >= 20) return error(t('networks.error_many'));
    const replicas = replicasOf(main.querySelector('#dns-replicas').value, ip);
    if (replicas === null) return error(t('networks.error_replicas'));
    error('');
    state.servers.push({ ip, name: main.querySelector('#dns-name').value.trim().slice(0, 40), replicas });
    ['#dns-ip', '#dns-name', '#dns-replicas'].forEach((id) => { main.querySelector(id).value = ''; });
    return changed();
  };
  const editDone = () => {
    const s = state.servers[state.editing];
    const ip = main.querySelector('#edit-ip').value.trim();
    if (!validIpv4(ip)) return error(t('networks.error_ip'));
    if (state.servers.some((x, j) => j !== state.editing && x.ip === ip)) return error(t('networks.error_other'));
    const replicas = replicasOf(main.querySelector('#edit-replicas').value, ip);
    if (replicas === null) return error(t('networks.error_replicas'));
    if (ip !== s.ip) Object.keys(state.networks).forEach((k) => { if (state.networks[k] === s.ip) state.networks[k] = ip; });   // networks follow
    Object.assign(s, { ip, name: main.querySelector('#edit-name').value.trim().slice(0, 40), replicas });
    error('');
    state.editing = null;
    return changed();
  };

  main.addEventListener('click', async (event) => {
    const target = event.target.closest('[data-action], th[data-sort-key]');
    if (!target) return;
    if (target.dataset.sortKey) {
      const key = target.dataset.sortKey;
      state.sort = { column: key, direction: state.sort.column === key ? -state.sort.direction : (key === 'devices' || key === 'named' ? -1 : 1) };
      drawNetworks();
      return;
    }
    const { action, network } = target.dataset;
    if (action === 'add') addServer();
    else if (action === 'edit') { state.editing = Number(target.dataset.index); error(''); drawServers(); }
    else if (action === 'edit-ok') editDone();
    else if (action === 'edit-cancel') { state.editing = null; error(''); drawServers(); }
    else if (action === 'remove') {
      const { ip } = state.servers[Number(target.dataset.index)];
      state.servers.splice(Number(target.dataset.index), 1);
      state.editing = null;
      Object.keys(state.networks).forEach((k) => { if (state.networks[k] === ip) delete state.networks[k]; });
      changed();
    } else if (action === 'toggle') {
      event.preventDefault();
      if (state.shown.has(network)) state.shown.delete(network); else state.shown.add(network);
      drawNetworks();
    } else if (action === 'use' || action === 'validate' || action === 'close') {
      const x = tests()[network];
      const ip = action === 'use' ? target.dataset.server : action === 'validate' ? x.advice : null;
      if (ip !== null && ip !== undefined) {
        if (ip) state.networks[network] = ip; else delete state.networks[network];
      }
      closeTest(network);
      changed();
    } else if (action === 'test') {
      const before = (tests()[network] || {}).tested_at || 0;
      try {
        await request('dns_test', { network });
      } catch (err) {
        refused(err, t('networks.test'));
        return;
      }
      state.waiting.add(network);
      drawNetworks();
      say(t('networks.test_requested', { network }));
      const done = await wait(() => ((tests()[network] || {}).tested_at || 0) !== before);
      state.waiting.delete(network);
      if (!main.isConnected) return;
      drawNetworks();
      say(done ? t('networks.test_done', { network }) : t('networks.test_late', { network }));
    } else if (action === 'check') {
      if (!state.servers.length) { say(t('networks.nothing_to_check')); return; }
      const before = server && server.dns_check ? server.dns_check.checked_at : 0;
      try {
        await request('dns_check', {});
      } catch (err) {
        refused(err, t('networks.check_servers'));
        return;
      }
      target.disabled = true;
      target.textContent = t('networks.checking');
      say(t('networks.check_requested'));
      const done = await wait(() => server && server.dns_check && server.dns_check.checked_at !== before);
      if (!main.isConnected) return;
      target.disabled = false;
      target.textContent = t('networks.check_servers');
      drawServers();
      say(done ? t('networks.checked', { time: time(server.dns_check.checked_at) }) : t('networks.check_late'));
    }
  });
  main.addEventListener('keydown', (event) => {
    if (!event.target.closest('.dns-editing input')) return;
    if (event.key === 'Enter') { event.preventDefault(); editDone(); }
    if (event.key === 'Escape') { event.preventDefault(); state.editing = null; error(''); drawServers(); }
  });
  main.addEventListener('change', (event) => {
    const select = event.target.closest('select[data-network]');
    if (select) {
      if (select.value) state.networks[select.dataset.network] = select.value; else delete state.networks[select.dataset.network];
      drawServers();
      save();
    }
    if (event.target.id === 'dns-empty') drawNetworks();
  });
  main.querySelector('#dns-filter').addEventListener('input', drawNetworks);
  main.querySelector('#dns-ip').addEventListener('input', () => error(''));

  drawServers();
  drawNetworks();
  if (admin && !state.servers.length) say(t('networks.first_server'));
}
