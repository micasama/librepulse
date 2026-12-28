// ups-list.js - list of the UPSs under their tile of the home page: those LibreNMS follows, with their battery and a way to
// their page, then those only seen on the network, whose battery nobody knows.
// micasama - GPL-3.0-or-later

import { html } from '../core/html.js';
import { t, code } from '../core/i18n.js';
import { link } from '../core/router.js';
import { compare, number } from '../core/format.js';
import { canWrite } from '../core/api.js';
import { tileIcon } from '../core/icons.js';
import { librenmsBase } from '../core/settings.js';
import { batteryLevel, known, minutes, otherReasons, placeOf, reasonText, toWatch, unfollowed, upsLink, upsLoad, upsModel, upsName, stateCode, upsState, worst } from '../core/ups.js';
import { alertChips, stateChip } from '../components/alert-notes.js';
import { deviceBadge, deviceName } from '../components/ui.js';

const picture = html`<span class="ups-icon small">${tileIcon('battery', 17)}</span>`;

function portCells(place) {
  if (!place) return html`<td>—</td><td>—</td>`;
  const to = link(['switch', place.switch.device_id], { port: place.port_id });
  return html`<td><a href="${to}"><b>${place.switch.name}</b></a></td><td><a href="${to}"><b class="port-name">${place.port}</b></a>${place.port_description ? html`<small class="sub">${place.port_description}</small>` : ''}
    ${place.shared ? html`<small class="sub">${t('device.behind_port', { count: number(place.shared) })}</small>` : ''}</td>`;
}

export const batteryBar = (ups) => html`<span class="ups-bar level-${batteryLevel(ups)}"><span><i data-w="${ups.battery.percent || 0}"></i></span><b>${known(ups.battery.percent, '%')}</b></span>`;

function followedTable(list, endpoints) {
  const head = ['ups', 'state', 'battery', 'runtime', 'load'].map((key) => t(`ups.col.${key}`));
  return html`<div class="detail-scroll"><table class="detail-table ups-table"><thead><tr>${[...head, t('common.switch'), t('common.port'), ''].map((x) => html`<th>${x}</th>`)}</tr></thead><tbody>${list.map((u) => {
    const state = upsState(u);
    const load = upsLoad(u);
    return html`<tr data-href="${upsLink(u)}" tabindex="0" class="${toWatch(u) ? `row-${worst([u])}` : ''}"><td><span class="ups-who">${picture}<span><b>${upsName(u)}</b><small class="sub">${[upsModel(u), u.address].filter(Boolean).join(' · ')}</small></span></span></td>
      <td>${stateChip(u, state, stateCode(u))} ${alertChips(u, otherReasons(u), (r) => reasonText(r, u))}</td><td>${batteryBar(u)}</td><td class="nowrap"><b>${minutes(u.battery.runtime_minutes)}</b></td>
      <td>${load === null ? '—' : html`<span class="ups-bar load"><span><i data-w="${load}"></i></span><b>${known(load, '%')}</b></span>`}</td>${portCells(placeOf(u, endpoints))}
      <td class="ups-end"><a class="ups-open" href="${upsLink(u)}">${t('ups.open')} →</a></td></tr>`;
  })}</tbody></table></div>`;
}

export function unfollowedTable(list) {
  const base = librenmsBase();
  const write = canWrite();
  const rows = [...list].sort((a, b) => compare(a.switch ? a.switch.name : '', b.switch ? b.switch.name : '') || compare(a.port, b.port));
  return html`<div class="ups-group off"><i></i>${t('ups.group.unfollowed')} <small>${number(list.length)} · ${t('ups.group.unfollowed_help')}</small></div>
    <div class="detail-scroll"><table class="detail-table ups-table off"><thead><tr>${[t('ups.col.ups'), t('home.devices.ip_mac'), t('common.switch'), t('common.port'), ''].map((x) => html`<th>${x}</th>`)}</tr></thead>
    <tbody>${rows.map((d) => html`<tr><td><span class="ups-who">${deviceBadge(d.type, d.vendor, 28)}<span><b>${d.name ? deviceName(d) : t('ups.one')}</b><small class="sub">${[d.vendor, code('proof_level', d.proof_level)].filter(Boolean).join(' · ')}</small></span></span></td>
      <td class="nowrap">${d.ip || '—'}<small class="sub">${d.mac}</small></td>${portCells(d.switch ? d : null)}
      <td class="ups-end">${write && d.mac ? html`<button type="button" class="modify-button" data-modify="${d.mac}" data-type="${d.type}" data-name="${d.name || ''}" data-vendor="${d.vendor || ''}" title="${t('device.correct')}">${t('device.edit')}</button>` : ''}
        ${write && base ? html`<a class="ups-add" href="${new URL('addhost', base).href}" target="_blank" rel="noopener" title="${t('ups.add_help', { address: d.ip || '—' })}">${t('ups.add')} ↗</a>` : ''}</td></tr>`)}</tbody></table></div>`;
}

// Detail of the tile « Onduleurs »: null when LibreNMS follows none (the usual list of devices is enough).
export function upsBody(doc, endpoints) {
  if (!doc || !doc.ups.length) return null;
  const others = unfollowed(doc, endpoints);
  return {
    count: doc.ups.length + others.length,
    body: html`<div class="ups-group"><i></i>${t('ups.group.followed')} <small>${number(doc.ups.length)} · ${t('ups.group.followed_help')}</small><a class="ups-all" href="${link(['ups'])}">${t('ups.all_drawings')} →</a></div>
      ${followedTable(doc.ups, endpoints)}${others.length ? unfollowedTable(others) : ''}`,
  };
}
