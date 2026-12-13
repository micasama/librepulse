// 14-tableau-de-bord.js - Supervision Réseau - tableau de bord : widgets
// micasama - licence GPL-3.0-or-later - réalisé avec assistance IA, à relire avant mise en production
// Fichiers chargés dans l'ordre de leur numéro par la page (supervision.html) ; ils partagent la même portée globale.

// ---------------- tableau de bord de l'accueil : widgets ajoutés par le menu, déplaçables, personnalisables (couleurs
// jusqu'au cadre). Configuration dans les réglages (ce navigateur ; commune à tous par Paramètres › Enregistrement).
const WIDGETS = {
  trafic: { nom: 'Volume de données', ic: 'charge',
    desc: 'Débit total qui transite sur les switchs : en direct, sur 6 h, 24 h ou 7 jours, avec le pic et le volume transféré.',
    defaut: () => ({ largeur: 'pleine', hauteur: 'm', titre: '', options: { periode: '24h', mesure: 'acces', entite: '', mode: 'sens' }, couleurs: {}, opacite: 100 }) },
};
const WG_LARGEURS = { tiers: ['Un tiers', 2], moitie: ['La moitié', 3], 'deux-tiers': ['Deux tiers', 4], pleine: ['Toute la largeur', 6] };
const WG_HAUTEURS = { s: ['Petite', 170], m: ['Moyenne', 260], l: ['Grande', 400] };
const WG_PERIODES = { '6h': ['6 h', 6 * 3600], '24h': ['24 h', 86400], '7j': ['7 jours', 7 * 86400] };
const WG_COULEURS = { recu: ['Reçu', '#22D3EE'], emis: ['Émis', '#A78BFA'], total: ['Total', '#4F8CFF'], titre: ['Titre', ''], texte: ['Texte et axes', ''],
  grille: ['Quadrillage', ''], fond: ['Fond du cadre', ''], bord: ['Bordure du cadre', ''] };
const WG_PALETTE = ['#4F8CFF', '#22D3EE', '#A78BFA', '#F59E0B', '#34D399', '#F472B6', '#FB7185', '#FACC15', '#60A5FA', '#2DD4BF'];
const couleurSure = v => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : '';
function widgetSur(w, i) {                      // une configuration lue (navigateur, serveur) : seules les valeurs connues sont gardées
  if (!w || typeof w !== 'object' || !WIDGETS[w.type]) return null;
  const d = WIDGETS[w.type].defaut(), o = typeof w.options === 'object' && w.options ? w.options : {};
  const c = {}; Object.keys(WG_COULEURS).forEach(k => { const v = couleurSure((w.couleurs || {})[k]); if (v) c[k] = v; });
  return { id: /^w[0-9a-z]{1,12}$/.test(w.id) ? w.id : 'w' + (i + 1), type: w.type,
    largeur: WG_LARGEURS[w.largeur] ? w.largeur : d.largeur, hauteur: WG_HAUTEURS[w.hauteur] ? w.hauteur : d.hauteur,
    titre: texteSur(w.titre || '', 60), couleurs: c, opacite: Number.isFinite(+w.opacite) ? Math.max(0, Math.min(100, Math.round(+w.opacite))) : 100,
    options: { periode: WG_PERIODES[o.periode] ? o.periode : d.options.periode, mesure: o.mesure === 'tous' ? 'tous' : 'acces',
      entite: texteSur(o.entite || '', 60), mode: ['sens', 'total', 'entites'].includes(o.mode) ? o.mode : d.options.mode } };
}
function widgetsListe() {
  const v = PARAM.val.widgets;
  if (!Array.isArray(v)) return [{ id: 'w1', type: 'trafic', ...WIDGETS.trafic.defaut() }];      // par défaut : le volume de données
  const ids = new Set();
  return v.slice(0, 20).map(widgetSur).filter(w => w && !ids.has(w.id) && ids.add(w.id));
}
function widgetsEnregistrer(L) { PARAM.local.widgets = L; paramCalcul(); paramEcrire(); }
let TRAFIC = null, WG_TAILLE = null;
async function widgetsDessiner() {
  const zone = document.getElementById('widgets'); if (!zone) return;
  try { const r = await fetch(`donnees/trafic.json?t=${Date.now()}`, { cache:'no-store' }); TRAFIC = r.ok ? await r.json() : null; } catch (e) { TRAFIC = null; }
  const L = widgetsListe();
  document.getElementById('tb_nb').textContent = L.length ? `${L.length} widget${L.length > 1 ? 's' : ''}` : '';
  zone.innerHTML = L.length ? L.map(widgetCadre).join('') :
    '<div class="wg-vide">Aucun widget. « Ajouter un widget » en propose : le premier montre le volume de données qui transite sur le réseau.</div>';
  L.forEach(w => widgetRemplir(w));
  widgetsBrancher();
  if (!WG_TAILLE && window.ResizeObserver) {    // largeur changée : graphes redessinés à la bonne taille
    let t = null, l0 = zone.clientWidth;
    WG_TAILLE = new ResizeObserver(() => { if (Math.abs(zone.clientWidth - l0) < 8) return; l0 = zone.clientWidth;
      clearTimeout(t); t = setTimeout(() => widgetsListe().forEach(widgetRemplir), 150); });
    WG_TAILLE.observe(zone);
  }
}
function widgetStyle(w) {
  const c = w.couleurs, st = [];
  if (c.fond) st.push(`--wg-fond:color-mix(in srgb, ${c.fond} ${w.opacite}%, transparent)`); else if (w.opacite < 100) st.push(`--wg-fond:color-mix(in srgb, var(--carte) ${w.opacite}%, transparent)`);
  if (c.bord) st.push(`--wg-bord:${c.bord}`); if (c.titre) st.push(`--wg-titre:${c.titre}`); if (c.texte) st.push(`--wg-texte:${c.texte}`);
  if (c.grille) st.push(`--wg-grille:${c.grille}`);
  return st.join(';');
}
function widgetCadre(w) {
  const W = WIDGETS[w.type];
  return `<article class="wg wg-${w.largeur}" data-id="${w.id}" draggable="true" style="${widgetStyle(w)}">
    <div class="wg-tete"><span class="wg-poignee" title="Glisser pour déplacer">${icone('grip', 16)}</span>
      <span class="wg-ic">${icone(W.ic, 16)}</span><h3>${esc(w.titre || W.nom)}</h3><div class="wg-chiffres"></div>
      <div class="wg-periodes">${Object.entries(WG_PERIODES).map(([k, [t]]) => `<button type="button" data-p="${k}" class="${w.options.periode === k ? 'actif' : ''}">${t}</button>`).join('')}</div>
      <button type="button" class="wg-btn" data-a="perso" title="Personnaliser : données, taille, couleurs">${icone('reglage', 15)}</button>
      <button type="button" class="wg-btn" data-a="retirer" title="Retirer ce widget du tableau de bord">×</button></div>
    <div class="wg-corps" style="height:${WG_HAUTEURS[w.hauteur][1]}px"></div><div class="wg-pied"></div></article>`;
}
function traficSeries(w) {                       // séries du widget « Volume de données » : [{nom, couleur, v:[[t, bit/s]]}]
  const P = (TRAFIC && TRAFIC.points) || [], o = w.options, fin = Date.now() / 1000, debut = fin - WG_PERIODES[o.periode][1];
  const pts = P.filter(p => p[0] >= debut), acc = o.mesure === 'acces', c = w.couleurs;
  const val = (p, sens) => {                     // sens : 0 reçu, 1 émis
    if (o.entite) { const v = (p[5] || {})[o.entite]; return v ? +v[(acc ? 0 : 2) + sens] || 0 : 0; }
    return +p[(acc ? 3 : 1) + sens] || 0;
  };
  if (o.mode === 'entites') {
    const E = ordreSites(INDEX ? INDEX.sites : []).filter(e => pts.some(p => (p[5] || {})[e]));
    return E.map((e, i) => ({ nom: e, couleur: WG_PALETTE[i % WG_PALETTE.length], v: pts.map(p => { const v = (p[5] || {})[e] || [0, 0, 0, 0]; return [p[0], (+v[acc ? 0 : 2] || 0) + (+v[acc ? 1 : 3] || 0)]; }) }));
  }
  if (o.mode === 'total') return [{ nom: 'Total', couleur: c.total || WG_COULEURS.total[1], v: pts.map(p => [p[0], val(p, 0) + val(p, 1)]), aire: true }];
  return [{ nom: 'Reçu', couleur: c.recu || WG_COULEURS.recu[1], v: pts.map(p => [p[0], val(p, 0)]), aire: true },
          { nom: 'Émis', couleur: c.emis || WG_COULEURS.emis[1], v: pts.map(p => [p[0], val(p, 1)]), aire: true }];
}
const octets = o => { const u = ['o', 'Ko', 'Mo', 'Go', 'To', 'Po']; let i = 0; while (o >= 1000 && i < 5) { o /= 1000; i++; } return (o >= 100 ? o.toFixed(0) : o.toFixed(1)).replace('.', ',') + ' ' + u[i]; };
function widgetRemplir(w) {
  const art = document.querySelector(`.wg[data-id="${w.id}"]`); if (!art) return;
  const corps = art.querySelector('.wg-corps'), chif = art.querySelector('.wg-chiffres'), pied = art.querySelector('.wg-pied');
  const S = traficSeries(w), n = S.length ? S[0].v.length : 0;
  const portee = (w.options.mesure === 'acces' ? 'ports d\'accès (sans les liaisons entre équipements)' : 'tous les ports (ce qui traverse plusieurs switchs compte plusieurs fois)') +
    (w.options.entite ? ' · ' + w.options.entite : ' · toutes les entités');
  pied.textContent = portee;
  if (n < 2) {
    chif.innerHTML = '';
    corps.innerHTML = `<div class="wg-attente">${icone('charge', 22)}<span>Historique en cours de constitution : un point à chaque collecte (toutes les 5 minutes).<br>` +
      `${n ? 'Premier tracé au prochain passage.' : 'Premier point au prochain passage.'}${(TRAFIC && TRAFIC.points || []).length > n ? ' Choisir une période plus longue pour voir les points déjà relevés.' : ''}</span></div>`;
    return;
  }
  // chiffres : maintenant, pic, volume transféré sur la période (débit × durée)
  const tot = S[0].v.map((p, i) => [p[0], S.reduce((a, s) => a + (s.v[i] ? s.v[i][1] : 0), 0)]);
  const der = tot[tot.length - 1], pic = tot.reduce((a, p) => p[1] > a[1] ? p : a, tot[0]);
  let vol = 0; for (let i = 1; i < tot.length; i++) { const dt = Math.min(tot[i][0] - tot[i - 1][0], 900); vol += (tot[i][1] + tot[i - 1][1]) / 2 * dt / 8; }
  const hm = t => new Date(t * 1000).toLocaleString('fr-FR', w.options.periode === '7j' ? { weekday:'short', hour:'2-digit', minute:'2-digit' } : { hour:'2-digit', minute:'2-digit' });
  const quand = t => { const d = new Date(t * 1000), j = new Date(); const h = d.toLocaleTimeString('fr-FR', { hour:'2-digit', minute:'2-digit' });
    if (d.toDateString() === j.toDateString()) return h; j.setDate(j.getDate() - 1); return (d.toDateString() === j.toDateString() ? 'hier ' : d.toLocaleDateString('fr-FR', { weekday:'short' }) + ' ') + h; };
  chif.innerHTML = `<span title="Dernier relevé (${quand(der[0])})"><small>maintenant</small><b>${debit(der[1])}</b></span><span title="Débit le plus haut de la période"><small>pic ${quand(pic[0])}</small><b>${debit(pic[1])}</b></span>` +
    `<span title="Données transférées sur la période (débit × durée)"><small>volume ${WG_PERIODES[w.options.periode][0]}</small><b>${octets(vol)}</b></span>`;
  // graphe SVG
  const lw = Math.max(260, corps.clientWidth), lh = WG_HAUTEURS[w.hauteur][1], g = { l: 70, r: 12, t: 10, b: 24 };
  const t0 = Date.now() / 1000 - WG_PERIODES[w.options.periode][1], t1 = Date.now() / 1000;
  const vmax = Math.max(1, ...S.flatMap(s => s.v.map(p => p[1])));
  const pas = Math.pow(10, Math.floor(Math.log10(vmax))), ymax = Math.ceil(vmax / pas * 1.1) * pas;
  const X = t => g.l + (t - t0) / (t1 - t0) * (lw - g.l - g.r), Y = v => lh - g.b - v / ymax * (lh - g.t - g.b);
  const segs = v => { const R = []; let cur = []; v.forEach((p, i) => { if (i && p[0] - v[i - 1][0] > 900) { R.push(cur); cur = []; } cur.push(p); }); R.push(cur); return R.filter(x => x.length); };
  let svg = `<svg width="${lw}" height="${lh}" viewBox="0 0 ${lw} ${lh}" class="wg-svg"><defs>${S.map((s, i) => `<linearGradient id="dg_${w.id}_${i}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${s.couleur}" stop-opacity=".38"/><stop offset="1" stop-color="${s.couleur}" stop-opacity=".02"/></linearGradient>`).join('')}</defs>`;
  for (let k = 0; k <= 4; k++) { const v = ymax * k / 4, y = Y(v); svg += `<line x1="${g.l}" x2="${lw - g.r}" y1="${y}" y2="${y}" class="wg-grille"/><text x="${g.l - 8}" y="${y + 4}" text-anchor="end" class="wg-axe">${debit(v)}</text>`; }
  const nbx = Math.max(2, Math.min(8, Math.floor((lw - g.l) / 110)));
  for (let k = 0; k <= nbx; k++) { const t = t0 + (t1 - t0) * k / nbx; svg += `<text x="${X(t)}" y="${lh - 6}" text-anchor="${k === 0 ? 'start' : k === nbx ? 'end' : 'middle'}" class="wg-axe">${hm(t)}</text>`; }
  S.forEach((s, i) => segs(s.v).forEach(sg => {
    const ligne = sg.map((p, j) => `${j ? 'L' : 'M'}${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join('');
    if (s.aire) svg += `<path d="${ligne}L${X(sg[sg.length - 1][0]).toFixed(1)},${Y(0)}L${X(sg[0][0]).toFixed(1)},${Y(0)}Z" fill="url(#dg_${w.id}_${i})"/>`;
    svg += `<path d="${ligne}" fill="none" stroke="${s.couleur}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
  }));
  svg += `<line class="wg-curseur" y1="${g.t}" y2="${lh - g.b}" x1="-10" x2="-10"/>${S.map((s, i) => `<circle class="wg-point" data-s="${i}" r="4" cx="-10" cy="-10" fill="${s.couleur}"/>`).join('')}</svg>`;
  corps.innerHTML = svg + `<div class="wg-legende">${S.map(s => `<span><i style="background:${s.couleur}"></i>${esc(s.nom)}</span>`).join('')}</div><div class="wg-bulle"></div>`;
  const el = corps.querySelector('svg'), bulle = corps.querySelector('.wg-bulle'), cur = el.querySelector('.wg-curseur');
  el.addEventListener('mousemove', e => {
    const r = el.getBoundingClientRect(), x = e.clientX - r.left, t = t0 + (x - g.l) / (lw - g.l - g.r) * (t1 - t0);
    let j = 0, best = Infinity; S[0].v.forEach((p, i) => { const d = Math.abs(p[0] - t); if (d < best) { best = d; j = i; } });
    const tj = S[0].v[j][0], xj = X(tj);
    cur.setAttribute('x1', xj); cur.setAttribute('x2', xj);
    el.querySelectorAll('.wg-point').forEach(c => { const s = S[+c.dataset.s].v[j]; c.setAttribute('cx', xj); c.setAttribute('cy', s ? Y(s[1]) : -10); });
    bulle.innerHTML = `<b>${new Date(tj * 1000).toLocaleString('fr-FR', { weekday:'short', day:'2-digit', month:'2-digit', hour:'2-digit', minute:'2-digit' })}</b>` +
      S.map(s => `<div><i style="background:${s.couleur}"></i>${esc(s.nom)} <b>${debit(s.v[j] ? s.v[j][1] : 0)}</b></div>`).join('') +
      (S.length > 1 ? `<div class="wg-bulle-tot">Total <b>${debit(S.reduce((a, s) => a + (s.v[j] ? s.v[j][1] : 0), 0))}</b></div>` : '');
    bulle.style.display = 'block';
    const bw = bulle.offsetWidth; bulle.style.left = Math.min(Math.max(xj + 14, 0), lw - bw - 4) - (xj + 14 + bw > lw ? bw + 28 : 0) + 'px'; bulle.style.top = '8px';
  });
  el.addEventListener('mouseleave', () => { bulle.style.display = 'none'; cur.setAttribute('x1', -10); cur.setAttribute('x2', -10); el.querySelectorAll('.wg-point').forEach(c => c.setAttribute('cy', -10)); });
}
function widgetModifier(id, f) {                 // applique f à la configuration du widget, enregistre, redessine ce widget
  const L = widgetsListe(), w = L.find(x => x.id === id); if (!w) return;
  f(w); widgetsEnregistrer(L);
  const art = document.querySelector(`.wg[data-id="${id}"]`);
  if (art) { art.outerHTML = widgetCadre(widgetSur(w)); widgetRemplir(widgetSur(w)); widgetsBrancher(); }
}
let WG_GLISSE = null, WG_PRISE = false;
document.addEventListener('pointerdown', e => { WG_PRISE = !!(e.target.closest && e.target.closest('.wg-poignee')); }, true);
function widgetsBrancher() {
  const zone = document.getElementById('widgets');
  zone.querySelectorAll('.wg').forEach(art => {
    const id = art.dataset.id;
    art.querySelectorAll('.wg-periodes button').forEach(b => b.onclick = () => widgetModifier(id, w => { w.options.periode = b.dataset.p; }));
    art.querySelector('[data-a="perso"]').onclick = () => widgetPerso(id);
    const ret = art.querySelector('[data-a="retirer"]');
    ret.onclick = () => {                         // deux clics : pas de retrait par erreur
      if (!ret.classList.contains('confirme')) { ret.classList.add('confirme'); ret.textContent = 'Retirer ?'; setTimeout(() => { if (ret.isConnected) { ret.classList.remove('confirme'); ret.textContent = '×'; } }, 3500); return; }
      widgetsEnregistrer(widgetsListe().filter(w => w.id !== id)); widgetsDessiner();
    };
  });
  if (zone.dataset.dnd) return;
  zone.dataset.dnd = '1';
  zone.addEventListener('dragstart', e => {       // on déplace le widget par sa poignée (le reste du cadre garde la sélection de texte)
    const a = e.target.closest && e.target.closest('.wg'); if (!a) return;
    if (!WG_PRISE) { e.preventDefault(); return; }    // seulement par la poignée
    WG_GLISSE = a; e.dataTransfer.effectAllowed = 'move';
    try { e.dataTransfer.setData('text/plain', ''); e.dataTransfer.setDragImage(a, 20, 20); } catch (err) { /* rien */ }
    setTimeout(() => a.classList.add('glisse'), 0); });
  zone.addEventListener('dragover', e => {
    if (!WG_GLISSE) return; e.preventDefault();
    let c = e.target.closest('.wg');
    if (!c) {                                     // entre deux cadres (ou coin arrondi) : le cadre le plus proche du pointeur
      let d0 = Infinity;
      zone.querySelectorAll('.wg').forEach(x => { const r = x.getBoundingClientRect(), dx = Math.max(r.left - e.clientX, 0, e.clientX - r.right), dy = Math.max(r.top - e.clientY, 0, e.clientY - r.bottom), d = dx + dy;
        if (d < d0) { d0 = d; c = x; } });
    }
    if (!c || c === WG_GLISSE) return;
    const r = c.getBoundingClientRect(), apres = e.clientY > r.bottom - r.height / 4 || (e.clientY > r.top + r.height / 4 && e.clientX > r.left + r.width / 2);
    zone.insertBefore(WG_GLISSE, apres ? c.nextSibling : c);
  });
  const fin = () => { if (!WG_GLISSE) return; WG_GLISSE.classList.remove('glisse'); WG_GLISSE = null;
    const ordre = [...zone.querySelectorAll('.wg')].map(a => a.dataset.id), L = widgetsListe();
    widgetsEnregistrer(ordre.map(i => L.find(w => w.id === i)).filter(Boolean)); };
  zone.addEventListener('drop', e => { if (WG_GLISSE) { e.preventDefault(); fin(); } });
  zone.addEventListener('dragend', fin);
}
function widgetMenu() {
  const m = document.getElementById('tb_menu');
  if (!m.hidden) { m.hidden = true; return; }
  m.innerHTML = Object.entries(WIDGETS).map(([k, W]) => `<button type="button" class="tb-choix" data-t="${k}"><span class="wg-ic">${icone(W.ic, 18)}</span><span><b>${esc(W.nom)}</b><small>${esc(W.desc)}</small></span><span class="tb-plus">Ajouter</span></button>`).join('') +
    '<div class="tb-bientot">D\'autres widgets viendront s\'ajouter à cette liste.</div>';
  m.hidden = false;
  m.querySelectorAll('[data-t]').forEach(b => b.onclick = () => {
    const L = widgetsListe(); let n = L.length + 1; while (L.some(w => w.id === 'w' + n)) n++;
    L.push({ id: 'w' + n, type: b.dataset.t, ...WIDGETS[b.dataset.t].defaut() });
    widgetsEnregistrer(L); m.hidden = true; widgetsDessiner().then(() => { const a = document.querySelector(`.wg[data-id="w${n}"]`); if (a) { a.scrollIntoView({ behavior:'smooth', block:'center' }); a.classList.add('pop'); } });
  });
}
function widgetPerso(id) {
  const d = document.getElementById('d_widget'), w = widgetsListe().find(x => x.id === id); if (!w) return;
  const $ = s => d.querySelector(s), ents = INDEX ? ordreSites(INDEX.sites) : [];
  $('#wg_titre').value = w.titre; $('#wg_titre').placeholder = WIDGETS[w.type].nom;
  $('#wg_largeur').innerHTML = Object.entries(WG_LARGEURS).map(([k, [t]]) => `<option value="${k}"${w.largeur === k ? ' selected' : ''}>${t}</option>`).join('');
  $('#wg_hauteur').innerHTML = Object.entries(WG_HAUTEURS).map(([k, [t]]) => `<option value="${k}"${w.hauteur === k ? ' selected' : ''}>${t}</option>`).join('');
  $('#wg_entite').innerHTML = '<option value="">Toutes les entités</option>' + ents.map(e => `<option${w.options.entite === e ? ' selected' : ''}>${esc(e)}</option>`).join('');
  $('#wg_mesure').value = w.options.mesure; $('#wg_mode').value = w.options.mode; $('#wg_periode').value = w.options.periode;
  $('#wg_couleurs').innerHTML = Object.entries(WG_COULEURS).map(([k, [t, def]]) => `<label class="wg-coul"><input type="color" data-c="${k}" value="${w.couleurs[k] || def || (k === 'fond' ? '#111827' : k === 'bord' ? '#334155' : k === 'grille' ? '#334155' : '#e5eaf3')}">` +
    `<span>${t}${w.couleurs[k] ? '' : ' <small>(thème)</small>'}</span></label>`).join('');
  $('#wg_opacite').value = w.opacite; $('#wg_opacite_v').textContent = w.opacite + ' %';
  const maj = f => widgetModifier(id, f);
  $('#wg_titre').oninput = e => maj(x => { x.titre = texteSur(e.target.value, 60); });
  $('#wg_largeur').onchange = e => maj(x => { x.largeur = e.target.value; });
  $('#wg_hauteur').onchange = e => maj(x => { x.hauteur = e.target.value; });
  $('#wg_entite').onchange = e => maj(x => { x.options.entite = e.target.value; });
  $('#wg_mesure').onchange = e => maj(x => { x.options.mesure = e.target.value; });
  $('#wg_mode').onchange = e => maj(x => { x.options.mode = e.target.value; });
  $('#wg_periode').onchange = e => maj(x => { x.options.periode = e.target.value; });
  $('#wg_opacite').oninput = e => { $('#wg_opacite_v').textContent = e.target.value + ' %'; maj(x => { x.opacite = +e.target.value; }); };
  d.querySelectorAll('[data-c]').forEach(c => c.oninput = () => { c.nextElementSibling.querySelector('small')?.remove(); maj(x => { x.couleurs[c.dataset.c] = c.value; }); });
  $('#wg_raz').onclick = () => { maj(x => { x.couleurs = {}; x.opacite = 100; }); widgetPerso(id); };
  if (!d.open) d.showModal();
}
document.getElementById('tb_ajouter').addEventListener('click', e => { e.stopPropagation(); widgetMenu(); });
document.addEventListener('click', e => { const m = document.getElementById('tb_menu'); if (!m.hidden && !e.target.closest('#tb_menu')) m.hidden = true; });
