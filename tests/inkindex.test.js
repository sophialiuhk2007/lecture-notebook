// The index of strokes (js/inkindex.js) against looking through all of them, without a browser. Run: node tests/inkindex.test.js
const assert = require('assert'), { bounds, make, copy, kept } = require('../js/inkindex.js');
let seed = 5; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
const T = (n, f) => { try { f(); console.log('ok   ' + n); } catch (e) { process.exitCode = 1; console.log('FAIL ' + n + '\n     ' + e.stack); } };
const box = s => ({ ...s.b }), stroke = (big) => ({ b: { x: rnd() * 800, y: rnd() * 1000, w: rnd() * (big ? 800 : 40), h: rnd() * (big ? 900 : 40) } });
const touch = (s, r) => s.b.x <= r[2] && s.b.y <= r[3] && s.b.x + s.b.w >= r[0] && s.b.y + s.b.h >= r[1];

T('finds the same strokes, in the same order, through 3,000 changes', () => {
  const S = Array.from({ length: 500 }, () => stroke(rnd() < 0.02)), x = make(S, box), gone = [];
  for (let i = 0; i < 3000; i++) {
    const a = rnd(); if (a < 0.4) x.push(stroke()); else if (a < 0.6) x.insert(Math.floor(rnd() * S.length), stroke()); else if (a < 0.9) { const s = S[Math.floor(rnd() * S.length)], at = S.indexOf(s); assert.equal(x.remove(s), at); gone.push(s); assert.equal(x.place(s), at); if (rnd() < 0.5) { x.insert(at, gone.pop()); assert.equal(S[at], s); } }
    else { const s = S[Math.floor(rnd() * S.length)]; s.b = stroke().b; x.moved(s); }
    if (i % 5 === 0) { const l = rnd() * 800, t = rnd() * 1000, r = [l, t, l + rnd() * 200, t + rnd() * 200]; assert.deepEqual(x.query(...r), S.filter(s => touch(s, r))); }
  }
  assert.equal(x.n, S.length); for (const s of S) assert.equal(S[x.at(s)], s); assert.equal(x.at(stroke()), -1);
});
T('taking out and putting back many at once', () => {
  const S = Array.from({ length: 800 }, () => stroke()), x = make(S, box), was = S.slice(), gone = S.filter((s, i) => i < 3 || i > 795 || i % 3 === 1 || (i > 300 && i < 340)); x.removeAll(gone);
  assert.deepEqual(S, was.filter(s => !gone.includes(s))); assert.equal(x.n, S.length); const all = [-1e4, -1e4, 1e4, 1e4]; assert.deepEqual(x.query(...all), S); x.insertAll(gone.map(s => [x.place(s), s])); assert.deepEqual(S, was); assert.deepEqual(x.query(...all), was); for (const s of S) assert.equal(S[x.at(s)], s); assert.equal(x.since(0).length, 2);
});
T('cutting one place again and again keeps the order', () => {
  const S = [stroke(), stroke(), stroke()], x = make(S, box), [a, , c] = S; let last = S[1];
  for (let i = 0; i < 200; i++) { const at = x.remove(last), p = stroke(); last = stroke(); x.insert(at, p); x.insert(at + 1, last); assert.equal(S[x.at(p)], p); assert.equal(S[x.at(last)], last); }
  assert.equal(S[0], a); assert.equal(S[S.length - 1], c); assert.equal(S.length, 203);
});
T('the log says what changed, and when it no longer can', () => {
  const x = make([stroke()], box), v = x.v; x.push(stroke()); x.remove(x.S[0]); assert.equal(x.since(v).length, 2); assert.equal(x.since(x.v).length, 0); for (let i = 0; i < 1000; i++) x.push(stroke()); assert.equal(x.since(v), null); assert.equal(x.since(x.v - 5).length, 5);
});
T('the box of a stored stroke; copies', () => {
  assert.deepEqual(bounds('kEBffb', 4).map(v => typeof v), Array(4).fill('number')); const s = { t: 'pen', z: 'kEB', w: 2, _p: [1], _c: 3 }; assert.deepEqual(copy(s), { t: 'pen', z: 'kEB', w: 2, _c: 3 }); assert.equal(kept(s), kept(s)); const k = kept(s); s.z = 'kEC'; assert.notEqual(kept(s), k); assert.equal(k.z, 'kEB');
});
T('a million strokes: any one place in well under a millisecond', () => {
  const S = Array.from({ length: 1e6 }, () => { const b = stroke().b; b.y *= 100; return { b }; }), x = make(S, box); x.finish(); const t = process.hrtime.bigint(); for (let i = 0; i < 1000; i++) x.query(400, i * 90, 420, i * 90 + 20); const ms = Number(process.hrtime.bigint() - t) / 1e9; assert(ms < 1, ms + ' ms');
});
