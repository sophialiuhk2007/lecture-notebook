// The look of a pen line (js/inkline.js) without a page. Run: node tests/inkline.test.js
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert'); const ctx = { Math }; ctx.window = ctx; vm.createContext(ctx);
for (const f of ['vendor/perfect-freehand.js', 'js/inkline.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, '..', f), 'utf8'), ctx);
const { outline, trace, Smooth } = ctx.NBInkLine, box = o => [0, 1].map(i => Math.max(...o.map(q => q[i])) - Math.min(...o.map(q => q[i])));
const line = (pr, n = 30) => Array.from({ length: n }, (_, i) => [i * 4, 50, pr]).flat();
let [w, h] = box(outline(line(50), 2.4)); assert(Math.abs(h - 2.4) < 0.2 && Math.abs(w - 118.4) < 1, 'as thick and long as asked: ' + [w, h]);
assert(box(outline(line(90), 2.4))[1] > h * 1.3 && box(outline(line(15), 2.4))[1] < h * 0.7, 'pressure');
for (const p of [[10, 10, 40, 11, 10.5, 40], [10, 10, 5, 10, 10, 5, 10.25, 10, 5]]) { const c = []; trace(outline(p, 1), { moveTo: () => c.push('m'), quadraticCurveTo: () => c.push('q'), closePath: () => c.push('z') }); assert(c[0] === 'm' && c.length > 5 && c.at(-1) === 'z', 'a tiny stroke is seen'); }
// a shaking hand: steadier than what came in, still on its way, and it ends at the pen
const s = new Smooth(0, 0, 50, 0, 1, true); for (let i = 1; i <= 200; i++) s.add(i, i % 2 ? 0.8 : -0.8, 50, i * 4);
const p = s.line(), ys = p.slice(9, -3).filter((_, i) => i % 3 === 1); assert(Math.max(...ys.map(Math.abs)) <= 0.5, 'steady'); assert.equal(p.at(-3), 200); assert(s.p.at(-3) > 190, 'close behind the pen');
const quick = new Smooth(0, 0, 50, 0, 1, false), slow = new Smooth(0, 0, 50, 0, 1, false); for (let i = 1; i <= 60; i++) { quick.add(i * 8, 0, 50, i * 8); slow.add(i, 0, 50, i * 8); }
assert(quick.pr < 35 && slow.pr > 65, 'no pressure: thickness from the speed ' + [quick.pr, slow.pr]);
console.log('all passed');
