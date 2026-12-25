// back-to-top.js - round button at the bottom right of every page (3.1): back to the top once the page has scrolled.
// micasama - GPL-3.0-or-later

import { icon } from '../core/icons.js';
import { html, render } from '../core/html.js';
import { t } from '../core/i18n.js';

const SHOWN_AFTER = 300;   // pixels scrolled before it appears
const GAP = 12;            // pixels kept above the footer, whose links it must not cover

let button = null;

function place() {
  if (!button.isConnected) return;
  button.classList.toggle('on', window.scrollY > SHOWN_AFTER);
  const footer = document.getElementById('footer');
  const covered = footer ? window.innerHeight - footer.getBoundingClientRect().top : 0;
  button.style.setProperty('--lift', `${covered > 0 ? Math.round(covered + GAP) : 0}px`);
}

// Called each time the frame of the page is drawn (the frame replaces everything in the body).
export function addBackToTop() {
  if (!button) {
    button = document.createElement('button');
    button.type = 'button';
    button.className = 'back-to-top';
    button.addEventListener('click', () => {
      const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      window.scrollTo({ top: 0, behavior: still ? 'instant' : 'smooth' });
      document.getElementById('view').focus({ preventScroll: true });   // the button goes away: the keyboard starts again from the page
    });
    window.addEventListener('scroll', place, { passive: true });
    window.addEventListener('resize', place);
  }
  render(button, html`${icon('to_top', 20)}`);
  button.title = t('nav.to_top');
  button.setAttribute('aria-label', t('nav.to_top'));
  document.body.append(button);
  place();
}
