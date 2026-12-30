// api.js - the only module that talks to the server side (server/api.php): who the user is, manual corrections of
// connected devices (corrections.json), DNS settings (dns-settings.json), and requests done within a minute by the
// server (collection now, MAC tables read again, DNS tests, backups, LibreNMS commands, service restarts). The endpoint is given by
// data-api-url (see settings.js); without it the interface is read-only. Changes are for LibreNMS administrators;
// the server checks it again. Protocol: docs/web-interface.md.
// micasama - GPL-3.0-or-later

import { API_URL } from './settings.js';

export const DEVICE_TYPES = [
  'workstation', 'laptop', 'phone', 'printer', 'camera', 'access_point', 'server', 'storage', 'virtual_machine',
  'virtual_host', 'building_automation', 'payment_terminal', 'access_control', 'audio_video', 'firewall',
  'isp_router', 'switch', 'ups', 'mobile', 'iot', 'office_equipment', 'mini_pc', 'management_card',
  'wifi_controller', 'network_device', 'wifi_client', 'unknown',
];

const MAC = /^[0-9a-f]{2}(:[0-9a-f]{2}){5}$/;
const NAME_MAX = 64;

export class ApiError extends Error {
  constructor(code) {
    super(code);
    this.code = code;   // read_only | invalid | refused | busy | too_large | network | server
  }
}

let session = { user: '', admin: false, restart_enabled: false };

// Asks the server who the user is (once, at start). Without endpoint, or when it fails: read-only.
export async function loadSession() {
  if (API_URL === null) return session;
  try {
    session = { ...session, ...(await send({ action: 'whoami' })) };
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
  }
  return session;
}

export function currentSession() {
  return session;
}

// Corrections and server requests reserved to administrators can be offered.
export function canWrite() {
  return API_URL !== null && session.admin === true;
}

// Requests any signed-in user may make (collection now).
export function canRequest() {
  return API_URL !== null && session.user !== '';
}

export function validDevice(mac, name, type) {
  return MAC.test(mac) && typeof name === 'string' && name.trim().length <= NAME_MAX
    && (type === '' || DEVICE_TYPES.includes(type));
}

export function validPattern(pattern, type) {
  return typeof pattern === 'string' && /^\P{Cc}{2,40}$/u.test(pattern) && pattern === pattern.trim() && pattern.includes('#')
    && DEVICE_TYPES.includes(type);
}

async function send(body, keepalive = false) {
  if (API_URL === null) throw new ApiError('read_only');
  let response;
  try {
    response = await fetch(API_URL, {
      method: 'POST',
      credentials: 'same-origin',
      keepalive,
      headers: { 'Content-Type': 'application/json', 'X-LibrePulse-Request': '1' },
      body: JSON.stringify(body),
    });
  } catch (error) {
    if (error instanceof TypeError) throw new ApiError('network');
    throw error;
  }
  if (response.status === 401 || response.status === 403) throw new ApiError('refused');
  if (response.status === 429) throw new ApiError('busy');
  if (response.status === 413) throw new ApiError('too_large');
  if (!response.ok) throw new ApiError(response.status === 400 ? 'invalid' : 'server');
  return response.json().catch(() => ({}));
}

// The dashboards and personal choices of the signed-in account (account.js): only what changes is sent.
// last: the page is closing, the browser finishes the request without it (64 KiB at most, a rule of the browsers).
export function saveAccount(changes, last = false) {
  return send({ action: 'set_account', ...changes }, last && JSON.stringify(changes).length < 20000);
}

// more: { brand, location }, kept as they are on the server when absent.
export function setDevice(mac, name, type, more = {}) {
  if (!validDevice(mac, name, type)) return Promise.reject(new ApiError('invalid'));
  return send({ action: 'set_device', mac, name: name.trim(), type, ...more });
}

// A device LibreNMS follows: values = { name, location, brand, model }, '' for what LibreNMS gives.
export function setFollowed(deviceId, values) {
  return send({ action: 'set_followed', device_id: Number(deviceId), ...values });
}

export function removeDevice(mac) {
  if (!MAC.test(mac)) return Promise.reject(new ApiError('invalid'));
  return send({ action: 'remove_device', mac });
}

export function setNamingPattern(pattern, type) {
  if (!validPattern(pattern, type)) return Promise.reject(new ApiError('invalid'));
  return send({ action: 'set_naming_pattern', pattern, type });
}

export function removeNamingPattern(pattern) {
  return send({ action: 'remove_naming_pattern', pattern: String(pattern) });
}

// Common settings of every browser (« Paramètres > Enregistrement »): settings.json, replaced as a whole.
export function saveSettings(values) {
  if (!values || typeof values !== 'object' || Array.isArray(values)) return Promise.reject(new ApiError('invalid'));
  return send({ action: 'set_settings', values });
}

export function removeSettings() {
  return send({ action: 'remove_settings' });
}

const IPV4 = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;

export function validIpv4(text) {
  return typeof text === 'string' && IPV4.test(text);
}

// DNS settings, replaced as a whole: servers [{ip, name, replicas}], networks {cidr: server ip}.
export function setDns(servers, networks) {
  const ok = Array.isArray(servers) && servers.length <= 20 && servers.every((s) => validIpv4(s.ip)
    && typeof s.name === 'string' && s.name.length <= 40 && Array.isArray(s.replicas) && s.replicas.length <= 3
    && s.replicas.every(validIpv4)) && Object.values(networks).every((ip) => servers.some((s) => s.ip === ip));
  if (!ok) return Promise.reject(new ApiError('invalid'));
  return send({ action: 'set_dns', servers, networks });
}

// What the server reads for the alerts and news, replaced as a whole (« Paramètres > Alertes et actualités »).
export const NEWS_SOURCES = ['certfr', 'cisa', 'cve', 'lmi'];
export const validFeed = (url) => /^https:\/\/[^\s/@"<>\\]+\.[^\s/@"<>\\]+(\/[^\s"<>\\]*)?$/.test(url) && url.length <= 500;
export const validProxy = (url) => url === '' || /^http:\/\/[A-Za-z0-9.-]{1,253}(:\d{1,5})?\/?$/.test(url);
export const validProduct = (name) => name.length <= 60 && /[A-Za-z0-9].*[A-Za-z0-9]/.test(name);

export function setNews({ sources, feeds, products, proxy }) {
  const ok = sources.every((s) => NEWS_SOURCES.includes(s)) && feeds.length <= 10 && feeds.every(validFeed)
    && products.length <= 50 && products.every(validProduct) && validProxy(proxy);
  return ok ? send({ action: 'set_news', sources, feeds, products, proxy }) : Promise.reject(new ApiError('invalid'));
}

// Programs to watch: { device_id: { minutes, items: [{ kind, name, memory_limit_mb }] } }, these machines only; no item: nothing.
// minutes: null for the common threshold (« Paramètres > Seuils d'alerte »).
export const PROGRAM_MINUTES = [5, 10, 15, 30, 60];
export function setPrograms(machines) {
  return send({ action: 'set_programs', machines });
}

// Alert thresholds: { id: [value] or [warning, critical] }, only the ones that are not the default; replaced as a whole.
export function setThresholds(values) {
  return send({ action: 'set_thresholds', values });
}

// A request done by the server within a minute; resolves to its id (followed in the server document).
export const REQUESTS = ['collect', 'mac_refresh', 'dns_test', 'dns_check', 'backup', 'delete_backup', 'ssl_check', 'maintenance', 'restart', 'catalogue_update', 'catalogue_import', 'programs_read'];

export async function request(action, args = {}) {
  if (!REQUESTS.includes(action)) throw new ApiError('invalid');
  const answer = await send({ action, ...args });
  return answer.request;
}

// « Paramètres > Mise à jour »: what = state (only reads), check, install or back: { enabled, request, update }.
export function update(what) {
  return send({ action: 'update', what });
}

// The end of one log of the server (« Paramètres > Maintenance LibreNMS »): { state, source, read_at, pending, lines }.
export async function readLog(log, lines) {
  const answer = await send({ action: 'log', log, lines });
  if (!Array.isArray(answer.lines)) throw new ApiError('server');
  return answer;
}
