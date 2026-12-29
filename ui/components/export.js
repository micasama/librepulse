// export.js - « Exporter » of the home page, as in 2.10.1: data of the switches and VLANs of one entity (or all) as an
// Excel workbook (summary by entity, switches, ports, VLANs, ports by VLAN), a CSV file of the ports (and a second one
// for the VLANs) or a printable A4 landscape report (PDF from the print window). Made in the browser, no library.
// micasama - GPL-3.0-or-later

import { download } from '../core/download.js';
import { html, render } from '../core/html.js';
import { t, code, language } from '../core/i18n.js';
import { load, loadFaceplate, loadOptional, DataError } from '../core/data.js';
import { withDeskVerdicts, deskToCheck } from '../core/choices.js';
import { duration, number } from '../core/format.js';
import { toCsv } from '../core/csv.js';
import { workbook, STYLE } from '../core/xlsx.js';
import { pref } from '../core/prefs.js';
import { isFree } from './faceplate.js';
import { aggregateOf } from './aggregates.js';
import { appTitle } from '../core/appearance.js';

// Columns: [key, width]; headers are « export.col.<key> ».
const PORT_COLUMNS = [['entity', 12], ['switch', 26], ['switch_ip', 15], ['model', 28], ['member', 8], ['port', 11], ['full_name', 26], ['type', 8],
  ['description', 30], ['state', 10], ['speed', 12], ['duplex', 12], ['native_vlan', 10], ['vlans', 22], ['utilisation', 12], ['in', 12], ['out', 12],
  ['errors', 10], ['outages', 11], ['since', 16], ['stp', 13], ['aggregate', 22], ['idle_days', 12], ['free_port', 14], ['poe', 22], ['neighbours', 34], ['macs', 12],
  ['devices', 44], ['device_types', 18], ['optical', 12], ['module', 18], ['desk_switch', 22]];
const SWITCH_COLUMNS = [['entity', 12], ['switch', 26], ['ip', 15], ['model', 28], ['location', 24], ['reachable', 10], ['version', 18], ['serial', 18],
  ['uptime', 16], ['ports', 8], ['up', 8], ['down', 8], ['free', 10], ['disabled', 10], ['occupation', 12], ['in_error', 10], ['outages', 11], ['busy', 12],
  ['half_duplex', 10], ['slow', 13], ['desk_switches', 14], ['devices_count', 12]];
const SUMMARY_COLUMNS = [['entity', 22], ['switches', 9], ['unreachable', 11], ['ports', 8], ['up', 8], ['down', 8], ['free', 10], ['disabled', 10],
  ['occupation', 12], ['links_10g', 13], ['in_error', 10], ['outages', 11], ['busy', 12], ['half_duplex', 10], ['slow', 13], ['desk_switches', 14],
  ['devices_count', 12], ['models', 50]];
const VLAN_COLUMNS = [['vlan', 8], ['vlan_name', 24], ['other_names', 26], ['switches', 9], ['access_ports', 12], ['access_up', 12], ['links', 10], ['vlan_devices', 11]];
const VLAN_PORT_COLUMNS = [['vlan', 8], ['vlan_port_name', 22], ['entity', 14], ['switch', 22], ['port', 12], ['role', 10], ['state', 9], ['description', 30],
  ['neighbour', 22], ['vlan_devices', 10]];
const PDF_PORT_COLUMNS = ['switch', 'port', 'description', 'state', 'speed', 'native_vlan', 'utilisation', 'errors', 'outages', 'neighbours', 'devices'];
// points of attention, the most serious first
const ATTENTION = ['unreachable', 'poe_fault', 'errors', 'half_duplex', 'slow_link', 'busy', 'outages', 'desk_switch'];

const header = (key) => t(`export.col.${key}`);
const columns = (list, days) => list.map(([key, width]) => [key === 'free' ? t('export.col.free_days', { days }) : header(key), width]);
const up = (p) => p.oper_status === 'up';
const errorRate = (p) => (p.errors_in_per_second || 0) + (p.errors_out_per_second || 0);
const mbps = (bps) => (bps ? Math.round(bps / 1e6) : null);
const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1);
const round2 = (v) => Math.round(v * 100) / 100;

function dateText(date) {
  return new Intl.DateTimeFormat(language(), { dateStyle: 'short', timeStyle: 'short' }).format(date);
}

function fileName(entity, extension, date) {
  const z = (n) => String(n).padStart(2, '0');
  const stamp = `${date.getFullYear()}${z(date.getMonth() + 1)}${z(date.getDate())}-${z(date.getHours())}${z(date.getMinutes())}`;
  const name = (entity || t('export.all_file')).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]+/g, '-').toLowerCase();
  return `${t('export.file')}_${name}_${stamp}.${extension}`;
}

// ---- data: switches.json, the faceplate of each switch, vlans.json

async function loadSwitches(doc, entity, progress) {
  const list = doc.switches.filter((s) => !entity || s.entity === entity);
  let done = 0;
  const result = await Promise.all(list.map(async (sw) => {
    let face = null;
    try {
      if (sw.path) face = withDeskVerdicts(await loadFaceplate(sw.path));
    } catch (error) {
      if (!(error instanceof DataError)) throw error;   // unreadable faceplate: counted as « sans données » at the end
    }
    done += 1;
    progress(done / list.length, t('export.reading', { done, total: list.length }));
    const whole = (p) => (face && aggregateOf(face, p)) || {};
    return { sw, aggregate: (p) => whole(p).name || '', stp: (p) => whole(p).stp_state || p.stp_state || '', device: face ? face.device : {}, ports: face ? face.ports : [], missing: !face };
  }));
  const order = doc.entities.map((e) => e.id);
  return result.sort((a, b) => order.indexOf(a.sw.entity) - order.indexOf(b.sw.entity)
    || a.sw.name.localeCompare(b.sw.name, language(), { numeric: true }));
}

function counts(ports, days) {
  const live = ports.filter(up);
  return {
    ports: ports.length,
    up: live.length,
    down: ports.filter((p) => !up(p) && p.admin_status !== 'down').length,
    free: ports.filter((p) => isFree(p, days)).length,
    disabled: ports.filter((p) => p.admin_status === 'down').length,
    occupation: ports.length ? Math.round((live.length / ports.length) * 1000) / 10 : 0,
    links10g: live.filter((p) => p.speed_bps >= 1e10).length,
    errors: ports.filter((p) => errorRate(p) > 0).length,
    outages: ports.reduce((a, p) => a + (p.outages_24h || 0), 0),
    busy: live.filter((p) => (p.utilisation_percent || 0) >= 70).length,
    half: live.filter((p) => p.duplex === 'half').length,
    slow: live.filter((p) => p.speed_bps && p.speed_bps <= 1e8).length,
    desk: ports.filter((p) => p.desk_switch).length,
    devices: ports.reduce((a, p) => a + (p.devices || []).length, 0),
  };
}

const stateText = (p) => (p.admin_status === 'down' ? t('export.disabled') : p.oper_status);   // as 2.10.1: up / down
const nativeVlan = (p) => ((p.vlans || []).find((v) => !v.tagged) || {}).vlan ?? '';

function portRow(s, p, days, now) {
  const live = up(p);
  const value = {
    entity: s.sw.entity, switch: s.sw.name, switch_ip: s.sw.hostname || '', model: s.sw.model || '', member: p.member ?? '', port: p.short_name || p.name,
    full_name: p.name, type: (p.medium || '').toUpperCase(), description: p.description || '', state: stateText(p),
    speed: live ? mbps(p.speed_bps) : null, duplex: live && p.duplex ? code('duplex', p.duplex) : '', native_vlan: nativeVlan(p),
    vlans: (p.vlans || []).map((v) => (v.tagged ? t('export.tagged', { vlan: v.vlan }) : v.vlan)).join(', '), utilisation: live ? p.utilisation_percent ?? null : null,
    in: live ? round2((p.traffic_in_bps || 0) / 1e6) : null, out: live ? round2((p.traffic_out_bps || 0) / 1e6) : null,
    errors: errorRate(p) || 0, outages: p.outages_24h || 0, since: p.status_changed_at ? duration(now - p.status_changed_at) : '',
    stp: s.stp(p), aggregate: s.aggregate(p), idle_days: live || p.idle_seconds === null || p.idle_seconds === undefined ? null : Math.floor(p.idle_seconds / 86400),
    free_port: isFree(p, days) ? (p.never_up ? t('export.free_never') : t('export.yes')) : '', poe: p.poe ? t(`export.poe.${p.poe}`) : '',
    neighbours: (p.neighbours || []).map((n) => `${n.name}${n.port ? ` (${n.port})` : ''}`).join(' | '), macs: p.mac_count ?? null,
    devices: (p.devices || []).map((d) => [d.name, d.ip, d.mac].filter(Boolean).join(' ')).join(' | '),
    device_types: [...new Set((p.devices || []).map((d) => code('device_type', d.type)))].join(', '), optical: p.optical_dbm ?? null,
    module: p.transceiver || '', desk_switch: p.desk_switch ? capital(code('desk_switch_level', p.desk_switch.level)) + (deskToCheck(p) ? ` (${t('export.check_on_site')})` : '') : '',
  };
  return PORT_COLUMNS.map(([key]) => value[key] ?? '');
}

function tables(doc, list, days, now) {
  const entities = [...new Set(list.map((s) => s.sw.entity))];
  const entityName = (id) => {
    const e = doc.entities.find((x) => x.id === id);
    return e && e.full_name && e.full_name !== id ? `${id} (${e.full_name})` : id;
  };
  const line = (label, group, c, models) => [label, group.length, group.filter((s) => !s.sw.reachable).length, c.ports, c.up, c.down, c.free, c.disabled,
    c.occupation, c.links10g, c.errors, c.outages, c.busy, c.half, c.slow, c.desk, c.devices, models];
  const summary = entities.map((id) => {
    const group = list.filter((s) => s.sw.entity === id);
    const models = Object.entries(group.reduce((a, s) => ({ ...a, [s.sw.model || '?']: (a[s.sw.model || '?'] || 0) + 1 }), {}))
      .sort((a, b) => b[1] - a[1]).map(([m, k]) => `${k} × ${m}`).join(', ');
    return line(entityName(id), group, counts(group.flatMap((s) => s.ports), days), models);
  });
  if (entities.length > 1) summary.push(line(t('export.total'), list, counts(list.flatMap((s) => s.ports), days), ''));
  const switches = list.map((s) => {
    const c = counts(s.ports, days);
    return [s.sw.entity, s.sw.name, s.sw.hostname || '', s.sw.model || '', s.sw.location || '', s.sw.reachable ? t('export.yes') : t('export.no_caps'),
      s.device.version || '', s.device.serial || '', s.device.uptime_seconds ? duration(s.device.uptime_seconds) : '', c.ports, c.up, c.down, c.free,
      c.disabled, c.occupation, c.errors, c.outages, c.busy, c.half, c.slow, c.desk, c.devices];
  });
  const ports = list.flatMap((s) => s.ports.map((p) => portRow(s, p, days, now)));
  const attention = [];
  list.filter((s) => !s.sw.reachable).forEach((s) => attention.push([s.sw.entity, s.sw.name, '', 'unreachable', '']));
  list.forEach((s) => s.ports.forEach((p) => {
    const add = (kind, detail) => attention.push([s.sw.entity, s.sw.name, p.short_name || p.name, kind, detail + (p.description ? ` · ${p.description}` : '')]);
    if (errorRate(p) > 0) add('errors', `${number(errorRate(p), 1)} /s`);
    if (p.outages_24h > 0) add('outages', String(p.outages_24h));
    if (up(p) && (p.utilisation_percent || 0) >= 70) add('busy', `${number(p.utilisation_percent, 1)} %`);
    if (up(p) && p.duplex === 'half') add('half_duplex', code('duplex', p.duplex));
    if (up(p) && p.speed_bps && p.speed_bps <= 1e8 && (p.neighbours || []).some((n) => n.network)) add('slow_link', `${mbps(p.speed_bps)} Mb/s`);
    if (deskToCheck(p)) add('desk_switch', t('export.check_on_site'));
    if (p.poe === 'fault') add('poe_fault', t('export.poe_fault_detail'));
  }));
  attention.sort((a, b) => ATTENTION.indexOf(a[3]) - ATTENTION.indexOf(b[3]));
  return { summary, switches, ports, attention: attention.map((a) => [a[0], a[1], a[2], t(`export.attention.${a[3]}`), a[4]]) };
}

function vlanTables(vlans, doc, entity) {
  if (!vlans) return null;
  const byId = new Map((vlans.switches || []).map((s) => [s.device_id, s]));
  const summary = [];
  const ports = [];
  [...vlans.vlans].sort((a, b) => a.vlan - b.vlan).forEach((v) => {
    let switches = 0;
    let access = 0;
    let accessUp = 0;
    let links = 0;
    let devices = 0;
    v.switches.forEach((m) => {
      const s = byId.get(m.device_id);
      if (!s || (entity && s.entity !== entity)) return;
      switches += 1;
      const portOf = new Map(s.ports.map((p) => [p.port_id, p]));
      [[m.access_ports, 'access'], [m.trunk_ports, 'link']].forEach(([list, role]) => (list || []).forEach((id) => {
        const p = portOf.get(id);
        if (!p) return;
        if (role === 'access') {
          access += 1;
          if (p.state === 'up') accessUp += 1;
          devices += p.devices || 0;
        } else links += 1;
        ports.push([v.vlan, v.name || '', s.entity, s.name, p.port, t(`export.role.${role}`), p.state, p.description || '', p.neighbour || '', p.devices || 0]);
      }));
    });
    if (switches) summary.push([v.vlan, v.name || '', (v.other_names || []).filter((n) => n !== v.name).join(', '), switches, access, accessUp, links, devices]);
  });
  return { summary, ports };
}

// ---- formats

const alertStyle = (head, value) => {
  if (typeof value !== 'number' || !value) return STYLE.normal;
  if ([header('in_error'), header('unreachable'), header('half_duplex'), header('errors')].includes(head)) return STYLE.alert;
  if ([header('outages'), header('busy'), header('slow'), header('desk_switches')].includes(head)) return STYLE.warning;
  return STYLE.normal;
};

function excel(T, V, title, days, date) {
  const total = (row) => row[0] === t('export.total');
  const sheets = [
    { name: t('export.sheet.summary'), columns: columns(SUMMARY_COLUMNS, days), rows: T.summary, title, style: alertStyle, total },
    { name: t('export.sheet.switches'), columns: columns(SWITCH_COLUMNS, days), rows: T.switches, style: alertStyle },
  ];
  if (T.ports.length) sheets.push({ name: t('export.sheet.ports'), columns: columns(PORT_COLUMNS, days), rows: T.ports, style: alertStyle });
  if (V && V.summary.length) {
    sheets.push({ name: t('export.sheet.vlans'), columns: columns(VLAN_COLUMNS, days), rows: V.summary });
    sheets.push({ name: t('export.sheet.vlan_ports'), columns: columns(VLAN_PORT_COLUMNS, days), rows: V.ports });
  }
  return workbook(sheets, date);
}

function csv(columnList, rows, days) {
  // numbers with the decimal separator of the reader (Excel in French reads « 0,5 »)
  const cells = rows.map((r) => r.map((v) => (typeof v === 'number' ? number(v, 2).replace(/\s/g, '') : v)));
  return new Blob(['\ufeff', toCsv(columns(columnList, days).map((c) => c[0]), cells)], { type: 'text/csv;charset=utf-8' });
}

function report(T, V, title, organisation, days, withPorts) {
  const cell = (v) => html`<td class="${typeof v === 'number' ? 'n' : ''}">${typeof v === 'number' ? number(v, 2) : v}</td>`;
  const table = (heads, rows, className = '') => html`<table class="${className}"><thead><tr>${heads.map((h) => html`<th>${h}</th>`)}</tr></thead>
    <tbody>${rows.map((r) => html`<tr class="${r[0] === t('export.total') ? 'total' : ''}">${r.map(cell)}</tr>`)}</tbody></table>`;
  const pick = PDF_PORT_COLUMNS.map((k) => PORT_COLUMNS.findIndex((c) => c[0] === k));
  return html`<div class="head"><div><h1>${title}</h1><p>${t('export.source')}${organisation ? ` · ${organisation}` : ''}</p></div></div>
    <h2>${t('export.sheet.summary')}</h2>${table(columns(SUMMARY_COLUMNS, days).map((c) => c[0]), T.summary)}
    <h2>${t('export.attention_title', { count: T.attention.length })}</h2>
    ${T.attention.length ? table(['entity', 'switch', 'port', 'finding', 'detail'].map((k) => header(k)), T.attention) : html`<p class="none">${t('export.no_attention')}</p>`}
    <h2>${t('export.sheet.switches')}</h2>${table(columns(SWITCH_COLUMNS, days).map((c) => c[0]), T.switches)}
    ${V && V.summary.length ? html`<h2 class="new-page">${t('export.vlans_title', { count: V.summary.length })}</h2>${table(VLAN_COLUMNS.map((c) => header(c[0])), V.summary)}` : ''}
    ${withPorts && T.ports.length ? html`<h2 class="new-page">${t('export.ports_title', { count: T.ports.length })}</h2>
      ${table(pick.map((i) => header(PORT_COLUMNS[i][0])), T.ports.map((r) => pick.map((i) => r[i])), 'ports')}` : ''}
    <p class="note">${t('export.note')}</p>`;
}

// Also used by the health report of the network.
export function printReport(body, title) {
  let frame = document.getElementById('export-frame');
  if (frame) frame.remove();
  frame = document.createElement('iframe');
  frame.id = 'export-frame';
  frame.className = 'print-frame';
  frame.title = t('export.title');
  frame.addEventListener('load', () => {
    const page = frame.contentDocument;
    page.documentElement.lang = language();
    page.title = title;
    render(page.body, body);
    frame.contentWindow.focus();
    frame.contentWindow.print();
  }, { once: true });
  frame.src = new URL('../print/export.html', import.meta.url).href;
  document.body.append(frame);
}

// ---- dialog

export async function openExport() {
  const doc = await load('switches');
  let dialog = document.getElementById('export-dialog');
  if (!dialog) {
    dialog = document.createElement('dialog');
    dialog.id = 'export-dialog';
    dialog.className = 'modal export-dialog';
    document.body.append(dialog);
  }
  const count = (id) => doc.switches.filter((s) => s.entity === id).length;
  const entities = doc.entities.filter((e) => count(e.id));
  const format = (value, checked) => html`<label><input type="radio" name="format" value="${value}" ${checked ? html`checked` : ''}>
    <span><b>${t(`export.format.${value}`)}</b><small>${t(`export.format.${value}_help`)}</small></span></label>`;
  render(dialog, html`<form method="dialog" id="export-form">
    <div class="dialog-head"><h2>${t('export.title')}</h2><button class="dialog-close" value="close" title="${t('common.close')}">×</button></div>
    <div class="dialog-label">${t('export.entity')}</div>
    <div class="export-choices"><label><input type="radio" name="entity" value="" checked><span>${t('export.all', { count: doc.switches.length })}</span></label>
      ${entities.map((e) => html`<label><input type="radio" name="entity" value="${e.id}"><span>${e.name} (${count(e.id)})</span></label>`)}</div>
    <div class="dialog-label">${t('export.format_label')}</div>
    <div class="export-choices export-formats">${format('xlsx', true)}${format('csv', false)}${format('pdf', false)}</div>
    <label class="export-check"><input type="checkbox" id="export-ports" checked> ${t('export.with_ports')}</label>
    <label class="export-check"><input type="checkbox" id="export-vlans" checked> ${t('export.with_vlans')}</label>
    <div class="export-progress" id="export-progress" hidden><i></i><span></span></div>
    <div class="dialog-foot"><button type="button" class="button ghost" value="close" id="export-close">${t('common.close')}</button>
      <button type="submit" class="button" id="export-go" value="ok">${t('export.go')}</button></div></form>`);
  const box = dialog.querySelector('#export-progress');
  const bar = box.querySelector('i');
  const go = dialog.querySelector('#export-go');
  const progress = (share, text) => {
    bar.style.width = `${Math.round(share * 100)}%`;
    box.querySelector('span').textContent = text;
  };
  dialog.querySelector('#export-close').addEventListener('click', () => dialog.close());
  dialog.querySelector('#export-form').addEventListener('submit', async (event) => {
    if (!event.submitter || event.submitter.value !== 'ok') return;
    event.preventDefault();
    const form = new FormData(event.target);
    const entity = String(form.get('entity') || '');
    const kind = String(form.get('format'));
    const withPorts = dialog.querySelector('#export-ports').checked || kind === 'csv';
    const withVlans = dialog.querySelector('#export-vlans').checked;
    const days = Number(pref('free_days')) || 30;
    box.hidden = false;
    go.disabled = true;
    progress(0, t('export.reading_start'));
    try {
      const now = new Date();
      const list = await loadSwitches(doc, entity, progress);
      const T = tables(doc, list, days, doc.generated_at || now.getTime() / 1000);
      if (!withPorts) T.ports = [];
      const V = withVlans ? vlanTables(await loadOptional('vlans'), doc, entity) : null;
      const e = doc.entities.find((x) => x.id === entity);
      const scope = entity ? `${entity}${e && e.full_name && e.full_name !== entity ? ` (${e.full_name})` : ''}` : t('export.all_entities');
      const title = `${appTitle(doc.organisation)} - ${scope} - ${dateText(now)}`;
      progress(1, t('export.preparing'));
      if (kind === 'csv') {
        download(csv(PORT_COLUMNS, T.ports, days), fileName(entity, 'csv', now));
        if (V && V.ports.length) setTimeout(() => download(csv(VLAN_PORT_COLUMNS, V.ports, days), fileName(entity, 'csv', now).replace(/\.csv$/, '-vlans.csv')), 600);
      } else if (kind === 'xlsx') download(excel(T, V, title, days, now), fileName(entity, 'xlsx', now));
      else printReport(report(T, V, title, doc.organisation, days, withPorts), title);
      const missing = list.filter((s) => s.missing).length;
      progress(1, t('export.done', { switches: list.length, ports: list.reduce((a, s) => a + s.ports.length, 0) })
        + (V ? t('export.done_vlans', { count: V.summary.length }) : '') + (missing ? t('export.done_missing', { count: missing }) : '')
        + (kind === 'pdf' ? t('export.done_pdf') : '.'));
    } catch (error) {
      if (!(error instanceof Error)) throw error;
      progress(0, t('export.failed', { message: error.message }));
    }
    go.disabled = false;
  });
  dialog.showModal();
}
