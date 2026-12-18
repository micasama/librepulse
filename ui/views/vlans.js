// vlans.js - view by VLAN, as in 2.10.1: a field (Enter opens a VLAN) and one card per VLAN; for one VLAN, tiles,
// then the switches that carry it grouped by entity, with their access, voice and trunk ports (green dot: up).
// micasama - GPL-3.0-or-later

import { html, render } from '../core/html.js';
import { t } from '../core/i18n.js';
import { load, loadOptional } from '../core/data.js';
import { link } from '../core/router.js';
import { icon, entityIcon } from '../core/icons.js';
import { chip } from '../components/ui.js';
import { setHeader, updatedState } from '../components/header.js';
import { tile, countUp } from '../components/tiles.js';
import { entityIconName } from '../core/appearance.js';

const SHOWN_PORTS = 40;   // access ports listed per switch before « … +N »
let firstDraw = true;

function summary(vlan, switches) {
  let access = 0;
  let active = 0;
  let trunks = 0;
  let devices = 0;
  vlan.switches.forEach((entry) => {
    const ports = switches.get(entry.device_id)?.ports || new Map();
    access += entry.access_ports.length;
    trunks += entry.trunk_ports.length;
    entry.access_ports.forEach((id) => {
      const p = ports.get(id);
      if (p && p.state === 'up') active += 1;
      if (p) devices += p.devices || 0;
    });
  });
  return { switches: vlan.switches.length, access, active, trunks, devices };
}

function stateOf(p) {
  return p.state === 'up' ? 'up' : p.state === 'admin_down' ? 'admin' : 'down';
}

function port(sw, id, trunk) {
  const p = sw.ports.get(id);
  if (!p) return '';
  const state = stateOf(p);
  const title = [p.description, trunk && p.neighbour ? t('vlans.towards', { name: p.neighbour }) : '',
    !trunk && p.devices ? t('vlans.devices', { count: p.devices }) : '', t(`vlans.state.${state}`)].filter(Boolean).join(' · ');
  return html`<a class="vlan-port ${state}${trunk ? ' trunk' : ''}" href="${link(['switch', sw.device_id], { port: id })}" title="${title}"><i></i>${p.port}${trunk && p.neighbour ? ` → ${p.neighbour}` : ''}</a>`;
}

function ports(sw, label, ids, trunk, limit = Infinity) {
  if (!ids.length) return '';
  return html`<div class="vlan-ports"><span class="vlan-label">${label}</span>${ids.slice(0, limit).map((id) => port(sw, id, trunk))}
    ${ids.length > limit ? html`<span class="vlan-label">${t('vlans.more', { count: ids.length - limit })}</span>` : ''}</div>`;
}

function vlanTiles(vlan, switches) {
  const s = summary(vlan, switches);
  return html`${tile(s.switches, t('vlans.tile.switches'), 'switch')}${tile(s.access, t('vlans.tile.access', { active: s.active }), 'ports')}
    ${tile(s.trunks, t('vlans.tile.trunks'), 'link')}${tile(s.devices, t('vlans.tile.devices'), 'desk')}`;
}

function detail(vlan, switches, entities) {
  const byEntity = new Map();
  vlan.switches.forEach((entry) => {
    const sw = switches.get(entry.device_id);
    if (!sw) return;
    if (!byEntity.has(sw.entity)) byEntity.set(sw.entity, []);
    byEntity.get(sw.entity).push({ sw, entry });
  });
  const order = [...entities.map((e) => e.id).filter((id) => byEntity.has(id)), ...[...byEntity.keys()].filter((id) => !entities.some((e) => e.id === id))];
  const iconOf = (id) => entityIconName(entities.find((e) => e.id === id) || { id });
  return html`${order.map((entity) => {
      const list = byEntity.get(entity).sort((a, b) => b.entry.access_ports.length - a.entry.access_ports.length);
      return html`<section class="card vlan-entity"><div class="vlan-entity-title">${entityIcon(iconOf(entity), 18)}<h2>${entity}</h2>
          <small>${t('vlans.entity_switches', { count: list.length })}</small></div>
        ${list.map(({ sw, entry }) => html`<div class="vlan-switch rising"><div><a href="${link(['switch', sw.device_id])}">${sw.name}</a>
            <small>${t('vlans.switch_access', { count: entry.access_ports.length })} · ${t('vlans.switch_trunks', { count: entry.trunk_ports.length })}</small></div>
          <div>${ports(sw, t('vlans.label.access'), entry.access_ports, false, SHOWN_PORTS)}${ports(sw, t('vlans.label.voice'), entry.voice_ports, false)}
            ${ports(sw, t('vlans.label.trunks'), entry.trunk_ports, true)}</div></div>`)}</section>`;
    })}
    <div class="note">${t('vlans.note')}</div>`;
}

function cards(list, switches) {
  return list.map((v) => {
    const s = summary(v, switches);
    return html`<a class="vlan-card rising" href="${link(['vlans', v.vlan])}"><b>${v.vlan}</b><span class="vlan-name">${v.name}</span>
      <small>${t('vlans.card.switches', { count: s.switches })} · ${t('vlans.card.access', { count: s.access, active: s.active })} · ${t('vlans.card.trunks', { count: s.trunks })}</small></a>`;
  });
}

// Entrance one after the other (2.10.1: 12 ms per card, 20 ms per switch).
function stagger(root, selector, step, max) {
  root.querySelectorAll(selector).forEach((element, index) => { element.style.animationDelay = `${Math.min(index, max) * step}ms`; });
}

export async function show(main, route) {
  const doc = await load('vlans');
  const index = await loadOptional('switches');
  const entities = index ? index.entities : [];
  const switches = new Map(doc.switches.map((s) => [s.device_id, { ...s, ports: new Map(s.ports.map((p) => [p.port_id, p])) }]));
  const list = [...doc.vlans].sort((a, b) => a.vlan - b.vlan);
  const wanted = (route.parts[1] || '').replace(/[^0-9]/g, '');
  const vlan = list.find((v) => String(v.vlan) === wanted);
  const status = updatedState(doc.generated_at);

  render(main, html`<div class="vlan-choice"><div class="field">${icon('search', 14)}
      <input id="vlan-choice" type="search" list="vlan-list" autocomplete="off" placeholder="${t('vlans.filter')}" aria-label="${t('vlans.filter')}"></div>
      <datalist id="vlan-list">${list.map((v) => html`<option value="${v.vlan}">${v.name}</option>`)}</datalist></div>
    <div class="tiles" id="vlan-tiles"></div><div id="vlan-body"></div>`);
  const body = main.querySelector('#vlan-body');
  const field = main.querySelector('#vlan-choice');
  const open = (text) => {
    const q = text.trim().toLowerCase();
    if (!q) return;
    const found = /^\d+$/.test(q) ? list.find((v) => String(v.vlan) === q)
      : list.find((v) => (v.name || '').toLowerCase() === q) || list.find((v) => [v.name, ...v.other_names].join(' ').toLowerCase().includes(q));
    if (found) window.location.hash = link(['vlans', found.vlan]);
  };
  field.addEventListener('keydown', (event) => { if (event.key === 'Enter') open(field.value); });
  field.addEventListener('change', () => { if (/^\d+$/.test(field.value.trim()) && list.some((v) => String(v.vlan) === field.value.trim())) open(field.value); });

  if (vlan) {
    const names = [vlan.name, ...vlan.other_names].filter(Boolean);
    setHeader({ title: `VLAN ${vlan.vlan}${vlan.name ? ` · ${vlan.name}` : ''}`, status, back: true,
      subtitle: html`${names.length > 1 ? `${t('vlans.other_names', { names: names.join(', ') })} · ` : ''}<a href="${link(['vlans'])}">${t('vlans.all')}</a>` });
    const tiles = main.querySelector('#vlan-tiles');
    render(tiles, vlanTiles(vlan, switches));
    render(body, detail(vlan, switches, entities));
    if (firstDraw) countUp(tiles);
    stagger(body, '.vlan-switch', 20, 20);
    firstDraw = false;
    return undefined;
  }
  setHeader({ title: t('vlans.title'), subtitle: t('vlans.subtitle', { count: list.length, switches: doc.switches.length }), status, back: true });
  const draw = () => {
    const q = field.value.trim().toLowerCase();
    const shown = list.filter((v) => !q || String(v.vlan).startsWith(q) || [v.name, ...v.other_names].join(' ').toLowerCase().includes(q));
    render(body, html`${wanted ? html`<div class="card vlan-unknown">${chip('warning', t('vlans.unknown', { vlan: wanted }))}</div>` : ''}
      <div class="vlan-grid">${cards(shown, switches)}</div>${shown.length ? '' : html`<div class="card muted-text">${t('vlans.none')}</div>`}`);
    stagger(body, '.vlan-card', 12, 30);
  };
  field.addEventListener('input', draw);
  draw();
  firstDraw = false;
  return undefined;
}
