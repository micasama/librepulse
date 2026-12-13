// 03-accueil.js - Supervision Réseau - accueil : entités, grille des switchs, recherche
// micasama - licence GPL-3.0-or-later - réalisé avec assistance IA, à relire avant mise en production
// Fichiers chargés dans l'ordre de leur numéro par la page (supervision.html) ; ils partagent la même portée globale.

// ------------------------------------------------------------------ accueil
async function accueil() {
  document.getElementById('vue_accueil').style.display = ''; document.getElementById('retour').style.display = 'none';
  document.getElementById('titre').textContent = titreApp(); document.title = titreApp();
  try {
    const r = await fetch(`donnees/index.json?t=${Date.now()}`, { cache:'no-store' }); INDEX = await r.json();
    document.getElementById('soustitre').textContent = sousTitreApp(INDEX.switchs.length);
    etatAccueil();
    blocsAppliquer();
    await vignettesDessiner();                  // vignettes choisies et rangées (mode « Organiser »)
    grilleAccueil(); PREMIER = false;
    widgetsDessiner();
  } catch (e) { document.getElementById('sites').innerHTML = '<div class="carte"><span class="puce ko">Liste des switchs introuvable : lancer collecte_switchs.py --tous (ou attendre la première collecte, 5 min au plus)</span></div>'; }
}
function onde(el, e) {                 // effet d'onde à l'endroit du clic
  const r = el.getBoundingClientRect(), o = document.createElement('span'), d = Math.max(r.width, r.height) * 2.2;
  o.className = 'onde'; o.style.width = o.style.height = d + 'px';
  o.style.left = ((e.clientX || r.left + r.width / 2) - r.left) + 'px'; o.style.top = ((e.clientY || r.top + 30) - r.top) + 'px';
  el.appendChild(o); setTimeout(() => o.remove(), 700);
}
const OUVERTES = new Set();
function grilleAccueil() {
  const t = document.getElementById('recherche_sw').value.toLowerCase();
  const filtre = !!t || FILTRES.size > 0;
  let delai = 0;
  const blocs = ordreSites(INDEX.sites).map(site => {
    const tousSite = trierSwitchs(INDEX.switchs.filter(x => x.site === site));
    const L = tousSite.filter(x => (!t || [x.nom, x.ip, x.lieu, x.modele].join(' ').toLowerCase().includes(t)) &&
      (!FILTRES.has('pb') || x.erreurs || cpSurv(x).length || injoignable(x)) && (!FILTRES.has('ko') || !x.joignable));
    if (!L.length) return '';
    const ko = tousSite.filter(injoignable).length, err = tousSite.reduce((a, x) => a + x.erreurs, 0), cp = tousSite.reduce((a, x) => a + x.coupures, 0);
    const act = tousSite.reduce((a, x) => a + x.actifs, 0), tot = tousSite.reduce((a, x) => a + x.ports, 0), pc = tot ? Math.round(act / tot * 100) : 0;
    const nl = tousSite.reduce((a, x) => a + libresDe(x).length, 0), sv = tousSite.reduce((a, x) => a + cpSurv(x).length, 0);
    const pan = tousSite.filter(santeKo).length;
    const etat = ko || pan ? 'ko' : err ? 'ko' : sv ? 'av' : 'ok';
    const ouverte = OUVERTES.has(site) || filtre || MODE === 'sel';
    delai += .06;
    const cartes = L.map(x => {
      const p2 = x.ports ? Math.round(x.actifs / x.ports * 100) : 0;
      return `<a class="sw${MAC.choix.has(+x.id) ? ' choisi' : ''}" href="?sw=${encodeURIComponent(x.fichier)}" data-f="${esc(x.fichier)}" data-id="${+x.id || ''}">
        <div class="tete-sw"><svg class="poignee" width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><circle cx="9" cy="6" r="1.6"/><circle cx="15" cy="6" r="1.6"/><circle cx="9" cy="12" r="1.6"/><circle cx="15" cy="12" r="1.6"/><circle cx="9" cy="18" r="1.6"/><circle cx="15" cy="18" r="1.6"/></svg><span class="pt ${x.joignable ? 'ok' : 'ko'}"></span><span class="nom">${esc(x.nom)}</span><span class="fleche" style="color:var(--accent2)">→</span><i class="coche"></i></div>
        <div class="info" style="margin-top:4px">${esc(x.modele) || '&nbsp;'}</div><div class="info">${esc(x.ip)}${x.lieu ? ' · ' + esc(x.lieu) : ''}</div>
        <div class="mini"><i style="width:${p2}%"></i></div>
        <div class="bas" style="margin-top:7px"><span>${x.actifs}/${x.ports} ports actifs</span>${!x.joignable ? (estIgnore(x) ? '<span class="puce neutre" title="Alerte ignorée (switch de test)">injoignable · ignoré</span>' : '<span class="puce ko">injoignable</span>') : ''}
          ${santeKo(x) ? `<span class="puce ko" title="${esc((x.sk || []).filter(c => c[2] === 'ko').map(c => c[0] + ' : ' + c[1]).join(' · '))}">composant en panne</span>` : ''}${x.erreurs ? `<span class="puce ko">${x.erreurs} en erreur</span>` : ''}${puceCoupures(x)}${libresDe(x).length ? `<span class="puce libre" title="Ports inactifs depuis ${LIBRES()} jours ou plus">${libresDe(x).length} libre${libresDe(x).length > 1 ? 's' : ''}</span>` : ''}${macPuce(x.id)}</div></a>`;
    }).join('');
    return `<section class="entite etat-${etat}${ouverte ? ' ouverte' : ''}${PREMIER ? ' apparition' : ''}" data-site="${esc(site)}" style="animation-delay:${delai}s">
      <i class="entite-filigrane" aria-hidden="true">${icone(entite(site).ic, 26)}</i>
      <div class="entite-tete" tabindex="0" title="Cliquer pour afficher ou masquer les switchs">
        <div class="entite-icone ${etat}" data-ic="${entite(site).ic}">${icone(entite(site).ic, 26)}</div>
        <div style="flex:1;min-width:0"><h2>${esc(site)}${entite(site).nom && entite(site).nom.toLowerCase() !== site.toLowerCase() ? ` <span class="entite-nom">${esc(entite(site).nom)}</span>` : ''}</h2>
          <div class="entite-resume">${tousSite.length} switch${tousSite.length > 1 ? 's' : ''} · ${pc} % des ports actifs</div>
          <div class="mini" style="margin-top:8px"><i style="width:${pc}%"></i></div>
          <div class="entite-etat">${ko ? `<span class="puce ko">${ko} injoignable${ko > 1 ? 's' : ''}</span>` : ''}${pan ? `<span class="puce ko">${pan} composant${pan > 1 ? 's' : ''} en panne</span>` : ''}${err ? `<span class="puce ko">${err} en erreur</span>` : ''}
          ${sv ? `<span class="puce av" title="Liaisons coupées ou ports coupés ${SEUIL_CP()} fois et plus en 24 h">${sv} port${sv > 1 ? 's' : ''} à surveiller</span>` : cp ? `<span class="puce neutre" title="Coupures de ports de postes (arrêt, veille) : rien à faire">${cp} coupures</span>` : ''}${!ko && !err && !sv && !pan ? '<span class="puce ok">tout va bien</span>' : ''}${nl ? `<span class="puce libre" title="Ports inactifs depuis ${LIBRES()} jours ou plus">${nl} ports libres</span>` : ''}</div></div>
        <button type="button" class="ex-btn sec ent-tout" title="Cocher ou décocher tous les switchs de cette entité">Tout</button>
        <svg class="chevron" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="m6 9 6 6 6-6"/></svg>
      </div>
      <div class="entite-corps"><div><div class="grille">${cartes}</div></div></div></section>`;
  }).join('');
  document.getElementById('sites').innerHTML = blocs ? `<div class="entites">${blocs}</div>` :
    (t ? '' : '<div class="carte" style="color:var(--gris)">Aucun switch ne correspond.</div>');
  document.querySelectorAll('.entite').forEach(sec => {
    const tete = sec.querySelector('.entite-tete');
    const basculer = e => {
      if (MODE === 'sel') return;            // sélection : les entités restent ouvertes
      onde(sec, e);
      const ouvrir = !sec.classList.contains('ouverte');
      sec.classList.toggle('ouverte', ouvrir); OUVERTES[ouvrir ? 'add' : 'delete'](sec.dataset.site);
      sec.classList.remove('pop'); void sec.offsetWidth; sec.classList.add('pop');
      if (ouvrir) setTimeout(() => sec.scrollIntoView({ behavior:'smooth', block:'nearest' }), 250);
    };
    tete.addEventListener('click', basculer);
    tete.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); basculer(e); } });
  });
  document.querySelectorAll('.sw').forEach(a => a.addEventListener('mousemove', e => {
    const r = a.getBoundingClientRect(); a.style.setProperty('--x', (e.clientX - r.left) + 'px'); a.style.setProperty('--y', (e.clientY - r.top) + 'px'); }));
  modeBrancher();
}
let APP = null, APP_CHARGE = false, PORTS_DESC = [];
async function chercherVlans(t) {
  const zone = document.getElementById('resultats_vlan');
  if (t.length < 2) { zone.innerHTML = ''; return; }
  const V = await vlansCharger(); if (!V) { zone.innerHTML = ''; return; }
  const m = t.match(/^vlan\s*(\d{1,4})$/) || t.match(/^(\d{1,4})$/);
  const L = m ? (V.vlans[m[1]] ? [m[1]] : []) : t.length >= 3 ? Object.keys(V.vlans).filter(v => V.vlans[v].noms.join(' ').toLowerCase().includes(t)).slice(0, 4) : [];
  zone.innerHTML = L.map(v => { const r = vlanResume(v, V.vlans[v]);
    return `<a class="vl-carte apparition" href="?vlan=${v}"><b>VLAN ${v}</b><span class="vl-nom">${esc(V.vlans[v].nom)}</span>
      <small>${r.sw} switchs · ${r.acc} ports d'accès (${r.act} actifs) · ${r.lia} liaisons · voir tous les ports →</small></a>`; }).join('');
}
async function chercherAppareils() {
  const zone = document.getElementById('resultats_app'), t = document.getElementById('recherche_sw').value.trim().toLowerCase();
  chercherVlans(t);
  if (t.length < 2) { zone.innerHTML = ''; return; }
  await chargerAppareils();
  if (!APP) return;
  const tc = t.replace(/[:.\-]/g, '');
  const R = APP.filter(a => [a.n, a.i, a.c, a.t].join(' ').toLowerCase().includes(t) || (tc.length >= 4 && (a.m || '').replace(/:/g, '').includes(tc)));
  // descriptions de ports : [fichier, switch, port, id, description, état]
  const D = PORTS_DESC.filter(q => String(q[4] || '').toLowerCase().includes(t));
  if (!R.length && !D.length) { zone.innerHTML = document.getElementById('sites').innerHTML.trim() ? '' : '<div class="carte" style="color:var(--gris)">Aucun switch, appareil ni description de port ne correspond.</div>'; return; }
  const surligne = txt => { const i = txt.toLowerCase().indexOf(t); return i < 0 ? esc(txt) : esc(txt.slice(0, i)) + '<mark>' + esc(txt.slice(i, i + t.length)) + '</mark>' + esc(txt.slice(i + t.length)); };
  const blocD = D.length ? `<div class="carte apparition" style="margin-bottom:14px"><div class="site-titre" style="margin:0 0 10px">${icone('ports', 18)}<h2>Descriptions de ports</h2>
      <small>${D.length > 60 ? '60 premières sur ' + D.length : D.length}</small></div>` +
    D.slice(0, 60).map(q => `<a class="voisin" style="text-decoration:none;color:var(--texte)" href="?sw=${encodeURIComponent(q[0])}&port=${encodeURIComponent(q[3])}">
      <span class="pt-etat ${q[5] === 'up' ? 'ok' : ''}" title="${q[5] === 'up' ? 'port actif' : 'port inactif'}"></span>
      <div style="flex:1"><b>${surligne(String(q[4]))}</b></div>
      <div style="text-align:right"><b>${esc(q[1])}</b><div style="color:var(--accent2);font-size:12.5px">port ${esc(q[2])} →</div></div></a>`).join('') + '</div>' : '';
  if (!R.length) { zone.innerHTML = blocD; return; }
  zone.innerHTML = blocD + `<div class="carte apparition"><div class="site-titre" style="margin:0 0 10px">${icone('ports', 18)}<h2>Appareils trouvés</h2>
      <small>${R.length > 60 ? '60 premiers sur ' + R.length : R.length}</small></div>` +
    R.slice(0, 60).map(a => `<a class="voisin" style="text-decoration:none;color:var(--texte)" href="?sw=${encodeURIComponent(a.s)}&port=${encodeURIComponent(a.pid)}">
      ${pastilleApp(a.t, a.c)}
      <div style="flex:1"><b>${esc(a.n || a.i || a.m)}</b> <span style="color:var(--gris);font-size:12px">${esc(a.t)}</span>
        <div style="color:var(--gris);font-size:12px">${[a.n && a.i ? esc(a.i) : '', esc(a.m), esc(a.c)].filter(Boolean).join(' · ')}</div></div>
      <div style="text-align:right"><b>${esc(a.sn)}</b><div style="color:var(--accent2);font-size:12.5px">port ${esc(a.p)}${a.d ? ' · ' + esc(a.d) : ''} →</div></div></a>`).join('') + '</div>';
}
document.getElementById('recherche_sw').addEventListener('input', e => {
  e.target.parentNode.classList.toggle('plein', e.target.value.trim() !== '');   // champ qui s'allonge vers la droite
  INDEX && grilleAccueil(); chercherAppareils();
});
document.getElementById('recherche_vider').addEventListener('click', () => {
  const c = document.getElementById('recherche_sw'); c.value = ''; c.dispatchEvent(new Event('input')); c.focus();
});
