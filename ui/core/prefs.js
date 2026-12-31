// prefs.js - preferences (« Paramètres »): language, theme, refresh, appearance, home page choices, choices on alerts.
// micasama - GPL-3.0-or-later
//
// Three layers, as in 2.10.1: the defaults below, the common settings saved on the server by an administrator
// (settings.json, « Enregistrement »), and the changes made in this browser (localStorage), which win. Only the
// changes of this browser are kept in localStorage.
// 3.2: what is a matter of taste (BOARD_KEYS, ACCOUNT_KEYS) belongs to the LibreNMS account, on the server, when it
// keeps accounts (account.js, usePersonal()): the browser then only remembers the look, for the first drawing.

const KEY = 'librepulse.preferences.v1';
const DEFAULTS = {
  language: 'auto',          // auto | fr | en
  theme: 'auto',             // auto | dark | light
  decor: 'none',             // decoration of the pages: none, or an id of components/decor-catalogue.js
  refresh_seconds: 60,       // how often the interface checks for a new run
  open_entities: [],         // entity cards opened on the home page (closed by default, as in 2.10.1)
  home_tiles: ['switches', 'unreachable', 'ports', 'errors', 'outages', 'free', 'health', 'network_health'],   // tiles of the home page, in order
  hidden_tiles: [],          // tiles that come by themselves, taken away by the reader (home-tiles.js: REMOVABLE)
  home_blocks: ['tiles', 'entities', 'dashboard'],   // groups of the home page, in order (« Organiser »)
  entity_order: [],          // entities placed by hand (« Organiser »), the others follow in their own order
  switch_order: [],          // switches placed by hand (device ids), the others follow
  tv_refresh_seconds: 30,     // the TV mode reads the data again every 15, 30, 60 or 120 s
  tv_layout: 'map',          // layout of the TV mode: sober | control | map | wall | classic
  tv_effects: 'spectacular', // effects of the live map: none | calm | dynamic | spectacular
  tv_effects_auto: true,     // fewer effects by itself on a screen that cannot follow
  tv_hive_seconds: 10,       // time given to each site of the live map
  tv_hive_page: 30,          // switches shown together when a site opens, the others on the next pages
  tv_hive_open: 'all',       // sites that open: all | faults | none
  tv_radio: false,           // radio on the TV mode (radio.js)
  tv_radio_station: 'fip',   // station chosen (id)
  tv_radio_stations: [],     // stations added, or whose source was changed ({ id, name, note, url, backup })
  tv_radio_volume: 35,       // 0 to 100 %
  tv_radio_days: 'always',   // always | daily | week (Monday to Friday), between the two hours below
  tv_radio_from: 8,
  tv_radio_to: 18,
  tv_radio_fault: 'cut',     // when a switch has just gone offline: cut | keep
  map_places: {},            // switches placed by hand on the map
  dns_closed: {},            // DNS tests closed (network: time of the test), as in 2.10.1
  widgets: null,             // dashboard widgets of the home page (null: the « Volume de données » one)
  ignored_switches: [],      // unreachable test switches whose alert is ignored (device ids)
  single_power_switches: [], // single power supply wanted, by switch (device ids)
  single_power_models: [],   // ... or for a whole model
  slow_verdicts: {},         // « deviceId|portId »: 'normal' or 'check'
  ignored_ports: {},         // ports whose outages are not reported any more, « deviceId|portId »: { port, description, at }
  ignored_alerts: {},        // alerts of an equipment ignored with a comment, « deviceId|code »: { level, count, names, comment, by, at }
  desk_verdicts: {},         // desk switches, « deviceId|portId »: { verdict: 'confirmed' or 'rejected', port, description }
  watched_ports: [],         // ports chosen for the « Ports surveillés » widget (« deviceId|portId », « Surveiller »)
  watched_names: {},         // their names (« deviceId|portId »: switch · port)
  device_catalogue: true,    // the NetBox catalogue draws the models without drawing
  firewall_models: {},       // model of a firewall confirmed on its drawing (box id: { model, modules, at })
  copy_prices: {},           // price of one page, for the report of the copies: { mono, low, colour }
  dns_last: {},              // last choices of the DNS tests (servers, networks, options), « Réseaux et DNS »
  free_days: 30,             // a port is « free » after 30 or 90 days down (home page and switch page)
  outage_threshold: 10,      // a desk port is to watch from 5, 10 or 20 outages in 24 h (links and flagged ports from the first)
  news_home_on: true,        // blue scrolling band of the security alerts on the home page (3.1)
  news_home: 'alerts',       // what it shows: alerts | all (technology news too)
  news_home_speed: 'normal', // slow | normal | fast
  news_tv_on: true,          // news band of the TV mode
  news_tv: 'all',            // what it shows: all | alerts
  news_tv_seconds: 12,       // time of each title there
  news_filter: 'all',        // all | mine (only the brands seen here and the products followed)
  news_done: [],             // alerts marked as handled, « id@updated_at »: one that changes comes back
  health_note_seen: false,   // the note « Le premier bilan du réseau est prêt » was read or put off once
  health_note_week: '',      // Monday (YYYY-MM-DD) of the last week it was: it comes back every Monday
  title: '',                 // title of the header, TV mode, browser tab and PDF report ('' : name of the organisation)
  subtitle: '',              // description under the title, {n} = number of switches ('' : the default sentence)
  logo: '',                  // logo of the header (PNG data URL, '' : the default badge)
  logo_white: true,          // white logo: inverted on a light background (light theme, PDF)
  logo_size: 54,             // height of the logo in the header, 32 to 80 px
  background: '',            // background picture (JPEG data URL, '' : none)
  background_where: 'all',   // all | page | tv
  background_dark: 55,       // darkening of the background, 0 to 90 %
  background_blur: 0,        // blur of the background, 0 to 20 px
  faceplate_styles: {},      // faceplate style chosen by model (model: family)
  entity_icons: {},          // icon chosen by entity (entity id: icon name)
  brand_logos: {},           // logo chosen for a brand of the equipment (brand: picture as a data URL), wins over the one of LibreNMS
  librenms_url: '',          // address of LibreNMS (« Back to LibreNMS », links, graphs); '' : the one the installer found
  librenms_logo: 'auto',     // picture of « Back to LibreNMS »: auto | official | custom | none (header-buttons.js)
  librenms_logo_image: '',   // picture chosen for it (PNG data URL), used with librenms_logo = custom
};

// Kept by each browser, never part of the common settings.
const OWN = ['language', 'theme', 'decor', 'open_entities', 'dns_closed', 'dns_last', 'health_note_seen', 'health_note_week'];
export const SHARED_KEYS = Object.keys(DEFAULTS).filter((k) => !OWN.includes(k));

// Personal: kept by each dashboard of the account, or by the account itself.
export const BOARD_KEYS = ['home_tiles', 'hidden_tiles', 'home_blocks', 'entity_order', 'switch_order', 'widgets'];
export const ACCOUNT_KEYS = ['language', 'theme', 'decor', 'open_entities', 'watched_ports', 'watched_names'];
const PERSONAL = [...BOARD_KEYS, ...ACCOUNT_KEYS];
const LOOK = ['language', 'theme', 'decor'];   // also remembered by the browser: right from the first drawing

const IMAGE = /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/;
const isObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
export const TV_LAYOUTS = ['sober', 'control', 'map', 'wall', 'classic'];
export const TV_EFFECTS = ['none', 'calm', 'dynamic', 'spectacular'];   // the least first
export const TV_HIVE_SECONDS = [5, 10, 15, 20, 30];
export const TV_HIVE_PAGES = [30, 45, 60];
export const TV_HIVE_OPEN = ['all', 'faults', 'none'];
export const TV_RADIO_DAYS = ['always', 'daily', 'week'];
export const NEWS_TV_SECONDS = [8, 12, 20, 30];
const CHOICES = {
  language: ['auto', 'fr', 'en'],
  theme: ['auto', 'dark', 'light'],
  refresh_seconds: [30, 60, 120, 300],
  tv_refresh_seconds: [15, 30, 60, 120],
  tv_layout: TV_LAYOUTS,
  tv_effects: TV_EFFECTS,
  tv_hive_seconds: TV_HIVE_SECONDS,
  tv_hive_page: TV_HIVE_PAGES,
  tv_hive_open: TV_HIVE_OPEN,
  tv_radio_days: TV_RADIO_DAYS,
  tv_radio_fault: ['cut', 'keep'],
  background_where: ['all', 'page', 'tv'],
  news_home: ['alerts', 'all'],
  news_home_speed: ['slow', 'normal', 'fast'],
  news_tv: ['all', 'alerts'],
  news_tv_seconds: NEWS_TV_SECONDS,
  news_filter: ['all', 'mine'],
  free_days: [30, 90],
  outage_threshold: [5, 10, 20],
  librenms_logo: ['auto', 'official', 'custom', 'none'],
};
const RANGES = { logo_size: [32, 80], background_dark: [0, 90], background_blur: [0, 20], tv_radio_volume: [0, 100], tv_radio_from: [0, 23], tv_radio_to: [1, 24] };

// A value read from the server, a file or the browser is used only when it has the type of its default.
export function validValue(name, v) {
  const d = DEFAULTS[name];
  if (!(name in DEFAULTS)) return false;
  if (CHOICES[name]) return CHOICES[name].includes(v);
  if (RANGES[name]) return Number.isInteger(v) && v >= RANGES[name][0] && v <= RANGES[name][1];
  if (name === 'librenms_url') return v === '' || (typeof v === 'string' && v.length <= 120 && /^(https?:\/\/[^\s/]+)?\/[^\s"'<>]*$/.test(v));
  if (name === 'logo' || name === 'background' || name === 'librenms_logo_image') return v === '' || (typeof v === 'string' && IMAGE.test(v));
  if (name === 'decor') return typeof v === 'string' && /^[a-z][a-z0-9_]{0,30}$/.test(v);   // one that no longer exists: no decoration
  if (name === 'title') return typeof v === 'string' && v.length <= 60;
  if (name === 'subtitle') return typeof v === 'string' && v.length <= 120;
  if (name === 'widgets') return v === null || Array.isArray(v);
  if (name === 'brand_logos') return isObject(v) && Object.values(v).every((image) => typeof image === 'string' && IMAGE.test(image));
  if (Array.isArray(d)) return Array.isArray(v);
  if (isObject(d)) return isObject(v);
  return typeof v === typeof d;
}

function clean(obj, keys) {
  const out = {};
  if (!isObject(obj)) return out;
  keys.forEach((k) => {
    if (k in obj && validValue(k, obj[k])) out[k] = obj[k];
  });
  return out;
}

let shared = {};
let local = {};
let values = { ...DEFAULTS };
let held = {};         // what the account has just taken from this browser, until the server has it
let personal = null;   // { values(): preferences of the account and of its dashboard on screen, set(name, value) }

const compute = () => {
  values = { ...DEFAULTS, ...shared, ...local, ...(personal ? clean(personal.values(), PERSONAL) : {}) };
};
const isPersonal = (name) => personal !== null && PERSONAL.includes(name);

function storage() {
  try {
    return window.localStorage;
  } catch (error) {
    if (error instanceof DOMException) return null;   // storage disabled by the browser
    throw error;
  }
}

// false: this browser refuses to keep the settings (private browsing, storage full).
function save() {
  const store = storage();
  if (!store) return false;
  try {
    const look = personal ? Object.fromEntries(LOOK.filter((k) => values[k] !== DEFAULTS[k]).map((k) => [k, values[k]])) : {};
    const kept = { ...local, ...held, ...look };
    if (Object.keys(kept).length) store.setItem(KEY, JSON.stringify(kept));
    else store.removeItem(KEY);
    return true;
  } catch (error) {
    if (error instanceof DOMException) return false;
    throw error;
  }
}

export function loadPrefs() {
  const store = storage();
  const text = store ? store.getItem(KEY) : null;
  local = {};
  if (text) {
    try {
      local = clean(JSON.parse(text), Object.keys(DEFAULTS));
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;  // unreadable preferences: defaults
    }
  }
  compute();
  return values;
}

// Common settings of the server (settings.json « values »), below the changes of this browser.
export function setShared(doc) {
  shared = clean(doc, SHARED_KEYS);
  compute();
}

// The personal preferences come from the account from now on (null: from this browser). Those the browser held are
// forgotten, once the server has them (hold): the next person to sign in here must not get them.
export function usePersonal(source, hold = false) {
  personal = source;
  held = personal && hold ? clean(local, PERSONAL) : {};
  if (personal) local = Object.fromEntries(Object.entries(local).filter(([k]) => !PERSONAL.includes(k)));
  compute();
  if (personal) save();
}

// The account or its dashboard changed.
export function personalChanged() {
  compute();
  if (personal) save();
}

export function personalSaved() {
  if (!Object.keys(held).length) return;
  held = {};
  save();
}

export function sharedPrefs() {
  return { ...shared };
}

export function localPrefs() {
  return { ...local };
}

export function pref(name) {
  return values[name];
}

export function setPref(name, value) {
  if (isPersonal(name)) {
    personal.set(name, value);
    return true;
  }
  local = { ...local, [name]: value };
  compute();
  return save();
}

// Back to the common setting (or the default) for one preference.
export function resetPref(name) {
  if (isPersonal(name)) {
    if (name in personal.values()) personal.set(name, null);
    return;
  }
  const { [name]: gone, ...rest } = local;
  if (gone === undefined) return;
  local = rest;
  compute();
  save();
}

// The preference was changed in this browser, or on this dashboard.
export function isChanged(name) {
  return name in (isPersonal(name) ? personal.values() : local);
}

// Every change of this browser forgotten: back to the common settings (or the defaults).
export function resetPrefs() {
  local = {};
  compute();
  save();
}

// The settings that can be shared (« Télécharger les paramètres »).
export function sharedValues() {
  return Object.fromEntries(SHARED_KEYS.map((k) => [k, values[k]]));
}

// Those saved for everybody (« Enregistrer sur le serveur »): never the dashboard of the one who saves, the
// personal ones already common (starting point of the new accounts) stay as they are.
export function commonValues() {
  return Object.fromEntries(SHARED_KEYS.filter((k) => !isPersonal(k) || k in shared).map((k) => [k, isPersonal(k) ? shared[k] : values[k]]));
}

// Settings read from a file: they become the changes of this browser. Returns the number of settings taken.
export function importPrefs(obj) {
  const taken = clean(obj, SHARED_KEYS);
  Object.entries(taken).filter(([k]) => isPersonal(k)).forEach(([k, v]) => personal.set(k, v));
  local = Object.fromEntries(Object.entries(taken).filter(([k]) => !isPersonal(k)));
  compute();
  save();
  return Object.keys(taken).length;
}

export function canStore() {
  const store = storage();
  if (!store) return false;
  try {
    store.setItem('librepulse.test', '1');
    store.removeItem('librepulse.test');
    return true;
  } catch (error) {
    if (error instanceof DOMException) return false;
    throw error;
  }
}
