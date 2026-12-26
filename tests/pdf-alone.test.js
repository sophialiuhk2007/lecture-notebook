// js/pdf.js on its own page, without js/app.js: node tests/pdf-alone.test.js (needs Playwright). SHOTS=folder keeps pictures.
const { chromium } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
const ROOT = path.join(__dirname, '..'), TYPES = { html: 'text/html', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', wasm: 'application/wasm', png: 'image/png', woff2: 'font/woff2' };
// one page with one line of text
const pdf = () => { const o = ['<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Kids[3 0 R]/Count 1>>', '<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Contents 4 0 R/Resources<</Font<</F 5 0 R>>>>>>'], s = 'BT /F 20 Tf 60 690 Td (Slutsky lets us replace sigma by an estimate.) Tj ET'; o.push('<</Length ' + s.length + '>>stream\n' + s + '\nendstream', '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>');
  let t = '%PDF-1.4\n'; const at = o.map((x, i) => { const p = t.length; t += (i + 1) + ' 0 obj' + x + 'endobj\n'; return p; }); const x = t.length; return Buffer.from(t + 'xref\n0 6\n0000000000 65535 f \n' + at.map(p => String(p).padStart(10, '0') + ' 00000 n \n').join('') + 'trailer<</Size 6/Root 1 0 R>>\nstartxref\n' + x + '\n%%EOF'); };
(async () => {
  const srv = await new Promise(ok => { const s = http.createServer((q, r) => { const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0])); if (!f.startsWith(ROOT)) { r.writeHead(404); r.end(); return; } fs.readFile(f, (e, d) => { r.writeHead(e ? 404 : 200, { 'content-type': TYPES[path.extname(f).slice(1)] || 'application/octet-stream' }); r.end(e ? '' : d); }); }).listen(0, () => ok(s)); });
  const br = await chromium.launch(); let bad = 0;
  try {
    const g = await br.newPage({ viewport: { width: 1200, height: 800 } }); g.setDefaultTimeout(8000); const errs = []; g.on('pageerror', e => errs.push(String(e.stack || e).slice(0, 400)));
    await g.addInitScript(() => { localStorage['nb.web.welcomed'] = '1'; localStorage['nb.web.anthropicKey'] = 'sk-ant-test'; });
    await g.route(/api\.anthropic\.com/, r => { if (!/messages/.test(r.request().url())) return r.fulfill({ json: { data: [] } }); g.asked = (g.asked || "") + r.request().postData(); /* (the chat's title is asked for too, in either order) */ r.fulfill({ contentType: 'text/event-stream', body: 'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"Because $\\\\hat\\\\sigma \\\\to \\\\sigma$."}}\n\ndata: {"type":"message_delta","delta":{"stop_reason":"end_turn"}}\n\n' }); });
    const ready = () => g.waitForFunction(() => { const R = window.pdfAlone && pdfAlone.Panel.reader; return R && R.docId && R.pgOk && R.pdf; }, null, { timeout: 20000 });
    const at = (x, y) => g.evaluate(([x, y]) => { const r = pdfAlone.Panel.epScreenRect(pdfAlone.Panel.reader, 0, { origin: { x, y }, size: { width: 1, height: 1 } }); return [r.left, r.top]; }, [x, y]);
    await g.goto('http://localhost:' + srv.address().port + '/tests/pdf-alone.html'); await g.waitForSelector('#addPdf'); assert.strictEqual(await g.evaluate(() => typeof window.NB), 'undefined', 'the notebook is not on this page');
    const [ch] = await Promise.all([g.waitForEvent('filechooser'), g.click('#addPdf')]); await ch.setFiles({ name: 'Slides.pdf', mimeType: 'application/pdf', buffer: pdf() }); await ready();
    const drag = async (x0 = 62, x1 = 300) => { const a = await at(x0, 96), b = await at(x1, 96); await g.mouse.move(...a); await g.mouse.down(); await g.mouse.move((a[0] + b[0]) / 2, a[1], { steps: 4 }); await g.mouse.move(...b, { steps: 4 }); await g.mouse.up(); }; await drag();
    await g.click('.pdfbub [data-pb=explain]'); await g.waitForFunction(() => document.querySelector('.pcmt .katex')); assert.match(g.asked, /Slutsky lets us/); await g.keyboard.press('Escape'); await drag(330, 440); await g.click('.pdfbub [data-pb=hl]');
    if (process.env.SHOTS) await g.screenshot({ path: path.join(process.env.SHOTS, 'alone.png') });
    await g.waitForFunction(() => { const R = pdfAlone.Panel.reader; return !R.dirty && !R.saving && R.r.ann; }, null, { timeout: 15000 }); await g.reload(); await ready(); // (it opens the PDF you had open)
   
    await g.click('.epin'); await g.waitForSelector('.pcmt .katex'); await g.click('.epin'); const p = await at(400, 96); await g.mouse.click(...p); await g.waitForSelector('.pdfbub [data-pb=del]'); assert.deepStrictEqual(errs, []);
    console.log('ok   the PDF module without the notebook: add, mark, ask, and all of it is there after a reload');
  } catch (e) { bad = 1; console.log('FAIL ' + String(e.stack || e).split('\n').slice(0, 8).join('\n')); }
  await br.close(); srv.close(); process.exit(bad);
})();
