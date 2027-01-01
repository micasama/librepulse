// data.js - reads the documents of the data contract (docs/data-contract.md) and checks their version.
// micasama - GPL-3.0-or-later
//
// The interface accepts any 1.x document and ignores keys it does not know. A document of another major version is
// refused with a clear message instead of being drawn wrong. Documents are cached until the engine finishes a new
// run (meta.json changes), then every view is drawn again from fresh documents.

import { dataUrl } from './settings.js';
import { written } from './written.js';

export const CONTRACT_MAJOR = 1;

export const DOCUMENTS = {
  meta: 'meta.json',
  schema: 'schema.json',
  anomalies: 'anomalies.json',
  switches: 'switches.json',
  links: 'links.json',
  firewalls: 'firewalls.json',
  ups: 'ups.json',
  equipment: 'equipment.json',
  brands: 'brands.json',
  page_counters: 'page-counters.json',
  loops: 'loops.json',
  loop_details: 'loop-details.json',
  loop_live: 'loop-live.json',
  network_health: 'network-health.json',
  access_points: 'access-points.json',
  endpoints: 'endpoints.json',
  vlans: 'vlans.json',
  networks: 'networks.json',
  traffic: 'traffic.json',
  corrections: 'corrections.json',
  dns_settings: 'dns-settings.json',
  server: 'server.json',
  maintenance: 'maintenance.json',
  settings: 'settings.json',
  news: 'news.json',
  news_settings: 'news-settings.json',
  program_settings: 'program-settings.json',
  thresholds: 'thresholds.json',
  threshold_settings: 'threshold-settings.json',
};

export class DataError extends Error {
  // kind: missing | unreadable | version | document
  constructor(kind, path, detail = '') {
    super(`${path}: ${kind}${detail ? ` (${detail})` : ''}`);
    this.kind = kind;
    this.path = path;
    this.detail = detail;
  }
}

const cache = new Map();

export function checkDocument(doc, expected, path) {
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) throw new DataError('unreadable', path);
  const version = String(doc.contract_version ?? '');
  const major = Number.parseInt(version.split('.')[0], 10);
  if (major !== CONTRACT_MAJOR) throw new DataError('version', path, version || '?');
  if (expected && doc.document !== expected) throw new DataError('document', path, String(doc.document));
  return doc;
}

async function fetchDocument(path, expected) {
  const url = dataUrl(path);
  let response;
  try {
    response = await fetch(url, { cache: 'no-cache', credentials: 'same-origin' });
  } catch (error) {
    if (error instanceof TypeError) throw new DataError('unreadable', path, error.message);
    throw error;
  }
  if (response.status === 404) throw new DataError('missing', path);
  if (!response.ok) throw new DataError('unreadable', path, `HTTP ${response.status}`);
  let doc;
  try {
    doc = await response.json();
  } catch (error) {
    if (error instanceof SyntaxError) throw new DataError('unreadable', path, 'JSON');
    throw error;
  }
  return checkDocument(doc, expected, path);
}

export function load(name) {
  const path = DOCUMENTS[name];
  if (!path) throw new Error(`unknown document ${name}`);
  return loadPath(path, name);
}

// Faceplate of one switch: devices/<device_id>.json (the path given by switches.json).
export function loadFaceplate(path) {
  if (!/^devices\/\d+\.json$/.test(path)) throw new DataError('unreadable', String(path), 'path');
  return loadPath(path, 'faceplate');
}

// Services, processes and software of one server: programs/<device_id>.json, for administrators. again: read once more.
export function loadPrograms(deviceId, again = false) {
  const path = `programs/${Number(deviceId)}.json`;
  if (again) cache.delete(path);
  return loadPath(path, 'programs');
}

function loadPath(path, expected) {
  if (!cache.has(path)) {
    const promise = corrected(path, expected);
    cache.set(path, promise);
    promise.catch(() => cache.delete(path));
  }
  return cache.get(path);
}

// The document with what an administrator wrote by hand on its devices. corrections.json out of reach: as the engine wrote it.
async function corrected(path, expected) {
  const isOwn = !['corrections', 'settings', 'meta'].includes(expected);
  const [doc, hand] = await Promise.all([fetchDocument(path, expected), isOwn ? loadPath(DOCUMENTS.corrections, 'corrections').catch(() => null) : null]);
  return hand ? written(doc, hand) : doc;
}

export async function loadOptional(name) {
  try {
    return await load(name);
  } catch (error) {
    if (error instanceof DataError && error.kind === 'missing') return null;
    throw error;
  }
}

export function forget(name = null) {
  if (name === null) cache.clear();
  else cache.delete(DOCUMENTS[name]);
}

// Calls onNewRun() whenever meta.json shows a new run. Returns a function that stops watching.
export function watchRuns(seconds, onNewRun) {
  let last = null;
  let stopped = false;
  let timer = null;
  async function check() {
    if (stopped) return;
    try {
      const meta = await fetchDocument(DOCUMENTS.meta, 'meta');
      if (last !== null && meta.generated_at !== last) {
        forget();
        onNewRun(meta);
      }
      last = meta.generated_at;
    } catch (error) {
      if (!(error instanceof DataError)) throw error;   // shown by the views; keep watching
    }
    timer = setTimeout(check, Math.max(15, seconds) * 1000);
  }
  check();
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}
