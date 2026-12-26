// A thread condensed to what was unclear and a reminder, driven like a student would: node tests/gist.test.js
// Claude is stubbed: window.fetch answers api.anthropic.com with what ai.reply returns.
const { chromium } = require('playwright'); const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
const ROOT = path.join(__dirname, '..'), TYPE = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.wasm': 'application/wasm' };
const srv = http.createServer((q, r) => { let f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0])); if (f.endsWith('/')) f += 'index.html'; fs.readFile(f, (e, d) => { r.writeHead(e ? 404 : 200, { 'content-type': TYPE[path.extname(f)] || 'application/octet-stream' }); r.end(d); }); });

function stub() {
  localStorage.setItem('nb.web.welcomed', '1'); localStorage.setItem('nb.zoom', '1'); localStorage.setItem('nb.web.anthropicKey', 'sk-ant-test');
  const real = window.fetch.bind(window), LONG = 'A long answer about the combinations $t\'X$. '.repeat(20);
  window.ai = { calls: [], gist: 'Q: Why is $t\'X$ Normal enough?\nA: All the $t\'X$ together fix the joint law.', answer: LONG };
  window.fetch = async (u, o) => {
    u = String(u && u.url || u); if (!u.includes('api.anthropic.com/v1/messages')) return real(u, o);
    const m = JSON.parse(o.body).messages, first = typeof m[0].content === 'string' ? m[0].content : m[0].content.map(x => x.text || '').join(''), g = first.startsWith('A student asked questions'); ai.calls.push({ g, first, n: m.length });
    const text = g ? (typeof ai.gist === 'function' ? ai.gist(first, m.length) : ai.gist) : ai.answer, send = d => 'data: ' + JSON.stringify(d) + '\n\n';
    return new Response(send({ type: 'content_block_delta', delta: { type: 'text_delta', text } }) + send({ type: 'message_delta', delta: { stop_reason: 'end_turn' } }), { status: 200, headers: { 'content-type': 'text/event-stream' } });
  };
}
async function seed() {
  const db = await window.claude.use('db'), t = new Date().toISOString(), R = (id, who, text) => ({ id, who, text, t }); await db.doc('docs/gt').set({ id: 'gt', title: 'Gist test', course: '', created: t, updated: t });
  const talk = 'Every linear combination has to be Normal, and here is a long derivation of it. '.repeat(12);
  const C = { a: [{ id: 'c1', quote: 'random vector', text: 'so is it just normal in each coord??', who: 'me', created: t, replies: [R('r1', 'claude', talk)] }],
    b: [{ id: 'c2', quote: 'determined', text: 'why', who: 'me', created: t, replies: [R('r2', 'claude', talk), R('r3', 'me', 'but why all of them'), R('r4', 'claude', talk)] }], c: [{ id: 'c3', quote: 'plain', text: 'My own remark.', who: 'me', created: t }] };
  let n = 0; for (const [k, text] of [['a', 'A random vector $X$ is Normal if each $t\'X$ is.'], ['b', 'The law of $X$ is determined by all the $t\'X$.'], ['c', 'A plain paragraph with a remark.']]) await db.doc('docs/gt/blocks/' + k).set({ id: k, type: 'p', text, pos: ++n * 1024, created: t, mv: 2, comments: C[k] });
  localStorage.setItem('nb.last', 'gt');
}
const errs = []; let g;
(async () => {
  await new Promise(r => srv.listen(0, r)); const b = await chromium.launch(), c = await b.newContext({ viewport: { width: 1360, height: 850 } }); await c.addInitScript(stub);
  g = await c.newPage(); g.setDefaultTimeout(6000); g.on('pageerror', e => errs.push(String(e.stack || e))); await g.goto('http://localhost:' + srv.address().port + '/?nowelcome'); await g.waitForSelector('#blocks .blk .bx'); await g.evaluate(seed); await g.reload(); await g.waitForSelector('#b-c');
  const ok = m => console.log('ok   ' + m), cm = (bid, i = 0) => g.evaluate(([b, i]) => JSON.parse(JSON.stringify(__nb.state.blocks.get(b).comments[i])), [bid, i]);
  const card = id => g.locator('#cmtList .cmt[data-cid="' + id + '"]'), open = async (bid, id) => { if (await card(id).count() && await card(id).evaluate(x => x.classList.contains('sel') || !!x.offsetParent)) return; await g.click('#b-' + bid + '>.cmk'); await card(id).waitFor(); }, shut = async () => { await g.keyboard.press('Escape'); await g.mouse.click(300, 700); await g.mouse.move(300, 780); await g.keyboard.press('Escape'); await g.waitForFunction(() => !__nb.state.activeCmt); };

  // ---- one thread, by its button
  await g.evaluate(() => { ai.keep = ai.gist; ai.gist = 'NONE'; }); await open('a', 'c1'); assert.equal(await card('c1').locator('.rep').count(), 0); assert.match(await card('c1').innerText(), /^✕?\s*so is it just normal in each coord\?\?\s+Every linear combination has to be Normal/); ok('an old long thread opens short: its question and the first point of the answer');
  await g.waitForFunction(() => ai.calls.length === 1); await shut(); await open('a', 'c1'); await g.waitForTimeout(200); assert.equal(await g.evaluate(() => ai.calls.length), 1, 'what did not work is not asked again'); await g.evaluate(() => { ai.gist = ai.keep; ai.calls = []; });
  await card('c1').locator('[data-c="gfull"]').click(); await card('c1').locator('.rep').first().waitFor(); const tall = (await card('c1').boundingBox()).height;
  await card('c1').locator('[data-c="gmake"]').click(); await card('c1').locator('.gist .ga .katex').first().waitFor(); assert.match(await card('c1').locator('.gq').innerText(), /^Why is/); assert.equal(await card('c1').locator('.rep').count(), 0);
  const short = (await card('c1').boundingBox()).height; assert.ok(short < tall / 2 && short < 170, 'the card is short: ' + short + ' of ' + tall); assert.match(await g.evaluate(() => ai.calls[0].first), /just normal in each coord\?\?[\s\S]*long derivation/);
  let x = await cm('a'); assert.equal(x.replies.length, 1); assert.equal(x.text, 'so is it just normal in each coord??'); assert.ok(x.gist.items[0].a); ok('a thread becomes one question and a reminder; nothing of it is lost');

  // ---- the conversation is a click away, and short again when left
  await card('c1').locator('[data-c="gfull"]').click(); await card('c1').locator('.rep').first().waitFor(); assert.match(await card('c1').innerText(), /just normal in each coord/); assert.equal(await card('c1').locator('[data-c="gmake"]').innerText(), 'Condense');
  await g.waitForTimeout(900); await shut(); await g.waitForTimeout(900); await open('a', 'c1'); assert.equal(await card('c1').locator('.gist').count(), 1); ok('the conversation opens on a click; the short version is back the next time');

  // ---- the student's own words
  await card('c1').locator('[data-c="tools"]').click(); await g.click('.menu >> text=Edit summary'); await card('c1').locator('textarea[data-gist="a"]').fill('Not each coordinate: every combination.'); await card('c1').locator('[data-c="gsave"]').click(); await g.waitForFunction(() => /Not each coordinate/.test(document.querySelector('#cmtList .ga')?.innerText)); assert.equal((await cm('a')).gist.own, 1); ok('the reminder can be rewritten');

  // ---- the mark in the margin
  await shut(); await g.hover('#b-a>.cmk'); await g.waitForFunction(() => /Not each coordinate/.test(document.querySelector('#b-a>.cmk .cmpv')?.innerText)); ok('the mark in the margin shows both lines');

  // ---- the whole note: too long is asked again, a remark without an answer is left alone, and what is short stays
  await g.evaluate(() => { ai.calls = []; ai.gist = (p, n) => n === 1 ? 'Q: Why all of them?\nA: ' + 'too many words '.repeat(20) : 'Q: Why all of them?\nA: One direction misses the others.'; });
  await g.evaluate(() => __nb.condenseComments()); x = await cm('b'); assert.equal(x.gist.items[0].a, 'One direction misses the others.'); assert.equal(x.replies.length, 3); assert.equal((await cm('c')).gist, undefined); assert.equal((await cm('a')).gist.own, 1); assert.equal(await g.evaluate(() => ai.calls.length), 2); ok('Condense comments does the rest of the note');

  // ---- a follow-up: answered in full, then short again by itself once it is left
  await g.evaluate(() => { ai.gist = 'Q: What about pairs?\nA: Pairs are not enough.'; }); await open('b', 'c2'); await card('c2').locator('[data-c="gfull"]').click(); await card('c2').locator('[data-creply]').fill('and for pairs?'); await g.keyboard.press('Enter'); await g.waitForFunction(() => __nb.state.blocks.get('b').comments[0].replies.length === 5);
  await g.waitForTimeout(900); assert.equal(await card('c2').locator('.gist').count(), 0, 'the new answer stays open while it is read'); await shut(); await g.waitForFunction(() => /Pairs are not/.test(__nb.state.blocks.get('b').comments[0].gist.items[0].a)); await open('b', 'c2'); assert.match(await card('c2').innerText(), /Pairs are not enough/); ok('after a follow-up it is condensed when the thread is left');

  // ---- nothing to shorten
  await g.evaluate(() => { ai.gist = 'NONE'; const c = __nb.state.blocks.get('b').comments[0]; delete c.gist; }); await shut(); await open('b', 'c2'); await card('c2').locator('[data-c="gfull"]').click(); await card('c2').locator('[data-c="gmake"]').click(); await g.waitForFunction(() => /no answer here/.test(document.querySelector('#cmtList .gbar.rerr')?.innerText)); assert.equal((await cm('b')).gist, undefined); ok('a thread without an answer says so');

  // ---- in a narrow window the thread is a small box over the page: nothing under it moves, and typed math is drawn
  await g.evaluate(() => { const c = __nb.state.blocks.get('c').comments[0]; c.text = '|X_n| <= c a.s. for each n \\iff P(|X_n|>c) =0 for each n'; __nb.Store.saveBlock('gt', __nb.state.blocks.get('c'), 0); }); await g.waitForTimeout(400); await shut(); await g.setViewportSize({ width: 1000, height: 800 }); await g.reload(); await g.waitForSelector('#b-c>.cmk'); await g.waitForTimeout(400);
  const where = () => g.evaluate(() => ['a', 'b', 'c'].map(k => Math.round(document.querySelector('#b-' + k + ' .view').getBoundingClientRect().top))), at = await where(), box = '.cmtinline .cmt.sel';
  for (const k of ['a', 'b', 'c']) { await g.click('#b-' + k + '>.cmk'); await g.waitForSelector('#b-' + k + ' ' + box); assert.deepEqual(await where(), at, 'no text moves for ' + k); const r = await g.locator('#b-' + k + ' ' + box).boundingBox(); assert.ok(r.width <= 351 && r.x >= 0 && r.x + r.width <= 1000 && r.height < 300, JSON.stringify(r)); }
  assert.ok(await g.locator('#b-c ' + box + ' .ga .katex').count()); assert.deepEqual(await g.locator('#b-c ' + box + ' .gfoot button').evaluateAll(L => L.map(x => x.innerText.trim() || x.getAttribute('aria-label'))), ['Reply', '⋯']); assert.ok(!/\\iff|X_n/.test(await g.evaluate(() => { const x = document.querySelector('#b-c .cmt.sel .ga').cloneNode(true); x.querySelectorAll('.katex-mathml').forEach(y => y.remove()); return x.textContent; }))); assert.match((await cm('c')).text, /^\|X_n\| <= c/); ok('a small box over the page; math typed without $ signs is drawn, and the comment stays as typed');
  await g.click('#b-c ' + box + ' [data-c="gfull"]'); assert.ok(await g.evaluate(() => document.activeElement.matches('[data-creply]'))); await g.keyboard.type('and more'); await g.keyboard.press('Enter'); await g.waitForFunction(() => __nb.state.blocks.get('c').comments[0].replies.length === 1);
  await g.click('#b-c ' + box + ' [data-c="gmake"]'); await g.click('#b-c ' + box + ' [data-c="tools"]'); await g.click('.menu >> text=Edit'); assert.match(await g.locator('#b-c ' + box + ' textarea[data-ctext]').inputValue(), /X_n/); ok('your own note has the same box: reply and edit work from it');
  assert.deepEqual(errs, []); await b.close(); srv.close();
})().catch(async e => { console.log('FAIL', e.stack || e, errs.slice(0, 3)); try { await g.screenshot({ path: process.env.SHOT || '/tmp/gist-fail.png' }); } catch (x) {} process.exit(1); });
