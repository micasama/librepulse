// age.js - are the figures of today? The page is written every five minutes even when LibreNMS no longer reads the
// switches, or no longer their MAC tables: connected devices then leave the seven days counted, and a 0 would lie.
// Everything is compared with the time the document was written, not with the clock of the browser.
// micasama - GPL-3.0-or-later

import { html } from './html.js';
import { t, language } from './i18n.js';

const POLL_STOPPED = 3600;           // LibreNMS reads every five minutes
const MAC_COUNTED = 7 * 86400;       // as the engine (MAC_MAX_AGE_DAYS)

const newest = (list, key) => Math.max(0, ...list.map((s) => s[key] || 0));
const day = (at, style = { dateStyle: 'short', timeStyle: 'short' }) => new Intl.DateTimeFormat(language(), style).format(new Date(at * 1000));

// { polled, mac }: when everything stopped (Unix seconds), 0 when it still goes on or nothing tells.
export function stopped(doc) {
  const late = (key, limit) => {
    const at = newest(doc.switches, key);
    return at && doc.generated_at - at > limit ? at : 0;
  };
  return { polled: late('last_polled_at', POLL_STOPPED), mac: late('mac_table_read_at', MAC_COUNTED) };
}

// Under a tile whose devices cannot be counted.
export const macNote = (doc) => {
  const { mac } = stopped(doc);
  return mac ? t('age.mac_note', { date: day(mac, { day: '2-digit', month: '2-digit' }) }) : t('age.mac_none');
};

// The band over a page whose figures are those of another day; nothing when all is well.
export function ageBanner(doc) {
  const { polled, mac } = stopped(doc);
  if (!polled && !mac) return '';
  return html`<div class="banner banner-warning" role="status">${polled ? html`<b>${t('age.polled', { date: day(polled) })}</b> ${t('age.polled_help')}` : ''}
    ${mac ? html`<b>${t('age.mac', { date: day(mac) })}</b> ${t('age.mac_help')}` : ''}</div>`;
}
