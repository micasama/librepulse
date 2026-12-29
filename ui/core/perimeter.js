// perimeter.js - documents of the home page reduced to the entities its dashboard shows (3.2). A comfort for the eyes,
// not an access right: the other pages, the search and the red band of the loops keep the whole network.
// micasama - GPL-3.0-or-later

const FIELDS = ['access_in_bps', 'access_out_bps', 'all_in_bps', 'all_out_bps'];

// entities: ids chosen ('' for the switches of no entity); empty, or none left in the network: everything.
export function perimeter(entities, switchesDoc) {
  const known = new Set(switchesDoc.entities.map((e) => e.id));
  const placeOf = (s) => (known.has(s.entity) ? s.entity : '');
  const switches = switchesDoc.switches.filter((s) => entities.includes(placeOf(s)));
  if (!switches.length) return { limited: false, switches: (doc) => doc, loops: (doc) => doc, endpoints: (doc) => doc, links: (doc) => doc, traffic: (doc) => doc };
  const ids = new Set(switches.map((s) => s.device_id));
  const kept = switchesDoc.entities.filter((e) => entities.includes(e.id));
  const sum = (name) => switches.reduce((n, s) => n + (s.access_points ? s.access_points[name] || 0 : 0), 0);
  return {
    limited: true,
    switches: (doc) => ({ ...doc, switches, entities: kept, access_points: doc.access_points && { ...doc.access_points, total: sum('total'), offline: sum('offline') } }),
    loops: (doc) => doc && { ...doc, loops: doc.loops.filter((x) => ids.has(x.device_id)), transit: doc.transit.filter((x) => ids.has(x.device_id)),
      spanning_tree: (doc.spanning_tree || []).filter((x) => ids.has(x.root_device_id)) },
    endpoints: (doc) => doc && { ...doc, items: doc.items.filter((d) => d.switch && ids.has(d.switch.device_id)) },
    links: (doc) => {   // a link is shown as soon as one end is here
      if (!doc) return doc;
      const here = new Set(doc.nodes.filter((n) => ids.has(n.device_id)).map((n) => n.id));
      return { ...doc, links: doc.links.filter((l) => here.has(l.a.node) || here.has(l.b.node)) };
    },
    traffic: (doc) => doc && { ...doc, points: doc.points.map((p) => {
      const by = Object.fromEntries(Object.entries(p.by_entity || {}).filter(([id]) => entities.includes(id)));
      const total = (field) => Object.values(by).reduce((n, x) => n + (Number(x[field]) || 0), 0);
      return { ...p, ...Object.fromEntries(FIELDS.map((f) => [f, total(f)])), by_entity: by };
    }) },
  };
}
