// tv.js - full-screen board for a wall screen: counters and current problems, pages turning by themselves,
// redrawn at every run of the engine.
// micasama - GPL-3.0-or-later

import { html, render } from '../core/html.js';
import { t, code } from '../core/i18n.js';
import { load, loadOptional } from '../core/data.js';
import { time, relative } from '../core/format.js';
import { pref } from '../core/prefs.js';
import { icon } from '../core/icons.js';
import { collect, findingDetail } from './findings.js';
import { componentLabel } from '../components/ui.js';

const PAGE_SIZE = 8;

function problems(doc, aps, links) {
  const list = [];
  doc.switches.filter((s) => !s.reachable).forEach((s) => list.push({ level: 'critical', title: s.name, text: t('switch.unreachable'), place: s.location }));
  doc.switches.filter((s) => s.reachable && s.health.state === 'critical').forEach((s) => list.push({
    level: 'critical', title: s.name, text: s.health_issues.map(componentLabel).join(', '), place: s.location,
  }));
  if (links) {
    const names = new Map(links.nodes.map((n) => [n.id, n.name]));
    links.links.filter((l) => l.oper_status !== 'up').forEach((l) => list.push({
      level: 'critical', title: t('tv.link_down'), text: `${names.get(l.a.node)} ${l.a.port} ↔ ${names.get(l.b.node)} ${l.b.port}`, place: '',
    }));
  }
  if (aps) aps.items.filter((a) => !a.reachable).forEach((a) => list.push({
    level: 'critical', title: a.name, text: `${t('access_points.offline')}${a.down_since ? ` · ${relative(a.down_since)}` : ''}`, place: a.location ? `${a.location.switch.name} ${a.location.port}` : '',
  }));
  for (const kind of ['errors', 'outages', 'desk_switch']) {
    collect(doc, kind).forEach(({ sw, f }) => list.push({
      level: kind === 'desk_switch' ? 'warning' : kind === 'errors' ? 'critical' : 'warning',
      title: `${sw.name} · ${f.port}`, text: `${code('finding', kind)} · ${findingDetail(f)}`, place: f.description || f.connected_to,
    }));
  }
  return list;
}

export async function show(main) {
  const [doc, aps, links] = await Promise.all([load('switches'), loadOptional('access_points'), loadOptional('links')]);
  const list = problems(doc, aps, links);
  const pages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
  let page = 0;
  const reachable = doc.switches.filter((s) => s.reachable).length;
  const draw = () => {
    const shown = list.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
    render(main, html`<div class="tv">
      <div class="tv-head"><h1>${doc.organisation}</h1><span class="tv-clock">${time(Date.now() / 1000)}</span>
        <a class="button ghost" href="#/" title="${t('tv.leave')}">${icon('close', 16)}</a></div>
      <div class="tv-counters">
        <div class="tv-counter ${reachable === doc.switches.length ? 'ok' : 'critical'}"><b>${reachable}/${doc.switches.length}</b><span>${t('home.tiles.reachable')}</span></div>
        ${aps ? html`<div class="tv-counter ${aps.items.every((a) => a.reachable) ? 'ok' : 'critical'}"><b>${aps.items.filter((a) => a.reachable).length}/${aps.items.length}</b><span>${t('home.tiles.access_points')}</span></div>` : ''}
        <div class="tv-counter ${collect(doc, 'outages').length ? 'warning' : 'ok'}"><b>${collect(doc, 'outages').length}</b><span>${t('home.tiles.outages')}</span></div>
        <div class="tv-counter ${collect(doc, 'desk_switch').length ? 'warning' : 'ok'}"><b>${collect(doc, 'desk_switch').length}</b><span>${t('home.tiles.desk_switch')}</span></div>
      </div>
      ${list.length ? html`<ul class="tv-problems">${shown.map((p) => html`<li class="tv-problem ${p.level}"><b>${p.title}</b><span>${p.text}</span><small>${p.place}</small></li>`)}</ul>
        ${pages > 1 ? html`<p class="tv-page">${page + 1} / ${pages}</p>` : ''}`
        : html`<div class="tv-all-good">${t('tv.all_good')}</div>`}
      <p class="tv-foot">${t('footer.data', { date: time(doc.generated_at), ago: relative(doc.generated_at) })}</p></div>`);
  };
  draw();
  const timer = setInterval(() => {
    page = (page + 1) % pages;
    draw();
  }, Math.max(5, Number(pref('tv_rotate_seconds')) || 15) * 1000);
  const enterFullScreen = () => {
    if (!document.fullscreenElement && document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(() => {});
  };
  main.addEventListener('dblclick', enterFullScreen);
  return () => {
    clearInterval(timer);
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  };
}
