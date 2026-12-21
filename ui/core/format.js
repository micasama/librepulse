// format.js - numbers, rates, durations and dates in the reader's language and time zone.
// micasama - GPL-3.0-or-later
//
// The data contract never carries preformatted text: times are Unix seconds, rates bit/s, durations seconds.

import { language, t } from './i18n.js';

const UNITS = ['bit/s', 'kbit/s', 'Mbit/s', 'Gbit/s', 'Tbit/s'];   // as 2.10.1

export function number(value, digits = 0) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return t('common.unknown');
  return new Intl.NumberFormat(language(), { maximumFractionDigits: digits }).format(value);
}

export function percent(value, digits = 1) {
  if (value === null || value === undefined) return t('common.unknown');
  return `${number(value, digits)} %`;
}

export function bitRate(bps) {
  if (bps === null || bps === undefined) return t('common.unknown');
  if (!Number(bps)) return '0';   // 2.10.1: a bare 0
  let value = Number(bps);
  let unit = 0;
  while (Math.abs(value) >= 1000 && unit < UNITS.length - 1) {
    value /= 1000;
    unit += 1;
  }
  return `${number(value, value >= 100 ? 0 : 1)} ${UNITS[unit]}`;
}

// Port speed: 1 Gb/s, 100 Mb/s (no decimals for round values).
export function speed(bps) {
  if (!bps) return t('common.unknown');
  return bitRate(bps);
}

export function duration(seconds) {
  if (seconds === null || seconds === undefined) return t('common.unknown');
  const s = Math.max(0, Math.round(seconds));
  const days = Math.floor(s / 86400);
  const hours = Math.floor((s % 86400) / 3600);
  const minutes = Math.floor((s % 3600) / 60);
  if (days) return t('time.days_hours', { days, hours });
  if (hours) return t('time.hours_minutes', { hours, minutes });
  if (minutes) return t('time.minutes', { count: minutes });
  return t('time.seconds', { count: s });
}

export function dateTime(unixSeconds) {
  if (!unixSeconds) return t('common.unknown');
  return new Intl.DateTimeFormat(language(), { dateStyle: 'short', timeStyle: 'short' }).format(new Date(unixSeconds * 1000));
}

// « 01/12 11:50 »: day, month and time, as the 2.10.1 pages write recent readings.
export function shortDate(unixSeconds) {
  if (!unixSeconds) return '—';
  return new Intl.DateTimeFormat(language(), { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(unixSeconds * 1000));
}

export function time(unixSeconds) {
  if (!unixSeconds) return t('common.unknown');
  return new Intl.DateTimeFormat(language(), { timeStyle: 'short' }).format(new Date(unixSeconds * 1000));
}

export function relative(unixSeconds, now = Date.now() / 1000) {
  if (!unixSeconds) return t('common.unknown');
  const diff = unixSeconds - now;
  const abs = Math.abs(diff);
  const rtf = new Intl.RelativeTimeFormat(language(), { numeric: 'auto' });
  if (abs < 60) return rtf.format(Math.round(diff), 'second');
  if (abs < 3600) return rtf.format(Math.round(diff / 60), 'minute');
  if (abs < 86400) return rtf.format(Math.round(diff / 3600), 'hour');
  return rtf.format(Math.round(diff / 86400), 'day');
}

export function compare(a, b) {
  return String(a ?? '').localeCompare(String(b ?? ''), language(), { numeric: true, sensitivity: 'base' });
}

// Ports as ranges by common prefix (3.0.4): GE1/0/4, GE1/0/5, GE1/0/6, GE1/0/9 -> [{ prefix: 'GE1/0/', text: '4–6, 9' }].
// A name without a number at its end stays whole.
export function portRanges(names) {
  const groups = new Map();
  names.forEach((name) => {
    const [, prefix, digits] = String(name).match(/^(.*?)(\d+)$/) || [null, String(name), ''];
    if (!groups.has(prefix)) groups.set(prefix, []);
    if (digits) groups.get(prefix).push(Number(digits));
  });
  return [...groups].map(([prefix, numbers]) => {
    const parts = [];
    [...new Set(numbers)].sort((a, b) => a - b).forEach((n) => {
      const last = parts[parts.length - 1];
      if (last && last[1] === n - 1) last[1] = n;
      else parts.push([n, n]);
    });
    return { prefix, text: parts.map(([a, b]) => (a === b ? `${a}` : b === a + 1 ? `${a}, ${b}` : `${a}–${b}`)).join(', ') };
  });
}
