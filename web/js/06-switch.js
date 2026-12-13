// 06-switch.js - Supervision Réseau - page d'un switch (en-tête, vignettes, santé)
// micasama - licence GPL-3.0-or-later - réalisé avec assistance IA, à relire avant mise en production
// Fichiers chargés dans l'ordre de leur numéro par la page (supervision.html) ; ils partagent la même portée globale.

// ------------------------------------------------------------------ un switch
async function charger() {
  if (param.has('vlan') && !SW) return vueVlan();
  if (param.has('dns') && !SW) return DNSP.ouverte ? null : vueDns();
  if (param.has('carte') && !SW) return vueCarte();   // pas d'actualisation automatique : on ne perd pas une saisie
  if (!SW) return accueil();
  document.getElementById('vue_switch').style.display = '';
  try {
    const r = await fetch(`donnees/${SW}.json?t=${Date.now()}`, { cache:'no-store' });
    if (!r.ok) throw new Error(r.status);
    DATA = await r.json();
    await chargerBornes(true);                    // bornes Wi-Fi : affichées dans la fiche du port où elles sont branchées
    await chargerManuels(); DATA.ports.forEach(pt => appliquerManuels(pt.liste_appareils, true));   // corrections à la main
    if (PREMIER && param.get('port')) SEL = param.get('port');
    if (PREMIER && param.get('libres')) reperer('libres', false);
    else if (PREMIER && REP.includes(param.get('rep'))) reperer(param.get('rep'), false);
    else if (PREMIER && param.get('surv')) {      // anciens liens : première catégorie présente
      const k = Object.keys(ALERTES).find(k => DATA.ports.some(ALERTES[k])); if (k) reperer(k, false); }
    dessiner(); PREMIER = false;
  } catch (e) {
    document.getElementById('etat').innerHTML = `<span class="puce ko">Données introuvables pour « ${esc(SW)} »</span>`;
  }
}

const ETAT_SANTE = { ko: 'en panne', av: 'à surveiller', info: 'rappel', ok: 'bon' };
function mesureSante(titre, val, max, unite, seuils, limite) {   // barre fine : valeur / maximum, couleur selon les seuils
  const c = val == null ? 'ok' : val >= seuils[1] ? 'ko' : val >= seuils[0] ? 'av' : 'ok';
  return `<div class="sa-m ${c}" title="${esc(titre)}${limite ? ` (limite ${limite})` : ''}"><small>${titre}</small><span class="sa-barre"><i style="width:${val == null ? 0 : Math.min(100, Math.round(val / max * 100))}%"></i></span><b>${val == null ? '—' : val + unite}</b></div>`;
}
function dessinerSante() {
  const el = document.getElementById('sante'), S = DATA.sante;
  if (!S) { el.hidden = true; return; }
  const C = S.composants || [], n = e => C.filter(c => c.etat === e);
  const ko = n('ko'), av = n('av'), info = n('info'), sw = { fichier: SW, modele: DATA.switch.modele || '' };
  const glob = ko.length ? ['ko', ko.every(c => c.cat === 'Température') ? 'trop chaud' : `${ko.length} composant${ko.length > 1 ? 's' : ''} en panne`] : av.length ? ['av', 'à surveiller'] : C.length ? ['ok', 'bon état'] : ['neutre', 'aucun capteur'];
  const tl = S.temp_limite ? Math.round(+S.temp_limite) : 75;
  const cats = {}; C.filter(c => !['Processeur', 'Mémoire'].includes(c.cat)).forEach(c => (cats[c.cat] = cats[c.cat] || []).push(c));
  const pire = L => L.some(c => c.etat === 'ko') ? 'ko' : L.some(c => c.etat === 'av') ? 'av' : L.some(c => c.etat === 'info') ? 'info' : 'ok';
  const resume = (cat, L) => cat === 'Température' ? `max ${Math.round(Math.max(...L.map(c => parseFloat(c.valeur) || 0)))} °C` :
    ['Alimentation', 'Ventilateur'].includes(cat) ? `${L.filter(c => c.etat === 'ok').length}/${L.length} en service` : `${L.length} capteur${L.length > 1 ? 's' : ''}`;
  const message = c => c.etat === 'info' ? `${esc(c.nom)} inactive : le switch tourne sur une seule alimentation. Vérifier que le cordon est branché (pas une panne).` :
    `${esc(c.cat)} « ${esc(c.nom)} » : ${esc(c.valeur)} — ${esc(conseilSante(c.cat, c.etat))}`;
  el.hidden = false;
  el.innerHTML = `<div class="sa-tete"><span class="sa-ic">${icone('v_sante', 18)}</span><h2>Santé du switch</h2><span class="puce ${glob[0]}">${glob[1]}</span>
      <div class="sa-mesures">${mesureSante('Processeur', S.cpu, 100, ' %', [85, 98])}${mesureSante('Mémoire', S.mem, 100, ' %', [90, 98])}${mesureSante('Température', S.temp, tl, ' °C', [tl - 10, tl], tl + ' °C')}</div></div>` +
    (Object.keys(cats).length ? `<div class="sa-cats">${Object.entries(cats).map(([cat, L]) => `<span class="sa-cat ${pire(L)}"><i></i>${esc(cat)}<em>${resume(cat, L)}</em></span>`).join('')}</div>` : '') +
    [...ko, ...av].map(c => `<div class="sa-msg ${c.etat}">${icone('erreur', 14)}<span>${message(c)}</span></div>`).join('') +
    (info.length ? (alimVoulue(sw) ? `<div class="sa-msg neutre">${icone('info', 14)}<span>Une seule alimentation en service : <b>voulu</b>${(PARAM.val.alimModeles || []).includes(sw.modele) ? ` (validé pour tous les ${esc(sw.modele)})` : ''}. ` +
        `Une vraie panne resterait signalée.</span><button type="button" class="dk-ignorer" id="b_alim_non">Surveiller à nouveau</button></div>` :
      info.map(c => `<div class="sa-msg info">${icone('info', 14)}<span>${message(c)}</span></div>`).join('') +
      `<div class="sa-boutons" style="margin-top:6px"><button type="button" class="dk-ignorer" id="b_alim_ok">C'est voulu</button>` +
      (sw.modele ? `<button type="button" class="dk-ignorer" id="b_alim_modele" title="Valider pour tous les switchs de ce modèle">Voulu pour tout le modèle ${esc(sw.modele)}</button>` : '') + '</div>') : '') +
    (C.length ? `<details class="sa-detail"><summary>Détail des ${C.length} relevés</summary><div class="sa-liste">${C.map(c => `<span class="sa-c ${c.etat}" title="${esc(c.cat)} · ${ETAT_SANTE[c.etat]}"><i></i>${esc(c.nom)}<em>${esc(c.valeur)}</em></span>`).join('')}</div></details>` :
      '<div class="sa-msg neutre"><span>LibreNMS ne relève ni ventilateur, ni alimentation, ni température pour ce switch (module « sensors » de la découverte).</span></div>');
  document.getElementById('b_alim_ok')?.addEventListener('click', () => alimValider('alimUnique', [SW], true));
  document.getElementById('b_alim_modele')?.addEventListener('click', () => alimValider('alimModeles', [sw.modele], true));
  document.getElementById('b_alim_non')?.addEventListener('click', () => {
    if ((PARAM.val.alimUnique || []).includes(SW)) alimValider('alimUnique', [SW], false); else alimValider('alimModeles', [sw.modele], false); });
  if (location.hash === '#sante' && PREMIER) setTimeout(() => el.scrollIntoView({ behavior:'smooth', block:'start' }), 300);
}
function dessiner() {
  const s = DATA.switch, P = DATA.ports;
  dessinerSante();
  document.title = `${s.nom} · switchs`;
  document.getElementById('titre').textContent = s.nom;
  document.getElementById('soustitre').innerHTML = [esc(s.modele), esc(s.ip), s.lieu ? esc(s.lieu) : '', s.version ? 'version ' + esc(s.version) : '']
    .filter(Boolean).join(' · ') + ` · <a href="${lienDev(s.id)}">fiche LibreNMS ↗</a>` +
    (lexFamille(s) ? `<button class="b-fiche b-sec" id="b_lexique" type="button" title="Commandes utiles pour ce modèle : consulter, activer ou désactiver un port, VLAN, PoE, enregistrer">${icone('livre', 13)}Commandes</button>` : '') +
    `<button class="b-fiche b-sec" id="b_mac" type="button" hidden title="Relire tout de suite les adresses MAC de ce switch et les tables ARP (pare-feu, cœurs), au lieu d'attendre la découverte LibreNMS (toutes les 6 heures)">${icone('actu', 13)}Rafraîchir les MAC</button>` +
    `<button class="b-fiche" id="b_rapport" type="button" title="Fiche A4 à imprimer ou à enregistrer en PDF : identité du switch, façade, points d'attention, liaisons, ports libres, tous les ports et une zone de notes"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9V3h12v6"/><rect x="3" y="9" width="18" height="8" rx="2"/><path d="M6 14h12v7H6z"/></svg>Fiche d'intervention (PDF)</button>`;
  const releve = s.releve ? new Date(s.releve.replace(' ', 'T')) : null, age = releve ? (Date.now() - releve) / 60000 : 999;
  document.getElementById('etat').innerHTML =
    `<span class="puce ${s.joignable ? 'ok' : estIgnore({ fichier: SW }) ? 'neutre' : 'ko'}">${s.joignable ? 'Joignable' : 'Injoignable ' + esc(s.raison)}</span>` +
    (!s.joignable || estIgnore({ fichier: SW }) ? ` <button type="button" class="dk-ignorer" id="b_ignorer" title="Switch de test ou hors service : ne plus compter ni afficher l'alerte « injoignable »">${estIgnore({ fichier: SW }) ? 'Alerter à nouveau' : 'Ignorer cette alerte'}</button>` : '') +
    `<div style="margin-top:4px">Relevé LibreNMS ${releve ? releve.toLocaleTimeString('fr-FR', {hour:'2-digit', minute:'2-digit'}) : '—'}` +
    (age > 15 ? ' <span class="puce av">ancien</span>' : '') + ` · en service depuis ${duree(s.uptime)}</div>` +
    `<div style="margin-top:2px" id="etat_mac">${macLigne(s.id, s.mac)}</div>`;
  macBoutonSwitch(s);
  document.getElementById('b_ignorer')?.addEventListener('click', () => ignorerBasculer(SW));

  const actifs = P.filter(p => p.etat === 'up').length, err = P.filter(p => p.erreurs > 0).length;
  const vois = P.filter(p => p.voisins.some(voisinReseau)).length, cp = P.reduce((a, p) => a + (p.coupures || 0), 0);
  const sat = P.filter(p => p.util >= 70).length, sb = P.filter(p => p.switch_bureau).length, svp = P.filter(cpSurvPort).length;
  const nRep = Object.fromEntries(Object.entries(ALERTES).map(([k, f]) => [k, P.filter(f).length]));
  const tr = P.reduce((a, p) => a + p.entree + p.sortie, 0), nl = P.filter(p => estLibre(p)).length;
  const avecPoe = P.some(p => p.poe), npoe = P.filter(p => p.poe === 'alimente').length, dpoe = P.filter(p => p.poe === 'defaut').length;
  document.getElementById('tuiles').innerHTML =
    tuile(actifs, `ports actifs sur ${P.length}`, 'ports') + tuile(vois, 'liaisons réseau', 'lien') +
    tuile(Math.round(tr / 1e6), 'Mbit/s au total', 'charge') + tuile(cp, svp ? `coupures sur 24 h · ${svp} port${svp > 1 ? 's' : ''} à surveiller` : 'coupures sur 24 h (postes éteints ou en veille)', 'coupure', svp ? 'attention' : '', '', svp ? 'cp' : '') +
    tuile(err, 'ports en erreur', 'erreur', err ? 'alerte' : '', '', 'er') + tuile(sat, 'ports chargés ≥ 70 %', 'charge', sat ? 'attention' : '', '', 'au') +
    (sb ? tuile(sb, 'switchs de bureau suspectés', 'bureau', 'attention', '', 'au') : '') +
    tuile(nl, `ports libres (≥ ${LIBRES()} jours)`, 'libre', '', '', 'libres') +
    (avecPoe ? tuile(npoe, `ports alimentés en PoE${dpoe ? ` · ${dpoe} en défaut` : ''}`, 'poe', dpoe ? 'attention' : '', '', dpoe ? 'au' : '') : '');
  compte(document.getElementById('tuiles'));
  document.querySelectorAll('#tuiles .tuile.clic').forEach(t => {
    t.classList.toggle('ouverte', REPERER === t.dataset.k);
    t.title = 'Cliquer pour repérer ' + { cp: 'les ports qui coupent', er: 'les ports en erreur', au: 'ces ports', libres: 'les ports libres' }[t.dataset.k] + ' sur la façade';
    t.onclick = e => { onde(t, e); reperer(t.dataset.k); };
  });

  document.getElementById('legende').innerHTML =
    [[COUL[100],'10/100M'],[COUL[1000],'1G'],[COUL[10000],'10G'],[COUL[25000],'25G et plus'],[COUL.off,'inactif'],[COUL.admin,'désactivé']]
      .map(([c, t]) => `<span><i style="background:${c}"></i>${t}</span>`).join('') +
    `<span class="filtre${NOMS ? ' actif' : ''}" id="b_noms" style="margin-left:auto">Afficher les appareils sur la façade</span>` +
    [['cp', 'Coupures', `Liaison coupée ou port coupé ${SEUIL_CP()} fois et plus en 24 h`], ['er', 'Erreurs', 'Ports en erreur : câble, prise, duplex'],
     ['au', 'Autres alertes', 'Charge ≥ 70 %, switch de bureau suspecté, PoE en défaut']]
      .filter(([k]) => nRep[k]).map(([k, t, aide]) => `<span class="filtre rep-${k}${REPERER === k ? ' actif' : ''}" id="b_rep_${k}" data-rep="${k}" title="Repérer sur la façade : ${aide}">${t}<span class="nb">${nRep[k]}</span></span>`).join('') +
    `<span class="filtre${REPERER === 'libres' ? ' actif' : ''}" id="b_libres" title="Fait ressortir les ports inactifs depuis le seuil choisi">Repérer les ports libres</span>${seuilBoutons()}` +
    [[10, 'Repérer les ports à 10 Mb/s', 'port actif à 10 Mb/s : câble abîmé, négociation ratée ou appareil ancien'],
     [100, 'Repérer les ports à 100 Mb/s', 'port Gigabit actif à 100 Mb/s : souvent un câble à 2 paires ou abîmé']]
      .map(([v, t, aide]) => { const n = P.filter(p => lentVu(SW, p) === v).length;
        return n ? `<span class="filtre rep-l${v}${REPERER === 'l' + v ? ' actif' : ''}" data-rep="l${v}" title="${aide} (repère, pas une alerte)">${t}<span class="nb">${n}</span></span>` : ''; }).join('') +
    (P.some(p => lentVu(SW, p)) ? '<span><i class="leg-l10"></i>10 Mb/s</span><span><i class="leg-l100"></i>100 Mb/s (port Gigabit)</span>' : '') +
    '<span><i style="border:2px solid #F87171"></i>erreurs</span><span>voyant vert = activité</span><span>● voisin LLDP</span><span>▲ switch de bureau suspecté</span>' +
    (avecPoe ? '<span><b style="color:#FDE047">⚡</b> alimenté en PoE</span>' : '');

  document.getElementById('b_noms').onclick = () => { NOMS = !NOMS; dessiner(); };
  document.getElementById('b_libres').onclick = () => reperer('libres');
  document.querySelectorAll('#legende [data-rep]').forEach(b => b.onclick = () => reperer(b.dataset.rep));
  seuilActiver(document.getElementById('legende'), () => dessiner());
  document.getElementById('facades').classList.toggle('reperer-libres', REPERER === 'libres');
  ['cp', 'er', 'au', 'l10', 'l100'].forEach(k => document.getElementById('facades').classList.toggle('reperer-' + k, REPERER === k));
  document.getElementById('facades').innerHTML = DATA.membres.map(m => svgMembre(m, P.filter(p => p.membre === m.membre))).join('');
  document.querySelectorAll('svg .port').forEach(g => {
    const p = P.find(x => String(x.id) === g.dataset.id);
    g.addEventListener('mousemove', ev => bulle(ev, p)); g.addEventListener('mouseleave', () => bulle(null));
    g.addEventListener('click', () => ouvrir(p.id));
  });
  liste();
  if (SEL) ouvrir(SEL, true);
}

const _mesure = document.createElement('canvas').getContext('2d');
function largeurTexte(t) { _mesure.font = '11px Arial'; return _mesure.measureText(t).width; }
