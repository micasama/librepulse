// tree-alert.js - « Le réseau se réorganise sans arrêt » (3.3), under the « Réorganisations du réseau » tile: how often, day and night, and how to
// go back to the device that causes it. LibreNMS counts the changes of a switch, not the port they come by: the switches
// say it, so the box gives the commands to paste, one switch after the other. They only read, the page sends nothing.
// micasama - GPL-3.0-or-later

import { html } from '../core/html.js';
import { t } from '../core/i18n.js';
import { number } from '../core/format.js';
import { link } from '../core/router.js';
import { chip } from './ui.js';
import { family, familyName, treeCommands } from './commands.js';

// Command families of the network, the one of the root first: that is where to start.
function families(switches, root) {
  const all = [root, ...switches].filter(Boolean).map(family).filter(Boolean);
  return [...new Set(all)];
}

export function treeAlert(x, switches) {
  const root = switches.find((s) => s.device_id === x.root_device_id);
  const names = families(switches, root);
  return html`<section class="alert-box tree-alert"><b>${t('loops.tree.title')}</b> ${chip('warning', t('loops.tree.count', { count: number(x.changes_24h) }))}
    <p>${t('loops.tree.what')}</p>
    <p>${t('loops.tree.rhythm', { moving: x.hours_moving, read: x.hours_read })} ${t('loops.tree.effect', { count: x.switches })}</p>
    <details class="who-how"><summary>${t('loops.tree.how')}</summary><ol>
      <li>${root ? html`${t('loops.tree.start')} <a href="${link(['switch', root.device_id])}"><b>${root.name}</b></a>.` : t('loops.tree.start_unknown')}</li>
      <li>${t('loops.tree.follow')}</li><li>${t('loops.tree.next')}</li><li>${t('loops.tree.source')}</li><li>${t('loops.tree.fix')}</li></ol>
      <p class="muted-text">${t(names.length ? 'loops.tree.read_only' : 'loops.tree.no_commands')}</p>
      ${names.map((name, i) => html`<details class="tree-family"${i ? '' : html` open`}><summary>${familyName(name)}</summary>${treeCommands(name)}</details>`)}</details></section>`;
}
