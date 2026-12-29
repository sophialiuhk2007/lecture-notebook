/* Handwritten notes: a new page by pulling on past the last one, as in GoodNotes and NoteLedge, or by tapping the strip under it.
   NBInkPull(o): o = { scroll, after (the strip goes under this), on() a handwritten note is open, full() the last page has something on it,
   finger() a finger draws, add() }. Only a pull that starts at the end counts, so scrolling down fast does not add pages. Knows nothing else of the notebook. */
window.NBInkPull = (o) => {
  'use strict';
  const NEED = 160, el = document.createElement('button'), sc = o.scroll; el.type = 'button'; el.className = 'pgpull'; el.title = 'New page · or keep pulling'; el.setAttribute('aria-label', 'New page'); el.innerHTML = '<i></i><b aria-hidden="true">+</b>'; o.after.after(el);
  let sum = 0, last = 0, armed = false, idle = 0, touch = null;
  const end = () => sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 3, show = v => { el.style.setProperty('--p', Math.max(0, Math.min(1, v))); el.classList.toggle('go', v >= 1); }, drop = () => { sum = 0; show(0); };
  const add = () => { drop(); armed = false; o.add(); };
  el.addEventListener('mousedown', e => e.preventDefault()); el.addEventListener('click', add);
  sc.addEventListener('wheel', e => {
    if (!o.on() || e.ctrlKey || e.metaKey) return; const t = performance.now(); if (t - last > 160) { armed = end() && o.full(); sum = 0; } last = t;
    if (!armed || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return; sum = Math.max(0, sum + e.deltaY * (e.deltaMode === 1 ? 16 : 1)); show(sum / (NEED * 2)); clearTimeout(idle); if (sum >= NEED * 2) add(); else idle = setTimeout(drop, 220);
  }, { passive: true });
  // fingers: let go once the ring is full
  sc.addEventListener('touchstart', e => { const n = e.touches.length, f = e.touches[0]; touch = o.on() && end() && o.full() && f.touchType !== 'stylus' && n === 1 && !(o.finger() && e.target.closest('.drawbox')) ? { y: f.clientY, d: 0 } : null; }, { passive: true });
  sc.addEventListener('touchmove', e => { if (!touch) return; touch.d = touch.y - e.touches[0].clientY; show(touch.d / NEED); }, { passive: true });
  const up = e => { if (!touch) return; const go = e.type === 'touchend' && touch.d >= NEED; touch = null; if (go) add(); else drop(); }; sc.addEventListener('touchend', up); sc.addEventListener('touchcancel', up);
};
