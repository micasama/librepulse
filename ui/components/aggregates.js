// aggregates.js - aggregated links of a switch (LACP, Bridge-Aggregation, Trk, Port-channel): the violet number also
// drawn on their ports, the row of the port sheet, the list of the switch page. An aggregate whose ports were deduced,
// or are unknown, always says so. micasama - GPL-3.0-or-later

import { html } from '../core/html.js';
import { t } from '../core/i18n.js';
import { speed } from '../core/format.js';
import { chip } from './ui.js';

export const aggregatesOf = (doc) => doc.aggregates || [];
export const aggregateOf = (doc, p) => (p.aggregate ? aggregatesOf(doc).find((g) => g.port_id === p.aggregate) : undefined);
export const aggregatePill = (g, up = true) => html`<span class="lag-pill${up ? '' : ' off'}">${g.label}</span>`;

const isUp = (p) => p.oper_status === 'up';
const find = (doc, ids) => (ids || []).map((id) => doc.ports.find((p) => p.port_id === id)).filter(Boolean);
const portButton = (p) => html`<button type="button" class="lag-port${isUp(p) ? '' : ' off'}" data-open-port="${p.port_id}">${p.short_name || p.name}</button>`;
const listOf = (ports) => ports.map((p, i) => html`${i ? ', ' : ''}${portButton(p)}`);
const note = (key) => html` <small class="muted-text" title="${t(`aggregates.${key}_help`)}">(${t(`aggregates.${key}`)})</small>`;

// Its cables: `up`, `down` (members for sure), `probable` (down, same description: LibreNMS does not say it).
function cables(doc, g) {
  const ports = find(doc, g.ports);
  return { up: ports.filter(isUp), down: ports.filter((p) => !isUp(p)), probable: find(doc, g.inactive_ports) };
}

// [level of the chip, text]
function state(doc, g) {
  const { up, down, probable } = cables(doc, g);
  const off = down.length + probable.length;
  if (g.admin_status === 'down') return ['muted', t('switch.state.disabled')];
  if (g.oper_status !== 'up') return ['critical', t('switch.state.down')];
  if (!up.length) return ['muted', t('switch.state.up')];
  return [off ? 'warning' : up.length > 1 ? 'ok' : 'muted', `${t('aggregates.active', { count: up.length })}${off ? `, ${t('aggregates.inactive', { count: off })}` : ''}`];
}

export const aggregateText = (doc, g) => `${g.name} · ${state(doc, g)[1]}`;

// Value of the row « Agrégation » in the sheet of a port.
export function aggregateFacts(doc, p) {
  const g = aggregateOf(doc, p);
  const { up, down, probable } = cables(doc, g);
  const others = up.filter((x) => x !== p);
  const on = isUp(p);
  const parts = [
    others.length ? html`${t('aggregates.active', { count: up.length })}${on ? `, ${t('aggregates.with')}` : ' :'} ${listOf(others)}` : on ? t('aggregates.alone') : '',
    down.some((x) => x !== p) ? html`${t('aggregates.off')} ${listOf(down.filter((x) => x !== p))}` : '',
    probable.some((x) => x !== p) ? html`${t('aggregates.off')} ${listOf(probable.filter((x) => x !== p))}${note('probable')}` : '',
  ].filter(Boolean);
  const short = g.oper_status === 'up' && (up.length === 1 || down.length + probable.length > 0);
  return html`${aggregatePill(g, on)} <b>${g.name}</b>${g.oper_status === 'up' ? ` · ${speed(g.speed_bps)}` : ` · ${state(doc, g)[1]}`}
    ${probable.includes(p) ? note('probable') : g.source === 'deduced' ? note('deduced') : ''}
    <div><small${short ? html` class="warning-text"` : ''}>${parts.map((x, i) => html`${i ? ' · ' : ''}${x}`)}</small></div>`;
}

// Spanning tree of a port: a member often says « blocking » while its aggregate, the only one that counts, forwards.
export function stpFacts(doc, p) {
  const g = aggregateOf(doc, p);
  return g && g.stp_state ? html`${g.stp_state} <small>(${t('aggregates.stp')})</small>` : p.stp_state || '—';
}

export function aggregatesCard(doc) {
  const list = [...aggregatesOf(doc)].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  if (!list.length) return '';
  const alone = list.filter((g) => g.oper_status === 'up' && cables(doc, g).up.length === 1).length;
  return html`<section class="card appear lag-card"><h2>${t('aggregates.title')} <small>${list.length}${alone ? ` · ${t('aggregates.on_one', { count: alone })}` : ''}</small></h2>
    <div class="table-wrap"><table class="data"><tbody>${list.map((g) => {
    const { up, down, probable } = cables(doc, g);
    const [level, text] = state(doc, g);
    const ports = [...up, ...down];
    return html`<tr data-aggregate="${g.port_id}"><td>${aggregatePill(g, g.oper_status === 'up')}</td><td class="nowrap"><b>${g.name}</b></td><td>${g.description}</td>
      <td>${ports.length ? html`${listOf(ports)}${g.source === 'deduced' ? note('deduced') : ''}` : ''}${probable.length ? html`${ports.length ? ' + ' : ''}${listOf(probable)}${note('probable')}` : ''}
        ${ports.length || probable.length ? '' : g.source === 'unknown' ? note('unknown') : t('aggregates.empty')}</td>
      <td class="nowrap">${g.oper_status === 'up' ? speed(g.speed_bps) : ''}</td><td class="nowrap">${chip(level, text)}</td></tr>`;
  })}</tbody></table></div></section>`;
}
