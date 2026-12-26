// Support blocks (proofs, examples, remarks…) shut in rows of named buttons: run with `node tests/detail.test.js [name]` (needs Playwright).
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
  g.seen = () => g.$$eval('#blocks .blk .slot', L => L.filter(x => x.offsetHeight).map(x => x.innerText.replace(/[\u200b\s]+/g, ' ').trim()).filter(Boolean));
  g.rows = () => g.$$eval('.xfbar', L => L.filter(x => x.offsetHeight).map(b => [...b.children].map(x => x.innerText.replace(/\s+/g, ' ').trim() + (x.getAttribute('aria-expanded') === 'true' ? ' (open)' : '')).join(' | ')));
  return g;
}

const NOTE = ['h1||Ducks', 'def|Duck|A bird that quacks.', 'intu||If it quacks, it is one.', 'warn||Geese honk instead.', 'Ducks float on ponds.', '**Proof.** Every duck was seen floating, again and again, on each of the ponds we looked at.', 'They also swim.'];

T('support is shut in a reopened note, open when just written', async g => {
  await g.note(NOTE); assert.deepEqual(await g.rows(), ['Intuition · If it quacks, it is one. | Watch out · Geese honk instead.', 'Proof']); assert.equal((await g.seen()).length, 4);
  await g.locator('.view', { hasText: 'also swim' }).click(); await g.keys('Control+End', 'Control+Enter'); await g.keyboard.type('intuition: Webbed feet.'); await g.keys('Escape', 'Escape'); assert.match((await g.seen()).pop(), /^Intuition.*Webbed feet/); assert.equal((await g.rows()).length, 2);
  await g.wait(700); await g.again(); assert.equal((await g.rows()).length, 3);
});
T('a button opens only its own block, under the row; again shuts it', async g => {
  await g.note(NOTE); const b = g.locator('.xfbtn', { hasText: 'Watch out' });
  await b.click(); await g.wait(); assert.deepEqual((await g.rows())[0], 'Intuition · If it quacks, it is one. | Watch out · Geese honk instead. (open)'); assert.match((await g.seen())[2], /Geese honk/); assert.equal((await g.seen()).length, 5);
  assert(await b.evaluate(x => x === document.activeElement), 'keeps the focus'); await g.keys('Enter'); assert.equal((await g.seen()).length, 4);
});
T('Show details opens all of it and is remembered', async g => {
  await g.note(NOTE); await g.click('#xfAll'); await g.wait(); assert.equal((await g.seen()).length, 7); assert.equal(await g.innerText('#xfAll'), 'Hide details');
  await g.again(); assert.equal((await g.seen()).length, 7); await g.click('#xfAll'); await g.wait(); assert.equal((await g.seen()).length, 4);
});
T('arrow keys pass a shut row; nothing is lost at its edge', async g => {
  await g.note(NOTE); await g.locator('.view', { hasText: 'Ducks float' }).click(); await g.keys('Control+End', 'ArrowDown'); await g.keyboard.type('X'); await g.keys('Escape'); assert.match((await g.seen()).pop(), /X/); assert.equal((await g.seen()).length, 4);
  await g.keys('ArrowUp'); assert.match(await g.innerText('#blocks .blk.sel .slot'), /Ducks float/);
  await g.locator('.view', { hasText: 'also swim' }).click(); await g.keys('Control+Home', 'Backspace'); assert.deepEqual((await g.rows())[1], 'Proof (open)'); assert.equal((await g.seen()).length, 5); assert.equal(await g.locator('#blocks .blk').count(), 7);
});
T('find and a jump open what they lead to', async g => {
  await g.note([...NOTE, 'ex|Mallard|Green head.', 'The end.']); await g.keys('Control+f'); await g.keyboard.type('honk'); await g.wait(300); assert(!(await g.seen()).some(x => /Geese honk/.test(x)), 'typing opens nothing'); await g.keys('Enter'); await g.wait(500); assert((await g.seen()).some(x => /Geese honk/.test(x))); await g.keys('Escape');
  assert.equal(await g.locator('#noteBody [data-jump]', { hasText: 'Mallard' }).count(), 0); /* the outline lists only sections and statements */ await g.evaluate(() => { const S = window.__nb.state; window.NB.jumpTo([...S.blocks.values()].find(b => b.title === 'Mallard').id); }); await g.wait(500); assert((await g.seen()).some(x => /Green head/.test(x)));
});
T('never a page of rows; a block can be kept open', async g => {
  await g.note(['h1||Only this', 'ex|One|A lone example.', 'h1||More', 'Text one.', 'rmk||A side remark.', 'Text two.', 'Text three.']); assert.deepEqual(await g.rows(), ['Remark · A side remark.']); assert((await g.seen()).some(x => /lone example/.test(x)));
  await g.click('.xfbtn'); await g.wait(); await g.locator('.view', { hasText: 'side remark' }).click({ button: 'right' }); await g.locator('.menu button', { hasText: 'Set aside' }).first().click(); await g.wait(); await g.locator('.menu button', { hasText: 'Keep open' }).click(); await g.wait(700);
  await g.again(); assert.deepEqual(await g.rows(), []); assert((await g.seen()).some(x => /side remark/.test(x)));
});
T('paper and LaTeX have everything', async g => {
  await g.note(NOTE); const tex = await g.evaluate(() => { const r = window.__nb.docLatex(); return typeof r === 'string' ? r : JSON.stringify(r); }); for (const w of ['quacks, it is one', 'Geese honk', 'seen floating']) assert(tex.includes(w), w); await g.emulateMedia({ media: 'print' }); assert.equal((await g.seen()).length, 7); assert.deepEqual(await g.rows(), []);
});
T('a proof of one line stands open in one line; a longer one is shut', async g => {
  await g.note(['h1||Ducks', 'Ducks float.', 'proof||Expand and add.', 'They swim.', 'proof||' + 'Take a duck and look at it for a while. '.repeat(3), 'They quack.']); assert.deepEqual(await g.rows(), ['Proof']); assert((await g.seen()).some(x => /^Proof\. Expand and add/.test(x)));
  assert.equal(await g.evaluate(() => { const b = document.querySelector('.xf-line .bx'), a = b.querySelector('.bh').getBoundingClientRect(), c = b.querySelector('.bb').getBoundingClientRect(); return a.top < c.bottom && c.top < a.bottom; }), true);
});
T('After class: a line being written is kept over a reload; “why” names its place; Explain opens its card', async g => {
  await g.note(['h1||Ducks', 'All ducks float.', 'Geese $\\alpha$ honk ' + 'and $\\beta$ '.repeat(40), 'The end.']); await g.evaluate(() => { const S = window.__nb.state, L = [...S.blocks.values()], a = L.find(b => /float/.test(b.text)), b = L.find(b => /honk/.test(b.text)), t = new Date().toISOString();
    a.comments = [{ id: 'c1', quote: 'ducks float', text: 'why', ask: 1, who: 'me', created: t }]; b.comments = [{ id: 'c2', quote: b.text, text: '', who: 'me', created: t, lost: t }]; for (const x of [a, b]) window.__nb.Store.saveBlock(S.docId, x, 0); }); await g.again(); await g.click('#tQs');
  const txt = await g.$$eval('.acq', L => L.map(x => { x = x.cloneNode(true); x.querySelectorAll('.katex').forEach(k => k.remove()); return x.textContent; })); assert(txt.includes('ducks float'), JSON.stringify(txt)); assert(!/[$\\]/.test(txt.join('')), JSON.stringify(txt));
  await g.click('.ac >> nth=0 >> [data-ac=got]'); await g.keyboard.type('my line'); await g.again(); await g.click('#tQs'); await g.click('.ac >> nth=0 >> [data-ac=got]'); assert.equal(await g.inputValue('[data-acline]'), 'my line'); await g.keys('Escape');
  await g.click('.ac >> nth=0 >> [data-ac=explain]'); await g.wait(600); assert.equal(await g.locator('.cmt.sel[data-cid="c2"]').count() > 0, true);
});
T('After class: lost places, questions and marks in one list; each ends as a line of your own', async g => {
  await g.note(['h1||Ducks', 'All ducks float.', 'Geese honk.', 'The end.']);
  await g.evaluate(() => { const S = window.__nb.state, L = [...S.blocks.values()], a = L.find(b => /float/.test(b.text)), b = L.find(b => /honk/.test(b.text)), t = new Date().toISOString();
    a.comments = [{ id: 'c1', quote: 'float', text: '', who: 'me', created: t, lost: t }]; b.comments = [{ id: 'c2', quote: 'honk', text: 'Why do they?', who: 'me', created: t, ask: 1, replies: [{ id: 'r1', who: 'claude', text: 'To keep together.', t }] }]; b.marks = { todo: { t } };
    for (const x of [a, b]) window.__nb.Store.saveBlock(S.docId, x, 0); }); await g.again();
  assert.equal(await g.innerText('#qCount'), '3'); await g.click('#tQs'); assert.deepEqual(await g.$$eval('.ac .ack', L => L.map(x => x.getAttribute('aria-label'))), ['Lost here', 'You asked · answered']); assert.equal(await g.locator('.mlist .mi').count(), 1); if (process.env.SHOTS) await g.screenshot({ path: process.env.SHOTS + '/after.png' });
  await g.click('.ac >> nth=0 >> [data-ac=got]'); await g.keyboard.type('Ducks are lighter than water.'); if (process.env.SHOTS) await g.screenshot({ path: process.env.SHOTS + '/after2.png' }); await g.keys('Enter'); await g.wait(700);
  assert.equal(await g.innerText('#qCount'), '2'); const sheet = await g.evaluate(() => window.NB.study.get(window.__nb.state.docId, 'recall')); assert(JSON.stringify(sheet).includes('"line":"Ducks are lighter than water."'));
  await g.click('.ac [data-ac=got]'); await g.click('.ac [data-ac=skip]'); await g.wait(); assert.equal(await g.innerText('#qCount'), '1'); await g.locator('.toast button', { hasText: 'Undo' }).last().click(); await g.wait(); assert.equal(await g.innerText('#qCount'), '2');
  await g.again(); assert.equal(await g.innerText('#qCount'), '2');
});
T('clicking into a block moves nothing: same size, same lines, same places', async g => {
  const t = 'Let $X$ be a random vector with $x_1 + x_2 \\leq 3$ and a sentence long enough to wrap over more than one line, so that any change of size would show at once, ending with $\\Omega$ here.';
  await g.note(['p||' + t, 'def|Vector|' + t, 'proof||' + t, 'ex|One|' + t, 'h2||A heading', 'h1||A bigger one', 'thm||' + t, 'The end.']); await g.evaluate(() => { const f = document.getElementById('xfAll'); if (f && f.offsetParent) f.click(); }); await g.wait();
  const place = i => g.evaluate(i => { const e = document.querySelectorAll('#blocks .blk')[i], r = x => { const q = x.getBoundingClientRect(); return [q.left, q.top].map(Math.round).join(); }; return [r(e), Math.round(e.getBoundingClientRect().height), ...[...e.querySelectorAll('.katex')].filter(x => x.offsetWidth).map(r)].join(' '); }, i);
  for (let i = 0; i < 7; i++) { await g.locator('#blocks .blk').nth(i).scrollIntoViewIfNeeded(); const a = await place(i), v = await g.locator('#blocks .blk').nth(i).locator('.view').last().boundingBox(); await g.mouse.click(v.x + 60, v.y + v.height - 14); await g.wait(); assert(await g.evaluate(() => !!window.__nb.state.editing)); assert.equal(await place(i), a, 'block ' + i); await g.keys('Escape', 'Escape'); }
});
T('phone: rows fit the screen', async g => {
  await g.note([...NOTE, 'ex|A very long name for a small example about ducks on ponds in spring|Yes.', 'End.']); assert.equal((await g.rows()).length, 3); assert.equal(await g.evaluate(() => document.documentElement.scrollWidth), 390); assert(await g.$$eval('.xfbtn', L => L.every(x => x.getBoundingClientRect().right <= 390)));
}, { phoneSize: 1 });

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
