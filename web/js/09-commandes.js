// 09-commandes.js - Supervision Réseau - aide-mémoire des commandes par famille de switch
// micasama - licence GPL-3.0-or-later - réalisé avec assistance IA, à relire avant mise en production
// Fichiers chargés dans l'ordre de leur numéro par la page (supervision.html) ; ils partagent la même portée globale.

// ------------------------------------------------------------------ copier dans le presse-papiers (aide-mémoire)
function copier(texte, bouton) {
  const fini = ok => { if (!bouton) return; bouton.textContent = ok ? 'Copié' : 'Sélectionner'; bouton.classList.toggle('ok', ok); setTimeout(() => { bouton.textContent = 'Copier'; bouton.classList.remove('ok'); }, 1500); };
  if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(texte).then(() => fini(true), () => fini(false));
  else { const t = document.createElement('textarea'); t.value = texte; document.body.appendChild(t); t.select(); let ok = false; try { ok = document.execCommand('copy'); } catch (e) {} t.remove(); fini(ok); }
}
// ------------------------------------------------------------------ commandes utiles par famille de switch
// {p} = nom du port (GigabitEthernet1/0/13 sur Comware, 13 ou A1 sur ProCurve), {v} = VLAN. « port: true » = repris dans la
// fiche du port et la fiche d'intervention. Texte affiché tel quel (échappé), jamais exécuté : la page n'envoie rien au switch.
const LEXIQUE = {
  comware: { nom: 'HPE Comware (5120, 5130, 5140, 5500, 5520, 5700, 5710, 5940, 3600…)', format: 'MAC au format 0011-2233-4455',
    sections: [
    ['Consulter', [
      ['Version, modèle, temps de fonctionnement', 'display version'],
      ['État de tous les ports', 'display interface brief', 'Comware 5 (5120, 5500, 3600) : display brief interface'],
      ['Détail d\'un port (état, vitesse, erreurs)', 'display interface {p}', '', true],
      ['Configuration d\'un port', 'display current-configuration interface {p}', '', true],
      ['Adresses MAC vues sur un port', 'display mac-address interface {p}', '', true],
      ['Retrouver une adresse MAC', 'display mac-address 0011-2233-4455'],
      ['Retrouver une adresse IP (table ARP, si le switch route)', 'display arp | include <adresse IP>'],
      ['Voisins LLDP (switchs, téléphones, bornes)', 'display lldp neighbor-information list'],
      ['VLAN existants', 'display vlan brief', 'Comware 5 : display vlan all'],
      ['Ports d\'un VLAN', 'display vlan {v}'],
      ['PoE d\'un port', 'display poe interface {p}', '', true],
      ['Module optique (SFP) : type et puissance', 'display transceiver diagnosis interface {p}', 'Sur un port SFP / SFP+'],
      ['Journal (le plus récent en premier)', 'display logbuffer reverse'],
      ['Pile IRF (membres, maître)', 'display irf'],
      ['Spanning-tree (ports bloqués)', 'display stp brief'],
      ['Charge processeur et mémoire', 'display cpu-usage\ndisplay memory'],
    ]],
    ['Gérer un port (system-view, puis interface)', [
      ['Entrer dans un port', 'system-view\ninterface {p}', '', true],
      ['Désactiver le port', 'shutdown', 'Dans l\'interface', true],
      ['Réactiver le port', 'undo shutdown', 'Dans l\'interface', true],
      ['Changer la description', 'description Bureau 12', '', true],
      ['Port de poste dans un VLAN', 'port link-type access\nport access vlan {v}', '', true],
      ['Ajouter un VLAN à une liaison (tagué)', 'port link-type trunk\nport trunk permit vlan {v}'],
      ['Retirer un VLAN d\'une liaison', 'undo port trunk permit vlan {v}'],
      ['Couper puis remettre le PoE (redémarrer un téléphone, une borne)', 'undo poe enable\npoe enable', 'Dans l\'interface, quelques secondes entre les deux', true],
      ['Tester le câble cuivre', 'virtual-cable-test', 'Dans l\'interface ; coupe brièvement le lien', true],
      ['Remettre les compteurs à zéro', 'reset counters interface {p}', 'Hors system-view (taper return avant)', true],
    ]],
    ['VLAN', [
      ['Créer et nommer un VLAN', 'system-view\nvlan {v}\nname SERVEURS'],
      ['Supprimer un VLAN', 'system-view\nundo vlan {v}', 'Vérifier avant qu\'aucun port ne l\'utilise'],
    ]],
    ['Enregistrer et dépanner', [
      ['Enregistrer la configuration', 'save force', 'Comware 5 : save, puis Y', true],
      ['Revenir au mode utilisateur', 'return'],
      ['Tester une adresse', 'ping <adresse IP>'],
      ['Suivre les logs en direct', 'terminal monitor\nterminal logging level 6'],
    ]],
  ]},
  procurve: { nom: 'HPE ProCurve / Aruba OS-Switch (2530, 2610, 2620, 2626, 2650, 2810, 2824, 2910al, 2920, 2930F…)', format: 'MAC au format 001122-334455',
    sections: [
    ['Consulter', [
      ['Version et modèle', 'show version\nshow system'],
      ['État de tous les ports', 'show interfaces brief'],
      ['Détail d\'un port (état, vitesse, erreurs)', 'show interfaces {p}', '', true],
      ['Configuration d\'un port', 'show running-config interface {p}', '', true],
      ['VLAN d\'un port', 'show vlans ports {p} detail', '', true],
      ['Adresses MAC vues sur un port', 'show mac-address {p}', '', true],
      ['Retrouver une adresse MAC', 'show mac-address 001122-334455'],
      ['Voisins LLDP', 'show lldp info remote-device'],
      ['VLAN existants', 'show vlans'],
      ['Ports d\'un VLAN', 'show vlans {v}'],
      ['PoE', 'show power-over-ethernet brief', 'Modèles PoE seulement', true],
      ['Agrégats de liens (Trk1…)', 'show trunks'],
      ['Module optique (SFP)', 'show interfaces transceiver', 'Selon modèle et version'],
      ['Journal (le plus récent en premier)', 'show logging -r'],
      ['Spanning-tree', 'show spanning-tree'],
      ['Charge processeur', 'show cpu'],
    ]],
    ['Gérer un port (configure)', [
      ['Passer en configuration', 'configure', '', true],
      ['Désactiver le port', 'interface {p} disable', '', true],
      ['Réactiver le port', 'interface {p} enable', '', true],
      ['Changer la description', 'interface {p} name "Bureau 12"', '', true],
      ['Port de poste dans un VLAN (non tagué)', 'vlan {v} untagged {p}', 'Le port quitte son VLAN non tagué précédent', true],
      ['Ajouter un VLAN à une liaison (tagué)', 'vlan {v} tagged {p}'],
      ['Retirer un VLAN d\'une liaison', 'no vlan {v} tagged {p}'],
      ['Couper puis remettre le PoE', 'interface {p} no power-over-ethernet\ninterface {p} power-over-ethernet', 'Modèles PoE seulement', true],
      ['Tester le câble cuivre', 'test cable-diagnostics {p}', 'Selon modèle et version (2920, 2930F…)', true],
      ['Remettre les compteurs à zéro', 'clear statistics {p}', '', true],
    ]],
    ['VLAN', [
      ['Créer et nommer un VLAN', 'configure\nvlan {v} name "SERVEURS"'],
      ['Supprimer un VLAN', 'configure\nno vlan {v}', 'Vérifier avant qu\'aucun port ne l\'utilise'],
      ['À savoir', 'trunk', 'Sur ProCurve, « trunk » veut dire agrégat de liens (Trk1), pas port tagué : pour transporter un VLAN, utiliser tagged'],
    ]],
    ['Enregistrer et dépanner', [
      ['Enregistrer la configuration', 'write memory', '', true],
      ['Quitter la configuration', 'exit'],
      ['Tester une adresse', 'ping <adresse IP>'],
    ]],
  ]},
  aoscx: { nom: 'Aruba CX (6100, 6200, 6300…)', format: 'MAC au format 00:11:22:33:44:55',
    sections: [
    ['Consulter', [
      ['Version', 'show version'], ['État de tous les ports', 'show interface brief'],
      ['Détail d\'un port', 'show interface {p}', '', true], ['Configuration d\'un port', 'show running-config interface {p}', '', true],
      ['Adresses MAC', 'show mac-address-table'], ['Voisins LLDP', 'show lldp neighbor-info'], ['VLAN', 'show vlan'],
      ['PoE', 'show power-over-ethernet', '', true], ['Journal', 'show logging -r'],
    ]],
    ['Gérer un port (configure)', [
      ['Entrer dans un port', 'configure\ninterface {p}', '', true],
      ['Désactiver / réactiver', 'shutdown\nno shutdown', '', true],
      ['Description', 'description Bureau 12', '', true],
      ['Port de poste dans un VLAN', 'vlan access {v}', '', true],
      ['Ajouter un VLAN à une liaison', 'vlan trunk allowed {v}'],
      ['Couper puis remettre le PoE', 'no power-over-ethernet\npower-over-ethernet', '', true],
    ]],
    ['Enregistrer', [['Enregistrer la configuration', 'write memory', '', true]]],
  ]},
};
function lexFamille(sw) {
  const os = (sw.os || '').toLowerCase(), m = (sw.modele || '').toLowerCase();
  if (/\b1920\b/.test(m) && !/1920s/.test(m)) return '';            // 1920 : gestion par l'interface web
  return /comware/.test(os) ? 'comware' : /aoscx|arubaos-cx/.test(os) ? 'aoscx' : /procurve|arubaos/.test(os) || sw.famille === 'procurve' ? 'procurve' : '';
}
const lexTexte = (c, p, v) => c.replaceAll('{p}', p || '<port>').replaceAll('{v}', v || '30');
const lexLigne = ([lib, cmd, note], p, v) => { const t = lexTexte(cmd, p, v);
  return `<div class="lx-ligne"><span>${esc(lib)}${note ? `<small>${esc(note)}</small>` : ''}</span><div class="lx-cmd"><code>${esc(t)}</code><button type="button" class="lx-copie" data-copie="${esc(t)}">Copier</button></div></div>`; };
function lexDessiner(fam, p, v, filtre = '') {
  const L = LEXIQUE[fam], f = filtre.trim().toLowerCase();
  return L.sections.map(([titre, lignes]) => { const vues = lignes.filter(l => !f || (l[0] + ' ' + l[1] + ' ' + (l[2] || '')).toLowerCase().includes(f));
    return vues.length ? `<div class="lx-sec"><h3>${esc(titre)}</h3>${vues.map(l => lexLigne(l, p, v)).join('')}</div>` : ''; }).join('') ||
    '<p class="pa-note">Aucune commande ne correspond.</p>';
}
function ouvrirLexique(fam, p, v) {
  const d = document.getElementById('d_lexique'), sel = document.getElementById('lx_famille'), fi = document.getElementById('lx_filtre');
  sel.innerHTML = Object.entries(LEXIQUE).map(([k, x]) => `<option value="${k}"${k === fam ? ' selected' : ''}>${esc(x.nom.split(' (')[0])}</option>`).join('');
  const maj = () => { const k = sel.value, L = LEXIQUE[k];
    document.getElementById('lx_titre').textContent = 'Commandes utiles · ' + (DATA ? DATA.switch.nom : '');
    document.getElementById('lx_sous').textContent = `${L.nom}. ${L.format}. Exemples avec ${p ? 'le port ' + p : 'un port'} et le VLAN ${v || 30} ; les commandes sont à copier dans ta session SSH ou console, la page n'envoie rien au switch.`;
    document.getElementById('lx_corps').innerHTML = lexDessiner(k, p, v, fi.value); };
  sel.onchange = maj; fi.oninput = maj; fi.value = ''; maj(); d.showModal();
}
document.addEventListener('click', e => {
  const c = e.target.closest('.lx-copie[data-copie]'); if (c) { e.preventDefault(); copier(c.dataset.copie, c); return; }
  if (e.target.closest('#b_lexique')) { e.preventDefault(); const pp = SEL && DATA.ports.find(x => x.id == SEL); ouvrirLexique(lexFamille(DATA.switch), pp ? pp.nom : (DATA.ports[0] || {}).nom, pp ? pp.vlan : ''); return; }
  const lp = e.target.closest('[data-lexique-port]'); if (lp) { e.preventDefault(); const pp = DATA.ports.find(x => String(x.id) === lp.dataset.lexiquePort); ouvrirLexique(lexFamille(DATA.switch), pp.nom, pp.vlan); }
});
