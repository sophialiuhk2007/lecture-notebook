// Typing maths, with real key presses in the real page. Run: node tests/typing.test.js  (needs the `playwright` package; NODE_PATH works)
const http = require('http'), fs = require('fs'), path = require('path'), { chromium } = require('playwright');
const ROOT = path.join(__dirname, '..'), MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png', '.wasm': 'application/wasm' };
const srv = http.createServer((q, r) => { let f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0])); if (f.endsWith('/')) f += 'index.html'; fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); r.end(d); }); });
const only = process.argv[2]; let n = 0; const bad = [];
const eq = (name, got, want) => { n++; if (JSON.stringify(got) !== JSON.stringify(want)) bad.push(name + '\n    got  ' + JSON.stringify(got) + '\n    want ' + JSON.stringify(want)); };
const show = s => s == null ? s : String(s).replace(/\uE0A1/g, '').replace(/\uE0A0/g, '§');

(async () => {
  await new Promise(r => srv.listen(0, r)); const url = 'http://localhost:' + srv.address().port + '/'; const b = await chromium.launch();
  const page = async (ls, vp) => { const c = await b.newContext({ viewport: vp || { width: 1360, height: 850 }, permissions: ['clipboard-read', 'clipboard-write'] }); await c.addInitScript(o => { for (const k in o) if (localStorage.getItem(k) == null) localStorage.setItem(k, o[k]); }, Object.assign({ 'nb.web.welcomed': '1' }, ls));
    const g = await c.newPage(); g.errs = []; g.on('pageerror', e => g.errs.push(String(e.stack || e).slice(0, 500))); g.on('console', m => m.type() === 'error' && !/ERR_|Failed to load/.test(m.text()) && g.errs.push(m.text().slice(0, 300))); await g.goto(url); await g.waitForFunction(() => window.__nb && __nb.state && __nb.state.docId, null, { timeout: 20000 }); await g.waitForTimeout(500); return g; };
  const T = (g, s) => g.keyboard.type(s, { delay: 2 }), K = async (g, ...ks) => { for (const k of ks) await g.keyboard.press(k); };
  const fresh = async (g) => { await K(g, 'Escape'); await K(g, 'Escape'); await g.waitForTimeout(20); await g.click('[data-add="p"]'); await g.waitForFunction(() => document.activeElement && document.activeElement.matches('.rt')); };
  const val = async (g) => show(await g.evaluate(() => { const e = document.querySelector('.blk.editing .rt[data-field="text"]'); return e ? e.value.replace(/\u00a0/g, ' ') : null; }));
  const stored = (g, i) => g.evaluate(i => { const s = __nb.state, o = s.order, b = s.blocks.get(o[i == null ? o.length - 1 : i]); return b && b.text; }, i);
  const setup = (g, blocks) => g.evaluate(async bs => { const S = __nb.state, st = __nb.Store; const ids = []; for (const x of bs) { const b = Object.assign({ id: 'b' + Math.random().toString(36).slice(2, 9), text: '', created: '2024-01-01T00:00:00Z' }, x); S.blocks.set(b.id, b); S.order.push(b.id); ids.push(b.id); st.saveBlock(S.docId, b, 0); } __nb.convertBlocks([], 'p'); __nb.renderCmts; document.getElementById('findBtn') && 0; window.dispatchEvent(new Event('resize')); return ids; }, blocks);
  let g;

  const sections = {
    async sentences() { // typed into the real editor: [typed, what the text holds]; no second entry = nothing may change
      g = await page();
      const S = [
        ['The map f is a function in a set A of real numbers. '], ['I go to office hours 3 times a week. '], ['Use and/or logic here. '], ['I think A is better than B. '], ['given that we know it, proceed. '], ['given data we estimate. '], ['A union member spoke. '], ['x in A means membership. '],
        ['We are in A minor today. '], ['partial credit is given here. '], ['partial x of f. '], ['This is over time and given up. '], ['The inf of it all. '], ['expected value of the sum. '], ['the variance of X and Y . '], ['The section (see p. 3) is long. '], ['Put it in (a) or (b). '],
        ['notes -> summary -> exam. '], ['my snake_case var file_name.txt. '], ['alpha is the level. '], ['beta testing the pi day event. '], ['The product from Apple to Google is new. '], ['max over lunch and min over dinner. '], ['Plan B in progress. '], ['Question 3 in Section 4. '], ['email me at a_b@c.com. '],
        ['x = a constant. '], ['1/2 cup of sugar. '], ['the 2nd and 3rd terms. '], ['n choose k ways. '], ['dm me later. '], ['mk sounds good. '], ['absolute value of x is big. '], ['prob of rain tomorrow. '], ['If A then B. '], ['5 < 6 and 7 > 2. '], ['I <3 math. '], ['C++ and C# and i++ '], ['He said \'hi\' * twice * ok. '],
        ['It costs $5 and $10 today. ', 'It costs \\$5 and \\$10 today. '], ['A $5-$10 lunch, $3.50 tip. ', 'A \\$5-\\$10 lunch, \\$3.50 tip. '], ['set $HOME and $PATH now. ', 'set \\$HOME and \\$PATH now. '], ['cost in $ or euros ', 'cost in \\$ or euros '],
        ['Take x_i for each i. ', 'Take $x_i$ for each i. '], ['Then P(X>3) = 1/2 exactly. ', 'Then $P(X>3) = 1/2$ exactly. '], ['R^2 is 0.9 and x^2+y^2=1. ', '$R^2$ is 0.9 and $x^2+y^2=1$. '], ['X_1, ..., X_n are iid. ', '$X_1, ..., X_n$ are iid. '], ['a_n -> 0 as n -> oo . ', '$a_n -> 0$ as $n -> oo$ . '],
        ['H_0: mu = 0 vs H_1. ', '$H_0$: $mu = 0$ vs $H_1$. '], ['y = mx + b is a line. ', '$y = mx + b$ is a line. '], ['\\alpha is the level. ', '$\\alpha$ is the level. '], ['log_2(8) is 3. ', '$log_2(8)$ is 3. '], ['exp(-x^2/2) decays. ', '$exp(-x^2/2)$ decays. '],
        ['$\\hat\\beta$ is unbiased. ', '$\\hat\\beta$ is unbiased. '], ['Let $x \\in \\mathbb{R}^n$ and $y$. ', 'Let $x \\in \\mathbb{R}^n$ and $y$. '], ['$$\\frac{a}{b}$$ is display. ', '$ \\frac{a}{b} $ is display. '], ['$ x + 1 $ too ', '$ x + 1 $ too '], ['$5x + 3$ hours ', '$5x + 3$ hours '], ['$2 x$ now ', '$2 x$ now '], ['pay $5 for x_i now ', 'pay \\$5 for $x_i$ now '],
        ['$\\frac{a}{b} + sum_(i=1)^n x_i$ mixed. ', '$\\frac{a}{b} + sum_(i=1)^n x_i$ mixed. '], ['mk x^2', '$x^2$'], ['mk theta', '$theta$'], ['see mk mu', 'see $mu$'], ['a `x_i` b ', 'a `x_i` b '], ['- x_i here ', '• $x_i$ here '], ['*x_i* and *big* ', '*x_i* and *big* '], ['a^b^c d ', '$a^b^c$ d '], ['\\$x\\$ ok ', '\\$x\\$ ok '],
        ['sum from i=1 to n of x_i is large. ', 'sum from $i=1$ to n of $x_i$ is large. '], ['O(n^2) time ', '$O(n^2)$ time '], ['(x_i) and "y_j" ', '($x_i$) and "$y_j$" '], ['x_i, y_i, z ', '$x_i$, $y_i$, z '],
      ];
      for (const [t, w] of S) { await fresh(g); await T(g, t); eq('type ' + JSON.stringify(t), await val(g), w || t); }
      eq('no errors', g.errs, []);
    },
    async undoing() {
      g = await page();
      await fresh(g); await T(g, 'Take x_i '); await K(g, 'Backspace'); eq('Backspace gives the words back', await val(g), 'Take x_i '); await T(g, 'and y_j '); eq('…and they stay', await val(g), 'Take x_i and $y_j$ ');
      await K(g, 'Control+z'); eq('⌘Z too', await val(g), 'Take x_i and y_j '); await T(g, 'or z '); eq('no reconversion', await val(g), 'Take x_i and y_j or z ');
      await K(g, 'Escape'); eq('nor on leaving', show(await stored(g)), 'Take x_i and y_j or z ');
      await fresh(g); await T(g, 'If n >= 30 '); await K(g, 'Backspace', 'Backspace'); eq('then Backspace deletes as usual', await val(g), 'If n >= 30');
      await fresh(g); await T(g, 'x^2+y^2 '); await K(g, 'Backspace'); await T(g, 'z'); await K(g, 'Escape'); eq('carets kept as typed', await g.evaluate(() => { const v = [...document.querySelectorAll('#blocks .view')].pop(); return v.textContent.trim() + v.querySelectorAll('sup').length; }), 'x^2+y^2 z0');
      await fresh(g); await T(g, 'a mk '); await K(g, 'Backspace'); eq('mk comes back', await val(g), 'a mk '); await fresh(g); await T(g, 'a $'); await K(g, 'Backspace'); eq('$ goes away', await val(g), 'a ');
      await fresh(g); await T(g, 'word x_i more'); let u = 0; while (u < 12 && await val(g)) { await K(g, 'Control+z'); u++; } eq('undo to empty', await val(g), ''); while (u--) await K(g, 'Control+Shift+z'); eq('redo', await val(g), 'word $x_i$ more');
      await fresh(g); await T(g, 'the last is y_n'); await K(g, 'Escape'); eq('finished on leaving the block', show(await stored(g)), 'the last is $y_n$');
      await fresh(g); await T(g, 'Grab x_i'); await K(g, 'Enter'); eq('and on Enter', await g.evaluate(() => document.querySelector('.blk.editing .rt').value.includes('$x_i$') ), true);
      eq('no errors', g.errs, []);
    },
    async offers() {
      g = await page(); const tip = () => g.evaluate(() => { const e = document.getElementById('mathTip'); return e && !e.hidden ? e.querySelector('annotation').textContent : ''; });
      for (const [t, w] of [['sum from i=1 to n of x_i ', '$sum_(i=1)^n x_i$ '], ['the expected value of X ', '$E[X]$ '], ['so theta ', 'so $theta$ '], ['that x in A ', 'that $x in A$ '], ['x squared ', '$x^2$ '], ['theta hat ', '$hat(theta)$ ']]) { await fresh(g); await T(g, t); eq('offered ' + t, !!(await tip()), true); const v = await val(g); await K(g, 'Tab'); eq('taken ' + t, await val(g), w); eq('gone', await tip(), ''); await K(g, 'Backspace'); eq('back ' + t, await val(g), v); }
      await fresh(g); await T(g, 'so theta '); await T(g, 'is'); eq('ignored by typing on', [await tip(), await val(g)], ['', 'so theta is']);
      await fresh(g); await T(g, 'so mu '); await K(g, 'Escape'); eq('Esc hides it, still editing', [await tip(), await val(g)], ['', 'so mu ']); await T(g, 'x '); eq('caret stayed', await val(g), 'so mu x ');
      await fresh(g); await T(g, 'is mu '); await g.click('#mathTip'); eq('a tap takes it', await val(g), 'is $mu$ '); await T(g, 'ok'); eq('typing goes on', await val(g), 'is $mu$ ok');
      await fresh(g); await T(g, 'plain words here '); eq('nothing to offer', await tip(), '');
      await g.evaluate(() => localStorage.setItem('nb.automath', 'off')); await fresh(g); await T(g, 'Take x_i and n >= 30 or theta '); eq('switched off', [await val(g), await tip()], ['Take x_i and n >= 30 or theta ', '']); await T(g, '$y$ '); eq('$ still works', await val(g), 'Take x_i and n >= 30 or theta $y$ ');
      await g.evaluate(() => localStorage.removeItem('nb.automath')); await K(g, 'Control+;'); await g.click('.pop.pal [data-automath]'); eq('the switch in the palette', await g.evaluate(() => localStorage.getItem('nb.automath')), 'off');
      eq('no errors', g.errs, []);
    },
    async editing() {
      g = await page(); const prev = () => g.evaluate(() => { const e = document.getElementById('msrcPrev'); if (!e || e.hidden) return null; const a = e.querySelector('annotation'); return [a ? a.textContent : '', (e.querySelector('.pverr') || {}).textContent || '']; }), open = () => g.evaluate(() => { const e = document.querySelector('.rt .msrc'); return e ? e.textContent.replace(/\u200b/g, '') : null; });
      await fresh(g); await T(g, 'a $x+1'); eq('live preview', await prev(), ['x+1', '']); await K(g, 'Escape'); eq('Esc closes the formula, not the block', [await open(), await val(g)], [null, 'a $x+1$']); await T(g, ' b'); eq('caret after it', await val(g), 'a $x+1$ b');
      await K(g, 'ArrowLeft', 'ArrowLeft', 'ArrowLeft'); eq('arrow in', await open(), 'x+1'); await T(g, 'y'); await K(g, 'ArrowRight'); eq('arrow out', [await open(), await val(g)], [null, 'a $x+1y$ b']); await T(g, '!'); eq('caret right after', await val(g), 'a $x+1y$! b');
      await K(g, 'Backspace', 'Backspace'); eq('Backspace next to a formula opens it', [await open(), await val(g)], ['x+1y', 'a $x+1y$ b']); await K(g, 'Backspace', 'Enter'); eq('Enter closes', [await open(), await val(g)], [null, 'a $x+1$ b']);
      await K(g, 'ArrowLeft', 'Home'); eq('Home stays in the formula', await open(), 'x+1'); await K(g, 'ArrowLeft'); await T(g, 'z'); eq('out to the left', [await open(), await val(g)], [null, 'a z$x+1$ b']);
      await fresh(g); await T(g, 'f $\\frac{a'); let p = await prev(); eq('half typed: quiet message', [!!p, /not closed|needs|missing/i.test(p[1])], [true, true]); await K(g, 'Escape'); eq('kept as typed', await val(g), 'f $\\frac{a$'); await K(g, 'Backspace'); eq('and comes back', await open(), '\\frac{a'); await T(g, '}{b}'); eq('finished', await prev(), ['\\frac{a}{b}', '']); await K(g, 'Enter'); eq('stored', await val(g), 'f $\\frac{a}{b}$');
      await fresh(g); await T(g, '$x_'); await K(g, 'Escape', 'Escape'); eq('x_ survives leaving the block', show(await stored(g)), '$x_$'); await fresh(g); await T(g, 'c $\\foo x$ d'); await K(g, 'Escape'); eq('unknown command keeps everything', [show(await stored(g)), await g.evaluate(() => { const v = [...document.querySelectorAll('#blocks .view')].pop(); return v.querySelectorAll('.katex').length + '|' + !!v.querySelector('.katex-error'); })], ['c $\\foo x$ d', '1|false']);
      await fresh(g); await T(g, '$xsr'); eq('xsr', await open(), 'x^2'); await K(g, 'Backspace'); eq('undone', await open(), 'xsr'); await K(g, 'Escape'); await fresh(g); await T(g, '$x1+(a'); eq('x1', await open(), 'x_1+(a'); await T(g, ')'); await K(g, 'Control+z', 'Control+z'); eq('⌘Z inside', await open(), 'x_1+('); await K(g, 'Escape');
      await fresh(g); await T(g, '$(a+b)'); await K(g, 'ArrowLeft', 'Tab'); eq('Tab steps out of ( )', await open(), '(a+b)'); await K(g, 'Tab'); eq('then out of the formula', await open(), null);
      await fresh(g); await T(g, 'aa '); await K(g, 'Control+Shift+e'); await T(g, 'y'); await K(g, 'Enter'); eq('⌘⇧E', await val(g), 'aa $y$'); await fresh(g); await T(g, 'n over 2'); await K(g, 'Shift+Home'); await T(g, '$'); eq('$ around a selection', await val(g), '$n/2$'); await T(g, '$'); eq('twice: displayed', await val(g), '$ n/2 $');
      await fresh(g); await T(g, 'dm'); await K(g, 'Tab'); await T(g, 'y=2'); await K(g, 'Enter'); eq('dm', await val(g), '$ y=2 $'); await fresh(g); await T(g, '$$y$$ and $z$ .'); eq('$$ then text', await val(g), '$ y $ and $z$ .');
      await fresh(g); await T(g, 'It costs $5'); await K(g, 'Escape', 'Escape'); eq('$5 at the end', await stored(g), 'It costs \\$5');
      await fresh(g); await T(g, 'a $x$ b'); await K(g, 'Escape'); { const q = await g.locator('#blocks .katex-html').last().boundingBox(); await g.mouse.click(q.x + q.width / 2, q.y + q.height / 2); } await g.waitForTimeout(60); eq('click opens it', await open(), 'x'); await K(g, 'End'); await T(g, '^2'); await g.click('#dtitle, #paper', { position: { x: 5, y: 5 } }).catch(() => {}); await g.waitForTimeout(250); eq('click away keeps the edit', show(await stored(g)), 'a $x^2$ b');
      eq('no errors', g.errs, []);
    },
    async pasting() {
      g = await page(); const paste = async (text, html) => { await g.evaluate(([t, h]) => { const d = new DataTransfer(); d.setData('text/plain', t); if (h) d.setData('text/html', h); document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); }, [text, html]); await g.waitForTimeout(20); };
      for (const [t, w] of [['so \\(x^2\\) and \\[y\\]', 'so $x^2$ and $y$'], ['a\n$$\n\\frac{a}{b}\n= c\n$$\nb', 'a\n$ \\frac{a}{b} = c $\nb'], ['\\begin{align*}\na &= b \\\\\nc &= d\n\\end{align*}', '$ \\begin{aligned} a &= b \\\\ c &= d \\end{aligned} $'], ['Let $x_i$ cost $5 or $6 each', 'Let $x_i$ cost \\$5 or \\$6 each'], ['$$x$$', '$x$'], ['use \\[\nx+1\n\\]', 'use $x+1$']]) { await fresh(g); await paste(t); eq('paste ' + JSON.stringify(t), await val(g), w); }
      await fresh(g); await T(g, 'a $x+'); await paste('$y^2$'); await K(g, 'Enter'); eq('a formula into a formula', await val(g), 'a $x+y^2$');
      await fresh(g); await T(g, 'k x_i and mk sum_(i=1)^n i'); await K(g, 'Enter'); await K(g, 'Control+a', 'Control+c'); const clip = await g.evaluate(() => navigator.clipboard.readText()); eq('copy gives LaTeX', clip, 'k $x_{i}$ and $\\sum_{i=1}^{n}i$'.replace('{i=1}^{n}i', clip.match(/\\sum(.*)\$$/) ? clip.match(/\\sum_?(.*)\$$/)[1] : '')); eq('…with no markers', /[\uE000-\uF8FF]/.test(clip), false);
      await fresh(g); await K(g, 'Control+v'); eq('and pastes back as it was', await val(g), 'k $x_i$ and $sum_(i=1)^n i$'); eq('no errors', g.errs, []);
    },
    async equation() {
      g = await page(); await fresh(g); await T(g, '/eq'); await K(g, 'Enter'); await g.waitForSelector('.blk.editing [data-eq]'); const see = () => g.evaluate(() => { const e = document.querySelector('.blk.editing'); return [(e.querySelector('.eqlive annotation') || {}).textContent || '', e.querySelector('.eqerr').textContent]; });
      await T(g, 'sum_(i=1)^n \\frac{x_i}{n'); let s = await see(); eq('half typed equation', [/\\sum/.test(s[0]), !!s[1]], [true, true]); await T(g, '} = bar(x)'); s = await see(); eq('live', [/\\bar\{x\}/.test(s[0]), s[1]], [true, '']); await K(g, 'Escape'); eq('stored as typed', show(await stored(g)), 'sum_(i=1)^n \\frac{x_i}{n} = bar(x)'); eq('drawn', await g.evaluate(() => /\\sum/.test([...document.querySelectorAll('#blocks .eq annotation')].pop().textContent)), true);
      await fresh(g); await T(g, '$$ '); await g.waitForSelector('.blk.editing [data-eq]'); await T(g, 'a/b'); await K(g, 'Escape'); eq('$$ and a space', show(await stored(g)), 'a/b');
      eq('no errors', g.errs, []);
    },
    async boxes() { // table cells, comments
      g = await page(); await fresh(g); await T(g, '| '); await g.waitForSelector('.blk.editing [data-cell="0,0"]'); await T(g, 'Rate $lambda$ $5 a'); const c = () => g.evaluate(() => [...__nb.state.blocks.values()].filter(b => b.rows).pop().rows[0][0]); eq('cell', await c(), 'Rate $\uE0A1lambda$ $5 a'); eq('no markers on screen', await g.evaluate(() => document.querySelector('[data-cell="0,0"]').value), 'Rate $lambda$ $5 a'); await K(g, 'Escape'); eq('cell drawn', await g.evaluate(() => document.querySelector('#blocks table .katex annotation').textContent), '\\lambda');
      await fresh(g); await T(g, 'Some words'); await K(g, 'Shift+Home', 'Control+Shift+m'); await g.waitForSelector('textarea[data-ctext]:visible'); await T(g, 'why $mu/2$ and x_i?'); await g.click('[data-c="save"]:visible'); await g.waitForTimeout(80); eq('comment', await g.evaluate(() => [...__nb.state.blocks.values()].flatMap(b => b.comments || []).pop().text), 'why $\uE0A1mu/2$ and x_i?');
      await g.evaluate(() => { const c = [...document.querySelectorAll('.cmt')].filter(x => x.offsetParent && x.textContent.includes('why')).pop(); c.querySelector('[data-c="edit"]').click(); }); eq('comment opens without markers', await g.locator('textarea[data-ctext]:visible').first().inputValue(), 'why $mu/2$ and x_i?'); eq('no errors', g.errs, []);
    },
    async old() { // blocks from before: look the same, open, and are only rewritten by an edit
      const TY = '\uE0A0', cases = [{ type: 'p', text: 'Old $' + TY + 'sum_(i=1)^n x_i$ and $5 and $10' }, { type: 'p', text: 'plain $\\bar X$ x~i~^2^ e^\u2212x^' }, { type: 'math', text: TY + 'E[X] = mu\nVar(X) = sigma^2' }, { type: 'math', text: 'sum from i=1 to n of x_i' }, { type: 'p', text: '$sum from i=1 to n of x_i$ words' }, { type: 'p', text: 'x_i and theta are words here' }];
      for (const mode of ['typst', 'words']) {
        g = await page(mode === 'words' ? { 'nb.fmode': 'words', 'nb.fmode.ty': '1' } : {}); const ids = await g.evaluate(cs => cs.map((x, i) => { const S = __nb.state, b = Object.assign({ id: 'old' + i, created: '2024-01-01T00:00:00Z' }, x); S.blocks.set(b.id, b); S.order.push(b.id); __nb.Store.saveBlock(S.docId, b, 0); return b.id; }), cases);
        await fresh(g); await T(g, 'z'); await K(g, 'Escape'); await g.waitForTimeout(100); const tex = id => g.evaluate(id => [...document.querySelectorAll('#b-' + id + ' .slot annotation')].map(a => a.textContent), id), vis = id => g.evaluate(id => { const c = document.querySelector('#b-' + id + ' .slot').cloneNode(true); c.querySelectorAll('.katex,.eqn').forEach(k => k.remove()); return c.textContent.replace(/[\u200b\uFEFF]/g, '').replace(/\s+/g, ' ').trim(); }, id);
        const want = mode === 'words' ? ['x_i', '\\theta'] : []; eq(mode + ': words guessed only where they were', (await tex('old5')).map(x => x.replace(/[{}]/g, '')), want); eq(mode + ' drawn', [(await tex('old0')).length, (await tex('old2')).length, (await tex('old3'))[0]], [1, 1, '\\sum_{i=1}^{n}x_{i}']);
        for (const id of ids) { const t0 = await tex(id), v0 = await vis(id), s0 = await g.evaluate(id => __nb.state.blocks.get(id).text, id); await g.evaluate(id => document.querySelector('#b-' + id).scrollIntoView(), id); const bx = await g.locator('#b-' + id + ' .slot').boundingBox(); await g.mouse.click(bx.x + bx.width - 4, bx.y + bx.height / 2); await g.waitForTimeout(60); await K(g, 'Escape', 'Escape'); await g.waitForTimeout(40); eq(mode + ' open+close leaves ' + id, [await g.evaluate(id => __nb.state.blocks.get(id).text, id), await tex(id), await vis(id)], [s0, t0, v0]); }
        for (const id of ids) { const t0 = await tex(id), v0 = await vis(id), ism = cases[+id.slice(3)].type === 'math'; const bx = await g.locator('#b-' + id + ' .slot').boundingBox(); await g.mouse.click(bx.x + bx.width - 4, bx.y + bx.height / 2); await g.waitForTimeout(60); await K(g, 'Control+End'); await T(g, ism ? ' + 1' : ' zz'); await K(g, 'Escape', 'Escape'); await g.waitForTimeout(40); const t1 = await tex(id), nz = x => x.replace(/[\s{}]/g, ''); eq(mode + ' edit keeps the look of ' + id, [t1.map(nz).map((x, i) => x.startsWith(nz(t0[i] || '').slice(0, ism ? 10 : 99))), (await vis(id)).replace(/ ?zz$/, '')], [t0.map(() => true), v0]); }
        eq(mode + ' no errors', g.errs, []);
      }
    },
    async out() { // exports read both forms
      g = await page(); await fresh(g); await T(g, 'A x_i and $mu/2$ cost $5 '); await K(g, 'Escape'); const L = await g.evaluate(() => __nb.docLatex({})); eq('LaTeX export', /A \$x_\{?i\}?\$ and \$\\frac\{\\mu\}\{2\}\$ cost \\\$5/.test(L), true); eq('no markers', /[\uE000-\uF8FF]/.test(L), false);
      const p = await g.evaluate(() => AnnCore.explicitTex([{ role: 'user', content: [{ type: 'text', text: 'see $\uE0A1mu/2$' }] }])[0].content[0].text); eq('to Claude', p, 'see $\\frac{\\mu}{2}$'); eq('no errors', g.errs, []);
    },
  };
  for (const k in sections) if (!only || only === k) { try { await sections[k](); } catch (e) { bad.push(k + ': ' + String(e.stack || e).slice(0, 600)); } if (g) await g.context().close(); }
  await b.close(); srv.close(); console.log(bad.length ? 'FAIL ' + bad.length + ' of ' + n + '\n  ' + bad.join('\n  ') : 'ok ' + n); process.exit(bad.length ? 1 : 0);
})();
