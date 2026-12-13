// 18-appareils.js - Supervision Réseau - appareils branchés : corrections à la main, conventions de nommage, éditeur
// micasama - licence GPL-3.0-or-later - réalisé avec assistance IA, à relire avant mise en production
// Fichiers chargés dans l'ordre de leur numéro par la page (supervision.html) ; ils partagent la même portée globale.

// Corrections à la main (donnees/appareils_manuels.json, écrit par actions.php pour les administrateurs) : elles priment sur
// la détection automatique ; la collecte les applique aussi (outils/reconnaissance.py), la page les applique tout de suite.
let MANUELS = { appareils: {}, motifs: {} };
async function chargerManuels() {
  try {
    const r = await fetch(`donnees/appareils_manuels.json?t=${Date.now()}`, { cache: 'no-store' });
    const j = r.ok ? await r.json() : {};
    MANUELS = { appareils: j.appareils || {}, motifs: j.motifs || {} };
  } catch (e) { MANUELS = { appareils: {}, motifs: {} }; }
  return MANUELS;
}
const macCle = m => String(m || '').toLowerCase();
// applique les corrections à une liste d'appareils (format appareils.json : n, t, v, r, m ; ou fiche de port : nom, type, niveau, preuve, mac)
function appliquerManuels(L, fiche) {
  (L || []).forEach(a => {
    const o = MANUELS.appareils[macCle(fiche ? a.mac : a.m)];
    if (!o) return;
    if (fiche) { a.type = o.t; if (o.n) a.nom = o.n; a.niveau = 'manuel'; a.preuve = 'corrigé à la main'; }
    else { a.t = o.t; if (o.n) a.n = o.n; a.v = 'manuel'; a.r = 'corrigé à la main'; }
  });
  return L;
}
// un appareil = une adresse MAC ; un poste à deux cartes (Wi-Fi et Ethernet, station d'accueil) porte le même nom : compté une fois
const cleGroupe = a => a.n ? 'n:' + String(a.n).toLowerCase() : 'm:' + macCle(a.m);
const compterGroupes = L => new Set(L.map(cleGroupe)).size;
const puceNiveau = (v, r) => { const [c, aide] = NIVEAUX[v] || NIVEAUX.inconnu;
  return `<span class="puce ${c} niv" title="${esc(r || aide)}">${esc(v || 'inconnu')}</span>`; };

// ---------------- éditeur : type et nom d'un appareil (administrateurs)
async function modifierAppareil(mac, type, nom, apres) {
  const d = document.getElementById('d_appareil');
  document.getElementById('ap_mac').textContent = mac;
  const sel = document.getElementById('ap_type');
  sel.innerHTML = TYPES_APPAREILS.map(t => `<option value="${esc(t[0])}"${t[0] === type ? ' selected' : ''}>${esc(t[5])} ${esc(t[0])}</option>`).join('');
  document.getElementById('ap_nom').value = nom || '';
  const deja = !!MANUELS.appareils[macCle(mac)];
  document.getElementById('ap_auto').hidden = !deja;
  const msg = document.getElementById('ap_msg'); msg.textContent = ''; msg.className = 'pa-msg';
  const admin = await roleAdmin();
  document.getElementById('ap_ok').disabled = admin === false;
  if (admin === false) { msg.textContent = 'Modifier un appareil est réservé aux administrateurs LibreNMS.'; msg.className = 'pa-msg ko'; }
  const envoyer = async t => {
    const rep = await appelServeur('admin', { action: 'modifier_appareil', mac: macCle(mac), type: t, nom: document.getElementById('ap_nom').value.trim() });
    if (!rep || !rep.ok) { msg.textContent = 'Enregistrement impossible : ' + (MOTIFS_SERVEUR[rep && rep.motif] || 'erreur du serveur') + '.'; msg.className = 'pa-msg ko'; return; }
    await chargerManuels(); d.close(); if (apres) apres();
  };
  document.getElementById('ap_ok').onclick = e => { e.preventDefault(); envoyer(sel.value); };
  document.getElementById('ap_auto').onclick = e => { e.preventDefault(); envoyer('auto'); };
  d.showModal();
}
const boutonModifier = (mac, type, nom) => mac ? `<button type="button" class="dk-modif" data-modif="${esc(mac)}" data-type="${esc(type)}" data-nom="${esc(nom || '')}" title="Corriger le type ou le nom">Modifier</button>` : '';
function modifBrancher(zone, apres) {
  zone.querySelectorAll('[data-modif]').forEach(b => b.addEventListener('click', e => { e.preventDefault(); e.stopPropagation();
    modifierAppareil(b.dataset.modif, b.dataset.type, b.dataset.nom, apres); }));
}

// ---------------- Paramètres › Appareils : niveaux de preuve et conventions de nommage détectées sur le parc
// Une forme de nom (chiffres remplacés par #) portée par plusieurs appareils presque tous du même type est sans doute une
// convention de nommage : validée par un administrateur, elle devient une preuve pour la collecte (niveau « certain »).
const formeNom = n => { const x = String(n || '').split('.')[0].trim().toLowerCase(); return !x || /^[\d-]+$/.test(x) ? '' : x.replace(/\d/g, '#').slice(0, 40); };
async function paramAppareils() {
  const zone = document.getElementById('pa_app');
  zone.innerHTML = '<div class="pa-v">Lecture…</div>';
  APP_CHARGE = false; await chargerAppareils();
  const admin = await roleAdmin(), A = (APP || []).filter(a => a.t !== 'client Wi-Fi');
  const N = {}; A.forEach(a => { N[a.v || 'inconnu'] = (N[a.v || 'inconnu'] || 0) + 1; });
  const prouve = (N.manuel || 0) + (N.certain || 0) + (N['sûr'] || 0);
  const F = {};
  (APP || []).forEach(a => { const f = formeNom(a.n); if (!f || !f.includes('#') || a.v === 'manuel') return;
    (F[f] = F[f] || {})[a.t] = (F[f][a.t] || 0) + 1; });
  const L = Object.entries(F).map(([f, c]) => { const n = Object.values(c).reduce((x, y) => x + y, 0), [t, k] = Object.entries(c).sort((a, b) => b[1] - a[1])[0];
    return { f, n, t, part: Math.round(k / n * 100), valide: MANUELS.motifs[f] }; })
    .filter(x => x.valide || (x.n >= 3 && x.part >= 80)).sort((a, b) => !!b.valide - !!a.valide || b.n - a.n).slice(0, 60);
  const opt = t => TYPES_APPAREILS.filter(x => x[0] !== 'appareil').map(x => `<option${x[0] === t ? ' selected' : ''}>${esc(x[0])}</option>`).join('');
  zone.innerHTML = `<div class="pa-v ok"><b>✓</b><div>${prouve} appareils branchés sur ${A.length} ont un type prouvé (${A.length ? Math.round(prouve / A.length * 100) : 0} %)` +
    `<small>${Object.keys(NIVEAUX).filter(v => N[v]).map(v => `${v} : ${N[v]}`).join(' · ')} — hors ${(APP || []).length - A.length} clients Wi-Fi</small></div></div>` +
    (L.length ? `<table class="dk-table pa-motifs"><thead><tr><th>Forme du nom</th><th class="dk-num">Appareils</th><th>Type</th><th></th></tr></thead><tbody>${L.map(x =>
      `<tr><td><code>${esc(x.f)}</code></td><td class="dk-num">${x.n}</td><td>${x.valide ? `<span class="puce ok">${esc(x.valide)}</span>` :
        `<select data-forme-type="${esc(x.f)}">${opt(x.t)}</select> <small style="color:var(--gris)">${x.part} % ${esc(x.t)}</small>`}</td>
       <td>${admin === false ? '' : x.valide ? `<button type="button" class="ex-btn sec" data-forme="${esc(x.f)}" data-t="auto">Retirer</button>` :
        `<button type="button" class="ex-btn" data-forme="${esc(x.f)}">Valider</button>`}</td></tr>`).join('')}</tbody></table>` :
      '<div class="pa-v"><b>–</b><div>Aucune convention de nommage détectée<small>Il faut au moins 3 appareils dont le nom a la même forme et presque tous le même type.</small></div></div>') +
    (admin === false ? '<p class="pa-note">Valider une convention est réservé aux administrateurs LibreNMS.</p>' : '');
  zone.querySelectorAll('[data-forme]').forEach(b => b.onclick = async () => {
    const t = b.dataset.t || zone.querySelector(`[data-forme-type="${CSS.escape(b.dataset.forme)}"]`).value;
    b.disabled = true;
    const rep = await appelServeur('admin', { action: 'motif_nom', forme: b.dataset.forme, type: t });
    if (!rep || !rep.ok) { b.disabled = false; return paramMsg('Enregistrement impossible : ' + (MOTIFS_SERVEUR[rep && rep.motif] || 'erreur du serveur') + '.', 'ko'); }
    await chargerManuels(); paramAppareils();
    paramMsg(t === 'auto' ? 'Convention retirée.' : `Convention validée : les appareils ${b.dataset.forme} seront des « ${t} » dès la prochaine collecte (5 min).`, 'ok');
  });
}
