// A long note without the scrolling: one small line for each heading at the right edge of the page.
// Point at the lines (or tap them) to see the titles; click a title to go there. It reads only the page itself.
(function () {
  'use strict';
  const $ = id => document.getElementById(id), sc = $('scroll'), blocks = $('blocks'); if (!sc || !blocks) return;
  const nav = document.createElement('nav'); nav.id = 'jump'; nav.hidden = true; nav.setAttribute('aria-label', 'Headings in this note'); sc.parentNode.appendChild(nav);
  let heads = [], sig = '', t = 0, raf = 0, pin = null; // pin: the heading just gone to is the one you are in, until you scroll on yourself
  const text = h => { const v = (h.querySelector('.view') || h).cloneNode(true); v.querySelectorAll('.katex-mathml,button').forEach(x => x.remove()); return v.textContent.replace(/[\u200b\s]+/g, ' ').trim(); };
  const num = h => { const n = h.querySelector('.secn'); return n ? n.textContent.trim() : ''; };
  // the title alone: its words, and its formulas as they are drawn in the note
  const title = h => { const f = document.createDocumentFragment(), go = n => n.childNodes.forEach(x => { if (x.nodeType === 3) f.append(x.data.replace(/[\u200b\s]+/g, ' ')); else if (x.nodeType !== 1 || x.matches('.secn,button')) return; else if (x.matches('.katex')) { const k = x.cloneNode(true); k.querySelectorAll('.katex-mathml').forEach(m => m.remove()); f.append(k); } else go(x); }); go(h.querySelector('.view') || h); return f; };
  function place() { const r = sc.getBoundingClientRect(), p = nav.offsetParent; if (p) nav.style.right = Math.round(p.getBoundingClientRect().right - r.right + (sc.offsetWidth - sc.clientWidth)) + 'px'; }
  function here() {
    raf = 0; if (nav.hidden) return; const top = sc.getBoundingClientRect().top + 120; let k = 0;
    heads.forEach((h, i) => { if (h.getBoundingClientRect().top < top) k = i; }); if (heads.includes(pin)) k = heads.indexOf(pin);
    [...nav.children].forEach((b, i) => { if (i === k) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current'); });
  }
  function build() {
    let L = [...blocks.querySelectorAll('.blk-h1,.blk-h2,.blk-h3')].filter(h => h.offsetHeight && text(h));
    if (L.length > 24) L = L.filter(h => !h.classList.contains('blk-h3')); if (L.length > 24) L = L.filter(h => h.classList.contains('blk-h1'));
    heads = L; nav.hidden = L.length < 3 || sc.scrollHeight < sc.clientHeight * 2 || L.length * 13 > sc.clientHeight - 40;
    if (nav.hidden) return; place();
    const s = L.map(h => h.className.match(/blk-(h\d)/)[1] + text(h)).join('\n');
    if (s !== sig) { sig = s; nav.style.setProperty('--n', L.length); nav.style.setProperty('--w', Math.max(...L.map(h => num(h).length)) + 'ch'); nav.replaceChildren(...L.map((h, i) => { const b = document.createElement('button'), w = document.createElement('span'), n = document.createElement('b'); b.className = h.className.match(/blk-(h\d)/)[1]; b.dataset.i = i; n.textContent = num(h); w.append(title(h)); b.append(n, w, document.createElement('i')); return b; })); }
    here();
  }
  window.NBJump = el => { pin = el; here(); };
  for (const ev of ['wheel', 'touchmove', 'keydown', 'mousedown']) sc.addEventListener(ev, () => { pin = null; }, { passive: true });
  const soon = () => { clearTimeout(t); t = setTimeout(build, 350); };
  nav.addEventListener('mousedown', e => e.preventDefault()); // (the caret stays where you were writing)
  nav.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (matchMedia('(hover:none)').matches && !nav.classList.contains('open')) { nav.classList.add('open'); return; } // the first tap shows the titles
    const h = heads[+b.dataset.i]; nav.classList.remove('open'); if (h && h.isConnected) pin = h, sc.scrollTo({ top: sc.scrollTop + h.getBoundingClientRect().top - sc.getBoundingClientRect().top - 24 });
  });
  document.addEventListener('pointerdown', e => { if (!nav.contains(e.target)) nav.classList.remove('open'); }, true);
  new MutationObserver(soon).observe(blocks, { childList: true, subtree: true, characterData: true });
  new ResizeObserver(soon).observe(sc); sc.addEventListener('scroll', () => { if (!raf) raf = requestAnimationFrame(here); }, { passive: true });
  new MutationObserver(soon).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  soon();
})();
