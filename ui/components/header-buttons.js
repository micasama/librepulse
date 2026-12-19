// header-buttons.js - buttons of the header added in 3.0.2: « Back to LibreNMS » with the logo of LibreNMS (read
// from the LibreNMS server itself, never copied here) and the « TV mode » button drawn as a small animated TV.
// micasama - GPL-3.0-or-later

import { html } from '../core/html.js';
import { tvSet } from '../core/icons.js';
import { t } from '../core/i18n.js';
import { link } from '../core/router.js';
import { LIBRENMS_URL } from '../core/settings.js';

// Logos of LibreNMS (html/images/ of LibreNMS 26.12): "light" is drawn for a light background, "dark" for a dark one.
const LIBRENMS_LOGOS = { light: 'images/librenms_logo_only_light.svg', dark: 'images/librenms_logo_only_dark.svg' };

// « Back to LibreNMS »: only when the page knows where LibreNMS is (data-librenms-url).
export function librenmsButton() {
  if (!LIBRENMS_URL) return '';
  const logo = (variant) => html`<img class="librenms-logo ${variant}" src="${new URL(LIBRENMS_LOGOS[variant], LIBRENMS_URL).href}" alt="" width="18" height="18">`;
  return html`<a class="librenms-button" href="${LIBRENMS_URL.href}" title="${t('entete.librenms_title')}">${logo('light')}${logo('dark')}<span>${t('entete.librenms')}</span></a>`;
}

// A logo that does not load (no LibreNMS on this server, other origin refused by the CSP) leaves the text alone.
export function watchLibrenmsLogos(root) {
  root.querySelectorAll('img.librenms-logo').forEach((img) => {
    const fail = () => {
      img.remove();
      const button = root.querySelector('.librenms-button');
      if (button && !button.querySelector('img.librenms-logo')) button.classList.add('no-logo');
    };
    if (img.complete && img.naturalWidth === 0) fail();
    else img.addEventListener('error', fail, { once: true });
  });
}

export function tvButton() {
  return html`<a class="tv-button" href="${link(['tv'])}" data-nav="tv" title="${t('header.tv')}">${tvSet()}<span>${t('nav.tv')}</span></a>`;
}
