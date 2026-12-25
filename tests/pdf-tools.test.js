// PDF-OS over a reading: run with `node tests/pdf-tools.test.js` (needs Playwright and the folder pdfos/; without the folder only the first check runs).
const { chromium } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
const ROOT = path.join(__dirname, '..'), HAS = fs.existsSync(path.join(ROOT, 'pdfos/app.js')), SHOTS = process.env.SHOTS || '';
function pdf(pages, W = 612, H = 792) {
  const o = [], n = pages.length, kid = i => 4 + i * 2;
  o.push('<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Count ' + n + ' /Kids [' + pages.map((_, i) => kid(i) + ' 0 R').join(' ') + '] >>', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  pages.forEach((t, i) => { const c = 'BT /F1 24 Tf 60 700 Td (' + t + ') Tj ET'; o.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + W + ' ' + H + '] /Resources << /Font << /F1 3 0 R >> >> /Contents ' + (kid(i) + 1) + ' 0 R >>', '<< /Length ' + c.length + ' >>\nstream\n' + c + '\nendstream'); });
  let s = '%PDF-1.4\n'; const at = o.map((x, i) => { const a = s.length; s += (i + 1) + ' 0 obj\n' + x + '\nendobj\n'; return a; }), xr = s.length;
  s += 'xref\n0 ' + (o.length + 1) + '\n0000000000 65535 f \n' + at.map(a => String(a).padStart(10, '0') + ' 00000 n \n').join('') + 'trailer << /Size ' + (o.length + 1) + ' /Root 1 0 R >>\nstartxref\n' + xr + '\n%%EOF'; return Buffer.from(s, 'latin1');
}
const T = { html: 'text/html', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', wasm: 'application/wasm', json: 'application/json', woff2: 'font/woff2' }; let hide = false;
const srv = http.createServer((q, r) => { let p = path.join(ROOT, decodeURIComponent(q.url.split('?')[0])); if (p.endsWith(path.sep)) p += 'index.html'; if ((hide && p.includes('/pdfos/')) || !p.startsWith(ROOT) || !fs.existsSync(p)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': T[path.extname(p).slice(1)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(r); });
(async () => {
  await new Promise(r => srv.listen(0, r)); const b = await chromium.launch(), url = 'http://localhost:' + srv.address().port + '/'; const ok = (n) => console.log('ok', n);
  const page = async () => { const c = await b.newContext({ viewport: { width: 1360, height: 850 }, acceptDownloads: true }); await c.addInitScript(() => localStorage.setItem('nb.web.welcomed', '1')); await c.route(/fonts\.(googleapis|gstatic)/, r => r.abort()); const g = await c.newPage(); g.setDefaultTimeout(12000); g.errs = []; if (process.env.LOG) g.on("console", m => console.log("  ", m.text().slice(0, 300))); g.on('pageerror', e => g.errs.push(String(e.stack || e).slice(0, 400)));
    await g.goto(url); await g.waitForFunction(() => window.__nb && __nb.state && __nb.state.docId && __nb.Panel);
    await g.evaluate(async a => { await __nb.Panel.addPdf([new File([new Uint8Array(a)], 'Week 3.pdf', { type: 'application/pdf' })]); }, [...pdf(['First page alpha', 'Second page beta', 'Third page gamma'])]);
    await g.waitForFunction(() => { const R = __nb.Panel.reader; return R && R.docId && R.pdf; }, null, { timeout: 30000 }); return g; };
  const menu = async (g) => { await g.locator('[data-rd="more"]').first().click(); return g.getByText('Edit the PDF in PDF-OS…'); };
  const list = (g) => g.evaluate(() => __nb.Panel.readings.map(r => ({ title: r.title, ann: r.ann || null, asset: r.asset, pages: r.pages })));
  const words = (g) => g.evaluate(async () => { const R = __nb.Panel.reader, out = []; for (let i = 0; i < R.pdf.numPages; i++) out.push((await __nb.Panel.pageText(i)).raw.trim()); return out; });
  const openTools = async (g) => { await (await menu(g)).click(); await g.waitForSelector('.ptools'); await g.waitForFunction(() => !document.querySelector('.ptwait'), null, { timeout: 90000 }); return g.frameLocator('.ptools iframe'); };
  try {
    hide = true; let g = await page(); assert.equal(await (await menu(g)).count(), 0); await g.context().close(); hide = false; ok('no PDF-OS folder: no menu entry');
    if (!HAS) return;
    g = await page(); const first = (await list(g))[0];
    let f = await openTools(g); if (SHOTS) await g.screenshot({ path: SHOTS + '/pdfos.png' }); ok('opens with the reading in it');
    await g.click('[data-pt="leave"]'); await g.waitForSelector('.ptools', { state: 'detached' }); let L = await list(g); assert.equal(L.length, 1); assert.equal(L[0].asset, first.asset); ok('save with nothing changed keeps one reading');
    await g.waitForFunction(() => { const R = __nb.Panel.reader; return R && R.docId && R.pdf; });

    // a change on the page itself: goes back into the same reading, the original file kept
    const cmd = async (w, q) => { await w.getByText('Find any tool').click(); await w.locator('#palq').fill(q); await w.locator('#palq').press('Enter'); };
    f = await openTools(g); await cmd(f, 'page numbers'); await g.waitForTimeout(1500); if (SHOTS) await g.screenshot({ path: SHOTS + '/numbers.png' });
    const go = f.locator('dialog[open] .btn.go, dialog[open] button[type=submit], #insp .btn.go').first(); if (await go.count()) { await go.click(); await g.waitForTimeout(2500); }
    await g.click('[data-pt="leave"]'); await g.waitForSelector('.ptools', { state: 'detached', timeout: 30000 }); await g.waitForFunction(() => { const R = __nb.Panel.reader; return R && R.docId && R.pdf; });
    L = await list(g); assert.equal(L.length, 1); assert.ok(L[0].ann, 'a marked copy'); assert.equal(L[0].asset, first.asset); const w1 = await words(g); assert.ok(/First page alpha/.test(w1[0]) && w1[0] !== 'First page alpha', JSON.stringify(w1)); ok('page numbers land in the reading: ' + JSON.stringify(w1));

    // pages removed: a new reading, the first one untouched
    f = await openTools(g); await f.locator('#modes').getByText('Pages', { exact: true }).click(); await g.waitForTimeout(1500); if (SHOTS) await g.screenshot({ path: SHOTS + '/pages.png' });
    await f.locator('.card').first().click(); await f.locator('[data-do="pdel"]').first().click(); await g.waitForTimeout(2000); const yes = f.locator('dialog[open] .btn.go, dialog[open] .btn.cut').first(); if (await yes.count()) { await yes.click(); await g.waitForTimeout(1500); }
    await g.click('[data-pt="leave"]'); await g.waitForSelector('.ptools', { state: 'detached', timeout: 30000 }); await g.waitForFunction(() => { const R = __nb.Panel.reader; return R && R.docId && R.pdf && /edited/.test(R.title); }, null, { timeout: 20000 });
    L = await list(g); assert.equal(L.length, 2); assert.equal(L[0].pages, 3); const w2 = await words(g); assert.equal(w2.length, 2); ok('a removed page makes a new reading');

    f = await openTools(g); const [dl] = await Promise.all([g.waitForEvent('download', { timeout: 20000 }), g.click('[data-pt="copy"]')]); assert.ok(/\.pdf$/.test(dl.suggestedFilename())); await g.click('[data-pt="close"]'); assert.equal(await g.locator('.ptools').count(), 0); ok('download a copy, leave without saving');
    assert.deepEqual(g.errs, []); ok('no page errors');
  } catch (e) { console.error('FAILED', e); if (SHOTS) for (const c of b.contexts()) for (const p of c.pages()) await p.screenshot({ path: SHOTS + '/fail.png' }).catch(() => {}); process.exitCode = 1; } finally { await b.close(); srv.close(); }
})();
