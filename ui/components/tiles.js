// tiles.js - pastel tiles of 2.10.1 (home, switch page, VLAN): a number that counts up on the first display,
// a text and a watermark picture whose name gives the colour (class tile-<picture> of home.css).
// micasama - GPL-3.0-or-later

import { html } from '../core/html.js';
import { tileIcon } from '../core/icons.js';
import { language } from '../core/i18n.js';

// 31920 -> « 31 920 » (fr) or « 31,920 » (en); anything that is not a number is shown as it is.
const grouped = (value) => (value !== '' && value !== null && Number.isFinite(Number(value)) ? new Intl.NumberFormat(language()).format(Number(value)) : value);

// note: small second line; classes: extra classes (click, open...), attributes: html fragment of extra attributes, extra: html added inside (home: ×);
// href: the whole tile is a link.
export function tile(value, text, picture, { note = '', level = '', suffix = '', classes = '', attributes = '', extra = '', href = '' } = {}) {
  const look = `tile appear tile-${picture}${level ? ` ${level}` : ''}${href ? ' click' : ''}${classes ? ` ${classes}` : ''}`;
  const inside = html`<i class="tile-picture">${tileIcon(picture)}</i><b data-n="${value}" data-suffix="${suffix}">${grouped(value)}${suffix}</b><span>${text}</span>${note ? html`<small>${note}</small>` : ''}${extra}`;
  return href ? html`<a class="${look}" href="${href}"${attributes}>${inside}</a>` : html`<div class="${look}"${attributes}>${inside}</div>`;
}

// Numbers rolling up to their value (first display of a page only, as in 2.10.1).
export function countUp(root) {
  root.querySelectorAll('[data-n]').forEach((b) => {
    const end = Number(b.dataset.n);
    const suffix = b.dataset.suffix || '';
    if (!end) return;
    const start = performance.now();
    const step = (now) => {
      const k = Math.min(1, (now - start) / 700);
      b.textContent = `${grouped(k < 1 ? Math.round(end * (1 - (1 - k) ** 3)) : end)}${suffix}`;
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
}
