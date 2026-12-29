// The page around the notes, in a real browser: run with `node tests/shell.test.js [name]` (needs Playwright; NB_URL tests a copy that is already served).
const { chromium, devices } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
const ROOT = path.join(__dirname, '..'), only = process.argv[2], tests = [], T = (name, fn, opts) => tests.push({ name, fn, opts });
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.wasm': 'application/wasm' };
const serve = () => new Promise(ok => { const s = http.createServer((q, r) => { let f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0])); if (f.endsWith(path.sep)) f += 'index.html';
  fs.readFile(f, (e, d) => { r.writeHead(e ? 404 : 200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); r.end(e ? '' : d); }); }).listen(0, () => ok(s)); });

// ---- helpers put on the page object
function kit(g) {
  g.wait = (ms = 250) => g.waitForTimeout(ms);
  g.blocks = () => g.$$eval('#blocks .blk', L => L.map(x => (x.className.match(/blk-(\w+)/) || [])[1] + ':' + (x.querySelector('.view') || x).innerText.replace(/[\u200b\s]+/g, ' ').trim()));
  g.keys = async (...ks) => { for (const k of ks) { await g.keyboard.press(k); await g.wait(120); } };
  g.atEnd = async () => { const b = await g.locator('#blocks .blk').last().boundingBox(); await g.mouse.click(b.x + 60, b.y + b.height + 14); await g.wait(120); }; // a click under the last block writes there
  g.note = async (...lines) => { await g.click('#newNoteBtn'); await g.wait(400); for (let i = 0; i < lines.length; i++) { if (i) await g.keyboard.press('Control+Enter'); await g.keyboard.type(lines[i]); } await g.keys('Escape', 'Escape'); };
  g.menu = async (...labels) => { for (const l of labels) { await g.locator('.menu button').filter({ hasText: l }).first().click(); await g.wait(120); } };
  g.course = async name => { await g.click('#newMoreBtn'); await g.menu(/^Course$/); await g.keyboard.type(name); await g.keys('Enter'); await g.click(`[data-first="${name}"]`); await g.wait(400); };
  g.side = () => g.$$eval('#sideBody .folder', L => Object.fromEntries(L.map(f => [f.dataset.course, [...f.querySelectorAll('.docrow b')].map(x => x.textContent)])));
  g.select = async (i, from, to) => { const p = await g.evaluate(([i, from, to]) => { const v = document.querySelectorAll('#blocks .blk')[i].querySelector('.view'), t = document.createTreeWalker(v, 4).nextNode(), r = document.createRange(); r.setStart(t, from); r.setEnd(t, to); const b = r.getBoundingClientRect(); return [b.left, b.right, b.top + b.height / 2]; }, [i, from, to]);
    await g.mouse.move(p[0] + 1, p[2]); await g.mouse.down(); await g.mouse.move(p[1], p[2], { steps: 5 }); await g.mouse.up(); await g.wait(350); };
  g.inside = async sel => { const bad = await g.$$eval(sel, L => L.filter(x => x.offsetWidth).map(x => { const r = x.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].map(Math.round); }).filter(r => r[0] < 0 || r[1] < 0 || r[2] > innerWidth || r[3] > innerHeight)); assert.deepEqual(bad, [], sel + ' leaves the window'); assert(await g.locator(sel).count(), sel + ' is not open'); };
  g.drag = async (a, b, dy = 0) => { const x = await g.locator(a).first().boundingBox(), y = await g.locator(b).first().boundingBox(); const gx = x.x + Math.min(30, x.width / 2); await g.mouse.move(gx, x.y + x.height / 2); await g.mouse.down(); await g.mouse.move(gx + 8, x.y + x.height / 2 + 8, { steps: 3 }); await g.mouse.move(y.x + 60, y.y + y.height / 2 + dy, { steps: 8 }); await g.wait(100); await g.mouse.up(); await g.wait(); };
  return g;
}

T('first visit: one starter note, no dialog', async g => {
  assert.equal(await g.locator('.modal').count(), 0); assert.equal(await g.inputValue('#dtitle'), 'Start here'); assert(!await g.locator('#starter').isVisible(), 'New note is in the sidebar');
});
T('first visit on a phone: New note over the starter note, until it is dismissed', async g => {
  assert(await g.locator('#starter [data-st=new]').isVisible()); await g.locator('#starter button').last().tap(); await g.wait(); assert(!await g.locator('#starter').isVisible());
  await g.reload(); await g.wait(1200); assert(!await g.locator('#starter').isVisible(), 'stays dismissed');
}, { phone: 1 });
T('Ask and Reading: from the top bar, one row at the top of the panel; an empty line asks about the note', async g => {
  await g.note('Alpha'); await g.keys('Control+Enter'); await g.atEnd(); assert.equal(await g.evaluate(() => NB.state.blocks.get(NB.state.editing).text), ''); await g.click('#chatBtn'); await g.wait(400); assert.equal(await g.locator('.askbox').count(), 0); assert(await g.locator('#chatIn').isVisible());
  assert.deepEqual(await g.$$eval('.rmain .rhead button', L => L.filter(x => x.offsetWidth).map(x => x.getAttribute('aria-label'))), ['New chat', 'History', 'Chat settings', 'Close panel']); assert.equal(await g.locator('.chead').count(), 0);
  await g.click('#rtools [data-cx=hist]'); assert(await g.locator('.hsearch').isVisible()); assert(!await g.locator('#rtools').isVisible()); await g.click('[data-cx=back]'); assert(await g.locator('#rtools').isVisible());
  await g.click('#readBtn'); await g.wait(); assert(!await g.locator('#rtools').isVisible()); assert.equal(await g.innerText('#addLink'), 'Link'); await g.click('#chatBtn'); await g.wait(); assert(await g.locator('#chatIn').isVisible());
});
T('phone, while you type: formatting and the block menu are in the ⋯ at the top, nothing over the text or the keyboard', async g => {
  await g.locator('#blocks .blk .view').first().tap(); await g.wait(500); assert(!await g.locator('.blk.editing .more').isVisible()); await g.locator('#typebar [data-f=block]').tap(); await g.wait(); await g.inside('.menu'); assert.match(await g.innerText('.menu'), /Turn into/);
  await g.keys('Escape', 'Escape', 'Escape'); await g.tap('#sideBtn'); await g.wait(400); await g.tap('#newNoteBtn'); await g.wait(600); await g.keyboard.type('one two'); await g.keys('Shift+Control+ArrowLeft'); await g.wait(400); assert(!await g.locator('#fmtbar').isVisible());
  await g.tap('#typebar [data-f=block]'); await g.wait(); await g.tap('.menu [data-r=bold]'); await g.wait(); await g.inside('.menu'); assert.equal(await g.getAttribute('.menu [data-r=bold]', 'aria-pressed'), 'true'); await g.keys('Escape'); await g.keyboard.type('2'); await g.tap('#typebar [data-f=done]'); await g.wait(400);
  assert.equal(await g.evaluate(() => [...__nb.state.blocks.values()][0].text), 'one *2*'); assert.equal(await g.evaluate(() => document.activeElement.tagName), 'BODY'); assert(!await g.locator('#typebar').isVisible()); assert(await g.locator('#barMore').isVisible());
}, { phone: 1 });
T('phone: the page ends above the keyboard, and the top bar stays', async g => {
  const kb = (h, y) => g.evaluate(([h, y]) => { const vv = visualViewport, H = document.documentElement.clientHeight; Object.defineProperty(vv, 'height', { value: H - h, configurable: true }); Object.defineProperty(vv, 'pageTop', { value: y, configurable: true }); vv.dispatchEvent(new Event('resize')); }, [h, y]), box = s => g.$eval(s, e => { const r = e.getBoundingClientRect(); return [r.top, r.bottom]; });
  await g.locator('#blocks .blk .view').last().tap(); await g.wait(400); await kb(330, 200); await g.wait(400); const H = await g.evaluate(() => innerHeight), a = await box('.app'), b = await box('header.bar'), c = await box('.blk.editing'); assert.deepEqual(a, [200, H - 130]); assert.equal(b[0], 200); assert(c[0] >= b[1] && c[1] <= a[1], 'the line you type in shows');
  await g.setViewportSize({ width: 912, height: 420 }); await g.wait(500); assert(await g.locator('#typebar [data-f=done]').isVisible(), 'on its side too');
  await g.setViewportSize({ width: 390, height: 760 }); await g.wait(500);
  await g.tap('#typebar [data-f=done]'); await kb(0, 0); await g.wait(); assert.deepEqual(await box('.app'), [0, H]);
}, { phone: 1 });
T('a title’s name typed over: the lines under it stay as they are', async g => {
  for (const [t, to] of [['Lecture 3 — Multivariate Normal — conditionals', 'Lecture 3b — Multivariate Normal — conditionals'], ['Lecture 4 — Normal — Fri 11/21/25 — more (copy)', 'Lecture 4b — Normal — Fri 11/21/25 — more (copy)']]) {
    await g.click('#newNoteBtn'); await g.wait(400); await g.locator('#dtshow:not([hidden]) b, #dtitle:not(.asleep)').first().click(); await g.keys('Control+a'); await g.keyboard.type(t); await g.keys('Enter'); await g.wait();
    await g.click('#dtshow b'); await g.keys('End'); await g.keyboard.type('b'); await g.wait(); assert.equal(await g.inputValue('#dtitle'), to); await g.keys('Backspace'); assert.equal(await g.inputValue('#dtitle'), t); await g.keys('Enter'); }
});
T('Find goes away with the note it was opened in', async g => {
  await g.note('Alpha beta'); await g.keys('Control+f'); await g.keyboard.type('beta'); await g.wait(); assert(await g.locator('#findbar').isVisible()); await g.click('#newNoteBtn'); await g.wait(400); assert(!await g.locator('#findbar').isVisible());
});
T('notes and courses: create, move, rename, reorder, trash', async g => {
  await g.course('Stat 210'); await g.keyboard.type('one'); await g.course('Math 55'); await g.keyboard.type('two'); await g.click('#newNoteBtn'); await g.wait(400); await g.keyboard.type('three');
  let s = await g.side(); assert.deepEqual(s['Math 55'], ['Lecture 2', 'Lecture 1']); assert.deepEqual(s['Stat 210'], ['Lecture 1']);
  await g.drag('#sideBody .docrow:has-text("Lecture 2")', '#sideBody .fhead[data-course="Stat 210"]'); // (while the text just typed is still being saved)
  s = await g.side(); assert.deepEqual(s['Math 55'], ['Lecture 1']); assert(s['Stat 210'].includes('Lecture 2')); assert.equal(await g.inputValue('#dcourse'), 'Stat 210');
  await g.drag('#sideBody .fhead[data-course="Stat 210"]', '#sideBody .fhead[data-course="Math 55"]', -8); assert.deepEqual(Object.keys(await g.side()).slice(0, 2), ['Stat 210', 'Math 55']);
  await g.drag('#sideBody .fhead[data-course="Stat 210"]', '#sideBody .fhead[data-course="Math 55"]'); assert.deepEqual(Object.keys(await g.side()).slice(0, 2), ['Math 55', 'Stat 210'], 'down onto the next one: after it'); await g.drag('#sideBody .fhead[data-course="Stat 210"]', '#sideBody .fhead[data-course="Math 55"]'); assert.deepEqual(Object.keys(await g.side()).slice(0, 2), ['Stat 210', 'Math 55'], 'and up again');
  await g.dblclick('#sideBody .fhead[data-course="Math 55"] b'); await g.wait(); await g.keys('Control+a'); await g.keyboard.type('Math 56'); await g.keys('Enter'); await g.wait(); assert.deepEqual((await g.side())['Math 56'], ['Lecture 1']);
  await g.locator('#sideBody .docrow:has-text("Lecture 2")').click({ button: 'right' }); await g.menu('Move to Trash'); assert(!(await g.side())['Stat 210'].includes('Lecture 2'));
  await g.locator('.toast button').click(); await g.wait(); assert((await g.side())['Stat 210'].includes('Lecture 2'), 'Undo brings it back');
  await g.fill('#docSearch', 'three'); await g.waitForSelector('.fts-hit'); assert.match(await g.innerText('.fts-d'), /Stat 210 · Lecture 2/);
});
T('a note opened from the list stays under the pointer; moving it can be undone; its name is typed from the start', async g => {
  await g.course('Aaa'); await g.course('Bbb'); await g.click('#sideBody .fhead[data-course="Aaa"]').catch(() => {}); await g.wait(500); if (!await g.locator('.folder[data-course="Aaa"] .docrow').count()) { await g.click('#sideBody .fhead[data-course="Aaa"]'); await g.wait(500); }
  await g.locator('.folder[data-course="Aaa"] .docitem').click(); await g.wait(400); const row = g.locator('.folder[data-course="Bbb"] .docrow'), y = (await row.boundingBox()).y; await row.locator('.docitem').click(); await g.wait(500); assert.equal((await row.boundingBox()).y, y, 'the course you left stays open');
  await row.hover(); await row.locator('.more').click(); await g.menu('Move to', /^Aaa$/); assert.equal(await g.inputValue('#dcourse'), 'Aaa'); assert.match(await g.innerText('.toast'), /^Moved Lecture 1 to Aaa/); await g.click('.toast button'); await g.wait(); assert.equal(await g.inputValue('#dcourse'), 'Bbb');
  await row.hover(); await row.locator('.more').click(); await g.menu('Rename'); assert.equal(await row.locator('.more').isVisible(), false); assert.equal(await g.evaluate(() => document.activeElement.scrollLeft), 0); await g.keys('Escape');
});
T('search: one heading for each note, three places and the rest on a press; a hit opens a small Find bar', async g => {
  await g.note('duck a', 'duck b', 'duck c', 'duck d', 'duck e'); await g.fill('#docSearch', 'duck'); await g.waitForSelector('.fts-more'); assert.equal(await g.locator('.fts-d').count(), 1); assert.equal(await g.innerText('.fts-d i'), '5'); assert.equal(await g.innerText('.fts-more'), '2 more');
  await g.click('.fts-more'); await g.wait(); assert.equal(await g.locator('.fts-hit').count(), 5); await g.click('.fts-hit >> nth=1'); await g.wait(500); assert(!await g.locator('#replIn').isVisible()); await g.keys('Control+f'); assert(await g.locator('#replIn').isVisible());
});
T('title and course typed just before the page closes are kept', async g => {
  await g.click('#newNoteBtn'); await g.wait(400); await g.locator('#dtshow:not([hidden]) b, #dtitle:not(.asleep)').first().click(); await g.keys('End'); await g.keyboard.type(' Zebra'); await g.reload(); await g.wait(1200); assert.match(await g.inputValue('#dtitle'), /Zebra$/);
  await g.click('#dcourse'); await g.keyboard.type('Zoo 1'); await g.reload(); await g.wait(1200); assert.equal(await g.inputValue('#dcourse'), 'Zoo 1');
});
T('a message goes away when another note opens, so its Undo cannot act there', async g => {
  await g.note('one'); await g.evaluate(() => window.NB.toast('Did it', 'Undo', () => {})); assert.equal(await g.locator('.toast').count(), 1); await g.click('#newNoteBtn'); await g.wait(); assert.equal(await g.locator('.toast').count(), 0);
});
T('search finds words of a note left a moment ago; writing in the next note does not hide them', async g => {
  await g.note('one'); await g.note('two'); await g.fill('#docSearch', 'flamingo'); await g.wait(600); await g.fill('#docSearch', ''); const [b, a] = (await g.evaluate(() => [...window.NB.state.docs.values()].sort((x, y) => y.created.localeCompare(x.created)).map(d => d.id)));
  for (const [id, w] of [[a, ' flamingo'], [b, ' x']]) { await g.click(`[data-open="${id}"]`); await g.wait(400); await g.locator('#blocks .blk .view').first().click(); await g.keys('Control+End'); await g.keyboard.type(w); await g.wait(900); }
  await g.fill('#docSearch', 'flamingo'); await g.waitForSelector('.fts-hit'); const t = await g.evaluate(i => window.NB.state.docs.get(i).updated, a); await g.wait(4200); assert.notEqual(await g.evaluate(i => window.NB.state.docs.get(i).updated, a), t);
});
T('blocks: insert by /, by + and by prefix; turn into; undo and redo', async g => {
  await g.note('Alpha', 'Beta'); await g.atEnd(); await g.keyboard.type('/theo'); await g.wait(); await g.keys('Enter'); await g.keyboard.type('Big one'); await g.keys('Enter'); await g.keyboard.type('All is well.'); await g.keys('Escape', 'Escape');
  assert.deepEqual(await g.blocks(), ['p:Alpha', 'p:Beta', 'box:Theorem 1 Big one All is well.']);
  await g.keys('Control+z'); await g.keys('Control+z'); await g.keys('Control+z'); assert.deepEqual(await g.blocks(), ['p:Alpha', 'p:Beta']); await g.keys('Control+Shift+z', 'Control+Shift+z', 'Control+Shift+z'); assert.equal((await g.blocks())[2], 'box:Theorem 1 Big one All is well.');
  await g.locator('#blocks .blk').nth(1).hover(); await g.locator('#blocks .blk').nth(1).locator('[title="Insert a block"]').click(); await g.wait(); await g.inside('.pop.ins');
  const first = await g.$$eval('.pop.ins button', L => L.slice(0, 8).map(x => x.innerText.trim())); assert.deepEqual(first, ['Text', 'H1', 'H2', 'H3', 'Equation', 'Definition', 'Theorem', 'Example']);
  assert(await g.$eval('.pop.ins', p => p.offsetHeight < 330 && p.querySelector('.inslist').scrollHeight <= p.querySelector('.inslist').clientHeight + 1), 'every kind of block shows without scrolling');
  await g.keyboard.type('exam'); await g.keys('Enter'); await g.keys('Enter'); await g.keyboard.type('Like this.'); await g.keys('Escape', 'Escape'); assert.match((await g.blocks())[2], /^box:Example.*Like this/);
  await g.locator('#blocks .blk').nth(0).click({ button: 'right' }); await g.menu('Turn into', /^Definition/); await g.keys('Escape', 'Escape'); assert.match((await g.blocks())[0], /^box:Definition 1.*Alpha/); await g.keys('Control+z'); assert.equal((await g.blocks())[0], 'p:Alpha');
});
T('formatting: the bar on selected words, comment, undo', async g => {
  await g.note('The mean converges to the truth.'); await g.select(0, 4, 8); await g.inside('#fmtbar'); await g.click('#fmtbar [data-f=bold]'); await g.wait(); await g.keys('Escape', 'Escape');
  assert.equal(await g.innerText('#blocks .view b, #blocks .view strong'), 'mean'); await g.keys('Control+z'); assert.equal(await g.locator('#blocks .view b, #blocks .view strong').count(), 0);
  await g.select(0, 4, 8); await g.click('#fmtbar [data-f=comment]'); await g.wait(); await g.keyboard.type('of what?'); await g.keys('Control+Enter'); assert.equal(await g.locator('.cmts .cmt').count(), 1);
  await g.click('#barMore'); await g.menu('Show', /^Comments$/); assert.equal(await g.innerText('#showCmts'), 'Show 1 comment'); assert(!await g.locator('.cmts').isVisible()); assert(!await g.locator('.cmk').isVisible()); await g.click('#showCmts'); await g.click('.cmk'); assert(await g.locator('.cmt.sel:visible').count());
});
T('the headings at the right edge mark the one you went to', async g => {
  const L = []; for (let i = 1; i < 5; i++) L.push('# Part ' + i, ...Array(9).fill('Words here.')); await g.note(...L); await g.wait(700); const A = g.locator('#noteBody .ol a.h1'); await g.click('#tOutline'); await g.wait();
  for (const i of [1, 2]) { await A.nth(i).click(); await g.wait(900); assert.match(await g.evaluate(() => document.querySelector('#jump [aria-current]').textContent), new RegExp('Part ' + (i + 1))); }
});
T('the @ list draws formulas and never shows their source', async g => {
  await g.note('def: Norm of $\\alpha$', 'see '); const b = g.locator('#blocks .blk .view').last(); await b.click(); await g.keys('End'); await g.keyboard.type(' @'); await g.waitForSelector('.pop.ac .katex'); assert(!/\$/.test(await g.$eval('.pop.ac', x => { x = x.cloneNode(true); x.querySelectorAll('.katex').forEach(k => k.remove()); return x.textContent; })));
});
T('several blocks: select, drag, move, duplicate, delete, undo', async g => {
  await g.note('A', 'B', 'C', 'D'); await g.locator('#blocks .blk').nth(0).hover(); await g.drag('#blocks .blk:nth-child(1) [title^="Click for the block menu"]', '#blocks .blk:nth-child(3)', 14);
  assert.deepEqual(await g.blocks(), ['p:B', 'p:C', 'p:A', 'p:D']); await g.keys('Control+z'); assert.deepEqual(await g.blocks(), ['p:A', 'p:B', 'p:C', 'p:D']);
  await g.keys('Control+a'); await g.inside('#selbar'); assert.equal(await g.locator('#blocks .blk.sel').count(), 4); await g.keys('Delete'); assert.equal((await g.blocks()).filter(x => /[A-D]$/.test(x)).length, 0); await g.keys('Control+z'); assert.equal((await g.blocks()).length, 4);
  await g.locator('#blocks .blk').nth(1).click({ button: 'right' }); await g.click('.menu [aria-label=Duplicate]'); assert.deepEqual(await g.blocks(), ['p:A', 'p:B', 'p:B', 'p:C', 'p:D']); await g.keys('Alt+ArrowDown'); assert.deepEqual(await g.blocks(), ['p:A', 'p:B', 'p:C', 'p:B', 'p:D']);
});
T('paste: headings become headings, one undo takes it all back', async g => {
  await g.note('A'); await g.atEnd(); await g.wait(); const was = await g.blocks();
  await g.evaluate(() => { const d = new DataTransfer(); d.setData('text/plain', '# Limits\n\nOne.\n\nTwo.\n\n## Rules\n\nThree.'); document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); }); await g.wait();
  assert.deepEqual((await g.blocks()).map(x => x.split(':')[0]), ['p', 'h1', 'p', 'h2', 'p']); await g.keys('Escape', 'Control+z'); assert.equal((await g.blocks()).length, was.length);
});
T('a note is stored as written, and comes back the same after a reload', async g => {
  await g.note('First', 'Second', 'Third'); await g.wait(1200); await g.reload(); await g.wait(1500); assert.deepEqual(await g.blocks(), ['p:First', 'p:Second', 'p:Third'], 'separate blocks stay separate'); assert.equal(await g.inputValue('#dtitle'), 'Lecture 1');
});
T('Notes | Recall', async g => {
  await g.evaluate(() => { const R = window.RecallView = window.RecallView || { show() {}, hide() {} }; window.calls = []; for (const k of ['show', 'hide']) { const f = R[k]; R[k] = function (...a) { calls.push(k); return f.apply(this, a); }; } });
  await g.note('Some words'); await g.evaluate(() => { calls.length = 0; }); await g.click('#viewSeg [data-nv=recall]'); await g.wait();
  assert(!await g.locator('#blocks').isVisible()); assert.equal(await g.getAttribute('#viewSeg [data-nv=recall]', 'aria-pressed'), 'true');
  await g.click('#viewSeg [data-nv=notes]'); await g.wait(); assert(await g.locator('#blocks').isVisible()); assert.deepEqual(await g.evaluate(() => [calls[0], calls[calls.length - 1]]), ['show', 'hide']);
  await g.click('#newMoreBtn'); await g.menu('Handwritten'); await g.wait(500); assert(!await g.locator('#viewSeg').isVisible(), 'handwritten notes have no Recall');
});
T('menus stay in a small window, Esc closes one thing at a time', async g => {
  await g.note('A', 'B', 'C', 'D', 'E', 'F'); await g.setViewportSize({ width: 900, height: 460 }); await g.wait();
  await g.click('#barMore'); await g.wait(100); await g.inside('.menu'); await g.menu('Export'); await g.inside('.menu'); await g.keys('Escape'); assert.equal(await g.locator('.menu').count(), 1, 'back first'); await g.keys('Escape'); assert.equal(await g.locator('.menu').count(), 0);
  await g.locator('#blocks .blk').nth(5).click({ button: 'right' }); await g.wait(100); await g.inside('.menu'); await g.menu('Turn into'); await g.inside('.menu'); await g.keys('Escape', 'Escape');
  await g.atEnd(); await g.keyboard.type('/'); await g.wait(); await g.inside('.pop.ac'); const at = () => g.locator('.pop.ac .on').getAttribute('aria-label');
  assert.equal(await at(), 'Text'); await g.keys('ArrowDown'); assert.equal(await at(), 'Definition'); await g.keys('ArrowRight', 'ArrowDown'); assert.equal(await at(), 'Lemma'); await g.keys('ArrowLeft'); assert.equal(await at(), 'Proof'); await g.keys('ArrowUp', 'ArrowUp', 'ArrowUp'); assert.equal(await at(), 'Drawing / diagram', 'round to the last row'); await g.keys('Escape'); assert.equal(await g.locator('.pop').count(), 0); assert.equal(await g.locator('.blk.editing').count(), 1, 'still typing');
});
T('a submenu opens beside its row; the menu under it stays where it is', async g => {
  await g.note('A', 'B', 'C', 'D', 'E', 'F'); const box = i => g.locator('.menu').nth(i).boundingBox(), row = t => g.locator('.menu').first().locator('button', { hasText: t });
  for (const n of [0, 5]) { await g.locator('#blocks .blk').nth(n).click({ button: 'right' }); await g.wait(100); const m = await box(0);
    for (const t of ['Copy', 'Turn into', 'Mark']) { const r = await row(t).boundingBox(); await row(t).click(); await g.wait(60); assert.equal(await g.locator('.menu').count(), 2, t); assert.deepEqual(await box(0), m, t + ' moved the menu'); const s = await box(1);
      assert(s.x >= m.x + m.width - 3 || s.x + s.width <= m.x + 3, t + ' covers the menu'); assert(s.y <= r.y + 2 && s.y + s.height >= r.y + 10, t + ' is not beside its row'); await g.inside('.menu'); }
    await g.keys('Escape'); assert.equal(await g.locator('.menu').count(), 1); assert.deepEqual(await box(0), m); await g.keys('Escape'); assert.equal(await g.locator('.menu').count(), 0); }
  await g.locator('#blocks .blk').nth(1).click({ button: 'right' }); await g.wait(100); const m = await box(0); // resting the mouse on a row, and the keys
  await row('Copy').hover(); await g.wait(300); assert(await g.locator('.menu button', { hasText: 'A link to this block' }).isVisible()); await row('Lost here').hover(); await g.wait(400); assert.equal(await g.locator('.menu').count(), 1); assert.deepEqual(await box(0), m);
  await g.mouse.move(5, 5); await g.keys('ArrowDown', 'ArrowDown', 'Enter'); assert.equal(await g.locator('.menu').count(), 2, 'Enter opens it'); await g.keys('ArrowDown', 'ArrowLeft', 'ArrowLeft'); assert.equal(await g.locator('.menu').count(), 1); assert.match(await g.innerText('.menu .on'), /^Mark/); await g.keys('Escape');
});
T('zoom: the page starts fitted, a pinch changes nothing, a level is picked from a list', async g => {
  await g.note(...Array.from({ length: 12 }, (_, i) => 'Line ' + i)); const S = () => g.evaluate(() => { const p = document.querySelector('#paper').getBoundingClientRect(), q = document.querySelector('#scroll'), l = document.querySelectorAll('#blocks .blk')[6].getBoundingClientRect(), o = q.getBoundingClientRect(); return { z: +getComputedStyle(document.body).getPropertyValue('--tz'), l: Math.round(p.left - o.left), r: Math.round(o.left + q.clientWidth - p.right), y: l.top, side: q.scrollWidth - q.clientWidth }; }), level = async () => (await g.innerText('#tzoom')).trim().replace(/\s+/g, ' '), pick = async re => { await g.click('#tzoom'); await g.inside('.menu'); await g.locator('.menu button', { hasText: re }).click(); await g.wait(100); };
  const a = await S(); assert(a.z >= 1 && a.side < 2 && Math.abs(a.l - a.r) < 3, JSON.stringify(a)); assert.equal(await level(), 'Fit ' + Math.round(a.z * 100) + '%');
  await g.mouse.move(700, 400); await g.keyboard.down('Control'); for (let i = 0; i < 10; i++) await g.mouse.wheel(0, -20); await g.keyboard.up('Control'); await g.wait(300); assert.deepEqual(await S(), a);
  await pick(/^75%/); assert.equal((await S()).z, .75); assert.equal(await level(), '75%'); await g.reload(); await g.wait(1500); assert.equal((await S()).z, .75, 'your own level is kept'); await pick(/^Fit/); assert.equal((await S()).z, a.z);
  await g.keyboard.press('Control+-'); assert((await S()).z < a.z); await g.keyboard.press('Control+0'); assert.equal((await S()).z, a.z);
});
T('the comment mark is clear of the text and its box at every width and level', async g => {
  await g.note('thm: ' + 'Long words '.repeat(30), 'More words here '.repeat(20)); await g.evaluate(() => { const s = __nb.state; for (const b of s.blocks.values()) { b.comments = [1, 2].map(i => ({ id: b.id + i, quote: '', text: 'note ' + i, who: 'me', created: new Date().toISOString() })); __nb.Store.saveBlock(s.docId, b, 0); } }); await g.wait(900); await g.reload(); await g.waitForSelector('.cmk');
  for (const w of [1500, 1240, 1000, 900, 880, 760, 620]) for (const z of ['Fit', '75%', '150%']) { await g.setViewportSize({ width: w, height: 800 }); await g.wait(120); if (await g.locator('#tzoom').isVisible()) { await g.click('#tzoom'); await g.locator('.menu button', { hasText: new RegExp('^' + z) }).click(); } await g.wait(150);
    const bad = await g.evaluate(() => [...document.querySelectorAll('.cmk')].filter(k => k.offsetWidth).map(k => { const r = k.getBoundingClientRect(), t = (k.parentNode.querySelector('.bx') || k.parentNode.querySelector('.view')).getBoundingClientRect(), P = document.querySelector('#paper').getBoundingClientRect(); return [Math.round(r.left - t.right), Math.round(P.right - r.right)]; }).filter(d => d[0] < 0 || d[1] < -1)); assert.deepEqual(bad, [], w + ' ' + z); }
});
T('no room beside a menu: its submenu covers it, and going back shows it where it was', async g => {
  await g.note('A', 'B'); await g.setViewportSize({ width: 390, height: 780 }); await g.wait(); await g.click('#barMore'); await g.wait(100); const m = await g.locator('.menu').boundingBox(); await g.menu('Export'); await g.inside('.menu'); const s = await g.locator('.menu').nth(1).boundingBox();
  assert(Math.abs(s.y - m.y) < 1 && s.width >= m.width - 1, JSON.stringify([m, s])); await g.click('.menu .mback'); assert.deepEqual(await g.locator('.menu').boundingBox(), m); await g.keys('Escape');
});
T('typing after / keeps the list on the side of the line it opened on', async g => {
  await g.note(...'ABCDEFGHIJKLMNOPQRSTUV'); await g.atEnd(); await g.keyboard.type('/'); await g.wait(); const side = () => g.evaluate(() => { const a = document.querySelector('.pop.ac').getBoundingClientRect(), r = getSelection().getRangeAt(0).getBoundingClientRect(); return a.bottom <= r.top + 6 ? 'over' : 'under'; });
  const was = await side(); for (const c of 'theo') { await g.keyboard.type(c); await g.wait(60); assert.equal(await side(), was, 'after ' + c); }
});
T('the top bar: undo, kind of block, bold, lists and insert without a selection menu; it folds away and stays folded', async g => {
  await g.note('Alpha', 'Beta'); const tap = k => g.click(`#topf [data-t=${k}]`), box = () => g.locator('#topf').boundingBox(); await g.wait(); const a = await box(), paper = await g.locator('#paper').boundingBox();
  await g.locator('#blocks .blk .view').nth(1).click(); await g.wait(); await g.keys('End'); await g.keyboard.type(' '); await tap('bold'); await g.keyboard.type('strong'); await g.wait(); assert.equal(await g.getAttribute('#topf [data-t=bold]', 'aria-pressed'), 'true'); await tap('bold'); await g.keys('Escape', 'Escape'); assert.equal(await g.innerText('#blocks .view b, #blocks .view strong'), 'strong');
  await g.locator('#blocks .blk .view').nth(0).click(); await g.wait(); await tap('type'); await g.menu(/^Definition/); await g.keys('Escape', 'Escape'); await g.wait(); assert.match((await g.blocks())[0], /^box:Definition 1/); await g.locator('#blocks .blk .view').nth(0).click(); await g.wait(200); assert.equal((await g.innerText('#topf .ty')).trim(), 'Definition'); await g.keys('Escape', 'Escape');
  await tap('undo'); await g.wait(); assert.equal((await g.blocks())[0], 'p:Alpha'); await tap('redo'); await g.wait(); assert.match((await g.blocks())[0], /^box:/);
  await g.locator('#blocks .blk .view').nth(1).click(); await g.wait(); await tap('ul'); await g.keys('Escape', 'Escape'); assert(await g.locator('#blocks .blk >> nth=1 >> li').count()); await tap('insert'); await g.inside('.pop.ins'); await g.keys('Escape');
  assert.deepEqual(await box(), a, 'the bar keeps its size'); await tap('fold'); await g.wait(); assert.equal(await g.locator('#topf button').count(), 1); assert.deepEqual((await g.locator('#paper').boundingBox()).y, paper.y, 'the page stays'); await g.reload(); await g.waitForSelector('#topf.shut'); await tap('fold'); assert(await g.locator('#topf [data-t=bold]').isVisible());
  for (const w of [1360, 1000, 880, 390]) { await g.setViewportSize({ width: w, height: 800 }); await g.wait(); assert(await g.evaluate(() => { const b = document.querySelector('header.bar'); return b.scrollWidth <= b.clientWidth && b.offsetHeight < 50; }), 'the bar at ' + w); }
});
T('the note’s name in the top bar is readable at every width, or not there', async g => {
  await g.course('Stat 210'); await g.note(...'ABCDEFGHIJKLMNOPQRSTUVWXYZABCDEF'); await g.evaluate(() => { const s = __nb.state, m = s.docs.get(s.docId); m.title = 'Lecture 10: Conditional expectation'; m.course = 'Stat 210'; __nb.Store.saveDoc(m); }); await g.wait(700); await g.reload(); await g.waitForSelector('#blocks .blk'); await g.wait(400);
  await g.evaluate(() => { document.querySelector('#scroll').scrollTop = 900; }); await g.wait(400); const seen = {};
  for (let w = 1360; w >= 780; w -= 20) { await g.setViewportSize({ width: w, height: 500 }); await g.wait(260); const r = await g.evaluate(() => { const b = document.querySelector('#barTitle'); const n = b.querySelector('b'), r = n.getBoundingClientRect(), o = b.getBoundingClientRect(); return !b.offsetWidth || r.top > o.bottom - 4 ? 'none' : (r.right > o.right + 1 ? 'CUT ' : '') + n.innerText.trim(); }); (seen[r] = seen[r] || []).push(w); }
  assert(!Object.keys(seen).some(k => /CUT/.test(k)), JSON.stringify(seen)); assert((seen['Lecture 10: Conditional expectation'] || []).includes(1360), JSON.stringify(seen)); if (process.env.SHOTS) { await g.setViewportSize({ width: 1360, height: 300 }); await g.wait(300); await g.screenshot({ path: process.env.SHOTS + '/bartitle.png' }); }
});
T('Settings: a dialog that opens, keeps the theme and closes', async g => {
  await g.click('#barMore'); await g.menu(/^Settings/); await g.inside('.wdlg'); await g.locator('.wdlg label, .wdlg button', { hasText: /^Dark$/ }).click(); assert.equal(await g.getAttribute('html', 'data-theme'), 'dark');
  await g.keys('Escape'); assert.equal(await g.locator('.wdlg').count(), 0); await g.reload(); await g.wait(1000); assert.equal(await g.getAttribute('html', 'data-theme'), 'dark');
});
T('phone: drawer, the bar while you type, menus', async g => {
  await g.tap('#sideBtn'); await g.wait(400); await g.tap('#newNoteBtn'); await g.wait(600); await g.keyboard.type('Hello there'); await g.wait(400); await g.inside('#typebar'); assert.equal(await g.evaluate(() => document.documentElement.scrollWidth), 390);
  await g.tap('#typebar [data-f=insert]'); await g.wait(300); await g.inside('.pop.ins'); await g.locator('.pop.ins button', { hasText: 'Definition' }).tap(); await g.wait(); await g.keyboard.type('Limit'); await g.wait(); assert.match((await g.blocks()).join(), /box:/);
  await g.keys('Escape', 'Escape'); await g.tap('#barMore'); await g.wait(200); await g.inside('.menu');
}, { phone: 1 });
T('notes list: its button opens it at every width, with or without a panel', async g => {
  const shown = () => g.$eval('#side', s => { const r = s.getBoundingClientRect(); return r.width > 0 && r.left >= 0 && s.contains(document.elementFromPoint(r.left + 40, r.top + 200)); });
  const press = async () => { await g.click('#sideBtn'); await g.wait(400); };
  for (const hidden of [false, true]) {
    await g.setViewportSize({ width: 1360, height: 850 }); await g.wait(); if (hidden) await press(); assert.equal(await shown(), !hidden);
    await g.click('#chatBtn'); await g.wait(); assert(await g.locator('#rpanel').isVisible());
    for (const width of [1080, 850]) {
      await g.setViewportSize({ width, height: 700 }); await g.wait(400); const at = width + (hidden ? ', hidden before' : ''); assert(!await shown(), 'shut at ' + at);
      await press(); assert(await shown(), 'opens at ' + at); await g.mouse.click(width - 20, 400); await g.wait(500); assert(!await shown(), 'a click outside shuts it at ' + at);
    }
    await g.setViewportSize({ width: 1360, height: 850 }); await g.wait(400); assert.equal(await shown(), !hidden, 'the wide window keeps its own setting'); await g.click('#rclose'); await g.wait();
  }
});
T('notes drawer: Esc, its own button and a click outside close it', async g => {
  await g.setViewportSize({ width: 760, height: 800 }); await g.wait(); const open = () => g.$eval('#side', s => s.classList.contains('open')), press = async () => { await g.click('#sideBtn'); await g.wait(300); };
  await press(); assert(await open()); await g.keys('Escape'); assert(!await open(), 'Esc'); await press(); await press(); assert(!await open(), 'its button'); await press(); await g.mouse.click(700, 400); await g.wait(600); assert(!await open(), 'outside'); await press(); await g.click('#chatBtn'); await g.wait(); assert(!await open(), 'another button of the bar');
});
T('an empty note keeps its hint; Import LaTeX and Versions', async g => {
  await g.click('#newNoteBtn'); await g.wait(500); await g.click('#docSearch'); await g.wait(); const hint = () => g.evaluate(() => { const p = document.querySelector('#blocks .view>.ph'); return p ? getComputedStyle(p, '::after').content : ''; });
  assert.match(await hint(), /^"Write here, or type/); await g.locator('#blocks .view').first().click(); await g.keyboard.type('Ducks'); await g.keys('Escape', 'Escape'); assert.equal(await hint(), '');
  await g.click('#newMoreBtn'); await g.menu(/LaTeX/); await g.wait(); const w = await g.$eval('.texim', e => [e.offsetWidth, e.querySelector('textarea').offsetWidth]); assert(w[0] === w[1] && w[0] >= 460, String(w)); await g.keyboard.type('Show $x>0$.'); await g.wait(400); assert.match(await g.innerText('.tprev'), /Found 1/); await g.click('.texim [data-x=cancel]');
  await g.click('#barMore'); await g.menu(/^Versions/); await g.wait(); assert.equal(await g.innerText('.verlist b'), 'Versions'); await g.click('.verlist [aria-label=Close]'); assert.equal(await g.locator('.modal').count(), 0);
});
T('After class: a question for the teacher is named once; a handwritten note shows a pen', async g => {
  await g.click('#newNoteBtn'); await g.wait(400); await g.keyboard.type('ask: Does this hold?'); await g.keys('Escape', 'Escape'); await g.wait(800); await g.click('#tQs'); await g.wait(); const t = await g.innerText('#noteBody .mi'); assert.match(t, /Ask teacher/); assert.match(t, /Does this hold/); assert.doesNotMatch(t, /Question for my teacher/);
  await g.click('#newMoreBtn'); await g.menu('Handwritten'); await g.wait(500); assert.equal(await g.locator('.docrow[aria-current=true] .hw[aria-label=Handwritten]').count(), 1);
});
T('touch: from Recall to a handwritten note no button leaves the screen', async g => {
  await g.tap('#sideBtn'); await g.wait(400); await g.tap('#newMoreBtn'); await g.menu('Handwritten'); await g.wait(500); const ink = await g.evaluate(() => __nb.state.docId); await g.tap('#sideBtn'); await g.wait(400); await g.tap('#newNoteBtn'); await g.wait(500); await g.keyboard.type('x'); await g.keys('Escape', 'Escape'); await g.tap('[data-nv=recall]'); await g.wait();
  await g.tap('#sideBtn'); await g.wait(400); await g.tap('[data-open="' + ink + '"]'); await g.wait(600); await g.inside('header.bar button'); await g.inside('#inkdocbar .inkbar>button'); const p = await g.$$eval('.pgb', L => L.slice(0, 2).map(x => x.getBoundingClientRect())); assert(p[1].left - p[0].right >= 15 && p[0].height >= 36, JSON.stringify(p));
  await g.tap('#sideBtn'); await g.wait(400); await g.tap('#newMoreBtn'); await g.menu(/LaTeX/); await g.wait(); await g.inside('.modal .mbox');
}, { phone: 1 });
T('touch: one formatting bar at a time, the course in the size of the date', async g => {
  await g.setViewportSize({ width: 1080, height: 810 }); await g.course('Stat 210'); await g.keyboard.type('Hello'); await g.wait(400); const top = () => g.$eval('#topf', e => getComputedStyle(e).visibility); assert(!await g.locator('#fmtbar').isVisible()); assert(!await g.locator('#typebar').isVisible()); assert.equal(await top(), 'visible');
  await g.keys('Escape', 'Escape'); await g.wait(400); assert.equal(await top(), 'visible'); const size = () => g.$$eval('#dstat,#dcourse', L => L.map(x => getComputedStyle(x).fontSize)), y = () => g.$eval('#blocks', e => e.getBoundingClientRect().top), y0 = await y(); assert.deepEqual(await size(), ['13px', '13px']); await g.tap('#dcourse'); await g.wait(); assert.equal((await size())[1], '16px'); assert.equal(await y(), y0, 'nothing below moves');
}, { phone: 1 });

const kinds = g => g.evaluate(() => __nb.state.order.map(i => { const b = __nb.state.blocks.get(i); return (b.kind || b.type) + ':' + (b.title ? '[' + b.title + ']' : '') + ((b.rows ? JSON.stringify(b.rows) : b.text).replace(/[\uE000-\uF8FF]/g, '')); }));
T('Find marks what you type, letter by letter', async g => {
  await g.note('the covariance matrix', 'no', 'rmk: a covariance aside', 'more covariance'); await g.keys('Control+f'); await g.keyboard.type('covar', { delay: 30 }); await g.wait();
  const st = () => g.evaluate(() => [[...document.querySelectorAll('mark.findhit')].filter(x => x.offsetParent).map(x => x.textContent).join(), document.querySelectorAll('mark.findhit.cur').length, document.getElementById('fcount').textContent]);
  assert.deepEqual(await st(), ['covar,covar,covar', 1, '1 of 3']); assert.equal(await g.$eval('.blk.found .view', x => getComputedStyle(x).outlineStyle), 'none'); await g.keys('Enter'); assert.equal((await st())[2], '2 of 3'); await g.keys('Escape'); assert.equal(await g.locator('mark.findhit').count(), 0);
});
T('a box turned into text or a heading keeps its name on the page', async g => {
  await g.note('def: Limit'); await g.locator('#blocks .blk').first().click(); await g.keys('Enter'); await g.keyboard.type('It settles.'); await g.keys('Escape', 'Escape'); const turn = async t => { await g.locator('#blocks .blk').first().click({ button: 'right' }); await g.menu('Turn into', t); await g.keys('Escape', 'Escape'); };
  const was = await kinds(g); assert.equal(was[0], 'def:[Limit]It settles.'); await turn(/^Text$/); assert.equal((await g.blocks())[0], 'p:Limit It settles.'); await turn(/^Definition$/); assert.deepEqual(await kinds(g), was); await turn(/^H2$/); assert.deepEqual(await g.blocks(), ['h2:1Limit', 'p:It settles.']); await g.keys('Control+z'); assert.deepEqual(await kinds(g), was);
});
T('undo takes back a new block first, and the caret goes back', async g => {
  await g.click('#newNoteBtn'); await g.wait(400); await g.keyboard.type('Alpha'); await g.wait(900); await g.keys('Control+Enter', 'Control+z'); assert.deepEqual(await g.blocks(), ['p:Alpha']); await g.keyboard.type('!'); assert.equal((await kinds(g))[0], 'p:Alpha!');
  await g.click('#topf [data-t=insert]'); await g.wait(); await g.click('#topf [data-t=insert]'); await g.wait(); await g.keyboard.type('?'); assert.equal((await kinds(g))[0], 'p:Alpha!?'); await g.keys('Control+d'); assert.equal((await kinds(g)).length, 2);
});
T('a comment: Enter saves, Esc and a reload keep the words, an empty one is never stored', async g => {
  await g.note('Hello there', 'Second'); const box = async () => { await g.select(0, 0, 5); await g.click('#fmtbar [data-f=comment]'); await g.wait(); }, words = () => g.evaluate(() => [...__nb.state.blocks.values()].flatMap(b => (b.comments || []).map(c => c.text)));
  await box(); const h = () => g.evaluate(() => [...document.querySelectorAll('textarea[data-ctext]')].find(x => x.offsetParent).offsetHeight), h0 = await h(); await g.keyboard.type('one'); assert.equal(await h(), h0, 'the box keeps its height'); await g.keys('Escape'); assert.deepEqual(await words(), ['one']); await g.keys('Escape');
  await box(); await g.keys('Escape'); assert.deepEqual(await words(), ['one']); await box(); await g.keyboard.type('two'); await g.keys('Enter'); assert.deepEqual(await words(), ['one', 'two']); await g.keys('Escape');
  await box(); await g.wait(900); await g.reload(); await g.wait(1200); assert.deepEqual(await words(), ['one', 'two']); await box(); await g.keyboard.type('three'); await g.wait(900); await g.reload(); await g.wait(1200); assert.deepEqual(await words(), ['one', 'two', 'three']);
});
T('a deleted comment comes back with Ctrl+Z, or with the message’s Undo, once', async g => {
  await g.note('The mean converges.', 'Second.'); await g.select(0, 4, 8); await g.click('#fmtbar [data-f=comment]'); await g.wait(); await g.keyboard.type('of what?'); await g.keys('Control+Enter', 'Escape');
  const n = () => g.evaluate(() => [[...__nb.state.blocks.values()].flatMap(b => (b.comments || []).map(c => c.text)).join(), document.querySelectorAll('#blocks .cmta').length, [...document.querySelectorAll('.cmk')].filter(x => x.offsetParent).length].join()), was = await n(); assert.match(was, /^of what\?,1,1$/);
  const del = async () => { if (!await g.locator('.cmt [data-c=tools]:visible').count()) await g.click('.cmk'); await g.wait(); await g.locator('.cmt [data-c=tools]:visible').first().click(); await g.menu(/^Delete/); await g.wait(); assert.equal(await n(), ',0,0'); };
  await del(); await g.keys('Control+z'); assert.equal(await n(), was); assert.match(await g.innerText('.toast'), /delete comment/); await g.keys('Control+Shift+z'); assert.equal(await n(), ',0,0'); await g.keys('Control+z'); assert.equal(await n(), was);
  await del(); await g.click('.toast button'); await g.wait(); assert.equal(await n(), was); assert(await g.evaluate(() => !__nb.state.undo.some(e => e.label === 'delete comment')), 'not left as a step');
});
T('search: dashes, quotes, accents and Greek letters are found as you type them; formulas are drawn', async g => {
  await g.note('The Marchenko–Pastur law.', 'It doesn’t end with Itô.', 'Let $\\sigma$-fields be'); await g.wait(900); const f = async q => { await g.fill('#docSearch', q); await g.wait(500); return g.$$eval('.fts-hit>span', L => L.map(x => x.querySelector('.katex') ? 'math' : x.textContent)); };
  for (const q of ['Marchenko-Pastur', 'marchenko–pastur']) assert.deepEqual(await f(q), ['The Marchenko–Pastur law.']); for (const q of ["doesn't", 'doesn’t', 'ito']) assert.deepEqual(await f(q), ['It doesn’t end with Itô.'], q);
  for (const q of ['σ', 'Σ', 'sigma', 'sigma-field', 'σ-field']) assert.deepEqual(await f(q), ['math'], q); assert.equal(await g.locator('.fts-hit mark .katex').count(), 1);
  await f('Marchenko-Pastur'); await g.click('.fts-hit'); await g.wait(500); assert.equal(await g.inputValue('#findIn'), 'Marchenko–Pastur');
});
T('a note moved to Trash in another tab is left here too; what was typed is kept', async g => {
  await g.note('First'); await g.note('Second'); const id = await g.evaluate(() => NB.state.docId), h = await g.context().newPage(); await h.goto(g.url()); await h.waitForSelector('#blocks .blk'); await h.waitForTimeout(700); assert.equal(await h.evaluate(() => NB.state.docId), id);
  await h.locator('#blocks .blk .view').last().click(); await h.keyboard.press('End'); await h.keyboard.type(' typed'); await g.evaluate(i => { document.querySelector('[data-dm="' + i + '"]').click(); }, id); await g.menu('Move to Trash'); await h.waitForSelector('.toast'); assert.match(await h.innerText('.toast'), /Moved to Trash elsewhere/); assert.notEqual(await h.evaluate(() => NB.state.docId), id);
  await h.click('.toast button'); await h.waitForTimeout(700); assert.equal(await h.evaluate(() => NB.state.docId), id); assert.match(await h.innerText('#blocks'), /Second typed/); assert(!await g.evaluate(i => NB.state.docs.get(i).trashed, id)); await h.close();
});
T('Trash opens into view; a jump’s way back stays in its note', async g => {
  await g.evaluate(() => { const { state, Store } = __nb; for (let i = 0; i < 40; i++) { const m = { id: 'k' + i, title: 'Note ' + i, course: i > 36 ? 'Z' : 'C' + i, created: '2026-01-01T00:00:00Z', updated: '2026-01-01T00:00:00Z' }; if (i > 36) m.trashed = m.created; state.docs.set(m.id, m); Store.saveDoc(m); } }); await g.wait(600);
  await g.evaluate(() => { const h = document.querySelector('#sideBody'); h.scrollTop = 1e6; }); await g.wait(); await g.click('.folder.trash .fhead'); await g.wait(); const r = await g.evaluate(() => [document.querySelector('#emptyTrash'), document.querySelector('.folder.trash .fhead')].map(x => { const q = x.getBoundingClientRect(), h = document.querySelector('#sideBody').getBoundingClientRect(); return q.top >= h.top - 1 && q.bottom <= h.bottom + 1; })); assert.deepEqual(r, [true, true]);
  const L = ['# One']; for (let i = 0; i < 40; i++) L.push('Words.'); await g.note(...L, '# Two', 'End'); await g.wait(500); const back = () => g.locator('.backbtn').count(), go = async () => { await g.locator('#noteBody .ol a').last().click(); await g.wait(500); await g.locator('#noteBody .ol a').first().click(); await g.wait(500); assert.equal(await back(), 1); };
  await g.click('#tOutline'); await go(); await g.click('[data-nv=recall]'); await g.wait(); assert.equal(await back(), 0); await g.click('[data-nv=notes]'); await g.wait(500); await go(); await g.evaluate(() => NB.openDoc('k1')); await g.wait(); assert.equal(await back(), 0);
});
T('“@” offers a name before words inside a block', async g => {
  await g.note('def: Covariance matrix', 'Given the covariance, stop.', 'See '); await g.keys('Enter'); await g.keyboard.type('@cov'); await g.wait(300); assert.match(await g.locator('.pop.ac button').first().innerText(), /Definition 1/);
});
T('redo brings a whole bullet list back', async g => {
  await g.click('#newNoteBtn'); await g.wait(400); await g.keyboard.type('Fruit'); for (const w of ['- apple', 'pear']) { await g.keys('Enter'); await g.keyboard.type(w); } const t = () => g.evaluate(() => NB.state.blocks.get(NB.state.order[0]).text), was = await t(); assert.match(was, /apple\n.*pear/);
  for (let i = 0; i < 12; i++) await g.keys('Control+z'); assert(!/apple/.test(await t())); for (let i = 0; i < 12; i++) await g.keys('Control+Shift+z'); assert.equal(await t(), was);
});
T('a heading moves with its section, in one step', async g => {
  await g.note('# A', 'a', '## In A', 'x', '# B', 'b'); const o = async () => (await kinds(g)).map(x => x.split(':')[1]).join(), was = 'A,a,In A,x,B,b'; assert.equal(await o(), was);
  await g.locator('#blocks .blk').nth(4).click(); await g.keys('Alt+ArrowUp'); assert.equal(await o(), 'B,b,A,a,In A,x'); await g.keys('Escape', 'Escape', 'Control+z'); assert.equal(await o(), was);
  await g.locator('#blocks .blk').nth(4).hover(); const p = await g.locator('#blocks .blk').nth(4).locator('[data-g=handle]').boundingBox(), q = await g.locator('#blocks .blk').first().boundingBox(); await g.mouse.move(p.x + 8, p.y + 8); await g.mouse.down(); await g.mouse.move(q.x + 60, q.y + 30, { steps: 5 }); await g.mouse.move(q.x + 60, q.y + 3, { steps: 3 }); await g.mouse.up(); await g.wait();
  assert.equal(await o(), 'B,b,A,a,In A,x'); await g.keys('Control+z'); assert.equal(await o(), was);
});
T('tables from Markdown, typed and pasted; one toolbar for blocks picked with Shift', async g => {
  await g.click('#newNoteBtn'); await g.wait(400); await g.keyboard.type('| a | $P(A|B)$ |'); await g.keys('Enter'); await g.keyboard.type('| 1 | 2 |'); await g.keys('Enter'); assert.deepEqual(await kinds(g), ['table:[["a","$P(A|B)$"],["1","2"],["",""]]']); await g.keys('Escape', 'Escape');
  await g.note('words'); await g.locator('#blocks .blk').first().click(); await g.evaluate(() => { const d = new DataTransfer(); d.setData('text/plain', '| a | b |\n|---|---|\n| 1 | 2 |'); document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); }); await g.wait(); assert.deepEqual(await kinds(g), ['p:words', 'table:[["a","b"],["1","2"]]']);
  await g.note('one', 'two', 'three'); await g.locator('#blocks .blk').first().click(); await g.keys('Escape'); await g.locator('#blocks .blk').nth(2).click({ modifiers: ['Shift'], position: { x: 60, y: 10 } }); await g.wait(400); assert.deepEqual(await g.evaluate(() => [getSelection().toString(), document.getElementById('fmtbar').hidden, __nb.state.sel.size]), ['', true, 3]);
});

(async () => {
  const srv = process.env.NB_URL ? null : await serve(), url = process.env.NB_URL || 'http://localhost:' + srv.address().port + '/', b = await chromium.launch(); let bad = 0;
  for (const t of tests) { if (only && !t.name.includes(only)) continue;
    const c = await b.newContext(t.opts && t.opts.phone ? { ...devices['iPhone 13'], defaultBrowserType: undefined, viewport: { width: 390, height: 760 } } : { viewport: { width: 1360, height: 850 } }), g = kit(await c.newPage()), errs = []; g.setDefaultTimeout(6000);
    await c.route(u => !u.href.startsWith(url), r => r.abort()); g.on('pageerror', e => errs.push(String(e.stack || e).slice(0, 400)));
    try { await g.goto(url); await g.waitForSelector('#blocks .blk'); await g.wait(600); await t.fn(g); assert.deepEqual(errs, [], 'page errors'); console.log('ok   ' + t.name); }
    catch (e) { bad++; console.log('FAIL ' + t.name + '\n     ' + String(e.message).split('\n').slice(0, 12).join('\n     ') + (errs.length ? '\n     page errors: ' + errs : '')); }
    await c.close(); }
  await b.close(); if (srv) srv.close(); console.log(bad ? bad + ' failed' : 'all passed'); process.exit(bad ? 1 : 0);
})();
