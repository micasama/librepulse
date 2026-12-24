// tv-radio.js - radio of the TV mode (3.1): a small glass set in the header, with the name of the station and bars that
// move while it plays. Grey and empty when it is silent (failure in progress, outside the hours, sound refused by the
// browser, station that does not answer): the reason is written in « Paramètres > Mode TV » only.
// micasama - GPL-3.0-or-later

import { html, render } from '../core/html.js';
import { t } from '../core/i18n.js';
import { pref } from '../core/prefs.js';
import { chosenStation, free, onAir, saveRadioState } from '../core/radio.js';

const BARS = ['#22d3ee', '#a78bfa', '#f472b6', '#fbbf24', '#60a5fa', '#22d3ee', '#a78bfa'];
const NAME = 114;          // width of the name in the shortest set, then how much the set may grow
const GROWS = 112;
const RETRIES_S = [5, 15, 30, 60, 120, 300];
const STUCK_S = 20;        // a station that says it plays but gives nothing more is asked again

// The set, as wide as the name asks; a longer name ends with « … ».
function radioSet(name, on, font) {
  const context = document.createElement('canvas').getContext('2d');
  context.font = `800 20px ${font}`;
  const width = (v) => context.measureText(v).width;
  let shown = name;
  if (width(shown) > NAME + GROWS) {
    while (shown && width(`${shown}…`) > NAME + GROWS) shown = shown.slice(0, -1);
    shown = `${shown.trimEnd()}…`;
  }
  const W = 236 + Math.max(0, Math.ceil(width(shown) - NAME));
  return html`<svg viewBox="0 0 ${W} 84" role="img" aria-label="${on ? t('tv.radio_on', { name }) : t('tv.radio_off')}"><defs>
      <linearGradient id="tv-radio-glass" x2="1" y2="1"><stop stop-color="${on ? '#60a5fa' : '#94a3b8'}" stop-opacity="${on ? 0.38 : 0.22}"/><stop offset="1" stop-color="${on ? '#22d3ee' : '#94a3b8'}" stop-opacity="${on ? 0.1 : 0.08}"/></linearGradient>
      <linearGradient id="tv-radio-ring" x2="1" y2="1"><stop stop-color="${on ? '#a78bfa' : '#64748b'}"/><stop offset="1" stop-color="${on ? '#22d3ee' : '#94a3b8'}"/></linearGradient></defs>
    <rect x="2" y="3" width="${W - 4}" height="78" rx="26" fill="url(#tv-radio-glass)" stroke="#fff" stroke-opacity="${on ? 0.38 : 0.2}" stroke-width="1.4"/>
    <path d="M28 5.5H${W - 28}" stroke="#fff" stroke-opacity=".5" stroke-width="1.6" stroke-linecap="round"/>
    <circle cx="43" cy="42" r="23" fill="none" stroke="url(#tv-radio-ring)" stroke-width="7"/><circle cx="43" cy="42" r="10" fill="url(#tv-radio-ring)" opacity=".9"/>
    ${on ? html`<text x="86" y="38" font-size="20" font-weight="800" fill="#fff">${shown}</text><text x="86" y="59" font-size="12" font-weight="600" fill="#c7d9f5">${t('tv.radio_live')}</text>
      ${BARS.map((colour, i) => html`<rect class="tv-radio-bar" x="${(W - 66 + i * 6.6).toFixed(1)}" y="48" width="4.4" height="13" rx="2.2" fill="${colour}"/>`)}` : ''}</svg>`;
}

// box: its place in the header.
export function tvRadio(box) {
  const audio = new Audio();
  audio.preload = 'none';
  let failure = false;     // a switch has just gone offline
  let playing = '';        // source asked: '' when silent
  let source = null;       // { id, urls, at }: station played, its sources, the one in use
  let tries = 0;
  let retryAt = 0;
  let refused = false;     // the browser waits for a click or a key
  let heard = false;       // the sound is on
  let progress = { at: 0, time: 0 };
  let drawn = '';

  const draw = () => {
    const wanted = pref('tv_radio');
    const name = chosenStation().name;
    const on = heard && !failureCuts();
    const state = wanted ? `${on} ${on ? name : ''}` : '';
    box.hidden = !wanted;
    if (state === drawn) return;
    drawn = state;
    render(box, wanted ? radioSet(name, on, getComputedStyle(box).fontFamily) : html``);
  };
  const failureCuts = () => failure && pref('tv_radio_fault') === 'cut';

  const silence = (state) => {
    if (playing) free(audio);
    playing = '';
    heard = false;
    if (state) saveRadioState(state);
    draw();
  };

  const play = async () => {
    const url = source.urls[source.at];
    const alone = !navigator.userActivation?.hasBeenActive;
    playing = url;
    refused = false;
    progress = { at: Date.now(), time: 0 };
    audio.src = url;
    try {
      await audio.play();
      if (playing !== url) return;
      heard = true;
      tries = 0;
      progress = { at: Date.now(), time: audio.currentTime };
      saveRadioState(source.at ? 'backup' : 'playing', alone && navigator.userActivation ? true : undefined);
      draw();
    } catch (error) {
      if (!(error instanceof DOMException)) throw error;
      if (playing !== url || error.name === 'AbortError') return;   // another source was asked meanwhile
      if (error.name === 'NotAllowedError') {
        refused = true;
        silence();
        saveRadioState('refused', false);
      } else failed();
    }
  };

  // The source gives nothing: the backup, then the first one again, later and later.
  const failed = () => {
    if (!playing) return;
    silence();
    if (source.at + 1 < source.urls.length) {
      source.at += 1;
      play();
      return;
    }
    source.at = 0;
    retryAt = Date.now() + RETRIES_S[Math.min(tries, RETRIES_S.length - 1)] * 1000;
    tries += 1;
    saveRadioState('no_answer');
  };
  audio.addEventListener('error', () => {
    if (audio.error) failed();   // null when another source has been asked since
  });
  audio.addEventListener('ended', failed);

  // What should be heard now, compared with what is.
  const check = () => {
    audio.volume = pref('tv_radio_volume') / 100;
    const reason = !pref('tv_radio') ? 'off' : failureCuts() ? 'failure' : !onAir() ? 'hours' : '';
    if (reason) {
      if (playing || source?.reason !== reason) silence(reason);
      source = { reason };
      return;
    }
    const s = chosenStation();
    const key = `${s.id} ${s.url} ${s.backup}`;
    if (source?.key !== key) {
      silence();
      source = { key, urls: [s.url, s.backup].filter(Boolean), at: 0 };
      tries = 0;
      retryAt = 0;
      refused = false;
    }
    if (playing) {
      if (audio.currentTime !== progress.time) progress = { at: Date.now(), time: audio.currentTime };
      else if (Date.now() - progress.at > STUCK_S * 1000) failed();
    } else if (!refused && Date.now() >= retryAt) play();
    draw();
  };

  // A browser that refuses the sound accepts it after any key or click: nothing to touch in particular.
  const allowed = () => {
    if (!refused) return;
    refused = false;
    check();
  };
  document.addEventListener('keydown', allowed);
  document.addEventListener('pointerdown', allowed);

  return {
    update(m) {
      failure = Boolean(m.alarm);
      check();
    },
    tick: check,
    stop() {
      document.removeEventListener('keydown', allowed);
      document.removeEventListener('pointerdown', allowed);
      if (playing) saveRadioState('closed');
      playing = '';
      free(audio);
    },
  };
}
