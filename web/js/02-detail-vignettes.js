// 02-detail-vignettes.js - Supervision Réseau - détail des vignettes de l'accueil (tableaux)
// micasama - licence GPL-3.0-or-later - réalisé avec assistance IA, à relire avant mise en production
// Fichiers chargés dans l'ordre de leur numéro par la page (supervision.html) ; ils partagent la même portée globale.

// ------------------------------------------------------------------ détail des tuiles de l'accueil
let DETAIL = null;
function activerTuiles() {
  document.querySelectorAll('#tuiles_accueil .tuile.clic').forEach(t => {
    if (t.dataset.k === DETAIL) t.classList.add('ouverte');
    const f = e => { if (MODE === 'org' || e.target.closest('.tuile-retirer')) return; onde(t, e); DETAIL = DETAIL === t.dataset.k ? null : t.dataset.k; afficherDetail(true); };
    t.onclick = f; t.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); f(e); } };
  });
  afficherDetail(false);
}
// ---- détail « Ports en erreur » et « Coupures » : tableaux alignés, raison de chaque alerte, piste de cause
const ilYa = s => s == null || s < 0 ? '—' : s < 90 ? 'à l\'instant' : s < 3600 ? `il y a ${Math.round(s / 60)} min` : s < 86400 ? `il y a ${Math.round(s / 3600)} h` : `il y a ${Math.round(s / 86400)} j`;
const depuisTxt = s => s == null || s < 0 ? '' : s < 90 ? 'à l\'instant' : s < 3600 ? `${Math.round(s / 60)} min` : s < 86400 ? `${Math.round(s / 3600)} h` : `${Math.round(s / 86400)} j`;
const nbFr = (n, d = 1) => (+n).toLocaleString('fr-FR', { maximumFractionDigits: d });
const ageCollecte = () => INDEX && INDEX.genere ? Math.max(0, (Date.now() - new Date(INDEX.genere)) / 1000) : 0;
function graviteErreur(e) {                      // e : { n err/s, taux % des paquets ou null }
  if (e.taux != null) return e.taux >= 1 ? ['ko', 'forte'] : e.taux >= 0.05 ? ['av', 'moyenne'] : ['neutre', 'faible'];
  return e.n >= 100 ? ['ko', 'forte'] : e.n >= 5 ? ['av', 'moyenne'] : ['neutre', 'faible'];
}
function pisteErreur(e) {
  if (e.duplex === 'half duplex') return 'Half duplex : négociation à vérifier (automatique des deux côtés)';
  if (e.genre && e.genre !== 'rj45') return 'Optique : nettoyer ou changer la jarretière, vérifier le SFP' + (e.dbm != null && e.dbm !== '' ? ` (${nbFr(e.dbm)} dBm)` : '');
  if (e.ein > 3 * e.eout) return 'Surtout en réception : câble, prise murale ou carte réseau de l\'appareil';
  if (e.eout > 3 * e.ein) return 'Surtout en émission : port du switch ou appareil en face saturé';
  return 'Câble ou prise à tester (testeur, autre port)';
}
const celSw = x => `<td><a href="?sw=${encodeURIComponent(x.fichier)}"><b>${esc(x.nom)}</b></a><small class="dk-sous">${esc(x.site || '')}</small></td>`;
function detailErreurs(S) {
  const age = ageCollecte(), L = [], F = [];
  S.forEach(x => {
    (x.pe || []).forEach(([p, id, n, d, et, ein, eout, taux, vit, duplex, br, genre, dbm]) =>
      L.push({ x, p, id, n: +n, d, ein: +(ein ?? n), eout: +(eout ?? 0), taux: taux == null ? null : +taux, vit, duplex: duplex || '', br: br || '', genre, dbm }));
    (x.pef || []).forEach(([p, id, n, d, dep, br]) => F.push({ x, p, id, n: +n, d, dep, br: br || '' }));
  });
  L.forEach(e => { e.g = graviteErreur(e); });
  const rang = { ko: 0, av: 1, neutre: 2 };
  L.sort((a, b) => rang[a.g[0]] - rang[b.g[0]] || (b.taux ?? -1) - (a.taux ?? -1) || b.n - a.n);
  const comptes = ['ko', 'av', 'neutre'].map(k => L.filter(e => e.g[0] === k).length);
  let h = `<div class="dk-resume">${comptes[0] ? `<span class="puce ko">${comptes[0]} forte${comptes[0] > 1 ? 's' : ''}</span>` : ''}${comptes[1] ? `<span class="puce av">${comptes[1]} moyenne${comptes[1] > 1 ? 's' : ''}</span>` : ''}` +
    `${comptes[2] ? `<span class="puce neutre">${comptes[2]} faible${comptes[2] > 1 ? 's' : ''}</span>` : ''}${!L.length ? '<span class="puce ok">aucun port actif en erreur</span>' : ''}` +
    `<span class="dk-legende">forte : plus de 1 % des paquets abîmés · moyenne : plus de 0,05 % (ou 5 err/s sans compteur de paquets)</span></div>`;
  if (L.length) h += `<div class="dk-defile"><table class="dk-table"><thead><tr><th>Switch</th><th>Port</th><th>Branché sur</th><th class="dk-num">Erreurs</th><th class="dk-num">Part des paquets</th><th>Lien</th><th>Piste</th><th></th></tr></thead><tbody>` +
    L.slice(0, 200).map(e => `<tr data-h="?sw=${encodeURIComponent(e.x.fichier)}&port=${encodeURIComponent(e.id)}&rep=er" tabindex="0" class="g-${e.g[0]}">${celSw(e.x)}
      <td><b class="dk-port">${esc(e.p)}</b></td><td>${esc(e.br || e.d || '—')}${e.br && e.d ? `<small class="dk-sous">${esc(e.d)}</small>` : ''}</td>
      <td class="dk-num"><b>${nbFr(e.n, e.n < 10 ? 2 : 0)} err/s</b><small class="dk-sous">entrée ${nbFr(e.ein, 2)} · sortie ${nbFr(e.eout, 2)}</small></td>
      <td class="dk-num">${e.taux != null ? `<span class="puce ${e.g[0]}">${nbFr(e.taux, e.taux < 0.1 ? 3 : 2)} %</span>` : `<span class="puce ${e.g[0]}">${e.g[1]}</span>`}</td>
      <td class="dk-nw">${e.vit ? vitesse(e.vit) : '—'}${e.duplex ? `<small class="dk-sous">${esc(e.duplex)}</small>` : ''}</td>
      <td class="dk-piste">${esc(pisteErreur(e))}</td><td class="dk-fl">→</td></tr>`).join('') + '</tbody></table></div>';
  if (F.length) {
    F.sort((a, b) => b.n - a.n);
    h += `<details class="dk-plus"><summary>${F.length} port${F.length > 1 ? 's' : ''} coupé${F.length > 1 ? 's' : ''} avec des erreurs avant la coupure (valeur figée, sans alerte)</summary>
      <p class="dk-note">LibreNMS garde sur un port coupé le débit d'erreurs de son dernier relevé actif : ce chiffre ne bouge plus et ne veut pas dire que le port se dégrade. À regarder seulement si ce port devrait être actif (rebrancher, puis surveiller).</p>
      <div class="dk-defile"><table class="dk-table"><thead><tr><th>Switch</th><th>Port</th><th>Branché sur</th><th class="dk-num">Dernière valeur</th><th>Coupé depuis</th><th></th></tr></thead><tbody>` +
      F.slice(0, 200).map(e => `<tr data-h="?sw=${encodeURIComponent(e.x.fichier)}&port=${encodeURIComponent(e.id)}" tabindex="0">${celSw(e.x)}<td><b class="dk-port">${esc(e.p)}</b></td>
        <td>${esc(e.br || e.d || '—')}</td><td class="dk-num">${nbFr(e.n, 0)} err/s</td><td>${e.dep != null ? depuisTxt(e.dep + age) : '—'}</td><td class="dk-fl">→</td></tr>`).join('') + '</tbody></table></div></details>';
  }
  return { html: h, nb: L.length };
}
function raisonCoupure(cr, n) {                  // pourquoi la coupure est signalée, en une phrase
  const R = [];
  if (cr && cr.startsWith('liaison vers ')) R.push(`Liaison réseau vers ${cr.slice(13)} : tout ce qui est derrière a été coupé`);
  else if (cr === 'port optique') R.push('Port optique : en général une liaison ou un serveur');
  else if (cr === 'lien 10G') R.push('Lien 10 Gbit/s : liaison ou serveur');
  else if (cr && cr.startsWith('port signalé : ')) R.push(`Description importante (« ${cr.slice(15)} ») : serveur, borne, caméra…`);
  if (n >= SEUIL_CP()) R.push(`Coupé ${n} fois en 24 h (seuil ${SEUIL_CP()}) : câble, prise ou carte réseau instable`);
  return R.length ? R : ['Poste ou appareil d\'accès : arrêt ou mise en veille, rien à faire'];
}
function detailCoupures(S) {
  const age = ageCollecte(), maintenant = Date.now() / 1000, A = [], B = [];
  S.forEach(x => (x.pc || []).forEach(([p, id, n, d, et, cr, der, dep, br]) => {
    const e = { x, p, id, n: +n, d: d || '', et, cr: cr || '', der, dep, br: br || '' };
    e.sv = !!e.cr || e.n >= SEUIL_CP(); e.bas = et !== 'up';
    (e.sv ? A : B).push(e);
  }));
  A.sort((a, b) => (b.bas && !!b.cr) - (a.bas && !!a.cr) || !!b.cr - !!a.cr || b.n - a.n);
  B.sort((a, b) => b.n - a.n);
  const tjr = A.filter(e => e.bas).length;
  const ligne = e => `<tr data-h="?sw=${encodeURIComponent(e.x.fichier)}&port=${encodeURIComponent(e.id)}${e.sv ? '&rep=cp' : ''}" tabindex="0" class="${e.sv && e.bas ? 'g-ko' : e.sv ? 'g-av' : ''}">${celSw(e.x)}
    <td><b class="dk-port">${esc(e.p)}</b></td><td>${esc(e.br || e.d || '—')}${e.br && e.d ? `<small class="dk-sous">${esc(e.d)}</small>` : ''}</td>
    <td class="dk-piste">${raisonCoupure(e.cr, e.n).map(esc).join('<br>')}</td>
    <td class="dk-num"><span class="puce ${e.sv ? 'av' : 'neutre'}">${e.n}</span></td>
    <td class="dk-nw">${e.der ? ilYa(maintenant - e.der) : '—'}</td>
    <td class="dk-nw">${e.bas ? `<span class="puce ko">coupé${e.dep != null ? ' depuis ' + depuisTxt(e.dep + age) : ''}</span>` : `<span class="puce ok">rétabli${e.dep != null ? ' depuis ' + depuisTxt(e.dep + age) : ''}</span>`}</td><td class="dk-fl">→</td></tr>`;
  const tete = '<thead><tr><th>Switch</th><th>Port</th><th>Branché sur</th><th>Pourquoi c\'est signalé</th><th class="dk-num">Coupures</th><th>Dernière</th><th>Maintenant</th><th></th></tr></thead>';
  let h = `<div class="dk-resume">${A.length ? `<span class="puce av">${A.length} à surveiller</span>` : '<span class="puce ok">aucune coupure à surveiller</span>'}` +
    `${tjr ? `<span class="puce ko">dont ${tjr} toujours coupé${tjr > 1 ? 's' : ''}</span>` : ''}${B.length ? `<span class="puce neutre">${B.length} poste${B.length > 1 ? 's' : ''} : rien à faire</span>` : ''}` +
    `<span class="dk-legende">signalé : liaison, port optique ou 10G, description importante (serveur, borne…), ou ${SEUIL_CP()} coupures et plus</span></div>`;
  if (A.length) h += `<div class="dk-defile"><table class="dk-table">${tete}<tbody>${A.slice(0, 200).map(ligne).join('')}</tbody></table></div>`;
  if (B.length) h += `<details class="dk-plus"><summary>${B.length} poste${B.length > 1 ? 's' : ''} et appareil${B.length > 1 ? 's' : ''} d'accès coupé${B.length > 1 ? 's' : ''} moins de ${SEUIL_CP()} fois (arrêt, veille : rien à faire)</summary>
    <div class="dk-defile"><table class="dk-table">${tete}<tbody>${B.slice(0, 300).map(ligne).join('')}</tbody></table></div></details>`;
  return { html: h, nb: A.length + B.length };
}
function afficherDetail(defiler) {
  const boite = document.getElementById('detail_kpi'), zone = document.getElementById('detail_kpi_in');
  document.querySelectorAll('#tuiles_accueil .tuile').forEach(t => t.classList.toggle('ouverte', t.dataset.k === DETAIL));
  if (!DETAIL || !INDEX) { boite.classList.remove('ouvert'); return; }
  const S = INDEX.switchs, L = [];
  let titre, ic, aide;
  let entete = '', corps = null, nb = null;
  if (DETAIL === 'pl') {
    titre = 'Ports libres'; ic = 'libre';
    aide = `Ports de façade inactifs depuis ${LIBRES()} jours ou plus (ou jamais vus actifs), sans voisin réseau : utilisables pour un brassage ou un nouveau poste. ` +
      'Vérifier la description avant de les réattribuer. Le suivi commence à l\'installation (et au dernier démarrage de chaque switch) : il s\'affine avec le temps.';
    const parSite = {};
    S.forEach(x => { const l = libresDe(x); if (!l.length) return; parSite[x.site] = (parSite[x.site] || 0) + l.length;
      L.push({ h: `?sw=${encodeURIComponent(x.fichier)}&libres=1`, a: x.nom, b: x.site, n: l.length,
        c: l.slice(0, 14).map(([p, , j, , jamais]) => `${p}${jamais ? '*' : ''}`).join(', ') + (l.length > 14 ? ` … (+${l.length - 14})` : ''),
        v: `<span class="puce libre">${l.length} libre${l.length > 1 ? 's' : ''}</span>` }); });
    L.sort((u, v) => INDEX.sites.indexOf(u.b) - INDEX.sites.indexOf(v.b) || v.n - u.n);
    entete = `<div style="display:flex;flex-wrap:wrap;gap:6px;margin:0 0 10px">${INDEX.sites.filter(x => parSite[x]).map(x =>
      `<span class="puce libre">${esc(x)} : ${parSite[x]}</span>`).join('')}</div>`;
    if (!S.some(x => x.pl !== undefined)) aide += ' Détail indisponible : attendre la prochaine collecte (5 min).';
    else aide += ' * jamais vu actif.';
  } else if (DETAIL === 'ko') {
    titre = 'Switchs injoignables'; ic = 'erreur'; aide = 'LibreNMS n\'arrive plus à les interroger (ping ou SNMP). « Ignorer » retire l\'alerte d\'un switch de test ou hors service (réglage du navigateur, commun à tous par Paramètres › Enregistrement).';
    S.filter(x => !x.joignable).sort((a, b) => estIgnore(a) - estIgnore(b)).forEach(x => L.push({ h: `?sw=${encodeURIComponent(x.fichier)}`, a: x.nom, b: x.ip || '', c: [x.modele, x.lieu].filter(Boolean).join(' · '),
      v: (estIgnore(x) ? '<span class="puce neutre">ignoré</span>' : '<span class="puce ko">injoignable</span>') +
         ` <button type="button" class="dk-ignorer" data-ignorer="${esc(x.fichier)}">${estIgnore(x) ? 'Alerter à nouveau' : 'Ignorer'}</button>` }));
  } else if (DETAIL === 'l10' || DETAIL === 'l100') {
    titre = DETAIL === 'l10' ? 'Ports à 10 Mb/s' : 'Ports Gigabit à 100 Mb/s'; ic = 'lent';
    const R = detailLents(S, DETAIL); corps = R.html; nb = R.nb;
    aide = DETAIL === 'l10' ? 'Ports actifs négociés à 10 Mb/s : câble ou prise abîmé, négociation ratée, ou appareil très ancien. Un repère, pas une alerte.' :
      'Ports capables du Gigabit mais négociés à 100 Mb/s : souvent un câble qui ne fait passer que 2 paires sur 4. Les ports 10/100 par construction ne sont pas listés.';
  } else if (DETAIL === 'wf') {
    titre = 'Bornes Wi-Fi'; ic = 'wifi';
    const R = detailBornes(); corps = R.html; nb = R.nb;
    aide = 'Bornes suivies en ping par LibreNMS (type « wireless », sans SNMP). Pour chacune : le switch et le port où elle est branchée (adresse IP, puis MAC, puis port d\'accès), l\'état de ce port et son PoE, et la piste la plus probable quand elle ne répond plus.';
  } else if (DETAIL === 'vp') {
    titre = 'Switchs qui ont perdu leurs voisins'; ic = 'lien';
    aide = 'À la dernière découverte, LibreNMS n\'a relu aucun voisin LLDP/CDP pour ces switchs alors qu\'il en connaissait au passage précédent : ' +
      'le plus souvent, la lecture SNMP a expiré (switch chargé, beaucoup de ports). Leurs liaisons manquent sur la carte jusqu\'à la découverte suivante (6 h). ' +
      'Si cela se répète, augmenter le délai SNMP du switch dans LibreNMS (Paramètres de l\'équipement › SNMP). Relancer tout de suite : sudo -u librenms /opt/librenms/lnms device:discover <switch> -m discovery-protocols';
    S.filter(x => x.vp).forEach(x => L.push({ h: `?sw=${encodeURIComponent(x.fichier)}`, a: x.nom, b: x.ip || '', c: x.modele || '',
      v: `<span class="puce av">${x.vp} voisins → 0</span>` }));
  } else if (DETAIL === 'sb') {
    titre = 'Switchs de bureau suspectés'; ic = 'bureau';
    const R = detailBureau(S); corps = R.html; nb = R.nb;
    aide = 'Prises murales derrière lesquelles on voit plusieurs appareils, ou un switch : souvent un mini-switch posé sur un bureau. Localité : lieu du switch dans LibreNMS ; description : repère de la prise.';
  } else if (TYPES_APP[DETAIL]) {
    titre = TYPES_APP[DETAIL][1]; ic = TYPES_APP[DETAIL][2];
    const R = detailAppareils(DETAIL); corps = R.html; nb = R.nb;
    aide = 'Appareils vus sur les ports d\'accès (tables MAC et ARP relevées par LibreNMS, nom par le DNS), une fois chacun, sur leur port d\'accès. ' +
      'Sous chaque nom, le niveau de preuve du type : certain (LibreNMS, LLDP, nom, motif de nommage), sûr (constructeur qui ne fait que ce type), ' +
      'probable (constructeur à plusieurs métiers). « Modifier » corrige le type ou le nom (administrateurs) ; la correction prime toujours.';
  } else if (DETAIL === 'fw') {
    titre = 'Firmwares des switchs'; ic = 'puce';
    const R = detailFirmwares(S); corps = R.html; nb = R.nb;
    aide = 'Version logicielle de chaque switch, regroupée par modèle. Un switch est « à mettre à jour » quand un autre switch du même modèle a une version plus récente.';
  } else if (DETAIL === 'sa') {
    titre = 'Santé des composants'; ic = 'sante';
    const R = detailSante(S); corps = R.html; nb = R.nb;
    aide = 'Capteurs relevés par LibreNMS : alimentations, ventilateurs, températures (limites du constructeur), processeur et mémoire. Une alimentation ou un ventilateur en panne est une alerte critique.';
  } else if (DETAIL === 'pe') {
    titre = 'Ports en erreur'; ic = 'erreur';
    const R = detailErreurs(S); corps = R.html; nb = R.nb;
    aide = 'Ports actifs dont les compteurs d\'erreurs augmentent (trames abîmées reçues ou émises). La part des paquets indique la gravité ; ' +
      'la colonne « Piste » donne la cause la plus probable. Les ports coupés ne sont plus comptés : LibreNMS y garde une valeur figée.';
  } else {
    titre = 'Coupures de ports sur 24 h'; ic = 'coupure';
    const R = detailCoupures(S); corps = R.html; nb = R.nb;
    aide = 'Passages à l\'état « down » relevés par LibreNMS depuis 24 h. Chaque ligne dit pourquoi elle est signalée et si le port est toujours coupé.';
  }
  zone.innerHTML = `<div class="carte"><div class="site-titre" style="margin:0 0 4px">${icone(ic, 18)}<h2>${titre}</h2><small>${nb !== null ? nb : DETAIL === 'pl' ? L.reduce((a, l) => a + l.n, 0) + ' sur ' + L.length + ' switchs' : L.length}</small>${DETAIL === 'pl' ? seuilBoutons() : DETAIL === 'pc' ? seuilCpBoutons() : ''}</div>
    <div style="color:var(--gris);font-size:12.5px;margin:0 0 10px">${aide} Cliquer sur une ligne pour ouvrir la façade.</div>${entete}` + (corps !== null ? corps :
    L.slice(0, 200).map((l, i) => `<a class="dk-ligne" style="animation-delay:${Math.min(i, 15) * 30}ms" href="${l.h}"><b>${esc(l.a)}</b><span>${esc(l.b)}</span><small>${esc(l.c)}</small><span class="dk-val">${l.v} →</span></a>`).join('') +
    (L.length ? '' : '<div style="color:var(--gris)">Rien à signaler.</div>')) + '</div>';
  zone.querySelectorAll('[data-ignorer]').forEach(b => b.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); ignorerBasculer(b.dataset.ignorer); }));
  lentBrancher(zone);
  modifBrancher(zone, async () => { APP_CHARGE = false; await vignettesDessiner(); afficherDetail(false); });
  const clic = (sel, f) => zone.querySelectorAll(sel).forEach(b => b.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); f(b); }));
  clic('[data-alim-sw]', b => alimValider('alimUnique', [b.dataset.alimSw], true));
  clic('[data-alim-modele]', b => alimValider('alimModeles', [b.dataset.alimModele], true));
  clic('[data-alim-tout]', () => alimValider('alimUnique', INDEX.switchs.filter(santeInfo).map(x => x.fichier), true));
  clic('[data-alim-sw-non]', b => alimValider('alimUnique', [b.dataset.alimSwNon], false));
  clic('[data-alim-modele-non]', b => alimValider('alimModeles', [b.dataset.alimModeleNon], false));
  zone.querySelectorAll('tr[data-h]').forEach(tr => {
    tr.addEventListener('click', e => { if (!e.target.closest('a')) location.href = tr.dataset.h; });
    tr.addEventListener('keydown', e => { if (e.key === 'Enter') location.href = tr.dataset.h; });
  });
  boite.classList.add('ouvert');
  seuilActiver(zone, () => accueil());
  if (defiler) setTimeout(() => boite.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 120);
}
