// catalogue-models.js - a box for chassis.js from the ports the NetBox catalogue gives (`catalogue` of the documents firewalls and
// equipment): a fallback for the models without drawing. The catalogue does not say where the ports are: they are drawn in its order.
// micasama - GPL-3.0-or-later

import { widthNeeded } from './chassis.js';

export const CATALOGUE = 'netbox';   // id of the model, as kept in the choices of the reader

// « ge-0/0/0 … ge-0/0/15 » -> « 0 … 15 »: what changes from one port to the next, short enough to be written over it
function short(names) {
  let same = 0;
  while (names.length > 1 && names.every((n) => n[same] !== undefined && n[same] === names[0][same])) same += 1;
  while (same > 0 && /\d/.test(names[0][same - 1])) same -= 1;
  return names.map((n) => (n.length <= 4 && names.length === 1 ? n : n.slice(same).slice(-6)));
}

function parts(sockets) {
  return sockets.flatMap(({ kind, names }) => {
    if (kind === 'mgmt') return [['mgmt', names], ['gap', 8]];
    const labels = short(names);
    return [kind === 'rj45' ? ['rj45', names.length, { rows: names.length > 8 ? 2 : 1, names: labels }] : ['cages', names.length, { kind, names: labels }]];
  });
}

const made = new Map();   // one object by model: the two boxes of a pair are the same model

export function catalogueModel(box) {
  if (!box.catalogue || !box.catalogue.sockets.length) return null;
  const { model, units, supplies, sockets } = box.catalogue;
  const key = `${box.brand}|${JSON.stringify(box.catalogue)}`;
  if (!made.has(key)) {
    const form = units >= 2 ? '2u' : units > 0 ? '1u' : 'desktop';
    const front = [['logo'], ['gap', 20], ...parts(sockets)];
    const rear = form === 'desktop' ? [['grille', 240], ['right'], ['power']]
      : [['grille', 300], ...(supplies ? [['right'], ['psu', supplies, { narrow: true }]] : [])];
    made.set(key, {
      id: CATALOGUE, source: CATALOGUE, brand: box.brand, name: model, form, front, rear, w: Math.max(form === 'desktop' ? 460 : 960, widthNeeded(front, form)),
      ifs: sockets.filter((s) => s.kind !== 'mgmt').flatMap((s) => s.names),
    });
  }
  return made.get(key);
}
