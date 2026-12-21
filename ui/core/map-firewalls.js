// map-firewalls.js - firewalls (firewalls.json) added to the document of the map (links.json): one node per pair, in the
// zone of the switch that carries most of its links, and one line per switch whatever the number of redundant cables.
// Pure functions, no DOM.
// micasama - GPL-3.0-or-later

export const firewallName = (firewall) => firewall.name || firewall.members.map((m) => m.name || m.addresses[0] || m.macs[0]).find(Boolean) || '';

function linesOf(firewall, node, switches) {
  const lines = new Map();
  firewall.members.flatMap((box) => box.links).filter((l) => switches.has(l.switch.device_id)).forEach((l) => {
    const line = lines.get(l.switch.device_id) || {
      a: { node, port: '', port_id: null }, b: { node: switches.get(l.switch.device_id).id, port: '', port_id: null }, ports: [],
      speed_bps: 0, oper_status: 'down', utilisation_percent: null, has_errors: false, outages_24h: 0, deduced: false, firewall: true, indirect: true,
    };
    line.ports.push(l.port);
    line.b.port = line.ports.join(', ');
    line.speed_bps = Math.max(line.speed_bps, l.speed_bps || 0);
    if (l.oper_status === 'up') line.oper_status = 'up';
    if (l.direct) line.indirect = false;   // dotted when the firewall is only seen through another device
    lines.set(l.switch.device_id, line);
  });
  return [...lines.values()].sort((x, y) => y.ports.length - x.ports.length);
}

// The firewalls that no followed switch sees are not on the map. A firewall LLDP announces was there as « another device »:
// its own node takes its place.
export function withFirewalls(doc, firewalls) {
  const switches = new Map(doc.nodes.filter((n) => !n.external).map((n) => [n.device_id, n]));
  const nodes = [];
  const links = [];
  firewalls.forEach((firewall) => {
    const id = `firewall:${firewall.id}`;
    const lines = linesOf(firewall, id, switches);
    if (!lines.length) return;
    const { members } = firewall;
    nodes.push({
      id, device_id: null, name: firewallName(firewall), model: members.map((m) => m.model).find(Boolean) || '', firewall, external: false, access_points: null, lost_neighbours: 0,
      entity: doc.nodes.find((n) => n.id === lines[0].b.node).entity, unknown: members.every((m) => m.reachable === null), reachable: members.every((m) => m.reachable !== false),
      health_critical: members.some((m) => m.alerts.some((a) => a.state === 'critical')) || Boolean(firewall.pair && firewall.pair.sync === 'degraded'),
    });
    links.push(...lines);
  });
  const drawn = new Set(nodes.flatMap((n) => n.firewall.members.map((m) => m.device_id)).filter(Boolean));
  const replaced = new Set(doc.nodes.filter((n) => n.external && drawn.has(n.device_id)).map((n) => n.id));
  return {
    ...doc,
    nodes: [...doc.nodes.filter((n) => !replaced.has(n.id)), ...nodes],
    links: [...doc.links.filter((l) => !replaced.has(l.a.node) && !replaced.has(l.b.node)), ...links],
  };
}
