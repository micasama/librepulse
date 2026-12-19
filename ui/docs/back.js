// back.js - « Retour à LibrePulse » of the « Code source » and « Guide » pages (written by tools/build-docs.py).
// micasama - GPL-3.0-or-later
//
// Beside LibreNMS these pages are in docs/ under the page itself: ../ is right. As a LibreNMS plugin they are served
// with the interface files from <LibreNMS>/plugins/librepulse/docs/ while the page is <LibreNMS>/librepulse/: ../ would
// lead to the folder of the files (403). The page notes its own address when it opens (same server); else the address
// of the plugin page is worked out from the address of these pages.
(function () {
  'use strict';
  let target = '';
  try {
    const noted = window.localStorage.getItem('librepulse.page_url') || '';
    if (noted && new URL(noted).origin === window.location.origin) target = noted;
  } catch (error) {
    target = '';
  }
  if (!target) {
    const at = window.location.pathname.indexOf('/plugins/librepulse/docs/');
    if (at >= 0) target = window.location.origin + window.location.pathname.slice(0, at) + '/librepulse/';
  }
  if (!target) return;
  document.addEventListener('DOMContentLoaded', function () {
    document.querySelectorAll('a.back-to-page').forEach(function (a) { a.href = target; });
  });
}());
