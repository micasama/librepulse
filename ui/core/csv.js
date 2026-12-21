// csv.js - exports a table as a CSV file (semicolon separated in French, comma in English, UTF-8 with BOM so that
// spreadsheets open it correctly). Cells starting with = + - @ are prefixed with ' so that a spreadsheet never runs
// them as formulas (CSV injection).
// micasama - GPL-3.0-or-later

import { download } from './download.js';
import { language } from './i18n.js';

function cell(value, separator) {
  let text = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  if (text.includes(separator) || /["\n\r]/.test(text)) text = `"${text.replace(/"/g, '""')}"`;
  return text;
}

export function toCsv(header, rows) {
  const separator = language() === 'fr' ? ';' : ',';
  return [header, ...rows].map((row) => row.map((v) => cell(v, separator)).join(separator)).join('\r\n');
}

export function downloadCsv(filename, header, rows) {
  const blob = new Blob(['﻿', toCsv(header, rows)], { type: 'text/csv;charset=utf-8' });
  download(blob, filename.replace(/[^\w.-]+/g, '_'));
}
