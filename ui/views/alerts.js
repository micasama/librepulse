// alerts.js - « Alertes de sécurité » (3.1): what CERT-FR (ANSSI), CISA and the NVD say, the brands seen on the network
// and the products followed first. A brand is « seen here »: the version is still to be checked on each device.
// micasama - GPL-3.0-or-later

import { html, render } from '../core/html.js';
import { t } from '../core/i18n.js';
import { loadOptional } from '../core/data.js';
import { link, replaceQuery } from '../core/router.js';
import { canWrite } from '../core/api.js';
import { dateTime, number } from '../core/format.js';
import { icon, sourceMark } from '../core/icons.js';
import { alertTitle, brandOf, devicesLink, foundFirst, isAlert, isDone, isMine, isWithin, LEVELS, matches, newsDate, PERIODS, readHere, searchWords, setDone, SORTS,
  sourceName } from '../core/news.js';
import { empty, pageHeader } from '../components/ui.js';
import { openSettings } from '../components/settings-dialog.js';

const FILTERS = {
  all: () => true,
  mine: isMine,
  certfr: (a) => a.source.startsWith('certfr'),
  cisa: (a) => a.source === 'cisa',
  cve: (a) => a.source === 'cve',
};
const HOVER = 150;  // ms over a brand before the list shows it, so that crossing the brands changes nothing
const LEAVE = 700;  // ms to go from the brand down to the list, which then stays as long as the pointer is on it
const PRODUCT = 'product:';   // in the choice « Marque »: a product followed, not the key of a brand
const FIRST = 25;   // rows of a section before « Tout afficher »

const cves = (a, words) => (a.cve_count ? `${foundFirst(a.cves, words).slice(0, 2).join(', ')}${a.cve_count > 2 ? ` ${t('alerts.and_others', { count: a.cve_count - Math.min(2, a.cves.length) })}` : ''}` : '');
const affected = (a, words) => (a.affected.length ? `${foundFirst(a.affected, words).slice(0, 2).join(' ; ')}${a.affected_count > 2 ? ` ${t('alerts.and_others', { count: a.affected_count - Math.min(2, a.affected.length) })}` : ''}` : '');

function row(doc, a, words) {
  const brand = brandOf(doc, a);
  const devices = brand && devicesLink(brand);
  const done = isDone(a);
  const facts = [['risk', a.risks.slice(0, 2).join(', ')], ['touches', affected(a, words)], ['read_here', brand ? readHere(brand) : '']].filter(([, text]) => text);
  const dates = a.updated_at && a.published_at && a.updated_at - a.published_at >= 86400
    ? t('alerts.updated', { date: newsDate(a.published_at), updated: newsDate(a.updated_at) }) : newsDate(a.published_at || a.updated_at);
  return html`<article class="alert-row${isMine(a) ? ' mine' : ''}${done ? ' done' : ''}" id="alert-${a.id}" data-kind="${a.source}">
    <div class="alert-source">${sourceMark(a.source)}<b>${sourceName(a.source)}</b><span>${t(`alerts.kind.${a.source}`)}</span></div><div>
      <div class="alert-chips">${brand ? html`<span class="alert-chip seen">${t('alerts.seen', { name: brand.name, count: brand.devices, devices: number(brand.devices) })}</span>` : ''}
        ${a.product ? html`<span class="alert-chip seen">${t('alerts.followed', { name: a.product })}</span>` : ''}
        ${a.exploited ? html`<span class="alert-chip">${t('alerts.exploited')}</span>` : ''}${a.ongoing ? html`<span class="alert-chip quiet">${t('alerts.ongoing')}</span>` : ''}</div>
      <h3>${alertTitle(a)}</h3>
      <p>${[a.reference, dates].filter(Boolean).join(' · ')}</p></div>
    <dl>${facts.map(([name, text]) => html`<dt>${t(`alerts.${name}`)}</dt><dd>${text}</dd>`)}
      ${a.cve_count || a.cvss !== null ? html`<dt>CVE</dt><dd>${cves(a, words)}${a.cvss !== null ? html`${a.cve_count ? ' · ' : ''}<b class="alert-score">CVSS ${number(a.cvss, 1)}</b>` : ''}</dd>` : ''}</dl>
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
  const query = (name, known, usual) => (known(route.query.get(name)) ? route.query.get(name) : usual);
  const choice = {
    show: query('show', (v) => v in FILTERS, 'all'),
    q: route.query.get('q') || '',
    sort: query('sort', (v) => v in SORTS, 'importance'),
    level: query('level', (v) => v in LEVELS, 'all'),
    days: query('days', (v) => PERIODS.includes(Number(v)), ''),
    brand: query('brand', (v) => doc.brands.some((b) => b.key === v) || (v || '').startsWith(PRODUCT) && doc.products.includes(v.slice(PRODUCT.length)), ''),
  };
  const asked = doc.alerts.find((a) => a.id === route.query.get('id'));
  const whole = new Set();   // sections opened with « Tout afficher »

  let timer = 0;
  let still = Boolean(asked);   // a brand drawn under a pointer that did not move is not a choice: the alert asked for stays
  let hovered = '';   // brand under the pointer: shown as if it was chosen, until the pointer leaves
  const about = (a, brand) => (brand.startsWith(PRODUCT) ? a.product === brand.slice(PRODUCT.length) : a.brand === brand);
  const kept = () => {
    const brand = hovered || choice.brand;
    const words = searchWords(choice.q);
    return doc.alerts.filter((a) => FILTERS[choice.show](a) && LEVELS[choice.level](a) && (!choice.days || isWithin(a, Number(choice.days)))
      && (!brand || about(a, brand)) && matches(doc, a, words)).sort(SORTS[choice.sort]());
  };
  const filtered = () => Boolean(choice.q.trim() || choice.level !== 'all' || choice.days || choice.brand);
  const narrowed = () => Boolean(hovered) || filtered();
  const address = (changes = {}) => {
    const { show: tab, q, sort, level, days, brand } = { ...choice, ...changes };
    return { show: tab === 'all' ? '' : tab, q: q.trim(), sort: sort === 'importance' ? '' : sort, level: level === 'all' ? '' : level, days, brand };
  };
  if (asked) {
    if (!kept().includes(asked)) Object.assign(choice, { show: 'all', q: '', level: 'all', days: '', brand: '' });
    ['mine', 'others', 'list', 'done'].forEach((name) => whole.add(name));
  }

  const select = (name, values) => html`<label class="alert-choice"><span>${t(`alerts.by.${name}`)}</span><select data-choice="${name}">
    ${values.map(([value, text]) => html`<option value="${value}"${String(choice[name]) === value ? html` selected` : ''}>${text}</option>`)}</select></label>`;
  const brands = [...doc.brands.map((b) => [b.key, b.name]), ...doc.products.map((p) => [PRODUCT + p, p])].sort((a, b) => a[1].localeCompare(b[1]));
  const chip = (value, name) => html`<button type="button" class="alert-brand" data-brand="${value}" aria-pressed="${choice.brand === value ? 'true' : 'false'}" title="${t('alerts.brand_help')}">${name}</button>`;
  render(main, html`<div id="alert-top"></div>
    <div class="alert-tools" role="search"><div class="field${choice.q ? ' filled' : ''}">${icon('search', 14)}<input type="search" id="alert-search" value="${choice.q}" autocomplete="off"
        placeholder="${t('alerts.search')}" aria-label="${t('alerts.search')}"><button type="button" class="clear" data-clear="q" title="${t('home.clear')}" aria-label="${t('home.clear')}">×</button></div>
      ${select('sort', Object.keys(SORTS).map((v) => [v, t(`alerts.sort.${v}`)]))}
      ${select('level', Object.keys(LEVELS).map((v) => [v, t(`alerts.level.${v}`)]))}
      ${select('days', [['', t('alerts.any_date')], ...PERIODS.map((n) => [String(n), t('alerts.last_days', { count: n })])])}
      ${brands.length ? select('brand', [['', t('alerts.any_brand')], ...brands]) : ''}
      <p class="alert-count" role="status"></p></div>
    <div id="alert-list"></div>`);
  const [top, list, tools] = ['#alert-top', '#alert-list', '.alert-tools'].map((s) => main.querySelector(s));
  const search = main.querySelector('#alert-search');

  const section = (name, rows, note, words) => {
    const first = name === 'done' && !narrowed() ? 0 : FIRST;
    return rows.length ? html`<h2 class="alert-heading">${t(`alerts.section.${name}`)} <small>${note}</small></h2>
    ${rows.slice(0, whole.has(name) ? rows.length : first).map((a) => row(doc, a, words))}
    ${!whole.has(name) && rows.length > first ? html`<button type="button" class="alert-button more" data-more="${name}">${t('alerts.show_all', { count: rows.length })}</button>` : ''}` : '';
  };

  const drawTop = () => {
    const mineCount = doc.alerts.filter((a) => isMine(a) && !isDone(a)).length;
    const ongoing = doc.alerts.filter((a) => a.ongoing).length;
    render(top, html`<div class="alert-bar"><div class="fw-stats"><div class="fw-stat info"><b>${mineCount}</b><span>${t('alerts.stat_mine', { count: mineCount })}</span></div>
        <div class="fw-stat info"><b>${ongoing}</b><span>${t('alerts.stat_ongoing', { count: ongoing })}</span></div></div>
      <nav class="fw-tabs" aria-label="${t('alerts.filter_label')}">${Object.keys(FILTERS).map((name) => html`<a href="${link(['alerts'], address({ show: name }))}" data-filter="${name}"${name === choice.show ? html` class="on" aria-current="true"` : ''}>${t(`alerts.filter.${name}`)}</a>`)}</nav>
      ${sourcesLine(doc)}</div>
    <div class="alert-followed">${doc.brands.length ? html`${t('alerts.brands')} ${doc.brands.slice(0, 14).map((b) => chip(b.key, b.name))}` : t('alerts.no_brand')}
      ${doc.products.length ? html`${t('alerts.products')} ${doc.products.map((p) => chip(PRODUCT + p, p))}` : ''}
      ${canWrite() ? html`<button type="button" id="alert-follow">+ ${t('alerts.follow')}</button>` : ''}</div>`);
  };
  const drawList = () => {
    const words = searchWords(choice.q);
    const found = kept();
    const open = found.filter((a) => !isDone(a));
    // by date, name or severity, the brands seen here are no longer apart: one list, in the order asked
    render(list, html`${choice.sort === 'importance'
      ? html`${section('mine', open.filter(isMine), t('alerts.section.mine_note'), words)}${section('others', open.filter((a) => !isMine(a)), t('alerts.section.others_note'), words)}`
      : section('list', open, t(`alerts.sorted.${choice.sort}`), words)}
    ${open.length ? '' : html`<div class="panel">${empty(t(narrowed() ? 'alerts.not_found' : 'alerts.nothing'))}</div>`}${section('done', found.filter(isDone), t('alerts.section.done_note'), words)}
    ${doc.sources.some((s) => s.id === 'cve') ? html`<p class="alert-nvd">${t('alerts.nvd')}</p>` : ''}`);
    render(main.querySelector('.alert-count'), html`${t('alerts.found', { count: found.length, total: doc.alerts.length })}
      ${filtered() ? html`<button type="button" class="alert-button" data-clear="all">${t('alerts.clear')}</button>` : ''}`);
    for (const button of top.querySelectorAll('[data-brand]')) button.classList.toggle('on', button.dataset.brand === (hovered || choice.brand));
    search.parentElement.classList.toggle('filled', Boolean(choice.q));
    for (const box of tools.querySelectorAll('select')) box.classList.toggle('on', !['', 'all', 'importance'].includes(box.value));
  };
  const draw = () => {
    drawTop();
    drawList();
  };
  const change = (changes) => {
    clearTimeout(timer);
    hovered = '';
    Object.assign(choice, changes);
    whole.clear();
    replaceQuery(address());
    draw();
  };
  draw();
  if (asked) {
    const element = document.getElementById(`alert-${asked.id}`);
    element?.classList.add('asked');
    element?.scrollIntoView({ block: 'center' });
    document.addEventListener('pointermove', () => (still = false), { once: true });
  }

  search.addEventListener('input', () => change({ q: search.value }));
  tools.addEventListener('change', (event) => {
    if (event.target.dataset.choice) change({ [event.target.dataset.choice]: event.target.value });
  });
  // A brand under the pointer shows its alerts in the list; the list stays while it is read, a click keeps the choice.
  const preview = (brand, delay) => {
    clearTimeout(timer);
    if (brand === hovered) return;
    timer = setTimeout(() => {
      if (!main.isConnected) return;
      hovered = brand;
      drawList();
    }, delay);
  };
  main.addEventListener('pointerover', (event) => {
    if (still || event.pointerType !== 'mouse') return;   // a finger chooses with a tap
    const brand = event.target.closest('[data-brand]');
    if (brand) preview(brand.dataset.brand, HOVER);
    else if (hovered && event.target.closest('#alert-list')) clearTimeout(timer);
    else preview('', LEAVE);
  });
  main.addEventListener('pointerleave', () => preview('', LEAVE));
  main.addEventListener('click', (event) => {
    const target = event.target.closest('[data-filter], [data-brand], [data-done], [data-more], [data-clear], #alert-follow');
    if (!target) return;
    if (target.dataset.filter) {
      event.preventDefault();
      change({ show: target.dataset.filter });
    } else if (target.dataset.brand) {
      const { brand } = target.dataset;
      change({ brand: choice.brand === brand ? '' : brand });
      tools.querySelector('[data-choice="brand"]').value = choice.brand;
      top.querySelector(`[data-brand="${CSS.escape(brand)}"]`).focus({ preventScroll: true });
    } else if (target.dataset.clear) {
      search.value = '';
      if (target.dataset.clear === 'all') for (const name of ['level', 'days', 'brand']) { const box = tools.querySelector(`[data-choice="${name}"]`); if (box) box.selectedIndex = 0; }
      change(target.dataset.clear === 'all' ? { q: '', level: 'all', days: '', brand: '' } : { q: '' });
      search.focus();
    } else if (target.dataset.more) {
      whole.add(target.dataset.more);
      draw();
    } else if (target.dataset.done) {
      const a = doc.alerts.find((x) => x.id === target.dataset.done);
      setDone(doc, a, !isDone(a));
      draw();
    } else openSettings('news');
  });
}
