// firewalls.js - firewalls of the network, of every brand: one card per pair (or lone box) with both boxes drawn, their
// role, load and the switches behind them; one page per box with its front and rear, where the reader confirms the model.
// micasama - GPL-3.0-or-later

import { html, render } from '../core/html.js';
import { t, code } from '../core/i18n.js';
import { loadOptional } from '../core/data.js';
import { firewallName } from '../core/map-firewalls.js';
import { link } from '../core/router.js';
import { icon, tileIcon } from '../core/icons.js';
import { canWrite } from '../core/api.js';
import { compare, dateTime, duration, number, percent, speed } from '../core/format.js';
import { pref } from '../core/prefs.js';
import { firewallChoice, setFirewallChoice } from '../core/choices.js';
import { librenmsBase, librenmsDevice } from '../core/settings.js';
import { downloadCsv } from '../core/csv.js';
import { applyWidths, chip, empty, makeSortable, pageHeader } from '../components/ui.js';
import { backLabel } from '../components/header.js';
import { portBubble } from '../components/bubble.js';
import { bindFollowed, followedButton, openDeviceDialog } from '../components/device-dialog.js';
import { CATALOGUE, catalogueModel } from '../components/catalogue-models.js';
import { MODULES, bayCount, face, likelyModules, modelById, modelNamed, modelsOf, portSide, socketsOf } from '../components/firewall-models.js';

const brandName = (brand) => code('firewall_brand', brand);
const boxName = (box) => box.name || box.addresses[0] || box.macs[0] || t('firewalls.unnamed');
const boxLink = (box, query) => link(['firewalls', box.id], query);
const pairName = (firewall) => firewallName(firewall) || t('firewalls.unnamed');

const fromCatalogue = (box) => (pref('device_catalogue') ? catalogueModel(box) : null);
const modelFor = (box, id) => (id === CATALOGUE ? fromCatalogue(box) : modelById(id));

// Model drawn for a box: the one confirmed by the reader, else the one its name says (still to confirm), else the one of the NetBox
// catalogue, else none.
function modelOf(box) {
  const kept = firewallChoice(box.id);
  const choice = kept && kept.model === CATALOGUE && !fromCatalogue(box) ? null : kept;   // turned off, or gone from the catalogue
  const named = modelNamed(box.brand, box.model);
  const model = choice ? modelFor(box, choice.model) : named || fromCatalogue(box);
  const modules = !model ? [] : (choice && choice.modules) || likelyModules(model, box.interfaces);
  return { model, modules, choice, state: choice ? (model ? 'confirmed' : 'refused') : named ? 'to_confirm' : model ? 'catalogue' : 'unknown' };
}

const MODEL_LEVELS = { confirmed: 'ok', to_confirm: 'warning', refused: 'muted', unknown: 'muted', catalogue: 'info' };
function modelChip(box) {
  const { model, state } = modelOf(box);
  const name = state === 'confirmed' ? model.name : box.model || (model && model.name) || '';
  return html`<a class="fw-model" href="${boxLink(box)}">${chip(MODEL_LEVELS[state], [name, t(`firewalls.model.${state}`)].filter(Boolean).join(' · '))}</a>`;
}

function alertChips(box) {
  return box.alerts.map((a) => chip(a.state === 'critical' ? 'critical' : 'warning', `${a.name}${a.text ? ` · ${a.text}` : ''}`));
}

// ---- list

function meters(box) {
  const rows = [['cpu', box.cpu_percent], ['memory', box.memory_percent]].filter(([, value]) => value !== null);
  if (!rows.length && box.sessions === null) return '';
  return html`<dl class="fw-meters">${rows.map(([key, value]) => html`<dt title="${t(`firewalls.${key}_help`)}">${t(`firewalls.${key}`)}</dt><dd><span class="health-bar"><i data-w="${value}"></i></span><b>${percent(value, 0)}</b></dd>`)}
    ${box.sessions === null ? '' : html`<dt>${t('firewalls.sessions')}</dt><dd><b>${number(box.sessions)}</b></dd>`}</dl>`;
}

function drawing(box, side, labelled) {
  const { model, modules } = modelOf(box);
  return model ? face(model, side || portSide(model), { member: box, modules, labelled }) : '';
}

const roleBadge = (box, alone) => html`<span class="fw-role ${box.role || 'unknown'}">${box.role ? t(`firewalls.role.${box.role}`) : alone ? t('firewalls.role.alone') : t('firewalls.role.unknown')}</span>`;

function member(box, alone) {
  const facts = [box.hostname || box.addresses[0], box.version, box.uptime_seconds ? t('firewalls.up_since', { duration: duration(box.uptime_seconds) }) : ''].filter(Boolean);
  const picture = drawing(box, null, true);
  const { model } = modelOf(box);
  return html`<div class="fw-member"><div><h3>${roleBadge(box, alone)}<a href="${boxLink(box)}">${boxName(box)}</a></h3>
      <p class="fw-facts">${facts.join(' · ')}</p>
      ${box.followed ? '' : html`<p class="fw-facts">${t('firewalls.not_followed')}</p>`}
      ${box.reachable === false ? chip('critical', t('firewalls.unreachable')) : ''}${alertChips(box)}${meters(box)}</div>
    ${model && model.source ? html`<div class="fw-from"><div class="fw-face-wrap">${picture}</div><p class="fw-facts">${t('firewalls.source.netbox')}</p></div>` : html`<div class="fw-face-wrap">${picture || html`<a class="fw-no-face" href="${boxLink(box)}">${icon('search', 18)}<span>${t('firewalls.no_drawing')}</span></a>`}</div>`}</div>`;
}

// Links of the boxes of a pair, one entry per switch: redundant cables are counted, not repeated.
function behind(firewall) {
  const switches = new Map();
  firewall.members.forEach((box) => box.links.forEach((l) => {
    const entry = switches.get(l.switch.device_id) || { ...l.switch, ports: [], direct: false };
    entry.ports.push(l.port);
    entry.direct = entry.direct || l.direct;
    switches.set(l.switch.device_id, entry);
  }));
  if (!switches.size) return '';
  return html`<div class="fw-behind"><span>${t(firewall.members.length > 1 ? 'firewalls.behind_pair' : 'firewalls.behind')}</span>
    ${[...switches.values()].sort((a, b) => b.ports.length - a.ports.length || compare(a.name, b.name)).map((s) => html`<a class="fw-link${s.direct ? '' : ' through'}" href="${link(['switch', s.device_id])}" title="${s.ports.join(', ')}"><b>${s.name}</b><em>${t(s.direct ? 'firewalls.cables' : 'firewalls.through', { count: s.ports.length })}</em></a>`)}</div>`;
}

// High availability in words on every firewall: proven, deduced from the wiring, off, or no partner found.
const HA_LEVELS = { on_ok: 'ok', on_degraded: 'critical', on_unknown: 'ok', deduced: 'info', off: 'muted', unknown: 'muted' };
const haState = ({ ha, pair }) => (ha === 'on' ? `on_${pair.sync}` : pair && pair.sync === 'degraded' ? 'on_degraded' : ha);
const haText = (firewall) => t(`firewalls.ha.${haState(firewall)}`);
const haChip = (firewall) => chip(HA_LEVELS[haState(firewall)], haText(firewall),
  firewall.pair ? t(`firewalls.pair_proof.${firewall.pair.proof}`) : t(`firewalls.ha_help.${firewall.ha}`));

function card(firewall) {
  const { members } = firewall;
  const [first] = members;
  const found = members.every((m) => !m.followed);
  const models = members.filter((m, i) => m.brand && (i === 0 || modelOf(m).model !== modelOf(first).model || modelOf(m).state !== modelOf(first).state));
  return html`<section class="card fw-card${found ? ' found' : ''}"><div class="fw-head"><span class="fw-icon brand-${first.brand}">${tileIcon('shield', 18)}</span><h2>${pairName(firewall)}</h2>
      <span class="fw-brand">${brandName(first.brand)}</span>${haChip(firewall)}${found ? chip('warning', t('firewalls.found')) : ''}
      ${models.map(modelChip)}</div>
    <div class="fw-members">${members.map((box) => member(box, members.length === 1))}</div>${behind(firewall)}</section>`;
}

function stats(firewalls) {
  const boxes = firewalls.flatMap((f) => f.members);
  const cells = [
    ['boxes', boxes.length, ''], ['pairs', firewalls.filter((f) => f.members.length > 1).length, ''],
    ['alone', firewalls.filter((f) => f.members.length === 1).length, ''],
    ['alerts', boxes.reduce((sum, b) => sum + b.alerts.length + (b.reachable === false ? 1 : 0), 0) + firewalls.filter((f) => f.pair && f.pair.sync === 'degraded').length, 'warning'],
    ['to_confirm', boxes.filter((b) => ['to_confirm', 'unknown'].includes(modelOf(b).state)).length, 'info'], ['unfollowed', boxes.filter((b) => !b.followed).length, 'info'],
  ];
  return html`<div class="fw-stats">${cells.map(([key, count, level]) => html`<div class="fw-stat ${count ? level : ''}"><b>${number(count)}</b><span>${t(`firewalls.stat.${key}`, { count })}</span></div>`)}</div>`;
}

const EXPORT_COLUMNS = ['name', 'pair', 'ha', 'role', 'brand', 'model', 'version', 'serial', 'address', 'state', 'links'];
const stateText = (box) => (box.followed ? t(box.reachable === false ? 'firewalls.unreachable' : 'firewalls.reachable') : t('firewalls.not_followed_short'));

function boxRows(firewalls) {
  return firewalls.flatMap((f) => f.members.map((box) => ({
    box, cells: [boxName(box), f.members.length > 1 ? pairName(f) : '', haText(f), box.role ? t(`firewalls.role.${box.role}`) : '', brandName(box.brand), modelOf(box).choice && modelOf(box).model ? modelOf(box).model.name : box.model,
      box.version, box.serial, box.hostname || box.addresses[0] || '', stateText(box), box.links.map((l) => `${l.switch.name} ${l.port}`).join(', ')],
  })));
}

function boxTable(firewalls) {
  return html`<section class="card"><div class="table-wrap"><table class="data"><thead><tr>${EXPORT_COLUMNS.map((key) => html`<th data-sort="text">${t(`firewalls.col.${key}`)}</th>`)}</tr></thead>
    <tbody>${boxRows(firewalls).map(({ box, cells }) => html`<tr>${cells.map((value, i) => html`<td>${i ? value : html`<a href="${boxLink(box)}">${value}</a>`}</td>`)}</tr>`)}</tbody></table></div></section>`;
}

function list(main, firewalls, byBox) {
  const boxes = firewalls.reduce((sum, f) => sum + f.members.length, 0);
  const tab = (on, query, text) => html`<a class="${on ? 'on' : ''}" href="${link(['firewalls'], query)}"${on ? html` aria-current="page"` : ''}>${text}</a>`;
  render(main, html`${pageHeader(t('nav.firewalls'), t('firewalls.subtitle', { count: boxes, pairs: firewalls.filter((f) => f.members.length > 1).length }),
    html`<nav class="fw-tabs">${tab(!byBox, {}, t('firewalls.by_pair'))}${tab(byBox, { view: 'boxes' }, t('firewalls.by_box'))}</nav>
      ${boxes ? html`<button type="button" class="button ghost" data-action="export">${icon('download', 14)}${t('common.export_csv')}</button>` : ''}`)}
    ${boxes ? stats(firewalls) : ''}
    ${!boxes ? html`<section class="card">${empty(t('firewalls.none'))}</section>` : byBox ? boxTable(firewalls) : html`<div class="fw-list">${firewalls.map(card)}</div>`}`);
  applyWidths(main);
  makeSortable(main);
  const button = main.querySelector('[data-action="export"]');
  if (button) button.addEventListener('click', () => downloadCsv(t('firewalls.file'), EXPORT_COLUMNS.map((key) => t(`firewalls.col.${key}`)), boxRows(firewalls).map((r) => r.cells)));
}

// ---- one box

function interfaceTable(box, left) {
  if (!box.interfaces.length) return '';
  return html`<section class="card"><h2>${t('firewalls.interfaces')}</h2>${left.length ? html`<p class="note">${t('firewalls.not_drawn', { count: left.length })}</p>` : ''}
    <div class="table-wrap"><table class="data"><thead><tr><th data-sort="text">${t('firewalls.col.interface')}</th><th data-sort="text">${t('firewalls.col.description')}</th><th data-sort="text">${t('firewalls.col.state')}</th><th data-sort="number">${t('firewalls.col.speed')}</th></tr></thead>
    <tbody>${box.interfaces.map((i) => {
      const state = i.admin_status === 'down' ? 'disabled' : i.oper_status === 'up' ? 'up' : 'down';
      return html`<tr><td>${i.name}</td><td>${i.description}</td><td>${chip(state === 'up' ? 'ok' : 'muted', t(`firewalls.socket.${state}`))}</td><td data-value="${i.speed_bps || 0}">${state === 'up' && i.speed_bps ? speed(i.speed_bps) : '—'}</td></tr>`;
    })}</tbody></table></div></section>`;
}

function linkTable(box) {
  if (!box.links.length) return '';
  return html`<section class="card"><h2>${t('firewalls.links')}</h2><div class="table-wrap"><table class="data"><thead><tr><th data-sort="text">${t('common.switch')}</th><th data-sort="text">${t('common.port')}</th><th data-sort="text">${t('firewalls.col.description')}</th><th data-sort="number">${t('firewalls.col.speed')}</th><th data-sort="text">${t('firewalls.col.proof')}</th></tr></thead>
    <tbody>${box.links.map((l) => html`<tr><td><a href="${link(['switch', l.switch.device_id])}">${l.switch.name}</a></td><td><a href="${link(['switch', l.switch.device_id], { port: l.port_id })}">${l.port}</a></td><td>${l.description}</td>
      <td data-value="${l.speed_bps || 0}">${l.speed_bps ? speed(l.speed_bps) : '—'}</td><td>${t(`firewalls.link_source.${l.source}`)}${l.aggregate ? ` · ${t('firewalls.aggregate')}` : ''}${l.direct ? '' : ` · ${t('firewalls.not_direct')}`}</td></tr>`)}</tbody></table></div></section>`;
}

const proofLine = (label, value) => (value ? html`<li>${label}<b>${value}</b></li>` : '');

function proofs(box) {
  return html`<ul class="fw-proof">${proofLine(t('firewalls.proof.model'), box.model)}${proofLine(t('firewalls.proof.system'), [box.os && brandName(box.brand), box.version].filter(Boolean).join(' '))}
    ${proofLine(t('firewalls.proof.serial'), box.serial)}${proofLine(t('firewalls.proof.interfaces'), box.interfaces.length ? number(box.interfaces.length) : '')}
    ${proofLine(t('firewalls.proof.macs'), box.macs.slice(0, 2).join(', '))}${proofLine(t('firewalls.proof.level'), code('proof_level', box.proof_level))}</ul>`;
}

// The question asked beside the drawing: is it this box? The answer is kept, for everybody when it comes from an administrator.
function question(box, draft, choice) {
  const known = fromCatalogue(box);
  const others = [...modelsOf(box.brand), ...(known && (!modelNamed(box.brand, box.model) || draft.model === known) ? [known] : [])];
  const confirmed = choice && !draft.changing;
  if (confirmed && draft.model) {
    return html`<aside class="fw-ask done"><h3>${icon('check', 16)} ${t('firewalls.confirmed_title')}</h3><p><b>${draft.model.name}</b>${choice.at ? ` · ${t('firewalls.confirmed_at', { date: dateTime(choice.at) })}` : ''}</p>
      <p>${t('firewalls.confirmed_help')}</p>${proofs(box)}<div class="fw-actions"><button type="button" class="button ghost" data-act="change">${t('firewalls.change')}</button></div></aside>`;
  }
  const bays = draft.model ? bayCount(draft.model) : 0;
  return html`<aside class="fw-ask"><h3>${draft.model ? t('firewalls.ask') : t('firewalls.ask_model')}</h3><p>${draft.model ? t('firewalls.ask_help') : t(box.followed ? 'firewalls.ask_model_help' : 'firewalls.ask_unfollowed_help')}</p>${proofs(box)}
    <label>${t('firewalls.col.model')}<select data-field="model"><option value="">${t('firewalls.choose')}</option>${others.map((m) => html`<option value="${m.id}"${draft.model === m ? html` selected` : ''}>${m.name}</option>`)}</select></label>
    ${bays ? html`<fieldset><legend>${t('firewalls.modules')}</legend>${Array.from({ length: bays }, (_, i) => html`<label>${i + 1}<select data-bay="${i}">${MODULES.map((m) => html`<option value="${m}"${(draft.modules[i] || '') === m ? html` selected` : ''}>${m ? moduleName(m) : t('chassis.free')}</option>`)}</select></label>`)}</fieldset>` : ''}
    <div class="fw-actions">${draft.model ? html`<button type="button" class="button fw-yes" data-act="confirm">${icon('check', 14)}${t('firewalls.yes')}</button>` : ''}
      ${choice && !draft.model ? '' : html`<button type="button" class="button ghost" data-act="refuse">${t('firewalls.no')}</button>`}</div>
    <p>${t(canWrite() ? 'firewalls.kept_for_all' : 'firewalls.kept_here')}</p>
    ${others.length ? html`<div class="fw-thumbs">${others.map((m) => html`<button type="button" class="fw-thumb${draft.model === m ? ' on' : ''}" data-model="${m.id}">${face(m, portSide(m))}<span>${m.name}</span></button>`)}</div>` : ''}</aside>`;
}

function moduleName(module) {
  const [kind, count] = module.split('x');
  return `${count} × ${kind.toUpperCase()}`;
}

function faces(box, draft) {
  const { model, modules } = draft;
  if (!model) return html`<div class="fw-faces">${empty(t('firewalls.no_drawing_yet'))}</div>`;
  const sides = ['front', 'rear'].filter((side) => model[side].length || model.form === 'din' || model.form === 'rugged');
  return html`<div class="fw-faces">${sides.map((side) => html`<div><h3>${t(`firewalls.${side}`)}</h3><div class="fw-face-wrap">${face(model, side, { member: box, modules, labelled: true })}</div></div>`)}
    ${model.note ? html`<p class="note">${t(`firewalls.note.${model.note}`)}</p>` : ''}<p class="note">${t(`firewalls.source.${model.source ? 'netbox' : model.brand === 'stormshield' || model.brand === 'pfsense' ? 'drawn' : 'listed'}`)}</p></div>`;
}

function actions(box) {
  const page = box.followed ? librenmsDevice(box.device_id) : null;
  const add = !box.followed && librenmsBase() ? new URL('addhost', librenmsBase()).href : null;
  return html`${box.followed ? followedButton(box, 'button ghost') : ''}${page ? html`<a class="button ghost" href="${page}">${icon('external', 14)}${t('firewalls.librenms')}</a>` : ''}${add ? html`<a class="button ghost" href="${add}">${icon('external', 14)}${t('firewalls.add')}</a>` : ''}
    ${canWrite() && !box.followed && box.macs.length ? html`<button type="button" class="button ghost" data-act="not-firewall">${t('firewalls.not_firewall')}</button>` : ''}`;
}

function boxPage(main, firewall, box) {
  const draft = {};
  const reset = (changing = false) => {
    const { model, modules } = modelOf(box);
    Object.assign(draft, { model, modules: [...modules], changing });
  };
  reset();
  const other = firewall.members.find((m) => m !== box);
  const subtitle = [brandName(box.brand), box.hostname || box.addresses[0], box.place, box.version].filter(Boolean).join(' · ');
  render(main, html`<a class="back-link" href="${link(['firewalls'])}">${backLabel(t('nav.firewalls'))}</a>${pageHeader(boxName(box), subtitle, actions(box))}
    <div class="fw-head">${roleBadge(box, firewall.members.length === 1)}${box.followed ? chip(box.reachable === false ? 'critical' : 'ok', stateText(box)) : chip('warning', stateText(box))}${haChip(firewall)}
      ${other ? html`<span class="fw-other">${t('firewalls.other_box')} <a href="${boxLink(other)}">${boxName(other)}</a></span>` : ''}${alertChips(box)}</div>
    <section class="card fw-validate"></section>${linkTable(box)}<div data-part="interfaces"></div>`);
  const draw = () => {
    render(main.querySelector('.fw-validate'), html`${faces(box, draft)}${question(box, draft, modelOf(box).choice)}`);
    render(main.querySelector('[data-part="interfaces"]'), html`${interfaceTable(box, draft.model ? socketsOf(draft.model, draft.modules, box.interfaces).left : [])}`);
  };
  const keep = (choice) => {
    setFirewallChoice(box.id, choice);
    reset();
    draw();
  };
  const pick = (id) => {
    const model = modelFor(box, id);
    Object.assign(draft, { model, modules: model ? likelyModules(model, box.interfaces) : [], changing: true });
    draw();
  };
  main.addEventListener('change', (event) => {
    const { field, bay } = event.target.dataset;
    if (field === 'model') pick(event.target.value);
    else if (bay !== undefined) {
      draft.modules[Number(bay)] = event.target.value;
      draft.modules = Array.from({ length: bayCount(draft.model) }, (_, i) => draft.modules[i] || '');
      draft.changing = true;
      draw();
    }
  });
  main.addEventListener('click', (event) => {
    const thumb = event.target.closest('[data-model]');
    if (thumb) {
      pick(thumb.dataset.model);
      return;
    }
    const button = event.target.closest('[data-act]');
    if (!button) return;
    const at = Math.round(Date.now() / 1000);
    if (button.dataset.act === 'confirm') keep({ model: draft.model.id, modules: draft.modules, at });
    else if (button.dataset.act === 'refuse') keep({ model: '', modules: [], at });
    else if (button.dataset.act === 'change') {
      reset(true);
      draw();
    } else if (button.dataset.act === 'not-firewall') openDeviceDialog({ mac: box.macs[0], type: 'firewall', name: box.name, chosen: 'unknown' });
  });
  bindFollowed(main, () => ({ ...box, location: box.place || '', found: box.found }), ['name', 'location']);
  makeSortable(main);
  draw();
}

// Bubble of a socket: its interface, or why nothing is known of it.
function tipOf(key, socket) {
  const [name, ...lines] = socket.dataset.tip.split('\n');
  return html`<b>${name}</b>${lines.map((line) => html`<br>${line}`)}`;
}

export async function show(main, route) {
  const doc = await loadOptional('firewalls');
  const firewalls = doc ? doc.firewalls : [];
  const id = route.parts[1];
  const removeBubble = portBubble(main, tipOf);
  if (!id) {
    list(main, firewalls, route.query.get('view') === 'boxes');
    return removeBubble;
  }
  const firewall = firewalls.find((f) => f.members.some((m) => m.id === id));
  if (firewall) boxPage(main, firewall, firewall.members.find((m) => m.id === id));
  else render(main, html`${pageHeader(t('nav.firewalls'))}<section class="card">${empty(t('firewalls.gone'))}<a href="${link(['firewalls'])}">${t('nav.firewalls')}</a></section>`);
  return removeBubble;
}
