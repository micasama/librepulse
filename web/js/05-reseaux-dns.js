// 05-reseaux-dns.js - Supervision Réseau - page « Réseaux et DNS »
// micasama - licence GPL-3.0-or-later - réalisé avec assistance IA, à relire avant mise en production
// Fichiers chargés dans l'ordre de leur numéro par la page (supervision.html) ; ils partagent la même portée globale.

// ------------------------------------------------------------------ page « Réseaux et DNS » (?dns=)
const DNSP = { serveurs: [], attrib: {}, clos: {}, voir: {}, donnees: null, tests: {}, verif: null, edition: null, tri: { col:'appareils', sens:-1 },
               modifie: false, admin: false, attente: {} };
const ipv4Sure = v => /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/.test(v) ? v : '';
async function vueDns() {
  DNSP.ouverte = true;
  document.getElementById('vue_dns').style.display = ''; document.getElementById('retour').style.display = '';
  document.getElementById('etat').innerHTML = '';
  document.getElementById('titre').textContent = 'Réseaux et DNS'; document.title = 'Réseaux et DNS';
  document.getElementById('soustitre').textContent = 'Quel serveur DNS connaît les noms des appareils de chaque réseau';
  let D = null;
  try { const r = await fetch(`donnees/reseaux.json?t=${Date.now()}`, { cache:'no-store' }); if (r.ok) D = await r.json(); } catch (e) { /* pas encore écrit */ }
  if (!D) { document.getElementById('dns_reseaux').innerHTML = '<span class="puce ko">Liste pas encore disponible : elle est écrite par la collecte (version 2.6.0 ou plus), au prochain passage (5 min au plus).</span>'; return; }
  DNSP.donnees = D; DNSP.serveurs = (D.serveurs || []).map(x => ({ ip: x.ip, nom: x.nom || '' }));
  DNSP.attrib = Object.fromEntries((D.reseaux || []).filter(x => x.dns).map(x => [x.reseau, x.dns]));
  DNSP.admin = await roleAdmin() === true;
  if (DNSP.admin) {                    // la configuration enregistrée fait foi (la liste des réseaux, elle, suit la collecte)
    const c = await appelServeur('admin', { action:'lire_dns' });
    if (!c.ok) document.getElementById('dns_etat').textContent = 'Configuration illisible : ' + (MOTIFS_SERVEUR[c.motif] || c.motif || 'réponse inattendue');
    else if (c.modifie || (c.serveurs || []).length) { DNSP.serveurs = c.serveurs || []; DNSP.attrib = { ...(c.reseaux || {}) }; DNSP.clos = { ...(c.clos || {}) }; DNSP.enregistre = c.modifie || ''; }
    // rien d'enregistré encore (première utilisation) : la liste publiée fait foi, sans message d'erreur
  }
  const role = document.getElementById('dns_role');
  role.className = 'puce ' + (DNSP.admin ? 'ok' : 'av'); role.textContent = DNSP.admin ? 'administrateur : modifiable' : 'lecture seule (réservé aux administrateurs LibreNMS)';
  document.getElementById('dns_verifier').style.display = DNSP.admin ? '' : 'none';
  document.getElementById('dns_verifier').onclick = dnsVerifier;
  ['dns_ip', 'dns_nom', 'dns_secours', 'dns_ajouter'].forEach(id => { document.getElementById(id).disabled = !DNSP.admin; });
  document.getElementById('dns_enregistrer').style.display = 'none';
  if (DNSP.enregistre) document.getElementById('dns_etat').textContent = `Configuration enregistrée le ${new Date(DNSP.enregistre).toLocaleString('fr-FR')}. Chaque changement est enregistré aussitôt.`;
  await dnsTestsCharger();
  dnsServeurs(); dnsReseaux();
  if (DNSP.admin && !DNSP.serveurs.length) document.getElementById('dns_etat').textContent = 'Ajouter un premier serveur DNS : il est enregistré aussitôt et peut être testé tout de suite.';
  document.getElementById('dns_filtre').oninput = dnsReseaux; document.getElementById('dns_vides').onchange = dnsReseaux;
  document.getElementById('dns_ajouter').onclick = () => {
    const ip = document.getElementById('dns_ip').value.trim(), nom = document.getElementById('dns_nom').value.trim().slice(0, 40), err = document.getElementById('dns_err');
    if (!ipv4Sure(ip)) { err.textContent = 'Adresse IPv4 attendue, par exemple 10.98.0.53'; return; }
    if (DNSP.serveurs.some(x => x.ip === ip)) { err.textContent = 'Ce serveur est déjà dans la liste'; return; }
    if (DNSP.serveurs.length >= 20) { err.textContent = '20 serveurs au plus'; return; }
    const sec = dnsSecours(document.getElementById('dns_secours').value, ip);
    if (sec === null) { err.textContent = 'Réplicas : adresses IPv4 séparées par des virgules (3 au plus)'; return; }
    err.textContent = ''; DNSP.serveurs.push({ ip, nom, secours: sec });
    ['dns_ip', 'dns_nom', 'dns_secours'].forEach(id => { document.getElementById(id).value = ''; });
    dnsModifie(); dnsServeurs(); dnsReseaux();
  };
  document.getElementById('dns_ip').oninput = () => { document.getElementById('dns_err').textContent = ''; };
  window.addEventListener('beforeunload', e => { if (DNSP.modifie) { e.preventDefault(); e.returnValue = ''; } });
}
// Chaque changement (serveur ajouté ou retiré, réseau attribué) est enregistré aussitôt : rien à perdre en rechargeant la page,
// et un serveur ajouté peut être testé tout de suite.
// « 10.98.0.2, 10.98.0.3 » -> liste contrôlée ; null si une adresse est invalide
function dnsSecours(texte, principal) {
  const l = texte.split(/[\s,;]+/).map(x => x.trim()).filter(Boolean);
  if (l.length > 3 || l.some(x => !ipv4Sure(x))) return null;
  return [...new Set(l)].filter(x => x !== principal);
}
// État d'un serveur déclaré au dernier passage de la collecte (questions faites pour les réseaux qui lui sont attribués)
function dnsEtatServeur(x) {
  const e = ((DNSP.donnees || {}).etat_serveurs || {})[x.ip], v = DNSP.verif && (DNSP.verif.resultats || {})[x.ip];
  if (v && (!e || DNSP.verif.quand >= e.quand)) {                    // « Vérifier les serveurs » : chaque adresse, avec son temps
    const p = v.find(a => a.role === 'principal'), ok = v.filter(a => a.repond).length;
    const etat = !ok ? ['ko', 'ne répond pas'] : p && p.repond ? [ok === v.length ? 'ok' : 'av', ok === v.length ? 'répond' : 'un réplica ne répond pas'] : ['av', 'réplica seulement'];
    return `<span class="puce ${etat[0]}" title="Vérifié le ${new Date(DNSP.verif.quand).toLocaleString('fr-FR')}">${etat[1]}</span><div class="dns-adr">` +
      v.map(a => `<div><span class="${a.repond ? 'ok' : 'ko'}">${a.repond ? '✓' : '✗'}</span> <code>${esc(a.adresse)}</code>${a.role === 'réplica' ? ' <span class="note">réplica</span>' : ''}` +
        `${a.repond ? ` · ${a.ms} ms` : ' · pas de réponse'}</div>`).join('') + '</div>';
  }
  if (!e) return '<span class="note">pas encore interrogé</span>';
  const quand = new Date(e.quand).toLocaleString('fr-FR', { dateStyle:'short', timeStyle:'short' });
  if (!e.reponses) return `<span class="puce ko" title="Aucune réponse de ${esc(x.ip)}${(x.secours || []).length ? ' ni de ses réplicas' : ''} le ${quand}">ne répond pas</span>`;
  const rep = (e.par || []).filter(a => a !== x.ip);
  return `<span class="puce ${e.sans_reponse ? 'av' : 'ok'}" title="${e.reponses} réponse(s), ${e.sans_reponse} sans réponse, le ${quand}">${e.sans_reponse ? 'répond en partie' : 'répond'}</span>` +
    (rep.length ? `<div class="note" style="margin:2px 0 0">par le réplica ${rep.map(esc).join(', ')}</div>` : '');
}
function dnsModifie() {
  DNSP.modifie = true; document.getElementById('dns_etat').textContent = 'Enregistrement…';
  clearTimeout(DNSP.minuteur); DNSP.minuteur = setTimeout(() => { DNSP.encours = dnsEnregistrer(); }, 400);
}
const dnsLibelle = ip => { const x = DNSP.serveurs.find(s => s.ip === ip); return x ? (x.nom ? `${x.nom} (${x.ip})` : x.ip) : ip; };
function dnsServeurs() {
  const z = document.getElementById('dns_serveurs');
  z.innerHTML = DNSP.serveurs.length ? `<table class="dns"><thead><tr><th>Libellé</th><th>Adresse</th><th>Réplicas (si le premier ne répond pas)</th><th>État</th><th class="num">Réseaux</th><th></th></tr></thead><tbody>` +
    DNSP.serveurs.map((x, i) => DNSP.edition === i ? `<tr class="dns-edition">
      <td><input class="dns-ed" id="ed_nom" value="${esc(x.nom || '')}" maxlength="40" placeholder="Libellé"></td>
      <td><input class="dns-ed" id="ed_ip" value="${esc(x.ip)}" maxlength="15" placeholder="Adresse IPv4"></td>
      <td><input class="dns-ed dns-sec" id="ed_sec" value="${esc((x.secours || []).join(', '))}" maxlength="60" placeholder="aucun (3 au plus, séparés par des virgules)"></td>
      <td>${dnsEtatServeur(x)}</td><td class="num">${Object.values(DNSP.attrib).filter(v => v === x.ip).length}</td>
      <td style="text-align:right;white-space:nowrap"><button type="button" class="ex-btn" id="ed_ok">Enregistrer</button> <button type="button" class="ex-btn sec" id="ed_annuler">Annuler</button></td></tr>`
    : `<tr><td>${esc(x.nom || '—')}</td><td><code>${esc(x.ip)}</code></td><td>${esc((x.secours || []).join(', ') || '—')}</td>
      <td>${dnsEtatServeur(x)}</td><td class="num">${Object.values(DNSP.attrib).filter(v => v === x.ip).length}</td>
      <td style="text-align:right;white-space:nowrap">${DNSP.admin ? `<button type="button" class="ex-btn sec" data-modifier="${i}" title="Modifier le libellé, l'adresse ou les réplicas (les réseaux attribués suivent)">Modifier</button>
        <button type="button" class="ex-btn sec" data-retirer="${i}" title="Retirer ce serveur (ses réseaux reviennent au DNS du serveur de supervision)">Retirer</button>` : ''}</td></tr>`).join('') + '</tbody></table>'
    : '<p class="note">Aucun serveur déclaré : tous les réseaux utilisent le DNS du serveur de supervision.</p>';
  z.querySelectorAll('[data-modifier]').forEach(b => b.onclick = () => { DNSP.edition = +b.dataset.modifier; document.getElementById('dns_err').textContent = ''; dnsServeurs();
    document.getElementById('ed_nom')?.focus(); });
  const ed = document.getElementById('ed_ok');
  if (ed) {
    const x = DNSP.serveurs[DNSP.edition], err = document.getElementById('dns_err');
    const valider = () => {
      const ip = document.getElementById('ed_ip').value.trim(), nom = document.getElementById('ed_nom').value.trim().slice(0, 40);
      if (!ipv4Sure(ip)) { err.textContent = 'Adresse IPv4 attendue'; return; }
      if (DNSP.serveurs.some((s, j) => j !== DNSP.edition && s.ip === ip)) { err.textContent = 'Cette adresse est déjà celle d\'un autre serveur'; return; }
      const sec = dnsSecours(document.getElementById('ed_sec').value, ip);
      if (sec === null) { err.textContent = 'Réplicas : adresses IPv4 séparées par des virgules (3 au plus)'; return; }
      if (ip !== x.ip) {                                               // les réseaux attribués suivent la nouvelle adresse
        Object.keys(DNSP.attrib).forEach(k => { if (DNSP.attrib[k] === x.ip) DNSP.attrib[k] = ip; });
      }
      err.textContent = ''; Object.assign(x, { ip, nom, secours: sec }); DNSP.edition = null;
      dnsModifie(); dnsServeurs(); dnsReseaux();
    };
    ed.onclick = valider;
    document.getElementById('ed_annuler').onclick = () => { DNSP.edition = null; err.textContent = ''; dnsServeurs(); };
    z.querySelectorAll('.dns-edition input').forEach(i => i.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); valider(); } else if (e.key === 'Escape') { e.preventDefault(); document.getElementById('ed_annuler').click(); } });
  }
  z.querySelectorAll('[data-retirer]').forEach(b => b.onclick = () => {
    const ip = DNSP.serveurs[+b.dataset.retirer].ip; DNSP.serveurs.splice(+b.dataset.retirer, 1); DNSP.edition = null;
    Object.keys(DNSP.attrib).forEach(k => { if (DNSP.attrib[k] === ip) delete DNSP.attrib[k]; });
    dnsModifie(); dnsServeurs(); dnsReseaux();
  });
}
function dnsReseaux() {
  const D = DNSP.donnees, f = document.getElementById('dns_filtre').value.trim().toLowerCase(), vides = document.getElementById('dns_vides').checked;
  const L = (D.reseaux || []).filter(x => (vides || x.appareils || DNSP.attrib[x.reseau]) &&
    (!f || (f === 'sans nom' ? x.appareils && !x.noms : [x.reseau, x.exemple, x.source, dnsLibelle(DNSP.attrib[x.reseau] || '')].join(' ').toLowerCase().includes(f))));
  // tri : clic sur un titre de colonne (second clic = ordre inverse) ; à égalité, ordre des adresses
  const ipNum = c => c.split('/')[0].split('.').reduce((a, o) => a * 256 + +o, 0);
  const dnsDe = x => { const e = DNSP.attrib[x.reseau] || x.herite; return e ? dnsLibelle(e).toLowerCase() : '\uffff'; };
  const CLES = { reseau: x => ipNum(x.reseau), source: x => x.source, appareils: x => x.appareils,
                 noms: x => x.appareils ? x.noms / x.appareils : -1, exemple: x => (x.exemple || '\uffff').toLowerCase(), dns: dnsDe };
  const { col, sens } = DNSP.tri, cle = CLES[col] || CLES.appareils;
  L.sort((a, b) => { const u = cle(a), v = cle(b); return (u < v ? -1 : u > v ? 1 : 0) * sens || ipNum(a.reseau) - ipNum(b.reseau); });
  const th = (c, t, cl = '') => `<th class="tri${cl}${col === c ? ' actif' : ''}" data-tri="${c}" title="Trier">${t}<span class="fl">${col === c ? (sens > 0 ? '▲' : '▼') : '↕'}</span></th>`;
  const opts = sel => `<option value="">DNS du serveur de supervision</option>` + DNSP.serveurs.map(s => `<option value="${esc(s.ip)}"${s.ip === sel ? ' selected' : ''}>${esc(s.nom || s.ip)}</option>`).join('');
  const z = document.getElementById('dns_reseaux');
  z.innerHTML = `<p class="note">${L.length} réseau${L.length > 1 ? 'x' : ''} affiché${L.length > 1 ? 's' : ''} sur ${(D.reseaux || []).length} · liste du ${new Date(D.genere).toLocaleString('fr-FR')}</p>` +
    `<table class="dns"><thead><tr>${th('reseau', 'Réseau')}${th('source', 'Source')}${th('appareils', 'Appareils', ' num')}${th('noms', 'Noms', ' num')}${th('exemple', 'Exemple')}${th('dns', 'DNS à interroger')}<th></th></tr></thead><tbody>` +
    L.slice(0, 400).map(x => { const t0 = DNSP.tests[x.reseau], pct = x.appareils ? Math.round(x.noms / x.appareils * 100) : null;
      const clos = t0 && DNSP.clos[x.reseau] && DNSP.clos[x.reseau] >= t0.quand, t = t0 && (!clos || DNSP.voir[x.reseau]) ? t0 : null;
      const eff = DNSP.attrib[x.reseau] || x.herite, e = eff && ((D.etat_serveurs || {})[eff]);
      const ko = t0 && t0.aucun_dns_ne_repond ? `Aucun DNS déclaré n'a répondu au test du ${new Date(t0.quand).toLocaleString('fr-FR')}`
        : e && !e.reponses && e.sans_reponse ? `Le DNS de ce réseau (${dnsLibelle(eff)}${((DNSP.serveurs.find(s => s.ip === eff) || {}).secours || []).length ? ' et ses réplicas' : ''}) n'a pas répondu au dernier passage` : '';
      const av = !ko && t0 && t0.conseil == null && (t0.adresses || []).length ? 'Au dernier test, aucun DNS ne connaît les noms de ce réseau' : '';
      return `<tr data-r="${esc(x.reseau)}"><td><code>${esc(x.reseau)}</code>${ko ? `<span class="dns-ko" title="${esc(ko)}" aria-label="${esc(ko)}">✗</span>` : av ? `<span class="dns-av" title="${esc(av)}" aria-label="${esc(av)}">?</span>` : ''}</td><td>${esc(x.source)}</td><td class="num">${x.appareils}</td>
        <td class="num">${x.appareils ? `<span class="puce ${pct >= 50 ? 'ok' : pct > 0 ? 'av' : 'ko'}">${x.noms} · ${pct} %</span>` : '—'}</td><td>${esc(x.exemple || '')}</td>
        <td><select data-dns="${esc(x.reseau)}"${DNSP.admin ? '' : ' disabled'}>${opts(DNSP.attrib[x.reseau] || '')}</select>${!DNSP.attrib[x.reseau] && x.herite ? `<div class="note" style="margin:2px 0 0">hérité : ${esc(dnsLibelle(x.herite))}</div>` : ''}
          ${clos ? `<div class="note dns-clos" style="margin:2px 0 0"><span class="rep-vrai">✓</span> test validé (${new Date(t0.quand).toLocaleString('fr-FR', { dateStyle:'short', timeStyle:'short' })}) · <a href="#" data-voir="${esc(x.reseau)}">${DNSP.voir[x.reseau] ? 'masquer' : 'voir'}</a></div>` : ''}</td>
        <td style="text-align:right">${DNSP.admin && x.appareils ? `<button type="button" class="ex-btn sec" data-tester="${esc(x.reseau)}">${DNSP.attente[x.reseau] ? 'Test en cours…' : 'Tester'}</button>` : ''}</td></tr>` +
        (t ? `<tr class="dns-test"><td colspan="7">${dnsTestHtml(x.reseau, t)}</td></tr>` : ''); }).join('') + '</tbody></table>' +
    (L.length > 400 ? `<p class="note">400 premiers réseaux affichés : filtrer pour voir les autres.</p>` : '');
  z.querySelectorAll('th[data-tri]').forEach(h => h.onclick = () => {
    const c = h.dataset.tri; DNSP.tri = { col: c, sens: DNSP.tri.col === c ? -DNSP.tri.sens : (c === 'appareils' || c === 'noms' ? -1 : 1) }; dnsReseaux(); });
  z.querySelectorAll('select[data-dns]').forEach(s => s.onchange = () => { s.value ? DNSP.attrib[s.dataset.dns] = s.value : delete DNSP.attrib[s.dataset.dns]; dnsModifie(); dnsServeurs(); });
  z.querySelectorAll('[data-tester]').forEach(b => b.onclick = () => dnsTester(b.dataset.tester));
  // « Utiliser » ou « Valider » : le DNS choisi est attribué et le test est clos (replié, gardé pour mémoire)
  const clore = (rz, ip) => { if (ip !== null) { ip ? DNSP.attrib[rz] = ip : delete DNSP.attrib[rz]; }
    DNSP.clos[rz] = DNSP.tests[rz].quand; delete DNSP.voir[rz]; dnsModifie(); dnsServeurs(); dnsReseaux(); };
  z.querySelectorAll('[data-utiliser]').forEach(b => b.onclick = () => { const [rz, ip] = b.dataset.utiliser.split('|'); clore(rz, ip); });
  z.querySelectorAll('[data-valider]').forEach(b => b.onclick = () => { const t = DNSP.tests[b.dataset.valider];
    clore(b.dataset.valider, t.conseil == null ? null : t.conseil); });
  z.querySelectorAll('[data-fermer]').forEach(b => b.onclick = () => clore(b.dataset.fermer, null));
  z.querySelectorAll('[data-voir]').forEach(a => a.onclick = e => { e.preventDefault(); DNSP.voir[a.dataset.voir] = !DNSP.voir[a.dataset.voir]; dnsReseaux(); });
}
const REP_TXT = { vrai: 'vrai nom', fabrique: 'nom fabriqué avec l\'adresse', aucun: 'pas de nom', muet: 'pas de réponse' };
function dnsTestHtml(rz, t) {
  if (!t.adresses || !t.adresses.length) return `<span class="note">Test du ${new Date(t.quand).toLocaleString('fr-FR')} : aucune adresse vue dans ce réseau.</span>`;
  const inconnu = (t.resultats || []).filter(x => x.serveur && !DNSP.serveurs.some(s => s.ip === x.serveur));
  const clos = DNSP.clos[rz] && DNSP.clos[rz] >= t.quand, change = t.conseil != null && (DNSP.attrib[rz] || '') !== t.conseil;
  const boutons = DNSP.admin && !clos ? `<span class="dns-valider">` +
    (change ? `<button type="button" class="ex-btn" data-valider="${esc(rz)}" title="Attribuer le DNS conseillé à ce réseau et clore le test">Valider : ${esc(t.conseil ? dnsLibelle(t.conseil) : 'DNS du serveur')}</button>`
            : `<button type="button" class="ex-btn" data-valider="${esc(rz)}" title="Garder le DNS actuel et clore le test">Valider et clore</button>`) +
    (change ? ` <button type="button" class="ex-btn sec" data-fermer="${esc(rz)}" title="Clore le test sans changer le DNS de ce réseau">Clore sans changer</button>` : '') + '</span>' : '';
  return `${t.aucun_dns_ne_repond ? '<div class="puce ko" style="margin:0 0 6px">Aucun DNS déclaré n\'a répondu (ni leurs réplicas) : vérifier le pare-feu (port 53) ou les adresses.</div>' : ''}<div class="dns-test-tete"><span class="note" style="margin:0">Test du ${new Date(t.quand).toLocaleString('fr-FR')} sur ${t.adresses.map(esc).join(', ')}${t.conseil != null ? ` · conseillé : <b>${esc(t.conseil ? dnsLibelle(t.conseil) : 'DNS du serveur de supervision')}</b>` : ' · aucun DNS ne connaît ces noms'}</span>${boutons}</div>` +
    `<table><tbody>${(t.resultats || []).map(x => `<tr><td style="width:220px"><b>${esc(x.nom || x.serveur || 'DNS du serveur de supervision')}</b> <span class="note">${x.score}/${x.reponses.length}</span>` +
        `${(x.par || []).filter(a => a !== x.serveur).length ? `<div class="note" style="margin:0">répondu par le réplica ${(x.par || []).filter(a => a !== x.serveur).map(esc).join(', ')}</div>` : ''}</td>` +
      x.reponses.map(([ip, nom, e]) => `<td class="rep-${esc(e)}" title="${esc(ip)} : ${esc(REP_TXT[e] || e)}">${esc(nom || REP_TXT[e] || e)}</td>`).join('') +
      `<td style="text-align:right">${DNSP.admin && !clos && x.score && !inconnu.includes(x) && (DNSP.attrib[rz] || '') !== x.serveur ? `<button type="button" class="ex-btn sec" data-utiliser="${esc(rz)}|${esc(x.serveur)}">Utiliser</button>` : ''}</td></tr>`).join('')}</tbody></table>`;
}
async function dnsTestsCharger() {
  try { const r = await fetch(`donnees/dns_tests.json?t=${Date.now()}`, { cache:'no-store' });
    if (r.ok) { const j = await r.json(); DNSP.tests = j.tests || {}; DNSP.verif = j.serveurs || null; } } catch (e) { /* pas encore de test */ }
}
async function dnsVerifier() {
  const etat = document.getElementById('dns_etat'), b = document.getElementById('dns_verifier');
  if (!DNSP.serveurs.length) { etat.textContent = 'Aucun serveur à vérifier.'; return; }
  if (DNSP.modifie) { clearTimeout(DNSP.minuteur); if (!await dnsEnregistrer()) return; }
  const r = await appelServeur('admin', { action:'verifier_dns' });
  if (!r.ok) { etat.textContent = 'Vérification refusée : ' + (MOTIFS_SERVEUR[r.motif] || r.motif); return; }
  const avant = (DNSP.verif || {}).quand || ''; b.disabled = true; b.textContent = 'Vérification en cours…';
  etat.textContent = 'Vérification des serveurs demandée : résultat dans la minute.';
  for (let i = 0; i < 30; i++) {
    await new Promise(ok => setTimeout(ok, 4000)); await dnsTestsCharger();
    if ((DNSP.verif || {}).quand && DNSP.verif.quand !== avant) break;
  }
  b.disabled = false; b.textContent = 'Vérifier les serveurs'; dnsServeurs(); dnsReseaux();
  etat.textContent = (DNSP.verif || {}).quand !== avant ? `Serveurs vérifiés à ${new Date(DNSP.verif.quand).toLocaleTimeString('fr-FR')}.` : 'Vérification sans réponse pour l\'instant (la tâche planifiée tourne chaque minute) : recharger la page plus tard.';
}
async function dnsTester(rz) {
  if (DNSP.modifie) { clearTimeout(DNSP.minuteur); if (!await dnsEnregistrer()) return; }   // le test lit les serveurs enregistrés
  const r = await appelServeur('admin', { action:'tester_dns', reseau: rz });
  if (!r.ok) { document.getElementById('dns_etat').textContent = 'Test refusé : ' + (MOTIFS_SERVEUR[r.motif] || r.motif); return; }
  const avant = (DNSP.tests[rz] || {}).quand || ''; DNSP.attente[rz] = true; dnsReseaux();
  document.getElementById('dns_etat').textContent = `Test de ${rz} demandé : résultat dans la minute.`;
  for (let i = 0; i < 30; i++) {
    await new Promise(ok => setTimeout(ok, 4000)); await dnsTestsCharger();
    if ((DNSP.tests[rz] || {}).quand && DNSP.tests[rz].quand !== avant) break;
  }
  delete DNSP.attente[rz]; dnsReseaux();
  document.getElementById('dns_etat').textContent = (DNSP.tests[rz] || {}).quand !== avant ? `Test de ${rz} terminé.` : `Test de ${rz} sans réponse pour l'instant (la tâche planifiée tourne chaque minute) : recharger la page plus tard.`;
}
async function dnsEnregistrer() {
  const etat = document.getElementById('dns_etat');
  const config = { serveurs: DNSP.serveurs, reseaux: DNSP.attrib, clos: DNSP.clos };
  const r = await appelServeur('admin', { action:'enregistrer_dns', config: JSON.stringify(config) });
  if (!r.ok) { etat.innerHTML = `<span class="puce ko">Non enregistré : ${esc(MOTIFS_SERVEUR[r.motif] || r.motif)}</span> (le changement sera renvoyé au suivant)`; return false; }
  DNSP.modifie = false; DNSP.donnees.serveurs = DNSP.serveurs.map(x => ({ ...x }));
  etat.textContent = `Enregistré à ${new Date().toLocaleTimeString('fr-FR')} : ${r.serveurs} serveur(s), ${r.reseaux} réseau(x) attribué(s). Les noms suivent à la prochaine collecte.`;
  return true;
}

async function vueVlan() {
  document.getElementById('vue_vlan').style.display = ''; document.getElementById('retour').style.display = '';
  document.getElementById('etat').innerHTML = '';
  if (!INDEX) { try { INDEX = await (await fetch(`donnees/index.json?t=${Date.now()}`, { cache:'no-store' })).json(); } catch (e) { /* entités : ordre des fichiers */ } }
  const V = await vlansCharger(), corps = document.getElementById('vlan_corps'), num = (param.get('vlan') || '').replace(/[^0-9]/g, '');
  const choix = document.getElementById('vlan_choix');
  if (!V) { corps.innerHTML = '<div class="carte"><span class="puce ko">Vue par VLAN pas encore disponible : elle est écrite par la collecte (version 2.4.0 ou plus), au prochain passage (5 min au plus)</span></div>'; return; }
  const liste = Object.keys(V.vlans).map(Number).sort((a, b) => a - b);
  document.getElementById('vlan_liste').innerHTML = liste.map(v => `<option value="${v}">${esc(V.vlans[v].nom)}</option>`).join('');
  const ouvrir = t => {
    t = t.trim(); if (!t) return;
    const n = /^\d+$/.test(t) ? t : (liste.find(v => (V.vlans[v].nom || '').toLowerCase() === t.toLowerCase()) ?? liste.find(v => V.vlans[v].noms.join(' ').toLowerCase().includes(t.toLowerCase())));
    if (n != null && V.vlans[n]) location.href = `?vlan=${n}`;
  };
  choix.onkeydown = e => { if (e.key === 'Enter') ouvrir(choix.value); };
  choix.onchange = () => { if (/^\d+$/.test(choix.value) && V.vlans[choix.value]) ouvrir(choix.value); };
  const maj = `Mise à jour<br><b style="color:var(--texte)">${new Date(V.genere).toLocaleString('fr-FR', { dateStyle:'short', timeStyle:'short' })}</b>`;
  document.getElementById('etat').innerHTML = maj;
  if (!num || !V.vlans[num]) {                                  // liste de tous les VLAN
    document.getElementById('titre').textContent = 'Vue par VLAN'; document.title = 'Vue par VLAN';
    document.getElementById('soustitre').textContent = `${liste.length} VLAN sur ${V.switchs.length} switchs`;
    document.getElementById('tuiles_vlan').innerHTML = '';
    const filtre = () => {
      const t = choix.value.trim().toLowerCase();
      const L = liste.filter(v => !t || String(v).startsWith(t) || V.vlans[v].noms.join(' ').toLowerCase().includes(t));
      corps.innerHTML = (num ? `<div class="carte" style="margin-bottom:12px"><span class="puce av">VLAN ${esc(num)} vu sur aucun switch</span></div>` : '') +
        `<div class="vl-grille">${L.map((v, k) => { const x = V.vlans[v], r = vlanResume(v, x);
          return `<a class="vl-carte" style="animation-delay:${Math.min(k, 30) * 12}ms" href="?vlan=${v}"><b>${v}</b><span class="vl-nom">${esc(x.nom)}</span>
            <small>${r.sw} switch${r.sw > 1 ? 's' : ''} · ${r.acc} port${r.acc > 1 ? 's' : ''} d'accès (${r.act} actifs) · ${r.lia} liaison${r.lia > 1 ? 's' : ''}</small></a>`; }).join('')}</div>` +
        (L.length ? '' : '<div class="carte" style="color:var(--gris)">Aucun VLAN ne correspond.</div>');
    };
    choix.oninput = filtre; filtre(); return;
  }
  const x = V.vlans[num], r = vlanResume(num, x);
  document.getElementById('titre').textContent = `VLAN ${num}${x.nom ? ' · ' + x.nom : ''}`; document.title = `VLAN ${num}`;
  document.getElementById('soustitre').innerHTML = (x.noms.length > 1 ? `Noms selon les switchs : ${x.noms.map(esc).join(', ')} · ` : '') + '<a href="?vlan=">tous les VLAN</a>';
  document.getElementById('tuiles_vlan').innerHTML = tuile(r.sw, 'switchs le portent', 'switch') + tuile(r.acc, `ports d'accès (${r.act} actifs)`, 'ports') +
    tuile(r.lia, 'liaisons le transportent', 'lien') + tuile(r.app, 'appareils branchés', 'bureau');
  compte(document.getElementById('tuiles_vlan'));
  const puce = (sw, id, lia) => { const p = sw.p[id], cls = p[1] === 'up' ? 'up' : p[1] === 'admin' ? 'admin' : '';
    const titre = [p[2], lia && p[3] ? 'vers ' + p[3] : '', !lia && p[4] ? p[4] + ' appareil(s)' : '', p[1] === 'up' ? 'actif' : p[1] === 'admin' ? 'désactivé' : 'inactif'].filter(Boolean).join(' · ');
    return `<a class="vl-port ${cls}${lia ? ' liaison' : ''}" href="?sw=${encodeURIComponent(sw.f)}&port=${encodeURIComponent(id)}" title="${esc(titre)}"><i></i>${esc(p[0])}${lia && p[3] ? ' → ' + esc(p[3]) : ''}</a>`; };
  const parSite = {};
  x.m.forEach(m => { const sw = V.switchs[m[0]]; (parSite[sw.s] = parSite[sw.s] || []).push(m); });
  const ordre = (INDEX && INDEX.sites) || Object.keys(parSite);
  const sites = [...ordre.filter(t => parSite[t]), ...Object.keys(parSite).filter(t => !ordre.includes(t))];
  let k = 0;
  corps.innerHTML = sites.map(site => `<div class="carte" style="margin-bottom:14px"><div class="site-titre" style="margin:0 0 10px">${icone(entite(site).ic, 18)}<h2>${esc(site)}</h2>
      <small>${parSite[site].length} switch${parSite[site].length > 1 ? 's' : ''}</small></div>` +
    parSite[site].sort((a, b) => b[1].length - a[1].length).map(([i, a, t]) => { const sw = V.switchs[i];
      const lim = 40, ac = a.slice(0, lim);
      return `<div class="vl-sw" style="animation-delay:${Math.min(k++, 20) * 20}ms"><div><a href="?sw=${encodeURIComponent(sw.f)}">${esc(sw.n)}</a>
          <small>${a.length} accès · ${t.length} liaison${t.length > 1 ? 's' : ''}</small></div>
        <div><div class="vl-ports">${a.length ? '<span class="vl-lib">accès</span>' + ac.map(id => puce(sw, id, false)).join('') + (a.length > lim ? `<span class="vl-lib">… +${a.length - lim}</span>` : '') : ''}</div>
          ${t.length ? `<div class="vl-ports" style="margin-top:5px"><span class="vl-lib">liaisons</span>${t.map(id => puce(sw, id, true)).join('')}</div>` : ''}</div></div>`; }).join('') + '</div>').join('') +
    '<div class="note">Ports de façade qui portent ce VLAN, d\'après LibreNMS : <b>accès</b> = VLAN non tagué d\'un port de poste ; <b>liaisons</b> = ports qui le transportent vers un autre switch (tagué, ou VLAN natif d\'une liaison). Pastille verte = actif. Les agrégats de liens (LACP) ne sont pas listés, seulement leurs ports physiques s\'ils portent le VLAN.</div>';
}
