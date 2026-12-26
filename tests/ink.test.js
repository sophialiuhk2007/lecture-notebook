// Drawing by hand: saved pens, the eraser's three ways, scribble to erase, shapes that snap, two-finger undo, on pages, in notes and on scratch paper.
// Run: node tests/ink.test.js [name] (needs Playwright; NB_URL tests a copy that is already served; SHOTS=folder keeps pictures)
const { chromium } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
const ROOT = path.join(__dirname, '..'), only = process.argv[2], tests = [], T = (name, fn, opts) => tests.push({ name, fn, opts: opts || {} });
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.wasm': 'application/wasm' };
const serve = () => new Promise(ok => { const s = http.createServer((q, r) => { let f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0])); if (f.endsWith(path.sep)) f += 'index.html';
  fs.readFile(f, (e, d) => { r.writeHead(e ? 404 : 200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); r.end(e ? '' : d); }); }).listen(0, () => ok(s)); });


function kit(g) {
  g.wait = (ms = 250) => g.waitForTimeout(ms); g.page_ = '.blk-page .drawbox';
  g.menu = async (...labels) => { for (const l of labels) { await g.locator('.menu button').filter({ hasText: l }).first().click(); await g.wait(150); } };
  g.newPage_ = async () => { await g.click('#newMoreBtn'); await g.menu(/^Handwritten note/); await g.waitForSelector(g.page_); await g.wait(500); };
  g.draw = async (pts, o = {}) => { const b = await g.locator(o.on || g.page_).first().boundingBox(); await g.mouse.move(b.x + pts[0][0], b.y + pts[0][1]); await g.mouse.down(); for (const p of pts.slice(1)) await g.mouse.move(b.x + p[0], b.y + p[1], { steps: o.steps || 8 }); if (o.hold) await g.wait(1000); await g.mouse.up(); await g.wait(150); };
  g.ink = () => g.evaluate(() => { const b = [...__nb.state.blocks.values()].find(x => x.ink); return JSON.parse(JSON.stringify({ s: b.ink.strokes, h: b.ink.shapes }, (k, v) => k[0] === '_' ? undefined : v)); });
  g.tool = t => g.locator('.inkbar:visible [data-it="' + t + '"]').first().click();
  g.shot = async n => { if (process.env.SHOTS) await g.screenshot({ path: path.join(process.env.SHOTS, n + '.png') }); };
  return g;
}
const zig = (x, y, w, h, n = 10) => Array.from({ length: n }, (_, i) => [x + (i % 2 ? w : 0), y + i * h / n]);

T('three pens keep their own colour and thickness', async g => {
  await g.newPage_(); const pen = i => g.locator('#inkdocbar [data-pen="' + i + '"]'); assert.equal(await pen(0).count() + await pen(1).count() + await pen(2).count(), 3);
  await pen(1).click(); await g.draw([[100, 100], [200, 110]]); await pen(1).click(); await g.waitForSelector('.inkpop'); await g.shot('pen-pop'); await g.locator('.inkpop [data-is="1"]').click(); await g.mouse.click(700, 700); await g.wait(200);
  const n0 = (await g.ink()).s.length; await g.draw([[100, 150], [200, 160]]); await pen(0).click(); await g.draw([[100, 200], [200, 210]]); const s = (await g.ink()).s;
  assert.equal(s[0].c, '#2F5D8A'); assert.equal(s[0].w, 2.4); assert.equal(s[n0].w, 1); assert.equal(s[n0].c, '#2F5D8A'); assert.equal(s[n0 + 1].c, '#1B2430'); assert.equal(s[n0 + 1].w, 2.4);
  await g.reload(); await g.waitForSelector(g.page_); await g.wait(500); await pen(1).click(); const n = (await g.ink()).s.length; await g.draw([[100, 250], [200, 260]]); assert.equal((await g.ink()).s[n].w, 1, 'after a reload');
});
T('eraser: a whole stroke, only part of it, only highlighter; undo and redo', async g => {
  await g.newPage_(); const pick = async m => { await g.tool('erase'); if (!await g.locator('.rubpop').count()) await g.tool('erase'); await g.locator('.rubpop [data-rm="' + m + '"]').click(); await g.shot('eraser-' + m); await g.mouse.click(5, 400); await g.wait(150); };
  await g.draw([[100, 100], [400, 100]]); const was = (await g.ink()).s; await pick('part'); await g.shot('eraser'); await g.draw([[250, 60], [250, 140]]);
  let s = (await g.ink()).s; assert.equal(s.length, 2, 'two ends left'); await g.shot('erased-part'); await g.keyboard.press('Control+z'); await g.wait(); assert.deepEqual((await g.ink()).s, was, 'undo'); await g.keyboard.press('Control+Shift+z'); await g.wait(); assert.deepEqual((await g.ink()).s, s, 'redo'); await g.keyboard.press('Control+z'); await g.wait();
  await g.tool('hl'); await g.draw([[100, 100], [400, 104]]); await pick('hl'); await g.draw([[250, 60], [250, 140]]); s = (await g.ink()).s; assert.equal(s.length, 1); assert.equal(s[0].t, 'pen');
  await pick('whole'); await g.draw([[250, 60], [250, 140]]); assert.equal((await g.ink()).s.length, 0);
});
T('eraser: a part of one of two strokes, beside a shape; back to the pen by itself', async g => {
  await g.newPage_(); await g.draw([[100, 100], [400, 100]]); await g.draw([[100, 200], [400, 200]]); await g.evaluate(() => { const b = [...__nb.state.blocks.values()].find(x => x.ink); b.ink.shapes.push({ id: 'z', t: 'rect', x: 500, y: 500, w: 100, h: 60, c: '#1B2430', sw: 2 }); });
  await g.tool('erase'); await g.tool('erase'); await g.locator('.rubpop [data-rm="part"]').click(); await g.locator('.rubpop [data-rb]').click(); await g.mouse.click(5, 400); await g.wait(150); await g.draw([[250, 70], [250, 130]]);
  let i = await g.ink(); assert.equal(i.s.length, 3); assert.equal(i.h.length, 1); assert(await g.locator('.inkbar [data-it="pen"].on').count(), 'the pen is back'); await g.keyboard.press('Control+z'); await g.wait(); i = await g.ink(); assert.equal(i.s.length, 2); assert.equal(i.h.length, 1);
});
T('scribble to erase: the writing under it goes, the rest stays, undo brings it back', async g => {
  await g.newPage_(); await g.draw([[120, 100], [160, 110]]); await g.draw([[130, 115], [170, 105]]); await g.draw([[300, 100], [360, 110]]); const was = (await g.ink()).s;
  await g.draw(zig(105, 85, 85, 45), { steps: 5 }); assert.deepEqual((await g.ink()).s, [was[2]]); await g.keyboard.press('Control+z'); await g.wait(); assert.deepEqual((await g.ink()).s, was);
  await g.draw(zig(500, 85, 85, 45), { steps: 5 }); assert.equal((await g.ink()).s.length, 4, 'on empty paper it is just drawing');
  await g.tool('pen'); await g.locator('.inkpop [data-ia="scrub"]').click(); await g.mouse.click(5, 400); await g.draw(zig(105, 85, 85, 45), { steps: 5 }); assert.equal((await g.ink()).s.length, 5, 'turned off');
});
T('in a note: hold still and a triangle or an arrow becomes one', async g => {
  await g.click('#newNoteBtn'); await g.wait(400); await g.keyboard.type('A drawing'); await g.keyboard.press('Escape'); await g.evaluate(() => __nb.convertBlocks([__nb.state.order[0]], 'ink')); await g.wait(300); if (!await g.locator('.drawbox.edit').count()) await g.locator('.blk-ink .drawbox').first().click(); await g.wait(400);
  const on = '.drawbox.edit'; await g.draw([[120, 40], [180, 140], [60, 138], [118, 44]], { on, hold: 1 }); await g.draw([[260, 90], [400, 90], [375, 72], [400, 90], [376, 108]], { on, hold: 1 }); await g.shot('snapped');
  const i = await g.ink(); assert.deepEqual(i.h.map(x => x.t), ['triangle', 'arrow']); assert.equal(i.s.length, 0);
});
T('circle some writing and ask: a comment on just that part of the page', async g => {
  await g.newPage_(); await g.draw([[200, 200], [260, 215]]); await g.draw([[500, 400], [560, 410]]); await g.tool('lasso'); await g.draw([[180, 180], [290, 180], [290, 240], [180, 240], [180, 182]]); await g.waitForSelector('.inkfloat [data-ia="asksel"]'); await g.shot('circle'); await g.locator('.inkfloat:visible [data-ia="asksel"]').click(); await g.wait(500); await g.shot('circle-ask');
  const c = await g.evaluate(() => { const b = [...__nb.state.blocks.values()].find(x => x.ink); return { r: b.comments[0].region, w: b.ink.w, px: document.querySelector('.blk-page .drawbox').clientWidth, boxes: document.querySelectorAll('.drawbox .cbox').length }; }), k = c.w / c.px; assert(Math.abs(c.r.x + 8 - 200 * k) < 6 && Math.abs(c.r.w - 16 - 60 * k) < 8, JSON.stringify(c)); assert.equal(c.boxes, 1); const box = g.locator('.cmt.sel textarea:visible').first(); await box.waitFor(); const q = await g.locator('.cmt.sel:visible').first().boundingBox(), a = await g.locator('.drawbox .cbox').boundingBox(); assert(q.y >= a.y + a.height && q.y < a.y + a.height + 40 && Math.abs(q.x - a.x) < 40, 'right under it: ' + JSON.stringify([q, a])); await box.fill('Why?'); assert.equal(await box.inputValue(), 'Why?');
});
T('scratch paper: scribble to erase and its undo', async g => {
  await g.click('#newNoteBtn'); await g.wait(400); await g.keyboard.press('Escape'); await g.click('#barMore'); await g.menu(/^Scratch/); await g.waitForSelector('#rbody2 .drawbox'); await g.wait(500); const on = '#rbody2 .scrpad', n = () => g.evaluate(() => (__nbScratch().b.ink.strokes || []).length);
  await g.draw([[60, 80], [100, 90]], { on }); assert.equal(await n(), 1); await g.draw(zig(45, 65, 75, 40), { on, steps: 5 }); assert.equal(await n(), 0); await g.locator('.toast button').click(); await g.wait(300); assert.equal(await n(), 1);
});
T('two fingers tapped undo; two fingers dragged do not', async g => {
  await g.newPage_(); await g.draw([[100, 100], [300, 110]]); await g.draw([[100, 200], [300, 210]]); const c = await g.context().newCDPSession(g), b = await g.locator(g.page_).first().boundingBox(), at = dy => [{ x: b.x + 200, y: b.y + 150 + dy, id: 1 }, { x: b.x + 280, y: b.y + 150 + dy, id: 2 }];
  const send = (type, touchPoints) => c.send('Input.dispatchTouchEvent', { type, touchPoints }); await send('touchStart', at(0)); await send('touchMove', at(30)); await send('touchMove', at(60)); await send('touchEnd', []); await g.wait(); assert.equal((await g.ink()).s.length, 2);
  await g.wait(400); await send('touchStart', at(0)); await send('touchEnd', []); await g.wait(); assert.equal((await g.ink()).s.length, 1);
}, { touch: 1 });
T('a full page stays quick', async g => {
  await g.newPage_(); await g.evaluate(() => { const b = [...__nb.state.blocks.values()].find(x => x.ink); for (let i = 0; i < 2000; i++) { const p = [], x = 60 + (i % 50) * 14, y = 60 + Math.floor(i / 50) * 24; for (let j = 0; j < 20; j++) p.push(x + j / 2, y + 6 * Math.sin(j), 50); b.ink.strokes.push({ t: 'pen', c: '#1B2430', w: 2.4, q: 4, p }); } });
  await g.tool('erase'); await g.tool('erase'); await g.locator('.rubpop [data-rm="part"]').click(); await g.mouse.click(5, 400); const t = Date.now(); await g.draw([[60, 60], [700, 500]], { steps: 40 }); assert(Date.now() - t < 4000, (Date.now() - t) + ' ms'); assert((await g.ink()).s.length > 1900);
});

(async () => {
  const srv = process.env.NB_URL ? null : await serve(), url = process.env.NB_URL || 'http://localhost:' + srv.address().port + '/', b = await chromium.launch(); let bad = 0;
  for (const t of tests) { if (only && !t.name.includes(only)) continue;
    const c = await b.newContext({ viewport: { width: 1360, height: 850 }, hasTouch: !!t.opts.touch }), g = kit(await c.newPage()), errs = []; g.setDefaultTimeout(8000); await c.route(u => !u.href.startsWith(url), r => r.abort()); g.on('pageerror', e => errs.push(String(e.stack || e).slice(0, 400)));
    try { await g.goto(url); await g.waitForSelector('#blocks .blk'); await g.wait(600); await t.fn(g); assert.deepEqual(errs, [], 'page errors'); console.log('ok   ' + t.name); }
    catch (e) { bad++; console.log('FAIL ' + t.name + '\n     ' + String(e.message).split('\n').slice(0, 14).join('\n     ') + (errs.length ? '\n     page errors: ' + errs : '')); await g.shot('fail-' + tests.indexOf(t)); }
    await c.close(); }
  await b.close(); if (srv) srv.close(); console.log(bad ? bad + ' failed' : 'all passed'); process.exit(bad ? 1 : 0);
})();
