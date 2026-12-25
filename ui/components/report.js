// report.js - intervention sheet of a switch, as the 2.10.1 « Fiche d'intervention (PDF) »: identity, faceplate,
// points of attention, links, free ports, every port with a column for notes, useful commands, notes. A4 page,
// filled in a hidden frame (print/report.html, same policy as the page) then printed: « Save as PDF » gives the file.
// micasama - GPL-3.0-or-later

import { html, render } from '../core/html.js';
import { t, code, language } from '../core/i18n.js';
import { duration, number } from '../core/format.js';
import { load } from '../core/data.js';
import { faceplate, isFree, ALERTS, outageToWatch } from './faceplate.js';
import { reportCommands } from './commands.js';
import { pref } from '../core/prefs.js';
import { slowShown, slowVerdict, deskToCheck } from '../core/choices.js';
import { appTitle, DEFAULT_LOGO } from '../core/appearance.js';

const dateText = (date) => new Intl.DateTimeFormat(language(), { dateStyle: 'short', timeStyle: 'short' }).format(date);
const speedText = (bps) => (!bps ? '' : bps >= 1e9 ? `${number(bps / 1e9, 1).replace(/[.,]0$/, '')}G` : `${Math.round(bps / 1e6)}M`);
const errorRate = (p) => (p.errors_in_per_second || 0) + (p.errors_out_per_second || 0);
const toWatch = (p) => Object.values(ALERTS).some((test) => test(p));

function age(seconds) {
  const days = Math.floor((seconds || 0) / 86400);
  return days < 1 ? t('switch.idle_less_day') : days < 60 ? t('switch.idle_days', { count: days }) : days < 365 ? t('switch.idle_months', { count: Math.floor(days / 30) })
    : days < 730 ? t('switch.idle_year') : t('switch.idle_years', { count: Math.floor(days / 365) });
}

// What is wrong with a port, by highlight (er, cp, au), in the words of 2.10.1.
function findings(p) {
  return [
    ALERTS.er(p) ? ['er', t('report.reason.errors', { rate: number(errorRate(p), 2) })] : null,
    outageToWatch(p) ? ['cp', t('report.reason.outages', { count: p.outages_24h }) + (p.watch ? ` (${code('watch', p.watch.reason)}${p.watch.detail ? ` : ${p.watch.detail}` : ''})` : '')] : null,
    (p.utilisation_percent || 0) >= 70 ? ['au', t('report.reason.busy', { value: Math.round(p.utilisation_percent) })] : null,
    deskToCheck(p) ? ['au', t('report.reason.desk_switch')] : null,
    p.poe === 'fault' ? ['au', t('report.reason.poe_fault')] : null,
  ].filter(Boolean);
}

function state(p) {
  const text = p.admin_status === 'down' ? t('report.state.disabled') : p.oper_status === 'up' ? t('report.state.up') : t('report.state.down');
  return p.mixed_medium ? `${text} (${(p.mixed_medium === 'fiber' ? t('report.mixed.fiber') : t('report.mixed.copper'))})` : text;
}

function vlanText(p) {
  const native = p.vlans.filter((v) => !v.tagged).map((v) => String(v.vlan));
  return [...native, ...p.vlans.filter((v) => v.tagged).map((v) => `T${v.vlan}`)].join(' ');
}

function connected(p) {
  if (p.neighbours.length) return p.neighbours.map((n) => `${n.name}${n.port ? ` (${n.port})` : ''}`).join(', ');
  const list = p.devices.slice(0, 3).map((d) => [d.name, d.ip, d.mac].filter(Boolean).join(' ')).join(' · ');
  return list + (p.devices.length > 3 ? ` (+${p.devices.length - 3})` : '');
}

function table(columns, rows, classes = '') {
  return html`<table class="${classes}"><thead><tr>${columns.map((c) => html`<th>${c}</th>`)}</tr></thead>
    <tbody>${rows.map((r) => html`<tr>${r.map((v) => html`<td>${v}</td>`)}</tr>`)}</tbody></table>`;
}

function sheet(doc, entity, organisation, freeDays) {
  const d = doc.device;
  const P = doc.ports.filter((p) => p.medium !== 'management');
  const now = Date.now() / 1000;
  const watched = P.filter(toWatch);
  const links = P.filter((p) => p.neighbours.some((n) => n.network));
  const free = P.filter((p) => isFree(p, freeDays));
  const up = P.filter((p) => p.oper_status === 'up').length;
  const poe = P.filter((p) => p.poe === 'delivering').length;
  const identity = [
    [t('report.entity'), entity ? entity.name : d.entity], [t('report.location'), d.location], [t('report.ip'), d.hostname],
    [t('report.model'), [d.brand, d.model].filter(Boolean).join(' ')], [t('report.version'), d.version], [t('report.serial'), d.serial],
    [t('report.uptime'), d.uptime_seconds !== null && d.uptime_seconds !== undefined ? duration(d.uptime_seconds) : ''],
    [t('report.state_title'), d.reachable ? t('report.reachable') : `${t('report.unreachable')} ${d.status_reason || ''}`],
    [t('report.ports'), t('report.ports_text', { up, total: P.length, free: free.length, days: freeDays }) + (poe ? ` · ${t('report.ports_poe', { count: poe })}` : '')],
  ].filter(([, v]) => v);
  const groups = [['er', t('report.group.errors'), P.filter(ALERTS.er)], ['cp', t('report.group.outages'), P.filter(ALERTS.cp)], ['au', t('report.group.others'), P.filter(ALERTS.au)]]
    .filter(([, , list]) => list.length);
  // slow ports, not judged normal; « À vérifier » first (2.10.1)
  const checked = (p) => slowVerdict(d.device_id, p.port_id) === 'check';
  const slow = P.filter((p) => slowShown(d.device_id, p) && p.oper_status === 'up').sort((a, b) => checked(b) - checked(a) || a.slow_speed_mbps - b.slow_speed_mbps);
  const commands = reportCommands(d);
  const subtitle = [organisation, entity ? entity.name + (entity.full_name && entity.full_name.toLowerCase() !== entity.name.toLowerCase() ? ` (${entity.full_name})` : '') : '']
    .filter(Boolean).join(' · ');
  return html`<div class="head"><img class="logo" src="${pref('logo') || DEFAULT_LOGO}" alt=""><div><h1>${t('report.title', { name: d.name })}</h1><p>${subtitle}</p></div>
      <div class="date">${t('report.printed', { date: dateText(new Date()) })}<br>${t('report.polled', { date: d.last_polled_at ? dateText(new Date(d.last_polled_at * 1000)) : '—' })}</div></div>
    <div class="ident">${identity.map(([k, v]) => html`<div><span>${k}</span><b>${v}</b></div>`)}</div>
    <h2>${t('report.faceplate')}</h2><div class="faceplate-box">${P.length ? faceplate(doc, { freeDays }) : html`<p>${t('report.no_faceplate')}</p>`}</div>
    <div class="legend">${t('report.legend.speed')}<i class="er"></i>${t('report.legend.errors')}<i class="cp"></i>${t('report.legend.outages')}<i class="au"></i>${t('report.legend.others')}<i class="free"></i>${t('report.legend.free', { days: freeDays })}</div>
    <h2>${t('report.attention', { count: watched.length })}</h2>
    ${groups.length ? groups.map(([k, title, list]) => html`<h3 class="${k}">${title} (${list.length})</h3>${table(
      [t('report.col.port'), t('report.col.description'), t('report.col.finding'), t('report.col.connected')],
      list.map((p) => [p.short_name || p.name, p.description || '', findings(p).filter(([kind]) => kind === k).map(([, text]) => text).join(' · '), connected(p)]), `att ${k}`)}`)
      : html`<p class="empty">${t('report.no_attention')}</p>`}
    ${slow.length ? html`<h3>${t('report.slow', { count: slow.length })}</h3>${table([t('report.col.port'), t('report.col.speed'), t('report.col.duplex'), t('report.col.description'), t('report.col.connected'), t('report.col.verdict')],
      slow.map((p) => [p.short_name || p.name, `${p.slow_speed_mbps} Mb/s`, p.duplex ? code('duplex', p.duplex) : '', p.description || '', connected(p), checked(p) ? t('report.to_check') : '—']), 'att')}` : ''}
    <h2>${t('report.links', { count: links.length })}</h2>${links.length ? table(
      [t('report.col.port'), t('report.col.to'), t('report.col.state'), t('report.col.speed'), t('report.col.vlans'), t('report.col.description')],
      links.map((p) => [p.short_name || p.name, p.neighbours.filter((n) => n.network).map((n) => `${n.name}${n.port ? ` (${n.port})` : ''}`).join(', '), state(p),
        speedText(p.oper_status === 'up' ? p.speed_bps : 0), vlanText(p), p.description || ''])) : html`<p class="empty">${t('report.no_link')}</p>`}
    <h2>${t('report.free', { count: free.length, days: freeDays })}</h2>${free.length ? html`<ul class="free-list">${free.map((p) => html`<li><b>${p.short_name || p.name}</b> ${p.never_up ? t('switch.never_up') : age(p.idle_seconds)}${p.description ? ` · ${p.description}` : ''}</li>`)}</ul>`
      : html`<p class="empty">${t('report.none')}</p>`}
    <h2 class="new-page">${t('report.all_ports', { count: P.length })}</h2>${table(
      [t('report.col.port'), t('report.col.description'), t('report.col.state'), t('report.col.speed'), t('report.col.vlan'), t('report.col.poe'), t('report.col.connected_all'), t('report.col.since'), t('report.col.checked')],
      P.map((p) => [html`<b>${p.short_name || p.name}</b>`, p.description || '', state(p) + (toWatch(p) ? ' ⚠' : ''), speedText(p.oper_status === 'up' ? p.speed_bps : 0), vlanText(p),
        p.poe === 'delivering' ? '⚡' : p.poe === 'fault' ? t('report.poe_fault') : '', connected(p), p.status_changed_at ? duration(now - p.status_changed_at) : '', '']), 'ports')}
    ${commands ? html`<h2 class="keep">${t('report.commands', { family: commands.family, port: (P[0] || {}).name || 'port' })}</h2>
      <table class="cmds"><tbody>${commands.lines.map(([label, text]) => html`<tr><td>${label}</td><td><code>${text}</code></td></tr>`)}</tbody></table>` : ''}
    <h2>${t('report.notes')}</h2><div class="notes"><div class="sig"><div>${t('report.technician')}</div><div>${t('report.date')}</div><div>${t('report.ticket')}</div></div>
      ${Array.from({ length: 9 }, () => html`<div class="l"></div>`)}</div>
    <p class="foot">${t('report.foot')}</p>`;
}

// A logo drawn in white for the dark page would not be seen on paper: it gets a dark plate.
function isPale(img) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 48;
  const context = canvas.getContext('2d');
  context.drawImage(img, 0, 0, 48, 48);
  const { data } = context.getImageData(0, 0, 48, 48);
  let [sum, weight] = [0, 0];
  for (let i = 0; i < data.length; i += 4) {
    sum += (0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]) * data[i + 3];
    weight += data[i + 3];
  }
  const full = weight / (255 * 48 * 48) > 0.97;   // a picture with its own background, white or not, is seen as it is
  return weight > 0 && !full && sum / weight > 215;
}

// The logo is read before printing; one that cannot be read is left out.
async function readLogo(img) {
  try {
    await img.decode();
    img.classList.toggle('pale', isPale(img));
  } catch (error) {
    if (!(error instanceof DOMException)) throw error;
    img.remove();
  }
}

// Fills the hidden frame with the sheet and opens the print window.
export async function printReport(doc, freeDays) {
  const switches = await load('switches');
  const known = switches.switches.find((s) => s.device_id === doc.device.device_id);
  const entity = switches.entities.find((e) => e.id === (known ? known.entity : doc.device.entity)) || null;
  let frame = document.getElementById('report-frame');
  if (frame) frame.remove();
  frame = document.createElement('iframe');
  frame.id = 'report-frame';
  frame.className = 'print-frame';
  frame.title = t('report.button');
  frame.addEventListener('load', async () => {
    const page = frame.contentDocument;
    page.documentElement.lang = language();
    page.title = `${t('report.title_short')} - ${doc.device.name} - ${dateText(new Date()).replace(/[/:]/g, '-')}`;
    render(page.body, sheet(doc, entity, appTitle(switches.organisation), freeDays));
    const widest = Math.max(0, ...[...page.querySelectorAll('.faceplate-box svg')].map((svg) => svg.viewBox.baseVal.width || 0));
    page.body.classList.toggle('wide', widest > 1300);   // very wide faceplate (48 SFP + QSFP...): landscape keeps the numbers readable
    await readLogo(page.querySelector('.head .logo'));
    frame.contentWindow.focus();
    frame.contentWindow.print();
  }, { once: true });
  frame.src = new URL('../print/report.html', import.meta.url).href;
  document.body.append(frame);
}
