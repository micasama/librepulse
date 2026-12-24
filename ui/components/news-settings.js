// news-settings.js - « Paramètres > Alertes et actualités » (3.1): where the security alerts and the technology news are
// shown (home page, TV mode), which ones, and the sources the server reads. The choices of display are kept like the
// others (this browser, or everybody with « Enregistrement »); sources, products and proxy belong to the server: they are
// saved at once for everybody, by administrators.
// micasama - GPL-3.0-or-later

import { html, render } from '../core/html.js';
import { t } from '../core/i18n.js';
import { loadOptional, forget } from '../core/data.js';
import { dateTime } from '../core/format.js';
import { NEWS_TV_SECONDS, pref } from '../core/prefs.js';
import { NEWS_SOURCES, canWrite, setNews, validFeed, validProduct, validProxy } from '../core/api.js';

const options = (list, chosen, text) => html`${list.map((v) => html`<option value="${v}"${v === chosen ? html` selected` : ''}>${text(v)}</option>`)}`;
const select = (name, label, list, text = (v) => t(`settings.news.${name.replace(/^news_/, '')}.${v}`)) => html`<label>${label}<select class="settings-select" data-news="${name}">${options(list, pref(name), text)}</select></label>`;

function screen(on, what, title, note) {
  return html`<div class="news-screen"><input type="checkbox" class="news-switch" role="switch" data-news="${on}" id="set-${on}"${pref(on) ? html` checked` : ''}>
    <label for="set-${on}"><b>${title}</b><small>${note}</small></label>
    <select class="settings-select" data-news="${what}" aria-label="${title}">${options(['alerts', 'all'], pref(what), (v) => t(`settings.news.content.${v}`))}</select></div>`;
}

export async function newsSettings(box, { change, message, apiFailed }) {
  const [saved, doc] = await Promise.all([loadOptional('news_settings'), loadOptional('news')]);
  const server = { sources: saved ? saved.sources : NEWS_SOURCES, feeds: saved ? saved.feeds : [], products: saved ? saved.products : [], proxy: saved ? saved.proxy : '' };
  const admin = canWrite();
  let proxied = server.proxy !== '';

  const lastReading = () => {
    if (doc && !doc.enabled) return html`<p class="settings-note">${t('settings.news.turned_off')}</p>`;
    if (!doc) return html`<p class="settings-note">${t('settings.news.never_read')}</p>`;
    const read = doc.sources.map((s) => s.read_at).filter(Boolean);
    const failed = doc.sources.filter((s) => s.error);
    return html`<p class="settings-note">${read.length ? t('settings.news.last', { date: dateTime(Math.max(...read)), ok: doc.sources.length - failed.length, count: doc.sources.length }) : t('settings.news.never_read')}</p>
      ${failed.map((s) => html`<div class="check-line warning"><b>!</b><div>${s.id === 'feed' ? s.name || s.url : t(`settings.news.source.${s.id}`)}<small>${t(`settings.news.error.${s.error}`)}${s.read_at ? ` ${t('settings.news.kept', { date: dateTime(s.read_at) })}` : ''}</small></div></div>`)}`;
  };
  const items = (list, kind) => list.map((x) => html`<span class="news-item">${x}${admin ? html`<button type="button" data-remove="${kind}" data-value="${x}" title="${t('common.remove')}" aria-label="${t('common.remove')} ${x}">✕</button>` : ''}</span>`);
  const adder = (id, type, text, max) => (admin ? html`<div class="news-add"><input type="${type}" id="${id}" maxlength="${max}" spellcheck="false" autocomplete="off" placeholder="${text}" aria-label="${text}"><button type="button" class="dialog-button secondary" data-add="${id}">${t('common.add')}</button></div>` : '');

  const draw = () => {
    render(box, html`<label class="settings-label">${t('settings.news.where')}</label>
      ${screen('news_home_on', 'news_home', t('settings.news.home_page'), t('settings.news.home_note'))}
      ${screen('news_tv_on', 'news_tv', t('settings.news.tv_screen'), t('settings.news.tv_note'))}
      <div class="settings-pair">${select('news_home_speed', t('settings.news.speed_label'), ['slow', 'normal', 'fast'])}
        ${select('news_tv_seconds', t('settings.news.seconds_label'), NEWS_TV_SECONDS, (count) => t('settings.news.seconds', { count }))}</div>
      <p class="settings-note">${t('settings.news.loop_note')}</p>
      <label class="settings-label">${t('settings.news.shown')}</label>
      <div class="settings-pair">${select('news_filter', t('settings.news.filter_label'), ['all', 'mine'])}${select('news_hide', t('settings.news.hide_label'), ['next', 'day'])}</div>
      <p class="settings-note news-title">${t('settings.news.products')}</p>
      <div class="news-items">${server.products.length ? items(server.products, 'products') : html`<small>${t('settings.news.no_product')}</small>`}</div>
      ${adder('set-news-product', 'text', t('settings.news.product_hint'), 60)}
      <label class="settings-label">${t('settings.news.sources')}</label>
      <p class="settings-note">${t('settings.news.sources_note')}</p>
      ${NEWS_SOURCES.map((s) => html`<label class="settings-check"><input type="checkbox" data-source="${s}"${server.sources.includes(s) ? html` checked` : ''}${admin ? '' : html` disabled`}> <span><b>${t(`settings.news.source.${s}`)}</b> <small>${t(`settings.news.source_note.${s}`)}</small></span></label>`)}
      <div class="news-items">${items(server.feeds, 'feeds')}</div>
      ${adder('set-news-feed', 'url', t('settings.news.feed_hint'), 500)}
      <div class="settings-pair"><label>${t('settings.news.internet')}<select class="settings-select" id="set-news-access"${admin ? '' : html` disabled`}>${options(['direct', 'proxy'], proxied ? 'proxy' : 'direct', (v) => t(`settings.news.access.${v}`))}</select></label>
        ${proxied ? html`<label>${t('settings.news.proxy')}<input type="text" id="set-news-proxy" maxlength="280" spellcheck="false" autocomplete="off" placeholder="http://proxy:3128" value="${server.proxy}"${admin ? '' : html` disabled`}></label>` : ''}</div>
      ${lastReading()}${admin ? '' : html`<p class="settings-note">${t('settings.news.admin')}</p>`}`);
  };

  // Saved whole, at once; what was typed wrong or refused is put back.
  const save = async (next) => {
    try {
      await setNews({ ...server, ...next });
      Object.assign(server, next);
      forget('news_settings');
      message(t('settings.news.saved'));
    } catch (error) {
      apiFailed(error);
    }
    draw();
  };
  const add = (input) => {
    const value = input.value.replace(/\s+/g, ' ').trim();
    if (!value) return;
    const feed = input.id === 'set-news-feed';
    if (feed ? !validFeed(value) : !validProduct(value)) {
      message(t(feed ? 'settings.news.bad_feed' : 'settings.news.bad_product'), 'critical');
      return;
    }
    const kind = feed ? 'feeds' : 'products';
    save({ [kind]: [...new Set([...server[kind], value])] });
  };

  draw();
  box.addEventListener('change', (event) => {
    const { target } = event;
    const name = target.dataset.news;
    if (name) {
      change(name, target.type === 'checkbox' ? target.checked : name === 'news_tv_seconds' ? Number(target.value) : target.value);
      message(t('settings.news.applied'));
    } else if (target.dataset.source) {
      save({ sources: NEWS_SOURCES.filter((s) => (s === target.dataset.source ? target.checked : server.sources.includes(s))) });
    } else if (target.id === 'set-news-access') {
      proxied = target.value === 'proxy';
      if (!proxied && server.proxy) save({ proxy: '' });
      else draw();
    } else if (target.id === 'set-news-proxy') {
      const proxy = target.value.trim();
      if (validProxy(proxy)) save({ proxy });
      else message(t('settings.news.bad_proxy'), 'critical');
    }
  });
  box.addEventListener('click', (event) => {
    const { add: field, remove, value } = event.target.closest('button')?.dataset || {};
    if (field) add(box.querySelector(`#${field}`));
    if (remove) save({ [remove]: server[remove].filter((x) => x !== value) });
  });
  box.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || !event.target.matches('.news-add input, #set-news-proxy')) return;
    event.preventDefault();   // the dialog is a form: Enter would close it
    if (event.target.matches('.news-add input')) add(event.target);
    else event.target.blur();
  });
}
