// api.js - the only module that asks the server to change something: the manual corrections of connected devices
// (corrections.json of the data contract). The endpoint is given by data-api-url (see settings.js); without it the
// interface is read-only. The server side is described in docs/web-interface.md; the engine applies the corrections
// at its next run.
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
    this.code = code;   // read_only | invalid | refused | network | server
  }
}

export function canWrite() {
  return API_URL !== null;
}

export function validDevice(mac, name, type) {
  return MAC.test(mac) && typeof name === 'string' && name.trim().length <= NAME_MAX
    && (type === '' || DEVICE_TYPES.includes(type));
}

export function validPattern(pattern, type) {
  return typeof pattern === 'string' && /^[A-Za-z0-9#._-]{2,40}$/.test(pattern) && pattern.includes('#')
    && DEVICE_TYPES.includes(type);
}

async function send(body) {
  if (!canWrite()) throw new ApiError('read_only');
  let response;
  try {
    response = await fetch(API_URL, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-Supervision-Request': '1' },
      body: JSON.stringify(body),
    });
  } catch (error) {
    if (error instanceof TypeError) throw new ApiError('network');
    throw error;
  }
  if (response.status === 401 || response.status === 403) throw new ApiError('refused');
  if (!response.ok) throw new ApiError(response.status === 400 ? 'invalid' : 'server');
  return response.json().catch(() => ({}));
}

export function setDevice(mac, name, type) {
  if (!validDevice(mac, name, type)) return Promise.reject(new ApiError('invalid'));
  return send({ action: 'set_device', mac, name: name.trim(), type });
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
