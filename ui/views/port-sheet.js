// port-sheet.js - everything known about one port: state, traffic, errors, PoE, VLANs, connected devices with the
// proof of their type, neighbours, and what to check on site. Connected devices can be corrected by hand when the
// server accepts corrections (api.js).
// micasama - GPL-3.0-or-later

import { html, render } from '../core/html.js';
import { t, code } from '../core/i18n.js';
import { bitRate, speed, number, percent, dateTime, duration, relative } from '../core/format.js';
import { link } from '../core/router.js';
import { icon } from '../core/icons.js';
import { librenmsPort } from '../core/settings.js';
import { canWrite, setDevice, DEVICE_TYPES, ApiError } from '../core/api.js';
import { chip, deviceType, deviceName, proofLevel } from '../components/ui.js';
import { portState } from '../components/faceplate.js';

function row(label, value) {
  return value === '' || value === null || value === undefined ? '' : html`<tr><th scope="row">${label}</th><td>${value}</td></tr>`;
}

// What a technician should look at, in plain words, from the facts of the port.
export function advice(p) {
  const list = [];
  if (p.admin_status === 'down') list.push(t('advice.disabled'));
  if ((p.errors_in_per_second || 0) + (p.errors_out_per_second || 0) > 0) list.push(t('advice.errors'));
  if (p.duplex === 'half' && p.oper_status === 'up') list.push(t('advice.half_duplex'));
  if (p.slow_speed_mbps) list.push(t('advice.slow', { speed: p.slow_speed_mbps }));
  if (p.outages_24h > 0) list.push(t('advice.outages', { count: p.outages_24h }));
  if (p.desk_switch) list.push(t('advice.desk_switch'));
  if (p.poe === 'fault') list.push(t('advice.poe_fault'));
  if (p.optical_dbm !== null && p.optical_dbm < -20) list.push(t('advice.optical_low', { dbm: number(p.optical_dbm, 1) }));
  if (p.stale_errors_per_second > 0 && p.oper_status !== 'up') list.push(t('advice.stale_errors'));
  return list;
}

function devicesTable(p) {
  if (p.devices.length === 0) {
    return p.mac_count ? html`<p class="help">${t('port.devices_not_detailed', { count: p.mac_count })}</p>` : html`<p class="help">${t('port.no_device')}</p>`;
  }
  const editable = canWrite();
  return html`<table class="data compact"><thead><tr><th></th><th>${t('device.name')}</th><th>${t('device.address')}</th>
      <th>${t('device.type')}</th><th>${t('device.proof')}</th><th>${t('device.last_seen')}</th>${editable ? html`<th></th>` : ''}</tr></thead>
    <tbody>${p.devices.map((d) => html`<tr data-mac="${d.mac}">
      <td>${deviceType(d.type)}</td>
      <td><b>${deviceName(d)}</b>${d.dns_name && d.dns_name !== d.name ? html`<br><small>${d.dns_name}</small>` : ''}${d.wifi_client ? html` ${chip('info', t('device.wifi_client'))}` : ''}</td>
      <td><code>${d.ip || ''}</code><br><code>${d.mac}</code>${d.vendor ? html`<br><small>${d.vendor}</small>` : ''}</td>
      <td>${code('device_type', d.type)}</td>
      <td>${proofLevel(d.proof_level)}<br><small title="${d.proof.detail}">${code('proof_source', d.proof.source)}${d.proof.detail ? ` : ${d.proof.detail}` : ''}</small></td>
      <td>${relative(d.last_seen)}</td>
      ${editable ? html`<td><button type="button" class="button small" data-action="edit-device" data-mac="${d.mac}" title="${t('device.correct')}">${icon('edit', 13)}</button></td>` : ''}
    </tr>`)}</tbody></table>`;
}

function editForm(d) {
  const options = DEVICE_TYPES.map((type) => html`<option value="${type}"${type === d.type ? ' selected' : ''}>${code('device_type', type)}</option>`);
  return html`<form class="device-form" data-mac="${d.mac}">
    <p><b>${t('device.correct_title', { mac: d.mac })}</b></p>
    <label>${t('device.name')} <input name="name" maxlength="64" value="${d.name}"></label>
    <label>${t('device.type')} <select name="type">${options}</select></label>
    <button type="submit" class="button">${t('common.save')}</button><button type="button" class="button ghost" data-action="cancel-edit">${t('common.cancel')}</button>
    <p class="form-message" role="status"></p></form>`;
}

export function portSheet(doc, p) {
  const vlans = p.vlans.map((v) => html`<span class="vlan-tag"><a href="${link(['vlans', v.vlan])}">${v.vlan}</a>${v.tagged ? html`<small>${t('port.tagged')}</small>` : ''}</span>`);
  const neighbours = p.neighbours.map((n) => html`<li>${n.device_id && n.network ? html`<a href="${link(['switch', n.device_id])}">${n.name}</a>` : html`<b>${n.name}</b>`}
    <small>${n.port} · ${n.protocol}${n.platform ? ` · ${n.platform}` : ''}</small></li>`);
  const tips = advice(p);
  const external = librenmsPort(doc.device.device_id, p.port_id);
  const state = portState(p);
  return html`<div class="sheet-head"><div><h2>${p.short_name || p.name}</h2><p class="subtitle">${p.description || p.name}</p></div>
      <div class="sheet-actions">${external ? html`<a class="button ghost" href="${external}" target="_blank" rel="noopener">${icon('external', 14)} LibreNMS</a>` : ''}
      <button type="button" class="button ghost" data-action="close-sheet" title="${t('common.close')}">${icon('close', 14)}</button></div></div>
    <p>${chip({ up: 'ok', busy: 'warning', flapping: 'warning', errors: 'critical', down: 'muted', disabled: 'muted' }[state], t(`faceplate.${state}`))}
      ${p.watch ? chip('info', `${t('port.watched')} : ${code('watch', p.watch.reason)}${p.watch.detail ? ` (${p.watch.detail})` : ''}`) : ''}
      ${p.desk_switch ? chip('warning', `${t('port.desk_switch_short')} · ${code('desk_switch_level', p.desk_switch.level)}`) : ''}</p>
    ${tips.length ? html`<div class="advice"><b>${t('advice.title')}</b><ul>${tips.map((x) => html`<li>${x}</li>`)}</ul></div>` : ''}
    <table class="facts"><tbody>
      ${row(t('port.status'), `${code('oper_status', p.oper_status)} · ${t('port.admin')} ${code('admin_status', p.admin_status)}`)}
      ${row(t('port.since'), p.status_changed_at ? `${dateTime(p.status_changed_at)} (${relative(p.status_changed_at)})` : '')}
      ${p.oper_status !== 'up' && p.idle_seconds ? row(t('port.idle'), p.never_up ? t('port.never_up') : duration(p.idle_seconds)) : ''}
      ${row(t('port.speed'), p.oper_status === 'up' ? `${speed(p.speed_bps)}${p.duplex ? ` · ${code('duplex', p.duplex)}` : ''}` : '')}
      ${row(t('port.traffic'), p.oper_status === 'up' ? `↓ ${bitRate(p.traffic_in_bps)} · ↑ ${bitRate(p.traffic_out_bps)} · ${percent(p.utilisation_percent)}` : '')}
      ${row(t('port.errors'), `${number(p.errors_in_per_second, 2)} / ${number(p.errors_out_per_second, 2)} ${t('port.per_second')}${p.error_ratio_percent !== null ? ` · ${percent(p.error_ratio_percent, 2)}` : ''}`)}
      ${p.stale_errors_per_second ? row(t('port.stale_errors'), `${number(p.stale_errors_per_second, 1)} ${t('port.per_second')}`) : ''}
      ${row(t('port.outages'), p.outages_24h ? `${p.outages_24h} · ${t('port.last_outage', { date: dateTime(p.last_outage_at) })}` : '0')}
      ${row(t('port.vlans'), vlans.length ? vlans : t('common.unknown'))}
      ${row('PoE', p.poe ? code('poe', p.poe) : '')}
      ${row('STP', p.stp_state || '')}
      ${row(t('port.optical'), p.optical_dbm !== null ? `${number(p.optical_dbm, 1)} dBm` : '')}
      ${row(t('port.transceiver'), p.transceiver)}
      ${row(t('port.medium'), `${code('medium', p.medium)}${p.mixed_medium ? ` (${code('mixed_medium', p.mixed_medium)})` : ''}`)}
      ${row('MTU', p.mtu ?? '')}
      ${row(t('port.mac'), p.mac_address ? html`<code>${p.mac_address}</code>` : '')}
      ${row('ifIndex', p.if_index ?? '')}
    </tbody></table>
    ${neighbours.length ? html`<h3>${t('port.neighbours')}</h3><ul class="neighbours">${neighbours}</ul>` : ''}
    <h3>${t('port.devices', { count: p.devices.length })}</h3>
    <div class="devices">${devicesTable(p)}</div>`;
}

// Click and submit handling of the sheet (edit a device); `container` is the element holding the sheet.
export function bindSheet(container, getPort, onClose) {
  container.addEventListener('click', (event) => {
    const button = event.target.closest('[data-action]');
    if (!button) return;
    const action = button.dataset.action;
    if (action === 'close-sheet') onClose();
    if (action === 'edit-device') {
      const device = getPort().devices.find((d) => d.mac === button.dataset.mac);
      const holder = document.createElement('div');
      render(holder, editForm(device));
      const old = container.querySelector('.device-form');
      if (old) old.remove();
      container.querySelector('.devices').append(holder.firstElementChild);
    }
    if (action === 'cancel-edit') button.closest('form').remove();
  });
  container.addEventListener('submit', async (event) => {
    const form = event.target.closest('.device-form');
    if (!form) return;
    event.preventDefault();
    const data = new FormData(form);
    const message = form.querySelector('.form-message');
    try {
      await setDevice(form.dataset.mac, String(data.get('name')), String(data.get('type')));
      message.textContent = t('device.saved');
      message.className = 'form-message ok';
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      message.textContent = t(`api.${error.code}`);
      message.className = 'form-message critical';
    }
  });
}
