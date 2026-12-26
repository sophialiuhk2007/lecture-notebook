// Help, the User guide page and the headings at the right edge: node tests/help.test.js (needs Playwright)
const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert'), { chromium, devices } = require('playwright');
const ROOT = path.join(__dirname, '..'), F = require('../js/formula.js'), MW = require('../js/mathwords.js'); require('../js/typst.js');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.png': 'image/png' };
(async () => {
  const srv = http.createServer((q, r) => { let f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0])); if (f.endsWith(path.sep)) f += 'index.html'; fs.readFile(f, (e, d) => { r.writeHead(e ? 404 : 200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); r.end(e ? '' : d); }); });
  await new Promise(ok => srv.listen(0, ok)); const url = 'http://localhost:' + srv.address().port + '/', b = await chromium.launch(); let bad = 0;
  const T = async (name, o, fn) => { const c = await b.newContext(o), p = await c.newPage(), errs = []; p.setDefaultTimeout(5000); p.on('pageerror', e => errs.push(e.message)); try { await p.goto(url); await p.waitForSelector('#blocks .blk'); await p.waitForTimeout(500); await fn(p); assert.deepEqual(errs, []); console.log('ok   ' + name); } catch (e) { bad++; console.log('FAIL ' + name + '\n     ' + e.message.split('\n').slice(0, 6).join('\n     ')); } await c.close(); };
  const open = p => p.evaluate(() => { document.activeElement.blur(); document.body.dispatchEvent(new KeyboardEvent('keydown', { key: '?', bubbles: true })); });
  const desk = { viewport: { width: 1280, height: 720 } };
  await T('every topic fits without scrolling on a laptop, and ✕ is always in view', desk, async p => {
    await open(p); const tabs = await p.$$eval('#help [data-h]', L => L.map(x => x.dataset.h)); assert.equal(tabs.length, 9);
    for (const t of tabs) { await p.click(`#help [data-h=${t}]`); const r = await p.evaluate(() => { const l = document.querySelector('#help .hcards'), x = document.querySelector('#help .hx').getBoundingClientRect(); return [l.scrollHeight - l.clientHeight, l.querySelectorAll('.hc,.hf').length, x.top > 0 && x.bottom < innerHeight]; }); assert(r[0] <= 1, t + ' scrolls by ' + r[0]); assert(r[1] >= 3 && r[2], t); }
    await p.click('#help .hx'); assert(!await p.isVisible('#help'));
  });
  await T('on a phone the search, the topics and ✕ stay while the cards scroll', devices['iPhone 13'], async p => {
    await open(p); await p.tap('#help [data-h=math]'); await p.evaluate(() => { document.querySelector('#help .hcards').scrollTop = 9e3; }); const r = await p.evaluate(() => ['.hx', '.hq', '[data-h=start]'].map(s => { const q = document.querySelector('#help ' + s).getBoundingClientRect(); return q.top > 0 && q.bottom < innerHeight && q.right <= innerWidth; })); assert.deepEqual(r, [true, true, true]); await p.tap('#help .hx'); assert(!await p.isVisible('#help'));
  });
  await T('search finds a card by its name, by what it does and by what you type', desk, async p => {
    await open(p); for (const [q, t] of [['matrix', 'pmat22'], ['average', 'xhat'], ['shortcut', '⚡'], ['xsq', 'xsq'], ['3rt', '3rt'], ['thm', 'thm:'], ['exam', 'Full course'], ['overleaf', 'LaTeX'], ['handwriting', 'Handwritten note'], ['divide', '(a+b)/2'], ['flashcards', 'Pick'], ['lost', 'Block menu'], ['scribble', 'Erase'], ['backup', 'Save file']]) { await p.fill('#help .hq', q); assert((await p.$$eval('#help .hc, #help .hf', L => L.slice(0, 6).map(x => x.textContent))).some(x => x.includes(t)), q + ' → ' + t); }
    await p.fill('#help .hq', 'zzzz'); assert(await p.isVisible('#help .hnone')); await p.keyboard.press('Escape'); assert.equal(await p.inputValue('#help .hq'), ''); assert(await p.isVisible('#help')); await p.keyboard.press('Escape'); assert(!await p.isVisible('#help'));
  });
  await T('a phone has no keys, so Help shows none', devices['iPhone 13'], async p => {
    await open(p); assert.equal(await p.locator('#help [data-h=keys]').count(), 0); for (const t of await p.$$eval('#help [data-h]', L => L.map(x => x.dataset.h))) { await p.click(`#help [data-h=${t}]`); assert.deepEqual((await p.locator('#help kbd').allTextContents()).filter(x => x !== '⋯'), []); assert(await p.locator('#help :is(.hf,.hc)').count(), t); }
  });
  await T('the math on a card is what the notebook makes of the typing under it', desk, async p => {
    const L = await p.evaluate(() => NBHelp.TOPICS.find(x => x.id === 'math').rows.filter(c => c.m && !c.quick && !/^;|␣|…/.test(c.w)).map(c => [c.w, c.m])); assert(L.length > 7);
    const html = t => p.evaluate(t => katex.renderToString(t, { displayMode: true, output: 'mathml' }).replace(/<annotation[\s\S]*?<\/annotation>|<mspace[^>]*>(<\/mspace>)?|\s+/g, ''), t);
    for (const [w, m] of L) { const r = F.toTex(w); assert(!r.err, w + ': ' + r.err); assert.equal(await html(r.tex), await html(m.replace(/\\ /g, '')), w); }
    const quick = fs.readFileSync(path.join(ROOT, 'js/math.js'), 'utf8').match(/const QUICK = [\s\S]*?\]\];/)[0]; for (const w of await p.evaluate(() => NBHelp.TOPICS.find(x => x.id === 'math').rows.filter(c => c.quick).flatMap(c => c.w.split(', ')))) assert(quick.includes("['" + w + "'") || !F.toTex(w).err && /\(/.test(w), w + ' is not a shortcut'); // (typing.test.js types those)
  });
  await T('Help stays small: few words, low rows', desk, async p => { // the standing rule: as compact as possible. Cut something before you raise a number here
    for (const t of await p.evaluate(() => NBHelp.TOPICS.flatMap(x => [...(x.figs || []), ...x.rows].map(c => c.t)))) assert(t.split(' ').length <= 4, t);
    await open(p); let words = 0; for (const t of await p.$$eval('#help [data-h]', L => L.map(x => x.dataset.h))) { await p.click(`#help [data-h=${t}]`); const r = await p.evaluate(() => { const h = document.querySelector('#help'); return [h.offsetHeight, Math.max(0, ...[...h.querySelectorAll('.hc')].map(x => x.offsetHeight)), [...h.querySelectorAll('.ht,.hs')].filter(x => !x.matches('.sr')).map(x => x.innerText).join(' ').split(/\s+/).filter(x => /[a-z]/i.test(x)).length, [...h.querySelectorAll('.hc')].filter(x => x.scrollWidth > x.clientWidth + 1).map(x => x.innerText), h.querySelectorAll('.katex-error').length]; }); assert(r[0] <= 390, t + ' is ' + r[0] + 'px high'); assert(r[1] <= 28, t + ': a row is ' + r[1] + 'px high'); assert.deepEqual(r[3], []); assert.equal(r[4], 0); words += r[2]; }
    assert(words <= 130, words + ' words');
  });
  await T('the words in a picture stay in their places', desk, async p => { // no two overlap, none leaves the picture
    await open(p); for (const t of ['start', 'pen', 'read', 'recall']) { await p.click(`#help [data-h=${t}]`); const r = await p.$$eval('#help .hf', L => L.flatMap(f => { const S = f.querySelector('svg').getBoundingClientRect(), T = [...f.querySelectorAll('text')].map(x => [x.textContent, x.getBoundingClientRect()]); return T.flatMap(([a, x], i) => [...(x.left < S.left || x.right > S.right ? [a + ' leaves'] : []), ...T.slice(i + 1).filter(([, y]) => x.left < y.right + 2 && y.left < x.right + 2 && x.top + 4 < y.bottom - 4 && y.top + 4 < x.bottom - 4).map(([b]) => a + ' / ' + b)]); })); assert.deepEqual(r, []); }
  });
  await T('the User guide page opens at the topic in its address', desk, async p => { await p.goto(url + 'guide.html#blocks'); assert.equal(await p.getAttribute('[data-h=blocks]', 'aria-selected'), 'true'); assert(await p.locator('.hc').count() > 10); assert(await p.evaluate(() => document.documentElement.scrollHeight <= innerHeight)); });
  for (const [n, o] of [['laptop', desk], ['small window', { viewport: { width: 1000, height: 560 } }], ['phone', devices['iPhone 13']]]) await T('Settings keeps ✕ in view: ' + n, o, async p => {
    await p.click('#barMore'); await p.locator('.menu button').filter({ hasText: /^Settings/ }).click(); const cut = await p.evaluate(() => { const d = document.querySelector('.wdlg>div'); return d.querySelector('.wh').getBoundingClientRect().bottom - d.querySelector('h4').getBoundingClientRect().top; }); assert(cut <= 1, 'the title covers ' + cut + 'px'); const r = await p.evaluate(() => { const d = document.querySelector('.wdlg>div'), over = d.scrollHeight - d.clientHeight; d.scrollTop = 9e3; const x = d.querySelector('.x').getBoundingClientRect(), hit = document.elementFromPoint(x.left + x.width / 2, x.top + x.height / 2); return [over, x.top >= 0 && x.bottom < innerHeight && !!hit.closest('.x')]; }); assert(r[1], '✕ is out of view'); if (n === 'laptop') assert(r[0] <= 1, 'scrolls by ' + r[0]); });
  await T('a long note shows its headings at the right edge, and a click goes to one', desk, async p => {
    assert(!await p.isVisible('#jump'), 'not in a short note'); await p.click('#newNoteBtn'); await p.waitForTimeout(400);
    for (let i = 1; i <= 5; i++) { await p.keyboard.type('## Part ' + i); await p.keyboard.press('Control+Enter'); for (let k = 0; k < 9; k++) { await p.keyboard.type('line'); await p.keyboard.press('Enter'); } await p.keyboard.press('Control+Enter'); }
    await p.keyboard.press('Escape'); await p.keyboard.press('Escape'); await p.waitForTimeout(600); assert.deepEqual(await p.$$eval('#jump span', L => L.map(x => x.textContent.replace(/^[\d.]+\s*/, ''))), [1, 2, 3, 4, 5].map(i => 'Part ' + i));
    await p.hover('#jump button:nth-child(2)'); await p.click('#jump button:nth-child(2)'); await p.waitForTimeout(700); const y = await p.evaluate(() => document.querySelectorAll('.blk-h2')[1].getBoundingClientRect().top - document.getElementById('scroll').getBoundingClientRect().top); assert(Math.abs(y - 24) < 6, 'at ' + y); assert.equal(await p.locator('#jump [aria-current] span').innerText(), await p.locator('#jump button:nth-child(2) span').innerText());
  });
  await b.close(); srv.close(); process.exit(bad ? 1 : 0);
})();
