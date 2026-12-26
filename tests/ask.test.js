// Asking, answers and comment threads, driven like a student would: node tests/ask.test.js
// The provider is stubbed: window.fetch answers api.anthropic.com / api.openai.com with a real event stream, word by word.
const { chromium } = require('playwright'); const http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
const ROOT = path.join(__dirname, '..'), TYPE = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.wasm': 'application/wasm' };
const srv = http.createServer((q, r) => { let f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0])); if (f.endsWith('/')) f += 'index.html'; fs.readFile(f, (e, d) => { r.writeHead(e ? 404 : 200, { 'content-type': TYPE[path.extname(f)] || 'application/octet-stream' }); r.end(d); }); });

function stub() {
  localStorage.setItem('nb.web.welcomed', '1'); localStorage.setItem('nb.zoom', '1'); if (!localStorage.getItem('t.nokey')) { localStorage.setItem('nb.web.anthropicKey', 'sk-ant-test'); localStorage.setItem('nb.web.openaiKey', 'sk-test'); localStorage.setItem('nb.web.oaModel', 'gpt-test'); }
  const real = window.fetch.bind(window); window.ai = { calls: [], reply: 'It holds because $t\'X$ is Normal for every $t$.', ms: 5, fail: 0 };
  window.fetch = async (u, o) => {
    u = String(u && u.url || u); const claude = u.includes('api.anthropic.com/v1/messages'), oa = u.includes('api.openai.com/v1/chat/completions'); if (!claude && !oa) return real(u, o);
    const body = JSON.parse(o.body); if (o.body.includes('A student asked questions beside')) return new Response('data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"NONE"}}\n\n', { status: 200, headers: { 'content-type': 'text/event-stream' } }); /* a thread being condensed after it is left: tests/gist.test.js */ ai.calls.push({ claude, body }); if (ai.fail) { const s = ai.fail; ai.fail = 0; return new Response('{"error":{"message":"no"}}', { status: s }); }
    const text = typeof ai.reply === 'function' ? ai.reply(body) : ai.reply, words = text.match(/\s*\S+/g) || [], enc = new TextEncoder(), ms = ai.ms;
    return new Response(new ReadableStream({ async start(c) {
      const send = d => c.enqueue(enc.encode('data: ' + (typeof d === 'string' ? d : JSON.stringify(d)) + '\n\n')); if (o.signal) o.signal.addEventListener('abort', () => { try { c.error(new DOMException('x', 'AbortError')); } catch (e) {} });
      try { for (const w of words) { send(claude ? { type: 'content_block_delta', delta: { type: 'text_delta', text: w } } : { choices: [{ delta: { content: w } }] }); await new Promise(r => setTimeout(r, ms)); }
        if (claude) send({ type: 'message_delta', delta: { stop_reason: 'end_turn' } }); else { send({ choices: [{ delta: {}, finish_reason: 'stop' }] }); send('[DONE]'); } c.close(); } catch (e) {}
    } }), { status: 200, headers: { 'content-type': 'text/event-stream' } });
  };
}
// the note the questions are about
const NOTE = [['h2', 'Typing math'], ['box:def', "A random vector $X$ is *Multivariate Normal* if $t'X$ is Normal for every constant vector $t$.", 'Multivariate Normal'],
  ['box:thm', "The distribution of a random vector $X$ is determined by the distributions of all the linear combinations $t'X$.", 'Cramér–Wold'], ['math', "\\mathrm{Var}(t'X) = t'\\Sigma t \\ge 0"],
  ['p', 'Select some text and press the button to comment, or ask about it.'], ['p', 'Optional extras: AI help and Google Drive backup.']];
async function seedNote(NOTE) {
  const db = await window.claude.use('db'), t = new Date().toISOString(); await db.doc('docs/asktest').set({ id: 'asktest', title: 'Ask test', course: '', created: t, updated: t });
  let n = 0; for (const [type, text, title] of NOTE) { const id = 'q' + ++n, b = { id, type: type.split(':')[0], text, pos: n * 1024, created: t, mv: 2 }; if (title) { b.kind = type.split(':')[1]; b.title = title; }
    if (n === 5) b.comments = [{ id: 'c1', quote: 'comment', text: 'Comments sit in the margin.', who: 'me', created: t }]; await db.doc('docs/asktest/blocks/' + id).set(b); }
  localStorage.setItem('nb.last', 'asktest');
}
const LONG = Array.from({ length: 6 }, (_, i) => 'Part ' + (i + 1) + ' says that every combination $a_1X_1+a_2X_2$ of the coordinates has a Normal law, which fixes the whole joint law at once. That is the step the proof needs and nothing else is used here.').join('\n\n');

const errs = []; let G; // the page in use (SHOT=file.png saves it when a check fails)
(async () => {
  await new Promise(r => srv.listen(0, r)); const url = 'http://localhost:' + srv.address().port + '/?nowelcome'; const b = await chromium.launch();
  const fresh = async (vp, init) => { const c = await b.newContext({ viewport: vp || { width: 1360, height: 850 } }); if (init) await c.addInitScript(init); await c.addInitScript(stub); const g = await c.newPage(); g.setDefaultTimeout(6000); g.on('pageerror', e => errs.push(String(e.stack || e))); await g.goto(url); await g.waitForSelector('#blocks .blk .bx'); await g.evaluate(seedNote, NOTE); await g.reload(); await g.waitForSelector('#blocks .blk:has-text("Optional extras")'); await g.waitForTimeout(700); return g; };
  const ok = m => console.log('ok   ' + m); const calls = g => g.evaluate(() => ai.calls.length); const last = (g, i = -1) => g.evaluate(i => { const c = ai.calls.at(i); return c && c.body.messages.map(m => ({ role: m.role, t: typeof m.content === 'string' ? m.content : m.content.map(x => x.text || '').join('') })); }, i);
  // select words in a rendered block, as a drag would
  const pick = (g, box, from, to) => g.evaluate(([box, from, to]) => { const v = [...document.querySelectorAll('#blocks .blk')].find(x => x.textContent.includes(box)).querySelector('.bb') || document.querySelector('.view'); const w = document.createTreeWalker(v, 4); let n, a, z; while ((n = w.nextNode())) { if (n.parentElement.closest('.katex')) continue; const i = n.data.indexOf(from); if (!a && i >= 0) a = [n, i]; const j = n.data.indexOf(to); if (a && j >= 0) { z = [n, j + to.length]; break; } } const r = document.createRange(); r.setStart(...a); r.setEnd(...z); const s = getSelection(); s.removeAllRanges(); s.addRange(r); }, [box, from, to]);
  const card = '#cmtList .cmt.ai-c'; const answered = (g, n = 1, root = '#cmtList') => g.waitForFunction(([n, root]) => (root === '#cmtList' ? [...__nb.state.blocks.values()].flatMap(b => (b.comments || []).flatMap(c => (c.replies || []).filter(r => r.who === 'claude'))) : document.querySelectorAll(root + ' .cmt .rep.claude')).length >= n && !document.querySelector('.astop'), [n, root]);
  const answers = g => g.evaluate(() => [...__nb.state.blocks.values()].flatMap(b => (b.comments || []).flatMap(c => (c.replies || []).filter(r => r.who === 'claude'))).length); // (a thread that was left shows only its short version)

  // a thread is shut until its mark in the margin is pressed; a block with several steps through them
  const show = async (g, sel) => { const [cid, cb] = await g.locator(sel).first().evaluate(x => [x.dataset.cid, x.dataset.cb]); const me = '#cmtList .cmt.sel[data-cid="' + cid + '"]'; if (await g.locator(me).count()) return; await g.evaluate(() => getSelection().removeAllRanges()); if (await g.locator('#b-' + cb + '>.cmk[aria-expanded="true"]').count() === 0) await g.click('#b-' + cb + '>.cmk'); for (let i = 0; i < 9 && !await g.locator(me).count(); i++) await g.click('#cmtList .cmt.sel [data-cnav] >> nth=1'); assert.equal(await g.locator('#cmtList .cmt:visible').count(), 1, 'one thread open at a time'); if (await g.locator(me + ' [data-c="gfull"]').count()) await g.click(me + ' [data-c="gfull"]'); };

  let g = G = await fresh();
  // ---- ask about a selection with the keyboard
  await pick(g, 'Cramér', 'distribution of', 'random vector'); await g.keyboard.press('Control+j'); await g.waitForSelector('.askbox'); assert.match(await g.textContent('.askbox .cq'), /distribution of a random vector/);
  await g.evaluate(() => { ai.ms = 60; }); await g.keyboard.type('why is this enough?'); await g.keyboard.press('Enter'); assert.equal(await g.locator('.askbox').count(), 0);
  await g.waitForSelector(card + ' .astop'); await g.waitForFunction(() => document.querySelector('#cmtList .rep.claude .katex')); assert.ok(!/\$/.test(await g.evaluate(() => document.querySelector('#cmtList .rep.claude .rb').innerText)), 'no raw LaTeX while it streams');
  await answered(g); let m = await last(g); assert.equal(m.length, 1); assert.match(m[0].t, /The first sentence is the point/); assert.match(m[0].t, /They mean these words in it: "distribution of a random vector"/); assert.match(m[0].t, /why is this enough\?$/);
  assert.equal(await g.evaluate(() => ai.calls[0].body.output_config.effort), 'low'); assert.ok(await g.locator('.blk .cmta.cai').count()); ok('ask about a selection; the answer streams with rendered math');

  // ---- keep typing while an answer streams; the caret comes back to the same place
  await g.evaluate(() => { ai.ms = 40; ai.reply = 'The first point is short. '.repeat(8).trim(); });
  await g.click('#blocks .blk:has-text("Optional extras") .view'); await g.keyboard.press('Control+End'); await g.keyboard.type(' Apples'); await g.keyboard.press('Control+j'); await g.waitForSelector('.askbox'); await g.keyboard.type('what is this?'); await g.keyboard.press('Enter');
  await g.waitForSelector('.astop'); await g.keyboard.type(' oranges melons', { delay: 20 }); assert.ok(await g.locator('.astop').count(), 'still answering'); assert.match(await g.evaluate(() => document.querySelector('.blk.editing').innerText.replace(/\s+/g, ' ')), /Apples oranges melons/);
  await g.keyboard.press('Control+j'); await g.keyboard.type('and a second question'); await g.keyboard.press('Enter'); await g.keyboard.type(' plums');
  await answered(g, 3); assert.match(await g.evaluate(() => document.querySelector('.blk.editing').innerText.replace(/\s+/g, ' ')), /Apples oranges melons plums/); assert.equal(await calls(g), 3); ok('typing goes on while two answers are written');

  // ---- undoing the typing keeps the answers
  await g.keyboard.press('Escape'); await g.waitForTimeout(300); await g.mouse.click(1250, 200); await g.click('[data-hist="undo"], #undoBtn').catch(() => g.keyboard.press('Control+z')); await g.waitForTimeout(300);
  assert.ok(!/Apples/.test(await g.textContent('#blocks'))); assert.equal(await answers(g), 3); ok('undo takes back the typing, not the answers');

  // ---- follow-ups: one tap, typed, Still lost
  await g.evaluate(() => { ai.ms = 3; ai.reply = 'Take $X=(1,2)$. Then $t\'X=t_1+2t_2$.'; }); const C = card + ':has-text("why is this enough")'; await show(g, C); await g.click(C + ' .cq'); await g.waitForSelector(C + '.sel .cr [data-mode]'); assert.deepEqual(await g.locator(C + ' .cr button').evaluateAll(L => L.map(x => x.innerText.trim())), ['Simpler', 'Example', 'Condense', '⋯'], 'one row of words, the same as on a PDF');
  await g.click(C + ' .cr button:has-text("Example")'); await g.waitForFunction(() => document.querySelectorAll('#cmtList .cmt.sel .rep.claude').length === 2 && !document.querySelector('.astop')); m = await last(g); assert.deepEqual(m.map(x => x.role), ['user', 'assistant', 'user']); assert.match(m[2].t, /one small concrete example/);
  await g.click(C + ' [data-creply]'); await g.keyboard.type('and if $t=0$?'); await g.keyboard.press('Enter'); await g.waitForFunction(() => document.querySelectorAll('#cmtList .cmt.sel .rep.claude').length >= 2 && !document.querySelector('.astop') && ai.calls.length === 5); assert.equal((await last(g)).at(-1).t, 'and if $t=0$?');
  assert.ok(await g.locator(C + ' .rep.me .katex').count(), 'math in the question is rendered');
  await g.click(C + ' [data-creply]'); await g.keyboard.type('Still lost'); await g.keyboard.press('Enter'); await g.waitForFunction(() => ai.calls.length === 6 && !document.querySelector('.astop')); assert.match((await last(g)).at(-1).t, /earlier idea I am most likely missing/);
  await g.click(C + ' .cr button:has-text("Simpler")'); await g.waitForFunction(() => ai.calls.length === 7 && !document.querySelector('.astop'));
  assert.ok(await g.locator(C + ' .aearly').count(), 'a long thread folds its earlier part'); ok('follow-ups: tap, type, still lost');

  // ---- keep a line: the sentences of the answer, in place of the thread
  const K = card + '.keeping';
  await g.evaluate(() => { window.kept = []; window.RecallView = Object.assign(window.RecallView || {}, { addLine: (...a) => kept.push(a) }); }); await g.click(C + ' [data-c="tools"]'); await g.click('.menu >> text=Add to Recall'); const line = await g.innerText(K + ' .ks >> nth=1'); await g.click(K + ' .ks >> nth=1'); assert.ok(line.length > 5 && (await g.evaluate(() => kept))[0][2].length > 5);
  await g.click(C + ' [data-c="tools"]'); await g.click('.menu >> text=Copy to notes'); const l0 = (await g.innerText(K + ' .ks >> nth=0')).trim().split(/\s/)[0]; await g.click(K + ' .ks >> nth=0'); await g.waitForSelector('#blocks .blk:has-text(' + JSON.stringify(l0) + ')'); assert.equal(await g.locator(K).count(), 0); ok('keep a line, in the notes and in Recall');

  // ---- an answer that is too long is folded
  await g.evaluate(t => { ai.reply = t; ai.ms = 1; }, LONG); await g.click('#blocks .blk:has-text("Multivariate Normal") .bh'); await g.waitForTimeout(200); await g.keyboard.press('Control+j'); await g.click('.askbox [data-ab="explain"]'); await g.waitForFunction(() => ai.calls.length === 8 && !document.querySelector('.astop'));
  const D = card + ':has(.aopen)'; const shown = await g.evaluate(() => { const r = document.querySelector('#cmtList .cmt:has(.aopen) .rb'); return [r.innerText.split(/\s+/).length, r.querySelector('.amore').hidden]; }); assert.ok(shown[0] > 200 && !shown[1], 'not folded while you watch it: ' + shown); await show(g, D); await g.click(D + ' .aopen'); assert.ok(!await g.isVisible(D + ' .amore')); assert.equal(await g.innerText(D + ' .aopen'), 'Show the rest'); await g.click(D + ' .aopen'); assert.ok(await g.isVisible(D + ' .amore')); ok('a long answer can be folded behind “Show the rest”');

  // ---- an error keeps the question, and Try again answers it
  await g.keyboard.press('Escape'); await g.evaluate(() => { ai.reply = 'Fine now.'; ai.fail = 429; }); await pick(g, 'Cramér', 'all', 'combinations'); await g.keyboard.press('Control+j'); await g.keyboard.type('does it hurt?'); await g.keyboard.press('Enter');
  const E = '#cmtList .cmt:has-text("does it hurt?")'; await g.waitForSelector(E + ' .rerr'); assert.match(await g.textContent(E + ' .rerr'), /Too many requests/); await g.click(E + ' [data-c="again"]'); await g.waitForSelector(E + ' .rep.claude:has-text("Fine now")'); assert.equal(await g.locator(E + ' .rerr').count(), 0);
  await g.evaluate(() => { ai.reply = 'word '.repeat(80); ai.ms = 40; }); await g.click(E + ' .cr [data-mode] >> nth=0'); await g.waitForFunction(() => /word word/.test(document.querySelector('#cmtList .cmt.sel').innerText)); await g.click(E + ' .astop'); await g.waitForSelector(E + ' .rerr:has-text("Stopped before the end")'); ok('error, retry and stop');

  // ---- Lost here: no typing, no AI; listed in the Ask tab
  const n0 = await calls(g); await g.evaluate(() => { ai.ms = 2; ai.reply = 'It means this.'; }); await g.click('#blocks .blk:has-text("Optional extras") .view'); await g.keyboard.press('Control+End'); await g.keyboard.press('Control+j'); await g.waitForSelector('.askbox'); await g.keyboard.press('Control+j'); assert.equal(await g.locator('.askbox').count(), 0); await g.keyboard.type(' still typing'); assert.match(await g.textContent('.blk.editing'), /still typing/);
  await g.keyboard.press('Escape'); await g.waitForTimeout(250); await pick(g, 'Cramér', 'determined', 'distributions'); await g.evaluate(() => Ask.lostHere()); assert.equal(await calls(g), n0); assert.equal(await g.evaluate(() => Ask.lostCount()), 2);
  await g.waitForTimeout(250);
  // ---- reload: threads, lost places and an unanswered question are all still there
  await g.evaluate(() => { ai.ms = 500; }); await pick(g, 'Cramér', 'linear', 'combinations'); await g.keyboard.press('Control+j'); await g.keyboard.type('cut off by a reload'); await g.keyboard.press('Enter'); await g.waitForTimeout(900); await g.reload(); await g.waitForSelector('.cmk'); await g.waitForTimeout(700);
  assert.equal(await g.evaluate(() => Ask.lostCount()), 2); assert.ok(await answers(g) > 0); assert.equal(await g.locator('#cmtList .cmt:visible').count(), 0, 'all threads are shut after a reload'); await show(g, '#cmtList .cmt:has-text("cut off by a reload")'); await g.click('#cmtList .cmt:has-text("cut off by a reload") [data-c="again"]'); await g.waitForSelector('#cmtList .cmt:has-text("cut off by a reload") .rep.claude'); ok('everything survives a reload; a question cut off can be asked again');
  await g.evaluate(() => { getSelection().removeAllRanges(); Ask.openTab(); }); assert.equal(await g.innerText('.athr .aq'), '9 comments', 'one closed row'); await g.click('.athr .aall'); await g.waitForSelector('.athr h4'); assert.match(await g.textContent('.athr h4'), /2 places to come back to/); await g.click('.athr [data-athr] >> nth=0'); await g.click('.athr .cmt [data-mode="explain"]'); await answered(g, 1, '.athr'); assert.equal(await g.locator('.athr .cmt .rep.claude').count(), 1);
  await g.click('.athr .cmt .cr [data-c="resolve"]'); assert.match(await g.textContent('.athr h4'), /1 place to come back to/); ok('lost places are resolved one by one in the Ask tab');
  // ---- the whole note, in the same tab
  await g.fill('#chatIn', 'What is the main idea?'); await g.keyboard.press('Enter'); await g.waitForSelector('.msg.assistant .achips button'); assert.match((await last(g, 0))[0].t + (await last(g))[0].t, /The first sentence is the point/); await g.evaluate(() => { ai.reply = 'Watch the tilt.\n<svg viewBox="0 0 320 200"><rect width="320" height="200" fill="#fff"/><script>window.bad=1</script><circle cx="50" cy="50" r="20" onclick="x()"/></svg>'; }); ok('questions about the whole note');
  await g.click('.athr .arow >> nth=-1'); await g.waitForSelector('.athr .cmt'); if (await g.locator('.athr .cmt [data-c="gfull"]').count()) await g.click('.athr .cmt [data-c="gfull"]'); await g.click('.athr .cmt [data-creply]'); await g.keyboard.type('show me'); await g.keyboard.press('Enter'); await g.waitForSelector('.athr .cmt img.apic'); const src = decodeURIComponent(await g.getAttribute('.athr img.apic', 'src')); assert.ok(/<circle/.test(src) && !/script|onclick/.test(src)); assert.ok(!/<svg|&lt;svg/.test(await g.evaluate(() => document.querySelector('.athr .cmt').innerText))); ok('a picture is shown, without its scripts');
  await g.close();

  // ---- comments without any AI
  G = g = await fresh(null, () => { localStorage.setItem('t.nokey', '1'); }); const P = '#cmtList .cmt:has-text("plain note")';
  await pick(g, 'Cramér', 'random', 'vector'); await g.keyboard.press('Control+Shift+m').catch(() => {}); if (!await g.locator('.cmt.active').count()) await g.click('#fmtbar [data-f="comment"]'); await g.waitForSelector('.cmt.active textarea'); await g.keyboard.type('plain note with $x^2$'); await g.keyboard.press('Control+Enter'); await g.waitForSelector(P + ' .katex'); assert.equal(await g.locator(P + '.ai-c').count(), 0);
  await g.click(P + ' [data-c="gfull"]'); await g.click(P + ' [data-creply]'); await g.keyboard.type('a reply'); await g.keyboard.press('Enter'); await g.waitForSelector(P + ' .rep:has-text("a reply")'); assert.equal(await calls(g), 0);
  await g.click(P + ' [data-c="tools"]'); await g.click('.menu >> text=Edit reply'); await g.keyboard.press('Control+a'); await g.keyboard.type('changed reply'); await g.keyboard.press('Enter'); await g.waitForSelector(P + ' .rep:has-text("changed reply")');
  // the comment follows its words when the text before them changes, and when its block is joined to the one above
  await g.click('#blocks .blk:has-text("Select some text and press") .view', { position: { x: 5, y: 5 } }); await g.keyboard.press('Control+Home'); await g.keyboard.type('New words first. '); await g.keyboard.press('Escape'); await g.waitForTimeout(400); assert.equal((await g.evaluate(() => [...document.querySelectorAll('.blk .cmta')].map(x => x.textContent))).includes('comment'), true);
  await g.click('#blocks .blk:has-text("Optional extras") .view'); await g.keyboard.press('Control+End'); await g.keyboard.press('Control+Enter'); await g.keyboard.type('Second block here'); await g.keyboard.press('Control+j'); await g.keyboard.press('Control+j'); await g.keyboard.press('Control+Home'); await g.keyboard.press('Backspace'); await g.waitForTimeout(400); assert.equal(await g.evaluate(() => Ask.lostCount()), 1); assert.equal(await g.locator('#cmtList .cmt').count(), 3, 'joining two blocks keeps the threads of both'); await g.keyboard.press('Escape'); await g.waitForTimeout(200);
  await show(g, P); await g.click(P + ' [data-c="tools"]'); await g.click('.menu >> text=Resolve'); assert.equal(await g.locator(P).count(), 0); await g.click('.toast button'); await g.waitForSelector(P, { state: 'attached' }); await show(g, P); await g.click(P + ' [data-c="tools"]'); await g.click('.menu >> text=Delete'); assert.equal(await g.locator(P).count(), 0); await g.click('.toast button'); await g.waitForSelector(P, { state: 'attached' }); await show(g, P); await g.keyboard.press('Escape'); assert.equal(await g.locator('#cmtList .cmt:visible').count(), 0, 'Escape shuts it'); await show(g, P); ok('comments: write, math, reply, edit, resolve, delete, follow the text; no AI needed');
  await g.click(P + ' [data-creply]'); await g.keyboard.type('now a question'); await g.keyboard.press('Control+Enter'); await g.waitForSelector(P + ' .rerr [data-c="connect"]'); assert.match(await g.textContent(P), /now a question/); ok('with no key the question is kept and a way to connect is offered'); await g.close();

  // ---- a follow-up low on the screen: the page follows until its question is at the top, unless you scroll
  G = g = await fresh({ width: 1360, height: 520 }); await pick(g, 'Cramér', 'determined', 'distributions'); await g.keyboard.press('Control+j'); await g.keyboard.type('why?'); await g.keyboard.press('Enter'); await answered(g); await show(g, card); await g.click(card + '.sel [data-creply]'); await g.evaluate(l => { ai.ms = 15; ai.reply = l; }, LONG); await g.keyboard.type('and then?'); await g.keyboard.press('Enter'); await answered(g, 2); await g.waitForTimeout(500);
  const see = await g.evaluate(() => { const c = document.querySelector('#cmtList .cmt.sel'), S = document.getElementById('scroll').getBoundingClientRect(), q = [...c.querySelectorAll('.rep.me')].pop().getBoundingClientRect(); return { q: Math.round(q.top - S.top), low: Math.round(c.getBoundingClientRect().bottom - S.bottom) }; }); assert.ok(see.q >= 0 && (see.low <= 0 || see.q < 40), JSON.stringify(see)); ok('a follow-up is answered in sight'); await g.close();

  // ---- OpenAI, and a phone-sized window
  G = g = await fresh({ width: 390, height: 780 }, () => { localStorage.setItem('nb.web.provider', 'openai'); }); await pick(g, 'Cramér', 'determined', 'distributions'); await g.evaluate(() => Ask.open({})); await g.waitForSelector('.askbox'); const bx = await g.locator('.askbox').boundingBox(); assert.ok(bx.x >= 0 && bx.x + bx.width <= 390); await g.click('.askbox [data-ab="explain"]'); await g.waitForFunction(() => document.querySelector('.cmtinline .rep.claude') && !document.querySelector('.astop')); assert.equal(await g.evaluate(() => ai.calls[0].claude), false); assert.ok(await g.isVisible('.cmtinline .rep.claude')); ok('OpenAI, on a phone'); await g.close();

  assert.deepEqual(errs, []); await b.close(); srv.close(); console.log('all passed');
})().catch(async e => { if (process.env.SHOT && G) await G.screenshot({ path: process.env.SHOT }).catch(() => {}); console.error('FAILED', e, errs); process.exit(1); });
