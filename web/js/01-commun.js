// 01-commun.js - Supervision Réseau - constantes, outils communs, icônes, vignettes et appels au serveur
// micasama - licence GPL-3.0-or-later - réalisé avec assistance IA, à relire avant mise en production
// Fichiers chargés dans l'ordre de leur numéro par la page (supervision.html) ; ils partagent la même portée globale.

const VERSION = '2.10.1', VERSION_DATE = '13/12/2026';   // même numéro dans outils/commun.py, web/actions.php et les liens ?v= de la page
const param = new URLSearchParams(location.search);
const SW = (param.get('sw') || '').replace(/[^A-Za-z0-9._-]/g, '_');
let DATA = null, INDEX = null, SEL = null, PREMIER = true;
const FILTRES = new Set();
const COUL = { off:'#1E2733', admin:'#5B2333', 10:'#F59E0B', 100:'#F59E0B', 1000:'#22C55E', 10000:'#3B82F6', 25000:'#A78BFA', 40000:'#A78BFA', 100000:'#C084FC' };

// thème (mémorisé dans ce navigateur si possible)
try { const t = localStorage.getItem('sw-theme'); if (t) document.documentElement.dataset.theme = t; } catch (e) {}
document.getElementById('theme').onclick = () => {
  const t = document.documentElement.dataset.theme === 'clair' ? 'sombre' : 'clair';
  document.documentElement.dataset.theme = t; try { localStorage.setItem('sw-theme', t); } catch (e) {}
};

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function debit(b) { if (!b) return '0'; const u = ['bit/s','kbit/s','Mbit/s','Gbit/s']; let i = 0; while (b >= 1000 && i < 3) { b /= 1000; i++; } return (b >= 100 ? b.toFixed(0) : b.toFixed(1)) + ' ' + u[i]; }
const vitesse = v => !v ? '—' : v >= 1e9 ? (v / 1e9) + 'G' : (v / 1e6) + 'M';
function duree(s) { if (s == null) return '—'; const j = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60);
  return j ? `${j} j ${h} h` : h ? `${h} h ${m} min` : `${m} min`; }
function couleur(p) {
  if (p.admin === 'down') return COUL.admin;
  if (p.etat !== 'up') return COUL.off;
  const mb = Math.round(p.vitesse / 1e6); return COUL[mb] || (mb > 10000 ? COUL[25000] : mb >= 1000 ? COUL[1000] : COUL[100]);
}
// types d'appareils : même liste et même ordre que outils/reconnaissance.py (contrôlé par les tests)
// [type, clé de la vignette, intitulé, icône, couleur, emoji (bulle de la façade)]
const TYPES_APPAREILS = [
  ['poste', 'ap_poste', 'Ordinateurs', 'ordinateur', '#60A5FA', '🖥️'], ['ordinateur portable', 'ap_portable', 'Ordinateurs portables', 'portable', '#93C5FD', '💻'],
  ['téléphone', 'ap_telephone', 'Téléphones IP', 'telephone', '#34D399', '☎️'],
  ['imprimante', 'ap_imprimante', 'Imprimantes', 'imprimante', '#2DD4BF', '🖨️'], ['caméra', 'ap_camera', 'Caméras', 'camera', '#C084FC', '📷'],
  ['borne Wi-Fi', 'ap_wifi', 'Bornes Wi-Fi branchées', 'wifi', '#22D3EE', '📶'], ['serveur', 'ap_serveur', 'Serveurs', 'serveur', '#818CF8', '🗄️'],
  ['stockage', 'ap_stockage', 'Stockage', 'disque', '#A3E635', '💽'], ['machine virtuelle', 'ap_vm', 'Machines virtuelles', 'puce', '#A78BFA', '🧩'],
  ['automate / GTB', 'ap_gtb', 'Automates et GTB', 'reglage', '#F59E0B', '⚙️'], ['terminal de paiement', 'ap_paiement', 'Terminaux de paiement', 'paiement', '#FB923C', '💳'],
  ["contrôle d'accès", 'ap_acces', "Contrôle d'accès", 'cadenas', '#F472B6', '🔐'], ['audiovisuel', 'ap_av', 'Audiovisuel', 'ecran', '#38BDF8', '🖥️'],
  ['pare-feu', 'ap_parefeu', 'Pare-feu', 'bouclier', '#FB7185', '🛡️'], ['box / routeur opérateur', 'ap_box', 'Box et routeurs opérateur', 'box', '#FBBF24', '📡'],
  ['switch', 'ap_switch', 'Switchs vus sur les ports', 'switch', '#818CF8', '🔀'], ['onduleur', 'ap_onduleur', 'Onduleurs', 'charge', '#FBBF24', '🔋'],
  ['mobile', 'ap_mobile', 'Mobiles et tablettes', 'telephone', '#F472B6', '📱'], ['objet connecté', 'ap_iot', 'Objets connectés', 'puce', '#4ADE80', '🔌'],
  ['équipement de bureau', 'ap_bureautique', 'Équipements de bureau', 'bureau', '#FBBF24', '📮'], ['mini-PC / industriel', 'ap_industriel', 'Mini-PC et industriels', 'puce', '#94A3B8', '🧰'],
  ['carte de gestion', 'ap_gestion', 'Cartes de gestion', 'reglage', '#94A3B8', '🛠️'], ['contrôleur Wi-Fi', 'ap_controleur', 'Contrôleurs Wi-Fi', 'wifi', '#22D3EE', '📶'],
  ['équipement', 'ap_equipement', 'Autres équipements', 'ports', '#94A3B8', '🔌'], ['client Wi-Fi', 'ap_clients', 'Clients Wi-Fi', 'wifi', '#94A3B8', '📶'],
  ['appareil', 'ap_inconnu', 'Appareils non identifiés', 'ports', '#94A3B8', '❔']];
const EMOJI = Object.fromEntries(TYPES_APPAREILS.map(t => [t[0], t[5]]));
// niveau de preuve du type (outils/reconnaissance.py) : classe de la puce et explication
const NIVEAUX = { manuel: ['ok', 'corrigé à la main'], certain: ['ok', 'prouvé : LibreNMS, LLDP, nom ou motif de nommage'], 'sûr': ['ok', 'constructeur qui ne fait que ce type'],
  probable: ['neutre', 'constructeur à plusieurs métiers : type le plus courant'], 'à vérifier': ['av', 'le nom et le constructeur se contredisent'], inconnu: ['neutre', 'rien ne permet de conclure'] };
const nomApp = a => a.nom || a.ip || a.mac;
// pastille d'un appareil : icône du type (couleur douce, plus de rouge) + nom court du constructeur en étiquette
const TYPE_IC = Object.fromEntries(TYPES_APPAREILS.map(t => [t[0], [t[3], t[4]]]));
const MARQUES = [[/mitel|aastra/i, 'Mitel'], [/hewlett|\bhp\b|hp inc/i, 'HP'], [/lenovo/i, 'Lenovo'], [/\bdell\b/i, 'Dell'], [/apple/i, 'Apple'], [/cisco/i, 'Cisco'],
  [/aruba/i, 'Aruba'], [/ruckus/i, 'Ruckus'], [/hikvision/i, 'Hikvision'], [/\baxis\b/i, 'Axis'], [/brother/i, 'Brother'], [/canon/i, 'Canon'], [/xerox/i, 'Xerox'],
  [/kyocera/i, 'Kyocera'], [/ricoh/i, 'Ricoh'], [/samsung/i, 'Samsung'], [/intel/i, 'Intel'], [/microsoft/i, 'Microsoft'], [/vmware/i, 'VMware'], [/yealink/i, 'Yealink'],
  [/polycom|\bpoly\b/i, 'Poly'], [/asus/i, 'Asus'], [/fujitsu/i, 'Fujitsu'], [/\bacer\b/i, 'Acer'], [/\bapc\b|schneider/i, 'APC'], [/eaton/i, 'Eaton'],
  [/epson/i, 'Epson'], [/lexmark/i, 'Lexmark'], [/konica/i, 'Konica'], [/sharp/i, 'Sharp'], [/synology/i, 'Synology'], [/raspberry/i, 'Raspberry']];
const marque = c => { const m = MARQUES.find(([re]) => re.test(c || '')); return m ? m[1] : ''; };
function pastilleApp(type, constructeur, taille = 36) {
  const [ic, col] = TYPE_IC[type] || TYPE_IC.appareil, mq = marque(constructeur);
  return `<span class="app-pastille" style="--a:${col};width:${taille}px;height:${taille}px" title="${esc(type || 'appareil')}${constructeur ? ' · ' + esc(constructeur) : ''}">` +
    `${icone(ICONES['v_' + ic] ? 'v_' + ic : ic, Math.round(taille * .56))}${mq ? `<em>${esc(mq)}</em>` : ''}</span>`;
}
const appareils = p => p.liste_appareils || [];
// REPERER : la façade fait ressortir les ports libres ('libres'), qui coupent ('cp'), en erreur ('er') ou les autres alertes ('au')
let NOMS = false, REPERER = '';
const REP = ['libres', 'cp', 'er', 'au', 'l10', 'l100'];
// ports lents (10 Mb/s, ou 100 Mb/s sur un port Gigabit) : repère discret, jamais une alerte. Verdict par port, gardé dans les
// réglages (lents : { "fichier|id": "normal" | "verif" }) : « c'est normal » retire le repère, « à vérifier » le garde avec une mention.
const cleLent = (f, id) => `${f}|${id}`;
const verdictLent = (f, id) => (PARAM.val.lents || {})[cleLent(f, id)] || '';
const lentVu = (f, p) => p.lent && verdictLent(f, p.id) !== 'normal' ? p.lent : 0;
const VERDICT_TXT = { normal: 'normal', verif: 'à vérifier' };
function lentVerdict(f, id, v) {                  // même bouton une seconde fois = on retire le verdict
  const L = { ...(PARAM.val.lents || {}) }, k = cleLent(f, id);
  if (!v || L[k] === v) delete L[k]; else L[k] = v;
  paramChanger('lents', L);
  if (SW && DATA) { dessiner(); if (SEL) ouvrir(SEL); } else if (INDEX) { vignettesDessiner(); }
}
const boutonsLent = (f, id) => { const v = verdictLent(f, id);
  return `<span class="lent-verdict"><button type="button" class="dk-ignorer${v === 'normal' ? ' actif' : ''}" data-lent="${esc(f)}|${esc(String(id))}|normal" title="Vitesse voulue (onduleur, automate, appareil ancien) : retirer le repère">C'est normal</button>` +
    `<button type="button" class="dk-ignorer${v === 'verif' ? ' actif' : ''}" data-lent="${esc(f)}|${esc(String(id))}|verif" title="Garder le repère et le signaler sur la fiche d'intervention">À vérifier</button></span>`; };
function lentBrancher(zone) {
  zone.querySelectorAll('[data-lent]').forEach(b => b.addEventListener('click', e => { e.preventDefault(); e.stopPropagation();
    const [f, id, v] = b.dataset.lent.split('|'); lentVerdict(f, id, v); }));
}
function reperer(m, redessiner = true) {  // même bouton = on éteint ; le tableau des ports suit (filtre du même nom)
  REPERER = REPERER === m ? '' : m;
  REP.forEach(f => FILTRES.delete(f));
  if (REPERER) FILTRES.add(REPERER);
  REP.forEach(f => document.querySelectorAll(`#vue_switch .filtre[data-f="${f}"]`).forEach(b => b.classList.toggle('actif', FILTRES.has(f))));
  if (redessiner) dessiner();
}
// ports libres : port de façade inactif depuis le seuil choisi (30 ou 90 jours, Paramètres ou bouton du détail), sans voisin
const LIBRES = () => PARAM.val.libresJours === 90 ? 90 : 30;
const estLibre = (p, j = LIBRES()) => p.etat !== 'up' && p.genre !== 'gestion' && !(p.voisins || []).length && (p.inactif || 0) >= j * 86400;
function anciennete(s) {               // 45 jours, 4 mois, plus d'un an
  const j = Math.floor((s || 0) / 86400);
  return j < 1 ? 'moins d\'un jour' : j < 60 ? `${j} jour${j > 1 ? 's' : ''}` : j < 365 ? `${Math.floor(j / 30)} mois` : j < 730 ? 'plus d\'un an' : `plus de ${Math.floor(j / 365)} ans`;
}
const inactifTexte = p => p.etat === 'up' || p.inactif == null ? '' :
  p.jamais ? `jamais vu actif (inactif depuis au moins ${anciennete(p.inactif)})` : `inactif depuis ${anciennete(p.inactif)}`;
const libresDe = x => (x.pl || []).filter(l => l[2] >= LIBRES());
const seuilBoutons = () => `<span class="seuil" title="Seuil d'inactivité des ports libres">${[30, 90].map(j =>
  `<button type="button" data-j="${j}" class="${LIBRES() === j ? 'actif' : ''}">${j} jours</button>`).join('')}</span>`;
const seuilCpBoutons = () => `<span class="seuil" title="Nombre de coupures en 24 h à partir duquel un port de poste est à surveiller (un PC éteint ou mis en veille plusieurs fois par jour n'est pas une panne)">${SEUILS_CP.map(n =>
  `<button type="button" data-c="${n}" class="${SEUIL_CP() === n ? 'actif' : ''}">${n} coupures</button>`).join('')}</span>`;
function seuilActiver(zone, apres) {
  zone.querySelectorAll('.seuil button[data-j]').forEach(b => b.onclick = e => { e.preventDefault(); e.stopPropagation(); paramChanger('libresJours', +b.dataset.j); apres(); });
  zone.querySelectorAll('.seuil button[data-c]').forEach(b => b.onclick = e => { e.preventDefault(); e.stopPropagation(); paramChanger('coupuresSeuil', +b.dataset.c); apres(); });
}
// PoE : état relevé en SNMP par la collecte (alimente un appareil, prêt, désactivé, défaut)
const POE_TXT = { alimente: 'alimente un appareil', pret: 'prêt, aucun appareil alimenté', desactive: 'désactivé sur ce port', defaut: 'en défaut (appareil refusé ou surcharge)', test: 'en test' };
const poeTexte = p => p.poe ? 'PoE : ' + (POE_TXT[p.poe] || p.poe) : '';
const autreAlerte = p => p.util >= 70 || !!p.switch_bureau || p.poe === 'defaut';
const aSurveiller = p => p.erreurs > 0 || cpSurvPort(p) || autreAlerte(p);
const ALERTES = { cp: p => cpSurvPort(p), er: p => p.erreurs > 0, au: autreAlerte };
const classesAlerte = p => Object.entries(ALERTES).filter(([, f]) => f(p)).map(([k]) => ' a-' + k).join('') + (aSurveiller(p) ? ' surv' : '');
// voisin réseau (switch, routeur…) : un appareil final (téléphone, borne, caméra) annonce en général son adresse MAC comme port
const voisinReseau = v => v.id || !(/^(mitel|axis|snc-|sep|linux)/i.test(v.nom || '') || /^([0-9a-f]{2}[:-]){5}[0-9a-f]{2}$/i.test(v.port || ''));
const lienDev = id => `/device/device=${id}/`;
const lienPort = (d, p) => `/device/device=${d}/tab=port/port=${p}/`;
const ICONES = {
  serveur:'<rect x="3" y="4" width="18" height="7" rx="1.5"/><rect x="3" y="13" width="18" height="7" rx="1.5"/><path d="M7 7.5h.01M7 16.5h.01"/>',
  disque:'<ellipse cx="12" cy="6" rx="8" ry="3"/><path d="M4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/>',
  paiement:'<rect x="2.5" y="5" width="19" height="14" rx="2"/><path d="M2.5 10h19M6 15h4"/>',
  cadenas:'<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  ecran:'<rect x="2.5" y="4" width="19" height="13" rx="2"/><path d="M8 21h8M12 17v4"/>',
  bouclier:'<path d="M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6z"/>',
  box:'<rect x="3" y="12" width="18" height="7" rx="2"/><path d="M7 15.5h.01M11 15.5h.01M8 12l-2-6M16 12l2-6"/>',
  livre:'<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5z"/><path d="M6.5 17A2.5 2.5 0 0 0 4 19.5 2.5 2.5 0 0 0 6.5 22H20v-5"/>',
  poe:'<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
  libre:'<rect x="4" y="6" width="16" height="12" rx="2"/><path d="M8 10h8v4H8z"/><path d="M10 14v2M14 14v2"/>',
  ports:'<path d="M3 7h18v10H3z"/><path d="M7 11h2M11 11h2M15 11h2"/>', lien:'<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  coupure:'<path d="M13 2 3 14h9l-1 8 10-12h-9z"/>', erreur:'<path d="M12 9v4M12 17h.01"/><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/>',
  charge:'<path d="M3 3v18h18"/><path d="m7 15 4-4 3 3 5-6"/>', bureau:'<rect x="3" y="8" width="18" height="8" rx="2"/><path d="M7 12h.01M11 12h.01"/>',
  sante:'<path d="M3 12h4l2.5-6 4 12 2.5-6H21"/>',
  lent:'<path d="M4.5 16.5a8.5 8.5 0 1 1 15 0"/><path d="m12 13.5-4-3.5"/><circle cx="12" cy="13.5" r="1.3"/><path d="M8 19.5h8"/>',
  v_lent:'<path d="M2.5 17a9.5 9.5 0 1 1 19 0z" fill="currentColor" opacity=".24" stroke="none"/><path d="M2.5 17a9.5 9.5 0 1 1 19 0"/><path d="m12 15-5-4"/><circle cx="12" cy="15" r="1.6"/><path d="M7 20.5h10"/>',
  v_switch:'<rect x="2" y="7" width="20" height="10" rx="2.5" fill="currentColor" opacity=".24" stroke="none"/><rect x="2" y="7" width="20" height="10" rx="2.5"/><path d="M6 12h.01M9.5 12h.01M13 12h.01M16.5 12h.01"/><path d="M8 4h8M12 4v3"/>',
  v_erreur:'<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" fill="currentColor" opacity=".24" stroke="none"/><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/>',
  v_ports:'<rect x="3" y="4" width="18" height="16" rx="3" fill="currentColor" opacity=".24" stroke="none"/><rect x="3" y="4" width="18" height="16" rx="3"/><path d="M8 16v-4h8v4M10 12V9.5h4V12"/>',
  v_coupure:'<circle cx="12" cy="12" r="9.5" fill="currentColor" opacity=".24" stroke="none"/><path d="M9 16.5H7.5a4.5 4.5 0 0 1 0-9H9"/><path d="M15 7.5h1.5a4.5 4.5 0 0 1 2.8 8"/><path d="M8.5 12h2"/><path d="m3.5 3.5 17 17"/>',
  v_libre:'<rect x="3" y="5" width="18" height="14" rx="3" fill="currentColor" opacity=".24" stroke="none"/><rect x="3" y="5" width="18" height="14" rx="3"/><path d="m8.5 12 2.5 2.5 4.5-5"/>',
  v_sante:'<path d="M19.5 12.6 12 20l-7.5-7.4A5 5 0 1 1 12 6a5 5 0 1 1 7.5 6.6z" fill="currentColor" opacity=".24" stroke="none"/><path d="M19.5 12.6 12 20l-7.5-7.4A5 5 0 1 1 12 6a5 5 0 1 1 7.5 6.6z"/><path d="M6 12.5h3l1.5-3 3 6 1.5-3h3"/>',
  v_puce:'<rect x="6" y="6" width="12" height="12" rx="2.5" fill="currentColor" opacity=".24" stroke="none"/><rect x="6" y="6" width="12" height="12" rx="2.5"/><path d="M9 2.5v3.5M15 2.5v3.5M9 18v3.5M15 18v3.5M2.5 9h3.5M2.5 15h3.5M18 9h3.5M18 15h3.5"/><path d="M10 10h4v4h-4z"/>',
  v_bureau:'<rect x="4" y="8" width="16" height="7" rx="2" fill="currentColor" opacity=".24" stroke="none"/><rect x="4" y="8" width="16" height="7" rx="2"/><path d="M8 11.5h.01M11 11.5h.01M14 11.5h.01"/><path d="M2 19h20M6 15v4M18 15v4"/>',
  v_imprimante:'<rect x="3" y="9" width="18" height="8" rx="2" fill="currentColor" opacity=".24" stroke="none"/><path d="M6 9V3.5h12V9"/><rect x="3" y="9" width="18" height="8" rx="2"/><path d="M6 14h12v6.5H6z"/><path d="M17 11.5h.01"/>',
  v_portable:'<rect x="5" y="5" width="14" height="10" rx="1.5" fill="currentColor" opacity=".24" stroke="none"/><rect x="5" y="5" width="14" height="10" rx="1.5"/><path d="M2.5 18.5h19l-1.5-3.5H4z"/>',
  v_ordinateur:'<rect x="3" y="4" width="18" height="12" rx="2" fill="currentColor" opacity=".24" stroke="none"/><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20.5h8M12 16v4.5"/>',
  v_telephone:'<rect x="5" y="2.5" width="14" height="19" rx="3" fill="currentColor" opacity=".24" stroke="none"/><rect x="5" y="2.5" width="14" height="19" rx="3"/><path d="M9 7h6M9 11h.01M12 11h.01M15 11h.01M9 14h.01M12 14h.01M15 14h.01M9 17h.01M12 17h.01M15 17h.01"/>',
  v_camera:'<rect x="2" y="6" width="14" height="12" rx="2.5" fill="currentColor" opacity=".24" stroke="none"/><rect x="2" y="6" width="14" height="12" rx="2.5"/><path d="m16 10.5 5.5-3.5v10L16 13.5"/><circle cx="9" cy="12" r="2.5"/>',
  v_wifi:'<circle cx="12" cy="12" r="9.5" fill="currentColor" opacity=".24" stroke="none"/><path d="M6.5 11.5a8 8 0 0 1 11 0"/><path d="M9 14.5a4.3 4.3 0 0 1 6 0"/><path d="M4 8.5a12 12 0 0 1 16 0"/><path d="M12 17.5h.01"/>',
  puce:'<rect x="6" y="6" width="12" height="12" rx="2"/><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4"/><path d="M10 10h4v4h-4z"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',
  info:'<circle cx="12" cy="12" r="9.5"/><path d="M12 11v6M12 7.5h.01"/>',
  imprimante:'<path d="M6 9V3h12v6"/><rect x="3" y="9" width="18" height="8" rx="2"/><path d="M6 14h12v7H6z"/>',
  portable:'<rect x="5" y="5" width="14" height="10" rx="1.5"/><path d="M2.5 18.5h19l-1.5-3.5H4z"/>',
  ordinateur:'<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
  telephone:'<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.5c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z"/>',
  camera:'<path d="M23 7l-7 5 7 5V7z"/><rect x="1" y="5" width="15" height="14" rx="2"/>',
  wifi:'<path d="M5 12.5a10 10 0 0 1 14 0"/><path d="M8.5 16a5 5 0 0 1 7 0"/><path d="M2 9a15 15 0 0 1 20 0"/><path d="M12 20h.01"/>',
  grip:'<circle cx="9" cy="6" r="1.4" fill="currentColor"/><circle cx="15" cy="6" r="1.4" fill="currentColor"/><circle cx="9" cy="12" r="1.4" fill="currentColor"/><circle cx="15" cy="12" r="1.4" fill="currentColor"/><circle cx="9" cy="18" r="1.4" fill="currentColor"/><circle cx="15" cy="18" r="1.4" fill="currentColor"/>',
  reglage:'<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>',
  actu:'<path d="M21 12a9 9 0 0 1-15.5 6.2L3 15.5"/><path d="M3 21v-5.5h5.5"/><path d="M3 12a9 9 0 0 1 15.5-6.2L21 8.5"/><path d="M21 3v5.5h-5.5"/>',
  p_apparence:'<circle cx="13.5" cy="6.5" r="1.3"/><circle cx="17.5" cy="10.5" r="1.3"/><circle cx="8.5" cy="7.5" r="1.3"/><circle cx="6.5" cy="12.5" r="1.3"/><path d="M12 2a10 10 0 0 0 0 20c1 0 1.7-.8 1.7-1.7 0-.5-.2-.9-.5-1.2-.3-.3-.4-.7-.4-1.1 0-.9.8-1.7 1.7-1.7H16a6 6 0 0 0 6-6C22 6 17.5 2 12 2z"/>',
  p_actu:'<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2.5"/><path d="M9 2h6"/>',
  p_facades:'<rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10h2v3H6zM10 10h2v3h-2zM14 10h2v3h-2z"/><path d="M18 10h.01"/>',
  p_appareils:'<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4M7 9h4M7 12h7"/>',
  p_entites:'<path d="M3 21h18"/><path d="M5 21V7l7-4 7 4v14"/><path d="M9 21v-5h6v5"/><path d="M9 10h.01M15 10h.01"/>',
  p_dns:'<circle cx="12" cy="12" r="9.5"/><path d="M2.5 12h19"/><path d="M12 2.5a14 14 0 0 1 0 19 14 14 0 0 1 0-19z"/>',
  p_verif:'<path d="M14 2.5H6.5a2 2 0 0 0-2 2v15a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V8z"/><path d="M14 2.5V8h5.5"/><path d="m9 14.5 2 2 4-4"/>',
  p_ssl:'<rect x="4.5" y="10.5" width="15" height="10.5" rx="2"/><path d="M8 10.5V7a4 4 0 0 1 8 0v3.5"/><path d="M12 15v2"/>',
  p_partage:'<path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><path d="M17 21v-8H7v8"/><path d="M7 3v5h8"/>',
  p_sauve:'<rect x="3" y="4" width="18" height="5" rx="1.5"/><path d="M5 9v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9"/><path d="M10 13h4"/>',
  switch:'<rect x="2" y="7" width="20" height="10" rx="2"/><path d="M6 12h.01M10 12h.01M14 12h.01M18 12h.01"/>', site:'<path d="M3 21h18M5 21V7l7-4 7 4v14"/>'
};
// une icône par entité (sinon l'icône générique « site »)
Object.assign(ICONES, {
  i_universite:'<path d="M22 9.5 12 4.5 2 9.5l10 5 10-5z"/><path d="M6 11.5V16c3.5 2.6 8.5 2.6 12 0v-4.5"/><path d="M22 9.5V15"/>',
  i_thermes:'<path d="M12 21.5a6 6 0 0 0 6-6c0-4-6-11-6-11s-6 7-6 11a6 6 0 0 0 6 6z"/><path d="M9 15.5c1 .9 2 .9 3 0s2-.9 3 0"/><path d="M18.5 3.5c.8.8.8 1.7 0 2.5M21 2.5c1 1.2 1 2.6 0 3.8"/>',
  i_tour:'<path d="M2 21h20"/><path d="M4 21V9h2.5V6.5H9V9h6V6.5h2.5V9H20v12"/><path d="M10 21v-3.5a2 2 0 0 1 4 0V21"/><path d="M8 13h.01M16 13h.01"/>',
  i_pont:'<path d="M2 8.5h20"/><path d="M4 8.5V16M20 8.5V16"/><path d="M4 16a8 6.5 0 0 1 16 0"/><path d="M2 20c1.7 1 3.3 1 5 0s3.3-1 5 0 3.3 1 5 0 3.3-1 5 0"/>',
  i_edifice:'<path d="M12 2.5 3 7.5h18z"/><path d="M4 10h16"/><path d="M6 10v8M10 10v8M14 10v8M18 10v8"/><path d="M3 21h18"/>'
});
// Catalogue d'icônes pour les entités (Paramètres > Entités) : clé -> [libellé, dessin SVG 24 px au trait]
const ICONES_ENTITE = {
  i_mairie: ['Mairie', '<path d="M3 21h18"/><path d="M5 21V10h14v11"/><path d="M12 3 4 10h16z"/><circle cx="12" cy="7.5" r="1.3"/><path d="M9 21v-5h6v5"/><path d="M7.5 13h1M15.5 13h1"/>'],
  i_ecole: ['École', '<path d="M3 21h18"/><path d="M5 21V11l7-4 7 4v10"/><path d="M12 7V3l3 1-3 1"/><path d="M9.5 21v-4h5v4"/><path d="M8 13h2M14 13h2"/>'],
  i_creche: ['Crèche', '<rect x="3" y="13" width="7" height="7" rx="1"/><rect x="14" y="13" width="7" height="7" rx="1"/><rect x="8.5" y="5" width="7" height="7" rx="1"/><path d="M6.5 15.5v2M17.5 15.5v2M12 7.5v2"/>'],
  i_biblio: ['Médiathèque', '<path d="M4 19.5V5a1.5 1.5 0 0 1 1.5-1.5H11v16H5.5A1.5 1.5 0 0 0 4 21"/><path d="M20 19.5V5a1.5 1.5 0 0 0-1.5-1.5H13v16h5.5A1.5 1.5 0 0 1 20 21"/><path d="M7 7.5h2M15 7.5h2"/>'],
  i_theatre: ['Théâtre, culture', '<path d="M3 4h8v6a4 4 0 0 1-8 0z"/><path d="M5.5 7.5h.01M8.5 7.5h.01M5.5 11a2 2 0 0 0 3 0"/><path d="M13 9h8v6a4 4 0 0 1-8 0z"/><path d="M15.5 12.5h.01M18.5 12.5h.01M15.5 16.5a2 2 0 0 1 3 0"/>'],
  i_piscine: ['Piscine', '<path d="M8 15V5a2 2 0 0 1 4 0M16 15V5a2 2 0 0 0-4 0"/><path d="M8 8h8M8 11.5h8"/><path d="M2 18c1.7 1 3.3 1 5 0s3.3-1 5 0 3.3 1 5 0 3.3-1 5 0"/>'],
  i_sport: ['Sport, gymnase', '<circle cx="12" cy="12" r="9"/><path d="m12 7.5 4 2.9-1.5 4.7h-5L8 10.4z"/><path d="M12 3v4.5M20.6 9.2l-4.6 1.2M17.3 19.3l-2.8-4.2M6.7 19.3l2.8-4.2M3.4 9.2l4.6 1.2"/>'],
  i_sante: ['Santé, social', '<path d="M12 21s-7.5-4.6-9-9.4A5 5 0 0 1 12 6a5 5 0 0 1 9 5.6C19.5 16.4 12 21 12 21z"/><path d="M12 10v5M9.5 12.5h5"/>'],
  i_secours: ['Pompiers, secours', '<path d="M12 22a7 7 0 0 0 7-7c0-4-3-6-4-10-2 2-2 4-2 5-1-1-2-2-2-4C8 9 5 11 5 15a7 7 0 0 0 7 7z"/><path d="M12 22a3 3 0 0 0 3-3c0-2-1.5-3-3-5-1.5 2-3 3-3 5a3 3 0 0 0 3 3z"/>'],
  i_police: ['Police, sécurité', '<path d="M12 2.5 4.5 5.5v6c0 5 3.2 8.6 7.5 10 4.3-1.4 7.5-5 7.5-10v-6z"/><path d="m12 8 1.2 2.6 2.8.3-2.1 1.9.6 2.8L12 14.2l-2.5 1.4.6-2.8L8 10.9l2.8-.3z"/>'],
  i_eau: ['Eau, assainissement', '<path d="M12 3s-6 6.5-6 11a6 6 0 0 0 12 0c0-4.5-6-11-6-11z"/><circle cx="12" cy="14.5" r="2.2"/><path d="M12 10.8v1.5M12 16.7v1.5M8.3 14.5h1.5M14.2 14.5h1.5"/>'],
  i_dechets: ['Déchets, recyclage', '<path d="m7 19.5-3-5 2.5-4.3"/><path d="M4 14.5h7"/><path d="M9 4.5h6l2.5 4.3"/><path d="m13 6.5 2 3.5h-4"/><path d="M20 14.5 17 19.5h-5"/><path d="m14 17.5-2 2 2 2"/>'],
  i_transport: ['Transports, bus', '<rect x="4" y="3.5" width="16" height="14" rx="3"/><path d="M4 10.5h16M4 14h16"/><path d="M7.5 17.5V20M16.5 17.5V20"/><circle cx="8" cy="14" r=".6"/><circle cx="16" cy="14" r=".6"/><path d="M8 6.5h8"/>'],
  i_atelier: ['Ateliers, garage', '<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3.5 17.5a2 2 0 0 0 3 3l5.8-5.8a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.5-.6-.6-2.5z"/>'],
  i_usine: ['Site technique', '<path d="M3 21V10l5 3V10l5 3V10l5 3V4h3v17z"/><path d="M3 21h18"/><path d="M7 17h2M12 17h2M17 17h1"/>'],
  i_parc: ['Parc, espaces verts', '<path d="M12 22v-6"/><path d="M12 16a5 5 0 0 0 5-5 4 4 0 0 0-2-3.5A4 4 0 0 0 12 3a4 4 0 0 0-3 4.5A4 4 0 0 0 7 11a5 5 0 0 0 5 5z"/><path d="M9 22h6"/>'],
  i_patrimoine: ['Patrimoine, église', '<path d="M12 2v4M10.5 3.5h3"/><path d="m8 10 4-4 4 4v11H8z"/><path d="M4 21v-7l4-3M20 21v-7l-4-3"/><path d="M11 21v-3a1 1 0 0 1 2 0v3"/><path d="M3 21h18"/>'],
  i_tourisme: ['Office de tourisme', '<circle cx="12" cy="12" r="9"/><path d="M12 11v5.5"/><circle cx="12" cy="7.8" r=".7"/>'],
  i_universite: ['Enseignement supérieur', null], i_thermes: ['Thermes, bien-être', null], i_tour: ['Monument, tour', null], i_pont: ['Pont, ouvrage d\'art', null], i_edifice: ['Édifice public', null],
  i_bureaux: ['Bureaux', '<rect x="5" y="3" width="14" height="18" rx="1.5"/><path d="M9 7h1.5M13.5 7H15M9 11h1.5M13.5 11H15M9 15h1.5M13.5 15H15"/><path d="M10.5 21v-3h3v3"/>'],
  i_datacenter: ['Salle serveurs', '<rect x="4" y="3" width="16" height="5.5" rx="1.5"/><rect x="4" y="9.5" width="16" height="5.5" rx="1.5"/><rect x="4" y="16" width="16" height="5" rx="1.5"/><path d="M7.5 5.75h.01M7.5 12.25h.01M7.5 18.5h.01M11 5.75h6M11 12.25h6M11 18.5h6"/>'],
  i_antenne: ['Liaison radio, site distant', '<path d="M12 12v9M8.5 21h7"/><circle cx="12" cy="10" r="1.6"/><path d="M8.5 6.5a5 5 0 0 0 0 7M15.5 6.5a5 5 0 0 1 0 7M5.7 3.7a9 9 0 0 0 0 12.6M18.3 3.7a9 9 0 0 1 0 12.6"/>'],
  i_maison: ['Maison, quartier', '<path d="m3 11 9-7.5 9 7.5"/><path d="M5.5 9v12h13V9"/><path d="M10 21v-6h4v6"/>'],
  i_montagne: ['Site rural, montagne', '<path d="m2 20 7-11 4 6 2.5-3.5L22 20z"/><path d="m7.5 11.5 1.5 1 1.5-1"/><circle cx="17.5" cy="5.5" r="2"/>'],
  i_etoile: ['Site prioritaire', '<path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3l-5.6 2.9 1.1-6.2L3 9.6l6.2-.9z"/>'],
  site: ['Bâtiment (générique)', null],
};
Object.entries(ICONES_ENTITE).forEach(([k, [, d]]) => { if (d) ICONES[k] = d; });
// entités : nom complet et icône viennent de la configuration du serveur (lignes ENTITE), recopiées dans l'index
const entiteAuto = site => {
  const e = ((typeof INDEX !== 'undefined' && INDEX && INDEX.entites) || []).find(x => x.nom === site);
  return e ? { ic: ICONES_ENTITE[e.icone] ? e.icone : 'site', nom: e.complet && e.complet !== site ? e.complet : '' } : { ic: 'site', nom: '' };
};
const entite = site => {                        // icône choisie dans Paramètres > Entités, sinon icône détectée d'après le nom
  const e = entiteAuto(site); let choix = null;
  try { choix = (PARAM.val.icones || {})[site]; } catch (err) { /* paramètres pas encore chargés */ }
  return ICONES_ENTITE[choix] ? { ...e, ic: choix } : e;
};
const icone = (n, t = 20) => `<svg width="${t}" height="${t}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICONES[n]}</svg>`;

function compte(el) {         // chiffres qui défilent jusqu'à leur valeur
  el.querySelectorAll('[data-n]').forEach(b => {
    const fin = +b.dataset.n, suf = b.dataset.s || ''; if (!PREMIER || !fin) { b.textContent = fin + suf; return; }
    const t0 = performance.now(); const pas = t => { const k = Math.min(1, (t - t0) / 700); b.textContent = Math.round(fin * (1 - Math.pow(1 - k, 3))) + suf; if (k < 1) requestAnimationFrame(pas); };
    requestAnimationFrame(pas);
  });
}
// Coupures : un poste éteint le soir ou mis en veille fait « tomber » son port, c'est normal. Ne sont signalés (orange)
// que les ports à surveiller : liaison, port optique, serveur… (port critique) ou 3 coupures et plus en 24 h (câble, prise).
// Port d'accès (poste, imprimante) : un agent peut éteindre ou mettre en veille son PC plusieurs fois par jour ; il n'est
// « à surveiller » qu'au-delà de ce nombre de coupures en 24 h (réglable : boutons du détail des coupures, défaut 10).
// Liaisons, ports optiques ou 10G et descriptions importantes : signalés dès la première coupure.
const SEUILS_CP = [5, 10, 20];
const SEUIL_CP = () => SEUILS_CP.includes(PARAM.val.coupuresSeuil) ? PARAM.val.coupuresSeuil : 10;
const cpSurv = x => (x.pc || []).filter(c => c[5] || +c[2] >= SEUIL_CP());
// p.critique : raison écrite par la collecte (liaison, optique, 10G, mot de MOTS_CRITIQUES) ; repli pour les données d'avant 2.4.4
const estCritique = p => p.critique !== undefined ? !!p.critique : p.voisins.some(voisinReseau) || p.genre !== 'rj45';
const cpSurvPort = p => p.coupures >= SEUIL_CP() || (p.coupures > 0 && estCritique(p));
const puceCoupures = (x, court) => { const n = cpSurv(x).length;
  return n ? `<span class="puce av" title="Liaisons coupées ou ports coupés ${SEUIL_CP()} fois et plus en 24 h (${x.coupures} coupures au total)">${n} port${n > 1 ? 's' : ''} à surveiller</span>`
    : x.coupures && !court ? `<span class="puce neutre" title="Coupures de ports de postes (arrêt, veille) : rien à faire">${x.coupures} coupures</span>` : ''; };
const PASTELS = { lent:'#60A5FA', switch:'#818CF8', erreur:'#FB7185', ports:'#4ADE80', coupure:'#FB923C', libre:'#38BDF8', sante:'#F472B6', puce:'#A78BFA', bureau:'#FBBF24',
  imprimante:'#2DD4BF', ordinateur:'#60A5FA', telephone:'#34D399', camera:'#C084FC', wifi:'#22D3EE', lien:'#818CF8', charge:'#60A5FA', poe:'#FACC15',
  serveur:'#818CF8', disque:'#A3E635', paiement:'#FB923C', cadenas:'#F472B6', ecran:'#38BDF8', bouclier:'#FB7185', box:'#FBBF24', reglage:'#F59E0B' };
const iconeTuile = ic => icone(ICONES['v_' + ic] ? 'v_' + ic : ic, 22);
const tuile = (n, txt, ic, cls = '', suf = '', cle = '') => `<div style="--p:${PASTELS[ic] || '#A5B4FC'}" class="tuile apparition ${cls}${cle && (n || cle === 'pc') ? ' clic' : ''}"${cle && (n || cle === 'pc') ? ` data-k="${cle}" tabindex="0" role="button"` : ''}><i class="tuile-ic">${iconeTuile(ic)}</i><b data-n="${n}" data-s="${suf}">${n}${suf}</b><span>${txt}</span></div>`;

document.querySelectorAll('.filtre').forEach(f => f.onclick = () => {
  if (SW && REP.includes(f.dataset.f)) return reperer(f.dataset.f);   // tableau et façade restent d'accord
  f.classList.toggle('actif'); FILTRES[f.classList.contains('actif') ? 'add' : 'delete'](f.dataset.f);
  SW ? (DATA && liste()) : (INDEX && grilleAccueil());
});
