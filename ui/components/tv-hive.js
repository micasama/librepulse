// tv-hive.js - the hexagons of « Carte vivante » (3.1): the sites side by side, then each one opens in its turn, with
// one small hexagon per switch around it. Four levels of effects (« Paramètres > Mode TV »); the level goes down by
// itself on a screen that cannot follow. Drawn in a canvas: every picture depends only on the data and on the time
// spent in the round. micasama - GPL-3.0-or-later

import { t } from '../core/i18n.js';
import { pref, TV_EFFECTS } from '../core/prefs.js';
import { entityIcon, tileIcon } from '../core/icons.js';
import { entityIconName } from '../core/appearance.js';
import { isIgnored } from '../core/choices.js';
import { offline } from './tv-model.js';
import { loadText, still } from './tv-parts.js';
import { outageToWatch } from './faceplate.js';

export const MAX_SITES = 30;        // more would not be read from afar

const SPARE = 2;            // switches over the number per page that do not need one more page

const [CALM, DYNAMIC, SPECTACULAR] = [1, 2, 3];   // TV_EFFECTS[0], « none »: 0
const COLOURS = { ok: '52,211,153', warning: '253,186,116', critical: '251,113,133', ignored: '148,163,184' };
const SOFT = { ok: '#c9f5df', warning: '#fed7aa', critical: '#fecdd3', ignored: '#cbd5e1' };   // text on a hexagon
const RANKS = ['critical', 'warning', 'ok'];
const STATES = [...RANKS, 'ignored'];

// Seconds of the round.
const GATHER = 0.62;       // the site comes to the middle, then it bursts
const RETURN = 0.92;       // its switches go back, before the next one
const OVERLAP = 0.62;      // the next site leaves while this one goes back
const TAIL = 1.6;          // back to the sites, before the next round
const SOON = 1.5;          // a site that has just failed opens after this time

// Screen too slow for the effects: pictures further apart than this, during two checks in a row.
const SLOW_MS = 45;
const CHECK_MS = 3000;
const MAX_PIXELS = 2560 * 1440;
const CALM_FRAME_MS = 33;
const STILL_FRAME_MS = 250;

const TAU = Math.PI * 2;
const S3 = Math.sqrt(3);
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const mix = (a, b, k) => a + (b - a) * k;
const easeOut = (x) => 1 - (1 - clamp(x)) ** 3;
const easeIn = (x) => clamp(x) ** 3;
const spring = (v) => {
  const x = clamp(v) - 1;
  return 1 + 2.45 * x ** 3 + 1.45 * x ** 2;
};
// The same « random » numbers at every picture.
const noise = (i) => {
  const v = Math.sin(i * 127.1 + 11.7) * 43758.5453;
  return v - Math.floor(v);
};

// ---- what the hexagons show

const portsInError = (sw) => sw.findings.filter((f) => f.kind === 'errors').length;
const portsToWatch = (sw) => sw.findings.filter((f) => f.kind === 'outages' && outageToWatch(f)).length;
const broken = (sw) => sw.reachable && sw.health.critical > 0;

function switchCell(sw) {
  const [errors, watch] = [portsInError(sw), portsToWatch(sw)];
  const [state, why] = offline(sw) ? ['critical', t('tv.offline_short')]
    : isIgnored(sw) && !sw.reachable ? ['ignored', t('tv.ignored')]
      : broken(sw) ? ['critical', t('tv.hive.broken')]
        : errors ? ['critical', t('tv.hive.errors', { count: errors })]
          : watch ? ['warning', t('tv.hive.watch', { count: watch })] : ['ok', ''];
  return { name: sw.name, state, why, up: sw.ports_up, total: sw.ports_total, online: sw.reachable };
}

// Same colours as the cards of the home page: red (offline, component down, ports in error), orange (ports to watch).
// A site with many switches is shown in several pages, of nearly the same number of switches.
const pageCount = (count) => Math.max(1, Math.ceil((count - SPARE) / pref('tv_hive_page')));

function siteCell(site, entity, load) {
  const cells = [...site.switches].sort((a, b) => a.reachable - b.reachable || a.name.localeCompare(b.name)).map(switchCell);
  if (pageCount(cells.length) > 1) cells.sort((a, b) => STATES.indexOf(a.state) - STATES.indexOf(b.state));   // problems on the first page
  const sum = (count) => site.switches.reduce((n, sw) => n + count(sw), 0);
  const [failed, errors, watch] = [site.switches.filter(broken).length, sum(portsInError), sum(portsToWatch)];
  return {
    id: site.id, name: site.name, up: site.up, total: site.total, load,
    icon: entityIconName(entity || site),
    state: site.down.length || failed || errors ? 'critical' : watch ? 'warning' : 'ok',
    lines: [
      site.down.length && t('tv.offline_count', { count: site.down.length }),
      failed && t('tv.hive.broken_count', { count: failed }),
      errors && t('tv.hive.errors_count', { count: errors }),
      watch && t('tv.hive.watch_count', { count: watch }),
    ].filter(Boolean).slice(0, 2),
    switches: cells,
  };
}

// The most linked site first (it goes in the middle), then the others, with the load of their link to it.
function sitesOf(m) {
  const { centre, bySite, all: { around, pairs } } = m.network;
  const entities = new Map(m.doc.entities.map((e) => [e.id, e]));
  const order = bySite ? [centre, ...around] : m.sites;
  return order.map((node) => {
    const pair = bySite && node !== centre ? pairs.find((p) => [p.a, p.b].includes(node.id) && [p.a, p.b].includes(centre.id)) : null;
    return siteCell(m.sites.find((s) => s.id === node.id), entities.get(node.id), pair && { cut: pair.cut, text: pair.cut ? t('tv.cut') : loadText(pair.load) });
  });
}

// ---- where they are

// Places around the middle, in hexagon coordinates, so that any number of sites looks balanced.
const PLACES = {
  1: [[1, 0]],
  2: [[1, 0], [-1, 0]],
  3: [[1, -1], [-1, 0], [0, 1]],
  4: [[1, -1], [0, 1], [-1, 1], [0, -1]],
  5: [[1, -1], [0, 1], [-1, 1], [0, -1], [1, 0]],
  6: [[1, -1], [0, 1], [-1, 1], [0, -1], [1, 0], [-1, 0]],
};

// More than six around the middle: the nearest places, a little further on the long side of the box.
function around(count, box) {
  const stretch = clamp(box.width / box.height, 0.6, 1.7);
  const places = [];
  for (let s = -8; s <= 8; s += 1) {
    for (let q = -12; q <= 12; q += 1) {
      const [x, y] = [S3 * (q + s / 2), 1.5 * s];
      if (q || s) places.push({ at: [q, s], far: Math.round(Math.hypot(x / stretch, y) * 100), angle: Math.atan2(y, x) });
    }
  }
  return places.sort((a, b) => a.far - b.far || Math.abs(Math.sin(a.angle)) - Math.abs(Math.sin(b.angle)) || a.angle - b.angle).slice(0, count).map((p) => p.at);
}

// Centres and radius of the hexagons of the sites in a box { x, y, width, height } (x, y: its middle).
function overview(count, box) {
  const cells = [[0, 0], ...(PLACES[count - 1] || around(count - 1, box))].map(([q, s]) => [S3 * 1.045 * (q + s / 2), 1.5 * 1.045 * s]);
  const middle = (axis) => (Math.min(...cells.map((c) => c[axis])) + Math.max(...cells.map((c) => c[axis]))) / 2;
  const [mx, my] = [middle(0), middle(1)];
  const wide = 2 * Math.max(...cells.map((c) => Math.abs(c[0] - mx))) + S3;
  const tall = 2 * Math.max(...cells.map((c) => Math.abs(c[1] - my))) + 2;
  const radius = Math.min(box.height * (count === 1 ? 0.3 : 0.19), (box.width * 0.94) / wide, (box.height * 0.94) / tall);
  return { radius, places: cells.map(([x, y]) => [box.x + radius * (x - mx), box.y + radius * (y - my)]) };
}

// Hexagons of the switches of a site, around a large one: as few rows as possible, so the largest hexagons.
function comb(count, width, height) {
  const angle = (p) => (Math.atan2(p.y, p.x) + TAU) % TAU;
  let places = [];
  let radius = 0;
  for (let rows = 2; rows < 12 && places.length < count; rows += 1) {
    radius = height / 2 / (1.5 * rows + 1.06);
    const step = S3 * radius;
    places = [];
    for (let r = -rows; r <= rows; r += 1) {
      for (let q = -40; q <= 40; q += 1) {
        const [x, y] = [step * (q + r / 2), 1.5 * radius * r];
        const ring = (Math.abs(q) + Math.abs(r) + Math.abs(q + r)) / 2;
        if (ring >= 2 && Math.abs(x) + step / 2 <= width / 2) places.push({ x, y, ring, distance: Math.hypot(x, y) });
      }
    }
  }
  const second = places.filter((p) => p.ring === 2).sort((a, b) => angle(a) - angle(b));
  if (count <= second.length) return { radius, places: Array.from({ length: count }, (_, i) => second[Math.floor((i * second.length) / count)]) };
  const half = (p) => (angle(p) + 0.01) % Math.PI;   // two by two, on opposite sides
  places.sort((a, b) => Math.round(a.distance) - Math.round(b.distance) || half(a) - half(b));
  return { radius, places: places.slice(0, count).sort((a, b) => a.ring - b.ring || angle(a) - angle(b)) };
}

// Pages of a site, all with hexagons of the same size: the last one, if not full, keeps the places nearest to the middle.
function pagesOf(count, width, height) {
  const size = Math.ceil(count / pageCount(count));
  const full = comb(size, width, height);
  const near = [...full.places].sort((a, b) => a.distance - b.distance);
  const pages = Array.from({ length: pageCount(count) }, (_, i) => {
    const left = count - i * size;
    if (left >= size || !i) return full.places;
    const kept = new Set(near.slice(0, left));
    return full.places.filter((p) => kept.has(p));
  });
  return { radius: full.radius, pages };
}

// A name on one line, or on two cut near its middle (after a dash, an underscore or a space).
function nameLines(context, name, width) {
  if (context.measureText(name).width <= width) return [name];
  const middle = name.length / 2;
  const cuts = [...name].map((_, i) => i).filter((i) => i > 0 && '-_ '.includes(name[i - 1]));
  const cut = cuts.sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle))[0] || Math.ceil(middle);
  return [name.slice(0, cut), name.slice(cut)];
}

// zone: the zone of the layout; main: its panels, that fade while a site is open; mapBox: where the sites are drawn.
export function hive(zone, main, mapBox) {
  const canvas = document.createElement('canvas');
  canvas.className = 'tv-hive';
  canvas.setAttribute('role', 'img');
  zone.prepend(canvas);
  const X = canvas.getContext('2d');
  const pictures = new Map();
  let sites = [];
  let frozen = false;
  let view = null;        // sizes and places, for the size of the screen
  let round = null;       // { began, first, order, starts, lengths, seconds, pages, end }
  let lowered = 0;        // levels lost because the screen is slow
  let asked = '';
  let request = 0;
  let timer = 0;
  let last = 0;

  const level = () => {
    if (pref('tv_effects') !== asked) {
      asked = pref('tv_effects');
      lowered = 0;
    }
    if (frozen || still()) return 0;
    return Math.max(0, TV_EFFECTS.indexOf(asked) - (pref('tv_effects_auto') ? lowered : 0));
  };

  // Line icon as a picture, in the colour of a state. null until it is ready.
  const picture = (kind, name, state) => {
    const key = `${kind} ${name} ${state}`;
    if (!pictures.has(key)) {
      const svg = String(kind === 'site' ? entityIcon(name, 320) : tileIcon(name, 320))
        .replace('<svg', `<svg xmlns="http://www.w3.org/2000/svg" color="rgb(${COLOURS[state]})"`).replace(/stroke-width="[^"]*"/, 'stroke-width="1.35"');
      const image = new Image();
      image.addEventListener('load', () => { image.ready = true; });
      image.src = `data:image/svg+xml,${encodeURIComponent(svg)}`;
      pictures.set(key, image);
    }
    const image = pictures.get(key);
    return image.ready ? image : null;
  };

  // ---- the round

  const opens = (site) => pref('tv_hive_open') === 'all' || (pref('tv_hive_open') === 'faults' && site.state !== 'ok');

  const pagesShown = () => sites.map((s) => pageCount(s.switches.length)).join();

  const begin = (first) => {
    const order = frozen ? [] : sites.map((_, i) => i).filter((i) => opens(sites[i])).sort((a, b) => RANKS.indexOf(sites[a].state) - RANKS.indexOf(sites[b].state));
    const seconds = pref('tv_hive_seconds');   // of each page
    const lengths = sites.map((s) => pageCount(s.switches.length) * seconds + GATHER);
    const starts = sites.map(() => Infinity);
    let end = first;
    order.forEach((i, n) => {
      starts[i] = end - (n ? OVERLAP : 0);
      end = starts[i] + lengths[i];
    });
    round = { began: performance.now(), first, order, starts, lengths, seconds, pages: pagesShown(), end: order.length ? end : Infinity };
  };

  const measure = () => {
    const z = zone.getBoundingClientRect();
    const b = mapBox.getBoundingClientRect();
    if (!z.width || !z.height) return;
    // the panels may be scaled at this time: their middle does not move, their size is read before the scale
    const box = { x: b.left - z.left + b.width / 2, y: b.top - z.top + b.height / 2, width: mapBox.clientWidth, height: mapBox.clientHeight };
    const [W, H] = [z.width, z.height];
    const [screenW, screenH] = [window.innerWidth, window.innerHeight];
    const scale = Math.min(window.devicePixelRatio || 1, Math.sqrt(MAX_PIXELS / (screenW * screenH)));
    canvas.width = Math.round(screenW * scale);
    canvas.height = Math.round(screenH * scale);
    Object.assign(canvas.style, { left: `${-z.left}px`, top: `${-z.top}px`, width: `${screenW}px`, height: `${screenH}px` });
    const unit = clamp(H / 806, 0.5, 2);   // the drawing was set on a zone of 806 px (TV of 1080 lines)
    const cells = [];
    const r = 44 * unit;
    for (let j = -3; j < (H + z.top) / (1.5 * r) + 2; j += 1) {
      for (let i = -2; i < W / (S3 * r) + 2; i += 1) cells.push([S3 * r * (i + (j & 1 ? 0.5 : 0)), 1.5 * r * j]);
    }
    view = { W, H, scale, left: z.left, top: z.top, unit, box, middle: [W / 2, (H - 62 * unit) / 2 + 4 * unit], railY: H - 30 * unit, cells,
      overview: overview(sites.length, box), combs: sites.map((s) => pagesOf(s.switches.length, W, H - 70 * unit)),
      font: getComputedStyle(zone).fontFamily };
  };

  // ---- pieces of the drawing

  const hexagon = (x, y, r, turn = 0) => {
    X.beginPath();
    for (let i = 0; i < 6; i += 1) X.lineTo(x + r * Math.cos(turn + Math.PI / 6 + (i * TAU) / 6), y + r * Math.sin(turn + Math.PI / 6 + (i * TAU) / 6));
    X.closePath();
  };
  const glow = (x, y, r, colour, alpha) => {
    if (alpha <= 0.003 || r <= 0) return;
    const g = X.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(${colour},${Math.min(1, alpha)})`);
    g.addColorStop(0.4, `rgba(${colour},${Math.min(1, alpha) * 0.38})`);
    g.addColorStop(1, `rgba(${colour},0)`);
    X.fillStyle = g;
    X.fillRect(x - r, y - r, 2 * r, 2 * r);
  };
  const font = (size, weight) => { X.font = `${weight} ${size}px ${view.font}`; };
  const text = (value, x, y, size, colour, weight = 700) => {
    font(size, weight);
    X.textAlign = 'center';
    X.fillStyle = colour;
    X.fillText(value, x, y);
  };
  const bar = (x, y, width, height, colour) => {
    X.fillStyle = colour;
    X.beginPath();
    X.roundRect(x, y, width, height, height / 2);
    X.fill();
  };

  // A hexagon of the colour of its state, with its picture leaning in the corner, as the cards of the home page.
  const tile = (x, y, r, turn, { state, image = null, imageAlpha = 1, sway = 0, lit = 0, strong = 0, alpha = 1, sheen = -1 }) => {
    if (r < 0.5 || alpha <= 0) return;
    const colour = COLOURS[state];
    X.globalAlpha = alpha;
    hexagon(x, y, r, turn);
    let g = X.createLinearGradient(x, y - r, x, y + r);
    g.addColorStop(0, '#1b2845');
    g.addColorStop(1, '#101a30');
    X.fillStyle = g;
    X.fill();
    g = X.createLinearGradient(x - r * 0.3, y - r, x + r * 0.3, y + r);
    g.addColorStop(0, `rgba(${colour},${Math.min(1, 0.36 + 0.3 * lit + 0.22 * strong)})`);
    g.addColorStop(0.6, `rgba(${colour},${0.1 + 0.22 * lit + 0.16 * strong})`);
    g.addColorStop(1, `rgba(${colour},${0.05 + 0.1 * lit + 0.1 * strong})`);
    X.fillStyle = g;
    X.fill();
    const shining = sheen >= 0 && sheen <= 1;
    if (image || shining) {
      X.save();
      X.clip();
      if (image) {
        X.save();
        X.globalAlpha = alpha * 0.34 * imageAlpha;
        X.translate(x + r * 0.43, y + r * 0.56);
        X.rotate(((sway - 14) * Math.PI) / 180);
        X.drawImage(image, -r * 0.56, -r * 0.56, r * 1.12, r * 1.12);
        X.restore();
      }
      if (shining) {
        const at = x - r * 1.8 + sheen * r * 3.6;
        g = X.createLinearGradient(at - r * 0.4, y - r * 0.2, at + r * 0.4, y + r * 0.2);
        g.addColorStop(0, 'rgba(255,255,255,0)');
        g.addColorStop(0.5, 'rgba(255,255,255,.2)');
        g.addColorStop(1, 'rgba(255,255,255,0)');
        X.fillStyle = g;
        X.fillRect(x - r, y - r, 2 * r, 2 * r);
      }
      X.restore();
    }
    hexagon(x, y, r, turn);
    X.lineJoin = 'round';
    X.strokeStyle = `rgba(${colour},.62)`;
    X.lineWidth = Math.max(1.5, r * 0.016);
    X.stroke();
    X.save();   // its top edge, thicker
    X.beginPath();
    X.rect(x - r * 1.1, y - r * 1.1, r * 2.2, r * 0.62);
    X.clip();
    hexagon(x, y, r * 0.985, turn);
    X.strokeStyle = `rgb(${colour})`;
    X.lineWidth = Math.max(2.4, r * 0.045);
    X.stroke();
    X.restore();
    X.globalAlpha = 1;
  };

  // Honeycomb behind an open site, lit by the wave of the burst.
  const honeycomb = (open, bursts, L) => {
    const [fx, fy] = view.middle;
    const r = 42 * view.unit;
    const waves = L >= DYNAMIC ? bursts.filter((u) => u > 0 && u < 1.7) : [];
    X.beginPath();
    const lit = [];
    view.cells.forEach(([x, y]) => {
      const distance = Math.hypot(x - fx, y - fy) / view.unit;
      const v = waves.reduce((sum, u) => sum + Math.exp(-(((distance - u * 950) / 75) ** 2)) * (1 - u / 1.7), 0);
      if (v > 0.02) {
        lit.push([x, y, v]);
        return;
      }
      for (let i = 0; i <= 6; i += 1) X[i ? 'lineTo' : 'moveTo'](x + r * Math.cos(Math.PI / 6 + (i * TAU) / 6), y + r * Math.sin(Math.PI / 6 + (i * TAU) / 6));
    });
    X.strokeStyle = `rgba(90,190,255,${0.055 * open})`;
    X.lineWidth = 1.1;
    X.stroke();
    lit.forEach(([x, y, v]) => {
      hexagon(x, y, r);
      X.strokeStyle = `rgba(90,190,255,${Math.min(1, 0.055 + 0.6 * v) * open})`;
      X.lineWidth = 1.1 + v * 1.4;
      X.stroke();
      X.fillStyle = `rgba(34,211,238,${v * 0.16 * open})`;
      X.fill();
    });
  };

  // What flies when a site opens: the energy that gathers, the waves, the sparks.
  const burst = (index, since, u, L) => {
    const [fx, fy] = view.middle;
    const { W, unit } = view;
    const { radius } = view.combs[index];
    const colour = COLOURS[sites[index].state];
    if (L >= SPECTACULAR && since < 0.66) {
      for (let i = 0; i < 46; i += 1) {
        const angle = noise(i + index * 50) * TAU;
        const k = clamp((since - noise(i + 7) * 0.25) / 0.42);
        if (k > 0 && k < 1) {
          const from = mix((330 + 260 * noise(i + 3)) * unit, 70 * unit, easeIn(k) + 0.15 * k);
          const to = from + (26 + 50 * k) * unit;
          X.strokeStyle = `rgba(150,232,255,${Math.sin(k * Math.PI) * 0.8})`;
          X.lineWidth = 2;
          X.beginPath();
          X.moveTo(fx + from * Math.cos(angle), fy + from * Math.sin(angle));
          X.lineTo(fx + to * Math.cos(angle), fy + to * Math.sin(angle));
          X.stroke();
        }
      }
    }
    if (u <= 0 || L < DYNAMIC) return;
    for (let k = 0; k < (L >= SPECTACULAR ? 3 : 1); k += 1) {
      const v = u - k * 0.11;
      if (v > 0 && v < 1.15) {
        hexagon(fx, fy, radius * 2 + easeOut(v / 1.15) * W * 0.52, v * 0.5);
        X.strokeStyle = `rgba(${k === 1 ? '255,255,255' : colour},${0.75 * (1 - v / 1.15) ** 1.6})`;
        X.lineWidth = mix(12, 1.5, easeOut(v)) * unit;
        X.stroke();
      }
    }
    glow(fx, fy, radius * 8.5, '190,240,255', (L >= SPECTACULAR ? 0.95 : 0.3) * Math.exp(-6.5 * u));
    for (let i = 0; i < (L >= SPECTACULAR ? 70 : 0); i += 1) {
      const life = 0.7 + noise(i) * 0.7;
      if (u <= life) {
        const angle = noise(i + 90) * TAU + u * 0.5;
        const distance = radius * 2 + easeOut(u / life) * (180 * unit + noise(i + 31) * W * 0.42);
        X.fillStyle = `rgba(${i % 5 ? '125,226,255' : '255,255,255'},${1 - u / life})`;
        X.beginPath();
        X.arc(fx + distance * Math.cos(angle), fy + distance * Math.sin(angle), (1.2 + 3 * noise(i + 5) * (1 - u / life)) * unit, 0, TAU);
        X.fill();
      }
    }
  };

  const switchText = (cell, x, y, r, filled) => {
    let size = r * 0.215;
    font(size, 700);
    const lines = nameLines(X, cell.name, r * 1.42);
    size *= Math.min(1, (r * 1.5) / Math.max(...lines.map((v) => X.measureText(v).width)));
    const top = y - (lines.length - 1) * size * 0.58 - r * 0.08;
    lines.forEach((v, i) => text(v, x, top + i * size * 1.16, size, '#fff'));
    const under = top + (lines.length - 1) * size * 1.16;
    if (cell.why) {
      font(r * 0.175, 700);
      text(cell.why, x, under + r * 0.31, r * 0.175 * Math.min(1, (r * 1.45) / X.measureText(cell.why).width), SOFT[cell.state]);
      return;
    }
    text(t('tv.hive.ports', { up: cell.up, total: cell.total }), x, under + r * 0.29, r * 0.165, '#c3d2e8', 600);
    bar(x - r * 0.4, under + r * 0.41, r * 0.8, r * 0.05, 'rgba(200,220,255,.16)');
    if (cell.up) bar(x - r * 0.4, under + r * 0.41, Math.max(r * 0.05, ((r * 0.8 * cell.up) / Math.max(1, cell.total)) * filled), r * 0.05, '#34d399');
  };

  // One page of switches of the open site: out from the middle, a light that goes over them, then back.
  const switches = (index, page, u, L) => {
    const [fx, fy] = view.middle;
    const { radius, pages } = view.combs[index];
    const places = pages[page];
    const n = places.length;
    const step = Math.min(0.04, 0.75 / n);
    const leaving = round.seconds - RETURN;
    const at = (p, k) => {
      if (L < DYNAMIC) return [fx + p.x, fy + p.y];
      const angle = Math.atan2(p.y, p.x) - (1 - Math.min(1, k)) * 1.5;
      return [fx + p.distance * k * Math.cos(angle), fy + p.distance * k * Math.sin(angle)];
    };
    places.forEach((p, i) => {
      const cell = sites[index].switches[page * pages[0].length + i];
      const a = (u - 0.02 - i * step) / 0.68;
      const back = easeIn((u - leaving - (n - 1 - i) * Math.min(0.012, 0.3 / n)) / 0.42);
      if (!cell || a <= 0 || back >= 1) return;
      const k = L >= DYNAMIC ? spring(a) * (1 - back) : L === CALM ? easeOut(a * 0.75) * (1 - back) : Number(u < leaving);
      const seen = clamp(k);
      const colour = COLOURS[cell.state];
      if (L >= DYNAMIC && a < 1 && back === 0) {   // its trail
        for (let j = 1; j < 7; j += 1) {
          const [x1, y1] = at(p, spring(a - j * 0.035));
          const [x2, y2] = at(p, spring(a - (j - 1) * 0.035));
          X.strokeStyle = `rgba(${colour},${0.42 * (1 - j / 7) * (1 - a)})`;
          X.lineWidth = radius * 0.55 * (1 - j / 8);
          X.lineCap = 'round';
          X.beginPath();
          X.moveTo(x1, y1);
          X.lineTo(x2, y2);
          X.stroke();
        }
      }
      const [x, y] = at(p, k);
      const hold = u - 1.55;
      const wave = (p.distance / view.unit - ((hold + 4) % 1.9) * 620) / 85;
      const light = L >= DYNAMIC && hold > 0 && back === 0 ? Math.exp(-wave * wave) * 0.75 : 0;
      const landing = L >= DYNAMIC && a > 0.55 && a < 2 ? Math.exp(-(((a - 0.95) / 0.28) ** 2)) * 0.9 : 0;
      const beat = L ? 0.5 + 0.5 * Math.cos(((L >= DYNAMIC ? u : u / 2) * TAU) / 1.6) : 0.5;
      const alert = cell.state === 'critical' || cell.state === 'warning';
      if (alert) glow(x, y, radius * 2.1, colour, (cell.state === 'critical' ? 0.3 + 0.4 * beat : 0.18 + 0.2 * beat) * seen);
      else glow(x, y, radius * 1.5, colour, (0.05 + 0.35 * landing + 0.22 * light) * seen);
      tile(x, y, radius * 0.945 * mix(L >= DYNAMIC ? 0.15 : 0.9, 1, seen), L >= DYNAMIC ? (1 - seen) * 2.6 : 0, { state: cell.state, strong: alert ? 0.7 + 0.5 * beat : 0,
        image: picture('tile', 'switch', cell.state), imageAlpha: 0.45, lit: Math.max(light, landing), alpha: clamp(seen * (L >= DYNAMIC ? 1.6 : 1)) });
      const written = L ? clamp((a - 0.75) / 0.35) * (1 - clamp(back * 4)) : seen;
      if (written > 0) {
        X.globalAlpha = written;
        switchText(cell, x, y, radius, L ? clamp((a - 1) / 0.8) : 1);
        X.globalAlpha = 1;
      }
    });
  };

  const siteText = (site, x, y, r) => {
    font(100, 750);
    text(site.name, x, y - r * 0.36, Math.min(r * 0.21, (r * 1.35) / (X.measureText(site.name).width / 100)), '#fff', 750);
    const [up, total] = [String(site.up), ` / ${site.total}`];
    font(r * 0.4, 750);
    const upWidth = X.measureText(up).width;
    font(r * 0.2, 600);
    const totalWidth = X.measureText(total).width;
    text(up, x - totalWidth / 2, y + r * 0.06, r * 0.4, '#fff', 750);
    text(total, x + upWidth / 2, y + r * 0.06, r * 0.2, '#9db8dc', 600);
    const lines = site.lines.length ? site.lines : [site.up < site.total ? t('tv.ignored_count', { count: site.total - site.up }) : t('tv.hive.all_well')];
    font(r * 0.12, 650);
    const size = r * 0.12 * Math.min(1, (r * 1.45) / Math.max(...lines.map((v) => X.measureText(v).width)));
    font(size, 650);
    const width = X.measureText(lines[0]).width;
    X.fillStyle = `rgb(${COLOURS[site.state]})`;
    X.beginPath();
    X.arc(x - width / 2 - size * 0.3, y + r * 0.27 - size * 0.33, size * 0.3, 0, TAU);
    X.fill();
    lines.forEach((v, i) => text(v, x + (i ? 0 : size * 0.4), y + r * 0.27 + i * size * 1.35, size, SOFT[site.state], 650));
  };

  // Links between the site in the middle and the others, with their load.
  const links = (alpha) => {
    if (alpha <= 0) return;
    const { radius, places } = view.overview;
    const [mx, my] = places[0];
    const size = clamp(radius * 0.085, 9, 26);
    X.globalAlpha = alpha;
    sites.forEach((site, i) => {
      if (!site.load) return;
      const [x, y] = places[i];
      const length = Math.hypot(x - mx, y - my);   // on the edge of the site, on the side of the middle
      const [cx, cy] = [x + ((mx - x) / length) * radius * 0.905, y + ((my - y) / length) * radius * 0.905];
      const [dx, dy] = [((x - mx) / length) * radius * 0.2, ((y - my) / length) * radius * 0.2];
      X.strokeStyle = site.load.cut ? '#f87171' : '#7fe3ff';
      X.lineWidth = Math.max(3, radius * 0.033);
      X.lineCap = 'round';
      X.beginPath();
      X.moveTo(cx - dx, cy - dy);
      X.lineTo(cx + dx, cy + dy);
      X.stroke();
      font(size, 700);
      const width = X.measureText(site.load.text).width + size * 1.4;
      X.fillStyle = site.load.cut ? '#3a0d14' : '#0b1730';
      X.strokeStyle = site.load.cut ? 'rgba(248,113,113,.8)' : 'rgba(79,148,255,.6)';
      X.lineWidth = 1.2;
      X.beginPath();
      X.roundRect(cx - width / 2, cy - size * 0.96, width, size * 1.92, size * 0.96);
      X.fill();
      X.stroke();
      text(site.load.text, cx, cy + size * 0.35, size, site.load.cut ? '#fecaca' : '#cfe3ff');
    });
    X.globalAlpha = 1;
  };

  // ---- one picture, time seconds after the beginning of the round

  const draw = (time, L) => {
    const { W, H, unit, middle: [fx, fy], railY } = view;
    const { order, starts, lengths, seconds, end } = round;
    const ease = (v) => {
      const x = L ? clamp(v) : Number(v >= 0.5);
      return x < 0.5 ? 4 * x ** 3 : 1 - (2 - 2 * x) ** 3 / 2;
    };
    const together = 1 - ease((time - round.first) / 0.75) + ease((time - end + 0.35) / 0.9);   // 1: the sites side by side
    const open = 1 - together;
    const current = starts.reduce((k, s, i) => (time >= s && time < s + lengths[i] && (k < 0 || s > starts[k]) ? i : k), -1);
    const forward = starts.map((s, i) => (s === Infinity ? 0 : ease((time - s) / 0.72) * (1 - ease((time - s - lengths[i] + 0.52) / 0.52))));
    const bursts = starts.map((s) => time - s - GATHER);
    const shown = current >= 0 ? `${sites[current].id ?? ''}` : '';
    if (canvas.dataset.open !== shown) canvas.dataset.open = shown;
    const page = current >= 0 ? clamp(Math.floor(bursts[current] / seconds), 0, view.combs[current].pages.length - 1) : 0;
    if (canvas.dataset.page !== String(page + 1)) canvas.dataset.page = page + 1;
    if (canvas.dataset.level !== TV_EFFECTS[L]) canvas.dataset.level = TV_EFFECTS[L];

    X.setTransform(view.scale, 0, 0, view.scale, 0, 0);
    X.clearRect(0, 0, window.innerWidth, window.innerHeight);
    X.translate(view.left, view.top);
    X.textBaseline = 'alphabetic';
    main.style.opacity = String(1 - ease(open * 1.15));
    main.style.transform = open > 0 && L ? `scale(${mix(1, 0.965, ease(open))})` : '';

    if (open > 0.01) honeycomb(open, bursts, L);
    X.save();
    const u = current >= 0 ? bursts[current] : -1;
    if (L >= SPECTACULAR && u > 0) {   // the whole picture takes the blow
      const blow = 1 + 0.045 * Math.exp(-5.5 * u) * Math.cos(u * 13);
      X.translate(fx, fy);
      X.scale(blow, blow);
      X.translate(-fx, -fy);
    }
    const [gx, gy] = together > 0.5 ? [view.box.x, view.box.y] : [fx, fy];
    glow(gx, gy, W * 0.36, '56,189,248', 0.17);

    order.forEach((i) => {
      if (time < starts[i] || time >= starts[i] + lengths[i]) return;
      burst(i, time - starts[i], bursts[i], L);
      view.combs[i].pages.forEach((_, n) => switches(i, n, bursts[i] - n * seconds, L));
    });

    const slot = Math.min(62 * unit, (W * 0.9) / sites.length);
    const small = Math.min(25 * unit, slot * 0.42, view.overview.radius * 0.35);
    const line = [...order, ...sites.map((_, i) => i).filter((i) => !order.includes(i))];   // the ones that do not open at the end
    const pace = L >= DYNAMIC ? time : time / 2;
    sites.map((_, i) => i).sort((a, b) => forward[a] - forward[b]).forEach((i) => {
      const site = sites[i];
      const f = forward[i];
      const railX = W / 2 + (line.indexOf(i) - (sites.length - 1) / 2) * slot;
      const [ox, oy] = view.overview.places[i];
      const x = mix(mix(railX, ox, together), fx, f);
      const y = mix(mix(railY, oy, together), fy, f);
      const r = mix(mix(small, view.overview.radius * 0.94, together), view.combs[i].radius * 2.16, f);
      const turn = (f * Math.PI) / 6 + (L >= SPECTACULAR && current === i && f < 1 ? Math.sin(f * Math.PI) : 0);
      const colour = COLOURS[site.state];
      const large = clamp((r - small * 1.3) / (view.overview.radius * 0.7 - small * 1.3));   // 0: only its picture, 1: all its text
      const beat = L ? 0.5 + 0.5 * Math.cos((pace * TAU) / (site.state === 'critical' ? 1.6 : 3.2)) : 0.5;
      if (f > 0.02 && open > 0.5) {   // its place in the line, empty
        hexagon(railX, railY, small);
        X.strokeStyle = `rgba(${colour},${0.75 * f})`;
        X.lineWidth = 2;
        X.stroke();
      }
      const charge = L >= SPECTACULAR && i === current && u < 0 ? clamp((time - starts[i]) / GATHER) : 0;
      glow(x, y, r * (1.62 + charge), colour, { ok: 0.12, warning: 0.18 + 0.16 * beat, critical: 0.24 + 0.3 * beat }[site.state] + 0.45 * charge
        + (L >= DYNAMIC && i === current && u > 0 ? 0.4 * Math.exp(-2.5 * u) : 0));
      if (site.state === 'critical' && large > 0.5 && L >= DYNAMIC) {
        const k = (time % 1.6) / 1.6;
        hexagon(x, y, r * (1 + 0.16 * easeOut(k)), turn);
        X.strokeStyle = `rgba(${colour},${0.65 * (1 - k) * large})`;
        X.lineWidth = 3 * unit;
        X.stroke();
      }
      const image = picture('site', site.icon, site.state);
      tile(x, y, r * (1 + charge * 0.05 * Math.sin(time * 46)), turn, { state: site.state, strong: { ok: 0, warning: 0.25 * beat, critical: 0.35 + 0.5 * beat }[site.state],
        image: large > 0.05 ? image : null, imageAlpha: large, sheen: large > 0.5 && L >= DYNAMIC ? ((time + 3.6 * sites.length - i * 0.45) % 3.6) / 1.1 : -1,
        sway: L < DYNAMIC ? 0 : { critical: Math.sin((time * TAU) / 1.6) * 5, warning: Math.sin((time * TAU) / 3.2) * 4, ok: Math.sin((time * TAU) / 6 + i) * 2 }[site.state] });
      if (large < 1 && image) {
        X.globalAlpha = 1 - large;
        X.drawImage(image, x - r * 0.525, y - r * 0.525, r * 1.05, r * 1.05);
        X.globalAlpha = 1;
      }
      if (large > 0) {
        X.globalAlpha = large;
        siteText(site, x, y, r);
        X.globalAlpha = 1;
      }
    });
    links((together - 0.6) / 0.4);

    if (current >= 0 && open > 0.9) {   // time left before the next one
      const width = (sites.length - 1) * slot + 52 * unit;
      X.fillStyle = 'rgba(127,180,255,.18)';
      X.fillRect(W / 2 - width / 2, H - 2, width, 2);
      X.fillStyle = '#22d3ee';
      X.fillRect(W / 2 - width / 2, H - 2, width * clamp((time - starts[current]) / lengths[current]), 2);
      const { radius, pages } = view.combs[current];
      const dot = radius * 0.09;
      let x = fx - ((pages.length + 1) * dot + (pages.length - 1) * dot * 1.4 + dot) / 2;
      for (let i = 0; pages.length > 1 && i < pages.length; i += 1) {   // page shown, under the text of the site
        const long = i === page ? 3 * dot : dot;
        bar(x, fy + radius * 1.32, long, dot, i === page ? '#fff' : 'rgba(255,255,255,.4)');
        x += long + dot * 1.4;
      }
    }
    X.restore();
  };

  // ---- the pictures one after the other

  // Time between two pictures, checked every 3 s: the level goes down after two slow checks in a row.
  const gaps = { list: [], since: 0, slow: 0 };
  const watchSpeed = (now, before, L) => {
    const gap = now - before;
    if (!L || !before || gap > 1000) {   // still, or hidden for a while
      Object.assign(gaps, { list: [], since: now, slow: 0 });
      return;
    }
    gaps.list.push(gap);
    if (now - gaps.since < CHECK_MS) return;
    const middle = gaps.list.sort((a, b) => a - b)[Math.floor(gaps.list.length / 2)];
    gaps.slow = middle > SLOW_MS ? gaps.slow + 1 : 0;
    if (gaps.slow >= 2) {
      lowered += 1;
      gaps.slow = 0;
    }
    Object.assign(gaps, { list: [], since: now });
  };

  let drawnAt = 0;
  const frame = (now) => {
    const L = level();
    watchSpeed(now, last, L);
    last = now;
    if (L !== CALM || now - drawnAt >= CALM_FRAME_MS - 4) {
      drawnAt = now;
      let time = (now - round.began) / 1000;
      if (time >= round.end + TAIL) {
        begin(pref('tv_hive_seconds'));
        time = 0;
      }
      draw(Math.max(0, time), L);
    }
    if (L) request = requestAnimationFrame(frame);
    else timer = setTimeout(() => { request = requestAnimationFrame(frame); }, STILL_FRAME_MS);
  };
  const halt = () => {
    cancelAnimationFrame(request);
    clearTimeout(timer);
  };

  const resized = () => {
    if (sites.length) measure();
  };
  const observer = new ResizeObserver(resized);   // the red banner and the news take some of the height
  observer.observe(zone);
  observer.observe(mapBox);

  return {
    update(m) {
      const before = new Map(sites.map((s) => [s.id, s.state]));
      const places = sites.map((s) => s.id);
      const settings = JSON.stringify([m.frozen, pref('tv_hive_open'), pref('tv_hive_seconds'), pref('tv_hive_page')]);
      const same = canvas.dataset.settings === settings;
      canvas.dataset.settings = settings;
      frozen = m.frozen;
      sites = sitesOf(m);
      canvas.setAttribute('aria-label', sites.map((s) => `${s.name} : ${s.up} / ${s.total}${s.lines.length ? `, ${s.lines.join(', ')}` : ''}`).join(' ; '));
      measure();
      if (!view) return;
      const failed = before.size > 0 && sites.some((s) => s.state === 'critical' && before.get(s.id) !== 'critical');
      const moved = pagesShown() !== round?.pages || sites.length !== places.length || sites.some((s, i) => s.id !== places[i]);
      if (!round || !same || failed || moved || (!frozen && sites.some((s, i) => round.order.includes(i) !== opens(s)))) {
        begin(failed ? SOON : pref('tv_hive_seconds'));
      }
      halt();
      request = requestAnimationFrame(frame);
    },
    stop() {
      halt();
      observer.disconnect();
      canvas.remove();
      main.style.opacity = '';
      main.style.transform = '';
    },
  };
}
