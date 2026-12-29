// server-logs.js - « Paramètres > Maintenance LibreNMS > Logs du serveur » (3.1): the end of one log of the server,
// chosen in a list, read-only. Those of LibreNMS and LibrePulse are read at once; those of the system come within a
// minute (only root may read them, see server/logs.php). Level, search, copy and download work on the lines read.
// Administrators only; the server checks it again.
// micasama - GPL-3.0-or-later

import { html, render } from '../core/html.js';
import { t } from '../core/i18n.js';
import { time } from '../core/format.js';
import { readLog, ApiError } from '../core/api.js';
import { download } from '../core/download.js';
import { copy } from './commands.js';

const LOGS = { librenms: ['librenms', 'daily'], librepulse: ['collect', 'tasks', 'news', 'loops', 'desk_map', 'install'], system: ['web', 'php', 'database', 'cron', 'system'] };
const LINES = [200, 500, 1000];
const LEVELS = ['all', 'warning', 'critical'];
const FOLLOW_SECONDS = 5;
const LATE_SECONDS = 180;       // a system log is read within a minute
// What programs write: LibreNMS and MariaDB [ERROR], nginx [error], PHP-FPM « ERROR: », daily.sh « Returned: 1 »
const CRITICAL = /\[(?:error|crit|critical|alert|emerg|emergency|fatal)\]|\b(?:ERROR|ALERT|CRITICAL|FATAL)\b|PHP (?:Fatal|Parse) error|^Traceback|\bReturned: [1-9]/i;
const WARNING = /\[(?:warn|warning)\]|\bWARNING\b|PHP Warning/i;
const FOLLOWS = /^(?:\s+\S|#\d+ |\[?(?:stacktrace|previous exception)\]?|Stack trace:|"\})/i;    // rest of the message above

// [{ text, level }]: a line that goes on with the message above takes its level.
export function levels(lines) {
  let level = '';
  return lines.map((text) => {
    if (!FOLLOWS.test(text)) level = text.match(/\[(?:debug|info|notice|note)\]/i) ? '' : CRITICAL.test(text) ? 'critical' : WARNING.test(text) ? 'warning' : '';
    return { text, level };
  });
}

function marked(text, wanted) {
  if (!wanted) return text;
  const out = [];
  const low = text.toLowerCase();
  let from = 0;
  for (let at = low.indexOf(wanted); at >= 0 && low.length === text.length; at = low.indexOf(wanted, from)) {
    out.push(text.slice(from, at), html`<mark>${text.slice(at, at + wanted.length)}</mark>`);
    from = at + wanted.length;
  }
  return [...out, text.slice(from)];
}

export function serverLogs(box) {
  render(box, html`<div class="log-tools">
      <label class="log-which">${t('logs.which')}<select data-log="name">${Object.entries(LOGS).map(([group, names]) => html`<optgroup label="${t(`logs.group.${group}`)}">${names.map((n) => html`<option value="${n}">${t(`logs.name.${n}`)}</option>`)}</optgroup>`)}</select></label>
      <label>${t('logs.level')}<select data-log="level">${LEVELS.map((l) => html`<option value="${l}">${t(`logs.levels.${l}`)}</option>`)}</select></label>
      <label>${t('logs.lines')}<select data-log="lines">${LINES.map((n) => html`<option value="${n}">${t('logs.last', { count: n })}</option>`)}</select></label>
      <label class="log-find">${t('logs.find')}<input type="search" data-log="find" placeholder="${t('logs.find_hint')}"></label></div>
    <p class="log-what"><span></span> <code></code></p>
    <div class="terminal"><div class="terminal-bar"><span>${t('logs.read_only')}</span>
      <label class="log-live"><input type="checkbox" data-log="follow" checked>${t('logs.follow')}</label>
      <em class="terminal-state" role="status"></em>
      <button type="button" data-log-copy>${t('commands.copy')}</button><button type="button" data-log-save>${t('logs.download')}</button></div>
      <pre tabindex="0" aria-label="${t('logs.output')}"></pre><p hidden></p></div>`);
  const field = (name) => box.querySelector(`[data-log="${name}"]`);
  const pre = box.querySelector('pre');
  const state = box.querySelector('.terminal-state');
  const note = box.querySelector('.terminal > p');
  let answer = null;
  let problem = '';
  let asked = 0;           // when the log on screen was chosen
  let turn = 0;            // an answer that comes after another choice is dropped
  let timer = null;

  const shown = () => {
    const level = field('level').value;
    const wanted = field('find').value.trim().toLowerCase();
    return levels(answer ? answer.lines : []).filter((l) => (level === 'all' || l.level === 'critical' || l.level === level)
      && l.text.toLowerCase().includes(wanted));
  };
  const message = (lines) => {
    if (problem) return t(`logs.problem.${problem}`);
    if (!answer) return '';
    if (answer.state === 'waiting') return Date.now() - asked > LATE_SECONDS * 1000 ? t('logs.late') : t('logs.state.waiting');
    if (answer.state !== 'ok') return t(`logs.state.${answer.state}`);
    if (!answer.lines.length) return t('logs.empty');
    return lines.length ? '' : t('logs.none');
  };
  const draw = () => {
    const lines = shown();
    const count = (level) => lines.filter((l) => l.level === level && !FOLLOWS.test(l.text)).length;
    const [errors, warnings] = [count('critical'), count('warning')];
    const bottom = pre.scrollTop + pre.clientHeight >= pre.scrollHeight - 20;
    const top = pre.scrollTop;
    const wanted = field('find').value.trim().toLowerCase();
    render(pre, html`${lines.map((l) => html`<span class="${l.level}">${marked(l.text, wanted)}</span>
`)}`);
    pre.scrollTop = bottom ? pre.scrollHeight : top;
    box.querySelector('.log-what span').textContent = t(`logs.what.${field('name').value}`);
    box.querySelector('.log-what code').textContent = answer ? answer.source : '';
    const read = answer && answer.state === 'ok';
    const found = [errors ? t('logs.errors', { count: errors }) : '', warnings ? t('logs.warnings', { count: warnings }) : ''].filter(Boolean);
    state.className = `terminal-state ${!read ? 'info' : errors ? 'critical' : warnings ? 'warning' : 'ok'}`;
    state.textContent = !read ? t(problem || (answer && answer.state !== 'waiting') ? 'logs.not_read' : 'logs.reading')
      : `${found.join(' · ') || t('logs.nothing')} · ${time(answer.read_at)}`;
    note.textContent = message(lines);
    note.hidden = !note.textContent;
    box.querySelectorAll('[data-log-copy], [data-log-save]').forEach((b) => { b.disabled = !lines.length; });
  };
  const load = async () => {
    clearTimeout(timer);
    const mine = ++turn;
    if (!document.hidden) {
      try {
        const got = await readLog(field('name').value, Number(field('lines').value));
        if (mine !== turn) return;
        answer = got;
        problem = '';
      } catch (error) {
        if (!(error instanceof ApiError)) throw error;
        if (mine !== turn) return;
        problem = error.code === 'refused' ? 'refused' : 'failed';
      }
      if (!box.isConnected) return;
      draw();
    }
    // a system log asked is waited for, followed or not
    if (field('follow').checked || (answer && answer.pending)) timer = setTimeout(() => { if (box.isConnected) load(); }, FOLLOW_SECONDS * 1000);
  };
  const restart = () => {
    answer = null;
    problem = '';
    asked = Date.now();
    pre.replaceChildren();
    draw();
    return load();
  };

  box.addEventListener('change', (event) => {
    const name = event.target.dataset.log;
    if (name === 'name' || name === 'lines') restart();
    else if (name === 'level') draw();
    else if (name === 'follow') load();
  });
  field('find').addEventListener('input', draw);
  field('find').addEventListener('keydown', (event) => { if (event.key === 'Enter') event.preventDefault(); });   // the dialog is a form
  box.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    const text = `${shown().map((l) => l.text).join('\n')}\n`;
    if ('logCopy' in button.dataset) copy(text, button);
    else if ('logSave' in button.dataset) download(new Blob([text], { type: 'text/plain' }), `${field('name').value}.log`);
  });
  return restart();
}
