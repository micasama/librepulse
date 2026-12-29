// loop-band.js - red scrolling band « Alerte boucle » (3.1): under the header of every page, under the top line of the TV
// mode. Only for a probable loop that goes on; « Masquer 1 h » hides that loop in this browser, a new one still shows.
// micasama - GPL-3.0-or-later
//
// Hook for the rest of the page: <body> has the class « has-loop » while the band is shown, and the document gets an event
// « librepulse:loop » ({ detail: { shown } }) when that changes. A band that would sit at the same place hides itself then.

import { html, render } from '../core/html.js';
import { t } from '../core/i18n.js';
import { icon } from '../core/icons.js';
import { number } from '../core/format.js';
import { broadcast, followed, followLink, loadLoops, loopSigns, loopTitle, loopTodo, probableLoops, startedAt } from '../core/loops.js';

const HIDDEN_KEY = 'librepulse.loops_hidden.v1';
const HIDE_MS = 3600 * 1000;
const PIXELS_PER_SECOND = 38;
let band = null;
let drawn = '';
let timer = null;
let resize = null;

function hidden() {
  try {
    const saved = JSON.parse(window.localStorage.getItem(HIDDEN_KEY) || '{}');
    return Object.fromEntries(Object.entries(saved || {}).filter(([, until]) => typeof until === 'number' && until > Date.now()));
  } catch (error) {
    if (!(error instanceof SyntaxError) && !(error instanceof DOMException)) throw error;
    return {};
  }
}

let kept = null;   // same choice for this page when the browser refuses to store it
function hide(loops) {
  const list = { ...hidden(), ...kept };
  loops.forEach((x) => { list[x.id] = Date.now() + HIDE_MS; });
  kept = list;
  try {
    window.localStorage.setItem(HIDDEN_KEY, JSON.stringify(list));
  } catch (error) {
    if (!(error instanceof DOMException)) throw error;
  }
}

function message(x) {
  const gem = html`<i>◆</i>`;
  const facts = [
    x.since ? html`${t('loops.since')} <b>${startedAt(x.since)}</b>` : '',
    x.broadcast_per_second ? html`<b>${broadcast(x.broadcast_per_second)}</b> ${t('loops.incoming')}${x.usual_broadcast_per_second !== null ? ` (${t('loops.usual', { rate: number(x.usual_broadcast_per_second, 0) })})` : ''}` : '',
    ...loopSigns(x),
  ].filter(Boolean);
  return html`<span><b>${loopTitle(x)}</b>${x.description ? ` (${x.description})` : ''}</span>${gem}${facts.map((f) => html`<span>${f}</span>${gem}`)}
    <span class="todo">${t('loops.to_do')} ${loopTodo(x)}</span>${gem}`;
}

// The text is repeated until it fills the band twice, and keeps the same speed whatever its length; it goes on from
// where it was when the band is put back in the page (TV mode).
function run() {
  const track = band.querySelector('.lp-loop-track');
  const line = band.querySelector('.lp-loop-run');
  const first = line.firstElementChild;
  const width = first.getBoundingClientRect().width;
  if (!width) return;
  while (line.children.length > 1) line.lastElementChild.remove();
  const half = Math.max(1, Math.ceil(track.clientWidth / width));
  for (let i = 1; i < 2 * half; i += 1) {
    const copy = first.cloneNode(true);
    copy.setAttribute('aria-hidden', 'true');
    line.append(copy);
  }
  const seconds = Math.round((half * width) / (PIXELS_PER_SECOND * (document.body.classList.contains('tv-mode') ? 1.4 : 1)));
  line.style.animationDuration = `${seconds}s`;
  line.style.animationDelay = `-${(performance.now() / 1000) % seconds}s`;
}

function announce(shown) {
  if (document.body.classList.contains('has-loop') === shown) return;
  document.body.classList.toggle('has-loop', shown);
  document.dispatchEvent(new CustomEvent('librepulse:loop', { detail: { shown } }));
}

function remove() {
  if (resize) resize.disconnect();
  resize = null;
  if (band) band.remove();
  band = null;
  drawn = '';
  announce(false);
}

function place() {
  const top = document.querySelector('#tv .tv-top');
  const anchor = document.body.classList.contains('tv-mode') ? top : document.querySelector('.app-header');
  if (!anchor) return false;
  band.classList.toggle('lp-loop-tv', anchor === top);
  if (anchor.nextElementSibling === band) return false;
  anchor.after(band);
  if (resize) resize.disconnect();
  resize = new ResizeObserver(() => {
    if (!band) return;
    band.style.top = anchor === top ? '0' : `${anchor.getBoundingClientRect().height}px`;
    run();
  });
  resize.observe(anchor);
  return true;
}

// Draws the band for the loops of the last run, or takes it away. Called after each page and each run; nothing moves
// when nothing changed.
export async function showLoopBand() {
  const doc = await loadLoops();
  const skip = { ...hidden(), ...kept };
  const loops = probableLoops(doc).filter((x) => !(skip[x.id] > Date.now()));
  clearTimeout(timer);
  const next = Math.min(...probableLoops(doc).map((x) => skip[x.id]).filter((until) => until > Date.now()));
  if (Number.isFinite(next)) timer = setTimeout(showLoopBand, next - Date.now() + 500);
  if (!loops.length) {
    remove();
    return;
  }
  const content = html`<div class="lp-loop-label"><span class="dot"></span>${icon('refresh', 18)}${t('loops.band')}</div>
    <div class="lp-loop-track"><div class="lp-loop-run"><div class="lp-loop-text">${loops.map(message)}</div></div></div>
    <div class="lp-loop-actions"><a href="${followLink(loops[0])}">${t(followed(loops[0]) ? 'loops.follow' : loops[0].port_id ? 'loops.see_port' : 'loops.see_switch')} →</a><button type="button">${t('loops.hide')}</button></div>`;
  if (!band) {
    band = document.createElement('div');
    band.className = 'lp-loop-band';
    band.setAttribute('role', 'alert');
  }
  const changed = String(content) !== drawn;
  if (changed) {
    drawn = String(content);
    render(band, content);
    band.querySelector('button').addEventListener('click', () => {
      hide(loops);
      showLoopBand();
    });
  }
  announce(true);
  if (place() || changed) run();
}
