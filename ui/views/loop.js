// loop.js - « Suivi de la boucle » (3.3), opened by a click on a loop: where to go, the way of the storm from switch to
// switch up to the port, its story, and its broadcast read every 15 seconds while it lasts (loop-live.json).
// micasama - GPL-3.0-or-later

import { html, render } from '../core/html.js';
import { t } from '../core/i18n.js';
import { icon } from '../core/icons.js';
import { load, loadFaceplate, DataError } from '../core/data.js';
import { duration, number } from '../core/format.js';
import { link } from '../core/router.js';
import { FRESH, follow, readLoop } from '../core/loop-follow.js';
import { loopLink, loopTitle, followLink, loopWord } from '../core/loops.js';
import { chartPointer, clock, portTable, rate, learn, ringDrawing, stormChart, storyList, wayDrawing } from '../components/loop-parts.js';
import { empty, pageHeader } from '../components/ui.js';

const POLL_SECONDS = 5;
const section = (name, title, body, help = '') => html`<section class="card" data-part="${name}"><div class="card-head"><h2>${icon({ way: 'map', chart: 'chart', story: 'traffic', ports: 'switch', proof: 'check' }[name], 18)} ${title}</h2>${help ? html`<span class="help">${help}</span>` : ''}</div>${body}</section>`;

// « C'est quoi, une boucle ? »: open the first time, then as the reader left it in this browser.
const LEARN_KEY = 'librepulse.loop_learn.v1';
function explained() {
  try {
    return window.localStorage.getItem(LEARN_KEY) !== 'closed';
  } catch (error) {
    if (!(error instanceof DOMException)) throw error;
    return true;
  }
}
function explain(open) {
  try {
    window.localStorage.setItem(LEARN_KEY, open ? 'open' : 'closed');
  } catch (error) {
    if (!(error instanceof DOMException)) throw error;
  }
}

// The port the storm comes in by, as its switch shows it: what is behind it. null when it cannot be read.
async function sourcePort(loop) {
  if (!loop.port_id) return null;
  try {
    return (await loadFaceplate(`devices/${loop.device_id}.json`)).ports.find((p) => p.port_id === loop.port_id) || null;
  } catch (error) {
    if (!(error instanceof DataError)) throw error;
    return null;
  }
}

function steps(m) {
  const { loop } = m;
  const soon = t(m.isLive ? 'loop_page.soon_live' : 'loop_page.soon');
  if (m.over) return [t('loop_page.step.check'), t('loop_page.step.back')];
  if (m.ring) return [t('loop_page.step.ring_one', { count: m.links.length, soon }), t('loop_page.step.ring_first', { port: loop.port, switch: loop.switch }), t('loop_page.step.ring_stp')];
  if (!loop.port_id) return [t('loop_page.step.one_by_one', { switch: loop.switch, soon }), t('loop_page.step.search')];
  return [t('loop_page.step.unplug', { switch: loop.switch, port: loop.port, soon }), loop.desk_switch ? t('loop_page.step.desk') : loop.connected_to ? t('loop_page.step.go', { name: loop.connected_to }) : t('loop_page.step.end'), t('loop_page.step.search')];
}

function where(m) {
  const { loop } = m;
  const place = loop.port_id ? t('loops.at_port', { switch: loop.switch, port: loop.port }) : loop.switch;
  if (m.over) return m.portOff ? t('loop_page.where_off', { place, time: clock(m.endedAt) }) : place;
  return html`${m.ring ? `${t('loop_page.cut')} ` : ''}<em>${place}</em>`;
}

function summary(m) {
  const { loop } = m;
  const start = m.over && m.endedAt ? duration(m.endedAt - loop.since) : duration(Date.now() / 1000 - loop.since);
  const times = loop.usual_broadcast_per_second ? Math.round((m.received || 0) / Math.max(1, loop.usual_broadcast_per_second)) : 0;
  const cut = m.ring ? m.links.find((x) => x.cut) : null;
  const away = cut && cut.ends.find((e) => !e.port_ids.includes(loop.port_id));
  const awayName = away && m.switches.find((s) => s.device_id === away.device_id);
  const note = m.ring && awayName ? [t('loop_page.cable_to', { switch: awayName.switch, port: away.port || '?' }), t(`loop_page.why.${m.way.cut_reason}`)].join(' · ')
    : [m.switches[m.switches.length - 1].location, loop.description ? t('loop_page.described', { text: loop.description }) : ''].filter(Boolean).join(' · ');
  return html`<div><div class="loop-kicker">${m.over ? t('loop_page.over') : `${loopWord(loop)} · ${t(m.ring ? 'loop_page.between' : 'loop_page.go_here')}`}</div>
    <div class="loop-where">${where(m)}</div>${note ? html`<small>${note}</small>` : ''}
    <div class="loop-facts"><span><b>${rate(m.received)}</b> ${t('loop_page.received')}</span>${times >= 2 ? html`<span><b>× ${number(times)}</b> ${t('loop_page.times', { rate: rate(loop.usual_broadcast_per_second) })}</span>` : loop.usual_broadcast_per_second !== null ? html`<span><b>${rate(loop.usual_broadcast_per_second)}</b> ${t('loop_page.usual')}</span>` : ''}
      <span><b>${start}</b> ${m.over && m.endedAt ? t('loop_page.lasted', { from: clock(loop.since), to: clock(m.endedAt) }) : t('loop_page.lasting', { from: clock(loop.since) })}</span>${m.peak ? html`<span><b>${number(m.peak)}</b> ${t('loop_page.peak')}</span>` : ''}</div>
    <ol class="loop-steps">${steps(m).map((s) => html`<li><span>${s}</span></li>`)}</ol></div>`;
}

function proof(m) {
  const silent = m.switches.filter((s) => !s.answers).map((s) => s.switch);
  const unseen = silent.length ? t('loop_page.proof.silent', { names: silent.join(', ') }) : '';
  return html`<div class="loop-proof"><div class="ok"><b>${t('loop_page.proof.measured')}</b><p>${t(m.ring ? 'loop_page.proof.measured_ring' : 'loop_page.proof.measured_text')}</p></div>
    <div class="info"><b>${t('loop_page.proof.deduced')}</b><p>${t(m.ring ? `loop_page.proof.deduced_ring_${m.way.cut_reason}` : m.loop.port_id ? 'loop_page.proof.deduced_text' : 'loop_page.proof.deduced_switch')}</p></div>
    <div class="warn"><b>${t('loop_page.proof.hidden')}</b><p>${[m.ring ? '' : t('loop_page.proof.hidden_text'), unseen, m.ring && !unseen ? t('loop_page.proof.hidden_ring') : ''].filter(Boolean).join(' ')}</p></div></div>`;
}

export async function show(main, route) {
  const id = route.parts.slice(1).join('/');
  let data = await readLoop(id);
  if (!data.loop || data.loop.reason !== 'storm') {
    pageHeader(t('loop_page.title'));
    const others = data.doc ? data.doc.loops.filter((x) => x.reason === 'storm' && x.state === 'active') : [];
    render(main, html`${empty(t('loop_page.gone'))}${others.map((x) => html`<p><a class="button small" href="${followLink(x)}">${loopTitle(x)} →</a></p>`)}`);
    return undefined;
  }
  const port = data.loop.ring ? null : await sourcePort(data.loop);
  await load('switches');   // organisation of the header
  // Age of the last close reading by the clock of this computer, from the moment it arrived: the clock of the server may differ.
  let seen = data.live ? data.live.read_at : null;
  let arrived = seen ? Math.min(Date.now() / 1000, seen) : 0;
  const age = () => Math.max(0, Math.round(Date.now() / 1000 - arrived));
  const isLive = () => Boolean(data.live && data.live.state !== 'stopped' && seen && age() < Math.max(FRESH, 2 * data.live.every_seconds));
  let m = null;
  const threshold = () => (data.doc ? data.doc.threshold_per_second : 1000);

  pageHeader(data.loop.ring ? t('loop_page.title_ring', { count: data.loop.ring.length }) : t('loop_page.title'), loopTitle(data.loop));
  render(main, html`<div class="loop-page"><div id="loop-body"></div></div>`);
  const body = main.querySelector('#loop-body');

  let learning = explained();
  function state() {
    const live = isLive();
    const box = main.querySelector('#loop-state');
    if (!box) return;
    const every = data.live ? data.live.every_seconds : 15;
    const asked = data.live ? data.live.switches.length : 0;
    const answered = data.live ? data.live.switches.filter((s) => s.answers).length : 0;
    const ended = m.over && !live;
    render(box, html`<div class="now ${m.over ? 'calm' : live ? 'live' : ''}"><i></i>${t(ended ? 'loop_page.live.finished' : live ? (m.over ? 'loop_page.live.watching' : 'loop_page.live.on') : 'loop_page.live.off')}</div>
      <div>${live ? html`${t('loop_page.live.read', { age: duration(age()) })} · ${answered < asked ? t('loop_page.live.answered', { count: asked, answered }) : t('loop_page.live.asked', { count: asked })}` : ended ? t('loop_page.live.kept') : t('loop_page.live.last', { time: clock(data.doc.generated_at) })}</div>
      ${live ? html`<progress max="${every}" value="${Math.min(every, age())}"></progress>` : ''}
      <small>${live ? t(m.over ? 'loop_page.live.watching_help' : 'loop_page.live.on_help', { seconds: every }) : ended ? t('loop_page.live.finished_help') : t(data.loop.level === 'probable' ? 'loop_page.live.off_help' : 'loop_page.live.possible_help')}</small>`);
  }

  function draw() {
    m = follow(data, isLive());
    const again = data.loop.state === 'ended' && data.doc.loops.find((x) => x.reason === 'storm' && x.state === 'active' && x.id !== id);
    render(body, html`${again ? html`<p class="loop-again"><a class="button" href="${followLink(again)}">${t('loop_page.again')} ${loopTitle(again)} →</a></p>` : ''}
      <section class="card loop-top${m.over ? ' over' : ''}">${summary(m)}<div class="loop-live"><div id="loop-state" aria-live="off"></div>
        <div class="loop-buttons"><a class="button small" href="${loopLink(data.loop)}">${t(data.loop.port_id ? 'loops.see_port' : 'loops.see_switch')}</a><button type="button" class="button small ghost" data-print>${icon('print', 14)} ${t('loop_page.print')}</button><a class="button small ghost" href="${link(['map'])}">${icon('map', 14)} ${t('loop_page.map')}</a></div></div></section>
      ${learn(learning)}
      ${m.ring ? section('way', t('loop_page.ring_way'), html`<div class="ring-scroll">${ringDrawing(m)}</div>`, t('loop_page.ring_help')) : section('way', t('loop_page.way'), wayDrawing(m, port), t(m.over ? 'loop_page.way_over' : 'loop_page.way_help'))}
      <div class="loop-pair">${section('chart', t('loop_page.chart'), html`${stormChart(m, threshold())}<small>${t('loop_page.chart_help')}</small>`)}
        ${section('story', t('loop_page.story'), html`${storyList(m.events)}<small>${t('loop_page.story_help')}</small>`)}</div>
      <div class="loop-pair">${section('ports', t('loop_page.ports'), portTable(m))}${section('proof', t('loop_page.proof.title'), proof(m))}</div>`);
    state();
  }

  draw();
  chartPointer(body, () => ({ m, threshold: threshold() }), render);
  body.addEventListener('toggle', (event) => { if (event.target.matches('.loop-learn')) explain(learning = event.target.open); }, true);
  body.addEventListener('click', (event) => {
    if (!event.target.closest('[data-print]')) return;
    // on paper: dark on white, whatever the theme of the page
    const theme = document.documentElement.dataset.theme;
    document.documentElement.dataset.theme = 'light';
    window.addEventListener('afterprint', () => { document.documentElement.dataset.theme = theme; }, { once: true });
    window.print();
  });

  let stopped = false;
  let timer = null;
  let wasLive = isLive();
  const tick = setInterval(() => {
    if (isLive() !== wasLive) {
      wasLive = isLive();
      draw();
    } else state();
  }, 1000);
  async function poll() {
    try {
      const fresh = await readLoop(id);
      if (stopped) return;
      const read = fresh.live ? fresh.live.read_at : null;
      const changed = read !== seen || (fresh.live && data.live && fresh.live.state !== data.live.state);
      if (read !== seen) {
        seen = read;
        arrived = Date.now() / 1000;
      }
      if (fresh.loop && changed) {
        data = fresh;
        wasLive = isLive();
        draw();
      }
    } finally {
      if (!stopped) timer = setTimeout(poll, POLL_SECONDS * 1000);
    }
  }
  timer = setTimeout(poll, POLL_SECONDS * 1000);
  return () => {
    stopped = true;
    clearTimeout(timer);
    clearInterval(tick);
  };
}
