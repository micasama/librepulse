// 12-parametres.js - Supervision Réseau - paramètres, réglages communs, vérification, sauvegarde, mise à jour
// micasama - licence GPL-3.0-or-later - réalisé avec assistance IA, à relire avant mise en production
// Fichiers chargés dans l'ordre de leur numéro par la page (supervision.html) ; ils partagent la même portée globale.

// ------------------------------------------------------------------ paramètres
// Réglages enregistrés dans ce navigateur. Pour les appliquer à tous les postes : « Télécharger les paramètres »,
// ou les enregistrer sur le serveur (donnees/parametres.json) : ils servent de base, ce navigateur peut les surcharger.
const PARAM_DEF = { logo: '', logoBlanc: true, fond: '', fondOu: 'tous', fondSombre: 55, fondFlou: 0, actuPage: 60, actuTv: 30, facades: {}, icones: {}, titre: '', sousTitre: '', libresJours: 30, coupuresSeuil: 10, logoTaille: 54, ignores: [], alimUnique: [], alimModeles: [], lents: {}, cartePos: {} };
const PARAM = { serveur: {}, local: {}, val: { ...PARAM_DEF }, CLE: 'sw_param_v1' };   // nom gardé : réglages des navigateurs conservés depuis la version 1
const LOGO_DEFAUT = 'logo.png';
// titre et description de l'en-tête (Paramètres > Apparence) ; {n} = nombre de switchs
// (fonctions déclarées : utilisables dès le premier affichage, avant le chargement des paramètres)
const texteSur = (v, max) => typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '';
function paramTexte(cle) { try { return PARAM.val[cle] || ''; } catch (e) { return ''; } }
function titreApp() { return paramTexte('titre') || 'Supervision Réseau'; }
function sousTitreApp(n) {
  const modele = paramTexte('sousTitre');
  if (!modele) return `${n} switch${n > 1 ? 's' : ''} supervisé${n > 1 ? 's' : ''} par LibreNMS`;   // accord automatique
  return modele.replace(/\{n\}/g, String(n));
}
function textesAppliquer() {
  const t = titreApp();
  document.querySelectorAll('.tv-titre').forEach(h => h.textContent = t);
  if (!SW && !param.has('vlan') && !param.has('dns') && !param.has('carte')) {          // accueil seulement : les vues VLAN et DNS gardent leur titre
    document.getElementById('titre').textContent = t; document.title = t;
    if (INDEX) document.getElementById('soustitre').textContent = sousTitreApp(INDEX.switchs.length);
  }
}

const imageSure = v => typeof v === 'string' && (/^data:image\/(png|jpeg|webp|gif|svg\+xml);base64,[A-Za-z0-9+/=]+$/.test(v) || /^(donnees\/)?[A-Za-z0-9._-]+\.(png|jpe?g|webp|svg)$/.test(v)) ? v : '';
function paramCalcul() {
  PARAM.val = { ...PARAM_DEF, ...PARAM.serveur, ...PARAM.local };
  PARAM.val.logo = imageSure(PARAM.val.logo); PARAM.val.fond = imageSure(PARAM.val.fond);   // rien d'autre qu'une image (fichier importé ou serveur)
  ['fondSombre', 'fondFlou', 'actuPage', 'actuTv'].forEach(k => { const n = Number(PARAM.val[k]); PARAM.val[k] = Number.isFinite(n) ? n : PARAM_DEF[k]; });
  if (!['tous', 'page', 'tv'].includes(PARAM.val.fondOu)) PARAM.val.fondOu = 'tous';
  if (![30, 90].includes(PARAM.val.libresJours)) PARAM.val.libresJours = 30;
  if (!SEUILS_CP.includes(PARAM.val.coupuresSeuil)) PARAM.val.coupuresSeuil = 10;
  if (!(Number.isInteger(PARAM.val.logoTaille) && PARAM.val.logoTaille >= 32 && PARAM.val.logoTaille <= 80)) PARAM.val.logoTaille = 54;
  ['lents', 'cartePos'].forEach(k => { if (!PARAM.val[k] || typeof PARAM.val[k] !== 'object' || Array.isArray(PARAM.val[k])) PARAM.val[k] = {}; });
  ['ignores', 'alimUnique', 'alimModeles'].forEach(k => { PARAM.val[k] = Array.isArray(PARAM.val[k]) ? PARAM.val[k].filter(f => typeof f === 'string').slice(0, 2000) : []; });
  if (typeof PARAM.val.facades !== 'object' || !PARAM.val.facades) PARAM.val.facades = {};
  PARAM.val.titre = texteSur(PARAM.val.titre, 60); PARAM.val.sousTitre = texteSur(PARAM.val.sousTitre, 120);
  PARAM.val.icones = Object.fromEntries(Object.entries(typeof PARAM.val.icones === 'object' && PARAM.val.icones ? PARAM.val.icones : {}).filter(([, v]) => ICONES_ENTITE[v]));
}
// Réglages du navigateur partagés par tous les onglets ouverts : un onglet n'écrit que ce qu'il a changé lui-même (fusion avec
// l'état actuel du navigateur), et les autres onglets reçoivent aussitôt le changement (événement « storage ») et se redessinent.
// Un onglet resté ouvert depuis longtemps n'efface donc plus les choix faits ailleurs (vignettes ajoutées, ordre, verdicts…).
const cloneJ = o => JSON.parse(JSON.stringify(o || {}));
function paramEcrire() {
  try {
    let S; try { S = JSON.parse(localStorage.getItem(PARAM.CLE) || '{}'); } catch (e) { S = {}; }
    if (!S || typeof S !== 'object' || Array.isArray(S)) S = {};
    const avant = PARAM.lu || {}, j = v => JSON.stringify(v);
    new Set([...Object.keys(avant), ...Object.keys(PARAM.local)]).forEach(k => {
      if (j(avant[k]) === j(PARAM.local[k])) return;              // pas changé dans cet onglet : la valeur du navigateur est gardée
      if (PARAM.local[k] === undefined) delete S[k]; else S[k] = PARAM.local[k];
    });
    localStorage.setItem(PARAM.CLE, JSON.stringify(S));
    PARAM.local = S; PARAM.lu = cloneJ(S); paramCalcul();
    return true;
  } catch (e) { return false; }
}
window.addEventListener('storage', e => {           // un autre onglet a changé les réglages : on les reprend et on redessine
  if (e.key !== PARAM.CLE) return;
  try { PARAM.local = JSON.parse(e.newValue || '{}') || {}; } catch (err) { return; }
  PARAM.lu = cloneJ(PARAM.local); paramCalcul(); paramAppliquer();
  if (document.getElementById('d_param')?.open) paramRemplir();
  if (SW && DATA) dessiner();
  else if (!SW && INDEX && !param.has('vlan') && !param.has('dns') && !param.has('carte') && !MODE) { blocsAppliquer(); vignettesDessiner(); grilleAccueil(); widgetsDessiner(); }
});
async function paramCharger() {
  try { PARAM.local = JSON.parse(localStorage.getItem(PARAM.CLE) || '{}'); } catch (e) { PARAM.local = {}; }
  PARAM.lu = cloneJ(PARAM.local);
  paramCalcul();                                 // réglages de ce navigateur tout de suite (ordre des tuiles), ceux du serveur ensuite
  try { const r = await fetch(`donnees/parametres.json?t=${Date.now()}`, { cache:'no-store' }); if (r.ok) PARAM.serveur = await r.json(); } catch (e) { /* pas de fichier serveur */ }
  paramCalcul(); paramAppliquer();
  if (!SW && INDEX && !param.has('vlan') && !param.has('dns') && !param.has('carte') && !MODE) { blocsAppliquer(); grilleAccueil(); }   // ordre commun arrivé après le premier dessin
}
const logoSrc = () => PARAM.val.logo || LOGO_DEFAUT;

let MINUT_PAGE = null;
function paramAppliquer() {
  const v = PARAM.val;
  // logo : en-tête, mode TV (l'export PDF le lit aussi)
  document.querySelectorAll('.logo-vc img, .tv-marque img').forEach(i => { i.style.display = ''; i.src = logoSrc(); });
  document.querySelector('.logo-vc')?.classList.remove('absent');
  document.body.classList.toggle('logo-blanc', !!v.logoBlanc);
  document.documentElement.style.setProperty('--logo-h', (Number.isInteger(v.logoTaille) && v.logoTaille >= 32 && v.logoTaille <= 80 ? v.logoTaille : 54) + 'px');
  textesAppliquer();
  // fond d'écran
  const f = document.getElementById('fond_page'), ft = document.getElementById('tv_fond');
  const style = el => { el.style.backgroundImage = `url("${v.fond}")`; el.style.filter = v.fondFlou ? `blur(${v.fondFlou}px)` : ''; el.style.setProperty('--voile', v.fondSombre / 100); };
  f.hidden = !(v.fond && v.fondOu !== 'tv'); if (!f.hidden) style(f);
  ft.hidden = !(v.fond && v.fondOu !== 'page'); if (!ft.hidden) style(ft);
  document.body.classList.toggle('avec-fond', !f.hidden);
  // actualisation
  clearInterval(MINUT_PAGE); MINUT_PAGE = setInterval(charger, Math.max(15, +v.actuPage || 60) * 1000);
  TV.PERIODE = Math.max(10, +v.actuTv || 30) * 1000;
  if (TV.actif) { clearInterval(TV.minuterie); TV.minuterie = setInterval(tvRafraichir, TV.PERIODE); }
}

// image choisie -> image redimensionnée (data URL), pour rester légère dans le navigateur et le fichier de paramètres
function imageRedim(fichier, maxL, maxH, type, qualite) {
  return new Promise((ok, ko) => {
    if (!/^image\//.test(fichier.type)) return ko(new Error('ce fichier n\'est pas une image'));
    const url = URL.createObjectURL(fichier), im = new Image();
    im.onload = () => {
      let w = im.naturalWidth || 400, h = im.naturalHeight || 100; const k = Math.min(1, maxL / w, maxH / h);
      w = Math.round(w * k); h = Math.round(h * k);
      const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); x.drawImage(im, 0, 0, w, h);
      // logo blanc ? (luminosité moyenne des pixels visibles)
      let s = 0, n = 0; try { const d = x.getImageData(0, 0, w, h).data; for (let i = 0; i < d.length; i += 16) if (d[i + 3] > 128) { s += (d[i] + d[i + 1] + d[i + 2]) / 3; n++; } } catch (e) { /* rien */ }
      URL.revokeObjectURL(url); ok({ url: c.toDataURL(type, qualite), w, h, clair: n ? s / n > 200 : false });
    };
    im.onerror = () => { URL.revokeObjectURL(url); ko(new Error('image illisible')); };
    im.src = url;
  });
}

function paramRemplir() {
  const v = PARAM.val, $ = id => document.getElementById(id);
  $('pa_logo_ap').src = logoSrc(); $('pa_logo_ap').classList.toggle('inv', !!v.logoBlanc);
  $('pa_logo_blanc').checked = !!v.logoBlanc;
  if (document.activeElement !== $('pa_titre')) $('pa_titre').value = v.titre;
  if (document.activeElement !== $('pa_sous')) $('pa_sous').value = v.sousTitre;
  $('pa_titre_ap').textContent = titreApp(); $('pa_sous_ap').textContent = sousTitreApp(INDEX ? INDEX.switchs.length : 94);
  $('pa_fond_ap').style.backgroundImage = v.fond ? `url("${v.fond}")` : ''; $('pa_fond_ap').classList.toggle('vide', !v.fond);
  $('pa_fond_ou').value = v.fondOu; $('pa_fond_sombre').value = v.fondSombre; $('pa_fond_flou').value = v.fondFlou;
  $('pa_fond_sombre_v').textContent = v.fondSombre + ' %'; $('pa_fond_flou_v').textContent = v.fondFlou + ' px';
  $('pa_actu_page').value = String(v.actuPage); $('pa_actu_tv').value = String(v.actuTv);
  $('pa_source').textContent = Object.keys(PARAM.serveur).length ? 'Réglages communs du serveur chargés' + (Object.keys(PARAM.local).length ? ', modifiés dans ce navigateur.' : '.') :
    Object.keys(PARAM.local).length ? 'Réglages propres à ce navigateur.' : 'Réglages par défaut.';
  $('pa_version').textContent = `${VERSION} du ${VERSION_DATE}` + (INDEX && INDEX.version ? ` · collecte ${INDEX.version}` : '');
}
function paramChanger(cle, val) { if (cle) PARAM.local[cle] = val; paramCalcul(); paramAppliquer(); paramRemplir();
  if (!paramEcrire()) paramMsg('Ce navigateur refuse d\'enregistrer les réglages (stockage plein ou désactivé) : ils seront perdus au rechargement.', 'ko'); }
function paramMsg(t, cls = '') { const m = document.getElementById('pa_msg'); m.textContent = t; m.className = 'pa-msg ' + cls; if (t) setTimeout(() => { if (m.textContent === t) m.textContent = ''; }, 6000); }

// ---------------- vérification des fichiers publiés
async function paramVerifier() {
  const zone = document.getElementById('pa_verif'), L = [];
  const ligne = (etat, txt, conseil = '') => { L.push(`<div class="pa-v ${etat}"><b>${etat === 'ok' ? '✓' : etat === 'ko' ? '✕' : '!'}</b><div>${txt}${conseil ? `<small>${conseil}</small>` : ''}</div></div>`); zone.innerHTML = L.join(''); };
  const get = async (u, o = {}) => { try { return await fetch(`${u}${u.includes('?') ? '&' : '?'}t=${Date.now()}`, { cache:'no-store', ...o }); } catch (e) { return null; } };
  const age = d => (Date.now() - new Date(d)) / 60000;
  zone.innerHTML = '<div class="pa-v">Vérification en cours…</div>';
  // 1. index de l'accueil
  let I = null; const r = await get('donnees/index.json');
  if (!r || !r.ok) ligne('ko', 'Index de l\'accueil (donnees/index.json) introuvable', 'Lancer collecte_switchs.py --tous et vérifier la tâche planifiée.');
  else {
    I = await r.json(); const a = age(I.genere);
    ligne(a <= 15 ? 'ok' : 'ko', `Index de l'accueil : ${I.switchs.length} switchs, mis à jour il y a ${Math.round(a)} min`, a > 15 ? 'Le cron (toutes les 5 min) ne tourne pas ou échoue.' : '');
  }
  // 2. index de recherche
  const ra = await get('donnees/appareils.json');
  if (!ra || !ra.ok) ligne('ko', 'Index de recherche (donnees/appareils.json) introuvable', 'La collecte doit tourner avec l\'option --tous.');
  else { const A = await ra.json(); ligne('ok', `Index de recherche : ${(A.appareils || []).length} appareils, dont ${(A.appareils || []).filter(x => x.n).length} avec un nom DNS`); }
  // 3. fichiers des switchs
  if (I) {
    let manq = [], vieux = []; const S = I.switchs.slice(); let k = 0;
    const tache = async () => { while (S.length) { const x = S.shift(); const q = await get(`donnees/${encodeURIComponent(x.fichier)}.json`);
      if (!q || !q.ok) manq.push(x.nom); else { try { const d = await q.json(); if (age(d.genere) > 15) vieux.push(x.nom); } catch (e) { manq.push(x.nom); } }
      const pr = document.getElementById('pa_verif_prog'); if (pr) pr.textContent = `${++k} / ${I.switchs.length}`; } };
    L.push(`<div class="pa-v">Fichiers des switchs : <span id="pa_verif_prog">0 / ${I.switchs.length}</span></div>`); zone.innerHTML = L.join('');
    await Promise.all(Array.from({ length: 8 }, tache)); L.pop();
    ligne(manq.length || vieux.length ? 'ko' : 'ok', `Fichiers des switchs : ${I.switchs.length - manq.length} / ${I.switchs.length} présents` + (vieux.length ? `, ${vieux.length} anciens` : ''),
      [manq.length ? 'Manquants : ' + esc(manq.slice(0, 8).join(', ')) + (manq.length > 8 ? '…' : '') : '', vieux.length ? 'Pas mis à jour depuis 15 min : ' + esc(vieux.slice(0, 8).join(', ')) : ''].filter(Boolean).join(' · '));
  }
  // 4. logo
  const rl = await get(LOGO_DEFAUT);
  ligne(rl && rl.ok ? 'ok' : 'av', rl && rl.ok ? 'Logo du serveur présent (logo.png)' : 'Pas de logo sur le serveur', rl && rl.ok ? '' : 'Facultatif : LOGO_URL dans la configuration, ou Paramètres > Apparence.');
  // 5. code source et guide publiés, à jour ?
  const [rs, rg, rp, rc] = await Promise.all([get('source/docs/index.html'), get('source/docs/guide.html'), get('source/web/supervision.html'), get(location.pathname)]);
  ligne(rs && rs.ok && rg && rg.ok ? 'ok' : 'av', rs && rs.ok && rg && rg.ok ? 'Code source et guide publiés' : 'Code source ou guide non publiés', rs && rs.ok ? '' : 'Relancer installer.sh.');
  if (rp && rp.ok && rc && rc.ok) { const egal = (await rp.text()) === (await rc.text());
    ligne(egal ? 'ok' : 'av', egal ? 'Code source publié identique à la page en service' : 'Le code source publié n\'est pas encore à jour', egal ? '' : 'Relancer installer.sh (il publie le code source de la version installée).'); }
  // 6. protection par la session LibreNMS
  const rx = await get('donnees/index.json', { credentials:'omit', redirect:'manual' });
  if (!rx) ligne('av', 'Protection d\'accès : test impossible depuis ce navigateur');
  else if (rx.type === 'opaqueredirect' || [401, 403].includes(rx.status)) ligne('ok', 'Données protégées : sans session LibreNMS, l\'accès est refusé');
  else ligne('ko', 'Données accessibles sans connexion à LibreNMS', 'Poser le bloc nginx : securite/durcir_nginx.sh (docs/GUIDE.md, « Accès et sécurité »).');
  // 7. paramètres
  ligne('ok', Object.keys(PARAM.serveur).length ? 'Réglages communs présents sur le serveur' : 'Pas de fichier de paramètres sur le serveur (réglages par défaut ou de ce navigateur)');
  let st = true; try { localStorage.setItem('sw_test', '1'); localStorage.removeItem('sw_test'); } catch (e) { st = false; }
  ligne(st ? 'ok' : 'av', st ? 'Ce navigateur peut enregistrer les réglages et les alertes du mode TV' : 'Ce navigateur n\'enregistre rien (navigation privée ?)');
  const vs = I && I.version;
  ligne(vs === VERSION ? 'ok' : 'ko', `Version de la page ${VERSION}, des données ${vs || 'inconnue (ancienne version)'}`, vs === VERSION ? '' : 'Attendre la prochaine collecte (5 min) ou cliquer ⟳ ; sinon relancer installer.sh.');
  const nko = zone.querySelectorAll('.pa-v.ko').length;
  L.unshift(`<div class="pa-v-bilan ${nko ? 'ko' : 'ok'}">${nko ? `${nko} point${nko > 1 ? 's' : ''} à corriger` : 'Tout est conforme'} · ${new Date().toLocaleTimeString('fr-FR')}</div>`); zone.innerHTML = L.join('');
}


// ---------------- façades : modèles présents et style par modèle
async function paramFacades(relire) {
  const zone = document.getElementById('pa_fac');
  if (relire) { zone.innerHTML = '<div class="pa-v">Lecture des données LibreNMS…</div>';
    try { INDEX = await (await fetch(`donnees/index.json?t=${Date.now()}`, { cache:'no-store' })).json(); } catch (e) { /* garde l'index connu */ } }
  if (!INDEX) { zone.innerHTML = '<div class="pa-v ko"><b>✕</b><div>Liste des switchs indisponible</div></div>'; return; }
  const G = {};
  INDEX.switchs.forEach(x => { const k = x.modele || '(modèle non remonté)'; (G[k] = G[k] || { modele: x.modele || '', n: 0, marque: x.marque, famille: x.famille, os: new Set(), v: new Set() });
    G[k].n++; if (x.os) G[k].os.add(x.os); if (x.version) G[k].v.add(x.version); });
  const L = Object.values(G).sort((a, b) => b.n - a.n), choix = PARAM.val.facades || {};
  const ancien = INDEX.switchs.length && INDEX.switchs.every(x => x.famille === undefined);
  const opts = cle => `<option value="">Automatique (${esc(FAMILLES[cle] ? FAMILLES[cle].nom : 'non détecté')})</option>` +
    Object.entries(FAMILLES).map(([k, f]) => `<option value="${k}">${esc(f.nom)}</option>`).join('');
  zone.innerHTML = (ancien ? '<div class="pa-v ko"><b>✕</b><div>Détection des marques indisponible<small>Données écrites par une ancienne version : les façades restent au style HPE en attendant la prochaine collecte.</small></div></div>' : '') +
    `<div class="pa-v-bilan ok">${L.length} modèle${L.length > 1 ? 's' : ''} · ${INDEX.switchs.length} switchs · données du ${new Date(INDEX.genere).toLocaleString('fr-FR')}</div>` +
    L.map(g => { const f = familleDe({ modele: g.modele, famille: g.famille, marque: g.marque });
      return `<div class="pa-fac"><span class="pa-fac-ech" style="background:linear-gradient(180deg, ${f.caisse[0]}, ${f.caisse[2]});border-color:${f.bord}"><i style="background:${f.accent}"></i><b style="color:${f.texte}">${esc(f.libelle.slice(0, 9))}</b></span>
        <div class="pa-fac-txt"><b>${esc(g.modele || '(modèle non remonté)')}</b><small>${g.n} switch${g.n > 1 ? 's' : ''} · ${esc(g.marque || '?')} · ${esc([...g.os].join(', ') || 'os ?')}${g.v.size ? ' · ' + esc([...g.v].slice(0, 2).join(', ')) + (g.v.size > 2 ? '…' : '') : ''}</small></div>
        <select class="pa-select pa-fac-sel" data-modele="${esc(g.modele)}">${opts(g.famille)}</select></div>`; }).join('');
  zone.querySelectorAll('.pa-fac-sel').forEach(sel => { sel.value = choix[sel.dataset.modele] || '';
    sel.onchange = () => { const c = { ...(PARAM.val.facades || {}) }; if (sel.value) c[sel.dataset.modele] = sel.value; else delete c[sel.dataset.modele];
      paramChanger('facades', c); paramFacades(false); if (DATA) dessiner(); paramMsg('Style de façade enregistré pour ' + (sel.dataset.modele || 'ce modèle') + '.', 'ok'); }; });
}

// ---------------- sauvegarde complète (sauvegardes/, écrite par collecte_switchs.py)
// rôle de l'utilisateur : les actions réservées passent par /supervision/admin, que nginx n'ouvre qu'aux administrateurs LibreNMS
async function appelServeur(adresse, params) {
  try {
    const r = await fetch(adresse, { method:'POST', cache:'no-store', credentials:'same-origin', redirect:'manual',
      headers:{ 'X-Requested-With':'SupervisionReseau', 'Content-Type':'application/x-www-form-urlencoded' }, body:new URLSearchParams(params || {}) });
    if (r.type === 'opaqueredirect') return { motif:'session' };
    if (r.status === 403) return { motif:'admin' };
    if (r.status === 429) return { motif:'debit' };
    if (r.status === 413) return { motif:'taille' };
    if (r.status === 404 || r.status === 405 && !/json/.test(r.headers.get('content-type') || '')) return { motif:'adresse' };
    return await r.json();
  } catch (e) { return { motif:'adresse' }; }
}
const ROLE = { admin: null };
async function roleAdmin() {
  if (ROLE.admin === null) { const r = await appelServeur('admin', { action:'role' }); ROLE.admin = r.ok ? true : r.motif === 'admin' ? false : null; ROLE.motif = r.motif; }
  return ROLE.admin;
}
const MOTIFS_SERVEUR = { session:'session LibreNMS expirée, se reconnecter', admin:'réservé aux administrateurs LibreNMS',
  debit:'trop de demandes en peu de temps, réessayer dans une minute', adresse:'adresse absente sur le serveur (securite/durcir_nginx.sh)',
  droits:'droits insuffisants sur le serveur (dossier etat ou sauvegardes)', format:'données refusées par le serveur',
  reseau:'réseau refusé', attente:'5 tests déjà en attente : patienter une minute', absente:'archive déjà absente', nom:'nom d\'archive refusé',
  methode:'actions.php trop ancien', action:'actions.php trop ancien (2.0.0 requis)',
  taille:'réglages trop volumineux (fond d\'écran trop lourd ?)', parametres:'réglages illisibles' };

// ---------------- réglages communs enregistrés sur le serveur (administrateurs LibreNMS)
async function paramPartage() {
  const etat = document.getElementById('pa_srv_etat'), btn = document.getElementById('pa_srv_btn');
  const admin = await roleAdmin(), present = Object.keys(PARAM.serveur).length > 0;
  btn.hidden = admin === false;
  document.getElementById('pa_srv_retirer').hidden = !present;
  etat.textContent = (present ? 'Le serveur fournit des réglages communs. ' : 'Aucun réglage commun sur le serveur. ') +
    (admin === false ? 'Les modifier est réservé aux administrateurs LibreNMS.' :
     admin === null ? (ROLE.motif === 'adresse' ? 'Adresse /supervision/admin absente sur le serveur (securite/durcir_nginx.sh).' : 'Rôle non vérifié.') :
     'Enregistrer : les réglages de ce navigateur deviennent ceux de tous les postes et de la TV.');
}
async function paramServeur(action) {
  const b = document.getElementById(action === 'retirer_parametres' ? 'pa_srv_retirer' : 'pa_srv_ok');
  if (!b.classList.contains('confirmer')) {
    const t = b.textContent; b.classList.add('confirmer'); b.textContent = 'Confirmer ?';
    clearTimeout(b.m); b.m = setTimeout(() => { b.classList.remove('confirmer'); b.textContent = t; }, 4000); b.dataset.t = t; return;
  }
  clearTimeout(b.m); b.classList.remove('confirmer'); b.textContent = b.dataset.t; b.disabled = true;
  const rep = await appelServeur('admin', action === 'retirer_parametres' ? { action } : { action, parametres: JSON.stringify(PARAM.val) });
  b.disabled = false;
  if (!rep || !rep.ok) return paramMsg('Opération impossible : ' + (MOTIFS_SERVEUR[rep && rep.motif] || 'erreur du serveur') + '.', 'ko');
  PARAM.serveur = {};
  try { const r = await fetch(`donnees/parametres.json?t=${Date.now()}`, { cache:'no-store' }); if (r.ok) PARAM.serveur = await r.json(); } catch (e) { /* retiré */ }
  if (action === 'enregistrer_parametres') { PARAM.local = {}; PARAM.lu = {}; try { localStorage.removeItem(PARAM.CLE); } catch (e) { /* rien */ } }
  paramCalcul(); paramAppliquer(); paramRemplir(); paramPartage();
  paramMsg(action === 'retirer_parametres' ? 'Réglages communs retirés du serveur (copie gardée dans parametres.json.precedent).' :
    'Réglages enregistrés sur le serveur : appliqués à tous les postes à leur prochain chargement.' + (rep.ignorees && rep.ignorees.length ? ` Ignorés : ${rep.ignorees.join(', ')}.` : ''), 'ok');
}

async function paramSauve() {
  const zone = document.getElementById('pa_sauve');
  zone.innerHTML = '<div class="pa-v">Lecture…</div>';
  const admin = await roleAdmin();
  let I = null; try { const r = await fetch(`sauvegardes/info.json?t=${Date.now()}`, { cache:'no-store' }); if (r.ok) I = await r.json(); } catch (e) { /* absente */ }
  if (!I) { zone.innerHTML = '<div class="pa-v ko"><b>✕</b><div>Aucune sauvegarde sur le serveur<small>La première sauvegarde est faite au premier passage de la collecte ; tout de suite : sudo -u librenms /opt/supervision-reseau/outils/collecte_switchs.py --sauvegarde</small></div></div>'; return; }
  const A = I.archives || [], age = (Date.now() - new Date(I.genere)) / 3600000;
  const mo = n => (n / 1024 / 1024).toFixed(1).replace('.', ',') + ' Mo';
  const jourTxt = j => { const t = new Date(j + 'T12:00:00').toLocaleDateString('fr-FR', { weekday:'long', day:'numeric', month:'long' }); return t.charAt(0).toUpperCase() + t.slice(1); };
  const grp = {}; (I.contenu || []).forEach(c => { const k = c.split('/')[0]; grp[k] = (grp[k] || 0) + 1; });
  const noms = { logiciel: 'logiciel et installateur', config: 'configuration', etat: 'mémoires et historiques', public: 'réglages communs, logo', systeme: 'cron, nginx, certificats publics', base: 'cartes personnalisées', 'LISEZMOI.txt': 'mode d\'emploi', 'restaurer.sh': 'script de restauration' };
  zone.innerHTML = `<div class="pa-v-bilan ${age <= 26 ? 'ok' : 'ko'}">${A.length} sauvegarde${A.length > 1 ? 's' : ''} quotidienne${A.length > 1 ? 's' : ''} (7 jours gardés) · dernière le ${new Date(I.genere).toLocaleString('fr-FR')}${age > 26 ? ' · plus de 24 h : vérifier le cron' : ''}</div>` +
    A.map((x, i) => `<div class="pa-sv${i ? '' : ' recente'}"><div class="pa-sv-j"><b>${esc(jourTxt(x.jour))}</b><small>${new Date(x.genere).toLocaleTimeString('fr-FR', { hour:'2-digit', minute:'2-digit' })} · v${esc(x.version)} · ${mo(x.taille)}${i ? '' : ' · la plus récente'}</small></div>
      <a class="ex-btn${i ? ' sec' : ''}" href="sauvegardes/${encodeURIComponent(x.fichier)}" download style="text-decoration:none">Télécharger</a>
      ${admin !== false ? `<button type="button" class="ex-btn sec pa-sv-supp" data-f="${esc(x.fichier)}" title="Supprimer cette sauvegarde du serveur (administrateurs LibreNMS)">Supprimer</button>` : ''}</div>`).join('') +
    (admin === false ? '<div class="pa-v"><b>i</b><div>Suppression des sauvegardes réservée aux administrateurs LibreNMS</div></div>' : '') +
    `<label class="ex-lab">Contenu de chaque sauvegarde</label>` +
    Object.entries(grp).map(([k]) => `<div class="pa-v ok"><b>✓</b><div>${esc(noms[k] || k)}<small>${(I.contenu || []).filter(c => c.split('/')[0] === k).map(c => esc(c)).slice(0, 12).join(' · ')}</small></div></div>`).join('') +
    (I.exclus || []).map(x => `<div class="pa-v av"><b>!</b><div>Non sauvegardé : ${esc(x)}</div></div>`).join('');
  zone.querySelectorAll('.pa-sv-supp').forEach(b => b.onclick = () => supprimerSauvegarde(b));
}
// suppression en deux clics : « Supprimer » puis « Confirmer » (4 s pour confirmer)
async function supprimerSauvegarde(b) {
  if (!b.classList.contains('confirmer')) {
    b.classList.add('confirmer'); b.textContent = 'Confirmer ?';
    clearTimeout(b.m); b.m = setTimeout(() => { b.classList.remove('confirmer'); b.textContent = 'Supprimer'; }, 4000);
    return;
  }
  clearTimeout(b.m); b.disabled = true; b.textContent = 'Suppression…';
  const f = b.dataset.f, ligne = b.closest('.pa-sv');
  const rep = await appelServeur('admin', { action:'supprimer_sauvegarde', fichier:f });
  if (rep && rep.ok) {
    ligne.classList.add('part'); paramMsg(`Sauvegarde supprimée : ${f}.`, 'ok');
    setTimeout(paramSauve, 420);
  } else {
    paramMsg('Suppression impossible : ' + (MOTIFS_SERVEUR[rep && rep.motif] || 'erreur du serveur') + '.', 'ko');
    b.disabled = false; b.classList.remove('confirmer'); b.textContent = 'Supprimer';
  }
}

// ---------------- bouton « Mettre à jour » : relecture immédiate de LibreNMS (actions.php + tâche planifiée --si-demande)
function toastMaj(txt, cls, duree) {
  let t = document.getElementById('toast_maj');
  if (!t) { t = document.createElement('div'); t.id = 'toast_maj'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
  t.className = 'visible ' + (cls || ''); t.innerHTML = `<i></i><span>${esc(txt)}</span>`;
  clearTimeout(toastMaj.m); if (duree) toastMaj.m = setTimeout(() => t.classList.remove('visible'), duree);
}
async function genereIndex() {
  try { const r = await fetch(`donnees/index.json?t=${Date.now()}`, { cache:'no-store' }); return r.ok ? (await r.json()).genere : null; } catch (e) { return null; }
}
async function forcerMaj(e) {
  const b = document.getElementById('b_maj');
  if (b.classList.contains('tourne')) return;
  onde(b, e); b.classList.add('tourne');
  const fin = (txt, cls) => { b.classList.remove('tourne'); toastMaj(txt, cls, 7000); };
  const avant = await genereIndex();
  let rep = null, r429 = false;
  try {
    const r = await fetch('action', { method:'POST', headers:{ 'X-Requested-With':'SupervisionReseau' }, cache:'no-store', credentials:'same-origin', redirect:'manual' });
    if (r.ok) rep = await r.json(); else if (r.status === 429) r429 = true;
  } catch (err) { /* adresse absente : installation incomplète */ }
  if (r429) return fin('Trop de demandes en peu de temps : réessayer dans une minute.', 'av');
  if (!rep || !rep.ok) {
    await charger();
    return fin('Affichage rechargé. La relecture de LibreNMS côté serveur n\'est pas installée (securite/durcir_nginx.sh).', 'av');
  }
  toastMaj(rep.en_cours ? 'Une collecte est déjà en cours : la tienne suivra juste après…' : 'Mise à jour demandée : relecture de LibreNMS dans la minute…', 'attente');
  const t0 = Date.now();
  while (Date.now() - t0 < 6 * 60000) {
    await new Promise(z => setTimeout(z, 6000));
    const g = await genereIndex();
    if (g && g !== avant) {
      await charger();
      return fin(`Données à jour (${new Date(g).toLocaleTimeString('fr-FR', { hour:'2-digit', minute:'2-digit', second:'2-digit' })}).`, 'ok');
    }
    if (Date.now() - t0 > 75000) toastMaj('Collecte en cours sur tous les switchs, encore un instant…', 'attente');
  }
  fin('La mise à jour n\'est pas revenue après 6 minutes : vérifier la ligne « --si-demande » de /etc/cron.d/supervision-reseau.', 'av');
}
document.getElementById('b_maj').addEventListener('click', forcerMaj);
