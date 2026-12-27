// rack-chassis.js - the box of a model: height in rack units, bays and power supplies, after the documents of the makers. A model
// that is not in the list gets a box made from what LibreNMS reads (disks, power supplies, fans, processors): `generated`.
// micasama - GPL-3.0-or-later

const SFF = (...counts) => ({ sff: counts });   // 2.5-inch: the numbers of bays the model is sold with
const LFF = (...counts) => ({ lff: counts });   // 3.5-inch
const BOTH = (sff, lff) => ({ sff, lff });
const [ONE, TWO, WIDE] = [BOTH([4, 8, 10], [4]), BOTH([8, 16, 24, 26], [8, 12]), BOTH([24, 25], [12])];
const FOUR = SFF(8, 16, 24, 32, 48);
const TOWER = BOTH([8, 16, 24, 32], [4, 8, 12, 18]);

// [model, height in units (0: tower, 'blade'), bays, power supplies]; the first line that fits
const CATALOGUE = {
  Dell: [
    [/\b(M|MX|FC)\d{3}c?\b|BladeEdge/, 'blade', SFF(2, 4), 0],
    [/\bR9(00|10|20|30|60)\b/, 4, FOUR, 4], [/\bR940/, 3, SFF(8, 24), 2],
    [/\bR(5[1-7]0|7\d0|8[1-6]\d|7\d[1-3]5)(xs|xa|xd2?)?\b|PowerEdge 29[57]0\b/, 2, TWO, 2],
    [/\bR([2-4]\d[05]|6\d\d5?)(xs|xa)?\b|PowerEdge 19[57]0\b/, 1, ONE, 2],
    [/\bT\d{2,3}\b|PowerEdge (SC)?(8|14|18|19|29)\d0\b.*tower/i, 0, TOWER, 1],
    [/\bM[DE]\d(0|4|2)?12\b|\bMD(12|32|34|38)[01]0/, 2, LFF(12), 2], [/\bM[DE]\d(0|4)?24\b|\bMD(12|32|34|38)2\d/, 2, SFF(24), 2],
    [/\bMD(30|32|34|38)60/, 4, LFF(60), 2], [/\bME\d(0|4)84\b/, 5, LFF(84), 2],
    [/\bSC(4020|5020F?|7020F?)\b/, 3, SFF(24, 30), 2], [/\bUnity/, 2, BOTH([25], [12]), 2], [/\bPS(41|61|62|42)\d0/, 2, WIDE, 2],
  ],
  HPE: [
    [/\b(BL|SY)\s?\d{3}[a-z]*\b|Synergy \d{3}/i, 'blade', SFF(2, 4), 0],
    [/\bDL(20|1[246]0|14[05]|165|3[26]0|32[05]|36[05])[a-z]?\b/i, 1, ONE, 2],
    [/\bDL(80|18[05]|34[05]|38[05]|560)[a-z]?\b/i, 2, TWO, 2], [/\bDL58[05]/i, 4, FOUR, 4], [/\bDL980/i, 0, TOWER, 4],
    [/MicroServer/i, 0, LFF(4), 1], [/\bML\d{2,3}/i, 0, TOWER, 1],
    [/\bMSA/i, 2, WIDE, 2], [/3PAR.*\b8200|\bP(4300|2000)\b|StoreOnce|\bD(26|27|36|37)00\b/i, 2, WIDE, 2],
  ],
  Lenovo: [
    [/\bS[ND]\d{3}/, 'blade', SFF(2, 4), 0],
    [/\bSR(150|158|250|258|530|570|630|63[05]|645)\b/, 1, ONE, 2], [/\bSR(550|590|650|655|665|670|850P?)\b/, 2, TWO, 2],
    [/\bSR(860P?|950)\b/, 4, SFF(8, 16, 24, 48), 4], [/\bST\d{2,3}\b/, 0, TOWER, 1],
    [/\bx3[25]50\b/, 1, ONE, 2], [/\bx36[35]0\b/, 2, TWO, 2], [/\bx38[05]0\b/, 4, SFF(8, 16), 2], [/\bx3[1-5]00\b/, 0, TOWER, 1],
    [/\bRD(3|5)[35]0\b/, 1, ONE, 2], [/\bRD(4|6)[35]0\b/, 2, TWO, 2], [/\bD[EM]\d{4}[HF]/, 2, WIDE, 2],
    [/\bpx12-\d+r/i, 2, LFF(12), 2], [/\bp?[xi]x?4-\d+r/i, 1, LFF(4), 1], [/\bp?[xi]x?([246])-\d+d/i, 'nas', (m) => Number(/([246])-\d+d/i.exec(m)[1]), 1],
  ],
  IBM: [
    [/\bx3[25]50\b/, 1, ONE, 2], [/\bx36[35]0\b/, 2, TWO, 2], [/\bx38[05]0\b/, 4, SFF(8, 16), 2], [/\bx3[1-5]00\b/, 0, TOWER, 1],
    [/\bS(822|922|1022)\b/, 2, SFF(8, 12), 2], [/\bS(8[12]4|9[12]4|1014|1024)\b/, 4, SFF(8, 12, 18), 4], [/Storwize|\bV(3700|5000|5010|5030|7000)\b|FS7[23]00/i, 2, WIDE, 2],
  ],
  Cisco: [
    [/\bB(200|230|250|22|420|440|460)\b|UCSB|UCSX-210|\bX210c/, 'blade', SFF(2, 4, 6), 0],
    [/C2(00|2|20|25)\b/, 1, ONE, 2], [/C2(4|10|40|45|50)\b|C420\b/, 2, TWO, 2], [/C4[68]0\b/, 4, SFF(8, 12, 24, 32), 4],
  ],
  Fujitsu: [
    [/\bBX\d{3,4}/, 'blade', SFF(2), 0], [/\bRX(1\d{3}|2530|200|100)\b/, 1, ONE, 2], [/\bRX(25[24]0|2450|300|4770 M5)\b/, 2, TWO, 2],
    [/\bRX4770 M7/, 3, SFF(8, 16, 24), 4], [/\bTX\d{3,4}/, 0, TOWER, 1], [/ETERNUS.*(DX(60|1\d0|2\d0)|AF\d50)/i, 2, WIDE, 2],
  ],
  Huawei: [
    [/\bCH\d{3}/, 'blade', SFF(2), 0], [/\b(RH)?1288/, 1, ONE, 2], [/\b(RH)?2[24]88/, 2, TWO, 2], [/\b(RH)?5288/, 4, LFF(24, 36, 44), 2],
    [/\b(RH)?5885/, 4, SFF(8, 25), 2],
  ],
  Oracle: [[/\bX\d+-2L\b/, 2, BOTH([24], [12]), 2], [/\bX\d+-2\b/, 1, SFF(8), 2], [/\bT8-1\b/, 2, SFF(8), 2]],
  NetApp: [
    [/\b(FAS)?(2020|2040|2220|2240-2|2520|2552|26[25]0|27[25]0|2820)\b|\bA(150|200|220|250)\b|\bC190\b/, 2, BOTH([24], [12]), 2],
    [/\b(2240-4|2554)\b/, 4, LFF(24), 2],
  ],
  'Pure Storage': [[/FlashArray|FA-|\/\/[XMC]/i, 3, SFF(20), 2]],
  Inspur: [[/\bNF5[12]?18\d/, 1, ONE, 2], [/\bNF(5[12]?28|826)\d/, 2, TWO, 2], [/\bNF848\d/, 4, FOUR, 4]],
  ASUS: [[/\bRS[357]00/, 1, ONE, 2], [/\bRS[57]20/, 2, TWO, 2], [/\bTS\d00/, 0, TOWER, 1]],
  Gigabyte: [[/\bR1\d\d-/, 1, ONE, 2], [/\bR2\d\d-/, 2, TWO, 2]],
};

// The makers that write the box in the name of the model.
const NAMED = {
  // « SYS-1029 », « SYS-220 »: 2.5-inch, the first digit is the height; « SYS-6029 », « SYS-620 »: 3.5-inch, the last but one is
  Supermicro(model) {
    const found = /\b(?:SYS|SSG|AS|ASG)[ -]*(\d)(\d)(\d)(\d?)/.exec(model);
    if (!found) return null;
    const small = Number(found[1]) < 5;
    const u = Number(small ? found[1] : found[4] ? found[3] : found[2]);
    if (!small && u > 2 && found[1] !== '6') return { u: 0, bays: TOWER, psus: 1 };
    return u >= 1 && u <= 4 ? { u, bays: small ? (u === 1 ? SFF(8, 10) : u === 2 ? SFF(8, 16, 24) : FOUR) : LFF(...[[4], [8, 12], [16], [24, 36]][u - 1]), psus: 2 } : null;
  },
  // « TS-453D »: four bays; « TVS-1282T »: twelve; with a U: in a rack
  QNAP(model) {
    const found = /\b(?:TS|TVS|TES|TBS|QTS|SS|HS)-h?(\d{3,4})(\w*)/i.exec(model);
    if (!found) return null;
    const bays = Number(found[1].slice(0, found[1].length - 2));
    return /^[A-Z]*U/i.test(found[2]) ? inRack(bays) : { nas: bays };
  },
  Synology(model) {
    const rack = /\b(RS|FS|SA|HD|RC)(\d+)/.exec(model);
    if (!rack) return null;
    const [, line, n] = rack;
    if (line === 'HD') return { u: 4, bays: LFF(60), psus: 2 };
    if (line === 'FS') return n === '2500' ? { u: 1, bays: SFF(12), psus: 2 } : n === '1018' ? null : { u: 2, bays: SFF(24), psus: 2 };
    if (line === 'SA' || line === 'RC') return inRack(12);
    const bays = [[/^2\d\d$/, 2], [/^([48]\d\d|16\d\d)$/, 4], [/^12\d\d$/, 8], [/^10613$/, 10], [/^(28|40)\d\d$/, 16], [/^(2[234]|3[4-6])\d\d$|^180\d\d$/, 12]].find(([test]) => test.test(n));
    return bays ? inRack(bays[1]) : null;
  },
  Buffalo(model) {   // « TS5410DN »: four disks on a desk, « TS5410RN »: in a rack
    const found = /\bTS\d(2|4|8|12)\d0\w?([DR])/.exec(model);
    return found && (found[2] === 'R' ? inRack(Number(found[1])) : { nas: Number(found[1]) });
  },
  Netgear(model) {   // « ReadyNAS 316 », « RN4220 »
    if (/\b(2120|2304)\b/.test(model)) return inRack(4);
    if (/\b(32|42|43)\d\d\w?\b/.test(model)) return inRack(12);
    const found = /\b(?:RN|ReadyNAS )[1-7]\d([2468])\b/i.exec(model);
    return found && { nas: Number(found[1]) };
  },
  Asustor(model) {   // « AS5304T »: four
    const found = /\bAS-?\d{1,2}?(0[2468]|10|12)[TR]/.exec(model);
    return found && (/R/.test(model) ? inRack(Number(found[1])) : { nas: Number(found[1]) });
  },
};

const heightOf = (bays) => (bays <= 4 ? 1 : bays <= 12 ? 2 : bays <= 16 ? 3 : bays <= 24 ? 4 : bays <= 60 ? 4 : 5);
const inRack = (bays) => (bays ? { u: heightOf(bays), bays: LFF(bays), psus: bays > 4 ? 2 : 1 } : null);

// The bays that hold these disks: the smallest set the model is sold with. null: more disks than the box can take.
function fitted(bays, disks) {
  for (const form of Object.keys(bays)) {
    const count = bays[form].find((n) => n >= disks);
    if (count) return { form, count };
  }
  return null;
}

function listed(m) {
  const line = (CATALOGUE[m.brand] || []).find(([test]) => test.test(m.model));
  if (!line) return NAMED[m.brand] ? NAMED[m.brand](m.model) : null;
  const [, u, bays, psus] = line;
  return u === 'nas' ? { nas: bays(m.model) } : { u: u === 'blade' ? 1 : u, blade: u === 'blade', bays, psus };
}

// Nothing is known of the box: the smallest one that holds what is read. Storage takes 3.5-inch disks, a server 2.5-inch ones.
function made(m, disks) {
  const form = m.kind === 'storage' && disks !== 24 && disks !== 25 ? 'lff' : 'sff';
  const psus = m.supplies.length;
  const u = form === 'lff' ? heightOf(disks) : disks > 50 ? 4 : disks > 25 ? 4 : disks > 10 ? 2 : 1;
  return { u: Math.max(u, psus > 4 ? 4 : psus > 2 ? 2 : 1), form, count: disks, psus, generated: true };
}

const hasParts = (m) => ['disks', 'supplies', 'fans', 'processors'].some((key) => m[key].length > 0);

// { u: height (0: tower), form: 'sff' | 'lff', count: bays, psus, blade, nas: bays of a desktop NAS, generated }; null: not a box
// that can be drawn (nothing is read of it and its model is not known). disks: those that are in the box.
export function chassisOf(m, disks) {
  if (!['server', 'storage'].includes(m.kind)) return null;
  const box = m.model ? listed(m) : null;
  if (box && box.nas && disks <= box.nas) return { nas: box.nas };
  const bays = box && box.bays ? fitted(box.bays, disks) : null;
  if (bays) return { u: box.u, blade: Boolean(box.blade), psus: Math.max(box.psus, m.supplies.length), ...bays, generated: false };
  return hasParts(m) ? made(m, disks) : null;
}
