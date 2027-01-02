// ups.js - UPSs followed by LibreNMS: one line each (components/ups-rows.js), unfolded into its drawing
// (components/ups-drawing.js), what is to be looked at and the switch port it is plugged into. The list is a tab of « Équipements » (views/equipment.js), those only seen on the network under it;
// one page per UPS (#/ups/<device_id>).
// micasama - GPL-3.0-or-later

import { html, render } from '../core/html.js';
import { t, code } from '../core/i18n.js';
import { loadFaceplate, loadOptional, load, DataError } from '../core/data.js';
import { link } from '../core/router.js';
import { dateTime, duration, number, relative, speed, time } from '../core/format.js';
import { brandPlate, loadBrands } from '../core/brands.js';
import { tileIcon } from '../core/icons.js';
import { librenmsDevice } from '../core/settings.js';
import { loadUps, minutes, otherReasons, placeOf, reasonText, toWatch, upsHealth, upsLink, upsModel, upsName, stateCode, upsState, worst } from '../core/ups.js';
import { alertChips, stateChip } from '../components/alert-notes.js';
import { empty, applyWidths } from '../components/ui.js';
import { setHeader } from '../components/header.js';
import { upsDrawing } from '../components/ups-drawing.js';
import { bindFollowed, followedButton } from '../components/device-dialog.js';

// ---- under the drawing: what it does not show

const TEST_LEVELS = { ok: 'ok', failed: 'critical', warning: 'warning' };

function facts(ups) {
  const b = ups.battery;
  const out = [];
  const add = (level, name, value, help = '') => out.push({ level, name, value, help });
  const day = (at) => new Date(at * 1000).toLocaleDateString(document.documentElement.lang || undefined);
  if (ups.alarms !== null) add(ups.alarms ? 'warning' : 'ok', t('ups.fact.alarms'), ups.alarms ? t('ups.alarms_count', { count: ups.alarms }) : t('ups.none_f'), ups.alarms ? t('ups.alarms_help') : '');
  if (ups.test !== 'unknown') add(TEST_LEVELS[ups.test] || '', t('ups.fact.test'), code('ups_test', ups.test));
  if (b.on_battery_minutes !== null) add(b.on_battery_minutes > 0 ? 'critical' : 'ok', t('ups.fact.on_battery'), minutes(b.on_battery_minutes));
  if (b.replaced_at) add('', t('ups.fact.replaced'), day(b.replaced_at), relativeYears(b.replaced_at));
  if (b.replace_before) add(b.replace_before * 1000 < Date.now() ? 'warning' : '', t('ups.fact.replace_before'), day(b.replace_before));
  if (b.packs !== null) add(b.bad_packs ? 'warning' : '', t('ups.fact.packs'), number(b.packs), b.bad_packs === null ? '' : t('ups.bad_packs', { count: b.bad_packs }));
  ups.outlets.forEach((o) => add(o.on ? 'ok' : '', o.name, t(o.on === null ? 'common.unknown' : o.on ? 'ups.outlet_on' : 'ups.outlet_off')));
  ups.probes.forEach((p) => {
    const bad = (p.high !== null && p.value > p.high) || (p.low !== null && p.value < p.low);
    const unit = p.kind === 'humidity' ? '%' : '°C';
    add(bad ? 'warning' : 'ok', p.name || t('ups.fact.probe'), `${number(p.value, 1)} ${unit}`, p.low === null || p.high === null ? t('ups.fact.probe') : `${t('ups.fact.probe')}, ${t('ups.limits_plain', { low: number(p.low), high: number(p.high) })}`);
  });
  ups.states.forEach((s) => add(s.level === 'info' ? '' : s.level, s.name, s.text));
  return out;
}

// « il y a 2 ans et 7 mois »
function relativeYears(at) {
  const months = Math.floor((Date.now() / 1000 - at) / (30.44 * 86400));
  if (months < 1) return relative(at);
  const [years, rest] = [Math.floor(months / 12), months % 12];
  const parts = [years ? t('ups.years', { count: years }) : '', rest ? t('ups.months', { count: rest }) : ''].filter(Boolean);
  return t('ups.ago', { duration: parts.join(t('ups.and')) });
}

// ---- where it is plugged

const jack = (sure) => html`<svg class="ups-jack${sure ? '' : ' shared'}" width="38" height="34" viewBox="0 0 38 34" aria-hidden="true"><rect x="1" y="1" width="36" height="32" rx="5"/><path class="hole" d="M7 27V12h6V7h12v5h6v15z"/><path class="pins" d="M12 27v-5M17 27v-5M21 27v-5M26 27v-5"/></svg>`;

const relayName = (s) => [s.name || s.ip || s.mac, s.vendor].filter(Boolean).join(', ');

function network(ups, place, port) {
  if (!place) return html`<div class="ups-net none">${t(ups.address ? 'ups.net.unseen' : 'ups.net.no_address', { address: ups.address })}</div>`;
  const shared = place.shared || (port && port.relay);
  const vlan = port ? port.vlans.find((v) => v.tagged === false) || (port.vlans.length === 1 ? port.vlans[0] : null) : null;
  const more = [port && port.oper_status === 'up' ? speed(port.speed_bps) : '', vlan ? `VLAN ${vlan.vlan}` : '', port && port.relay ? '' : shared ? t('device.behind_port', { count: number(shared) }) : ''].filter(Boolean);
  return html`<div class="ups-net"><div class="ups-net-card"><small>${t('ups.net.card')}</small><b>${ups.address}</b><small>${place.mac}</small></div>
    <span class="ups-cable${shared ? ' shared' : ''}"></span>${jack(!shared)}
    <div class="ups-net-port"><small>${t(shared ? 'ups.net.through' : 'ups.net.plugged')}</small><a class="port-name" href="${link(['switch', place.switch.device_id], { port: place.port_id })}"><b>${place.port}</b></a>${place.port_description ? html` <span>${place.port_description}</span>` : ''}<small>${more.join(' · ')}</small>${port && port.relay ? html`<small class="ups-relay">${port.relay.switches.length === 1 ? t('who.relay.through_one', { name: relayName(port.relay.switches[0]) }) : t('who.relay.through')}</small>` : ''}</div>
    <div class="ups-net-switch"><small>${t('common.switch')}</small><a class="ups-switch" href="${link(['switch', place.switch.device_id], { port: place.port_id })}">${place.switch.name} →</a></div></div>`;
}

// ---- one UPS

const alerts = (ups) => html`${stateChip(ups, upsState(ups), stateCode(ups))}${alertChips(ups, otherReasons(ups), (r) => reasonText(r, ups))}`;

// Its drawing, its port and what the drawing does not show.
function content(ups, places) {
  const { place, port } = places.get(ups.device_id);
  const about = [ups.address || ups.hostname, ups.location.length > 1 ? ups.location : '', ups.version && t('ups.card_version', { version: ups.version }), ups.serial && t('ups.serial', { serial: ups.serial })].filter(Boolean);
  const list = facts(ups);
  const old = ups.reachable ? '' : html`<p class="ups-old">${t(ups.down_since ? 'ups.old_since' : 'ups.old', { since: dateTime(ups.down_since), ago: ups.down_since ? duration(Date.now() / 1000 - ups.down_since) : '', time: dateTime(ups.polled_at) })}</p>`;
  return html`<p class="ups-facts">${about.join(' · ')}</p>${old}<div class="ups-scroll">${upsDrawing(ups)}</div>${network(ups, place, port)}
    ${list.length ? html`<div class="ups-tiles">${list.map((f) => html`<div class="ups-tile ${f.level}"><span>${f.name}</span><b>${f.value}</b>${f.help ? html`<small>${f.help}</small>` : ''}</div>`)}</div>` : ''}`;
}

const card = (ups, places) => html`<section class="card ups-card level-${upsHealth(ups).level}"><div class="ups-head">${brandPlate(ups.brand, html`<span class="ups-icon">${tileIcon('battery', 19)}</span>`)}<h2>${upsName(ups)}</h2>
      <span class="ups-model">${upsModel(ups)}</span>${alerts(ups)}${followedButton(ups, 'modify-button push')}</div>${content(ups, places)}</section>`;
// Unfolded in the list.
export const unfoldedUps = (ups, places) => html`<p class="pl-alerts">${alerts(ups)}</p>${content(ups, places)}`;

// The port of each UPS, with its speed and VLAN from the faceplate of the switch (each faceplate is read once).
export async function placesOf(list, endpoints) {
  const [switches, places] = [await load('switches'), new Map()];
  await Promise.all(list.map(async (ups) => {
    const place = placeOf(ups, endpoints);
    const sw = place ? switches.switches.find((s) => s.device_id === place.switch.device_id) : null;
    let port = null;
    if (sw) {
      try {
        port = (await loadFaceplate(sw.path)).ports.find((p) => p.port_id === place.port_id) || null;
      } catch (error) {
        if (!(error instanceof DataError)) throw error;   // the port is named without its speed
      }
    }
    places.set(ups.device_id, { place, port });
  }));
  return places;
}

export async function show(main, route) {
  const [doc, endpoints] = await Promise.all([loadUps(), loadOptional('endpoints'), loadBrands()]);
  const list = doc ? doc.ups : [];
  const one = list.find((u) => String(u.device_id) === route.parts[1]);
  const back = { href: link(['equipment'], { kind: 'ups' }), text: t('ups.back') };
  setHeader(one ? { title: upsName(one), subtitle: [upsModel(one), one.address, one.polled_at ? t('ups.read_at', { time: time(one.polled_at) }) : ''].filter(Boolean).join(' · '), back }
    : { title: t('nav.ups'), subtitle: '', back });
  if (!one) {
    render(main, html`<section class="card">${empty(t('ups.gone'))}<a class="button ghost" href="${back.href}">${back.text}</a></section>`);
    return;
  }
  const places = await placesOf([one], endpoints);
  const external = librenmsDevice(one.device_id);
  render(main, html`<div class="ups-nav">${list.length > 1 ? html`<nav class="fw-tabs">${list.map((u) => html`<a class="${u === one ? 'on' : ''}" href="${upsLink(u)}"${u === one ? html` aria-current="page"` : ''}>${toWatch(u) ? html`<i class="ups-dot ${worst([u])}"></i>` : ''}${upsName(u)}</a>`)}</nav>` : ''}
      ${external ? html`<a class="button ghost push" href="${external}" target="_blank" rel="noopener">${t('ups.open_librenms')} ↗</a>` : ''}</div>
    <div class="ups-list">${card(one, places)}</div>`);
  applyWidths(main);
  bindFollowed(main, () => one);
}
