// server.js - the server under LibreNMS and this software: state of the services, LibreNMS polling, tasks of
// LibrePulse, HTTPS certificate, backups, and the requests made from the interface (server.json, written every
// minute by `librepulse tasks`). Administrators can restart a stopped service, make or delete a backup, check the
// certificate again; any signed-in user can ask for a collection now.
// micasama - GPL-3.0-or-later

import { html, render } from '../core/html.js';
import { t, code } from '../core/i18n.js';
import { loadOptional, forget } from '../core/data.js';
import { dateTime, relative, number } from '../core/format.js';
import { icon } from '../core/icons.js';
import { API_URL } from '../core/settings.js';
import { canWrite, canRequest, request, ApiError } from '../core/api.js';
import { chip, pageHeader, empty } from '../components/ui.js';

const LEVEL = { ok: 'ok', warning: 'warning', critical: 'critical', unknown: 'muted' };
const REQUEST_LEVEL = { pending: 'info', running: 'info', done: 'ok', failed: 'critical', refused: 'warning' };
const GROUPS = ['system', 'librenms', 'librepulse'];
const POLL_SECONDS = 20;

function bytes(n) {
  if (n >= 1e9) return `${number(n / 1e9, 1)} GB`;
  if (n >= 1e6) return `${number(n / 1e6, 1)} MB`;
  return `${number(n / 1e3, 0)} kB`;
}

// Words of one check, from its code and figures (the server never sends sentences).
function detail(c) {
  const v = c.values || {};
  const params = { ...v, count: v.count ?? v.late ?? v.stale };
  if (v.at) params.ago = relative(v.at);
  if (v.since) params.since = dateTime(v.since);
  if (v.free_bytes !== undefined) params.free = bytes(v.free_bytes);
  if (v.percent !== undefined) params.percent = number(v.percent, 1);
  const text = t(`server.code.${c.code}`, params);
  return c.unit ? html`<code>${c.unit}</code> · ${text}` : text;
}

function checksCard(doc, admin) {
  return GROUPS.map((group) => {
    const items = doc.checks.filter((c) => c.group === group);
    if (!items.length) return '';
    return html`<section class="card"><h2>${t(`server.group.${group}`)}</h2>
      <table class="data"><tbody>${items.map((c) => html`<tr>
        <th scope="row">${t(`server.check.${c.id}`)}</th>
        <td>${chip(LEVEL[c.state] || 'muted', t(`server.state.${c.state}`))}</td>
        <td>${detail(c)}</td>
        <td>${admin && c.restartable ? html`<button type="button" class="button small" data-action="restart" data-unit="${c.unit}">${icon('refresh', 13)}${t('server.restart')}</button>` : ''}</td>
      </tr>`)}</tbody></table></section>`;
  });
}

function certificateCard(cert, admin) {
  const button = admin ? html`<button type="button" class="button small ghost" data-action="ssl_check">${t('server.check_again')}</button>` : '';
  if (!cert) return '';
  return html`<section class="card"><h2>${t('server.certificate')} ${button}</h2>
    ${cert.error ? html`<p>${chip('critical', t('server.state.critical'))} <code>${cert.error}</code></p>` : ''}
    <table class="facts"><tbody>
      <tr><th scope="row">${t('server.address')}</th><td><code>${cert.url}</code></td></tr>
      ${cert.subject ? html`<tr><th scope="row">${t('server.subject')}</th><td>${cert.subject}${cert.self_signed ? html` ${chip('info', t('server.self_signed'))}` : ''}</td></tr>` : ''}
      ${cert.issuer ? html`<tr><th scope="row">${t('server.issuer')}</th><td>${cert.issuer}</td></tr>` : ''}
      ${cert.not_after ? html`<tr><th scope="row">${t('server.valid_until')}</th><td>${dateTime(cert.not_after)} (${t('server.days_left', { count: cert.days_left })})</td></tr>` : ''}
      ${cert.names && cert.names.length ? html`<tr><th scope="row">${t('server.names')}</th><td>${cert.names.map((n) => html`<code class="pill">${n}</code> `)}</td></tr>` : ''}
      <tr><th scope="row">${t('server.old_tls')}</th><td>${cert.old_tls && cert.old_tls.length ? chip('warning', cert.old_tls.join(', ')) : chip('ok', t('server.old_tls_refused'))}</td></tr>
      <tr><th scope="row">${t('server.checked')}</th><td>${relative(cert.checked_at)}</td></tr>
    </tbody></table></section>`;
}

function backupsCard(backups, admin) {
  const head = admin ? html`<button type="button" class="button small" data-action="backup">${t('server.backup_now')}</button>` : '';
  return html`<section class="card"><h2>${t('server.backups', { count: backups.length })} ${head}</h2>
    ${backups.length ? html`<table class="data compact"><tbody>${backups.map((b) => html`<tr>
      <td>${admin && API_URL ? html`<a href="${new URL(`backups/${b.file}`, API_URL).href}" download>${icon('download', 13)} ${b.file}</a>` : b.file}</td>
      <td>${dateTime(b.created_at)}</td><td>${bytes(b.size_bytes)}</td>
      <td>${admin ? html`<button type="button" class="button small ghost" data-action="delete_backup" data-file="${b.file}">${t('common.remove')}</button>` : ''}</td>
    </tr>`)}</tbody></table>` : empty(t('server.no_backup'))}
    <p class="help">${t('server.backup_help')}</p></section>`;
}

function requestsCard(requests) {
  return html`<section class="card" id="requests"><h2>${t('server.requests')}</h2>
    ${requests.length ? html`<div class="table-wrap"><table class="data compact"><thead><tr><th>${t('server.when')}</th><th>${t('server.action')}</th>
      <th>${t('server.target')}</th><th>${t('server.who')}</th><th>${t('port.status')}</th><th>${t('server.result')}</th></tr></thead>
      <tbody>${requests.map((r) => html`<tr><td>${r.requested_at ? relative(r.requested_at) : ''}</td><td>${code('request', r.action)}</td>
        <td><code>${r.target}</code></td><td>${r.user}</td><td>${chip(REQUEST_LEVEL[r.state] || 'muted', code('request_state', r.state))}</td>
        <td><small>${r.message}</small></td></tr>`)}</tbody></table></div>` : empty(t('server.no_request'))}
    <p class="help">${t('server.requests_help')}</p></section>`;
}

export async function show(main) {
  const admin = canWrite();
  let timer = null;
  let stopped = false;
  const draw = async () => {
    forget('server');
    const doc = await loadOptional('server');
    const actions = canRequest() ? html`<button type="button" class="button" data-action="collect">${icon('refresh', 14)}${t('server.collect_now')}</button>` : '';
    render(main, html`${pageHeader(t('server.title'), doc ? t('server.subtitle', { ago: relative(doc.generated_at) }) : '', actions)}
      <p class="form-message" id="server-message" role="status"></p>
      ${doc ? html`${checksCard(doc, admin)}${certificateCard(doc.certificate, admin)}${backupsCard(doc.backups, admin)}${requestsCard(doc.requests)}`
        : html`<section class="card">${empty(t('server.no_document'))}</section>`}`);
  };
  const message = (text, level) => {
    const m = main.querySelector('#server-message');
    m.textContent = text;
    m.className = `form-message ${level}`;
  };
  main.addEventListener('click', async (event) => {
    const button = event.target.closest('button[data-action]');
    if (!button) return;
    const { action } = button.dataset;
    const args = action === 'restart' ? { unit: button.dataset.unit } : action === 'delete_backup' ? { file: button.dataset.file } : {};
    button.disabled = true;
    try {
      await request(action, args);
      message(t('server.requested'), 'ok');
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      message(t(`api.${error.code}`), 'critical');
      button.disabled = false;
    }
  });
  await draw();
  const tick = async () => {
    if (stopped) return;
    const keep = main.querySelector('#server-message');
    const text = keep ? [keep.textContent, keep.className] : null;
    try {
      await draw();
    } catch (error) {
      return;                     // shown at the next successful draw; keep polling
    } finally {
      if (!stopped) timer = setTimeout(tick, POLL_SECONDS * 1000);
    }
    if (text && text[0]) message(text[0], text[1].replace('form-message ', ''));
  };
  timer = setTimeout(tick, POLL_SECONDS * 1000);
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}
