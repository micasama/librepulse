// decor-catalogue.js - decorations of the pages (3.1), chosen in the menu of the « Paramètres » button. decor.js puts
// them on the page: nothing here knows the pages, nor the pages this file.
// To add one: an entry below, in the order of the menu, and its name in ui/i18n (decor.<id>). Every part is optional:
//   icon      icon of the menu (core/icons.js)
//   glow      colour of the light in the background
//   garland   { step, piece(x, i, y) }: what hangs under the header, every `step` pixels; string: colour of its string
//   logo      what is put on the LibrePulse logo, a square of 42 (never on a logo chosen in the settings)
//   edge      (card) => drawing laid on the top edge of a card { width, radius, seed, first }, whose corner is
//             0,0; first: it starts a row, under the title of its group
//   light     (context, time, width, height, dark): drawn behind the cards, before the pieces
//   pieces    { count, speed, sway, paint(context, i, dark, time) }: what falls behind the cards (speed 0: floats)
// Colours and sizes go through SVG attributes or the canvas (strict CSP). micasama - GPL-3.0-or-later

import { html } from '../core/html.js';

// Always the same « chance » for the same number: a drawing does not change each time the page is drawn again.
export function chance(n) {
  const x = Math.sin(n * 127.1 + 11.7) * 43758.5453;
  return x - Math.floor(x);
}
const r1 = (n) => Math.round(n * 10) / 10;
const pick = (list, n) => list[Math.floor(chance(n) * list.length)];

const PETALS = ['#f9a8d4', '#ffffff', '#fde047', '#c4b5fd'];
const LEAVES = ['#f97316', '#eab308', '#dc2626', '#b45309', '#fb923c'];
const FLAGS = ['#fbbf24', '#22d3ee', '#fb7185', '#34d399', '#f8fafc'];
const GRASS = ['#22c55e', '#4ade80', '#16a34a'];
const TURNS = [0, 72, 144, 216, 288];

function flower(x, y, size, colour) {
  return html`<g transform="translate(${r1(x)} ${r1(y)})">${TURNS.map((a) => html`<circle cy="${r1(-size * 0.72)}" r="${r1(size * 0.56)}" fill="${colour}" transform="rotate(${a})"/>`)}<circle r="${r1(size * 0.38)}" fill="${colour === '#fde047' ? '#f97316' : '#facc15'}"/></g>`;
}

function leaf(x, y, scale, angle, colour) {
  return html`<g transform="translate(${r1(x)} ${r1(y)}) rotate(${Math.round(angle)}) scale(${scale.toFixed(2)})"><path d="M0 0C5-6 5-14 0-20C-5-14-5-6 0 0Z" fill="${colour}"/><path d="M0 1V-15" stroke="#000" stroke-opacity=".27"/></g>`;
}

// Height of the top edge at x: the corners are round.
function edgeAt({ width, radius }, x) {
  const near = Math.min(x, width - x);
  return near < radius ? radius - Math.sqrt(Math.max(0, radius ** 2 - (radius - near) ** 2)) : 0;
}

// Points along the edge of a card, every `step` pixels, clear of its corners.
function along({ width, radius }, step) {
  const out = [];
  for (let x = radius * 0.6; x < width - radius * 0.6; x += step) out.push(x);
  return out;
}

// Layer of snow or sand: wavy on top, dripping a little on the card, thin at both ends.
function layer(card, depth) {
  const { width, radius, seed } = card;
  const count = Math.max(8, Math.round(width / 6));
  const inset = radius * 0.32;
  const top = [];
  const under = [];
  for (let i = 0; i <= count; i += 1) {
    const x = inset + ((width - 2 * inset) * i) / count;
    const y = edgeAt(card, x);
    const end = Math.min(1, Math.max(0, Math.sin((Math.PI * i) / count)) * 4) ** 0.6;
    const height = 0.72 + 0.2 * Math.sin(x / 21 + seed) + 0.14 * Math.sin(x / 9 + seed * 2) + 0.1 * Math.sin(x / 47 + seed * 3);
    const drip = 0.24 + 0.22 * Math.max(0, Math.sin(x / 13 + seed * 1.7)) + 0.35 * Math.max(0, Math.sin(x / 31 + seed)) ** 6;
    top.push(`${r1(x)} ${r1(y - depth * height * end)}`);
    under.unshift(`${r1(x)} ${r1(y + 1 + depth * drip * end)}`);
  }
  return `M${top.concat(under).join('L')}Z`;
}

// ------------------------------------------------------------------ winter
const icicle = (x, i) => {
  const height = 5 + 15 * chance(x + 2) * (0.4 + 0.6 * chance(Math.floor(i / 7)));
  return html`<path d="M${r1(x - 6)} 0h12l-5 ${r1(height)}q-1 1.5-2 0z" fill="url(#decor-ice)"/>`;
};

const winter = {
  icon: 'snowflake',
  glow: '#7dd3fc',
  garland: { step: 13, piece: icicle },
  logo: html`<g transform="translate(1 -15)"><circle cx="20" cy="4.5" r="4.5" fill="#fff"/><path d="M5 20Q5 6 20 6t15 14z" fill="#3b82f6"/><path d="M12 8q-3 5-3 11M20 6v13M28 8q3 5 3 11" stroke="#93c5fd" stroke-width="2" fill="none"/><rect x="2" y="17" width="36" height="8" rx="4" fill="#e0f2fe"/></g>`,
  edge: (card) => html`<path d="${layer(card, 10)}" fill="url(#decor-snow)"/>`,
  pieces: {
    count: 120, speed: 30, sway: 16,
    paint(context, i, dark) {
      context.fillStyle = dark ? '#fff' : '#7dd3fc';
      context.beginPath();
      context.arc(0, 0, 1.3 + chance(i + 60) * 2.6, 0, 7);
      context.fill();
    },
  },
};

// ------------------------------------------------------------------ spring
function meadow(card) {
  const blades = along(card, 4).map((x) => {
    const height = 4 + 6 * chance(x + card.seed);
    const lean = (chance(x * 1.7 + card.seed) - 0.5) * 6;
    return html`<path d="M${r1(x - 1.4)} ${r1(edgeAt(card, x) + 1.5)}q1 ${r1(-height * 0.6)} ${r1(1.4 + lean)} ${r1(-height)}q${r1(0.6 - lean * 0.3)} ${r1(height * 0.5)} ${r1(1.4 - lean * 0.4)} ${r1(height)}z" fill="${pick(GRASS, x + 3)}"/>`;
  });
  const flowers = [];
  let x = card.radius + 4 + chance(card.seed) * 16;
  for (let k = card.seed; x < card.width - card.radius; k += 1) {
    const height = 5 + chance(x) * 5;
    flowers.push(html`<path d="M${r1(x)} ${r1(edgeAt(card, x) + 1)}v${r1(-height)}" stroke="#16a34a" stroke-width="1.5"/>${flower(x, edgeAt(card, x) - height, 4.2 + chance(x + 9) * 2, PETALS[k % PETALS.length])}`);
    x += 22 + chance(x + card.seed) * 46;
  }
  return html`${blades}${flowers}`;
}

// A petal or a leaf that turns as it falls.
function falling(context, i, time, scale, colour) {
  context.rotate(time * (chance(i + 3) - 0.5) * 2.4 + i);
  context.scale(scale, scale * (0.35 + 0.65 * Math.abs(Math.cos(time * (0.7 + chance(i)) + i))));
  context.fillStyle = colour;
  context.beginPath();
  context.moveTo(0, 12);
  context.bezierCurveTo(9, 4, 8, -8, 0, -13);
  context.bezierCurveTo(-8, -8, -9, 4, 0, 12);
  context.fill();
}

const spring = {
  icon: 'flower',
  glow: '#f472b6',
  garland: {
    string: '#4d9a5b', step: 30,
    piece: (x, i, y) => html`${leaf(x - 6, y, 0.55, 150 + chance(i) * 50, '#4ade80')}${i % 2 ? leaf(x + 5, y, 0.5, 205, '#22c55e') : flower(x + 2, y + 4, 6.5, i % 4 ? '#f9a8d4' : '#ffffff')}`,
  },
  logo: flower(4, 3, 11, '#f9a8d4'),
  edge: meadow,
  pieces: {
    count: 52, speed: 26, sway: 34,
    paint: (context, i, dark, time) => falling(context, i, time, 0.32 + chance(i + 7) * 0.25, ['#f9a8d4', '#fbcfe8', '#f472b6'][i % 3]),
  },
};

// ------------------------------------------------------------------ summer
const BEACH = [
  html`<g transform="rotate(12)"><path d="M0 3V-17" stroke="#f8fafc" stroke-width="1.8"/><path d="M-15-13Q-13-25 0-26Q13-25 15-13Q11.5-15.5 7.5-13Q4-15.5 0-13Q-4-15.5-7.5-13Q-11.5-15.5-15-13Z" fill="#fff"/><path d="M-7.5-13Q-7-23 0-26Q-13-25-15-13Q-11.5-15.5-7.5-13ZM7.5-13Q7-23 0-26Q13-25 15-13Q11.5-15.5 7.5-13Z" fill="#f43f5e"/></g>`,
  html`<g transform="translate(0 -6)"><circle r="7.5" fill="#fff"/><path d="M0 0V-7.5A7.5 7.5 0 0 1 6.5-3.75Z" fill="#ef4444"/><path d="M0 0L6.5 3.75A7.5 7.5 0 0 1 0 7.5Z" fill="#3b82f6"/><path d="M0 0L-6.5 3.75A7.5 7.5 0 0 1-6.5-3.75Z" fill="#facc15"/></g>`,
  html`<g transform="translate(0 -4) rotate(8)">${TURNS.map((a) => html`<path d="M-2.8 0L0-8.5L2.8 0Z" fill="#fb7185" stroke="#fb7185" stroke-width="1.6" stroke-linejoin="round" transform="rotate(${a})"/>`)}</g>`,
];

// Sand, with a parasol, a ball or a starfish, away from the titles above the cards.
function beach(card) {
  const places = card.width > 600 ? [0.47, 0.72] : [0.78].filter(() => !card.first);
  return html`<path d="${layer(card, 7)}" fill="url(#decor-sand)"/>${places.map((at, i) => html`<g transform="translate(${r1(card.width * at)} -4)">${BEACH[(card.seed + i) % BEACH.length]}</g>`)}`;
}

function sunRays(context, time, width, height, dark) {
  const [x, y] = [width * 0.96, 130];
  const sun = context.createRadialGradient(x, y, 0, x, y, 210);
  sun.addColorStop(0, '#fde047');
  sun.addColorStop(1, '#fde04700');
  context.globalAlpha = dark ? 0.4 : 0.6;
  context.fillStyle = sun;
  context.fillRect(x - 210, y - 210, 420, 420);
  const ray = context.createLinearGradient(60, 0, 620, 0);
  ray.addColorStop(0, '#fde047');
  ray.addColorStop(1, '#fde04700');
  context.globalAlpha = dark ? 0.12 : 0.26;
  context.fillStyle = ray;
  context.save();
  context.translate(x, y);
  context.rotate(time * 0.05);
  for (let i = 0; i < 14; i += 1) {
    context.rotate(Math.PI / 7);
    context.beginPath();
    context.moveTo(60, -10);
    context.lineTo(620, -66);
    context.lineTo(620, 66);
    context.lineTo(60, 10);
    context.fill();
  }
  context.restore();
}

const summer = {
  icon: 'sun',
  glow: '#fbbf24',
  garland: { string: '#64748b', step: 30, piece: (x, i, y) => html`<path d="M${r1(x - 8)} ${r1(y - 1)}h16l-8 15z" fill="${FLAGS[i % FLAGS.length]}"/>` },
  logo: html`<g transform="translate(3 7)"><path d="M0 2h36" stroke="#0b1220" stroke-width="3"/><path d="M2 2h14v5q0 7-7 7t-7-7zM20 2h14v5q0 7-7 7t-7-7z" fill="#0b1220"/><path d="M5 5h5M23 5h5" stroke="#67e8f9" stroke-width="2" stroke-linecap="round"/></g>`,
  edge: beach,
  light: sunRays,
  pieces: {
    count: 60, speed: 0, sway: 16,
    paint(context, i, dark, time) {
      const size = 1.5 + chance(i + 6) * 1.8;
      context.globalAlpha *= 0.5 + 0.5 * Math.sin(time * (1 + chance(i)) + i * 2);
      context.fillStyle = dark ? '#fef08a' : '#f59e0b';
      context.beginPath();
      context.arc(0, 0, size, 0, 7);
      context.fill();
      context.globalAlpha *= 0.25;
      context.beginPath();
      context.arc(0, 0, size * 2.6, 0, 7);
      context.fill();
    },
  },
};

// ------------------------------------------------------------------ autumn
function deadLeaves(card) {
  const { seed } = card;
  return html`${[0, 1].map((level) => along(card, 9).map((x) => {
    const n = x * 3.1 + seed + level * 7;
    const depth = 0.55 + 0.45 * Math.sin(x / 37 + seed);
    if (chance(n) > 0.35 + 0.6 * depth) return '';
    return leaf(x + chance(n) * 5, edgeAt(card, x) + 3 - level * 4 * depth, 0.55 + 0.3 * chance(x + level), -95 + 190 * chance(x * 1.3 + seed + level), pick(LEAVES, x * 2.3 + level + seed));
  }))}`;
}

const autumn = {
  icon: 'leaf',
  glow: '#fb923c',
  garland: {
    string: '#92633a', step: 30,
    piece: (x, i, y) => html`${leaf(x - 5, y, 0.8, 165 + chance(i) * 40, LEAVES[i % 5])}${leaf(x + 6, y, 0.62, 190 + chance(i + 4) * 40, LEAVES[(i + 2) % 5])}`,
  },
  logo: html`${leaf(7, 14, 1.05, -38, '#f97316')}${leaf(8, 14, 0.85, 8, '#eab308')}`,
  edge: deadLeaves,
  pieces: {
    count: 44, speed: 34, sway: 42,
    paint: (context, i, dark, time) => falling(context, i, time, 0.75 + chance(i + 7) * 0.5, LEAVES[i % 5]),
  },
};

export const DECORS = { winter, spring, summer, autumn };
