// loop-follow.js - what the page « Suivi de la boucle » draws (3.3): the loop of loops.json, its way and its story
// (loop-details.json, every 5 minutes) and the close readings of its ports (loop-live.json, every 15 seconds) put together.
// micasama - GPL-3.0-or-later

import { loadOptional, forget, DataError } from './data.js';
import { loadLoops } from './loops.js';

export const FRESH = 90;   // seconds after which the close readings are no longer « live »

// The items of a document, [] when an older engine does not write it or when it cannot be read.
async function items(name) {
  try {
    const doc = await loadOptional(name);
    return doc && Array.isArray(doc.items) ? doc.items : [];
  } catch (error) {
    if (!(error instanceof DataError)) throw error;
    return [];
  }
}

export async function readLoop(id) {
  forget('loop_live');
  const [loops, ways, lives] = await Promise.all([loadLoops(), items('loop_details'), items('loop_live')]);
  const mine = (x) => x.id === id;
  return { doc: loops, loop: loops ? loops.loops.find(mine) || null : null, way: ways.find(mine) || null, live: lives.find(mine) || null };
}

const sum = (values) => {
  const known = values.filter((v) => v !== null && v !== undefined);
  return known.length ? known.reduce((a, b) => a + b, 0) : null;
};

// {received, sent} of an end of a link in one reading ({port_id: port}), the members of an aggregate together.
function endAt(end, ports) {
  const read = end.port_ids.map((i) => ports.get(i)).filter(Boolean);
  return { received: sum(read.map((p) => p.received_per_second)), sent: sum(read.map((p) => p.sent_per_second)) };
}

// What a link carries: from the switch nearer to the port up to the other one; in a ring, the stronger of the two directions.
function carried([a, b], ring) {
  const up = a.received ?? b.sent;
  return ring ? [up, b.received ?? a.sent].reduce((m, v) => (v === null || (m !== null && m >= v) ? m : v), null) : up;
}

const byPort = (reading) => new Map(reading.ports.map((p) => [p.port_id, p]));

// The same thing told by the event log of LibreNMS and by the close readings, a few minutes apart: once is enough.
function story(way, live) {
  const near = live ? live.events : [];
  const log = (way ? way.events : []).filter((e) => !near.some((n) => n.kind === e.kind && n.port && n.port === e.port && Math.abs(n.at - e.at) < 600));
  return [...log.map((e) => ({ ...e, exact: ['port_up', 'port_down', 'switch_up', 'switch_down'].includes(e.kind) })), ...near.map((e) => ({ ...e, exact: true }))].sort((a, b) => b.at - a.at);
}

// isLive: whether the close readings are going on (the view knows when it saw the last one).
export function follow({ loop, way, live }, isLive) {
  const ring = Boolean(way && way.kind === 'ring');
  const calm = Boolean(live && live.calm_since && live.state !== 'running');
  const from = live && live.readings.length ? live.readings[0].at : Infinity;
  const readings = [...(way ? way.readings.filter((r) => r.at < from) : []), ...(live ? live.readings : [])].sort((a, b) => a.at - b.at);
  // the last value of each port: that of the close readings when they are recent, else that of LibreNMS
  const last = new Map();
  const recent = live && live.readings.length && (isLive || calm) ? live.readings : (way ? way.readings : []);
  recent.slice(-1).forEach((r) => byPort(r).forEach((p, i) => last.set(i, p)));
  const off = new Set((live && (isLive || calm) ? live.ports : []).filter((p) => p.status === 'down').map((p) => p.port_id));
  const answers = new Map((live && isLive ? live.switches : []).map((s) => [s.device_id, s.answers]));
  const links = (way ? way.links : []).map((x, i) => {
    const ends = x.ends.map((e) => {
      const now = endAt(e, last);
      const down = e.port_ids.length > 0 && e.port_ids.every((p) => off.has(p));
      return { ...e, received: down ? 0 : now.received ?? (calm ? null : e.received_per_second), sent: down ? 0 : now.sent ?? (calm ? null : e.sent_per_second), off: down };
    });
    return { ...x, ends, rate: carried(ends, ring), cut: way.cut === i };
  });
  const own = last.get(loop.port_id);
  const portOff = Boolean(loop.port_id && off.has(loop.port_id));
  return {
    loop, way, live, ring, links, isLive,
    over: loop.state === 'ended' || calm,
    endedAt: live && live.calm_since ? live.calm_since : loop.ended_at,
    portOff,
    received: portOff ? 0 : own && own.received_per_second !== null ? own.received_per_second : loop.broadcast_per_second,
    sent: portOff ? 0 : own ? own.sent_per_second : null,
    peak: Math.max(loop.peak_broadcast_per_second || 0, ...(live ? live.readings : []).flatMap((r) => r.ports.filter((p) => p.port_id === loop.port_id).map((p) => p.received_per_second || 0))),
    switches: (way ? way.switches : [{ device_id: loop.device_id, switch: loop.switch, location: '', answers: !loop.reading_lost, cpu_percent: null }])
      .map((s) => ({ ...s, answers: answers.has(s.device_id) ? answers.get(s.device_id) : s.answers })),
    spread: way ? way.spread : [],
    spreadCount: way ? way.spread_count : 0,
    events: story(way, live),
    series: series(loop, way, readings, ring),
  };
}

// Lines of the chart: the port the storm comes in by, then what each link carries; for a ring, its links, the one to
// unplug first.
function series(loop, way, readings, ring) {
  const lines = [];
  const line = (name, main, value) => {
    const points = readings.map((r) => ({ t: r.at, value: value(byPort(r)) })).filter((p) => p.value !== null && p.value !== undefined);
    if (points.length) lines.push({ name, main, points });
  };
  if (!ring && loop.port_id) line(loop.port, true, (ports) => ports.get(loop.port_id)?.received_per_second);
  (way ? way.links : []).forEach((x, i) => line(x.ends.map((e) => e.port || '?').join(' ↔ '), ring && i === way.cut, (ports) => carried(x.ends.map((e) => endAt(e, ports)), ring)));
  return lines;
}
