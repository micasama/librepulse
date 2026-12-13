// i18n.js - interface texts in French or English, chosen from the browser or the preferences.
// micasama - GPL-3.0-or-later
//
// Texts live in i18n/<lang>.json (nested keys). A missing key falls back to English, then to the key itself.
// Plural forms are objects keyed by Intl.PluralRules categories ({"one": "...", "other": "..."}).
// Codes of the data contract (device types, PoE states...) are translated with `code()`; an unknown value is shown
// as it is, as the contract asks.

export const LANGUAGES = ['fr', 'en'];
let current = 'en';
let texts = {};
let fallback = {};

async function fetchTexts(lang) {
  const response = await fetch(new URL(`../i18n/${lang}.json`, import.meta.url));
  if (!response.ok) throw new Error(`i18n/${lang}.json: HTTP ${response.status}`);
  return response.json();
}

export function pickLanguage(preference) {
  if (LANGUAGES.includes(preference)) return preference;
  for (const tag of navigator.languages || [navigator.language || 'en']) {
    const base = String(tag).slice(0, 2).toLowerCase();
    if (LANGUAGES.includes(base)) return base;
  }
  return 'en';
}

export async function loadLanguage(preference) {
  current = pickLanguage(preference);
  fallback = await fetchTexts('en');
  texts = current === 'en' ? fallback : await fetchTexts(current);
  document.documentElement.lang = current;
  return current;
}

export function language() {
  return current;
}

function lookup(tree, key) {
  let node = tree;
  for (const piece of key.split('.')) {
    if (node === null || typeof node !== 'object' || !(piece in node)) return undefined;
    node = node[piece];
  }
  return node;
}

function fill(text, params) {
  return text.replace(/\{(\w+)\}/g, (match, name) => (name in params ? String(params[name]) : match));
}

export function t(key, params = {}) {
  let text = lookup(texts, key);
  if (text === undefined) text = lookup(fallback, key);
  if (text === undefined) return key;
  if (typeof text === 'object') {
    const category = new Intl.PluralRules(current).select(Number(params.count) || 0);
    text = text[category] ?? text.other ?? key;
  }
  return fill(String(text), params);
}

export function code(group, value) {
  if (value === null || value === undefined || value === '') return t('common.unknown');
  const key = `codes.${group}.${value}`;
  const text = lookup(texts, key) ?? lookup(fallback, key);
  return typeof text === 'string' ? text : String(value);
}

export function hasKey(key) {
  return lookup(texts, key) !== undefined || lookup(fallback, key) !== undefined;
}
