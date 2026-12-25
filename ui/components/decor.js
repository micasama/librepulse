// decor.js - decoration of the pages (3.1), chosen in the menu of the « Paramètres » button and kept in this browser.
// What each one draws is in decor-catalogue.js. Every page gets it: the cards are found in the page as it is, new ones too.
// It only decorates: no click goes to it, nothing on the TV mode nor on paper, and it steps aside while a loop alert is
// shown (« has-loop », decor.css). With reduced motion, or a screen too slow, nothing moves.
// micasama - GPL-3.0-or-later

import { html, render } from '../core/html.js';
import { t } from '../core/i18n.js';
import { icon } from '../core/icons.js';
import { pref } from '../core/prefs.js';
import { DECORS, chance } from './decor-catalogue.js';

const CARDS = '.tile, .entity, .widget, .card, .detail-card';   // what gets something on its top edge
const LEAST_WIDTH = 120;     // a card narrower than this stays bare
const FRAME_MS = 33;         // 30 pictures per second are enough
const STILL_MS = 250;        // nothing moves: the cards are only followed
const SLOW_MS = 90;          // pictures further apart than this...
const SLOW_TIMES = 60;       // ... this many times more often than not: the screen cannot follow
const SWAG = 150;            // width of one curve of the garland
const DROP = 22;             // its depth

const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
let stop = null;

export function decorChoices() {
  const chosen = DECORS[pref('decor')] ? pref('decor') : 'none';
  return html`<button type="button" data-decor-choice="none" aria-pressed="${chosen === 'none'}">${t('decor.none')}</button>${Object.entries(DECORS).map(([id, decor]) => html`<button type="button" class="decor-choice" data-decor-choice="${id}" aria-pressed="${chosen === id}" title="${t(`decor.${id}`)}" aria-label="${t(`decor.${id}`)}">${icon(decor.icon, 16)}</button>`)}`;
}

function garland({ garland: g }, width) {
  if (!g) return '';
  const swags = Math.max(1, Math.round(width / SWAG));
  const wide = width / swags;
  const string = g.string ? html`<path d="M0 0${Array.from({ length: swags }, () => `q${(wide / 2).toFixed(1)} ${DROP} ${wide.toFixed(1)} 0`).join('')}" fill="none" stroke="${g.string}" stroke-width="1.8"/>` : '';
  const pieces = Array.from({ length: Math.ceil(width / g.step) }, (_, i) => {
    const x = (i + 0.5) * g.step;
    const u = (x % wide) / wide;
    return html`<g class="${g.string ? 'decor-hung' : ''}">${g.piece(x, i, g.string ? 2 * u * (1 - u) * DROP : 0)}</g>`;
  });
  return html`${string}${pieces}`;
}

function layers(id) {
  const { logo } = DECORS[id];
  const sky = document.createElement('canvas');
  sky.className = 'decor decor-sky';
  sky.style.setProperty('--decor-glow', DECORS[id].glow || 'transparent');
  const box = document.createElement('div');
  render(box, html`<svg class="decor decor-edges" aria-hidden="true"><defs>
      <linearGradient id="decor-snow" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#fff"/><stop offset="1" stop-color="#cfe6fb"/></linearGradient>
      <linearGradient id="decor-sand" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#fde68a"/><stop offset="1" stop-color="#e0a94a"/></linearGradient>
      <linearGradient id="decor-ice" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#e0f2fe" stop-opacity=".95"/><stop offset="1" stop-color="#38bdf8" stop-opacity=".45"/></linearGradient></defs></svg>
    <svg class="decor decor-garland" aria-hidden="true"></svg>
    ${logo ? html`<svg class="decor decor-logo" viewBox="0 0 42 42" aria-hidden="true">${logo}</svg>` : ''}`);
  const [edges, hung, hat] = box.children;
  document.body.append(sky, edges);
  document.querySelector('.app-header').append(hung);
  if (hat) document.querySelector('.app-header .logo').append(hat);
  return { sky, edges, hung };
}

// Something on the top edge of each card, kept there while the page changes: cards moved, resized, opened, drawn again.
function followCards(edges, draw) {
  const main = document.getElementById('view');
  const cards = [...main.querySelectorAll(CARDS)].filter((c) => !c.parentElement.closest(CARDS));
  const page = main.getBoundingClientRect();
  edges.setAttribute('width', document.documentElement.clientWidth);
  edges.setAttribute('height', Math.max(0, Math.round(page.bottom + window.scrollY)));
  const groups = edges.querySelectorAll(':scope > g');
  let n = 0;
  let row = null;      // top of the card before: another one starts a row
  cards.forEach((card) => {
    const r = card.getBoundingClientRect();
    if (r.width < LEAST_WIDTH || !r.height) return;
    let g = groups[n];
    if (!g) {
      g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      edges.append(g);
    }
    const first = row === null || Math.abs(r.top - row) > 2;
    row = r.top;
    const shape = `${Math.round(r.width)} ${first}`;
    if (g.dataset.shape !== shape) {
      g.dataset.shape = shape;
      render(g, draw({ width: r.width, first, radius: Math.min(parseFloat(getComputedStyle(card).borderTopLeftRadius) || 0, r.height / 2), seed: n * 17 + 3 }));
    }
    const at = `translate(${(r.left + window.scrollX).toFixed(1)} ${(r.top + window.scrollY).toFixed(1)})`;
    if (g.getAttribute('transform') !== at) g.setAttribute('transform', at);
    n += 1;
  });
  [...groups].slice(n).forEach((g) => g.remove());
}

function paintSky(canvas, { light, pieces }, time, moving) {
  const [width, height] = [window.innerWidth, window.innerHeight];
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
  }
  const context = canvas.getContext('2d');
  const dark = document.documentElement.dataset.theme !== 'light';
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  context.clearRect(0, 0, width, height);
  if (light) light(context, time, width, height, dark);
  if (!pieces || !moving) return;
  const count = Math.round(pieces.count * Math.min(2, (width * height) / 1.5e6));
  for (let i = 0; i < count; i += 1) {
    const fallen = chance(i + 90) * (height + 60) + time * pieces.speed * (0.6 + chance(i + 40) * 0.9);
    const y = pieces.speed ? (fallen % (height + 60)) - 30 : chance(i + 90) * height + Math.sin(time * 0.6 + i) * 22;
    context.save();
    context.translate(chance(i + 20) * width + Math.sin(time * 0.6 + i) * pieces.sway, y);
    context.globalAlpha = 0.4 + 0.5 * chance(i + 11);
    pieces.paint(context, i, dark, time);
    context.restore();
  }
}

// The decoration chosen, put on the page or taken away. Called when the frame of the page is drawn and at each choice.
export function applyDecor() {
  if (stop) stop();
  stop = null;
  document.querySelectorAll('.decor').forEach((x) => x.remove());
  const decor = DECORS[pref('decor')];
  if (!decor) return;
  const { sky, edges, hung } = layers(pref('decor'));
  let frame = 0;
  let last = 0;
  let slow = 0;
  let still = false;
  let time = 0;        // seconds of movement: it goes on from where it was after a pause
  let painted = '';    // window and theme of a picture that does not move
  const draw = (now) => {
    frame = requestAnimationFrame(draw);
    const moving = !still && !reduced.matches;
    const gap = now - last;
    if (gap < (moving ? FRAME_MS - 4 : STILL_MS)) return;
    last = now;
    if (!sky.checkVisibility()) return;   // TV mode, loop alert
    if (moving) {
      time += Math.min(gap, 100) / 1000;
      slow = Math.max(0, slow + (gap > SLOW_MS && gap < 1000 ? 1 : -1));
      still = slow > SLOW_TIMES;
    }
    hung.classList.toggle('still', !moving);
    if (hung.dataset.width !== String(window.innerWidth)) {
      hung.dataset.width = window.innerWidth;
      render(hung, garland(decor, window.innerWidth));
    }
    const bands = [...document.querySelectorAll('.news-band')].reduce((sum, b) => sum + b.offsetHeight, 0);
    hung.style.setProperty('--decor-under', `${bands}px`);   // under the blue band, which it must not cover
    if (decor.edge) followCards(edges, decor.edge);
    const picture = [window.innerWidth, window.innerHeight, document.documentElement.dataset.theme].join();
    if (moving || picture !== painted) paintSky(sky, decor, time, moving);
    painted = moving ? '' : picture;
  };
  frame = requestAnimationFrame(draw);
  stop = () => cancelAnimationFrame(frame);
}
