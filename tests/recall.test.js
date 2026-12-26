// Recall in a real browser. Serve the site, then: NB_URL=http://localhost:8104/ node tests/recall.test.js
const assert = require('assert'), fs = require('fs'), F = require('./recall.fixture.js');
const all = [], T = (name, fn, o) => all.push({ name, fn, o }); const only = process.argv[2];
const n = (g, sel) => g.locator('#recall ' + sel).count(), txt = (g, sel) => g.locator('#recall ' + sel).first().innerText();
const cues = (g) => g.$$eval('#recall .rc .rc-cue', L => L.map(x => x.innerText.replace(/\s+/g, ' ').trim()));
const wait = (g, t) => g.waitForTimeout(t || 350);
const edit = async (g, i, f, text) => { await g.click(`#recall .rc:nth-child(${i}) [data-f=${f}]`); await g.keyboard.press('Control+a'); await g.keyboard.type(text); await g.keyboard.press('Escape'); await wait(g, 200); };
const menu = async (g, i, label) => { await g.click(`#recall .rc:nth-child(${i}) [data-a=menu]`); await g.locator('.menu >> text=' + label).first().click(); await wait(g); };
const PICKS = JSON.stringify({ one: 'Heat spreads out and its maximum never grows.', cards: [
  { cue: 'Which way does heat flow?', line: 'Down the gradient: the flux is $-k u_x$.', formula: '$q = -k \\partial_x u$', src: ['p1'] },
  { cue: 'Where is the maximum of $u$?', line: 'At the start or on the sides.', formula: '', src: ['[t1]'] },
  { cue: 'Broken formula', line: 'Its formula cannot be drawn.', formula: '\\frac{1', src: ['nowhere'] }] });
const build = async (g) => { await g.go('l1', 'recall'); await g.click('[data-a=addpicked]'); await g.keyboard.press('Escape'); await wait(g); };

T('build from the notes, no AI', async g => {
  await g.go('l1'); await g.click('#viewSeg [data-nv=recall]'); await wait(g);
  const on = await g.$$eval('#recall [data-pick]', L => L.map(x => [x.closest('li').querySelector('.pk-c').innerText, x.checked]));
  assert(on.some(([c, k]) => c === 'Heat equation' && k) && on.some(([c, k]) => c === 'Maximum principle' && k) && !on.some(([c]) => /Proof/.test(c)), JSON.stringify(on));
  await g.click('#recall li:has-text("Infinite speed") label'); await g.click('[data-a=addpicked]'); await wait(g);
  assert.equal(await n(g, '.rc'), 5); assert.deepEqual((await cues(g)).slice(0, 3), ['Heat flow', 'Heat equation', 'Maximum principle']);
  await g.keyboard.type('down the slope, at rate k'); await g.keyboard.press('Enter'); await g.keyboard.type('u diffuses'); await g.keyboard.press('Escape'); await wait(g, 900);
  const s = await g.sheet(); assert.equal(s.cards[0].line, 'down the slope, at rate k'); assert.equal(s.cards[1].line, 'u diffuses'); assert.equal(g.asked.length, 0, 'nothing may be sent to Claude unasked');
  await g.reload(); await g.ready(); await g.go('l1', 'recall'); assert.equal(await txt(g, '.rc:nth-child(2) .rc-line'), 'u diffuses');
  assert.equal(await g.evaluate(() => window.NB.state.blocks.get('d1').text.includes('u_{xx}')), true, 'the notes stay as they were');
});
T('a line typed just before a reload is kept', async g => {
  await build(g); await g.click('#recall .rc:nth-child(1) [data-f=line]'); await g.keyboard.type('gamma line'); await g.reload(); await g.ready(); assert.equal((await g.sheet()).cards[0].line, 'gamma line');
});
T('suggested cards have names of their own, with their formulas whole', async g => {
  const D = F.docs(), T0 = D['docs/l3'].created, put = (id, type, text, pos) => { D['docs/l3/blocks/' + id] = { id, type, text, pos, created: T0 }; };
  put('q1', 'math', 'a = b', 90001); put('q2', 'p', 'So the wave speed $c_0$ is given by:', 90002); put('q3', 'math', 'c = d', 90003); put('q4', 'math', 'e = f', 90004); put('q5', 'p', 'A sequence $M_n$ of _one_ kind.', 90005); D['docs/l3/blocks/q5'].marks = { star: true };
  await g.seed(D); await g.go('l3', 'recall'); const L = await g.$$eval('#recall [data-pick]', L => L.map(x => { const c = x.closest('li').querySelector('.pk-c').cloneNode(true); c.querySelectorAll('.katex-html').forEach(k => k.remove()); return [c.textContent.replace(/\s+/g, ' ').trim(), x.checked]; }));
  assert.equal(new Set(L.map(x => x[0])).size, L.length, JSON.stringify(L)); assert(L.some(([c, on]) => /^So the wave speed .*is given by$/.test(c) && !on), JSON.stringify(L)); assert(L.some(([c, on]) => c === 'Waves (3)' && !on), JSON.stringify(L));
  assert(await g.$$eval('#recall .pk-c msub', L => L.some(x => x.textContent === 'Mn')), 'M_n keeps its subscript');
});
T('build with Claude; wording is not mine until I take it', async g => {
  g.ai = () => '```json\n' + PICKS + '\n```'; await g.go('l1', 'recall'); await g.click('[data-a=suggest]'); await g.waitForSelector('#recall .rv-pick:has-text("Claude picked")');
  assert(!/\\text\{undefined/.test(g.asked[0]) && g.asked[0].length < 4000 && /\bp1\b/.test(g.asked[0]));
  await g.click('[data-a=addpicked]'); await g.keyboard.press('Escape'); await wait(g); let s = await g.sheet();
  assert.equal(s.cards.length, 3); assert(s.cards.every(c => !c.line && c.sug)); assert.equal(s.cards[0].f, 'q = -k \\partial_x u'); assert.equal(s.cards[2].f, '', 'a formula that can’t be drawn is dropped'); assert.equal(s.cards[1].src[0].id, 't1'); assert(!s.one && s.oneSug);
  assert.equal(await n(g, '.rc-line.sug'), 3); await g.click('.rc:nth-child(1) [data-a=use]'); await g.click('.rc:nth-child(2) [data-a=own]'); await g.keyboard.type('at the start or the edge'); await g.keyboard.press('Escape'); await wait(g);
  s = await g.sheet(); assert.equal(s.cards[0].line, 'Down the gradient: the flux is $-k u_x$.'); assert.equal(s.cards[1].line, 'at the start or the edge'); assert.equal(await n(g, '.rc-line.sug'), 1);
});
T('a bad or missing answer from Claude leaves the picker usable', async g => {
  await g.go('l1', 'recall'); g.ai = () => 'Sure! Here are some thoughts.'; await g.click('[data-a=suggest]'); await g.waitForSelector('.rv-err'); assert(/couldn’t be read/.test(await txt(g, '.rv-err'))); assert(await n(g, '[data-pick]') > 3);
  g.ai = () => null; await g.click('[data-a=suggest]'); await wait(g, 1500); await g.waitForSelector('.rv-err', { timeout: 20000 }); assert(await n(g, '[data-a=addpicked]'));
});
T('check my line', async g => {
  await build(g); await edit(g, 3, 'line', 'the max is inside'); let say = { ok: false, say: 'It sits at $t=0$ or on the sides, never first inside, ' + 'and so on '.repeat(40) }; g.ai = () => JSON.stringify(say);
  await menu(g, 3, 'Check my line'); await g.waitForSelector('.rc-ck.fix .katex'); assert((await txt(g, '.rc-ck')).split(/\s+/).length <= 45); assert(/Maximum principle/.test(g.asked[0]) && !/infinite speed/i.test(g.asked[0]), 'only the source goes along');
  await edit(g, 3, 'line', 'the max is at t=0 or on the sides'); assert.equal(await n(g, '.rc-ck'), 0, 'a verdict on other words is not shown');
  say = { ok: true, say: '' }; await menu(g, 3, 'Check my line'); await g.waitForSelector('.rc-ck.ok'); assert.equal((await txt(g, '.rc-ck')).trim(), 'Right.');
});
T('test mode', async g => {
  await build(g); await edit(g, 1, 'line', 'down the slope'); await g.click('[data-a=test]'); await wait(g);
  assert.equal(await n(g, '.rc.hid'), 4); assert(!(await g.locator('#recall').innerText()).includes('down the slope')); await g.keyboard.press('Space'); await wait(g, 150); assert((await g.locator('#recall').innerText()).includes('down the slope'));
  await g.keyboard.press('2'); await g.click('.rc:nth-child(3) .rc-hid'); await wait(g, 150); await g.click('.rc:nth-child(3) [data-a=not]'); await wait(g, 150);
  for (let i = 0; i < 2; i++) { await g.keyboard.press('Space'); await g.keyboard.press('2'); await wait(g, 100); }
  assert(/3 of 4 known/.test(await txt(g, '.rv-bar'))); await g.click('[data-a=again]'); assert.equal(await n(g, '.rc'), 1); await g.keyboard.press('Escape'); await wait(g);
  assert.equal(await n(g, '.rc-not'), 1); await g.click('[data-a=test]'); assert.equal((await cues(g))[0], 'Maximum principle', '“not yet” comes first'); assert.equal((await g.sheet()).cards[2].rev.s, 'not');
});
T('drag, merge, split, delete, undo', async g => {
  await build(g); await edit(g, 1, 'line', 'Heat moves. It slows down.'); await edit(g, 2, 'line', 'Curvature drives it');
  const at = async i => { const b = await g.locator(`#recall .rc:nth-child(${i})`).boundingBox(); return b; }; const a = await at(1), b = await at(3);
  await g.mouse.move(a.x + 50, a.y + 20); const gr = await g.locator('.rc:nth-child(1) .rc-grip').boundingBox(); await g.mouse.move(gr.x + 8, gr.y + 8); await g.mouse.down(); await g.mouse.move(gr.x + 8, b.y + 10, { steps: 8 }); await g.mouse.move(gr.x + 8, b.y + b.height - 4, { steps: 4 }); await g.mouse.up(); await wait(g);
  assert.deepEqual((await cues(g)).slice(0, 3), ['Heat equation', 'Maximum principle', 'Heat flow']); await g.keyboard.press('Control+z'); await wait(g); assert.equal((await cues(g))[0], 'Heat flow');
  await menu(g, 1, 'Merge with the card below'); let s = await g.sheet(); assert.equal(s.cards.length, 3); assert.equal(s.cards[0].cue, 'Heat flow; Heat equation'); assert.equal(s.cards[0].line, 'Heat moves. It slows down. Curvature drives it'); assert.equal(s.cards[0].src.length, 2); assert(s.cards[0].f);
  await g.keyboard.press('Control+z'); await wait(g); assert.equal(await n(g, '.rc'), 4); await g.keyboard.press('Control+Shift+z'); await wait(g); assert.equal(await n(g, '.rc'), 3); await g.keyboard.press('Control+z'); await wait(g);
  await menu(g, 1, 'Split in two'); await g.keyboard.type('Second half'); await g.keyboard.press('Escape'); await wait(g); s = await g.sheet(); assert.deepEqual(s.cards.slice(0, 2).map(c => c.line), ['Heat moves.', 'It slows down.']); assert.equal(s.cards[1].cue, 'Second half');
  await menu(g, 2, 'Delete'); assert.equal((await g.sheet()).cards.length, 4); await g.click('.toast button, #toast button'); await wait(g); assert.equal((await g.sheet()).cards.length, 5);
  assert.equal(await g.evaluate(() => window.NB.state.blocks.size), 10, 'undo here never touched the notes');
});
T('keys in Recall don’t reach the hidden notes', async g => {
  await build(g); await g.click('#recall .rv-n'); for (const k of ['Control+a', 'Delete', 'Backspace', 'Control+x']) await g.keyboard.press(k); await wait(g, 800);
  assert.equal(await g.evaluate(() => window.NB.state.blocks.size), 10); assert.equal((await g.sheet()).cards.length, 4);
});
T('source changed, source deleted', async g => {
  await build(g); assert.equal(await n(g, '.rc-mark'), 0);
  await g.evaluate(async () => { const d = await window.claude.use('db'); const r = d.doc('docs/l1/blocks/t1'); const x = (await r.get()).data(); await r.set(Object.assign({}, x, { text: x.text.replace('maximum', 'minimum') })); await d.doc('docs/l1/blocks/d1').delete(); });
  await g.reload(); await g.ready(); await g.go('l1', 'recall'); assert.equal(await txt(g, '.rc:nth-child(3) .rc-mark'), 'note changed'); assert.equal(await txt(g, '.rc:nth-child(2) .rc-mark'), 'source deleted'); assert.equal(await n(g, '.rc-mark'), 2);
  await g.click('.rc:nth-child(3) .rc-mark'); await g.click('.menu >> text=My card is still right'); await wait(g); assert.equal(await n(g, '.rc-mark'), 1);
  await g.click('.rc:nth-child(3) .rc-src'); await wait(g, 700); assert(await g.locator('#b-t1').isVisible()); assert(!await g.locator('#recall').isVisible());
});
T('course sheet: grouped, searchable, only not yet, prints on a page or two', async g => {
  await build(g); await edit(g, 1, 'line', 'down the slope'); await g.go('l2'); await g.click('[data-a=addpicked]'); await g.keyboard.press('Escape'); await edit(g, 2, 'line', 'E goes down'); await g.click('[data-a=test]'); await g.keyboard.press('Space'); await g.keyboard.press('1'); await g.keyboard.press('Escape');
  await g.click('[data-a=course]'); await wait(g); assert.deepEqual(await g.$$eval('.rv-lec h2', L => L.map(x => x.innerText)), ['Lecture 1: the heat equation', 'Lecture 2: energy methods']); assert(/Lecture 3/.test(await txt(g, '.rv-none')));
  await g.click('#rvq'); await g.keyboard.type('goes down'); await wait(g, 400); assert.equal(await n(g, '.rc'), 1); assert.equal(await g.evaluate(() => document.activeElement.id), 'rvq'); await g.fill('#rvq', ''); await g.click('#rvonly'); await wait(g); assert.equal(await n(g, '.rc'), 1); await g.click('#rvonly'); await wait(g);
  const pdf = (await g.pdf({ preferCSSPageSize: true })).toString('latin1'); assert((pdf.match(/\/Type\s*\/Page\b/g) || []).length <= 2); await g.emulateMedia({ media: 'print' }); assert(!await g.locator('header.bar').isVisible()); assert(await g.locator('.rv-title').isVisible()); await g.emulateMedia({ media: 'screen' });
  await g.click('.rc:last-child .rc-cue >> nth=-1'); await wait(g, 700); assert.equal(await g.evaluate(() => window.NB.state.docId), 'l2'); assert(await n(g, '[data-a=lecture][aria-pressed=true]'));
});
T('copy as Markdown and LaTeX', async g => {
  await build(g); await edit(g, 1, 'line', 'flux is $-k u_x$ & more'); const copy = async l => { await g.click('[data-a=more]'); await g.click('.menu >> text=' + l); await wait(g); return g.evaluate(() => navigator.clipboard.readText()); };
  const md = await copy('Copy as Markdown'); assert(md.startsWith('# Lecture 1: the heat equation')); assert(/- \*\*Heat flow\*\*: flux is \$-k u_\{?x\}?\$ & more/.test(md), md);
  const tex = await copy('Copy as LaTeX'); assert(/\\begin\{document\}[\s\S]*\\textbf\{Heat flow\}\\quad flux is \$-k u_\{?x\}?\$ \\& more[\s\S]*\\\[[\s\S]*\\end\{document\}/.test(tex), tex.slice(-900));
});
T('a spine and its answers become the sheet', async g => {
  await g.evaluate(async ([s, a]) => { const d = await window.claude.use('db'); await d.doc('docs/l1/study/spine').set(s); await d.doc('docs/l1/study/explain').set(a); }, [F.SPINE, F.ANSWERS]);
  await g.reload(); await g.ready(); await g.go('l1', 'recall'); assert.deepEqual(await cues(g), ['Heat flows down the gradient', 'The maximum sits on the edge', 'Why can the maximum not grow?']);
  assert.equal(await txt(g, '.rc:nth-child(2) .rc-line'), 'the max is attained at t = 0 or on the sides'); assert.equal(await n(g, '.rc-ck.ok'), 1); assert(/Say the rate/.test(await txt(g, '.rc-ck.fix'))); assert.equal(await n(g, '.rc-line.sug'), 1); assert.equal(await n(g, '.rc-mark'), 0);
  assert.equal(await g.sheet(), null, 'looking doesn’t write'); await g.click('.rv-one [data-a=useone]'); await wait(g); const s = await g.sheet(); assert.equal(s.cards.length, 3); assert.equal(s.one, 'Heat spreads and its maximum never grows.');
  await g.click('[data-a=more]'); await g.click('.menu >> text=Earlier spine'); await g.waitForSelector('.oldspine h3'); assert((await g.locator('.oldspine').innerText()).includes('Heat only averages')); assert(await g.sheet('l1', 'spine'), 'the spine is kept');
});
T('from the notes: block menu and addLine', async g => {
  await g.go('l1'); await g.evaluate(() => window.RecallView.addLine('l1', 't1', 'The maximum of $u$ is on the edge. ' + 'And more is true. '.repeat(30))); await wait(g); let s = await g.sheet(); assert.equal(s.cards.length, 1); assert.equal(s.cards[0].cue, 'Maximum principle'); assert(s.cards[0].sug && !s.cards[0].line && s.cards[0].sug.split(' ').length <= 62);
  await g.evaluate(() => { window.RecallView.addLine('l1', 't1', 'A second thing.', { mine: true }); return window.RecallView.addLine('l2', 'e2', 'Energy is half the square.'); }); await wait(g); s = await g.sheet(); assert.equal(s.cards.length, 2); assert.equal(s.cards[1].line, 'A second thing.'); assert.equal((await g.sheet('l2')).cards[0].cue, 'Energy');
  await g.hover('#b-w1'); await g.click('#b-w1', { button: 'right' }); await g.click('.menu button:has-text("Recall")'); await wait(g); assert.equal((await g.sheet()).cards.length, 3);
});
T('duplicate and delete', async g => {
  await build(g); await g.hover('.docrow[data-doc="l1"]'); await g.click('[data-dm="l1"]'); await g.click('.menu >> text=Duplicate'); await wait(g, 900);
  const id = await g.evaluate(() => [...window.NB.state.docs.values()].find(d => /copy/i.test(d.title)).id); const s = await g.sheet(id); assert.equal(s.cards.length, 4); await g.go(id, 'recall'); assert.equal(await n(g, '.rc-mark'), 0, 'the copy points at its own blocks');
});
T('backup and restore', async (g, x) => {
  await build(g); await edit(g, 1, 'line', 'down the slope'); await wait(g, 900); const dl = g.waitForEvent('download'); await g.evaluate(() => { window.__nbBackupFile(); }); await wait(g, 1500); const b = g.locator('[data-bk=ch] button').first(); if (await b.count()) await b.click(); const f = await (await dl).path(); const zip = '/tmp/recall-test-' + process.pid + '.zip'; fs.copyFileSync(f, zip);
  const y = await F.open({ docs: null }); y.g.on('dialog', d => d.accept()); const fc = y.g.waitForEvent('filechooser'); await y.g.evaluate(() => { window.__web.restore(); }); const nav = y.g.waitForNavigation(); await (await fc).setFiles(zip); await nav; await y.g.ready(); fs.unlinkSync(zip);
  await y.g.go('l1', 'recall'); assert.equal(await txt(y.g, '.rc:nth-child(1) .rc-line'), 'down the slope'); assert.equal(await n(y.g, '.rc'), 4); await y.b.close();
});
T('two copies of a sheet join card by card', async g => {
  const r = await g.evaluate(() => { const c = (id, line, t, rev) => ({ id, cue: id, line, f: '', src: [], t, rev }); const a = { v: 1, one: 'x', at: '3', cards: [c('a', 'new', '3'), c('b', 'b', '1', { s: 'got', t: '1' })], gone: { z: '2' } }, b = { v: 1, one: '', at: '2', cards: [c('a', 'old', '1'), c('n', 'only here', '2'), c('b', 'b', '1', { s: 'not', t: '2' }), c('z', 'deleted', '1')] }; return [window.RecallView.merge(a, b), window.RecallView.merge(b, a)]; });
  for (const m of r) { assert.deepEqual(m.cards.map(c => c.id), ['a', 'n', 'b']); assert.equal(m.cards[0].line, 'new'); assert.equal(m.cards[2].rev.s, 'not'); assert.equal(m.one, 'x'); }
});
const R = (d, n, s) => { const t = new Date(); t.setDate(t.getDate() - d); return { s: s || 'got', t: t.toISOString(), n }; };
const withRevs = async (g, revs) => { await build(g); await wait(g, 900); const s = await g.sheet(); s.cards.forEach((c, i) => { if (revs[i]) c.rev = revs[i]; }); await g.evaluate(async s => { window.NB.study.put('l1', 'recall', s); }, s); await wait(g, 900); await g.reload(); await g.ready(); await g.go('l1', 'recall'); };
T('review dates: calendar days, month ends, clock changes, old cards', async g => {
  assert.equal(await g.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone), 'America/New_York');
  const r = await g.evaluate(() => { const D = window.RecallView._due, at = (...a) => new Date(...a), iso = (...a) => at(...a).toISOString(), d = v => { const x = D.dueDate(v); return [x.getFullYear(), x.getMonth() + 1, x.getDate(), x.getHours()].join('-'); };
    return { late: d({ s: 'not', t: iso(2026, 0, 31, 23, 50), n: 0 }), leap: d({ s: 'got', t: iso(2028, 1, 28, 9), n: 1 }), year: d({ s: 'got', t: iso(2026, 11, 28, 9), n: 3 }), spring: d({ s: 'got', t: iso(2026, 2, 7, 23, 30), n: 2 }), gaps: [1, 2, 3, 4, 5, 6, 9].map(n => D.daysTo({ s: 'got', t: iso(2026, 1, 20, 12), n }, at(2026, 1, 20, 13))),
      fall: D.daysTo({ s: 'got', t: iso(2026, 9, 31, 23), n: 2 }, at(2026, 10, 1, 1)), springTo: D.daysTo({ s: 'got', t: iso(2026, 2, 7, 23), n: 2 }, at(2026, 2, 8, 1)), old: d({ s: 'got', t: iso(2026, 4, 1, 8) }), none: D.dueDate(undefined),
      words: [[1, 25], [2, 25], [3, 25], [4, 2], [4, 25]].map(([n, day]) => D.whenIs({ s: 'got', t: iso(2026, 11, day, 9), n }, at(2026, 11, day, 10))) }; });
  assert.deepEqual(r, { late: '2026-2-1-0', leap: '2028-2-29-0', year: '2027-1-4-0', spring: '2026-3-10-0', gaps: [1, 3, 7, 14, 30, 60, 60], fall: 2, springTo: 2, old: '2026-5-2-0', none: null, words: ['tomorrow', 'in 3 days', 'in 7 days', 'Dec 16', 'Jan 8, 2027'] });
}, { ctx: { timezoneId: 'America/New_York' } });
T('to review today: only what is due; the wait grows', async g => {
  await withRevs(g, [R(4, 2), R(1, 2), R(3, undefined), null]); // due · not until two days from now · an old card without a count · new
  assert.equal(await txt(g, '.rv-due'), '2 to review today'); assert.equal(await g.evaluate(() => window.RecallView.due('l1')), 2); assert.equal(await g.evaluate(() => window.RecallView.due()), 2);
  assert.deepEqual(await g.$$eval('#recall .rc', L => L.map(x => (x.querySelector('.rc-next') || {}).textContent || '')), ['next: today', 'next: in 2 days', 'next: today', '']);
  await g.click('[data-a=course]'); await wait(g); assert.equal(await txt(g, '.rv-due'), '2 to review today'); await g.click('[data-a=due]'); assert.equal(await n(g, '.rc'), 2); await g.keyboard.press('Escape'); await g.click('[data-a=lecture]'); await wait(g);
  await g.click('[data-a=due]'); await wait(g); assert.equal(await n(g, '.rc'), 2); await g.keyboard.press('Space'); await g.keyboard.press('2'); await wait(g, 150); await g.keyboard.press('Space'); await g.keyboard.press('1'); await wait(g, 150);
  assert(/1 comes back tomorrow, 1 in 7 days\./.test(await txt(g, '.rv-bar')), await txt(g, '.rv-bar'));
  await g.keyboard.press('Escape'); await wait(g); assert.equal(await n(g, '.rv-due'), 0); assert.equal(await g.evaluate(() => window.RecallView.due('l1')), 0);
});
T('going over a card again the same day does not stretch its wait', async g => {
  await build(g); for (let k = 0; k < 2; k++) { await g.click('[data-a=test]'); for (let i = 0; i < 4; i++) { await g.keyboard.press('Space'); await g.keyboard.press('2'); await wait(g, 80); } assert(/They come back tomorrow\./.test(await txt(g, '.rv-bar'))); await g.keyboard.press('Escape'); await wait(g, 100); }
  assert.deepEqual((await g.sheet()).cards.map(c => c.rev.n), [1, 1, 1, 1]);
});
T('a wide formula fits, or shows that it scrolls; also in a test and on paper', async g => {
  await build(g); await wait(g, 900); const s = await g.sheet(), long = k => Array.from({ length: k }, (_, i) => 'a_{' + i + '} + b_{' + i + '}').join(' + '); s.cards[0].f = 'x = 1'; s.cards[1].f = long(7); s.cards[2].f = long(30); await g.evaluate(async s => { window.NB.study.put('l1', 'recall', s); }, s); await wait(g, 900); await g.reload(); await g.ready(); await g.go('l1', 'recall');
  const look = () => g.$$eval('#recall .rc-f', L => L.slice(0, 3).map(x => ({ fs: parseFloat(getComputedStyle(x).fontSize), over: x.scrollWidth - x.clientWidth, wide: x.classList.contains('wide'), end: x.classList.contains('end') })));
  let L = await look(); assert.equal(L[0].fs, 15.5); assert(L[1].fs < 15.5 && L[1].fs >= 10.8 && L[1].over <= 1 && !L[1].wide, JSON.stringify(L)); assert(L[2].fs >= 10.8 && L[2].wide && !L[2].end, JSON.stringify(L));
  await g.$$eval('#recall .rc-f', L => { L[2].scrollLeft = 1e5; }); await wait(g, 150); assert((await look())[2].end);
  await g.setViewportSize({ width: 700, height: 850 }); await wait(g); assert((await look())[1].fs >= 10.8); await g.setViewportSize({ width: 1360, height: 850 }); await wait(g); assert(Math.abs((await look())[1].fs - L[1].fs) < 0.1, 'the size comes back'); // (whole pixels of a zoomed page: a hundredth more or less)
  await g.click('[data-a=test]'); for (let i = 0; i < 3; i++) { await g.keyboard.press('Space'); await g.keyboard.press('2'); await wait(g, 100); } assert((await look()).some(x => x.wide)); await g.keyboard.press('Escape'); await wait(g);
  await g.emulateMedia({ media: 'print' }); await g.setViewportSize({ width: 703, height: 1000 }); await wait(g); for (const [w, c] of await g.$$eval('#recall .rc-f', L => L.map(x => [x.querySelector('.katex-html').getBoundingClientRect().width, x.clientWidth]))) assert(w <= c + 1, w + ' > ' + c); // A4 less its margins
});
// Google Drive kept in memory, shared by two browsers
const driveStub = (files) => async r => {
  const q = r.request(), u = new URL(q.url()), meta = f => ({ id: f.id, name: f.name, mimeType: f.mimeType, modifiedTime: f.at, createdTime: f.at }), put = (m, data) => { const f = { id: 'f' + (files.length + 1), name: m.name, mimeType: m.mimeType || 'application/json', parents: m.parents || [], at: new Date(Date.now() + files.length).toISOString(), data }; files.push(f); return f; };
  if (q.method() === 'POST' && /upload/.test(u.pathname)) { const t = q.postDataBuffer().toString('utf8'), bd = t.slice(0, t.indexOf('\r\n')), P = t.split(bd).slice(1, 3).map(x => x.slice(x.indexOf('\r\n\r\n') + 4).replace(/\r\n$/, '')); return r.fulfill({ json: meta(put(JSON.parse(P[0]), P[1])) }); }
  if (q.method() === 'POST') return r.fulfill({ json: meta(put(JSON.parse(q.postData()))) });
  const id = u.pathname.split('/files/')[1], f = files.find(x => x.id === id);
  if (q.method() === 'PATCH') { f.trashed = true; return r.fulfill({ json: meta(f) }); }
  if (id) return r.fulfill({ contentType: 'application/json', body: f.data });
  const Q = u.searchParams.get('q') || '', nm = (Q.match(/name = '([^']+)'/) || [])[1], par = (Q.match(/'([^']+)' in parents/) || [])[1]; r.fulfill({ json: { files: files.filter(x => !x.trashed && (!nm || x.name === nm) && (!par || x.parents.includes(par))).map(meta) } });
};
T('Google Drive: the sheet travels, and two browsers’ changes join', async (g, x) => {
  const files = [], stub = driveStub(files), up = async h => { const e = await h.evaluate(async () => { const D = window.__nbDrive; await D.backupDoc('l1', true); return D.status; }); assert.equal(e, 'ok'); await wait(h, 300); };
  const on = async y => { await y.c.route(/googleapis\.com/, stub); await y.c.addInitScript(() => { localStorage.setItem('nb.web.gClientId', 'x.apps.googleusercontent.com'); localStorage.setItem('nb.web.gOn', '1'); localStorage.setItem('nb.web.gTok', JSON.stringify({ t: 't', exp: Date.now() + 3.6e6 })); }); await y.g.reload(); await y.g.ready(); await wait(y.g, 500); };
  await on(x); await build(g); await edit(g, 1, 'line', 'down the slope'); await up(g);
  const j = JSON.parse(files.filter(f => /notebook\.json$/.test(f.name)).pop().data); assert.equal(j.study.recall.cards.length, 4);
  const y = await F.open({ docs: null }), h = y.g; await on(y); await h.evaluate(async () => { const D = window.__nbDrive, L = await D.folderFiles(); const f = D.newestFor(L, 'l1'); await D.importBackup(await D.fetchBackup(f.id), 'add', f.id); }); await wait(h, 600);
  await h.go('l1', 'recall'); assert.equal(await txt(h, '.rc:nth-child(1) .rc-line'), 'down the slope');
  await edit(h, 2, 'line', 'from the laptop'); await wait(h, 800); await up(h); await edit(g, 3, 'line', 'from the tablet'); await wait(g, 800); await up(g); await up(h);
  await wait(h); for (const k of [g, h]) { const s = await k.sheet(); assert.deepEqual(s.cards.slice(0, 3).map(c => c.line), ['down the slope', 'from the laptop', 'from the tablet']); assert.equal(await k.evaluate(() => [...window.NB.state.docs.values()].filter(d => /heat equation/.test(d.title)).length), 1, 'no second copy of the note'); }
  await y.b.close();
});
(async () => {
  let bad = 0;
  for (const t of all) { if (only && !t.name.includes(only)) continue; const x = await F.open(t.o); try { await t.fn(x.g, x); assert.deepEqual(x.g.errs, []); console.log('ok   ' + t.name); } catch (e) { bad++; console.log('FAIL ' + t.name + '\n     ' + String(e.stack || e).split('\n').slice(0, 6).join('\n     ')); if (process.env.SHOT) await x.g.screenshot({ path: process.env.SHOT + bad + '.png' }); } await x.b.close(); }
  process.exit(bad ? 1 : 0);
})();
