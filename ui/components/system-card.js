// system-card.js - a virtual machine or a server seen through its operating system: icon and version of the system, processor,
// memory and traffic, network, outages, DHCP scopes, sessions; and the virtual machines of a host. What LibreNMS does not
// read is not shown.
// micasama - GPL-3.0-or-later

import { html } from '../core/html.js';
import { t } from '../core/i18n.js';
import { bitRate, duration, number, percent, speed } from '../core/format.js';
import { link } from '../core/router.js';
import { osIcon } from '../core/os-icons.js';
import { gaugeLevel, known, machineHealth, machineLink, machineName, otherReasons, reasonText, size } from '../core/equipment.js';
import { alertChips, stateChip } from './alert-notes.js';
import { volumeGauge } from './equipment-drawing.js';
import { programsBrief } from './programs.js';

const SCOPES = 6;    // DHCP scopes and volumes on the card; all of them are on the page of the machine
const VOLUMES = 4;
const HYPERVISORS = { vmware: 'VMware', hyperv: 'Hyper-V', kvm: 'KVM', xen: 'Xen', virtualbox: 'VirtualBox' };

const ring = (value, level) => html`<svg class="os-ring level-${level}" viewBox="0 0 44 44" aria-hidden="true"><circle cx="22" cy="22" r="18"/>${value === null ? '' : html`<circle class="part" cx="22" cy="22" r="18" stroke-dasharray="${(Math.min(value, 100) * 1.131).toFixed(1)} 200" transform="rotate(-90 22 22)"/>`}<text x="22" y="26.5" text-anchor="middle">${value === null ? '–' : Math.round(value)}</text></svg>`;

// « 21H2 · build 20348 », « kernel 6.12.4 »
export const osDetail = (os) => [os.release, os.build && t('equipment.os.build', { value: os.build }), os.kernel && t('equipment.os.kernel', { value: os.kernel })].filter(Boolean).join(' · ');
export const osName = (os) => os.name || t('common.unknown');
export const virtualTag = (os) => (os && os.hypervisor ? html`<span class="os-tag">${t('equipment.os.virtual', { host: HYPERVISORS[os.hypervisor] || os.hypervisor })}</span>` : '');

// The card that carries the traffic: the one shown in short.
const busiest = (m) => m.ports.filter((p) => p.up).reduce((best, p) => (!best || (p.in_bps || 0) + (p.out_bps || 0) > (best.in_bps || 0) + (best.out_bps || 0) ? p : best), null);

export function meters(m) {
  const main = busiest(m);
  const used = m.memory_percent !== null && m.memory_bytes ? t('equipment.used_of', { used: size(m.memory_bytes * (m.memory_percent / 100), 1024), size: size(m.memory_bytes, 1024) }) : '';
  const cells = [
    m.cpu_percent === null ? '' : html`<div>${ring(m.cpu_percent, 'load')}<span><b>${t('equipment.cpu')}</b><small>${m.cpu_count ? t('equipment.cpus_short', { count: m.cpu_count }) : percent(m.cpu_percent, 0)}</small></span></div>`,
    m.memory_percent === null ? '' : html`<div>${ring(m.memory_percent, m.memory_percent >= 90 ? 'warning' : 'memory')}<span><b>${t('equipment.memory')}</b><small>${used}</small></span></div>`,
    main && main.in_bps !== null && main.out_bps !== null ? html`<div class="os-net"><span><b>↓ ${bitRate(main.in_bps)}</b><b>↑ ${bitRate(main.out_bps)}</b><small>${main.speed_bps ? t('equipment.os.link', { speed: speed(main.speed_bps) }) : ''}</small></span></div>` : '',
  ].filter(Boolean);
  return cells.length ? html`<div class="os-meters">${cells}</div>` : '';
}

// place: the switch port that sees it (placeOf), or null
export function systemFacts(m, place) {
  const main = m.members[0];
  const card = busiest(m);
  const pool = (kind) => m.memory_pools.find((p) => p.kind === kind);
  const share = (p) => (p && p.percent !== null ? t('equipment.os.share', { percent: number(p.percent), size: size(p.total_bytes, 1024) }) : '');
  const cached = pool('cached');
  const rows = [
    ['address', main.address], ['uptime', main.reachable && main.uptime_seconds ? duration(main.uptime_seconds) : ''],
    ['processor', m.cpu_model], [m.os && m.os.family === 'windows' ? 'committed' : 'swap', share(pool('swap') || pool('virtual'))],
    ['cached', cached && cached.used_bytes ? size(cached.used_bytes, 1024) : ''], ['card', card ? html`<code>${card.mac}</code>` : ''],
    ['sessions', m.sessions === null ? '' : number(m.sessions)], ['processes', m.processes === null ? '' : number(m.processes)],
    ['outages', m.outages_30d === null ? '' : number(m.outages_30d)],
    ['seen_by', place ? html`<a href="${link(['switch', place.switch.device_id], { port: place.port_id })}">${place.switch.name} · ${place.port}</a>` : ''],
  ].filter(([, value]) => value !== '' && value !== null && value !== undefined);
  return html`<dl class="os-facts">${rows.map(([key, value]) => html`<div><dt>${t(`equipment.os.fact.${key}`)}</dt><dd${typeof value === 'string' ? html` title="${value}"` : ''}>${value}</dd></div>`)}</dl>`;
}

export function dhcpScopes(m, all = false) {
  const busy = all ? m.dhcp : m.dhcp.filter((s) => s.used).slice(0, SCOPES);
  if (!m.dhcp.length) return '';
  const given = m.dhcp.reduce((n, s) => n + (s.used || 0), 0);
  const line = (s) => {
    const total = s.used === null || s.free === null ? null : s.used + s.free;
    const part = total ? Math.round((100 * s.used) / total) : 0;
    return html`<span class="level-${gaugeLevel(part)}"><code>${s.network}</code><i><u data-w="${part}"></u></i><b>${known(s.used, '').trim()}${total === null ? '' : `/${number(total)}`}</b></span>`;
  };
  return html`<h3 class="os-sub">${t('equipment.os.dhcp', { count: m.dhcp.length })} <small>${t('equipment.os.leases', { count: given })}</small></h3><div class="os-scopes">${busy.map(line)}</div>`;
}

const GUEST_LEVELS = { on: 'ok', suspended: 'warning' };
export function guestList(m) {
  if (!m.guests.length) return '';
  const on = m.guests.filter((g) => g.state === 'on').length;
  const about = (g) => [g.cpus && t('equipment.os.vcpus', { count: g.cpus }), g.memory_bytes && size(g.memory_bytes, 1024)].filter(Boolean).join(' · ');
  return html`<h3 class="eq-title">${t('equipment.os.guests')} <small>${t('equipment.os.guests_on', { on: number(on), total: number(m.guests.length) })}</small></h3>
    <div class="vm-grid">${m.guests.map((g) => html`<div class="vm-chip${g.state === 'off' ? ' off' : ''}">${osIcon(g.family, 20)}<span><b title="${g.name}">${g.name || t('equipment.unnamed')}</b><small>${g.system || t('equipment.os.unknown_system')}</small></span><small>${about(g)}</small><i class="ups-dot ${GUEST_LEVELS[g.state] || 'muted'}" title="${t(`equipment.os.state.${g.state}`)}"></i></div>`)}</div>`;
}

export function systemCard(m, place) {
  const health = machineHealth(m);
  const os = m.os || { family: '', name: '', release: '', build: '', kernel: '', hypervisor: '' };
  return html`<section class="card os-card level-${health.level}"><header>${osIcon(os.family, 30)}<div class="os-id"><h2><a href="${machineLink(m)}">${machineName(m)}</a></h2><b>${m.os ? osName(os) : t('equipment.os.unknown_system')}</b><small>${osDetail(os)}</small></div>
      <div class="os-tags">${stateChip(m, health, 'offline')}${virtualTag(m.os)}</div></header>
    ${otherReasons(m).length || m.ignored.length ? html`<p class="os-reasons">${alertChips(m, otherReasons(m), reasonText)}</p>` : ''}
    <div class="${m.reachable ? '' : 'os-away'}">${meters(m)}${systemFacts(m, place)}${programsBrief(m)}
      ${m.volumes.length ? html`<h3 class="os-sub">${t('equipment.volumes')}</h3><div class="eq-gauges">${[...m.volumes].sort((a, b) => b.percent - a.percent).slice(0, VOLUMES).map(volumeGauge)}</div>` : ''}${dhcpScopes(m)}</div></section>`;
}
