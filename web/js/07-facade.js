// 07-facade.js - Supervision Réseau - façade dessinée, fiche du port
// micasama - licence GPL-3.0-or-later - réalisé avec assistance IA, à relire avant mise en production
// Fichiers chargés dans l'ordre de leur numéro par la page (supervision.html) ; ils partagent la même portée globale.

// ------------------------------------------------------------------ styles de façade par marque
// La marque et la famille sont détectées par collecte_switchs.py d'après LibreNMS (os, modèle, description SNMP).
// Paramètres > Façades permet de changer le style d'un modèle (stocké dans PARAM.val.facades[modèle]).
const FAMILLES = {
  hpe:       { nom: 'HPE (Comware)',  caisse: ['#4A5868', '#36424F', '#2A333D'], bord: '#1B232C', cadre: '#56667A', texte: '#F1F5F9', accent: '#01A982', libelle: 'HPE' },
  aruba:     { nom: 'Aruba',          caisse: ['#3F4650', '#2E333A', '#23272D'], bord: '#16191D', cadre: '#5A626C', texte: '#FFFFFF', accent: '#FF8300', libelle: 'aruba' },
  procurve:  { nom: 'HPE ProCurve',   caisse: ['#5E6B78', '#4A5561', '#3A434C'], bord: '#252B31', cadre: '#7A8794', texte: '#F8FAFC', accent: '#0096D6', libelle: 'ProCurve' },
  cisco:     { nom: 'Cisco',          caisse: ['#3C4A57', '#2C3743', '#212A33'], bord: '#151B21', cadre: '#4F6274', texte: '#FFFFFF', accent: '#049FD9', libelle: 'cisco' },
  juniper:   { nom: 'Juniper',        caisse: ['#3A4048', '#2A2F36', '#1F2328'], bord: '#121417', cadre: '#555C66', texte: '#FFFFFF', accent: '#84B135', libelle: 'JUNIPER' },
  mikrotik:  { nom: 'MikroTik',       caisse: ['#4B5058', '#383C42', '#2A2D32'], bord: '#1A1C1F', cadre: '#666B73', texte: '#FFFFFF', accent: '#E03A3E', libelle: 'MikroTik' },
  ubiquiti:  { nom: 'Ubiquiti',       caisse: ['#EEF1F4', '#DDE2E7', '#C9D0D7'], bord: '#9AA4AE', cadre: '#B8C1CA', texte: '#1F2937', accent: '#006FFF', libelle: 'UBIQUITI' },
  dell:      { nom: 'Dell',           caisse: ['#3B4149', '#2B3037', '#20242A'], bord: '#14171A', cadre: '#565D66', texte: '#FFFFFF', accent: '#0076CE', libelle: 'DELL' },
  fortinet:  { nom: 'Fortinet',       caisse: ['#3E4247', '#2D3035', '#222428'], bord: '#151618', cadre: '#5A5E64', texte: '#FFFFFF', accent: '#EE3124', libelle: 'FORTINET' },
  extreme:   { nom: 'Extreme',        caisse: ['#40354F', '#30283D', '#241E2E'], bord: '#17131E', cadre: '#5C5070', texte: '#FFFFFF', accent: '#9B59D0', libelle: 'EXTREME' },
  zyxel:     { nom: 'Zyxel',          caisse: ['#3D4652', '#2D343D', '#22272E'], bord: '#15191E', cadre: '#58636F', texte: '#FFFFFF', accent: '#00A3E0', libelle: 'ZYXEL' },
  netgear:   { nom: 'Netgear',        caisse: ['#3A3F46', '#2B2F35', '#202328'], bord: '#141619', cadre: '#565C64', texte: '#FFFFFF', accent: '#7B2CBF', libelle: 'NETGEAR' },
  tplink:    { nom: 'TP-Link',        caisse: ['#3B4047', '#2C3036', '#212429'], bord: '#141619', cadre: '#575C64', texte: '#FFFFFF', accent: '#4ACBD6', libelle: 'tp-link' },
  allied:    { nom: 'Allied Telesis', caisse: ['#394452', '#2A333E', '#1F262E'], bord: '#13181D', cadre: '#54606E', texte: '#FFFFFF', accent: '#1E9BD7', libelle: 'Allied Telesis' },
  huawei:    { nom: 'Huawei',         caisse: ['#454A50', '#33373C', '#26292D'], bord: '#17191B', cadre: '#5F646B', texte: '#FFFFFF', accent: '#CF0A2C', libelle: 'HUAWEI' },
  generique: { nom: 'Générique',      caisse: ['#4A5868', '#36424F', '#2A333D'], bord: '#1B232C', cadre: '#56667A', texte: '#F1F5F9', accent: '#94A3B8', libelle: '' },
};
function familleDe(sw) {                       // choix manuel (Paramètres > Façades) sinon détection du serveur
  const choix = (PARAM.val.facades || {})[sw.modele || ''];
  const f = FAMILLES[choix] ? choix : FAMILLES[sw.famille] ? sw.famille : (sw.famille === undefined ? 'hpe' : 'generique');
  return { cle: f, ...FAMILLES[f], libelle: FAMILLES[f].libelle || (sw.marque || '').toUpperCase() };
}
// Ports mixtes (ProCurve 2810, 2510G, 2910al…) : les derniers ports cuivre ont aussi une cage SFP ; un seul des deux sert.
// p.mixte = 'fibre' | 'cuivre' (support lu en SNMP) | '' (inconnu : cuivre dessiné comme d'habitude, cage en pointillés)
const MIXTE_TXT = { fibre: 'fibre utilisée (cage SFP)', cuivre: 'cuivre utilisé (prise RJ45)', '': 'cuivre ou fibre, support pas encore lu' };
function portMixteVide(p, x, y, w, h, bas, cage) {    // côté non utilisé d'un port mixte : grisé, même port au clic
  const t = p.mixte === 'fibre' ? 'F' : p.mixte === 'cuivre' ? 'C' : '?';
  return `<g class="port mixte-vide${SEL == p.id ? ' sel' : ''}" data-id="${p.id}"><rect class="cadre" x="${x}" y="${y}" width="${w}" height="${h}" rx="3"
      fill="${cage ? '#2A3441' : '#1E2733'}" stroke="#64748B" stroke-width="1" ${p.mixte ? '' : 'stroke-dasharray="3 2"'} opacity=".75"/>
    <text x="${x + w / 2}" y="${y + h / 2 + 3.5}" text-anchor="middle" font-size="9" font-weight="700" fill="#94A3B8" font-family="Arial">${t}</text>
    <text x="${x + w / 2}" y="${bas ? y + h + 12 : y - 4}" text-anchor="middle" font-size="9" fill="var(--num-port, #CBD5E1)" font-family="Arial">${p.num}</text></g>`;
}
function svgMembre(m, ports) {
  const cu = ports.filter(p => p.genre === 'rj45'), mixtes = cu.filter(p => p.mixte !== undefined);
  const cages = [...ports.filter(p => p.genre !== 'rj45'), ...mixtes.map(p => ({ ...p, _cage: true }))];
  const W = 30, H = 26, G = 12;
  const colsCu = Math.ceil(Math.max(cu.length ? Math.max(...cu.map(p => p.num)) : 0, m.cuivre || 0) / 2);
  const blocs = Math.ceil(colsCu / 6), largCu = colsCu * W + Math.max(0, blocs - 1) * G;
  const q = cages.some(p => p.genre.startsWith('qsfp'));
  const colsCg = cages.length > 2 ? Math.ceil(cages.length / 2) : cages.length, largCg = colsCg * (q ? 48 : 36);
  const x0 = 160, haut = 156, larg = x0 + largCu + (cages.length ? 34 + largCg : 0) + 44 + (mixtes.length ? 40 : 0);
  const yRang = [50, 50 + H + 18];
  const voisinsHaut = [], voisinsBas = [];
  const id = 'm' + m.membre.replace(/\W/g, '');
  const marge = NOMS ? 110 : 72;
  const F = familleDe(DATA.switch);
  const clair = parseInt(F.caisse[0].slice(1, 3), 16) > 180;   // boîtier blanc (Ubiquiti…) : textes foncés
  let s = `<svg width="${larg}" height="${haut + 2 * marge + 6}" viewBox="0 -${marge} ${larg} ${haut + 2 * marge + 6}" style="display:block;margin:4px 0${clair ? ';--num-port:#334155' : ''}">
    <defs><linearGradient id="g${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${F.caisse[0]}"/><stop offset=".5" stop-color="${F.caisse[1]}"/><stop offset="1" stop-color="${F.caisse[2]}"/></linearGradient>
    <linearGradient id="r${id}" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#ffffff" stop-opacity="0"/><stop offset=".5" stop-color="#ffffff" stop-opacity=".07"/><stop offset="1" stop-color="#ffffff" stop-opacity="0"/></linearGradient>
    <linearGradient id="c${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#E2E8F0"/><stop offset="1" stop-color="#94A3B8"/></linearGradient></defs>`;
  s += `<rect x="2" y="2" width="${larg - 4}" height="${haut}" rx="10" fill="url(#g${id})" stroke="${F.bord}" stroke-width="2"/>`;
  s += `<rect x="2" y="2" width="${larg - 4}" height="${haut}" rx="10" fill="url(#r${id})"/>`;
  s += `<rect x="12" y="12" width="${larg - 24}" height="${haut - 20}" rx="6" fill="none" stroke="${F.cadre}" stroke-opacity=".6"/>`;
  s += `<rect x="14" y="${haut - 3}" width="${larg - 28}" height="3" rx="1.5" fill="${F.accent}" opacity=".9"/>`;   // liseré aux couleurs de la marque
  for (let k = 0; k < 6; k++) s += `<rect x="${larg - 30}" y="${30 + k * 16}" width="10" height="3" rx="1.5" fill="#1F2730"/>`;   // aérations
  const marqueTxt = F.libelle, tl = marqueTxt.length > 9 ? 15 : marqueTxt.length > 6 ? 18 : 21;
  s += `<text x="24" y="46" fill="${F.texte}" font-size="${tl}" font-weight="800" font-family="Arial" letter-spacing="1">${esc(marqueTxt)}</text>`;
  s += `<rect x="24" y="50" width="${Math.min(110, marqueTxt.length * tl * 0.62)}" height="2.5" rx="1" fill="${F.accent}"/>`;
  const mots = (DATA.switch.modele || '').replace(/^(HPE|HP|Aruba|Cisco|Juniper|Dell|MikroTik|Ubiquiti|Netgear|Zyxel|Huawei|TP-Link)\s*/i, '').split(/\s+/), lm = [''];
  mots.forEach(w => { if ((lm[lm.length - 1] + ' ' + w).trim().length > 17 && lm.length < 2) lm.push(''); lm[lm.length - 1] = (lm[lm.length - 1] + ' ' + w).trim(); });
  lm.forEach((l, i) => { s += `<text x="24" y="${66 + i * 13}" fill="${F.texte}" fill-opacity=".8" font-size="10.5" font-family="Arial">${esc(l.slice(0, 20))}</text>`; });
  let yb = 66 + lm.length * 13;
  if (DATA.switch.version) { s += `<text x="24" y="${yb}" fill="${F.texte}" fill-opacity=".55" font-size="9.5" font-family="Arial">${esc(((DATA.switch.os || '') + ' ' + DATA.switch.version).trim().slice(0, 26))}</text>`; yb += 12; }
  if (DATA.membres.length > 1) s += `<text x="24" y="${Math.min(yb, 102)}" fill="#FDE68A" font-size="11" font-family="Arial">${/comware/i.test(DATA.switch.os || '') ? 'Membre IRF' : 'Membre de pile'} ${esc(m.membre)}</text>`;
  [['SYS', '#22C55E'], ['PWR', '#22C55E']].forEach(([t, c], i) => {
    const on = DATA.switch.joignable;
    s += `<circle cx="30" cy="${112 + i * 16}" r="4" fill="${on ? c : '#64748B'}" ${on ? `class="lueur" style="--g:${c}"` : ''}/><text x="40" y="${116 + i * 16}" fill="#94A3B8" font-size="10" font-family="Arial">${t}</text>`;
  });
  const parNum = Object.fromEntries(cu.map(p => [p.num, p]));
  for (let n = 1; n <= colsCu * 2; n++) {
    const c = Math.ceil(n / 2) - 1, r = (n % 2) ? 0 : 1;
    const x = x0 + c * W + Math.floor(c / 6) * G, y = yRang[r], p = parNum[n];
    s += !p ? `<rect x="${x}" y="${y}" width="${W - 4}" height="${H}" rx="2" fill="#1E2733" opacity=".45"/>`
      : p.mixte === 'fibre' ? portMixteVide(p, x, y, W - 4, H, r, false) : portRj45(p, x, y, W - 4, H, r);
    if (p && p.mixte !== 'fibre') (r ? voisinsBas : voisinsHaut).push([p, x + (W - 4) / 2, r ? y + H + 4 : y - 4]);
  }
  const xc = x0 + largCu + 34;
  cages.forEach((p, i) => {
    const w = p.genre.startsWith('qsfp') ? 44 : 32;
    const c = cages.length > 2 ? Math.floor(i / 2) : i, r = cages.length > 2 ? i % 2 : 0;
    const x = xc + c * (w + 4), y = cages.length > 2 ? yRang[r] : yRang[0] + 22;
    if (p._cage && p.mixte !== 'fibre') { s += portMixteVide(p, x, y, w, H, r, true); return; }
    s += portCage(p, x, y, w, H, r, id);
    (r ? voisinsBas : voisinsHaut).push([p, x + w / 2, r ? y + H + 4 : y - 4]);
  });
  const lib = (x, t) => `<text x="${x}" y="${yRang[1] + H + 30}" fill="${clair ? '#475569' : '#94A3B8'}" font-size="10" font-family="Arial">${t}</text>`;
  if (cu.length) s += lib(x0, `RJ45 ${Math.min(...cu.map(p => p.num))}-${Math.max(...cu.map(p => p.num))}`);
  const autres = [...new Set(cages.filter(p => !p._cage).map(p => p.genre.toUpperCase()))].join(' / ');
  if (cages.length) s += lib(xc, esc(autres) + (mixtes.length ? `${autres ? ' · ' : 'SFP '}mixtes ${Math.min(...mixtes.map(p => p.num))}-${Math.max(...mixtes.map(p => p.num))}` : ''));
  const etiq = (L, haut) => {
    // étiquettes : largeur mesurée, jamais coupées au bord du dessin (décalées vers l'intérieur),
    // rangées sur plusieurs niveaux sans se chevaucher
    const NIV = NOMS ? 5 : 3, fin = new Array(NIV).fill(-1e9); let traits = '', bulles = '';
    L.filter(([p]) => p.voisins.some(voisinReseau) || (NOMS && appareils(p).length)).forEach(([p, x, y]) => {
      let v = p.voisins.find(voisinReseau);
      if (!v) { const A = appareils(p), a = A[0]; v = { nom: `${EMOJI[a.type] || ''} ${nomApp(a)}${A.length > 1 ? ' +' + (A.length - 1) : ''}`, id: null, app: true }; }
      const txt = v.nom.length > 48 ? v.nom.slice(0, 47) + '…' : v.nom;
      const lw = Math.ceil(largeurTexte(txt)) + 18;
      let gx = Math.min(x - 6, larg - 4 - lw); gx = Math.max(2, gx);
      let niveau = fin.findIndex(f => gx >= f + 6);
      if (niveau < 0) niveau = fin.indexOf(Math.min(...fin));
      fin[niveau] = gx + lw;
      const yy = haut ? -16 - niveau * 19 : 176 + niveau * 19;
      traits += `<line x1="${x}" y1="${y}" x2="${x}" y2="${haut ? yy + 4 : yy - 13}" stroke="${p.etat === 'up' ? '#60A5FA' : '#64748B'}" stroke-width="1.5" class="${p.etat === 'up' ? 'flux' : ''}"/>`;
      bulles += `<g class="etiq"><title>${esc(v.nom)} (port ${esc(p.court)})</title>${v.id ? `<a href="${lienDev(v.id)}">` : ''}<rect x="${gx}" y="${yy - 13}" width="${lw}" height="18" rx="9" fill="${v.id ? '#1D4ED8' : v.app ? '#0F3D3A' : '#334155'}" stroke="${v.id ? '#60A5FA' : v.app ? '#2DD4BF' : '#64748B'}"/>` +
           `<text x="${gx + 9}" y="${yy}" font-size="11" font-family="Arial" fill="#F8FAFC">${esc(txt)}</text>${v.id ? '</a>' : ''}</g>`;
    });
    s += traits + bulles;   // traits d'abord : aucune étiquette n'est barrée par le trait d'un autre port
  };
  etiq(voisinsHaut, true); etiq(voisinsBas, false);
  return s + '</svg>';
}

function marques(p, x, y, w, h) {
  let s = '';
  if (p.etat === 'up') {              // voyant d'activité : clignote d'autant plus vite que le port est chargé
    const d = p.util > 0 ? Math.max(.12, 1.4 - p.util / 70).toFixed(2) : 0;
    s += `<rect x="${x + 3}" y="${y + 3}" width="5" height="3" rx="1" fill="#A3E635" class="lueur ${d ? 'led-act' : ''}" style="--g:#A3E635;${d ? `--d:${d}s` : ''}"/>`;
    if (p.util > 0) {
      const c = p.util >= 90 ? '#F87171' : p.util >= 70 ? '#FBBF24' : '#E2E8F0';
      s += `<rect x="${x + 2}" y="${y + h - 5}" width="${Math.max(2, (w - 4) * Math.min(p.util, 100) / 100)}" height="3" rx="1" fill="${c}"/>`;
    }
  }
  if (p.voisins.length) s += `<circle cx="${x + w - 5}" cy="${y + 5}" r="2.6" fill="#F8FAFC"/>`;
  if (p.switch_bureau) s += `<path d="M${x + 2} ${y + h - 3} L${x + 7} ${y + h - 11} L${x + 12} ${y + h - 3} Z" fill="#FBBF24" stroke="#7C2D12" stroke-width=".6"/>`;
  if (p.poe === 'alimente' || p.poe === 'defaut')       // PoE : petit éclair jaune en bas à droite (rouge si défaut)
    s += `<path class="poe" d="M${x + w - 5.5} ${y + h - 11} l-3 5.2 h2.4 l-1.4 4.3 l4-5.6 h-2.4 l1.6-3.9 z" fill="${p.poe === 'defaut' ? '#F87171' : '#FDE047'}" stroke="#1F2937" stroke-width=".5"/>`;
  if (p.admin === 'down') s += `<path d="M${x + 7} ${y + 7} L${x + w - 7} ${y + h - 7} M${x + w - 7} ${y + 7} L${x + 7} ${y + h - 7}" stroke="#FCA5A5" stroke-width="1.8" stroke-linecap="round"/>`;
  return s;
}
// graphes du port : ceux que LibreNMS dessine déjà (même serveur, même session), au choix de la mesure et de la période.
// Le choix est gardé pendant la visite (passer d'un port à l'autre garde la même vue).
const GRAPHES = { types: [['port_bits', 'Trafic'], ['port_upkts', 'Paquets'], ['port_errors', 'Erreurs']],
  periodes: [[6 * 3600, '6 h'], [86400, '24 h'], [7 * 86400, '7 jours'], [30 * 86400, '30 jours']], type: 'port_bits', periode: 86400 };
function graphesPort(p) {
  const z = document.getElementById('pg_graphes'); if (!z) return;
  const l = Math.max(320, Math.min(560, (z.clientWidth || 420) - 4)), src = `/graph.php?type=${GRAPHES.type}&id=${encodeURIComponent(p.id)}&from=-${GRAPHES.periode}&to=now&width=${l}&height=150&legend=yes&t=${Date.now()}`;
  z.innerHTML = `<div class="pg-choix">${GRAPHES.types.map(([t, n]) => `<button type="button" data-gt="${t}" class="${GRAPHES.type === t ? 'actif' : ''}">${n}</button>`).join('')}</div>` +
    `<div class="pg-choix">${GRAPHES.periodes.map(([s, n]) => `<button type="button" data-gp="${s}" class="${GRAPHES.periode === s ? 'actif' : ''}">${n}</button>`).join('')}</div>` +
    `<a class="pg-image" href="${lienPort(DATA.switch.id, p.id)}" title="Ouvrir tous les graphes du port dans LibreNMS"><img alt="Graphe LibreNMS" src="${src}"></a>` +
    `<div class="pg-erreur" hidden>Graphe indisponible : LibreNMS ne le fournit pas pour ce port, ou la session LibreNMS a expiré. <a href="${lienPort(DATA.switch.id, p.id)}">Ouvrir le port dans LibreNMS ↗</a></div>`;
  const img = z.querySelector('img');
  img.onerror = () => { img.closest('a').hidden = true; z.querySelector('.pg-erreur').hidden = false; };
  z.querySelectorAll('[data-gt]').forEach(b => b.onclick = () => { GRAPHES.type = b.dataset.gt; graphesPort(p); });
  z.querySelectorAll('[data-gp]').forEach(b => b.onclick = () => { GRAPHES.periode = +b.dataset.gp; graphesPort(p); });
}
const classesLent = p => { const l = lentVu(SW, p); return l ? ` lent${l}${verdictLent(SW, p.id) === 'verif' ? ' lent-verif' : ''}` : ''; };
function portRj45(p, x, y, w, h, bas) {
  const c = couleur(p), err = p.erreurs > 0;
  const tab = bas ? `<rect x="${x + w / 2 - 4}" y="${y + h - 6}" width="8" height="5" fill="#0B1118"/>` : `<rect x="${x + w / 2 - 4}" y="${y + 1}" width="8" height="5" fill="#0B1118"/>`;
  return `<g class="port${SEL == p.id ? ' sel' : ''}${estLibre(p) ? ' libre' : ''}${classesAlerte(p)}${classesLent(p)}" data-id="${p.id}"><rect class="cadre${p.etat === 'up' ? ' lueur' : ''}" style="--g:${c}55" x="${x}" y="${y}" width="${w}" height="${h}" rx="3"
      fill="${c}" stroke="${err ? '#F87171' : '#0B1118'}" stroke-width="${err ? 2.4 : 1}"/>${tab}${marques(p, x, y, w, h)}
    <text x="${x + w / 2}" y="${bas ? y + h + 12 : y - 4}" text-anchor="middle" font-size="9" fill="var(--num-port, #CBD5E1)" font-family="Arial">${p.num}</text></g>`;
}
function portCage(p, x, y, w, h, bas, id) {
  const c = couleur(p), err = p.erreurs > 0;
  return `<g class="port${SEL == p.id ? ' sel' : ''}${estLibre(p) ? ' libre' : ''}${classesAlerte(p)}${classesLent(p)}" data-id="${p.id}"><rect class="cadre" x="${x}" y="${y}" width="${w}" height="${h}" rx="3" fill="url(#c${id})"
      stroke="${err ? '#F87171' : '#CBD5E1'}" stroke-width="${err ? 2.4 : 1.5}"/>
    <rect x="${x + 3}" y="${y + 6}" width="${w - 6}" height="${h - 12}" rx="1.5" fill="${c}" ${p.etat === 'up' ? `class="lueur" style="--g:${c}"` : ''}/>${marques(p, x, y, w, h)}
    <text x="${x + w / 2}" y="${bas ? y + h + 12 : y - 4}" text-anchor="middle" font-size="9" fill="var(--num-port, #CBD5E1)" font-family="Arial">${p.num}</text></g>`;
}

function resume(p) {
  const v = p.voisins.map(v => `${esc(v.nom)} ${esc(v.port)}`).join(', ');
  return `<b>${esc(p.nom)}</b>${p.description ? ' · ' + esc(p.description) : ''}<br>` +
    (p.admin === 'down' ? 'Désactivé (shutdown)' : p.etat === 'up' ? `Actif · ${vitesse(p.vitesse)} ${esc(p.duplex)}` : 'Inactif : rien de branché ou câble débranché') +
    (p.mixte !== undefined ? `<br>Port mixte : ${MIXTE_TXT[p.mixte] || MIXTE_TXT['']}` : '') +
    (inactifTexte(p) ? `<br>${estLibre(p) ? '<b>Port libre</b> : ' : ''}${inactifTexte(p)}` : '') +
    (p.poe ? `<br>${p.poe === 'alimente' ? '⚡ ' : ''}${poeTexte(p)}` : '') +
    (p.etat === 'up' ? `<br>↓ ${debit(p.entree)} · ↑ ${debit(p.sortie)} · ${p.util} %` : '') +
    (p.vlan ? `<br>VLAN ${esc(p.vlan)}${p.vlans.length > 1 ? ' + ' + (p.vlans.length - 1) + ' autres' : ''}` : '') +
    (v ? `<br>Voisin : ${v}` : '') +
    (appareils(p).length ? '<br>' + appareils(p).slice(0, 4).map(a => `${EMOJI[a.type] || ''} ${esc(nomApp(a))}${a.nom && a.ip ? ' · ' + esc(a.ip) : ''}`).join('<br>') +
       (appareils(p).length > 4 ? `<br>… et ${appareils(p).length - 4} autre(s)` : '') : p.appareils ? `<br>${p.appareils} appareils derrière (liaison)` : '') +
    (p.erreurs > 0 ? `<br><b>Erreurs : ${p.erreurs}/s</b>` : '') + (p.coupures ? `<br><b>${p.coupures} coupure(s) sur 24 h</b>` : '') +
    (p.switch_bureau ? `<br><b>Switch de bureau suspecté</b> (${esc(p.switch_bureau.niveau)}, à vérifier sur place)` : '');
}
function bulle(ev, p) {
  const b = document.getElementById('bulle');
  if (!ev) { b.style.display = 'none'; return; }
  b.innerHTML = resume(p); b.style.display = 'block';
  b.style.left = Math.min(ev.clientX + 16, innerWidth - b.offsetWidth - 10) + 'px';
  b.style.top = Math.min(ev.clientY + 16, innerHeight - b.offsetHeight - 10) + 'px';
}

function ouvrir(idp) {
  const p = DATA.ports.find(x => String(x.id) === String(idp)); if (!p) return;
  SEL = p.id; const s = DATA.switch;
  document.querySelectorAll('svg .port').forEach(g => g.classList.toggle('sel', g.dataset.id == p.id));
  document.getElementById('p_titre').textContent = p.nom;
  document.getElementById('p_sous').textContent = (p.description || 'sans description') + ' · ' + s.nom;
  const etat = p.admin === 'down' ? '<span class="puce ko">désactivé</span>' : p.etat === 'up' ? '<span class="puce ok">actif</span>' : '<span class="puce av">inactif</span>';
  const lignes = [
    ['État', etat], ['Vitesse / duplex', p.etat === 'up' ? `${vitesse(p.vitesse)} ${esc(p.duplex)}` + (p.lent ? ` <span class="puce lent${p.lent}">${p.lent} Mb/s : câble ou négociation à vérifier ?</span>` +
      (verdictLent(SW, p.id) ? ` <span class="puce neutre">verdict : ${VERDICT_TXT[verdictLent(SW, p.id)]}</span>` : '') + `<div style="margin-top:6px">${boutonsLent(SW, p.id)}</div>` : '') : '—'],
    ...(p.mixte !== undefined ? [['Port mixte', MIXTE_TXT[p.mixte] || MIXTE_TXT['']]] : []),
    ['Erreurs', p.erreurs ? `<b style="color:var(--ko)">${p.erreurs}/s</b>` : 'aucune'], ['Broadcast reçu', p.broadcast ? p.broadcast + ' paquets/s' : '0'],
    ['Coupures (24 h)', p.coupures || 0], ['Dernier changement', p.depuis != null ? 'il y a ' + duree(p.depuis) : '—'],
    ...(p.etat !== 'up' && p.inactif != null ? [['Inactivité', esc(inactifTexte(p)) + (estLibre(p) ? ' <span class="puce libre">port libre</span>' : '')]] : []),
    ['VLAN natif', lienVlan(p.vlan) || '—'], ['VLAN', p.vlans.length ? p.vlans.map(lienVlan).join(', ') : '—'], ['Spanning-tree', esc(p.stp || '—')],
    ['Appareils derrière', p.appareils != null ? p.appareils + ' adresse(s) MAC sur 7 jours' : '—'],
    ['Type de port', esc(p.genre.toUpperCase()) + (p.module ? ' · ' + esc(p.module) : '')],
    ['PoE', p.poe ? (p.poe === 'alimente' ? '<span class="puce av">⚡ alimente un appareil</span>' : p.poe === 'defaut' ? '<span class="puce ko">défaut</span>' : esc(POE_TXT[p.poe] || p.poe)) : 'sans PoE (ou non relevé)'], ['Puissance optique', p.dbm != null ? esc(p.dbm) + ' dBm' : '—'],
    ['MTU', esc(p.mtu || '—')], ['Adresse MAC du port', esc(p.mac || '—')],
  ];
  const bp = (BORNES || []).filter(b => b.f === SW && String(b.pid) === String(p.id)).map(b => ({ ...b, e: p.etat, poe: p.poe }));   // piste d'après l'état du port affiché
  if (bp.length) lignes.splice(1, 0, ['Borne Wi-Fi', bp.map(b => `<div class="pt-borne"><b>${esc(b.n)}</b><span style="color:var(--gris)">${esc(b.i)}</span>` +
    (b.j ? '<span class="puce ok">répond au ping</span>' : `<span class="puce av">hors ligne${b.d ? ' depuis ' + esc(depuisTxt(Date.now() / 1000 - b.d)) : ''}</span>`) +
    (diagBorne(b) ? `<div style="color:var(--gris);font-size:12px;width:100%">${esc(diagBorne(b))}</div>` : '') + '</div>').join('')]);
  const vois = p.voisins.map(v => `<div class="voisin">${icone(voisinReseau(v) ? 'switch' : 'ports', 22)}<div>${v.id ? `<a href="${lienDev(v.id)}"><b>${esc(v.nom)}</b></a>` : `<b>${esc(v.nom)}</b>`}
      <div style="color:var(--gris);font-size:12px">${esc(v.port)} · ${esc(v.protocole)}</div>${v.plateforme ? `<div style="color:var(--gris);font-size:11.5px">${esc(v.plateforme)}</div>` : ''}</div></div>`).join('');

  document.getElementById('p_corps').innerHTML =
    (p.switch_bureau ? `<div class="alerte"><b>Switch de bureau suspecté</b> : ${esc(p.switch_bureau.niveau)}, ${esc(p.switch_bureau.indice || '')}. À vérifier sur place.</div>` : '') +
    (p.erreurs > 0 || p.coupures > 2 ? `<div class="alerte">Port à surveiller : ${[p.erreurs ? 'erreurs de transmission (câble, prise, connecteur)' : '', p.coupures > 2 ? p.coupures + ' coupures en 24 h' : ''].filter(Boolean).join(' et ')}.</div>` : '') +
    `<div class="kpis"><div class="kpi"><b>${p.etat === 'up' ? debit(p.entree) : '—'}</b><span>entrant</span></div><div class="kpi"><b>${p.etat === 'up' ? debit(p.sortie) : '—'}</b><span>sortant</span></div>
     <div class="kpi"><b>${p.etat === 'up' ? p.util + ' %' : '—'}</b><span>utilisation</span></div></div>` +
    `<table>${lignes.map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`).join('')}</table>` +
    `<h3>Voisin${p.voisins.length > 1 ? 's' : ''}</h3>${vois || '<div style="color:var(--gris)">aucun voisin LLDP/CDP</div>'}` +
    `<h3>Appareils branchés${appareils(p).length ? ' (' + appareils(p).length + ')' : ''}</h3>` +
    (appareils(p).length ? appareils(p).map(a => `<div class="voisin">${pastilleApp(a.type, a.constructeur, 40)}<div style="flex:1">
        <b>${esc(nomApp(a))}</b> <span style="color:var(--gris);font-size:12px">${esc(a.type)}</span> ${puceNiveau(a.niveau, a.preuve)}${a.wifi ? ' <span class="puce neutre">Wi-Fi</span>' : ''}
        <div style="color:var(--gris);font-size:12px">${[a.nom && a.ip ? esc(a.ip) : '', esc(a.mac), esc(a.constructeur)].filter(Boolean).join(' · ')}</div>
        <div style="color:var(--gris);font-size:11.5px">${[a.preuve ? esc(a.preuve) : '', a.vu ? 'vu le ' + esc(a.vu) : ''].filter(Boolean).join(' · ')}</div></div>
        ${boutonModifier(a.mac, a.type, a.niveau === 'manuel' ? a.nom : '')}</div>`).join('')
      : `<div style="color:var(--gris)">${p.appareils ? p.appareils + ' appareils vus : c\'est une liaison ou une borne, ils ne sont pas détaillés.' : 'aucun appareil vu sur 7 jours'}</div>`) +
    '<div class="note">Nom DNS, IP et constructeur d\'après LibreNMS. Le type porte son niveau de preuve ; « Modifier » le corrige (administrateurs).</div>' +
    (lexFamille(s) ? `<h3>Commandes pour ce port</h3>` + LEXIQUE[lexFamille(s)].sections.flatMap(([, l]) => l)
        .filter(l => /^(Détail|Adresses MAC vues|Entrer dans un port|Passer en configuration|Désactiver|Réactiver|Port de poste|Couper puis|Tester le câble|Enregistrer)/.test(l[0])
          && (p.poe || !/PoE/.test(l[0])) && (p.genre === 'rj45' || !/câble/.test(l[0])))
        .map(l => lexLigne(l, p.nom, p.vlan)).join('') + `<a class="lien-btn" href="#" data-lexique-port="${esc(p.id)}">Toutes les commandes ↗</a>` : '') +
    `<h3>Graphes</h3><div class="pg-graphes" id="pg_graphes"></div>` +
    `<a class="lien-btn" href="${lienPort(s.id, p.id)}">Ouvrir le port dans LibreNMS ↗</a><a class="lien-btn" href="${lienDev(s.id)}">Fiche du switch ↗</a>`;
  lentBrancher(document.getElementById('p_corps'));
  modifBrancher(document.getElementById('p_corps'), () => { appliquerManuels(p.liste_appareils, true); ouvrir(p.id); });
  graphesPort(p);
  document.getElementById('panneau').classList.add('ouvert'); document.getElementById('voile').classList.add('ouvert');
}
function fermer() {
  SEL = null; document.getElementById('panneau').classList.remove('ouvert'); document.getElementById('voile').classList.remove('ouvert');
  document.querySelectorAll('svg .sel').forEach(g => g.classList.remove('sel'));
}

function liste() {
  const t = document.getElementById('recherche').value.toLowerCase();
  const P = DATA.ports.filter(p => (!FILTRES.has('l10') || lentVu(SW, p) === 10) && (!FILTRES.has('l100') || lentVu(SW, p) === 100) && (!FILTRES.has('actifs') || p.etat === 'up') && (!FILTRES.has('libres') || estLibre(p)) && (!FILTRES.has('poe') || p.poe === 'alimente') && (!FILTRES.has('voisins') || p.voisins.length) && Object.keys(ALERTES).every(k => !FILTRES.has(k) || ALERTES[k](p)) &&
    (!t || [p.nom, p.court, p.description, p.vlan, ...p.vlans, ...p.voisins.map(v => v.nom), ...appareils(p).map(a => [a.nom, a.ip, a.mac, a.constructeur, a.type].join(' '))].join(' ').toLowerCase().includes(t)));
  document.getElementById('liste').innerHTML = '<thead><tr><th>Port</th><th>Description</th><th>État</th><th>Vitesse</th><th>↓ Entrée</th><th>↑ Sortie</th><th>Utilisation</th><th>VLAN</th><th>Voisin</th><th>Appareils</th><th>Signal</th></tr></thead><tbody>' +
    P.map(p => `<tr onclick="ouvrir('${p.id}')"><td><span style="display:inline-block;width:10px;height:10px;border-radius:3px;background:${couleur(p)};margin-right:7px;vertical-align:-1px"></span><b>${esc(p.court)}</b></td>
      <td>${esc(p.description)}</td><td>${p.admin === 'down' ? '<span class="puce ko">désactivé</span>' : p.etat === 'up' ? '<span class="puce ok">actif</span>' : '<span style="color:var(--gris)">inactif</span>'}</td>
      <td>${p.etat === 'up' ? vitesse(p.vitesse) : ''}</td><td>${p.etat === 'up' ? debit(p.entree) : ''}</td><td>${p.etat === 'up' ? debit(p.sortie) : ''}</td>
      <td>${p.etat === 'up' ? `<span class="jauge"><i style="width:${Math.min(100, p.util)}%;background-position:${-Math.min(100, p.util) * 2}px 0"></i></span>${p.util} %` : ''}</td>
      <td>${esc(p.vlan || '')}</td><td>${p.voisins.map(v => esc(v.nom)).join('<br>')}</td><td>${appareils(p).length ? appareils(p).slice(0, 2).map(a => `${EMOJI[a.type] || ''} ${esc(nomApp(a))}`).join('<br>') + (appareils(p).length > 2 ? `<br><span style="color:var(--gris)">+${appareils(p).length - 2}</span>` : '') : (p.appareils ?? '')}</td>
      <td>${[p.erreurs ? '<span class="puce ko">erreurs</span>' : '', p.coupures ? `<span class="puce av">${p.coupures} coupure(s)</span>` : '', p.util >= 70 ? '<span class="puce av">chargé</span>' : '', p.switch_bureau ? '<span class="puce av">switch de bureau ?</span>' : '', estLibre(p) ? `<span class="puce libre" title="${esc(inactifTexte(p))}">libre · ${p.jamais ? 'jamais actif' : anciennete(p.inactif)}</span>` : '',
        p.poe === 'alimente' ? '<span class="puce av" title="Alimente un appareil en PoE">⚡ PoE</span>' : p.poe === 'defaut' ? '<span class="puce ko">défaut PoE</span>' : ''].join(' ')}</td></tr>`).join('') + '</tbody>';
}
document.getElementById('recherche').addEventListener('input', () => DATA && liste());
document.addEventListener('keydown', e => { if (e.key === 'Escape') fermer(); });
