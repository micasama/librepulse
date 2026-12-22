// map-bundles.js - the links of the map, those of one aggregate between the same two devices together as one line.
// micasama - GPL-3.0-or-later

// Same line: same two devices and same aggregate, taken at the same end whatever the side the link was read from.
function keyOf(l) {
  const [first, second] = l.a.node < l.b.node ? [l.a, l.b] : [l.b, l.a];
  const whole = first.aggregate || second.aggregate;
  return whole ? `${first.node}§${second.node}§${whole.port_id}` : null;
}

// Each line is a link of links.json with `links` (what it stands for), `cables` and `cables_up`. Together: the speeds
// add up, one active cable keeps the line up, and the busiest cable gives the load.
export function bundles(links) {
  const lines = [];
  const known = new Map();
  links.forEach((l) => {
    const key = keyOf(l);
    if (key && known.has(key)) known.get(key).links.push(l);
    else {
      const line = { ...l, links: [l] };
      lines.push(line);
      if (key) known.set(key, line);
    }
  });
  return lines.map((line) => {
    const { links: parts } = line;
    const up = parts.filter((l) => l.oper_status === 'up');
    if (parts.length === 1) {
      // a link read on the aggregate itself (spanning tree): its cables are the ports of the aggregate
      const whole = [line.a, line.b].map((e) => (e.aggregate && e.aggregate.port_id === e.port_id ? e.aggregate.ports_up : 0));
      const cables = Math.max(1, ...whole);
      return { ...line, cables, cables_up: cables };
    }
    return {
      ...line,
      cables: parts.length,
      cables_up: up.length,
      speed_bps: up.reduce((sum, l) => sum + l.speed_bps, 0),
      oper_status: up.length ? 'up' : line.oper_status,
      utilisation_percent: Math.max(...parts.map((l) => l.utilisation_percent || 0)),
      has_errors: parts.some((l) => l.has_errors),
      outages_24h: parts.reduce((sum, l) => sum + l.outages_24h, 0),
      deduced: parts.every((l) => l.deduced),
      sources: [...new Set(parts.flatMap((l) => l.sources || []))],
    };
  });
}
