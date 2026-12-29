// findings.js - the notable ports of switches.json (findings), in words: shared by the
// home page and the exports.
// micasama - GPL-3.0-or-later

import { t, code } from '../core/i18n.js';
import { number, percent, dateTime, speed, relative } from '../core/format.js';

// Hint of a suspected desk switch: the engine writes it in English ("5 vendors", "2 phones", "3 cameras",
// "4 devices at once", "LLDP: x", "X seen on the port"); shown in the reader's language.
export function deskHint(hint) {
  const text = String(hint || '');
  let m = text.match(/^(\d+) (vendors|phones|cameras|devices)(?: at once)?$/);
  if (m) return t(`findings.desk_hint.${m[2]}`, { count: Number(m[1]) });
  m = text.match(/^LLDP: (.*)$/);
  if (m) return t('findings.desk_hint.lldp', { name: m[1] });
  m = text.match(/^(.*) seen on the port$/);
  if (m) return t('findings.desk_hint.seen', { name: m[1] });
  return text;
}

// Why a switch LibreNMS does not follow is suspected behind a port, and which one was seen there.
export const suspicion = (f) => (f.kind === 'relay'
  ? [t(`findings.relay.${f.reason}`), f.switch && t('findings.desk_hint.seen', { name: f.switch })].filter(Boolean).join(' · ') : deskHint(f.hint));

// One line of text saying what is notable, in the reader's language.
function findingDetail(f) {
  switch (f.kind) {
    case 'outages':
      return t('findings.detail.outages', { count: f.outages_24h, last: dateTime(f.last_outage_at) })
        + (f.watch ? ` · ${code('watch', f.watch.reason)}` : '');
    case 'errors':
      return t('findings.detail.errors', { count: f.errors_per_second, rate: number(f.errors_per_second, 1), ratio: percent(f.error_ratio_percent, 2) })
        + (f.speed_bps ? ` · ${speed(f.speed_bps)} ${f.duplex ? code('duplex', f.duplex) : ''}` : '');
    case 'stale_errors':
      return t('findings.detail.stale_errors', { count: f.errors_per_second, rate: number(f.errors_per_second, 1), since: relative(f.status_changed_at) });
    case 'unused':
      return f.never_up ? t('findings.detail.never_up') : t('findings.detail.unused', { count: f.idle_days });
    case 'desk_switch':
    case 'relay':
      return `${code('desk_switch_level', f.level)} · ${suspicion(f)}${f.mac_count ? ` · ${t('findings.detail.macs', { count: f.mac_count })}` : ''}`;
    case 'slow':
      return `${t('findings.detail.slow', { speed: f.speed_mbps })}${f.duplex ? ` ${code('duplex', f.duplex)}` : ''}`
        + (f.device_type ? ` · ${code('device_type', f.device_type)}` : '') + (f.vendor ? ` · ${f.vendor}` : '');
    default:
      return '';
  }
}

// Every finding of one kind, with its switch.
export function collect(switchesDoc, kind) {
  const rows = [];
  for (const sw of switchesDoc.switches) {
    for (const f of sw.findings) if (!kind || f.kind === kind) rows.push({ sw, f });
  }
  return rows;
}

export function findingsCsv(rows) {
  return {
    header: [t('findings.kind'), t('common.switch'), t('common.port'), t('common.description'), t('findings.connected_to'), t('findings.detail_title')],
    rows: rows.map(({ sw, f }) => [code('finding', f.kind), sw.name, f.port, f.description, f.connected_to, findingDetail(f)]),
  };
}
