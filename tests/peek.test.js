// Definitions shown when the pointer rests on a term or a symbol: run with `node tests/peek.test.js [name]` (needs Playwright).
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

const long = n => Array.from({ length: n }, (_, i) => 'h1||Part ' + (i + 1)).flatMap(h => [h, 'def|Filler ' + h.slice(9) + '|Words to fill the page.']);
const NOTE = ['h1||Vectors', 'def|Random vector|A random vector $\\vec Y = (Y_1, \\dots, Y_k)\'$ has many entries.', 'def|Covariance matrix|It collects covariances.', '*Notation.* $V = \\mathrm{Cov}(\\vec Y)$ from here on.', ...long(9), 'h1||Later', 'Every covariance matrix is symmetric, and random vectors have one. Here $V$ and $W$ appear.'];
// the middle of a word, or of the formula with this TeX, in the last block that has it
const spot = (g, what, blk) => g.evaluate(([w, blk]) => { const R = blk ? document.getElementById('b-' + blk) : document.getElementById('blocks'); let r = null;
  if (w[0] === '$') { const k = [...R.querySelectorAll('.katex')].filter(k => k.querySelector('annotation').textContent === w.slice(1)).pop(); k.scrollIntoView({ block: 'center' }); r = k.getBoundingClientRect(); }
  else { const t = document.createTreeWalker(R, NodeFilter.SHOW_TEXT); let n, hit; while ((n = t.nextNode())) { const i = n.data.toLowerCase().indexOf(w); if (i >= 0 && n.parentElement.closest('.view') && n.parentElement.checkVisibility()) hit = [n, i]; } hit[0].parentElement.scrollIntoView({ block: 'center' }); const q = document.createRange(); q.setStart(...hit); q.setEnd(hit[0], hit[1] + w.length); r = q.getClientRects()[0]; }
  return [r.x + r.width / 2, r.y + r.height / 2]; }, [what, blk]);
const point = async (g, what, blk) => { await spot(g, what, blk); await g.wait(200); const [x, y] = await spot(g, what, blk); await g.mouse.move(x - 5, y, { steps: 2 }); await g.mouse.move(x, y); await g.wait(650); return [x, y]; };
const card = async g => (await g.locator('.preview').count()) ? (await g.innerText('.preview')).replace(/[\u200b\s]+/g, ' ') : '';

T('a term shows its definition; the card jumps there', async g => {
  await g.note(NOTE); const before = await g.evaluate(() => [document.getElementById('blocks').innerHTML.length, document.getElementById('blocks').offsetHeight]);
  await point(g, 'covariance matrix'); assert.match(await card(g), /Definition 2.*Covariance matrix.*collects covariances/i);
  assert.deepEqual(await g.evaluate(() => [document.getElementById('blocks').innerHTML.length, document.getElementById('blocks').offsetHeight]), before, 'the page itself does not change');
  const r = await g.locator('.preview').boundingBox(); await g.mouse.move(r.x + 40, r.y + 20, { steps: 4 }); await g.wait(500); assert.notEqual(await card(g), '', 'the card stays while the pointer is on it');
  await g.click('.preview .ptag'); await g.wait(800); assert.equal(await card(g), ''); assert(await g.evaluate(() => { const r = document.getElementById('b-zz2').getBoundingClientRect(); return r.top > 0 && r.top < innerHeight; }));
});
T('a plural counts; other words show nothing', async g => {
  await g.note(NOTE); await point(g, 'random vector', 'zz23'); assert.match(await card(g), /Random vector/); await point(g, 'symmetric'); await g.wait(400); assert.equal(await card(g), '');
});
T('a symbol shows only the line that names it; one the note never defines shows nothing', async g => {
  await g.note(NOTE); await point(g, '$V'); assert.match(await card(g), /Notation.*from here on/); await point(g, '$W'); await g.wait(400); assert.equal(await card(g), '');
});
T('a symbol with two meanings: the one above in the same part, or none', async g => {
  await g.note(['h1||One', 'def|Rate|Let $r$ be the rate.', ...long(8), 'h1||Two', 'Take $r = 3$ for now.', 'Then $r$ is odd.', 'h1||Three', 'And $r$ again.']);
  const id = w => g.evaluate(w => [...window.__nb.state.blocks.values()].find(b => (b.text || '').includes(w)).id, w);
  await point(g, '$r', await id('is odd')); assert.equal(await card(g), ''); await point(g, '$r', await id('And $r')); assert.equal(await card(g), '');
  await g.note(['h1||One', 'def|Rate|Let $r$ be the rate.', ...long(8), 'h1||Two', 'And $r$ again.']); await point(g, '$r'); assert.match(await card(g), /the rate/);
});
T('the same line again keeps the meaning; "for any V" is another V', async g => {
  await g.note(['*Notation.* $V = \\mathrm{Cov}(Y)$ from here on.', ...Array(14).fill('exercise|Pad|Words to fill the page.'), 'thm|One|$V = \\mathrm{Cov}(Y)$ is symmetric. So $V$ is square.', 'thm|Two|For any symmetric matrix $V$ this holds, and $V$ is fine.']); const id = w => g.evaluate(w => [...window.__nb.state.blocks.values()].find(b => (b.text || '').includes(w)).id, w);
  await point(g, '$V', await id('is square')); assert.match(await card(g), /from here on/); await g.mouse.move(4, 400); await g.wait(500); /* (the card must not be under the pointer) */ await point(g, '$V', await id('For any')); assert.equal(await card(g), '');
});
T('"if A = …" names nothing', async g => {
  await g.note(['def|Diagonalizable|A matrix is diagonalizable if $A = QDQ^{-1}$ holds.', ...long(8), 'Take $A$ here.']); await point(g, '$A'); assert.equal(await card(g), '');
});
T('nothing inside the definition itself', async g => {
  await g.note(NOTE); await point(g, 'random vector', 'zz1'); assert.equal(await card(g), ''); await point(g, 'covariance matrix', 'zz2'); assert.equal(await card(g), '');
});
T('nothing while editing or with words selected', async g => {
  await g.note(NOTE); const [x, y] = await point(g, 'covariance matrix'); assert.notEqual(await card(g), ''); await g.mouse.click(x, y); await g.wait(400); assert.equal(await card(g), ''); assert(await g.evaluate(() => !!window.__nb.state.editing));
  await g.mouse.move(x + 8, y); await g.wait(600); assert.equal(await card(g), ''); await g.keys('Escape', 'Escape');
  await g.evaluate(() => { const s = getSelection(), v = document.querySelector('#blocks .view'); s.selectAllChildren(v); }); await point(g, 'covariance matrix'); assert.equal(await card(g), '');
});
T('scrolling, a key and leaving put it away', async g => {
  await g.note(NOTE); await point(g, 'covariance matrix'); assert.notEqual(await card(g), ''); await g.evaluate(() => document.getElementById('scroll').scrollBy(0, -60)); await g.wait(150); assert.equal(await card(g), '');
  await point(g, '$V'); assert.notEqual(await card(g), ''); await g.keys('Shift'); assert.equal(await card(g), '');
  const [x, y] = await point(g, 'covariance matrix'); assert.notEqual(await card(g), ''); await g.mouse.move(x, y - 200, { steps: 4 }); await g.wait(600); assert.equal(await card(g), '');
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
