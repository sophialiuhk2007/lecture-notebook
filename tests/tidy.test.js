// Results written as plain text go into their boxes, and proofs fold: run with `node tests/tidy.test.js [name]` (needs Playwright).
const { chromium, devices } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
const ROOT = path.join(__dirname, '..'), only = process.argv[2], tests = [], T = (name, fn, opts) => tests.push({ name, fn, opts });
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.wasm': 'application/wasm' };
const serve = () => new Promise(ok => { const s = http.createServer((q, r) => { let f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0])); if (f.endsWith(path.sep)) f += 'index.html';
  fs.readFile(f, (e, d) => { r.writeHead(e ? 404 : 200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); r.end(e ? '' : d); }); }).listen(0, () => ok(s)); });

function kit(g) {
  g.wait = (ms = 250) => g.waitForTimeout(ms);
  g.keys = async (...ks) => { for (const k of ks) { await g.keyboard.press(k); await g.wait(120); } };
  // a note from 'kind | title | text' lines ('p' when there is no kind), as it is when reopened
  g.note = async lines => { if (!await g.evaluate(() => document.querySelector('#newNoteBtn').getBoundingClientRect().left >= 0)) { await g.click('#sideBtn'); await g.wait(400); } await g.click('#newNoteBtn'); await g.wait(400); await g.keyboard.type('x'); await g.keys('Escape', 'Escape'); await g.wait(600);
    await g.evaluate(L => { const { state: s, Store } = window.__nb, z = s.order[0], base = s.blocks.get(z); L.forEach((l, i) => { const [k, title, text] = l.includes('|') ? l.split('|') : ['p', '', l], b = Object.assign({}, base, { id: i ? 'zz' + i : z, pos: (i + 1) * 1024, text }, /^(p|h1|math)$/.test(k) ? { type: k } : { type: 'box', kind: k, title }); s.blocks.set(b.id, b); Store.saveBlock(s.docId, b, 0); }); }, lines);
    await g.wait(700); await g.again(); };
  g.again = async () => { await g.reload(); await g.waitForSelector('#blocks .blk'); await g.wait(700); };
  g.before = async () => { await g.click('#barMore'); await g.locator('.menu button', { hasText: /^Versions/ }).click(); await g.locator('.vrow', { hasText: 'Before tidying' }).first().locator('[data-v=restore]').click(); await g.wait(700); }; // the note as it was before it was tidied
  g.seen = () => g.$$eval('#blocks .blk .slot', L => L.filter(x => x.offsetHeight).map(x => x.innerText.replace(/[\u200b\s]+/g, ' ').trim()).filter(Boolean));
  g.rows = () => g.$$eval('.xfbar', L => L.filter(x => x.offsetHeight).map(b => [...b.children].map(x => x.innerText.replace(/\s+/g, ' ').trim() + (x.getAttribute('aria-expanded') === 'true' ? ' (open)' : '')).join(' | ')));
  return g;
}

global.window = {}; require('vm').runInThisContext(fs.readFileSync(path.join(ROOT, 'js/tidy.js'), 'utf8')); const { plan, END } = global.window.NBTidy; delete global.window;
const is = (t, want) => { const L = plan({ type: 'p', text: t }); assert.deepEqual(L && L.map(x => [x.kind || x.type, x.title || '', x.text]), want, t); };
T('labels: what becomes a box, and what stays a sentence', async () => {
  is('*Proof.* Take $x$.', [['proof', '', 'Take $x$.']]); is('Proof: by induction on $n$.', [['proof', '', 'by induction on $n$.']]); is('*Proof of the converse (easy case).* Let $G$ be.', [['proof', 'of the converse (easy case)', 'Let $G$ be.']]);
  is('Theorem 2 (Adam’s law). For all $X$ this is true.', [['thm', '2 Adam’s law', 'For all $X$ this is true.']]); is('**Definition**: A group is a set with a product.', [['def', '', 'A group is a set with a product.']]); is('*Lemma.* Every pond has at least one duck.', [['lem', '', 'Every pond has at least one duck.']]);
  is('It is enough to show this.\n\n*Proof.* Clear. $\\square$\n\nNow the next thing.', [['p', '', 'It is enough to show this.'], ['proof', '', 'Clear. $\\square$'], ['p', '', 'Now the next thing.']]);
  is('*Proof of 1.* One.\n\n*Proof of 2.* Two.', [['proof', 'of 1', 'One.'], ['proof', 'of 2', 'Two.']]);
  for (const t of ['Theorem 1 says that this is true.', 'Definition of entropy is hard to find.', '*Example:* $n=4$.', '*Proof is left to you, the reader*', 'Proof idea: try things', 'the proof. is long', '*Theorem.*', '```\nProof. x\n```', 'The key lemma: a duck floats on every pond.']) is(t, null);
  for (const t of ['so. $\\square$', 'so ∎', 'QED', 'so. □']) assert(END.test(t), t); assert(!END.test('a square'));
});
const LONG = ['thm|Ducks|All ducks float.', 'It is enough to show one duck.\n\n*Proof.* _Step 1._ Take a duck, so', 'rmk|Your question|Why one?', '$ a = b $\nSo it floats. $\\square$', 'h1||Geese', 'Geese are next.'];
T('a proof in the middle of a paragraph, over several blocks, is one shut section; a question in it comes after it', async g => {
  await g.note(LONG); assert.deepEqual(await g.rows(), ['Proof | Remark · Your question']); assert.equal((await g.seen()).length, 4); assert.equal(await g.locator('.toast').count(), 0, 'nothing is said when a note opens');
  await g.click('.xfbtn'); await g.wait(); const s = await g.seen(); assert.equal(s.length, 5); assert.match(s[2], /^Step 1.*so.*it floats/); assert(!s[2].includes('∎')); assert.equal(await g.evaluate(() => { const s = window.__nb.state; return s.blocks.get(s.order[2]).text; }), '_Step 1._ Take a duck, so\n$ a = b $\nSo it floats. $\\square$');
  await g.again(); assert.deepEqual(await g.rows(), ['Proof | Remark · Your question']); assert.equal(await g.locator('.toast').count(), 0, 'done once'); assert.equal(await g.locator('#blocks .blk').count(), 6);
});
T('a proof cut in two by an earlier version is joined; one with a numbered equation keeps it; it is not an undo step, and Versions has the note as it was', async g => {
  const kinds = () => g.evaluate(() => window.__nb.state.order.map(i => window.__nb.state.blocks.get(i)).map(b => b.kind || b.type));
  await g.note(['a', 'b', 'c', 'proof||Take a duck, so', 'rmk|Q|Why?', 'proof|continued|$ a = b $ holds. $\\square$', 'd']); assert.deepEqual(await kinds(), ['p', 'p', 'p', 'proof', 'rmk', 'p']);
  await g.note(['a', 'b', 'c', '*Proof.* Take a duck, so', 'rmk|Q|Why?', 'math||a = b', 'which floats. $\\square$', 'd']); assert.deepEqual(await kinds(), ['p', 'p', 'p', 'proof', 'math', 'p', 'rmk', 'p']); assert.deepEqual(await g.rows(), ['Proof | Remark · Q']);
  await g.keys('Control+z', 'Control+z'); await g.wait(500); assert.deepEqual(await kinds(), ['p', 'p', 'p', 'proof', 'math', 'p', 'rmk', 'p']);
  await g.before(); assert.deepEqual(await kinds(), ['p', 'p', 'p', 'p', 'rmk', 'math', 'p', 'p']);
});
T('comments go with their words; the version before puts it all back, for good', async g => {
  await g.note(LONG.slice(0, 2)); await g.before(); const all = () => g.evaluate(() => window.__nb.state.order.map(i => window.__nb.state.blocks.get(i)).map(b => [b.kind || b.type, (b.comments || []).length])); assert.deepEqual(await all(), [['thm', 0], ['p', 0]]);
  await g.evaluate(() => { const { state: s, Store } = window.__nb, b = s.blocks.get(s.order[1]); b.text += ' it is done.'; b.comments = [{ id: 'c1', quote: 'Take a duck', text: 'which?', who: 'me', created: '2026-01-01T00:00:00Z' }]; Store.saveBlock(s.docId, b, 0); }); await g.wait(700); await g.again(); assert.deepEqual(await all(), [['thm', 0], ['p', 0], ['proof', 1]]);
});
T('a proof you just wrote gets its box and stays open until you come back', async g => {
  await g.note(['Ducks.', 'Ponds.', 'Reeds.']); await g.locator('.view', { hasText: 'Reeds' }).click(); await g.keys('Control+End', 'Control+Enter'); await g.keyboard.type('Theorem 1 (Float). Every duck floats on water.'); await g.keys('Control+Enter'); await g.keyboard.type('Proof. We looked at all of them, one after the other, on every pond that we could find.'); await g.keys('Escape', 'Escape'); await g.wait(400);
  assert.deepEqual(await g.evaluate(() => window.__nb.state.order.slice(-2).map(i => window.__nb.state.blocks.get(i).kind)), ['thm', 'proof']); assert.match((await g.seen()).pop(), /We looked at all/); await g.wait(700); await g.again(); assert.deepEqual(await g.rows(), ['Proof']);
});
T('a proof that ends with its own sign has one sign', async g => { await g.note(['a', 'b', 'c', 'proof||So. $\\square$', 'proof||So.']); assert.deepEqual(await g.$$eval('.bx.k-proof', L => L.map(x => x.querySelectorAll('.qed').length)), [0, 1]); });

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
