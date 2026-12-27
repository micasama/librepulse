// written.js - what an administrator wrote by hand on a device (corrections.json): name, location, brand and model, where SNMP
// gives nothing or a wrong value. It takes the place of the value of the engine in every document the page reads, as soon as it
// is saved. The value of the engine stays under `found`, for the dialog that changes it.
// micasama - GPL-3.0-or-later

const isObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

function put(target, values) {
  const found = {};
  Object.entries(values).forEach(([key, value]) => {
    // an access point has its switch under « location »: not a text to replace
    if (typeof value !== 'string' || !value || !(key in target) || isObject(target[key])) return;
    found[key] = target[key];
    target[key] = value;
  });
  if (Object.keys(found).length) target.found = found;
}

export function written(doc, { devices = {}, followed = {} }) {
  if (!Object.keys(followed).length && !Object.keys(devices).length) return doc;
  const walk = (value) => {
    if (Array.isArray(value)) value.forEach(walk);
    else if (isObject(value)) {
      Object.values(value).forEach(walk);
      const mine = followed[value.device_id];
      if (isObject(mine)) {
        // the brand of a firewall is a code the page draws it from: it is chosen on its own page
        const { brand, model, ...rest } = mine;
        put(value, doc.document === 'firewalls' ? rest : { brand, model, ...rest });
        // no key of the document for these
        if (doc.document === 'access_points') Object.assign(value, { place: mine.location || '', brand: mine.brand || '', model: mine.model || '' });
        if (doc.document === 'firewalls') value.place = mine.location || '';
      }
    }
  };
  if (Object.keys(followed).length) walk(doc);
  if (doc.document === 'endpoints') {
    doc.items.forEach((d) => {
      const mine = devices[d.mac];
      if (!isObject(mine)) return;
      put(d, { name: mine.name, vendor: mine.brand });
      d.place = mine.location || '';
    });
  }
  return doc;
}
