// health-print.js - the health report of the network on paper (or PDF): every point open, with its steps, then the table by
// switch. Printed from print/export.html by printReport (components/export.js).
// micasama - GPL-3.0-or-later

import { html } from '../core/html.js';
import { t } from '../core/i18n.js';
import { dateTime } from '../core/format.js';
import { appTitle } from '../core/appearance.js';
import { AREAS, GROUPS, bySwitch, say, title } from '../core/network-health.js';
import { changesOf, commandOf, effortOf, placeNote, stateOf, stepText, stepsOf, unknownTexts, where } from './health-steps.js';

const PLACES = 40;   // on paper; the page has them all

function point(check, health, switches) {
  const places = check.code === 'stp_changes' ? [] : check.places.filter((p) => p.switch);
  const line = (n) => {
    const { lead, rest } = stepText(check, n);
    const command = commandOf(check, n, switches);
    return html`<li><b>${lead}</b> ${rest}${command ? html`<br>${command.where} : <code>${command.text}</code>` : ''}${changesOf(check, n) ? html` <i>(${t(`health.changes.${changesOf(check, n)}`)})</i>` : ''}</li>`;
  };
  return html`<section class="checkup-point ${check.group}"><h3>${title(check)}</h3><p class="where">${say(check, 'detail')} · ${where(check, health)}</p>
    <p><b>${t('health.plain')}</b> ${say(check, 'plain')}</p><p>${say(check, 'seen')} ${say(check, 'why')}</p><p><i>${t(`health.effort.${effortOf(check)}`)}</i></p><ol>${stepsOf(check).map(line)}</ol><p><b>${t('health.done')}</b> ${say(check, 'done')}</p>
    ${places.length ? html`<table><tbody>${places.slice(0, PLACES).map((p) => html`<tr><td>${p.switch}</td><td>${p.port}</td><td>${[p.description, p.detail].filter(Boolean).join(' · ')}</td><td>${placeNote(check, p)}</td></tr>`)}</tbody></table>` : ''}
    ${places.length && check.places_total > PLACES ? html`<p class="note">${t('health.more', { count: check.places_total - PLACES })}</p>` : ''}</section>`;
}

export function healthReport(health, doc) {
  const unknown = unknownTexts(health);
  const cell = ({ state, texts }) => (state === 'unread' ? t('health.unread') : texts.join(', ') || t('health.in_order'));
  return html`<div class="head"><div><h1>${t('health.title')} · ${appTitle(doc.organisation)}</h1><p>${t('health.subtitle', { count: doc.switches.length })} · ${dateTime(doc.generated_at)}</p></div></div>
    ${GROUPS.filter((g) => health.groups[g].length).map((g) => html`<h2>${t(`health.group.${g}`)} (${health.groups[g].length})</h2>${health.groups[g].map((c) => point(c, health, doc.switches))}`)}
    <h2>${t('health.group.ok')} (${health.ok.length})</h2><p>${health.ok.map((c) => say(c, 'ok')).join(' · ')}</p>
    ${unknown.length ? html`<p class="note"><b>${t('health.unknown')}</b> ${unknown.join(' · ')}</p>` : ''}
    <h2 class="new-page">${t('health.tab.switches')}</h2><table><thead><tr><th>${t('health.col.switch')}</th><th>${t('health.col.health')}</th>${AREAS.map((a) => html`<th>${t(`health.col.${a}`)}</th>`)}<th>${t('health.col.first')}</th></tr></thead>
    <tbody>${bySwitch(health, doc).map((r) => html`<tr><td><b>${r.sw.name}</b></td><td>${t(`health.state.${stateOf(r)}`)}</td>${AREAS.map((a) => html`<td>${cell(r.cells[a])}</td>`)}<td>${r.first}</td></tr>`)}</tbody></table>
    <p class="note">${t('health.table_note')}</p>`;
}
