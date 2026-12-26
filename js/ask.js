/* Asking: one engine for every written answer (margin threads, the Ask tab, comments on readings).
   app.js calls NBAsk(host) once; host carries the helpers of app.js that are used here.
   A thread is a comment on a block. Fields added to it here (older versions of the app ignore them):
   c.ask / r.ask  the student is waiting for an answer to this message      c.mode / r.mode  the button that asked it
   c.lost         marked "Lost here"                                        c.blocks         the blocks it is about, when several
   r.svg / r.fig  a small picture or figure (js/figure.js) of the answer    r.long / r.cut   a long answer was asked for / it stopped early */
window.NBAsk = function (H) {
  'use strict';
  const { state, esc, uid, now, toast } = H; const $ = id => document.getElementById(id);

  // icons for what is said over and over on answers and comments; the words are in the tooltip and for screen readers
  const PATHS = { idea: 'M6 11.5h4M6.5 13.5h3M5.8 9.6a4 4 0 1 1 4.4 0c-.5.4-.7 1-.7 1.9h-3c0-.9-.2-1.5-.7-1.9z', quiz: 'M8 2a6 6 0 1 1 0 12A6 6 0 0 1 8 2M6.3 6.4a1.8 1.8 0 1 1 2.5 1.7c-.6.3-.8.6-.8 1.2M8 11.4v.1', line: 'M3 13h10M4 10l6.5-6.5 2 2L6 12H4z', save: 'M3.5 2.5h9v11h-9zM8 5.5v5M5.5 8h5', saved: 'M3.5 2.5h9v11h-9zM5.8 8.2l1.6 1.6 3-3.4', copy: 'M5.5 5.5h7v8h-7zM3.5 10.5v-8h7', retry: 'M12.8 8a4.8 4.8 0 1 1-1.5-3.5M12.9 2.4v2.8h-2.8', done: 'M3.5 8.5l3 3 6-7', hist: 'M8 2.5a5.5 5.5 0 1 1 0 11 5.5 5.5 0 0 1 0-11M8 5v3.2l2.2 1.3', send: 'M8 13V3.5M4 7.2 8 3.2l4 4', stop: 'M4.5 4.5h7v7h-7z' };
  const icon = k => '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + PATHS[k] + '"/></svg>';
  const says = t => ' title="' + esc(t) + '" aria-label="' + esc(t) + '"';

  // ---- how every answer reads
  const fig = window.NBFigure(H);
  const FMT = 'Write plain text with math in $...$ (LaTeX inside; use $ ... $ with spaces for a displayed equation). You may use *bold*, _italic_ and "- " bullet lists. No headings, no markdown tables.';
  const STYLE = 'You are helping a student understand their own lecture notes, often while the lecture is still running. They need to get the point quickly.\n'
    + 'How to answer:\n'
    + '- The first sentence is the point itself, in everyday words and at most 18 of them. For a yes or no question it starts with yes or no.\n'
    + '- After that, at most two short sentences: the one key step, or one tiny concrete example. Not both, and not a derivation.\n'
    + '- Around 30 words. 50 words is the most, unless they ask for more. Short sentences, one idea each.\n'
    + '- Use the notation and the labels of their notes (such as "Theorem 3"). Define a symbol only if the notes do not.\n'
    + '- If their notes contain a mistake that matters here, say so first and give the corrected line.\n'
    + '- Build on what is in the notes. If you need a fact that is not there, say that it is not in the notes. If you are unsure, say so. Never make up a result.\n'
    + '- Speak to them as "you". No greeting, praise, headings, recap or caveats. Do not repeat the question, and do not end with a question or an offer.\n' + FMT + fig.RULE;
  // the one-tap questions: what the button says, and what is asked
  const MODES = {
    explain: { label: 'Explain', ask: 'Explain this passage: what it says, and why it is true or why it is here.' },
    simpler: { label: 'Simpler', ask: 'Say that more simply: everyday words, one formula at most, under 25 words, and a different figure.' },
    example: { label: 'Example', ask: 'Give one small concrete example, with real numbers or a tiny case, worked in at most two short lines.' },
    why: { label: 'Why this step?', ask: 'Take only the key step: which fact makes it true, and what would go wrong without that fact?' },
    picture: { label: 'Picture', ask: 'Show it as one simple picture. Write one sentence that says what to look at, then one <svg viewBox="0 0 320 200"> with at most 20 elements: only path, line, polyline, polygon, circle, rect and text; a white background; dark strokes (#1b2430) with one accent colour (#2f5d8a); labels of 12px or more in plain Unicode, no LaTeX. No code fence, no text after it, and no [[...]] figure line.' },
    lost: { label: 'Still lost', ask: 'I am still lost. Do not say the same thing again and do not make it longer. Find the one earlier idea I am most likely missing and state it in a sentence. Then show the passage in a different form from before: numbers instead of symbols, a small table of cases, a figure, or what it means physically. Under 50 words.' },
    check: { label: 'Check me', ask: 'Above is my own understanding, in my words. Say in one sentence what I have right. Then give the one thing to fix, the most important one, with the corrected line. If there is nothing to fix, say so and stop.' },
    proof: { label: 'Check this proof', tier: 'default', ask: 'Check this proof. The first sentence is the verdict: correct, has a gap, or wrong. Then list at most three problems as "- " lines, each with its fix. If it is correct, name the key idea in one sentence instead.' },
    quiz: { label: 'Quiz me', ask: 'Ask me one short question that shows whether I understand this, about the idea or a hypothesis and not about wording. Give only the question, not the answer.' },
    verify: { label: 'Is this right?', ask: 'I marked this because I doubt it. Say first whether it is right. If it is not, give the corrected line and the reason.' }
  };
  MODES.answer = { label: 'Answer', ask: 'The passage is a question I wrote down. Answer it.' };
  const LIMIT = 70, SHOW = 50; // words: a longer answer is folded after its first part, which stays under SHOW
  function wantsMore(q) { return /\b(deriv(e|ation)|prove|full proof|step[- ]by[- ]step|(more|in|full) details?|at length|longer|everything|summar(y|ise|ize)|practi[cs]e (problems|questions)|all (the )?(steps|cases|definitions|theorems)|list (all|the|every)|walk me through|study (guide|plan))\b/i.test(String(q || '')); }
  function request(mode, text, long) {
    const m = MODES[mode]; const t = String(text || '').trim();
    const body = !m ? t : mode === 'check' ? t + '\n\n' + m.ask : t && t !== m.label ? t + '\n\n' + m.ask : m.ask;
    return body + (long ? '\n\n(They asked for more here, so you may go past 50 words. Still leave out everything they did not ask for.)' : '');
  }

  // ---- showing an answer: math stays rendered while it streams, and too long an answer is folded after its first part
  const opened = new Set(); // long answers that were unfolded
  function openCut(t) { // what has arrived, without a formula or a picture that has not closed yet
    t = String(t || '').replace(/```(?:svg|xml|html)?\s*(?:<svg[\s\S]*)?$/i, '').replace(/<svg[\s\S]*$/i, '').replace(/<[a-z]*$/i, '');
    for (const [a, b] of [['\\[', '\\]'], ['\\(', '\\)']]) { const o = t.lastIndexOf(a); if (o > t.lastIndexOf(b)) t = t.slice(0, o); }
    return H.openMathCut(t);
  }
  function foldAt(t) { // where to fold a long answer, or 0: the end of a paragraph or sentence, never inside a formula
    let n = 0, math = false, word = false, para = 0, sent = 0;
    for (let i = 0; i < t.length; i++) { const ch = t[i];
      if (ch === '\\') { i++; if (!math && !word) { n++; word = true; } continue; }
      if (ch === '$') { math = !math; if (math) n += 2; word = false; continue; }
      if (math) continue;
      if (/\s/.test(ch)) { word = false; if (n <= SHOW) { if (ch === '\n' && n >= 16) para = i; else if (n >= 16 && /[.!?:][)"”*_]*$/.test(t.slice(Math.max(0, i - 4), i))) sent = i; } } else if (!word) { word = true; n++; }
    }
    return n > LIMIT ? para || sent : 0;
  }
  function answerHtml(r, live) {
    const t = live ? openCut(H.normClaude(fig.hide(r.text).replace(/\s*\[\[\s*p[.a-z]*\s*(\d+)[^\]]*\]\]/gi, ' (p. $1)').replace(/\s*\[\[(\s*p[^\]]*)?$|\[$/i, ''))) : r.text || ''; const key = r.id || ''; if (live) opened.add(key); const at = live || r.long ? 0 : foldAt(t); /* an answer you watch being written is not folded under your eyes, only when you come back to it */ const open = opened.has(key);
    const wait = live ? ' <span class="aw" aria-hidden="true"></span>' : '';
    let h = at ? H.claudeHtml(t.slice(0, at)) + '<div class="amore"' + (open ? '' : ' hidden') + '>' + H.claudeHtml(t.slice(at).trim()) + '</div><button class="lnk aopen" data-aopen="' + esc(key) + '">' + (open ? 'Show less' : 'Show the rest') + '</button>'
      : t ? live ? H.claudeHtml(t) : fig.words(t, H.claudeHtml) : live ? '' : '<p></p>';
    if (live) h = t ? h.replace(/(<\/p>)?$/, m => wait + m) : '<span class="ph">' + esc(r.note || 'Thinking…') + '</span>';
    if (live && t && /<svg/i.test(r.text)) h += '<span class="ph">Drawing the picture…</span>';
    if (r.fig) h += fig.html(r.fig);
    if (r.svg) h += '<img class="apic" alt="Picture for this answer" src="data:image/svg+xml;charset=utf-8,' + encodeURIComponent(r.svg) + '">';
    return h;
  }
  document.addEventListener('click', e => { const x = e.target.closest && e.target.closest('[data-aopen]'); if (!x) return; e.stopPropagation(); const k = x.dataset.aopen, on = !opened.has(k); if (on) opened.add(k); else opened.delete(k);
    document.querySelectorAll('[data-aopen="' + CSS.escape(k) + '"]').forEach(b => { b.previousElementSibling.hidden = !on; b.textContent = on ? 'Show less' : 'Show the rest'; }); H.layoutCmts(); });
  // takes the picture out of an answer; it is shown as an image, so nothing in it can run
  function takeSvg(text) {
    const m = String(text).match(/```(?:svg|xml|html)?\s*(<svg[\s\S]*?<\/svg>)\s*```|(<svg[\s\S]*?<\/svg>)/i); if (!m) return { text: openCut(text) };
    const rest = String(text).replace(m[0], '').trim();
    try { let s = m[1] || m[2]; if (!/\sxmlns=/.test(s)) s = s.replace(/<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
      const d = new DOMParser().parseFromString(s, 'image/svg+xml'), root = d.documentElement; if (d.querySelector('parsererror') || root.localName !== 'svg') return { text: rest, bad: true };
      d.querySelectorAll('script,foreignObject,image,use,a,style').forEach(x => x.remove()); d.querySelectorAll('*').forEach(x => [...x.attributes].forEach(a => { if (/^on|href$/i.test(a.name)) x.removeAttribute(a.name); }));
      const v = (root.getAttribute('viewBox') || '').split(/[\s,]+/).map(Number); if (v.length === 4 && v[2] > 0 && v[3] > 0) { root.setAttribute('width', v[2]); root.setAttribute('height', v[3]); }
      const out = new XMLSerializer().serializeToString(d); return out.length < 40000 ? { text: rest, svg: out } : { text: rest, bad: true };
    } catch (e) { return { text: rest, bad: true }; }
  }
  // what went wrong, in one short line; connect = the AI settings help
  function errInfo(e) {
    const w = (e && e.webMsg) || '';
    if (/^Connect an AI/.test(w)) return { msg: 'No AI is connected yet. Your question is saved.', connect: true };
    if (e && e.code === 'not_granted') return { msg: w ? 'The API key was not accepted.' : 'Claude wasn’t allowed to answer in this view.', connect: !!w };
    if (navigator.onLine === false) return { msg: 'You are offline. Your question is saved.' };
    if (e && e.code === 'rate_limited') return { msg: 'Too many requests right now.' };
    return { msg: w ? w.split(' — ')[0].replace(/\.?$/, '.') : 'The answer didn’t come through.', connect: /model/i.test(w) };
  }
  const connect = () => { if (window.__web && window.__web.settings) window.__web.settings(); };

  // ---- a thread as a list of messages
  const live = H.pending, failed = {}; // comment id → the answer being written / why the last one failed
  const isAI = r => r.who === 'claude';
  function turns(c) {
    const first = c.text || c.ask ? [{ id: '', me: c.who !== 'claude', text: c.text || '', mode: c.mode, ask: !!c.ask }] : [];
    return first.concat((c.replies || []).filter(r => !r.pending).map(r => ({ id: r.id, me: !isAI(r), text: r.text || '', mode: r.mode, ask: !!r.ask, bad: isAI(r) && !!H.repErr(r) && !r.cut })));
  }
  function waiting(c) { const t = turns(c); return t.filter((x, i) => x.me && x.ask && !(t[i + 1] && !t[i + 1].me && !t[i + 1].bad)); }
  const isThread = c => !!(c.ask || c.who === 'claude' || (c.replies || []).some(r => isAI(r) || r.ask));
  function history(t, long) { // the messages sent: earlier turns as they were, the last one with its full request
    const out = []; const push = (role, content) => { const l = out[out.length - 1]; if (l && l.role === role) l.content += '\n\n' + content; else out.push({ role, content }); };
    t.forEach((x, i) => { if (x.bad) return; if (i === t.length - 1) push('user', request(x.mode, x.text, long)); else if (x.me) push('user', x.text || (MODES[x.mode] || MODES.explain).label); else if (x.text) push('assistant', x.text); });
    if (out[0] && out[0].role !== 'user') out.unshift({ role: 'user', content: 'Explain this.' });
    return out;
  }

  // ---- the one function that gets an answer. T says where the thread lives: { get, edit, finish, context, paint }
  async function run(T, tid) {
    const c = T.get(); if (!c || live[c.id]) return; const cid = c.id; const list = turns(c); const k = list.findIndex(x => x.id === tid); if (k < 0) return;
    const turn = list[k], mode = turn.mode, long = !MODES[mode] && wantsMore(turn.text), ac = new AbortController(); delete failed[cid];
    const rep = live[cid] = { id: uid('r'), who: 'claude', text: '', pending: true, t: now(), at: tid, long, ac };
    T.paint();
    let fin = false, last = 0, tm = 0, laid = 0;
    const paint = () => { tm = 0; if (fin) return; last = performance.now(); document.querySelectorAll('.rep[data-rid="' + rep.id + '"] .rb').forEach(x => window.NBRedraw(x, answerHtml(rep, true))); if (last - laid > 300) { laid = last; H.layoutCmts(); } if (T.layout) T.layout(); };
    const soon = () => { if (!tm && !fin) tm = setTimeout(paint, Math.max(0, 110 - (performance.now() - last))); };
    let text = '', err = null;
    try {
      const abort = new Promise((_, no) => ac.signal.addEventListener('abort', () => no({ code: 'aborted' }))); abort.catch(() => {});
      const ctx = await Promise.race([T.context(turn, n => { rep.note = n; soon(); }), abort]); rep.note = '';
      const sample = await H.getSample(); if (!sample) throw { code: 'not_granted' };
      const msgs = history(list.slice(0, k + 1), long); msgs[0].content = STYLE + '\n\n' + ctx.text + '\n\n---\n\n' + msgs[0].content;
      const r = await Promise.race([sample(msgs, Object.assign({ modelTier: (MODES[mode] || {}).tier || (window.__web ? 'quick' : 'default'), cache: false, signal: ac.signal, onText: u => { rep.text = u.text; soon(); } }, ctx.images && ctx.images.length ? { images: ctx.images } : {})), abort]);
      text = String(r.text || '').trim(); if (!text) throw {};
    } catch (e) { err = ac.signal.aborted ? { stop: true } : errInfo(e); text = openCut(rep.text).trim(); }
    fin = true; clearTimeout(tm); delete live[cid]; if (rep.next) { rep.next(); return; } // (its question was changed: what had come is dropped)
    if (text) {
      const f = fig.take(text), p = takeSvg(f.text); const ans = { id: rep.id, who: 'claude', text: H.normClaude(p.text || (p.svg || f.fig ? '' : text)), t: rep.t };
      if (f.fig && !p.svg) ans.fig = f.fig; if (p.svg) ans.svg = p.svg; else if (p.bad && !ans.text) ans.text = 'The picture did not come out. Ask for it again.';
      if (mode) ans.mode = mode; if (long) ans.long = true; if (err) ans.cut = 1;
      const ok = await T.finish(cc => { const l = (cc.replies || []).slice(); const at = tid ? l.findIndex(r => r.id === tid) + 1 : 0; l.splice(tid && !at ? l.length : at, 0, ans); cc.replies = l; });
      if (!ok) toast('That question was deleted before its answer arrived');
    }
    if (err && !err.stop) failed[cid] = err; if (!err && text) gist.answered(T);
    T.paint();
    if (!err) { const c2 = T.get(); const nx = c2 && waiting(c2)[0]; if (nx) run(T, nx.id); } // asked while this one was being written
  }
  const stop = cid => { if (live[cid]) live[cid].ac.abort(); };
  // a changed question: its old answer goes, one being written stops, and it is asked again
  function again(T, tid) {
    T.edit(c => { const L = c.replies || [], i = tid ? L.findIndex(r => r.id === tid) + 1 : 0, q = tid ? L[i - 1] : c; if (L[i] && isAI(L[i])) c.replies = L.filter((_, j) => j !== i); if (q) { q.ask = 1; delete q.mode; } });
    const L = live[T.cid || T.get().id]; if (L) { L.next = () => run(T, tid); L.ac.abort(); T.paint(); } else run(T, tid);
  }
  // adds the student's message to a thread and gets the answer. The first message is the comment itself
  function askIn(T, text, mode) {
    text = H.markMath(String(text || '').trim()); let tid = null; const c = T.get(); if (!c) return;
    if (!mode) { const m = Object.keys(MODES).find(k => MODES[k].label.toLowerCase() === text.toLowerCase().replace(/[.?!]$/, '')); if (m && !['check', 'answer'].includes(m)) { mode = m; text = ''; } } // (typed what a button says)
    if (!mode && text) { const t = turns(c), l = t[t.length - 1]; if (l && !l.me && l.mode === 'quiz') mode = 'check'; }
    const w = waiting(c)[0]; if (!text && !mode && w) { run(T, w.id); return; }
    T.edit(cc => {
      if (!(cc.replies || []).length && !cc.ask && (!cc.text || (!text && !mode))) { if (text) cc.text = text; cc.ask = 1; if (mode) cc.mode = mode; else if (!cc.text) cc.mode = 'explain'; tid = ''; return; } // the comment itself is the question
      const m = mode || (text ? '' : 'explain'); const r = { id: uid('r'), who: 'me', text: text || MODES[m].label, t: now(), ask: 1 }; if (m) r.mode = m; cc.replies = (cc.replies || []).concat([r]); tid = r.id; });
    run(T, tid);
  }

  // ---- a thread on a block of the notes
  function find(cid, bid) { const has = b => b && (b.comments || []).find(x => x.id === cid); let b = state.blocks.get(bid), c = has(b); if (!c) for (b of state.blocks.values()) if ((c = has(b))) break; return c ? [b, c] : null; } // (its block may have been joined to another one meanwhile)
  function onBlock(bid, cid) {
    const doc = state.docId, here = () => state.docId === doc ? find(cid, bid) : null;
    const T = { cid, bid, doc, get: () => (here() || [])[1] || null,
      edit(fn) { const h = here(); if (!h) return false; fn(h[1]); H.Store.saveBlock(doc, h[0], 0); return true; },
      async finish(fn) { // the note may have been closed while the answer was being written: it is saved there all the same
        if (state.docId === doc) return T.edit(fn);
        try { const blks = await H.Store.blocksOf(doc); if (state.docId === doc) return T.edit(fn);
          const b = blks.find(x => (x.comments || []).some(y => y.id === cid)); if (!b) return false; fn(b.comments.find(x => x.id === cid)); H.Store.saveBlock(doc, b, 0);
          toast('The answer to your question is in “' + ((state.docs.get(doc) || {}).title || 'your other note') + '”'); return true; } catch (e) { return false; } },
      paint() { const h = here(); if (h) H.refreshCmtCards(h[0]); },
      context: (turn, say) => blockContext(T, turn, say) };
    return T;
  }
  // what goes with a question: the notes around it, its block, the words they mean, the reading page that is open, and a picture of a drawing
  async function blockContext(T, turn, say) {
    const [b, c] = find(T.cid, T.bid); const q = turn.text + ' ' + (c.text || ''); const src = x => H.ctxClean(H.aiSrc(x)); const out = [], images = [];
    out.push('Their notes:\n' + H.ctxClean(H.docContextNear(b.id, 7000)));
    const many = (c.blocks || []).map(id => state.blocks.get(id)).filter(Boolean);
    if (many.length > 1) out.push('The question is about these blocks together:\n' + many.map(src).join('\n\n').slice(0, 6000));
    else out.push('The question is about this block:\n' + src(b).slice(0, turn.mode === 'proof' ? 12000 : 3000) + '\n' + H.ctxClean(H.blockContext(b)));
    if (c.quote) out.push('They mean these words in it: "' + H.ctxClean(c.quote).slice(0, 2000) + '"');
    if (c.region && b.ink) {
      out.push('They boxed an area on ' + (b.ink.src ? 'a printed page (' + b.ink.src + ')' : 'a drawing in their notes') + '. The first picture is the whole page with the area outlined in red; after it come close-ups of that area' + (c.more ? ', including where it runs on over the next page' : '') + '. Handwriting on them is the student’s. Answer about the boxed area.\n' + H.printoutContext(b));
      const im = [await H.regionImages(b, c.region)].concat(await Promise.all((c.more || []).map(m => { const o = state.blocks.get(m.b); return o && o.ink ? H.regionImages(o, m.region) : null; })));
      im.forEach((x, i) => { if (x) { if (!i) images.push(x.page); images.push(x.crop); } });
    } else if (b.type === 'ink' || b.type === 'image' || b.type === 'page') { try { images.push(await H.blobOfBlock(b)); out.push('The picture attached is this block, as they drew or photographed it.'); } catch (e) {} }
    const P = H.Panel, R = P.reader;
    if (R && R.pdf && R.page && (P.tab === 'read' || P.page)) { try { const t = await Promise.race([P.pageText(R.page - 1), new Promise(r => setTimeout(r, 1500))]); if (t && t.raw && t.raw.trim()) out.push('They have this reading open: "' + R.title + '", page ' + R.page + ':\n' + t.raw.slice(0, 2500)); } catch (e) {} }
    if (H.Books.wants(q)) { say('Looking in the readings…'); try { const t = await H.Books.prompt(q, (c.quote || '') + ' ' + H.blockPlain(b)); if (t) out.push(t); } catch (e) {} }
    return { text: out.join('\n\n'), images: images.filter(Boolean) };
  }

  // ---- the follow-up buttons that fit: never the one just used; after a second answer, "Still lost"
  function chips(t, about) {
    const l = t[t.length - 1]; if (!l || l.me || l.mode === 'quiz') return [];
    const used = new Set(t.filter(x => x.me).map(x => x.mode)), n = t.filter(x => !x.me).length; const math = /\$|\\frac|\\sum|\\int/.test(about + l.text);
    const step = /proof|hence|thus|therefore|implies|because|follows|\\leq|\\geq|\\Rightarrow|\\implies|[=≤≥⇒]/i.test(about); const shape = /graph|curve|region|area|slope|converge|distribution|matrix|vector|set|plane|limit|tree|function|interval/i.test(about + l.text);
    const pick = (step ? ['why', 'example', 'simpler', 'picture'] : shape ? ['example', 'picture', 'simpler'] : math ? ['example', 'simpler', 'why'] : ['simpler', 'example', 'picture']).filter(m => !used.has(m));
    return n < 2 ? pick.slice(0, 2) : ['lost'].concat(pick.slice(0, 1));
  }

  // ---- the card of a thread (in the margin, under the block, in the Ask tab and beside a reading: the same card)
  const unfoldThr = new Set(); let keep = null;
  const uiKey = c => [unfoldThr.has(c.id), failed[c.id] && failed[c.id].msg, (c.replies || []).filter(r => opened.has(r.id)).length, !!(window.RecallView && window.RecallView.addLine), gist.uiKey(c)].join();
  const busy = c => !!(live[c.id] || (keep && keep.cid === c.id));
  // the student's own words: math typed without $ signs is drawn too (js/loosemath.js); the comment stays as it was typed
  const typed = t => window.LooseMath.mark(String(t || '')), mineHtml = t => H.textHtml(typed(t));
  function msgHtml(b, c, r, rk) {
    const er = state.editingRep && state.editingRep.cid === c.id && state.editingRep.rk === rk, dk = 'r:' + c.id + ':' + rk, L = r === live[c.id], ai = isAI(r), old = !L && !r.cut && H.repErr(r);
    const label = !ai && r.mode && MODES[r.mode] && r.text === MODES[r.mode].label;
    return '<div class="rep' + (ai ? ' claude' : ' me') + (label ? ' tap' : '') + (er ? ' editing' : '') + '" data-rk="' + esc(rk) + '"' + (r.id ? ' data-rid="' + esc(r.id) + '"' : '') + '>' +
      (er && (b.pdf || r.ask) ? '<div class="creply has"><textarea data-repedit="1" rows="1" aria-label="Your question">' + esc(H.drafts[dk] != null ? H.drafts[dk] : H.showMath(r.text)) + '</textarea><div class="cr2 ci"><button class="btn go" data-c="rsave" data-rk="' + esc(rk) + '"' + says(r.ask ? 'Ask this instead (Enter)' : 'Save (Enter)') + '>' + icon(r.ask ? 'send' : 'done') + '</button></div></div>'
        : er ? '<textarea data-repedit="1" rows="2">' + esc(H.drafts[dk] != null ? H.drafts[dk] : H.showMath(r.text)) + '</textarea><div class="cbtns"><button class="btn" data-c="rcancel" data-rk="' + esc(rk) + '">Cancel</button><button class="btn go" data-c="rsave" data-rk="' + esc(rk) + '">Save</button></div>'
        : '<div class="rb' + (!ai && !label && (b.pdf || r.ask) ? ' ced2" data-c="redit" data-rk="' + esc(rk) + '" title="Press to change it' : '') + '">' + (old ? (r.err && r.text ? H.claudeHtml(r.text) : '') + '<div class="rerr">' + esc(old) + ' <button class="lnk" data-c="retry" data-rk="' + esc(rk) + '">Try again</button></div>' : ai ? answerHtml(b.pdf ? Object.assign({}, r, { long: 1 }) : r, L) : mineHtml(r.text)) + '</div>' +
          (r.cut ? '<div class="rerr">Stopped before the end. <button class="lnk" data-c="retry" data-rk="' + esc(rk) + '">Ask again</button></div>' : '') +
          '') + '</div>';
  }
  function waitHtml(c, id) { const f = failed[c.id]; return '<div class="rerr">' + (f ? esc(f.msg) : 'No answer yet.') + ' ' + (f && f.connect ? '<button class="lnk" data-c="connect">Connect an AI</button> ' : '') + '<button class="lnk" data-c="again" data-rk="' + esc(id) + '">Try again</button></div>'; }
  const MORE = '<button class="icb ctools" data-c="tools"' + says('More') + '>⋯</button>';
  // a comment on a PDF. At rest: what was asked and the point, in three lines. Open: the question (press it to change it), the answers, one line to
  // write in, and one row of words. b.rest: at rest; b.pop: over the notes, with a ✕
  function pdfCard(b, c) {
    const id = esc(c.id), ask = isThread(c), L = live[c.id], t = turns(c), dr = H.drafts[c.id] || '', tap = c.mode && MODES[c.mode] && !c.text, l = t[t.length - 1], w = new Set(L ? [] : waiting(c).map(x => x.id));
    const wrap = (cls, h) => '<div class="cmt' + cls + (ask ? ' ai-c' : '') + (c.resolved ? ' resolved' : '') + '" data-cb="' + esc(b.id) + '" data-cid="' + id + '">' + h + '</div>';
    const title = tap ? MODES[c.mode].label + (c.quote ? ' “' + c.quote.slice(0, 60).trim() + '”' : '') : '', fresh = c.kind === 'new' && !t.length && !L;
    if (b.rest) { const p = fresh ? { q: 'Draft', a: dr } : gist.peek(c) || { q: '', a: '' }, plain = !ask && !fresh;
      return wrap(' rest', (plain ? '' : '<div class="gq">' + (tap ? esc(title) : fresh ? 'Draft' : mineHtml(c.text)) + '</div>') + '<div class="ga">' + (L ? 'Answering…' : w.size ? 'No answer yet' : plain ? mineHtml(c.text) : fresh ? esc(dr) : H.inlineHtml(p.a.replace(/\s*\(p\. \d+\)/g, '').replace(/…$/, ''))) + '</div>'); }
    if (keep && keep.cid === c.id) return wrap(' keeping', keepHtml());
    const go = (k, label, i) => '<button class="btn go" data-c="' + k + '"' + says(label) + '>' + icon(i) + '</button>';
    const line = ph => '<div class="creply has"><textarea data-creply="1" rows="1" placeholder="' + ph + '" aria-label="' + ph + '">' + esc(dr) + '</textarea><div class="cr2 ci">' + (L ? '<button class="btn astop" data-c="stop"' + says('Stop') + '>' + icon('stop') + '</button>'
      : fresh ? '<button class="lnk" data-c="reply"' + says('Save it as a note, without asking Claude') + '>Note</button>' + go('ask', 'Ask Claude (Enter)', 'send') : ask ? go('ask', 'Ask Claude (Enter)', 'send') : '<button class="lnk" data-c="ask"' + says('Ask Claude about it') + '>Ask</button>' + go('reply', 'Add a note (Enter)', 'send')) + '</div></div>';
    if (fresh) return wrap(' fresh', line('Ask Claude…'));
    const head = state.editingCmt === c.id ? '<div class="creply has"><textarea data-ctext="1" rows="1" aria-label="' + (ask ? 'Your question' : 'Your note') + '">' + esc(H.drafts['e:' + c.id] != null ? H.drafts['e:' + c.id] : H.showMath(c.text)) + '</textarea><div class="cr2 ci">' + go('save', ask ? 'Ask this instead (Enter)' : 'Save (Enter)', ask ? 'send' : 'done') + '</div></div>'
      : tap ? '<div class="cb me tap">' + esc(title) + '</div>' : c.text ? '<div class="cb' + (c.who === 'claude' ? ' claude' : (ask ? ' me' : '') + ' ced2" data-c="edit" title="Press to change it') + '">' + (c.who === 'claude' ? H.claudeHtml : mineHtml)(c.text) + '</div>' : '';
    const short = !L && gist.fresh(c) && gist.shows(c), rows = H.repList(c).map((r, i) => { const rk = r.id || 'i' + i; return [r, msgHtml(b, c, r, rk) + (r.ask && w.has(r.id) ? waitHtml(c, r.id) : '')]; });
    if (L) rows.splice(L.at ? rows.findIndex(x => x[0].id === L.at) + 1 : 0, 0, [L, msgHtml(b, c, L, L.id)]);
    let hid = rows.length > 4 && !unfoldThr.has(c.id) ? rows.length - 2 : 0; while (hid > 0 && isAI(rows[hid][0])) hid--; if (L) hid = Math.min(hid, Math.max(0, rows.findIndex(x => x[0] === L) - 1)); if (hid < 2) hid = 0;
    const body = short ? gist.lines(c) : head + (c.ask && w.has('') ? waitHtml(c, '') : '') + (hid ? '<button class="lnk muted aearly" data-c="early">' + hid + ' earlier</button>' : '') + rows.slice(hid).map(x => x[1]).join('');
    const answered = l && !l.me && !L, again = (m, x) => '<button class="lnk muted" data-c="chip" data-mode="' + m + '">' + x + '</button>', cutOff = (c.replies || []).slice(-1)[0], ok = answered && !(cutOff && cutOff.cut);
    return wrap(short ? ' short' : '', (b.pop ? '<button class="icb px" data-c="shut"' + says('Close (Esc)') + '>✕</button>' : '') + '<div class="cthr">' + body + '</div>' + line(ask ? 'Ask a follow-up…' : 'Add a note…') +
      '<div class="cr">' + (ok ? again('simpler', 'Simpler') + again('example', 'Example') + (short ? '<button class="lnk muted" data-c="gfull">Full answer</button>' : gist.bar(c)) : '') + '<span class="grow"></span>' + MORE + '</div>');
  }
  function card(b, c) {
    if (b.pdf) return pdfCard(b, c);
    const editing = state.editingCmt === c.id, ask = isThread(c), L = live[c.id], t = turns(c), fb = c.from && !b.pdf ? c.from : null, w = new Set(L ? [] : waiting(c).map(x => x.id)), dr = H.drafts[c.id] || '';
    const rows = H.repList(c).map((r, i) => { const rk = r.id || 'i' + i; return [r, msgHtml(b, c, r, rk) + (r.ask && w.has(r.id) ? waitHtml(c, r.id) : '')]; });
    if (L) { const at = L.at ? rows.findIndex(x => x[0].id === L.at) + 1 : 0; rows.splice(at, 0, [L, msgHtml(b, c, L, L.id)]); }
    let hid = 0; if (rows.length > 5 && !unfoldThr.has(c.id)) { hid = rows.length - 2; while (hid > 0 && isAI(rows[hid][0])) hid--; if (L) hid = Math.min(hid, Math.max(0, rows.findIndex(x => x[0] === L) - 1)); if (hid < 2) hid = 0; }
    const reps = (hid ? '<button class="lnk muted aearly" data-c="early">Show ' + hid + ' earlier replies</button>' : rows.length > 5 ? '<button class="lnk muted aearly" data-c="early">Hide earlier replies</button>' : '') + rows.slice(hid).map(x => x[1]).join('');
    const l = t[t.length - 1], answered = l && !l.me && !L, tap = c.mode && MODES[c.mode] && !c.text;
    const head = (fb ? '<div class="cfrom" title="This comment was a ' + esc(H.fromName(fb)) + ' block"><i></i><b>' + esc(H.fromName(fb, true)) + '</b></div>' : '') +
      (c.lost ? '<div class="clost">Lost here</div>' : '') +
      (c.quote ? '<div class="cq">' + H.inlineHtml((c.quote.match(/\*/g) || []).length % 2 ? c.quote.replace(/^\*|\*$/, '') : c.quote) + '</div>' : c.region ? '<div class="cq">' + esc(b.ink && b.ink.src ? 'Area on ' + b.ink.src : 'Area of the drawing') + '</div>' : '');
    if (!editing && !L && !(keep && keep.cid === c.id) && !dr && (gist.editing(c.id) || gist.shows(c))) // the short version: what was unclear, and the reminder
      return '<div class="cmt short' + (ask ? ' ai-c' : '') + (c.lost ? ' lost' : '') + (c.resolved ? ' resolved' : '') + (b.pdf && state.activeCmt === c.id ? ' sel' : '') + '" data-cb="' + esc(b.id) + '" data-cid="' + esc(c.id) + '"' + (c.spine ? ' data-sp="' + esc(c.spine) + '"' : '') + '>' + gist.html(c) + '</div>';
    const box = editing && ask ? '<div class="creply has"><textarea data-ctext="1" rows="1" aria-label="Your question">' + esc(H.drafts['e:' + c.id] != null ? H.drafts['e:' + c.id] : H.showMath(c.text)) + '</textarea><div class="cr2 ci"><button class="btn go" data-c="save"' + says('Ask this instead (Enter)') + '>' + icon('send') + '</button></div></div>'
      : editing ? '<textarea data-ctext="1" rows="2" placeholder="Write a comment, or a question">' + esc(H.drafts['e:' + c.id] != null ? H.drafts['e:' + c.id] : H.showMath(c.text)) + '</textarea><div class="cbtns"><button class="btn" data-c="cancel">Cancel</button>' + '<button class="btn" data-c="saveask" title="Save it and get an answer">Ask</button>' + '<button class="btn go" data-c="save" title="Enter">' + 'Comment</button></div>' : '';
    const first = editing ? '' : c.text ? '<div class="cb' + (c.who === 'claude' ? ' claude' : (ask ? ' me' : '') + ' ced2" data-c="edit" title="Press to change it') + '">' + (c.who === 'claude' ? H.claudeHtml : mineHtml)(c.text) + '</div>' : tap && c.ask ? '<div class="cb me tap">' + esc(MODES[c.mode].label) + '</div>' : '';
    const keeping = keep && keep.cid === c.id ? keepHtml() : '';
    const lostRow = c.lost && !t.length && !L ? '<div class="achips"><button data-c="chip" data-mode="explain">Explain</button><button data-c="resolve">Got it</button></div>' : '';
    const ph = l && !l.me && l.mode === 'quiz' ? 'Your answer…' : ask ? 'Ask a follow-up…' : c.lost ? 'What is unclear?' : 'Add a note…', go = (k, label, i) => '<button class="btn go" data-c="' + k + '"' + says(label) + '>' + icon(i) + '</button>';
    const again = m => '<button class="lnk muted" data-c="chip" data-mode="' + m + '">' + MODES[m].label + '</button>', cutOff = (c.replies || []).slice(-1)[0], ok = answered && !keeping && !(cutOff && cutOff.cut);
    const reply = (b.type === 'widget' && b.html ? '<button class="lnk" data-c="revise"' + says('Redraw the visual with what you wrote') + '>Change it</button>' : '') + (L ? '<button class="btn astop" data-c="stop"' + says('Stop') + '>' + icon('stop') + '</button>' : ask || c.lost ? go('ask', 'Ask Claude (Enter)', 'send') : '<button class="lnk" data-c="ask"' + says('Ask Claude about it') + '>Ask</button>' + go('reply', 'Add a note (Enter)', 'send'));
    const foot = '<div class="cr">' + (ok ? again('simpler') + again('example') : '') + (ok && c.lost ? '<button class="lnk muted" data-c="resolve">Got it</button>' : '') + (!keeping && (answered || gist.long(c) || gist.plain(c)) ? gist.bar(c) : '') + '<span class="grow"></span>' + MORE + '</div>';
    // picking a line: the answer itself, each of its sentences a button, in place of the thread
    return '<div class="cmt' + (keeping ? ' keeping' : '') + (ask ? ' ai-c' : '') + (c.lost ? ' lost' : '') + (fb ? ' fromblk' : '') + (c.resolved ? ' resolved' : '') + (editing ? ' active' : '') + (b.pdf && state.activeCmt === c.id ? ' sel' : '') + '" data-cb="' + esc(b.id) + '" data-cid="' + esc(c.id) + '"' + (c.spine ? ' data-sp="' + esc(c.spine) + '"' : '') + (fb ? ' style="--fk:' + H.fromColor(fb) + '"' : '') + '>' + head + box +
      (keeping ? '' : '<div class="cthr">' + first + (c.ask && w.has('') ? waitHtml(c, '') : '') + reps + '</div>') + keeping +
      (editing || keeping ? '' : lostRow +
        '<div class="creply' + (dr || L ? ' has' : '') + '"><textarea data-creply="1" rows="1" placeholder="' + ph + '">' + esc(dr) + '</textarea>' + '<div class="cr2 ci">' + reply + '</div>' + '</div>' + foot) + '</div>';
  }
  // a thread as one line of confusion and a reminder (js/gist.js)
  const gist = window.NBGist({ figHtml: c => { const r = (c.replies || []).filter(isAI).pop(); return r && r.fig ? fig.html(r.fig) : ''; }, textHtml: H.textHtml, redrawCmts: H.redrawCmts, peekCmt: H.peekCmt, typed, waiting: c => waiting(c).length > 0, esc, toast, icon, says, turns, errInfo, getSample: H.getSample, normClaude: H.normClaude, inlineHtml: H.inlineHtml, claudeHtml: H.claudeHtml, showMath: H.showMath, markMath: H.markMath, drafts: H.drafts, busy, isOpen: id => state.activeCmt === id || state.editingCmt === id || !!document.querySelector('.annpop .cmt[data-cid="' + CSS.escape(id) + '"]') });
  const condenseAll = () => gist.all(H.ordered().flatMap(b => (b.comments || []).filter(c => !c.resolved).map(c => [b, c])), onBlock);
  // the buttons of a card that belong to asking. Returns true when it handled the press
  function act(k, T, el, cardEl) {
    const c = T.get(); if (!c) return false; if (gist.act(k, T, el, cardEl)) return true; const cid = c.id, inp = cardEl.querySelector('[data-creply]');
    if (k === 'ask') { const v = inp ? inp.value.trim() : ''; if (!v && (isThread(c) || c.kind === 'new')) { if (inp) inp.focus(); return true; } delete H.drafts[cid]; if (inp) document.querySelectorAll('.cmt[data-cid="' + CSS.escape(cid) + '"] [data-creply]').forEach(x => { x.value = ''; }); askIn(T, v); return true; }
    if (k === 'chip') { askIn(T, '', el.dataset.mode); return true; }
    if (k === 'again') { run(T, el.dataset.rk || ''); return true; }
    if (k === 'retry') { const r = H.repOf(c, el.dataset.rk); if (!r) return true; const l = c.replies, i = l.indexOf(r); let q = ''; for (let j = i - 1; j >= 0; j--) if (!isAI(l[j])) { q = l[j].id; break; }
      if (!q && r.q && !c.text) T.edit(x => { x.text = r.q; }); T.edit(x => { x.replies = x.replies.filter(y => y !== r); const m = q ? x.replies.find(y => y.id === q) : x; m.ask = 1; }); run(T, q); return true; }
    if (k === 'stop') { stop(cid); return true; }
    if (k === 'connect') { connect(); return true; }
    if (k === 'early') { if (unfoldThr.has(cid)) unfoldThr.delete(cid); else unfoldThr.add(cid); T.paint(); return true; }
    if (k === 'tools') { H.openMenu(el, menuOf(T, c)); return true; }
    if (k === 'keepline' || k === 'recall') { const r = (c.replies || []).filter(isAI).pop(); keepOpen({ cid, bid: T.bid, all: c.p != null, recall: k === 'recall', text: r ? r.text : c.text, paint: T.paint }); return true; }
    return false;
  }

  // what ⋯ offers. Each entry presses the button of that name on the card, wherever the card is by then
  function menuOf(T, c) {
    const press = (k, rk) => () => { const card = [...document.querySelectorAll('.cmt[data-cid="' + CSS.escape(c.id) + '"]')].find(x => x.offsetParent); if (!card) return; const x = document.createElement('button'); x.hidden = true; x.dataset.c = k; if (rk) x.dataset.rk = rk; card.append(x); x.click(); x.remove(); };
    const L = H.repList(c), last = L[L.length - 1], ai = L.some(isAI) || c.who === 'claude', rec = T.bid && window.RecallView && window.RecallView.addLine, edit = !isAI(last || {}) && !(last && last.ask) && { html: 'Edit reply', fn: press('redit', last && (last.id || 'i' + (L.length - 1))) };
    if (c.p != null) return [!live[c.id] && { html: 'Copy to notes', fn: press(ai ? 'keepline' : 'tonotes') }, last && !isAI(last) && !last.ask && edit, { html: c.resolved ? 'Reopen' : 'Resolve', fn: press('resolve') }, { html: 'Delete', danger: true, fn: press('del') }].filter(Boolean);
    const short = gist.shows(c) && gist.fresh(c) && state.editingCmt !== c.id;
    return [ai && { html: 'Copy to notes', fn: press('keepline') }, ai && rec && { html: 'Add to Recall', fn: press('recall') }, (c.hl || []).length && { html: 'Keep only highlights', fn: press('keephl') }, c.from && { html: 'Back to a block', fn: press('toblock') },
      (ai || c.from) && { sep: true }, short ? { html: 'Edit summary', fn: press('gedit') } : !ai && { html: 'Edit', fn: press('edit') }, last && !short && !live[c.id] && edit, { html: c.resolved ? 'Reopen' : 'Resolve', fn: press('resolve') }, { html: 'Delete', danger: true, fn: press('del') }].filter(Boolean);
  }

  // ---- "Copy a line": the answer's sentences; the one pressed goes to the notes or to Recall
  function sentences(t) {
    const out = []; let cur = '', math = false; const add = () => { const s = cur.replace(/^\s*(?:[-•*]\s+|\d+[.)]\s+)/, '').trim(); if (s.length > 7) out.push(s); cur = ''; };
    for (let i = 0; i < t.length; i++) { const ch = t[i]; if (ch === '\\') { cur += ch + (t[++i] || ''); continue; } if (ch === '$') math = !math; if (ch === '\n' && !math) { add(); continue; } cur += ch; if (!math && /[.!?]/.test(ch) && /\s/.test(t[i + 1] || ' ') && !/\b(e\.g|i\.e|cf|vs|Thm|Def|Eq|Fig|resp)\.$/.test(cur)) add(); }
    add(); return out;
  }
  function keepOpen(o) { const was = keep; keep = Object.assign(o, { list: sentences(String(o.text || '').replace(/\s*\(p\. \d+\)/g, '')) }); if (was && was.paint !== o.paint) was.paint(); o.paint(); }
  function keepOff() { const K = keep; keep = null; if (K) K.paint(); return !!K; }
  function keepHtml() {
    return '<div class="keepbox"><div class="kh">' + (keep.recall ? 'Tap a line for Recall' : 'Tap a line for your notes') + '<button class="icb" data-keep="x"' + says('Cancel (Esc)') + '>✕</button></div><div class="kl">' + (keep.all ? '<button class="ks all" data-c="tonotes">All of it</button>' : '') + keep.list.map((s, i) => '<button class="ks" data-keep="pick" data-i="' + i + '">' + H.claudeHtml(s) + '</button>').join('') + '</div></div>';
  }
  document.addEventListener('click', e => {
    const x = e.target.closest && e.target.closest('[data-keep]'); if (!x || !keep) return; const K = keep, v = x.dataset.keep === 'pick' ? H.markMath(String(K.list[+x.dataset.i] || '').trim()) : ''; keep = null;
    if (v && K.recall) window.RecallView.addLine(state.docId, K.bid, v);
    else if (v) { const at = K.bid && state.blocks.has(K.bid) ? K.bid : state.editing || H.selIds().pop() || state.order[state.order.length - 1]; H.insertAfter(at, 'p', { text: v, aside: { t: now() } }, false); toast('Added to your notes', 'Undo', H.undo); }
    K.paint();
  });
  document.addEventListener('keydown', e => { if (e.key !== 'Escape' || !keep || document.querySelector('.menu,.modal')) return; e.preventDefault(); e.stopImmediatePropagation(); keepOff(); }, true);

  // ---- what a question is about: the selected words, else the block being typed in, else the selected blocks
  const clean = q => String(q || '').replace(/[\u200b\uFEFF]/g, '').replace(/(^|\n)[ \u00a0]*(?:[-•◦▪☐☑]|\d+[.)])\s+/g, '$1').trim();
  function target() {
    const f = state.field && document.body.contains(state.field) ? state.field : null, sel = getSelection();
    const rect = el => { const r = sel && sel.rangeCount && !sel.isCollapsed && el.contains(sel.anchorNode) ? sel.getRangeAt(0).getBoundingClientRect() : null; return r && r.height ? r : el.getBoundingClientRect(); };
    if (state.editing && f && f.value !== undefined && f.closest('.blk')) { const s = f.selectionStart, e = f.selectionEnd, near = nearText(f.value, s), many = e === s && f.isContentEditable && f.dataset.field === 'text' && /\S\s*\n\s*\S/.test(f.value); return { bid: state.editing, quote: e > s ? clean(f.value.slice(s, e)) : many ? near : '', rect: many && H.caretRect() || rect(f), ret: { f, s, e }, near }; } // (a long text is about the line you are in)
    const list = sel && !sel.isCollapsed ? H.selBlocks(sel) : [];
    if (list.length) return { bid: list[0].id, quote: list.map(x => x.q).join(' … '), span: list.length > 1 ? list.map(x => ({ b: x.id, q: x.q })) : null, rect: sel.getRangeAt(0).getBoundingClientRect() };
    const ids = H.selIds(), el = ids.length && $('b-' + ids[0]);
    return el ? { bid: ids[0], quote: '', blocks: ids.length > 1 ? ids : null, rect: el.getBoundingClientRect() } : null;
  }
  // the sentence at the caret, or the last one written
  function nearText(v, at) {
    v = String(v || ''); let line = ''; const up = v.slice(0, at).lastIndexOf('\n') + 1, dn = v.indexOf('\n', at); line = v.slice(up, dn < 0 ? v.length : dn); let p = at - up;
    if (!clean(line)) { const l = v.slice(0, up).split('\n').filter(x => clean(x)); line = l.pop() || v.split('\n').find(x => clean(x)) || ''; p = line.length; }
    const s = sentences(line); if (s.length < 2) return clean(line); let best = s[s.length - 1]; for (const x of s) if (line.indexOf(x) + x.length + 1 >= p) { best = x; break; } return clean(best);
  }
  function addThread(t, extra) {
    const b = state.blocks.get(t.bid); if (!b) return null; if (document.body.classList.contains('nocmts')) H.setCmtsHidden(false);
    const c = Object.assign({ id: uid('c'), quote: String(t.quote || '').slice(0, 4000), text: '', who: 'me', created: now() }, extra); if (t.span) c.span = t.span.map(x => ({ b: x.b, q: String(x.q).slice(0, 4000) })); if (t.blocks) c.blocks = t.blocks;
    b.comments = (b.comments || []).concat([c]); H.Store.saveBlock(state.docId, b, 0); state.activeCmt = c.id; H.refreshCmtCards(b); if (c.span) H.remarkSpan(c, b.id); return c;
  }
  // asks about a passage: the thread appears next to it and fills in; the note stays editable
  function ask(t, text, mode) { const c = addThread(t); if (!c) return null; askIn(onBlock(t.bid, c.id), text, mode); return c; }

  // ---- "Lost here": one tap, no typing, no AI. The place waits in the Ask tab
  function lostHere(t0) {
    const last = () => { const id = [...state.order].reverse().find(i => { const b = state.blocks.get(i); return b && (b.text || b.ink || b.img); }); return id ? { bid: id } : null; };
    const t = t0 || target() || last(); if (!t) { toast('Write something first, then mark the place'); return null; }
    const b = state.blocks.get(t.bid), quote = t.quote || t.near || (b.type === 'p' ? nearText(b.text, (b.text || '').length) : '');
    if ((b.comments || []).some(c => c.lost && !c.resolved && c.quote === quote)) { toast('This place is already marked'); return null; }
    const act0 = state.activeCmt; const c = addThread({ bid: t.bid, quote, span: t.span, blocks: t.blocks }, { lost: now() }); state.activeCmt = act0; H.layoutCmts();
    toast('Marked', 'Undo', () => { const h = find(c.id, t.bid); if (!h) return; h[0].comments = h[0].comments.filter(x => x !== h[1]); H.Store.saveBlock(state.docId, h[0], 0); H.refreshCmtCards(h[0]); }); return c;
  }

  // ---- the ask box, next to the passage
  let box = null, draft = '';
  function closeBox(back) { if (!box) return; const { el, t } = box; box = null; const ta = el.querySelector('textarea'); draft = ta.value; if (back) giveBack(t.ret); el.remove(); }
  function giveBack(r) { if (!r || !document.body.contains(r.f)) return; r.f.focus({ preventScroll: true }); try { r.f.setSelectionRange(r.s, r.e); } catch (e) {} } // the caret (or the selection) is back where it was
  function shorten(s) { if (s.length <= 300) return s; const c = s.slice(0, 300); return ((c.split('$').length % 2 ? c : c.slice(0, c.lastIndexOf('$'))).replace(/\s+\S*$/, '')) + '…'; } // never cut inside a formula
  function openBox(t) {
    H.closePops(); if (box) closeBox(); H.hideBubbles(); const b = state.blocks.get(t.bid); const about = t.quote || (b.type === 'math' ? H.eqToText(b.text) : [b.title, b.text].filter(Boolean).join(': ').trim()) || (t.blocks ? '' : (state.nums[b.id] || {}).label || 'this block');
    const el = document.createElement('div'); el.className = 'pop askbox'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Ask');
    const quick = b.type === 'widget' || b.type === 'ink' || b.type === 'image' ? ['explain'] : H.isProofBlock(b) && !t.quote ? ['explain', 'proof'] : ['explain', 'example', 'why'];
    el.innerHTML = '<div class="cq">' + (t.blocks ? t.blocks.length + ' blocks' : H.inlineHtml(shorten(about))) + '</div><div class="abin"><textarea rows="1" placeholder="What is unclear?" aria-label="Your question"></textarea><button class="btn go" data-ab="send">Ask</button></div>' +
      '<div class="achips">' + quick.map(m => '<button data-ab="' + m + '">' + MODES[m].label + '</button>').join('') + '<button data-ab="lost" title="' + H.keyName('J') + ' again. Marks the place to come back to, without asking">Lost here</button></div>';
    document.body.appendChild(el); box = { el, t }; const ta = el.querySelector('textarea'); ta.value = draft; const fit = () => { ta.style.height = 'auto'; ta.style.height = Math.min(200, ta.scrollHeight + 2) + 'px'; };
    const r = t.rect || $('b-' + t.bid).getBoundingClientRect(), h = el.offsetHeight + 24, w = el.offsetWidth; const below = r.bottom + 8;
    el.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.left)) + 'px'; el.style.top = Math.max(8, below + h < innerHeight ? below : r.top - h > 56 ? r.top - h + 16 : innerHeight - h - 8) + 'px';
    ta.focus({ preventScroll: true }); fit(); ta.addEventListener('input', fit);
    const send = m => { const v = ta.value.trim(), tt = t; draft = ''; ta.value = ''; closeBox(true); if (m === 'lost') { lostHere(tt); return; } ask(tt, v, m || (v ? '' : 'explain')); };
    el.addEventListener('mousedown', e => { if (e.target !== ta) e.preventDefault(); });
    el.addEventListener('click', e => { const x = e.target.closest('[data-ab]'); if (x) send(x.dataset.ab === 'send' ? '' : x.dataset.ab); });
    el.addEventListener('keydown', e => { if (e.isComposing) return; if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeBox(true); } else if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); e.stopPropagation(); send(''); } else if (isKey(e)) { e.preventDefault(); e.stopPropagation(); send('lost'); } });
  }
  document.addEventListener('pointerdown', e => { if (box && !box.el.contains(e.target)) closeBox(); }, true);

  // ---- the Ask tab: every open thread of this note, the places to come back to first
  function openTab(text) { if (H.Panel.tab !== 'chat') H.Panel.open('chat'); const ta = $('chatIn'); if (ta) { if (text) { ta.value = text; H.Panel.draft = text; } ta.focus({ preventScroll: true }); } }
  function open(o) {
    o = o || {}; if (o.tab) { openTab(o.text); return; }
    const ae = document.activeElement, cd = ae && ae.closest && ae.closest('.cmt'); if (cd && !o.id) { const ta = cd.querySelector('[data-creply]'); if (ta) ta.focus(); return; }
    const t = o.id ? { bid: o.id, quote: o.quote || '', span: o.span } : target(), P = H.Panel;
    if (!o.id && (!t || P._inPdf) && P.reader && (P.page || P.tab === 'read')) { if (P.page && P.tab === 'chat' && o.toggle) P.close(); else if (o.bar && !P.page) openTab(o.text); else P.ask({ text: o.text }); return; } // (a PDF is what you are looking at)
    const eb = t && !t.quote && !t.near && !t.blocks && state.blocks.get(t.bid), none = eb && /^(p|h\d|box|math)$/.test(eb.type) && !clean([eb.title, eb.text].join(' ')) && !(state.field && clean(state.field.value)); // (an empty line: the whole note)
    if (!t || none || document.body.classList.contains('recallmode')) { if (o.toggle && H.Panel.tab === 'chat') H.Panel.close(); else openTab(o.text); return; }
    if (o.mode || o.send) { getSelection().removeAllRanges(); ask(t, o.text || '', o.mode); return; }
    if (o.text) draft = o.text; openBox(t);
  }
  function threads() { const lost = [], rest = []; for (const b of H.ordered()) for (const c of b.comments || []) if (!c.resolved) (c.lost ? lost : rest).push([b, c]); return { lost, rest }; }
  let tabSig = '', tabAll = false; // (one closed row, so the chat keeps the room; the comment you are in shows under it)
  function paintTab(fresh) {
    const { lost, rest } = threads(); const btn = $('chatBtn'); if (btn) { delete btn.dataset.lost; }
    document.dispatchEvent(new CustomEvent('ask:change', { detail: { lost: lost.length, open: rest.length } }));
    const host = document.querySelector('#rbody .athr'); if (!host) return;
    const isCur = c => state.activeCmt === c.id || state.editingCmt === c.id || !!(keep && keep.cid === c.id), row = ([b, c]) => { if (isCur(c)) return H.cmtCardM(b, c); const t = turns(c), w = waiting(c).length;
      const title = c.lost ? c.quote || c.text : c.text || (c.mode && MODES[c.mode] ? MODES[c.mode].label + ': ' + (c.quote || (state.nums[b.id] || {}).label || H.plain(b.title || b.text || 'this block')) : c.quote) || H.plain(b.title || b.text || '');
      const g = !w && !live[c.id] && gist.line(c); if (g) return '<button class="arow two" data-athr="' + esc(c.id) + '">' + gist.pair(g) + '</button>';
      return '<button class="arow" data-athr="' + esc(c.id) + '"><span class="aq">' + (H.inlineHtml(String(title).slice(0, 220)) || esc((state.nums[b.id] || {}).label || 'Comment')) + '</span><span class="as">' + (live[c.id] ? 'Answering…' : w ? 'No answer yet' : c.lost && t.length ? 'Answered' : '') + '</span></button>'; };
    const A = window.__nb && window.__nb.Ann, R = H.Panel.reader, pdf = R && A && A.data ? A.data.box.filter(b => !b.resolved && b.kind !== 'new' && (b.text || b.ask)).sort((x, y) => x.p - y.p) : [];
    const L0 = lost.concat(rest), N = L0.length + pdf.length, prow = c => '<button class="arow" data-apdf="' + esc(c.id) + '"><span class="aq">' + (H.inlineHtml(String(c.text || (MODES[c.mode] || MODES.explain).label + ': ' + (c.quote || '')).slice(0, 220))) + '</span><span class="as">' + (live[c.id] ? 'Answering…' : 'p. ' + c.p) + '</span></button>', h = (N ? '<button class="arow aall" aria-expanded="' + tabAll + '"><span class="aq">' + N + (N === 1 ? ' comment' : ' comments') + '</span><i>' + (tabAll ? '⌃' : '⌄') + '</i></button>' : '') + (!tabAll ? L0.filter(x => isCur(x[1])).map(row).join('') : (gist.pending(L0).length > 1 ? '<button class="lnk muted gall" title="Each becomes what was unclear and a short reminder. The conversations stay">Condense comments</button>' : '') + (lost.length ? '<h4>' + (lost.length === 1 ? '1 place to come back to' : lost.length + ' places to come back to') + '</h4>' + lost.map(row).join('') : '') + (rest.length ? (lost.length ? '<h4>Other comments</h4>' : '') + rest.map(row).join('') : '') + (pdf.length ? '<h4>On the PDF</h4>' + pdf.map(prow).join('') : ''));
    host.classList.toggle('shut', !tabAll && !L0.some(x => isCur(x[1])));
    host.hidden = !h; if (fresh || h !== tabSig) { tabSig = h; const st = host.scrollTop; H.keepFocus(() => { host.innerHTML = h; }); host.scrollTop = st; H.paintCmtHl(host); H.fitCmtUI(host); }
  }
  document.addEventListener('click', e => { if (e.target.closest && e.target.closest('.gall')) { condenseAll(); return; } if (e.target.closest && e.target.closest('.aall')) { tabAll = !tabAll; paintTab(); return; } const pd = e.target.closest && e.target.closest('[data-apdf]'); if (pd) { const id = pd.dataset.apdf; H.Panel.open('read'); setTimeout(() => window.__nb.Ann.goBox(id), 300); return; } const x = e.target.closest && e.target.closest('[data-athr]'); if (!x) return; const id = x.dataset.athr, h = find(id); if (!h) return; H.selectCmt(id);
    const el = $('b-' + h[0].id), sc = $('scroll').getBoundingClientRect(), r = el && el.getBoundingClientRect(); if (el && (r.bottom < sc.top + 40 || r.top > sc.bottom - 40)) H.jumpTo(h[0].id); });

  const isKey = e => (e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'j';
  document.addEventListener('keydown', e => { if (!isKey(e) || e.defaultPrevented) return; e.preventDefault(); if (!document.querySelector('.modal')) open({ toggle: true }); });

  const openAt = t => { const el = $('b-' + t.bid); if (el && state.blocks.has(t.bid)) openBox(Object.assign({ rect: el.getBoundingClientRect() }, t)); };
  window.Ask = { hereWords: () => (target() || {}).quote || '', open, lostHere: () => lostHere(), openTab, lostCount: () => threads().lost.length };
  return { gist, typed, condenseAll, icon, says, FMT, STYLE, MODES, openAt, wantsMore, request, answerHtml, openCut, fig, takeSvg, errInfo, connect, turns, waiting, isThread, chips, run, stop, again, askIn, onBlock, find, card, uiKey, busy, act, keepOpen, keepOff, keepHtml, keeping: cid => !!keep && keep.cid === cid, ask, open, openTab, lostHere, paintTab,
    escape: () => false };
};
