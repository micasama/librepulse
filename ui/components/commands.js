// commands.js - useful commands per switch family, as the 2.10.1 « Commandes » reference: a dialog with every command
// (filter, family choice, copy button) and the port lines of the port sheet. Text shown as it is (escaped), never
// run: the page sends nothing to the switch.
// micasama - GPL-3.0-or-later
//
// Lines: [label, command, note, port]. Label and note are [French, English]; {p} = port name, {v} = VLAN.
// `port: true` = also listed in the port sheet.

import { html, render } from '../core/html.js';
import { t, language } from '../core/i18n.js';

const L = (fr, en) => [fr, en];
const IN_INTERFACE = L("Dans l'interface", 'Inside the interface');
const CHECK_UNUSED = L("Vérifier avant qu'aucun port ne l'utilise", 'Check first that no port uses it');

const FAMILIES = {
  comware: {
    name: L('HPE Comware (5120, 5130, 5140, 5500, 5520, 5700, 5710, 5940, 3600…)', 'HPE Comware (5120, 5130, 5140, 5500, 5520, 5700, 5710, 5940, 3600…)'),
    format: L('MAC au format 0011-2233-4455', 'MAC format 0011-2233-4455'),
    sections: [
      [L('Consulter', 'Look'), [
        [L('Version, modèle, temps de fonctionnement', 'Version, model, uptime'), 'display version'],
        [L('État de tous les ports', 'State of all ports'), 'display interface brief', L('Comware 5 (5120, 5500, 3600) : display brief interface', 'Comware 5 (5120, 5500, 3600): display brief interface')],
        [L("Détail d'un port (état, vitesse, erreurs)", 'Port detail (state, speed, errors)'), 'display interface {p}', null, true],
        [L("Configuration d'un port", 'Port configuration'), 'display current-configuration interface {p}', null, true],
        [L('Adresses MAC vues sur un port', 'MAC addresses seen on a port'), 'display mac-address interface {p}', null, true],
        [L('Retrouver une adresse MAC', 'Find a MAC address'), 'display mac-address 0011-2233-4455'],
        [L('Retrouver une adresse IP (table ARP, si le switch route)', 'Find an IP address (ARP table, if the switch routes)'), 'display arp | include <adresse IP>'],
        [L('Voisins LLDP (switchs, téléphones, bornes)', 'LLDP neighbours (switches, phones, access points)'), 'display lldp neighbor-information list'],
        [L('VLAN existants', 'Existing VLANs'), 'display vlan brief', L('Comware 5 : display vlan all', 'Comware 5: display vlan all')],
        [L("Ports d'un VLAN", 'Ports of a VLAN'), 'display vlan {v}'],
        [L("PoE d'un port", 'PoE of a port'), 'display poe interface {p}', null, true],
        [L('Module optique (SFP) : type et puissance', 'Optical module (SFP): type and power'), 'display transceiver diagnosis interface {p}', L('Sur un port SFP / SFP+', 'On an SFP / SFP+ port')],
        [L('Journal (le plus récent en premier)', 'Log (most recent first)'), 'display logbuffer reverse'],
        [L('Pile IRF (membres, maître)', 'IRF stack (members, master)'), 'display irf'],
        [L('Spanning-tree (ports bloqués)', 'Spanning-tree (blocked ports)'), 'display stp brief'],
        [L('Charge processeur et mémoire', 'Processor and memory load'), 'display cpu-usage\ndisplay memory'],
      ]],
      [L('Gérer un port (system-view, puis interface)', 'Manage a port (system-view, then interface)'), [
        [L('Entrer dans un port', 'Enter a port'), 'system-view\ninterface {p}', null, true],
        [L('Désactiver le port', 'Disable the port'), 'shutdown', IN_INTERFACE, true],
        [L('Réactiver le port', 'Enable the port'), 'undo shutdown', IN_INTERFACE, true],
        [L('Changer la description', 'Change the description'), 'description Bureau 12', null, true],
        [L('Changer la vitesse (exemple : 100 Mb/s, duplex intégral)', 'Change the speed (example: 100 Mb/s, full duplex)'), 'speed 100\nduplex full',
          L("Dans l'interface ; l'appareil en face doit suivre, sinon le lien reste en erreurs", 'Inside the interface; the device on the other side must follow, otherwise the link keeps errors'), true],
        [L('Revenir à la vitesse automatique', 'Back to automatic speed'), 'speed auto\nduplex auto', IN_INTERFACE, true],
        [L('Port de poste dans un VLAN', 'Desk port in a VLAN'), 'port link-type access\nport access vlan {v}', null, true],
        [L('Ajouter un VLAN à une liaison (tagué)', 'Add a VLAN to a link (tagged)'), 'port link-type trunk\nport trunk permit vlan {v}'],
        [L("Retirer un VLAN d'une liaison", 'Remove a VLAN from a link'), 'undo port trunk permit vlan {v}'],
        [L('Couper puis remettre le PoE (redémarrer un téléphone, une borne)', 'Turn PoE off and on (restart a phone, an access point)'), 'undo poe enable\npoe enable',
          L("Dans l'interface, quelques secondes entre les deux", 'Inside the interface, a few seconds between both'), true],
        [L('Tester le câble cuivre', 'Test the copper cable'), 'virtual-cable-test', L("Dans l'interface ; coupe brièvement le lien", 'Inside the interface; drops the link briefly'), true],
        [L('Remettre les compteurs à zéro', 'Reset the counters'), 'reset counters interface {p}', L('Hors system-view (taper return avant)', 'Outside system-view (type return first)'), true],
      ]],
      [L('VLAN', 'VLAN'), [
        [L('Créer et nommer un VLAN', 'Create and name a VLAN'), 'system-view\nvlan {v}\nname SERVEURS'],
        [L('Supprimer un VLAN', 'Delete a VLAN'), 'system-view\nundo vlan {v}', CHECK_UNUSED],
      ]],
      [L('Enregistrer et dépanner', 'Save and troubleshoot'), [
        [L('Enregistrer la configuration', 'Save the configuration'), 'save force', L('Comware 5 : save, puis Y', 'Comware 5: save, then Y'), true],
        [L('Revenir au mode utilisateur', 'Back to user mode'), 'return'],
        [L('Tester une adresse', 'Test an address'), 'ping <adresse IP>'],
        [L('Suivre les logs en direct', 'Follow the logs live'), 'terminal monitor\nterminal logging level 6'],
      ]],
    ],
  },
  procurve: {
    name: L('HPE ProCurve / Aruba OS-Switch (2530, 2610, 2620, 2626, 2650, 2810, 2824, 2910al, 2920, 2930F…)', 'HPE ProCurve / Aruba OS-Switch (2530, 2610, 2620, 2626, 2650, 2810, 2824, 2910al, 2920, 2930F…)'),
    format: L('MAC au format 001122-334455', 'MAC format 001122-334455'),
    sections: [
      [L('Consulter', 'Look'), [
        [L('Version et modèle', 'Version and model'), 'show version\nshow system'],
        [L('État de tous les ports', 'State of all ports'), 'show interfaces brief'],
        [L("Détail d'un port (état, vitesse, erreurs)", 'Port detail (state, speed, errors)'), 'show interfaces {p}', null, true],
        [L("Configuration d'un port", 'Port configuration'), 'show running-config interface {p}', null, true],
        [L("VLAN d'un port", 'VLANs of a port'), 'show vlans ports {p} detail', null, true],
        [L('Adresses MAC vues sur un port', 'MAC addresses seen on a port'), 'show mac-address {p}', null, true],
        [L('Retrouver une adresse MAC', 'Find a MAC address'), 'show mac-address 001122-334455'],
        [L('Voisins LLDP', 'LLDP neighbours'), 'show lldp info remote-device'],
        [L('VLAN existants', 'Existing VLANs'), 'show vlans'],
        [L("Ports d'un VLAN", 'Ports of a VLAN'), 'show vlans {v}'],
        [L('PoE', 'PoE'), 'show power-over-ethernet brief', L('Modèles PoE seulement', 'PoE models only'), true],
        [L('Agrégats de liens (Trk1…)', 'Link aggregations (Trk1…)'), 'show trunks'],
        [L('Module optique (SFP)', 'Optical module (SFP)'), 'show interfaces transceiver', L('Selon modèle et version', 'Depending on model and version')],
        [L('Journal (le plus récent en premier)', 'Log (most recent first)'), 'show logging -r'],
        [L('Spanning-tree', 'Spanning-tree'), 'show spanning-tree'],
        [L('Charge processeur', 'Processor load'), 'show cpu'],
      ]],
      [L('Gérer un port (configure)', 'Manage a port (configure)'), [
        [L('Passer en configuration', 'Enter configuration'), 'configure', null, true],
        [L('Désactiver le port', 'Disable the port'), 'interface {p} disable', null, true],
        [L('Réactiver le port', 'Enable the port'), 'interface {p} enable', null, true],
        [L('Changer la description', 'Change the description'), 'interface {p} name "Bureau 12"', null, true],
        [L('Changer la vitesse (exemple : 100 Mb/s, duplex intégral)', 'Change the speed (example: 100 Mb/s, full duplex)'), 'interface {p} speed-duplex 100-full',
          L("Aussi auto-100 : négociée, limitée à 100 Mb/s ; l'appareil en face doit suivre", 'Also auto-100: negotiated, capped at 100 Mb/s; the device on the other side must follow'), true],
        [L('Revenir à la vitesse automatique', 'Back to automatic speed'), 'interface {p} speed-duplex auto', null, true],
        [L('Port de poste dans un VLAN (non tagué)', 'Desk port in a VLAN (untagged)'), 'vlan {v} untagged {p}', L('Le port quitte son VLAN non tagué précédent', 'The port leaves its previous untagged VLAN'), true],
        [L('Ajouter un VLAN à une liaison (tagué)', 'Add a VLAN to a link (tagged)'), 'vlan {v} tagged {p}'],
        [L("Retirer un VLAN d'une liaison", 'Remove a VLAN from a link'), 'no vlan {v} tagged {p}'],
        [L('Couper puis remettre le PoE', 'Turn PoE off and on'), 'interface {p} no power-over-ethernet\ninterface {p} power-over-ethernet', L('Modèles PoE seulement', 'PoE models only'), true],
        [L('Tester le câble cuivre', 'Test the copper cable'), 'test cable-diagnostics {p}', L('Selon modèle et version (2920, 2930F…)', 'Depending on model and version (2920, 2930F…)'), true],
        [L('Remettre les compteurs à zéro', 'Reset the counters'), 'clear statistics {p}', null, true],
      ]],
      [L('VLAN', 'VLAN'), [
        [L('Créer et nommer un VLAN', 'Create and name a VLAN'), 'configure\nvlan {v} name "SERVEURS"'],
        [L('Supprimer un VLAN', 'Delete a VLAN'), 'configure\nno vlan {v}', CHECK_UNUSED],
        [L('À savoir', 'Good to know'), 'trunk', L('Sur ProCurve, « trunk » veut dire agrégat de liens (Trk1), pas port tagué : pour transporter un VLAN, utiliser tagged',
          'On ProCurve, “trunk” means link aggregation (Trk1), not tagged port: to carry a VLAN, use tagged')],
      ]],
      [L('Enregistrer et dépanner', 'Save and troubleshoot'), [
        [L('Enregistrer la configuration', 'Save the configuration'), 'write memory', null, true],
        [L('Quitter la configuration', 'Leave configuration'), 'exit'],
        [L('Tester une adresse', 'Test an address'), 'ping <adresse IP>'],
      ]],
    ],
  },
  aoscx: {
    name: L('Aruba CX (6100, 6200, 6300…)', 'Aruba CX (6100, 6200, 6300…)'),
    format: L('MAC au format 00:11:22:33:44:55', 'MAC format 00:11:22:33:44:55'),
    sections: [
      [L('Consulter', 'Look'), [
        [L('Version', 'Version'), 'show version'],
        [L('État de tous les ports', 'State of all ports'), 'show interface brief'],
        [L("Détail d'un port", 'Port detail'), 'show interface {p}', null, true],
        [L("Configuration d'un port", 'Port configuration'), 'show running-config interface {p}', null, true],
        [L('Adresses MAC', 'MAC addresses'), 'show mac-address-table'],
        [L('Voisins LLDP', 'LLDP neighbours'), 'show lldp neighbor-info'],
        [L('VLAN', 'VLAN'), 'show vlan'],
        [L('PoE', 'PoE'), 'show power-over-ethernet', null, true],
        [L('Journal', 'Log'), 'show logging -r'],
      ]],
      [L('Gérer un port (configure)', 'Manage a port (configure)'), [
        [L('Entrer dans un port', 'Enter a port'), 'configure\ninterface {p}', null, true],
        [L('Désactiver / réactiver', 'Disable / enable'), 'shutdown\nno shutdown', null, true],
        [L('Description', 'Description'), 'description Bureau 12', null, true],
        [L('Changer la vitesse (exemple : 100 Mb/s)', 'Change the speed (example: 100 Mb/s)'), 'speed auto 100m',
          L("Dans l'interface ; négociée, limitée à 100 Mb/s", 'Inside the interface; negotiated, capped at 100 Mb/s'), true],
        [L('Revenir à la vitesse automatique', 'Back to automatic speed'), 'speed auto', IN_INTERFACE, true],
        [L('Port de poste dans un VLAN', 'Desk port in a VLAN'), 'vlan access {v}', null, true],
        [L('Ajouter un VLAN à une liaison', 'Add a VLAN to a link'), 'vlan trunk allowed {v}'],
        [L('Couper puis remettre le PoE', 'Turn PoE off and on'), 'no power-over-ethernet\npower-over-ethernet', null, true],
      ]],
      [L('Enregistrer', 'Save'), [[L('Enregistrer la configuration', 'Save the configuration'), 'write memory', null, true]]],
    ],
  },
};

// Lines repeated in the port sheet, as in 2.10.1 (the French label is the reference).
const SHEET_LINES = /^(Détail|Adresses MAC vues|Entrer dans un port|Passer en configuration|Désactiver|Réactiver|Changer la vitesse|Revenir à la vitesse|Port de poste|Couper puis|Tester le câble|Enregistrer)/;

const say = (pair) => (pair ? pair[language() === 'fr' ? 0 : 1] : '');

// Family of a switch from its LibreNMS OS; '' when the page has no command reference for it (1920: web interface only).
export function family(device) {
  const os = (device.os || '').toLowerCase();
  const model = (device.model || '').toLowerCase();
  if (/\b1920\b/.test(model) && !/1920s/.test(model)) return '';
  return /comware/.test(os) ? 'comware' : /aoscx|arubaos-cx/.test(os) ? 'aoscx' : /procurve|arubaos/.test(os) || device.family === 'procurve' ? 'procurve' : '';
}

const fill = (command, port, vlan) => command.replaceAll('{p}', port || '<port>').replaceAll('{v}', String(vlan || 30));

function line([label, command, note], port, vlan) {
  const text = fill(command, port, vlan);
  return html`<div class="cmd-line"><span>${say(label)}${note ? html`<small>${say(note)}</small>` : ''}</span>
    <div class="cmd-code"><code>${text}</code><button type="button" class="cmd-copy" data-copy="${text}">${t('commands.copy')}</button></div></div>`;
}

// Port lines of the port sheet: the commands about one port, with its name and native VLAN.
export function portCommands(name, p, vlan) {
  return FAMILIES[name].sections.flatMap(([, lines]) => lines)
    .filter((l) => SHEET_LINES.test(l[0][0]) && (p.poe || !/PoE/.test(l[0][0])) && (p.medium === 'rj45' || !/câble/.test(l[0][0])))
    .map((l) => line(l, p.name, vlan));
}

// Lines of the intervention sheet: the port lines and the main look commands, with <port> and VLAN 30.
export function reportCommands(device) {
  const name = family(device);
  if (!name) return null;
  const lines = FAMILIES[name].sections.flatMap(([, l]) => l)
    .filter((l) => l[3] || /version|brief|lldp|logbuffer|logging|mac-address 0|mac-address 00/.test(l[1]));
  return { family: say(FAMILIES[name].name).split(' (')[0], lines: lines.map((l) => [say(l[0]), fill(l[1], '<port>', 30)]) };
}

function body(name, port, vlan, filter) {
  const wanted = filter.trim().toLowerCase();
  const sections = FAMILIES[name].sections.map(([title, lines]) => {
    const shown = lines.filter((l) => !wanted || [say(l[0]), l[1], say(l[2])].join(' ').toLowerCase().includes(wanted));
    return shown.length ? html`<div class="cmd-section"><h3>${say(title)}</h3>${shown.map((l) => line(l, port, vlan))}</div>` : '';
  }).filter((s) => s !== '');
  return sections.length ? html`${sections}` : html`<p class="dialog-note">${t('commands.no_match')}</p>`;
}

async function copy(text, button) {
  const done = (ok) => {
    button.textContent = ok ? t('commands.copied') : t('commands.select');
    button.classList.toggle('ok', ok);
    setTimeout(() => { button.textContent = t('commands.copy'); button.classList.remove('ok'); }, 1500);
  };
  try {
    await navigator.clipboard.writeText(text);
    done(true);
  } catch (error) {
    if (!(error instanceof DOMException) && !(error instanceof TypeError)) throw error;
    done(false);   // no clipboard outside HTTPS, or refused by the browser
  }
}

// Copy buttons wherever the lines are shown, and the buttons that open the dialog (switch header, port sheet):
// <button data-commands="family" data-switch="name" data-port="port name" data-vlan="10">.
document.addEventListener('click', (event) => {
  const button = event.target.closest('.cmd-copy[data-copy]');
  if (button) copy(button.dataset.copy, button);
  const opener = event.target.closest('[data-commands]');
  if (opener && FAMILIES[opener.dataset.commands]) {
    event.preventDefault();
    openCommands(opener.dataset.switch, opener.dataset.commands, opener.dataset.port, opener.dataset.vlan);
  }
});

// The « Commandes utiles » dialog, for a switch and an example port.
export function openCommands(switchName, name, port, vlan) {
  let dialog = document.getElementById('commands');
  if (!dialog) {
    dialog = document.createElement('dialog');
    dialog.id = 'commands';
    dialog.className = 'modal commands';
    document.body.append(dialog);
  }
  render(dialog, html`<form method="dialog">
    <div class="dialog-head"><h2>${t('commands.title', { name: switchName })}</h2><button class="dialog-close" value="close" title="${t('common.close')}">×</button></div>
    <p class="dialog-note" id="commands-intro"></p>
    <div class="cmd-tools"><input id="commands-filter" placeholder="${t('commands.filter')}" autocomplete="off">
      <select id="commands-family" class="dialog-select">${Object.entries(FAMILIES).map(([k, f]) => html`<option value="${k}"${k === name ? ' selected' : ''}>${say(f.name).split(' (')[0]}</option>`)}</select></div>
    <div id="commands-body"></div></form>`);
  const select = dialog.querySelector('#commands-family');
  const filter = dialog.querySelector('#commands-filter');
  const update = () => {
    const f = FAMILIES[select.value];
    dialog.querySelector('#commands-intro').textContent = t('commands.intro', { family: say(f.name), format: say(f.format), port: port ? t('commands.the_port', { port }) : t('commands.a_port'), vlan: vlan || 30 });
    render(dialog.querySelector('#commands-body'), body(select.value, port, vlan, filter.value));
  };
  select.addEventListener('change', update);
  filter.addEventListener('input', update);
  update();
  dialog.showModal();
}
