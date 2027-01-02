// point-rows.js - the access points monitored by ping, one line each (row-list.js), with the switch port they hang from.
// micasama - GPL-3.0-or-later

import { html } from '../core/html.js';
import { t, code } from '../core/i18n.js';
import { relative, dateTime, number } from '../core/format.js';
import { link } from '../core/router.js';
import { brandPlate } from '../core/brands.js';
import { tileIcon } from '../core/icons.js';
import { offline as isOffline } from '../core/alerts.js';
import { chip } from './ui.js';
import { alertTools } from './alert-notes.js';
import { cell, line, portZone, silent, toned, zone } from './row-list.js';

export const pointFilters = {
  all: () => true,
  unlocated: (a) => !a.location,
  outages: (a) => a.outages_24h > 0,
};
const POE = { delivering: 'ok', fault: 'critical' };

const levelOf = (a) => (isOffline(a) ? 'critical' : !a.reachable ? 'muted' : a.outages_24h ? 'warning' : 'ok');
const model = (a) => [a.brand, a.model].filter(Boolean).join(' ');

export function pointRow(a, siteOf) {
  const at = a.location;
  const outages = a.outages_24h ? t('access_points.cuts', { count: a.outages_24h }) : '';
  return {
    list: 'points', level: levelOf(a), answers: a.reachable, away: !a.reachable, slim: true, name: a.name,
    say: !a.reachable ? silent(a.down_since) : outages || t('access_points.online'),
    plate: brandPlate(a.brand, html`<span class="brand-plate words">${tileIcon('wifi', 22)}</span>`),
    place: [a.ip === a.name ? '' : a.ip, model(a), at ? siteOf({ switch_id: at.switch.device_id }) : '', a.place].filter(Boolean).join(' · '),
    zones: html`${portZone(at ? { name: at.switch.name, port: at.port } : null, t('access_points.unlocated'))}
      ${zone(html`<span class="pl-wide">${a.poe ? toned('power', code('poe', a.poe), POE[a.poe] || 'muted', `PoE : ${code('poe', a.poe)}`) : ''}</span>${a.outages_24h ? cell(line('outage'), number(a.outages_24h), 'warning', outages) : ''}`)}`,
  };
}

export function unfoldedPoint(a) {
  const at = a.location;
  const state = a.reachable ? chip('ok', t('access_points.online')) : chip(isOffline(a) ? 'critical' : 'muted', a.down_since ? t('access_points.down_since', { since: relative(a.down_since) }) : t('access_points.offline'), a.down_since ? dateTime(a.down_since) : '');
  const facts = [
    ['IP', html`<code>${a.ip}</code>`], ['MAC', a.mac ? html`<code>${a.mac}</code>` : ''], [t('equipment.find.col.brand'), model(a)], [t('equipment.find.csv.place'), a.place],
    [t('common.switch'), at ? html`<a href="${link(['switch', at.switch.device_id])}">${at.switch.name}</a>` : t('access_points.unlocated')],
    [t('common.port'), !at ? '' : at.port_id === null ? at.port : html`<a href="${link(['switch', at.switch.device_id], { port: at.port_id })}">${at.port}</a>`],
    [t('access_points.source'), at ? `${code('location_source', at.source)} · ${relative(at.last_seen)}` : ''], ['LLDP', at && at.other_lldp_devices ? t('access_points.others', { count: at.other_lldp_devices }) : ''],
    ['PoE', a.poe ? code('poe', a.poe) : ''], [t('access_points.filter.outages'), number(a.outages_24h)],
  ].filter(([, value]) => value);
  return html`<p class="pl-alerts">${state}${a.status_reason && !a.reachable ? html`<small>${a.status_reason}</small>` : ''} ${alertTools(a)}</p>
    <dl class="os-facts">${facts.map(([name, value]) => html`<div><dt>${name}</dt><dd>${value}</dd></div>`)}</dl>`;
}
