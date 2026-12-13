// 10-fiche-intervention.js - Supervision Réseau - fiche d'intervention PDF d'un switch
// micasama - licence GPL-3.0-or-later - réalisé avec assistance IA, à relire avant mise en production
// Fichiers chargés dans l'ordre de leur numéro par la page (supervision.html) ; ils partagent la même portée globale.

// ------------------------------------------------------------------ fiche d'intervention d'un switch (A4 portrait, à imprimer ou en PDF)
function raisonsSurveiller(p) {
  return [p.erreurs > 0 ? `erreurs ${(+p.erreurs).toLocaleString('fr-FR', {maximumFractionDigits:2})}/s (câble, prise, duplex)` : '',
    cpSurvPort(p) ? `${p.coupures} coupure${p.coupures > 1 ? 's' : ''} en 24 h${estCritique(p) ? ` (${p.critique || 'liaison'})` : ''}` : '',
    p.util >= 70 ? `chargé à ${p.util} %` : '', p.switch_bureau ? 'switch de bureau suspecté (à vérifier sur place)' : '',
    p.poe === 'defaut' ? 'PoE en défaut' : ''].filter(Boolean);
}
const vitTxt = v => !v ? '' : v >= 1e9 ? (v / 1e9).toLocaleString('fr-FR') + 'G' : Math.round(v / 1e6) + 'M';
async function rapportSwitch() {
  if (!DATA) return;
  const s = DATA.switch, P = DATA.ports, maintenant = new Date();
  let site = '';
  try { const I = INDEX || await (await fetch(`donnees/index.json?t=${Date.now()}`, { cache:'no-store' })).json(); site = (I.switchs.find(x => x.fichier === SW) || {}).site || ''; } catch (e) { /* sans entité */ }
  const etat = p => (p.admin === 'down' ? 'désactivé' : p.etat === 'up' ? 'actif' : 'inactif') + (p.mixte ? ` (${p.mixte})` : p.mixte === '' ? ' (mixte)' : '');
  const vlans = p => [p.vlan ? String(p.vlan) : '', ...(p.vlans || []).filter(v => String(v) !== String(p.vlan)).map(v => 'T' + v)].filter(Boolean).join(' ');
  const branche = p => p.voisins.length ? p.voisins.map(v => `${v.nom}${v.port ? ' (' + v.port + ')' : ''}`).join(', ')
    : (p.liste_appareils || []).slice(0, 3).map(a => [a.nom, a.ip, a.mac].filter(Boolean).join(' ')).join(' · ') + ((p.liste_appareils || []).length > 3 ? ` (+${p.liste_appareils.length - 3})` : '');
  const t = (cols, lignes, cls = '') => `<table class="${cls}"><thead><tr>${cols.map(c => `<th>${c}</th>`).join('')}</tr></thead><tbody>` +
    lignes.map(l => `<tr>${l.map(v => `<td>${v}</td>`).join('')}</tr>`).join('') + '</tbody></table>';
  const surv = P.filter(aSurveiller), pcp = P.filter(ALERTES.cp), per = P.filter(ALERTES.er), pau = P.filter(ALERTES.au), liaisons = P.filter(p => p.voisins.some(voisinReseau)), libres = P.filter(estLibre);
  const actifs = P.filter(p => p.etat === 'up').length, poe = P.filter(p => p.poe === 'alimente').length;
  const releve = s.releve ? new Date(s.releve.replace(' ', 'T')) : null, dt = d => d.toLocaleString('fr-FR', { dateStyle:'short', timeStyle:'short' });
  const larg = Math.max(0, ...[...document.querySelectorAll('#facades svg')].map(v => v.viewBox?.baseVal?.width || 0));
  const paysage = larg > 1300;       // façade très large (48 SFP + QSFP…) : paysage pour garder les numéros lisibles
  const facade = [...document.querySelectorAll('#facades svg')].map(v => { const c = v.cloneNode(true); c.querySelectorAll('.sel').forEach(e => e.classList.remove('sel'));
    c.removeAttribute('width'); c.removeAttribute('height'); c.style.width = '100%'; c.style.height = 'auto'; return c.outerHTML; }).join('');
  const logo = PARAM.val.logo || new URL(LOGO_DEFAUT, location.href).href;
  const titre = `Fiche d'intervention - ${s.nom} - ${dt(maintenant).replace(/[/:]/g, '-')}`;
  const ident = [['Entité', site], ['Lieu', s.lieu], ['Adresse IP', s.ip], ['Modèle', [s.marque, s.modele].filter(Boolean).join(' ')], ['Version', s.version],
    ['N° de série', s.serie], ['En service depuis', s.uptime != null ? duree(s.uptime) : ''], ['État', s.joignable ? 'joignable' : 'injoignable ' + (s.raison || '')],
    ['Ports', `${actifs} actifs sur ${P.length} · ${libres.length} libres (≥ ${LIBRES()} j)${poe ? ` · ${poe} alimentés en PoE` : ''}`]]
    .filter(([, v]) => v).map(([k, v]) => `<div><span>${k}</span><b>${esc(v)}</b></div>`).join('');
  const doc = `<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><title>${esc(titre)}</title><style>
    @page { size:A4 ${paysage ? 'landscape' : 'portrait'}; margin:10mm 9mm 12mm; }
    * { -webkit-print-color-adjust:exact; print-color-adjust:exact; }
    body { font:9px/1.35 "Segoe UI", Arial, sans-serif; color:#0f172a; margin:0; }
    .tete { display:flex; align-items:center; gap:14px; border-bottom:2px solid #1e3a8a; padding-bottom:7px; margin-bottom:9px; }
    .tete img { height:32px; ${PARAM.val.logoBlanc ? 'filter:invert(1) hue-rotate(180deg);' : ''} } .tete h1 { font-size:16px; margin:0; color:#1e3a8a; } .tete p { margin:2px 0 0; color:#475569; }
    .tete .date { margin-left:auto; text-align:right; color:#475569; }
    .ident { display:grid; grid-template-columns:repeat(3, 1fr); gap:4px 14px; border:1px solid #cbd5e1; border-radius:6px; padding:7px 9px; }
    .ident span { display:block; color:#64748b; font-size:8px; } .ident b { font-size:9.5px; }
    h2 { font-size:11.5px; color:#1e3a8a; margin:12px 0 5px; break-after:avoid; }
    .facade { background:#0b1220; border-radius:6px; padding:8px; } .facade svg { display:block; margin:0 auto 6px; max-height:${paysage ? 200 : 240}px; }
    .facade svg .port .cadre { animation:none !important; filter:none !important; } .facade svg .flux, .facade svg .led-act { animation:none !important; }
    .facade svg .port.a-cp .cadre { stroke:#f59e0b !important; stroke-width:3 !important; }
    .facade svg .port.a-au .cadre { stroke:#facc15 !important; stroke-width:3 !important; }
    .facade svg .port.a-er .cadre { stroke:#ef4444 !important; stroke-width:3 !important; }
    .facade svg .port.mixte-vide .cadre { stroke:#64748B !important; stroke-width:1 !important; }
    .facade svg .port.libre .cadre { stroke:#22d3ee !important; stroke-width:2.4 !important; stroke-dasharray:3 2; }
    .leg { color:#475569; font-size:8px; margin-top:3px; } .leg i { display:inline-block; width:10px; height:7px; border-radius:2px; margin:0 3px 0 10px; vertical-align:middle; }
    table { width:100%; border-collapse:collapse; margin-bottom:4px; } thead { display:table-header-group; }
    th { background:#1e3a8a; color:#fff; text-align:left; padding:3px 4px; font-weight:600; font-size:8px; }
    td { padding:2.5px 4px; border-bottom:1px solid #e2e8f0; vertical-align:top; word-break:break-word; } tr { break-inside:avoid; } tr:nth-child(even) td { background:#f8fafc; }
    .ports td { font-size:7.6px; } .ports td:last-child { width:70px; border-left:1px solid #e2e8f0; }
    .att td:nth-child(3) { color:#b45309; font-weight:600; } .att.er td:nth-child(3) { color:#b91c1c; } .att.au td:nth-child(3) { color:#a16207; }
    h3 { font-size:9.5px; margin:7px 0 3px; break-after:avoid; } h3.er { color:#b91c1c; } h3.cp { color:#b45309; } h3.au { color:#a16207; } .vide { color:#16a34a; font-weight:600; margin:2px 0; }
    .libres { columns:4; font-size:8.3px; margin:0; padding-left:14px; }
    .notes { border:1px solid #cbd5e1; border-radius:6px; padding:7px 9px; break-inside:avoid; }
    .notes .l { border-bottom:1px dotted #94a3b8; height:19px; } .notes .sig { display:grid; grid-template-columns:repeat(3, 1fr); gap:14px; margin-bottom:6px; }
    .notes .sig div { border-bottom:1px solid #94a3b8; height:20px; color:#64748b; font-size:8px; }
    .pied { color:#64748b; font-size:7.8px; margin-top:8px; }
    table.cmds td { font-size:7.8px; padding:2px 4px; } table.cmds td:first-child { width:42%; } table.cmds code { font-family:Consolas, monospace; font-size:7.8px; color:#0f172a; }
  </style></head><body>
  <div class="tete"><img src="${logo}" onerror="this.remove()"><div><h1>Fiche d'intervention · ${esc(s.nom)}</h1><p>${esc(titreApp())}${site ? ' · ' + esc(site) + (entite(site).nom && entite(site).nom.toLowerCase() !== site.toLowerCase() ? ' (' + esc(entite(site).nom) + ')' : '') : ''}</p></div>
    <div class="date">Imprimée le ${dt(maintenant)}<br>Relevé LibreNMS : ${releve ? dt(releve) : '—'}</div></div>
  <div class="ident">${ident}</div>
  <h2>Façade</h2><div class="facade">${facade || '<p style="color:#fff">Façade indisponible.</p>'}</div>
  <div class="leg">Couleur = vitesse du port (comme à l'écran)<i style="border:2px solid #ef4444"></i>erreurs<i style="border:2px solid #f59e0b"></i>coupures<i style="border:2px solid #facc15"></i>autres alertes<i style="border:2px dashed #22d3ee"></i>libre (≥ ${LIBRES()} jours) · ● voisin réseau · ⚡ PoE · ✕ désactivé</div>
  <h2>Points d'attention (${surv.length})</h2>${surv.length ? [['Ports en erreur', per, 'er'], ['Ports qui coupent', pcp, 'cp'], ['Autres alertes (charge, switch de bureau, PoE)', pau, 'au']]
    .filter(([, L]) => L.length).map(([titre, L, k]) => `<h3 class="${k}">${titre} (${L.length})</h3>` + t(['Port', 'Description', 'Constat', 'Branché'],
      L.map(p => [esc(p.court), esc(p.description || ''), esc(raisonsSurveiller(p).filter(x => k === 'er' ? /^erreurs/.test(x) : k === 'cp' ? /coupure/.test(x) : !/^erreurs|coupure/.test(x)).join(' · ')), esc(branche(p))]), 'att ' + k)).join('')
    : '<p class="vide">Aucun point d\'attention.</p>'}
  ${(() => { const L = P.filter(p => lentVu(SW, p)).sort((a, b) => (verdictLent(SW, b.id) === 'verif') - (verdictLent(SW, a.id) === 'verif') || a.lent - b.lent);
    return L.length ? `<h3 class="lent">Ports lents à contrôler (${L.length}, repère sans alerte)</h3>` + t(['Port', 'Vitesse', 'Duplex', 'Description', 'Branché', 'Verdict'],
      L.map(p => [esc(p.court), p.lent + ' Mb/s', esc(p.duplex || ''), esc(p.description || ''), esc(branche(p)), verdictLent(SW, p.id) === 'verif' ? '<b>à vérifier</b>' : '—']), 'att lent') : ''; })()}
  <h2>Liaisons réseau (${liaisons.length})</h2>${liaisons.length ? t(['Port', 'Vers', 'État', 'Vitesse', 'VLAN (T = tagué)', 'Description'], liaisons.map(p => [esc(p.court), esc(p.voisins.filter(voisinReseau).map(v => v.nom + (v.port ? ' (' + v.port + ')' : '')).join(', ')), etat(p), vitTxt(p.etat === 'up' ? p.vitesse : 0), esc(vlans(p)), esc(p.description || '')])) : '<p class="vide">Aucune liaison vue par LLDP/CDP.</p>'}
  <h2>Ports libres (${libres.length}, inactifs depuis ${LIBRES()} jours ou plus)</h2>${libres.length ? `<ul class="libres">${libres.map(p => `<li><b>${esc(p.court)}</b> ${p.jamais ? 'jamais actif' : esc(anciennete(p.inactif))}${p.description ? ' · ' + esc(p.description) : ''}</li>`).join('')}</ul>` : '<p class="vide">Aucun.</p>'}
  <h2 style="break-before:page">Tous les ports (${P.length})</h2>${t(['Port', 'Description', 'État', 'Vitesse', 'VLAN', 'PoE', 'Branché (voisin ou appareils)', 'Depuis', 'Vérifié / note'],
    P.map(p => [`<b>${esc(p.court)}</b>`, esc(p.description || ''), etat(p) + (aSurveiller(p) ? ' ⚠' : ''), vitTxt(p.etat === 'up' ? p.vitesse : 0), esc(vlans(p)),
      p.poe === 'alimente' ? '⚡' : p.poe === 'defaut' ? 'défaut' : '', esc(branche(p)), p.depuis != null ? duree(p.depuis) : '', '']), 'ports')}
  ${lexFamille(s) ? `<h2 style="break-before:avoid">Commandes utiles · ${esc(LEXIQUE[lexFamille(s)].nom.split(' (')[0])} (&lt;port&gt; = ${esc((P[0] || {}).nom || 'port')}…)</h2><table class="cmds"><tbody>` +
    LEXIQUE[lexFamille(s)].sections.flatMap(([, l]) => l).filter(l => l[3] || /version|brief|lldp|logbuffer|logging|mac-address 0|mac-address 00/.test(l[1]))
      .map(l => `<tr><td>${esc(l[0])}</td><td><code>${esc(lexTexte(l[1], '<port>', '30')).replaceAll('\n', '<br>')}</code></td></tr>`).join('') + '</tbody></table>' : ''}
  <h2>Notes d'intervention</h2><div class="notes"><div class="sig"><div>Intervenant</div><div>Date</div><div>Ticket / demande</div></div>${'<div class="l"></div>'.repeat(9)}</div>
  <p class="pied">Document interne : il contient des adresses et des noms du réseau, à ne pas diffuser. Données du dernier relevé LibreNMS ; « switch de bureau suspecté » est une déduction réseau, à vérifier sur place. ⚠ = port à surveiller.</p>
  </body></html>`;
  const f = document.getElementById('ex_impr');
  f.srcdoc = doc;
  f.onload = () => { const w = f.contentWindow; let fait = false; const go = () => { if (fait) return; fait = true; w.focus(); w.print(); };
    const im = [...w.document.images]; if (im.every(i => i.complete)) go(); else { im.forEach(i => i.addEventListener('load', () => im.every(j => j.complete) && go())); setTimeout(go, 1500); } };
}
document.addEventListener('click', e => { if (e.target.closest('#b_rapport')) rapportSwitch(); });   // le bouton est redessiné à chaque relevé

function telecharger(blob, nom) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = nom; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
}

(function () {
  const dlg = document.getElementById('d_export'), b = document.getElementById('b_export');
  if (!dlg || !b) return;
  b.onclick = e => {
    onde(b, e);
    if (!INDEX) return;
    const nb = site => INDEX.switchs.filter(x => x.site === site).length;
    document.getElementById('ex_entites').innerHTML = `<label><input type="radio" name="ent" value="" checked><span>Toutes (${INDEX.switchs.length})</span></label>` +
      INDEX.sites.filter(nb).map(st => `<label><input type="radio" name="ent" value="${esc(st)}"><span>${esc(st)} (${nb(st)})</span></label>`).join('');
    document.getElementById('ex_prog').hidden = true; document.getElementById('ex_go').disabled = false;
    dlg.showModal();
  };
  document.getElementById('f_export').addEventListener('submit', async e => {
    if (e.submitter?.value !== 'ok') return;
    e.preventDefault();
    const fd = new FormData(e.target), ent = fd.get('ent') || '', fmt = fd.get('fmt'), avecPorts = document.getElementById('ex_ports').checked || fmt === 'csv';
    const pr = document.getElementById('ex_prog'), barre = pr.querySelector('i'), txt = pr.querySelector('span'), go = document.getElementById('ex_go');
    const prog = (k, m) => { barre.style.width = Math.round(k * 100) + '%'; txt.textContent = m; };
    pr.hidden = false; go.disabled = true; prog(0, 'Lecture des switchs…');
    try {
      const S = await chargerExport(ent, prog);
      const T = lignesExport(S); if (!avecPorts) T.ports = [];
      const V = document.getElementById('ex_vlans').checked ? await lignesVlans(ent) : null;
      const manq = S.filter(s => s.manquant).length;
      const titre = `${titreApp()} - ${ent ? ent + (entite(ent).nom ? ' (' + entite(ent).nom + ')' : '') : 'toutes les entités'} - ${new Date().toLocaleString('fr-FR', { dateStyle:'short', timeStyle:'short' })}`;
      prog(1, 'Préparation du fichier…');
      if (fmt === 'csv') { telecharger(exportCsv(T), EX.nomFichier(ent, 'csv'));
        if (V && V.ports.length) setTimeout(() => telecharger(exportCsvVlans(V), EX.nomFichier(ent, 'csv').replace(/\.csv$/, '-vlans.csv')), 600); }
      else if (fmt === 'xlsx') telecharger(exportXlsx(T, titre, V), EX.nomFichier(ent, 'xlsx'));
      else exportPdf(T, titre, avecPorts, V);
      prog(1, `Terminé : ${S.length} switchs, ${S.reduce((a, s) => a + s.ports.length, 0)} ports` + (V ? `, ${V.syn.length} VLAN` : '') + (manq ? ` (${manq} switch(s) sans données)` : '') +
              (fmt === 'pdf' ? '. Choisir « Enregistrer au format PDF » dans la fenêtre d\'impression.' : '.'));
    } catch (err) { prog(0, 'Échec de l\'export : ' + err.message); }
    go.disabled = false;
  });
})();
