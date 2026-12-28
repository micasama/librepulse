// home-widget-ups.js - « Santé des onduleurs » of the dashboard: the UPSs chosen in its list, one card each; reduced, one
// line each with the essentials (state, battery, time left). A click opens the page of the UPS.
// micasama - GPL-3.0-or-later

import { html, render } from '../core/html.js';
import { t } from '../core/i18n.js';
import { link } from '../core/router.js';
import { tileIcon } from '../core/icons.js';
import { known, minutes, otherReasons, reasonText, upsHealth, upsLink, upsLoad, upsModel, upsName, upsState } from '../core/ups.js';
import { applyWidths, chip } from '../components/ui.js';
import { alertTools } from '../components/alert-notes.js';
import { batteryBar } from './ups-list.js';

const listOf = (ctx) => (ctx.ups ? ctx.ups.ups : []);
// null: all of them, those added later included, as long as nothing was chosen
export const chosenUps = (w, ctx) => listOf(ctx).filter((u) => w.options.ups === null || w.options.ups.includes(u.device_id));

// Selector and « Réduire », in the title of the widget.
export function upsTools(w, ctx) {
  const list = listOf(ctx);
  if (!list.length) return '';
  const chosen = chosenUps(w, ctx);
  return html`<span class="ups-pick"><button type="button" class="ups-pick-button" data-ups-pick aria-haspopup="true" aria-expanded="false">${t('ups.widget.chosen', { count: chosen.length })} ▾</button>
      <span class="ups-menu" hidden><b>${t('ups.widget.choose')}</b>${list.map((u) => html`<label><input type="checkbox" data-ups-choice="${u.device_id}" ${chosen.includes(u) ? html`checked` : ''}><span>${upsName(u)}<small>${upsModel(u)}</small></span></label>`)}</span></span>
    <button type="button" class="ups-fold" data-ups-fold aria-expanded="${String(!w.options.folded)}" title="${t(w.options.folded ? 'ups.widget.unfold_help' : 'ups.widget.fold_help')}">${t(w.options.folded ? 'ups.widget.unfold' : 'ups.widget.fold')}</button>`;
}

const note = (u) => (!u.reachable ? '' : u.alert === 'ok' ? t('ups.widget.nothing') : otherReasons(u).map((r) => reasonText(r, u)).join(' · '));

function card(u) {
  const health = upsHealth(u);
  const said = note(u);
  return html`<div class="ups-health eq-own level-${health.level}"><a class="eq-cover" href="${upsLink(u)}" aria-label="${upsName(u)}"></a><span class="ups-health-top"><b>${upsName(u)}</b>${chip(health.level, health.text)}</span>
    <span class="ups-health-row">${batteryBar(u)}<span><small>${t('ups.col.runtime')}</small><b>${minutes(u.battery.runtime_minutes)}</b></span><span><small>${t('ups.col.load')}</small><b>${known(upsLoad(u), '%')}</b></span>
      <span><small>${t('ups.temperature_short')}</small><b>${known(u.battery.temperature_c, '°C', 1)}</b></span></span>
    <span class="ups-health-foot"><span class="ups-health-note">${upsState(u).text}${said ? html` · <em>${said}</em>` : ''}</span>${alertTools(u)}</span></div>`;
}

function line(u) {
  const health = upsHealth(u);
  const state = upsState(u);
  return html`<div class="ups-line eq-own level-${health.level}"><a class="eq-cover" href="${upsLink(u)}" aria-label="${upsName(u)}" title="${[health.text, note(u)].filter(Boolean).join(' · ')}"></a><i class="ups-dot ${health.level}"></i><b>${upsName(u)}</b><span class="ups-line-state">${state.text}</span>${batteryBar(u)}<span class="ups-line-time">${minutes(u.battery.runtime_minutes)}</span>${alertTools(u)}</div>`;
}

export function fillUps(article, w, ctx) {
  const body = article.querySelector('.widget-body');
  const list = listOf(ctx);
  const chosen = chosenUps(w, ctx);
  if (!chosen.length) {
    render(body, html`<div class="widget-empty ups-widget-empty">${tileIcon('battery', 22)}<span>${t(list.length ? 'ups.widget.none_chosen' : 'ups.nothing')}</span></div>`);
  } else {
    render(body, html`<div class="ups-widget ${w.options.folded ? 'folded' : ''}">${chosen.map(w.options.folded ? line : card)}</div>`);
    applyWidths(body);
  }
  render(article.querySelector('.widget-foot'), list.length && !w.options.folded ? html`${t('ups.widget.foot')} · <a href="${link(['ups'])}">${t('ups.all_drawings')} →</a>` : html``);
}
