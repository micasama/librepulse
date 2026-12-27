// boards.js - dashboards of the account on the home page (3.2): the button beside the search field, its menu (mine, those
// shared with me), and the dialog of one dashboard (name, entities shown, who may see it, the one opened first).
// micasama - GPL-3.0-or-later

import { html, render } from '../core/html.js';
import { t } from '../core/i18n.js';
import { icon } from '../core/icons.js';
import { accountActive, accountName, addBoard, boardLocked, changeBoard, currentBoard, MAX_BOARDS, myBoards, NAME_MAX, removeBoard, sharedBoards, showBoard } from '../core/account.js';
import { currentSession } from '../core/api.js';

const TONES = 6;
const tone = (name) => [...name].reduce((n, c) => (n * 31 + c.codePointAt(0)) % 997, 7) % TONES;
const avatar = (name) => html`<span class="board-avatar tone-${tone(name)}" aria-hidden="true">${[...name].slice(0, 2).join('').toUpperCase()}</span>`;
const title = (board) => board.name || t('boards.first_name');

export function boardButton() {
  if (!accountActive()) return '';
  const board = currentBoard();
  return html`<div class="board-pick"><button type="button" class="board-button" data-board-menu aria-haspopup="true" aria-expanded="false" title="${t('boards.button_help')}">${avatar(accountName())}
      <span class="board-title"><small>${accountName()}</small><b>${title(board)}</b></span>${icon('chevron', 15)}</button>
    <div class="board-menu" hidden></div></div>`;
}

// Above a dashboard shared by someone else.
export function boardNote() {
  if (!boardLocked()) return '';
  const board = currentBoard();
  return html`<div class="board-note">${icon('people', 17)}<span>${t('boards.locked', { name: title(board), owner: board.owner_name })}</span>
    <button type="button" class="button" data-board-copy${myBoards().length < MAX_BOARDS ? '' : ' disabled'}>${t('boards.copy')}</button></div>`;
}

function menu() {
  const now = currentBoard();
  const line = (b) => {
    const here = b.owner === now.owner && b.id === now.id;
    const note = b.owner ? t('boards.by', { owner: b.owner_name }) : [b.opening ? t('boards.opening_short') : '', b.shared ? t('boards.shared_short') : ''].filter(Boolean).join(' · ');
    return html`<button type="button" class="board-line${here ? ' on' : ''}" data-board="${b.owner}:${b.id}" aria-current="${String(here)}">${icon(b.owner ? 'people' : 'dashboard', 16)}<span>${title(b)}</span>${note ? html`<em>${note}</em>` : ''}</button>`;
  };
  const shared = sharedBoards();
  return html`<div class="board-who">${avatar(accountName())}<span class="board-title"><b>${accountName()}</b><small>${t(currentSession().admin ? 'boards.admin' : 'boards.reader')}</small></span></div>
    <div class="board-list"><b class="board-head">${t('boards.mine')}</b>${myBoards().map(line)}
    ${shared.length ? html`<b class="board-head">${t('boards.others')}</b>${shared.map(line)}` : ''}</div>
    <div class="board-actions"><button type="button" class="board-line" data-board-new${myBoards().length < MAX_BOARDS ? '' : ' disabled'}>${icon('plus', 16)}<span>${t('boards.new')}</span></button>
    ${now.owner ? '' : html`<button type="button" class="board-line" data-board-edit>${icon('pencil', 16)}<span>${t('boards.edit', { name: title(now) })}</span></button>`}</div>`;
}

const redraw = () => document.dispatchEvent(new CustomEvent('librepulse:settings'));

// board: null for a new one
function openBoard(board, network) {
  let dialog = document.getElementById('board-dialog');
  if (!dialog) {
    dialog = document.createElement('dialog');
    dialog.id = 'board-dialog';
    dialog.className = 'modal board-dialog';
    document.body.append(dialog);
  }
  const known = new Set(network.entities.map((e) => e.id));
  const places = [...network.entities, ...(network.switches.some((s) => !known.has(s.entity)) ? [{ id: '', name: t('boards.no_entity') }] : [])];
  const chosen = board ? board.entities : [];
  const limited = places.some((e) => chosen.includes(e.id));
  const full = myBoards().length >= MAX_BOARDS;
  render(dialog, html`<form method="dialog">
    <div class="dialog-head"><h2>${t(board ? 'boards.dialog.edit' : 'boards.dialog.new')}</h2><button type="button" class="dialog-close" data-board-close title="${t('common.close')}" aria-label="${t('common.close')}">×</button></div>
    <p class="dialog-note">${t('boards.dialog.note')}</p>
    <label class="board-field"><span>${t('boards.dialog.name')}</span><input id="board-name" maxlength="${NAME_MAX}" autocomplete="off" value="${board ? title(board) : ''}" placeholder="${t('boards.dialog.name_example')}"></label>
    <fieldset class="board-field"><legend>${t('boards.dialog.entities')}</legend><div class="board-chips">${places.map((e) => html`<label class="board-chip"><input type="checkbox" name="entity" value="${e.id}"${!limited || chosen.includes(e.id) ? ' checked' : ''}><span>${e.name}</span></label>`)}</div>
      <small>${t('boards.dialog.entities_help')}</small></fieldset>
    <fieldset class="board-field"><legend>${t('boards.dialog.who')}</legend><div class="board-choices">${['private', 'shared'].map((k) => html`<label class="board-choice"><input type="radio" name="who" value="${k}"${(board && board.shared) === (k === 'shared') || (!board && k === 'private') ? ' checked' : ''}>
      <span><b>${t(`boards.dialog.${k}`)}</b><small>${t(`boards.dialog.${k}_help`)}</small></span></label>`)}</div></fieldset>
    <label class="board-check"><input type="checkbox" id="board-opening"${board && board.opening ? ' checked' : ''}${board && board.opening && myBoards().length < 2 ? ' disabled' : ''}>${t('boards.dialog.opening')}</label>
    <div class="dialog-foot">${board ? html`<button type="button" class="button ghost" id="board-duplicate"${full ? ' disabled' : ''}>${t('boards.dialog.duplicate')}</button>
      <button type="button" class="button ghost" id="board-remove"${myBoards().length < 2 ? ' disabled' : ''}>${t('boards.dialog.remove')}</button>` : ''}
      <button type="submit" class="button board-save">${t(board ? 'boards.dialog.save' : 'boards.dialog.create')}</button></div></form>`);
  const $ = (id) => dialog.querySelector(`#${id}`);
  const read = () => {
    const ticked = [...dialog.querySelectorAll('[name="entity"]:checked')].map((x) => x.value);
    return {
      name: $('board-name').value.replace(/\s+/g, ' ').trim(),
      entities: ticked.length === places.length ? [] : ticked,   // all of them: those added later too
      shared: dialog.querySelector('[name="who"]:checked').value === 'shared',
      opening: $('board-opening').checked,
    };
  };
  const close = () => {
    dialog.close();
    redraw();
  };
  dialog.querySelector('[data-board-close]').addEventListener('click', () => dialog.close());
  dialog.querySelector('form').addEventListener('submit', (event) => {
    event.preventDefault();
    const values = read();
    if (!values.name) {
      $('board-name').focus();
      $('board-name').classList.add('missing');
      return;
    }
    if (board) changeBoard(board.id, values);
    else addBoard(values);
    close();
  });
  $('board-duplicate')?.addEventListener('click', () => {
    addBoard({ name: t('boards.copy_name', { name: title(board) }).slice(0, NAME_MAX), entities: board.entities, values: board.values });
    close();
  });
  $('board-remove')?.addEventListener('click', (event) => {   // two clicks: no removal by mistake
    const button = event.currentTarget;
    if (!button.classList.contains('confirm')) {
      button.classList.add('confirm');
      button.textContent = t('settings.confirm');
      return;
    }
    removeBoard(board.id);
    close();
  });
  dialog.showModal();
  if (board) $('board-name').blur();
  else $('board-name').focus();
}

// Handles the button, its menu and the note of a home page; returns what is to be called when the page is left.
export function handleBoards(main, network) {
  if (!accountActive()) return () => {};
  const button = main.querySelector('[data-board-menu]');
  const box = main.querySelector('.board-menu');
  const show = (open) => {
    if (open) render(box, menu());
    box.hidden = !open;
    button.setAttribute('aria-expanded', String(open));
  };
  main.addEventListener('click', (event) => {
    if (event.target.closest('[data-board-menu]')) show(box.hidden);
    const line = event.target.closest('[data-board]');
    if (line) {
      const [owner, id] = line.dataset.board.split(':');
      show(false);
      showBoard(Number(owner), id);
      redraw();
    }
    if (event.target.closest('[data-board-new]')) {
      show(false);
      openBoard(null, network);
    }
    if (event.target.closest('[data-board-edit]')) {
      show(false);
      openBoard(currentBoard(), network);
    }
    if (event.target.closest('[data-board-copy]')) {
      const board = currentBoard();
      addBoard({ name: title(board), entities: board.entities, values: board.values });
      redraw();
    }
  });
  const outside = (event) => {
    if (!box.hidden && !event.target.closest('.board-pick')) show(false);
  };
  const escape = (event) => {
    if (event.key !== 'Escape' || box.hidden) return;
    show(false);
    button.focus();
  };
  document.addEventListener('click', outside);
  document.addEventListener('keydown', escape);
  return () => {
    document.removeEventListener('click', outside);
    document.removeEventListener('keydown', escape);
  };
}
