// equipment-actions.js - what can be done with an equipment from its line on the page « Équipements »: small buttons at the end of
// the line, the same with their names once it is unfolded. And the sheet of its switch port (views/port-sheet.js), which slides from
// the right over the page: state, VLAN, commands to copy, without leaving the list.
// micasama - GPL-3.0-or-later

import { html, render } from '../core/html.js';
import { t } from '../core/i18n.js';
import { canWrite } from '../core/api.js';
import { DataError, load, loadFaceplate } from '../core/data.js';
import { loadLoops, loopOnPort } from '../core/loops.js';
import { link } from '../core/router.js';
import { icon } from '../core/icons.js';
import { librenmsAdd, librenmsDevice } from '../core/settings.js';
import { setSlowVerdict, withDeskVerdicts } from '../core/choices.js';
import { deskButtonClicked, ignorePortsClicked } from './ui.js';
import { noteBadge } from './alert-notes.js';
import { printCounters } from './copies-paper.js';
import { toast } from './toast.js';
import { bindSheet, portSheet } from '../views/port-sheet.js';

// A computer or a telephone in a pocket has no page of its own to open.
const NO_PAGE = ['workstation', 'laptop', 'mobile', 'wifi_client', 'system', 'unknown'];
// « http://10.98.0.1/ »: its management card when it has one, '' when it has no page
function webPage(x) {
  const card = x.followed && x.own.members ? x.own.members.find((m) => m.role === 'card' && m.address) : null;
  const address = card ? card.address : x.addresses[0];
  if (!address || NO_PAGE.includes(x.kind) || !/^[\da-f.:]+$/i.test(address)) return '';
  return `http://${address.includes(':') ? `[${address}]` : address}/`;
}
const hasCounters = (x) => x.kind === 'printer' && x.own && x.own.pages;

// { key, picture, text, help, href, attributes } of an item, in the order of the buttons
function doable(x) {
  const own = x.own && x.own.reasons;
  const web = webPage(x);
  return [
    own && own.length && { key: 'ignore', picture: 'bell_off', text: t('equipment.do.ignore'), help: t('ignored_alerts.ignore_help'), attributes: html` data-alert-ignore="${x.own.device_id}" data-code=""` },
    hasCounters(x) && { key: 'print', picture: 'print', text: t('copies.print_counters'), help: t('equipment.do.print_help'), attributes: html` data-row-print="${x.key}"` },
    x.where && x.where.port_id !== null && { key: 'port', picture: 'plug', text: t('equipment.do.port'), help: t('equipment.do.port_help', { port: x.where.port, name: x.where.name }), attributes: html` data-row-port="${x.key}"` },
    web && { key: 'web', picture: 'external', text: t('equipment.do.web'), help: t('equipment.do.web_help', { address: web }), href: web },
  ].filter(Boolean);
}

const button = (a, look, inside) => (a.href ? html`<a class="${look}" data-do="${a.key}" href="${a.href}" target="_blank" rel="noopener noreferrer" title="${a.help}" aria-label="${a.text}">${inside}</a>`
  : html`<button type="button" class="${look}" data-do="${a.key}"${a.attributes} title="${a.help}" aria-label="${a.text}">${inside}</button>`);
export const rowActions = (x) => html`${x.own && x.own.ignored ? noteBadge(x.own) : ''}${doable(x).map((a) => button(a, 'pl-do', icon(a.picture, 16)))}`;

// Unfolded: with their names, and what is less often needed.
export function actionBar(x) {
  const named = (a) => button(a, 'button ghost small', html`${icon(a.picture, 14)}<span>${a.text}</span>`);
  const external = x.own ? librenmsDevice(x.own.device_id) : null;
  const add = !x.followed && canWrite() ? librenmsAdd() : null;
  const sheet = x.point || !x.followed ? '' : x.href;
  return html`<div class="pl-bar">${doable(x).filter((a) => a.key !== 'ignore').map(named)}
    ${canWrite() && (x.device || x.own) ? html`<button type="button" class="button ghost small" ${x.own ? html`data-followed="${x.own.device_id}"` : html`data-modify="${x.device.mac}"`}>${icon('edit', 14)}<span>${t('device.edit')}</span></button>` : ''}
    ${add ? named({ key: 'add', picture: 'plus', text: t('equipment.do.add'), help: t('equipment.do.add_help'), href: add }) : ''}
    ${external ? named({ key: 'librenms', picture: 'external', text: 'LibreNMS', help: t('ups.open_librenms'), href: external }) : ''}
    ${sheet ? html`<a class="button ghost small" href="${sheet}">${icon('status', 14)}<span>${t('equipment.list.sheet')}</span></a>` : ''}</div>`;
}

// Answers the buttons of root. itemOf(key): the item. Returns what takes the sheet away with the view.
export function bindActions(root, itemOf) {
  const veil = Object.assign(document.createElement('div'), { className: 'veil light' });
  const panel = Object.assign(document.createElement('aside'), { className: 'panel' });
  panel.setAttribute('aria-label', t('switch.port_sheet'));
  document.body.append(veil, panel);
  let asked = null;   // { from, item, read, doc, port, loops, followed }; null: closed
  const close = () => {
    [veil, panel].forEach((x) => x.classList.remove('open'));
    if (asked && panel.contains(document.activeElement)) asked.from.focus({ preventScroll: true });
    asked = null;
  };
  const portOf = () => asked.doc.ports.find((p) => p.port_id === asked.port);
  const draw = () => render(panel, portSheet(asked.doc, portOf(), (id) => (asked.followed.has(id) ? link(['switch', id]) : null), { loop: loopOnPort(asked.loops, asked.port), threshold: asked.loops ? asked.loops.threshold_per_second : null }));
  const open = async (from, item) => {
    const mine = { from, item };
    asked = mine;
    try {
      const [{ switches }, loops] = await Promise.all([load('switches'), loadLoops()]);
      const at = switches.find((s) => s.device_id === item.where.id);
      const read = at ? await loadFaceplate(at.path) : null;
      if (asked !== mine) return;   // closed or changed meanwhile
      const lag = read && (read.aggregates || []).find((a) => a.port_id === item.where.port_id);
      const port = lag && lag.ports.length ? lag.ports[0] : item.where.port_id;
      if (!read || !read.ports.some((p) => p.port_id === port)) {
        asked = null;
        toast(t('equipment.do.no_port'), 'warning', 6000);
        return;
      }
      Object.assign(asked, { read, doc: withDeskVerdicts(read), port, loops, followed: new Set(switches.map((s) => s.device_id)) });
      draw();
      panel.scrollTop = 0;
      [veil, panel].forEach((x) => x.classList.add('open'));
      panel.querySelector('[data-action="close-sheet"]').focus({ preventScroll: true });
    } catch (error) {
      if (!(error instanceof DataError)) throw error;
      asked = null;
      toast(error.message, 'warning', 6000);
    }
  };
  const click = async (event) => {
    const { rowPort, rowPrint } = (event.target.closest('[data-row-port], [data-row-print]') || { dataset: {} }).dataset;
    if (rowPort) open(event.target.closest('button'), itemOf(rowPort));
    if (rowPrint) {
      const said = await printCounters(itemOf(rowPrint).own, 'month');
      if (said) toast(said, 'warning', 6000);
    }
  };
  const escape = (event) => event.key === 'Escape' && asked && close();
  root.addEventListener('click', click);
  document.addEventListener('keydown', escape);
  veil.addEventListener('click', close);
  bindSheet(panel, portOf, close);
  panel.addEventListener('click', (event) => {
    const hit = (name) => event.target.closest(`[data-${name}]`);
    if (hit('ignore-ports')) ignorePortsClicked(hit('ignore-ports'));
    else if (hit('open-port')) asked.port = Number(hit('open-port').dataset.openPort);   // another port of the same aggregate
    else if (hit('desk')) {
      deskButtonClicked(hit('desk'));
      asked.doc = withDeskVerdicts(asked.read);
    } else if (hit('slow')) {
      const [device, port, value] = hit('slow').dataset.slow.split('|');
      setSlowVerdict(Number(device), Number(port), value);
    } else return;
    draw();
  });
  return () => {
    root.removeEventListener('click', click);
    document.removeEventListener('keydown', escape);
    veil.remove();
    panel.remove();
  };
}
