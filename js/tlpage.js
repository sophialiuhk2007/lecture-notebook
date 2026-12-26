/* tldraw on the notebook's pages: when it can be used, loading it, and one editor (vendor/tldraw/, made from tools/tldraw/entry.js) for each page in view.
   js/drawing.js keeps every drawing in its own form and stays in charge of saving, undo, comments and export; this file turns those items into tldraw's and back.
   No key, a trial that is over, no network, or a very full page: the notebook's own pen takes over, on the same notes. Nothing is stored in tldraw's form.
   The key is NB_CONFIG.tldrawKey (config.js). Tests: TL=1 node tests/ink.test.js. */
window.NBTlPage = (() => {
  'use strict';
  const MOST = 1500, key = () => (window.NB_CONFIG || {}).tldrawKey || '', local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname), open = new Set(); let lib = null, bad = false;
  // the last day of a trial is written at the start of its key
  const over = () => { const m = /^tldraw-(\d{4}-\d\d-\d\d)\//.exec(key()); return !!m && Date.now() > Date.parse(m[1]) + 864e5; };
  const usable = () => !bad && !over() && (!!key() || (local && (window.NB_CONFIG || {}).tldraw === true));
  const load = () => lib || (lib = new Promise((ok, no) => {
    const l = document.createElement('link'), s = document.createElement('script'); l.rel = 'stylesheet'; l.href = 'vendor/tldraw/tldraw.css'; s.src = 'vendor/tldraw/tldraw.js';
    let n = 2; const one = () => { if (!--n) ok(window.NBTldraw); }; l.onload = s.onload = one; l.onerror = s.onerror = () => { bad = true; no(new Error('tldraw did not load')); }; document.head.append(l, s);
  }));
  const ids = new WeakMap(); let n = 0; // a stroke → its name in tldraw (shapes have an id of their own)
  const rev = (s) => s.id ? JSON.stringify(s, (k, v) => k[0] === '_' && k !== '_editing' && k !== '_cell' && k !== '_h' ? undefined : v) : s.t + s.c + s.w + (s.tl || '') + (s.z || '');

  /* one page. on: { pts(s), look(s, map), linePoints(s, map), isLine(s), solid(s), boxOf(s), pen(), change(ch), select(items), ready() } */
  function attach(box, on) {
    for (const p of [...open]) if (!p.box.isConnected) p.close(); // (pages that are gone)
    const el = document.createElement('div'); el.className = 'tlink'; box.insertBefore(el, box.querySelector('svg.dsvg'));
    let items = new Map(), was = []; const me = { box, el, ok: false, api: null };
    const names = (ink) => {
      const pic = s => s.t === 'img', L = [...ink.shapes.filter(pic), ...ink.shapes.filter(s => !pic(s)), ...ink.strokes], used = new Set(); for (const s of L) if (!s.id && ids.has(s)) used.add(ids.get(s));
      let left = null; // after an undo the same strokes are new objects: they keep their names, so nothing is drawn again
      for (const s of L) if (!s.id && !ids.has(s)) { if (!left) { left = new Map(); for (const [id, r] of was) if (!used.has(id)) { const l = left.get(r); if (l) l.push(id); else left.set(r, [id]); } } const l = left.get(rev(s)); ids.set(s, l && l.length ? l.shift() : 'shape:k' + ++n); }
      items = new Map(); const out = L.map(s => { const id = s.id ? 'shape:' + s.id : ids.get(s); items.set(id, s); return { id, rev: rev(s), s }; }); was = out.filter(x => !x.s.id).map(x => [x.id, x.rev]); return out;
    };
    const make = ({ s }) => {
      if (s.id) { const b = on.boxOf(s), line = on.isLine(s); return { x: b.x, y: b.y, w: b.w, h: b.h, line, solid: on.solid(s), s: JSON.parse(rev(s)) }; }
      const p = on.pts(s), L = window.NBInkLine; return { p, c: s.c, w: s.w, hl: s.t === 'hl', pen: s.tl !== 2, d: s.tl || s.t === 'hl' ? null : (x, y) => L.svgPath(p.length === 3 ? dot(0, 0, s.w * (0.5 + p[2] / 100) / 2) : L.outline(p, s.w).map(q => [q[0] - x, q[1] - y])) };
    };
    const dot = (x, y, r) => Array.from({ length: 8 }, (_, i) => [x + r * 1.08 * Math.cos(i * Math.PI / 4), y + r * 1.08 * Math.sin(i * Math.PI / 4)]);
    const name = (s) => s.id ? 'shape:' + s.id : ids.get(s);
    // while the page changes size its picture is stretched with it, and drawn sharp at the new size by the next sync()
    me.stretch = (w) => { if (!me.w || !w) return; const f = w / me.w; Object.assign(el.style, { inset: 'auto', left: 0, top: 0, width: me.w + 'px', height: me.h + 'px', transformOrigin: '0 0', transform: 'scale(' + f + ')' }); };
    me.sync = (ink, k, sel) => { if (!me.api || !me.api.editor) return; el.removeAttribute('style'); me.w = box.clientWidth; me.h = box.clientHeight; me.api.zoom(k); me.api.sync(names(ink), make, [...sel].map(name).filter(Boolean)); };
    me.item = (id) => items.get(id);
    me.adopt = (id, s) => { ids.set(s, id); items.set(id, s); was.push([id, rev(s)]); me.api.adopt(id, rev(s)); };
    me.close = () => { open.delete(me); if (me.api) me.api.destroy(); el.remove(); if (box._tl === me) box._tl = null; };
    open.add(me); box._tl = me;
    load().then(lib => { if (box._tl !== me) return; if (!box.isConnected) { me.close(); return; }
      me.api = lib.mount(el, { key: key(), pen: on.pen, look: on.look, linePoints: on.linePoints, onChange: on.change, onSelect: l => on.select(l.map(me.item).filter(Boolean)), onReady: () => on.ready(me) }); }, () => me.close());
    return me;
  }
  return { usable, attach, most: MOST, load };
})();
