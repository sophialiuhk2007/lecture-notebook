/* Gist: a thread of questions and answers shown as what the student was really confused about and a very short answer.
   js/ask.js calls NBGist(H) once and asks it how a card looks. Nothing of the conversation is removed: it is one click away.
   Kept on the comment (older versions of the app ignore it):
     c.gist = { items: [{ q, a }], h, own }     h: a hash of the conversation it was made from; own: the student rewrote it */
window.NBGist = function (H) {
  'use strict';
  const { esc, toast } = H;
  const MAX_Q = 26, MAX_A = 34; // words let through (the prompt asks for fewer)

  const ASK = 'A student asked questions beside their lecture notes and got answers. Turn the conversation into the shortest note that will help them when they read it again weeks later.\n'
    + 'First work out what they were really confused about. The questions are typed in a hurry and are often badly put. The real confusion is usually a wrong assumption behind the question, and it may only show in a later question.\n'
    + 'Then write exactly this, and nothing else:\n'
    + 'Q: the real confusion as one clear question, at most 18 words, naming the exact objects\n'
    + 'A: a reminder of the answer that settles it, at most 20 words, the point first\n'
    + 'If the answers do not settle anything, write only NONE.\n'
    + 'Rules:\n'
    + '- One Q and A. Only if there were clearly separate confusions, write two, or at the very most three, the most important first.\n'
    + '- The answer must make sense without the conversation. At most one short formula. No derivation, no list, no "you", no reference to the conversation.\n'
    + '- If the student believed something wrong, the answer says what is true and, in a few words, what it is not.\n'
    + '- Use only what the answers say. Where a later answer corrects an earlier one, follow the later one.\n'
    + '- If parts are listed as highlighted, those are what made it click: build the answer on them and keep their wording where it is short.\n'
    + '- Write math as LaTeX between single $ signs, also where the student typed it in words.';

  const hash = s => { let h = 5381; for (let i = 0; i < s.length; i++) h = (h * 33 ^ s.charCodeAt(i)) >>> 0; return h.toString(36); };
  const talk = c => H.turns(c).filter(t => t.text && !t.bad);
  const sign = c => hash(talk(c).map(t => (t.me ? 'q' : 'a') + t.text).join('\n') + '|' + (c.hl || []).map(h => h.q).join('\n'));
  const can = c => talk(c).some(t => !t.me);
  const count = s => String(s).replace(/\$[^$]*\$/g, ' x ').split(/\s+/).filter(Boolean).length;
  const fresh = c => !!(c.gist && c.gist.items && c.gist.items.length && (c.gist.own || c.gist.h === sign(c)));

  function prompt(c, about) {
    const hl = (c.hl || []).map(h => String(h.q || '').trim()).filter(Boolean);
    return ASK + '\n\n' + (c.quote || about ? 'The passage in the notes:\n' + String(c.quote || about).slice(0, 1200) + '\n\n' : '') + 'The conversation:\n'
      + talk(c).map(t => (t.me ? 'Student: ' : 'Answer: ') + t.text).join('\n\n').slice(-14000) + (hl.length ? '\n\nHighlighted by the student:\n' + hl.map(x => '- ' + x).join('\n').slice(0, 3000) : '');
  }
  function parse(text) { // "Q: …" and "A: …" lines → pairs; null when it is not that
    const items = []; let cur = null, at = '';
    for (const line of String(text || '').split('\n')) { const m = line.match(/^\s*(?:[-*]\s*)?\**([QA])\d?\s*:\**\s*(.*)$/);
      if (m) { if (m[1] === 'Q') { cur = { q: m[2], a: '' }; items.push(cur); at = 'q'; } else if (cur) { cur.a = m[2]; at = 'a'; } } else if (cur && line.trim()) cur[at] += (cur[at] ? ' ' : '') + line.trim(); }
    const ok = items.map(x => ({ q: H.normClaude(x.q).trim(), a: H.normClaude(x.a).trim() })).filter(x => x.q && x.a).slice(0, 3); return ok.length ? ok : null;
  }
  const tooLong = L => L.some(x => count(x.q) > MAX_Q || count(x.a) > MAX_A);

  // ---- making one. Resolves to true when the thread was condensed
  const making = new Set(), full = new Map(), edit = {}; let failed = {}; // full: the threads shown whole, id → { T, seen }
  async function make(T, quiet) {
    const c = T.get(); if (!c || making.has(c.id) || H.busy(c) || !can(c)) return false; const id = c.id, h = sign(c); making.add(id); delete failed[id]; if (!quiet) T.paint();
    let items = null, err = null;
    try {
      const sample = await H.getSample(); if (!sample) throw { code: 'not_granted' };
      const msgs = [{ role: 'user', content: prompt(c, T.about ? T.about() : '') }], opt = { modelTier: 'default', cache: false };
      let r = await sample(msgs, opt); if (/^\W*NONE\b/.test(r.text || '')) throw { none: true }; items = parse(r.text);
      if (!items || tooLong(items)) { r = await sample(msgs.concat({ role: 'assistant', content: r.text || '…' }, { role: 'user', content: 'Too long, or not in the form asked for. Give only the Q: and A: lines, with the answer under 20 words.' }), opt); items = parse(r.text) || items; }
      if (!items) throw {};
    } catch (e) { err = e && e.none ? { none: 1, msg: 'There is no answer here to shorten yet.' } : H.errInfo(e); }
    making.delete(id); const now = T.get();
    if (items && now && sign(now) === h) { full.delete(id); await T.finish(x => { x.gist = { items, h }; }); } // (asked on meanwhile: made again when that thread is left)
    else if (err && !quiet) { failed[id] = err; }
    T.paint(); return items ? true : err && err.none ? null : false;
  }

  // ---- after a thread got an answer and is left, it is condensed
  const left = new Map();
  function answered(T) { left.set(T.cid, T); full.set(T.cid, { T }); }
  function sweep() {
    for (const [id, f] of full) { if (H.isOpen(id)) f.seen = 1; else if (f.seen && !left.has(id) && !edit[id] && !H.drafts[id]) { full.delete(id); f.T.paint(); } } // (read whole, then left: short again)
    for (const [id, T] of left) { if (H.isOpen(id)) continue; const c = T.get(); if (c && (H.busy(c) || H.drafts[id])) continue; left.delete(id); full.delete(id); if (c && !fresh(c)) make(T, true); }
  }
  setInterval(() => { if (left.size || full.size) sweep(); }, 700);

  // ---- the card
  const shows = c => fresh(c) && !full.has(c.id);
  const uiKey = c => [full.has(c.id), making.has(c.id), !!edit[c.id], failed[c.id] && failed[c.id].msg].join();
  const btn = (k, label, title) => '<button class="lnk muted" data-c="' + k + '"' + (title ? ' title="' + title + '"' : '') + '>' + label + '</button>';
  function html(c) {
    const n = talk(c).filter(t => !t.me).length, E = edit[c.id];
    if (E) return '<div class="gist">' + E.map((x, i) => '<textarea data-gist="q" data-i="' + i + '" rows="2" aria-label="What was unclear">' + esc(x.q) + '</textarea><textarea data-gist="a" data-i="' + i + '" rows="3" aria-label="The short answer">' + esc(x.a) + '</textarea>').join('') + '<div class="cbtns"><button class="btn" data-c="gcancel">Cancel</button><button class="btn go" data-c="gsave">Save</button></div></div>';
    return '<div class="gist">' + c.gist.items.map(x => '<div class="gq">' + H.inlineHtml(x.q) + '</div><div class="ga">' + H.claudeHtml(x.a) + '</div>').join('') + '</div>'
      + '<div class="cr gfoot">' + btn('gfull', 'Conversation' + (n > 1 ? ' (' + n + ')' : ''), 'Every question and answer, and a follow-up') + '<span class="grow"></span>' + btn('gedit', 'Edit', 'Put it in your own words')
      + (c.resolved ? btn('resolve', 'Reopen') : '<button class="icb" data-c="resolve"' + H.says('Resolve') + '>' + H.icon('done') + '</button>') + '</div>';
  }
  // in the open conversation: back to the short version, or make it
  function bar(c) {
    if (!can(c) || H.busy(c)) return '';
    if (making.has(c.id)) return '<span class="gbar">Condensing…</span>';
    const f = failed[c.id]; return (f ? '<span class="gbar rerr">' + esc(f.msg) + '</span>' : '') + btn('gmake', fresh(c) ? 'Short version' : 'Condense', 'What was unclear, and a very short answer. Words you highlight here count most');
  }
  function act(k, T, el, card) {
    const c = T.get(); if (!c) return false; const id = c.id;
    if (k === 'gfull') { full.set(id, { T }); T.paint(); return true; }
    if (k === 'gmake') { if (fresh(c)) { full.delete(id); left.delete(id); T.paint(); } else { left.delete(id); make(T); } return true; }
    if (k === 'gedit') { edit[id] = c.gist.items.map(x => ({ q: H.showMath(x.q), a: H.showMath(x.a) })); T.paint(); return true; }
    if (k === 'gcancel') { delete edit[id]; T.paint(); return true; }
    if (k === 'gsave') { const L = (edit[id] || []).map(x => ({ q: H.markMath(x.q.trim()), a: H.markMath(x.a.trim()) })).filter(x => x.q || x.a); delete edit[id]; T.edit(x => { if (L.length) x.gist = { items: L, h: sign(x), own: 1 }; else delete x.gist; }); T.paint(); return true; }
    return false;
  }
  document.addEventListener('input', e => { const t = e.target; if (!t.matches || !t.matches('[data-gist]')) return; const card = t.closest('.cmt'), E = card && edit[card.dataset.cid]; if (E && E[+t.dataset.i]) E[+t.dataset.i][t.dataset.gist] = t.value; });

  // ---- every thread of the note at once
  const pending = L => L.filter(([, c]) => can(c) && !fresh(c) && !H.busy(c));
  async function all(L, thread) {
    const P = pending(L); if (!P.length) { toast('Every comment here is already short'); return; } let ok = 0, bad = 0, none = 0; toast('Condensing ' + P.length + ' comment' + (P.length > 1 ? 's' : '') + '…');
    const next = async () => { while (P.length && bad < 3) { const [b, c] = P.shift(); const r = await make(thread(b.id, c.id), true); if (r) ok++; else if (r === null) none++; else bad++; } };
    await Promise.all([next(), next(), next()]); toast(ok + ' comment' + (ok === 1 ? '' : 's') + ' condensed' + (none ? '. ' + none + ' had no answer to shorten' : '') + (bad ? '. ' + (bad + P.length) + ' did not work; try again later' : '') + '. The conversations are still there.');
  }
  const pair = x => '<span class="gq">' + H.inlineHtml(x.q) + '</span><span class="ga">' + H.inlineHtml(x.a) + '</span>';
  const line = c => fresh(c) ? c.gist.items[0] : null; // for the preview at the margin mark and the list of threads
  return { pair, prompt, parse, sign, fresh, shows, html, bar, act, uiKey, answered, all, pending, line, editing: id => !!edit[id] };
};
