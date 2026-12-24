// maintenance.js - « Paramètres > Maintenance LibreNMS » (3.0.4): a few harmless LibreNMS commands, each explained,
// run by the server within a minute (maintenance.json) and shown in a read-only terminal: the command, its output while
// it runs, then its state and what it means; under them, the logs of the server (server-logs.js). Administrators only;
// the server checks it again.
// micasama - GPL-3.0-or-later

import { html, render } from '../core/html.js';
import { t } from '../core/i18n.js';
import { loadOptional, forget, DataError } from '../core/data.js';
import { icon } from '../core/icons.js';
import { canWrite, request, ApiError } from '../core/api.js';
import { compare } from '../core/format.js';
import { copy } from './commands.js';
import { serverLogs } from './server-logs.js';

const ON_SWITCH = { ping: 'lnms device:ping', poll: 'lnms device:poll', discover: 'lnms device:discover' };
const ON_LIBRENMS = { fetch_ouis: 'lnms maintenance:fetch-ouis --force', validate: './validate.php' };
const LEVEL = { waiting: 'info', running: 'info', done: 'ok', warning: 'warning', failed: 'critical' };
const ACTIVE = ['waiting', 'running'];
const POLL_SECONDS = 2;
const LATE_SECONDS = 180;        // a request starts within a minute, or after the task that is running
const RECENT_SECONDS = 600;      // results still shown when the page is opened again
const TONES = [[/^\[OK\]|^Success|^>>>/, 'ok'], [/^\[WARN\]/, 'warning'], [/^\[FAIL\]|\/100%$/, 'critical'], [/^(#|=|-)/, 'dim']];

const seconds = () => Date.now() / 1000;
const tone = (text) => (TONES.find(([pattern]) => pattern.test(text)) || [null, ''])[1];

// `lnms device:discover` came with LibreNMS 25.12 (librepulse/server/lnms.py does the same choice). Version not read
// (LibreNMS without its git): the present name; the terminal shows the command that really ran.
function commandLine(name, deviceId, version) {
  const [major, minor] = String(version).split('.').map(Number);
  if (name === 'discover' && major > 0 && (major < 25 || (major === 25 && minor < 12))) return `./discovery.php -h ${deviceId}`;
  return name in ON_SWITCH ? `${ON_SWITCH[name]} ${deviceId}` : ON_LIBRENMS[name];
}

function duration(run) {
  const s = Math.max(0, Math.round((run.finished_at ?? seconds()) - run.started_at));
  return s < 60 ? t('maintenance.seconds', { count: s }) : t('maintenance.minutes', { minutes: Math.floor(s / 60), seconds: s % 60 });
}

function stateText(run) {
  if (run.state === 'waiting') return t('maintenance.state.waiting');
  const text = run.code === 'validate_findings' ? t('maintenance.findings', { count: run.values.count }) : t(`maintenance.state.${run.state}`);
  return `${text} · ${duration(run)}`;
}

function meaning(run) {
  if (run.state === 'waiting') return seconds() - run.asked_at > LATE_SECONDS ? t('maintenance.late') : t('maintenance.soon');
  return run.code ? t(`maintenance.result.${run.code}`, run.values) : '';
}

function terminal(run, name) {
  const lines = run.output ? run.output.replace(/\n+$/, '').split('\n') : [];
  return html`<div class="terminal"><div class="terminal-bar">${icon('code', 14)}<span>${t('maintenance.terminal')}${name ? ` · ${name}` : ''}</span>
      <em class="terminal-state ${LEVEL[run.state]}" role="status">${stateText(run)}</em>
      ${ACTIVE.includes(run.state) ? '' : html`<button type="button" data-copy="${run.command}">${t('commands.copy')}</button>
        <button type="button" data-close="${run.command}">${t('common.close')}</button>`}</div>
    <pre tabindex="0" aria-label="${t('maintenance.output')}"><b class="ok">$</b> <b>${run.line}</b>
${run.truncated ? html`<span class="dim">${t('maintenance.truncated')}</span>
` : ''}${lines.map((l) => html`<span class="${tone(l)}">${l}</span>
`)}</pre>
    ${meaning(run) ? html`<p class="${LEVEL[run.state]}">${meaning(run)}</p>` : ''}</div>`;
}

// confirmed(button) and apiFailed(error): those of the dialog.
export async function maintenance(box, { confirmed, apiFailed }) {
  if (!canWrite()) {
    render(box, html`<p class="settings-note">${t('maintenance.admin')}</p>`);
    return;
  }
  const [doc, server] = await Promise.all([loadOptional('switches'), loadOptional('server')].map((p) => p.catch((error) => {
    if (!(error instanceof DataError)) throw error;
    return null;
  })));
  const switches = doc ? [...doc.switches].sort((a, b) => compare(a.name, b.name)) : [];
  const nameOf = (id) => (switches.find((s) => s.device_id === id) || { name: '' }).name;
  const check = server && server.checks.find((c) => c.id === 'librenms_version');
  const version = check ? check.values.version : '';
  const shown = new Map();     // command -> its run, or the request waiting to start
  const closed = new Set();    // ids of the runs whose terminal was closed
  let timer = null;

  const row = (name) => html`<div class="maintenance-row"><div class="maintenance-text"><b>${t(`maintenance.${name}.title`)}</b>
      <p>${t(`maintenance.${name}.what`)}</p><p><strong>${t('maintenance.when')}</strong> ${t(`maintenance.${name}.when`)}</p>
      <small><code data-line="${name}"></code> · ${t(`maintenance.${name}.time`)}</small></div>
      <button type="button" class="dialog-button" data-run="${name}">${t(`maintenance.${name}.button`)}</button></div>
    <div data-terminal="${name}"></div>`;
  render(box, html`<p class="settings-note">${t('maintenance.help')}</p>
    ${switches.length ? html`<label class="settings-label">${t('maintenance.on_switch')}</label>
    <label class="settings-field maintenance-switch">${t('maintenance.switch')} <select>${switches.map((s) => html`<option value="${s.device_id}">${s.name}${s.entity ? ` · ${s.entity}` : ''}</option>`)}</select></label>
    <div>${Object.keys(ON_SWITCH).map(row)}</div>` : ''}
    <label class="settings-label">${t('maintenance.on_librenms')}</label>
    <div>${Object.keys(ON_LIBRENMS).map(row)}</div>
    <label class="settings-label">${t('logs.title')}</label>
    <div class="server-logs"></div>`);
  serverLogs(box.querySelector('.server-logs'));

  const select = box.querySelector('.maintenance-switch select');
  const deviceId = () => (select ? Number(select.value) : null);
  const lines = () => box.querySelectorAll('[data-line]').forEach((c) => { c.textContent = commandLine(c.dataset.line, deviceId(), version); });
  const draw = () => {
    box.querySelectorAll('[data-terminal]').forEach((place) => {
      const run = shown.get(place.dataset.terminal);
      const before = place.querySelector('pre');
      const follow = !before || before.scrollTop + before.clientHeight >= before.scrollHeight - 20;
      const top = before ? before.scrollTop : 0;
      if (run && !closed.has(run.id)) render(place, terminal(run, nameOf(run.device_id)));
      else place.replaceChildren();
      const after = place.querySelector('pre');
      if (after) after.scrollTop = follow ? after.scrollHeight : top;
    });
    const active = [...shown.values()].some((r) => ACTIVE.includes(r.state));
    box.querySelectorAll('[data-run]').forEach((b) => { b.disabled = active; });
    return active;
  };
  const read = async () => {
    forget('maintenance');
    let runs = [];
    try {
      runs = ((await loadOptional('maintenance')) || { runs: [] }).runs;
    } catch (error) {
      if (!(error instanceof DataError)) throw error;     // unreadable just now: asked again at the next turn
    }
    for (const run of runs) {
      const before = shown.get(run.command);
      const waiting = before && before.state === 'waiting' && before.id !== run.id;
      const old = run.finished_at !== null && seconds() - run.finished_at > RECENT_SECONDS;
      if (!waiting && (before || !old)) shown.set(run.command, run);
    }
  };
  const follow = async () => {
    clearTimeout(timer);
    await read();
    if (box.isConnected && draw()) timer = setTimeout(follow, POLL_SECONDS * 1000);
  };

  if (select) {
    const [, current] = window.location.hash.match(/^#\/switch\/(\d+)/) || [];
    if (switches.some((s) => String(s.device_id) === current)) select.value = current;
    select.addEventListener('change', lines);
  }
  lines();
  box.addEventListener('click', async (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.dataset.close) {
      closed.add(shown.get(button.dataset.close).id);
      draw();
    } else if (button.dataset.copy) {
      const run = shown.get(button.dataset.copy);
      copy(`$ ${run.line}\n${run.output}`, button);
    } else if (button.dataset.run && confirmed(button)) {
      const command = button.dataset.run;
      const id = command in ON_SWITCH ? deviceId() : null;
      const before = shown.get(command);
      const waiting = { id: '', command, device_id: id, line: commandLine(command, id, version), asked_at: seconds(), state: 'waiting', code: '', values: {}, output: '' };
      shown.set(command, waiting);
      draw();
      try {
        waiting.id = await request('maintenance', id === null ? { command } : { command, device_id: id });
        await follow();
      } catch (error) {
        if (!(error instanceof ApiError)) throw error;
        if (before) shown.set(command, before);
        else shown.delete(command);
        draw();
        apiFailed(error);
      }
    }
  });
  await follow();
}
