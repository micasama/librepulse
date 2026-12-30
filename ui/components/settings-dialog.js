// settings-dialog.js - the « Paramètres » dialog of 2.10.1 and its tabs (in three groups since 3.0.2): appearance (title, description, logo,
// background), refresh, faceplate style by model, icon by entity, naming conventions of the devices, networks and DNS,
// check of the published files, HTTPS check, common settings saved on the server, backups.
// Settings are kept in this browser (prefs.js); an administrator saves them on the server for every browser and the TV
// (settings.json), each browser can then change them for itself, as in 2.10.1.
// micasama - GPL-3.0-or-later

import { html, render } from '../core/html.js';
import { t, code } from '../core/i18n.js';
import { load, loadOptional, loadFaceplate, forget, DataError, CONTRACT_MAJOR } from '../core/data.js';
import { pref, setPref, resetPref, resetPrefs, validValue, sharedPrefs, localPrefs, sharedValues, commonValues, importPrefs, canStore, TV_LAYOUTS } from '../core/prefs.js';
import { appTitle, appSubtitle, applyAppearance, entityIconName, DEFAULT_LOGO } from '../core/appearance.js';
import { icon, entityIcon, ENTITY_ICONS } from '../core/icons.js';
import { dataUrl, API_URL, UI_URL, LIBRENMS_URL } from '../core/settings.js';
import { brandLogo, loadBrands } from '../core/brands.js';
import { drawLibrenmsButton } from './header-buttons.js';
import { accountActive } from '../core/account.js';
import { canWrite, request, saveSettings, removeSettings, setNamingPattern, removeNamingPattern, removeDevice, DEVICE_TYPES, ApiError } from '../core/api.js';
import { dateTime, number } from '../core/format.js';
import { downloadJson } from '../core/download.js';
import { FAMILIES, familyName } from './faceplate.js';
import { deviceType } from './ui.js';
import { maintenance } from './maintenance.js';
import { update } from './update.js';
import { catalogueSettings } from './catalogue-settings.js';
import { newsSettings } from './news-settings.js';
import { thresholdSettings } from './threshold-settings.js';
import { effects, radio } from './tv-settings.js';

// the menu of 3.0.2: the tabs in three groups (name of the tab, then its icon)
const GROUPS = [
  ['display', [['appearance', 'tab_appearance'], ['refresh', 'tab_refresh'], ['tv', 'tab_tv'], ['news', 'shield'], ['faceplates', 'tab_faceplates']]],
  ['data', [['entities', 'tab_entities'], ['devices', 'tab_devices'], ['dns', 'tab_dns'], ['thresholds', 'gauge']]],
  ['server', [['update', 'download'], ['maintenance', 'code'], ['check', 'tab_check'], ['https', 'tab_https'], ['shared', 'tab_shared'], ['backup', 'tab_backup']]],
];
const GROUP_OF = Object.fromEntries(GROUPS.flatMap(([group, tabs]) => tabs.map(([name]) => [name, group])));
const LEAD_TITLES = ['faceplates', 'entities', 'devices', 'dns', 'maintenance', 'update', 'check', 'https', 'shared', 'backup'];   // settings_panel.card.<tab>
const MARK = { ok: '✓', critical: '✕', warning: '!', muted: 'i' };
const FRESH_MINUTES = 15;   // the engine runs every 5 minutes

let dialog = null;

const now = () => Date.now() / 1000;
const line = (level, text, advice = '') => html`<div class="check-line ${level}"><b>${MARK[level] || '–'}</b><div>${text}${advice ? html`<small>${advice}</small>` : ''}</div></div>`;
const clock = () => new Date().toLocaleTimeString(document.documentElement.lang || undefined);
function summary(lines, okText) {
  const bad = lines.filter((l) => l[0] === 'critical').length;
  return html`<div class="check-summary ${bad ? 'critical' : 'ok'}">${bad ? t('settings.to_fix', { count: bad }) : okText} · ${clock()}</div>
    ${lines.map(([level, text, advice]) => line(level, text, advice))}`;
}

function message(text, level = 'ok') {
  const box = dialog && dialog.querySelector('#settings-message');
  if (!box) return;
  box.textContent = text;
  box.className = `settings-message ${level}`;
  clearTimeout(message.timer);
  if (text) message.timer = setTimeout(() => { if (box.textContent === text) box.textContent = ''; }, 6000);
}

// A setting changed: kept in this browser, then the page is drawn again (or only the appearance, while a slider moves).
function change(name, value, { redraw = true } = {}) {
  if (!setPref(name, value)) message(t('settings.not_stored'), 'critical');
  if (redraw) document.dispatchEvent(new CustomEvent('librepulse:settings'));
  else applyAppearance();
}

function apiFailed(error) {
  if (!(error instanceof ApiError)) throw error;
  message(t('settings.failed', { reason: t(`api.${error.code}`) }), 'critical');
}

// Two clicks within 4 s, as in 2.10.1 (« Confirmer ? »).
function confirmed(button) {
  if (button.classList.contains('confirm')) {
    clearTimeout(button.timer);
    button.classList.remove('confirm');
    button.textContent = button.dataset.text;
    return true;
  }
  button.dataset.text = button.textContent;
  button.classList.add('confirm');
  button.textContent = t('settings.confirm');
  button.timer = setTimeout(() => {
    button.classList.remove('confirm');
    button.textContent = button.dataset.text;
  }, 4000);
  return false;
}

// Picture chosen -> resized picture (data URL), light enough for the browser and the settings file. Read as a data URL:
// the Content-Security-Policy of the page allows data: pictures, not blob: ones.
function readFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error(t('settings.unreadable_image')));
    reader.readAsDataURL(file);
  });
}

async function resized(file, maxWidth, maxHeight, type, quality) {
  if (!/^image\//.test(file.type)) throw new Error(t('settings.not_image'));
  const source = await readFile(file);
  const img = new Image();
  await new Promise((resolve, reject) => {
    img.onload = resolve;
    img.onerror = () => reject(new Error(t('settings.unreadable_image')));
    img.src = source;
  });
  let w = img.naturalWidth || 400;
  let h = img.naturalHeight || 100;
  const k = Math.min(1, maxWidth / w, maxHeight / h);
  w = Math.max(1, Math.round(w * k));
  h = Math.max(1, Math.round(h * k));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const context = canvas.getContext('2d');
  context.drawImage(img, 0, 0, w, h);
  let sum = 0;
  let n = 0;
  const pixels = context.getImageData(0, 0, w, h).data;   // white logo? (mean light of the visible pixels)
  for (let i = 0; i < pixels.length; i += 16) {
    if (pixels[i + 3] > 128) {
      sum += (pixels[i] + pixels[i + 1] + pixels[i + 2]) / 3;
      n += 1;
    }
  }
  return { url: canvas.toDataURL(type, quality), w, h, light: n ? sum / n > 200 : false };
}

async function switchesDoc() {
  try {
    return await load('switches');
  } catch (error) {
    if (!(error instanceof DataError)) throw error;
    return null;
  }
}

// ------------------------------------------------------------------ Apparence
async function appearance(box) {
  const doc = await switchesDoc();
  const organisation = doc ? doc.organisation : '';
  const count = doc ? doc.switches.length : 0;
  const inUse = await loadBrands();
  const draw = () => {
    const brands = [...new Set([...inUse, ...Object.keys(pref('brand_logos'))])];
    render(box, html`<label class="settings-label">${t('settings.texts_label')}</label>
      <div class="settings-texts">
        <label class="settings-text"><span>${t('settings.title_field')}</span><input id="set-title" maxlength="60" placeholder="${organisation || t('app.name')}" autocomplete="off" value="${pref('title')}"></label>
        <label class="settings-text"><span>${t('settings.subtitle_field')}</span><input id="set-subtitle" maxlength="120" placeholder="${t('settings.subtitle_placeholder')}" autocomplete="off" value="${pref('subtitle')}"></label>
        <div class="settings-text-foot"><small><code>{n}</code> ${t('settings.texts_help')}</small>
          <button type="button" class="dialog-button secondary" id="set-texts-reset">${t('settings.texts_reset')}</button></div>
        <div class="settings-text-preview"><b id="set-title-preview">${appTitle(organisation)}</b><small id="set-subtitle-preview">${appSubtitle(count)}</small></div>
      </div>
      <label class="settings-label">${t('settings.logo_label')}</label>
      <div class="settings-row">
        <div class="settings-logo-frame">${pref('logo') ? html`<img id="set-logo-preview" src="${pref('logo')}" alt="${t('settings.logo_alt')}"${pref('logo_white') ? html` class="invert"` : ''}>` : html`<span class="logo"><img class="default-logo" src="${DEFAULT_LOGO}" alt="${t('app.name')}"></span>`}</div>
        <div class="settings-actions">
          <label class="dialog-button">${t('settings.choose_image')}<input type="file" id="set-logo-file" accept="image/png,image/jpeg,image/webp,image/svg+xml" hidden></label>
          <button type="button" class="dialog-button secondary" id="set-logo-reset">${t('settings.logo_reset')}</button>
          <label class="settings-slider">${t('settings.logo_size')} <input type="range" id="set-logo-size" min="32" max="80" step="2" value="${pref('logo_size')}"> <b id="set-logo-size-value">${pref('logo_size')} px</b></label>
          <small>${t('settings.logo_help')}</small>
          <label class="settings-check"><input type="checkbox" id="set-logo-white"${pref('logo_white') ? html` checked` : ''}> ${t('settings.logo_white')}</label>
        </div>
      </div>
      <label class="settings-label">${t('settings.librenms_label')}</label>
      <div class="settings-row">
        <div class="settings-logo-frame settings-librenms-frame" id="set-librenms-preview"><span class="librenms-slot"></span></div>
        <div class="settings-actions">
          <label class="settings-text"><span>${t('settings.librenms_url')}</span><input id="set-librenms-url" maxlength="120" autocomplete="off" spellcheck="false" placeholder="${LIBRENMS_URL ? LIBRENMS_URL.pathname : '/'}" value="${pref('librenms_url')}"></label>
          <small>${t('settings.librenms_url_help', { found: LIBRENMS_URL ? LIBRENMS_URL.pathname : t('settings.librenms_none') })}</small>
          <label class="settings-field">${t('settings.librenms_logo')} <select id="set-librenms-logo">
            <option value="auto"${pref('librenms_logo') === 'auto' ? html` selected` : ''}>${t('settings.librenms_logo_auto')}</option>
            <option value="official"${pref('librenms_logo') === 'official' ? html` selected` : ''}>${t('settings.librenms_logo_official')}</option>
            <option value="custom"${pref('librenms_logo') === 'custom' ? html` selected` : ''}>${t('settings.librenms_logo_custom')}</option>
            <option value="none"${pref('librenms_logo') === 'none' ? html` selected` : ''}>${t('settings.librenms_logo_none')}</option>
          </select></label>
          <label class="dialog-button">${t('settings.choose_image')}<input type="file" id="set-librenms-file" accept="image/png,image/jpeg,image/webp,image/svg+xml" hidden></label>
          <small>${t('settings.librenms_logo_help')}</small>
        </div>
      </div>
      <label class="settings-label">${t('settings.background_label')}</label>
      <div class="settings-row">
        <div class="settings-background-frame${pref('background') ? '' : ' empty'}" id="set-background-preview">${pref('background') ? '' : t('settings.no_background')}</div>
        <div class="settings-actions">
          <label class="dialog-button">${t('settings.choose_image')}<input type="file" id="set-background-file" accept="image/*" hidden></label>
          <button type="button" class="dialog-button secondary" id="set-background-reset">${t('settings.background_reset')}</button>
          <label class="settings-field">${t('settings.background_where')} <select id="set-background-where">${['all', 'page', 'tv'].map((w) => html`<option value="${w}"${pref('background_where') === w ? html` selected` : ''}>${t(`settings.where.${w}`)}</option>`)}</select></label>
          <label class="settings-field">${t('settings.background_dark')} <input type="range" id="set-background-dark" min="0" max="90" step="5" value="${pref('background_dark')}"><span id="set-background-dark-value">${pref('background_dark')} %</span></label>
          <label class="settings-field">${t('settings.background_blur')} <input type="range" id="set-background-blur" min="0" max="20" step="1" value="${pref('background_blur')}"><span id="set-background-blur-value">${pref('background_blur')} px</span></label>
        </div>
      </div>
      ${brands.length ? html`<label class="settings-label">${t('settings.brands_label')}</label>
      <p class="settings-note">${t('settings.brands_help')}</p>
      <div class="settings-brands">${brands.map((brand) => html`<div class="settings-brand"><span class="settings-brand-frame">${brandLogo(brand) ? html`<img src="${brandLogo(brand)}" alt="">` : html`<b>${brand}</b>`}</span>
        <span class="settings-brand-name"><b>${brand}</b><small>${t(`settings.brand_from.${pref('brand_logos')[brand] ? 'chosen' : brandLogo(brand) ? 'librenms' : 'none'}`)}</small></span>
        <label class="dialog-button">${t('settings.choose_image')}<input type="file" data-brand-file="${brand}" accept="image/png,image/jpeg,image/webp,image/svg+xml" hidden></label>
        ${pref('brand_logos')[brand] ? html`<button type="button" class="dialog-button secondary" data-brand-reset="${brand}">${t('settings.brand_reset')}</button>` : ''}</div>`)}</div>` : ''}`);
    box.querySelectorAll('[data-brand-file]').forEach((input) => input.addEventListener('change', async () => {
      const file = input.files[0];
      if (!file) return;
      try {
        const r = await resized(file, 252, 81, 'image/png');   // three times its size on the page: sharp on every screen
        change('brand_logos', { ...pref('brand_logos'), [input.dataset.brandFile]: r.url });
        draw();
        message(t('settings.brand_applied', { brand: input.dataset.brandFile }));
      } catch (error) {
        if (!(error instanceof Error)) throw error;
        message(error.message, 'critical');
      }
    }));
    box.querySelectorAll('[data-brand-reset]').forEach((button) => button.addEventListener('click', () => {
      const { [button.dataset.brandReset]: gone, ...others } = pref('brand_logos');
      if (gone) change('brand_logos', others);
      draw();
    }));
    drawLibrenmsButton(box.querySelector('#set-librenms-preview'));
    const preview = box.querySelector('#set-background-preview');
    if (pref('background')) preview.style.backgroundImage = `url("${pref('background')}")`;
    const $ = (id) => box.querySelector(`#${id}`);
    const texts = () => {
      $('set-title-preview').textContent = appTitle(organisation);
      $('set-subtitle-preview').textContent = appSubtitle(count);
    };
    [['set-title', 'title', 60], ['set-subtitle', 'subtitle', 120]].forEach(([id, name, max]) => {
      $(id).addEventListener('input', (event) => {
        const text = event.target.value.replace(/\s+/g, ' ').trim().slice(0, max);
        if (text) change(name, text);
        else {
          resetPref(name);
          document.dispatchEvent(new CustomEvent('librepulse:settings'));
        }
        texts();
      });
      $(id).addEventListener('change', () => message(t('settings.text_saved')));
    });
    $('set-texts-reset').addEventListener('click', () => {
      change('title', '');
      change('subtitle', '');
      draw();
      message(t('settings.texts_restored'));
    });
    $('set-logo-file').addEventListener('change', async (event) => {
      const file = event.target.files[0];
      if (!file) return;
      try {
        const r = await resized(file, 760, 160, 'image/png');
        change('logo_white', r.light, { redraw: false });
        change('logo', r.url);
        draw();
        message(t('settings.logo_applied', { w: r.w, h: r.h }));
      } catch (error) {
        if (!(error instanceof Error)) throw error;
        message(error.message, 'critical');
      }
    });
    $('set-logo-reset').addEventListener('click', () => {
      change('logo', '');
      change('logo_white', true);
      draw();
      message(t('settings.logo_restored'));
    });
    $('set-librenms-url').addEventListener('change', (event) => {
      const text = event.target.value.trim();
      if (!text) {
        resetPref('librenms_url');
        document.dispatchEvent(new CustomEvent('librepulse:settings'));
      } else if (validValue('librenms_url', text)) change('librenms_url', text);
      else {
        message(t('settings.librenms_url_invalid'), 'critical');
        return;
      }
      draw();
      message(t('settings.librenms_saved'));
    });
    $('set-librenms-logo').addEventListener('change', (event) => {
      change('librenms_logo', event.target.value);
      draw();
      if (event.target.value === 'custom' && !pref('librenms_logo_image')) message(t('settings.librenms_choose'), 'warning');
    });
    $('set-librenms-file').addEventListener('change', async (event) => {
      const file = event.target.files[0];
      if (!file) return;
      try {
        const r = await resized(file, 192, 48, 'image/png');
        change('librenms_logo_image', r.url, { redraw: false });
        change('librenms_logo', 'custom');
        draw();
        message(t('settings.librenms_saved'));
      } catch (error) {
        if (!(error instanceof Error)) throw error;
        message(error.message, 'critical');
      }
    });
    $('set-logo-white').addEventListener('change', (event) => {
      change('logo_white', event.target.checked, { redraw: false });
      const img = $('set-logo-preview');
      if (img) img.classList.toggle('invert', event.target.checked);
    });
    $('set-logo-size').addEventListener('input', (event) => {
      $('set-logo-size-value').textContent = `${event.target.value} px`;
      change('logo_size', Number(event.target.value), { redraw: false });
    });
    $('set-background-file').addEventListener('change', async (event) => {
      const file = event.target.files[0];
      if (!file) return;
      try {
        const r = await resized(file, 1920, 1080, 'image/jpeg', 0.82);
        change('background', r.url, { redraw: false });
        draw();
        message(t('settings.background_applied', { w: r.w, h: r.h, kb: Math.round((r.url.length * 0.75) / 1024) }));
      } catch (error) {
        if (!(error instanceof Error)) throw error;
        message(error.message, 'critical');
      }
    });
    $('set-background-reset').addEventListener('click', () => {
      change('background', '', { redraw: false });
      draw();
      message(t('settings.background_removed'));
    });
    $('set-background-where').addEventListener('change', (event) => change('background_where', event.target.value, { redraw: false }));
    $('set-background-dark').addEventListener('input', (event) => {
      $('set-background-dark-value').textContent = `${event.target.value} %`;
      change('background_dark', Number(event.target.value), { redraw: false });
    });
    $('set-background-blur').addEventListener('input', (event) => {
      $('set-background-blur-value').textContent = `${event.target.value} px`;
      change('background_blur', Number(event.target.value), { redraw: false });
    });
  };
  draw();
}

// ------------------------------------------------------------------ Actualisation
const every = (s) => t(s < 60 ? 'settings.every_seconds' : 'settings.every_minutes', { count: s < 60 ? s : s / 60 });

function refresh(box) {
  render(box, html`<label class="settings-label">${t('settings.refresh_page')}</label>
    <select id="set-refresh" class="settings-select">${[30, 60, 120, 300].map((s) => html`<option value="${s}"${pref('refresh_seconds') === s ? html` selected` : ''}>${every(s)}</option>`)}</select>
    <p class="settings-note">${t('settings.refresh_help')}</p>
    ${canWrite() ? html`<label class="settings-label">${t('settings.mac_label')}</label>
      <p class="settings-note">${t('settings.mac_help')}</p>
      <button type="button" class="dialog-button" id="set-mac">${icon('refresh', 14)} ${t('settings.mac_choose')}</button>` : ''}`);
  box.querySelector('#set-mac')?.addEventListener('click', () => {   // the switches are chosen on the home page
    dialog.close();
    window.location.hash = '#/?mode=mac';
  });
  box.querySelector('#set-refresh').addEventListener('change', (event) => {
    change('refresh_seconds', Number(event.target.value));
    message(t('settings.refresh_page_applied'));
  });
}

// ---- TV mode: its layout, among sketches, and how often it reads the data again (3.0.4)

const block = (x, y, w, h, colour = '#94a3b8', opacity = 0.35) => html`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="2" fill="${colour}" fill-opacity="${opacity}"/>`;
const SKETCHES = {
  sober: () => html`${[6, 34, 62, 90].map((x) => block(x, 8, 24, 10))}${block(6, 23, 36, 40, '#ef4444')}${block(47, 23, 67, 40, '#94a3b8', 0.15)}
    ${[28, 38, 48].map((y) => [52, 72, 92].map((x) => block(x, y, 17, 6, '#10b981', 0.8)))}`,
  control: () => html`${[6, 34, 62, 90].map((x) => html`<circle cx="${x + 12}" cy="13" r="6" fill="none" stroke="#22d3ee" stroke-width="2.5"/>`)}${block(6, 24, 72, 39, '#94a3b8', 0.15)}${block(83, 24, 31, 17, '#ef4444')}${block(83, 45, 31, 18)}
    <path d="M8 56 22 46 32 50 46 33 58 42 76 36" fill="none" stroke="#22d3ee" stroke-width="2"/><path d="M8 60 24 55 40 57 58 51 76 54" fill="none" stroke="#a855f7" stroke-width="2"/>`,
  map: () => html`${block(6, 8, 24, 24, '#ef4444')}${block(6, 36, 24, 27)}${block(92, 8, 22, 55)}${[[60, 36, '#ef4444'], [44, 36], [76, 36], [52, 22], [68, 22], [52, 50], [68, 50]].map(([x, y, colour = '#10b981']) => html`<path d="M${x} ${y - 8.6}l7.4 4.3v8.6l-7.4 4.3-7.4-4.3v-8.6z" fill="${colour}" fill-opacity=".45" stroke="${colour}" stroke-width="1.2"/>`)}`,
  wall: () => html`${[6, 34, 62, 90].map((x) => [8, 34].map((y) => html`${block(x, y, 24, 22, '#94a3b8', 0.2)}${block(x, y, 24, 2, '#a855f7', 1)}<path d="M${x + 2} ${y + 19}l6-5 6 3 8-7" fill="none" stroke="#22d3ee" stroke-width="1.5"/>`))}${block(6, 60, 108, 4)}`,
  classic: () => html`${[6, 28, 50, 72, 94].map((x) => block(x, 6, 20, 9))}${[6, 42, 78].map((x) => html`${block(x, 19, 34, 38, '#94a3b8', 0.15)}${block(x + 3, 22, 7, 7, '#3b82f6', 1)}<circle cx="${x + 27}" cy="26" r="3.5" fill="none" stroke="#4f8cff" stroke-width="2"/>${[34, 42, 50].map((y) => [3, 18].map((dx) => block(x + dx, y, 13, 5, '#10b981', 0.7)))}`)}${block(6, 61, 108, 4, '#fbbf24', 0.6)}`,
};

function tv(box) {
  const address = () => `${window.location.href.replace(/#.*$/, '')}#/tv?layout=${pref('tv_layout')}`;
  render(box, html`<label class="settings-label">${t('settings.tv_layout')}</label>
    <p class="settings-note">${t('settings.tv_layout_help')}</p>
    <div class="tv-choices" role="radiogroup" aria-label="${t('settings.tv_layout')}">${TV_LAYOUTS.map((name) => html`<button type="button" class="icon-choice${pref('tv_layout') === name ? ' active' : ''}" role="radio" aria-checked="${pref('tv_layout') === name}" data-tv-layout="${name}">
      <svg viewBox="0 0 120 70" aria-hidden="true">${SKETCHES[name]()}</svg><b>${t(`settings.tv.${name}`)}</b><small>${t(`settings.tv_help.${name}`)}</small></button>`)}</div>
    <div class="tv-options" id="tv-options-map"${pref('tv_layout') === 'map' ? '' : html` hidden`}><h5>${t('settings.effects.title')}</h5><div id="set-effects"></div></div>
    <p class="settings-note">${t('settings.tv_address')} <code id="tv-address">${address()}</code></p>
    <label class="settings-label">${t('settings.refresh_tv')}</label>
    <select id="set-refresh-tv" class="settings-select">${[15, 30, 60, 120].map((s) => html`<option value="${s}"${pref('tv_refresh_seconds') === s ? html` selected` : ''}>${every(s)}</option>`)}</select>
    <label class="settings-label">${t('settings.radio.title')}</label><div id="set-radio"></div>`);
  effects(box.querySelector('#set-effects'), { change, message });
  radio(box.querySelector('#set-radio'), { change, message, closing: (end) => dialog.addEventListener('close', end, { once: true }) });
  box.querySelectorAll('[data-tv-layout]').forEach((button) => button.addEventListener('click', () => {
    const name = button.dataset.tvLayout;
    change('tv_layout', name);
    message(t('settings.tv_applied', { name: t(`settings.tv.${name}`) }));
    box.querySelectorAll('[data-tv-layout]').forEach((other) => {
      other.classList.toggle('active', other === button);
      other.setAttribute('aria-checked', String(other === button));
    });
    box.querySelector('#tv-options-map').hidden = name !== 'map';   // the other layouts have no option
    box.querySelector('#tv-address').textContent = address();
  }));
  box.querySelector('#set-refresh-tv').addEventListener('change', (event) => {
    change('tv_refresh_seconds', Number(event.target.value));
    message(t('settings.refresh_tv_applied'));
  });
}

// ------------------------------------------------------------------ Façades
// Models drawn with the usual sizes, for a report to the project: only what is printed on the box (no switch name,
// address, description or serial number), and the port names with their numbers replaced by #.
async function modelsReport(unknown) {
  const faces = await Promise.all(unknown.map((g) => loadFaceplate(g.guessed[0].path)));
  return unknown.map((g, i) => {
    const ports = {};
    for (const p of faces[i].ports) {
      const key = `${p.name.replace(/\d+/g, '#')} · ${p.medium}`;
      ports[key] = (ports[key] || 0) + 1;
    }
    return { brand: g.brand, os: [...g.os], model: g.model, ports };
  });
}

async function faceplates(box, reread = false) {
  if (reread) {
    render(box, html`<p class="settings-note">${t('settings.faceplates_help')}</p><div class="settings-list">${line('muted', t('settings.reading_librenms'))}</div>`);
    forget('switches');
  }
  const doc = await switchesDoc();
  const groups = new Map();
  (doc ? doc.switches : []).forEach((s) => {
    const key = s.model || '';
    if (!groups.has(key)) groups.set(key, { model: key, family: s.family, brand: s.brand, n: 0, os: new Set(), versions: new Set(), guessed: [] });
    const g = groups.get(key);
    g.n += 1;
    if (!s.layout_recognised) g.guessed.push(s);
    if (s.os) g.os.add(s.os);
    if (s.version) g.versions.add(s.version);
  });
  const list = [...groups.values()].sort((a, b) => b.n - a.n);
  const unknown = list.filter((g) => g.guessed.length);
  const chosen = pref('faceplate_styles') || {};
  const familyLabel = (k) => (FAMILIES[k] && FAMILIES[k].name) || t('settings.generic');
  render(box, html`<label class="settings-label">${t('settings.catalogue.label')}</label>
    <div id="set-catalogue"></div>
    <label class="settings-label">${t('settings_panel.card.faceplates')}</label>
    <p class="settings-note">${t('settings.faceplates_help')}</p>
    <button type="button" class="dialog-button" id="set-faceplates-read">${t('settings.read_librenms')}</button>
    <div class="settings-list">${!doc ? line('critical', t('settings.no_switch_list'))
      : html`<div class="check-summary ok">${t('settings.models', { count: list.length })} · ${t('settings.switches', { count: doc.switches.length })} · ${t('settings.data_of', { date: dateTime(doc.generated_at) })}</div>
      ${unknown.length ? html`<div class="check-line warning"><b>!</b><div>${t('settings.guessed', { count: unknown.length })}<small>${t('settings.guessed_help')}</small>
        <button type="button" class="dialog-button secondary" id="set-models-report">${t('settings.guessed_report')}</button></div></div>` : ''}
      ${list.map((g) => html`<div class="style-line"><span class="style-sample" data-family="${familyName({ model: g.model, family: g.family })}"><i></i><b></b></span>
        <div class="style-text"><b>${g.model || t('settings.no_model')}</b>${g.guessed.length ? html` <span class="chip chip-warning">${t('settings.guessed_mark')}</span>` : ''}<small>${t('settings.switches', { count: g.n })} · ${g.brand || '?'} · ${[...g.os].join(', ') || 'os ?'}${g.versions.size ? ` · ${[...g.versions].slice(0, 2).join(', ')}${g.versions.size > 2 ? '…' : ''}` : ''}</small></div>
        <select class="settings-select style-select" data-model="${g.model}"><option value="">${t('settings.automatic_style', { name: FAMILIES[g.family] ? familyLabel(g.family) : t('settings.not_detected') })}</option>
          ${Object.keys(FAMILIES).map((k) => html`<option value="${k}"${chosen[g.model] === k ? html` selected` : ''}>${familyLabel(k)}</option>`)}</select></div>`)}`}</div>`);
  catalogueSettings(box.querySelector('#set-catalogue'), { change, message, apiFailed });
  box.querySelectorAll('.style-sample').forEach((sample) => {
    const f = FAMILIES[sample.dataset.family];
    sample.style.background = `linear-gradient(180deg, ${f.body[0]}, ${f.body[2]})`;
    sample.style.borderColor = f.edge;
    sample.querySelector('i').style.background = f.accent;
    const label = sample.querySelector('b');
    label.style.color = f.text;
    label.textContent = (f.label || '').slice(0, 9);
  });
  const report = box.querySelector('#set-models-report');
  if (report) report.addEventListener('click', async () => {
    downloadJson(await modelsReport(unknown), 'librepulse-models.json');
    message(t('settings.file_exported'));
  });
  box.querySelector('#set-faceplates-read').addEventListener('click', () => faceplates(box, true));
  box.querySelectorAll('.style-select').forEach((select) => select.addEventListener('change', () => {
    const styles = { ...(pref('faceplate_styles') || {}) };
    if (select.value) styles[select.dataset.model] = select.value;
    else delete styles[select.dataset.model];
    change('faceplate_styles', styles);
    faceplates(box);
    message(t('settings.style_saved', { model: select.dataset.model || t('settings.this_model') }));
  }));
}

// ------------------------------------------------------------------ Entités
async function entities(box, open = null) {
  const doc = await switchesDoc();
  if (!doc) {
    render(box, html`<p class="settings-note">${t('settings.entities_help')}</p><div class="settings-list">${line('critical', t('settings.no_switch_list'))}</div>`);
    return;
  }
  const chosen = pref('entity_icons') || {};
  const list = doc.entities.filter((e) => doc.switches.some((s) => s.entity === e.id));
  render(box, html`<p class="settings-note">${t('settings.entities_help')}</p><div class="settings-list">${list.map((e) => {
    const n = doc.switches.filter((s) => s.entity === e.id).length;
    const current = entityIconName(e);
    return html`<div class="entity-choice${open === e.id ? ' open' : ''}" data-entity="${e.id}">
      <button type="button" class="entity-choice-head"><span class="entity-choice-icon">${entityIcon(current, 26)}</span>
        <span class="entity-choice-text"><b>${e.name}</b><small>${e.full_name && e.full_name !== e.name ? `${e.full_name} · ` : ''}${t('settings.switches', { count: n })} · ${chosen[e.id] ? t('settings.icon_chosen', { name: t(`entity_icon.${chosen[e.id]}`) }) : t('settings.icon_auto')}</small></span>
        <span class="entity-choice-open">${open === e.id ? t('common.close') : t('settings.change')}</span></button>
      ${open === e.id ? html`<div class="icon-grid">${ENTITY_ICONS.map((k) => html`<button type="button" class="icon-choice${current === k && chosen[e.id] ? ' active' : ''}" data-icon="${k}" title="${t(`entity_icon.${k}`)}">${entityIcon(k, 24)}<small>${t(`entity_icon.${k}`)}</small></button>`)}
        <button type="button" class="icon-choice auto${chosen[e.id] ? '' : ' active'}" data-icon="" title="${t('settings.icon_auto')}">${entityIcon(e.icon, 24)}<small>${t('settings.automatic')}</small></button></div>` : ''}
    </div>`;
  })}</div>`);
  box.querySelectorAll('.entity-choice-head').forEach((b) => b.addEventListener('click', () => {
    const id = b.parentNode.dataset.entity;
    entities(box, open === id ? null : id);
  }));
  box.querySelectorAll('.icon-choice').forEach((b) => b.addEventListener('click', () => {
    const id = b.closest('.entity-choice').dataset.entity;
    const icons = { ...(pref('entity_icons') || {}) };
    if (b.dataset.icon) icons[id] = b.dataset.icon;
    else delete icons[id];
    change('entity_icons', icons);
    entities(box, id);
    message(t('settings.icon_saved', { entity: id, name: b.dataset.icon ? t(`entity_icon.${b.dataset.icon}`) : t('settings.automatic').toLowerCase() }));
  }));
}

// ------------------------------------------------------------------ Appareils
// A name form (digits written #) carried by several devices nearly all of one type is probably a naming convention:
// validated by an administrator, it becomes a proof for the engine (level « certain »), as in 2.10.1.
// The same as name_shape() of the engine (recognition.py): a shape validated here is one it looks for.
export const nameForm = (n) => {
  const x = String(n || '').replace(/\p{Cc}/gu, ' ').split('.')[0].replace(/\s+/g, ' ').trim().toLowerCase();
  return !x || /^[\d-]+$/.test(x) ? '' : [...x.replace(/\d/g, '#')].slice(0, 40).join('').trim();
};
const LEVELS = ['manual', 'certain', 'high', 'probable', 'to_check', 'unknown'];

async function devices(box) {
  render(box, html`<p class="settings-note">${t('settings.devices_help')}</p><div class="settings-list">${line('muted', t('settings.reading'))}</div>`);
  forget('corrections');
  const [endpoints, corrections] = await Promise.all([loadOptional('endpoints'), loadOptional('corrections')]);
  const admin = canWrite();
  const items = endpoints ? endpoints.items : [];
  const wired = items.filter((a) => !a.wifi_client && a.type !== 'wifi_client');
  const levels = {};
  wired.forEach((a) => { levels[a.proof_level || 'unknown'] = (levels[a.proof_level || 'unknown'] || 0) + 1; });
  const proven = (levels.manual || 0) + (levels.certain || 0) + (levels.high || 0);
  const patterns = corrections ? corrections.naming_patterns : {};
  const forms = {};
  items.forEach((a) => {
    const f = nameForm(a.name);
    if (!f || !f.includes('#') || a.proof_level === 'manual') return;
    forms[f] = forms[f] || {};
    forms[f][a.type] = (forms[f][a.type] || 0) + 1;
  });
  Object.keys(patterns).forEach((f) => { forms[f] = forms[f] || {}; });
  const list = Object.entries(forms).map(([f, c]) => {
    const n = Object.values(c).reduce((x, y) => x + y, 0);
    const [type, k] = Object.entries(c).sort((a, b) => b[1] - a[1])[0] || ['unknown', 0];
    return { f, n, type, share: n ? Math.round((k / n) * 100) : 0, valid: patterns[f] };
  }).filter((x) => x.valid || (x.n >= 3 && x.share >= 80))
    .sort((a, b) => Number(Boolean(b.valid)) - Number(Boolean(a.valid)) || b.n - a.n).slice(0, 60);
  const manual = corrections ? Object.entries(corrections.devices) : [];
  const types = DEVICE_TYPES.filter((d) => d !== 'unknown');
  render(box, html`<p class="settings-note">${t('settings.devices_help')}</p><div class="settings-list">
    ${line('ok', t('settings.proven', { proven, count: wired.length, share: wired.length ? Math.round((proven / wired.length) * 100) : 0 }),
      `${LEVELS.filter((v) => levels[v]).map((v) => `${code('proof_level', v)} : ${levels[v]}`).join(' · ')} — ${t('settings.wifi_out', { count: items.length - wired.length })}`)}
    ${list.length ? html`<table class="detail-table"><thead><tr><th>${t('settings.name_form')}</th><th class="num">${t('settings.devices_count')}</th><th>${t('device.type')}</th><th></th></tr></thead><tbody>
      ${list.map((x) => html`<tr><td><code>${x.f}</code></td><td class="num">${x.n}</td>
        <td>${x.valid ? html`${deviceType(x.valid)} ${code('device_type', x.valid)}` : html`<select data-form-type="${x.f}">${types.map((d) => html`<option value="${d}"${d === x.type ? html` selected` : ''}>${code('device_type', d)}</option>`)}</select> <small>${x.share} % ${code('device_type', x.type)}</small>`}</td>
        <td>${!admin ? '' : x.valid ? html`<button type="button" class="dialog-button secondary" data-form="${x.f}" data-remove="1">${t('common.remove')}</button>`
          : html`<button type="button" class="dialog-button" data-form="${x.f}">${t('settings.validate')}</button>`}</td></tr>`)}</tbody></table>`
      : line('muted', t('settings.no_form'), t('settings.no_form_help'))}
    ${admin ? '' : html`<p class="settings-note">${t('settings.validate_admin')}</p>`}
    ${manual.length ? html`<details class="detail-more"><summary>${t('settings.manual_devices', { count: manual.length })}</summary>
      <table class="detail-table"><tbody>${manual.map(([mac, d]) => html`<tr><td><code>${mac}</code></td><td>${d.name}</td><td>${d.type ? html`${deviceType(d.type)} ${code('device_type', d.type)}` : ''}</td>
        <td>${admin ? html`<button type="button" class="dialog-button secondary" data-mac="${mac}">${t('common.remove')}</button>` : ''}</td></tr>`)}</tbody></table>
      <p class="settings-note">${t('settings.device_from_port')}</p></details>` : ''}
  </div>`);
  box.querySelectorAll('[data-form]').forEach((b) => b.addEventListener('click', async () => {
    const form = b.dataset.form;
    const select = box.querySelector(`[data-form-type="${CSS.escape(form)}"]`);
    const type = select ? select.value : '';
    b.disabled = true;
    try {
      if (b.dataset.remove) await removeNamingPattern(form);
      else await setNamingPattern(form, type);
      await devices(box);
      message(b.dataset.remove ? t('settings.form_removed') : t('settings.form_saved', { form, type: code('device_type', type) }));
    } catch (error) {
      b.disabled = false;
      apiFailed(error);
    }
  }));
  box.querySelectorAll('[data-mac]').forEach((b) => b.addEventListener('click', async () => {
    b.disabled = true;
    try {
      await removeDevice(b.dataset.mac);
      await devices(box);
      message(t('device.saved'));
    } catch (error) {
      b.disabled = false;
      apiFailed(error);
    }
  }));
}

// ------------------------------------------------------------------ Réseaux et DNS
function dns(box) {
  render(box, html`<p class="settings-note">${t('settings.dns_help')}</p>
    <a class="dialog-button" href="#/networks" id="set-dns-open">${t('settings.dns_open')}</a>`);
  box.querySelector('#set-dns-open').addEventListener('click', () => dialog.close());
}

// ------------------------------------------------------------------ Vérifier les fichiers
async function get(url, options = {}) {
  try {
    return await fetch(url, { cache: 'no-store', credentials: 'same-origin', ...options });
  } catch (error) {
    if (error instanceof TypeError) return null;
    throw error;
  }
}

async function check(box) {
  const lines = [];
  render(box, html`<p class="settings-note">${t('settings.check_help')}</p>
    <button type="button" class="dialog-button" id="set-check-go">${t('settings.check_again')}</button>
    <div class="settings-list" id="set-check-list"></div>`);
  box.querySelector('#set-check-go').addEventListener('click', () => check(box));
  const list = box.querySelector('#set-check-list');
  const progress = (text) => render(list, html`${lines.map(([level, words, advice]) => line(level, words, advice))}${line('muted', text)}`);
  progress(t('settings.checking'));
  forget();
  const minutes = (at) => Math.round((now() - at) / 60);
  let doc = null;
  try {
    doc = await load('switches');
    const age = minutes(doc.generated_at);
    lines.push([age <= FRESH_MINUTES ? 'ok' : 'critical', t('settings.check_index', { count: doc.switches.length, minutes: age }), age > FRESH_MINUTES ? t('settings.check_index_old') : '']);
  } catch (error) {
    if (!(error instanceof DataError)) throw error;
    lines.push(['critical', t('settings.check_index_missing'), t('settings.check_index_missing_help')]);
  }
  try {
    const e = await load('endpoints');
    lines.push(['ok', t('settings.check_endpoints', { count: e.items.length, named: e.items.filter((a) => a.name).length })]);
  } catch (error) {
    if (!(error instanceof DataError)) throw error;
    lines.push(['critical', t('settings.check_endpoints_missing'), t('settings.check_engine_help')]);
  }
  if (doc) {
    const missing = [];
    const old = [];
    const queue = doc.switches.slice();
    let done = 0;
    progress(t('settings.check_files_progress', { done, count: doc.switches.length }));
    const worker = async () => {
      while (queue.length) {
        const s = queue.shift();
        try {
          const d = await loadFaceplate(s.path);
          if (minutes(d.generated_at) > FRESH_MINUTES) old.push(s.name);
        } catch (error) {
          if (!(error instanceof DataError)) throw error;
          missing.push(s.name);
        }
        done += 1;
        progress(t('settings.check_files_progress', { done, count: doc.switches.length }));
      }
    };
    await Promise.all(Array.from({ length: 8 }, worker));
    const advice = [missing.length ? t('settings.check_missing', { names: missing.slice(0, 8).join(', ') + (missing.length > 8 ? '…' : '') }) : '',
      old.length ? t('settings.check_old', { names: old.slice(0, 8).join(', ') }) : ''].filter(Boolean).join(' · ');
    lines.push([missing.length || old.length ? 'critical' : 'ok', t('settings.check_files', { present: doc.switches.length - missing.length, count: doc.switches.length })
      + (old.length ? t('settings.check_files_old', { count: old.length }) : ''), advice]);
  }
  lines.push(pref('logo') ? ['ok', t('settings.check_logo')] : ['warning', t('settings.check_no_logo'), t('settings.check_no_logo_help')]);
  const [source, guide] = await Promise.all([get(new URL('docs/index.html', UI_URL)), get(new URL('docs/guide.html', UI_URL))]);
  const published = Boolean(source && source.ok && guide && guide.ok);
  lines.push([published ? 'ok' : 'warning', published ? t('settings.check_docs') : t('settings.check_no_docs'), published ? '' : t('settings.check_no_docs_help')]);
  const open = await get(dataUrl('meta.json'), { credentials: 'omit', redirect: 'manual' });
  if (!open) lines.push(['warning', t('settings.check_access_unknown')]);
  else if (open.type === 'opaqueredirect' || [401, 403].includes(open.status)) lines.push(['ok', t('settings.check_access_ok')]);
  else lines.push(['critical', t('settings.check_access_open'), t('settings.check_access_help')]);
  lines.push(['ok', Object.keys(sharedPrefs()).length ? t('settings.check_shared') : t('settings.check_no_shared')]);
  const stored = canStore();
  lines.push([stored ? 'ok' : 'warning', stored ? t('settings.check_storage') : t('settings.check_no_storage')]);
  const meta = await loadOptional('meta').catch((error) => {
    if (!(error instanceof DataError)) throw error;
    return null;
  });
  const contract = meta ? String(meta.contract_version) : '';
  lines.push([meta && Number.parseInt(contract, 10) === CONTRACT_MAJOR ? 'ok' : 'critical',
    t('settings.check_version', { version: meta ? meta.generator.version : '?', contract: contract || '?' }), meta ? '' : t('settings.check_engine_help')]);
  render(list, summary(lines, t('settings.all_good')));
}

// ------------------------------------------------------------------ Sécurité HTTPS
async function https(box) {
  render(box, html`<p class="settings-note">${t('settings.https_help')}</p><div class="settings-list">${line('muted', t('settings.reading'))}</div>`);
  forget('server');
  const doc = await loadOptional('server').catch((error) => {
    if (!(error instanceof DataError)) throw error;
    return null;
  });
  const lines = [];
  const secure = window.location.protocol === 'https:';
  lines.push([secure ? 'ok' : 'critical', secure ? t('settings.https_page') : t('settings.http_page'), secure ? '' : t('settings.http_page_help', { url: `https://${window.location.host}${window.location.pathname}` })]);
  const cert = doc ? doc.certificate : null;
  if (!doc) lines.push(['critical', t('settings.https_missing'), t('settings.https_missing_help')]);
  else if (!cert) lines.push(['muted', t('settings.https_none')]);   // checked, and LibreNMS has no HTTPS
  else if (cert.error) lines.push(['critical', t('settings.https_error'), cert.error]);
  else {
    const days = cert.days_left;
    const end = cert.not_after ? dateTime(cert.not_after) : '?';
    lines.push([days < 30 ? 'critical' : days < 60 ? 'warning' : 'ok', days < 0 ? t('settings.https_expired', { date: end }) : t('settings.https_valid', { date: end, count: days }),
      days < 60 ? t('settings.https_renew') : '']);
    const names = (cert.names || []).map((n) => n.replace(/^(DNS|IP):/, ''));
    const covered = names.some((n) => n.toLowerCase() === window.location.hostname.toLowerCase());
    lines.push([covered ? 'ok' : 'critical', t('settings.https_names', { names: names.join(', ') || t('settings.none') }), covered ? '' : t('settings.https_names_help', { host: window.location.hostname })]);
    lines.push([cert.self_signed ? 'warning' : 'ok', cert.self_signed ? t('settings.https_self_signed') : t('settings.https_issuer', { issuer: cert.issuer || '?' })]);
    const old = cert.old_tls || [];
    lines.push([old.length ? 'critical' : 'ok', old.length ? t('settings.https_old', { list: old.join(', ') }) : t('settings.https_old_refused'), old.length ? t('settings.https_old_help') : '']);
    const age = (now() - cert.checked_at) / 60;
    lines.push([age <= 75 ? 'ok' : 'warning', t('settings.https_checked', { date: dateTime(cert.checked_at) }), age > 75 ? t('settings.https_checked_old') : '']);
  }
  lines.push(['warning', t('settings.https_trust'), t('settings.https_trust_help')]);
  render(box, html`<p class="settings-note">${t('settings.https_help')}</p>
    <div class="settings-actions inline"><button type="button" class="dialog-button" id="set-https-read">${t('settings.https_read')}</button>
      ${canWrite() ? html`<button type="button" class="dialog-button secondary" id="set-https-check">${t('server.check_again')}</button>` : ''}</div>
    <div class="settings-list">${summary(lines, t('settings.https_good'))}</div>`);
  box.querySelector('#set-https-read').addEventListener('click', () => https(box));
  const again = box.querySelector('#set-https-check');
  if (again) {
    again.addEventListener('click', async () => {
      again.disabled = true;
      try {
        await request('ssl_check');
        message(t('server.requested'));
      } catch (error) {
        again.disabled = false;
        apiFailed(error);
      }
    });
  }
}

// ------------------------------------------------------------------ Enregistrement
async function shared(box) {
  const server = sharedPrefs();
  const mine = localPrefs();
  const onServer = Object.keys(server).length > 0;
  const admin = canWrite();
  const meta = await loadOptional('meta').catch((error) => {
    if (!(error instanceof DataError)) throw error;
    return null;
  });
  const source = onServer ? (Object.keys(mine).length ? t('settings.source_server_changed') : t('settings.source_server'))
    : Object.keys(mine).length ? t('settings.source_browser') : t('settings.source_default');
  const state = (onServer ? t('settings.server_has') : t('settings.server_none')) + ' '
    + (API_URL === null ? t('settings.server_read_only') : admin ? t('settings.server_admin') : t('settings.server_reserved'));
  render(box, html`<p class="settings-note">${source}</p>
    <p class="settings-note">${t('settings.shared_help')}</p>
    ${accountActive() ? html`<p class="settings-note">${t('boards.shared_help')}</p>` : ''}
    <div class="shared-box"><div class="shared-box-text"><b>${t('settings.shared_title')}</b><small>${state}</small></div>
      ${admin ? html`<div class="settings-actions inline"><button type="button" class="dialog-button" id="set-server-save">${t('settings.server_save')}</button>
        ${onServer ? html`<button type="button" class="dialog-button secondary" id="set-server-remove">${t('settings.server_remove')}</button>` : ''}</div>` : ''}</div>
    <label class="settings-label">${t('settings.file_label')}</label>
    <div class="settings-actions inline">
      <button type="button" class="dialog-button" id="set-export">${t('settings.file_export')}</button>
      <label class="dialog-button secondary">${t('settings.file_import')}<input type="file" id="set-import" accept="application/json,.json" hidden></label>
      <button type="button" class="dialog-button secondary" id="set-reset">${t('settings.file_reset')}</button>
    </div>
    <p class="settings-note">${t('settings.page_version')} <b>${meta ? `${meta.generator.version} · ${t('settings.contract', { version: meta.contract_version })}` : '?'}</b></p>`);
  const $ = (id) => box.querySelector(`#${id}`);
  const saved = async (promise, text) => {
    try {
      await promise;
      document.dispatchEvent(new CustomEvent('librepulse:settings', { detail: { shared: true } }));
      message(text);
      setTimeout(() => shared(box), 400);
    } catch (error) {
      apiFailed(error);
    }
  };
  if ($('set-server-save')) {
    $('set-server-save').addEventListener('click', (event) => {
      if (!confirmed(event.currentTarget)) return;
      event.currentTarget.disabled = true;
      saved(saveSettings(commonValues()).then(() => resetPrefs()), t('settings.server_saved'));
    });
  }
  if ($('set-server-remove')) {
    $('set-server-remove').addEventListener('click', (event) => {
      if (!confirmed(event.currentTarget)) return;
      event.currentTarget.disabled = true;
      saved(removeSettings(), t('settings.server_removed'));
    });
  }
  $('set-export').addEventListener('click', () => {
    downloadJson(sharedValues(), 'librepulse-settings.json');
    message(t('settings.file_exported'));
  });
  $('set-import').addEventListener('change', async (event) => {
    const file = event.target.files[0];
    if (!file) return;
    try {
      importPrefs(JSON.parse(await file.text()));
      document.dispatchEvent(new CustomEvent('librepulse:settings'));
      shared(box);
      message(t('settings.file_imported'));
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
      message(t('settings.file_unreadable'), 'critical');
    }
  });
  $('set-reset').addEventListener('click', () => {
    resetPrefs();
    document.dispatchEvent(new CustomEvent('librepulse:settings'));
    shared(box);
    message(onServer ? t('settings.server_restored') : t('settings.default_restored'));
  });
}

// ------------------------------------------------------------------ Sauvegarde
const megabytes = (n) => `${number(n / 1024 / 1024, 1)} ${t('settings.mb')}`;

async function backup(box) {
  render(box, html`<p class="settings-note">${t('settings.backup_help')}</p><div class="settings-list">${line('muted', t('settings.reading'))}</div>`);
  forget('server');
  const doc = await loadOptional('server').catch((error) => {
    if (!(error instanceof DataError)) throw error;
    return null;
  });
  const admin = canWrite();
  const list = doc ? doc.backups : [];
  const day = (at) => {
    const text = new Date(at * 1000).toLocaleDateString(document.documentElement.lang || undefined, { weekday: 'long', day: 'numeric', month: 'long' });
    return text.charAt(0).toUpperCase() + text.slice(1);
  };
  const time = (at) => new Date(at * 1000).toLocaleTimeString(document.documentElement.lang || undefined, { hour: '2-digit', minute: '2-digit' });
  const age = list.length ? (now() - list[0].created_at) / 3600 : Infinity;
  render(box, html`<p class="settings-note">${t('settings.backup_help')}</p>
    ${admin ? html`<button type="button" class="dialog-button" id="set-backup-now">${t('server.backup_now')}</button>` : ''}
    <div class="settings-list">
      ${!list.length ? line('critical', t('server.no_backup'), t('settings.backup_first'))
        : html`<div class="check-summary ${age <= 26 ? 'ok' : 'critical'}">${t('settings.backups', { count: list.length })} · ${t('settings.backup_last', { date: dateTime(list[0].created_at) })}${age > 26 ? ` · ${t('settings.backup_late')}` : ''}</div>
        ${list.map((b, i) => html`<div class="backup-line${i ? '' : ' newest'}"><div class="backup-day"><b>${day(b.created_at)}</b><small>${time(b.created_at)} · ${megabytes(b.size_bytes)}${i ? '' : ` · ${t('settings.backup_newest')}`}</small></div>
          ${admin && API_URL ? html`<a class="dialog-button${i ? ' secondary' : ''}" href="${new URL(`backups/${b.file}`, API_URL).href}" download>${t('settings.download')}</a>` : ''}
          ${admin ? html`<button type="button" class="dialog-button secondary danger" data-file="${b.file}" title="${t('settings.backup_delete_help')}">${t('common.remove')}</button>` : ''}</div>`)}`}
      ${admin ? '' : line('muted', t('settings.backup_admin'))}
      <label class="settings-label">${t('settings.backup_content')}</label>
      ${['config', 'data', 'users', 'state'].map((k) => line('ok', t(`settings.backup_part.${k}`), t(`settings.backup_files.${k}`)))}
      ${line('warning', t('settings.backup_secret'))}
    </div>
    <label class="settings-label">${t('settings.restore_label')}</label>
    <pre class="settings-code">mkdir /tmp/restore &amp;&amp; tar xzf librepulse-backup-YYYY-MM-DD.tar.gz -C /tmp/restore
sudo install -m 640 -o root -g librenms /tmp/restore/etc/librepulse.conf /etc/librepulse/librepulse.conf
sudo install -o librenms -g librenms /tmp/restore/data/*.json /var/lib/librepulse/data/
sudo install -m 640 -o librenms -g librenms /tmp/restore/users/*.json /var/lib/librepulse/users/
sudo install -o librenms -g librenms /tmp/restore/state/*.json /var/lib/librepulse/state/</pre>
    <p class="settings-note">${t('settings.restore_help')}</p>`);
  const go = box.querySelector('#set-backup-now');
  if (go) {
    go.addEventListener('click', async () => {
      go.disabled = true;
      try {
        await request('backup');
        message(t('server.requested'));
      } catch (error) {
        go.disabled = false;
        apiFailed(error);
      }
    });
  }
  box.querySelectorAll('[data-file]').forEach((b) => b.addEventListener('click', async () => {
    if (!confirmed(b)) return;
    b.disabled = true;
    try {
      await request('delete_backup', { file: b.dataset.file });
      b.closest('.backup-line').classList.add('leaving');
      message(t('settings.backup_deleted', { file: b.dataset.file }));
    } catch (error) {
      b.disabled = false;
      apiFailed(error);
    }
  }));
}

const PAGES = { appearance, refresh, tv, news: (box) => newsSettings(box, { change, message, apiFailed }), faceplates, entities, devices, dns, update: (box) => update(box, { confirmed, apiFailed }), maintenance: (box) => maintenance(box, { confirmed, apiFailed }), check, https, shared, backup, thresholds: (box) => thresholdSettings(box, { message, apiFailed }) };

// Groups a page into titled cards (3.0.2): every top-level « settings-label » opens a card named after it (« Title (where) »
// gives the title and a smaller note), what comes before the first one goes into a card named after the tab. The pages keep
// their plain markup and render it as before; this runs after each of their renders, moving the nodes (listeners stay).
function cards(box) {
  const nodes = [...box.childNodes];
  if (nodes.every((node) => node.nodeType !== Node.ELEMENT_NODE || node.matches('.settings-card, .sl'))) return;   // .sl: « Seuils d'alerte », already in cards
  const out = [];
  let card = null;
  const open = (title) => {
    card = document.createElement('section');
    card.className = 'settings-card';
    const heading = document.createElement('h4');
    const [, main, note] = title.trim().match(/^(.+?)\s*\((.+)\)$/) || [null, title.trim(), ''];
    heading.textContent = main;
    if (note) {
      const small = document.createElement('small');
      small.textContent = note;
      heading.append(' ', small);
    }
    card.append(heading);
    out.push(card);
  };
  for (const node of nodes) {
    if (node.nodeType === Node.ELEMENT_NODE && node.matches('label.settings-label')) {
      node.remove();
      open(node.textContent);
    } else if (node.nodeType === Node.TEXT_NODE && !node.textContent.trim()) {
      node.remove();
    } else {
      if (!card) open(t(LEAD_TITLES.includes(box.dataset.tab) ? `settings_panel.card.${box.dataset.tab}` : `settings.tab.${box.dataset.tab}`));
      card.append(node);
    }
  }
  box.append(...out);
}

function show(name) {
  const page = dialog.querySelector('#settings-page');
  dialog.querySelectorAll('.settings-tabs [role="tab"]').forEach((b) => {
    const active = b.dataset.tab === name;
    b.classList.toggle('active', active);
    b.setAttribute('aria-selected', String(active));
    b.tabIndex = active ? 0 : -1;
  });
  dialog.querySelector('#settings-group').textContent = t(`settings_panel.group.${GROUP_OF[name]}`);
  dialog.querySelector('#settings-heading').textContent = t(`settings.tab.${name}`);
  const box = page.cloneNode(false);   // a fresh page: listeners and late answers of the previous tab go with the old one
  page.replaceWith(box);
  box.dataset.tab = name;
  box.className = 'settings-page';
  box.setAttribute('aria-labelledby', `settings-tab-${name}`);
  new MutationObserver(() => cards(box)).observe(box, { childList: true });
  Promise.resolve(PAGES[name](box)).catch((error) => {
    if (!(error instanceof Error)) throw error;
    render(box, html`<div class="settings-list">${line('critical', error.message)}</div>`);
  });
}

// Opens the dialog on a tab (the « Paramètres » button of the header, or the address #/settings/<tab>).
export function openSettings(tab = 'appearance') {
  if (dialog) dialog.remove();
  dialog = document.createElement('dialog');
  dialog.className = 'modal settings-dialog';
  dialog.setAttribute('aria-labelledby', 'settings-title');
  document.body.append(dialog);
  render(dialog, html`<form method="dialog">
    <div class="dialog-head"><h2 id="settings-title">${t('settings.title')}</h2><button class="dialog-close" value="close" title="${t('common.close')}">×</button></div>
    <div class="settings-tabs" role="tablist" aria-orientation="vertical" aria-label="${t('settings_panel.groups')}">${GROUPS.map(([group, tabs]) => html`<div class="settings-group" role="presentation">
      <span class="settings-group-title" role="presentation">${t(`settings_panel.group.${group}`)}</span>
      ${tabs.map(([name, picture]) => html`<button type="button" role="tab" id="settings-tab-${name}" aria-controls="settings-page" data-tab="${name}">${icon(picture, 17)}<span>${t(`settings.tab.${name}`)}</span></button>`)}</div>`)}</div>
    <div class="settings-crumb"><span id="settings-group"></span><h3 id="settings-heading"></h3></div>
    <div class="settings-page" id="settings-page" role="tabpanel"></div>
    <div class="settings-message" id="settings-message" role="status"></div></form>`);
  const menu = dialog.querySelector('.settings-tabs');
  menu.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-tab]');
    if (button) show(button.dataset.tab);
  });
  // keyboard of a tab list: arrows go to the previous or next tab, Home and End to the first or last one
  menu.addEventListener('keydown', (event) => {
    const tabs = [...menu.querySelectorAll('[role="tab"]')];
    const at = tabs.indexOf(document.activeElement);
    if (at < 0) return;
    const to = { ArrowDown: at + 1, ArrowRight: at + 1, ArrowUp: at - 1, ArrowLeft: at - 1, Home: 0, End: tabs.length - 1 }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    const tab = tabs[(to + tabs.length) % tabs.length];
    show(tab.dataset.tab);
    tab.focus();
    tab.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  });
  dialog.addEventListener('close', () => {
    dialog.remove();
    dialog = null;
  });
  dialog.showModal();
  const first = PAGES[tab] ? tab : 'appearance';
  show(first);
  dialog.querySelector(`.settings-tabs [data-tab="${first}"]`).focus({ focusVisible: false });   // as in 2.10.1: no ring on the close button
}
