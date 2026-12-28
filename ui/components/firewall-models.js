// firewall-models.js - catalogue of the firewalls LibrePulse can draw (chassis.js), and what is known of each socket.
// micasama - GPL-3.0-or-later
//
// A model: { id, brand, name, match (what LibreNMS calls it), form (1u | 2u | desktop | din | rugged), front, rear,
// ifs (interface name of each numbered socket, in the order of the box; '|' between two possible names; absent: the
// interfaces follow the order of the sockets), note (key of firewalls.note.*), pixels w and h when not a rack }.
// Two models sold in the same box share one entry.
//
// Sources, by brand (number and kind of ports, side, order). Fortinet, Palo Alto, Sophos and OPNsense give the list of
// the ports, not their exact place: the drawing says so (firewalls.source.*).
//   stormshield  installation guide of the SN range v5, documentation.stormshield.eu
//   fortinet     FortiGate data sheets, « Hardware / Interfaces », www.fortinet.com/resources/data-sheets
//   paloalto     hardware references, « Front Panel » and « Back Panel », docs.paloaltonetworks.com/hardware
//   sophos       operating instructions of the XGS series, docs.sophos.com/nsg/hardware, and XGS technical specifications
//   pfsense      Netgate manuals, « Input and Output Ports », docs.netgate.com/pfsense/en/latest/solutions
//   opnsense     product pages and data sheets of Deciso, shop.opnsense.com and www.deciso.com

import { chassis, socketKinds } from './chassis.js';
import { t } from '../core/i18n.js';
import { speed } from '../core/format.js';

const range = (prefix, from, to) => Array.from({ length: to - from + 1 }, (_, i) => `${prefix}${from + i}`);
const numbers = (from, to) => range('', from, to);

const LEDS2 = ['Online', 'Status', 'Pwr 1', 'Pwr 2'];
const LEDS1 = ['Online', 'Status', 'Power'];
const PLAIN_REAR = [['ground'], ['grille', 300], ['right'], ['psu', 2, { narrow: true }]];
const STORMSHIELD = [
  { id: 'sn160', name: 'SN160 / SN160W', match: /^SN160W?\b/, form: 'desktop', w: 420, note: 'wifi',
    front: [['logo'], ['gap', 30], ['leds', LEDS1]],
    rear: [['antenna'], ['sd'], ['power'], ['usbc', 'console'], ['usb', 2], ['button', 'default'], ['gap', 8], ['rj45', 5, { names: ['OUT', 'IN'] }], ['antenna']] },
  { id: 'sn210', name: 'SN210 / SN210W', match: /^SN210W?\b/, form: 'desktop', w: 520, note: 'wifi',
    front: [['logo'], ['gap', 40], ['leds', LEDS1]],
    rear: [['antenna'], ['sd'], ['power'], ['usbc', 'console'], ['usb', 2], ['button', 'default'], ['gap', 8], ['rj45', 8, { names: ['OUT', 'IN', '3', '4', '5', '6', '7', 'DMZ'] }], ['antenna']] },
  { id: 'sn310', name: 'SN310', match: /^SN310\b/, form: 'desktop', w: 520,
    front: [['logo'], ['gap', 40], ['leds', LEDS1]],
    rear: [['sd'], ['power'], ['usbc', 'console'], ['usb', 2], ['button', 'default'], ['gap', 8], ['rj45', 8, { names: ['OUT', 'IN', ...range('DMZ', 1, 6)] }]] },
  { id: 'snxs170', name: 'SN-XS-Series-170 / SNi10', match: /^(SN-?XS\S*170|SNi10)\b/i, form: 'desktop', w: 440, note: 'license',
    front: [['logo'], ['gap', 30], ['leds', LEDS1]],
    rear: [['terminal', 2], ['button', 'default'], ['usb', 1], ['usbc', 'console'], ['sd', 'µSD'], ['gap', 6], ['rj45', 4, { names: ['OUT', 'IN'] }], ['ground']] },
  { id: 'sns220', name: 'SN-S-Series-220 / 320', match: /^SN-?S-?\S*[23]20\b/i, form: 'desktop', w: 620, note: 'license',
    front: [['logo'], ['leds', LEDS2], ['sd'], ['usbc', 'console'], ['usb', 2], ['button', 'default'], ['gap', 6], ['rj45', 8, { names: ['OUT', 'IN'] }]],
    rear: [['grille', 300], ['right'], ['power', 'PWR 1'], ['power', 'PWR 2'], ['ground']] },
  { id: 'sn510', name: 'SN510', match: /^SN510\b/, form: '1u', note: 'previous',
    front: [['logo'], ['leds', LEDS1], ['button', 'default'], ['console'], ['usb', 2], ['button', 'reset'], ['gap', 30], ['rj45', 12, { rows: 2, names: ['OUT', 'IN'] }]],
    rear: [['grille', 360], ['right'], ['power'], ['switch']] },
  { id: 'sn710', name: 'SN710', match: /^SN710\b/, form: '1u', note: 'previous',
    front: [['logo'], ['leds', LEDS1], ['button', 'default'], ['console'], ['usb', 2], ['button', 'reset'], ['gap', 20], ['rj45', 8, { rows: 2, names: ['OUT', 'IN'] }], ['gap', 14], ['bays', 1]],
    rear: [['grille', 360], ['right'], ['power'], ['switch']] },
  { id: 'sn910', name: 'SN910', match: /^SN910\b/, form: '1u', note: 'previous',
    front: [['logo'], ['lcd'], ['leds', ['Power', 'SSD']], ['button', 'default'], ['console'], ['usb', 2], ['button', 'reset'], ['gap', 10], ['rj45', 8, { rows: 2, names: ['OUT', 'IN'] }], ['cages', 2], ['gap', 8], ['bays', 1]],
    rear: [['grille', 300], ['right'], ['vga'], ['usb', 1], ['gap', 30], ['power'], ['switch']] },
  { id: 'snm520', name: 'SN-M-Series-520', match: /^SN-?M\S*520\b/i, form: '1u',
    front: [['logo'], ['leds', LEDS2], ['usbc', 'console'], ['console'], ['usb', 2], ['button', 'default'], ['button', 'reset'], ['gap', 8], ['rj45', 8, { rows: 2, names: ['OUT', 'IN'] }], ['cages', 2], ['gap', 8], ['bays', 1]],
    rear: PLAIN_REAR },
  { id: 'snm720', name: 'SN-M-Series-720 / 920', match: /^SN-?M\S*[79]20\b/i, form: '1u', note: 'license',
    front: [['logo'], ['leds', LEDS2], ['usbc', 'console'], ['console'], ['usb', 2], ['button', 'default'], ['button', 'reset'], ['gap', 8], ['rj45', 8, { rows: 2, names: ['OUT', 'IN'] }], ['cages', 2, { kind: 'sfp+' }], ['gap', 8], ['bays', 1]],
    rear: PLAIN_REAR },
  { id: 'sn1100', name: 'SN1100', match: /^SN1100\b/, form: '1u', note: 'option_psu',
    front: [['logo'], ['leds', LEDS1], ['usbc', 'console'], ['console'], ['usb', 2], ['button', 'reset'], ['button', 'default'], ['gap', 6], ['rj45', 8, { rows: 2, names: ['OUT', 'IN'] }], ['cages', 2, { kind: 'sfp+' }], ['gap', 6], ['bays', 2]],
    rear: [['hdmi'], ['usb', 1], ['switch'], ['gap', 30], ['grille', 160], ['right'], ['button', 'alarm'], ['ground'], ['psu', 2, { free: 1 }]] },
  { id: 'sn2100', name: 'SN2100 / SN3100', match: /^SN[23]100\b/, form: '1u', note: 'sn3100',
    front: [['ssd', 1], ['logo'], ['leds', LEDS1], ['button', 'default'], ['usb', 2], ['console'], ['gap', 6], ['rj45', 2, { names: ['OUT', 'IN'] }], ['gap', 10], ['bays', 3]],
    rear: [['switch'], ['fans', 3], ['button', 'reset'], ['mgmt', ['MGMT1', 'MGMT2']], ['hdmi'], ['button', 'alarm'], ['right'], ['psu', 2]] },
  { id: 'snl2200', name: 'SN-L-Series-2200 / 3200', match: /^SN-?L\S*[23]200\b/i, form: '1u', note: 'license',
    front: [['logo'], ['leds', LEDS2], ['usbc', 'console'], ['console'], ['usb', 2], ['mgmt', ['MGMT1', 'MGMT2']], ['ssd', 2], ['gap', 4], ['rj45', 2, { names: ['OUT', 'IN'] }], ['gap', 8], ['bays', 3]],
    rear: [['ground'], ['switch'], ['usb', 1], ['hdmi'], ['fans', 4], ['right'], ['psu', 2]] },
  { id: 'sn6100', name: 'SN6100', match: /^SN6100\b/, form: '2u', note: 'rear_unknown',
    front: [['ssd', 2, { upright: true }], ['button', 'reset'], ['logo'], ['leds', ['Power', 'Run', 'SSD']], ['usb', 2], ['mgmt', ['MGMT1', 'MGMT2'], { kind: 'sfp' }], ['mgmt', ['IPMI']], ['console'], ['gap', 14], ['bays', 8, { rows: 2 }]],
    rear: [['ground'], ['fans', 4], ['right'], ['psu', 2]] },
  { id: 'snxl5200', name: 'SN-XL-Series-5200 / 6200', match: /^SN-?XL\S*[56]200\b/i, form: '2u', note: 'license',
    front: [['ssd', 2, { upright: true }], ['logo'], ['leds', LEDS2], ['usbc', 'console'], ['console'], ['usb', 2], ['mgmt', ['MGMT1', 'MGMT2']], ['mgmt', ['IPMI']], ['rj45', 2, { names: ['OUT', 'IN'] }], ['gap', 10], ['bays', 8, { rows: 2 }]],
    rear: [['ground'], ['fans', 5], ['usb', 1], ['vga'], ['switch'], ['button', 'alarm'], ['right'], ['psu', 2]] },
  { id: 'sni20', name: 'SNi20', match: /^SNi20\b/i, form: 'din', w: 230, h: 330,
    front: [['terminal', 6], ['leds', ['Power', 'Bypass', 'Run', 'In 1', 'In 2']], ['rj45', 4], ['rj45', 2, { bypass: 2, names: ['BP', 'BP'] }], ['cages', 2], ['console'], ['usb', 2], ['sd'], ['button', 'default'], ['ground']],
    rear: [] },
  { id: 'sni40', name: 'SNi40', match: /^SNi40\b/i, form: 'din', w: 250, h: 340,
    front: [['terminal', 6], ['leds', ['SSD', 'Run', 'Power']], ['rj45', 5, { bypass: 2 }], ['cages', 2], ['console'], ['usb', 2], ['button', 'reset'], ['ground']],
    rear: [] },
  { id: 'sni50', name: 'SNi50', match: /^SNi50\b/i, form: 'din', w: 280, h: 360,
    front: [['terminal', 6], ['leds', ['Online', 'Status', 'In 1', 'In 2', 'BP 1', 'BP 2']], ['rj45', 8, { bypass: 4 }], ['cages', 2, { kind: 'sfp+' }], ['console'], ['usb', 1], ['button', 'default'], ['ground']],
    rear: [] },
  { id: 'snxr1200', name: 'SNxr1200', match: /^SNxr1200\b/i, form: 'rugged', w: 520, h: 200, note: 'rugged',
    front: [['round', ['J1 · 28 V', 'J2 · OUT1, USB, DVI', 'J3 · DMZ2, DMZ3, USB', 'J4 · IN2, DMZ1, GPIO']]], rear: [] },
];

const FORTI_LEDS = ['PWR', 'STA', 'HA'];
const FORTI_FRONT = [['logo'], ['gap', 60], ['leds', FORTI_LEDS]];
const FORTI_REAR = [['ground'], ['grille', 300], ['right'], ['psu', 2, { narrow: true }]];
const PORT_OR_INTERNAL = numbers(1, 6).map((n) => `port${n}|internal${n}`);
const forti = (id, numbersText, more) => ({ id, name: `FortiGate ${numbersText}`, match: new RegExp(`(FG|FGT|FWF|FortiGate|FortiWiFi)[ _-]?(${numbersText.split(' / ').join('|')})\\b`, 'i'), ...more });
const FORTINET = [
  forti('fg40f', '40F', { form: 'desktop', w: 460, front: FORTI_FRONT, ifs: ['wan|wan1', 'a|fortilink', 'lan1|internal1', 'lan2|internal2', 'lan3|internal3'],
    rear: [['power'], ['usb', 1], ['console'], ['gap', 12], ['rj45', 5, { names: ['WAN', 'A', '1', '2', '3'] }]] }),
  forti('fg60f', '60F / 61F', { form: 'desktop', w: 560, front: FORTI_FRONT, ifs: ['wan1', 'wan2', 'dmz', 'a', 'b', ...range('internal', 1, 5)],
    rear: [['power'], ['usb', 1], ['console'], ['gap', 12], ['rj45', 10, { names: ['WAN1', 'WAN2', 'DMZ', 'A', 'B', ...numbers(1, 5)] }]] }),
  forti('fg70f', '70F / 71F', { form: 'desktop', w: 560, front: FORTI_FRONT, ifs: ['wan1', 'wan2', 'dmz', 'a', 'b', ...range('internal', 1, 5)],
    rear: [['power'], ['usb', 1], ['console'], ['gap', 12], ['rj45', 10, { names: ['WAN1', 'WAN2', 'DMZ', 'A', 'B', ...numbers(1, 5)] }]] }),
  forti('fg80f', '80F / 81F', { form: 'desktop', w: 600, note: 'option_psu', front: FORTI_FRONT, ifs: ['wan1', 'wan2', ...PORT_OR_INTERNAL, 'a', 'b'],
    rear: [['power', 'DC 1'], ['power', 'DC 2'], ['usb', 1], ['console'], ['gap', 12], ['combo', 2, { names: ['WAN1', 'WAN2'] }], ['rj45', 8, { names: [...numbers(1, 6), 'A', 'B'] }]] }),
  forti('fg90g', '90G / 91G', { form: 'desktop', w: 600, note: 'option_psu', front: FORTI_FRONT, ifs: ['wan1|x1', 'wan2|x2', ...PORT_OR_INTERNAL, 'a|port7', 'b|port8'],
    rear: [['power', 'DC 1'], ['power', 'DC 2'], ['usb', 1], ['console'], ['gap', 12], ['combo', 2, { names: ['WAN1', 'WAN2'] }], ['rj45', 8, { names: [...numbers(1, 6), 'A', 'B'] }]] }),
  forti('fg100f', '100F / 101F', { form: '1u', rear: FORTI_REAR,
    ifs: ['wan1', 'wan2', ...range('port', 1, 12), 'x1', 'x2', ...range('port', 13, 20)],
    front: [['logo'], ['leds', ['STATUS', 'ALARM', 'HA', 'POWER']], ['usb', 1], ['console'], ['mgmt', ['MGMT', 'DMZ']], ['rj45', 2, { rows: 2, names: ['WAN1', 'WAN2'] }], ['mgmt', ['HA1', 'HA2']],
      ['rj45', 12, { rows: 2, names: numbers(1, 12) }], ['cages', 2, { kind: 'sfp+' }], ['cages', 4], ['combo', 4, { names: numbers(17, 20) }]] }),
  forti('fg120g', '120G / 121G', { form: '1u', rear: FORTI_REAR,
    ifs: [...range('port', 1, 16), 'x1', 'x2', 'x3', 'x4', ...range('port', 17, 24)],
    front: [['logo'], ['leds', ['STATUS', 'ALARM', 'HA', 'POWER']], ['console'], ['mgmt', ['HA', 'MGMT']], ['gap', 8], ['rj45', 16, { rows: 2 }], ['cages', 4, { kind: 'sfp+' }], ['cages', 8]] }),
  forti('fg200f', '200F / 201F', { form: '1u', rear: FORTI_REAR,
    ifs: [...range('port', 1, 16), 'x1', 'x2', 'x3', 'x4', ...range('port', 17, 24)],
    front: [['logo'], ['leds', ['STATUS', 'ALARM', 'HA', 'POWER']], ['usb', 1], ['console'], ['mgmt', ['HA', 'MGMT']], ['gap', 8], ['rj45', 16, { rows: 2 }], ['cages', 4, { kind: 'sfp+' }], ['cages', 8]] }),
  forti('fg400f', '400F / 401F', { form: '1u', rear: FORTI_REAR,
    ifs: [...range('port', 1, 16), ...range('x', 1, 8), ...range('port', 17, 24)],
    front: [['logo'], ['leds', ['STATUS', 'ALARM', 'HA', 'POWER']], ['usb', 1], ['console'], ['mgmt', ['MGMT', 'HA']], ['rj45', 16, { rows: 2 }], ['cages', 8, { kind: 'sfp+' }], ['cages', 8]] }),
  forti('fg900g', '900G / 901G', { form: '1u', rear: FORTI_REAR,
    ifs: [...range('port', 1, 24), ...range('x', 1, 8)],
    front: [['logo'], ['leds', ['STATUS', 'ALARM', 'HA', 'POWER']], ['usb', 1], ['console'], ['mgmt', ['HA', 'MGMT']], ['rj45', 16, { rows: 2 }], ['cages', 8], ['cages', 4, { kind: 'sfp+' }], ['cages', 4, { kind: 'sfp28' }]] }),
  forti('fg1000f', '1000F / 1001F', { form: '2u', rear: FORTI_REAR, ifs: range('port', 1, 34),
    front: [['logo'], ['leds', ['STATUS', 'ALARM', 'HA', 'POWER']], ['usb', 2], ['console'], ['mgmt', ['MGMT', 'HA']], ['rj45', 8, { rows: 2 }], ['cages', 16, { kind: 'sfp+' }], ['cages', 8, { kind: 'sfp28' }], ['cages', 2, { kind: 'qsfp' }]] }),
  forti('fg1800f', '1800F / 1801F', { form: '2u', w: 1010, rear: FORTI_REAR, ifs: range('port', 1, 40),
    front: [['logo'], ['mgmt', ['MGMT1', 'MGMT2']], ['mgmt', ['HA1', 'HA2'], { kind: 'sfp+' }], ['rj45', 16, { rows: 2 }], ['cages', 8], ['cages', 12, { kind: 'sfp28' }], ['cages', 4, { kind: 'qsfp' }]] }),
];

const palo = (count) => range('ethernet1/', 1, count);
const PA_LEDS = ['PWR', 'STS', 'HA', 'ALM'];
const PA_RIGHT = [['mgmt', ['HA1-A', 'HA1-B']], ['mgmt', ['MGT']], ['console'], ['usb', 1], ['usbc', 'µUSB'], ['leds', PA_LEDS]];
const PALOALTO = [
  { id: 'pa220', name: 'PA-220', match: /^PA-?220\b/i, form: 'desktop', w: 700, ifs: palo(8), note: 'previous',
    front: [['logo'], ['rj45', 8], ['mgmt', ['MGT']], ['console'], ['usbc', 'µUSB'], ['usb', 1], ['leds', PA_LEDS]],
    rear: [['ground'], ['grille', 300], ['right'], ['power', 'PWR 1'], ['power', 'PWR 2']] },
  { id: 'pa410', name: 'PA-410', match: /^PA-?410\b/i, form: 'desktop', w: 640, ifs: palo(7),
    front: [['logo'], ['leds', ['PWR', 'STS', 'HA']], ['console'], ['usb', 2], ['mgmt', ['MGT']], ['rj45', 7]],
    rear: [['ground'], ['grille', 300], ['right'], ['power']] },
  { id: 'pa440', name: 'PA-440 / 450 / 460', match: /^PA-?4[456]0\b/i, form: 'desktop', w: 720, ifs: palo(8),
    front: [['logo'], ['rj45', 8], ['mgmt', ['MGT']], ['usbc', 'µUSB'], ['console'], ['usb', 2], ['leds', PA_LEDS]],
    rear: [['ground'], ['grille', 300], ['right'], ['power', 'PWR 1'], ['power', 'PWR 2']] },
  { id: 'pa820', name: 'PA-820 / 850', match: /^PA-?8[25]0\b/i, form: '1u', ifs: palo(12), note: 'pa850',
    front: [['logo'], ['rj45', 4, { rows: 2 }], ['cages', 4], ['cages', 4, { kind: 'sfp+' }], ['mgmt', ['HA1', 'HA2']], ['mgmt', ['MGT']], ['console'], ['usb', 1], ['usbc', 'µUSB'], ['leds', PA_LEDS]],
    rear: [['psu', 2, { free: 1 }], ['ground'], ['fans', 4]] },
  { id: 'pa1410', name: 'PA-1410 / 1420', match: /^PA-?14[12]0\b/i, form: '1u', ifs: palo(22),
    front: [['logo'], ['rj45', 12, { rows: 2 }], ['cages', 6], ['cages', 4, { kind: 'sfp+' }], ['mgmt', ['HSCI'], { kind: 'sfp+' }], ...PA_RIGHT], rear: PLAIN_REAR },
  { id: 'pa3220', name: 'PA-3220 / 3250', match: /^PA-?32[25]0\b/i, form: '2u', ifs: palo(20), note: 'previous',
    front: [['logo'], ['rj45', 12, { rows: 2 }], ['cages', 4], ['cages', 4, { kind: 'sfp+' }], ['mgmt', ['HSCI'], { kind: 'sfp+' }], ...PA_RIGHT], rear: [['ground'], ['fans', 3], ['right'], ['psu', 2]] },
  { id: 'pa3260', name: 'PA-3260', match: /^PA-?3260\b/i, form: '2u', ifs: palo(24), note: 'previous',
    front: [['logo'], ['rj45', 12, { rows: 2 }], ['cages', 8, { kind: 'sfp+' }], ['cages', 4, { kind: 'qsfp' }], ['mgmt', ['HSCI'], { kind: 'sfp+' }], ...PA_RIGHT], rear: [['ground'], ['fans', 3], ['right'], ['psu', 2]] },
  { id: 'pa3410', name: 'PA-3410 / 3420', match: /^PA-?34[12]0\b/i, form: '1u', ifs: palo(26),
    front: [['logo'], ['rj45', 12, { rows: 2 }], ['cages', 10, { kind: 'sfp+' }], ['cages', 4, { kind: 'sfp28' }], ['mgmt', ['HSCI'], { kind: 'sfp+' }], ...PA_RIGHT], rear: PLAIN_REAR },
  { id: 'pa3430', name: 'PA-3430 / 3440', match: /^PA-?34[34]0\b/i, form: '1u', ifs: [...palo(26), 'ethernet1/35', 'ethernet1/36'],
    front: [['logo'], ['rj45', 12, { rows: 2 }], ['cages', 10, { kind: 'sfp+' }], ['cages', 4, { kind: 'sfp28' }], ['cages', 2, { kind: 'qsfp' }], ['mgmt', ['HSCI'], { kind: 'sfp+' }], ...PA_RIGHT], rear: PLAIN_REAR },
  { id: 'pa5410', name: 'PA-5410…5445', match: /^PA-?54(10|20|30|40|45)\b/i, form: '2u', ifs: [...palo(24), ...range('ethernet1/', 41, 44)],
    front: [['logo'], ['rj45', 8, { rows: 2 }], ['cages', 12, { kind: 'sfp+' }], ['cages', 4, { kind: 'sfp28' }], ['cages', 4, { kind: 'qsfp' }], ['mgmt', ['HSCI'], { kind: 'qsfp' }], ['mgmt', ['HA1-A', 'HA1-B'], { kind: 'sfp+' }], ['mgmt', ['MGT'], { kind: 'sfp+' }], ['console'], ['usb', 1], ['leds', PA_LEDS]],
    rear: [['ground'], ['fans', 4], ['right'], ['psu', 2]] },
];

const XGS_LEDS = ['Storage', 'Status', 'Pwr 1', 'Pwr 2'];
const XGS_FRONT = [['logo'], ['gap', 20], ['leds', XGS_LEDS], ['usbc', 'COM'], ['usb', 1]];
const XGS_REAR = [['power', 'DC 1'], ['power', 'DC 2'], ['console'], ['usb', 1], ['button', 'reset'], ['gap', 8]];
const xgsPorts = (copper, fibre) => [...range('Port', 1, copper), ...range('PortF', 1, fibre)];
const xgs = (id, name, more) => ({ id, name: `XGS ${name}`, match: new RegExp(`XGS[ -]?(${name.split(' / ').join('|')})W?\\b`, 'i'), ...more });
const XGS_RACK_REAR = [['ground'], ['grille', 320], ['usb', 1], ['right'], ['psu', 1], ['switch']];
const SOPHOS = [
  xgs('xgs87', '87', { form: 'desktop', w: 560, ifs: xgsPorts(4, 1), note: 'wifi', front: XGS_FRONT, rear: [...XGS_REAR, ['rj45', 4], ['cages', 1]] }),
  xgs('xgs107', '107', { form: 'desktop', w: 660, ifs: xgsPorts(8, 1), note: 'wifi', front: XGS_FRONT, rear: [...XGS_REAR, ['rj45', 8], ['cages', 1]] }),
  xgs('xgs116', '116', { form: 'desktop', w: 760, ifs: xgsPorts(8, 1), note: 'xgs_bay', front: XGS_FRONT, rear: [...XGS_REAR, ['rj45', 8], ['cages', 1], ['bays', 1, { radio: true }]] }),
  xgs('xgs126', '126 / 136', { form: 'desktop', w: 760, ifs: xgsPorts(12, 2), note: 'xgs_bay', front: XGS_FRONT, rear: [...XGS_REAR, ['rj45', 12, { rows: 2 }], ['cages', 2], ['bays', 1, { radio: true }]] }),
  xgs('xgs88', '88', { form: 'desktop', w: 520, ifs: xgsPorts(4, 0), note: 'wifi', front: XGS_FRONT, rear: [...XGS_REAR, ['rj45', 4]] }),
  xgs('xgs108', '108', { form: 'desktop', w: 600, ifs: xgsPorts(6, 1), note: 'wifi', front: XGS_FRONT, rear: [...XGS_REAR, ['rj45', 6], ['cages', 1]] }),
  xgs('xgs118', '118 / 128', { form: 'desktop', w: 780, ifs: xgsPorts(9, 1), note: 'xgs_bay', front: XGS_FRONT, rear: [...XGS_REAR, ['rj45', 9], ['cages', 1], ['bays', 1, { radio: true }]] }),
  xgs('xgs138', '138', { form: 'desktop', w: 700, ifs: xgsPorts(6, 2), note: 'xgs_bay', front: XGS_FRONT, rear: [...XGS_REAR, ['rj45', 6], ['cages', 2, { kind: 'sfp+' }], ['bays', 1, { radio: true }]] }),
  xgs('xgs2100', '2100 / 2300', { form: '1u', ifs: xgsPorts(8, 2), note: 'option_psu', rear: XGS_RACK_REAR,
    front: [['logo'], ['leds', XGS_LEDS], ['console'], ['usbc', 'COM'], ['usb', 2], ['mgmt', ['MGMT']], ['gap', 8], ['rj45', 8, { rows: 2 }], ['cages', 2], ['gap', 10], ['bays', 1]] }),
  xgs('xgs3100', '3100 / 3300', { form: '1u', ifs: xgsPorts(8, 4), note: 'option_psu', rear: XGS_RACK_REAR,
    front: [['logo'], ['leds', XGS_LEDS], ['console'], ['usbc', 'COM'], ['usb', 2], ['mgmt', ['MGMT']], ['gap', 8], ['rj45', 8, { rows: 2 }], ['cages', 2], ['cages', 2, { kind: 'sfp+' }], ['gap', 10], ['bays', 1]] }),
  xgs('xgs4300', '4300 / 4500', { form: '1u', ifs: xgsPorts(8, 4), note: 'xgs4500', rear: [['ground'], ['fans', 4], ['right'], ['psu', 2, { free: 1 }], ['switch']],
    front: [['logo'], ['lcd'], ['leds', XGS_LEDS], ['console'], ['usbc', 'COM'], ['usb', 2], ['mgmt', ['MGMT']], ['rj45', 8, { rows: 2 }], ['cages', 4, { kind: 'sfp+' }], ['gap', 8], ['bays', 2]] }),
];

const NETGATE = [
  { id: 'ng1100', name: 'Netgate 1100', match: /\b(SG-?)?1100\b/, form: 'desktop', w: 420, ifs: ['mvneta0.4090', 'mvneta0.4091', 'mvneta0.4092'],
    front: [['logo'], ['usb', 1], ['rj45', 3, { names: ['WAN', 'LAN', 'OPT'] }], ['usb', 1]], rear: [['power'], ['usbc', 'console'], ['button', 'reset']] },
  { id: 'ng2100', name: 'Netgate 2100', match: /\b(SG-?)?2100\b/, form: 'desktop', w: 560, ifs: ['mvneta0'], note: 'ng2100',
    front: [['logo'], ['gap', 60], ['leds', ['1', '2', '3']]],
    rear: [['combo', 1, { names: ['WAN'] }], ['rj45', 4, { names: range('LAN', 1, 4) }], ['power'], ['button', 'reset'], ['usb', 1], ['sd', 'SIM'], ['usbc', 'console'], ['antenna'], ['antenna'], ['antenna']] },
  { id: 'ng4100', name: 'Netgate 4100', match: /\b4100\b/, form: 'desktop', w: 520, ifs: ['ix3', 'ix2', 'igc0', 'igc1', 'igc2', 'igc3'],
    front: [['logo'], ['gap', 60], ['leds', ['1', '2', '3']]],
    rear: [['usbc', 'console'], ['console'], ['combo', 2, { names: ['WAN1', 'WAN2'] }], ['rj45', 4, { names: range('LAN', 1, 4) }], ['power']] },
  { id: 'ng4200', name: 'Netgate 4200', match: /\b4200\b/, form: 'desktop', w: 460, ifs: ['igc3', 'igc2', 'igc1', 'igc0'],
    front: [['logo'], ['gap', 60], ['leds', ['1', '2', '3']]],
    rear: [['power'], ['button', 'reset'], ['usbc', 'console'], ['console'], ['gap', 10], ['rj45', 4]] },
  { id: 'ng6100', name: 'Netgate 6100', match: /\b6100\b/, form: 'desktop', w: 580, ifs: ['ix3', 'ix2', 'ix0', 'ix1', 'igc0', 'igc1', 'igc2', 'igc3'],
    front: [['logo'], ['gap', 60], ['leds', ['1', '2', '3']]],
    rear: [['usbc', 'console'], ['console'], ['combo', 2, { names: ['WAN1', 'WAN2'] }], ['cages', 2, { kind: 'sfp+' }], ['rj45', 4, { names: range('LAN', 1, 4) }], ['power']] },
  { id: 'ng8200', name: 'Netgate 8200', match: /\b8200\b/, form: '1u', ifs: ['ix3', 'ix2', 'ix0', 'ix1', 'igc0', 'igc1', 'igc2', 'igc3'],
    front: [['logo'], ['gap', 60], ['usbc', 'console'], ['console'], ['combo', 2, { names: ['WAN1', 'WAN2'] }], ['cages', 2, { kind: 'sfp+' }], ['rj45', 4, { names: range('LAN', 1, 4) }], ['power'], ['grille', 160]],
    rear: [['leds', ['1', '2', '3']], ['gap', 40], ['grille', 400]] },
];

// Copper ports are numbered as the igc (or igb) driver does, cages as ax, the 25G ones as ice (docs.opnsense.org/hardware/quickstart.html)
const DEC_REAR = [['ground'], ['grille', 400], ['right'], ['psu', 1, { narrow: true }]];
const igc = (count) => numbers(0, count - 1).map((n) => `igc${n}|igb${n}`);
const OPNSENSE = [
  { id: 'dec700', name: 'DEC740 / DEC750', match: /DEC7[45]\d\b/i, form: 'desktop', w: 460, ifs: [...igc(3), 'ax0', 'ax1'],
    front: [['logo'], ['console'], ['usb', 1], ['rj45', 3, { names: numbers(0, 2) }], ['cages', 2, { kind: 'sfp+' }]], rear: [['power'], ['grille', 300]] },
  { id: 'dec2700', name: 'DEC2750 / DEC2752', match: /DEC27\d\d\b/i, form: '1u', ifs: [...igc(3), 'ax0', 'ax1'],
    front: [['logo'], ['gap', 60], ['console'], ['usb', 1], ['rj45', 3, { names: numbers(0, 2) }], ['cages', 2, { kind: 'sfp+' }]], rear: DEC_REAR },
  { id: 'dec3800', name: 'DEC3850 / DEC3862', match: /DEC38\d\d\b/i, form: '1u', ifs: [...igc(4), 'ax0', 'ax1'],
    front: [['logo'], ['gap', 60], ['console'], ['usb', 1], ['rj45', 4, { names: numbers(0, 3) }], ['cages', 2, { kind: 'sfp+' }]], rear: DEC_REAR },
  { id: 'dec4240', name: 'DEC4240', match: /DEC4240\b/i, form: '1u', ifs: [...igc(4), ...range('ax', 0, 3)],
    front: [['logo'], ['gap', 60], ['console'], ['usb', 1], ['rj45', 4, { names: numbers(0, 3) }], ['cages', 4, { kind: 'sfp+' }]], rear: PLAIN_REAR },
  { id: 'dec4280', name: 'DEC4280', match: /DEC4280\b/i, form: '1u', ifs: [...igc(4), ...range('ax', 0, 3), ...range('ice', 0, 3)],
    front: [['logo'], ['gap', 60], ['console'], ['usb', 1], ['rj45', 4, { names: numbers(0, 3) }], ['cages', 4, { kind: 'sfp+' }], ['cages', 4, { kind: 'sfp28' }]], rear: PLAIN_REAR },
];

const of = (brand, models) => models.map((m) => ({ ...m, brand }));
const MODELS = [
  ...of('stormshield', STORMSHIELD), ...of('fortinet', FORTINET), ...of('paloalto', PALOALTO), ...of('sophos', SOPHOS), ...of('pfsense', NETGATE), ...of('opnsense', OPNSENSE),
];
export const modelById = (id) => MODELS.find((m) => m.id === id) || null;
export const modelsOf = (brand) => MODELS.filter((m) => m.brand === brand);

// Model of a box from the text LibreNMS, LLDP or a port description gives.
export function modelNamed(brand, text) {
  return text ? modelsOf(brand).find((m) => m.match.test(text)) || null : null;
}

// What a module bay can hold, by brand; '' : empty.
export const MODULES = ['', 'rj45x4', 'rj45x8', 'sfpx4', 'sfpx8', 'sfp+x4', 'sfp28x2', 'qsfpx2'];

export function bayCount(model) {
  const bays = [...model.front, ...model.rear].find(([kind]) => kind === 'bays');
  return bays && !(bays[2] && bays[2].radio) ? bays[1] : 0;
}

// Can this interface be the one of a socket of this kind? A copper port of these boxes goes up to 5 Gb/s, a fast cage
// also takes a slower module: it is only the second choice.
const FAST = 5e9;
const FITS = {
  rj45: (bps) => bps <= FAST, sfp: (bps) => bps <= FAST, 'sfp+': (bps) => bps > FAST && bps <= 1e10, sfp28: (bps) => bps > 1e10 && bps <= 2.5e10, qsfp: (bps) => bps > 2.5e10,
};
const LIMIT = { 'sfp+': 1e10, sfp28: 2.5e10, qsfp: 1e12 };

// Interface of each socket for a box whose names are not known: the first one left that fits.
function inOrder(kinds, interfaces) {
  const left = [...interfaces];
  const takeFirst = (test) => {
    const at = left.findIndex((i) => test(i.speed_bps || 0));
    return at < 0 ? null : left.splice(at, 1)[0];
  };
  return { taken: kinds.map((kind) => takeFirst(FITS[kind]) || (LIMIT[kind] ? takeFirst((bps) => bps <= LIMIT[kind]) : null)), left };
}

// Modules a box seems to hold: the interfaces left once the fixed sockets are taken, by runs of the same kind.
export function likelyModules(model, interfaces) {
  const bays = bayCount(model);
  if (!bays || model.ifs || !interfaces.length) return [];   // not known
  const rest = inOrder(socketKinds([...model.front, ...model.rear], []), interfaces).left;
  const kindOf = (i) => ((i.speed_bps || 0) > 2.5e10 ? 'qsfp' : (i.speed_bps || 0) > FAST ? 'sfp+' : 'rj45');
  const out = [];
  for (let at = 0; at < rest.length && out.length < bays;) {
    const kind = kindOf(rest[at]);
    let run = 1;
    while (at + run < rest.length && kindOf(rest[at + run]) === kind) run += 1;
    const size = kind === 'qsfp' ? 2 : kind === 'sfp+' ? 4 : run > 4 ? 8 : 4;
    out.push(`${kind}x${size}`);
    at += Math.min(run, size);
  }
  return [...out, ...new Array(bays - out.length).fill('')];
}

const HA = /(^|[^a-z0-9])(ha\d?|hsci|sync|cluster|carp|pfsync)([^a-z0-9]|$)/i;
const WAN = /(^|[^a-z0-9])(wan\d*|out|internet|untrust|operator|op[ée]rateur|fibre|fiber|isp|fai)([^a-z0-9]|$)/i;

function socket(i) {
  if (!i) return { state: 'unknown' };
  const state = i.admin_status === 'down' ? 'disabled' : i.oper_status === 'up' ? 'up' : 'down';
  const words = `${i.name} ${i.description}`;
  return {
    state, speed: i.speed_bps, tip: [i.name, i.description, [t(`firewalls.socket.${state}`), state === 'up' && i.speed_bps ? speed(i.speed_bps) : ''].filter(Boolean).join(' · ')].filter(Boolean),
    note: state === 'up' ? i.description : '', kind: HA.test(words) ? 'ha' : WAN.test(words) ? 'wan' : 'link',
  };
}

// { sockets, named, left }: interface of each numbered socket, of the management ones, and those with no place on the
// drawing. By name when the names of the model are known, else in the order of the box.
export function socketsOf(model, modules, interfaces) {
  const byName = new Map(interfaces.map((i) => [i.name.toLowerCase(), i]));
  const used = new Set();
  const take = (i) => {
    if (i) used.add(i.port_id);
    return i;
  };
  const management = [...model.front, ...model.rear].filter(([kind]) => kind === 'mgmt').flatMap(([, names]) => names.map((n) => n.toLowerCase()));
  const named = {};
  management.forEach((name) => {
    const i = byName.get(name) || byName.get(`port${name}`) || (name === 'mgt' ? byName.get('mgmt') : null);
    if (i) named[name] = socket(take(i));
  });
  const kinds = socketKinds([...model.front, ...model.rear], modules);
  const free = interfaces.filter((i) => !used.has(i.port_id));
  let found = model.ifs ? kinds.map((_, index) => (model.ifs[index] || '').toLowerCase().split('|').map((n) => byName.get(n)).find(Boolean)) : inOrder(kinds, free).taken;
  // the catalogue and the system may name the ports in two ways: then the order says which is which, only when there are as many
  if (model.source && !found.some(Boolean) && free.length === kinds.length) found = free;
  const sockets = interfaces.length ? found.map((i) => socket(take(i))) : [];
  return { sockets, named, left: interfaces.filter((i) => !used.has(i.port_id)) };
}

// Places of the power supplies LibreNMS says are off, from the alerts of the box. Stormshield numbers them from 0.
function deadSupplies(member) {
  const first = member.brand === 'stormshield' ? 0 : 1;
  return member.alerts.filter((a) => a.category === 'power_supply').map((a) => /(\d+)\s*$/.exec(a.name)).filter(Boolean).map((m) => Number(m[1]) - first);
}

// One side of a box of the document `firewalls`.
export function face(model, side, { member = null, modules = [], labelled = false } = {}) {
  const { sockets, named } = member ? socketsOf(model, modules, member.interfaces) : { sockets: [], named: {} };
  const dead = member ? deadSupplies(member) : [];
  return chassis(model, side, {
    sockets, named, modules, labelled, label: member && member.model ? member.model : model.name,
    unread: member ? t(member.interfaces.length ? 'firewalls.socket_unread' : 'firewalls.socket_unknown') : '',
    powered: !member || member.reachable === true, deadSupplies: dead, dead: dead.map((n) => `Pwr ${n + 1}`),
  });
}

// The side that carries the ports: the rear for most of the small boxes.
export function portSide(model) {
  return socketKinds(model.front, []).length || model.front.some(([kind]) => kind === 'bays' || kind === 'round') ? 'front' : 'rear';
}
