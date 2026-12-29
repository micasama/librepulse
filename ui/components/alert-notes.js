// alert-notes.js - « Ignorer » an alert of an equipment (machine, UPS, access point): the dialog that asks why (a comment is compulsory), and the blue « i » that
// shows it afterwards. Over the « i »: who ignored what, when and why; a click keeps the bubble open, with « Modifier » and
// « Signaler à nouveau ». The choices are in core/choices.js.
// micasama - GPL-3.0-or-later

import { html, render } from '../core/html.js';
import { t } from '../core/i18n.js';
import { canWrite, currentSession } from '../core/api.js';
import { dateTime } from '../core/format.js';
import { COMMENT_MAX, COMMENT_MIN, setAlertsIgnored } from '../core/choices.js';
import { alertDevice } from '../core/alerts.js';
import { chip } from './ui.js';

// code '': all the alerts of the machine are proposed
export const ignoreButton = (m, code = '') => html`<button type="button" class="detail-button alert-ignore" data-alert-ignore="${m.device_id}" data-code="${code}" title="${t('ignored_alerts.ignore_help')}">${t('ignored_ports.ignore')}</button>`;
export const noteBadge = (m) => (m.ignored.length ? html`<button type="button" class="note-i" data-alert-note="${m.device_id}" aria-label="${t('ignored_alerts.count', { count: m.ignored.length })}">i</button>` : '');
// Buttons at the end of a line.
export const alertTools = (m) => html`${noteBadge(m)}${m.reasons.length ? ignoreButton(m) : ''}`;
// A state that is itself an alert (« Ne répond plus », « Sur batterie »), with its button.
export const stateChip = (m, { level, text }, code) => html`<span class="eq-alert">${chip(level, text)}${m.reasons.some((r) => r.code === code) ? ignoreButton(m, code) : ''}</span>`;
// The alerts still reported, each with its button, then those ignored and their « i ».
export const alertChips = (m, reasons, text) => html`${reasons.map((r) => html`<span class="eq-alert">${chip(r.level, text(r))}${ignoreButton(m, r.code)}</span>`)}${m.ignored.length ? html`<span class="eq-alert">${chip('muted', t('ignored_alerts.count', { count: m.ignored.length }))}${noteBadge(m)}</span>` : ''}`;

const redraw = () => document.dispatchEvent(new CustomEvent('librepulse:settings'));
function choose(m, reasons, comment) {
  setAlertsIgnored(m.device_id, reasons, comment, currentSession().user);   // the server is told meanwhile
  closeBubble();
  redraw();
}

// ---- the dialog

function openDialog(m, reasons, code, old = '') {
  const dialog = document.createElement('dialog');
  dialog.className = 'modal alert-dialog';
  document.body.append(dialog);
  const line = (r) => html`<label class="alert-choice level-${r.level}"><input type="checkbox" value="${r.code}"${!code || r.code === code ? html` checked` : ''}><i class="ups-dot ${r.level}"></i><span>${m.text(r)}</span></label>`;
  render(dialog, html`<form method="dialog"><div class="dialog-head"><h2>${t(old ? 'ignored_alerts.edit_title' : 'ignored_alerts.title', { count: reasons.length })}</h2><button type="button" class="dialog-close" data-close title="${t('common.close')}">×</button></div>
    <p class="alert-machine">${m.name}</p><div class="alert-choices">${reasons.map(line)}</div>
    <label class="alert-comment"><span>${t('ignored_alerts.comment')} <em>${t('ignored_alerts.compulsory')}</em></span><textarea rows="3" maxlength="${COMMENT_MAX}" placeholder="${t('ignored_alerts.example')}">${old}</textarea></label>
    <p class="dialog-note">${t(canWrite() ? 'ignored_alerts.for_all' : 'ignored_alerts.for_me')} ${t('ignored_alerts.comes_back')}</p>
    <div class="dialog-foot"><button type="button" class="dialog-button secondary" data-close>${t('common.cancel')}</button><button type="submit" class="dialog-button" disabled>${t(old ? 'common.save' : 'ignored_alerts.confirm')}</button></div></form>`);
  const text = dialog.querySelector('textarea');
  const send = dialog.querySelector('[type="submit"]');
  const ticked = () => [...dialog.querySelectorAll('.alert-choice input:checked')].map((box) => box.value);
  const check = () => { send.disabled = text.value.trim().length < COMMENT_MIN || !ticked().length; };
  dialog.addEventListener('input', check);
  dialog.querySelector('form').addEventListener('submit', (event) => {
    event.preventDefault();
    if (send.disabled) return;
    const chosen = reasons.filter((r) => ticked().includes(r.code));
    dialog.close();
    choose(m, chosen, text.value);
  });
  dialog.querySelectorAll('[data-close]').forEach((button) => button.addEventListener('click', () => dialog.close()));
  dialog.addEventListener('close', () => dialog.remove());
  check();
  dialog.showModal();
  text.focus();
}

// ---- the bubble of the « i »

let bubble = null;
let anchor = null;
let pinned = false;
let leaving = 0;

function closeBubble() {
  clearTimeout(leaving);
  if (bubble) bubble.remove();
  [bubble, anchor, pinned] = [null, null, false];
}

function openBubble(button) {
  if (anchor === button) return;
  closeBubble();
  const m = alertDevice(button.dataset.alertNote);
  if (!m || !m.ignored.length) return;
  anchor = button;
  bubble = document.createElement('div');
  bubble.className = 'note-bubble';
  bubble.setAttribute('role', 'dialog');
  bubble.setAttribute('aria-label', t('ignored_alerts.count', { count: m.ignored.length }));
  const signature = ({ by, at }) => t(by ? 'ignored_alerts.by' : 'ignored_alerts.on', { user: by, date: dateTime(at) });
  render(bubble, html`${m.ignored.map((r) => html`<section><header><i class="ups-dot ${r.level}"></i>${m.text(r)}</header><p>${r.note.comment}</p><small>${signature(r.note)}</small>
      <div><button type="button" class="detail-button" data-note-edit="${r.code}">${t('device.edit')}</button><button type="button" class="detail-button" data-note-again="${r.code}">${t('ignored_ports.again')}</button></div></section>`)}`);
  document.body.append(bubble);
  const at = button.getBoundingClientRect();
  const box = bubble.getBoundingClientRect();
  const left = Math.min(Math.max(8, at.left + at.width / 2 - 34), window.innerWidth - box.width - 8);
  const above = at.bottom + box.height + 14 > window.innerHeight && at.top > box.height + 14;
  bubble.classList.toggle('above', above);
  bubble.style.left = `${left + window.scrollX}px`;
  bubble.style.top = `${(above ? at.top - box.height - 10 : at.bottom + 10) + window.scrollY}px`;
  bubble.style.setProperty('--tip', `${at.left + at.width / 2 - left}px`);
  bubble.addEventListener('click', (event) => {
    const { noteEdit, noteAgain } = event.target.dataset;
    const reason = m.ignored.find((r) => r.code === (noteEdit || noteAgain));
    if (!reason) return;
    if (noteAgain) choose(m, [reason], '');
    else {
      closeBubble();
      openDialog(m, [reason], reason.code, reason.note.comment);
    }
  });
}

// Once for the whole page, whatever view draws the buttons.
document.addEventListener('click', (event) => {
  const ignore = event.target.closest('[data-alert-ignore]');
  const note = event.target.closest('[data-alert-note]');
  if (ignore) {
    const m = alertDevice(ignore.dataset.alertIgnore);
    // alone: a point of the health report, ignored one at a time
    if (m && m.reasons.length) openDialog(m, m.alone ? m.reasons.filter((r) => r.code === ignore.dataset.code) : m.reasons, ignore.dataset.code);
  } else if (note) {
    if (anchor === note && pinned) closeBubble();
    else {
      openBubble(note);
      pinned = true;
    }
  } else if (bubble && !bubble.contains(event.target)) closeBubble();
});
document.addEventListener('pointerover', (event) => {
  if (event.pointerType === 'touch') return;
  const note = event.target.closest('[data-alert-note]');
  if (note || (bubble && bubble.contains(event.target))) {
    clearTimeout(leaving);
    if (note && !pinned) openBubble(note);
  } else if (bubble && !pinned) {
    clearTimeout(leaving);
    leaving = setTimeout(closeBubble, 250);
  }
});
document.addEventListener('keydown', (event) => event.key === 'Escape' && closeBubble());
window.addEventListener('hashchange', closeBubble);
