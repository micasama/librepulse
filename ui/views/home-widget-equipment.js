// home-widget-equipment.js - « Santé des équipements » of the dashboard: the servers, storage and Wi-Fi controllers chosen in its
// list; reduced, one line each. A click opens the page of the machine. Same list and same frame as « Santé des onduleurs ».
// micasama - GPL-3.0-or-later

import { html, render } from '../core/html.js';
import { t } from '../core/i18n.js';
import { link } from '../core/router.js';
import { number } from '../core/format.js';
import { tileIcon } from '../core/icons.js';
import { PICTURES, gaugeLevel, known, machineHealth, machineLink, machineModel, machineName, otherReasons, reasonText, sorted, systemOf } from '../core/equipment.js';
import { applyWidths, chip } from '../components/ui.js';
import { ignoreButton, noteBadge } from '../components/alert-notes.js';

const listOf = (ctx) => (ctx.equipment ? ctx.equipment.equipment : []);
// null: nothing chosen yet, all those LibreNMS reads; the ones that only answer ping can be ticked
export const chosenMachines = (w, ctx) => listOf(ctx).filter((m) => (w.options.machines === null ? m.detailed || !m.reachable : w.options.machines.includes(m.device_id)));

export function equipmentTools(w, ctx) {
  const list = listOf(ctx);
  if (!list.length) return '';
  const chosen = chosenMachines(w, ctx);
  return html`<span class="ups-pick"><button type="button" class="ups-pick-button" data-ups-pick aria-haspopup="true" aria-expanded="false">${t('equipment.widget.chosen', { count: chosen.length })} ▾</button>
      <span class="ups-menu" hidden><b>${t('equipment.widget.choose')}</b>${list.map((m) => html`<label><input type="checkbox" data-ups-choice="${m.device_id}" ${chosen.includes(m) ? html`checked` : ''}><span>${machineName(m)}<small>${[t(`equipment.kind.${m.kind}`), machineModel(m) || systemOf(m)].filter(Boolean).join(' · ')}</small></span></label>`)}</span></span>
    <button type="button" class="ups-fold" data-ups-fold aria-expanded="${String(!w.options.folded)}">${t(w.options.folded ? 'ups.widget.unfold' : 'ups.widget.fold')}</button>`;
}

const choices = (m) => html`${noteBadge(m)}${m.reasons.length ? ignoreButton(m) : ''}`;
const note = (m) => otherReasons(m).map(reasonText).join(' · ');
const fullest = (m) => (m.volumes.length ? m.volumes[0] : null);

function card(m) {
  const health = machineHealth(m);
  const volume = fullest(m);
  const cell = (name, value) => html`<span><small>${name}</small><b>${value}</b></span>`;
  const parts = [['disks', m.disks], ['supplies', m.supplies]].filter(([, list]) => list.length).map(([key, list]) => cell(t(`equipment.part.${key}`), `${number(list.filter((p) => p.level === 'ok').length)}/${number(list.length)}`));
  const cells = [...parts, ...(m.cpu_percent === null ? [] : [cell(t('equipment.cpu'), known(m.cpu_percent, '%'))]), ...(m.memory_percent === null ? [] : [cell(t('equipment.memory'), known(m.memory_percent, '%'))]),
    ...(volume ? [cell(t('equipment.fullest'), known(volume.percent, '%'))] : []), ...(m.wifi && m.wifi.access_points !== null ? [cell(t('nav.access_points'), number(m.wifi.access_points))] : []), ...(m.power_w === null ? [] : [cell(t('equipment.power'), known(m.power_w, 'W'))])];
  return html`<div class="ups-health eq-own level-${health.level}"><a class="eq-cover" href="${machineLink(m)}" aria-label="${machineName(m)}"></a><span class="ups-health-top"><b>${machineName(m)}</b>${chip(health.level, health.text)}</span>
    <span class="ups-health-row eq-health-row">${cells.slice(0, 4)}</span><span class="ups-health-foot"><span class="ups-health-note">${machineModel(m) || systemOf(m)}${note(m) ? html` · <em>${note(m)}</em>` : ''}</span>${choices(m)}</span></div>`;
}

function line(m) {
  const health = machineHealth(m);
  const volume = fullest(m);
  const figure = volume && gaugeLevel(volume.percent) !== 'ok' ? `${volume.name} ${known(volume.percent, '%')}` : m.wifi && m.wifi.access_points !== null ? t('equipment.widget.aps', { count: m.wifi.access_points })
    : m.memory_percent === null ? (m.power_w === null ? '' : known(m.power_w, 'W')) : t('equipment.widget.memory', { percent: number(m.memory_percent) });
  return html`<div class="ups-line eq-own level-${health.level}"><a class="eq-cover" href="${machineLink(m)}" aria-label="${machineName(m)}" title="${[machineModel(m), health.text, note(m)].filter(Boolean).join(' · ')}"></a><i class="ups-dot ${health.level}"></i>${tileIcon(PICTURES[m.kind] || 'server', 15)}<b>${machineName(m)}</b><span class="ups-line-state">${otherReasons(m).length ? reasonText(otherReasons(m)[0]) : health.text}</span><span class="ups-line-time">${figure}</span>${choices(m)}</div>`;
}

export function fillEquipment(article, w, ctx) {
  const body = article.querySelector('.widget-body');
  const list = listOf(ctx);
  const chosen = sorted(chosenMachines(w, ctx));
  if (!chosen.length) {
    render(body, html`<div class="widget-empty ups-widget-empty">${tileIcon('server', 22)}<span>${t(list.length ? 'equipment.widget.none_chosen' : 'equipment.nothing')}</span></div>`);
  } else {
    render(body, html`<div class="ups-widget ${w.options.folded ? 'folded' : ''}">${chosen.map(w.options.folded ? line : card)}</div>`);
    applyWidths(body);
  }
  render(article.querySelector('.widget-foot'), list.length ? html`<a href="${link(['equipment'])}">${t('equipment.widget.all')} →</a>` : html``);
}
