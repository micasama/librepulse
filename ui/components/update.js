// update.js - « Paramètres > Mise à jour » (3.3.1): the version installed, the one published on GitHub, and one button
// to install it. The server does it within a minute, as root (librepulse/server/update.py): download, checks,
// install.sh, final check. The page only asks, then shows the steps. Administrators only; the server checks it again.
// micasama - GPL-3.0-or-later

import { html, render } from '../core/html.js';
import { t } from '../core/i18n.js';
import { dateTime } from '../core/format.js';
import { loadOptional, forget, DataError } from '../core/data.js';
import { canWrite, update as ask, ApiError } from '../core/api.js';
import { loadNews, newerRelease } from '../core/news.js';
import { copy } from './commands.js';

const STEPS = ['download', 'precheck', 'install', 'verify'];
const POLL_SECONDS = 3;
const LATE_SECONDS = 180;        // a request starts within a minute
const FAILED_CHECK = ['no_release', 'unreachable'];

const now = () => Date.now() / 1000;
const line = (level, mark, text, small = '') => html`<div class="check-line ${level}"><b>${mark}</b><div>${text}${small ? html`<small>${small}</small>` : ''}</div></div>`;
const row = (title, what, button = '') => html`<div class="maintenance-row"><div class="maintenance-text"><b>${title}</b><p>${what}</p></div>${button}</div>`;
const askButton = (what, label, quiet = false) => html`<button type="button" class="dialog-button${quiet ? ' secondary' : ''}" data-update="${what}">${label}</button>`;

async function installedVersion() {
  forget('meta');
  try {
    const meta = await loadOptional('meta');
    return meta ? meta.generator.version : '';
  } catch (error) {
    if (!(error instanceof DataError)) throw error;
    return '';
  }
}

// The newest of the version read with the news and of the one the last search found.
function published(news, doc, installed) {
  const found = [news && news.release, doc && doc.latest].filter(Boolean).filter((release) => newerRelease({ release }, installed));
  return found.reduce((best, r) => (best && !newerRelease({ release: r }, best.version) ? best : r), null);
}

function steps(run) {
  const all = run.what === 'back' ? STEPS.slice(1) : STEPS;
  const at = all.indexOf(run.step);
  return html`<div class="settings-list update-steps" role="status">${all.map((name, i) => (i < at ? line('ok', '✓', t(`update.step.${name}`), t(`update.step_done.${name}`))
    : i === at ? line('info', '…', t(`update.step.${name}`), t(`update.step_now.${name}`)) : line('muted', String(i + 1), t(`update.step.${name}`))))}</div>`;
}

const output = (run) => (run.output ? html`<details class="update-output"><summary>${t('update.details')}</summary>
  <div class="terminal"><div class="terminal-bar"><span>${t('update.output')}</span><button type="button" data-copy-output>${t('commands.copy')}</button></div>
  <pre tabindex="0">${run.output}</pre></div></details>` : '');

function result(run) {
  const at = t('update.by', { date: dateTime(run.finished_at), user: run.user || '?' });
  const text = t(`update.result.${run.code}`, { from: run.version_from, to: run.version_to || '?', version: '', needed: '', free: '', ...run.values });
  const safe = ['by_hand', 'interrupted'].includes(run.code) ? '' : line('ok', '✓', t('update.unchanged'), t('update.still', { version: run.version_from }));
  return html`<div class="settings-list">${run.state === 'failed' ? [line('critical', '✕', text, at), safe]
    : run.state === 'warning' ? line('warning', '!', text, at) : line('ok', '✓', text, at)}</div>${output(run)}`;
}

function page({ enabled, doc, waiting, installed, news }) {
  const run = doc && doc.run;
  const release = published(news, doc, installed);
  const running = run && run.state === 'running';
  const busy = running || waiting;
  if (running) return html`<label class="settings-label">${t(run.what === 'back' ? 'update.going_back' : 'update.in_progress', { version: run.version_to || '…' })}</label>
    ${steps(run)}<p class="settings-note">${t('update.leave')}</p>${output(run)}`;
  const again = run && run.code === 'interrupted';     // the new version may be there, half installed: run it again
  const failed = doc && doc.check_error && FAILED_CHECK.includes(doc.check_error);
  const state = failed ? t(`update.search.${doc.check_error}`) : release ? '' : doc && doc.checked_at ? t('update.search.none', { date: dateTime(doc.checked_at) }) : t('update.search.never');
  const wait = waiting ? html`<p class="settings-note" role="status">${t(now() - waiting.at > LATE_SECONDS ? 'update.late' : 'update.soon')}</p>` : '';
  const back = doc && doc.previous && doc.previous !== installed ? doc.previous : '';
  const off = busy || !enabled;
  return html`<label class="settings-label">${t(release ? 'update.available' : 'update.title')}</label>
    <div class="update-versions"><span>${t('update.installed')} <b>${installed || '?'}</b></span>
      ${release ? html`<i aria-hidden="true">→</i><span class="new">${t('update.published')} <b>${release.version}</b></span>
      <a class="text-link" href="${release.url}" target="_blank" rel="noopener noreferrer">${t('update.news')}</a>` : ''}</div>
    ${state && !again ? html`<p class="settings-note">${state}</p>` : ''}
    ${enabled ? '' : html`<p class="settings-note">${t('update.off')}</p>`}
    ${release || again ? row(t('update.install.title'), t('update.install.what'), askButton('install', t('update.install.button')))
    : row(t('update.check.title'), t('update.check.what'), askButton('check', t('update.check.button'), true))}
    ${wait}
    ${run && run.finished_at ? html`<label class="settings-label">${t('update.last')}</label>${result(run)}` : ''}
    ${back ? html`<label class="settings-label">${t('update.keep')}</label>${row(t('update.back.title', { version: back }), t('update.back.what'), askButton('back', t('update.back.button'), true))}` : ''}
    ${off ? html`<span data-off hidden></span>` : ''}`;
}

// confirmed(button) and apiFailed(error): those of the dialog.
export async function update(box, { confirmed, apiFailed }) {
  if (!canWrite()) {
    render(box, html`<p class="settings-note">${t('update.admin')}</p>`);
    return;
  }
  const news = await loadNews();
  let installed = await installedVersion();
  let answer = { enabled: true, update: null };
  let waiting = null;            // { id, at, what, run, checked }: the request not started yet
  let timer = null;

  const draw = () => {
    const open = box.querySelector('.update-output[open]') !== null;
    render(box, page({ enabled: answer.enabled, doc: answer.update, waiting, installed, news }));
    if (box.querySelector('[data-off]')) box.querySelectorAll('[data-update]').forEach((b) => { b.disabled = true; });
    const details = box.querySelector('.update-output');
    if (details && open) details.open = true;
    const pre = box.querySelector('.update-output pre');
    if (pre) pre.scrollTop = pre.scrollHeight;
  };
  const started = (doc) => Boolean(doc) && (waiting.what === 'check' ? doc.checked_at !== waiting.checked : Boolean(doc.run) && doc.run.id === waiting.id);
  const read = async () => {
    try {
      answer = await ask('state');
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;     // the page itself is being replaced: asked again
      if (!waiting && !(answer.update && answer.update.run && answer.update.run.state === 'running')) apiFailed(error);
      return;
    }
    if (waiting && started(answer.update)) waiting = null;
  };
  const follow = async () => {
    clearTimeout(timer);
    const before = answer.update && answer.update.run && answer.update.run.state === 'running';
    await read();
    const running = answer.update && answer.update.run && answer.update.run.state === 'running';
    if (before && !running) installed = await installedVersion();
    if (!box.isConnected) return;
    draw();
    if (running || waiting) timer = setTimeout(follow, POLL_SECONDS * 1000);
  };

  box.addEventListener('click', async (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    if ('copyOutput' in button.dataset) {
      copy(answer.update.run.output, button);
      return;
    }
    const what = button.dataset.update;
    if (!what || (what !== 'check' && !confirmed(button))) return;
    const doc = answer.update || {};
    button.disabled = true;
    try {
      const { request } = await ask(what);
      waiting = { id: request, at: now(), what, checked: doc.checked_at };
      draw();
      timer = setTimeout(follow, POLL_SECONDS * 1000);
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      button.disabled = false;
      apiFailed(error);
    }
  });
  await follow();
}
