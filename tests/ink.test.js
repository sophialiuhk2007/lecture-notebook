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
T('Apple Pencil on an iPad: quick strokes that Safari gives to Scribble are all drawn, once', async g => { // (Chromium has no touchType: the events are made here, as Safari sends them)
  await g.newPage_(); const n = await g.evaluate(() => { const b = document.querySelector('.blk-page .drawbox'), r = b.getBoundingClientRect(), strokes = () => [...__nb.state.blocks.values()].find(x => x.ink).ink.strokes.length, out = { prevented: true };
    const P = (n, x, y) => b.dispatchEvent(new PointerEvent(n, { bubbles: true, cancelable: true, pointerId: 5, pointerType: 'pen', pressure: .5, button: n === 'pointermove' ? -1 : 0, buttons: n === 'pointerup' ? 0 : 1, clientX: r.left + x, clientY: r.top + y }));
    const T = (n, x, y, kind = 'stylus') => { const t = new Touch({ identifier: 1, target: b, clientX: r.left + x, clientY: r.top + y, force: .5 }); Object.defineProperty(t, 'touchType', { value: kind }); const e = new TouchEvent(n, { bubbles: true, cancelable: true, changedTouches: [t], touches: n === 'touchend' ? [] : [t] }); Object.defineProperty(e, 'changedTouches', { value: [t] }); b.dispatchEvent(e); return e.defaultPrevented; };
    const go = (x, y, lost) => { const pt = (p, t, i) => { if (!lost.includes(p)) P(p, x + i, y + i * 3); if (t && !T(t, x + i, y + i * 3) && t !== 'touchend') out.prevented = false; }; pt('pointerdown', 'touchstart', 0); for (let i = 1; i < 8; i++) pt('pointermove', 'touchmove', i); pt('pointerup', 'touchend', 8); };
    const all = ['pointerdown', 'pointermove', 'pointerup']; for (let i = 0; i < 8; i++) go(100 + i * 30, 100, i % 2 ? all : []); out.half = strokes();
    go(100, 200, ['pointerup']); go(130, 200, []); go(160, 200, ['pointerdown']); go(190, 200, []); out.ends = strokes() - out.half;
    T('touchstart', 100, 300); T('touchend', 100, 300); out.dot = strokes() - out.half - out.ends; out.finger = T('touchstart', 300, 300, 'direct');
    __nb.Ink.setTool('select'); out.select = T('touchstart', 400, 300); T('touchend', 400, 300); return out; });
  assert.deepEqual(n, { prevented: true, half: 8, ends: 4, dot: 1, finger: false, select: false }); await g.shot('pencil');
});
T('writing quickly over a shape is ink, not its text box', async g => {
  await g.newPage_(); await g.evaluate(() => { const b = [...__nb.state.blocks.values()].find(x => x.ink); b.ink.shapes.push({ id: 'z', t: 'rect', x: 80, y: 80, w: 200, h: 100, c: '#1B2430', sw: 2 }); const x = document.querySelector('.blk-page .drawbox'), r = x.getBoundingClientRect(), P = (n, a, c) => x.dispatchEvent(new PointerEvent(n, { bubbles: true, cancelable: true, pointerId: 5, pointerType: 'pen', pressure: .5, button: n === 'pointermove' ? -1 : 0, buttons: n === 'pointerup' ? 0 : 1, clientX: r.left + a, clientY: r.top + c }));
    for (let k = 0; k < 4; k++) { P('pointerdown', 150 + k * 4, 110); for (let i = 1; i < 9; i++) P('pointermove', 150 + k * 4, 110 + i * 3); P('pointerup', 150 + k * 4, 135); } });
  assert.equal((await g.ink()).s.length, 4); assert.equal(await g.locator('.dlabel-wrap').count(), 0);
});
T('a full page stays quick', async g => {
  await g.newPage_(); await g.evaluate(() => { const b = [...__nb.state.blocks.values()].find(x => x.ink); for (let i = 0; i < 2000; i++) { const p = [], x = 60 + (i % 50) * 14, y = 60 + Math.floor(i / 50) * 24; for (let j = 0; j < 20; j++) p.push(x + j / 2, y + 6 * Math.sin(j), 50); b.ink.strokes.push({ t: 'pen', c: '#1B2430', w: 2.4, q: 4, p }); } });
  await g.tool('erase'); await g.tool('erase'); await g.locator('.rubpop [data-rm="part"]').click(); await g.mouse.click(5, 400); const t = Date.now(); await g.draw([[60, 60], [700, 500]], { steps: 40 }); assert(Date.now() - t < 4000, (Date.now() - t) + ' ms'); assert((await g.ink()).s.length > 1900);
});

T('20,000 strokes: no wait for the pen while the page is drawn, saved by parts, and back after a reload', async g => {
  await g.newPage_(); const N = 20000, S = () => g.evaluate(() => [...__nb.state.blocks.values()].find(x => x.ink).ink.strokes.map(s => s.z || s.p.join())), saved = () => g.waitForFunction(() => document.getElementById('saveState').textContent === 'Saved', null, { timeout: 20000 });
  await g.evaluate(N => { const b = [...__nb.state.blocks.values()].find(x => x.ink); for (let i = 0; i < N; i++) { const p = [], x = 20 + (i * 37) % 800, y = 20 + (i * 91) % 1050; for (let j = 0; j < 8; j++) p.push(x + j * 2, y + (i + j) % 7, 50); b.ink.strokes.push({ t: 'pen', c: '#1B2430', w: 2.4, q: 4, p }); } }, N);
  await g.draw([[100, 100], [300, 110]]); await g.wait(2200); await saved(); await g.reload(); await g.waitForFunction(() => { const b = document.querySelector('.blk-page .drawbox'); return b && b._job; });
  const pen = await g.evaluate(() => { const b = document.querySelector('.blk-page .drawbox'), r = b.getBoundingClientRect(), t = performance.now(), ev = (n, x) => b.dispatchEvent(new PointerEvent(n, { bubbles: true, cancelable: true, pointerId: 1, pointerType: 'pen', pressure: 0.5, buttons: n === 'pointerup' ? 0 : 1, clientX: r.left + x, clientY: r.top + 300 })); b.setPointerCapture = () => {};
    ev('pointerdown', 100); for (let x = 104; x < 200; x += 4) ev('pointermove', x); ev('pointerup', 200); return { ms: performance.now() - t, drawing: !!b._job }; }); assert(pen.drawing, 'the page was already drawn'); assert(pen.ms < 60, pen.ms + ' ms');
  await g.waitForFunction(() => !document.querySelector('.blk-page .drawbox')._job); assert.equal((await S()).length, N + 2); await g.wait(2000); await saved(); const at = () => g.evaluate(() => new Promise(ok => { const r = indexedDB.open('lecture-notebook'); r.onsuccess = () => { const q = r.result.transaction('docs').objectStore('docs').getAll(); q.onsuccess = () => ok(q.result.filter(d => d.b && d.strokes).sort((a, b) => a.i - b.i).map(d => d.rv)); }; }));
  const before = await at(), z0 = await S(); await g.tool('erase'); await g.draw([[200, 200], [204, 204]]); const z1 = await S(); assert(z1.length < z0.length); await g.wait(2200); await saved(); const after = await at(), n = after.filter((v, i) => v !== before[i]).length; assert.equal(after.length, before.length); assert(n > 0 && n <= z0.length - z1.length, n + ' of ' + after.length + ' parts written');
  await g.reload(); await g.waitForSelector(g.page_); await g.wait(600); assert.deepEqual(await S(), z1); await g.draw([[200, 200], [204, 204]]); await g.keyboard.press('Control+z'); assert.deepEqual(await S(), z1); // (nothing lost, nothing out of place)
});
T('a full page scrolled away and back: the same picture; lifting the pen does not change a stroke', async g => {
  await g.newPage_(); await g.evaluate(() => { const b = [...__nb.state.blocks.values()].find(x => x.ink); for (let i = 0; i < 1600; i++) { const p = [], x = 20 + (i * 37) % 800, y = 20 + (i * 91) % 1050; for (let j = 0; j < 8; j++) p.push(x + j * 2, y + (i + j) % 7, 50); b.ink.strokes.push({ t: 'pen', c: '#1B2430', w: 2.4, q: 4, p }); } });
  await g.draw([[100, 100], [300, 110]]); await g.waitForFunction(() => { const b = document.querySelector('.blk-page .drawbox'); return !b._job && b._cache; });
  const r = await g.evaluate(async () => { const box = document.querySelector('.blk-page .drawbox'), cv = box.querySelector('canvas'), id = box.dataset.ink, c = __nb.Ink.ctl[id], wait = ms => new Promise(f => setTimeout(f, ms)), px = () => { const t = document.createElement('canvas'); t.width = cv.width; t.height = cv.height; const x = t.getContext('2d'); x.drawImage(cv, 0, 0); return x.getImageData(0, 0, t.width, t.height).data; };
    await wait(100); const a = px(); box._vis = false; c.repaint(); const off = cv.width; await wait(600); box._vis = true; box._stale = false; c.repaint(); for (let i = 0; i < 100 && (box._job || cv.width < 2); i++) await wait(20); const b = px(); let d = 0; for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > 2) d++;
    // a quick loop with few samples, as from a trackpad, then a slow shaky line: what is on the page before and after the pen lifts
    const R = box.getBoundingClientRect(), ev = (n, x, y) => box.dispatchEvent(new PointerEvent(n, { bubbles: true, cancelable: true, pointerId: 1, pointerType: 'mouse', buttons: n === 'pointerup' ? 0 : 1, clientX: R.left + x, clientY: R.top + y })), all = () => { const t = document.createElement('canvas'); t.width = cv.width; t.height = cv.height; const x = t.getContext('2d'); x.drawImage(cv, 0, 0); const l = box._live, m = l && l._r && new DOMMatrix(getComputedStyle(l).transform); if (m) { const q = cv.width / cv.clientWidth; x.drawImage(l, m.e * q, m.f * q); } return x.getImageData(0, 0, t.width, t.height).data; }; box.setPointerCapture = () => {};
    const b0 = __nb.state.blocks.get(id); b0.ink.strokes = []; c.repaint(); await wait(100); const moved = [];
    for (const pts of [[[100, 140], [130, 60], [260, 60], [280, 100], [240, 160], [190, 150], [190, 90], [260, 50], [340, 60], [350, 140], [380, 160]], Array.from({ length: 80 }, (_, i) => [100 + i * 1.5, 300 + (i * 7 % 3) / 2])]) {
      ev('pointerdown', ...pts[0]); for (const q of pts.slice(1)) ev('pointermove', ...q); await wait(60); const live = all(); ev('pointerup', ...pts[pts.length - 1]); await wait(100); const kept = all(); let n = 0; for (let i = 0; i < live.length; i += 4) if (Math.abs(live[i] - kept[i]) > 90) n++; moved.push(n); }
    return { off, d, moved, n: b0.ink.strokes.length }; });
  assert.equal(r.off, 1); assert.equal(r.d, 0, r.d + ' pixels differ'); assert.equal(r.n, 2); assert(r.moved.every(n => n < 12), JSON.stringify(r)); await g.shot('lift');
});

T('the shapes menu fits in five rows, nothing to scroll', async g => {
  await g.newPage_(); await g.click('#inkdocbar [data-ia=shapes]'); await g.shot('shapes'); const m = await g.evaluate(() => { const p = document.querySelector('.shpgrid'), r = p.getBoundingClientRect(); return { h: r.height, w: r.width, over: p.scrollHeight - p.clientHeight, end: innerHeight - r.bottom, n: p.children.length }; }); assert(m.h < 160 && m.w < 300 && m.over <= 0 && m.end > 0, JSON.stringify(m));
  await g.click('.shpgrid [data-shp=cube]'); await g.draw([[200, 200], [320, 300]]); assert.equal((await g.ink()).h[0].t, 'cube');
});

T('the ⋯ menu: small, with pictures; clear the page and undo', async g => {
  await g.newPage_(); await g.draw([[100, 100], [300, 110]]); await g.draw([[100, 200], [300, 210]]); const more = () => g.click('#inkdocbar [data-pa=more]'); await more(); await g.shot('more'); const m = await g.evaluate(() => { const p = document.querySelector('.inkmore'), r = p.getBoundingClientRect(); return { h: r.height, w: r.width, over: p.scrollHeight - p.clientHeight, wide: [...p.querySelectorAll('.imt')].filter(x => x.offsetParent && x.scrollWidth > x.clientWidth).map(x => x.textContent) }; }); assert(m.h < 130 && m.w < 240 && m.over <= 0 && !m.wide.length, JSON.stringify(m));
  await g.click('.inkmore [data-pa=clear]'); assert.equal((await g.ink()).s.length, 0); await g.locator('.toast button').last().click(); await g.wait(); assert.equal((await g.ink()).s.length, 2);
  await more(); await g.click('.inkmore label:has([value=grid])'); await g.wait(); assert.equal(await g.evaluate(() => [...__nb.state.blocks.values()].find(x => x.ink).ink.bg), 'grid'); await more(); const on = () => g.evaluate(() => __nb.Ink.penOnly), p0 = await on(); await g.click('.inkmore label:has([data-ia=penonly])'); assert.equal(await on(), !p0);
});
T('handwritten notes have one scroll, also with a panel, zoomed or full screen; zooming keeps the place under the pointer', async g => {
  await g.newPage_(); const all = () => g.evaluate(() => { const S = document.getElementById('scroll'), o = [...S.querySelectorAll('*')].filter(e => e.offsetParent && /auto|scroll/.test(getComputedStyle(e).overflow) && (e.scrollHeight > e.clientHeight + 1 || e.scrollWidth > e.clientWidth + 1)); return { inner: o.map(e => e.id || e.className), side: S.scrollWidth - S.clientWidth }; }), pg = () => g.evaluate(() => { const r = document.querySelector('.blk-page').getBoundingClientRect(); return [r.left, r.top, r.width]; });
  const one = async (what, side) => { const r = await all(); assert.deepEqual(r.inner, [], what); assert(side ? r.side > 0 : r.side <= 0, what + ' ' + r.side); };
  await one('plain'); await g.mouse.move(420, 100); await g.mouse.wheel(0, 120); await g.wait(); assert(await g.evaluate(() => document.getElementById('scroll').scrollTop > 60), 'the wheel beside the page'); await g.click('#readBtn'); await g.wait(400); await one('a panel'); await g.click('#readBtn'); await g.wait(400);
  await g.mouse.move(800, 400); const a = await pg(); await g.keyboard.down('Control'); await g.mouse.wheel(0, -60); await g.wait(); await g.mouse.wheel(0, -60); await g.keyboard.up('Control'); await g.wait(); const b = await pg(), k = b[2] / a[2]; assert(k > 1.3, 'zoomed ' + k); await one('zoomed', b[2] > 1100); assert(Math.abs((400 - b[1]) - (400 - a[1]) * k) < 3, 'the same place ' + JSON.stringify([a, b])); await g.shot('zoomed');
  await g.click('#inkdocbar [data-pa=more]'); await g.click('#inkdocbar [data-pa=zfit]'); await g.wait(); await g.click('#inkdocbar [data-pa=full]'); await g.wait(500); await one('full screen');
});
T('Convert to typed notes: three pictures, one button; the choice is kept and sent', async g => {
  await g.newPage_(); await g.draw([[100, 100], [300, 110]]); await g.evaluate(() => { const use = window.claude.use; window.__asked = []; window.claude.use = async n => n === 'sample' ? async q => { window.__asked.push(q); return { text: '{"blocks":[{"type":"p","text":"Typed"}]}' }; } : use(n); });
  const open = async () => { await g.click('#inkdocbar [data-pa=more]'); await g.click('.inkmore [data-pa=convert]'); await g.waitForSelector('.cvask'); }, done = async () => { await g.locator('.toast').filter({ hasText: 'Typed version' }).waitFor(); await g.evaluate(() => document.querySelectorAll('.toast').forEach(t => t.remove())); }, count = () => g.evaluate(() => [...__nb.state.docs.values()].filter(d => !d.trashed).length);
  await open(); await g.shot('convert'); const m = await g.evaluate(() => { const r = document.querySelector('.cvask').getBoundingClientRect(); return { h: r.height, w: r.width, wide: [...document.querySelectorAll('.cvask .imt')].filter(x => x.scrollWidth > x.clientWidth).length }; }); assert(m.h < 190 && m.w <= 300 && !m.wide, JSON.stringify(m));
  await g.keyboard.press('Escape'); assert.equal(await g.locator('.cvask').count(), 0, 'Esc'); await open(); await g.mouse.click(8, 500); assert.equal(await g.locator('.cvask').count(), 0, 'a click beside it'); const n = await count();
  await open(); await g.click('.cvask label:has([value=exact])'); await g.click('.cvask [data-cv=go]'); await done(); assert.equal(await count(), n + 1); assert(await g.evaluate(() => /into typed notes/.test(window.__asked[0])));
  const again = async both => { await open(); assert(await g.locator('.cvask [value=exact]').isChecked(), 'kept'); await g.shot('convert-again'); if (both) await g.click('.cvask .cvold'); await g.click('.cvask [data-cv=go]'); await done(); return await count(); };
  assert.equal(await again(false), n + 1, 'replaced'); assert.equal(await again(true), n + 2, 'both kept');
});
T('an area comment opens again: its mark with the pen in hand, or a tap inside it', async g => {
  await g.newPage_(); await g.draw([[100, 100], [300, 110]]); await g.tool('cbox'); await g.draw([[80, 70], [330, 140]]); const box = () => g.locator('.cmt.sel textarea:visible').first(); await box().waitFor(); await box().fill('Why?'); await g.locator('.cmt.sel [data-c=save]:visible').first().click(); await g.wait();
  const open = () => g.evaluate(() => !!__nb.state.activeCmt && [...document.querySelectorAll('.cmt.sel')].some(c => c.getBoundingClientRect().height > 0)), at = async (x, y) => { const b = await g.locator(g.page_).first().boundingBox(); await g.mouse.click(b.x + x, b.y + y); await g.wait(); }, away = async () => { await g.evaluate(() => { __nb.Ink.setTool('cbox'); }); await at(500, 400); assert.equal(await open(), false, 'closed'); };
  await away(); await at(200, 125); assert(await open(), 'a tap inside'); await g.shot('area-open'); await away(); await g.tool('select'); await at(300, 80); assert(await open(), 'a tap with the arrow'); await away();
  await g.tool('pen'); const n = (await g.ink()).s.length; await g.click('.cbk'); await g.wait(); assert(await open(), 'its mark'); assert.equal((await g.ink()).s.length, n, 'no ink'); await g.click('.cbk'); await g.wait(); assert.equal(await open(), false, 'its mark again');
  await at(200, 125); assert.equal(await open(), false); assert.equal((await g.ink()).s.length, n + 1, 'the pen still writes there');
  await g.click('#inkdocbar [data-pa=full]'); await g.wait(400); await g.click('#inkdocbar [data-pa=more]'); await g.click('.inkmore [data-pa=cmts]'); await g.wait(); await g.click('.cbk'); await g.wait(); assert(await open(), 'comments were hidden'); await g.shot('area-full');
});
T('an area comment stays around what it is about: moved, grown, shrunk over other ink, after a reload, only a part moved; undo puts it back', async g => {
  await g.newPage_(); await g.draw([[100, 100], [200, 110]]); await g.draw([[100, 140], [200, 150]]); await g.tool('cbox'); await g.draw([[80, 70], [230, 180]]); const box = g.locator('.cmt.sel textarea:visible').first(); await box.waitFor(); await box.fill('Why?'); await g.locator('.cmt.sel [data-c=save]:visible').first().click(); await g.wait();
  const area = () => g.evaluate(() => { const b = [...__nb.state.blocks.values()].find(x => x.ink), c = b.comments[0].region, d = document.querySelector('.cbox').getBoundingClientRect(), p = document.querySelector('.blk-page .drawbox').getBoundingClientRect(), k = p.width / b.ink.w; return { ...c, off: Math.abs((d.left - p.left) / k - c.x) + Math.abs((d.top - p.top) / k - c.y) }; }), k = await g.evaluate(() => document.querySelector('.blk-page .drawbox').getBoundingClientRect().width / [...__nb.state.blocks.values()].find(x => x.ink).ink.w), near = (a, b, m) => assert(Math.abs(a - b) < 8, m + ' ' + a + ' ' + b);
  const a0 = await area(); await g.tool('select'); await g.draw([[60, 60], [250, 200]]); await g.draw([[150, 125], [350, 225]]); await g.wait(); const a1 = await area(); near(a1.x - a0.x, 200 / k, 'right'); near(a1.y - a0.y, 100 / k, 'down'); assert(a1.off < 6, 'drawn there ' + a1.off); await g.shot('area-moved');
  await g.locator(g.page_).first().press('ArrowRight'); await g.wait(); near((await area()).x - a1.x, 2, 'nudged'); await g.keyboard.press('Control+z'); await g.keyboard.press('Control+z'); await g.wait(400); const a2 = await area(); assert.equal(a2.x, a0.x, 'undo'); assert.equal(a2.y, a0.y); assert(a2.off < 6, 'undo drawn ' + a2.off); await g.keyboard.press('Control+Shift+z'); await g.wait(400); assert.equal((await area()).x, a1.x, 'redo'); await g.keyboard.press('Control+z'); await g.wait(400);
  await g.keyboard.press('Escape'); await g.tool('select'); await g.draw([[60, 60], [250, 200]]); const h = await g.evaluate(() => { const c = Object.values(__nb.Ink.ctl).find(c => c.sel.size), b = [...__nb.state.blocks.values()].find(x => x.ink), q = __nb.Ink.groupBox(c, b.ink); return [q.x + q.w, q.y + q.h]; }); await g.draw([[h[0] * k, h[1] * k], [h[0] * k + 100, h[1] * k + 50]]); await g.wait(); const a3 = await area(); assert(a3.w > a0.w * 1.3, 'grew ' + a3.w + ' from ' + a0.w); await g.keyboard.press('Control+z'); await g.wait(400);
  // smaller, onto other writing, then away from it: the other writing is not part of the comment
  const pick = async (from, to) => { await g.locator(g.page_).first().press('Escape'); await g.tool('select'); await g.draw([from, to]); }, hold = async m => { const v = await g.evaluate(() => { const b = [...__nb.state.blocks.values()].find(x => x.ink), r = b.comments[0].region, q = b.ink.strokes.slice(-2).map(s => __nb.Ink.bboxOf(s, b.ink)); return { r, q, all: q.every(q => q.x >= r.x && q.y >= r.y && q.x + q.w <= r.x + r.w && q.y + q.h <= r.y + r.h) }; }); assert(v.all, m + JSON.stringify(v)); return v.r; };
  await g.locator(g.page_).first().press('Escape'); await g.tool('pen'); await g.draw([[380, 380], [440, 400]]); await g.evaluate(() => { const b = [...__nb.state.blocks.values()].find(x => x.ink), x = __nb.Ink.ix(b.ink), s = b.ink.strokes[2]; x.remove(s); x.insert(0, s); });
  await pick([60, 60], [250, 200]); await g.draw([[h[0] * k, h[1] * k], [h[0] * k - 50, h[1] * k - 25]]); await g.wait(); const small = await hold('shrunk'); assert(small.w < a0.w, 'smaller'); const c = await g.evaluate(() => { const c = Object.values(__nb.Ink.ctl).find(c => c.sel.size), b = [...__nb.state.blocks.values()].find(x => x.ink), q = __nb.Ink.groupBox(c, b.ink); return [q.x + q.w / 2, q.y + q.h / 2]; }), at = [c[0] * k, c[1] * k];
  await g.draw([at, [410, 390]]); await g.wait(); await hold('onto other ink'); await g.waitForFunction(() => document.getElementById('saveState').textContent === 'Saved', null, { timeout: 9000 }); await g.reload(); await g.waitForSelector('.cbox'); await g.wait(500);
  await pick([330, 350], [500, 440]); await g.locator(g.page_).first().press('Escape'); const one = await g.evaluate(() => { const b = [...__nb.state.blocks.values()].find(x => x.ink), q = __nb.Ink.bboxOf(b.ink.strokes[1], b.ink); return [q.x + q.w * .5, q.y + q.h * .5, q.x + q.w, q.y + q.h]; }), p = [one[0] * k, one[1] * k];
  await g.draw([p, [p[0] + 150, p[1] + 120]]); await g.wait(); const r = await hold('one of two moved, after a reload'); assert(r.w > small.w + 100, 'reaches to it ' + JSON.stringify([small, r])); await g.shot('area-part'); assert.equal(await g.evaluate(() => [...__nb.state.blocks.values()].find(x => x.ink).comments[0].of.length), 2);
});
T('an area comment left empty is not there after a reload; on a phone the tools are big enough for a finger', async g => {
  await g.newPage_(); await g.draw([[100, 100], [200, 110]]); await g.tool('cbox'); await g.draw([[80, 80], [260, 160]]); await g.waitForSelector('.cbox'); await g.wait(1500); await g.reload(); await g.waitForSelector(g.page_); await g.wait(600); assert.equal(await g.locator('.cbox').count(), 0); assert.equal((await g.ink()).s.length, 1);
  const b = g.context().browser(), c = await b.newContext({ viewport: { width: 390, height: 760 }, hasTouch: true, isMobile: true }), p = kit(await c.newPage()); await p.goto(g.url()); await p.wait(800); await p.click('#sideBtn'); await p.wait(400); await p.newPage_();
  const small = await p.evaluate(() => [...document.querySelectorAll('#inkdocbar .inkbar .ib')].filter(x => x.offsetWidth && !x.closest('.inkmore') && (x.offsetWidth < 34 || x.offsetHeight < 34)).map(x => x.title + ' ' + x.offsetWidth + 'x' + x.offsetHeight)); await p.shot('phone-tools'); assert.deepEqual(small, []);
  assert(await p.evaluate(() => { const q = document.getElementById('inkdocbar'); return q.offsetHeight < 95 && document.documentElement.scrollWidth <= 390; }), 'two rows, nothing off the side'); await c.close();
});
T('an area comment goes when it is cancelled, left empty, or what it was about is erased', async g => {
  await g.newPage_(); const n = () => g.evaluate(() => [([...__nb.state.blocks.values()].find(x => x.ink).comments || []).length, document.querySelectorAll('.drawbox .cbox').length]), box = () => g.locator('.cmt.sel textarea:visible').first(), area = async y => { await g.tool('cbox'); await g.draw([[80, y], [330, y + 70]]); await box().waitFor(); };
  await g.draw([[100, 100], [300, 110]]); await g.draw([[100, 550], [300, 560]]); await area(70); assert.deepEqual(await n(), [1, 1]); await g.locator('.cmt.sel [data-c=cancel]:visible').first().click(); await g.wait(); assert.deepEqual(await n(), [0, 0], 'Cancel');
  await area(70); await box().press('Escape'); await g.wait(); assert.deepEqual(await n(), [0, 0], 'Esc'); await area(70); await area(520); assert.deepEqual(await n(), [1, 1], 'left empty'); await box().fill('Why?'); await g.locator('.cmt.sel [data-c=save]:visible').first().click(); await g.wait(); assert.deepEqual(await n(), [1, 1]);
  await g.tool('erase'); await g.draw([[200, 90], [200, 120]]); assert.deepEqual(await n(), [1, 1], 'another stroke'); await g.draw([[200, 540], [200, 570]]); assert.equal((await g.ink()).s.length, 0); assert.deepEqual(await n(), [0, 0], 'erased'); await g.keyboard.press('Control+z'); await g.wait(); assert.deepEqual(await n(), [1, 1], 'undo'); await g.keyboard.press('Control+Shift+z'); await g.wait(); assert.deepEqual(await n(), [0, 0], 'redo');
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
