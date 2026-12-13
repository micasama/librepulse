// 13-groupes-vignettes.js - Supervision Réseau - groupes de l'accueil, catalogue des vignettes et leurs détails
// micasama - licence GPL-3.0-or-later - réalisé avec assistance IA, à relire avant mise en production
// Fichiers chargés dans l'ordre de leur numéro par la page (supervision.html) ; ils partagent la même portée globale.

// ---------------- groupes de l'accueil (vignettes, entités, tableau de bord) : ordre réglable en mode « Organiser »
const BLOCS = ['vignettes', 'entites', 'tableau'];
const blocsListe = () => { const v = PARAM.val.blocs; return Array.isArray(v) && v.length === 3 && BLOCS.every(b => v.includes(b)) ? v : BLOCS; };
function blocsAppliquer(bouge) {
  const L = blocsListe();
  document.querySelectorAll('#blocs > .bloc').forEach(b => {
    const i = L.indexOf(b.dataset.b); b.style.order = i;
    b.querySelector('[data-sens="-1"]').disabled = i === 0; b.querySelector('[data-sens="1"]').disabled = i === L.length - 1;
    if (b.dataset.b === bouge) { b.classList.remove('bouge'); void b.offsetWidth; b.classList.add('bouge'); }
  });
}
document.querySelectorAll('#blocs .bloc-fl').forEach(btn => btn.addEventListener('click', () => {
  const L = [...blocsListe()], b = btn.closest('.bloc').dataset.b, i = L.indexOf(b), j = i + +btn.dataset.sens;
  if (j < 0 || j >= L.length) return;
  [L[i], L[j]] = [L[j], L[i]]; PARAM.local.blocs = L; paramCalcul(); paramEcrire(); blocsAppliquer(b);
  modeBarre();
}));
// ---------------- vignettes de l'accueil : catalogue, choix et ordre (mode « Organiser » : glisser, retirer ×, ajouter +)
// vignettes par type d'appareil : clé -> [type, intitulé, icône] (catalogue TYPES_APPAREILS, 01-commun.js)
const TYPES_APP = Object.fromEntries(TYPES_APPAREILS.map(([t, k, nom, ic]) => [k, [t, nom, ic]]));
const versionCmp = (a, b) => String(a || '').localeCompare(String(b || ''), 'fr', { numeric: true, sensitivity: 'base' });
function etatFirmwares(S) {                     // par modèle : version la plus récente installée dans le parc, switchs en retard
  const M = {};
  S.forEach(x => { if (!x.version) return; (M[x.modele || '?'] = M[x.modele || '?'] || []).push(x); });
  const R = [];
  Object.entries(M).forEach(([m, L]) => { const plus = L.map(x => x.version).sort(versionCmp).pop();
    L.forEach(x => R.push({ x, m, plus, ajour: versionCmp(x.version, plus) >= 0, seul: new Set(L.map(y => y.version)).size === 1 })); });
  return R;
}
const estIgnore = x => (PARAM.val.ignores || []).includes(x.fichier);
const injoignable = x => !x.joignable && !estIgnore(x);          // switch de test ignoré : pas d'alerte
function ignorerBasculer(f) {
  const L = new Set(PARAM.val.ignores || []); L.has(f) ? L.delete(f) : L.add(f);
  paramChanger('ignores', [...L]);
  if (SW && DATA) dessiner(); else if (INDEX) accueil();
}
// Une seule alimentation en service « voulue » : validée par switch (alimUnique) ou pour tout un modèle (alimModeles).
// Seul le rappel est retiré : une vraie panne (alimentation en défaut, « en panne ») reste toujours signalée.
const alimVoulue = x => (PARAM.val.alimUnique || []).includes(x.fichier) || (!!x.modele && (PARAM.val.alimModeles || []).includes(x.modele));
const santeKo = x => x.sa && x.sa[1] > 0, santeAv = x => x.sa && !x.sa[1] && x.sa[2] > 0, santeInfo = x => x.sa && x.sa[6] > 0 && !alimVoulue(x);
function alimValider(champ, cles, oui) {          // champ : 'alimUnique' (fichiers de switchs) ou 'alimModeles' (modèles)
  const L = new Set(PARAM.val[champ] || []); cles.forEach(c => oui ? L.add(c) : L.delete(c));
  paramChanger(champ, [...L].slice(0, 2000));
  if (SW && DATA) dessiner(); else if (INDEX) { vignettesDessiner(); grilleAccueil(); }
}
// ports lents : liste à plat [{x, p, id, d, br, dup, genre, ty, c, v (verdict)}] ; vignettes neutres, jamais en alerte
const lentsListe = (S, k) => S.flatMap(x => (x[k] || []).map(([p, id, d, br, dup, genre, ty, c]) => ({ x, p, id, d, br, dup, genre, ty, c, v: verdictLent(x.fichier, id) })));
const tuileLente = (n, txt, k, coul) => tuile(n, txt, 'lent', '', '', k).replace('<div ', `<div data-lent-coul="${coul}" `).replace(/--p:#[0-9A-Fa-f]{6}/, '--p:' + coul);
function pisteLente(e, v) {
  if (/half/.test(e.dup)) return 'Half duplex : négociation ratée, mettre les deux côtés en automatique';
  if (['onduleur'].includes(e.ty) || /apc|eaton|schneider|riello|socomec/i.test(e.c)) return 'Carte réseau d\'onduleur : souvent normal';
  if (e.ty === 'imprimante' && v === 10) return 'Imprimante ancienne possible : vérifier ses réglages réseau';
  if (e.genre && e.genre !== 'rj45') return 'Port optique : module SFP 100 Mb/s ou réglage forcé ?';
  return v === 100 ? 'Câble ou prise : 2 paires sur 4 (câble ancien, brassage, prise abîmée) ; tester avec un autre cordon' :
    'Câble, prise ou carte réseau : tester avec un autre cordon et un autre port';
}
function detailLents(S, k) {
  const v = k === 'l10' ? 10 : 100, L = lentsListe(S, k), A = L.filter(e => e.v !== 'normal'), N = L.filter(e => e.v === 'normal');
  A.sort((a, b) => (b.v === 'verif') - (a.v === 'verif') || a.x.nom.localeCompare(b.x.nom, 'fr', { numeric: true }));
  const tete = '<thead><tr><th>Switch</th><th>Port</th><th>Branché sur</th><th>Duplex</th><th>Piste</th><th>Verdict</th><th></th></tr></thead>';
  const ligne = e => `<tr data-h="?sw=${encodeURIComponent(e.x.fichier)}&port=${encodeURIComponent(e.id)}&rep=l${v}" tabindex="0" class="${e.v === 'verif' ? 'g-lent' : ''}">${celSw(e.x)}
    <td><b class="dk-port">${esc(e.p)}</b></td><td><span style="display:flex;align-items:center;gap:8px">${e.ty ? pastilleApp(e.ty, e.c, 28) : ''}<span>${esc(e.br || e.d || '—')}${e.br && e.d ? `<small class="dk-sous">${esc(e.d)}</small>` : ''}</span></span></td>
    <td class="dk-nw">${esc(e.dup || '—')}</td><td class="dk-piste">${esc(pisteLente(e, v))}</td><td class="dk-nw">${boutonsLent(e.x.fichier, e.id)}</td><td class="dk-fl">→</td></tr>`;
  let h = `<div class="dk-resume"><span class="puce lent${v}">${A.length} port${A.length > 1 ? 's' : ''} à ${v} Mb/s</span>${A.filter(e => e.v === 'verif').length ? `<span class="puce neutre">dont ${A.filter(e => e.v === 'verif').length} à vérifier</span>` : ''}` +
    `<span class="dk-legende">repère, pas une alerte : « C'est normal » retire un port voulu lent (onduleur, automate…), « À vérifier » le garde et l'inscrit sur la fiche d'intervention</span></div>`;
  h += A.length ? `<div class="dk-defile"><table class="dk-table">${tete}<tbody>${A.slice(0, 400).map(ligne).join('')}</tbody></table></div>` : '<div style="color:var(--gris)">Aucun port à examiner.</div>';
  if (N.length) h += `<details class="dk-plus"><summary>${N.length} port${N.length > 1 ? 's' : ''} jugé${N.length > 1 ? 's' : ''} normal${N.length > 1 ? 'aux' : ''}</summary>
    <div class="dk-defile"><table class="dk-table">${tete}<tbody>${N.map(ligne).join('')}</tbody></table></div></details>`;
  return { html: h, nb: A.length };
}
// ---------------- bornes Wi-Fi suivies en ping par LibreNMS (donnees/bornes.json) : en ligne ou non, où elles sont branchées
// Une borne hors ligne est un avertissement, jamais une panne : elle ne change ni l'état des switchs ni celui des entités.
let BORNES = null, BORNES_CHARGE = false;
async function chargerBornes(force) {
  if (!BORNES_CHARGE || force) {
    BORNES_CHARGE = true;
    try { BORNES = (await (await fetch(`donnees/bornes.json?t=${Date.now()}`, { cache: 'no-store' })).json()).bornes || []; } catch (e) { BORNES = []; }
  }
  return BORNES;
}
const LIEU_BORNE = { lldp: 'prouvé (LLDP)', mac: 'tables MAC', memoire: 'dernier emplacement connu' };
const POE_COURT = { alimente: 'PoE fourni', pret: 'PoE prêt, rien d\'alimenté', desactive: 'PoE désactivé', defaut: 'défaut PoE', test: 'PoE en test' };
function diagBorne(b) {
  if (b.j) return b.c >= 3 ? `Coupe souvent (${b.c} fois en 24 h) : câble, alimentation PoE juste ou borne instable` : '';
  if (!b.f) return 'Emplacement inconnu : jamais vue dans les tables MAC des switchs (borne neuve, ou branchée hors des switchs suivis)';
  if (b.poe === 'defaut') return 'Défaut PoE sur le port : surcharge, câble abîmé ou borne en court-circuit';
  if (b.e === 'down') return 'Port coupé : câble débranché ou abîmé, ou borne hors tension (injecteur, PoE)';
  if (b.e === 'up' && b.poe && b.poe !== 'alimente') return 'Port actif mais PoE non fourni : budget PoE du switch dépassé, ou borne alimentée autrement (injecteur)';
  if (b.e === 'up') return 'Port actif' + (b.poe === 'alimente' ? ' et alimenté' : '') + ' : la borne elle-même (redémarrage, firmware, contrôleur) ou son réseau (VLAN, adresse IP)';
  return 'État du port inconnu : switch non relevé';
}
function detailBornes() {
  const B = BORNES || [], par = {}; (INDEX.switchs || []).forEach(x => par[x.fichier] = x);
  const maint = Date.now() / 1000, K = B.filter(b => !b.j), A = B.filter(b => b.j && b.c >= 3), N = B.filter(b => b.j && b.c < 3);
  const tete = '<thead><tr><th>Borne</th><th>État</th><th>Switch</th><th>Port</th><th>Port et PoE</th><th>Piste</th><th></th></tr></thead>';
  const ligne = b => { const x = par[b.f], vieux = b.vu && maint - b.vu > 86400;
    return `<tr${b.f ? ` data-h="?sw=${encodeURIComponent(b.f)}&port=${encodeURIComponent(b.pid)}" tabindex="0"` : ''} class="${b.j ? '' : 'g-borne-ko'}">
    <td><span style="display:flex;align-items:center;gap:8px">${pastilleApp('borne Wi-Fi', '', 28)}<span><b>${esc(b.n)}</b><small class="dk-sous">${esc(b.i)}${b.m ? ' · ' + esc(b.m.match(/../g).join(':')) : ''}</small></span></span></td>
    <td class="dk-nw">${b.j ? '<span class="puce ok">en ligne</span>' : `<span class="puce av">hors ligne${b.d ? ' depuis ' + esc(depuisTxt(maint - b.d)) : ''}</span>`}${b.c ? `<small class="dk-sous">${b.c} coupure${b.c > 1 ? 's' : ''} en 24 h</small>` : ''}</td>
    ${x ? celSw(x) : `<td>${b.sn ? `<b>${esc(b.sn)}</b>` : '<span style="color:var(--gris)">inconnu</span>'}</td>`}
    <td class="dk-nw">${b.p ? `<b class="dk-port">${esc(b.p)}</b><small class="dk-sous">${esc(LIEU_BORNE[b.l] || '')}${vieux ? ' · vue le ' + esc(new Date(b.vu * 1000).toLocaleDateString('fr-FR')) : ''}</small>` +
      (b.x > 1 ? `<small class="dk-sous" style="color:var(--av)">${b.x} bornes sur ce port : équipement intermédiaire</small>` : '') : '—'}</td>
    <td class="dk-nw">${b.e ? `<span class="puce ${b.e === 'up' ? 'ok' : 'neutre'}">${b.e === 'up' ? 'port actif' : 'port coupé'}</span>` : '—'}${b.poe ? `<small class="dk-sous">${esc(POE_COURT[b.poe] || b.poe)}</small>` : ''}</td>
    <td class="dk-piste">${esc(diagBorne(b) || '—')}</td><td class="dk-fl">${b.f ? '→' : ''}</td></tr>`; };
  K.sort((a, b) => (b.d || 0) - (a.d || 0));
  // pannes groupées : plusieurs bornes hors ligne sur un même switch, c'est le switch, son PoE ou sa liaison montante
  const G = {}; K.forEach(b => { if (b.f) (G[b.f] = G[b.f] || []).push(b); });
  const groupes = Object.entries(G).filter(([, l]) => l.length >= 2).sort((a, b) => b[1].length - a[1].length);
  const dansGroupe = new Set(groupes.flatMap(([, l]) => l));
  const ligneGroupe = ([f, l]) => `<tr class="g-groupe" data-h="?sw=${encodeURIComponent(f)}" tabindex="0"><td colspan="6"><b>${l.length} bornes hors ligne sur ${esc((par[f] || {}).nom || l[0].sn || f)}</b>
    <small class="dk-sous">regarder le switch, son PoE ou sa liaison montante avant les bornes : ${esc(l.map(b => b.n).slice(0, 6).join(', '))}${l.length > 6 ? '…' : ''}</small></td><td class="dk-fl">→</td></tr>` +
    l.map(b => ligne(b).replace('<tr', '<tr data-membre="1"')).join('');
  let h = `<div class="dk-resume"><span class="puce ${K.length ? 'av' : 'ok'}">${K.length} hors ligne</span><span class="puce neutre">${B.length - K.length} en ligne</span>` +
    (A.length ? `<span class="puce neutre">${A.length} qui coupe${A.length > 1 ? 'nt' : ''} souvent</span>` : '') +
    (groupes.length ? `<span class="puce av">${groupes.length} switch${groupes.length > 1 ? 's' : ''} avec plusieurs bornes hors ligne</span>` : '') +
    `<span class="dk-legende">statut ping de LibreNMS ; emplacement prouvé par le LLDP de la borne, sinon par les tables MAC (dernier connu gardé 90 jours) ; avertissement, pas une panne</span></div>`;
  h += K.length + A.length ? `<div class="dk-defile"><table class="dk-table">${tete}<tbody>${groupes.map(ligneGroupe).join('')}${[...K.filter(b => !dansGroupe.has(b)), ...A].slice(0, 500).map(ligne).join('')}</tbody></table></div>` :
    `<div style="color:var(--gris)">${B.length ? 'Toutes les bornes répondent.' : 'Aucune borne Wi-Fi suivie en ping : dans LibreNMS, donner le type « wireless » aux bornes ajoutées en ping seul.'}</div>`;
  if (N.length) h += `<details class="dk-plus"><summary>${N.length} borne${N.length > 1 ? 's' : ''} en ligne</summary>
    <div class="dk-defile"><table class="dk-table">${tete}<tbody>${N.map(ligne).join('')}</tbody></table></div></details>`;
  return { html: h, nb: K.length };
}
const VIGNETTES = {
  switchs: { nom: 'Switchs', ic: 'switch', desc: 'Nombre de switchs supervisés', f: S => tuile(S.length, 'switchs', 'switch') },
  ko: { nom: 'Injoignables', ic: 'erreur', desc: 'Switchs que LibreNMS n\'arrive plus à interroger', f: S => { const n = S.filter(injoignable).length, ig = S.filter(x => !x.joignable && estIgnore(x)).length;
    return tuile(n, 'injoignables' + (ig ? ` (+ ${ig} ignoré${ig > 1 ? 's' : ''})` : ''), 'erreur', n ? 'alerte' : '', '', n || ig ? 'ko' : ''); } },
  actifs: { nom: 'Ports actifs', ic: 'ports', desc: 'Part des ports actifs sur l\'ensemble du parc', f: S => { const a = S.reduce((s, x) => s + x.actifs, 0), t = S.reduce((s, x) => s + x.ports, 0);
    return tuile(t ? Math.round(a / t * 100) : 0, `des ports actifs (${a} / ${t})`, 'ports', '', ' %'); } },
  pe: { nom: 'Ports en erreur', ic: 'erreur', desc: 'Ports actifs dont les erreurs augmentent', f: S => { const n = S.reduce((s, x) => s + x.erreurs, 0); return tuile(n, 'ports en erreur', 'erreur', n ? 'alerte' : '', '', 'pe'); } },
  pc: { nom: 'Ports qui coupent', ic: 'coupure', desc: 'Coupures à surveiller sur 24 h (liaisons, ports importants, ports qui coupent souvent)', f: S => {
    const sv = S.reduce((s, x) => s + cpSurv(x).length, 0), cp = S.reduce((s, x) => s + x.coupures, 0);
    return tuile(sv, `ports qui coupent à surveiller (sur ${cp} coupures en 24 h)`, 'coupure', sv ? 'attention' : '', '', cp ? 'pc' : ''); } },
  pl: { nom: 'Ports libres', ic: 'libre', desc: 'Ports inactifs depuis 30 ou 90 jours, réutilisables', f: S => tuile(S.reduce((s, x) => s + libresDe(x).length, 0), `ports libres depuis ${LIBRES()} jours ou plus`, 'libre', '', '', 'pl') },
  sa: { nom: 'Santé des composants', ic: 'sante', desc: 'Alimentations, ventilateurs, températures, processeur et mémoire : alerte dès qu\'un composant lâche', f: S => {
    const ko = S.filter(santeKo).length, av = S.filter(santeAv).length, ri = S.filter(santeInfo).length, suivis = S.filter(x => x.sa && x.sa[0]).length;
    const plus = [av ? `${av} à surveiller` : '', ri ? `${ri} rappel${ri > 1 ? 's' : ''}` : ''].filter(Boolean).join(' · ');
    return tuile(ko, (ko ? `switch${ko > 1 ? 's' : ''} en panne` : `panne sur ${suivis} switchs`) + (plus ? ` · ${plus}` : ''),
      'sante', ko ? 'alerte' : av ? 'attention' : '', '', suivis ? 'sa' : ''); } },
  fw: { nom: 'Firmwares', ic: 'puce', desc: 'Versions logicielles par modèle : quels switchs ne sont pas à la version la plus récente du parc', f: S => {
    const R = etatFirmwares(S), n = R.filter(r => !r.ajour).length;
    return tuile(n, `switch${n > 1 ? 's' : ''} pas à la dernière version du parc (${new Set(R.map(r => r.m + '|' + r.x.version)).size} versions)`, 'puce', n ? 'attention' : '', '', R.length ? 'fw' : ''); } },
  l10: { nom: 'Ports à 10 Mb/s', ic: 'lent', p: '#60A5FA', desc: 'Ports actifs à 10 Mb/s : repère (câble, négociation, appareil ancien), pas une alerte', f: S => {
    const n = lentsListe(S, 'l10').filter(e => e.v !== 'normal').length; return tuileLente(n, 'ports à 10 Mb/s', 'l10', '#60A5FA'); } },
  l100: { nom: 'Ports à 100 Mb/s', ic: 'lent', p: '#C4B5FD', desc: 'Ports Gigabit actifs à 100 Mb/s : repère (câble à 2 paires, négociation), pas une alerte', f: S => {
    const n = lentsListe(S, 'l100').filter(e => e.v !== 'normal').length; return tuileLente(n, 'ports Gigabit à 100 Mb/s', 'l100', '#C4B5FD'); } },
  wf: { nom: 'Bornes Wi-Fi (ping)', ic: 'wifi', desc: 'Bornes Wi-Fi suivies en ping par LibreNMS : hors ligne, depuis quand, sur quel switch et quel port, avec une piste', f: () => {
    const [t, k, inc] = INDEX.bornes || [0, 0, 0];
    if (!t) return tuile(0, 'borne Wi-Fi suivie en ping (type « wireless » dans LibreNMS)', 'wifi', '', '', 'wf').replace('<div ', '<div data-k="wf" tabindex="0" role="button" ').replace('class="tuile', 'class="tuile clic');
    return k ? tuile(k, `borne${k > 1 ? 's' : ''} Wi-Fi hors ligne sur ${t}`, 'wifi', 'attention', '', 'wf') :
      tuile(t, `bornes Wi-Fi, toutes en ligne${inc ? ` (${inc} sans emplacement connu)` : ''}`, 'wifi', '', '', 'wf'); } },
  sb: { nom: 'Switchs de bureau', ic: 'bureau', desc: 'Mini-switchs suspectés derrière une prise murale : cliquer pour voir où', f: S => {
    const n = S.reduce((s, x) => s + (x.sb || []).length, 0); return tuile(n, 'switchs de bureau suspectés', 'bureau', n ? 'attention' : '', '', n ? 'sb' : ''); } },
  vp: { nom: 'Voisins perdus', ic: 'lien', desc: 'Switchs qui ont perdu d\'un coup tous leurs voisins LLDP/CDP (lecture ratée par LibreNMS) : la carte des liaisons est incomplète pour eux', f: S => {
    const n = S.filter(x => x.vp).length; return tuile(n, `switch${n > 1 ? 's' : ''} sans voisins LLDP depuis la dernière découverte`, 'lien', n ? 'attention' : '', '', n ? 'vp' : ''); } },
  ...Object.fromEntries(Object.entries(TYPES_APP).map(([k, [t, nom, ic]]) => [k, { nom, ic,
    desc: (t === 'client Wi-Fi' ? 'Appareils vus derrière les bornes (téléphones, portables en Wi-Fi)' : t === 'appareil' ? 'Appareils dont le type n\'a pas pu être établi : à corriger à la main' :
      nom + ' vus sur les ports') + ' : cliquer pour voir où, avec le niveau de preuve du type',
    app: true, f: () => { const n = compterGroupes((APP || []).filter(a => a.t === t)); return tuile(n, nom.charAt(0).toLowerCase() + nom.slice(1), ic, '', '', n ? k : ''); } }])),
};
const VIGNETTES_DEF = ['switchs', 'ko', 'actifs', 'pe', 'pc', 'pl', 'sa'];
function vignettesListe() {
  const v = PARAM.val.vignettes;
  return Array.isArray(v) ? [...new Set(v.filter(k => VIGNETTES[k]))].slice(0, 24) : VIGNETTES_DEF;
}
async function chargerAppareils() {
  if (!APP_CHARGE) {
    APP_CHARGE = true;
    try { const j = await (await fetch(`donnees/appareils.json?t=${Date.now()}`, { cache:'no-store' })).json(); APP = j.appareils || []; PORTS_DESC = j.ports || []; } catch (e) { APP = []; PORTS_DESC = []; }
    await chargerManuels(); appliquerManuels(APP);
  }
  return APP;
}
async function vignettesDessiner() {
  const L = vignettesListe(), zone = document.getElementById('tuiles_accueil');
  if (L.some(k => VIGNETTES[k].app) || (DETAIL || '').startsWith('ap_')) { APP_CHARGE = false; await chargerAppareils(); }
  if (L.includes('wf') || DETAIL === 'wf') await chargerBornes(true);
  zone.innerHTML = L.map(k => VIGNETTES[k].f(INDEX.switchs).replace('<div ', `<div data-v="${k}" `)
    .replace('</div>', `<button type="button" class="tuile-retirer" title="Retirer cette vignette" aria-label="Retirer">×</button></div>`)).join('') +
    `<div class="tuile tuile-ajout" role="button" tabindex="0" title="Ajouter une vignette">${icone('plus', 22)}<span>Ajouter une vignette</span><div class="tb-menu" id="vg_menu" hidden></div></div>`;
  compte(zone);
  if (DETAIL && ![...zone.querySelectorAll('[data-k]')].some(t => t.dataset.k === DETAIL)) DETAIL = null;   // vignette retirée
  activerTuiles();
  vignettesBrancher();
}
function vignettesEnregistrer(L) { PARAM.local.vignettes = L; paramCalcul(); paramEcrire(); }
let VG_GLISSE = null;
function vignettesBrancher() {
  const zone = document.getElementById('tuiles_accueil');
  zone.querySelectorAll('.tuile[data-v]').forEach(t => {
    t.draggable = MODE === 'org';
    t.querySelector('.tuile-retirer').onclick = e => { e.stopPropagation(); vignettesEnregistrer(vignettesListe().filter(k => k !== t.dataset.v)); vignettesDessiner(); };
  });
  const aj = zone.querySelector('.tuile-ajout'), menu = document.getElementById('vg_menu');
  aj.onclick = e => {
    if (e.target.closest('#vg_menu')) return;
    e.stopPropagation();
    const L = vignettesListe(), libres = Object.entries(VIGNETTES).filter(([k]) => !L.includes(k));
    menu.innerHTML = libres.length ? libres.map(([k, V]) => `<button type="button" class="tb-choix" data-ajout="${k}"><span class="wg-ic">${icone(V.ic, 18)}</span><span><b>${esc(V.nom)}</b><small>${esc(V.desc)}</small></span><span class="tb-plus">Ajouter</span></button>`).join('')
      : '<div class="tb-bientot">Toutes les vignettes sont déjà affichées.</div>';
    menu.hidden = !menu.hidden;
    menu.querySelectorAll('[data-ajout]').forEach(b => b.onclick = ev => { ev.stopPropagation(); vignettesEnregistrer([...vignettesListe(), b.dataset.ajout]); vignettesDessiner(); });
  };
  if (zone.dataset.dnd) return;
  zone.dataset.dnd = '1';
  zone.addEventListener('dragstart', e => { const t = e.target.closest && e.target.closest('.tuile[data-v]'); if (!t || MODE !== 'org') return;
    VG_GLISSE = t; e.dataTransfer.effectAllowed = 'move'; try { e.dataTransfer.setData('text/plain', ''); } catch (err) { /* rien */ } setTimeout(() => t.classList.add('glisse'), 0); });
  zone.addEventListener('dragover', e => {
    if (!VG_GLISSE) return; e.preventDefault();
    const c = e.target.closest('.tuile[data-v]'); if (!c || c === VG_GLISSE) return;
    const r = c.getBoundingClientRect(); zone.insertBefore(VG_GLISSE, e.clientX > r.left + r.width / 2 ? c.nextSibling : c);
  });
  const fin = () => { if (!VG_GLISSE) return; VG_GLISSE.classList.remove('glisse'); VG_GLISSE = null;
    vignettesEnregistrer([...zone.querySelectorAll('.tuile[data-v]')].map(t => t.dataset.v)); };
  zone.addEventListener('drop', e => { if (VG_GLISSE) { e.preventDefault(); fin(); } });
  zone.addEventListener('dragend', fin);
  document.addEventListener('click', e => { const m = document.getElementById('vg_menu'); if (m && !m.hidden && !e.target.closest('.tuile-ajout')) m.hidden = true; });
}
// détails des nouvelles vignettes
function detailBureau(S) {
  const L = S.flatMap(x => (x.sb || []).map(([p, id, d, niv, ind, n]) => ({ x, p, id, d, niv, ind, n })));
  const h = L.length ? `<div class="dk-defile"><table class="dk-table"><thead><tr><th>Switch</th><th>Localité</th><th>Port</th><th>Description de la prise</th><th class="dk-num">Appareils</th><th>Indice</th><th></th></tr></thead><tbody>` +
    L.map(e => `<tr data-h="?sw=${encodeURIComponent(e.x.fichier)}&port=${encodeURIComponent(e.id)}" tabindex="0" class="g-av">${celSw(e.x)}<td>${esc(e.x.lieu || '—')}</td>
      <td><b class="dk-port">${esc(e.p)}</b></td><td>${esc(e.d || '—')}</td><td class="dk-num">${e.n || '—'}</td><td class="dk-piste">${esc([e.niv, e.ind].filter(Boolean).join(' · ') || '—')}</td><td class="dk-fl">→</td></tr>`).join('') + '</tbody></table></div>' : '<div style="color:var(--gris)">Aucun switch de bureau suspecté.</div>';
  return { html: h, nb: L.length };
}
function detailAppareils(k) {
  const [t, nom] = TYPES_APP[k], S = Object.fromEntries((INDEX ? INDEX.switchs : []).map(x => [x.fichier, x]));
  const L = (APP || []).filter(a => a.t === t).sort((a, b) => String(a.sn).localeCompare(String(b.sn), 'fr', { numeric: true }) || String(a.p).localeCompare(String(b.p), 'fr', { numeric: true }));
  const parSite = {}; L.forEach(a => { const st = (S[a.s] || {}).site || '?'; parSite[st] = (parSite[st] || 0) + 1; });
  const parNiv = {}; L.forEach(a => { parNiv[a.v || 'inconnu'] = (parNiv[a.v || 'inconnu'] || 0) + 1; });
  const h = (L.length ? `<div class="dk-resume">${ordreSites(Object.keys(parSite)).map(st => `<span class="puce neutre">${esc(st)} : ${parSite[st]}</span>`).join('')}` +
    `<span class="dk-legende">type ${Object.keys(NIVEAUX).filter(v => parNiv[v]).map(v => `${v} : ${parNiv[v]}`).join(' · ')}${L.length !== compterGroupes(L) ? ` — ${L.length} cartes réseau pour ${compterGroupes(L)} appareils` : ''}</span></div>` +
    `<div class="dk-defile"><table class="dk-table"><thead><tr><th>${esc(nom)}</th><th>Adresse IP · MAC</th><th>Constructeur · preuve</th><th>Switch</th><th>Port</th><th></th><th></th></tr></thead><tbody>` +
    L.slice(0, 800).map(a => { const x = S[a.s] || { fichier: a.s, nom: a.sn, site: '' };
      return `<tr data-h="?sw=${encodeURIComponent(a.s)}&port=${encodeURIComponent(a.pid)}" tabindex="0"><td><span style="display:flex;align-items:center;gap:10px">${pastilleApp(a.t, a.c, 30)}<span><b>${esc(a.n || a.i || a.m)}</b>${a.w ? ' <span class="puce neutre" title="vu derrière une borne">Wi-Fi</span>' : ''}<small class="dk-sous">${puceNiveau(a.v, a.r)}</small></span></span></td>
        <td class="dk-nw">${esc(a.i || '—')}<small class="dk-sous">${esc(a.m || '')}</small></td><td>${esc(a.c || '—')}<small class="dk-sous">${esc(a.r || '')}</small></td>${celSw(x)}
        <td><b class="dk-port">${esc(a.p)}</b>${a.d ? `<small class="dk-sous">${esc(a.d)}</small>` : ''}</td><td class="dk-nw">${boutonModifier(a.m, a.t, a.v === 'manuel' ? a.n : '')}</td><td class="dk-fl">→</td></tr>`; }).join('') + '</tbody></table></div>' :
    '<div style="color:var(--gris)">Aucun appareil de ce type vu sur les ports.</div>');
  return { html: h, nb: compterGroupes(L) };
}
function detailFirmwares(S) {
  const R = etatFirmwares(S), M = {};
  R.forEach(r => { (M[r.m] = M[r.m] || { L: [], plus: r.plus }).L.push(r); });
  const retard = R.filter(r => !r.ajour).length;
  const lignes = Object.entries(M).map(([m, g]) => { const V = {}; g.L.forEach(r => { V[r.x.version] = (V[r.x.version] || 0) + 1; });
    return { m, g, V, vs: Object.keys(V).sort(versionCmp).reverse(), en: g.L.filter(r => !r.ajour) }; })
    .sort((a, b) => b.en.length - a.en.length || a.m.localeCompare(b.m, 'fr', { numeric: true }));
  const h = `<div class="dk-resume">${retard ? `<span class="puce av">${retard} switch${retard > 1 ? 's' : ''} à mettre à jour</span>` : '<span class="puce ok">tous à la version la plus récente de leur modèle</span>'}` +
    `<span class="puce neutre">${lignes.length} modèles · ${R.length} switchs</span><span class="dk-legende">en vert : la version la plus récente installée dans le parc pour ce modèle (pas forcément la dernière publiée par le constructeur)</span></div>` +
    `<div class="dk-defile"><table class="dk-table"><thead><tr><th>Modèle</th><th class="dk-num">Switchs</th><th>Versions installées</th><th>À mettre à jour</th></tr></thead><tbody>` +
    lignes.map(l => `<tr class="${l.en.length ? 'g-av' : ''}" style="cursor:default"><td><b>${esc(l.m)}</b></td><td class="dk-num">${l.g.L.length}</td>
      <td>${l.vs.map((v, i) => `<span class="fw-v${i ? ' vieux' : ''}" title="${i ? 'plus ancienne' : 'la plus récente du parc'}">${esc(v)}<small>× ${l.V[v]}</small></span>`).join('')}</td>
      <td>${l.en.length ? l.en.map(r => `<a class="fw-sw" href="?sw=${encodeURIComponent(r.x.fichier)}" title="${esc(r.x.version)} → ${esc(r.plus)}">${esc(r.x.nom)}</a>`).join('') : '<span style="color:var(--gris)">—</span>'}</td></tr>`).join('') +
    '</tbody></table></div>';
  return { html: h, nb: lignes.length + ' modèles' };
}
function detailSante(S) {
  const L = S.filter(x => x.sa && x.sa[0] && (x.sa[0] !== 'ok' || santeInfo(x)));
  L.sort((a, b) => b.sa[1] - a.sa[1] || b.sa[2] - a.sa[2] || (b.sa[6] || 0) - (a.sa[6] || 0));
  const suivis = S.filter(x => x.sa && x.sa[0]).length, sans = S.length - suivis;
  let h = `<div class="dk-resume">${L.filter(santeKo).length ? `<span class="puce ko">${L.filter(santeKo).length} switch(s) avec un composant en panne</span>` : '<span class="puce ok">aucun composant en panne</span>'}` +
    `${L.filter(santeAv).length ? `<span class="puce av">${L.filter(santeAv).length} à surveiller</span>` : ''}${L.filter(santeInfo).length ? `<span class="puce info">${L.filter(santeInfo).length} sur une seule alimentation (rappel)</span>` : ''}<span class="dk-legende">${suivis} switchs suivis${sans ? `, ${sans} sans capteur relevé par LibreNMS` : ''}</span></div>`;
  const lignes = L.flatMap(x => (x.sk || []).filter(c => c[2] !== 'info' || !alimVoulue(x)).map(([cat, nom, et, val, crit]) => ({ x, cat, nom, et, val, crit })));
  const rappels = L.filter(santeInfo);
  if (rappels.length) h += `<div class="sa-valider">${icone('info', 14)}<span>Une seule alimentation peut être voulue (switch d'étage, pas de second cordon) : la valider retire le rappel, une vraie panne reste signalée.</span>
    <button type="button" class="dk-ignorer" data-alim-tout="1">Tout valider (${rappels.length})</button></div>`;
  const ligne = e => `<tr data-h="?sw=${encodeURIComponent(e.x.fichier)}#sante" tabindex="0" class="g-${e.et}">${celSw(e.x)}<td><b>${esc(e.cat)}</b><small class="dk-sous">${esc(e.nom)}</small></td>
      <td><span class="puce ${e.et}">${e.et === 'ko' ? ({ Température: 'trop chaud', Processeur: 'saturé', Mémoire: 'saturée' }[e.cat] || 'en panne') : e.et === 'info' ? 'rappel' : 'à surveiller'}</span></td><td class="dk-num">${esc(e.val)}</td>
      <td class="dk-piste">${esc(conseilSante(e.cat, e.et))}${e.et === 'info' ? `<span class="sa-boutons"><button type="button" class="dk-ignorer" data-alim-sw="${esc(e.x.fichier)}">C'est voulu</button>` +
        (e.x.modele ? `<button type="button" class="dk-ignorer" data-alim-modele="${esc(e.x.modele)}" title="Valider pour tous les switchs ${esc(e.x.modele)}">Tout le modèle</button>` : '') + '</span>' : ''}</td><td class="dk-fl">→</td></tr>`;
  h += lignes.length ? `<div class="dk-defile"><table class="dk-table"><thead><tr><th>Switch</th><th>Composant</th><th>État</th><th class="dk-num">Valeur</th><th>Que faire</th><th></th></tr></thead><tbody>` +
    lignes.map(ligne).join('') + '</tbody></table></div>' : '';
  // validations en place : visibles et réversibles
  const vs = S.filter(x => x.sa && x.sa[6] > 0 && alimVoulue(x)), vm = PARAM.val.alimModeles || [];
  if (vs.length || vm.length) h += `<details class="dk-plus"><summary>${vs.length} switch${vs.length > 1 ? 's' : ''} sur une seule alimentation validé${vs.length > 1 ? 's' : ''} (voulu)</summary>
    <div class="sa-valides">${vm.map(m => `<span class="puce neutre">modèle ${esc(m)} <button type="button" class="dk-ignorer" data-alim-modele-non="${esc(m)}">Surveiller à nouveau</button></span>`).join('')}
    ${vs.filter(x => (PARAM.val.alimUnique || []).includes(x.fichier)).map(x => `<span class="puce neutre">${esc(x.nom)} <button type="button" class="dk-ignorer" data-alim-sw-non="${esc(x.fichier)}">Surveiller à nouveau</button></span>`).join('')}</div></details>`;
  return { html: h, nb: L.length };
}
function conseilSante(cat, et) {
  if (et === 'info') return 'Une seule alimentation en service : vérifier que le cordon est branché (pas une panne)';
  return { Alimentation: 'Vérifier le câble et la prise de cette alimentation, sinon la remplacer (le switch tourne sur l\'autre)',
    Ventilateur: 'Ventilateur arrêté ou faible : le remplacer, surveiller la température', Température: 'Vérifier la ventilation de la baie et la climatisation du local',
    Processeur: et === 'ko' ? 'Processeur saturé : boucle réseau, tempête de diffusion ou attaque ?' : 'Charge élevée : à surveiller',
    Mémoire: 'Mémoire presque pleine : redémarrage planifié ou mise à jour du firmware' }[cat] || 'Voir le détail dans LibreNMS (Santé)';
}
