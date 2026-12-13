// 08-export.js - Supervision Réseau - export Excel, CSV, PDF (switchs et VLAN)
// micasama - licence GPL-3.0-or-later - réalisé avec assistance IA, à relire avant mise en production
// Fichiers chargés dans l'ordre de leur numéro par la page (supervision.html) ; ils partagent la même portée globale.

// ------------------------------------------------------------------ export (Excel, CSV, PDF)
// Tout est produit dans le navigateur à partir des fichiers de données de la page : aucune bibliothèque extérieure.
const EX = {
  num: v => (v == null || v === '' || isNaN(+v)) ? null : +v,
  mbps: v => v ? Math.round(v / 1e6) : null,
  dur(s) { if (s == null) return ''; const j = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600); return j ? `${j} j ${h} h` : `${h} h ${Math.floor(s % 3600 / 60)} min`; },
  horodate() { const d = new Date(), z = n => String(n).padStart(2, '0'); return `${d.getFullYear()}${z(d.getMonth() + 1)}${z(d.getDate())}-${z(d.getHours())}${z(d.getMinutes())}`; },
  nomFichier: (ent, ext) => `switchs_${(ent || 'toutes-entites').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '-').toLowerCase()}_${EX.horodate()}.${ext}`,
};

// colonnes de l'onglet « Ports » : [titre, valeur, type (t = texte, n = nombre), largeur]
const COL_PORTS = [
  ['Entité', (s, p) => s.site, 't', 12], ['Switch', (s, p) => s.nom, 't', 26], ['IP du switch', (s, p) => s.ip, 't', 15],
  ['Modèle', (s, p) => s.modele, 't', 28], ['Membre', (s, p) => p.membre, 't', 8], ['Port', (s, p) => p.court, 't', 11],
  ['Nom complet', (s, p) => p.nom, 't', 26], ['Type', (s, p) => (p.genre || '').toUpperCase(), 't', 8],
  ['Description', (s, p) => p.description, 't', 30], ['État', (s, p) => p.admin === 'down' ? 'désactivé' : p.etat, 't', 10],
  ['Vitesse (Mb/s)', (s, p) => p.etat === 'up' ? EX.mbps(p.vitesse) : null, 'n', 12], ['Duplex', (s, p) => p.etat === 'up' ? p.duplex : '', 't', 12],
  ['VLAN natif', (s, p) => p.vlan, 't', 10], ['VLAN', (s, p) => (p.vlans || []).join(', '), 't', 22],
  ['Utilisation (%)', (s, p) => p.etat === 'up' ? EX.num(p.util) : null, 'n', 12],
  ['Entrant (Mb/s)', (s, p) => p.etat === 'up' ? Math.round((p.entree || 0) / 1e4) / 100 : null, 'n', 12],
  ['Sortant (Mb/s)', (s, p) => p.etat === 'up' ? Math.round((p.sortie || 0) / 1e4) / 100 : null, 'n', 12],
  ['Erreurs (/s)', (s, p) => EX.num(p.erreurs), 'n', 10], ['Coupures 24 h', (s, p) => EX.num(p.coupures), 'n', 11],
  ['Dans cet état depuis', (s, p) => EX.dur(p.depuis), 't', 16], ['Spanning-tree', (s, p) => p.stp, 't', 13],
  ['Inactif depuis (jours)', (s, p) => p.etat === 'up' || p.inactif == null ? null : Math.floor(p.inactif / 86400), 'n', 12],
  ['Port libre', (s, p) => estLibre(p) ? (p.jamais ? 'oui (jamais vu actif)' : 'oui') : '', 't', 14],
  ['PoE', (s, p) => p.poe ? (POE_TXT[p.poe] || p.poe) : '', 't', 22],
  ['Voisins (LLDP/CDP)', (s, p) => (p.voisins || []).map(v => `${v.nom}${v.port ? ' (' + v.port + ')' : ''}`).join(' | '), 't', 34],
  ['Adresses MAC vues (7 j)', (s, p) => EX.num(p.appareils), 'n', 12],
  ['Appareils branchés', (s, p) => (p.liste_appareils || []).map(a => [a.nom, a.ip, a.mac].filter(Boolean).join(' ')).join(' | '), 't', 44],
  ['Types d\'appareils', (s, p) => [...new Set((p.liste_appareils || []).map(a => a.type))].join(', '), 't', 18],
  ['Puissance optique (dBm)', (s, p) => EX.num(p.dbm), 'n', 12], ['Module', (s, p) => p.module, 't', 18],
  ['Switch de bureau suspecté', (s, p) => p.switch_bureau ? (p.switch_bureau.niveau || 'oui') + ' (à vérifier sur place)' : '', 't', 22],
];
const COL_SW = [['Entité', 't', 12], ['Switch', 't', 26], ['IP', 't', 15], ['Modèle', 't', 28], ['Lieu', 't', 24], ['Joignable', 't', 10],
  ['Version', 't', 18], ['N° de série', 't', 18], ['En service depuis', 't', 16], ['Ports', 'n', 8], ['Actifs', 'n', 8], ['Inactifs', 'n', 8], ['Libres', 'n', 10],
  ['Désactivés', 'n', 10], ['Occupation (%)', 'n', 12], ['En erreur', 'n', 10], ['Coupures 24 h', 'n', 11], ['Chargés ≥ 70 %', 'n', 12],
  ['Half-duplex', 'n', 10], ['Actifs ≤ 100 Mb/s', 'n', 13], ['Switchs de bureau suspectés', 'n', 14], ['Appareils branchés', 'n', 12]];
const COL_SYN = [['Entité', 't', 22], ['Switchs', 'n', 9], ['Injoignables', 'n', 11], ['Ports', 'n', 8], ['Actifs', 'n', 8], ['Inactifs', 'n', 8], ['Libres', 'n', 10],
  ['Désactivés', 'n', 10], ['Occupation (%)', 'n', 12], ['Liens 10G et plus actifs', 'n', 13], ['En erreur', 'n', 10], ['Coupures 24 h', 'n', 11],
  ['Chargés ≥ 70 %', 'n', 12], ['Half-duplex', 'n', 10], ['Actifs ≤ 100 Mb/s', 'n', 13], ['Switchs de bureau suspectés', 'n', 14],
  ['Appareils branchés', 'n', 12], ['Modèles', 't', 50]];

function compter(ports) {
  const up = ports.filter(p => p.etat === 'up'), adm = ports.filter(p => p.admin === 'down');
  return { ports: ports.length, actifs: up.length, libres: ports.filter(p => p.etat !== 'up' && p.admin !== 'down').length, lib: ports.filter(p => estLibre(p)).length, desac: adm.length,
    occ: ports.length ? Math.round(up.length / ports.length * 1000) / 10 : 0, g10: up.filter(p => p.vitesse >= 1e10).length,
    err: ports.filter(p => p.erreurs > 0).length, coup: ports.reduce((a, p) => a + (+p.coupures || 0), 0), charge: up.filter(p => p.util >= 70).length,
    half: up.filter(p => /half/i.test(p.duplex || '')).length, lent: up.filter(p => p.vitesse && p.vitesse <= 1e8).length,
    sb: ports.filter(p => p.switch_bureau).length, app: ports.reduce((a, p) => a + (p.liste_appareils || []).length, 0) };
}

async function chargerExport(entite, prog) {
  const liste = INDEX.switchs.filter(x => !entite || x.site === entite), res = [];
  let n = 0;
  await Promise.all(liste.map(async x => {
    let d = null;
    try { d = await (await fetch(`donnees/${encodeURIComponent(x.fichier)}.json?t=${Date.now()}`, { cache:'no-store' })).json(); } catch (e) { d = null; }
    res.push({ x, d }); prog(++n / liste.length, `Lecture des switchs : ${n} / ${liste.length}`);
  }));
  const ordre = INDEX.sites;
  res.sort((a, b) => ordre.indexOf(a.x.site) - ordre.indexOf(b.x.site) || a.x.nom.localeCompare(b.x.nom, 'fr', { numeric:true }));
  return res.map(({ x, d }) => ({ site: x.site, nom: x.nom, ip: x.ip || '', modele: x.modele || '', lieu: x.lieu || '', joignable: x.joignable,
    version: d?.switch?.version || '', serie: d?.switch?.serie || '', uptime: d?.switch?.uptime, ports: d?.ports || [], manquant: !d }));
}

function lignesExport(S) {
  [COL_SW, COL_SYN].forEach(C => C.find(c => /^Libres/.test(c[0]))[0] = `Libres ≥ ${LIBRES()} j`);   // seuil choisi sur la page
  const sites = [...new Set(S.map(s => s.site))];
  const syn = sites.map(site => {
    const L = S.filter(s => s.site === site), c = compter(L.flatMap(s => s.ports));
    const mod = Object.entries(L.reduce((a, s) => (a[s.modele || '?'] = (a[s.modele || '?'] || 0) + 1, a), {})).sort((a, b) => b[1] - a[1]).map(([m, k]) => `${k} × ${m}`).join(', ');
    return [entite(site).nom ? `${site} (${entite(site).nom})` : site, L.length, L.filter(s => !s.joignable).length, c.ports, c.actifs, c.libres, c.lib, c.desac, c.occ,
            c.g10, c.err, c.coup, c.charge, c.half, c.lent, c.sb, c.app, mod];
  });
  if (sites.length > 1) {
    const c = compter(S.flatMap(s => s.ports));
    syn.push(['TOTAL', S.length, S.filter(s => !s.joignable).length, c.ports, c.actifs, c.libres, c.lib, c.desac, c.occ, c.g10, c.err, c.coup, c.charge, c.half, c.lent, c.sb, c.app, '']);
  }
  const sw = S.map(s => { const c = compter(s.ports);
    return [s.site, s.nom, s.ip, s.modele, s.lieu, s.joignable ? 'oui' : 'NON', s.version, s.serie, EX.dur(s.uptime), c.ports, c.actifs, c.libres, c.lib, c.desac, c.occ,
            c.err, c.coup, c.charge, c.half, c.lent, c.sb, c.app]; });
  const ports = S.flatMap(s => s.ports.map(p => COL_PORTS.map(([, f]) => { const v = f(s, p); return v == null ? '' : v; })));
  // points d'attention (PDF) : ce qui mérite une action
  const att = [];
  S.filter(s => !s.joignable).forEach(s => att.push([s.site, s.nom, '', 'Switch injoignable', '']));
  S.forEach(s => s.ports.forEach(p => {
    const a = (t, v) => att.push([s.site, s.nom, p.court, t, v + (p.description ? ' · ' + p.description : '')]);
    if (p.erreurs > 0) a('Erreurs', `${p.erreurs} /s`);
    if (p.coupures > 0) a('Coupures sur 24 h', `${p.coupures}`);
    if (p.etat === 'up' && p.util >= 70) a('Port chargé', `${p.util} %`);
    if (p.etat === 'up' && /half/i.test(p.duplex || '')) a('Half-duplex (câble, réglage)', p.duplex);
    if (p.etat === 'up' && p.vitesse && p.vitesse <= 1e8 && (p.voisins || []).some(voisinReseau)) a('Liaison réseau à 100 Mb/s ou moins', vitesse(p.vitesse));
    if (p.switch_bureau) a('Switch de bureau suspecté', 'à vérifier sur place');
    if (p.poe === 'defaut') a('PoE en défaut', 'appareil refusé ou surcharge');
  }));
  const grav = ['Switch injoignable', 'PoE en défaut', 'Erreurs', 'Half-duplex (câble, réglage)', 'Liaison réseau à 100 Mb/s ou moins', 'Port chargé', 'Coupures sur 24 h', 'Switch de bureau suspecté'];
  att.sort((a, b) => grav.indexOf(a[3]) - grav.indexOf(b[3]));   // le plus grave en premier
  return { syn, sw, ports, att };
}

// ---------------- CSV (ports) : UTF-8 avec BOM, séparateur « ; » pour Excel en français
// VLAN : synthèse (un VLAN par ligne) et ports par VLAN, d'après donnees/vlans.json, filtrés par entité si besoin
const COL_VLAN = [['VLAN', 'n', 8], ['Nom', 't', 24], ['Autres noms vus', 't', 26], ['Switchs', 'n', 9], ["Ports d'accès", 'n', 12], ['Accès actifs', 'n', 12], ['Liaisons', 'n', 10], ['Appareils', 'n', 11]];
const COL_VLAN_PORTS = [['VLAN', 8], ['Nom du VLAN', 22], ['Entité', 14], ['Switch', 22], ['Port', 12], ['Rôle', 10], ['État', 9], ['Description', 30], ['Voisin', 22], ['Appareils', 10]];
async function lignesVlans(ent) {
  const V = await vlansCharger(); if (!V || !V.vlans) return null;
  const syn = [], ports = [];
  Object.entries(V.vlans).sort((a, b) => +a[0] - +b[0]).forEach(([num, x]) => {
    let sw = 0, acc = 0, act = 0, lia = 0, app = 0;
    x.m.forEach(([i, a, t]) => { const S = V.switchs[i]; if (!S || (ent && S.s !== ent)) return; sw++;
      [[a, 'accès'], [t, 'liaison']].forEach(([L, role]) => L.forEach(id => { const P = S.p[id]; if (!P) return;
        if (role === 'accès') { acc++; if (P[1] === 'up') act++; app += +P[4] || 0; } else lia++;
        ports.push([+num, x.nom || '', S.s, S.n, P[0], role, P[1], P[2] || '', P[3] || '', +P[4] || 0]); })); });
    if (sw) syn.push([+num, x.nom || '', (x.noms || []).filter(n => n !== x.nom).join(', '), sw, acc, act, lia, app]);
  });
  return { syn, ports };
}
function exportCsvVlans(V) {
  const c = v => { const num = typeof v === 'number'; v = String(v ?? ''); if (!num && /^[=+\-@\t\r]/.test(v)) v = "'" + v;
    return /[;"\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
  return new Blob(['\ufeff' + [COL_VLAN_PORTS.map(x => x[0]), ...V.ports].map(r => r.map(c).join(';')).join('\r\n')], { type:'text/csv;charset=utf-8' });
}
function exportCsv(T) {
  // une cellule texte commençant par = + - @ (ou tabulation) serait exécutée comme formule par Excel : on la préfixe d'une apostrophe
  const c = v => { const num = typeof v === 'number'; v = String(v ?? ''); if (!num && /^[=+\-@\t\r]/.test(v)) v = "'" + v;
    return /[;"\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
  const nb = v => typeof v === 'number' ? String(v).replace('.', ',') : v;
  const lignes = [COL_PORTS.map(x => x[0]), ...T.ports.map(r => r.map(v => typeof v === 'number' ? { n: nb(v) } : v))].map(r => r.map(v => v && v.n !== undefined ? v.n : c(v)).join(';'));
  return new Blob(['﻿' + lignes.join('\r\n')], { type:'text/csv;charset=utf-8' });
}

// ---------------- XLSX : classeur Office Open XML écrit à la main, zippé sans compression
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(b) { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
function zip(fichiers) {
  const enc = new TextEncoder(), parts = [], centre = []; let pos = 0;
  const d = new Date(), heure = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), jour = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  for (const [nom, txt] of fichiers) {
    const n = enc.encode(nom), b = enc.encode(txt), crc = crc32(b);
    const h = new DataView(new ArrayBuffer(30));
    [[0, 0x04034b50, 4], [4, 20, 2], [6, 0x0800, 2], [8, 0, 2], [10, heure, 2], [12, jour, 2], [14, crc, 4], [18, b.length, 4], [22, b.length, 4], [26, n.length, 2], [28, 0, 2]]
      .forEach(([o, v, t]) => t === 4 ? h.setUint32(o, v, true) : h.setUint16(o, v, true));
    const c = new DataView(new ArrayBuffer(46));
    [[0, 0x02014b50, 4], [4, 20, 2], [6, 20, 2], [8, 0x0800, 2], [10, 0, 2], [12, heure, 2], [14, jour, 2], [16, crc, 4], [20, b.length, 4], [24, b.length, 4],
     [28, n.length, 2], [30, 0, 2], [32, 0, 2], [34, 0, 2], [36, 0, 2], [38, 0, 4], [42, pos, 4]]
      .forEach(([o, v, t]) => t === 4 ? c.setUint32(o, v, true) : c.setUint16(o, v, true));
    parts.push(h, n, b); centre.push(c, n); pos += 30 + n.length + b.length;
  }
  const taille = centre.reduce((a, x) => a + x.byteLength, 0), fin = new DataView(new ArrayBuffer(22));
  [[0, 0x06054b50, 4], [4, 0, 2], [6, 0, 2], [8, fichiers.length, 2], [10, fichiers.length, 2], [12, taille, 4], [16, pos, 4], [20, 0, 2]]
    .forEach(([o, v, t]) => t === 4 ? fin.setUint32(o, v, true) : fin.setUint16(o, v, true));
  return new Blob([...parts, ...centre, fin], { type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}
function exportXlsx(T, titre, V) {
  const x = v => String(v ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const col = i => { let s = ''; i++; while (i) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };
  // styles : 0 normal · 1 en-tête · 2 nombre 0.0 · 3 alerte (rouge) · 4 attention (orange) · 5 total (gras) · 6 titre
  const feuille = (entetes, lignes, alerte, ligneTitre) => {
    const debut = ligneTitre ? 3 : 1;
    let r = ligneTitre ? `<row r="1"><c r="A1" t="inlineStr" s="6"><is><t>${x(ligneTitre)}</t></is></c></row>` : '';
    r += `<row r="${debut}">` + entetes.map((e, i) => `<c r="${col(i)}${debut}" t="inlineStr" s="1"><is><t>${x(e[0])}</t></is></c>`).join('') + '</row>';
    lignes.forEach((l, k) => {
      const n = debut + 1 + k, tot = l[0] === 'TOTAL';
      r += `<row r="${n}">` + l.map((v, i) => {
        const st = tot ? 5 : (alerte && alerte(entetes[i][0], v, l)) || (typeof v === 'number' && !Number.isInteger(v) ? 2 : 0);
        if (v === '' || v == null) return st ? `<c r="${col(i)}${n}" s="${st}"/>` : '';
        return typeof v === 'number' ? `<c r="${col(i)}${n}" s="${st}"><v>${v}</v></c>` : `<c r="${col(i)}${n}" t="inlineStr" s="${st}"><is><t xml:space="preserve">${x(v)}</t></is></c>`;
      }).join('') + '</row>';
    });
    const der = col(entetes.length - 1);
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
      `<sheetViews><sheetView workbookViewId="0"><pane ySplit="${debut}" topLeftCell="A${debut + 1}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>` +
      '<cols>' + entetes.map((e, i) => `<col min="${i + 1}" max="${i + 1}" width="${e[e.length - 1]}" customWidth="1"/>`).join('') + '</cols>' +
      `<sheetData>${r}</sheetData><autoFilter ref="A${debut}:${der}${debut + lignes.length}"/></worksheet>`;
  };
  const alerte = (t, v) => typeof v !== 'number' || !v ? 0 : /erreur|injoignables|half/i.test(t) ? 3 : /coupures|chargés|≤ 100|bureau/i.test(t) ? 4 : 0;
  const alertePort = (t, v, l) => t === 'État' && v === 'down' ? 0 : alerte(t, v);
  const feuilles = [['Synthèse par entité', feuille(COL_SYN, T.syn, alerte, titre)], ['Switchs', feuille(COL_SW, T.sw, alerte)]];
  if (T.ports.length) feuilles.push(['Ports', feuille(COL_PORTS.map(c => [c[0], c[3]]), T.ports, alertePort)]);
  if (V && V.syn.length) { feuilles.push(['VLAN', feuille(COL_VLAN.map(c => [c[0], c[2]]), V.syn, null)]);
    feuilles.push(['Ports par VLAN', feuille(COL_VLAN_PORTS, V.ports, null)]); }
  const f = [
    ['[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
      feuilles.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('') + '</Types>'],
    ['_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
    ['xl/workbook.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' +
      feuilles.map(([n], i) => `<sheet name="${x(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('') + '</sheets><definedNames>' +
      feuilles.map(([, xml], i) => { const m = xml.match(/<autoFilter ref="([A-Z]+)(\d+):([A-Z]+)(\d+)"/); return `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">'${x(feuilles[i][0])}'!$${m[1]}$${m[2]}:$${m[3]}$${m[4]}</definedName>`; }).join('') +
      '</definedNames></workbook>'],
    ['xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      feuilles.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('') +
      `<Relationship Id="rId${feuilles.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      '<numFmts count="1"><numFmt numFmtId="164" formatCode="0.0#"/></numFmts>' +
      '<fonts count="4"><font><sz val="10"/><name val="Calibri"/></font><font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font><font><b/><sz val="10"/><name val="Calibri"/></font><font><b/><sz val="14"/><color rgb="FF1E3A8A"/><name val="Calibri"/></font></fonts>' +
      '<fills count="6"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF1E3A8A"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFDE2E2"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFEF3C7"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE2E8F0"/></patternFill></fill></fills>' +
      '<borders count="2"><border/><border><bottom style="thin"><color rgb="FFCBD5E1"/></bottom></border></borders><cellStyleXfs count="1"><xf/></cellStyleXfs>' +
      '<cellXfs count="7"><xf borderId="1" applyBorder="1"/><xf fontId="1" fillId="2" applyFont="1" applyFill="1"><alignment wrapText="1" vertical="center"/></xf><xf numFmtId="164" borderId="1" applyNumberFormat="1" applyBorder="1"/>' +
      '<xf fontId="2" fillId="3" borderId="1" applyFont="1" applyFill="1" applyBorder="1"/><xf fillId="4" borderId="1" applyFill="1" applyBorder="1"/><xf fontId="2" fillId="5" borderId="1" applyFont="1" applyFill="1" applyBorder="1"/><xf fontId="3" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>'],
    ...feuilles.map(([, xml], i) => [`xl/worksheets/sheet${i + 1}.xml`, xml]),
  ];
  return zip(f);
}

// ---------------- PDF : rapport imprimable (A4 paysage) ouvert dans la boîte d'impression du navigateur
function exportPdf(T, titre, avecPorts, V) {
  const t = (cols, lignes, cls = '') => `<table class="${cls}"><thead><tr>${cols.map(c => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>` +
    lignes.map(l => `<tr class="${l[0] === 'TOTAL' ? 'tot' : ''}">${l.map(v => `<td class="${typeof v === 'number' ? 'n' : ''}">${esc(typeof v === 'number' ? v.toLocaleString('fr-FR') : v)}</td>`).join('')}</tr>`).join('') + '</tbody></table>';
  const iP = ['Switch', 'Port', 'Description', 'État', 'Vitesse (Mb/s)', 'VLAN natif', 'Utilisation (%)', 'Erreurs (/s)', 'Coupures 24 h', 'Voisins (LLDP/CDP)', 'Appareils branchés'].map(n => COL_PORTS.findIndex(c => c[0] === n));
  const logo = PARAM.val.logo || new URL(LOGO_DEFAUT, location.href).href;
  const doc = `<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><title>${esc(titre)}</title><style>
    @page { size:A4 landscape; margin:10mm 9mm 12mm; }
    body { font:9px/1.35 "Segoe UI", Arial, sans-serif; color:#0f172a; margin:0; }
    .tete { display:flex; align-items:center; gap:14px; border-bottom:2px solid #1e3a8a; padding-bottom:7px; margin-bottom:10px; }
    .tete img { height:34px; ${PARAM.val.logoBlanc ? 'filter:invert(1) hue-rotate(180deg);' : ''} } .tete h1 { font-size:16px; margin:0; color:#1e3a8a; } .tete p { margin:2px 0 0; color:#475569; }
    h2 { font-size:12px; color:#1e3a8a; margin:14px 0 5px; break-after:avoid; }
    table { width:100%; border-collapse:collapse; margin-bottom:6px; } thead { display:table-header-group; }
    th { background:#1e3a8a; color:#fff; text-align:left; padding:3px 4px; font-weight:600; font-size:8.3px; }
    td { padding:2.5px 4px; border-bottom:1px solid #e2e8f0; vertical-align:top; } td.n { text-align:right; white-space:nowrap; }
    tr { break-inside:avoid; } tr:nth-child(even) td { background:#f8fafc; } tr.tot td { font-weight:700; background:#e2e8f0; }
    .ports td { font-size:7.8px; } .ports td:nth-child(10), .ports td:nth-child(11) { max-width:170px; word-break:break-word; }
    .note { color:#475569; font-size:8.5px; margin-top:8px; } .vide { color:#16a34a; font-weight:600; }
  </style></head><body>
  <div class="tete"><img src="${logo}" onerror="this.remove()"><div><h1>${esc(titre)}</h1><p>Données LibreNMS${INDEX && INDEX.organisation ? ' · ' + esc(INDEX.organisation) : ''}</p></div></div>
  <h2>Synthèse par entité</h2>${t(COL_SYN.map(c => c[0]), T.syn)}
  <h2>Points d'attention (${T.att.length})</h2>${T.att.length ? t(['Entité', 'Switch', 'Port', 'Constat', 'Détail'], T.att) : '<p class="vide">Aucun point d\'attention.</p>'}
  <h2>Switchs</h2>${t(COL_SW.map(c => c[0]), T.sw)}
  ${V && V.syn.length ? `<h2 style="break-before:page">VLAN (${V.syn.length})</h2>${t(COL_VLAN.map(c => c[0]), V.syn)}` : ''}
  ${avecPorts && T.ports.length ? `<h2 style="break-before:page">Détail des ports (${T.ports.length})</h2>${t(iP.map(i => COL_PORTS[i][0]), T.ports.map(r => iP.map(i => r[i])), 'ports')}` : ''}
  <p class="note">Libres = ports inactifs non désactivés. Switch de bureau suspecté : déduction réseau, à vérifier sur place. Erreurs et utilisation : dernier relevé LibreNMS (toutes les 5 minutes).</p>
  </body></html>`;
  const f = document.getElementById('ex_impr');
  f.srcdoc = doc;
  f.onload = () => { const w = f.contentWindow; const go = () => { w.focus(); w.print(); };
    const im = w.document.images; if (!im.length || [...im].every(i => i.complete)) go(); else { let k = 0; [...im].forEach(i => i.addEventListener('load', () => ++k === im.length && go())); setTimeout(go, 1500); } };
}
