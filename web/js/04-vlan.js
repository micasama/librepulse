// 04-vlan.js - Supervision Réseau - vue par VLAN
// micasama - licence GPL-3.0-or-later - réalisé avec assistance IA, à relire avant mise en production
// Fichiers chargés dans l'ordre de leur numéro par la page (supervision.html) ; ils partagent la même portée globale.

// ------------------------------------------------------------------ vue par VLAN (donnees/vlans.json, écrit par la collecte)
let VLANS = null;
async function vlansCharger() {
  if (VLANS) return VLANS;
  try { const r = await fetch(`donnees/vlans.json?t=${Date.now()}`, { cache:'no-store' }); VLANS = r.ok ? await r.json() : null; } catch (e) { VLANS = null; }
  return VLANS;
}
const lienVlan = v => { const m = String(v ?? '').match(/^(\d{1,4})(.*)$/); return m ? `<a href="?vlan=${m[1]}">${m[1]}</a>${esc(m[2])}` : esc(v); };
function vlanResume(num, x) {
  let acc = 0, act = 0, lia = 0, app = 0;
  x.m.forEach(([i, a, t]) => { const P = VLANS.switchs[i].p; acc += a.length; lia += t.length;
    a.forEach(id => { if (P[id][1] === 'up') act++; app += +P[id][4] || 0; }); });
  return { sw: x.m.length, acc, act, lia, app };
}
