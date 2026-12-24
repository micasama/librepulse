// alerts.js - « Alertes de sécurité » (3.1): what CERT-FR (ANSSI), CISA and the NVD say, the brands seen on the network
// and the products followed first. A brand is « seen here »: the version is still to be checked on each device.
// micasama - GPL-3.0-or-later

import { html, render } from '../core/html.js';
import { t } from '../core/i18n.js';
import { loadOptional } from '../core/data.js';
import { link, replaceQuery } from '../core/router.js';
import { canWrite } from '../core/api.js';
import { dateTime, number } from '../core/format.js';
import { alertTitle, brandOf, byImportance, devicesLink, isAlert, isDone, isMine, newsDate, readHere, setDone, sourceName } from '../core/news.js';
import { empty, pageHeader } from '../components/ui.js';
import { openSettings } from '../components/settings-dialog.js';

const FILTERS = {
  all: () => true,
  mine: isMine,
  certfr: (a) => a.source.startsWith('certfr'),
  cisa: (a) => a.source === 'cisa',
  cve: (a) => a.source === 'cve',
};
const FIRST = 25;   // rows of a section before « Tout afficher »

const cves = (a) => (a.cve_count ? `${a.cves.slice(0, 2).join(', ')}${a.cve_count > 2 ? ` ${t('alerts.and_others', { count: a.cve_count - Math.min(2, a.cves.length) })}` : ''}` : '');
const affected = (a) => (a.affected.length ? `${a.affected.slice(0, 2).join(' ; ')}${a.affected_count > 2 ? ` ${t('alerts.and_others', { count: a.affected_count - Math.min(2, a.affected.length) })}` : ''}` : '');

function row(doc, a) {
  const brand = brandOf(doc, a);
  const devices = brand && devicesLink(brand);
  const done = isDone(a);
  const facts = [['risk', a.risks.slice(0, 2).join(', ')], ['touches', affected(a)], ['read_here', brand ? readHere(brand) : '']].filter(([, text]) => text);
  const dates = a.updated_at && a.published_at && a.updated_at - a.published_at >= 86400
    ? t('alerts.updated', { date: newsDate(a.published_at), updated: newsDate(a.updated_at) }) : newsDate(a.published_at || a.updated_at);
  return html`<article class="alert-row${isMine(a) ? ' mine' : ''}${done ? ' done' : ''}" id="alert-${a.id}"><div>
      <div class="alert-chips">${brand ? html`<span class="alert-chip seen">${t('alerts.seen', { name: brand.name, count: brand.devices, devices: number(brand.devices) })}</span>` : ''}
        ${a.product ? html`<span class="alert-chip seen">${t('alerts.followed', { name: a.product })}</span>` : ''}
        ${a.exploited ? html`<span class="alert-chip">${t('alerts.exploited')}</span>` : ''}${a.ongoing ? html`<span class="alert-chip quiet">${t('alerts.ongoing')}</span>` : ''}</div>
      <h3>${alertTitle(a)}</h3>
      <p>${[sourceName(a.source), a.reference, dates].filter(Boolean).join(' · ')}</p></div>
    <dl>${facts.map(([name, text]) => html`<dt>${t(`alerts.${name}`)}</dt><dd>${text}</dd>`)}
      ${a.cve_count || a.cvss !== null ? html`<dt>CVE</dt><dd>${cves(a)}${a.cvss !== null ? html`${a.cve_count ? ' · ' : ''}<b class="alert-score">CVSS ${number(a.cvss, 1)}</b>` : ''}</dd>` : ''}</dl>
    <div class="alert-buttons"><a class="alert-button" href="${a.url}" target="_blank" rel="noopener noreferrer">${t(isAlert(a) ? 'alerts.read_alert' : a.source === 'certfr_notice' ? 'alerts.read_notice' : 'alerts.read_sheet')} ↗</a>
      ${devices ? html`<a class="alert-button" href="${devices}">${t('alerts.devices')}</a>` : ''}
      <button type="button" class="alert-button" data-done="${a.id}">${t(done ? 'alerts.undo' : 'alerts.done')}</button></div></article>`;
}

function sourcesLine(doc) {
  const security = doc.sources.filter((s) => s.kind === 'security');
  const read = security.map((s) => s.read_at).filter(Boolean);
  const answered = security.filter((s) => !s.error && s.read_at).length;
  return html`<div class="alert-sources${answered < security.length ? ' late' : ''}">${read.length ? t('alerts.read_at', { date: dateTime(Math.max(...read)), ok: answered, count: security.length }) : t('alerts.not_read')}<br>${t('alerts.private')}</div>`;
}

export async function show(main, route) {
  const doc = await loadOptional('news');
  pageHeader(t('alerts.title'), t('alerts.subtitle'));
  if (!doc || !doc.enabled) {
    render(main, html`<div class="panel">${empty(t(doc ? 'alerts.turned_off' : 'alerts.never_read'))}</div>`);
    return;
  }
  let filter = FILTERS[route.query.get('show')] ? route.query.get('show') : 'all';
  const asked = doc.alerts.find((a) => a.id === route.query.get('id'));
  if (asked && !FILTERS[filter](asked)) filter = 'all';
  const whole = new Set();   // sections opened with « Tout afficher »
  if (asked) ['mine', 'others', 'done'].forEach((name) => whole.add(name));

  const section = (name, rows, note) => (rows.length ? html`<h2 class="alert-heading">${t(`alerts.section.${name}`)} <small>${note}</small></h2>
    ${rows.slice(0, whole.has(name) ? rows.length : name === 'done' ? 0 : FIRST).map((a) => row(doc, a))}
    ${!whole.has(name) && rows.length > (name === 'done' ? 0 : FIRST) ? html`<button type="button" class="alert-button more" data-more="${name}">${t('alerts.show_all', { count: rows.length })}</button>` : ''}` : '');

  const draw = () => {
    const list = doc.alerts.filter(FILTERS[filter]).sort(byImportance);
    const open = list.filter((a) => !isDone(a));
    const mine = open.filter(isMine);
    const mineCount = doc.alerts.filter((a) => isMine(a) && !isDone(a)).length;
    const ongoing = doc.alerts.filter((a) => a.ongoing).length;
    const others = open.filter((a) => !isMine(a));
    render(main, html`<div class="alert-bar"><div class="fw-stats"><div class="fw-stat info"><b>${mineCount}</b><span>${t('alerts.stat_mine', { count: mineCount })}</span></div>
        <div class="fw-stat info"><b>${ongoing}</b><span>${t('alerts.stat_ongoing', { count: ongoing })}</span></div></div>
      <nav class="fw-tabs" aria-label="${t('alerts.filter_label')}">${Object.keys(FILTERS).map((name) => html`<a href="${link(['alerts'], { show: name === 'all' ? '' : name })}" data-filter="${name}"${name === filter ? html` class="on" aria-current="true"` : ''}>${t(`alerts.filter.${name}`)}</a>`)}</nav>
      ${sourcesLine(doc)}</div>
    <div class="alert-followed">${doc.brands.length ? html`${t('alerts.brands')} ${doc.brands.slice(0, 14).map((b) => html`<b>${b.name}</b>`)}` : t('alerts.no_brand')}
      ${doc.products.length ? html`${t('alerts.products')} ${doc.products.map((p) => html`<b>${p}</b>`)}` : ''}
      ${canWrite() ? html`<button type="button" id="alert-follow">+ ${t('alerts.follow')}</button>` : ''}</div>
    ${section('mine', mine, t('alerts.section.mine_note'))}${section('others', others, t('alerts.section.others_note'))}
    ${open.length ? '' : html`<div class="panel">${empty(t('alerts.nothing'))}</div>`}${section('done', list.filter(isDone), t('alerts.section.done_note'))}
    ${doc.sources.some((s) => s.id === 'cve') ? html`<p class="alert-nvd">${t('alerts.nvd')}</p>` : ''}`);
  };
  draw();
  if (asked) {
    const element = document.getElementById(`alert-${asked.id}`);
    element?.classList.add('asked');
    element?.scrollIntoView({ block: 'center' });
  }

  main.addEventListener('click', (event) => {
    const target = event.target.closest('[data-filter], [data-done], [data-more], #alert-follow');
    if (!target) return;
    if (target.dataset.filter) {
      event.preventDefault();
      filter = target.dataset.filter;
      whole.clear();
      replaceQuery({ show: filter === 'all' ? '' : filter });
    } else if (target.dataset.more) whole.add(target.dataset.more);
    else if (target.dataset.done) {
      const a = doc.alerts.find((x) => x.id === target.dataset.done);
      setDone(doc, a, !isDone(a));
    } else {
      openSettings('news');
      return;
    }
    draw();
  });
}
