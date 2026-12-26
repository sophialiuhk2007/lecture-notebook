/* Where the strokes of a drawing are, so that nothing has to look through all of them. Self-contained: no canvas, no page.
     NBInkIndex.bounds(z, q)      the box around a stored stroke, read straight from its compact text → [x0, y0, x1, y1]
     NBInkIndex.make(S, boxOf)    an index over the array of strokes S (it changes S itself in push / insert / remove)
     NBInkIndex.copy(s), kept(s)  copies of a stroke, for working on and for undo snapshots
   The page is cut into squares; each square lists the strokes that touch it. Every change gets a number (x.v) and a line in a log, so a
   picture drawn at change 40 can be brought up to change 43 by redrawing three small places. Used by drawing.js. Test: tests/inkindex.test.js. */
(function (root) {
'use strict';
const CELL = 32, MANY = 400, LOG = 400, GAP = 64;
const VAL = new Int8Array(128); [...'0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ-_'].forEach((c, i) => { VAL[c.charCodeAt(0)] = i; });

function bounds(z, q) {
  let x = 0, y = 0, x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9, n = 0, m = 1, c = 0;
  for (let i = 0; i < z.length; i++) {
    const v = VAL[z.charCodeAt(i) & 127]; n += (v & 31) * m; if (v & 32) { m *= 32; continue; }
    if (c < 2) { const d = n % 2 ? -(n + 1) / 2 : n / 2; if (c === 0) { x += d; if (x < x0) x0 = x; if (x > x1) x1 = x; } else { y += d; if (y < y0) y0 = y; if (y > y1) y1 = y; } }
    c = c === 2 ? 0 : c + 1; n = 0; m = 1;
  }
  q = q || 1; return [x0 / q, y0 / q, x1 / q, y1 / q];
}

function make(S, boxOf) {
  const cells = new Map(), wide = new Set(); let stamp = 0;
  const x = { S, n: S.length, upto: 0, v: 0, first: 0, log: [] }; // upto: how many strokes are in the squares already; first: the change the log starts after
  const span = (b, f) => { const a = Math.floor(b.x / CELL), c = Math.floor((b.x + b.w) / CELL), d = Math.floor(b.y / CELL), e = Math.floor((b.y + b.h) / CELL); if (!((c - a + 1) * (e - d + 1) <= MANY)) return false; for (let j = d; j <= e; j++) for (let i = a; i <= c; i++) f(j * 1048576 + i); return true; };
  const put = (s) => { if (!span(s._ib = s._bb = boxOf(s), k => { const l = cells.get(k); if (l) l.push(s); else cells.set(k, [s]); })) wide.add(s); };
  const take = (s) => { if (wide.delete(s)) return; span(s._ib, k => { const l = cells.get(k), i = l ? l.indexOf(s) : -1; if (i >= 0) { l[i] = l[l.length - 1]; l.pop(); } }); };
  const note = (e) => { x.v++; x.log.push(e); if (x.log.length > LOG) { x.log.splice(0, LOG / 2); x.first += LOG / 2; } };
  // strokes keep a rising order number (_o), so a place in S is found by halving
  const lower = (o) => { let a = 0, b = S.length; while (a < b) { const m = (a + b) >> 1; if (S[m]._o < o) a = m + 1; else b = m; } return a; };
  x.step = () => { const s = S[x.upto]; s._o = x.upto ? S[x.upto - 1]._o + GAP : 0; put(s); x.upto++; };
  x.finish = () => { while (x.upto < x.n) x.step(); };
  x.at = (s) => { x.finish(); let i = lower(s._o); while (i < S.length && S[i] !== s && S[i]._o === s._o) i++; return S[i] === s ? i : -1; };
  x.place = (s) => { x.finish(); return lower(s._o); }; // where a stroke that was taken out used to be
  // seen: the place it took on the page while it was being drawn
  x.push = (s, seen) => { S.push(s); x.n++; if (x.upto === x.n - 1) x.step(); else s._ib = s._bb = boxOf(s); let b = s._ib; if (seen) { const l = Math.min(b.x, seen.x), t = Math.min(b.y, seen.y); b = { x: l, y: t, w: Math.max(b.x + b.w, seen.x + seen.w) - l, h: Math.max(b.y + b.h, seen.y + seen.h) - t }; } note({ add: s, bb: b }); };
  x.insert = (i, s) => {
    x.finish(); i = Math.max(0, Math.min(i, S.length)); if (i === S.length) { x.push(s); return; }
    const b = S[i]._o, a = i ? S[i - 1]._o : b - 2 * GAP; S.splice(i, 0, s); x.n++; x.upto++; s._o = (a + b) / 2; // (after very many cuts in one place two may share a number: at() looks at both)
    put(s); note({ bb: s._ib });
  };
  x.remove = (s) => { const i = x.at(s); if (i < 0) return -1; S.splice(i, 1); x.n--; x.upto--; take(s); note({ bb: s._ib }); return i; };
  // many at once: S is gone through once, not once for each
  x.removeAll = (list) => {
    if (list.length < 8) { list.forEach(x.remove); return; } x.finish(); const id = ++stamp; let first = Infinity; for (const s of list) { s._q = id; if (s._o < first) first = s._o; }
    let w = lower(first); for (let r = w; r < S.length; r++) if (S[r]._q === id) take(S[r]); else S[w++] = S[r]; S.length = w; x.n = x.upto = w; note({ bbs: list.map(s => s._ib) });
  };
  // list: [[place among the strokes there are now, stroke], …], rising
  x.insertAll = (list) => {
    if (list.length < 8) { for (let j = list.length - 1; j >= 0; j--) x.insert(list[j][0], list[j][1]); return; } x.finish(); const n = S.length; let r = n - 1, w = n + list.length - 1; S.length = w + 1;
    for (let j = list.length - 1; j >= 0; j--) { const at = Math.min(list[j][0], n); while (r >= at) S[w--] = S[r--]; S[w--] = list[j][1]; }
    const mine = new Set(list.map(e => e[1])); for (let i = w + 1; i < S.length;) { if (!mine.has(S[i])) { i++; continue; } let e = i; while (e < S.length && mine.has(S[e])) e++; const b = e < S.length ? S[e]._o : i ? S[i - 1]._o + GAP * (e - i + 1) : GAP * (e - i), a = i ? S[i - 1]._o : b - GAP * (e - i + 1); for (let q = i; q < e; q++) S[q]._o = a + (b - a) * (q - i + 1) / (e - i + 1); i = e; }
    x.n = x.upto = S.length; for (const [, s] of list) put(s); note({ bbs: list.map(e => e[1]._ib) });
  };
  x.moved = (s) => { if (x.at(s) < 0) return; take(s); note({ bb: s._ib }); put(s); note({ bb: s._ib }); }; // the stroke itself was changed (moved, recoloured)
  // the strokes whose box touches a rectangle, in drawing order
  x.query = (x0, y0, x1, y1) => {
    x.finish(); const id = ++stamp, out = []; const see = (s) => { if (s._q === id) return; s._q = id; const b = s._ib; if (b.x <= x1 && b.y <= y1 && b.x + b.w >= x0 && b.y + b.h >= y0) out.push(s); };
    if (!span({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 }, k => { const l = cells.get(k); if (l) for (const s of l) see(s); })) { for (const s of S) see(s); return out; }
    for (const s of wide) see(s); return out.sort((a, b) => a._o - b._o);
  };
  // what changed after change v (null: too long ago)
  x.since = (v) => v < x.first ? null : x.log.slice(v - x.first);
  x.boxes = (ents) => ents.flatMap(e => e.bbs || [e.bb]);
  return x;
}
// a stroke without its caches; the stored chunk it is in (_c, js/saving.js) goes with it
const copy = (s) => { const c = {}; for (const k in s) if (k[0] !== '_') c[k] = Array.isArray(s[k]) ? s[k].slice() : s[k]; if (s._c !== undefined) c._c = s._c; return c; };
// the same for undo snapshots: a stroke that has not changed keeps one copy for all of them
const kept = (s) => { const k = s._k; if (k && !s.p && k.z === s.z && k.c === s.c && k.w === s.w && k.t === s.t && k.q === s.q) { if (s._c !== undefined) k._c = s._c; return k; } return (s._k = copy(s)); };
const api = { bounds, make, copy, kept }; if (typeof module === 'object' && module.exports) module.exports = api; else root.NBInkIndex = api;
})(typeof window === 'object' ? window : globalThis);
