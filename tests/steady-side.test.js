// Nothing moves by itself around the notes (sidebar, outline, Ask tab, Recall, touch): run with `node tests/steady-side.test.js [name]` (needs Playwright).
const { chromium } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
const ROOT = path.join(__dirname, '..'), only = process.argv[2], tests = [], T = (name, fn, opts) => tests.push({ name, fn, opts });
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.wasm': 'application/wasm' };
const serve = () => new Promise(ok => { const s = http.createServer((q, r) => { let f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0])); if (f.endsWith(path.sep)) f += 'index.html';
  fs.readFile(f, (e, d) => { r.writeHead(e ? 404 : 200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); r.end(e ? '' : d); }); }).listen(0, () => ok(s)); });

// a notebook of invented notes: 6 courses, 5 notes each; the open one has sections of different lengths
async function seed() {
  const db = await window.claude.use('db'), at = i => new Date(Date.UTC(2026, 8, 1 + i)).toISOString(); let k = 0;
  for (const c of ['Birds', 'Boats', 'Bread', 'Bricks', 'Bridges', 'Brooks']) for (let i = 1; i <= 5; i++) { const id = c.toLowerCase() + i; k++; await db.doc('docs/' + id).set({ id, title: 'Lecture ' + i + ' — ' + c + ' in winter', course: c, created: at(k), updated: at(k) }); await db.doc('docs/' + id + '/blocks/' + id + 'a').set({ id: id + 'a', type: 'p', text: 'About ' + c + '.', pos: 1024, created: at(k), mv: 2 }); }
  let n = 0; const put = (type, text, title) => { const id = 'q' + ++n; return db.doc('docs/birds3/blocks/' + id).set({ id, type: type.split(':')[0], kind: type.split(':')[1], title, text, pos: 2048 + n * 1024, created: at(0), mv: 2 }); };
  for (let s = 1; s <= 8; s++) { await put('h2', 'Section ' + s + ' on ducks'); for (let i = 0; i < (s % 3) * 2; i++) await put('box:def', 'A bird that quacks ' + i + ' times.', 'Duck ' + s + '.' + i); for (let i = 0; i < 4; i++) { await put('p', 'Ducks swim on ponds and rest on the grass. '.repeat(6)); await put('math', 'a_' + i + '+b=c'); } }
  localStorage.setItem('nb.last', 'birds3'); localStorage.setItem('nb.web.welcomed', '1');
}
function kit(g) {
  g.wait = (ms = 250) => g.waitForTimeout(ms); g.keys = async (...ks) => { for (const k of ks) { await g.keyboard.press(k); await g.wait(120); } };
  g.write = async t => { await g.locator('#blocks .view', { hasText: 'Ducks swim' }).first().click(); await g.keyboard.type(t); };
  g.unfold = async () => { await g.evaluate(() => { for (let x; (x = document.querySelector('.folder .fhead.closed'));) x.click(); }); await g.wait(2700); };
  g.top = sel => g.evaluate(s => { const x = document.querySelector(s); return x && Math.round(x.getBoundingClientRect().top); }, sel); g.scr = sel => g.evaluate(s => Math.round(document.querySelector(s).scrollTop), sel);
  return g;
}

T('hovering a row or a course moves nothing in it', async g => {
  const at = () => g.$$eval('#sideBody :is(.fhead b,.fhead .n,.docitem b,.docitem span)', L => L.map(x => { const r = x.getBoundingClientRect(); return [r.left, r.top, r.width].map(Math.round).join(); }).join(' ')); await g.mouse.move(700, 400); const a = await at();
  for (const s of ['.docrow[aria-current] .docitem', '.fhead[data-course="Birds"] b']) { await g.hover(s); await g.wait(); assert.equal(await at(), a, s); } assert(await g.locator('.fhead[data-course="Birds"] [data-fa=menu]').isVisible());
});
T('writing leaves the list and the outline alone; a slow press still counts', async g => {
  await g.click('#sideNoteFold'); await g.evaluate(() => { window.rows = [...document.querySelectorAll('.docrow,.ol a')]; }); await g.evaluate(() => { const n = document.querySelector('#noteBody'); n.scrollTop = 60; }); const y = await g.scr('#noteBody'); await g.write('Hello. '); await g.wait(1100);
  assert(await g.evaluate(() => window.rows.length > 10 && window.rows.every(x => x.isConnected))); assert.equal(await g.scr('#noteBody'), y);
  await g.keyboard.type('More.'); const b = await g.locator('.docrow:not([aria-current]) .docitem').first().boundingBox(); await g.mouse.move(b.x + 20, b.y + 10); await g.mouse.down(); await g.wait(800); await g.mouse.up(); await g.wait(500); assert.equal(await g.inputValue('#dtitle'), 'Lecture 5 — Birds in winter');
});
T('a menu of the list still works after a redraw behind it', async g => {
  await g.write('Hello.'); await g.hover('.docrow[aria-current] .docitem'); await g.click('.docrow[aria-current] .more'); await g.wait(900); await g.locator('.menu button', { hasText: 'Rename' }).click(); await g.wait(100); assert(await g.evaluate(() => document.activeElement.matches('#sideBody .inlinein')));
});
T('the outline keeps its height from section to section', async g => {
  assert(await g.locator('#noteBody').isHidden(), 'folded until it is opened'); await g.click('#sideNoteFold'); const tops = new Set(); await g.mouse.move(800, 400); for (let i = 0; i < 30; i++) { await g.mouse.wheel(0, 300); await g.wait(60); tops.add(await g.top('#sideNote')); } assert(await g.scr('#scroll') > 2000); assert.equal(tops.size, 1, [...tops].join());
});
T('a course folds under the pointer at the end of the list; a search starts at the top and gives the place back', async g => {
  await g.unfold(); await g.evaluate(() => { const h = document.querySelector('#sideBody'); h.scrollTop = 1e6; document.querySelector('.fhead[data-course="Brooks"]').scrollIntoView({ block: 'nearest' }); }); await g.wait(); const s = '.fhead[data-course="Brooks"]', y = await g.top(s); await g.click(s + ' b'); await g.wait(); assert(Math.abs(await g.top(s) - y) <= 1);
  await g.click(s + ' b'); await g.wait(); const at = await g.scr('#sideBody'); assert(at > 200); await g.click('#docSearch'); await g.keyboard.type('winter'); await g.wait(500); assert.equal(await g.scr('#sideBody'), 0);
  await g.evaluate(() => { window.gone = 0; new MutationObserver(() => { const x = document.querySelector('#ftsHits'); if (x && /Searching/.test(x.textContent)) window.gone++; }).observe(document.querySelector('#sideBody'), { childList: true, subtree: true }); }); await g.keyboard.type(' '); await g.wait(400); assert.equal(await g.evaluate(() => window.gone), 0);
  await g.keyboard.press('Escape'); await g.wait(); assert.equal(await g.scr('#sideBody'), at);
});
T('an answer that is being written keeps what is selected, the place and the question box', async g => {
  await g.evaluate(() => { localStorage.setItem('nb.web.anthropicKey', 'sk-ant-test'); }); await g.reload(); await g.waitForSelector('#blocks .blk'); await g.wait(700);
  await g.evaluate(() => { const real = window.fetch.bind(window); window.fetch = async (u, o) => { if (!String(u && u.url || u).includes('api.anthropic.com')) return real(u, o); const enc = new TextEncoder(), words = Array.from({ length: 14 }, (_, i) => 'Duck ' + i + ' has $x_' + i + '$ feathers and it swims all day long on the pond.').join('\n\n').match(/\s*\S+/g);
    return new Response(new ReadableStream({ async start(c) { for (const w of words) { c.enqueue(enc.encode('data: ' + JSON.stringify({ type: 'content_block_delta', delta: { type: 'text_delta', text: w } }) + '\n\n')); await new Promise(r => setTimeout(r, 15)); } c.close(); } }), { status: 200, headers: { 'content-type': 'text/event-stream' } }); }; });
  await g.click('#chatBtn'); await g.wait(400); await g.click('#chatIn'); await g.keyboard.type('Why ducks?'); await g.click('#chatSend'); await g.waitForFunction(() => document.querySelectorAll('#msgs .assistant .view > p').length > 3); await g.click('#chatIn'); await g.keyboard.type('next');
  await g.evaluate(() => { const p = document.querySelector('#msgs .assistant .view p'), r = document.createRange(); r.setStart(p.firstChild, 0); r.setEnd(p.firstChild, 6); const s = getSelection(); s.removeAllRanges(); s.addRange(r); window.k1 = p.querySelector('.katex'); }); const y = await g.scr('#msgs');
  await g.wait(700); assert(await g.locator('#chatStop').count(), 'still writing'); assert.equal(await g.evaluate(() => getSelection().toString()), 'Duck 0'); await g.waitForFunction(() => !document.querySelector('#chatStop')); await g.wait();
  assert(await g.evaluate(() => window.k1.isConnected), 'the math is not drawn again'); assert.equal(await g.evaluate(() => getSelection().toString()), 'Duck 0'); assert.equal(await g.scr('#msgs'), y); assert.equal(await g.inputValue('#chatIn'), 'next'); assert(await g.locator('#msgs .amore').isVisible(), 'not folded while it is read');
});
T('Recall: a card stays where it is pressed', async g => {
  await g.click('#viewSeg [data-nv=recall]'); await g.wait(500); await g.click('[data-a=addpicked]'); await g.wait(500); await g.keys('Escape'); await g.evaluate(() => { const s = document.querySelector('#scroll'); s.scrollTop = 1e6; }); await g.wait(); const n = await g.locator('.rc').count();
  await g.locator('.rc .rc-line').first().click(); await g.wait(); const rt = () => g.evaluate(() => { const r = document.querySelector('#recall .rt'); return getComputedStyle(r).fontSize + ' ' + r.offsetHeight; }), r0 = await rt(); await g.keyboard.type('S'); assert.equal(await rt(), r0, 'the first letter changes nothing'); await g.keys('Escape'); await g.evaluate(() => { document.querySelector('#scroll').scrollTop = 1e6; });
  await g.locator('.rc .rc-line').nth(n - 1).click(); await g.wait(); const s = '.rc:nth-child(' + (n - 1) + ')'; for (const [to, from] of [[s, 0], ['.rc:nth-child(' + n + ')', 1]]) { const y = await g.top(to); await g.click(to + ' .rc-line'); await g.wait(); assert(Math.abs(await g.top(to) - y) <= 1, to); assert(await g.locator(to + '.editing').count()); }
});
T('touch: nothing zooms in by itself', async g => {
  await g.click('#sideBtn'); await g.wait(400); assert(await g.evaluate(() => parseFloat(getComputedStyle(document.querySelector('#docSearch')).fontSize)) >= 16); assert.equal(await g.evaluate(() => getComputedStyle(document.body).touchAction), 'manipulation');
}, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
T('touch: an equation has undo and symbols at the top', async g => {
  await g.evaluate(() => document.querySelector('#newNoteBtn').click()); await g.wait(500); await g.locator('#blocks .blk').first().tap(); await g.keyboard.type('Hi'); await g.wait(); await g.locator('#typebar [data-f=insert]').tap(); await g.wait(); const n = () => g.evaluate(() => NB.state.order.length), n0 = await n(); await g.locator('.pop.ins [aria-label=Equation]').first().tap(); await g.wait(400); await g.locator('#typebar [data-f=undo]').tap(); await g.wait(); assert.equal(await n(), n0, 'Undo takes the new block away'); await g.locator('#typebar [data-f=insert]').tap(); await g.wait(); await g.locator('.pop.ins [aria-label=Equation]').first().tap(); await g.keyboard.type('x'); await g.wait(400);
  assert(await g.locator('#typebar [data-f=symbols]').isVisible()); assert.equal(await g.locator('#typebar [data-f=bold]').count(), 0); assert(!await g.locator('#tzoom').isVisible()); await g.locator('#typebar [data-f=symbols]').tap(); await g.wait(); assert(await g.locator('.pal').isVisible());
}, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

(async () => {
  const srv = process.env.NB_URL ? null : await serve(), url = process.env.NB_URL || 'http://localhost:' + srv.address().port + '/', b = await chromium.launch(); let bad = 0;
  for (const t of tests) { if (only && !t.name.includes(only)) continue; const c = await b.newContext(t.opts || { viewport: { width: 1360, height: 760 } }), g = kit(await c.newPage()), errs = []; g.on('pageerror', e => errs.push(String(e))); g.setDefaultTimeout(8000);
    try { await g.goto(url + '?nowelcome'); await g.waitForSelector('#blocks .blk'); await g.evaluate(seed); await g.reload(); await g.waitForSelector('#blocks .blk'); await g.wait(800); await t.fn(g); assert.deepEqual(errs, []); console.log('ok   ' + t.name); } catch (e) { bad++; console.log('FAIL ' + t.name + '\n     ' + String(e.stack || e).split('\n').slice(0, 4).join('\n     ')); }
    await c.close(); }
  await b.close(); if (srv) srv.close(); console.log(bad ? bad + ' failed' : 'all passed'); process.exit(bad ? 1 : 0);
})();
