// settings.js - address #/settings[/<tab>]: the home page with the « Paramètres » dialog open over it, as the
// « Paramètres » button of the header does (components/settings-dialog.js).
// micasama - GPL-3.0-or-later

import { openSettings } from '../components/settings-dialog.js';

export async function show(main, route) {
  const home = await import('./home.js');
  const leave = await home.show(main, { ...route, parts: [] });
  window.history.replaceState(null, '', '#/');   // a new drawing of the page keeps the dialog as it is
  openSettings(route.parts[1]);
  return leave;
}
