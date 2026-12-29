// commands.js - useful commands per switch family, as the 2.10.1 « Commandes » reference: a dialog with every command
// (filter, family choice, copy button) and the port lines of the port sheet. Text shown as it is (escaped), never
// run: the page sends nothing to the switch.
// micasama - GPL-3.0-or-later
//
// Lines: [label, command, note, port]. Label and note are [French, English]; {p} = port name, {v} = VLAN (command
// and note).
// `port: true` = also listed in the port sheet.

import { icon } from '../core/icons.js';
import { html, render } from '../core/html.js';
import { t, language } from '../core/i18n.js';

const L = (fr, en) => [fr, en];
const IN_INTERFACE = L("Dans l'interface", 'Inside the interface');
const CHECK_UNUSED = L("Vérifier avant qu'aucun port ne l'utilise", 'Check first that no port uses it');
const SPEED_NOTE = L("Dans l'interface ; l'appareil en face doit suivre, sinon le lien reste en erreurs", 'Inside the interface; the device on the other side must follow, otherwise the link keeps errors');
const BETWEEN = L("Dans l'interface, quelques secondes entre les deux", 'Inside the interface, a few seconds between both');

// Netgear M series and Ubiquiti EdgeSwitch run the same system (Broadcom FASTPATH): only the PoE lines differ.
const fastpath = (poeState, poeOff, poeOn) => [
  [L('Consulter', 'Look'), [
    [L('Version et modèle', 'Version and model'), 'show version'],
    [L('État de tous les ports', 'State of all ports'), 'show interfaces status all'],
    [L("Détail d'un port (état, vitesse, erreurs)", 'Port detail (state, speed, errors)'), 'show interface ethernet {p}', null, true],
    [L("Configuration d'un port", 'Port configuration'), 'show running-config interface {p}', null, true],
    [L('Adresses MAC vues sur un port', 'MAC addresses seen on a port'), 'show mac-addr-table interface {p}', null, true],
    [L('Retrouver une adresse MAC', 'Find a MAC address'), 'show mac-addr-table 00:11:22:33:44:55'],
    [L('Voisins LLDP', 'LLDP neighbours'), 'show lldp remote-device all'],
    [L('VLAN existants', 'Existing VLANs'), 'show vlan brief'],
    [L("Ports d'un VLAN", 'Ports of a VLAN'), 'show vlan {v}'],
    [L("PoE d'un port", 'PoE of a port'), poeState, L('Modèles PoE seulement', 'PoE models only'), true],
    [L('Journal', 'Log'), 'show logging buffered'],
    [L('Pile (membres, maître)', 'Stack (members, master)'), 'show switch'],
    [L('Spanning-tree', 'Spanning-tree'), 'show spanning-tree summary'],
  ]],
  [L('Gérer un port (configure, puis interface)', 'Manage a port (configure, then interface)'), [
    [L('Entrer dans un port', 'Enter a port'), 'configure\ninterface {p}', null, true],
    [L('Désactiver le port', 'Disable the port'), 'shutdown', IN_INTERFACE, true],
    [L('Réactiver le port', 'Enable the port'), 'no shutdown', IN_INTERFACE, true],
    [L('Changer la description', 'Change the description'), 'description "Bureau 12"', null, true],
    [L('Changer la vitesse (exemple : 100 Mb/s, duplex intégral)', 'Change the speed (example: 100 Mb/s, full duplex)'), 'speed 100 full-duplex',
      L("Dans l'interface ; anciennes versions : no auto-negotiate avant", 'Inside the interface; older versions: no auto-negotiate first'), true],
    [L('Revenir à la vitesse automatique', 'Back to automatic speed'), 'speed auto', L("Dans l'interface ; anciennes versions : auto-negotiate", 'Inside the interface; older versions: auto-negotiate'), true],
    [L('Port de poste dans un VLAN', 'Desk port in a VLAN'), 'vlan participation include {v}\nvlan pvid {v}',
      L("Dans l'interface ; puis vlan participation exclude 1 pour quitter le VLAN 1", 'Inside the interface; then vlan participation exclude 1 to leave VLAN 1'), true],
    [L('Ajouter un VLAN à une liaison (tagué)', 'Add a VLAN to a link (tagged)'), 'vlan participation include {v}\nvlan tagging {v}', IN_INTERFACE],
    [L("Retirer un VLAN d'une liaison", 'Remove a VLAN from a link'), 'vlan participation exclude {v}', IN_INTERFACE],
    [L('Couper puis remettre le PoE (redémarrer un téléphone, une borne)', 'Turn PoE off and on (restart a phone, an access point)'), `${poeOff}\n${poeOn}`, BETWEEN, true],
    [L('Tester le câble cuivre', 'Test the copper cable'), 'cablestatus {p}', L('Hors configuration ; selon modèle', 'Outside configuration; depending on model'), true],
    [L('Remettre les compteurs à zéro', 'Reset the counters'), 'clear counters {p}', L('Hors configuration', 'Outside configuration'), true],
  ]],
  [L('VLAN', 'VLAN'), [
    [L('Créer et nommer un VLAN', 'Create and name a VLAN'), 'vlan database\nvlan {v}\nvlan name {v} SERVEURS'],
    [L('Supprimer un VLAN', 'Delete a VLAN'), 'vlan database\nno vlan {v}', CHECK_UNUSED],
  ]],
  [L('Enregistrer et dépanner', 'Save and troubleshoot'), [
    [L('Enregistrer la configuration', 'Save the configuration'), 'write memory', L('Puis y', 'Then y'), true],
    [L('Quitter la configuration', 'Leave configuration'), 'end'],
    [L('Tester une adresse', 'Test an address'), 'ping <adresse IP>'],
  ]],
];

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
  cisco: {
    name: L('Cisco IOS / IOS-XE (Catalyst 2960, 3650, 3850, 9200, 9300…, Nexus, Cisco Business)', 'Cisco IOS / IOS-XE (Catalyst 2960, 3650, 3850, 9200, 9300…, Nexus, Cisco Business)'),
    format: L('MAC au format 0011.2233.4455', 'MAC format 0011.2233.4455'),
    sections: [
      [L('Consulter', 'Look'), [
        [L('Version, modèle, temps de fonctionnement', 'Version, model, uptime'), 'show version'],
        [L('État de tous les ports', 'State of all ports'), 'show interfaces status', L('Nexus : show interface status', 'Nexus: show interface status')],
        [L("Détail d'un port (état, vitesse, erreurs)", 'Port detail (state, speed, errors)'), 'show interfaces {p}', L('Nexus : show interface {p}', 'Nexus: show interface {p}'), true],
        [L("Configuration d'un port", 'Port configuration'), 'show running-config interface {p}', null, true],
        [L('Adresses MAC vues sur un port', 'MAC addresses seen on a port'), 'show mac address-table interface {p}', L('Anciens modèles : show mac-address-table interface', 'Older models: show mac-address-table interface'), true],
        [L('Retrouver une adresse MAC', 'Find a MAC address'), 'show mac address-table address 0011.2233.4455'],
        [L('Retrouver une adresse IP (table ARP, si le switch route)', 'Find an IP address (ARP table, if the switch routes)'), 'show ip arp | include <adresse IP>'],
        [L('Voisins CDP et LLDP (switchs, téléphones, bornes)', 'CDP and LLDP neighbours (switches, phones, access points)'), 'show cdp neighbors\nshow lldp neighbors'],
        [L('VLAN existants', 'Existing VLANs'), 'show vlan brief'],
        [L("Ports d'un VLAN", 'Ports of a VLAN'), 'show vlan id {v}'],
        [L("PoE d'un port", 'PoE of a port'), 'show power inline {p}', L('Modèles PoE seulement', 'PoE models only'), true],
        [L('Module optique (SFP) : type et puissance', 'Optical module (SFP): type and power'), 'show interfaces {p} transceiver detail', L('Sur un port SFP / SFP+ ; Nexus : show interface {p} transceiver details', 'On an SFP / SFP+ port; Nexus: show interface {p} transceiver details')],
        [L('Journal', 'Log'), 'show logging'],
        [L('Pile (membres, maître)', 'Stack (members, master)'), 'show switch'],
        [L('Spanning-tree (ports bloqués)', 'Spanning-tree (blocked ports)'), 'show spanning-tree blockedports'],
        [L('Charge processeur et mémoire', 'Processor and memory load'), 'show processes cpu sorted\nshow processes memory sorted'],
      ]],
      [L('Gérer un port (configure terminal, puis interface)', 'Manage a port (configure terminal, then interface)'), [
        [L('Entrer dans un port', 'Enter a port'), 'configure terminal\ninterface {p}', null, true],
        [L('Désactiver le port', 'Disable the port'), 'shutdown', IN_INTERFACE, true],
        [L('Réactiver le port', 'Enable the port'), 'no shutdown', IN_INTERFACE, true],
        [L('Changer la description', 'Change the description'), 'description Bureau 12', null, true],
        [L('Changer la vitesse (exemple : 100 Mb/s, duplex intégral)', 'Change the speed (example: 100 Mb/s, full duplex)'), 'speed 100\nduplex full', SPEED_NOTE, true],
        [L('Revenir à la vitesse automatique', 'Back to automatic speed'), 'speed auto\nduplex auto', IN_INTERFACE, true],
        [L('Port de poste dans un VLAN', 'Desk port in a VLAN'), 'switchport mode access\nswitchport access vlan {v}', null, true],
        [L('Ajouter un VLAN à une liaison (tagué)', 'Add a VLAN to a link (tagged)'), 'switchport trunk allowed vlan add {v}'],
        [L("Retirer un VLAN d'une liaison", 'Remove a VLAN from a link'), 'switchport trunk allowed vlan remove {v}'],
        [L('Couper puis remettre le PoE (redémarrer un téléphone, une borne)', 'Turn PoE off and on (restart a phone, an access point)'), 'power inline never\npower inline auto', BETWEEN, true],
        [L('Tester le câble cuivre', 'Test the copper cable'), 'test cable-diagnostics tdr interface {p}',
          L('Hors configuration (taper end avant) ; résultat : show cable-diagnostics tdr interface {p}', 'Outside configuration (type end first); result: show cable-diagnostics tdr interface {p}'), true],
        [L('Remettre les compteurs à zéro', 'Reset the counters'), 'clear counters {p}', L('Hors configuration (taper end avant)', 'Outside configuration (type end first)'), true],
      ]],
      [L('VLAN', 'VLAN'), [
        [L('Créer et nommer un VLAN', 'Create and name a VLAN'), 'configure terminal\nvlan {v}\nname SERVEURS'],
        [L('Supprimer un VLAN', 'Delete a VLAN'), 'configure terminal\nno vlan {v}', CHECK_UNUSED],
      ]],
      [L('Enregistrer et dépanner', 'Save and troubleshoot'), [
        [L('Enregistrer la configuration', 'Save the configuration'), 'copy running-config startup-config', L('Ou write memory (sauf Nexus)', 'Or write memory (except Nexus)'), true],
        [L('Quitter la configuration', 'Leave configuration'), 'end'],
        [L('Tester une adresse', 'Test an address'), 'ping <adresse IP>'],
        [L('Suivre les logs en direct', 'Follow the logs live'), 'terminal monitor'],
      ]],
    ],
  },
  extreme: {
    name: L('Extreme Networks EXOS / Switch Engine (X440, X450, X460, X465, 5320, 5420, 5520…)', 'Extreme Networks EXOS / Switch Engine (X440, X450, X460, X465, 5320, 5420, 5520…)'),
    format: L('MAC au format 00:11:22:33:44:55 ; ports « 5 », ou « 2:5 » dans une pile', 'MAC format 00:11:22:33:44:55; ports “5”, or “2:5” in a stack'),
    sections: [
      [L('Consulter', 'Look'), [
        [L('Version, modèle, temps de fonctionnement', 'Version, model, uptime'), 'show version\nshow switch'],
        [L('État de tous les ports', 'State of all ports'), 'show ports no-refresh'],
        [L("Détail d'un port (état, vitesse, erreurs)", 'Port detail (state, speed, errors)'), 'show ports {p} information detail', null, true],
        [L("Configuration d'un port", 'Port configuration'), 'show ports {p} configuration no-refresh', null, true],
        [L('Adresses MAC vues sur un port', 'MAC addresses seen on a port'), 'show fdb ports {p}', null, true],
        [L('Retrouver une adresse MAC', 'Find a MAC address'), 'show fdb 00:11:22:33:44:55'],
        [L('Retrouver une adresse IP (table ARP, si le switch route)', 'Find an IP address (ARP table, if the switch routes)'), 'show iparp | include <adresse IP>'],
        [L('Voisins LLDP (switchs, téléphones, bornes)', 'LLDP neighbours (switches, phones, access points)'), 'show lldp neighbors'],
        [L('VLAN existants', 'Existing VLANs'), 'show vlan'],
        [L("PoE d'un port", 'PoE of a port'), 'show inline-power info ports {p}', L('Modèles PoE seulement', 'PoE models only'), true],
        [L('Module optique (SFP) : type et puissance', 'Optical module (SFP): type and power'), 'show ports {p} transceiver information detail', L('Sur un port SFP / SFP+', 'On an SFP / SFP+ port')],
        [L('Journal', 'Log'), 'show log'],
        [L('Pile (membres, maître)', 'Stack (members, master)'), 'show stacking'],
        [L('Charge processeur et mémoire', 'Processor and memory load'), 'show cpu-monitoring\nshow memory'],
      ]],
      [L('Gérer un port (commandes directes, sans mode interface)', 'Manage a port (direct commands, no interface mode)'), [
        [L('Désactiver le port', 'Disable the port'), 'disable ports {p}', null, true],
        [L('Réactiver le port', 'Enable the port'), 'enable ports {p}', null, true],
        [L('Changer la description', 'Change the description'), 'configure ports {p} display-string Bureau12', L('15 caractères au plus, sans espace', '15 characters at most, no space'), true],
        [L('Changer la vitesse (exemple : 100 Mb/s, duplex intégral)', 'Change the speed (example: 100 Mb/s, full duplex)'), 'configure ports {p} auto off speed 100 duplex full',
          L("L'appareil en face doit suivre, sinon le lien reste en erreurs", 'The device on the other side must follow, otherwise the link keeps errors'), true],
        [L('Revenir à la vitesse automatique', 'Back to automatic speed'), 'configure ports {p} auto on', null, true],
        [L('Port de poste dans un VLAN', 'Desk port in a VLAN'), 'configure vlan Default delete ports {p}\nconfigure vlan {v} add ports {p} untagged',
          L('Le VLAN par son numéro (versions récentes) ou par son nom', 'The VLAN by its number (recent versions) or by its name'), true],
        [L('Ajouter un VLAN à une liaison (tagué)', 'Add a VLAN to a link (tagged)'), 'configure vlan {v} add ports {p} tagged'],
        [L("Retirer un VLAN d'une liaison", 'Remove a VLAN from a link'), 'configure vlan {v} delete ports {p}'],
        [L('Couper puis remettre le PoE (redémarrer un téléphone, une borne)', 'Turn PoE off and on (restart a phone, an access point)'), 'disable inline-power ports {p}\nenable inline-power ports {p}',
          L('Quelques secondes entre les deux', 'A few seconds between both'), true],
        [L('Remettre les compteurs à zéro', 'Reset the counters'), 'clear counters ports {p}', null, true],
      ]],
      [L('VLAN', 'VLAN'), [
        [L('Créer et nommer un VLAN', 'Create and name a VLAN'), 'create vlan SERVEURS tag {v}'],
        [L('Supprimer un VLAN', 'Delete a VLAN'), 'delete vlan SERVEURS', CHECK_UNUSED],
      ]],
      [L('Enregistrer et dépanner', 'Save and troubleshoot'), [
        [L('Enregistrer la configuration', 'Save the configuration'), 'save configuration', L('Puis y', 'Then y'), true],
        [L('Tester une adresse', 'Test an address'), 'ping <adresse IP>'],
      ]],
    ],
  },
  voss: {
    name: L('Extreme Networks VOSS / Fabric Engine (VSP 4000 à 8000, 5320, 5420, 5520…)', 'Extreme Networks VOSS / Fabric Engine (VSP 4000 to 8000, 5320, 5420, 5520…)'),
    format: L('MAC au format 00:11:22:33:44:55 ; ports « 1/5 » (emplacement/port)', 'MAC format 00:11:22:33:44:55; ports “1/5” (slot/port)'),
    sections: [
      [L('Consulter', 'Look'), [
        [L('Version, modèle, temps de fonctionnement', 'Version, model, uptime'), 'show sys-info'],
        [L('État de tous les ports', 'State of all ports'), 'show interfaces gigabitEthernet state'],
        [L("Détail d'un port (état, vitesse, erreurs)", 'Port detail (state, speed, errors)'), 'show interfaces gigabitEthernet statistics verbose {p}', null, true],
        [L('Adresses MAC', 'MAC addresses'), 'show vlan mac-address-entry'],
        [L('Voisins LLDP', 'LLDP neighbours'), 'show lldp neighbor'],
        [L('VLAN existants', 'Existing VLANs'), 'show vlan name'],
        [L('Retrouver une adresse IP (table ARP, si le switch route)', 'Find an IP address (ARP table, if the switch routes)'), 'show ip arp'],
      ]],
      [L('Gérer un port (configure terminal, puis interface)', 'Manage a port (configure terminal, then interface)'), [
        [L('Entrer dans un port', 'Enter a port'), 'enable\nconfigure terminal\ninterface gigabitEthernet {p}', null, true],
        [L('Désactiver le port', 'Disable the port'), 'shutdown', IN_INTERFACE, true],
        [L('Réactiver le port', 'Enable the port'), 'no shutdown', IN_INTERFACE, true],
        [L('Changer la description', 'Change the description'), 'name "Bureau 12"', IN_INTERFACE, true],
        [L('Changer la vitesse (exemple : 100 Mb/s, duplex intégral)', 'Change the speed (example: 100 Mb/s, full duplex)'), 'no auto-negotiate enable\nspeed 100\nduplex full', SPEED_NOTE, true],
        [L('Revenir à la vitesse automatique', 'Back to automatic speed'), 'auto-negotiate enable', IN_INTERFACE, true],
        [L('Ajouter un port à un VLAN', 'Add a port to a VLAN'), 'vlan members add {v} {p}', L("Hors de l'interface (configure terminal)", 'Outside the interface (configure terminal)'), true],
        [L("Retirer un port d'un VLAN", 'Remove a port from a VLAN'), 'vlan members remove {v} {p}', L("Hors de l'interface (configure terminal)", 'Outside the interface (configure terminal)')],
        [L('Couper puis remettre le PoE (redémarrer un téléphone, une borne)', 'Turn PoE off and on (restart a phone, an access point)'), 'poe poe-shutdown\nno poe-shutdown', BETWEEN, true],
      ]],
      [L('Enregistrer et dépanner', 'Save and troubleshoot'), [
        [L('Enregistrer la configuration', 'Save the configuration'), 'save config', null, true],
        [L('Quitter la configuration', 'Leave configuration'), 'end'],
        [L('Tester une adresse', 'Test an address'), 'ping <adresse IP>'],
      ]],
    ],
  },
  boss: {
    name: L('Extreme Networks ERS / BOSS (ERS 3600, 4800, 4900, 5900…)', 'Extreme Networks ERS / BOSS (ERS 3600, 4800, 4900, 5900…)'),
    format: L('MAC au format 00-11-22-33-44-55 ; ports « 5 », ou « 2/5 » dans une pile', 'MAC format 00-11-22-33-44-55; ports “5”, or “2/5” in a stack'),
    sections: [
      [L('Consulter', 'Look'), [
        [L('Version, modèle, temps de fonctionnement', 'Version, model, uptime'), 'show sys-info'],
        [L('État de tous les ports', 'State of all ports'), 'show interfaces'],
        [L('Compteurs et erreurs des ports', 'Port counters and errors'), 'show port statistics'],
        [L('Adresses MAC', 'MAC addresses'), 'show mac-address-table'],
        [L("Adresses MAC d'un VLAN", 'MAC addresses of a VLAN'), 'show mac-address-table vid {v}'],
        [L('Voisins LLDP', 'LLDP neighbours'), 'show lldp neighbor'],
        [L('VLAN existants', 'Existing VLANs'), 'show vlan'],
        [L('Retrouver une adresse IP (table ARP)', 'Find an IP address (ARP table)'), 'show arp-table'],
      ]],
      [L('Gérer un port (configure terminal, puis interface)', 'Manage a port (configure terminal, then interface)'), [
        [L('Entrer dans un port', 'Enter a port'), 'enable\nconfigure terminal\ninterface ethernet {p}', null, true],
        [L('Désactiver le port', 'Disable the port'), 'shutdown', IN_INTERFACE, true],
        [L('Réactiver le port', 'Enable the port'), 'no shutdown', IN_INTERFACE, true],
        [L('Changer la description', 'Change the description'), 'name "Bureau 12"', IN_INTERFACE, true],
        [L('Changer la vitesse (exemple : 100 Mb/s, duplex intégral)', 'Change the speed (example: 100 Mb/s, full duplex)'), 'speed 100\nduplex full', SPEED_NOTE, true],
        [L('Revenir à la vitesse automatique', 'Back to automatic speed'), 'speed auto\nduplex auto', IN_INTERFACE, true],
        [L('Ajouter un port à un VLAN', 'Add a port to a VLAN'), 'vlan members add {v} {p}', L("Hors de l'interface (configure terminal)", 'Outside the interface (configure terminal)'), true],
        [L("Retirer un port d'un VLAN", 'Remove a port from a VLAN'), 'vlan members remove {v} {p}', L("Hors de l'interface (configure terminal)", 'Outside the interface (configure terminal)')],
        [L('Couper puis remettre le PoE (redémarrer un téléphone, une borne)', 'Turn PoE off and on (restart a phone, an access point)'), 'poe poe-shutdown\nno poe-shutdown', BETWEEN, true],
      ]],
      [L('Enregistrer et dépanner', 'Save and troubleshoot'), [
        [L('Enregistrer la configuration', 'Save the configuration'), 'save config', null, true],
        [L('Quitter la configuration', 'Leave configuration'), 'end'],
        [L('Tester une adresse', 'Test an address'), 'ping <adresse IP>'],
      ]],
    ],
  },
  netgear: {
    name: L('Netgear manageables (M4250, M4300, M4350, M4100, GSM…)', 'Netgear managed (M4250, M4300, M4350, M4100, GSM…)'),
    format: L('MAC au format 00:11:22:33:44:55 ; les modèles « Smart » (GS108T, GS724T…) se gèrent par leur page web', 'MAC format 00:11:22:33:44:55; “Smart” models (GS108T, GS724T…) are managed through their web page'),
    sections: fastpath('show poe port info {p}', 'no poe', 'poe'),
  },
  dell: {
    name: L('Dell N-Series, PowerConnect (N1100, N1500, N2000, N3000, N4000…)', 'Dell N-Series, PowerConnect (N1100, N1500, N2000, N3000, N4000…)'),
    format: L('MAC au format 0011.2233.4455 ; ports « Gi1/0/5 »', 'MAC format 0011.2233.4455; ports “Gi1/0/5”'),
    sections: [
      [L('Consulter', 'Look'), [
        [L('Version, modèle, temps de fonctionnement', 'Version, model, uptime'), 'show version\nshow system'],
        [L('État de tous les ports', 'State of all ports'), 'show interfaces status'],
        [L("Détail d'un port (état, vitesse, erreurs)", 'Port detail (state, speed, errors)'), 'show interfaces {p}', null, true],
        [L("Configuration d'un port", 'Port configuration'), 'show running-config interface {p}', null, true],
        [L('Adresses MAC vues sur un port', 'MAC addresses seen on a port'), 'show mac address-table interface {p}', L('Anciens PowerConnect : show bridge address-table', 'Older PowerConnect: show bridge address-table'), true],
        [L('Retrouver une adresse IP (table ARP, si le switch route)', 'Find an IP address (ARP table, if the switch routes)'), 'show arp'],
        [L('Voisins LLDP', 'LLDP neighbours'), 'show lldp remote-device all'],
        [L('VLAN existants', 'Existing VLANs'), 'show vlan'],
        [L("PoE d'un port", 'PoE of a port'), 'show power inline {p}', L('Modèles PoE seulement', 'PoE models only'), true],
        [L('Journal', 'Log'), 'show logging'],
        [L('Pile (membres, maître)', 'Stack (members, master)'), 'show switch'],
        [L('Spanning-tree', 'Spanning-tree'), 'show spanning-tree'],
      ]],
      [L('Gérer un port (configure terminal, puis interface)', 'Manage a port (configure terminal, then interface)'), [
        [L('Entrer dans un port', 'Enter a port'), 'configure terminal\ninterface {p}', null, true],
        [L('Désactiver le port', 'Disable the port'), 'shutdown', IN_INTERFACE, true],
        [L('Réactiver le port', 'Enable the port'), 'no shutdown', IN_INTERFACE, true],
        [L('Changer la description', 'Change the description'), 'description "Bureau 12"', IN_INTERFACE, true],
        [L('Changer la vitesse (exemple : 100 Mb/s, duplex intégral)', 'Change the speed (example: 100 Mb/s, full duplex)'), 'speed 100\nduplex full', SPEED_NOTE, true],
        [L('Revenir à la vitesse automatique', 'Back to automatic speed'), 'no speed\nno duplex', IN_INTERFACE, true],
        [L('Port de poste dans un VLAN', 'Desk port in a VLAN'), 'switchport mode access\nswitchport access vlan {v}', IN_INTERFACE, true],
        [L('Ajouter un VLAN à une liaison (tagué)', 'Add a VLAN to a link (tagged)'), 'switchport mode trunk\nswitchport trunk allowed vlan add {v}', IN_INTERFACE],
        [L("Retirer un VLAN d'une liaison", 'Remove a VLAN from a link'), 'switchport trunk allowed vlan remove {v}', IN_INTERFACE],
        [L('Couper puis remettre le PoE (redémarrer un téléphone, une borne)', 'Turn PoE off and on (restart a phone, an access point)'), 'power inline never\npower inline auto', BETWEEN, true],
        [L('Tester le câble cuivre', 'Test the copper cable'), 'test copper-port tdr {p}', L('Hors configuration (taper end avant) ; résultat : show copper-ports tdr {p} ; selon modèle', 'Outside configuration (type end first); result: show copper-ports tdr {p}; depending on model'), true],
        [L('Remettre les compteurs à zéro', 'Reset the counters'), 'clear counters {p}', L("Hors configuration (taper end avant)", 'Outside configuration (type end first)'), true],
      ]],
      [L('VLAN', 'VLAN'), [
        [L('Créer et nommer un VLAN', 'Create and name a VLAN'), 'configure terminal\nvlan {v}\nname SERVEURS'],
        [L('Supprimer un VLAN', 'Delete a VLAN'), 'configure terminal\nno vlan {v}', CHECK_UNUSED],
      ]],
      [L('Enregistrer et dépanner', 'Save and troubleshoot'), [
        [L('Enregistrer la configuration', 'Save the configuration'), 'copy running-config startup-config', L('Hors configuration ; puis y', 'Outside configuration; then y'), true],
        [L('Quitter la configuration', 'Leave configuration'), 'end'],
        [L('Tester une adresse', 'Test an address'), 'ping <adresse IP>'],
      ]],
    ],
  },
  dellos10: {
    name: L('Dell SmartFabric OS10 (S4100, S5200, N3248TE…)', 'Dell SmartFabric OS10 (S4100, S5200, N3248TE…)'),
    format: L('MAC au format 00:11:22:33:44:55 ; ports « ethernet1/1/5 »', 'MAC format 00:11:22:33:44:55; ports “ethernet1/1/5”'),
    sections: [
      [L('Consulter', 'Look'), [
        [L('Version, modèle, temps de fonctionnement', 'Version, model, uptime'), 'show version\nshow system'],
        [L('État de tous les ports', 'State of all ports'), 'show interface status'],
        [L("Détail d'un port (état, vitesse, erreurs)", 'Port detail (state, speed, errors)'), 'show interface {p}', null, true],
        [L("Configuration d'un port", 'Port configuration'), 'show running-configuration interface {p}', null, true],
        [L('Adresses MAC', 'MAC addresses'), 'show mac address-table'],
        [L('Voisins LLDP', 'LLDP neighbours'), 'show lldp neighbors'],
        [L('VLAN existants', 'Existing VLANs'), 'show vlan'],
        [L('Agrégats de liens', 'Link aggregations'), 'show port-channel summary'],
      ]],
      [L('Gérer un port (configure terminal, puis interface)', 'Manage a port (configure terminal, then interface)'), [
        [L('Entrer dans un port', 'Enter a port'), 'configure terminal\ninterface {p}', null, true],
        [L('Désactiver le port', 'Disable the port'), 'shutdown', IN_INTERFACE, true],
        [L('Réactiver le port', 'Enable the port'), 'no shutdown', IN_INTERFACE, true],
        [L('Changer la description', 'Change the description'), 'description "Bureau 12"', IN_INTERFACE, true],
        [L('Port de poste dans un VLAN', 'Desk port in a VLAN'), 'switchport mode access\nswitchport access vlan {v}', IN_INTERFACE, true],
        [L('Ajouter un VLAN à une liaison (tagué)', 'Add a VLAN to a link (tagged)'), 'switchport mode trunk\nswitchport trunk allowed vlan {v}', IN_INTERFACE],
        [L("Retirer un VLAN d'une liaison", 'Remove a VLAN from a link'), 'no switchport trunk allowed vlan {v}', IN_INTERFACE],
      ]],
      [L('VLAN', 'VLAN'), [
        [L('Créer et nommer un VLAN', 'Create and name a VLAN'), 'configure terminal\ninterface vlan {v}\ndescription SERVEURS'],
        [L('Supprimer un VLAN', 'Delete a VLAN'), 'configure terminal\nno interface vlan {v}', CHECK_UNUSED],
      ]],
      [L('Enregistrer et dépanner', 'Save and troubleshoot'), [
        [L('Enregistrer la configuration', 'Save the configuration'), 'copy running-configuration startup-configuration', L('Ou write memory', 'Or write memory'), true],
        [L('Quitter la configuration', 'Leave configuration'), 'end'],
        [L('Tester une adresse', 'Test an address'), 'ping <adresse IP>'],
      ]],
    ],
  },
  ubiquiti: {
    name: L('Ubiquiti EdgeSwitch (ES-8, ES-16, ES-24, ES-48…)', 'Ubiquiti EdgeSwitch (ES-8, ES-16, ES-24, ES-48…)'),
    format: L('MAC au format 00:11:22:33:44:55 ; un switch UniFi se règle depuis son contrôleur, qui efface les changements faits ici', 'MAC format 00:11:22:33:44:55; a UniFi switch is set from its controller, which erases changes made here'),
    sections: fastpath('show poe status {p}', 'poe opmode shutdown', 'poe opmode auto'),
  },
  allied: {
    name: L('Allied Telesis AlliedWare Plus (x220, x230, x510, x530, x930, x950…)', 'Allied Telesis AlliedWare Plus (x220, x230, x510, x530, x930, x950…)'),
    format: L('MAC au format 0011.2233.4455 ; ports « port1.0.5 »', 'MAC format 0011.2233.4455; ports “port1.0.5”'),
    sections: [
      [L('Consulter', 'Look'), [
        [L('Version, modèle, temps de fonctionnement', 'Version, model, uptime'), 'show version\nshow system'],
        [L('État de tous les ports', 'State of all ports'), 'show interface status'],
        [L("Détail d'un port (état, vitesse, erreurs)", 'Port detail (state, speed, errors)'), 'show interface {p}', null, true],
        [L("Configuration d'un port", 'Port configuration'), 'show running-config interface {p}', null, true],
        [L('Adresses MAC', 'MAC addresses'), 'show mac address-table'],
        [L('Retrouver une adresse IP (table ARP, si le switch route)', 'Find an IP address (ARP table, if the switch routes)'), 'show arp'],
        [L('Voisins LLDP', 'LLDP neighbours'), 'show lldp neighbors'],
        [L('VLAN existants', 'Existing VLANs'), 'show vlan all'],
        [L("PoE d'un port", 'PoE of a port'), 'show power-inline interface {p} detail', L('Modèles PoE seulement', 'PoE models only'), true],
        [L('Module optique (SFP)', 'Optical module (SFP)'), 'show system pluggable diagnostics', L('Sur un port SFP / SFP+', 'On an SFP / SFP+ port')],
        [L('Journal', 'Log'), 'show log tail'],
        [L('Pile (membres, maître)', 'Stack (members, master)'), 'show stack'],
        [L('Spanning-tree', 'Spanning-tree'), 'show spanning-tree'],
        [L('Charge processeur', 'Processor load'), 'show cpu'],
      ]],
      [L('Gérer un port (configure terminal, puis interface)', 'Manage a port (configure terminal, then interface)'), [
        [L('Entrer dans un port', 'Enter a port'), 'enable\nconfigure terminal\ninterface {p}', null, true],
        [L('Désactiver le port', 'Disable the port'), 'shutdown', IN_INTERFACE, true],
        [L('Réactiver le port', 'Enable the port'), 'no shutdown', IN_INTERFACE, true],
        [L('Changer la description', 'Change the description'), 'description Bureau 12', IN_INTERFACE, true],
        [L('Changer la vitesse (exemple : 100 Mb/s, duplex intégral)', 'Change the speed (example: 100 Mb/s, full duplex)'), 'speed 100\nduplex full', SPEED_NOTE, true],
        [L('Revenir à la vitesse automatique', 'Back to automatic speed'), 'speed auto\nduplex auto', IN_INTERFACE, true],
        [L('Port de poste dans un VLAN', 'Desk port in a VLAN'), 'switchport mode access\nswitchport access vlan {v}', IN_INTERFACE, true],
        [L('Ajouter un VLAN à une liaison (tagué)', 'Add a VLAN to a link (tagged)'), 'switchport mode trunk\nswitchport trunk allowed vlan add {v}', IN_INTERFACE],
        [L("Retirer un VLAN d'une liaison", 'Remove a VLAN from a link'), 'switchport trunk allowed vlan remove {v}', IN_INTERFACE],
        [L('Couper puis remettre le PoE (redémarrer un téléphone, une borne)', 'Turn PoE off and on (restart a phone, an access point)'), 'no power-inline enable\npower-inline enable', BETWEEN, true],
        [L('Tester le câble cuivre', 'Test the copper cable'), 'test cable-diagnostics tdr interface {p}', L('Hors configuration (taper end avant) ; résultat : show test cable-diagnostics tdr', 'Outside configuration (type end first); result: show test cable-diagnostics tdr'), true],
        [L('Remettre les compteurs à zéro', 'Reset the counters'), 'clear port counter {p}', L("Hors configuration (taper end avant)", 'Outside configuration (type end first)'), true],
      ]],
      [L('VLAN', 'VLAN'), [
        [L('Créer et nommer un VLAN', 'Create and name a VLAN'), 'configure terminal\nvlan database\nvlan {v}\nvlan {v} name SERVEURS'],
        [L('Supprimer un VLAN', 'Delete a VLAN'), 'configure terminal\nvlan database\nno vlan {v}', CHECK_UNUSED],
      ]],
      [L('Enregistrer et dépanner', 'Save and troubleshoot'), [
        [L('Enregistrer la configuration', 'Save the configuration'), 'copy running-config startup-config', L('Ou write', 'Or write'), true],
        [L('Quitter la configuration', 'Leave configuration'), 'end'],
        [L('Tester une adresse', 'Test an address'), 'ping <adresse IP>'],
      ]],
    ],
  },
  juniper: {
    name: L('Juniper EX (Junos ELS : EX2300, EX3400, EX4100, EX4300, EX4400…)', 'Juniper EX (Junos ELS: EX2300, EX3400, EX4100, EX4300, EX4400…)'),
    format: L('MAC au format 00:11:22:33:44:55 ; les changements ne valent qu’après commit', 'MAC format 00:11:22:33:44:55; changes apply only after commit'),
    sections: [
      [L('Consulter', 'Look'), [
        [L('Version et modèle', 'Version and model'), 'show version\nshow chassis hardware'],
        [L('État de tous les ports', 'State of all ports'), 'show interfaces terse'],
        [L("Détail d'un port (état, vitesse, erreurs)", 'Port detail (state, speed, errors)'), 'show interfaces {p} extensive', null, true],
        [L("Configuration d'un port", 'Port configuration'), 'show configuration interfaces {p}', null, true],
        [L('Adresses MAC vues sur un port', 'MAC addresses seen on a port'), 'show ethernet-switching table interface {p}', null, true],
        [L('Retrouver une adresse MAC', 'Find a MAC address'), 'show ethernet-switching table | match 00:11:22:33:44:55'],
        [L('Retrouver une adresse IP (table ARP, si le switch route)', 'Find an IP address (ARP table, if the switch routes)'), 'show arp no-resolve | match <adresse IP>'],
        [L('Voisins LLDP', 'LLDP neighbours'), 'show lldp neighbors'],
        [L('VLAN existants', 'Existing VLANs'), 'show vlans'],
        [L("PoE d'un port", 'PoE of a port'), 'show poe interface {p}', L('Modèles PoE seulement', 'PoE models only'), true],
        [L('Module optique (SFP) : puissance', 'Optical module (SFP): power'), 'show interfaces diagnostics optics {p}', L('Sur un port SFP / SFP+', 'On an SFP / SFP+ port')],
        [L('Journal', 'Log'), 'show log messages | last 50'],
        [L('Virtual Chassis (membres, maître)', 'Virtual Chassis (members, master)'), 'show virtual-chassis'],
        [L('Spanning-tree', 'Spanning-tree'), 'show spanning-tree interface'],
        [L('Charge processeur et mémoire', 'Processor and memory load'), 'show chassis routing-engine'],
      ]],
      [L('Gérer un port (configure, puis commit)', 'Manage a port (configure, then commit)'), [
        [L('Passer en configuration', 'Enter configuration'), 'configure', null, true],
        [L('Désactiver le port', 'Disable the port'), 'set interfaces {p} disable', null, true],
        [L('Réactiver le port', 'Enable the port'), 'delete interfaces {p} disable', null, true],
        [L('Changer la description', 'Change the description'), 'set interfaces {p} description "Bureau 12"', null, true],
        [L('Changer la vitesse (exemple : 100 Mb/s)', 'Change the speed (example: 100 Mb/s)'), 'set interfaces {p} speed 100m',
          L('Anciens EX (sans ELS) : set interfaces {p} ether-options speed 100m', 'Older EX (no ELS): set interfaces {p} ether-options speed 100m'), true],
        [L('Revenir à la vitesse automatique', 'Back to automatic speed'), 'delete interfaces {p} speed', null, true],
        [L('Port de poste dans un VLAN', 'Desk port in a VLAN'), 'set interfaces {p} unit 0 family ethernet-switching interface-mode access vlan members {v}', null, true],
        [L('Ajouter un VLAN à une liaison (tagué)', 'Add a VLAN to a link (tagged)'), 'set interfaces {p} unit 0 family ethernet-switching interface-mode trunk vlan members {v}'],
        [L("Retirer un VLAN d'une liaison", 'Remove a VLAN from a link'), 'delete interfaces {p} unit 0 family ethernet-switching vlan members {v}'],
        [L('Couper puis remettre le PoE (redémarrer un téléphone, une borne)', 'Turn PoE off and on (restart a phone, an access point)'), 'set poe interface {p} disable\ncommit\ndelete poe interface {p} disable\ncommit', null, true],
        [L('Tester le câble cuivre', 'Test the copper cable'), 'request diagnostics tdr start interface {p}',
          L('Hors configuration ; résultat : show diagnostics tdr interface {p} ; selon modèle', 'Outside configuration; result: show diagnostics tdr interface {p}; depending on model'), true],
        [L('Remettre les compteurs à zéro', 'Reset the counters'), 'clear interfaces statistics {p}', L('Hors configuration', 'Outside configuration'), true],
      ]],
      [L('VLAN', 'VLAN'), [
        [L('Créer et nommer un VLAN', 'Create and name a VLAN'), 'set vlans SERVEURS vlan-id {v}'],
        [L('Supprimer un VLAN', 'Delete a VLAN'), 'delete vlans SERVEURS', CHECK_UNUSED],
      ]],
      [L('Enregistrer et dépanner', 'Save and troubleshoot'), [
        [L('Enregistrer (appliquer) la configuration', 'Save (apply) the configuration'), 'commit',
          L('commit check pour vérifier avant ; rollback 1 puis commit pour annuler', 'commit check to verify first; rollback 1 then commit to undo'), true],
        [L('Quitter la configuration', 'Leave configuration'), 'exit'],
        [L('Tester une adresse', 'Test an address'), 'ping <adresse IP> count 4'],
      ]],
    ],
  },
  ruckus: {
    name: L('Ruckus ICX / Brocade FastIron (ICX 7150, 7250, 7450, 7550, 7650, 7850, 8200…)', 'Ruckus ICX / Brocade FastIron (ICX 7150, 7250, 7450, 7550, 7650, 7850, 8200…)'),
    format: L('MAC au format 0011.2233.4455 ; ports « 1/1/5 » (unité/module/port)', 'MAC format 0011.2233.4455; ports “1/1/5” (unit/module/port)'),
    sections: [
      [L('Consulter', 'Look'), [
        [L('Version, modèle, temps de fonctionnement', 'Version, model, uptime'), 'show version'],
        [L('État de tous les ports', 'State of all ports'), 'show interfaces brief'],
        [L("Détail d'un port (état, vitesse, erreurs)", 'Port detail (state, speed, errors)'), 'show interfaces ethernet {p}', null, true],
        [L("Configuration d'un port", 'Port configuration'), 'show running-config interface ethernet {p}', null, true],
        [L('Adresses MAC vues sur un port', 'MAC addresses seen on a port'), 'show mac-address ethernet {p}', null, true],
        [L('Retrouver une adresse MAC', 'Find a MAC address'), 'show mac-address 0011.2233.4455'],
        [L('Retrouver une adresse IP (table ARP, si le switch route)', 'Find an IP address (ARP table, if the switch routes)'), 'show arp | include <adresse IP>'],
        [L('Voisins LLDP', 'LLDP neighbours'), 'show lldp neighbors'],
        [L('VLAN existants', 'Existing VLANs'), 'show vlan brief'],
        [L("Ports d'un VLAN", 'Ports of a VLAN'), 'show vlan {v}'],
        [L("PoE d'un port", 'PoE of a port'), 'show inline power {p}', L('Modèles PoE seulement', 'PoE models only'), true],
        [L('Module optique (SFP) : type et puissance', 'Optical module (SFP): type and power'), 'show optic {p}', L('Sur un port SFP / SFP+', 'On an SFP / SFP+ port')],
        [L('Journal', 'Log'), 'show logging'],
        [L('Pile (membres, maître)', 'Stack (members, master)'), 'show stack'],
        [L('Charge processeur et mémoire', 'Processor and memory load'), 'show cpu-utilization\nshow memory'],
      ]],
      [L('Gérer un port (configure terminal, puis interface ethernet)', 'Manage a port (configure terminal, then interface ethernet)'), [
        [L('Entrer dans un port', 'Enter a port'), 'configure terminal\ninterface ethernet {p}', null, true],
        [L('Désactiver le port', 'Disable the port'), 'disable', IN_INTERFACE, true],
        [L('Réactiver le port', 'Enable the port'), 'enable', IN_INTERFACE, true],
        [L('Changer la description', 'Change the description'), 'port-name "Bureau 12"', IN_INTERFACE, true],
        [L('Changer la vitesse (exemple : 100 Mb/s, duplex intégral)', 'Change the speed (example: 100 Mb/s, full duplex)'), 'speed-duplex 100-full', SPEED_NOTE, true],
        [L('Revenir à la vitesse automatique', 'Back to automatic speed'), 'speed-duplex auto', IN_INTERFACE, true],
        [L('Port de poste dans un VLAN', 'Desk port in a VLAN'), 'vlan {v}\nuntagged ethernet {p}',
          L('Hors interface (configure terminal) ; le port quitte le VLAN par défaut', 'Outside the interface (configure terminal); the port leaves the default VLAN'), true],
        [L('Ajouter un VLAN à une liaison (tagué)', 'Add a VLAN to a link (tagged)'), 'vlan {v}\ntagged ethernet {p}'],
        [L("Retirer un VLAN d'une liaison", 'Remove a VLAN from a link'), 'vlan {v}\nno tagged ethernet {p}'],
        [L('Couper puis remettre le PoE (redémarrer un téléphone, une borne)', 'Turn PoE off and on (restart a phone, an access point)'), 'no inline power\ninline power', BETWEEN, true],
        [L('Tester le câble cuivre', 'Test the copper cable'), 'phy cable-diag tdr {p}',
          L('Hors configuration ; résultat : show cable-diagnostics tdr {p}', 'Outside configuration; result: show cable-diagnostics tdr {p}'), true],
        [L('Remettre les compteurs à zéro', 'Reset the counters'), 'clear statistics ethernet {p}', L('Hors configuration', 'Outside configuration'), true],
      ]],
      [L('VLAN', 'VLAN'), [
        [L('Créer et nommer un VLAN', 'Create and name a VLAN'), 'configure terminal\nvlan {v} name SERVEURS by port'],
        [L('Supprimer un VLAN', 'Delete a VLAN'), 'configure terminal\nno vlan {v}', CHECK_UNUSED],
      ]],
      [L('Enregistrer et dépanner', 'Save and troubleshoot'), [
        [L('Enregistrer la configuration', 'Save the configuration'), 'write memory', null, true],
        [L('Quitter la configuration', 'Leave configuration'), 'end'],
        [L('Tester une adresse', 'Test an address'), 'ping <adresse IP>'],
      ]],
    ],
  },
  huawei: {
    name: L('Huawei VRP (S5700, S5720, S5735, S6720…)', 'Huawei VRP (S5700, S5720, S5735, S6720…)'),
    format: L('MAC au format 0011-2233-4455', 'MAC format 0011-2233-4455'),
    sections: [
      [L('Consulter', 'Look'), [
        [L('Version, modèle, temps de fonctionnement', 'Version, model, uptime'), 'display version'],
        [L('État de tous les ports', 'State of all ports'), 'display interface brief'],
        [L("Détail d'un port (état, vitesse, erreurs)", 'Port detail (state, speed, errors)'), 'display interface {p}', null, true],
        [L("Configuration d'un port", 'Port configuration'), 'display current-configuration interface {p}', null, true],
        [L('Adresses MAC vues sur un port', 'MAC addresses seen on a port'), 'display mac-address interface {p}', null, true],
        [L('Retrouver une adresse MAC', 'Find a MAC address'), 'display mac-address 0011-2233-4455'],
        [L('Retrouver une adresse IP (table ARP, si le switch route)', 'Find an IP address (ARP table, if the switch routes)'), 'display arp | include <adresse IP>'],
        [L('Voisins LLDP', 'LLDP neighbours'), 'display lldp neighbor brief'],
        [L('VLAN existants', 'Existing VLANs'), 'display vlan'],
        [L("Ports d'un VLAN", 'Ports of a VLAN'), 'display vlan {v}'],
        [L("PoE d'un port", 'PoE of a port'), 'display poe power interface {p}', L('Modèles PoE seulement', 'PoE models only'), true],
        [L('Module optique (SFP) : type et puissance', 'Optical module (SFP): type and power'), 'display transceiver interface {p} verbose', L('Sur un port SFP / SFP+', 'On an SFP / SFP+ port')],
        [L('Journal', 'Log'), 'display logbuffer'],
        [L('Pile (membres, maître)', 'Stack (members, master)'), 'display stack'],
        [L('Spanning-tree (ports bloqués)', 'Spanning-tree (blocked ports)'), 'display stp brief'],
        [L('Charge processeur et mémoire', 'Processor and memory load'), 'display cpu-usage\ndisplay memory-usage'],
      ]],
      [L('Gérer un port (system-view, puis interface)', 'Manage a port (system-view, then interface)'), [
        [L('Entrer dans un port', 'Enter a port'), 'system-view\ninterface {p}', null, true],
        [L('Désactiver le port', 'Disable the port'), 'shutdown', IN_INTERFACE, true],
        [L('Réactiver le port', 'Enable the port'), 'undo shutdown', IN_INTERFACE, true],
        [L('Changer la description', 'Change the description'), 'description Bureau 12', null, true],
        [L('Changer la vitesse (exemple : 100 Mb/s, duplex intégral)', 'Change the speed (example: 100 Mb/s, full duplex)'), 'undo negotiation auto\nspeed 100\nduplex full', SPEED_NOTE, true],
        [L('Revenir à la vitesse automatique', 'Back to automatic speed'), 'negotiation auto', IN_INTERFACE, true],
        [L('Port de poste dans un VLAN', 'Desk port in a VLAN'), 'port link-type access\nport default vlan {v}', null, true],
        [L('Ajouter un VLAN à une liaison (tagué)', 'Add a VLAN to a link (tagged)'), 'port link-type trunk\nport trunk allow-pass vlan {v}'],
        [L("Retirer un VLAN d'une liaison", 'Remove a VLAN from a link'), 'undo port trunk allow-pass vlan {v}'],
        [L('Couper puis remettre le PoE (redémarrer un téléphone, une borne)', 'Turn PoE off and on (restart a phone, an access point)'), 'undo poe enable\npoe enable', BETWEEN, true],
        [L('Tester le câble cuivre', 'Test the copper cable'), 'virtual-cable-test', L("Dans l'interface ; coupe brièvement le lien", 'Inside the interface; drops the link briefly'), true],
        [L('Remettre les compteurs à zéro', 'Reset the counters'), 'reset counters interface {p}', L('Hors system-view (taper return avant)', 'Outside system-view (type return first)'), true],
      ]],
      [L('VLAN', 'VLAN'), [
        [L('Créer et nommer un VLAN', 'Create and name a VLAN'), 'system-view\nvlan {v}\ndescription SERVEURS'],
        [L('Supprimer un VLAN', 'Delete a VLAN'), 'system-view\nundo vlan {v}', CHECK_UNUSED],
      ]],
      [L('Enregistrer et dépanner', 'Save and troubleshoot'), [
        [L('Enregistrer la configuration', 'Save the configuration'), 'save', L('Puis Y', 'Then Y'), true],
        [L('Revenir au mode utilisateur', 'Back to user mode'), 'return'],
        [L('Tester une adresse', 'Test an address'), 'ping <adresse IP>'],
      ]],
    ],
  },
};

// Lines repeated in the port sheet, as in 2.10.1 (the French label is the reference).
const SHEET_LINES = /^(Détail|Adresses MAC vues|Entrer dans un port|Passer en configuration|Désactiver|Réactiver|Changer la vitesse|Revenir à la vitesse|Port de poste|Ajouter un port|Couper puis|Tester le câble|Enregistrer)/;

const say = (pair) => (pair ? pair[language() === 'fr' ? 0 : 1] : '');

// LibreNMS OS -> command family, first match wins (resources/definitions/os_detection of LibreNMS).
const OS_FAMILIES = [
  [/comware/, 'comware'],
  [/aoscx|arubaos-cx/, 'aoscx'],
  [/procurve|arubaos/, 'procurve'],
  [/^(ios|iosxe|nxos|ciscosb)$/, 'cisco'],
  [/^xos$/, 'extreme'],
  [/^voss$/, 'voss'],
  [/^boss$/, 'boss'],
  [/^netgear$/, 'netgear'],
  [/^powerconnect$/, 'dell'],
  [/^dell-os10$/, 'dellos10'],
  [/^edgeswitch$/, 'ubiquiti'],
  [/^awplus$/, 'allied'],
  [/^junos$/, 'juniper'],
  [/^(ironware|fastiron|icx)$/, 'ruckus'],
  [/^(vrp|yunshan)$/, 'huawei'],
];

// Family of a switch from its LibreNMS OS; '' when the page has no command reference for it (1920: web interface only).
export function family(device) {
  const os = (device.os || '').toLowerCase();
  const model = (device.model || '').toLowerCase();
  if (os === 'dnos') return /^(dell )?(emc )?(networking )?n\d{4}/.test(model) ? 'dell' : '';  // N-Series, not the S-Series of Force10
  if (/\b1920\b/.test(model) && !/1920s/.test(model)) return '';
  for (const [rx, name] of OS_FAMILIES) if (rx.test(os)) return name;
  return device.family === 'procurve' ? 'procurve' : '';
}

// Where the changes of the spanning tree come from, per family. What « received » and « detected » look like is in the note.
// Some brands only give a number of changes, not the port: the log then shows the port that goes down and up.
const RECEIVED = L('Regardez le port au plus grand nombre reçu : il mène vers la cause', 'Look at the port with the highest number received: it leads to the cause');
const FLAPS = L('Journal (ports qui tombent et reviennent)', 'Log (ports that go down and up)');
const NO_PORT = L("Le port n'est pas donné : cherchez dans le journal celui qui tombe et revient à la même heure", 'The port is not given: look in the log for the one that goes down and up at the same time');
const COUNT = L('Nombre de changements et heure du dernier', 'Number of changes and time of the last one');
const FASTPATH_TREE = [[COUNT, 'show spanning-tree', NO_PORT], [FLAPS, 'show logging buffered']];
const TREE_LINES = {
  extreme: [
    [L('Domaines spanning tree du switch', 'Spanning tree domains of the switch'), 'show stpd'],
    [L('Dernier changement : nombre, heure et port', 'Last change: number, time and port'), 'show stpd s0', L('« last received on Port » : continuer derrière ce port ; « initiated locally on Port » : parti de ce port. s0 = domaine par défaut', '« last received on Port »: go on behind this port; « initiated locally on Port »: started on this port. s0 = default domain')],
    [FLAPS, 'show log'],
  ],
  voss: [[COUNT, 'show spanning-tree mstp statistics', NO_PORT], [FLAPS, 'show logging file tail']],
  boss: [[COUNT, 'show spanning-tree mstp statistics', L('En mode RSTP : show spanning-tree rstp statistics', 'In RSTP mode: show spanning-tree rstp statistics')], [FLAPS, 'show logging sort-reverse']],
  netgear: FASTPATH_TREE,
  ubiquiti: FASTPATH_TREE,
  dell: [[COUNT, 'show spanning-tree', NO_PORT], [FLAPS, 'show logging']],
  dellos10: [[COUNT, 'show spanning-tree active', NO_PORT], [FLAPS, 'show logging log-file']],
  allied: [[L('État du spanning tree', 'State of the spanning tree'), 'show spanning-tree', NO_PORT], [FLAPS, 'show log tail']],
  ruckus: [[L('Détail par port (RSTP)', 'Detail per port (RSTP)'), 'show 802-1w detail', L('En spanning tree classique : show span detail', 'In classic spanning tree: show span detail')], [FLAPS, 'show logging']],
  huawei: [[L('Derniers changements', 'Last changes'), 'display stp topology-change'], [L('Changements reçus par port', 'Changes received per port'), 'display stp tc-bpdu statistics', RECEIVED], [FLAPS, 'display logbuffer']],
  comware: [
    [L('Changements reçus par port', 'Changes received per port'), 'display stp tc', RECEIVED],
    [L('Journal des changements', 'Log of the changes'), 'display logbuffer reverse | include TC', L('« notified » : reçu par ce port, continuer derrière lui ; « detected » : parti de ce port', '« notified »: received by this port, go on behind it; « detected »: started on this port')],
  ],
  aoscx: [
    [L('Journal des changements', 'Log of the changes'), 'show logging -r -c mstp', L('« received on port » : continuer derrière ce port ; « generated on port » : parti de ce port', '« received on port »: go on behind this port; « generated on port »: started on this port')],
    [L('Changements reçus par port', 'Changes received per port'), 'show spanning-tree', L('Colonne TCN-Rx', 'Column TCN-Rx')],
  ],
  procurve: [
    [L('Derniers changements reçus', 'Last changes received'), 'show spanning-tree topo-change-history received', L('Port, adresse et heure ; selon modèle et version', 'Port, address and time; depending on model and version')],
    [FLAPS, 'show logging -r'],
  ],
  cisco: [
    [L('Dernier changement : nombre, heure et port', 'Last change: number, time and port'), 'show spanning-tree detail | include ieee|occurr|from|is exec', L('« from » : port par lequel il est arrivé', '« from »: port it came by')],
    [FLAPS, 'show logging'],
  ],
  juniper: [
    [L('Dernier changement : nombre, heure et port', 'Last change: number, time and port'), 'show spanning-tree bridge', L('« Topology change initiator » et « last recvd. from »', '« Topology change initiator » and « last recvd. from »')],
    [FLAPS, 'show log messages | last 50'],
  ],
};

export const familyName = (name) => say(FAMILIES[name].name);

export function treeCommands(name) {
  return TREE_LINES[name].map((l) => line(l));
}

// « Santé du réseau »: one command that only reads, for its first step.
const LOOK = { stp: /spanning|\bstp\b/, log: /logbuffer|logging|show log/, lldp: /lldp/ };
export function lookCommand(name, kind, port) {
  const found = FAMILIES[name].sections[0][1].find(([label, command]) => (kind === 'port' ? label[0].startsWith("Détail d'un port") : LOOK[kind].test(command)));
  return found ? fill(found[1], port) : '';
}
export const treeCommand = (name) => TREE_LINES[name][name === 'aoscx' ? 1 : 0][1];

const fill = (command, port, vlan) => command.replaceAll('{p}', port || '<port>').replaceAll('{v}', String(vlan || 30));

function line([label, command, note], port, vlan) {
  const text = fill(command, port, vlan);
  return html`<div class="cmd-line"><span>${say(label)}${note ? html`<small>${fill(say(note), port, vlan)}</small>` : ''}</span>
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
    .filter((l) => l[3] || /version|brief|status|terse|no-refresh|lldp|logbuffer|logging|show log|mac-address 0|address 0|fdb 0|table \| match|mac-addr-table 0/.test(l[1]));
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

// Also used by the terminal of « Maintenance LibreNMS ».
export async function copy(text, button) {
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
    // a click beside the window closes it; not a text selection that starts inside and ends outside
    let pressedBeside = false;
    dialog.addEventListener('pointerdown', (event) => { pressedBeside = event.target === dialog; });
    dialog.addEventListener('click', (event) => { if (pressedBeside && event.target === dialog) dialog.close(); });
  }
  render(dialog, html`<form method="dialog">
    <div class="dialog-head"><h2>${t('commands.title', { name: switchName })}</h2><button class="dialog-close" value="close" title="${t('common.close')}" aria-label="${t('common.close')}">${icon('close', 18)}</button></div>
    <p class="dialog-note" id="commands-intro"></p>
    <div class="cmd-tools"><div class="field">${icon('search', 14)}<input type="search" id="commands-filter" placeholder="${t('commands.filter')}" aria-label="${t('commands.filter')}" autocomplete="off"></div>
      <select id="commands-family" class="dialog-select">${Object.entries(FAMILIES).map(([k, f]) => html`<option value="${k}"${k === name ? ' selected' : ''}>${say(f.name).split(' (')[0]}</option>`)}</select></div>
    <div id="commands-body" tabindex="0"></div></form>`);
  const select = dialog.querySelector('#commands-family');
  const filter = dialog.querySelector('#commands-filter');
  const update = () => {
    const f = FAMILIES[select.value];
    dialog.querySelector('#commands-intro').textContent = t('commands.intro', { family: say(f.name), format: say(f.format), port: port ? t('commands.the_port', { port }) : t('commands.a_port'), vlan: vlan || 30 });
    render(dialog.querySelector('#commands-body'), body(select.value, port, vlan, filter.value));
  };
  select.addEventListener('change', update);
  filter.addEventListener('input', update);
  filter.addEventListener('keydown', (event) => { if (event.key === 'Enter') event.preventDefault(); });   // Enter would send the form: the window would close
  update();
  dialog.showModal();
  dialog.querySelector('#commands-body').scrollTop = 0;
  filter.focus();
}
