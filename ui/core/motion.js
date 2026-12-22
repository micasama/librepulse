// motion.js - cards that move smoothly (3.0.4): the ones that change place glide there, a card dragged with the mouse, a
// finger or a pen follows it while the others make room, a card that changes size grows into it. Nothing moves by itself
// when the system asks for reduced motion: the order and the size change at once.
// micasama - GPL-3.0-or-later

const EASE = 'cubic-bezier(.2, .8, .2, 1)';
const SPRING = 'cubic-bezier(.25, 1.35, .4, 1)';
const START = 5;     // pixels before a press becomes a drag: a click stays a click
const EDGE = 80;     // near the top or the bottom of the window, the page scrolls
const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// Where a card is drawn from its place: [x, y], also in the middle of a glide.
function shift(element) {
  const [x = 0, y = 0] = (getComputedStyle(element).translate.match(/-?[\d.]+/g) || []).map(Number);
  return [x, y];
}
// Place of a card in the page layout, wherever it is drawn: {x, y} of its centre, width, height.
function place(element) {
  const r = element.getBoundingClientRect();
  const [dx, dy] = shift(element);
  return { x: r.left + r.width / 2 - dx, y: r.top + r.height / 2 - dy, width: element.offsetWidth, height: element.offsetHeight };
}

// Runs change(), then lets the cards glide from where they were seen to their new place. cards(): the cards, before and
// after; key(card): what tells that two elements are the same card, when change() draws them again. except: a card left alone.
export function glide(cards, change, { key = (x) => x, except = null } = {}) {
  if (still()) {
    change();
    return;
  }
  const from = new Map([...cards()].map((x) => [key(x), x.getBoundingClientRect()]));
  change();
  [...cards()].filter((x) => x !== except).forEach((x) => {
    x.getAnimations().filter((a) => a.id === 'glide').forEach((a) => a.cancel());
    const before = from.get(key(x));
    const now = x.getBoundingClientRect();
    if (!before) {
      x.animate({ opacity: [0, 1], scale: ['.94', '1'] }, { duration: 300, easing: EASE });
      return;
    }
    const [dx, dy] = [before.left - now.left, before.top - now.top];
    if (Math.abs(dx) + Math.abs(dy) < 1) return;
    x.animate({ translate: [`${dx}px ${dy}px`, '0px 0px'] }, { duration: 380, easing: EASE, id: 'glide' });
  });
}

// A card that has just changed size grows or shrinks into it; the cards below follow. from: its size before.
export function grow(element, from) {
  if (still()) return;
  const [width, height] = [element.offsetWidth, element.offsetHeight];
  if (Math.abs(width - from.width) + Math.abs(height - from.height) < 2) return;
  element.classList.add('growing');
  const done = () => element.classList.remove('growing');
  element.animate({ width: [`${from.width}px`, `${width}px`], height: [`${from.height}px`, `${height}px`] }, { duration: 320, easing: EASE }).finished.then(done, done);
}

// Dashed frame where the card held will land; null takes it away.
export function landing(box) {
  let frame = document.getElementById('landing');
  if (!box) {
    if (frame) frame.remove();
    return;
  }
  if (!frame) {
    frame = document.createElement('i');
    frame.id = 'landing';
    document.body.append(frame);
  }
  const at = { left: box.x - box.width / 2 + window.scrollX, top: box.y - box.height / 2 + window.scrollY, width: box.width, height: box.height };
  Object.entries(at).forEach(([name, value]) => frame.style.setProperty(name, `${value}px`));
}

// Cards of root put in order by dragging. pick(event): the card to move, or null; group(card): the cards it can change
// places with, itself included, all in the same parent; dropped(card): the order has changed.
export function sortable(root, { pick, group, dropped }) {
  root.addEventListener('pointerdown', (press) => {
    const card = press.button === 0 && press.isPrimary ? pick(press) : null;
    if (!card) return;
    const parent = card.parentNode;
    const start = place(card);
    const next = card.nextSibling;
    const pointer = { x: press.clientX, y: press.clientY };
    let held = false;
    let frame = 0;

    // moves the card to its nearest neighbour when that brings its place closer to where it is held; each change is
    // closer than the one before, so the cards never go back and forth
    const makeRoom = (x, y) => {
      const distance = (p) => Math.hypot(p.x - x, p.y - y);
      const others = [...group(card)].filter((c) => c !== card);
      if (!others.length) return;
      const near = others.map((c) => [distance(place(c)), c]).reduce((a, b) => (b[0] < a[0] ? b : a))[1];
      const back = card.nextSibling;
      const now = distance(place(card));
      const best = [near, near.nextSibling].filter((before) => before !== card && before !== back).map((before) => {
        parent.insertBefore(card, before);
        return [distance(place(card)), before];
      }).concat([[now - 2, back]]).reduce((a, b) => (b[0] < a[0] ? b : a));
      parent.insertBefore(card, back);
      if (best[1] !== back) glide(() => group(card), () => parent.insertBefore(card, best[1]), { except: card });
    };
    const follow = () => {
      const [x, y] = [start.x + pointer.x - press.clientX, start.y + pointer.y - press.clientY];
      makeRoom(x, y);
      const p = place(card);
      card.style.setProperty('translate', `${x - p.x}px ${y - p.y}px`);
      landing(p);
    };
    const loop = () => {
      const pull = pointer.y < EDGE ? pointer.y - EDGE : Math.max(0, pointer.y - window.innerHeight + EDGE);
      if (pull) window.scrollBy({ top: pull / 5, behavior: 'instant' });
      follow();
      frame = requestAnimationFrame(loop);
    };
    const move = (event) => {
      if (event.pointerId !== press.pointerId) return;
      Object.assign(pointer, { x: event.clientX, y: event.clientY });
      if (held || Math.hypot(pointer.x - press.clientX, pointer.y - press.clientY) < START) return;
      held = true;
      document.body.classList.add('holding');
      card.classList.add('held');
      window.getSelection().removeAllRanges();
      frame = requestAnimationFrame(loop);
    };
    const end = (keep) => {
      ['pointermove', 'pointerup', 'pointercancel'].forEach((name) => window.removeEventListener(name, listeners[name]));
      window.removeEventListener('keydown', escape, true);
      if (!held) return;
      cancelAnimationFrame(frame);
      if (keep) follow();
      else glide(() => group(card), () => parent.insertBefore(card, next), { except: card });
      const seen = card.getBoundingClientRect();
      card.style.removeProperty('translate');
      card.classList.remove('held');
      document.body.classList.remove('holding');
      landing(null);
      if (!still() && card.isConnected) {
        const p = place(card);
        const from = `${seen.left + seen.width / 2 - p.x}px ${seen.top + seen.height / 2 - p.y}px`;
        card.animate({ translate: [from, '0px 0px'] }, { duration: 320, easing: SPRING, id: 'glide' });
      }
      // the click that ends the drag opens nothing
      const swallow = (event) => {
        event.preventDefault();
        event.stopPropagation();
      };
      window.addEventListener('click', swallow, { capture: true, once: true });
      setTimeout(() => window.removeEventListener('click', swallow, true), 0);
      if (keep && card.nextSibling !== next) dropped(card);
    };
    const escape = (event) => {
      if (event.key !== 'Escape' || !held) return;
      event.preventDefault();
      event.stopPropagation();
      end(false);
    };
    const listeners = { pointermove: move, pointerup: (event) => { move(event); end(true); }, pointercancel: () => end(false) };
    Object.entries(listeners).forEach(([name, run]) => window.addEventListener(name, run));
    window.addEventListener('keydown', escape, true);
  });
}
