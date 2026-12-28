// tv-model.js - what the layouts of the TV mode show, computed from the documents of the data contract: sites,
// switches offline, load between sites, traffic, events of the last 24 hours. No drawing here.
// micasama - GPL-3.0-or-later

import { t } from '../core/i18n.js';
import { duration } from '../core/format.js';
import { isIgnored } from '../core/choices.js';
import { offline as isOffline, pointTotals } from '../core/alerts.js';
import { outageToWatch } from './faceplate.js';

const NEW_OFFLINE_S = 60 * 60;        // a switch offline for less than this is « new »: banner
const FROZEN_S = 15 * 60;             // no run of the engine for longer than this: the data is frozen
const DAY_S = 86400;
const RETURNS_KEY = 'librepulse.tv.returns';   // switches back online seen by this screen: the contract does not keep them
export const HOT = 70;                // a link is loaded from 70 % (same threshold as the « Top 5 » widget)
const COLOURS = ['#3b82f6', '#a855f7', '#22d3ee', '#ec4899', '#f97316', '#6366f1', '#14b8a6', '#eab308'];

const now = () => Date.now() / 1000;
export const offline = (sw) => !sw.reachable && !isIgnored(sw);
// { total, up, down } of the network or of a site → switches that do not answer and that nobody waits for
export const ignoredCount = (group) => group.total - group.up - group.down.length;
export const since = (sw) => sw.last_polled_at || null;   // last successful reading: the switch went offline after it
export const ago = (unix) => duration(Math.max(60, Math.round(now() - unix)));

function sitesOf(doc) {
  const known = new Set(doc.entities.map((e) => e.id));
  const list = doc.entities.map((e) => ({ id: e.id, name: e.name, switches: doc.switches.filter((sw) => sw.entity === e.id) }));
  list.push({ id: null, name: t('home.other_entity'), switches: doc.switches.filter((sw) => !known.has(sw.entity)) });
  return list.filter((s) => s.switches.length).map((s, i) => ({ ...s, colour: COLOURS[i % COLOURS.length],
    up: s.switches.filter((sw) => sw.reachable).length, total: s.switches.length, down: s.switches.filter(offline) }));
}

// Links between two groups of nodes, together: { a, b, count, up, load (the busiest), cut (none is up) }.
function between(links, groupOf) {
  const pairs = new Map();
  if (!links) return [];
  const groups = new Map(links.nodes.filter((n) => !n.external).map((n) => [n.id, groupOf(n)]));
  links.links.forEach((l) => {
    const ends = [groups.get(l.a.node), groups.get(l.b.node)];
    if (ends.includes(undefined) || ends[0] === ends[1]) return;
    const [a, b] = ends.sort((x, y) => String(x).localeCompare(String(y)));
    const key = JSON.stringify([a, b]);
    const pair = pairs.get(key) || { a, b, count: 0, up: 0, load: 0, cut: false };
    pair.count += 1;
    if (l.oper_status === 'up') {
      pair.up += 1;
      pair.load = Math.max(pair.load, l.utilisation_percent || 0);
    }
    pair.cut = pair.up === 0;
    pairs.set(key, pair);
  });
  return [...pairs.values()].sort((x, y) => y.cut - x.cut || y.load - x.load);
}

// The network as a centre and what hangs around it: the sites, or the switches when there is only one site.
const MAX_AROUND = 16;
function network(sites, links) {
  const bySite = sites.length > 1;
  const ids = new Set(sites.map((s) => s.id));
  const pairs = between(links, bySite ? (n) => (ids.has(n.entity) ? n.entity : null) : (n) => n.device_id);
  const degree = (id) => pairs.filter((p) => p.a === id || p.b === id).reduce((n, p) => n + p.count, 0);
  let nodes = bySite ? sites : sites.flatMap((s) => s.switches.map((sw) => ({ id: sw.device_id, name: sw.name, colour: COLOURS[0], up: sw.reachable ? 1 : 0, total: 1, down: offline(sw) ? [sw] : [] })));
  nodes = nodes.map((n) => ({ ...n, degree: degree(n.id) }));
  const centre = nodes.reduce((a, b) => (!a || b.degree > a.degree ? b : a), null);
  const around = nodes.filter((n) => n !== centre);
  // too many to be read from afar: the ones offline first, then the most linked, in their usual order
  const kept = new Set([...around].sort((a, b) => b.down.length - a.down.length || b.degree - a.degree).slice(0, MAX_AROUND));
  const shown = around.filter((n) => kept.has(n));
  const drawn = new Set([centre, ...shown].filter(Boolean).map((n) => n.id));
  return { bySite, centre, around: shown, hidden: around.length - shown.length, all: { around, pairs }, pairs: pairs.filter((p) => drawn.has(p.a) && drawn.has(p.b)) };
}

// Traffic of the last 24 hours before the last point: [{ t, in, out }], of a site or of the whole network.
export function trafficOf(traffic, entity) {
  const points = traffic ? traffic.points : [];
  const last = points.length ? points[points.length - 1].t : 0;
  return points.filter((p) => p.t >= last - DAY_S).map((p) => {
    const v = entity === undefined ? p : (p.by_entity || {})[entity];
    return { t: p.t, in: v ? v.access_in_bps || 0 : 0, out: v ? v.access_out_bps || 0 : 0 };
  });
}

// ---- switches back online, seen by this screen while it is on

function readReturns() {
  try {
    const list = JSON.parse(window.localStorage.getItem(RETURNS_KEY) || '[]');
    return Array.isArray(list) ? list.filter((r) => r && typeof r.name === 'string' && Number.isFinite(r.at) && now() - r.at < DAY_S) : [];
  } catch (error) {
    if (error instanceof SyntaxError || error instanceof DOMException) return [];
    throw error;
  }
}

export function noteReturns(before, doc) {
  if (!before) return;
  const wasDown = new Set(before.switches.filter((sw) => !sw.reachable).map((sw) => sw.device_id));
  const back = doc.switches.filter((sw) => sw.reachable && wasDown.has(sw.device_id))
    .map((sw) => ({ device_id: sw.device_id, name: sw.name, entity: sw.entity, at: since(sw) || Math.round(now()) }));
  if (!back.length) return;
  try {
    window.localStorage.setItem(RETURNS_KEY, JSON.stringify([...back, ...readReturns()].slice(0, 100)));
  } catch (error) {
    if (!(error instanceof DOMException)) throw error;   // storage refused: the return is only not listed
  }
}

// What happened in the last 24 hours, the newest first: { at, kind, name, site, count }.
// kind: down, back (switch), link_down, link_back (watched port), ap_down (access point).
function events(doc, sites, accessPoints) {
  const names = new Map(sites.flatMap((s) => s.switches.map((sw) => [sw.device_id, s.name])));
  const out = readReturns().map((r) => ({ at: r.at, kind: 'back', name: r.name, site: names.get(r.device_id) || '' }));
  doc.switches.forEach((sw) => {
    const site = names.get(sw.device_id);
    if (offline(sw) && since(sw)) out.push({ at: since(sw), kind: 'down', name: sw.name, site });
    sw.findings.filter((f) => f.kind === 'outages' && f.last_outage_at && outageToWatch(f)).forEach((f) => out.push({
      at: f.last_outage_at, kind: f.oper_status === 'up' ? 'link_back' : 'link_down', name: `${sw.name} · ${f.port}`, site, count: f.outages_24h }));
  });
  (accessPoints ? accessPoints.items : []).filter((ap) => isOffline(ap) && ap.down_since).forEach((ap) => out.push({
    at: ap.down_since, kind: 'ap_down', name: ap.name, site: ap.location && ap.location.switch ? names.get(ap.location.switch.device_id) || '' : '' }));
  return out.filter((e) => now() - e.at < DAY_S).sort((a, b) => b.at - a.at);
}

export function model({ doc, links, traffic, accessPoints }) {
  const sites = sitesOf(doc);
  const siteNames = new Map(sites.flatMap((s) => s.switches.map((sw) => [sw.device_id, s.name])));
  const age = Math.max(0, now() - doc.generated_at);
  const down = doc.switches.filter(offline).sort((a, b) => (since(b) || 0) - (since(a) || 0));
  const frozen = age > FROZEN_S;
  return {
    doc, sites, traffic, down, frozen, age,
    siteName: (sw) => siteNames.get(sw.device_id) || '',
    up: doc.switches.filter((sw) => sw.reachable).length,
    total: doc.switches.length,
    // the newest switch offline for less than an hour
    alarm: frozen ? null : down.find((sw) => since(sw) && now() - since(sw) < NEW_OFFLINE_S) || null,
    ports: { up: doc.switches.reduce((n, sw) => n + sw.ports_up, 0), total: doc.switches.reduce((n, sw) => n + sw.ports_total, 0) },
    accessPoints: doc.access_points && doc.access_points.total ? pointTotals(doc.access_points, accessPoints) : null,
    network: network(sites, links),
    events: events(doc, sites, accessPoints),
  };
}
