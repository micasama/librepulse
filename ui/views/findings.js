// findings.js - the notable ports of switches.json (findings), as rows of a table: shared by the home page,
// the TV mode and the exports.
// micasama - GPL-3.0-or-later

import { html } from '../core/html.js';
import { t, code } from '../core/i18n.js';
import { number, percent, dateTime, speed, relative } from '../core/format.js';
import { link } from '../core/router.js';
import { chip } from '../components/ui.js';

export const FINDING_KINDS = ['outages', 'errors', 'stale_errors', 'desk_switch', 'slow', 'unused'];

// Hint of a suspected desk switch: the engine writes it in English ("5 vendors", "2 phones", "LLDP: x",
// "X seen on the port"); shown in the reader's language.
export function deskHint(hint) {
  const text = String(hint || '');
  let m = text.match(/^(\d+) (vendors|phones)$/);
  if (m) return t(`findings.desk_hint.${m[2]}`, { count: Number(m[1]) });
  m = text.match(/^LLDP: (.*)$/);
  if (m) return t('findings.desk_hint.lldp', { name: m[1] });
  m = text.match(/^(.*) seen on the port$/);
  if (m) return t('findings.desk_hint.seen', { name: m[1] });
  return text;
}

// One line of text saying what is notable, in the reader's language.
export function findingDetail(f) {
  switch (f.kind) {
    case 'outages':
      return t('findings.detail.outages', { count: f.outages_24h, last: dateTime(f.last_outage_at) })
        + (f.watch ? ` · ${code('watch', f.watch.reason)}` : '');
    case 'errors':
      return t('findings.detail.errors', { rate: number(f.errors_per_second, 1), ratio: percent(f.error_ratio_percent, 2) })
        + (f.speed_bps ? ` · ${speed(f.speed_bps)} ${f.duplex ? code('duplex', f.duplex) : ''}` : '');
    case 'stale_errors':
      return t('findings.detail.stale_errors', { rate: number(f.errors_per_second, 1), since: relative(f.status_changed_at) });
    case 'unused':
      return f.never_up ? t('findings.detail.never_up') : t('findings.detail.unused', { count: f.idle_days });
    case 'desk_switch':
      return `${code('desk_switch_level', f.level)} · ${deskHint(f.hint)}${f.mac_count ? ` · ${t('findings.detail.macs', { count: f.mac_count })}` : ''}`;
    case 'slow':
      return `${t('findings.detail.slow', { speed: f.speed_mbps })}${f.duplex ? ` ${code('duplex', f.duplex)}` : ''}`
        + (f.device_type ? ` · ${code('device_type', f.device_type)}` : '') + (f.vendor ? ` · ${f.vendor}` : '');
    default:
      return '';
  }
}

export function findingLevel(f) {
  if (f.kind === 'errors' || (f.kind === 'outages' && (f.watch || f.oper_status !== 'up'))) return 'critical';
  if (f.kind === 'desk_switch' || f.kind === 'outages' || f.kind === 'slow') return 'warning';
  return 'muted';
}

// Every finding of one kind, with its switch.
export function collect(switchesDoc, kind) {
  const rows = [];
  for (const sw of switchesDoc.switches) {
    for (const f of sw.findings) if (!kind || f.kind === kind) rows.push({ sw, f });
  }
  return rows;
}

export function findingsTable(rows, { showKind = false } = {}) {
  return html`<div class="table-wrap"><table class="data">
    <thead><tr>
      ${showKind ? html`<th data-sort="text">${t('findings.kind')}</th>` : ''}
      <th data-sort="text">${t('common.switch')}</th><th data-sort="text">${t('common.port')}</th>
      <th data-sort="text">${t('common.description')}</th><th data-sort="text">${t('findings.connected_to')}</th>
      <th data-sort="text">${t('findings.detail_title')}</th></tr></thead>
    <tbody>${rows.map(({ sw, f }) => html`<tr class="level-${findingLevel(f)}">
      ${showKind ? html`<td>${chip(findingLevel(f), code('finding', f.kind))}</td>` : ''}
      <td><a href="${link(['switch', sw.device_id])}">${sw.name}</a></td>
      <td data-value="${f.port}"><a href="${link(['switch', sw.device_id], { port: f.port_id })}">${f.port}</a></td>
      <td>${f.description}</td><td>${f.connected_to}</td><td>${findingDetail(f)}</td></tr>`)}</tbody>
  </table></div>`;
}

export function findingsCsv(rows) {
  return {
    header: [t('findings.kind'), t('common.switch'), t('common.port'), t('common.description'), t('findings.connected_to'), t('findings.detail_title')],
    rows: rows.map(({ sw, f }) => [code('finding', f.kind), sw.name, f.port, f.description, f.connected_to, findingDetail(f)]),
  };
}
