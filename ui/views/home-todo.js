// home-todo.js - « À traiter maintenant » widget of the home page (3.0.4): what is wrong at the last reading, one line
// per problem with its switch, its cause and its entity, the most serious first. Same rules as the tiles and the « Avec
// alertes » filter: unreachable switch, component down, ports in error, outages to watch; and the programs watched on the servers.
// micasama - GPL-3.0-or-later

import { html, render } from '../core/html.js';
import { t, code } from '../core/i18n.js';
import { duration, number } from '../core/format.js';
import { link } from '../core/router.js';
import { broadcast, followLink, loopsToSee, loopWord, restlessTrees } from '../core/loops.js';
import { machineLink, machineName, programsToWatch } from '../core/equipment.js';
import { isIgnored } from '../core/choices.js';
import { chip } from '../components/ui.js';
import { outageToWatch } from '../components/faceplate.js';
import { errorLevel, healthWord } from './home-details.js';

function componentsDown(sw) {
  const groups = new Map();
  sw.health_issues.filter((c) => c.state === 'critical').forEach((c) => {
    const kind = `${code('health_category', c.category)} · ${healthWord(c)}`;
    groups.set(kind, [...(groups.get(kind) || []), c.name]);
  });
  return [...groups].map(([kind, names]) => `${kind} (${names.join(', ')})`).join(' ; ');
}

// Problems, most serious first: [{level: critical|warning, rank, weight, sw, text, more, href}]. Nothing is said of the ports and
// components of a switch that does not answer: their reading is old.
// loops: document loops.json or null; a loop comes before everything, since it can take the whole network down.
// equipment: document equipment.json or null, for the programs watched on the servers.
export function problems(switches, loops = null, equipment = null) {
  const programs = (equipment ? equipment.equipment : []).flatMap((m) => programsToWatch(m).map(({ code: kind, item }) => ({
    level: kind === 'program' ? 'critical' : 'warning', rank: kind === 'program' ? 2 : 3, weight: 0, sw: { name: machineName(m), entity: t(`equipment.kind.${m.kind}`) },
    text: t(`home.todo.${kind}`, { name: item.name, duration: duration(Math.max(60, Date.now() / 1000 - item.since)) }), more: t(`equipment.programs.kind.${item.kind}`), href: machineLink(m) })));
  const looped = loopsToSee(loops).map((x) => ({ x, sw: switches.find((s) => s.device_id === x.device_id) })).filter(({ sw }) => sw)
    .map(({ x, sw }) => ({ level: x.level === 'probable' ? 'critical' : 'warning', rank: x.level === 'probable' ? -1 : 3, weight: x.broadcast_per_second || 0, sw,
      text: [loopWord(x), x.port_id ? t('loops.port', { port: x.port }) : '', x.broadcast_per_second ? broadcast(x.broadcast_per_second) : ''].filter(Boolean).join(' · '),
      more: x.connected_to || x.description, href: followLink(x) }));
  // the root is where to start looking: the box under the « Réorganisations du réseau » tile says how
  const trees = restlessTrees(loops).map((x) => ({ x, sw: switches.find((s) => s.device_id === x.root_device_id) })).filter(({ sw }) => sw)
    .map(({ x, sw }) => ({ level: 'warning', rank: 3, weight: 0, sw, text: `${t('loops.tree.title')} · ${t('loops.tree.count', { count: number(x.changes_24h) })}`,
      more: t('loops.tree.night'), href: link(['switch', sw.device_id]) }));
  const rows = switches.flatMap((sw) => {
    const at = (port) => link(['switch', sw.device_id], port ? { port } : {});
    if (!sw.reachable) {
      if (isIgnored(sw)) return [];
      const ago = sw.last_polled_at ? duration(Math.max(60, Math.round(Date.now() / 1000 - sw.last_polled_at))) : '';
      return [{ level: 'critical', rank: 0, weight: 0, sw, text: ago ? t('home.todo.unreachable_since', { ago }) : t('home.unreachable_short'), more: sw.model || '', href: at() }];
    }
    const found = sw.health.state === 'critical'
      ? [{ level: 'critical', rank: 1, weight: sw.health.critical, sw, text: componentsDown(sw) || t('home.component_down'), more: sw.model || '', href: at() }] : [];
    sw.findings.forEach((f) => {
      const more = f.connected_to || f.description || '';
      if (f.kind === 'errors') {
        const level = errorLevel(f) === 'critical' ? 'critical' : 'warning';
        const rate = number(f.errors_per_second, f.errors_per_second < 10 ? 2 : 0);
        found.push({ level, rank: level === 'critical' ? 2 : 3, weight: f.errors_per_second, sw, text: t('home.todo.errors', { count: f.errors_per_second, port: f.port, rate }), more, href: at(f.port_id) });
      } else if (f.kind === 'outages' && outageToWatch(f)) {
        found.push({ level: 'warning', rank: 4, weight: f.outages_24h, sw, text: t('home.todo.outages', { port: f.port, count: f.outages_24h }), more, href: at(f.port_id) });
      }
    });
    return found;
  });
  return [...looped, ...trees, ...programs, ...rows].sort((a, b) => a.rank - b.rank || b.weight - a.weight || a.sw.name.localeCompare(b.sw.name, undefined, { numeric: true }));
}

export function fillTodo(article, w, ctx) {
  const rows = problems(ctx.switches, ctx.loops, ctx.equipment);
  const names = new Map(ctx.entities.map((e) => [e.id, e.name]));
  article.classList.toggle('todo-none', !rows.length);
  render(article.querySelector('.todo-count'), rows.length
    ? html`<b class="todo-badge ${rows[0].level}" title="${t('home.todo.count', { count: rows.length })}" aria-label="${t('home.todo.count', { count: rows.length })}">${rows.length}</b>`
    : chip('ok', t('home.todo.none')));
  article.querySelector('.widget-foot').textContent = t('home.todo.foot');
  render(article.querySelector('.widget-body'), html`<div class="wl-table wl-todo">${rows.map((r) => html`<a class="wl-row" href="${r.href}">
    <i class="todo-dot ${r.level}"></i><b>${r.sw.name}</b><span class="todo-text" title="${r.text}">${r.text}</span>
    <small>${names.get(r.sw.entity) || r.sw.entity || ''}</small><small title="${r.more}">${r.more}</small><span class="todo-go">›</span></a>`)}</div>`);
}
