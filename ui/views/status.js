// status.js - health of LibrePulse itself: last run of the engine, LibreNMS schema check, anomalies.
// micasama - GPL-3.0-or-later

import { html, render } from '../core/html.js';
import { t, code } from '../core/i18n.js';
import { loadOptional } from '../core/data.js';
import { dateTime, relative, number } from '../core/format.js';
import { link } from '../core/router.js';
import { chip, pageHeader, makeSortable, empty } from '../components/ui.js';

const LEVEL = { ok: 'ok', degraded: 'warning', blocking: 'critical', off: 'muted', info: 'info', warning: 'warning', error: 'critical', fatal: 'critical' };

export async function show(main) {
  const [meta, schema, anomalies, switches] = await Promise.all([loadOptional('meta'), loadOptional('schema'), loadOptional('anomalies'), loadOptional('switches')]);
  // an anomaly may be about any device of LibreNMS: a link only to a followed switch (the others have no faceplate)
  const followed = new Set(switches ? switches.switches.map((s) => s.device_id) : []);
  const run = meta ? html`<section class="card"><h2>${t('status.run')}</h2><table class="facts"><tbody>
      <tr><th scope="row">${t('status.finished')}</th><td>${dateTime(meta.run.finished_at)} (${relative(meta.run.finished_at)})</td></tr>
      <tr><th scope="row">${t('status.duration')}</th><td>${number(meta.run.duration_seconds, 1)} s · ${t('status.queries', { count: meta.run.database_queries })}</td></tr>
      <tr><th scope="row">${t('status.scope')}</th><td>${code('run_scope', meta.run.scope)}</td></tr>
      <tr><th scope="row">${t('status.engine')}</th><td>${meta.generator.name} ${meta.generator.version} · ${t('footer.contract', { version: meta.contract_version })}</td></tr>
      <tr><th scope="row">${t('status.schema')}</th><td>${meta.librenms.server_version}${meta.librenms.librenms_migration ? html` · <code>${meta.librenms.librenms_migration}</code>` : ''}</td></tr>
      <tr><th scope="row">${t('status.anomalies')}</th><td>${['fatal', 'error', 'warning', 'info'].map((s) => (meta.anomalies[s] ? chip(LEVEL[s], `${meta.anomalies[s]} ${code('severity', s)}`) : ''))}
        ${Object.values(meta.anomalies).every((v) => !v) ? chip('ok', t('status.no_anomaly')) : ''}</td></tr>
    </tbody></table></section>` : html`<section class="card">${empty(t('status.no_meta'))}</section>`;

  const schemaCard = schema ? html`<section class="card"><h2>${t('status.schema')} ${chip(LEVEL[schema.status], code('schema_status', schema.status))}</h2>
      <p class="help">${t(`status.schema_${schema.status}`)}</p>
      <table class="data"><thead><tr><th>${t('status.feature')}</th><th>${t('port.status')}</th><th>${t('status.effects')}</th></tr></thead>
      <tbody>${schema.features.map((f) => html`<tr><td>${code('feature', f.id)}</td><td>${chip(LEVEL[f.status], code('schema_status', f.status))}</td>
        <td>${f.missing.length ? html`<small>${t('status.missing', { list: f.missing.join(', ') })}</small><br>` : ''}
          ${f.effects.map((e) => html`<code>${e.column}</code> : ${e.effect}<br>`)}</td></tr>`)}</tbody></table></section>` : '';

  const items = anomalies ? anomalies.items : [];
  const anomalyCard = html`<section class="card"><h2>${t('status.anomaly_list', { count: items.length })}</h2>
    ${items.length ? html`<div class="table-wrap"><table class="data"><thead><tr><th data-sort="text">${t('status.severity')}</th><th data-sort="text">${t('status.code')}</th>
      <th data-sort="text">${t('status.message')}</th><th data-sort="text">${t('status.subject')}</th><th data-sort="number">${t('status.count')}</th><th data-sort="number">${t('status.last_seen')}</th></tr></thead>
      <tbody>${items.map((a) => html`<tr><td data-value="${['fatal', 'error', 'warning', 'info'].indexOf(a.severity)}">${chip(LEVEL[a.severity], code('severity', a.severity))}</td>
        <td><code>${a.code}</code><br><small>${a.source}</small></td><td>${a.message}</td>
        <td>${a.device_id === null ? '' : followed.has(a.device_id) ? html`<a href="${link(['switch', a.device_id])}">#${a.device_id}</a> ` : `#${a.device_id} `}${a.subject}</td>
        <td data-value="${a.count}">${a.count}</td><td data-value="${a.last_seen}">${relative(a.last_seen)}</td></tr>`)}</tbody></table></div>` : empty(t('status.no_anomaly'))}
    <p class="help">${t('status.anomaly_help')}</p></section>`;

  render(main, html`${pageHeader(t('status.title'), t('status.subtitle'))}${run}${schemaCard}${anomalyCard}`);
  makeSortable(main);
}
