// 11-mode-tv.js - Supervision Réseau - mode TV (kiosque)
// micasama - licence GPL-3.0-or-later - réalisé avec assistance IA, à relire avant mise en production
// Fichiers chargés dans l'ordre de leur numéro par la page (supervision.html) ; ils partagent la même portée globale.

// ------------------------------------------------------------------ mode TV (kiosque)
// Écran de supervision plein écran, rafraîchi toutes les 30 s. Une coupure (port qui tombe, switch injoignable)
// ouvre une fenêtre d'alerte qui se range seule au bout de 5 min dans l'encart « Alertes » (on peut la rouvrir) ;
// la croix la supprime définitivement. Les alertes sont gardées par le navigateur (rechargement de la TV).
const TV = {
  actif: false, data: null, prec: null, alertes: [], ecartees: new Set(), minuterie: null, horloge: null, souris: null, veille: null,
  REDUIRE: 5 * 60 * 1000, PERIODE: 30000, toutes: param.get('tv') === 'tout', CLE: 'sw_tv_v1',
  lire() { try { const o = JSON.parse(localStorage.getItem(this.CLE) || '{}'); this.alertes = o.alertes || []; this.ecartees = new Set(o.ecartees || []); this.prec = o.prec || null; } catch (e) { /* stockage indisponible */ } },
  ecrire() { try { localStorage.setItem(this.CLE, JSON.stringify({ alertes: this.alertes.slice(-200), ecartees: [...this.ecartees].slice(-500), prec: this.prec })); } catch (e) { /* stockage indisponible */ } },
};
const tvH = d => new Date(d).toLocaleTimeString('fr-FR', { hour:'2-digit', minute:'2-digit' });

function tvOuvrir() {
  TV.actif = true; TV.lire();
  document.body.classList.add('tv-on');
  document.getElementById('tv').hidden = false;
  const el = document.documentElement;
  if (!document.fullscreenElement && el.requestFullscreen) el.requestFullscreen().catch(() => {});
  try { navigator.wakeLock?.request('screen').then(w => TV.veille = w).catch(() => {}); } catch (e) { /* non pris en charge */ }
  const tick = () => { const d = new Date();
    document.getElementById('tv_heure').textContent = d.toLocaleTimeString('fr-FR');
    document.getElementById('tv_date').textContent = d.toLocaleDateString('fr-FR', { weekday:'long', day:'numeric', month:'long', year:'numeric' });
    tvMinuterie(); };
  tick(); TV.horloge = setInterval(tick, 1000);
  tvRafraichir(); TV.minuterie = setInterval(tvRafraichir, TV.PERIODE);
  tvSouris();
}
function tvFermer() {
  TV.actif = false; clearInterval(TV.horloge); clearInterval(TV.minuterie); document.querySelectorAll('#tv .tv-sws').forEach(z => clearInterval(z._defile));
  document.body.classList.remove('tv-on'); document.getElementById('tv').hidden = true;
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  try { TV.veille?.release(); } catch (e) { /* rien */ }
  if (param.get('tv')) { param.delete('tv'); history.replaceState(null, '', location.pathname + (param.toString() ? '?' + param : '')); }
}
function tvSouris() {
  const z = document.getElementById('tv'), bouge = () => { z.classList.remove('tv-calme'); clearTimeout(TV.souris); TV.souris = setTimeout(() => z.classList.add('tv-calme'), 3500); };
  z.onmousemove = bouge; bouge();
}

async function tvRafraichir() {
  let I;
  try { I = await (await fetch(`donnees/index.json?t=${Date.now()}`, { cache:'no-store' })).json(); }
  catch (e) { document.getElementById('tv_direct').classList.add('perdu'); document.getElementById('tv_direct').lastChild.textContent = 'CONNEXION PERDUE'; return; }
  document.getElementById('tv_direct').classList.remove('perdu'); document.getElementById('tv_direct').lastChild.textContent = 'EN DIRECT';
  TV.data = I; tvDetecter(I); tvDessiner(I);
}

// compare avec le relevé précédent : nouveau switch injoignable, nouvelle coupure sur un port
function tvDetecter(I) {
  const etat = {};
  I.switchs.forEach(x => { etat['sw:' + x.fichier] = x.joignable ? 1 : 0; (x.pc || []).forEach(([p, id, n, d, e]) => etat[`pc:${x.fichier}:${id}`] = [+n, e]); });
  const P = TV.prec, maintenant = Date.now();
  if (P && maintenant - P.t < 6 * 3600 * 1000) {
    I.switchs.forEach(x => {
      if (P.e['sw:' + x.fichier] === 1 && injoignable(x))
        tvAlerte({ id: `inj:${x.fichier}:${maintenant}`, genre: 'switch', titre: 'Switch injoignable', sw: x.fichier, swNom: x.nom, site: x.site, detail: [x.modele, x.ip, x.lieu].filter(Boolean).join(' · ') });
      (x.pc || []).forEach(([p, id, n, d, e, crit]) => {
        const avant = P.e[`pc:${x.fichier}:${id}`], na = avant ? avant[0] : 0;
        // alerte seulement pour un port critique (liaison, optique, 10G, serveur, borne…) : pas pour un PC qui s'éteint
        if (+n > na && (crit || TV.toutes)) tvAlerte({ raison: crit || '', id: `cp:${x.fichier}:${id}:${n}`, genre: 'port', titre: +n - na > 1 ? `${+n - na} coupures de port` : 'Coupure de port',
          sw: x.fichier, swNom: x.nom, site: x.site, port: p, pid: id, desc: d, n: +n, etat: e });
      });
    });
  }
  // rétablissements
  TV.alertes.forEach(a => {
    const x = I.switchs.find(s => s.fichier === a.sw); if (!x) return;
    if (a.genre === 'switch') a.retabli = !!x.joignable;
    else { const q = (x.pc || []).find(r => String(r[1]) === String(a.pid)); a.etat = q ? q[4] : 'up'; a.retabli = a.etat === 'up'; }
  });
  TV.prec = { t: maintenant, e: etat }; TV.ecrire(); tvAlertesDessiner();
}
function tvAlerte(a) {
  if (TV.ecartees.has(a.id) || TV.alertes.some(b => b.id === a.id)) return;
  a.t = Date.now(); a.ouvert = Date.now(); a.reduit = false; TV.alertes.push(a);
  const p = document.getElementById('tv_popup'); p.classList.remove('secoue'); void p.offsetWidth; p.classList.add('secoue');
}
function tvMinuterie() {                       // range dans l'encart les alertes ouvertes depuis 5 min
  let chg = false;
  TV.alertes.forEach(a => { if (!a.reduit && Date.now() - a.ouvert >= TV.REDUIRE) { a.reduit = true; chg = true; } });
  if (chg) { TV.ecrire(); tvAlertesDessiner(); }
  document.querySelectorAll('#tv_popup [data-reste]').forEach(el => {
    const a = TV.alertes.find(b => b.id === el.dataset.reste); if (!a) return;
    const r = Math.max(0, TV.REDUIRE - (Date.now() - a.ouvert)); el.textContent = `se range dans ${Math.floor(r / 60000)}:${String(Math.floor(r % 60000 / 1000)).padStart(2, '0')}`;
  });
}
function tvAlertesDessiner() {
  const ouv = TV.alertes.filter(a => !a.reduit), red = TV.alertes.filter(a => a.reduit);
  const carte = a => `<div class="tv-al ${a.retabli ? 'ok' : ''}" data-id="${esc(a.id)}">
      <div class="tv-al-ic">${a.genre === 'switch' ? icone('switch', 30) : icone('coupure', 30)}</div>
      <div class="tv-al-txt"><div class="tv-al-titre">${esc(a.titre)}${a.retabli ? ' <span class="tv-badge ok">rétabli</span>' : ' <span class="tv-badge ko">en cours</span>'}</div>
        <div class="tv-al-ou"><b>${esc(a.swNom)}</b>${a.port ? ` · port <b>${esc(a.port)}</b>` : ''} <span>${esc(a.site)}</span></div>
        <div class="tv-al-det">${[a.raison ? `<b>${esc(a.raison)}</b>` : '', esc(a.desc && a.desc !== (a.raison || '').replace('port signalé : ', '') ? a.desc : a.detail || ''),
          a.n ? `${a.n} coupure${a.n > 1 ? 's' : ''} sur 24 h` : ''].filter(Boolean).join(' · ')}</div>
        <div class="tv-al-h">détectée à ${tvH(a.t)} · <span data-reste="${esc(a.id)}"></span></div></div>
      <a class="tv-al-voir" href="?sw=${encodeURIComponent(a.sw)}${a.pid ? '&port=' + encodeURIComponent(a.pid) : ''}" target="_blank" rel="noopener" title="Ouvrir la façade">↗</a>
      <button class="tv-x" data-x="${esc(a.id)}" title="Fermer définitivement">×</button></div>`;
  const pop = document.getElementById('tv_popup');
  pop.hidden = !ouv.length;
  document.getElementById('tv_popup_liste').innerHTML = ouv.slice().reverse().map(carte).join('');
  document.getElementById('tv_popup_n').textContent = ouv.length > 1 ? `${ouv.length} alertes` : '1 alerte';
  const enc = document.getElementById('tv_encart');
  enc.hidden = !red.length;
  enc.querySelector('.tv-enc-n').textContent = red.length;
  enc.querySelector('.tv-enc-liste').innerHTML = red.slice().reverse().slice(0, 6).map(a =>
    `<div class="tv-chip ${a.retabli ? 'ok' : ''}" data-ouvre="${esc(a.id)}" title="Rouvrir"><i></i><span><b>${esc(a.swNom)}</b>${a.port ? ' · ' + esc(a.port) : ''}</span><small>${tvH(a.t)}</small><button class="tv-x" data-x="${esc(a.id)}" title="Fermer définitivement">×</button></div>`).join('') +
    (red.length > 6 ? `<div class="tv-enc-plus">+ ${red.length - 6} autre(s)</div>` : '');
  tvMinuterie(); tvEtat();
}
document.addEventListener('click', e => {
  if (!TV.actif) return;
  const x = e.target.closest('[data-x]');
  if (x) { e.stopPropagation(); TV.ecartees.add(x.dataset.x); TV.alertes = TV.alertes.filter(a => a.id !== x.dataset.x); TV.ecrire(); tvAlertesDessiner(); return; }
  const o = e.target.closest('[data-ouvre]');
  if (o) { const a = TV.alertes.find(b => b.id === o.dataset.ouvre); if (a) { a.reduit = false; a.ouvert = Date.now(); TV.ecrire(); tvAlertesDessiner(); } return; }
  if (e.target.closest('#tv_tout_ouvrir')) { TV.alertes.forEach(a => { if (a.reduit) { a.reduit = false; a.ouvert = Date.now(); } }); TV.ecrire(); tvAlertesDessiner(); return; }
  if (e.target.closest('#tv_reduire')) { TV.alertes.forEach(a => a.reduit = true); TV.ecrire(); tvAlertesDessiner(); return; }
  if (e.target.closest('#tv_quitter')) tvFermer();
  if (e.target.closest('#tv_plein')) document.documentElement.requestFullscreen?.().catch(() => {});
});
document.addEventListener('keydown', e => {
  if (!TV.actif) return;
  if (e.key === 'Escape' && !document.fullscreenElement) tvFermer();
  if (e.key === 't' || e.key === 'T') {       // alerte d'essai, pour vérifier l'affichage sur la TV
    const x = TV.data?.switchs?.[0]; if (!x) return;
    tvAlerte({ id: 'essai:' + Date.now(), genre: 'port', titre: 'Coupure de port (ESSAI)', sw: x.fichier, swNom: x.nom, site: x.site, port: 'GE1/0/1', pid: '', desc: 'alerte d\'essai (touche T)', n: 1, etat: 'down' });
    TV.ecrire(); tvAlertesDessiner();
  }
});

function tvEtat() {
  const I = TV.data; if (!I) return;
  const S = I.switchs, ko = S.filter(injoignable).length, err = S.reduce((a, x) => a + x.erreurs, 0), cp = S.reduce((a, x) => a + x.coupures, 0), sv = S.reduce((a, x) => a + cpSurv(x).length, 0);
  const enCours = TV.alertes.filter(a => !a.retabli).length, age = (Date.now() - new Date(I.genere)) / 60000;
  const [cl, txt, sous] = ko || enCours ? ['ko', ko ? `${ko} switch${ko > 1 ? 's' : ''} injoignable${ko > 1 ? 's' : ''}` : `${enCours} coupure${enCours > 1 ? 's' : ''} en cours`, 'Intervention à prévoir']
    : err || sv ? ['av', 'À surveiller', `${err} port${err > 1 ? 's' : ''} en erreur · ${sv} port${sv > 1 ? 's' : ''} qui coupe${sv > 1 ? 'nt' : ''} (liaison ou à répétition)`]
    : ['ok', 'Tout fonctionne', 'Aucune anomalie sur le réseau'];
  const m = document.getElementById('tv_meteo'); m.className = 'tv-meteo ' + cl;
  m.innerHTML = `<div class="tv-meteo-ic">${cl === 'ok' ? '✓' : '!'}</div><div><b>${esc(txt)}</b><span>${esc(sous)}</span></div>`;
  const f = document.getElementById('tv_frais');
  f.className = age > 15 ? 'vieux' : ''; f.textContent = age > 15 ? `données non mises à jour depuis ${Math.round(age)} min` : `données de ${tvH(I.genere)}`;
}

function tvDessiner(I) {
  const S = I.switchs, ko = S.filter(injoignable).length, err = S.reduce((a, x) => a + x.erreurs, 0), cp = S.reduce((a, x) => a + x.coupures, 0);
  const act = S.reduce((a, x) => a + x.actifs, 0), tot = S.reduce((a, x) => a + x.ports, 0);
  const k = (n, t, cls = '') => `<div class="tv-kpi ${cls}"><b>${n}</b><span>${t}</span></div>`;
  document.getElementById('tv_kpis').innerHTML = k(`${S.length - ko}<small>/${S.length}</small>`, 'switchs en ligne', ko ? 'ko' : 'ok') +
    k(`${tot ? Math.round(act / tot * 100) : 0}<small>%</small>`, `ports actifs (${act} / ${tot})`) + k(err, 'ports en erreur', err ? 'ko' : '') +
    k(S.reduce((a, x) => a + cpSurv(x).length, 0), `ports à surveiller · ${cp} coupures sur 24 h`, S.some(x => cpSurv(x).length) ? 'av' : '') + k(ko, 'injoignables', ko ? 'ko' : 'ok');
  const sites = ordreSites(I.sites).filter(st => S.some(x => x.site === st));
  // largeur des colonnes selon le nombre de switchs de chaque entité (une grande entité a plus de place), avec un minimum pour l'en-tête
  document.getElementById('tv_sites').style.gridTemplateColumns = sites.map(st => `minmax(18em, ${Math.max(1.6, Math.sqrt(S.filter(x => x.site === st).length)).toFixed(2)}fr)`).join(' ');
  document.getElementById('tv_sites').innerHTML = sites.map((st, i) => {
    const L = S.filter(x => x.site === st), a = L.reduce((s, x) => s + x.actifs, 0), t = L.reduce((s, x) => s + x.ports, 0), pc = t ? Math.round(a / t * 100) : 0;
    const k2 = L.filter(injoignable).length, e2 = L.reduce((s, x) => s + x.erreurs, 0), c2 = L.reduce((s, x) => s + x.coupures, 0);
    const s2 = L.reduce((s, x) => s + cpSurv(x).length, 0), cl = k2 || e2 ? 'ko' : s2 ? 'av' : 'ok', en = entite(st), R = 34, C = 2 * Math.PI * R;
    return `<section class="tv-site ${cl}" style="animation-delay:${i * .08}s">
      <div class="tv-site-tete"><div class="tv-site-ic">${icone(en.ic, 30)}</div><div class="tv-site-nom"><b>${esc(st)}</b><span>${esc(en.nom || '')}</span></div>
        <svg class="tv-anneau" viewBox="0 0 84 84"><circle cx="42" cy="42" r="${R}" class="fond"/><circle cx="42" cy="42" r="${R}" class="val" style="stroke-dasharray:${C * pc / 100} ${C}"/><text x="42" y="47">${pc}%</text></svg></div>
      <div class="tv-site-res">${L.length} switch${L.length > 1 ? 's' : ''} · ${a}/${t} ports actifs${k2 ? ` · <em class="ko">${k2} injoignable${k2 > 1 ? 's' : ''}</em>` : ''}${e2 ? ` · <em class="ko">${e2} en erreur</em>` : ''}${s2 ? ` · <em class="av">${s2} à surveiller</em>` : ''}</div>
      <div class="tv-sws">${L.map(x => { const alerte = TV.alertes.some(al => al.sw === x.fichier && !al.retabli);
        const c = !x.joignable && estIgnore(x) ? 'neutre' : injoignable(x) || santeKo(x) ? 'ko clign' : x.erreurs ? 'ko' : alerte ? 'av clign' : cpSurv(x).length ? 'av' : 'ok';
        return `<div class="tv-sw ${c}" title="${esc(x.modele || '')}"><i></i><span>${esc(x.nom)}<small>${x.actifs}/${x.ports} ports</small></span></div>`; }).join('')}</div></section>`;
  }).join('');
  // bandeau : coupures à surveiller seulement (liaisons, ports importants, ports qui coupent souvent), les plus récentes d'abord, avec l'heure
  const TOUT = S.flatMap(x => (x.pc || []).map(([p, id, n, d, e, crit, der]) => ({ sw: x.nom, p, n: +n, d, e, crit, der: +der || 0 })));
  const C = TOUT.filter(c => c.crit || c.n >= SEUIL_CP()).sort((a, b) => b.der - a.der || b.n - a.n).slice(0, 25);
  const heureEvt = t => { if (!t) return ''; const d = new Date(t * 1000), j = new Date(), h = d.toLocaleTimeString('fr-FR', { hour:'2-digit', minute:'2-digit' });
    if (d.toDateString() === j.toDateString()) return h; j.setDate(j.getDate() - 1); return (d.toDateString() === j.toDateString() ? 'hier ' : '') + h; };
  const fil = document.getElementById('tv_fil');
  fil.innerHTML = C.length ? C.map(c => `<span class="${c.e !== 'up' ? 'ko' : ''}">${c.der ? `<em class="tv-heure">${heureEvt(c.der)}</em>` : ''}${c.crit ? '⚠ ' : ''}<b>${esc(c.sw)}</b> ${esc(c.p)} · ${c.n} coupure${c.n > 1 ? 's' : ''}${c.d ? ' · ' + esc(c.d) : ''}${c.e !== 'up' ? ' · TOUJOURS COUPÉ' : ' · rétabli'}</span>`).join('') :
    `<span class="ok">Aucune coupure à surveiller sur les dernières 24 h${TOUT.length ? ` (${TOUT.length} port${TOUT.length > 1 ? 's' : ''} de poste éteint${TOUT.length > 1 ? 's' : ''} ou en veille : rien à faire)` : ''}</span>`;
  fil.classList.toggle('defile', C.length > 3);
  if (C.length > 3) { fil.innerHTML += fil.innerHTML; fil.style.setProperty('--duree', `${C.length * 6}s`); }
  tvEtat();
  requestAnimationFrame(tvAjuster); clearTimeout(TV._aj); TV._aj = setTimeout(tvAjuster, 1500);   // second passage une fois la mise en page stable
}

// Chaque entité doit montrer tous ses switchs : on réduit la taille des tuiles (plus de colonnes) jusqu'à ce que tout tienne ;
// si cela ne suffit pas même au plus petit, la liste défile lentement de haut en bas puis revient.
const TV_MIN = 0.6;
function tvAjuster() {
  document.querySelectorAll('#tv .tv-sws').forEach(z => {
    clearInterval(z._defile); z.classList.remove('defile', 'petit'); z.scrollTop = 0;
    // tient = tout est visible en hauteur ET aucun nom n'est coupé au milieu d'un mot (coupure permise seulement aux tirets)
    const tient = () => z.scrollHeight <= z.clientHeight + 1 && [...z.querySelectorAll('.tv-sw span')].every(n => n.scrollWidth <= n.clientWidth + 1);
    const essai = (c, e) => { z.style.gridTemplateColumns = `repeat(${c}, minmax(0, 1fr))`; z.style.setProperty('--e', e); z.classList.toggle('petit', e < 0.8); return tient(); };
    // pour 1 à 4 colonnes (colonnes d'au moins 120 px), plus grande taille de texte qui fait tout tenir ; on garde la meilleure
    let mieux = null;
    for (let c = 1; c <= 4 && (c === 1 || z.clientWidth / c >= 105); c++) {
      for (let e = 1; e >= TV_MIN - 1e-9; e = Math.round((e - 0.04) * 100) / 100) {
        if (essai(c, e)) { if (!mieux || e > mieux.e) mieux = { c, e }; break; }
      }
      if (mieux && mieux.e === 1) break;
    }
    if (mieux) { essai(mieux.c, mieux.e); return; }
    // même au plus petit, ça ne tient pas : colonnes les plus nombreuses, taille mini, et défilement lent haut/bas
    const cmax = Math.max(1, Math.min(4, Math.floor(z.clientWidth / 105)));
    essai(cmax, TV_MIN);
    z.classList.add('defile');
    // position tenue en nombre à virgule : avec un zoom d'affichage (125 %, TV…), « scrollTop += 1 » est arrondi et ne bouge plus
    let sens = 1, pause = 3000, pos = 0, avant = performance.now();
    z._defile = setInterval(() => {
      const t = performance.now(), dt = Math.min(200, t - avant); avant = t;
      if (pause > 0) { pause -= dt; return; }
      const max = z.scrollHeight - z.clientHeight;
      pos = Math.max(0, Math.min(max, pos + sens * dt * 0.025));          // environ 25 pixels par seconde
      z.scrollTop = pos;
      if (sens > 0 && pos >= max) { sens = -1; pause = 3000; } else if (sens < 0 && pos <= 0) { sens = 1; pause = 3000; }
    }, 40);
  });
}
window.addEventListener('resize', () => { if (TV.actif) { clearTimeout(TV._rz); TV._rz = setTimeout(tvAjuster, 300); } });


document.getElementById('b_tv').onclick = e => { onde(document.getElementById('b_tv'), e); tvOuvrir(); };
