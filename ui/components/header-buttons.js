// header-buttons.js - buttons of the header added in 3.0.2: « Back to LibreNMS » with the logo of LibreNMS (read
// from the LibreNMS server itself, never copied here), « Firewalls », « TV mode » and « Settings », drawn as a small animated wall, TV and gears.
// micasama - GPL-3.0-or-later

import { currentSession } from '../core/api.js';
import { html, render } from '../core/html.js';
import { fireWall, gears, tvSet } from '../core/icons.js';
import { t } from '../core/i18n.js';
import { pref } from '../core/prefs.js';
import { link } from '../core/router.js';
import { librenmsBase } from '../core/settings.js';

// Logos of LibreNMS (html/images/ of LibreNMS 26.12): "light" is drawn for a light background, "dark" for a dark one.
const LIBRENMS_LOGOS = { light: 'images/librenms_logo_only_light.svg', dark: 'images/librenms_logo_only_dark.svg' };

// Picture of the button, from « Paramètres > Apparence » (librenms_logo):
//   auto      the custom logo of LibreNMS (its « title_image » setting, given by the server) when there is one,
//             else the official logo of LibreNMS
//   official  the official logo of LibreNMS, read from the LibreNMS server itself (never copied here)
//   custom    a picture chosen in the settings (librenms_logo_image), kept with the other settings
//   none      text only
function pictures(base) {
  const choice = pref('librenms_logo');
  // the page loads pictures of its own server only (CSP img-src 'self'): LibreNMS on another server, text only
  const here = (url) => url.origin === window.location.origin;
  const official = () => !here(base) ? '' : ['light', 'dark'].map((variant) => html`<img class="librenms-logo ${variant}" src="${new URL(LIBRENMS_LOGOS[variant], base).href}" alt="" width="18" height="18">`);
  if (choice === 'none') return '';
  if (choice === 'custom' && pref('librenms_logo_image')) return html`<img class="librenms-logo custom" src="${pref('librenms_logo_image')}" alt="">`;
  const own = String(currentSession().librenms_logo || '').trim();
  if (choice === 'auto' && own && !/^(javascript|data):/i.test(own) && here(new URL(own, base))) {
    return html`<img class="librenms-logo custom" data-fallback="official" src="${new URL(own, base).href}" alt="">`;
  }
  return official();
}

// « Back to LibreNMS »: only when the page knows where LibreNMS is (data-librenms-url, or the address set in
// « Paramètres > Apparence »). Drawn into its place (.librenms-slot): header, preview in the settings.
export function drawLibrenmsButton(header) {
  const slot = header && header.querySelector('.librenms-slot');
  if (!slot) return;
  const base = librenmsBase();
  if (!base) {
    render(slot, html``);
    return;
  }
  render(slot, html`<a class="librenms-button" href="${base.href}" title="${t('entete.librenms_title')}">${pictures(base)}<span>${t('entete.librenms')}</span></a>`);
  watchLibrenmsLogos(slot, base);
}

// A logo that does not load (no LibreNMS on this server, other origin refused by the CSP) leaves the text alone;
// the custom logo of LibreNMS that does not load gives way to its official logo first.
function watchLibrenmsLogos(slot, base) {
  const button = slot.querySelector('.librenms-button');
  if (!button) return;
  // the same logo, large and see-through, behind the text of the hovered button
  const done = () => {
    const logos = [...button.querySelectorAll('img.librenms-logo')];
    button.classList.toggle('no-logo', !logos.length);
    button.querySelector('.librenms-back')?.remove();
    if (!logos.length) return;
    const back = document.createElement('i');
    back.className = 'librenms-back';
    back.append(...logos.map((logo) => {
      const large = document.createElement('img');
      large.className = ['light', 'dark'].find((variant) => logo.classList.contains(variant)) || '';
      large.alt = '';
      large.src = logo.src;
      return large;
    }));
    button.prepend(back);
  };
  const fail = (img) => {
    if (img.dataset.fallback === 'official') {
      const official = ['light', 'dark'].map((variant) => {
        const other = document.createElement('img');
        other.className = `librenms-logo ${variant}`;
        other.alt = '';
        other.width = 18;
        other.height = 18;
        other.src = new URL(LIBRENMS_LOGOS[variant], base).href;
        return other;
      });
      img.replaceWith(...official);
      official.forEach(watch);
    } else img.remove();
    done();
  };
  function watch(img) {
    if (img.complete && img.naturalWidth === 0) fail(img);
    else img.addEventListener('error', () => fail(img), { once: true });
  }
  button.querySelectorAll('img.librenms-logo').forEach(watch);
  done();
}

// « Pare-feux »: a small wall of bricks under a flame, same shape and same beat as the « TV mode » button beside it.
export function firewallButton() {
  return html`<a class="firewall-button" href="${link(['firewalls'])}" data-nav="firewalls" title="${t('header.firewalls')}"><i class="firewall-bricks"></i>${fireWall()}<span>${t('nav.firewalls')}</span></a>`;
}

// « Paramètres »: two gears that turn, same shape as its neighbours; it opens the menu (update, settings, theme, language).
export function settingsButton() {
  return html`<button type="button" class="settings-button" data-action="menu" aria-haspopup="true" aria-expanded="false" aria-label="${t('nav.settings')}" title="${t('header.menu')}">${gears()}<span>${t('nav.settings')}</span></button>`;
}

export function tvButton() {
  return html`<a class="tv-button" href="${link(['tv'])}" data-nav="tv" title="${t('header.tv')}">${tvSet()}<span>${t('nav.tv')}</span></a>`;
}
