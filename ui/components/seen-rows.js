// seen-rows.js - a computer, a telephone, a camera… that LibreNMS does not follow: what its switch port says of it, on one line
// (row-list.js): plugged or not, power it takes (PoE), speed, VLAN, cuts. The port is read in the faceplate of the switch, once the
// line is on the screen: fillSeen().
// micasama - GPL-3.0-or-later

import { html } from '../core/html.js';
import { code, t } from '../core/i18n.js';
import { DataError, load, loadFaceplate } from '../core/data.js';
import { bitRate, number, relative, speed } from '../core/format.js';
import { link } from '../core/router.js';
import { brandPlate } from '../core/brands.js';
import { tileIcon } from '../core/icons.js';
import { chip } from './ui.js';
import { LAN, cell, line, portZone, toned, zone } from './row-list.js';

const POE = { delivering: 'ok', fault: 'critical' };
const ports = new Map();   // key of the item => { port, device } of its faceplate, null when it is not there

export const plugged = (x) => ports.get(x.key) || null;
// Alone on its port: what the port says is said of the device.
const alone = (x) => !x.where.behind && !(x.device && x.device.wifi_client);

export async function fillSeen(items) {
  const list = items.filter((x) => !x.followed && x.where && !ports.has(x.key));
  if (!list.length) return [];
  const { switches } = await load('switches');
  const byId = new Map(switches.map((s) => [s.device_id, s]));
  await Promise.all(list.map(async (x) => {
    const at = byId.get(x.where.id);
    let port = null;
    try {
      port = at ? (await loadFaceplate(at.path)).ports.find((p) => p.port_id === x.where.port_id) || null : null;
    } catch (error) {
      if (!(error instanceof DataError)) throw error;   // the line does without its port
    }
    ports.set(x.key, port ? { port, device: port.devices.find((d) => x.macs.includes(d.mac)) || null } : null);
  }));
  return list.filter((x) => ports.get(x.key));
}

const nativeVlan = (p) => p.vlans.find((v) => v.tagged === false) || (p.vlans.length === 1 ? p.vlans[0] : null);

function measures(x) {
  const at = plugged(x);
  if (x.device && x.device.wifi_client) return toned('wifi', 'Wi-Fi', '', t('equipment.seen.wifi'));
  if (x.where.behind) return html`<span class="pl-wide">${cell(line('guests'), number(x.where.behind), '', t('device.behind_port', { count: number(x.where.behind) }))}</span>`;
  if (!at) return '';
  const { port: p } = at;
  const vlan = nativeVlan(p);
  const up = p.oper_status === 'up';
  return html`<span class="pl-wide">${cell(line('speed'), up ? speed(p.speed_bps) : '–', '', `${t('port.speed')} : ${up ? speed(p.speed_bps) : '–'}`)}</span>
    ${vlan ? cell(line('tag'), vlan.vlan, '', `VLAN ${vlan.vlan}`) : ''}
    ${p.poe === 'delivering' || p.poe === 'fault' ? toned('power', 'PoE', POE[p.poe], `PoE : ${code('poe', p.poe)}`) : ''}
    ${p.outages_24h ? cell(line('outage'), number(p.outages_24h), 'warning', `${t('port.outages')} : ${number(p.outages_24h)}`) : ''}`;
}

// The port is up, but the switch has not heard the device lately: the device itself may be asleep, or replaced by another.
const quiet = (x) => Boolean(plugged(x).device && plugged(x).device.present === false);
const isUp = (x) => (!plugged(x) || !alone(x) ? null : plugged(x).port.oper_status !== 'up' ? false : quiet(x) ? null : true);
function say(x) {
  const up = isUp(x);
  if (!x.where) return t('equipment.seen.nowhere');
  if (up === false) return t('equipment.seen.off');
  if (up) return t('equipment.seen.on');
  return plugged(x) && alone(x) && plugged(x).device.last_seen ? t('equipment.seen.before', { ago: relative(plugged(x).device.last_seen) }) : t('equipment.find.seen');
}

export function seenRow(x, { entity, picture }) {
  const name = x.name || x.addresses[0] || x.macs[0] || t('equipment.unnamed');
  return {
    list: 'seen', level: 'muted', slim: true, answers: isUp(x), name, say: say(x),
    plate: brandPlate(x.brand, html`<span class="brand-plate words">${tileIcon(picture, 22)}</span>`),
    place: [code('device_type', x.type), x.addresses[0] === name ? '' : x.addresses[0], x.macs[0] === name ? '' : x.macs[0], entity, x.place].filter(Boolean).join(' · '),
    zones: html`${portZone(x.where, t('equipment.seen.nowhere'))}${zone(x.where ? measures(x) : '')}`,
  };
}

export function unfoldedSeen(x, { entity }) {
  const at = plugged(x);
  const p = at && at.port;
  const on = x.where ? link(['switch', x.where.id], { port: x.where.port_id }) : '';
  const d = x.device;
  const facts = [
    [t('equipment.find.csv.type'), code('device_type', x.type)], ['IP', x.addresses.length ? html`<code>${x.addresses.join(', ')}</code>` : ''], ['MAC', html`<code>${x.macs.join(', ')}</code>`],
    [t('equipment.find.col.brand'), x.brand], [t('equipment.find.csv.entity'), entity], [t('equipment.find.csv.place'), x.place],
    [t('common.switch'), x.where ? html`<a href="${on}">${x.where.name}</a>` : ''], [t('common.port'), x.where ? html`<a href="${on}">${x.where.port}</a>` : ''], [t('common.description'), x.where ? x.where.description : ''],
    [t('port.speed'), p && p.oper_status === 'up' ? speed(p.speed_bps) : ''], ['VLAN', p && nativeVlan(p) ? nativeVlan(p).vlan : ''], ['PoE', p && p.poe ? code('poe', p.poe) : ''],
    [t('port.traffic'), p && p.oper_status === 'up' ? `↓ ${bitRate(p.traffic_in_bps)} · ↑ ${bitRate(p.traffic_out_bps)}` : ''], [t('port.outages'), p ? number(p.outages_24h) : ''],
    [t('device.last_seen'), at && at.device && at.device.last_seen ? relative(at.device.last_seen) : ''], [t('device.proof'), d && d.proof_level ? code('proof_level', d.proof_level) : ''],
  ].filter(([, value]) => value !== '' && value !== null && value !== undefined);
  return html`<p class="pl-alerts">${chip('muted', t('equipment.browse.seen', { count: 1 }))} <small>${t('equipment.seen.help')}</small></p>
    ${x.where && x.where.behind ? html`<p class="note">${t('device.behind_port', { count: number(x.where.behind) })}</p>` : ''}
    <dl class="os-facts">${facts.map(([name, value]) => html`<div><dt>${name}</dt><dd>${value}</dd></div>`)}</dl>`;
}

export const seenLegend = () => html`<span>${line('port')}${t('equipment.seen.key.port')}</span><span>${line('speed')}${t('port.speed')}</span><span>${line('tag')}VLAN</span><span>${line('power')}${t('equipment.seen.key.poe')}</span><span>${line('guests')}${t('equipment.seen.key.behind')}</span><span>${LAN(false)}${t('equipment.seen.on')}</span>`;
