// account.js - dashboards of each LibreNMS account (3.2): several home pages by account, kept on the server, one of them
// opened first, some shared with the others, who only look at them or copy them. Protocol: docs/web-interface.md.
// micasama - GPL-3.0-or-later
//
// The home page keeps using pref() and setPref(): prefs.js reads and writes the dashboard on screen through this
// module. A change is drawn at once and sent a moment later, with the others made meanwhile; only what changed is sent.

import { saveAccount, ApiError } from './api.js';
import { BOARD_KEYS, ACCOUNT_KEYS, localPrefs, personalChanged, personalSaved, usePersonal } from './prefs.js';
import { t } from './i18n.js';

export const MAX_BOARDS = 20;
export const NAME_MAX = 40;
const DELAY = 700;          // ms: the changes of one gesture leave together
const AGAIN = 30000;        // ms before another try when the server did not answer
const TAB_KEY = 'librepulse.board';   // dashboard on screen in this tab, found again when the page is loaded again

let me = null;              // { id, name } of the account; null: the server keeps no account (read-only page, older server)
let account = { opening: '', boards: {}, prefs: {} };
let others = [];            // dashboards shared by the other accounts
let current = { owner: 0, id: '' };   // owner 0: mine
let pending = null;         // changes not on the server yet
let sending = Promise.resolve(true);
let timer = null;

const isObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

// ---- changes: { boards: { id: {…} | null }, opening, prefs }

const without = (values) => Object.fromEntries(Object.entries(values).filter(([, v]) => v !== null));

function applied(to, changes) {
  const boards = { ...to.boards };
  Object.entries(changes.boards || {}).forEach(([id, change]) => {
    if (change === null) delete boards[id];
    else if (boards[id] || change.create) {
      const { values, ...rest } = change;
      delete rest.create;
      const old = boards[id] || { name: '', shared: false, entities: [], values: {} };
      boards[id] = { ...old, ...rest, values: without({ ...old.values, ...values }) };
    }
  });
  const opening = changes.opening ?? to.opening;
  return { boards, opening: boards[opening] ? opening : Object.keys(boards)[0] || '', prefs: without({ ...to.prefs, ...changes.prefs }) };
}

// b after a, as one request
function merged(a, b) {
  if (!a) return b;
  const boards = { ...a.boards };
  Object.entries(b.boards || {}).forEach(([id, change]) => {
    const old = boards[id];
    boards[id] = change && old ? { ...old, ...change, values: { ...old.values, ...change.values } } : change;
  });
  return { ...a, ...b, boards, prefs: { ...a.prefs, ...b.prefs } };
}

function change(changes) {
  account = applied(account, changes);
  pending = merged(pending, changes);
  later(DELAY);
}

function later(ms) {
  clearTimeout(timer);
  timer = setTimeout(() => flushAccount(), ms);
}

const say = (state) => document.dispatchEvent(new CustomEvent('librepulse:account', { detail: { state } }));

// Sends what waits; false when the server did not take it (sent again later, the page keeps it meanwhile).
export function flushAccount(last = false) {
  clearTimeout(timer);
  const send = async () => {
    if (!pending) return true;
    const sent = pending;
    pending = null;
    try {
      await saveAccount(sent, last);
      personalSaved();
      say('saved');
      return true;
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      if (error.code !== 'invalid') {   // refused as it is: sending it again would change nothing
        pending = merged(sent, pending || {});
        later(AGAIN);
      }
      say('failed');
      return false;
    }
  };
  sending = sending.then(send, send);
  return sending;
}
window.addEventListener('pagehide', () => pending && flushAccount(true));

// ---- the account, read at start (answer of « whoami »)

// The home page this browser had becomes the first dashboard of an account that has none.
function firstBoard() {
  const had = localPrefs();
  const keep = (keys) => Object.fromEntries(keys.filter((k) => k in had && had[k] !== null).map((k) => [k, had[k]]));
  const id = newId();
  change({ boards: { [id]: { create: true, name: t('boards.first_name'), values: keep(BOARD_KEYS) } }, opening: id, prefs: keep(ACCOUNT_KEYS) });
}

export function openAccount(session) {
  if (!Number.isInteger(session.user_id) || session.account === undefined) {
    me = null;
    usePersonal(null);
    return;
  }
  me = { id: session.user_id, name: String(session.user || '') };
  account = { opening: '', boards: {}, prefs: {}, ...(isObject(session.account) ? session.account : {}) };
  others = Array.isArray(session.shared_boards) ? session.shared_boards : [];
  if (pending) account = applied(account, pending);
  const first = !Object.keys(account.boards).length;
  if (first) firstBoard();
  current = { owner: 0, id: account.opening };
  const [who, owner, id] = String(tabMemory() || '').split(':');
  if (Number(who) === me.id && find(Number(owner), id)) current = { owner: Number(owner), id };
  usePersonal({ values: () => ({ ...account.prefs, ...currentBoard().values }), set }, first);
}

function set(name, value) {
  if (ACCOUNT_KEYS.includes(name)) change({ prefs: { [name]: value } });
  else if (current.owner) {   // someone else's: tried on this page, never saved
    const board = find(current.owner, current.id);
    board.values = without({ ...board.values, [name]: value });
  } else change({ boards: { [current.id]: { values: { [name]: value } } } });
  personalChanged();
}

function tabMemory(value) {
  try {
    if (value === undefined) return window.sessionStorage.getItem(TAB_KEY);
    window.sessionStorage.setItem(TAB_KEY, value);
  } catch (error) {
    if (!(error instanceof DOMException)) throw error;
  }
  return null;
}

// ---- what the page asks

export const accountActive = () => me !== null;
export const accountName = () => (me ? me.name : '');
const find = (owner, id) => (owner ? others.find((b) => b.owner === owner && b.id === id) : account.boards[id]);

const describe = (owner, id, board) => ({ owner, id, name: board.name, owner_name: board.owner_name || '', shared: Boolean(board.shared),
  entities: Array.isArray(board.entities) ? board.entities : [], values: isObject(board.values) ? board.values : {}, opening: !owner && id === account.opening });

export const myBoards = () => Object.entries(account.boards).map(([id, b]) => describe(0, id, b));
export const sharedBoards = () => others.map((b) => describe(b.owner, b.id, b));
export const currentBoard = () => describe(current.owner, current.id, find(current.owner, current.id));
export const boardLocked = () => me !== null && current.owner !== 0;
// Entities shown by the dashboard on screen; empty: all of them.
export const boardEntities = () => (me ? currentBoard().entities : []);

export function showBoard(owner, id) {
  if (!find(owner, id)) return;
  current = { owner, id };
  tabMemory(`${me.id}:${owner}:${id}`);
  personalChanged();
}

function newId() {
  return `b${[...crypto.getRandomValues(new Uint8Array(4))].map((n) => n.toString(16).padStart(2, '0')).join('')}`;
}

// New dashboard, shown at once; `values`: those of a copy, none for the layout of the common settings.
export function addBoard({ name, shared = false, entities = [], opening = false, values = {} }) {
  const id = newId();
  change({ boards: { [id]: { create: true, name, shared, entities, values } }, ...(opening ? { opening: id } : {}) });
  showBoard(0, id);
}

export function changeBoard(id, { name, shared, entities, opening }) {
  const next = Object.keys(account.boards).find((x) => x !== id);
  change({ boards: { [id]: { name, shared, entities } }, ...(opening ? { opening: id } : account.opening === id && next ? { opening: next } : {}) });
  personalChanged();
}

export function removeBoard(id) {
  if (Object.keys(account.boards).length < 2) return;   // an account always has one
  change({ boards: { [id]: null } });
  if (!current.owner && current.id === id) showBoard(0, account.opening);
}
