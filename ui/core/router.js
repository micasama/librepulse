// router.js - views addressed by the hash of the page (#/switch/2?port=63), so that every view can be bookmarked
// and the page needs no server-side routing (the same files work standalone and inside a LibreNMS plugin).
// micasama - GPL-3.0-or-later

// An address cut or typed by hand (« %, %C3 ») is read as it is: the view answers « not found », nothing breaks.
function decoded(part) {
  try {
    return decodeURIComponent(part);
  } catch (error) {
    if (error instanceof URIError) return part;
    throw error;
  }
}

export function parseHash(hash = window.location.hash) {
  const text = hash.replace(/^#\/?/, '');
  const [path, queryText = ''] = text.split('?');
  const parts = path.split('/').filter(Boolean).map(decoded);
  return { parts, query: new URLSearchParams(queryText) };
}

export function link(parts, query = {}) {
  const path = parts.map((p) => encodeURIComponent(String(p))).join('/');
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== null && value !== undefined && value !== '') params.set(key, String(value));
  }
  const q = params.toString();
  return `#/${path}${q ? `?${q}` : ''}`;
}

export function go(parts, query) {
  window.location.hash = link(parts, query);
}

// Changes the query of the current view without adding to the history (filters, search box).
export function replaceQuery(query) {
  const { parts } = parseHash();
  window.history.replaceState(null, '', link(parts, query));
}
