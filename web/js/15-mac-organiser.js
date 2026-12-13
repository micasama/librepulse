// 15-mac-organiser.js - Supervision Réseau - adresses MAC (rafraîchissement), sélection et rangement
// micasama - licence GPL-3.0-or-later - réalisé avec assistance IA, à relire avant mise en production
// Fichiers chargés dans l'ordre de leur numéro par la page (supervision.html) ; ils partagent la même portée globale.

// ---------------- adresses MAC : dernier relevé, rafraîchissement à la demande (un switch ou une sélection), rangement des tuiles
// La page dépose une demande (actions.php, administrateurs) ; la tâche planifiée la traite dans la minute : découverte LibreNMS
// des adresses MAC (fdb-table) des switchs choisis, puis des tables ARP (pare-feu, cœurs), puis collecte. Avancement :
// donnees/rafraichir.json. Ordre des tuiles : Paramètres (ce navigateur), commun à tous via Paramètres › Enregistrement.
const MAC = { choix: new Set(), attente: {}, suivi: null, boucle: null, admin: null };
let MODE = '';                                   // '' | 'sel' (choisir des switchs) | 'org' (ranger les tuiles)
const dateCourte = t => { const d = new Date(t); return isNaN(d) ? '' : d.toLocaleString('fr-FR', { day:'2-digit', month:'2-digit', hour:'2-digit', minute:'2-digit' }); };
const heureCourte = t => { const d = new Date(t); return isNaN(d) ? '' : (new Date().toDateString() === d.toDateString() ? d.toLocaleTimeString('fr-FR', { hour:'2-digit', minute:'2-digit' }) : dateCourte(t)); };
function macEtat(id) {                           // 'attente' | 'encours' | 'fait' | 'ko' | ''
  id = String(id || ''); if (!id) return '';
  const S = MAC.suivi || {}, f = (S.fait || {})[id], t0 = MAC.attente[id];
  if ((S.encours || {})[id]) return 'encours';
  if (t0 && (!f || f.quand < t0)) return 'attente';
  if (f && Date.now() - new Date(f.quand) < 15 * 60000) return f.ok ? 'fait' : 'ko';
  return '';
}
function macPuce(id) {
  const e = macEtat(id);
  return e === 'encours' ? '<span class="puce mac encours" title="Lecture des adresses MAC en cours (découverte LibreNMS)"><i></i>MAC en cours</span>' :
    e === 'attente' ? '<span class="puce mac attente" title="Demande déposée : traitée dans la minute"><i></i>MAC en attente</span>' :
    e === 'fait' ? '<span class="puce mac" title="Adresses MAC relues à la demande">MAC à jour</span>' :
    e === 'ko' ? '<span class="puce mac ko" title="La découverte LibreNMS a échoué : journal /var/log/supervision-reseau/collecte.log">MAC : échec</span>' : '';
}
function macLigne(id, quand) {
  const e = macEtat(id), f = ((MAC.suivi || {}).fait || {})[String(id)];
  const q = f && f.ok && (!quand || f.quand > quand) ? f.quand : quand;
  return `Adresses MAC : ${q ? 'relevé ' + esc(heureCourte(q)) : 'relevé inconnu'}` +
    (e === 'encours' ? ' <span class="puce mac encours"><i></i>lecture en cours</span>' : e === 'attente' ? ' <span class="puce mac attente"><i></i>en attente</span>' :
     e === 'ko' ? ' <span class="puce mac ko">échec</span>' : '');
}
function etatAccueil() {                         // en haut à droite : collecte et dernier relevé des adresses MAC
  const Q = INDEX.switchs.map(x => x.mac).filter(Boolean).sort(), S = MAC.suivi || {};
  const enCours = Object.keys(S.encours || {}).length + Object.keys(MAC.attente).filter(i => macEtat(i) === 'attente').length;
  const ancien = Q.length ? INDEX.switchs.filter(x => x.mac === Q[0]).map(x => x.nom).join(', ') : '';
  document.getElementById('etat').innerHTML = `Mise à jour <b style="color:var(--texte)">${new Date(INDEX.genere).toLocaleString('fr-FR', {dateStyle:'short', timeStyle:'short'})}</b>` +
    `<div id="etat_mac" style="margin-top:3px" title="${Q.length ? esc(`Relevé le plus ancien : ${dateCourte(Q[0])} (${ancien}). LibreNMS relit les adresses MAC à chaque découverte (toutes les 6 heures) ; « Rafraîchir les MAC » le fait tout de suite.`) : ''}">` +
    `Adresses MAC : <b style="color:var(--texte)">${Q.length ? 'dernier relevé ' + esc(heureCourte(Q[Q.length - 1])) : '—'}</b>` +
    (enCours ? ` <span class="puce mac encours"><i></i>${enCours} en cours</span>` : '') + '</div>';
}
async function macSuiviLire() {
  try { const r = await fetch(`donnees/rafraichir.json?t=${Date.now()}`, { cache:'no-store' }); MAC.suivi = r.ok ? await r.json() : MAC.suivi; } catch (e) { /* pas encore de fichier */ }
  return MAC.suivi;
}
function macRedessiner() {
  if (!SW && INDEX && document.getElementById('vue_accueil').style.display !== 'none') {
    etatAccueil();
    document.querySelectorAll('#sites .sw[data-id]').forEach(a => { const b = a.querySelector('.bas'); if (!b) return;
      b.querySelectorAll('.puce.mac').forEach(x => x.remove()); b.insertAdjacentHTML('beforeend', macPuce(a.dataset.id)); });
  }
  if (SW && DATA) { const e = document.getElementById('etat_mac'); if (e) e.innerHTML = macLigne(DATA.switch.id, DATA.switch.mac); macBoutonSwitch(DATA.switch); }
}
function macSuivre() {                           // tant qu'une demande n'est pas finie : lecture de l'avancement toutes les 5 s
  if (MAC.boucle) return;
  const t0 = Date.now();
  const tour = async () => {
    await macSuiviLire(); macRedessiner();
    const S = MAC.suivi || {}, restent = Object.keys(MAC.attente).filter(i => ['attente', 'encours'].includes(macEtat(i)));
    if (!restent.length && !(S.arp || {}).encours) {
      const arp = (S.arp || {}).quand || '';
      const g = await genereIndex();             // la collecte suit dans le même passage : on attend l'index plus récent
      if (g && g >= arp) {
        const n = Object.keys(MAC.attente).length, ko = Object.keys(MAC.attente).filter(i => macEtat(i) === 'ko').length;
        MAC.attente = {}; MAC.boucle = null;
        await charger();
        return toastMaj(ko ? `Adresses MAC relues : ${n - ko} switch(s) à jour, ${ko} en échec (journal collecte.log).` :
          `Adresses MAC et tables ARP relues (${n} switch${n > 1 ? 's' : ''}) : affichage à jour.`, ko ? 'av' : 'ok', 8000);
      }
    }
    if (Date.now() - t0 > 45 * 60000) { MAC.boucle = null; return toastMaj('Le rafraîchissement des adresses MAC n\'est pas revenu après 45 minutes : vérifier /var/log/supervision-reseau/collecte.log.', 'av', 9000); }
    MAC.boucle = setTimeout(tour, 5000);
  };
  MAC.boucle = setTimeout(tour, 1500);
}
async function macDemander(ids) {
  ids = [...new Set(ids.map(Number).filter(i => Number.isInteger(i) && i > 0))].slice(0, 200);
  if (!ids.length) return false;
  const rep = await appelServeur('admin', { action:'rafraichir_mac', switchs: ids.join(',') });
  if (!rep.ok) { toastMaj('Rafraîchissement refusé : ' + (MOTIFS_SERVEUR[rep.motif] || rep.motif || 'erreur'), 'av', 8000); return false; }
  const m = new Date(), t = new Date(m.getTime() - m.getTimezoneOffset() * 60000 - 5000).toISOString().slice(0, 19);   // heure locale, comme le serveur
  ids.forEach(i => { MAC.attente[String(i)] = t; });
  const min = Math.max(1, Math.ceil(ids.length / 4) * 0.5 + 1);
  toastMaj(`Demande déposée : ${ids.length} switch${ids.length > 1 ? 's' : ''}, traitée dans la minute (environ ${Math.round(min)} min en tout, tables ARP comprises).`, 'attente', 9000);
  macRedessiner(); macSuivre();
  return true;
}
async function macAdmin() { if (MAC.admin === null) MAC.admin = await roleAdmin(); return MAC.admin; }
async function macBoutonSwitch(s) {
  const b = document.getElementById('b_mac'); if (!b) return;
  if (!(await macAdmin())) return;
  b.hidden = false;
  const e = macEtat(s.id), occupe = e === 'attente' || e === 'encours';
  b.disabled = occupe; b.lastChild.textContent = occupe ? 'Rafraîchissement en cours…' : 'Rafraîchir les MAC';
  b.onclick = () => macDemander([s.id]);
}

// ---- ordre des entités et des switchs (glisser-déposer en mode « Organiser »)
function ordreSites(sites) {
  const o = Array.isArray(PARAM.val.ordreEntites) ? PARAM.val.ordreEntites : [];
  const rang = st => { const i = o.indexOf(st); return i < 0 ? 1e6 + sites.indexOf(st) : i; };
  return [...sites].sort((a, b) => rang(a) - rang(b));
}
function trierSwitchs(L) {
  const o = Array.isArray(PARAM.val.ordreSwitchs) ? PARAM.val.ordreSwitchs : [];
  if (!o.length) return L;
  const base = new Map(L.map((x, i) => [x, i])), rang = x => { const i = o.indexOf(x.fichier); return i < 0 ? 1e6 + base.get(x) : i; };
  return [...L].sort((a, b) => rang(a) - rang(b));
}
function ordreEnregistrer() {
  PARAM.local.ordreEntites = [...document.querySelectorAll('#sites .entite')].map(e => e.dataset.site);
  const vus = [...document.querySelectorAll('#sites .sw[data-f]')].map(a => a.dataset.f);
  const reste = trierSwitchs(INDEX.switchs).map(x => x.fichier).filter(f => !vus.includes(f));
  PARAM.local.ordreSwitchs = [...vus, ...reste];
  paramCalcul(); paramEcrire();
}
function modeBarre() {
  const b = document.getElementById('barre_mode');
  if (!MODE) { b.classList.remove('visible'); return; }
  if (MODE === 'sel') {
    const n = MAC.choix.size;
    b.innerHTML = `<span class="bm-txt"><b>${n}</b> switch${n > 1 ? 's' : ''} sélectionné${n > 1 ? 's' : ''}${n ? ` · environ ${Math.round(Math.max(1, Math.ceil(n / 4) * 0.5 + 1))} min` : ' : cliquer sur les tuiles'}</span>
      <button type="button" class="ex-btn sec" data-bm="tous">Tout</button><button type="button" class="ex-btn sec" data-bm="aucun">Aucun</button>
      <button type="button" class="ex-btn" data-bm="go"${n ? '' : ' disabled'}>Rafraîchir les MAC et l'ARP</button><button type="button" class="ex-btn sec" data-bm="fin">Annuler</button>`;
  } else {
    const perso = PARAM.local.ordreEntites || PARAM.local.ordreSwitchs || PARAM.local.vignettes || PARAM.local.blocs;
    b.innerHTML = `<span class="bm-txt">Flèches : monter ou descendre un groupe. Glisser les vignettes, les entités et les switchs pour les ranger ; × retire une vignette. Ordre gardé dans ce navigateur ; pour tous les postes : Paramètres › Enregistrement.</span>
      <button type="button" class="ex-btn sec" data-bm="raz"${perso ? '' : ' disabled'} title="Revenir à l'ordre commun (ou alphabétique)">Ordre d'origine</button><button type="button" class="ex-btn" data-bm="fin">Terminé</button>`;
  }
  b.classList.add('visible');
  b.querySelectorAll('[data-bm]').forEach(x => x.onclick = async () => {
    const k = x.dataset.bm;
    if (k === 'tous') INDEX.switchs.forEach(s => s.id && MAC.choix.add(+s.id));
    if (k === 'aucun') MAC.choix.clear();
    if (k === 'raz') { ['ordreEntites', 'ordreSwitchs', 'vignettes', 'blocs'].forEach(c => delete PARAM.local[c]); paramCalcul(); paramEcrire(); blocsAppliquer(); grilleAccueil(); vignettesDessiner(); return; }
    if (k === 'go') { x.disabled = true; if (await macDemander([...MAC.choix])) { MAC.choix.clear(); return modeChanger(''); } x.disabled = false; return; }
    if (k === 'fin') return modeChanger('');
    document.querySelectorAll('#sites .sw[data-id]').forEach(a => a.classList.toggle('choisi', MAC.choix.has(+a.dataset.id)));
    modeBarre();
  });
}
function modeChanger(m) {
  MODE = MODE === m ? '' : m;
  document.body.classList.toggle('mode-sel', MODE === 'sel'); document.body.classList.toggle('mode-org', MODE === 'org');
  document.getElementById('b_sel').classList.toggle('actif', MODE === 'sel'); document.getElementById('b_org').classList.toggle('actif', MODE === 'org');
  if (MODE === 'org') { document.getElementById('recherche_sw').value = ''; FILTRES.clear(); document.querySelectorAll('#vue_accueil .filtre').forEach(f => f.classList.remove('actif')); }
  if (!MODE) MAC.choix.clear();
  grilleAccueil();
  if (INDEX) vignettesDessiner();
}
let GLISSE = null;
function modeBrancher() {                        // appelé après chaque dessin de la grille
  modeBarre();
  document.querySelectorAll('#sites .sw').forEach(a => {
    a.draggable = MODE === 'org';
    a.addEventListener('click', e => {
      if (!MODE) return;
      e.preventDefault();
      if (MODE !== 'sel' || !a.dataset.id) return;
      const id = +a.dataset.id; MAC.choix.has(id) ? MAC.choix.delete(id) : MAC.choix.add(id);
      a.classList.toggle('choisi', MAC.choix.has(id)); modeBarre();
    });
  });
  document.querySelectorAll('#sites .ent-tout').forEach(b => b.addEventListener('click', e => {
    e.stopPropagation();
    const ids = [...b.closest('.entite').querySelectorAll('.sw[data-id]')].map(a => +a.dataset.id).filter(Boolean);
    const tous = ids.every(i => MAC.choix.has(i)); ids.forEach(i => tous ? MAC.choix.delete(i) : MAC.choix.add(i));
    b.closest('.entite').querySelectorAll('.sw[data-id]').forEach(a => a.classList.toggle('choisi', MAC.choix.has(+a.dataset.id))); modeBarre();
  }));
  if (MODE !== 'org') return;
  document.querySelectorAll('#sites .entite').forEach(sec => { sec.draggable = true; });
  const zone = document.getElementById('sites');
  if (zone.dataset.dnd) return;
  zone.dataset.dnd = '1';
  zone.addEventListener('dragstart', e => {
    if (MODE !== 'org') return;
    const sw = e.target.closest && e.target.closest('.sw'), ent = !sw && e.target.closest && e.target.closest('.entite');
    GLISSE = sw || ent || null; if (!GLISSE) return;
    e.stopPropagation(); e.dataTransfer.effectAllowed = 'move'; try { e.dataTransfer.setData('text/plain', ''); } catch (err) { /* rien */ }
    setTimeout(() => GLISSE && GLISSE.classList.add('glisse'), 0);
  });
  zone.addEventListener('dragover', e => {
    if (!GLISSE || MODE !== 'org') return;
    const cible = GLISSE.classList.contains('sw') ? e.target.closest('.sw') : e.target.closest('.entite');
    e.preventDefault();
    if (!cible || cible === GLISSE || cible.parentNode !== GLISSE.parentNode) return;   // un switch reste dans son entité
    const r = cible.getBoundingClientRect(), apres = e.clientY > r.bottom - r.height / 4 || (e.clientY > r.top + r.height / 4 && e.clientX > r.left + r.width / 2);
    cible.parentNode.insertBefore(GLISSE, apres ? cible.nextSibling : cible);
  });
  const fin = () => { if (!GLISSE) return; GLISSE.classList.remove('glisse'); GLISSE = null; ordreEnregistrer(); modeBarre(); };
  zone.addEventListener('drop', e => { if (GLISSE) { e.preventDefault(); fin(); } });
  zone.addEventListener('dragend', fin);
}
document.getElementById('b_sel').addEventListener('click', () => modeChanger('sel'));
document.getElementById('b_org').addEventListener('click', () => modeChanger('org'));
document.addEventListener('keydown', e => { if (e.key === 'Escape' && MODE && !document.querySelector('dialog[open]')) modeChanger(''); });
(async () => {                                   // au chargement : avancement éventuel, bouton réservé aux administrateurs
  await macSuiviLire();
  if (Object.keys((MAC.suivi || {}).encours || {}).length) { Object.keys(MAC.suivi.encours).forEach(i => { MAC.attente[i] = MAC.suivi.encours[i]; }); macSuivre(); }
  macRedessiner();
  if (await macAdmin()) document.getElementById('b_sel').hidden = false;
})();
