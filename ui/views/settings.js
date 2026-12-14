// settings.js - preferences of this browser, and the manual corrections of connected devices (corrections.json):
// device names and types fixed by hand, naming patterns. Corrections can be changed only when the server accepts
// them (data-api-url); otherwise they are shown read-only.
// micasama - GPL-3.0-or-later

import { html, render } from '../core/html.js';
import { t, code, LANGUAGES } from '../core/i18n.js';
import { loadOptional } from '../core/data.js';
import { pref, setPref, resetPrefs } from '../core/prefs.js';
import { DATA_URL, API_URL, LIBRENMS_URL } from '../core/settings.js';
import { canWrite, removeDevice, setNamingPattern, removeNamingPattern, DEVICE_TYPES, ApiError } from '../core/api.js';
import { pageHeader, empty, deviceType } from '../components/ui.js';

function select(name, value, options) {
  return html`<select name="${name}">${options.map(([v, label]) => html`<option value="${v}"${String(v) === String(value) ? ' selected' : ''}>${label}</option>`)}</select>`;
}

function preferences() {
  return html`<section class="card"><h2>${t('settings.preferences')}</h2><form class="settings-form" id="prefs">
    <label>${t('settings.language')} ${select('language', pref('language'), [['auto', t('settings.auto')], ...LANGUAGES.map((l) => [l, t(`settings.lang_${l}`)])])}</label>
    <label>${t('settings.theme')} ${select('theme', pref('theme'), [['auto', t('settings.auto')], ['dark', t('settings.dark')], ['light', t('settings.light')]])}</label>
    <label>${t('settings.refresh')} ${select('refresh_seconds', pref('refresh_seconds'), [30, 60, 120, 300].map((s) => [s, t('time.seconds', { count: s })]))}</label>
    <label>${t('settings.tv_refresh')} ${select('tv_refresh_seconds', pref('tv_refresh_seconds'), [15, 30, 60, 120].map((s) => [s, t('time.seconds', { count: s })]))}</label>
    <div><button type="submit" class="button">${t('common.save')}</button> <button type="button" class="button ghost" data-action="reset">${t('settings.reset')}</button></div>
    <p class="help">${t('settings.local_help')}</p></form></section>`;
}

function corrections(doc) {
  const editable = canWrite();
  const devices = doc ? Object.entries(doc.devices) : [];
  const patterns = doc ? Object.entries(doc.naming_patterns) : [];
  return html`<section class="card" id="corrections"><h2>${t('settings.corrections')}</h2>
    <p class="help">${editable ? t('settings.corrections_help') : t('settings.read_only')}</p>
    <h3>${t('settings.manual_devices', { count: devices.length })}</h3>
    ${devices.length ? html`<table class="data compact"><thead><tr><th>MAC</th><th>${t('device.name')}</th><th>${t('device.type')}</th>${editable ? html`<th></th>` : ''}</tr></thead>
      <tbody>${devices.map(([mac, d]) => html`<tr><td><code>${mac}</code></td><td>${d.name}</td><td>${d.type ? html`${deviceType(d.type)} ${code('device_type', d.type)}` : ''}</td>
        ${editable ? html`<td><button type="button" class="button small ghost" data-action="remove-device" data-mac="${mac}">${t('common.remove')}</button></td>` : ''}</tr>`)}</tbody></table>`
      : empty(t('settings.no_manual_device'))}
    <p class="help">${t('settings.device_from_port')}</p>
    <h3>${t('settings.patterns', { count: patterns.length })}</h3>
    ${patterns.length ? html`<table class="data compact"><thead><tr><th>${t('settings.pattern')}</th><th>${t('device.type')}</th>${editable ? html`<th></th>` : ''}</tr></thead>
      <tbody>${patterns.map(([pattern, type]) => html`<tr><td><code>${pattern}</code></td><td>${deviceType(type)} ${code('device_type', type)}</td>
        ${editable ? html`<td><button type="button" class="button small ghost" data-action="remove-pattern" data-pattern="${pattern}">${t('common.remove')}</button></td>` : ''}</tr>`)}</tbody></table>`
      : empty(t('settings.no_pattern'))}
    ${editable ? html`<form class="settings-form inline" id="pattern-form"><label>${t('settings.pattern')} <input name="pattern" maxlength="40" placeholder="pc-####" required></label>
      <label>${t('device.type')} ${select('type', 'workstation', DEVICE_TYPES.map((d) => [d, code('device_type', d)]))}</label>
      <button type="submit" class="button">${t('common.add')}</button></form>
      <p class="help">${t('settings.pattern_help')}</p>` : ''}
    <p class="form-message" id="corrections-message" role="status"></p></section>`;
}

function about() {
  return html`<section class="card"><h2>${t('settings.about')}</h2><table class="facts"><tbody>
    <tr><th scope="row">${t('settings.data_url')}</th><td><code>${DATA_URL.href}</code></td></tr>
    <tr><th scope="row">${t('settings.api_url')}</th><td>${API_URL ? html`<code>${API_URL.href}</code>` : t('settings.none')}</td></tr>
    <tr><th scope="row">LibreNMS</th><td>${LIBRENMS_URL ? html`<code>${LIBRENMS_URL.href}</code>` : t('settings.none')}</td></tr>
  </tbody></table><p class="help">${t('settings.about_help')}</p></section>`;
}

export async function show(main) {
  const doc = await loadOptional('corrections');
  render(main, html`${pageHeader(t('settings.title'))}${preferences()}${corrections(doc)}${about()}`);
  const message = main.querySelector('#corrections-message');
  const report = async (promise) => {
    try {
      await promise;
      message.textContent = t('device.saved');
      message.className = 'form-message ok';
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      message.textContent = t(`api.${error.code}`);
      message.className = 'form-message critical';
    }
  };
  main.querySelector('#prefs').addEventListener('submit', (event) => {
    event.preventDefault();
    const data = new FormData(event.target);
    setPref('language', data.get('language'));
    setPref('theme', data.get('theme'));
    setPref('refresh_seconds', Number(data.get('refresh_seconds')));
    setPref('tv_refresh_seconds', Number(data.get('tv_refresh_seconds')));
    document.dispatchEvent(new CustomEvent('librepulse:preferences'));
  });
  main.addEventListener('click', (event) => {
    const button = event.target.closest('[data-action]');
    if (!button) return;
    if (button.dataset.action === 'reset') {
      resetPrefs();
      document.dispatchEvent(new CustomEvent('librepulse:preferences'));
    }
    if (button.dataset.action === 'remove-device') report(removeDevice(button.dataset.mac));
    if (button.dataset.action === 'remove-pattern') report(removeNamingPattern(button.dataset.pattern));
  });
  const form = main.querySelector('#pattern-form');
  if (form) {
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const data = new FormData(form);
      report(setNamingPattern(String(data.get('pattern')).trim(), String(data.get('type'))));
    });
  }
}
