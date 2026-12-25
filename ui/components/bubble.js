// bubble.js - bubble that follows the mouse over the ports of a drawing (switch faceplate, firewall), and the port and
// its label lit together: a port carries data-key, the label joined to it data-label with the same value;
// the ports that go together (aggregate) carry the same data-group and light up together.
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
    root.querySelectorAll('.mate').forEach((e) => e.classList.remove('mate'));
    current = part;
    if (!part) return;
    const lit = same(part.closest('svg'), part.dataset.key || part.dataset.label);
    lit.forEach((e) => e.classList.add('pointed'));
    const { group } = (lit.find((e) => e.dataset.group) || part).dataset;
    if (group) root.querySelectorAll(`[data-group="${group}"]`).forEach((e) => e.classList.add('mate'));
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
    let top = Math.max(0, Math.min(event.clientY + 16, window.innerHeight - bubble.offsetHeight - 10));
    const label = root.querySelector('.label.pointed');
    if (label && !bubble.hidden && event.clientY > bubble.offsetHeight + 16) {   // never over the lit label: above the mouse instead (3.1)
      bubble.style.top = `${top}px`;
      const [a, b] = [bubble.getBoundingClientRect(), label.getBoundingClientRect()];
      if (a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom) top = event.clientY - bubble.offsetHeight - 16;
    }
    bubble.style.top = `${top}px`;
  });
  root.addEventListener('mouseleave', leave);
  root.addEventListener('focusin', (event) => point(event.target.closest(PARTS)));
  root.addEventListener('focusout', () => point(null));
  return () => bubble.remove();
}
