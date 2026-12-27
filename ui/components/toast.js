// toast.js - Message at the bottom of the page for a while (2.10.1 « toast »): ok, warning or waiting.
// micasama - GPL-3.0-or-later

import { html, render } from '../core/html.js';

export function toast(text, level, ms) {
  let box = document.getElementById('home-toast');
  if (!box) {
    box = document.createElement('div');
    box.id = 'home-toast';
    box.setAttribute('role', 'status');
    document.body.append(box);
  }
  box.className = `visible ${level}`;
  render(box, html`<i></i><span>${text}</span>`);
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => box.classList.remove('visible'), ms);
}
