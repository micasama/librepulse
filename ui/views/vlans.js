// vlans.js - VLANs of the network: list, then for one VLAN the access, voice and trunk ports of every switch.
// micasama - GPL-3.0-or-later

import { html, render } from '../core/html.js';
import { t } from '../core/i18n.js';
import { load } from '../core/data.js';
import { link } from '../core/router.js';
import { pageHeader, empty, chip } from '../components/ui.js';

function portList(sw, ids, ports) {
  return ids.map((id) => {
    const p = ports.get(id);
    if (!p) return '';
    const level = p.state === 'up' ? 'ok' : p.state === 'admin_down' ? 'muted' : 'muted';
    return html`<a class="vlan-port vlan-port-${level}" href="${link(['switch', sw.device_id], { port: id })}"
      title="${[p.description, p.neighbour, p.devices ? t('vlans.devices', { count: p.devices }) : ''].filter(Boolean).join(' · ')}">${p.port}</a>`;
  });
}

function detail(doc, vlan) {
  const switches = new Map(doc.switches.map((s) => [s.device_id, s]));
  const rows = vlan.switches.map((entry) => {
    const sw = switches.get(entry.device_id);
    if (!sw) return '';
    const ports = new Map(sw.ports.map((p) => [p.port_id, p]));
    return html`<div class="vlan-switch"><div><a href="${link(['switch', sw.device_id])}"><b>${sw.name}</b></a><small>${sw.entity}</small></div>
      <div>${entry.access_ports.length ? html`<p><span class="label">${t('vlans.access', { count: entry.access_ports.length })}</span>${portList(sw, entry.access_ports, ports)}</p>` : ''}
        ${entry.voice_ports.length ? html`<p><span class="label">${t('vlans.voice', { count: entry.voice_ports.length })}</span>${portList(sw, entry.voice_ports, ports)}</p>` : ''}
        ${entry.trunk_ports.length ? html`<p><span class="label">${t('vlans.trunk', { count: entry.trunk_ports.length })}</span>${portList(sw, entry.trunk_ports, ports)}</p>` : ''}</div></div>`;
  });
  return html`${pageHeader(`VLAN ${vlan.vlan}${vlan.name ? ` · ${vlan.name}` : ''}`, vlan.other_names.length ? t('vlans.other_names', { names: vlan.other_names.join(', ') }) : '')}
    <a class="back" href="${link(['vlans'])}">${t('vlans.back')}</a>
    <section class="card">${rows.length ? rows : empty(t('home.nothing'))}</section>`;
}

export async function show(main, route) {
  const doc = await load('vlans');
  const wanted = route.parts[1];
  if (wanted !== undefined) {
    const vlan = doc.vlans.find((v) => String(v.vlan) === wanted);
    render(main, vlan ? detail(doc, vlan) : html`${pageHeader('VLAN')}${empty(t('vlans.unknown', { vlan: wanted }))}`);
    return;
  }
  render(main, html`${pageHeader(t('vlans.title'), t('vlans.subtitle', { count: doc.vlans.length }))}
    <div class="filters"><input type="search" class="quick-filter" id="vlan-filter" placeholder="${t('vlans.filter')}" aria-label="${t('vlans.filter')}"></div>
    <div class="vlan-grid">${doc.vlans.map((v) => {
      const access = v.switches.reduce((n, s) => n + s.access_ports.length, 0);
      const voice = v.switches.reduce((n, s) => n + s.voice_ports.length, 0);
      return html`<a class="vlan-card" href="${link(['vlans', v.vlan])}" data-search="${`${v.vlan} ${v.name} ${v.other_names.join(' ')}`.toLowerCase()}">
        <b>${v.vlan}</b> <span class="vlan-name">${v.name}</span>
        <small>${t('vlans.summary', { switches: v.switches.length, access })}${voice ? html` ${chip('info', t('vlans.voice', { count: voice }))}` : ''}</small></a>`;
    })}</div>`);
  main.querySelector('#vlan-filter').addEventListener('input', (event) => {
    const q = event.target.value.trim().toLowerCase();
    main.querySelectorAll('.vlan-card').forEach((c) => { c.hidden = q !== '' && !c.dataset.search.includes(q); });
  });
}
