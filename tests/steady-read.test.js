// Reading a note without the page moving by itself: run with `node tests/steady-read.test.js [name]` (needs Playwright).
const { chromium, devices } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
const ROOT = path.join(__dirname, '..'), only = process.argv[2], tests = [], T = (name, fn, opts) => tests.push({ name, fn, opts });
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.wasm': 'application/wasm' };
const serve = () => new Promise(ok => { const s = http.createServer((q, r) => { let f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0])); if (f.endsWith(path.sep)) f += 'index.html';
  fs.readFile(f, (e, d) => { r.writeHead(e ? 404 : 200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); r.end(e ? '' : d); }); }).listen(0, () => ok(s)); });


function kit(g) {
  g.wait = (ms = 250) => g.waitForTimeout(ms);
  g.top = y => g.evaluate(y => { const s = document.querySelector('#scroll'); if (y != null) s.scrollTop = y; return s.scrollTop; }, y);
  g.y = id => g.evaluate(id => Math.round(document.getElementById('b-' + id).getBoundingClientRect().top), id);
  // the paragraph at the reading line
  g.line = () => g.evaluate(() => { const t = document.querySelector('#scroll').getBoundingClientRect().top + 120; return [...document.querySelectorAll('#blocks>.blk:not(.xf)')].find(e => e.offsetHeight && e.getBoundingClientRect().bottom > t).dataset.id; });
  g.again = async () => { await g.reload(); await g.waitForSelector('#blocks .blk'); await g.wait(900); };
  g.fill = async (cmt) => { await g.evaluate(cmt => { const { state: s, Store } = window.__nb, z = s.order[0], base = s.blocks.get(z), L = [{ type: 'h1', text: 'Tides' }];
    for (let i = 1; i <= 40; i++) { L.push({ type: 'p', text: ('Paragraph ' + i + ' about water that comes and goes along the shore. ').repeat(1 + i % 7) + (i === 12 ? 'See @[zz1].' : '') }); if (i % 3 === 0) L.push({ type: 'box', kind: 'rmk', title: '', text: 'A remark on the moon. '.repeat(20) }); if (i % 10 === 0) L.push({ type: 'h2', text: 'Part ' + i }); }
    L.forEach((x, i) => { const b = Object.assign({}, base, { id: i ? 'zz' + i : z, pos: (i + 1) * 1024 }, x); if (cmt && (i === 9 || i === 13)) b.comments = [{ id: 'cm' + i, text: 'Why does it come and go? '.repeat(6), quote: 'about water', t: Date.now(), replies: [] }]; s.blocks.set(b.id, b); Store.saveBlock(s.docId, b, 0); }); }, !!cmt); await g.wait(800); await g.again(); };
  return g;
}

T('a reload, another note, or Recall and back open where you were', async g => {
  await g.fill(); await g.top(2600); await g.wait(700); const id = await g.line(), y = await g.y(id), near = async w => { assert.equal(await g.line(), id, w); assert(Math.abs(await g.y(id) - y) <= 2, w + ' ' + y + ' ' + await g.y(id)); };
  await g.again(); await near('reload');
  await g.click('[data-nv=recall]'); await g.wait(500); assert.equal(await g.top(), 0, 'Recall opens at its top'); await g.click('[data-nv=notes]'); await g.wait(400); await near('Recall');
  const doc = await g.evaluate(() => window.__nb.state.docId); await g.click('#newNoteBtn'); await g.wait(700); await g.keyboard.type('x'); await g.wait(500); assert.equal(await g.top(), 0, 'a new note opens at its top'); await g.evaluate(d => window.__nb.openDoc(d), doc); await g.wait(900); await near('note');
});
T('details: the button stays under the pointer, the paragraph stays put', async g => {
  await g.fill(); await g.top(1500); await g.wait(400); const b = await g.evaluate(() => { const x = [...document.querySelectorAll('.xfbtn')].find(x => { const r = x.getBoundingClientRect(); return r.height && r.top > 200 && r.top < 700; }), r = x.getBoundingClientRect(); window.__x = x.dataset.xf; return [r.left + 10, r.top + 8, r.top]; }), at = () => g.evaluate(() => document.querySelector('[data-xf="' + window.__x + '"]').getBoundingClientRect().top);
  for (let i = 0; i < 3; i++) { await g.mouse.click(b[0], b[1]); await g.wait(); assert(Math.abs(await at() - b[2]) < 1.5); }
  const id = await g.line(), y = await g.y(id); for (let i = 0; i < 2; i++) { await g.evaluate(() => document.querySelector('#xfAll').click()); await g.wait(500); assert(Math.abs(await g.y(id) - y) <= 2, 'Show details ' + i); }
});
T('comments open beside or below without moving the text', async g => {
  await g.fill(1); for (const w of [1500, 1360, 1180, 800]) { await g.setViewportSize({ width: w, height: 850 }); await g.wait(600); const k2 = g.locator('#b-zz13>.cmk'); await k2.scrollIntoViewIfNeeded(); await g.wait(300);
    const box = () => g.evaluate(() => { const r = document.querySelector('#b-zz13 .view').getBoundingClientRect(); return [r.left, r.top, r.width].map(Math.round); }), was = await box();
    await k2.click(); await g.wait(400); assert.deepEqual(await box(), was, w + ' open'); assert.equal(await g.locator('.cmt.sel:visible').count(), 1); await k2.click(); await g.wait(300); assert.deepEqual(await box(), was, w + ' shut'); }
});
T('the paragraph being read stays when the window or a side panel changes the width', async g => {
  await g.fill(); await g.top(2600); await g.wait(700); const id = await g.line(), y = await g.y(id);
  for (const f of [() => g.click('#readBtn'), () => g.setViewportSize({ width: 1000, height: 850 })]) { await f(); await g.wait(700); assert.equal(await g.line(), id); }
  await g.setViewportSize({ width: 1360, height: 850 }); await g.wait(500); await g.click('#readBtn'); await g.wait(700); assert(Math.abs(await g.y(id) - y) <= 3, y + ' ' + await g.y(id));
});
T('find, links and "used in" keep off the text', async g => {
  await g.fill(); const h = await g.evaluate(() => document.querySelector('#blocks').getBoundingClientRect().top); await g.keyboard.press('Control+f'); await g.wait(); assert(Math.abs(await g.evaluate(() => document.querySelector('#blocks').getBoundingClientRect().top) - h) < 1, 'the find bar pushes nothing'); await g.keyboard.press('Escape');
  await g.top(2600); await g.wait(400); const y0 = await g.top(); await g.keyboard.press('Control+f'); await g.keyboard.type('shore'); await g.wait(700); assert(Math.abs(await g.top() - y0) < 3, 'a match in view needs no scrolling'); await g.keyboard.press('Escape');
  const a = g.locator('#blocks a.ref[data-ref="zz1"]').first(); await a.scrollIntoViewIfNeeded(); await g.wait(400); const r = await a.evaluate(e => { const q = e.getClientRects()[0]; return { x: q.x, y: q.y }; }), seen = () => g.evaluate(() => document.querySelectorAll('.preview,#arrowg>*').length);
  for (let x = -60; x < 200; x += 15) await g.mouse.move(r.x + x, r.y + 6 + (x > 100 ? 60 : 0)); await g.wait(500); assert.equal(await seen(), 0, 'crossing a link'); await g.mouse.move(r.x + 5, r.y + 6); await g.wait(600); assert(await seen() > 0, 'resting on it');
  const q = g.locator('#b-zz1'), shown = () => q.locator('.backl').evaluate(e => getComputedStyle(e).visibility); await g.evaluate(() => { const { state: s, Store } = window.__nb, b = Object.assign({}, s.blocks.get('zz1'), { type: 'box', kind: 'def', title: 'Tide' }); s.blocks.set('zz1', b); Store.saveBlock(s.docId, b, 0); }); await g.wait(700); await g.again(); await g.top(0); await g.wait(300);
  await q.locator('.view').hover(); await g.wait(900); assert.equal(await shown(), 'hidden', 'reading it'); await q.locator('.gut [data-g=handle]').hover(); await g.wait(900); assert.equal(await shown(), 'visible', 'at its handles'); await q.locator('.backl').hover(); await g.wait(600); assert.equal(await shown(), 'visible', 'reachable');
});
T('looking at an interactive block changes nothing in the note; its room is kept', async g => {
  await g.fill(); await g.evaluate(() => { const { state: s, Store } = window.__nb, b = Object.assign({}, s.blocks.get('zz2'), { type: 'widget', ask: 'A tide', html: '<div style="height:700px">Tide</div>', h: 300 }); s.blocks.set('zz2', b); Store.saveBlock(s.docId, b, 0); }); await g.wait(600); await g.again(); await g.wait(1500);
  const h = () => g.evaluate(() => [document.querySelector('iframe[data-wid]').offsetHeight, window.__nb.state.blocks.get('zz2').h]), a = await h(); assert(a[0] > 680, 'fits ' + a); assert.equal(a[1], 300); await g.reload(); await g.waitForSelector('iframe[data-wid]'); assert.equal((await h())[0], a[0], 'at once');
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
