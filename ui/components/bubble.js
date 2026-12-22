// bubble.js - bubble that follows the mouse over the ports of a drawing (switch faceplate, firewall), and the port and
// its label lit together: a port carries data-key, the label joined to it data-label with the same value.
// micasama - GPL-3.0-or-later

import { render } from '../core/html.js';

const PARTS = '.faceplate [data-key], .faceplate [data-label]';

// contentOf(key, port): markup of the bubble for a port of the drawing, or null for none. Returns the function that takes the bubble away.
export function portBubble(root, contentOf) {
  const bubble = document.createElement('div');
  bubble.className = 'bubble';
  bubble.hidden = true;
  document.body.append(bubble);
  let current = null;

  const same = (drawing, key) => [...drawing.querySelectorAll(PARTS)].filter((e) => (e.dataset.key || e.dataset.label) === key);
  const point = (part) => {
    if (part === current) return;
    root.querySelectorAll('.pointed').forEach((e) => e.classList.remove('pointed'));
    current = part;
    if (part) same(part.closest('svg'), part.dataset.key || part.dataset.label).forEach((e) => e.classList.add('pointed'));
  };
  const leave = () => {
    point(null);
    bubble.hidden = true;
  };

  root.addEventListener('mousemove', (event) => {
    const part = event.target.closest(PARTS);
    if (!part) {
      leave();
      return;
    }
    const key = part.dataset.key || part.dataset.label;
    if (part !== current || bubble.hidden) {
      point(part);
      const content = contentOf(key, same(part.closest('svg'), key).find((e) => e.dataset.key));
      bubble.hidden = !content;
      if (content) render(bubble, content);
    }
    bubble.style.left = `${Math.max(0, Math.min(event.clientX + 16, window.innerWidth - bubble.offsetWidth - 10))}px`;
    bubble.style.top = `${Math.max(0, Math.min(event.clientY + 16, window.innerHeight - bubble.offsetHeight - 10))}px`;
  });
  root.addEventListener('mouseleave', leave);
  root.addEventListener('focusin', (event) => point(event.target.closest(PARTS)));
  root.addEventListener('focusout', () => point(null));
  return () => bubble.remove();
}
