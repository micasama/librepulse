// news.js - security alerts and technology news (contract: news.json): what the band of the home page, the TV mode and
// the « Alertes de sécurité » page share. A brand is « seen here »; nothing here says that a device is vulnerable.
// micasama - GPL-3.0-or-later

import { loadOptional, DataError } from './data.js';
import { language, t, code } from './i18n.js';
import { pref, setPref } from './prefs.js';
import { link } from './router.js';

const DAY = 86400;
const BAND_DAYS = 60;      // an alert that has not changed for longer is only on the page
const BAND_ITEMS = 12;
const TV_ITEMS = 5;        // of each kind

// The document, or null when it is missing, unreadable or turned off: the page then lives without news.
export async function loadNews() {
  try {
    const doc = await loadOptional('news');
    return doc && doc.enabled ? doc : null;
  } catch (error) {
    if (!(error instanceof DataError)) throw error;
    return null;
  }
}

// The published version of LibrePulse when it is newer than the one installed, otherwise null.
export function newerRelease(doc, installed) {
  const release = doc && doc.release;
  if (!release || !installed) return null;
  const [there, here] = [release.version, installed].map((v) => v.split('.').map((n) => parseInt(n, 10) || 0));
  const i = [0, 1, 2].find((n) => (there[n] || 0) !== (here[n] || 0));
  return i !== undefined && (there[i] || 0) > (here[i] || 0) ? release : null;
}

// ---- alerts handled: « id@updated_at », so that an alert the source changes comes back
const doneKey = (a) => `${a.id}@${a.updated_at || 0}`;
export const isDone = (a) => pref('news_done').includes(doneKey(a));

export function setDone(doc, a, done) {
  const known = new Set(doc.alerts.map(doneKey));   // those the sources no longer give are forgotten
  const list = pref('news_done').filter((k) => known.has(k) && k !== doneKey(a));
  setPref('news_done', done ? [...list, doneKey(a)] : list);
}

// ---- what an alert is about
export const isMine = (a) => Boolean(a.brand || a.product);
export const brandOf = (doc, a) => (a.brand ? doc.brands.find((b) => b.key === a.brand) || null : null);
export const isAlert = (a) => a.source === 'certfr_alert';

// Several flaws of one product added the same day by CISA are one line, named after the product.
export const alertTitle = (a) => (a.source === 'cisa' && a.cve_count > 1 ? t('alerts.exploited_flaws', { name: a.title, count: a.cve_count }) : a.title);

export const sourceName = (source) => ({ certfr_alert: 'CERT-FR', certfr_notice: 'CERT-FR', cisa: 'CISA', cve: 'NVD' }[source] || source);

// Page that lists its devices, null when none does (a brand only known by the switches of the home page).
export function devicesLink(brand) {
  if (brand.search) return link(['search'], { q: brand.search });
  return brand.types.firewall ? link(['firewalls']) : null;
}

// « 3 switchs (version 15.2, 17.9), 9 téléphones »: what LibreNMS and the MAC addresses say of the brand here.
export function readHere(brand) {
  const types = Object.entries(brand.types).slice(0, 3).map(([type, count]) => {
    const versions = brand.versions.filter((v) => v.type === type).map((v) => v.version);
    const shown = versions.length ? ` (${t('alerts.versions', { count: versions.length, list: `${versions.slice(0, 3).join(', ')}${versions.length > 3 ? '…' : ''}` })})` : '';
    return `${t('alerts.count', { count, type: code('device_type', type) })}${shown}`;
  });
  return `${types.join(', ')}${Object.keys(brand.types).length > 3 ? '…' : ''}`;
}

// Day and month, with the year when it is another one (the sources give days, in UTC).
export function newsDate(at) {
  if (!at) return '';
  const date = new Date(at * 1000);
  const year = date.getUTCFullYear() === new Date().getUTCFullYear() ? {} : { year: 'numeric' };
  return new Intl.DateTimeFormat(language(), { day: 'numeric', month: 'short', timeZone: 'UTC', ...year }).format(date);
}

// The brands seen here first, then the flaws already used in attacks, then the most recent.
const rank = (a) => (isMine(a) ? 4 : 0) + (isAlert(a) ? 2 : 0) + (a.exploited ? 1 : 0);
export const byImportance = (a, b) => rank(b) - rank(a) || (b.updated_at || 0) - (a.updated_at || 0);

// ---- order, filters and search of the page
const names = () => new Intl.Collator(language(), { numeric: true, sensitivity: 'base' }).compare;
const at = (a) => a.updated_at || a.published_at || 0;
const byDate = (a, b) => at(b) - at(a);
// Used in attacks, then alerts of CERT-FR in progress, then the score: the sources seldom give one, no score is last.
const byLevel = (a, b) => b.exploited - a.exploited || b.ongoing - a.ongoing || (b.cvss ?? -1) - (a.cvss ?? -1) || byDate(a, b);

export const SORTS = {
  importance: () => byImportance,
  newest: () => byDate,
  oldest: () => (a, b) => byDate(b, a),
  level: () => byLevel,
  name: () => { const compare = names(); return (a, b) => compare(alertTitle(a), alertTitle(b)) || byDate(a, b); },
  name_desc: () => { const compare = names(); return (a, b) => compare(alertTitle(b), alertTitle(a)) || byDate(a, b); },
};

export const LEVELS = {
  all: () => true,
  exploited: (a) => a.exploited,
  ongoing: (a) => a.ongoing,
  critical: (a) => a.cvss !== null && a.cvss >= 9,
};

export const PERIODS = [7, 30, 90];   // days
export const isWithin = (a, days, now = Date.now() / 1000) => at(a) >= now - days * DAY;

// Words of a search, without case nor accents: « execution » finds « Exécution ».
const folded = (text) => String(text).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
export const searchWords = (query) => folded(query).split(/\s+/).filter(Boolean);

// Every word is somewhere in the alert: title, reference, source, brand, product, risks, versions touched, CVE.
export function matches(doc, a, words) {
  if (!words.length) return true;
  const brand = brandOf(doc, a);
  const text = folded([alertTitle(a), a.reference, sourceName(a.source), brand ? brand.name : '', a.product || '', ...a.risks, ...a.affected, ...a.cves].join(' '));
  return words.every((w) => text.includes(w));
}

// The same list, what the search found first: a row only shows the first two.
export function foundFirst(list, words) {
  const found = (text) => words.some((w) => w.length > 2 && folded(text).includes(w));
  return words.length ? [...list.filter(found), ...list.filter((x) => !found(x))] : list;
}

// What scrolls: alerts of CERT-FR in progress, and exploited flaws of the brands seen here, without those handled.
export function bandAlerts(doc, now = Date.now() / 1000) {
  return doc.alerts.filter((a) => (a.updated_at || 0) > now - BAND_DAYS * DAY && !isDone(a)
    && (a.ongoing || (a.exploited && isMine(a))) && (pref('news_filter') === 'all' || isMine(a)))
    .sort(byImportance).slice(0, BAND_ITEMS);
}

// Titles of the TV mode, flaws and technology in turn: [{ flaw } | { tech }].
export function tvTitles(doc) {
  const flaws = bandAlerts(doc).slice(0, TV_ITEMS);
  const tech = pref('news_tv') === 'all' ? doc.tech.slice(0, TV_ITEMS) : [];
  return Array.from({ length: TV_ITEMS }, (_, i) => [flaws[i] && { flaw: flaws[i] }, tech[i] && { tech: tech[i] }]).flat().filter(Boolean);
}

// Oldest successful reading among the sources shown when some no longer answer, null when all do.
export function staleSince(doc, now = Date.now() / 1000) {
  const late = doc.sources.filter((s) => s.error && s.read_at && now - s.read_at > 6 * 3600);
  return late.length ? Math.min(...late.map((s) => s.read_at)) : null;
}
