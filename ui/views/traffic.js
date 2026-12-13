// traffic.js - total traffic of the network over 7 days, all ports or access ports only, by entity.
// micasama - GPL-3.0-or-later

import { html, render } from '../core/html.js';
import { t } from '../core/i18n.js';
import { load } from '../core/data.js';
import { bitRate } from '../core/format.js';
import { link } from '../core/router.js';
import { lineChart } from '../components/chart.js';
import { pageHeader, empty } from '../components/ui.js';

export async function show(main, route) {
  const doc = await load('traffic');
  const entities = [...new Set(doc.points.flatMap((p) => Object.keys(p.by_entity || {})))].sort();
  const entity = entities.includes(route.query.get('entity')) ? route.query.get('entity') : '';
  const scope = route.query.get('scope') === 'all' ? 'all' : 'access';
  const value = (p, key) => (entity ? (p.by_entity[entity] || {})[key] : p[key]) ?? null;
  const series = [
    { name: t('traffic.in'), points: doc.points.map((p) => ({ t: p.t, value: value(p, `${scope}_in_bps`) })) },
    { name: t('traffic.out'), points: doc.points.map((p) => ({ t: p.t, value: value(p, `${scope}_out_bps`) })) },
  ];
  const last = doc.points[doc.points.length - 1];
  const peak = Math.max(0, ...series.flatMap((s) => s.points.map((p) => p.value || 0)));
  const choices = ['', ...entities].map((e) => html`<a class="filter${e === entity ? ' on' : ''}" href="${link(['traffic'], { entity: e, scope })}">${e || t('traffic.whole_network')}</a>`);
  render(main, html`${pageHeader(t('traffic.title'), t('traffic.subtitle', { minutes: Math.round(doc.step_seconds / 60) }))}
    <div class="filters">${choices}</div>
    <div class="filters">${['access', 'all'].map((s) => html`<a class="filter${s === scope ? ' on' : ''}" href="${link(['traffic'], { entity, scope: s })}">${t(`traffic.scope.${s}`)}</a>`)}</div>
    ${doc.points.length ? html`<section class="card">${lineChart(series, { label: t('traffic.title') })}
      <p class="help">${t('traffic.now', { in: bitRate(value(last, `${scope}_in_bps`)), out: bitRate(value(last, `${scope}_out_bps`)), peak: bitRate(peak) })}</p></section>`
      : empty(t('traffic.empty'))}`);
}
