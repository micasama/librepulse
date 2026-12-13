// 16-entites-https-services.js - Supervision Réseau - icônes des entités, contrôle HTTPS, état des services
// micasama - licence GPL-3.0-or-later - réalisé avec assistance IA, à relire avant mise en production
// Fichiers chargés dans l'ordre de leur numéro par la page (supervision.html) ; ils partagent la même portée globale.

// ---------------- entités : icône par entité, choisie dans le catalogue
function paramEntites(ouvert) {
  const zone = document.getElementById('pa_ent');
  if (!INDEX) { zone.innerHTML = '<div class="pa-v ko"><b>✕</b><div>Liste des switchs indisponible</div></div>'; return; }
  const sites = INDEX.sites.filter(st => INDEX.switchs.some(x => x.site === st)), choix = PARAM.val.icones || {};
  zone.innerHTML = sites.map(st => { const e = entite(st), auto = entiteAuto(st), n = INDEX.switchs.filter(x => x.site === st).length;
    return `<div class="pa-ent${ouvert === st ? ' ouvert' : ''}" data-site="${esc(st)}">
      <button type="button" class="pa-ent-tete"><span class="pa-ent-ic">${icone(e.ic, 26)}</span>
        <span class="pa-ent-txt"><b>${esc(st)}</b><small>${esc(e.nom || '')}${e.nom ? ' · ' : ''}${n} switch${n > 1 ? 's' : ''} · ${choix[st] ? 'icône choisie : ' + esc(ICONES_ENTITE[choix[st]][0]) : 'icône automatique'}</small></span>
        <span class="pa-ent-chev">${ouvert === st ? 'Fermer' : 'Changer'}</span></button>
      ${ouvert === st ? `<div class="pa-ent-grille">` + Object.entries(ICONES_ENTITE).map(([k, [lib]]) =>
        `<button type="button" class="pa-ic${e.ic === k ? ' actif' : ''}" data-ic="${k}" title="${esc(lib)}">${icone(k, 24)}<small>${esc(lib)}</small></button>`).join('') +
        `<button type="button" class="pa-ic auto${!choix[st] ? ' actif' : ''}" data-ic="" title="Icône automatique">${icone(auto.ic, 24)}<small>Automatique</small></button></div>` : ''}
    </div>`; }).join('');
  zone.querySelectorAll('.pa-ent-tete').forEach(b => b.onclick = () => { const st = b.parentNode.dataset.site; paramEntites(ouvert === st ? null : st); });
  zone.querySelectorAll('.pa-ic').forEach(b => b.onclick = () => {
    const st = b.closest('.pa-ent').dataset.site, c = { ...(PARAM.val.icones || {}) };
    if (b.dataset.ic) c[st] = b.dataset.ic; else delete c[st];
    paramChanger('icones', c); paramEntites(st);
    if (!SW && INDEX) grilleAccueil(); if (TV.actif && TV.data) tvDessiner(TV.data);
    paramMsg(`Icône de ${st} : ${b.dataset.ic ? ICONES_ENTITE[b.dataset.ic][0] : 'automatique'}.`, 'ok');
  });
}

// ---------------- contrôle HTTPS (fichier donnees/ssl.json écrit par collecte_switchs.py)
async function paramSsl() {
  const zone = document.getElementById('pa_ssl'), L = [];
  const ligne = (etat, txt, conseil = '') => L.push(`<div class="pa-v ${etat}"><b>${etat === 'ok' ? '✓' : etat === 'ko' ? '✕' : '!'}</b><div>${txt}${conseil ? `<small>${conseil}</small>` : ''}</div></div>`);
  zone.innerHTML = '<div class="pa-v">Lecture du contrôle…</div>';
  const https = location.protocol === 'https:';
  ligne(https ? 'ok' : 'ko', https ? 'Page ouverte en HTTPS' : 'Page ouverte en HTTP : les échanges circulent en clair', https ? '' : 'Ouvrir https://' + location.host + location.pathname);
  let R = null;
  try { const r = await fetch(`donnees/ssl.json?t=${Date.now()}`, { cache:'no-store' }); if (r.ok) R = await r.json(); } catch (e) { /* absent */ }
  if (!R) ligne('ko', 'Contrôle du serveur introuvable (donnees/ssl.json)', 'Il est fait à la première collecte ; tout de suite : sudo -u librenms /opt/supervision-reseau/outils/collecte_switchs.py --tous --ssl');
  else {
    const age = (Date.now() - new Date(R.genere)) / 60000;
    if (R.erreur) ligne('ko', 'Connexion HTTPS impossible côté serveur', esc(R.erreur));
    else {
      const j = Math.floor((new Date(R.fin) - Date.now()) / 86400000), fin = new Date(R.fin).toLocaleDateString('fr-FR');
      ligne(j < 0 ? 'ko' : j < 30 ? 'ko' : j < 60 ? 'av' : 'ok', j < 0 ? `Certificat expiré depuis le ${fin}` : `Certificat valable jusqu'au ${fin} (encore ${j} jours)`,
        j < 60 ? 'Renouveler le certificat (https/creer_certificat.sh, avec la clé de l\'autorité locale).' : '');
      const noms = R.noms || [], ici = location.hostname, couvert = noms.some(n => n.replace(/^(DNS|IP):/, '').toLowerCase() === ici.toLowerCase());
      ligne(couvert ? 'ok' : 'ko', `Noms couverts : ${esc(noms.map(n => n.replace(/^(DNS|IP):/, '')).join(', ') || 'aucun')}`,
        couvert ? '' : `L'adresse utilisée (${esc(ici)}) n'est pas dans le certificat : le navigateur affichera une alerte. Utiliser ${esc(R.hote)}.`);
      ligne(R.auto_signe ? 'av' : 'ok', R.auto_signe ? 'Certificat auto-signé (sans autorité)' : `Émis par : ${esc(R.emetteur || '')}`,
        /CA locale/i.test(R.emetteur || '') ? 'Autorité locale : la diffuser par GPO (racines de confiance) pour que les postes ne voient plus d\'alerte.' : '');
      const bits = +((R.cle || '').match(/(\d+)/) || [0, 0])[1], rsa = /RSA/.test(R.cle || '');
      ligne(!rsa || bits >= 3072 ? 'ok' : bits >= 2048 ? 'av' : 'ko', `Clé ${esc(R.cle || 'inconnue')}, signature ${esc(R.signature || 'inconnue')}`,
        rsa && bits < 3072 ? 'L\'ANSSI recommande RSA 3072 bits ou plus pour un usage au-delà de 2030.' : '');
      ligne(/TLSv1\.3/.test(R.protocole) ? 'ok' : /TLSv1\.2/.test(R.protocole) ? 'ok' : 'ko', `Protocole négocié : ${esc(R.protocole || '?')} (${esc(R.chiffrement || '?')})`);
      const anc = Object.entries(R.anciens || {}), acc = anc.filter(([, v]) => v === 'accepté').map(([k]) => k);
      ligne(acc.length ? 'ko' : 'ok', acc.length ? `Protocoles obsolètes acceptés : ${esc(acc.join(', '))}` : `Protocoles obsolètes refusés (${esc(anc.map(([k]) => k).join(', '))})`, acc.length ? 'Garder ssl_protocols TLSv1.2 TLSv1.3 dans nginx.' : '');
    }
    const h = R.http || {};
    ligne([301, 308].includes(h.code) && /^https:/.test(h.vers) ? 'ok' : 'ko', [301, 308].includes(h.code) ? `HTTP redirigé vers ${esc(h.vers)}` : `HTTP non redirigé (réponse ${h.code || 'aucune'})`, [301, 308].includes(h.code) ? '' : 'Ajouter le bloc « return 301 https://… » sur le port 80.');
    const e = R.entetes || {};
    ligne(e['Strict-Transport-Security'] ? 'ok' : 'av', e['Strict-Transport-Security'] ? `HSTS actif (${esc(e['Strict-Transport-Security'])})` : 'HSTS absent',
      e['Strict-Transport-Security'] ? '' : 'À ajouter seulement quand l\'autorité locale est diffusée sur tous les postes (sinon l\'alerte ne pourrait plus être acceptée).');
    ligne(e['X-Content-Type-Options'] && e['X-Frame-Options'] ? 'ok' : 'av', 'En-têtes de protection : ' + ['X-Content-Type-Options', 'X-Frame-Options'].map(k => `${k} ${e[k] ? '✓' : 'absent'}`).join(' · '));
    ligne(/^https:/.test(R.app_url || '') ? 'ok' : 'ko', `Adresse de LibreNMS (.env APP_URL) : ${esc(R.app_url || 'non définie')}`);
    ligne(R.cookie_securise ? 'ok' : 'ko', R.cookie_securise ? 'Cookie de session réservé au HTTPS (SESSION_SECURE_COOKIE)' : 'Cookie de session aussi envoyé en HTTP', R.cookie_securise ? '' : 'Ajouter SESSION_SECURE_COOKIE=true dans le fichier .env de LibreNMS (https/activer_https.sh le fait)');
    ligne(age <= 75 ? 'ok' : 'av', `Contrôle fait le ${new Date(R.genere).toLocaleString('fr-FR')} sur le serveur`, age > 75 ? 'Le contrôle n\'est plus refait : vérifier la tâche planifiée de collecte_switchs.py.' : '');
  }
  ligne('av', 'Confiance du navigateur : à constater dans la barre d\'adresse', 'Un cadenas normal = autorité reconnue. « Non sécurisé » = autorité locale pas encore diffusée par GPO sur ce poste.');
  const nko = L.filter(x => x.includes('pa-v ko')).length;
  zone.innerHTML = `<div class="pa-v-bilan ${nko ? 'ko' : 'ok'}">${nko ? `${nko} point${nko > 1 ? 's' : ''} à corriger` : 'HTTPS conforme'} · ${new Date().toLocaleTimeString('fr-FR')}</div>` + L.join('');
}
// ---------------- état des services (bouton « i ») : donnees/services.json, écrit par la collecte toutes les 5 minutes
let SERVICES = null, RELANCES = null;
const RELANCE_MSG = {};               // unité -> message affiché après une demande de relance (en attente d'exécution)
const SV_GROUPES = [['Serveur', 'switch'], ['LibreNMS', 'ports'], ['Supervision Réseau', 'charge'], ['Rapports Réseau', 'coupure'], ['Système', 'bureau']];
function svLibelle(x) {
  const service = /^sudo systemctl restart/.test(x.aide || '');
  return { ok: service ? '✓ En service' : '✓ OK', av: '! À surveiller', ko: service ? '✕ Arrêté' : '✕ En panne',
           gris: /non installé/.test(x.detail || '') ? '— Non installé' : '— Non vérifiable' }[x.etat] || x.etat;
}
function svPire(L) { return L.some(x => x.etat === 'ko') ? 'ko' : L.some(x => x.etat === 'av') ? 'av' : 'ok'; }
async function servicesCharger() {
  try { const r = await fetch(`donnees/services.json?t=${Date.now()}`, { cache:'no-store' }); SERVICES = r.ok ? await r.json() : null; } catch (e) { SERVICES = null; }
  try { const r = await fetch(`donnees/relances.json?t=${Date.now()}`, { cache:'no-store' }); RELANCES = r.ok ? await r.json() : null; } catch (e) { RELANCES = null; }
  const p = document.getElementById('info_pastille'), b = document.getElementById('b_info'); if (!p) return;
  if (!SERVICES) { p.className = 'pastille'; b.className = 'bouton-rond-param bouton-info'; b.title = 'État des services : pas encore disponible'; return; }
  const vieux = (Date.now() - new Date(SERVICES.genere)) / 60000 > 15;      // la collecte ne tourne plus : alerte
  const pire = vieux ? 'ko' : svPire(SERVICES.services || []), L = SERVICES.services || [];
  p.className = 'pastille ' + pire;
  b.className = 'bouton-rond-param bouton-info etat-' + pire;
  b.title = 'État des services : ' + (vieux ? 'la collecte ne tourne plus' : pire === 'ok' ? 'tout fonctionne' :
    pire === 'ko' ? `${L.filter(x => x.etat === 'ko').length} en panne` : `${L.filter(x => x.etat === 'av').length} à surveiller`) + ' (cliquer pour le détail)';
  if (document.getElementById('d_info').open) servicesDessiner();
}
function servicesDessiner() {
  const bilan = document.getElementById('info_bilan'), corps = document.getElementById('info_corps');
  if (!SERVICES) { bilan.innerHTML = '<div class="pa-v-bilan ko">État des services pas encore disponible</div>';
    corps.innerHTML = '<div class="pa-v ko"><b>✕</b><div>Fichier donnees/services.json absent<small>Il est écrit par la collecte (version 2.3.0 ou plus) toutes les 5 minutes : attendre le passage suivant.</small></div></div>'; return; }
  const L = SERVICES.services || [], age = Math.round((Date.now() - new Date(SERVICES.genere)) / 60000), vieux = age > 15;
  const n = e => L.filter(x => x.etat === e).length, pire = vieux ? 'ko' : svPire(L);
  bilan.innerHTML = `<div class="pa-v-bilan ${pire}">${vieux ? `La collecte ne tourne plus depuis ${age} min : état ci-dessous périmé` :
      pire === 'ok' ? 'Tout fonctionne' : pire === 'ko' ? `${n('ko')} point${n('ko') > 1 ? 's' : ''} en panne` : `${n('av')} point${n('av') > 1 ? 's' : ''} à surveiller`}</div>` +
    `<span class="puce ok">${n('ok')} OK</span>${n('av') ? `<span class="puce av">${n('av')} à surveiller</span>` : ''}${n('ko') ? `<span class="puce ko">${n('ko')} en panne</span>` : ''}` +
    `<span style="color:var(--gris);font-size:12px;margin-left:auto">${esc(SERVICES.serveur || '')} · relevé il y a ${age} min</span>`;
  const groupes = [...SV_GROUPES.map(g => g[0]), ...new Set(L.map(x => x.groupe))].filter((g, i, a) => a.indexOf(g) === i);
  let k = 0;
  corps.innerHTML = groupes.filter(g => L.some(x => x.groupe === g)).map(g => {
    const ic = (SV_GROUPES.find(x => x[0] === g) || [0, 'site'])[1], G = L.filter(x => x.groupe === g);
    return `<div class="sv-groupe"><h3>${icone(ic, 16)}${esc(g)}<span class="puce ${svPire(G)}" style="margin-left:6px;text-transform:none;letter-spacing:0">${G.filter(x => x.etat === 'ok').length} / ${G.filter(x => x.etat !== 'gris').length}</span></h3>` +
      G.map(x => `<div class="sv ${esc(x.etat)}" style="animation-delay:${Math.min(k++, 20) * 20}ms"><div><b>${esc(x.nom)}</b><small>${esc(x.role)}</small></div>
        <div class="sv-detail">${esc(x.detail)}</div><div class="sv-actions">${x.relancable && ADMIN_SV ? `<button type="button" class="sv-relancer" data-u="${esc(x.unite)}" title="Demander la relance de ${esc(x.unite)} (exécutée dans la minute, notée dans le journal)">↻ Relancer</button>` : ''}<button type="button" class="sv-etat ${esc(x.etat)}"${x.aide ? ' title="Voir la commande pour vérifier ou relancer"' : ''}>${svLibelle(x)}</button></div>
        ${x.aide ? `<div class="sv-aide"><pre>${esc(x.aide)}</pre></div>` : ''}${x.unite && RELANCE_MSG[x.unite] ? `<div class="sv-msg">${esc(RELANCE_MSG[x.unite])}</div>` : ''}</div>`).join('') + '</div>';
  }).join('') + relancesHtml();
  corps.querySelectorAll('.sv-etat').forEach(b => b.onclick = e => { e.preventDefault(); const sv = b.closest('.sv'); if (sv.querySelector('.sv-aide')) sv.classList.toggle('aide-ouverte'); });
  corps.querySelectorAll('.sv-relancer').forEach(b => b.onclick = async e => {
    e.preventDefault();
    if (!b.classList.contains('confirmer')) {                    // deux clics : on ne relance pas un service par mégarde
      b.classList.add('confirmer'); b.textContent = 'Confirmer la relance ?';
      setTimeout(() => { if (b.isConnected && b.classList.contains('confirmer')) { b.classList.remove('confirmer'); b.textContent = '↻ Relancer'; } }, 5000);
      return;
    }
    b.disabled = true; b.textContent = 'Envoi…';
    const u = b.dataset.u, r = await appelServeur('admin', { action:'relancer_service', unite:u });
    RELANCE_MSG[u] = r.ok ? `Demande ${r.id} ${r.deja ? 'déjà ' : ''}envoyée : exécutée dans la minute par le serveur, résultat dans « Dernières relances ».`
                          : `Relance refusée : ${MOTIFS_SERVEUR[r.motif] || r.motif}`;
    servicesDessiner();
    if (r.ok) { let n = 0; const t = setInterval(async () => { await servicesCharger(); servicesDessiner();
      const fait = (RELANCES?.relances || []).find(x => x.id === r.id);
      if (fait) { RELANCE_MSG[u] = `${r.id} : ${{ reussie:'relance réussie', echouee:'relance échouée', refusee:'refusée' }[fait.resultat] || fait.resultat} - ${fait.message || ''}`; servicesDessiner(); }
      if (fait || ++n > 18) clearInterval(t); }, 10000); }
  });
}
let ADMIN_SV = false;
function relancesHtml() {
  const R = (RELANCES?.relances || []).slice(0, 15), ok = SERVICES?.relance !== false;
  const lib = { reussie:['ok', '✓ Réussie'], echouee:['ko', '✕ Échouée'], refusee:['av', '— Refusée'] };
  return `<div class="sv-groupe"><h3>${icone('coupure', 16)}Dernières relances</h3>` +
    (R.length ? R.map(x => `<div class="rl"><code>${esc(x.id)}</code><div><b>${esc(x.unite)}</b><small> · ${esc((x.debut || '').slice(0, 16).replace('T', ' '))}</small></div>
      <div><small>demandée par ${esc(x.demandeur || '?')} · </small>${esc(x.message || '')}</div><span class="puce ${(lib[x.resultat] || ['av'])[0]}">${(lib[x.resultat] || ['', esc(x.resultat)])[1]}</span></div>`).join('')
      : `<div style="color:var(--gris);font-size:12.5px">Aucune relance pour l'instant.${ok ? '' : ' Relance depuis la page désactivée (RELANCE_SERVICES = non).'}</div>`) +
    `<p class="pa-note" style="margin-top:6px">Chaque relance porte un identifiant (R-…) et est notée sur le serveur : <code>/var/log/supervision-reseau-relances.log</code>
      et journal système (<code>journalctl -t supervision-reseau</code>). Réservé aux administrateurs LibreNMS ; au plus une relance par service toutes les 10 minutes.</p></div>`;
}
(function () {
  const d = document.getElementById('d_info');
  document.getElementById('b_info').onclick = async e => { onde(document.getElementById('b_info'), e); servicesDessiner(); d.showModal();
    await servicesCharger(); ADMIN_SV = (await roleAdmin()) === true; servicesDessiner(); };
  servicesCharger(); setInterval(servicesCharger, 60000);
})();
(function () {
  const dlg = document.getElementById('d_param'), $ = id => document.getElementById(id);
  $('b_param').onclick = e => { onde($('b_param'), e); paramRemplir(); dlg.showModal(); };
  dlg.querySelectorAll('.pa-onglets button').forEach(b => { if (!b.querySelector('svg') && ICONES['p_' + b.dataset.p]) b.insertAdjacentHTML('afterbegin', icone('p_' + b.dataset.p, 21)); });
  dlg.querySelectorAll('.pa-onglets button').forEach(b => b.onclick = () => {
    dlg.querySelectorAll('.pa-onglets button').forEach(x => x.classList.toggle('actif', x === b));
    dlg.querySelectorAll('.pa-page').forEach(p => p.hidden = p.dataset.p !== b.dataset.p);
    if (b.dataset.p === 'verif' && !$('pa_verif').children.length) paramVerifier();
    if (b.dataset.p === 'ssl') paramSsl();
    if (b.dataset.p === 'facades') paramFacades(false);
    if (b.dataset.p === 'entites') paramEntites(null);
    if (b.dataset.p === 'appareils') paramAppareils();
    if (b.dataset.p === 'partage') paramPartage();
    if (b.dataset.p === 'sauve') paramSauve();
  });
  $('pa_logo_h').value = PARAM.val.logoTaille; $('pa_logo_h_v').textContent = PARAM.val.logoTaille + ' px';
  $('pa_logo_h').oninput = e => { $('pa_logo_h_v').textContent = e.target.value + ' px'; paramChanger('logoTaille', +e.target.value); };
  $('pa_logo_f').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    try { const r = await imageRedim(f, 760, 160, 'image/png'); PARAM.local.logoBlanc = r.clair; paramChanger('logo', r.url); paramMsg(`Logo appliqué (${r.w} × ${r.h} px).`, 'ok'); } catch (err) { paramMsg(err.message, 'ko'); } };
  $('pa_logo_raz').onclick = () => { delete PARAM.local.logo; delete PARAM.local.logoBlanc; paramChanger(); paramMsg('Logo par défaut rétabli.', 'ok'); };
  $('pa_logo_blanc').onchange = e => paramChanger('logoBlanc', e.target.checked);
  // titre et description : appliqués en direct pendant la saisie
  [['pa_titre', 'titre'], ['pa_sous', 'sousTitre']].forEach(([id, cle]) => {
    $(id).oninput = e => { const t = texteSur(e.target.value, cle === 'titre' ? 60 : 120); if (t) PARAM.local[cle] = t; else delete PARAM.local[cle]; paramChanger(); };
    $(id).onchange = () => paramMsg('Texte enregistré.', 'ok');
  });
  $('pa_textes_raz').onclick = () => { delete PARAM.local.titre; delete PARAM.local.sousTitre; $('pa_titre').value = ''; $('pa_sous').value = ''; paramChanger(); paramMsg('Titre et description d\'origine rétablis.', 'ok'); };
  $('pa_fond_f').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    try { const r = await imageRedim(f, 1920, 1080, 'image/jpeg', 0.82); paramChanger('fond', r.url); paramMsg(`Fond d'écran appliqué (${r.w} × ${r.h} px, ${Math.round(r.url.length * 0.75 / 1024)} Ko).`, 'ok'); } catch (err) { paramMsg(err.message, 'ko'); } };
  $('pa_fond_raz').onclick = () => { paramChanger('fond', ''); paramMsg('Fond d\'écran retiré.', 'ok'); };
  $('pa_fond_ou').onchange = e => paramChanger('fondOu', e.target.value);
  $('pa_fond_sombre').oninput = e => paramChanger('fondSombre', +e.target.value);
  $('pa_fond_flou').oninput = e => paramChanger('fondFlou', +e.target.value);
  $('pa_actu_page').onchange = e => { paramChanger('actuPage', +e.target.value); paramMsg('Fréquence de la page appliquée.', 'ok'); };
  $('pa_actu_tv').onchange = e => { paramChanger('actuTv', +e.target.value); paramMsg('Fréquence du mode TV appliquée.', 'ok'); };
  $('pa_verif_go').onclick = () => paramVerifier();
  $('pa_ssl_go').onclick = () => paramSsl();
  $('pa_fac_go').onclick = () => paramFacades(true);
  $('pa_export').onclick = () => { telecharger(new Blob([JSON.stringify(PARAM.val, null, 1)], { type:'application/json' }), 'parametres.json');
    paramMsg('Fichier téléchargé (copie de tes réglages, ou à importer sur un autre poste).', 'ok'); };
  $('pa_import').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    try { const o = JSON.parse(await f.text()); const p = {}; Object.keys(PARAM_DEF).forEach(k => { if (k in o) p[k] = o[k]; });
      PARAM.local = p; paramEcrire(); paramCalcul(); paramAppliquer(); paramRemplir(); paramMsg('Paramètres importés.', 'ok'); } catch (err) { paramMsg('Fichier de paramètres illisible.', 'ko'); } };
  $('pa_srv_ok').onclick = () => paramServeur('enregistrer_parametres');
  $('pa_srv_retirer').onclick = () => paramServeur('retirer_parametres');
  $('pa_raz').onclick = () => { PARAM.local = {}; PARAM.lu = {}; try { localStorage.removeItem(PARAM.CLE); } catch (e) { /* rien */ } paramCalcul(); paramAppliquer(); paramRemplir();
    paramMsg(Object.keys(PARAM.serveur).length ? 'Réglages du serveur rétablis.' : 'Réglages par défaut rétablis.', 'ok'); };
})();
