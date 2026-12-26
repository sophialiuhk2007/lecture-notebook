// Opening, typing in and leaving a block must not move the page: run with `node tests/steady-edit.test.js [name]` (needs Playwright).
const { chromium, devices } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
const ROOT = path.join(__dirname, '..'), only = process.argv[2], tests = [], T = (name, fn, opts) => tests.push({ name, fn, opts });
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.wasm': 'application/wasm' };
const serve = () => new Promise(ok => { const s = http.createServer((q, r) => { let f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0])); if (f.endsWith(path.sep)) f += 'index.html';
  fs.readFile(f, (e, d) => { r.writeHead(e ? 404 : 200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); r.end(e ? '' : d); }); }).listen(0, () => ok(s)); });

function kit(g) {
  g.wait = (ms = 150) => g.waitForTimeout(ms);
  g.keys = async (...ks) => { for (const k of ks) { await g.keyboard.press(k); await g.wait(60); } };
  // a note made of these blocks, as it is when reopened, with its details showing
  g.note = async (blocks, title) => { await g.click('#newNoteBtn'); await g.wait(400); await g.keyboard.type('x'); await g.keys('Escape', 'Escape'); await g.wait(600);
    await g.evaluate(([L, title]) => { const { state: s, Store } = window.__nb, z = s.order[0], base = s.blocks.get(z); localStorage.setItem('nb.extras', 'show'); L.forEach((o, i) => { const b = Object.assign({}, base, { text: '' }, o, { id: i ? 'zz' + i : z, pos: (i + 1) * 1024 }); s.blocks.set(b.id, b); Store.saveBlock(s.docId, b, 0); }); if (title) { const m = s.docs.get(s.docId); m.title = title; Store.saveDoc(m); } }, [blocks, title]);
    await g.wait(700); await g.reload(); await g.waitForSelector('#blocks .blk'); await g.wait(700);
    await g.evaluate(() => { window.look = () => { // every word and formula of the page, and where it stands
      const out = []; for (const el of document.querySelectorAll('#blocks>.blk')) { const id = el.dataset.id, walk = n => { for (const c of n.childNodes) {
        if (c.nodeType === 3) { for (const m of c.data.matchAll(/[A-Za-z]{2,}/g)) { const r = document.createRange(); r.setStart(c, m.index); r.setEnd(c, m.index + m[0].length); const q = r.getClientRects()[0]; if (q) out.push([m[0], id, q.left, q.top, getComputedStyle(c.parentElement).fontSize]); } continue; }
        if (c.nodeType !== 1 || c.matches('.lang,.tbar,.imgbar,.eqsrc,textarea,.ph,.backl') || !c.getClientRects().length) continue; if (c.matches('.katex')) { const q = c.querySelector('.katex-html').getBoundingClientRect(); out.push(['[math]', id, q.left, q.top, '']); continue; } walk(c); } };
        walk(el.querySelector('.slot')); } return out; }; });
  };
  g.look = () => g.evaluate(() => window.look());
  g.moved = (a, b, but) => { const f = L => L.filter(w => w[1] !== but), x = f(a), y = f(b); assert.deepEqual(y.map(w => w[0]), x.map(w => w[0]), 'the same words'); return x.map((w, i) => [w[0], y[i][2] - w[2], y[i][3] - w[3], w[4] === y[i][4]]).filter(d => Math.abs(d[1]) > 1 || Math.abs(d[2]) > 1 || !d[3]); };
  // the middle of a word on the page
  g.spot = (id, word) => g.evaluate(([id, word]) => { const w = document.createTreeWalker(document.querySelector('#b-' + id + ' .slot'), 4); let n; while ((n = w.nextNode())) { const k = n.data.indexOf(word); if (k < 0 || n.parentElement.closest('.katex')) continue; const r = document.createRange(); r.setStart(n, k + 2); r.setEnd(n, k + 3); const q = r.getClientRects()[0]; return [q.left + 1, q.top + q.height / 2]; } }, [id, word]);
  g.caret = () => g.evaluate(() => { const a = document.activeElement; if (a.tagName === 'TEXTAREA') return a.value.slice(0, a.selectionStart).slice(-2) + '|' + a.value.slice(a.selectionStart, a.selectionStart + 2); const s = getSelection(), d = s.focusNode.data || ''; return d.slice(Math.max(0, s.focusOffset - 2), s.focusOffset) + '|' + d.slice(s.focusOffset, s.focusOffset + 2); });
  g.top = () => g.evaluate(() => document.querySelector('#scroll').scrollTop);
  return g;
}
const LONG = 'Ducks sleep on the pond with one eye open, and the ones at the edge of the group do it *far more often* than those in the middle, where $n \\geq 3$, so it is a matter of place and not of habit.';
const PNG = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="120"><rect width="400" height="120" fill="#ccc"/></svg>');
const NOTE = [ // [block, a word to click]
  [{ type: 'h1', text: 'Ponds and their many visitors over the course of one long and rather cold winter' }, 'visitors'],
  [{ type: 'p', text: LONG }, 'middle'],
  [{ type: 'p', text: 'First part, see @[zz6].\n\nSecond part, with ==a mark== and `code`:\n$ \\sum_i x_i = \\frac{1}{2} $\nand words after it.\n- one item that is long enough to run on to a second line of its own, as they often do in notes\n- Two\n  - nested\n1. first\n\nLast part.' }, 'nested'],
  [{ type: 'h2', text: 'Feathers of $D_n$' }, 'Feathers'],
  [{ type: 'math', text: '\\int_0^1 f(x)\\,dx = 1' }, null],
  [{ type: 'h3', text: 'Smaller' }, 'Smaller'],
  [{ type: 'box', kind: 'def', title: 'Duck', text: LONG + '\n$ a = \\frac{b}{c} $' }, 'group'],
  [{ type: 'box', kind: 'thm', text: '$ a = b $\n$ c = d $\n$ e = f $\nand ' + LONG }, 'sleep'],
  [{ type: 'box', kind: 'proof', title: '@[zz6]', text: LONG + '\n$ a = \\frac{b}{c} $' }, 'habit'],
  [{ type: 'box', kind: 'proof', title: 'the easy half', text: 'Trivial, by looking.' }, 'looking'],
  [{ type: 'box', kind: 'rmk', text: 'Look at the feet.\n\n$ y^2 $' }, 'feet'],
  [{ type: 'box', kind: 'ex', title: 'Mallard', text: '- green head\n- $x$ and words' }, 'words'],
  [{ type: 'table', rows: [['Duck', 'What it does all day long, in as many words as it takes to fill a line and then some more of them'], ['Mallard', '*Quacks* at $n$ geese'], ['Teal', '']] }, 'geese'],
  [{ type: 'code', lang: 'python', text: 'def quack(n):\n    return n  # a comment that runs on and on, well past the right edge of the box it is in, so it scrolls\n\nquack(3)' }, 'return'],
  [{ type: 'image', img: { data: PNG, w: 50, cap: 'A grey pond, seen from above on a day with no ducks at all, which is most days in winter.' } }, 'winter'],
  [{ type: 'p', text: 'An aside about swans.', aside: { by: 'me', t: 1766000000000 } }, 'swans'],
  [{ type: 'p', text: 'The ending.' }, 'ending']];

T('opening and closing any block moves nothing, and the caret lands where you clicked', async g => {
  await g.note(NOTE.map(x => x[0])); const ids = await g.evaluate(() => window.__nb.state.order.slice());
  for (let i = 0; i < NOTE.length; i++) { const [b, word] = NOTE[i], id = ids[i], what = b.type + ' ' + (b.kind || '') + ' ' + i;
    await g.evaluate(id => document.querySelector('#b-' + id).scrollIntoView({ block: 'center' }), id); await g.wait(60); const a = await g.look(), y = await g.top();
    if (word) await g.mouse.click(...await g.spot(id, word)); else await g.click('#b-' + id + ' .eqn'); await g.wait();
    assert.equal(await g.evaluate(() => window.__nb.state.editing), id, what); assert.deepEqual(g.moved(a, await g.look()), [], what + ' opened'); assert.equal(await g.top(), y, what + ': the page scrolled');
    if (word) { const k = await g.caret(); assert([word.slice(0, 2) + '|' + word.slice(2, 4), word.slice(1, 3) + '|' + word.slice(3, 5)].includes(k), what + ': caret at ' + k); }
    await g.keys('Escape', 'Escape'); await g.wait(); assert.deepEqual(g.moved(a, await g.look()), [], what + ' closed'); }
});
T('typing, saving, undoing and a new formula leave the rest of the page still', async g => {
  await g.note(NOTE.map(x => x[0])); await g.mouse.click(...await g.spot('zz1', 'middle')); await g.wait(); const a = await g.look(), y = await g.top(); const still = async w => { await g.wait(); assert.deepEqual(g.moved(a, await g.look(), 'zz1'), [], w); assert.equal(await g.top(), y, w); };
  await g.keyboard.type('x'); await still('first letter'); await g.wait(1000); await still('saved'); await g.keys('Backspace'); await still('deleted'); await g.keys('Control+z'); await still('undo'); await g.keys('End'); await g.keyboard.type(' $x$ '); await still('formula'); await g.keys('Escape', 'Escape'); await still('closed');
});
T('an empty name takes no room; a click on a name goes to the name', async g => {
  await g.note([{ type: 'box', kind: 'rmk', text: 'Look at the feet.' }, { type: 'box', kind: 'def', title: 'Mallard', text: 'A green head.' }, { type: 'p', text: 'End.' }]); const [r] = await g.evaluate(() => window.__nb.state.order.slice()); const h = () => g.$eval('#b-' + r + ' .bh', e => e.offsetHeight), h0 = await h();
  await g.mouse.click(...await g.spot(r, 'feet')); await g.wait(); assert.equal(await h(), h0); await g.mouse.click(...await g.spot('zz1', 'Mallard')); await g.wait(); assert.equal(await g.evaluate(() => document.activeElement.dataset.field), 'title'); assert.match(await g.caret(), /(Ma\|ll|al\|la)/);
});
T('arrow keys: the caret stays on screen and the page follows it a little at a time', async g => {
  await g.note(Array.from({ length: 14 }, (_, i) => ({ type: 'p', text: i + '. ' + LONG + ' ' + LONG }))); await g.mouse.click(...await g.spot('zz1', 'middle')); let y = await g.top(), far = 0;
  for (let i = 0; i < 60; i++) { await g.keyboard.press('ArrowDown'); await g.wait(25); const [t, ok] = await g.evaluate(() => { const S = document.querySelector('#scroll'), q = S.getBoundingClientRect(), r = getSelection().getRangeAt(0), c = r.getClientRects()[0] || r.startContainer.parentElement.getBoundingClientRect(); return [S.scrollTop, c.top >= q.top && c.bottom <= q.bottom + 1]; }); assert(ok, 'caret off screen after ' + (i + 1)); far = Math.max(far, Math.abs(t - y)); y = t; }
  assert(y > 300); assert(far < 90, 'a jump of ' + far);
});
T('a long title is typed in where it stands: nothing moves, no other size, and the whole title is kept', async g => {
  const TT = 'Lecture 7 — Ducks in winter; how they sleep, what they eat, where they go when the pond is frozen; geese; swans', title = () => g.evaluate(() => window.__nb.state.docs.get(window.__nb.state.docId).title), looks = () => g.evaluate(() => [...document.querySelectorAll('#dtshow>*')].map(x => { const r = x.getBoundingClientRect(), c = getComputedStyle(x); return [r.x, r.y, r.width, r.height, c.fontSize, c.color, c.fontWeight].join(); }).join('|'));
  await g.note([{ type: 'p', text: 'Some words.' }], TT); const a = await g.look(), l = await looks(), q = await g.locator('#dtshow span').boundingBox(); await g.mouse.click(q.x + 60, q.y + 10); await g.wait();
  assert.deepEqual(g.moved(a, await g.look()), []); assert.equal(await looks(), l); await g.keys('End'); await g.keys('Home'); await g.keyboard.type('Big '); await g.wait(); assert.equal(await title(), TT.replace('Ducks', 'Big Ducks'));
  await g.click('#dtshow b'); await g.keys('End'); await g.keyboard.type('b'); await g.wait(); assert.equal(await title(), TT.replace('Ducks', 'Big Ducks').replace('Lecture 7', 'Lecture 7b')); await g.mouse.click(5, 700); await g.wait(); assert.deepEqual(g.moved(a, await g.look()), []); assert.equal(await g.innerText('#dtshow b'), 'Lecture 7b');
  await g.focus('#dtitle'); assert.equal(await g.evaluate(() => document.activeElement.tagName), 'B', 'the keyboard lands on the name'); await g.keys('Enter'); await g.wait(); assert(await g.evaluate(() => !!document.activeElement.closest('#blocks')));
});

(async () => {
  const srv = process.env.NB_URL ? null : await serve(), url = process.env.NB_URL || 'http://localhost:' + srv.address().port + '/', b = await chromium.launch(); let bad = 0;
  for (const t of tests) { if (only && !t.name.includes(only)) continue;
    const c = await b.newContext(t.opts && t.opts.phone ? { ...devices['iPhone 13'], defaultBrowserType: undefined, viewport: { width: 390, height: 760 } } : { viewport: t.opts && t.opts.phoneSize ? { width: 390, height: 760 } : { width: 1360, height: 850 } }), g = kit(await c.newPage()), errs = []; g.setDefaultTimeout(6000);
    await c.route(u => !u.href.startsWith(url), r => r.abort()); g.on('pageerror', e => errs.push(String(e.stack || e).slice(0, 400)));
    try { await g.goto(url); await g.waitForSelector('#blocks .blk'); await g.wait(600); await t.fn(g); assert.deepEqual(errs, [], 'page errors'); console.log('ok   ' + t.name); }
    catch (e) { bad++; console.log('FAIL ' + t.name + '\n     ' + String(e.message).split('\n').slice(0, 12).join('\n     ') + (errs.length ? '\n     page errors: ' + errs : '')); }
    await c.close(); }
  await b.close(); if (srv) srv.close(); console.log(bad ? bad + ' failed' : 'all passed'); process.exit(bad ? 1 : 0);
})();
