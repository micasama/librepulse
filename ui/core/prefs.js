// prefs.js - preferences of this browser (language, theme, refresh, home page choices), kept in localStorage.
// micasama - GPL-3.0-or-later

const KEY = 'librepulse.preferences.v1';
const DEFAULTS = {
  language: 'auto',          // auto | fr | en
  theme: 'auto',             // auto | dark | light
  refresh_seconds: 60,       // how often the interface checks for a new run
  open_entities: [],         // entity cards opened on the home page (closed by default, as in 2.10.1)
  home_tiles: ['switches', 'unreachable', 'ports', 'errors', 'outages', 'free', 'health'],   // tiles of the home page, in order
  home_blocks: ['tiles', 'entities', 'dashboard'],   // groups of the home page, in order (« Organiser »)
  entity_order: [],          // entities placed by hand (« Organiser »), the others follow in their own order
  switch_order: [],          // switches placed by hand (device ids), the others follow
  tv_refresh_seconds: 30,     // the TV mode reads the data again every 15, 30, 60 or 120 s
  map_positions: {},         // switches placed by hand on the map
  dns_closed: {},            // DNS tests closed (network: time of the test), as in 2.10.1
  widgets: null,             // dashboard widgets of the home page (null: the « Volume de données » one)
  ignored_switches: [],      // unreachable test switches whose alert is ignored (device ids)
  single_power_switches: [], // single power supply wanted, by switch (device ids)
  single_power_models: [],   // ... or for a whole model
  slow_verdicts: {},         // « deviceId|portId »: 'normal' or 'check'
  free_days: 30,             // a port is « free » after 30 or 90 days down (home page and switch page)
  outage_threshold: 10,      // a desk port is to watch from 5, 10 or 20 outages in 24 h (links and flagged ports from the first)
};

let values = { ...DEFAULTS };

function storage() {
  try {
    return window.localStorage;
  } catch (error) {
    if (error instanceof DOMException) return null;   // storage disabled by the browser
    throw error;
  }
}

export function loadPrefs() {
  const store = storage();
  const text = store ? store.getItem(KEY) : null;
  if (!text) return values;
  try {
    const saved = JSON.parse(text);
    if (saved && typeof saved === 'object') values = { ...DEFAULTS, ...saved };
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;  // unreadable preferences: defaults
  }
  return values;
}

export function pref(name) {
  return values[name];
}

export function setPref(name, value) {
  values = { ...values, [name]: value };
  const store = storage();
  if (store) store.setItem(KEY, JSON.stringify(values));
}

// Back to the default value of one preference.
export function resetPref(name) {
  setPref(name, DEFAULTS[name]);
}

// The preference was changed in this browser.
export function isChanged(name) {
  return JSON.stringify(values[name]) !== JSON.stringify(DEFAULTS[name]);
}

export function resetPrefs() {
  values = { ...DEFAULTS };
  const store = storage();
  if (store) store.removeItem(KEY);
}
