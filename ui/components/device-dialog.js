// device-dialog.js - « Modifier » of the lists and pages. Two dialogs, both for LibreNMS administrators, kept in
// corrections.json for every computer:
//   openDeviceDialog()   a device the switches see, by its MAC address: type, shown name, brand, location;
//   openFollowedDialog() a device LibreNMS follows, by its id: name, location, brand and model, where SNMP gives nothing or a
//                        wrong value. An empty field goes back to what LibreNMS says, written in grey.
// The port sheet keeps its own form for the type and the name.
// micasama - GPL-3.0-or-later

import { html, render } from '../core/html.js';
import { t, code } from '../core/i18n.js';
import { forget, loadOptional, DataError } from '../core/data.js';
import { setDevice, setFollowed, removeDevice, canWrite, DEVICE_TYPES, ApiError } from '../core/api.js';
import { icon } from '../core/icons.js';

// Proposed while the brand is typed; any other can be written.
const BRANDS = ['Allied Telesis', 'APC', 'Arista', 'Aruba', 'Axis', 'Brother', 'Canon', 'Cisco', 'D-Link', 'Dahua', 'Dell', 'Eaton', 'Epson', 'Extreme Networks', 'Fortinet',
  'Fujitsu', 'H3C', 'Hikvision', 'HP', 'HPE', 'HPE Aruba', 'HPE ProCurve', 'Huawei', 'IBM', 'Juniper', 'Konica Minolta', 'Kyocera', 'Legrand', 'Lenovo', 'Lexmark', 'MikroTik', 'Mitel',
  'NetApp', 'Netgear', 'Palo Alto', 'QNAP', 'Ricoh', 'Ruckus', 'Samsung', 'Schneider Electric', 'Sophos', 'Stormshield', 'Supermicro', 'Synology', 'TP-Link', 'Ubiquiti', 'VMware', 'Xerox', 'Zebra', 'Zyxel'];
const LENGTH = { name: 64, location: 120, brand: 40, model: 80 };

async function byHand() {
  forget('corrections');
  try {
    return (await loadOptional('corrections')) || {};
  } catch (error) {
    if (!(error instanceof DataError)) throw error;
    return {};
  }
}

const field = (key, value, found) => html`<label>${t(`device.${key === 'name' ? 'shown_name' : key}`)}<input id="device-${key}" maxlength="${LENGTH[key]}" autocomplete="off" value="${value || ''}" placeholder="${found || t('device.not_given')}"${key === 'brand' ? html` list="device-brands"` : ''}></label>`;

function open({ title, about, fields, back, save, reset }) {
  const dialog = document.createElement('dialog');
  dialog.className = 'modal device-dialog';
  document.body.append(dialog);
  render(dialog, html`<form method="dialog">
    <div class="dialog-head"><h2>${title}</h2><button class="dialog-close" value="close" title="${t('common.close')}">×</button></div>
    <p class="settings-note">${about}</p>
    <div class="device-fields">${fields}</div><datalist id="device-brands">${BRANDS.map((b) => html`<option value="${b}"></option>`)}</datalist>
    <div class="settings-actions inline"><button type="button" class="dialog-button" id="device-save">${t('common.save')}</button>
      ${reset ? html`<button type="button" class="dialog-button secondary" id="device-auto">${back}</button>` : ''}</div>
    <div class="settings-message" id="device-message" role="status"></div></form>`);
  const message = dialog.querySelector('#device-message');
  const value = (key) => dialog.querySelector(`#device-${key}`).value.trim();
  const send = async (promise, text) => {
    try {
      await promise;
      message.textContent = text;
      message.className = 'settings-message ok';
      setTimeout(() => dialog.close(), 1200);
      forget();
      document.dispatchEvent(new CustomEvent('librepulse:settings'));   // every view is drawn again with the new values
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      message.textContent = t(`api.${error.code}`);
      message.className = 'settings-message critical';
    }
  };
  const saveNow = () => save(send, value);
  dialog.querySelector('#device-save').addEventListener('click', saveNow);
  dialog.querySelector('form').addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || !event.target.matches('input')) return;
    event.preventDefault();   // Enter would press the close button
    saveNow();
  });
  if (reset) dialog.querySelector('#device-auto').addEventListener('click', () => reset(send));
  dialog.addEventListener('close', () => dialog.remove());
  dialog.showModal();
}

// type, name, vendor: what the page shows now. chosen: the type proposed at once (« ce n'est pas un pare-feu »).
export async function openDeviceDialog({ mac, type = '', name = '', vendor = '', chosen = '' }) {
  const mine = ((await byHand()).devices || {})[mac] || {};
  const kind = chosen || mine.type || '';
  open({
    title: t('device.dialog_title'),
    about: html`${t('device.dialog_mac')} <b>${mac}</b> ${t('device.dialog_help')}`,
    fields: html`<label>${t('device.type')}<select id="device-type"><option value="">${mine.type || !type ? t('device.type_auto') : t('device.type_found', { type: code('device_type', type) })}</option>
        ${DEVICE_TYPES.map((d) => html`<option value="${d}"${d === kind ? html` selected` : ''}>${code('device_type', d)}</option>`)}</select></label>
      ${field('name', mine.name, mine.name ? '' : name)}${field('brand', mine.brand, mine.brand ? '' : vendor)}${field('location', mine.location)}`,
    back: t('device.back_auto'),
    save: (send, value) => send(setDevice(mac, value('name'), value('type'), { brand: value('brand'), location: value('location') }), t('device.saved')),
    reset: Object.keys(mine).length ? (send) => send(removeDevice(mac), t('device.saved')) : null,
  });
}

const FIELDS = ['name', 'location', 'brand', 'model'];
export async function openFollowedDialog(device, fields = FIELDS) {
  const mine = ((await byHand()).followed || {})[device.device_id] || {};
  const found = (key) => ((device.found && key in device.found ? device.found[key] : mine[key] ? '' : device[key]) || '');
  open({
    title: t('device.followed_title'),
    about: t('device.followed_help'),
    fields: fields.map((key) => field(key, mine[key], String(found(key)))),
    back: t('device.back_librenms'),
    save: (send, value) => send(setFollowed(device.device_id, { ...mine, ...Object.fromEntries(fields.map((key) => [key, value(key)])) }), t('device.saved_now')),
    reset: Object.keys(mine).length ? (send) => send(setFollowed(device.device_id, {}), t('device.saved_now')) : null,
  });
}

// The button that opens it, for administrators, and what answers it: find(device_id as text) gives the device.
export function bindFollowed(root, find, fields) {
  root.addEventListener('click', (event) => {
    const button = event.target.closest('[data-followed]');
    const device = button && find(button.dataset.followed);
    if (device) openFollowedDialog(device, fields);
  });
}
export const followedButton = (device, style = 'button ghost small') => (canWrite()
  ? html`<button type="button" class="${style}" data-followed="${device.device_id}" title="${t('device.followed_button')}" aria-label="${t('device.followed_button')}">${icon('edit', 13)}${style.startsWith('header') ? '' : html`<span>${t('device.edit')}</span>`}</button>` : '');
