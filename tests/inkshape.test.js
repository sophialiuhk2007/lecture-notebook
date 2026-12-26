// The geometry behind the pen (js/inkshape.js), without a browser: rubbing out part of a stroke, crossing out, shapes drawn by a shaky hand.
// Run: node tests/inkshape.test.js
const fs = require('fs'), path = require('path'), assert = require('assert'), vm = require('vm'), ctx = { window: {} }; vm.createContext(ctx);
for (const f of ['vendor/dollar.js', 'js/inkshape.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, '..', f), 'utf8'), ctx);
const { cut, scribble, covers, shape } = ctx.window.NBInkShape, plain = o => JSON.parse(JSON.stringify(o));
let seed = 7; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647 - 0.5;
// a hand moving through these points: a sample every few units, each a little off
const hand = (c, wob = 2, step = 5) => { const p = []; for (let i = 0; i < c.length - 1; i++) { const [a, b] = [c[i], c[i + 1]], n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / step)); for (let j = 0; j < n; j++) p.push(a[0] + (b[0] - a[0]) * j / n + rnd() * wob, a[1] + (b[1] - a[1]) * j / n + rnd() * wob, 50); } p.push(...c[c.length - 1], 50); return p; };
const ring = (x, y, a, b) => Array.from({ length: 41 }, (_, i) => [x + a * Math.cos(i * Math.PI / 20), y + b * Math.sin(i * Math.PI / 20)]);
const T = (n, f) => { try { f(); console.log('ok   ' + n); } catch (e) { process.exitCode = 1; console.log('FAIL ' + n + '\n     ' + e.message); } };

T('rubbing out the middle of a line leaves its two ends', () => {
  const l = [0, 0, 50, 100, 0, 70]; assert.equal(cut(l, 50, 30, 10), null); const r = plain(cut(l, 50, 0, 10)); assert.equal(r.length, 2);
  assert.deepEqual(r[0].slice(0, 5).map(Math.round), [0, 0, 50, 40, 0]); assert.deepEqual(r[1].slice(0, 2).map(Math.round), [60, 0]); assert.equal(Math.round(r[0][5]), 58, 'pressure in between');
  assert.equal(cut(l, 0, 0, 10).length, 1); assert.equal(cut([5, 5, 50], 5, 5, 10).length, 0); assert.equal(cut([5, 5, 50], 50, 5, 10), null);
});
T('a scribble is a scribble, writing is not', () => {
  const zig = (n, w, h) => Array.from({ length: n }, (_, i) => [i % 2 ? w : 0, i * h / n]); assert(scribble(hand(zig(9, 60, 24)))); assert(scribble(hand(zig(8, 14, 60).map(q => [q[1], q[0] * 4]))));
  const m = [[0, 40], [0, 0], [12, 30], [24, 0], [26, 40]], w = [[0, 0], [10, 40], [20, 5], [30, 40], [40, 0]], minimum = Array.from({ length: 16 }, (_, i) => [i * 9, i % 2 ? 0 : 22]);
  for (const [n, c] of Object.entries({ m, w, minimum, line: [[0, 0], [90, 4]], circle: ring(0, 0, 30, 30), twice: ring(0, 0, 30, 30).concat(ring(0, 0, 30, 30)), z: zig(4, 40, 40), sum: [[40, 0], [0, 0], [20, 20], [0, 40], [40, 40]] })) assert.equal(scribble(hand(c, 1)), null, n);
  const area = scribble(hand(zig(9, 60, 24))); assert(covers(area, hand([[10, 6], [40, 14]]))); assert(!covers(area, hand([[10, 6], [40, 80]]))); assert(!covers(area, hand([[100, 0], [140, 10]])));
});
T('shapes from a shaky hand, whichever corner it starts from', () => {
  const C = { triangle: [[100, 0], [200, 160], [0, 160]], rtriangle: [[0, 0], [180, 140], [0, 140]], diamond: [[100, 0], [200, 70], [100, 140], [0, 70]] }; let n = 0, ok = 0; const bad = [];
  for (const t in C) for (let k = 0; k < C[t].length; k++) for (const dir of [1, -1]) for (let r = 0; r < 5; r++) { const c = C[t], l = c.map((_, i) => c[(k + dir * i + 2 * c.length) % c.length].map(v => v + rnd() * 12)); l.push(l[0].map(v => v + rnd() * 14)); const s = shape(hand(l, 4)); n++; if (s && s.t === t) ok++; else bad.push(t + '→' + (s && s.t)); }
  assert(ok >= 0.95 * n, ok + ' of ' + n + ': ' + bad);
});
T('an arrow drawn in one stroke, in any direction; boxes, ovals, lines and letters are left to others', () => {
  for (let i = 0; i < 12; i++) { const t = i * Math.PI / 6 + 0.1, R = (x, y) => [300 + x * Math.cos(t) - y * Math.sin(t), 300 + x * Math.sin(t) + y * Math.cos(t)]; for (const head of [[[118, -24], [150, 0], [120, 22]], [[118, -24], [120, 22], [150, 0]]]) { const s = shape(hand([R(0, 0), R(150, 0), ...head.map(q => R(...q))], 3)); assert(s && s.t === 'arrow', 'direction ' + i); assert(Math.hypot(s.x2 - R(150, 0)[0], s.y2 - R(150, 0)[1]) < 18); } }
  for (const [n, c] of Object.entries({ box: [[0, 0], [160, 0], [160, 90], [0, 90], [0, 2]], oval: ring(0, 0, 80, 50), circle: ring(0, 0, 60, 60), line: [[0, 0], [200, 10]], L: [[0, 0], [0, 100], [70, 100]], seven: [[0, 0], [60, 0], [20, 100]], tick: [[0, 50], [30, 90], [100, 0]], U: [[0, 0], [5, 80], [60, 80], [65, 0]] })) for (let r = 0; r < 5; r++) { const s = shape(hand(c, 3)); assert.equal(s, null, n + ' taken for ' + (s && s.t)); }
});
