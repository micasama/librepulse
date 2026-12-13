// settings.js - where the interface finds its data, set by whoever serves the page (installer or plugin).
// micasama - GPL-3.0-or-later
//
// <html data-data-url="data/" data-api-url="" data-librenms-url="">
//   data-data-url      folder of the contract documents, relative to the page (default "data/")
//   data-api-url       endpoint that writes corrections.json; empty: corrections are read-only
//   data-librenms-url  base address of LibreNMS, for links to its device and port pages; empty: no link

const root = document.documentElement.dataset;

function folder(value, fallback) {
  const text = (value || fallback).trim();
  return text.endsWith('/') ? text : `${text}/`;
}

export const DATA_URL = new URL(folder(root.dataUrl, 'data/'), document.baseURI);
export const API_URL = root.apiUrl ? new URL(root.apiUrl, document.baseURI) : null;
export const LIBRENMS_URL = root.librenmsUrl ? new URL(folder(root.librenmsUrl, '/'), document.baseURI) : null;

export function librenmsDevice(deviceId) {
  if (!LIBRENMS_URL || !Number.isInteger(deviceId)) return null;
  return new URL(`device/device=${deviceId}/`, LIBRENMS_URL).href;
}

export function librenmsPort(deviceId, portId) {
  if (!LIBRENMS_URL || !Number.isInteger(deviceId) || !Number.isInteger(portId)) return null;
  return new URL(`device/device=${deviceId}/tab=port/port=${portId}/`, LIBRENMS_URL).href;
}
