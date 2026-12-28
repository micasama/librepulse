// catalogue-settings.js - « Paramètres > Façades > Catalogue des façades »: the NetBox catalogue that draws the models LibrePulse
// has no drawing for: on or off, its date, its update from an address or from a file (done by the server within a minute).
// micasama - GPL-3.0-or-later

import { html, render } from '../core/html.js';
import { t } from '../core/i18n.js';
import { forget, loadOptional, DataError } from '../core/data.js';
import { pref } from '../core/prefs.js';
import { number } from '../core/format.js';
import { ApiError, canWrite, request, validFeed } from '../core/api.js';

const POLL_SECONDS = 5;
const MAX_FILE = 1500000;   // server/core.php
const REASONS = ['unreachable', 'refused', 'http', 'too_large', 'format', 'address', 'older', 'unreadable'];

async function status() {
  forget('server');
  try {
    return await loadOptional('server');
  } catch (error) {
    if (!(error instanceof DataError)) throw error;
    return null;
  }
}

const day = (date) => new Date(`${date}T12:00:00`).toLocaleDateString(document.documentElement.lang || undefined);

// base64 of a file, without the « data: » in front
const content = (file) => new Promise((resolve) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result).replace(/^[^,]*,/, ''));
  reader.onerror = () => resolve('');
  reader.readAsDataURL(file);
});

export async function catalogueSettings(box, { change, message, apiFailed }) {
  let doc = await status();
  let typed = null;     // address being written
  let waiting = false;

  const draw = () => {
    const known = doc && doc.catalogue;
    const admin = canWrite();
    render(box, html`<p class="settings-note">${t('settings.catalogue.help')}</p>
      <label class="settings-check"><input type="checkbox" id="set-catalogue-on"${pref('device_catalogue') ? html` checked` : ''}> ${t('settings.catalogue.use')}</label>
      ${doc && 'catalogue' in doc ? html`<div class="check-summary ${known ? 'ok' : 'critical'}" id="set-catalogue-state">${known
        ? t('settings.catalogue.state', { count: known.count, shown: number(known.count), date: day(known.date), origin: t(`settings.catalogue.origin.${known.origin}`) }) : t('settings.catalogue.none')}</div>` : ''}
      ${admin ? html`<label class="settings-text"><span>${t('settings.catalogue.address')}</span><input id="set-catalogue-url" type="url" maxlength="290" autocomplete="off" spellcheck="false" value="${typed ?? (known ? known.url : '')}"></label>
        <div class="settings-actions inline"><button type="button" class="dialog-button" id="set-catalogue-update"${waiting ? html` disabled` : ''}>${t('settings.catalogue.update')}</button>
          <label class="dialog-button secondary">${t('settings.catalogue.importing')}<input type="file" id="set-catalogue-file" accept=".gz,application/gzip"${waiting ? html` disabled` : ''} hidden></label></div>`
        : html`<p class="settings-note">${t('settings.catalogue.admin')}</p>`}
      <p class="settings-note">${t('settings.catalogue.note')}</p>`);
  };

  // the end of a request, read in the state of the server
  const follow = async (id) => {
    if (!box.isConnected) return;
    const read = await status();
    const done = read && read.requests.find((r) => r.id === id && ['done', 'failed', 'refused'].includes(r.state));
    if (!done) {
      setTimeout(() => follow(id), POLL_SECONDS * 1000);
      return;
    }
    doc = read;
    waiting = false;
    if (done.state === 'done') typed = null;
    draw();
    if (done.state === 'done') message(t('settings.catalogue.done'));
    else message(t('settings.catalogue.failed', { reason: t(`settings.catalogue.error.${REASONS.includes(done.message) ? done.message : 'unknown'}`) }), 'critical');
  };

  const ask = async (action, args) => {
    waiting = true;
    draw();
    try {
      const id = await request(action, args);
      message(t('settings.catalogue.waiting'));
      follow(id);
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      waiting = false;
      draw();
      apiFailed(error);
    }
  };

  box.addEventListener('input', (event) => {
    if (event.target.id === 'set-catalogue-url') typed = event.target.value;
  });
  box.addEventListener('change', async (event) => {
    const { id, checked, files } = event.target;
    if (id === 'set-catalogue-on') change('device_catalogue', checked);
    if (id !== 'set-catalogue-file' || !files[0]) return;
    const data = files[0].size <= MAX_FILE ? await content(files[0]) : '';
    if (data.startsWith('H4s')) ask('catalogue_import', { content: data });   // what every gzip file begins with
    else message(t('settings.catalogue.bad_file'), 'critical');
  });
  box.addEventListener('click', (event) => {
    if (!event.target.closest('#set-catalogue-update')) return;
    const url = box.querySelector('#set-catalogue-url').value.trim();
    if (validFeed(url) && url.length <= 290) ask('catalogue_update', { url });
    else message(t('settings.catalogue.bad_address'), 'critical');
  });
  draw();
}
