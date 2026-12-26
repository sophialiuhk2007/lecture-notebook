// Saving, drawing, export and import: in the notebook, and each one alone (without js/app.js). Run: node tests/modules.test.js [name] (needs Playwright;
// NB_URL tests a copy that is already served; SHOTS=folder keeps pictures).
// Every module is handed a list of what it may use of the notebook. Here that list is locked: a module that reaches for anything else is an error.
const { chromium } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
const ROOT = path.join(__dirname, '..'), only = process.argv[2], tests = [], T = (name, fn, opts) => tests.push({ name, fn, opts: opts || {} });
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.wasm': 'application/wasm' };
const serve = () => new Promise(ok => { const s = http.createServer((q, r) => { let f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0])); if (f.endsWith(path.sep)) f += 'index.html';
  fs.readFile(f, (e, d) => { r.writeHead(e ? 404 : 200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); r.end(e ? '' : d); }); }).listen(0, () => ok(s)); });

// on the page, before its own scripts: lock the list handed to each module (window.NB… = function (host) {…})
const lock = () => {
  for (const name of ['NBSaving', 'NBDrawing', 'NBExport', 'NBImport', 'NBBlocks', 'NBEditor', 'NBTopBar', 'NBMenus', 'NBMath', 'NBOrganize', 'NBPdf', 'NBPdfToNotes']) { let f;
    Object.defineProperty(window, name, { configurable: true, get: () => f && (host => { (window.__made = window.__made || []).push(name); return f(new Proxy(host, { get(o, k) { if (!(k in o)) throw new Error(name + ' uses “' + String(k) + '”, which is not on its list'); return o[k]; } })); }), set: v => { f = v; } }); }
};
// what the modules need when they are alone: a note in memory and the small helpers, no editor and no menus
const alone = () => {
  const C = window.AnnCore, no = () => {}, esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const km = (t, d) => window.katex.renderToString(t, { displayMode: !!d, throwOnError: false }), textHtml = s => C.noteToHtml(s || '', km, { ref: () => '' });
  const state = { docs: new Map([['d', { id: 'd', title: 'Alone', course: '' }]]), docId: 'd', blocks: new Map(), order: [], nums: {}, backlinks: {}, sel: new Set(), undo: [], redo: [], loadedDoc: true, editing: null, view: 'all' };
  const saved = [], base = { state, esc, km, textHtml, now: () => new Date().toISOString(), uid: p => (p || 'b') + Math.random().toString(36).slice(2, 9), clone: o => o == null ? null : JSON.parse(JSON.stringify(o, (k, v) => k.startsWith('_') ? undefined : v)),
    plainData: s => JSON.parse(JSON.stringify(s.data())), BLOB: id => id, lsGet: k => localStorage.getItem(k), lsSet: (k, v) => { localStorage.setItem(k, v); return true; }, toast: no, plain: s => String(s || ''), ordered: () => state.order.map(id => state.blocks.get(id)), sortOrder: no, computeNums: no, isInkDoc: () => false,
    KINDS: { thm: { label: 'Theorem', num: true, env: 'theorem' }, def: { label: 'Definition', num: true, env: 'definition' } }, MARKS: {}, STY_HEX: {}, STY_SZ: {}, frozen: b => b, mathBlockTex: s => s, rowsOf: b => b.rows, codeHtml: esc, imgSrc: () => '', viewHidden: () => false, stopEdit: no, Store: { mode: 'db', saveBlock: (d, b) => saved.push(b.id) } };
  const put = list => { list.forEach((b, i) => { b.pos = i; state.blocks.set(b.id, b); }); state.order = list.map(b => b.id); };
  return { base, state, saved, put };
};

function kit(g) {
  g.wait = (ms = 250) => g.waitForTimeout(ms);
  g.keys = async (...ks) => { for (const k of ks) { await g.keyboard.press(k); await g.wait(120); } };
  g.note = async (...lines) => { await g.click('#newNoteBtn'); await g.wait(400); for (let i = 0; i < lines.length; i++) { if (i) await g.keyboard.press('Control+Enter'); await g.keyboard.type(lines[i]); } await g.keys('Escape', 'Escape'); };
  g.menu = async (...labels) => { for (const l of labels) { await g.locator('.menu button').filter({ hasText: l }).first().click(); await g.wait(150); } };
  g.stroke = async (sel, x0, y0, x1, y1) => { const b = await g.locator(sel).first().boundingBox(); await g.mouse.move(b.x + x0, b.y + y0); await g.mouse.down(); await g.mouse.move(b.x + (x0 + x1) / 2, b.y + (y0 + y1) / 2 + 12, { steps: 6 }); await g.mouse.move(b.x + x1, b.y + y1, { steps: 6 }); await g.mouse.up(); await g.wait(200); };
  g.strokes = () => g.evaluate(() => [...__nb.state.blocks.values()].filter(b => b.ink).map(b => (b.ink.strokes || []).length));
  g.file = async fn => { const [d] = await Promise.all([g.waitForEvent('download'), fn()]); return { name: d.suggestedFilename(), data: fs.readFileSync(await d.path()) }; };
  g.shot = async n => { if (process.env.SHOTS) await g.screenshot({ path: path.join(process.env.SHOTS, n + '.png') }); };
  return g;
}

// ---------------------------------------------------------------- in the notebook
T('drawing in a note: a stroke is drawn, undone, redone and still there after a reload', async g => {
  await g.note('Before the drawing'); await g.evaluate(() => __nb.convertBlocks([__nb.state.order[0]], 'ink')); await g.wait(300);
  if (!await g.locator('.drawbox.edit').count()) await g.locator('.blk-ink .drawbox').first().click(); await g.wait(400);
  await g.stroke('.drawbox.edit', 60, 60, 260, 120); assert.deepEqual(await g.strokes(), [1]); await g.stroke('.drawbox.edit', 60, 160, 260, 200); assert.deepEqual(await g.strokes(), [2]); await g.shot('drawing');
  await g.keys('Control+z'); assert.deepEqual(await g.strokes(), [1], 'undo'); await g.keys('Control+Shift+z'); assert.deepEqual(await g.strokes(), [2], 'redo');
  await g.keys('Escape', 'Escape'); await g.wait(900); await g.reload(); await g.waitForSelector('.blk-ink'); await g.wait(400); assert.deepEqual(await g.strokes(), [2], 'after a reload');
});
T('a handwritten note: write on a page, zoom, save it as a PDF', async g => {
  await g.click('#newMoreBtn'); await g.menu(/^Handwritten note/); await g.waitForSelector('.blk-page .drawbox'); await g.wait(500);
  await g.stroke('.blk-page .drawbox', 80, 90, 300, 140); assert.equal((await g.strokes())[0], 1); await g.shot('handwritten');
  const w = () => g.evaluate(() => document.querySelector('.blk-page .drawbox').offsetWidth), w0 = await w(); await g.locator('#inkdocbar [data-pa="zin"], #inkdocbar [data-pa="z+"]').first().click().catch(() => {}); await g.wait(300); assert(await w() >= w0);
  await g.click('#barMore'); await g.menu(/^Export/); await g.menu(/^PDF/); const f = await g.file(() => g.locator('.pdfx button', { hasText: /Save|Download/ }).last().click()); assert.match(f.name, /\.pdf$/); assert.equal(f.data.slice(0, 5).toString(), '%PDF-'); assert(f.data.length > 900, String(f.data.length));
});
T('scratch paper: draw beside the notes, kept with the note', async g => {
  await g.note('Some notes'); await g.click('#barMore'); await g.menu(/^Scratch/); await g.waitForSelector('#rbody2 .drawbox'); await g.wait(400); await g.stroke('#rbody2 .scrpad', 40, 60, 160, 110);
  const n = () => g.evaluate(() => (__nbScratch().b.ink.strokes || []).length); assert.equal(await n(), 1); await g.wait(1500); await g.reload(); await g.wait(1200);
  if (!await g.locator('#rbody2 .drawbox').count()) { await g.click('#barMore'); await g.menu(/^Scratch/); await g.wait(600); } assert.equal(await n(), 1, 'after a reload');
});
T('export: a PDF, a LaTeX zip, and the LaTeX read back in', async g => {
  await g.note('def: A limit is $L$', 'Plain words with $x^2$'); await g.click('#barMore'); await g.menu(/^Export/); await g.menu(/^PDF/); const p = await g.file(() => g.locator('.modal button', { hasText: /Save|Download/ }).last().click()); assert.equal(p.data.slice(0, 5).toString(), '%PDF-');
  await g.keys('Escape'); const z = await g.file(() => g.evaluate(() => { __nb.exportZip({}); })); assert.match(z.name, /_latex\.zip$/); assert.equal(z.data.slice(0, 2).toString(), 'PK');
  const r = await g.evaluate(() => { const t = __nb.docLatex({}); return { t, b: __nb.texToBlocks(t, {}) }; }); assert.match(r.t, /\{nbdef\}[\s\S]*limit/); assert.match(r.t, /x\^\{?2/); assert.match(JSON.stringify(r.b), /limit/); assert.match(JSON.stringify(r.b), /x\^\{?2/);
});
T('saving: words, a version, and everything in one file', async g => {
  await g.note('First words'); await g.click('#barMore'); await g.menu(/^Versions/); await g.click('[data-v=save]'); await g.wait(500); assert(await g.locator('.vrow').count() >= 1); await g.locator('.verlist [data-v=close], .modal .ib, .verlist button').last().press('Escape').catch(() => {}); await g.evaluate(() => document.querySelectorAll('.modal').forEach(m => m.remove()));
  await g.locator('#blocks .blk .view').first().click(); await g.keys('End'); await g.keyboard.type(' and more'); await g.keys('Escape', 'Escape'); await g.wait(800); await g.reload(); await g.wait(1200); assert.match(await g.innerText('#blocks'), /First words and more/);
  await g.click('#barMore'); await g.menu(/^Versions/); await g.locator('.vrow [data-v=restore]').first().click(); await g.wait(500); assert.doesNotMatch(await g.innerText('#blocks'), /and more/);
  const f = await g.file(async () => { await g.evaluate(() => { __nbBackupFile(); }); await g.wait(400); const go = g.locator('.modal button', { hasText: /^Everything/ }); await go.first().click(); }); assert.match(f.name, /\.(zip|json)$/);
});

// ---------------------------------------------------------------- alone: js/app.js is not loaded

const more = async (g, ...l) => { await g.click('#barMore'); await g.menu(...l); };
const pdfOf = (g, o) => g.evaluate(async o => { const b = await __nb.exportNotesPdf(Object.assign({ size: 'letter', mar: 54, ori: 'portrait', asides: true }, o)); let t = ''; new Uint8Array(await b.arrayBuffer()).forEach(x => { t += String.fromCharCode(x); }); return t; }, o || {});
T('PDF: the first one of a session is the same as the second', async g => {
  await g.note('x'); await g.evaluate(() => { const b = [...NB.state.blocks.values()][0]; b.text = 'Here $\\biggl(\\frac{1}{2}\\biggr)\\Biggl(\\frac{1}{2}\\Biggr) = V$ ends'; NB.state.docs.get(NB.state.docId).updated = '2026-01-01T12:00:00Z'; }); // (never drawn on the page, so its fonts aren't loaded yet)
  await g.evaluate(() => [...document.fonts].filter(f => /KaTeX/.test(f.family)).length).then(n => assert(n > 10)); const a = await pdfOf(g), b = await pdfOf(g); assert(Math.abs(a.length - b.length) < 20, a.length + ' and ' + b.length); const box = t => t.match(/\/Width \d+ \/Height \d+/g).join(); assert.equal(box(a), box(b));
});
T('PDF: made offline', async g => { await g.note('Has $x^2$'); await g.wait(6500); await g.context().setOffline(true); const f = await pdfOf(g); await g.context().setOffline(false); assert.match(f, /^%PDF-/); });
T('PDF: drawings made of characters in code are pictures, not question marks', async g => {
  await g.note('x'); await g.evaluate(() => { const b = [...NB.state.blocks.values()][0]; b.type = 'code'; b.lang = 'text'; b.text = '0x0 ┌──┐ a'; }); const asked = await g.evaluate(async () => { const seen = [], f = CanvasRenderingContext2D.prototype.drawImage; CanvasRenderingContext2D.prototype.drawImage = function (im, ...a) { if (im.src) seen.push(decodeURIComponent(im.src)); return f.call(this, im, ...a); }; await __nb.exportNotesPdf({ size: 'letter', mar: 54, ori: 'portrait' }); return seen.join('').includes('┌──┐'); });
  assert(asked); const t = await g.evaluate(() => __nb.docLatex({})); assert(t.includes('0x0 +--+ a'), t.slice(-300));
});
T('PDF: a heading is never the last thing on a page', async g => {
  await g.note('x'); const last = await g.evaluate(async () => { // the words of each page, in order, are read from the drawing commands
    const S = NB.state, one = [...S.blocks.values()][0], out = []; const add = L => { S.blocks.clear(); L.forEach((b, i) => S.blocks.set('q' + i, Object.assign({ id: 'q' + i, pos: i + 1 }, b))); S.order = L.map((b, i) => 'q' + i); };
    for (const n of [24, 25, 26, 27, 28, 29, 30, 31, 32, 33]) { add([...Array(n).fill({ type: 'p', text: 'line' }), { type: 'h2', text: 'HEAD' }, { type: 'box', kind: 'claim', title: 'T', text: '$$\\sum_{i=1}^n \\frac{x_i}{2}$$' }]);
      const ops = []; const E = TextEncoder.prototype.encode; TextEncoder.prototype.encode = function (s) { if (/ Tj/.test(s || '')) ops.push(s); return E.call(this, s); }; const D = window.CompressionStream; await __nb.exportNotesPdf({ size: 'letter', mar: 54, ori: 'portrait' }); TextEncoder.prototype.encode = E;
      for (const p of new Set(ops)) if (/\(HEAD\)/.test(p)) out.push(/\(Claim|\(T\)/.test(p.slice(p.indexOf('(HEAD)'))) && /\\\\sum/.test(p)); }
    S.blocks.clear(); S.blocks.set(one.id, one); S.order = [one.id]; return out; });
  assert.equal(last.length, 10); assert(last.every(Boolean), String(last));
});
T('PDF dialog: two choices, the rest under Page', async g => {
  await g.note('x'); await more(g, /^Export/, /^PDF/); assert.equal(await g.locator('.pdfx select:visible, .pdfx input:visible').count(), 3); assert((await g.innerText('.pdfx')).split(/\s+/).length < 16); await g.click('.pxp summary'); assert.equal(await g.locator('.pdfx select:visible, .pdfx input:visible').count(), 7);
  // "To hand in" is one switch: set in the menu, it is set in the dialog and stays set; a date in the title keeps its dashes in the file's name
  const hand = () => g.$eval('.pdfx [data-p=handin]', x => x.checked), sw = () => g.getAttribute('.menu [data-r=hand]', 'aria-checked'); assert.equal(await hand(), false); await g.keys('Escape');
  await g.evaluate(() => { NB.state.docs.get(NB.state.docId).title = 'Lecture 12 — Mon 9/29/25'; }); await more(g, /^Export/); await g.click('.menu [data-r=hand]'); await g.menu(/^PDF/); assert.equal(await hand(), true); assert(!await g.isChecked('.pdfx [data-p=asides]')); assert(await g.isDisabled('.pdfx [data-p=cmts]'));
  assert.equal(await g.inputValue('.pdfx [data-p=name]'), 'Lecture 12 — Mon 9-29-25'); await g.file(() => g.click('.pdfx [data-p=go]')); await g.wait(300); await more(g, /^Export/); assert.equal(await sw(), 'true'); await g.menu(/^PDF/); await g.click('.pdfx [data-p=handin]'); assert(await g.isChecked('.pdfx [data-p=asides]'));
  assert.match((await g.file(() => g.evaluate(() => { __nb.exportZip({}); }))).name, /^Lecture_12_Mon_9-29-25_latex\.zip$/);
  await g.keys('Escape'); await g.evaluate(() => { window.print = () => { window.printed = 1; }; NB.setNoteView('recall'); }); await g.wait(300); await more(g, /^Export/, /^PDF/); await g.wait(200); assert.equal(await g.evaluate(() => window.printed), 1, 'in Recall: its own sheet');
});
T('LaTeX: to hand in has nothing private; signs and quoted formulas are kept', async g => {
  await g.note('x'); const r = await g.evaluate(async () => { const b = [...NB.state.blocks.values()][0]; b.text = '47 − 1 ⟺ Ẑ ① ∎ 🙂 ŵ x̂'; b.comments = [{ id: 'c', who: 'me', text: 'secret', quote: 'by $\\frac{1}{2}$ and $\\frac{a' }];
    const t = __nb.docLatex({}), names = async o => { let z; const S = JSZip.prototype.generateAsync; JSZip.prototype.generateAsync = function () { z = Object.keys(this.files); return S.apply(this, arguments); }; await __nb.exportZip(o); JSZip.prototype.generateAsync = S; return z; };
    return { t, mine: await names({}), hand: await names({ plain: true, noAsides: true, comments: false, marks: false }), toast: document.body.innerText.includes('LaTeX has no') }; });
  assert(r.mine.includes('notebook.json')); assert(!r.hand.includes('notebook.json')); const uni = r.t.match(/\\DeclareUnicode.*/)[0]; assert.match(uni, /\{2212\}\{\\ensuremath\{-\}\}/); assert.match(uni, /1E90\}\{\\ifmmode\\hat\{Z\}/); assert.equal((uni.match(/\{\?\}/g) || []).length, 1, 'only the emoji'); assert(r.t.includes('\\ensuremath{\\hat{x}}'));
  assert.match(r.t, /\\textit\{``by \$\\frac\{1\}\{2\}\$ and…''\}/);
});
T('import LaTeX: a wrong file is turned down, the dialog keeps its size', async g => {
  await g.evaluate(() => { __nb.importTex(); }); const h = () => g.evaluate(() => { const r = document.querySelector('.texim').getBoundingClientRect(); return [r.width, r.height]; }), h0 = await h(); const pickTex = async (name, t) => { const [fc] = await Promise.all([g.waitForEvent('filechooser'), g.click('.texim [data-t=file]')]); await fc.setFiles({ name, mimeType: 'text/plain', buffer: Buffer.from(t) }); await g.wait(400); };
  await pickTex('a.docx', 'PK\x01\x02'); assert.equal(await g.innerText('.tprev'), 'Pick a .tex file.'); assert.equal(await g.inputValue('.texim textarea'), ''); assert.deepEqual(await h(), h0); await pickTex('a.tex', 'a \x01 b \\begin{problem} Show it. \\end{problem}'); assert.match(await g.innerText('.tprev'), /1 problem/); assert.deepEqual(await h(), h0); assert(await g.evaluate(() => { const a = document.querySelector('.texim').getBoundingClientRect(), b = document.querySelector('.texim textarea').getBoundingClientRect(); return b.width > a.width - 2; }));
});
T('LaTeX pasted while typing: a theorem becomes a box, a list becomes a list, one undo', async g => {
  const paste = async t => { await g.evaluate(t => { const d = new DataTransfer(); d.setData('text/plain', t); document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); }, t); await g.wait(400); }, all = () => g.evaluate(() => NB.ordered().map(b => (b.kind || b.type) + ':' + (b.title || '') + ':' + b.text));
  await g.click('#newNoteBtn'); await g.wait(400); await g.keyboard.type('Before'); await g.keys('Control+Enter'); await paste('\\begin{theorem}[CLT]\nLet $x$ be.\n\\end{theorem}\n\\begin{proof}\nEasy.\n\\end{proof}'); assert.deepEqual(await all(), ['p::Before', 'thm:CLT:Let $x$ be.', 'proof::Easy.']);
  await g.keys('Control+z'); assert(!(await all()).some(x => /CLT/.test(x))); await g.keys('Escape', 'Escape'); await g.click('#newNoteBtn'); await g.wait(400); await paste('\\begin{itemize}\n\\item one\n\\item two\n\\end{itemize}'); await g.keys('Escape'); assert.equal((await all()).length, 1); assert.deepEqual(await g.$$eval('#blocks li', L => L.map(x => x.textContent.trim())), ['one', 'two']);
});
T('Settings: a busy or broken service is not “check your connection”', async g => {
  for (const [code, say] of [[429, 'Too many requests. Try again in a minute.'], [500, 'Anthropic isn’t answering. Try again.']]) { await g.context().route(/api\.anthropic\.com/, r => r.fulfill({ status: code, headers: { 'access-control-allow-origin': '*' }, body: '{}' })); await g.evaluate(() => { __web.settings(); }); await g.fill('.wdlg [data-k=key]', 'sk-ant-x'); await g.click('.wdlg [data-x=savekey]'); await g.wait(400); assert.equal(await g.innerText('.wdlg [data-k=cmsg]'), say); await g.keys('Escape'); }
});
// ---------------------------------------------------------------- a backup put back (tests/restore: the browser's own database is read, not what the page shows)
const dump = g => g.evaluate(() => new Promise(ok => { const q = indexedDB.open('lecture-notebook'); q.onsuccess = () => { const o = q.result.transaction('docs').objectStore('docs'), k = o.getAllKeys(), v = o.getAll(); v.onsuccess = () => { q.result.close(); ok(Object.fromEntries(k.result.map((x, i) => [x, v.result[i]]))); }; }; }));
const texts = (d, id) => Object.entries(d).filter(([k]) => k.startsWith('docs/' + id + '/blocks/')).map(([, b]) => b.text).sort(), vers = (d, id) => Object.entries(d).filter(([k]) => k.startsWith('docs/' + id + '/versions/')).map(([, v]) => v);
const pick = async (g, docs) => { const [fc] = await Promise.all([g.waitForEvent('filechooser'), g.evaluate(() => { window.__web.restore(); })]); await fc.setFiles({ name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ app: 'lecture-notebook', docs })) }); };
const B = (id, text, pos, o) => Object.assign({ id, type: 'p', text, pos }, o), st = n => ({ t: 'pen', c: '#000', w: 2, q: 4, z: 'S' + n });
const OLD = { 'docs/r1': { id: 'r1', title: 'Old', updated: '1' }, 'docs/r1/blocks/a': B('a', 'one', 1), 'docs/r1/blocks/i': { id: 'i', type: 'ink', pos: 3, ink: { w: 850, h: 200, nx: 1, strokes: [st(1)] } }, 'docs/r1/inkx/i-1': { b: 'i', i: 1, strokes: [st(2)] }, 'docs/r1/chat/log': { updated: '1', msgs: [{ role: 'user', text: 'q' }] },
  'docs/r2': { id: 'r2', title: 'Same', updated: '1' }, 'docs/r2/blocks/s': B('s', 'same', 1), 'courses/c': { name: 'C', readings: [{ id: 'x', kind: 'link' }] }, 'courses/c/ann/x': { updated: '1', box: [{ id: 'k1', text: 'old' }] } };
const NOW = Object.assign({}, OLD, { 'docs/r1/blocks/a': B('a', 'one, edited', 1), 'docs/r1/blocks/z': B('z', 'added since', 2), 'docs/r1/blocks/i': { id: 'i', type: 'ink', pos: 3, ink: { w: 850, h: 200, nx: 2, strokes: [st(1)] } }, 'docs/r1/inkx/i-2': { b: 'i', i: 2, strokes: [st(3)] }, 'docs/r1/chat/log': { updated: '2', msgs: [{ role: 'user', text: 'q' }, { role: 'assistant', text: 'newer' }] },
  'courses/c': { name: 'C', readings: [{ id: 'x', kind: 'link' }, { id: 'y', kind: 'link' }] }, 'courses/c/ann/x': { updated: '2', box: [{ id: 'k2', text: 'new' }] } });
const seedNow = async g => { await g.evaluate(d => window.__web.restoreData({ docs: d }), NOW); await g.reload(); await g.waitForSelector('#blocks .blk'); await g.wait(500); };
T('restore: the backup replaces the note, and what was here stays as a version', async g => {
  await seedNow(g); await pick(g, OLD); await g.waitForSelector('.wdlg .go'); assert.match(await g.innerText('.wdlg'), /Replace 1 note with/); await Promise.all([g.waitForNavigation(), g.click('.wdlg .go')]); await g.waitForSelector('#blocks .blk'); await g.wait(500);
  const d = await dump(g); assert.deepEqual(texts(d, 'r1').filter(Boolean), ['one']); assert(!d['docs/r1/inkx/i-2']); const v = vers(d, 'r1'); assert.equal(v.length, 1); assert.deepEqual(v[0].blocks.map(b => b.text).filter(Boolean).sort(), ['added since', 'one, edited']); assert.equal(v[0].blocks.find(b => b.ink).ink.strokes.length, 3, 'the whole drawing');
  assert.equal(vers(d, 'r2').length, 0, 'a note that is the same is left alone'); assert.equal(d['docs/r1/chat/log'].msgs.length, 2, 'the newer chat'); assert.deepEqual(d['courses/c'].readings.map(r => r.id), ['x', 'y']); assert.deepEqual(d['courses/c/ann/x'].box.map(b => b.id).sort(), ['k1', 'k2']);
  await g.evaluate(() => NB.openDoc('r1')); await g.wait(500); await g.click('#barMore'); await g.menu(/^Versions/); const row = g.locator('.vrow', { hasText: 'Before restoring a backup' });
  await g.evaluate(() => { window.painted = []; const p = __nb.Ink.paint; __nb.Ink.paint = function (b, k) { if (b.closest('.modal')) painted.push(k.strokes.length); return p.apply(this, arguments); }; }); await row.locator('[data-v=peek]').click(); await g.wait(); assert.deepEqual(await g.evaluate(() => painted), [3], 'the preview shows the drawing'); await g.locator('.modal [data-x=cancel]').last().click();
  await row.locator('[data-v=restore]').click(); await g.wait(900); assert.deepEqual(texts(await dump(g), 'r1').filter(Boolean), ['added since', 'one, edited'], 'and back again'); assert.deepEqual(await g.strokes(), [3]);
});
T('restore: a paragraph you changed, or only the name, is the backup’s again; it says so', async g => {
  await seedNow(g); await g.evaluate(d => window.__web.restoreData({ docs: d }), OLD); // (all else is as in the backup)
  const back = async () => { await pick(g, OLD); await g.waitForSelector('.wdlg .go'); assert.match(await g.innerText('.wdlg'), /Replace 1 note with/); await Promise.all([g.waitForNavigation(), g.click('.wdlg .go')]); await g.waitForSelector('.toast'); assert.match(await g.innerText('.toast'), /Restored/); await g.wait(400); };
  await g.evaluate(() => NB.openDoc('r2')); await g.wait(400); await g.locator('#b-s .view').click(); await g.keyboard.press('End'); await g.keyboard.type(' OOPS'); await back();
  let d = await dump(g); assert.deepEqual(texts(d, 'r2'), ['same']); assert.deepEqual(vers(d, 'r2').map(v => v.blocks[0].text), ['same OOPS']);
  await g.evaluate(() => { const m = NB.state.docs.get('r2'); m.title = 'New name'; NB.Store ? NB.Store.saveDoc(m) : window.__nb.Store.saveDoc(m); }); await g.wait(300); await back();
  d = await dump(g); assert.equal(d['docs/r2'].title, 'Same'); assert(vers(d, 'r2').some(v => v.label === 'Before restoring a backup: New name'));
});
T('restore: no space, or Cancel, changes nothing', async g => {
  await seedNow(g); const was = await dump(g);
  await pick(g, OLD); await g.click('.wdlg [data-a=no]'); await g.wait(200); assert.deepEqual(await dump(g), was);
  await g.evaluate(() => { const p = IDBObjectStore.prototype.put; let n = 0; IDBObjectStore.prototype.put = function (...a) { if (this.name === 'docs' && ++n > 2) throw new DOMException('full', 'QuotaExceededError'); return p.apply(this, a); }; window.unfull = () => { IDBObjectStore.prototype.put = p; }; });
  await pick(g, OLD); await g.click('.wdlg .go'); await g.waitForFunction(() => /Not enough space\. Nothing was restored/.test((document.querySelector('.wdlg') || {}).innerText || '')); assert.deepEqual(await dump(g), was);
  await g.click('.wdlg .go'); await g.evaluate(() => window.unfull()); await g.evaluate(() => NB.openDoc('r2')); await g.wait(400); await g.locator('#b-s .view').click(); await g.keyboard.press('End'); await g.keyboard.type(' more'); await g.wait(1500); assert.deepEqual(texts(await dump(g), 'r2'), ['same more'], 'saving goes on');
});
T('restore: a full backup put back onto itself changes nothing', async g => {
  await seedNow(g); await g.evaluate(() => { window.__nbBackupFile(); }); const f = await g.file(() => g.click('[data-bk=all]')); const was = await dump(g);
  const [fc] = await Promise.all([g.waitForEvent('filechooser'), g.evaluate(() => { window.__web.restore(); })]); await Promise.all([g.waitForNavigation(), fc.setFiles({ name: 'b.zip', mimeType: 'application/zip', buffer: f.data })]); await g.waitForSelector('#blocks .blk'); await g.wait(500); assert.deepEqual(await dump(g), was);
});
T('drawing alone', async g => {
  const r = await g.evaluate(src => { const { base, state, saved, put } = eval('(' + src + ')()'); put([{ id: 'k', type: 'ink', ink: { w: 1000, h: 420, bg: 'plain', strokes: [], shapes: [] } }]);
    const D = window.D = window.NBDrawing({ ...base, snap: 0, record: 0, change: (l, ids, f) => f(), undo: 0, redo: 0, closePops: () => {}, openMenu: 0, modal: 0, RT: { is: () => false }, renderBlock: 0, NBSTATS: {}, renderAll: 0, newBlock: 0, posAfter: 0, clearSel: () => {}, selIds: () => [], openDoc: 0, renderSide: 0, docLinkHtml: 0,
      parseJSONReply: 0, normClaude: 0, inkFromDiagram: 0, normBlocks: 0, insertBlocksAfter: 0, inkMode: 0, setInkMode: 0, cvErr: 0, prevBlocksText: 0, inkTranscribeRules: 0, inkFixCount: 0, photoAI: 0, getSample: 0, aiModelPref: 0, aiModelOpts: 0, aiModelPicker: 0, aiModelRead: 0, pickPrintout: 0, normalizeImage: 0, storeImage: 0,
      cmtDrafts: {}, freshCmts: new Set(), setCmtsHidden: 0, layoutCmts: () => {}, jumpTo: 0, refreshCmtCards: 0, Panel: {}, TZ: {} });
    const el = document.createElement('div'); el.id = 'b-k'; el.className = 'blk blk-ink'; document.getElementById('blocks').append(el); state.editing = 'k'; el.innerHTML = D.Ink.boxHtml(state.blocks.get('k'), 'edit'); el.firstChild.style.cssText = 'width:600px;height:250px;position:relative'; D.Ink.wire(el, 'k', 'edit'); window.saved = saved; window.st = state; return !!el.querySelector('canvas'); }, alone.toString());
  assert(r, 'no canvas'); await g.stroke('.drawbox.edit', 60, 60, 260, 120); await g.shot('drawing-alone');
  const s = await g.evaluate(() => ({ n: st.blocks.get('k').ink.strokes.length, undo: st.undo.length, saved: saved.length, pts: D.sPts(st.blocks.get('k').ink.strokes[0]).length })); assert.equal(s.n, 1); assert.equal(s.undo, 1); assert(s.saved >= 1 && s.pts >= 6, JSON.stringify(s));
}, { alone: 1 });
T('export and import alone: blocks to LaTeX and back', async g => {
  const r = await g.evaluate(src => { const { base, put } = eval('(' + src + ')()'); put([{ id: 'a', type: 'h1', text: 'Limits' }, { id: 'b', type: 'box', kind: 'thm', title: 'Weak law', text: 'The mean $x_n$ converges.' }, { id: 'c', type: 'p', text: 'So **it** works.' }]);
    const I = window.NBImport({ ...base, undo: 0, newBlock: (type, x) => ({ id: base.uid(), type, ...x }), openDoc: 0, newTarget: 0, renderSide: 0, insertBlocksAfter: 0, modal: 0 });
    const E = window.NBExport({ ...base, modal: 0, tile: 0, SHP: {}, shpGeo: 0, HL_COLORS: [], sPts: 0, BOXY: new Set(), LINEY: new Set(), lblHtml: 0, hexRgb: 0, Ink: { has: () => false }, texSigOf: I.texSigOf }); const t = E.docLatex({}); return { t, b: I.texToBlocks(t, {}) }; }, alone.toString());
  assert.match(r.t, /\{nbthm\}[\s\S]*converges/); const s = JSON.stringify(r.b); for (const w of [/Limits/, /Weak law/, /x_\{?n/, /works/]) assert.match(s, w);
}, { alone: 1 });
T('saving alone: a note and its blocks, read back by a second copy', async g => {
  const r = await g.evaluate(async src => { const { base, state } = eval('(' + src + ')()'); const mk = () => window.NBSaving({ ...base, snap: 0, record: 0, undo: 0, openMenu: 0, modal: 0, viewHtml: 0, renderAll: () => {}, openDoc: 0, hash: s => s, renderSide: () => {}, fmtDate: s => s, fmtAgo: s => s, INK_CHUNK: 500, chunkSig: p => p.length, saveFile: 0, StudyDB: { get: async () => null } });
    const S = mk(); await S.Store.init(); S.Store.saveDoc({ id: 'alone1', title: 'Kept' }); S.Store.saveBlock('alone1', { id: 'b1', type: 'p', text: 'Kept words', pos: 1 }, 0); S.Store.saveBlock('alone1', { id: 'b2', type: 'p', text: 'Gone', pos: 2 }, 0); S.Store.deleteBlock('alone1', 'b2'); await S.Store.saveVersion('alone1', 'v', [{ id: 'b1', type: 'p', text: 'Kept words' }]); S.Store.flushAll(); await new Promise(f => setTimeout(f, 700));
    const S2 = mk(); await S2.Store.init(); return { mode: S2.Store.mode, b: (await S2.Store.blocksOf('alone1')).map(b => b.text), v: (await S2.Store.versions('alone1')).length }; }, alone.toString());
  assert.deepEqual(r.b, ['Kept words'], JSON.stringify(r)); assert.equal(r.v, 1);
}, { alone: 1 });

(async () => {
  const srv = process.env.NB_URL ? null : await serve(), url = process.env.NB_URL || 'http://localhost:' + srv.address().port + '/', b = await chromium.launch(); let bad = 0;
  for (const t of tests) { if (only && !t.name.includes(only)) continue;
    const c = await b.newContext({ viewport: { width: 1360, height: 850 }, acceptDownloads: true }), g = kit(await c.newPage()), errs = []; g.setDefaultTimeout(8000);
    await c.route(u => !u.href.startsWith(url), r => r.abort()); if (t.opts.alone) await c.route('**/js/app.js', r => r.fulfill({ contentType: 'text/javascript', body: '' })); await c.addInitScript(lock); g.on('pageerror', e => errs.push(String(e.stack || e).slice(0, 400)));
    try { await g.goto(url); if (!t.opts.alone) await g.waitForSelector('#blocks .blk'); await g.wait(600); await t.fn(g); assert.deepEqual(errs, [], 'page errors'); console.log('ok   ' + t.name); }
    catch (e) { bad++; console.log('FAIL ' + t.name + '\n     ' + String(e.message).split('\n').slice(0, 12).join('\n     ') + (errs.length ? '\n     page errors: ' + errs : '')); await g.shot('fail-' + tests.indexOf(t)); }
    await c.close(); }
  await b.close(); if (srv) srv.close(); console.log(bad ? bad + ' failed' : 'all passed'); process.exit(bad ? 1 : 0);
})();
