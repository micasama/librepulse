// settings.js - where the interface finds its data, set by whoever serves the page (installer or plugin).
// micasama - GPL-3.0-or-later
//
// <html data-data-url="data/" data-api-url="" data-librenms-url="">
//   data-data-url      folder of the contract documents, relative to the page (default "data/"); ending with "=",
//                      the document path goes after it, in the query string ("data?document=" in the plugin: the
//                      .htaccess of LibreNMS under Apache hands no address containing ".js", so no ".json", to LibreNMS)
//   data-api-url       endpoint that writes corrections.json; empty: corrections are read-only
//   data-librenms-url  base address of LibreNMS, for links to its device and port pages; empty: no link (an address
//                      set in « Paramètres > Apparence » wins: librenmsBase())

import { pref } from './prefs.js';

const root = document.documentElement.dataset;

function folder(value, fallback) {
  const text = (value || fallback).trim();
  return text.endsWith('/') ? text : `${text}/`;
}

// folder of the interface files (this file is in core/): the same as the page beside LibreNMS, elsewhere in the plugin
export const UI_URL = new URL('../', import.meta.url);
const DATA_QUERY = (root.dataUrl || '').trim().endsWith('=') ? root.dataUrl.trim() : '';
export const DATA_URL = new URL(DATA_QUERY || folder(root.dataUrl, 'data/'), document.baseURI);

// Address of a document of the data folder ("meta.json", "devices/12.json").
export function dataUrl(path) {
  return DATA_QUERY ? new URL(DATA_QUERY + encodeURIComponent(path), document.baseURI) : new URL(path, DATA_URL);
}
export const API_URL = root.apiUrl ? new URL(root.apiUrl, document.baseURI) : null;
export const LIBRENMS_URL = root.librenmsUrl ? new URL(folder(root.librenmsUrl, '/'), document.baseURI) : null;

// Address of LibreNMS for the links, its graphs and « Back to LibreNMS »: the one set in « Paramètres > Apparence »
// (librenms_url, for an installation the installer could not guess), else the one given by whoever serves the page.
export function librenmsBase() {
  const own = String(pref('librenms_url') || '').trim();
  if (own) {
    try {
      return new URL(folder(own, '/'), document.baseURI);
    } catch (error) {
      if (!(error instanceof TypeError)) throw error;
    }
  }
  return LIBRENMS_URL;
}

// The page of LibreNMS that adds a device.
export const librenmsAdd = () => (librenmsBase() ? new URL('addhost', librenmsBase()).href : null);

export function librenmsDevice(deviceId) {
  if (!librenmsBase() || !Number.isInteger(deviceId)) return null;
  return new URL(`device/device=${deviceId}/`, librenmsBase()).href;
}

export function librenmsPort(deviceId, portId) {
  if (!librenmsBase() || !Number.isInteger(deviceId) || !Number.isInteger(portId)) return null;
  return new URL(`device/device=${deviceId}/tab=port/port=${portId}/`, librenmsBase()).href;
}

// Graph image of a port drawn by LibreNMS (its session cookie goes with it: same server as the page).
export function librenmsGraph(type, portId, seconds, width) {
  if (!librenmsBase() || !Number.isInteger(portId)) return null;
  const url = new URL('graph.php', librenmsBase());
  Object.entries({ type, id: portId, from: `-${seconds}`, to: 'now', width, height: 150, legend: 'yes', t: Date.now() })
    .forEach(([k, v]) => url.searchParams.set(k, String(v)));
  return url.href;
}
