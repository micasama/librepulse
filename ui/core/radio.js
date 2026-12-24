// radio.js - radio of the TV mode (3.1): stations, player, directory of radios. The browser reads the station from the
// radio itself (Content-Security-Policy: media-src https:); the only other outside address is the directory of radios,
// asked when somebody searches in the settings. micasama - GPL-3.0-or-later

import { pref } from './prefs.js';
import { t } from './i18n.js';

const DIRECTORY = 'https://de1.api.radio-browser.info/json/stations/search';
const MAX_STATIONS = 60;
const MAX_FOUND = 12;
const PROBE_MS = 10000;
const DIRECTORY_MS = 10000;
const STATE_KEY = 'librepulse.tv.radio';   // what the TV mode of this browser last did, for the settings

const radioFrance = (id, name) => ({ id, name, url: `https://icecast.radiofrance.fr/${id}-midfi.mp3`, backup: `https://icecast.radiofrance.fr/${id}-hifi.aac` });
const BUILT_IN = [
  radioFrance('fip', 'FIP'),
  radioFrance('franceinfo', 'France Info'),
  radioFrance('franceinter', 'France Inter'),
  radioFrance('francemusique', 'France Musique'),
  radioFrance('franceculture', 'France Culture'),
  radioFrance('mouv', "Mouv'"),
];
export const isBuiltIn = (id) => BUILT_IN.some((s) => s.id === id);

export function validSource(address) {
  if (typeof address !== 'string' || address.length > 500) return false;
  try {
    const url = new URL(address);
    return url.protocol === 'https:' && !url.username && !url.password;
  } catch (error) {
    if (error instanceof TypeError) return false;
    throw error;
  }
}

const words = (value, max) => (typeof value === 'string' ? value.trim().slice(0, max) : '');

// A station read from the settings or the directory, null when it has no name or no address that can be read.
export function station(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const [id, name] = [words(raw.id, 60), words(raw.name, 60)];
  if (!id || !name || !validSource(raw.url)) return null;
  return { id, name, note: words(raw.note, 80), url: raw.url, backup: validSource(raw.backup) ? raw.backup : '' };
}

const changes = () => (Array.isArray(pref('tv_radio_stations')) ? pref('tv_radio_stations') : []).slice(0, MAX_STATIONS).map(station).filter(Boolean);

// The stations of LibrePulse, with the changes made in the settings, then the ones added.
export function stations() {
  const mine = new Map(changes().map((s) => [s.id, s]));
  return [...BUILT_IN.map((s) => ({ note: t(`settings.radio.note.${s.id}`), ...s, ...mine.get(s.id) })), ...[...mine.values()].filter((s) => !isBuiltIn(s.id))]
    .map((s) => ({ ...s, changed: mine.has(s.id) }));
}
export const chosenStation = () => stations().find((s) => s.id === pref('tv_radio_station')) || stations()[0];
// Values of « tv_radio_stations » with this station changed, or without it.
export const withStation = (changed) => [...changes().filter((s) => s.id !== changed.id), changed];
export const withoutStation = (id) => changes().filter((s) => s.id !== id);

// Is it time to play? The hours may go over midnight (22 h to 6 h): the day is then the one of the evening.
export function onAir(date = new Date()) {
  const days = pref('tv_radio_days');
  if (days === 'always') return true;
  const [from, to] = [pref('tv_radio_from'), pref('tv_radio_to')];
  const hour = date.getHours();
  const late = from >= to && hour < to;
  if (from < to ? hour < from || hour >= to : hour < from && !late) return false;
  const day = (date.getDay() + (late ? 6 : 0)) % 7;
  return days === 'daily' || (day >= 1 && day <= 5);
}

export function free(audio) {   // stops the download too, not only the sound
  audio.pause();
  audio.removeAttribute('src');
  audio.load();
}

// Does a source answer with a sound this browser can read? Nothing is heard.
export function probe(url, signal) {
  return new Promise((resolve) => {
    const audio = new Audio();
    let timer = 0;
    const end = (ok) => {
      clearTimeout(timer);
      audio.oncanplay = null;
      audio.onerror = null;
      free(audio);
      resolve(ok);
    };
    if (!validSource(url) || signal?.aborted) {
      resolve(false);
      return;
    }
    signal?.addEventListener('abort', () => end(false), { once: true });
    timer = setTimeout(() => end(false), PROBE_MS);
    audio.muted = true;
    audio.preload = 'auto';
    audio.oncanplay = () => end(true);
    audio.onerror = () => end(false);
    audio.src = url;
  });
}

// « main », « backup » or « none »: which source of a station answers.
export async function answering(s, signal) {
  if (await probe(s.url, signal)) return 'main';
  return s.backup && await probe(s.backup, signal) ? 'backup' : 'none';
}

// Directory of radios: the ones of this name (exactly this one first), or the best known of the country when nothing is typed.
export async function searchDirectory(name) {
  const query = new URLSearchParams({ hidebroken: 'true', is_https: 'true', order: 'clickcount', reverse: 'true', limit: '40' });
  if (name) query.set('name', name);
  else query.set('countrycode', (navigator.language.split('-')[1] || 'FR').slice(0, 2).toUpperCase());
  const response = await fetch(`${DIRECTORY}?${query}`, { signal: AbortSignal.timeout(DIRECTORY_MS), referrerPolicy: 'no-referrer', credentials: 'omit' });
  if (!response.ok) throw new TypeError(`directory: HTTP ${response.status}`);
  const list = await response.json();
  const seen = new Set();
  const exact = (s) => s.name.toLowerCase() === name.toLowerCase();
  return (Array.isArray(list) ? list : []).filter((r) => r && !r.hls).map((r) => station({
    id: `r-${r.stationuuid}`, name: r.name, note: [r.country, r.codec, r.bitrate ? `${r.bitrate} kbit/s` : ''].filter(Boolean).join(' · '), url: r.url_resolved || r.url }))
    .filter((s) => s && !seen.has(s.url) && seen.add(s.url)).sort((a, b) => exact(b) - exact(a)).slice(0, MAX_FOUND);
}

// ---- what the TV mode of this browser last did: { state, alone, at }. alone: true when the sound started without a
// click or a key, false when the browser refused it, null when nobody can tell.

export function radioState() {
  try {
    const saved = JSON.parse(window.localStorage.getItem(STATE_KEY) || 'null');
    return saved && typeof saved.state === 'string' && Number.isFinite(saved.at) ? saved : null;
  } catch (error) {
    if (error instanceof SyntaxError || error instanceof DOMException) return null;
    throw error;
  }
}

export function saveRadioState(state, alone) {
  const known = typeof alone === 'boolean' ? alone : radioState()?.alone ?? null;
  try {
    window.localStorage.setItem(STATE_KEY, JSON.stringify({ state, alone: known, at: Math.round(Date.now() / 1000) }));
  } catch (error) {
    if (!(error instanceof DOMException)) throw error;   // storage refused: the settings only cannot tell
  }
}
