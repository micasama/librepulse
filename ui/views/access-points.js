// access-points.js - access points monitored by ping, one line each (components/row-list.js), with the switch port they hang
// from: a tab of « Équipements » (views/equipment.js), which writes the page header.
// micasama - GPL-3.0-or-later

import { html, render } from '../core/html.js';
import { t, code } from '../core/i18n.js';
import { load } from '../core/data.js';
import { relative, dateTime, number } from '../core/format.js';
import { link, replaceQuery } from '../core/router.js';
import { downloadCsv } from '../core/csv.js';
import { brandPlate } from '../core/brands.js';
import { icon, tileIcon } from '../core/icons.js';
import { chip } from '../components/ui.js';
import { bindFollowed, followedButton } from '../components/device-dialog.js';
import { alertTools } from '../components/alert-notes.js';
import { offline as isOffline, pointsWithChoices } from '../core/alerts.js';
import { cell, line, mountRows, silent, toned, zone } from '../components/row-list.js';

const PAGE = 50;
const FILTERS = {
  all: () => true,
  offline: (a) => !a.reachable,
  unlocated: (a) => !a.location,
  outages: (a) => a.outages_24h > 0,
};
const POE = { delivering: 'ok', fault: 'critical' };

const levelOf = (a) => (isOffline(a) ? 'critical' : !a.reachable ? 'muted' : a.outages_24h ? 'warning' : 'ok');
const model = (a) => [a.brand, a.model].filter(Boolean).join(' ');

function row(a, siteOf) {
  const at = a.location;
  const outages = a.outages_24h ? t('access_points.cuts', { count: a.outages_24h }) : '';
  return {
    level: levelOf(a), answers: a.reachable, away: !a.reachable, slim: true, name: a.name,
    say: !a.reachable ? silent(a.down_since) : outages || t('access_points.online'),
    plate: brandPlate(a.brand, html`<span class="brand-plate words">${tileIcon('wifi', 22)}</span>`),
    place: [a.ip === a.name ? '' : a.ip, model(a), at ? siteOf({ switch_id: at.switch.device_id }) : '', a.place].filter(Boolean).join(' · '),
    zones: html`<span class="pl-zone pl-port${at ? '' : ' is-warning'}" title="${at ? `${at.switch.name} · ${at.port}` : t('access_points.unlocated')}">${line('port')}${at ? html`<span><b>${at.switch.name}</b><small>${at.port}</small></span>` : html`<b>${t('access_points.unlocated')}</b>`}</span>
      ${zone(html`<span class="pl-wide">${a.poe ? toned('power', code('poe', a.poe), POE[a.poe] || 'muted', `PoE : ${code('poe', a.poe)}`) : ''}</span>${a.outages_24h ? cell(line('outage'), number(a.outages_24h), 'warning', outages) : ''}`)}`,
  };
}

function unfolded(a) {
  const at = a.location;
  const state = a.reachable ? chip('ok', t('access_points.online')) : chip(isOffline(a) ? 'critical' : 'muted', a.down_since ? t('access_points.down_since', { since: relative(a.down_since) }) : t('access_points.offline'), a.down_since ? dateTime(a.down_since) : '');
  const facts = [
    ['IP', html`<code>${a.ip}</code>`], ['MAC', a.mac ? html`<code>${a.mac}</code>` : ''], [t('equipment.find.col.brand'), model(a)], [t('equipment.find.csv.place'), a.place],
    [t('common.switch'), at ? html`<a href="${link(['switch', at.switch.device_id])}">${at.switch.name}</a>` : t('access_points.unlocated')],
    [t('common.port'), !at ? '' : at.port_id === null ? at.port : html`<a href="${link(['switch', at.switch.device_id], { port: at.port_id })}">${at.port}</a>`],
    [t('access_points.source'), at ? `${code('location_source', at.source)} · ${relative(at.last_seen)}` : ''], ['LLDP', at && at.other_lldp_devices ? t('access_points.others', { count: at.other_lldp_devices }) : ''],
    ['PoE', a.poe ? code('poe', a.poe) : ''], [t('access_points.filter.outages'), number(a.outages_24h)],
  ].filter(([, value]) => value);
  return html`<p class="pl-alerts">${state}${a.status_reason && !a.reachable ? html`<small>${a.status_reason}</small>` : ''} ${alertTools(a)} ${followedButton(a, 'modify-button')}</p>
    <dl class="os-facts">${facts.map(([name, value]) => html`<div><dt>${name}</dt><dd>${value}</dd></div>`)}</dl>`;
}

// The list is under #/access-points or under #/equipment?kind=wifi: the filter stays in the address of either.
export async function show(main, route, { siteOf = () => '' } = {}) {
  const doc = pointsWithChoices(await load('access_points'));
  const asked = route.query.get('filter');
  let filter = FILTERS[asked] ? asked : 'all';
  render(main, html`<div id="access-point-list"></div>`);
  mountRows(main.querySelector('#access-point-list'), doc.items, {
    list: 'points', row: (a) => row(a, siteOf), filters: FILTERS, label: (key) => t(`access_points.filter.${key}`), sheet: () => '', body: unfolded, page: PAGE, filter,
    onFilter: (key) => {
      filter = key;
      const kind = route.query.get('kind');
      replaceQuery({ ...(kind ? { kind } : {}), ...(key === 'all' ? {} : { filter: key }) });
    },
    note: html`<button type="button" class="button ghost small" data-action="export">${icon('download', 14)}${t('common.export_csv')}</button>`,
  });
  main.addEventListener('click', (event) => {
    if (!event.target.closest('[data-action="export"]')) return;
    downloadCsv('access-points.csv', [t('access_points.name'), 'IP', 'MAC', t('port.status'), t('port.outages_short'), t('common.switch'), t('common.port'), 'PoE'],
      doc.items.filter(FILTERS[filter]).map((a) => [a.name, a.ip, a.mac || '', a.reachable ? t('access_points.online') : t('access_points.offline'), a.outages_24h,
        a.location ? a.location.switch.name : '', a.location ? a.location.port : '', a.poe ? code('poe', a.poe) : '']));
  });
  bindFollowed(main, (id) => {
    const a = doc.items.find((x) => String(x.device_id) === id);
    return { ...a, location: a.place || '', found: a.found };
  });
}
