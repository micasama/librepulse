// map-layout.js - where the switches go on the map of the links: one zone per entity, no two switches on top of each
// other. In a zone, the most connected switch is in the middle and the others spread on its left and right, one column
// per hop (tidy tree); the zones are then placed in rows, the arrangement with the shortest links between them wins.
// Pure functions, no DOM: the same documents always give the same map.
// micasama - GPL-3.0-or-later

export const BOX_HEIGHT = 28;
const ROW = 47;            // from one switch to the next: the box, and the badge of its access points hanging below
const COLUMN_GAP = 52;     // room for the links between two columns
const ZONE_PADDING = 20;
const ZONE_TITLE = 26;
const ZONE_GAP = 34;
const ASPECT = 2;          // width / height the whole map tends to
const MAX_PERMUTED = 6;    // zones: every order is tried up to here (720)

export const boxWidth = (node) => Math.max(60, node.name.length * 7.2 + 26) + (node.firewall ? 22 : 0);   // a firewall has its picture before its name

function adjacency(ids, links) {
  const next = new Map([...ids].map((id) => [id, new Set()]));
  links.forEach((l) => {
    if (l.a.node === l.b.node || !next.has(l.a.node) || !next.has(l.b.node)) return;
    next.get(l.a.node).add(l.b.node);
    next.get(l.b.node).add(l.a.node);
  });
  return next;
}

// Tree from the most connected switch of each connected group: [{ id, children }], largest group first.
function trees(nodes, next) {
  const name = new Map(nodes.map((n) => [n.id, n.name]));
  const byDegree = (a, b) => next.get(b).size - next.get(a).size || name.get(a).localeCompare(name.get(b));
  const placed = new Set();
  const roots = [];
  nodes.map((n) => n.id).sort(byDegree).forEach((id) => {
    if (placed.has(id)) return;
    placed.add(id);
    const root = { id, children: [] };
    for (let level = [root]; level.length;) {
      const following = [];
      level.forEach((t) => [...next.get(t.id)].filter((i) => !placed.has(i)).sort(byDegree).forEach((i) => {
        placed.add(i);
        const child = { id: i, children: [] };
        t.children.push(child);
        following.push(child);
      }));
      level = following;
    }
    roots.push(root);
  });
  const size = (t) => 1 + t.children.reduce((s, c) => s + size(c), 0);
  return roots.sort((a, b) => size(b) - size(a));
}

const leaves = (t) => (t.children.length ? t.children.reduce((s, c) => s + leaves(c), 0) : 1);

// One side of a tree: `direction` 1 to the right, -1 to the left. Each parent is level with the middle of its children.
function spread(children, direction, width, rootWidth, out) {
  const columns = [];
  const measure = (list, depth) => list.forEach((t) => {
    columns[depth] = Math.max(columns[depth] || 0, width(t.id));
    measure(t.children, depth + 1);
  });
  measure(children, 0);
  const edges = [];
  columns.reduce((x, w, i) => {
    edges[i] = x + COLUMN_GAP;
    return edges[i] + w;
  }, rootWidth / 2);
  let row = 0;
  const place = (t, depth) => {
    const rows = t.children.map((c) => place(c, depth + 1));
    const y = rows.length ? (rows[0] + rows[rows.length - 1]) / 2 : (row += 1) - 1;
    out.set(t.id, { x: direction * (edges[depth] + width(t.id) / 2), y: y * ROW });
    return y;
  };
  children.forEach((t) => place(t, 0));
  const shift = ((row - 1) * ROW) / 2;
  const move = (t) => {
    out.get(t.id).y -= shift;
    t.children.forEach(move);
  };
  children.forEach(move);
}

function placeTree(root, width) {
  const out = new Map([[root.id, { x: 0, y: 0 }]]);
  const sides = [[], []];
  const load = [0, 0];
  [...root.children].sort((a, b) => leaves(b) - leaves(a)).forEach((t) => {
    const side = load[0] <= load[1] ? 0 : 1;
    sides[side].push(t);
    load[side] += leaves(t);
  });
  spread(sides[0], 1, width, width(root.id), out);
  spread(sides[1], -1, width, width(root.id), out);
  return out;
}

function bounds(places, width) {
  const all = [...places];
  return {
    x0: Math.min(...all.map(([id, p]) => p.x - width(id) / 2)),
    x1: Math.max(...all.map(([id, p]) => p.x + width(id) / 2)),
    y0: Math.min(...all.map(([, p]) => p.y)) - BOX_HEIGHT / 2,
    y1: Math.max(...all.map(([, p]) => p.y)) - BOX_HEIGHT / 2 + ROW,
  };
}

// Rows of blocks { w, h } no wider than `limit`, each row centred: [{ x, y }] (top left corners) and the overall size.
function shelves(blocks, limit, gap) {
  const rows = [];
  blocks.forEach((b) => {
    const row = rows[rows.length - 1];
    if (row && row.w + gap + b.w <= limit) {
      row.items.push(b);
      row.w += gap + b.w;
      row.h = Math.max(row.h, b.h);
    } else rows.push({ items: [b], w: b.w, h: b.h });
  });
  const w = Math.max(...rows.map((r) => r.w));
  const corner = new Map();
  let y = 0;
  rows.forEach((r) => {
    let x = (w - r.w) / 2;
    r.items.forEach((b) => {
      corner.set(b, { x, y: y + (r.h - b.h) / 2 });
      x += b.w + gap;
    });
    y += r.h + gap;
  });
  return { corner, w, h: y - gap };
}

const area = (s) => Math.max(s.w, s.h * ASPECT) ** 2;

function limits(blocks, gap) {
  const widest = Math.max(...blocks.map((b) => b.w));
  const total = blocks.reduce((s, b) => s + b.w + gap, 0);
  return [...Array(9).keys()].map((i) => widest + ((total - widest) * i) / 8);
}

const smallest = (blocks, gap) => limits(blocks, gap).map((limit) => shelves(blocks, limit, gap))
  .reduce((best, s) => (area(s) < area(best) ? s : best));

function zone(entity, nodes, links, width) {
  const next = adjacency(nodes.map((n) => n.id), links);
  const blocks = trees(nodes, next).map((root) => {
    const places = placeTree(root, width);
    const b = bounds(places, width);
    return { places, b, w: b.x1 - b.x0, h: b.y1 - b.y0 };
  });
  const packed = smallest(blocks, COLUMN_GAP / 2);
  const places = new Map();
  blocks.forEach((block) => {
    const c = packed.corner.get(block);
    block.places.forEach((p, id) => places.set(id, {
      x: p.x - block.b.x0 + c.x + ZONE_PADDING,
      y: p.y - block.b.y0 + c.y + ZONE_PADDING + ZONE_TITLE,
    }));
  });
  return { entity, places, w: packed.w + 2 * ZONE_PADDING, h: packed.h + 2 * ZONE_PADDING + ZONE_TITLE - (ROW - BOX_HEIGHT) / 2 };
}

function* permutations(list) {
  if (list.length < 2) yield list;
  else {
    for (let i = 0; i < list.length; i += 1) {
      for (const rest of permutations([...list.slice(0, i), ...list.slice(i + 1)])) yield [list[i], ...rest];
    }
  }
}

function arrange(zones, links) {
  const zoneOf = new Map(zones.flatMap((z) => [...z.places.keys()].map((id) => [id, z])));
  const between = links.map((l) => [l.a.node, l.b.node]).filter(([a, b]) => zoneOf.has(a) && zoneOf.has(b) && zoneOf.get(a) !== zoneOf.get(b));
  const orders = zones.length <= MAX_PERMUTED ? permutations(zones) : [zones, [...zones].sort((a, b) => b.h - a.h)];
  let best = null;
  for (const order of orders) {
    for (const limit of limits(order, ZONE_GAP)) {
      const s = shelves(order, limit, ZONE_GAP);
      const length = between.reduce((sum, [a, b]) => {
        const at = (id) => {
          const c = s.corner.get(zoneOf.get(id));
          const p = zoneOf.get(id).places.get(id);
          return [c.x + p.x, c.y + p.y];
        };
        const [xa, ya] = at(a);
        const [xb, yb] = at(b);
        return sum + Math.hypot(xa - xb, ya - yb);
      }, 0);
      const cost = Math.sqrt(area(s)) + (between.length ? length / between.length : 0);
      if (!best || cost < best.cost - 1e-6) best = { cost, corner: s.corner };
    }
  }
  return best.corner;
}

// { positions: { id: { x, y } }, zones: [{ entity, x, y, w, h, count }] }. `saved`: { id: [x, y] } placed by hand.
// A device that is not a followed switch goes to the zone of the first switch it is linked to.
export function layout(nodes, links, entities, saved = {}) {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const width = (id) => boxWidth(byId.get(id));
  const entityOf = new Map(nodes.filter((n) => !n.external).map((n) => [n.id, n.entity]));
  links.forEach((l) => [[l.a.node, l.b.node], [l.b.node, l.a.node]].forEach(([x, y]) => {
    if (byId.has(x) && byId.get(x).external && !entityOf.has(x) && byId.has(y) && !byId.get(y).external) entityOf.set(x, byId.get(y).entity);
  }));
  const groups = new Map(entities.map((e) => [e, []]));
  nodes.forEach((n) => {
    const e = entityOf.get(n.id) || '';
    if (!groups.has(e)) groups.set(e, []);
    groups.get(e).push(n);
  });
  const zones = [...groups].filter(([, list]) => list.length).map(([e, list]) => zone(e, list, links, width));
  if (!zones.length) return { positions: {}, zones: [] };
  const corner = arrange(zones, links);
  const positions = {};
  const drawn = zones.map((z) => {
    const c = corner.get(z);
    z.places.forEach((p, id) => {
      const kept = saved[id];
      positions[id] = Array.isArray(kept) && kept.length === 2 ? { x: Number(kept[0]), y: Number(kept[1]) } : { x: c.x + p.x, y: c.y + p.y };
    });
    return { entity: z.entity, x: c.x, y: c.y, w: z.w, h: z.h, count: z.places.size };
  });
  return { positions, zones: drawn };
}

// Middle of a path of linkPath(), where the number of cables of an aggregate is written.
export function linkMiddle(d) {
  const n = d.match(/-?[\d.]+/g).map(Number);
  return [0, 1].map((i) => (n[i] + 3 * n[i + 2] + 3 * n[i + 4] + n[i + 6]) / 8);
}

// Curve between two boxes: from side to side when they are in different columns, else from top to bottom. `shift` keeps
// parallel links (aggregates) apart.
export function linkPath(A, B, widthA, widthB, shift) {
  const [L, R, wl, wr] = A.x <= B.x ? [A, B, widthA, widthB] : [B, A, widthB, widthA];
  const x1 = L.x + wl / 2;
  const x2 = R.x - wr / 2;
  const f = (v) => v.toFixed(1);
  if (x2 - x1 > 12) {
    const bend = Math.min(90, (x2 - x1) / 2);
    return `M${f(x1)},${f(L.y + shift)} C${f(x1 + bend)},${f(L.y + shift)} ${f(x2 - bend)},${f(R.y + shift)} ${f(x2)},${f(R.y + shift)}`;
  }
  const [T, D] = A.y <= B.y ? [A, B] : [B, A];
  const y1 = T.y + BOX_HEIGHT / 2;
  const y2 = D.y - BOX_HEIGHT / 2;
  const bend = Math.max(10, Math.min(70, (y2 - y1) / 2));
  return `M${f(T.x + shift)},${f(y1)} C${f(T.x + shift)},${f(y1 + bend)} ${f(D.x + shift)},${f(y2 - bend)} ${f(D.x + shift)},${f(y2)}`;
}
