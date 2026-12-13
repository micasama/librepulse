// html.js - escaped-by-default markup.
// micasama - GPL-3.0-or-later
//
// Every view builds its markup with the `html` tagged template: interpolated values are escaped, unless they are
// themselves the result of `html` (already safe). `render` is the only place in the interface that writes markup into
// the page, and it refuses anything that did not go through `html`. `trustedMarkup` exists only for the static icons
// of icons.js; the tests check that no other module calls it.

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '`': '&#96;' };

export function escapeText(value) {
  return String(value).replace(/[&<>"'`]/g, (c) => ESCAPES[c]);
}

class SafeHtml {
  constructor(text) {
    this.text = text;
  }

  toString() {
    return this.text;
  }
}

function part(value) {
  if (value === null || value === undefined || value === false) return '';
  if (value instanceof SafeHtml) return value.text;
  if (Array.isArray(value)) return value.map(part).join('');
  return escapeText(value);
}

export function html(strings, ...values) {
  let out = strings[0];
  values.forEach((value, i) => {
    out += part(value) + strings[i + 1];
  });
  return new SafeHtml(out);
}

export function trustedMarkup(text) {
  return new SafeHtml(text);
}

export function isSafe(value) {
  return value instanceof SafeHtml;
}

export function render(element, markup) {
  if (!(markup instanceof SafeHtml)) throw new TypeError('render() only accepts markup built with html``');
  element.innerHTML = markup.text;
}

// Joins safe fragments with a safe separator.
export function join(items, separator = '') {
  return html`${items.flatMap((item, i) => (i ? [separator, item] : [item]))}`;
}
