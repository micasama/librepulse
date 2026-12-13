// 17-carte-liaisons.js - Supervision Réseau - carte des liaisons entre switchs (LLDP/CDP), vue ?carte=
// micasama - licence GPL-3.0-or-later - réalisé avec assistance IA, à relire avant mise en production
// Fichiers chargés dans l'ordre de leur numéro par la page (supervision.html) ; ils partagent la même portée globale.

// Données : donnees/liaisons.json (écrit par la collecte) — nœuds {f fichier, n nom, s entité, m modèle, j joignable, k santé,
// x autre équipement} et liens {a, pa, b, pb, v vitesse bit/s, e état, u charge %, r erreurs, c coupures 24 h}.
// Disposition : calcul par forces (liens = ressorts, switchs = répulsion, attraction vers le centre de leur entité),
// puis positions déplacées à la main gardées dans les réglages (cartePos), communes à tous par Paramètres › Enregistrement.
const CARTE = { d: null, pos: {}, vue: { x: 0, y: 0, k: 1 }, filtres: new Set(), autres: false, coupes: false, lie: false };
const CARTE_PALETTE = ['#818CF8', '#2DD4BF', '#F472B6', '#FBBF24', '#60A5FA', '#A78BFA', '#4ADE80', '#FB923C', '#22D3EE', '#F87171'];
const couleurLien = l => l.e !== 'up' ? '#94A3B8' : l.u >= 70 || l.r ? '#FB7185' : l.v >= 25e9 ? '#C084FC' : l.v >= 1e10 ? '#60A5FA' : l.v >= 1e9 ? '#4ADE80' : '#FB923C';
const epaisseurLien = l => l.v >= 25e9 ? 4.2 : l.v >= 1e10 ? 3.2 : l.v >= 1e9 ? 2 : 1.4;
const vitTexte = v => !v ? '?' : v >= 1e9 ? (v / 1e9) + ' Gb/s' : (v / 1e6) + ' Mb/s';
const idNoeud = n => n.f || ('ext:' + n.n);

async function vueCarte() {
  document.getElementById('vue_carte').style.display = ''; document.getElementById('retour').style.display = '';
  document.getElementById('titre').textContent = 'Carte des liaisons'; document.title = 'Carte des liaisons';
  document.getElementById('etat').innerHTML = '';
  if (!INDEX) { try { INDEX = await (await fetch(`donnees/index.json?t=${Date.now()}`, { cache:'no-store' })).json(); } catch (e) { /* ordre des entités */ } }
  try { const r = await fetch(`donnees/liaisons.json?t=${Date.now()}`, { cache:'no-store' }); CARTE.d = r.ok ? await r.json() : null; } catch (e) { CARTE.d = null; }
  if (!CARTE.d) { document.getElementById('carte_cadre').innerHTML = '<div class="carte"><span class="puce ko">Carte pas encore disponible : elle est écrite par la collecte (version 2.9.1 ou plus), au prochain passage (5 min au plus)</span></div>'; return; }
  document.getElementById('soustitre').textContent = `${CARTE.d.noeuds.filter(n => !n.x).length} switchs · ${CARTE.d.liens.length} liaisons · relevé du ${new Date(CARTE.d.genere).toLocaleString('fr-FR', { dateStyle:'short', timeStyle:'short' })}`;
  if (!CARTE.lie) carteBrancher();
  carteDisposer(false); carteDessiner(); carteCadrer();
}
function carteVisibles() {
  const D = CARTE.d, N = D.noeuds.filter(n => (CARTE.autres || !n.x) && (!CARTE.filtres.size || CARTE.filtres.has(n.s) || n.x));
  const ids = new Set(N.map(idNoeud));
  const L = D.liens.filter(l => ids.has(l.a) && ids.has(l.b) && (!CARTE.coupes || l.e !== 'up'));
  const avecLien = new Set(L.flatMap(l => [l.a, l.b]));
  return { N: N.filter(n => !n.x || avecLien.has(idNoeud(n))), L };
}
function carteDisposer(recalcul) {
  const D = CARTE.d, sites = ordreSites(INDEX ? INDEX.sites : [...new Set(D.noeuds.map(n => n.s).filter(Boolean))]);
  const memo = recalcul ? {} : (PARAM.val.cartePos || {}), P = {}, R = 420;
  const centre = s => { const i = Math.max(0, sites.indexOf(s)), a = i / Math.max(1, sites.length) * 2 * Math.PI; return [Math.cos(a) * R, Math.sin(a) * R]; };
  let graine = 7; const alea = () => (graine = (graine * 9301 + 49297) % 233280) / 233280;   // même disposition à chaque fois
  D.noeuds.forEach(n => { const id = idNoeud(n), m = memo[id];
    if (Array.isArray(m) && m.length === 2) P[id] = { x: +m[0], y: +m[1], fixe: true };
    else { const [cx, cy] = centre(n.s); P[id] = { x: cx + (alea() - .5) * 200, y: cy + (alea() - .5) * 200, fixe: false }; } });
  const ids = Object.keys(P), L = D.liens.filter(l => P[l.a] && P[l.b]);
  if (ids.some(i => !P[i].fixe)) for (let it = 0; it < 420; it++) {       // forces : simple et suffisant pour une centaine de switchs
    const f = {}; ids.forEach(i => { f[i] = [0, 0]; });
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
      const A = P[ids[i]], B = P[ids[j]]; let dx = A.x - B.x, dy = A.y - B.y, d2 = dx * dx + dy * dy || .01;
      if (d2 > 250000) continue; const k = 9000 / d2, d = Math.sqrt(d2);
      f[ids[i]][0] += dx / d * k; f[ids[i]][1] += dy / d * k; f[ids[j]][0] -= dx / d * k; f[ids[j]][1] -= dy / d * k; }
    L.forEach(l => { const A = P[l.a], B = P[l.b], dx = B.x - A.x, dy = B.y - A.y, d = Math.sqrt(dx * dx + dy * dy) || .01, k = (d - 130) * .02;
      f[l.a][0] += dx / d * k; f[l.a][1] += dy / d * k; f[l.b][0] -= dx / d * k; f[l.b][1] -= dy / d * k; });
    D.noeuds.forEach(n => { const id = idNoeud(n), [cx, cy] = centre(n.s); f[id][0] += (cx - P[id].x) * .012; f[id][1] += (cy - P[id].y) * .012; });
    const pas = 1 - it / 460;
    ids.forEach(i => { if (P[i].fixe) return; P[i].x += Math.max(-30, Math.min(30, f[i][0])) * pas; P[i].y += Math.max(-30, Math.min(30, f[i][1])) * pas; });
  }
  CARTE.pos = P;
}
function carteDessiner() {
  const { N, L } = carteVisibles(), P = CARTE.pos, D = CARTE.d;
  const sites = ordreSites(INDEX ? INDEX.sites : []), coulSite = s => CARTE_PALETTE[Math.max(0, sites.indexOf(s)) % CARTE_PALETTE.length];
  const parPaire = {};
  const liens = L.map(l => { const k = [l.a, l.b].sort().join('§'); parPaire[k] = (parPaire[k] || 0) + 1; return { l, rang: parPaire[k] - 1, k }; });
  const svgL = liens.map(({ l, rang, k }) => {
    const A = P[l.a], B = P[l.b], tot = parPaire[k], dec = (rang - (tot - 1) / 2) * 14;   // liens parallèles (agrégats) côte à côte
    const mx = (A.x + B.x) / 2, my = (A.y + B.y) / 2, dx = B.x - A.x, dy = B.y - A.y, d = Math.sqrt(dx * dx + dy * dy) || 1;
    const cx = mx - dy / d * dec * 2, cy = my + dx / d * dec * 2;
    return `<path class="ca-lien${l.e !== 'up' ? ' coupe' : ''}" data-l="${D.liens.indexOf(l)}" d="M${A.x.toFixed(1)},${A.y.toFixed(1)} Q${cx.toFixed(1)},${cy.toFixed(1)} ${B.x.toFixed(1)},${B.y.toFixed(1)}"
      stroke="${couleurLien(l)}" stroke-width="${epaisseurLien(l)}" fill="none"/>`; }).join('');
  const svgN = N.map(n => { const id = idNoeud(n), p = P[id], w = Math.max(60, n.n.length * 7.2 + 26), alerte = !n.j && !estIgnore({ fichier: n.f }) || n.k === 'ko';
    return `<g class="ca-noeud${n.x ? ' autre' : ''}${alerte ? ' alerte' : ''}" data-id="${esc(id)}" transform="translate(${p.x.toFixed(1)},${p.y.toFixed(1)})">
      <rect x="${-w / 2}" y="-14" width="${w}" height="28" rx="9" style="--c:${n.x ? '#94A3B8' : coulSite(n.s)}"/><circle cx="${-w / 2 + 11}" cy="0" r="4" class="${n.j ? 'ok' : 'ko'}"/>
      <text x="${-w / 2 + 21}" y="4">${esc(n.n)}</text>${n.w ? `<g class="ca-bornes${n.w[1] ? ' ko' : ''}" transform="translate(${w / 2 - 6},-14)"><rect x="-4" y="-9" width="${n.w[1] ? 44 : 30}" height="16" rx="8"/>
      <text x="${n.w[1] ? 18 : 11}" y="3">${n.w[0]}${n.w[1] ? ' · ' + n.w[1] + '✕' : ''}</text></g>` : ''}</g>`; }).join('');
  document.getElementById('carte_vue').innerHTML = `<g>${svgL}</g><g>${svgN}</g>`;
  const coupes = L.filter(l => l.e !== 'up').length, charge = L.filter(l => l.e === 'up' && (l.u >= 70 || l.r)).length, sansVoisins = N.filter(n => n.vp);
  document.getElementById('carte_stats').innerHTML = `<span class="puce neutre">${N.filter(n => !n.x).length} switchs</span><span class="puce neutre">${L.length} liaisons</span>` +
    (coupes ? `<span class="puce ko">${coupes} coupée${coupes > 1 ? 's' : ''}</span>` : '<span class="puce ok">aucune liaison coupée</span>') +
    (charge ? `<span class="puce av">${charge} chargée${charge > 1 ? 's' : ''} ou en erreur</span>` : '') +
    (sansVoisins.length ? `<span class="puce av" title="Lecture LLDP ratée par LibreNMS à la dernière découverte : leurs liaisons manquent jusqu'à la suivante">${sansVoisins.length} switch${sansVoisins.length > 1 ? 's' : ''} sans voisins : ${esc(sansVoisins.map(n => n.n).slice(0, 3).join(', '))}</span>` : '');
  document.getElementById('carte_entites').innerHTML = sites.map(s => `<button type="button" class="ca-ent${CARTE.filtres.has(s) ? ' actif' : ''}" data-s="${esc(s)}" style="--c:${coulSite(s)}"><i></i>${esc(s)}</button>`).join('');
  document.querySelectorAll('#carte_entites [data-s]').forEach(b => b.onclick = () => { CARTE.filtres.has(b.dataset.s) ? CARTE.filtres.delete(b.dataset.s) : CARTE.filtres.add(b.dataset.s); carteDessiner(); carteCadrer(); });
  carteAppliquerVue();
}
function carteAppliquerVue() { const v = CARTE.vue; document.getElementById('carte_vue').setAttribute('transform', `translate(${v.x},${v.y}) scale(${v.k})`); }
function carteCadrer() {
  const { N } = carteVisibles(), svg = document.getElementById('carte_svg'); if (!N.length) return;
  const xs = N.map(n => CARTE.pos[idNoeud(n)].x), ys = N.map(n => CARTE.pos[idNoeud(n)].y), W = svg.clientWidth || 1000, H = svg.clientHeight || 600;
  const x0 = Math.min(...xs) - 90, x1 = Math.max(...xs) + 90, y0 = Math.min(...ys) - 40, y1 = Math.max(...ys) + 40;
  const k = Math.min(2, W / (x1 - x0), H / (y1 - y0));
  CARTE.vue = { k, x: W / 2 - (x0 + x1) / 2 * k, y: H / 2 - (y0 + y1) / 2 * k }; carteAppliquerVue();
}
function carteBrancher() {
  CARTE.lie = true;
  const svg = document.getElementById('carte_svg'), bulle = document.getElementById('carte_bulle');
  let prise = null;                                  // { type: 'fond' | 'noeud', id, x0, y0, bouge }
  const point = e => { const r = svg.getBoundingClientRect(), v = CARTE.vue; return { x: (e.clientX - r.left - v.x) / v.k, y: (e.clientY - r.top - v.y) / v.k }; };
  svg.addEventListener('pointerdown', e => {
    const g = e.target.closest('.ca-noeud');
    prise = g ? { type: 'noeud', id: g.dataset.id, x0: e.clientX, y0: e.clientY, bouge: false } : { type: 'fond', x0: e.clientX, y0: e.clientY, vx: CARTE.vue.x, vy: CARTE.vue.y, bouge: false };
    svg.setPointerCapture(e.pointerId);
  });
  svg.addEventListener('pointermove', e => {
    if (!prise) {
      const l = e.target.closest('.ca-lien'), n = e.target.closest('.ca-noeud');
      if (l) { const x = CARTE.d.liens[+l.dataset.l], nom = id => (CARTE.d.noeuds.find(m => idNoeud(m) === id) || {}).n || id;
        bulle.innerHTML = `<b>${esc(nom(x.a))}</b> ${esc(x.pa)} ↔ <b>${esc(nom(x.b))}</b> ${esc(x.pb || '?')}<br>${vitTexte(x.v)} · ${x.e === 'up' ? 'actif' : '<b style="color:#FB7185">coupé</b>'}` +
          (x.e === 'up' ? ` · charge ${x.u} %` : '') + (x.r ? ' · <b style="color:#FB7185">erreurs</b>' : '') + (x.c ? ` · ${x.c} coupure${x.c > 1 ? 's' : ''} en 24 h` : '');
      } else if (n) { const m = CARTE.d.noeuds.find(k => idNoeud(k) === n.dataset.id) || {};
        const nb = CARTE.d.liens.filter(x => x.a === n.dataset.id || x.b === n.dataset.id).length;
        bulle.innerHTML = `<b>${esc(m.n)}</b>${m.m ? '<br>' + esc(m.m) : ''}${m.s ? '<br>' + esc(m.s) : ''}<br>${nb} liaison${nb > 1 ? 's' : ''}${!m.j ? ' · <b style="color:#FB7185">injoignable</b>' : ''}${m.w ? `<br>${m.w[0]} borne${m.w[0] > 1 ? 's' : ''} Wi-Fi${m.w[1] ? ` · <b style="color:#FBBF24">${m.w[1]} hors ligne</b>` : ' · toutes en ligne'}` : ''}${m.x ? '<br>autre équipement suivi par LibreNMS' : ''}`;
        svg.querySelectorAll('.ca-lien').forEach(p => { const x = CARTE.d.liens[+p.dataset.l]; p.classList.toggle('pale', x.a !== n.dataset.id && x.b !== n.dataset.id); });
      } else { bulle.style.display = 'none'; svg.querySelectorAll('.ca-lien.pale').forEach(p => p.classList.remove('pale')); return; }
      const r = document.getElementById('carte_cadre').getBoundingClientRect();
      bulle.style.display = 'block'; bulle.style.left = Math.min(e.clientX - r.left + 14, r.width - bulle.offsetWidth - 6) + 'px'; bulle.style.top = (e.clientY - r.top + 14) + 'px';
      return;
    }
    if (Math.abs(e.clientX - prise.x0) + Math.abs(e.clientY - prise.y0) > 4) prise.bouge = true;
    if (!prise.bouge) return;
    bulle.style.display = 'none';
    if (prise.type === 'fond') { CARTE.vue.x = prise.vx + e.clientX - prise.x0; CARTE.vue.y = prise.vy + e.clientY - prise.y0; carteAppliquerVue(); }
    else { const p = point(e); CARTE.pos[prise.id] = { x: p.x, y: p.y, fixe: true }; carteDessiner(); }
  });
  svg.addEventListener('pointerup', () => {
    if (!prise) return;
    if (prise.type === 'noeud') {
      if (!prise.bouge) { if (!prise.id.startsWith('ext:')) location.href = `?sw=${encodeURIComponent(prise.id)}`; }
      else { const memo = { ...(PARAM.val.cartePos || {}) }; memo[prise.id] = [Math.round(CARTE.pos[prise.id].x), Math.round(CARTE.pos[prise.id].y)]; paramChanger('cartePos', memo); }
    }
    prise = null;
  });
  svg.addEventListener('wheel', e => {
    e.preventDefault();
    const r = svg.getBoundingClientRect(), v = CARTE.vue, k = Math.max(.15, Math.min(4, v.k * (e.deltaY < 0 ? 1.15 : 1 / 1.15)));
    const mx = e.clientX - r.left, my = e.clientY - r.top;
    CARTE.vue = { k, x: mx - (mx - v.x) * k / v.k, y: my - (my - v.y) * k / v.k }; carteAppliquerVue();
  }, { passive: false });
  document.getElementById('carte_cadrer').onclick = carteCadrer;
  document.getElementById('carte_raz').onclick = () => { paramChanger('cartePos', {}); carteDisposer(true); carteDessiner(); carteCadrer(); };
  document.getElementById('carte_autres').onchange = e => { CARTE.autres = e.target.checked; carteDessiner(); carteCadrer(); };
  document.getElementById('carte_coupes').onchange = e => { CARTE.coupes = e.target.checked; carteDessiner(); };
  document.getElementById('carte_cherche').oninput = e => {
    const t = e.target.value.trim().toLowerCase();
    svg.querySelectorAll('.ca-noeud').forEach(g => { const n = CARTE.d.noeuds.find(m => idNoeud(m) === g.dataset.id) || {};
      const ok = !!t && [n.n, n.f, n.m].join(' ').toLowerCase().includes(t);
      g.classList.toggle('trouve', ok); g.classList.toggle('pale', !!t && !ok); });
  };
  window.addEventListener('resize', () => { if (param.has('carte')) carteCadrer(); });
}
