// Reading beside the notes: run with `node tests/reader.test.js` (needs Playwright; everything else is made here).
const { chromium } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
const ROOT = path.join(__dirname, '..'), SHOTS = process.env.SHOTS || '';

// ---- a small PDF writer: pages of { lines: [text], box: [x, y, w, h], rot, img: true (a picture and no words) }
function pdf(pages, W = 720, H = 405) {
  const o = []; const add = s => o.push(s); const n = pages.length, kid = i => 4 + i * 2;
  add('<< /Type /Catalog /Pages 2 0 R >>'); add('<< /Type /Pages /Count ' + n + ' /Kids [' + pages.map((_, i) => kid(i) + ' 0 R').join(' ') + '] >>'); add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  const img = 4 + n * 2; const esc = t => t.replace(/([()\\])/g, '\\$1');
  pages.forEach((p, i) => {
    let c = (p.lines || []).map((t, k) => 'BT /F1 ' + (k ? 18 : 28) + ' Tf 60 ' + (H - 60 - k * 40) + ' Td (' + esc(t) + ') Tj ET').join('\n'); if (p.box) c += '\n0.2 0.4 0.7 rg ' + p.box.join(' ') + ' re f'; if (p.img) c += '\nq ' + W + ' 0 0 ' + H + ' 0 0 cm /I Do Q';
    add('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + W + ' ' + H + ']' + (p.rot ? ' /Rotate ' + p.rot : '') + ' /Resources << /Font << /F1 3 0 R >>' + (p.img ? ' /XObject << /I ' + img + ' 0 R >>' : '') + ' >> /Contents ' + (kid(i) + 1) + ' 0 R >>');
    add('<< /Length ' + c.length + ' >>\nstream\n' + c + '\nendstream');
  });
  if (pages.some(p => p.img)) { const w = 64, h = 36; let d = ''; for (let i = 0; i < w * h; i++) d += (((i % w) >> 3) + ((i / w) >> 3)) % 2 ? 'e0' : '40'; add('<< /Type /XObject /Subtype /Image /Width ' + w + ' /Height ' + h + ' /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /ASCIIHexDecode /Length ' + (d.length + 1) + ' >>\nstream\n' + d + '>\nendstream'); }
  let s = '%PDF-1.4\n'; const at = o.map((x, i) => { const a = s.length; s += (i + 1) + ' 0 obj\n' + x + '\nendobj\n'; return a; }); const xr = s.length;
  s += 'xref\n0 ' + (o.length + 1) + '\n0000000000 65535 f \n' + at.map(a => String(a).padStart(10, '0') + ' 00000 n \n').join('') + 'trailer << /Size ' + (o.length + 1) + ' /Root 1 0 R >>\nstartxref\n' + xr + '\n%%EOF'; return Buffer.from(s, 'latin1');
}
const slide = i => ({ lines: ['Slide ' + i + ': Delta method', 'Slutsky lets us replace sigma by a consistent estimate.', 'It costs $5 for x_i * y_i on page ' + i + '.'], box: [440, 60, 200, 120] });
const F = {
  slides: { name: 'Week 3 slides.pdf', mimeType: 'application/pdf', buffer: pdf(Array.from({ length: 24 }, (_, i) => slide(i + 1))) },
  book: { name: 'Textbook.pdf', mimeType: 'application/pdf', buffer: pdf(Array.from({ length: 280 }, (_, i) => ({ lines: ['Chapter ' + (i + 1)].concat(Array.from({ length: 12 }, (_, k) => 'Line ' + (k + 1) + ' of page ' + (i + 1) + (i === 199 && k === 4 ? ' has the word heteroskedastic' : ''))) })), 612, 792) },
  rot: { name: 'Rotated.pdf', mimeType: 'application/pdf', buffer: pdf([Object.assign(slide(1), { rot: 90 }), slide(2)]) },
  scan: { name: 'Scan.pdf', mimeType: 'application/pdf', buffer: pdf([{ img: true }, { img: true }]) },
  bad: { name: 'Broken.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\nnot really a pdf') },
  pic: { name: 'Board.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAACgAAAAeCAIAAADRv8uKAAAAL0lEQVR42u3NMQEAMAgAIF3/OIYwiTkWwdMHCpDVExdeHBGLxWKxWCwWi8Vi8e4DfkUCnid/NlgAAAAASUVORK5CYII=', 'base64') }
};

const TYPES = { html: 'text/html', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', wasm: 'application/wasm', svg: 'image/svg+xml', png: 'image/png', woff2: 'font/woff2', json: 'application/json' };
const serve = () => new Promise(ok => { const s = http.createServer((q, r) => { let p = path.join(ROOT, decodeURIComponent(q.url.split('?')[0])); if (p.endsWith(path.sep)) p += 'index.html'; if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': TYPES[path.extname(p).slice(1)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(r); }).listen(0, () => ok(s)); });

(async () => {
  const srv = await serve(), url = 'http://localhost:' + srv.address().port + '/', br = await chromium.launch(); let failed = 0; const only = process.argv[2];
  const open = async (o = {}) => {
    const c = await br.newContext(Object.assign({ viewport: { width: 1360, height: 850 }, acceptDownloads: true }, o)); await c.addInitScript(() => { localStorage['nb.web.welcomed'] = '1'; });
    const g = await c.newPage(); g.setDefaultTimeout(8000); g.errs = []; g.on('pageerror', e => g.errs.push(String(e.stack || e).slice(0, 500))); await g.goto(url); await g.waitForFunction(() => window.__nb && __nb.state.docId && document.querySelector('#blocks .blk')); return g;
  };
  // the note to write in: a new typed one
  const note = async (g, course) => { await g.evaluate(c => __nb.newDoc(c), course === undefined ? 'Stats' : course); await g.waitForFunction(() => __nb.state.loadedDoc && __nb.state.order.length > 0); await g.waitForTimeout(200); return g.evaluate(() => __nb.state.docId); };
  // open, and the words of the page in view can be selected (the PDF engine reads them a moment after it paints the page; on a busy computer a drag before that selects nothing)
  const ready = g => g.waitForFunction(() => { const R = __nb.Panel.reader; if (!(R && R.docId && R.pgOk && R.pdf)) return false; const S = R.reg.getPlugin('selection').provides().forDocument(R.docId).getState(), G = S && S.geometry; return !!G && !!G[(R.page || 1) - 1]; }, null, { timeout: 20000 });
  const reading = async g => { if (await g.evaluate(() => document.getElementById('rpanel').hidden || __nb.Panel.tab !== 'read')) await g.click('#readBtn'); };
  const add = async (g, ...f) => { await reading(g); if (await g.evaluate(() => !!__nb.Panel.reader)) await g.click('.rdbar [data-rd=back]'); const [ch] = await Promise.all([g.waitForEvent('filechooser'), g.click('#addPdf')]); await ch.setFiles(f); };
  const at = (g, i, x, y) => g.evaluate(([i, x, y]) => { const r = __nb.Panel.epScreenRect(__nb.Panel.reader, i, { origin: { x, y }, size: { width: 1, height: 1 } }); return [r.left, r.top]; }, [i, x, y]);
  const drag = async (g, i, a, b) => { const p = await at(g, i, ...a), q = await at(g, i, ...b); await g.mouse.move(...p); await g.mouse.down(); for (let k = 1; k <= 8; k++) await g.mouse.move(p[0] + (q[0] - p[0]) * k / 8, p[1] + (q[1] - p[1]) * k / 8); await g.mouse.up(); await g.waitForTimeout(350); };
  const words = g => drag(g, 0, [62, 97], [400, 97]);
  const marks = (g, t) => g.evaluate(t => { const S = __nb.Panel.epAnn(__nb.Panel.reader); let n = 0; for (let i = 0; i < __nb.Panel.reader.pdf.numPages; i++) n += S.getAnnotations({ pageIndex: i }).filter(a => (a.object || a).type === t).length; return n; }, t);
  const blocks = g => g.evaluate(() => __nb.state.order.map(i => __nb.state.blocks.get(i)));
  const page = g => g.evaluate(() => __nb.Panel.reader && __nb.Panel.reader.page);
  const shot = (g, n) => SHOTS && g.screenshot({ path: path.join(SHOTS, n + '.png') });
  const saved = g => g.waitForFunction(() => { const R = __nb.Panel.reader; return R && !R.dirty && !R.saving && R.r.ann; }, null, { timeout: 15000 });
  const HL = 9, INK = 15, BOX = 5;
  const test = async (name, f, o) => { if (only && !name.includes(only)) return; const g = await open(o); try { await f(g); assert.deepStrictEqual(g.errs, [], 'page errors'); console.log('ok   ' + name); } catch (e) { failed++; console.log('FAIL ' + name + '\n     ' + String(e.stack || e).split('\n').slice(0, 6).join('\n     ')); await shot(g, 'fail-' + name.replace(/\W+/g, '-')); } await g.context().close(); };

  await test('add a PDF: goes to the course, opens, select, quote with a link back', async g => {
    await note(g); await add(g, F.slides); await ready(g); await shot(g, 'open');
    assert.strictEqual(await g.locator('.rdbar .rpn').innerText(), '/ 24'); await words(g); await shot(g, 'select');
    assert.deepStrictEqual(await g.locator('.pdfbub button').evaluateAll(L => L.map(b => b.getAttribute('aria-label') || b.innerText)), ['Highlight', 'Quote', 'Explain', 'Ask']);
    await g.click('.pdfbub [data-pb=quote]'); await g.waitForTimeout(300); const b = (await blocks(g)).find(b => b.kind === 'read'); assert(b, 'quote box'); assert.match(b.text, /^Slutsky lets us replace/); assert.strictEqual(b.pg.p, 1); assert(await g.locator('#b-' + b.id).isVisible(), 'the quote lands open');
    await g.evaluate(() => __nb.Panel.goPage(20)); await g.waitForFunction(() => __nb.Panel.reader.page === 20); await g.click('#rclose'); await g.click('#b-' + b.id + ' .pgmk'); await g.waitForFunction(() => __nb.Panel.reader && __nb.Panel.reader.page === 1 && !document.getElementById('epLayer').hidden);
  });
  await test('words put in a note of another course: the message names the note', async g => {
    await note(g); await add(g, F.slides); await ready(g); const said = () => g.locator('.toast').last().innerText(), quote = async () => { await drag(g, 0, [62, 137], [420, 137]); await g.click('.pdfbub [data-pb=quote]'); await g.waitForTimeout(400); };
    await quote(); assert.match(await said(), /In your notes/); const rid = await g.evaluate(() => __nb.Panel.reader.r.id);
    await note(g, 'Other'); await g.evaluate(r => __nb.Panel.openReading('Stats', r, true), rid); await ready(g); await quote(); assert.match(await said(), /Added to “.+” \(Other\)/);
  });
  await test('quoted words keep their dollar signs', async g => {
    await note(g); await add(g, F.slides); await ready(g); await drag(g, 0, [62, 137], [420, 137]); await g.click('.pdfbub [data-pb=quote]'); await g.waitForTimeout(400);
    const id = (await blocks(g)).find(b => b.kind === 'read').id, t = await g.locator('#b-' + id + ' .view').innerText(); assert.match(t, /It costs \$5 for x_i \* y_i on page 1/); assert.strictEqual(await g.locator('#b-' + id + ' .katex').count(), 0);
  });
  await test('highlight, colour, undo, redo, delete; kept after closing and after a reload', async g => {
    await note(g); await add(g, F.slides); await ready(g); await words(g); await g.click('.pdfbub [data-pb=hl]'); await g.waitForTimeout(300); assert.strictEqual(await marks(g, HL), 1);
    await g.keyboard.press('Control+z'); await g.waitForTimeout(300); assert.strictEqual(await marks(g, HL), 0); await g.keyboard.press('Control+Shift+z'); await g.waitForTimeout(300); assert.strictEqual(await marks(g, HL), 1);
    const p = await at(g, 0, 150, 97); await g.mouse.click(...p); await g.waitForTimeout(300); await g.click('.pdfbub [data-ec=green]'); await g.waitForTimeout(200); await saved(g);
    await g.click('.rdbar [data-rd=back]'); await g.click('#rbody [data-r]'); await ready(g); assert.strictEqual(await marks(g, HL), 1);
    await g.reload(); await g.waitForFunction(() => window.__nb && __nb.state.docId); await reading(g); await ready(g); assert.strictEqual(await marks(g, HL), 1);
    const c = await g.evaluate(() => { const a = __nb.Panel.epAnn(__nb.Panel.reader).getAnnotations({ pageIndex: 0 })[0]; return (a.object || a).strokeColor.toUpperCase(); }); assert.strictEqual(c, '#7EE08A');
    const q = await at(g, 0, 150, 97); await g.mouse.click(...q); await g.waitForTimeout(300); await g.click('.pdfbub [data-pb=del]'); await g.waitForTimeout(300); assert.strictEqual(await marks(g, HL), 0);
  });
  await test('pen, eraser, undo', async g => {
    await note(g); await add(g, F.slides); await ready(g); await g.click('.rdbar [data-rd=ink]'); await drag(g, 0, [100, 250], [300, 300]); await g.waitForTimeout(900); await drag(g, 0, [100, 320], [300, 360]); await g.waitForTimeout(900); assert.strictEqual(await marks(g, INK), 2); await shot(g, 'pen');
    await g.click('.rdtool [data-rd=erase]'); await drag(g, 0, [200, 250], [200, 300]); assert.strictEqual(await marks(g, INK), 1); await g.click('.rdtool [data-rd=undo]'); await g.waitForTimeout(200); assert.strictEqual(await marks(g, INK), 2); await g.click('.rdtool [data-rd=done]'); assert(await g.locator('.rdtool').isHidden());
  });
  await test('part of a scanned page: put in notes, comment; find says it is scanned', async g => {
    await note(g); await add(g, F.scan); await ready(g); await drag(g, 0, [100, 100], [400, 250]); await shot(g, 'area'); assert.deepStrictEqual(await g.locator('.pdfbub button').evaluateAll(L => L.map(b => b.getAttribute('aria-label') || b.innerText)), ['Put in notes', 'Explain', 'Ask']); await g.click('.pdfbub [data-pb=quote],.pdfbub [data-pb=notes]'); await g.waitForFunction(() => __nb.state.order.some(i => __nb.state.blocks.get(i).type === 'image'));
    const b = (await blocks(g)).find(b => b.type === 'image'); assert(b.pg && b.pg.p === 1); assert.match(b.img.cap, /Scan, p\. 1/);
    await drag(g, 0, [100, 100], [400, 250]); await g.click('.pdfbub [data-pb=ask]'); await g.waitForTimeout(300); await g.keyboard.type('What is this board?'); await shot(g, 'comment'); await g.click('.pcmt [data-c=reply]'); await g.waitForTimeout(400); assert.strictEqual(await marks(g, BOX), 1);
    assert.strictEqual(await g.evaluate(() => __nb.Ann.data.box.filter(x => x.text === 'What is this board?').length), 1); await g.keyboard.press('Escape');
    await g.click('.rdbar [data-rd=find]'); await g.keyboard.type('anything'); await g.waitForFunction(() => /scanned/i.test(document.querySelector('.rdfind .fcount').textContent));
  });
  await test('a 280-page book: opens fast, finds, remembers page and zoom', async g => {
    await note(g); await add(g, F.book); const t = Date.now(); await ready(g); const ms = Date.now() - t; await g.click('.rdbar [data-rd=find]'); await g.keyboard.type('heteroskedastic'); await g.waitForFunction(() => __nb.Panel.reader.page === 200); await shot(g, 'find'); await g.keyboard.press('Escape');
    await g.click('.rdbar [data-rd=zi]'); await g.waitForTimeout(700); const z = await g.locator('.rdbar [data-rd=fit]').innerText(); await g.locator('.rdbar .rpg').fill('151'); await g.keyboard.press('Enter'); await g.waitForFunction(() => __nb.Panel.reader.page === 151); await g.waitForTimeout(700);
    await g.reload(); await g.waitForFunction(() => window.__nb && __nb.state.docId); await reading(g); await ready(g); assert.strictEqual(await page(g), 151); assert.strictEqual(await g.locator('.rdbar [data-rd=fit]').innerText(), z); assert(ms < 6000, 'opened in ' + ms + ' ms');
    assert(await g.evaluate(() => document.querySelector('embedpdf-container').shadowRoot.querySelectorAll('img,canvas').length) < 40, 'only the pages near the screen are drawn');
  });
  await test('rotated pages and pictures; a broken file says so', async g => {
    await note(g); await add(g, F.rot); await ready(g); await shot(g, 'rot'); await g.evaluate(() => __nb.Panel.epAnn(__nb.Panel.reader)); await add(g, F.pic); await ready(g); assert.strictEqual(await g.locator('.rdbar .rpn').innerText(), '/ 1');
    await add(g, F.bad); await g.waitForSelector('.epsay'); await shot(g, 'bad'); assert.match(await g.locator('.epsay').innerText(), /couldn’t be opened/); g.errs = g.errs.filter(e => !/reader|PDF|unreadable/i.test(e));
  });
  await test('a note without a course keeps its reading, and takes it along to a course', async g => {
    const id = await note(g, ''); await add(g, F.slides); await ready(g); await g.click('.rdbar [data-rd=back]'); assert.strictEqual(await g.locator('#rbody [data-r]').count(), 1);
    await note(g, ''); await reading(g); await g.waitForTimeout(400); assert.strictEqual(await g.locator('#rbody [data-r]').count(), 0, 'another note without a course does not show it');
    await g.evaluate(i => __nb.openDoc(i), id); await g.waitForTimeout(500); await g.fill('#dcourse', 'Econ'); await g.keyboard.press('Enter'); await g.keyboard.press('Tab'); await g.waitForFunction(() => (__nb.Panel.readings || []).some(r => /Week 3/.test(r.title) && !r.note)); await reading(g); await shot(g, 'adopt');
  });
  await test('two notes in one course share readings; each comes back to its own', async g => {
    const a = await note(g); await add(g, F.slides); await ready(g); const b = await note(g); await g.waitForTimeout(500); await add(g, F.rot); await ready(g);
    await g.evaluate(i => __nb.openDoc(i), a); await g.waitForFunction(() => __nb.Panel.reader && /Week 3/.test(__nb.Panel.reader.title)); await ready(g); await g.evaluate(i => __nb.openDoc(i), b); await g.waitForFunction(() => __nb.Panel.reader && /Rotated/.test(__nb.Panel.reader.title)); await ready(g); await g.click('.rdbar [data-rd=back]'); assert.strictEqual(await g.locator('#rbody [data-r]').count(), 2);
  });
  await test('delete a reading, and undo', async g => {
    await note(g); await add(g, F.slides); await ready(g); await g.click('.rdbar [data-rd=back]'); await g.hover('#rbody [data-r]'); await g.click('#rbody [data-srm]'); await shot(g, 'list'); await g.click('.menu >> text=/^(Delete|Remove)/'); await g.waitForTimeout(300); assert.strictEqual(await g.locator('#rbody [data-r]').count(), 0); await g.click('.toast >> text=Undo'); await g.waitForTimeout(300); assert.strictEqual(await g.locator('#rbody [data-r]').count(), 1);
  });
  await test('drop a PDF on the note', async g => {
    await note(g); const dt = await g.evaluateHandle(b64 => { const d = new DataTransfer(); d.items.add(new File([Uint8Array.from(atob(b64), c => c.charCodeAt(0))], 'Dropped.pdf', { type: 'application/pdf' })); return d; }, F.slides.buffer.toString('base64'));
    await g.dispatchEvent('#blocks', 'dragenter', { dataTransfer: dt }); await g.waitForSelector('#dropTip'); await g.dispatchEvent('#blocks', 'drop', { dataTransfer: dt }); await ready(g); assert.strictEqual(await g.evaluate(() => __nb.Panel.reader.title), 'Dropped'); assert.strictEqual(await g.locator('#dropTip').count(), 0);
  });
  await test('what you write remembers the page; the mark leads back; it can be turned off', async g => {
    await note(g); await add(g, F.slides); await ready(g); await g.evaluate(() => __nb.Panel.goPage(12)); await g.waitForFunction(() => __nb.Panel.reader.page === 12); await g.click('#blocks .blk:last-child'); await g.keyboard.type('First idea'); await g.keyboard.press('Control+Enter'); await g.keyboard.type('Second idea'); await g.waitForTimeout(300);
    const L = (await blocks(g)).filter(b => /idea/.test(b.text)); assert.deepStrictEqual(L.map(b => b.pg.p), [12, 12]); assert.deepStrictEqual(await g.locator('.pgmk').allInnerTexts(), ['p. 12'], 'only where the page changes'); await shot(g, 'follow');
    await g.evaluate(() => __nb.Panel.goPage(3)); await g.waitForFunction(() => __nb.Panel.reader.page === 3); await g.click('.pgmk'); await g.waitForFunction(() => __nb.Panel.reader.page === 12); await g.waitForTimeout(700);
    await g.click('.rdbar [data-rd=more]'); await shot(g, 'more'); await g.click('.menu >> text=Page numbers'); assert.strictEqual(await g.locator('.pgmk').count(), 0); await g.click('#blocks .blk:last-child'); await g.keyboard.press('Control+Enter'); await g.keyboard.type('Third'); await g.waitForTimeout(200); assert(!(await blocks(g)).find(b => b.text === 'Third').pg);
  });
  const ai = async g => {
    await g.evaluate(() => { localStorage['nb.web.anthropicKey'] = 'sk-ant-test'; }); await g.reload(); await g.waitForFunction(() => window.__nb && __nb.state.docId);
    await g.evaluate(() => { const real = fetch.bind(window); window.calls = []; window.fetch = async (u, o) => { u = String(u && u.url || u); if (!u.includes('api.anthropic.com')) return real(u, o); if (!/title of 2 to 6 words|A student asked questions beside/.test(o.body)) window.calls.push(o.body); const t = ['{"type":"content_block_delta","delta":{"type":"text_delta","text":"It lets you plug in the estimate (p. 1)."}}', '{"type":"message_delta","delta":{"stop_reason":"end_turn"}}']; return new Response(t.map(x => 'data: ' + x + '\n\n').join(''), { status: 200, headers: { 'content-type': 'text/event-stream' } }); }; });
  };
  const asked = async (g, n) => { await g.waitForFunction(n => window.calls.length >= n, n); return JSON.stringify(JSON.parse(await g.evaluate(() => window.calls.at(-1))).messages); };
  const answered = (g, n) => g.waitForFunction(n => __nb.Ann.data.box.flatMap(b => b.replies || []).filter(r => r.who === 'claude' && /plug in/.test(r.text)).length === n && !document.querySelector('.pcmt .live'), n);
  const boxes = g => g.evaluate(() => __nb.Ann.data.box.length), away = async g => { await g.mouse.click(...await at(g, 0, 300, 480)); await g.waitForTimeout(250); };
  // no comment lies over the words it is about
  const clear = g => g.evaluate(() => { const a = __nb.Panel.epScreenRect(__nb.Panel.reader, 0, { origin: { x: 62, y: 90 }, size: { width: 300, height: 14 } }), L = document.getElementById('epLayer').getBoundingClientRect(); return a.top >= L.top && a.bottom <= L.bottom && [...document.querySelectorAll('.pcmt')].every(x => { const d = x.getBoundingClientRect(); return d.right <= a.left || d.left >= a.right || d.top >= a.bottom || d.bottom <= a.top; }); });
  await test('Ask on the page is a comment: small, beside the words, with a conversation of its own', async g => {
    await ai(g); await note(g); await add(g, F.slides); await ready(g); await words(g); await g.click('.pdfbub [data-pb=ask]'); await g.waitForSelector('.pcmt.fresh'); await shot(g, 'ask'); const n = await g.locator('.pcmt').boundingBox(); assert(n.height < 45 && n.width <= 300, 'one line: ' + JSON.stringify(n)); assert(await clear(g));
    await g.keyboard.type('Why sigma?'); await g.keyboard.press('Enter'); let q = await asked(g, 1); assert.match(q, /Why sigma/); assert.match(q, /Slutsky lets us replace/); assert.match(q, /"type":"image"/, 'the passage goes as a picture too'); await answered(g, 1); await shot(g, 'asked'); assert(await clear(g)); assert.strictEqual(await marks(g, HL), 1);
    await g.fill('.pcmt [data-creply]', 'And then?'); await g.keyboard.press('Enter'); q = await asked(g, 2); assert.match(q, /Why sigma/, 'a follow-up knows its own conversation'); assert.match(q, /plug in the estimate/); await answered(g, 2);
    await away(g); assert.strictEqual(await g.locator('.pcmt').count(), 0, 'a press on the page closes it'); await drag(g, 0, [430, 215], [660, 355]); await g.click('.pdfbub [data-pb=ask]'); await g.keyboard.type('What is this picture?'); await g.keyboard.press('Enter');
    q = await asked(g, 3); assert.match(q, /What is this picture/); assert.match(q, /"type":"image"/); assert(!/Why sigma|And then|plug in the estimate/.test(q), 'nothing of the other comment'); await answered(g, 3); assert.strictEqual(await g.evaluate(() => (__nb.Panel.chat || []).length), 0, 'the chat has none of it');
    await away(g); assert.strictEqual(await g.locator('.epin').count(), 2); await g.click('.epin >> nth=0'); assert.match(await g.locator('.pcmt').innerText(), /Why sigma/); assert(!/picture/.test(await g.locator('.pcmt').innerText())); await g.click('.epin >> nth=1'); assert.match(await g.locator('.pcmt').innerText(), /picture/); await g.click('.epin >> nth=1'); assert.strictEqual(await g.locator('.pcmt').count(), 0);
    await g.waitForFunction(() => { const R = __nb.Panel.reader; return !R.dirty && !R.saving; }); await g.waitForTimeout(500); await g.reload(); await g.waitForFunction(() => window.__nb && __nb.state.docId); await reading(g); await ready(g); await g.waitForSelector('.epin >> nth=1'); await g.click('.epin >> nth=0'); await g.waitForSelector('.pcmt .cite'); await shot(g, 'asked-kept');
  });
  await test('a comment left empty leaves nothing; a highlight stays; a note asks nothing', async g => {
    await ai(g); await note(g); await add(g, F.slides); await ready(g); await words(g); await g.click('.pdfbub [data-pb=ask]'); await g.waitForSelector('.pcmt.fresh'); await g.keyboard.press('Escape'); await g.waitForTimeout(300); assert.strictEqual(await boxes(g), 0); assert.strictEqual(await marks(g, HL), 0);
    await words(g); await g.click('.pdfbub [data-pb=ask]'); await g.waitForSelector('.pcmt.fresh'); await away(g); assert.strictEqual(await boxes(g), 0); assert.strictEqual(await marks(g, HL), 0);
    await words(g); await g.click('.pdfbub [data-pb=hl]'); await g.waitForTimeout(300); const mark = async () => { await away(g); await g.mouse.click(...await at(g, 0, 150, 97)); await g.waitForSelector('.pdfbub [data-pb=ask]'); await g.click('.pdfbub [data-pb=ask]'); await g.waitForSelector('.pcmt.fresh'); };
    await mark(); await g.keyboard.press('Escape'); await g.waitForTimeout(300); assert.strictEqual(await boxes(g), 0); assert.strictEqual(await marks(g, HL), 1, 'the highlight was there before');
    await mark(); await g.keyboard.type('Check the proof'); await g.click('.pcmt [data-c=reply]'); await g.waitForTimeout(300); assert.strictEqual(await marks(g, HL), 1); assert.strictEqual(await g.evaluate(() => __nb.Ann.data.box[0].text), 'Check the proof'); assert.strictEqual(await g.evaluate(() => window.calls.length), 0);
  });
  await test('an answer’s page link goes to the words it rests on; the saved answer reads plainly', async g => {
    await ai(g); await note(g); await add(g, F.slides); await ready(g); await g.evaluate(() => { const f = window.fetch; window.fetch = async (u, o) => { const r = await f(u, o); return String(u && u.url || u).includes('api.anthropic.com') ? new Response((await r.text()).replace(/\(p\. 1\)/, '[[p.2 | replace sigma by a consistent]]'), { headers: { 'content-type': 'text/event-stream' } }) : r; }; });
    await g.click('.rdbar [data-rd=more]'); await g.click('.menu >> text=Ask about this page'); await g.waitForSelector('.pcmt.fresh'); await g.keyboard.type('Where is it?'); await g.keyboard.press('Enter'); assert.match(await asked(g, 1), /"type":"image"/); await g.waitForSelector('.pcmt .cite'); assert.strictEqual(await g.locator('.pcmt .cite').innerText(), 'p. 2'); assert(!/\[\[/.test(await g.locator('.pcmt').innerText()));
    await g.click('.pcmt .cite'); await g.waitForSelector('.epglow'); assert.match(await g.evaluate(() => __nb.Ann.data.box[0].replies.at(-1).text), /estimate \(p\. 2\)\.$/);
  });
  await test('Explain is one tap; an answer that comes after you moved on waits at its mark', async g => {
    await ai(g); await note(g); await add(g, F.slides); await ready(g); await g.evaluate(() => { const f = window.fetch; window.fetch = async (u, o) => { const r = await f(u, o); if (String(u && u.url || u).includes('api.anthropic.com')) await new Promise(k => setTimeout(k, 1200)); return r; }; });
    await words(g); await g.click('.pdfbub [data-pb=explain]'); assert.match(await asked(g, 1), /Slutsky lets us replace/); await away(g); await g.waitForSelector('.epin.busy'); await g.waitForSelector('.epin.unread'); assert.strictEqual(await g.locator('.pcmt').count(), 0, 'it does not open by itself'); await shot(g, 'unread'); await g.click('.epin'); await g.waitForSelector('.pcmt .cite'); assert.strictEqual(await g.locator('.epin.unread').count(), 0);
  });
  const reply = (g, t) => g.evaluate(t => { const f = window.fetch; window.fetch = async (u, o) => { const r = await f(u, o); return String(u && u.url || u).includes('api.anthropic.com') ? new Response('data: ' + JSON.stringify({ type: 'content_block_delta', delta: { type: 'text_delta', text: t } }) + '\n\ndata: {"type":"message_delta","delta":{"stop_reason":"end_turn"}}\n\n', { headers: { 'content-type': 'text/event-stream' } }) : r; }; }, t);
  for (const big of [false, true]) await test('keep a line of a long answer' + (big ? ', in the main area' : '') + ': every line can be reached, and one goes to the notes', async g => {
    await ai(g); await note(g); await add(g, F.slides); await ready(g); await reply(g, Array.from({ length: 14 }, (_, i) => 'Sentence number ' + (i + 1) + ' says that the estimate of $\\sigma_{' + i + '}$ may be used in place of the truth here.').join(' ')); if (big) { await g.click('.rdbar [data-rd=big]'); await ready(g); await g.waitForTimeout(500); }
    await words(g); await g.click('.pdfbub [data-pb=explain]'); await g.waitForSelector('.pcmt [data-c=gmake]'); const inside = async () => { const r = await g.locator('.pcmt').boundingBox(), h = g.viewportSize().height; assert(r.y >= 0 && r.y + r.height <= h, 'all of it is on the screen: ' + JSON.stringify(r)); return r; }; await g.waitForTimeout(300); const r0 = await inside();
    const pick = async () => { await g.click('.pcmt [data-c=tools]'); await g.click('.menu >> text=Copy to notes'); await g.waitForSelector('.pcmt .ks'); }; await pick(); await shot(g, 'keep' + (big ? '-main' : '')); const r1 = await inside(); assert(Math.abs(r1.y - r0.y) < 3 || r1.height < r0.height, 'it does not grow'); assert.strictEqual(await g.locator('.pcmt .ks:not(.all)').count(), 14); assert.strictEqual(await g.locator('.pcmt .rep').count(), 0, 'not the answer a second time');
    await g.keyboard.press('Escape'); assert.strictEqual(await g.locator('.pcmt .keepbox').count(), 0); assert.strictEqual(await g.locator('.pcmt').count(), 1, 'Esc goes back to the answer'); await pick(); await g.click('.pcmt .ks:not(.all) >> nth=13');
    assert((await blocks(g)).some(b => /^Sentence number 14/.test(b.text)), 'one press'); assert.strictEqual(await g.locator('.pcmt .keepbox').count(), 0); assert.strictEqual(await g.locator('.pcmt').count(), 1); await pick(); await g.click('.pcmt .ks.all'); await g.waitForTimeout(200); assert.strictEqual(await g.locator('.pcmt .keepbox').count(), 0); assert((await blocks(g)).some(b => /number 1 [^]*number 14/.test(b.text)));
  });
  for (const big of [false, true]) await test('an open comment' + (big ? ' in the margin' : '') + ': Esc shuts it and its mark opens it again; drafts stay; a changed question is asked again', async g => {
    await ai(g); await note(g); await add(g, F.slides); await ready(g); if (big) { await g.click('.rdbar [data-rd=big]'); await ready(g); await g.waitForTimeout(500); } const open = () => g.locator('.pcmt:not(.rest)').count(), mark = async () => { await g.mouse.click(...await at(g, 0, 150, 97)); await g.waitForTimeout(400); };
    await words(g); await g.click('.pdfbub [data-pb=ask]'); await g.keyboard.type('Why sigma?'); await g.keyboard.press('Enter'); await answered(g, 1); await g.keyboard.type('half a thought'); await g.keyboard.press('Escape'); assert.strictEqual(await open(), 0);
    for (let k = 0; k < 2; k++) { await mark(); assert.strictEqual(await open(), 1, 'opened by its mark, time ' + (k + 1)); assert.strictEqual(await g.inputValue('.pcmt [data-creply]'), 'half a thought'); await g.keyboard.press('Escape'); assert.strictEqual(await open(), 0); } if (big) { await g.click('.pcmt.rest'); assert.strictEqual(await open(), 1); await g.keyboard.press('Escape'); }
    await mark(); await g.fill('.pcmt [data-creply]', ''); await g.click('.pcmt .ced2'); await g.keyboard.type(' really'); await g.keyboard.press('Escape'); assert.strictEqual(await g.innerText('.pcmt .ced2'), 'Why sigma?', 'Esc leaves the question as it was'); assert.strictEqual(await open(), 1);
    await g.click('.pcmt .ced2'); await g.keyboard.type(' really'); await g.keyboard.press('Enter'); assert.match(await asked(g, 2), /Why sigma\? really/); await answered(g, 1); await g.waitForFunction(() => __nb.Ann.data.box[0].replies.length === 1);
    await g.keyboard.press('Escape'); await drag(g, 0, [430, 215], [660, 355]); await g.click('.pdfbub [data-pb=ask]'); await g.keyboard.type('a note'); await g.click('.pcmt:not(.rest) [data-c=reply]'); await g.click('.pcmt:not(.rest) [data-creply]'); await g.keyboard.type('more'); await g.keyboard.press('Enter'); await g.waitForTimeout(200); assert.strictEqual(await g.evaluate(() => window.calls.length), 2, 'a note stays a note'); await g.keyboard.press('Escape');
    await g.mouse.click(...await at(g, 0, 545, 285)); await g.waitForTimeout(500); assert.match(await g.locator('.pcmt:not(.rest)').innerText(), /a note/, 'a press inside a box opens its comment');
  });
  await test('a long conversation: the new answer is in sight, and stays where you scrolled; Stop is at hand; the notes can be written in meanwhile', async g => {
    await ai(g); await note(g); await add(g, F.slides); await ready(g); await reply(g, 'It is so because of the theorem on this page, which says it plainly. '.repeat(14)); await words(g); await g.click('.pdfbub [data-pb=explain]'); await g.waitForSelector('.pcmt [data-c=gmake]'); await g.click('.pcmt [data-mode=simpler]'); await g.waitForFunction(() => document.querySelectorAll('.pcmt .rep.claude').length === 2 && document.querySelector('.pcmt [data-c=gmake]'));
    const d = await g.evaluate(() => { const t = document.querySelector('.pcmt .cthr'), q = t.querySelector('.rep.me'); return q.getBoundingClientRect().top - t.getBoundingClientRect().top; }); assert(d >= -2 && d < 30, 'the new question is at the top: ' + d);
    await g.hover('.pcmt .cthr'); await g.mouse.wheel(0, 5); await g.waitForTimeout(100); await g.evaluate(() => { document.querySelector('.pcmt .cthr').scrollTop = 40; __nb.Ann.renderCmts(); }); assert.strictEqual(await g.evaluate(() => document.querySelector('.pcmt .cthr').scrollTop), 40);
    await g.evaluate(() => { const f = window.fetch; window.fetch = async (u, o) => { if (String(u && u.url || u).includes('api.anthropic.com')) await new Promise(k => setTimeout(k, 1500)); return f(u, o); }; }); await g.click('.pcmt [data-mode=example]'); await g.waitForSelector('.pcmt .cr2 [data-c=stop]'); await g.click('.pcmt [data-c=stop]'); await g.waitForSelector('.pcmt [data-c=stop]', { state: 'detached' });
    await g.click('#blocks .blk:last-child'); await g.keyboard.type('Noted.'); assert.strictEqual(await g.locator('.pcmt').count(), 1, 'it stays open to read from'); assert((await blocks(g)).some(b => /Noted/.test(b.text))); await g.click('.pcmt .px'); assert.strictEqual(await g.locator('.pcmt').count(), 0);
  });
  await test('an answer comes with a figure, drawn from one line; it is kept, and a broken one is left out', async g => {
    const T = { flow: ['A | $B$ | C', '.f-flow span', 'A'], nest: ['open | Borel', '.f-nest div div', 'open'], line: ['(0,1) open | [1,inf) closed', '.f-line b.o', ''], plot: ['$n=5$: -2,0 -1,.3 0,1 1,.3 2,0', '.f-plot path.c0', ''], table: ['a ; b | 1 ; $|x|$', '.f-table td .katex', ''] };
    await ai(g); await note(g); await add(g, F.slides); await ready(g); for (const k in T) { const t = await g.evaluate(([k, p]) => { const F = __nb.Ask.fig, r = F.take('The point.\n[[' + k + ': ' + p + ']]'), d = document.createElement('div'); d.innerHTML = F.html(r.fig); return [r.text, d.innerHTML]; }, [k, T[k][0]]); assert.strictEqual(t[0], 'The point.'); await g.evaluate(h => { const d = document.createElement('div'); d.id = 'figt'; d.innerHTML = h; document.body.append(d); }, t[1]); assert(await g.locator('#figt ' + T[k][1]).count(), k); await g.evaluate(() => document.getElementById('figt').remove()); }
    assert.deepStrictEqual(await g.evaluate(() => { const r = __nb.Ask.fig.take('Fine.\n[[line: somewhere]]'); return [r.text, r.fig]; }), ['Fine.', null]); assert.strictEqual(await g.evaluate(() => __nb.Ask.fig.hide('The point.\n[[flow: A | B')), 'The point.');
    await reply(g, 'It lets you swap them.\n[[flow: estimate | truth <img src=x onerror=window.bad=1>]]'); await words(g); await g.click('.pdfbub [data-pb=explain]'); await g.waitForSelector('.pcmt .f-flow'); await shot(g, 'figure'); assert(!/\[\[/.test(await g.locator('.pcmt').innerText())); assert.strictEqual(await g.locator('.fig img').count(), 0); assert((await g.locator('.pcmt').boundingBox()).height < 190);
    await g.waitForFunction(() => { const R = __nb.Panel.reader; return !R.dirty && !R.saving; }); await g.waitForTimeout(500); await g.reload(); await g.waitForFunction(() => window.__nb && __nb.state.docId); await reading(g); await ready(g); await g.click('.epin'); await g.waitForSelector('.pcmt .f-flow');
  });
  await test('Ask in the main area: the comment is in the margin', async g => {
    await ai(g); await note(g); await add(g, F.slides); await ready(g); await g.click('.rdbar [data-rd=big]'); await ready(g); await g.waitForTimeout(500); await words(g); await g.click('.pdfbub [data-pb=explain]'); assert.match(await asked(g, 1), /Slutsky lets us replace/); await answered(g, 1); await g.waitForTimeout(400); await shot(g, 'ask-main'); assert(await clear(g)); assert.strictEqual(await g.locator('.pclist .pcmt:not(.rest)').count(), 1); assert.strictEqual(await g.locator('.epin').count(), 0);
  });
  await test('a quoted passage is marked, and leads back to the note, from another note too', async g => {
    const d = await note(g); await add(g, F.slides); await ready(g); await words(g); await g.click('.pdfbub [data-pb=quote]'); await g.waitForTimeout(400); assert.strictEqual(await marks(g, HL), 1); const q = (await blocks(g)).find(b => b.kind === 'read'); await saved(g);
    await note(g); await ready(g); await g.evaluate(async r => { await __nb.Panel.closeReader(); await __nb.Panel.openReader(__nb.Panel.readings[0]); }); await ready(g); await g.waitForTimeout(500);
    const p = await at(g, 0, 100, 97); await g.mouse.click(...p); await g.click('.pdfbub [data-pb=note]'); await g.waitForFunction(([d, b]) => __nb.state.docId === d && document.getElementById('b-' + b), [d, q.id]); await shot(g, 'quoted');
  });
  await test('the Ask tab: the words you selected and the page go with the question', async g => {
    await ai(g); await note(g); await add(g, F.slides); await ready(g); await words(g); await g.click('#chatBtn'); await g.waitForSelector('#chatIn'); await g.fill('#chatIn', 'Why?'); await g.keyboard.press('Enter'); const q = await asked(g, 1);
    assert.match(q, /Slutsky lets us replace/); assert.match(q, /Week 3 slides/); await g.waitForFunction(() => /plug in the estimate/.test(document.getElementById('rbody').innerText));
  });
  await test('the main area: same reading and marks, comments beside them, and back', async g => {
    await note(g); await add(g, F.slides); await ready(g); await words(g); await g.click('.pdfbub [data-pb=hl]'); await g.waitForTimeout(300); await g.click('.rdbar [data-rd=big]'); await ready(g); await g.waitForTimeout(500); await shot(g, 'main'); assert.strictEqual(await marks(g, HL), 1);
    await drag(g, 0, [430, 215], [660, 355]); await g.click('.pdfbub [data-pb=ask]'); await g.waitForTimeout(300); await g.keyboard.type('Look at this'); await g.click('.pcmt [data-c=reply]'); await g.waitForTimeout(500); await shot(g, 'main-comment'); await g.click('.rdbar [data-rd=side]'); await ready(g); assert(await g.locator('#pgread').isHidden()); assert.strictEqual(await marks(g, BOX), 1);
  });
  await test('typing is not slowed by an open reading', async g => {
    await note(g); await add(g, F.book); await ready(g); await g.click('#blocks .blk:last-child'); const lag = await g.evaluate(() => new Promise(ok => { const L = []; let n = 0; const o = new PerformanceObserver(l => L.push(...l.getEntries().map(e => e.duration))); try { o.observe({ type: 'longtask' }); } catch (e) {} setTimeout(() => ok(L), 2500); window.__lag = L; })).catch(() => []);
    const t = Date.now(); await g.keyboard.type('The estimator is consistent when the errors have mean zero given the regressors.'); const per = (Date.now() - t) / 80; assert(per < 60, per.toFixed(0) + ' ms a key');
  });
  await test('phone: the reading fills a sheet and works by touch', async g => {
    await note(g); await g.evaluate(() => __nb.Panel.open('read')); const [ch] = await Promise.all([g.waitForEvent('filechooser'), g.click('#addPdf')]); await ch.setFiles(F.slides); await ready(g); await g.waitForTimeout(400); await shot(g, 'phone'); const w = await g.evaluate(() => { const b = document.querySelector('.rdbar'); return [b.scrollWidth, b.clientWidth, document.getElementById('rpanel').getBoundingClientRect().width]; }); assert(w[0] <= w[1] + 1, 'toolbar fits'); assert(w[2] >= 380);
    await g.evaluate(() => __nb.Panel.ask({})); await g.waitForSelector('.pcmt.fresh'); await shot(g, 'phone-ask'); const c = await g.locator('.pcmt').boundingBox(); assert(c.x >= 0 && c.x + c.width <= 390 && c.height < 50, 'the comment fits'); await g.evaluate(() => __nb.Ann.dismissPop());
    await g.click('.rdbar [data-rd=highlight]'); await shot(g, 'phone-tool'); await g.click('.rdtool [data-rd=done]'); await g.click('#rclose'); assert(await g.locator('#rpanel').isHidden());
  }, { viewport: { width: 390, height: 800 }, hasTouch: true, isMobile: true });

  await test('handwriting: pen, eraser, shapes, colours, undo; a palm does not draw; kept after a reload', async g => {
    await g.evaluate(() => __nb.newDoc('Stats', { ink: true })); await g.waitForSelector('.drawbox canvas'); await g.waitForTimeout(400);
    const n = () => g.evaluate(() => { const k = [...__nb.state.blocks.values()].find(b => b.type === 'page').ink; return [k.strokes.length, k.shapes.length]; }), box = () => g.locator('.drawbox').first().boundingBox();
    const line = async (x0, y0, x1, y1) => { const r = await box(); await g.mouse.move(r.x + x0, r.y + y0); await g.mouse.down(); await g.mouse.move(r.x + x1, r.y + y1, { steps: 8 }); await g.mouse.up(); await g.waitForTimeout(150); };
    await g.click('#inkdocbar [data-ia=look]'); await g.click('.inkpop [data-ic="#7A3E9D"]'); assert.strictEqual(await g.locator('.inkpop').count(), 0); await line(80, 80, 300, 90); await line(80, 160, 300, 170); assert.deepStrictEqual(await n(), [2, 0]); assert.strictEqual(await g.evaluate(() => [...__nb.state.blocks.values()].find(b => b.type === 'page').ink.strokes[0].c), '#7A3E9D');
    await g.click('#inkdocbar [data-it=erase]'); await line(190, 60, 190, 110); assert.deepStrictEqual(await n(), [1, 0]); await g.keyboard.press('Control+z'); await g.waitForTimeout(200); assert.deepStrictEqual(await n(), [2, 0]);
    await g.click('#inkdocbar [data-ia=shapes]'); await g.click('.shpgrid [data-shp=arrow]'); await line(350, 100, 480, 200); assert.deepStrictEqual(await n(), [2, 1]); await g.click('#inkdocbar [data-it=pen]');
    const by = (type, w) => g.evaluate(([type, w]) => { const b = document.querySelector('.drawbox'), r = b.getBoundingClientRect(), ev = (t, x) => b.dispatchEvent(new PointerEvent(t, { pointerId: 7, pointerType: type, isPrimary: true, bubbles: true, cancelable: true, buttons: t === 'pointerup' ? 0 : 1, button: t === 'pointermove' ? -1 : 0, pressure: 0.5, width: w, height: w, clientX: r.left + x, clientY: r.top + 300 })); ev('pointerdown', 80); for (let x = 90; x < 200; x += 10) ev('pointermove', x); ev('pointerup', 200); }, [type, w]);
    await by('touch', 60); await g.waitForTimeout(200); assert.deepStrictEqual(await n(), [2, 1], 'a palm draws nothing'); await by('pen', 1); await g.waitForTimeout(200); assert.deepStrictEqual(await n(), [3, 1], 'the pen draws'); await g.waitForTimeout(1500); await g.reload(); await g.waitForSelector('.drawbox canvas'); await g.waitForTimeout(500); assert.deepStrictEqual(await n(), [3, 1]);
  });
  await test('scratch paper goes into the notes, and drawings follow the width of the page', async g => {
    await note(g); await g.evaluate(() => __nb.Panel.toggle('scratch')); await g.waitForSelector('#rbody2 .drawbox'); await g.waitForTimeout(500); const r = await g.locator('#rbody2 .drawbox').boundingBox(); await g.mouse.move(r.x + 40, r.y + 30); await g.mouse.down(); await g.mouse.move(r.x + 150, r.y + 90, { steps: 8 }); await g.mouse.up();
    await g.click('[data-sc=ins]'); await g.waitForSelector('.blk-ink .drawbox'); await g.click('#rclose2'); await g.waitForTimeout(600); const w = await g.evaluate(() => { const b = document.querySelector('.blk-ink .drawbox'); return [b.clientWidth, b.querySelector('canvas').clientWidth]; }); assert(Math.abs(w[0] - w[1]) < 3, 'drawn ' + w[1] + ' wide in ' + w[0]);
  });
  await test('exports: the PDF has the math fonts, the LaTeX is balanced and has no stray symbols', async g => {
    await note(g); await g.evaluate(() => { const S = __nb.state; S.blocks.clear(); S.order.length = 0; let p = 0; const add = (type, x) => { const b = Object.assign({ id: 'x' + (++p), type, text: '', pos: p * 1024 }, x); S.blocks.set(b.id, b); S.order.push(b.id); };
      add('h1', { text: 'Limits & $\\sqrt{n}$ rates_1' }); add('p', { text: '**Bold** 50% of A&B, $X_n \\to_d N(0,\\sigma^2)$ ✓ and \\$5', comments: [{ id: 'c', who: 'me', text: 'Why $\\sigma$?', quote: '50% of A&B' }] }); add('p', { text: 'Only an aside $y$', aside: { t: '2026-01-02' } }); add('math', { text: '\\bar X_n = \\frac{1}{n}\\sum_{i=1}^n X_i' });
      for (const kind of ['def', 'thm', 'proof', 'prob', 'sol', 'rmk', 'ask', 'read']) add('box', { kind, title: 'T & $x^2$', text: 'Body $\\E[X]=\\mu$, see @[x2].' }); add('code', { lang: 'python', text: 'x = {"a": 1} # 100%' }); add('table', { rows: [['a', 'b & c'], ['$t$', '1']] }); add('divider'); });
    for (const o of [{}, { plain: true, noAsides: true, comments: false, marks: false }]) { const t = await g.evaluate(o => __nb.docLatex(o), o), pre = t.slice(0, t.indexOf('\\begin{document}')), v = t.slice(pre.length).replace(/\\begin\{lstlisting\}[\s\S]*?\\end\{lstlisting\}/g, ''), st = [];
      for (const m of v.matchAll(/\\(begin|end)\{([^}]*)\}/g)) { if (m[1] === 'begin') { st.push(m[2]); if (/^nb/.test(m[2])) assert(new RegExp('(newtheorem\\*?|newtcolorbox)\\{' + m[2] + '\\}').test(pre), m[2] + ' is defined'); } else assert.strictEqual(st.pop(), m[2]); } assert.strictEqual(st.length, 0);
      const x = v.replace(/\\[\\{}$%&#_]/g, ''); assert.strictEqual(x.split('{').length, x.split('}').length); assert.strictEqual(x.split('$').length % 2, 1); assert.match(pre, /DeclareUnicodeCharacter\{2713\}/); assert.strictEqual(/Only an aside/.test(v), !o.noAsides); assert.strictEqual(/50\\% of A\\&B''/.test(v), !o.plain); }
    const fonts = new Set(); g.on('response', r => { if (r.ok() && /KaTeX_\w+-\w+\.woff2/.test(r.url())) fonts.add(r.url().split('/').pop()); });
    const [d] = await Promise.all([g.waitForEvent('download', { timeout: 30000 }), (async () => { await g.click('#barMore'); await g.click('.menu [role^=menuitem]:has-text("Export")'); await g.click('.menu [role^=menuitem]:has-text("PDF") >> nth=0'); await g.click('.modal .btn.go'); })()]);
    assert(fs.readFileSync(await d.path()).subarray(0, 5).equals(Buffer.from('%PDF-'))); assert(fonts.has('KaTeX_Main-Regular.woff2') && fonts.has('KaTeX_Math-Italic.woff2'), 'formulas are drawn with their fonts');
  });

  await br.close(); srv.close(); console.log(failed ? failed + ' failed' : 'all passed'); process.exit(failed ? 1 : 0);
})();
