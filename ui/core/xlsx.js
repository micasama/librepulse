// xlsx.js - Excel workbook (Office Open XML) written by hand and zipped without compression, as in 2.10.1: no
// library. Sheets of rows (text or numbers), a title line, frozen header, filters, highlighted cells.
// micasama - GPL-3.0-or-later

const CRC = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) c = CRC[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function put(view, fields) {
  fields.forEach(([offset, value, size]) => (size === 4 ? view.setUint32(offset, value, true) : view.setUint16(offset, value, true)));
}

// ZIP archive, files stored (no compression): [[name, text]] -> bytes
export function zip(files, date = new Date()) {
  const encoder = new TextEncoder();
  const parts = [];
  const central = [];
  let position = 0;
  const time = (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1);
  const day = ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  for (const [name, text] of files) {
    const n = encoder.encode(name);
    const b = encoder.encode(text);
    const crc = crc32(b);
    const local = new DataView(new ArrayBuffer(30));
    put(local, [[0, 0x04034b50, 4], [4, 20, 2], [6, 0x0800, 2], [8, 0, 2], [10, time, 2], [12, day, 2], [14, crc, 4], [18, b.length, 4], [22, b.length, 4], [26, n.length, 2], [28, 0, 2]]);
    const entry = new DataView(new ArrayBuffer(46));
    put(entry, [[0, 0x02014b50, 4], [4, 20, 2], [6, 20, 2], [8, 0x0800, 2], [10, 0, 2], [12, time, 2], [14, day, 2], [16, crc, 4], [20, b.length, 4], [24, b.length, 4],
      [28, n.length, 2], [30, 0, 2], [32, 0, 2], [34, 0, 2], [36, 0, 2], [38, 0, 4], [42, position, 4]]);
    parts.push(local, n, b);
    central.push(entry, n);
    position += 30 + n.length + b.length;
  }
  const size = central.reduce((a, x) => a + x.byteLength, 0);
  const end = new DataView(new ArrayBuffer(22));
  put(end, [[0, 0x06054b50, 4], [4, 0, 2], [6, 0, 2], [8, files.length, 2], [10, files.length, 2], [12, size, 4], [16, position, 4], [20, 0, 2]]);
  return [...parts, ...central, end];
}

// text for XML: control characters other than tab, line feed and carriage return are not allowed there
const allowed = (ch) => ch.charCodeAt(0) >= 32 || ch === '\t' || ch === '\n' || ch === '\r';
const xml = (v) => [...String(v ?? '')].filter(allowed).join('').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function column(i) {
  let s = '';
  let n = i + 1;
  while (n) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

// Cell styles: 0 normal, 1 header, 2 decimal number, 3 alert (red), 4 warning (orange), 5 total (bold), 6 title
export const STYLE = { normal: 0, alert: 3, warning: 4 };

// sheet = {name, columns: [[header, width]], rows, title?, style?(header, value, row) -> STYLE, total?(row) -> bool}
function sheetXml(sheet) {
  const first = sheet.title ? 3 : 1;
  let rows = sheet.title ? `<row r="1"><c r="A1" t="inlineStr" s="6"><is><t>${xml(sheet.title)}</t></is></c></row>` : '';
  rows += `<row r="${first}">${sheet.columns.map((c, i) => `<c r="${column(i)}${first}" t="inlineStr" s="1"><is><t>${xml(c[0])}</t></is></c>`).join('')}</row>`;
  sheet.rows.forEach((line, k) => {
    const r = first + 1 + k;
    const total = sheet.total ? sheet.total(line) : false;
    rows += `<row r="${r}">${line.map((v, i) => {
      const style = total ? 5 : (sheet.style && sheet.style(sheet.columns[i][0], v, line)) || (typeof v === 'number' && !Number.isInteger(v) ? 2 : 0);
      if (v === '' || v === null || v === undefined) return style ? `<c r="${column(i)}${r}" s="${style}"/>` : '';
      return typeof v === 'number' ? `<c r="${column(i)}${r}" s="${style}"><v>${v}</v></c>`
        : `<c r="${column(i)}${r}" t="inlineStr" s="${style}"><is><t xml:space="preserve">${xml(v)}</t></is></c>`;
    }).join('')}</row>`;
  });
  const last = column(sheet.columns.length - 1);
  const filter = `A${first}:${last}${first + sheet.rows.length}`;
  return {
    filter: `$A$${first}:$${last}$${first + sheet.rows.length}`,
    text: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
      + `<sheetViews><sheetView workbookViewId="0"><pane ySplit="${first}" topLeftCell="A${first + 1}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>`
      + `<cols>${sheet.columns.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c[1]}" customWidth="1"/>`).join('')}</cols>`
      + `<sheetData>${rows}</sheetData><autoFilter ref="${filter}"/></worksheet>`,
  };
}

const STYLES = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
  + '<numFmts count="1"><numFmt numFmtId="164" formatCode="0.0#"/></numFmts>'
  + '<fonts count="4"><font><sz val="10"/><name val="Calibri"/></font><font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font><font><b/><sz val="10"/><name val="Calibri"/></font><font><b/><sz val="14"/><color rgb="FF1E3A8A"/><name val="Calibri"/></font></fonts>'
  + '<fills count="6"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF1E3A8A"/></patternFill></fill>'
  + '<fill><patternFill patternType="solid"><fgColor rgb="FFFDE2E2"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFEF3C7"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE2E8F0"/></patternFill></fill></fills>'
  + '<borders count="2"><border/><border><bottom style="thin"><color rgb="FFCBD5E1"/></bottom></border></borders><cellStyleXfs count="1"><xf/></cellStyleXfs>'
  + '<cellXfs count="7"><xf borderId="1" applyBorder="1"/><xf fontId="1" fillId="2" applyFont="1" applyFill="1"><alignment wrapText="1" vertical="center"/></xf><xf numFmtId="164" borderId="1" applyNumberFormat="1" applyBorder="1"/>'
  + '<xf fontId="2" fillId="3" borderId="1" applyFont="1" applyFill="1" applyBorder="1"/><xf fillId="4" borderId="1" applyFill="1" applyBorder="1"/><xf fontId="2" fillId="5" borderId="1" applyFont="1" applyFill="1" applyBorder="1"/><xf fontId="3" applyFont="1"/></cellXfs>'
  + '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';

const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const RELS = 'http://schemas.openxmlformats.org/package/2006/relationships';
const DOC_RELS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const SHEET_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml';

// Workbook: [sheet] -> Blob (.xlsx)
export function workbook(sheets, date = new Date()) {
  const built = sheets.map(sheetXml);
  const name = (s) => xml(String(s.name).replace(/[[\]:*?/\\]/g, ' ').slice(0, 31));
  const files = [
    ['[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${SHEET_TYPE}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${SHEET_TYPE}.styles+xml"/>${
      built.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${SHEET_TYPE}.worksheet+xml"/>`).join('')}</Types>`],
    ['_rels/.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="${RELS}"><Relationship Id="rId1" Type="${DOC_RELS}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="${MAIN}" xmlns:r="${DOC_RELS}"><sheets>${
      sheets.map((s, i) => `<sheet name="${name(s)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets><definedNames>${
      built.map((b, i) => `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">'${name(sheets[i])}'!${b.filter}</definedName>`).join('')}</definedNames></workbook>`],
    ['xl/_rels/workbook.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="${RELS}">${
      built.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${DOC_RELS}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')
    }<Relationship Id="rId${built.length + 1}" Type="${DOC_RELS}/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', STYLES],
    ...built.map((b, i) => [`xl/worksheets/sheet${i + 1}.xml`, b.text]),
  ];
  return new Blob(zip(files, date), { type: `${SHEET_TYPE}.sheet` });
}
