// device-dialog.js - « Corriger un appareil » of 2.10.1, opened by the « Modifier » button of the device lists under
// the home page tiles: type and shown name of a device, kept in corrections.json for every computer, or back to the
// automatic recognition. The port sheet keeps its own form.
// micasama - GPL-3.0-or-later

import { html, render } from '../core/html.js';
import { t, code } from '../core/i18n.js';
import { setDevice, removeDevice, DEVICE_TYPES, ApiError } from '../core/api.js';

export function openDeviceDialog({ mac, type, name, manual }) {
  const dialog = document.createElement('dialog');
  dialog.className = 'modal device-dialog';
  document.body.append(dialog);
  render(dialog, html`<form method="dialog">
    <div class="dialog-head"><h2>${t('device.dialog_title')}</h2><button class="dialog-close" value="close" title="${t('common.close')}">×</button></div>
    <p class="settings-note">${t('device.dialog_mac')} <b>${mac}</b> ${t('device.dialog_help')}</p>
    <div class="device-fields"><label>${t('device.type')}<select id="device-type">${DEVICE_TYPES.filter((d) => d !== 'unknown').map((d) => html`<option value="${d}"${d === type ? html` selected` : ''}>${code('device_type', d)}</option>`)}</select></label>
      <label>${t('device.shown_name')}<input id="device-name" maxlength="64" autocomplete="off" value="${manual ? name || '' : ''}" placeholder="${t('device.name_placeholder')}"></label></div>
    <div class="settings-actions inline"><button type="button" class="dialog-button" id="device-save">${t('common.save')}</button>
      ${manual ? html`<button type="button" class="dialog-button secondary" id="device-auto">${t('device.back_auto')}</button>` : ''}</div>
    <div class="settings-message" id="device-message" role="status"></div></form>`);
  const message = dialog.querySelector('#device-message');
  const send = async (promise) => {
    try {
      await promise;
      message.textContent = t('device.saved');
      message.className = 'settings-message ok';
      setTimeout(() => dialog.close(), 1500);
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      message.textContent = t(`api.${error.code}`);
      message.className = 'settings-message critical';
    }
  };
  dialog.querySelector('#device-save').addEventListener('click', () => send(setDevice(mac, dialog.querySelector('#device-name').value, dialog.querySelector('#device-type').value)));
  const auto = dialog.querySelector('#device-auto');
  if (auto) auto.addEventListener('click', () => send(removeDevice(mac)));
  dialog.addEventListener('close', () => dialog.remove());
  dialog.showModal();
}
