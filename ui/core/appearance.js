// appearance.js - « Paramètres > Apparence » of 2.10.1 applied to the page: title and description, logo, background
// picture, and the icon chosen for each entity. Colours, sizes and pictures go through the CSSOM (strict CSP).
// micasama - GPL-3.0-or-later

import { pref } from './prefs.js';
import { t } from './i18n.js';
import { UI_URL } from './settings.js';

// The LibrePulse logo shipped with the interface (ui/img/logo.svg): header and favicon when no logo is chosen.
export const DEFAULT_LOGO = new URL('img/logo.svg', UI_URL).href;

// Logo to show: the one chosen in Paramètres > Apparence, else the LibrePulse logo.
export function logoUrl() {
  return pref('logo') || DEFAULT_LOGO;
}

// Favicon of the page: always the LibrePulse logo, written here so that it also works inside the LibreNMS plugin
// (the interface files are then served from another folder than the page).
function applyFavicon() {
  let link = document.head.querySelector('link[rel="icon"]');
  if (!link) {
    link = document.createElement('link');
    link.rel = 'icon';
    document.head.append(link);
  }
  link.type = 'image/svg+xml';
  if (link.href !== DEFAULT_LOGO) link.href = DEFAULT_LOGO;
}

// Title of the header, TV mode, browser tab and PDF report: chosen in the settings, else the organisation.
export function appTitle(organisation) {
  return pref('title') || organisation || t('app.name');
}

// Description under the title of the home page; {n} = number of switches.
export function appSubtitle(count) {
  const model = pref('subtitle');
  return model ? model.replace(/\{n\}/g, String(count)) : t('home.subtitle', { count });
}

// Icon of an entity: chosen in the settings, else the one of the configuration.
export function entityIconName(entity) {
  const chosen = pref('entity_icons') || {};
  return chosen[entity.id] || entity.icon || 'site';
}

// Logo, its size and its colour, then the background of the page or of the TV mode.
export function applyAppearance() {
  const logo = pref('logo');
  const root = document.documentElement;
  applyFavicon();
  root.style.setProperty('--logo-h', `${pref('logo_size')}px`);
  document.body.classList.toggle('logo-white', Boolean(pref('logo_white')));
  document.body.classList.toggle('with-logo', Boolean(logo));
  document.querySelectorAll('img.custom-logo').forEach((img) => {
    if (logo) img.src = logo;
    else img.removeAttribute('src');
    img.hidden = !logo;
  });
  const picture = document.getElementById('background-picture');
  if (!picture) return;
  const where = pref('background_where');
  const tv = document.body.classList.contains('tv-mode');
  const shown = Boolean(pref('background')) && (where === 'all' || (where === 'tv') === tv);
  picture.hidden = !shown;
  document.body.classList.toggle('with-background', shown);
  if (!shown) return;
  picture.style.backgroundImage = `url("${pref('background')}")`;
  picture.style.filter = pref('background_blur') ? `blur(${pref('background_blur')}px)` : '';
  picture.style.setProperty('--veil', String(pref('background_dark') / 100));
}
