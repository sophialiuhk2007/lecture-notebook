/* Recall: a lecture on one short sheet, in the student's own words.
   A sheet is an ordered list of cards: a cue, "my line" (one or two sentences the student writes), at most one key formula, and the
   note block(s) it came from. It is stored as docs/<note>/study/recall, so backups, Drive, duplicate and delete carry it.
     sheet = { v: 1, one, oneSug, cards: [card], gone: { cardId: deletedAt }, at }
     card  = { id, cue, line, sug, f, src: [{ id, h, n, q }], ck: { ok, say, h }, rev: { s: 'got' | 'not', t, n }, t }
   `sug` is wording the student hasn't confirmed: it is drawn faint and never counts as their line. `f` is a formula as an equation
   block stores it. src: the block's id, a hash and the length of its words (did it change?) and its first words (to find it again).
   Everything from js/app.js comes through window.NB. */
(function () {
'use strict';
let N = null; const core = () => window.AnnCore;
const el = () => document.getElementById('recall');
const V = { on: false, doc: null, sheet: null, blocks: [], scope: 'lecture', q: '', only: false, course: [], test: null, picks: {}, edit: null, checking: new Set(), err: {}, wait: Promise.resolve(), stopWatch: null };
const esc = (s) => N.esc(s), J = (x) => JSON.stringify(x);
const plur = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
const isTouch = () => matchMedia('(pointer: coarse)').matches;

// ---------------------------------------------------------------- text helpers (a formula is never cut in two)
const bare = (s) => String(s || '').replace(/@\[[^\]]+\]/g, '').replace(/==(?:\{[a-z]+\})?/g, '').replace(/\?\?/g, '').replace(/\s+/g, ' ').trim();
const wordsOf = (s) => String(s || '').match(/(?:[^\s$]*\$[^$]+\$[^\s$]*)|[^\s]+/g) || [];
function clip(s, n) { const w = wordsOf(s); return w.length > n ? w.slice(0, n).join(' ').replace(/[,;:.]$/, '') + '…' : w.join(' '); }
function sentences(s) {
  const keep = []; const t = String(s || '').replace(/\$[^$]+\$/g, m => { keep.push(m); return '\uE010' + (keep.length - 1) + '\uE011'; });
  return t.split(/(?<=[.!?])\s+(?=[^a-z])|\n+/).map(x => x.replace(/\uE010(\d+)\uE011/g, (m, i) => keep[+i]).trim()).filter(Boolean);
}
const same = (a, b) => J(a) === J(b);

// ---------------------------------------------------------------- the source blocks
const wordsIn = (b) => N.plain(bare([b.title, b.text, b.rows ? b.rows.flat().join(' ') : '', b.img && b.img.cap].filter(Boolean).join(' ')));
function srcOf(b) { const p = wordsIn(b); return { id: b.id, h: N.hash(p), n: p.length, q: p.slice(0, 60) }; }
// → { b, state: 'ok' | 'changed' | 'gone' }. Paragraphs are joined together when a note is opened, so a paragraph is also looked up by its words.
function findSrc(s) {
  const eq = (p, at) => !s.h || N.hash(p.slice(at, at + s.n)) === s.h;
  const b = V.blocks.find(x => x.id === s.id);
  if (b) { const p = wordsIn(b); return { b, state: !s.h || N.hash(p) === s.h || (b.type === 'p' && eq(p, 0)) ? 'ok' : 'changed' }; }
  if ((s.q || '').length >= 12) for (const x of V.blocks) { const p = wordsIn(x), i = p.indexOf(s.q); if (i >= 0) return { b: x, state: eq(p, i) ? 'ok' : 'changed' }; }
  return { b: null, state: 'gone' };
}

// ---------------------------------------------------------------- formulas
const REL = /[=<>~∼≤≥→≈∝∈]|\\(?:le|ge|leq|geq|to|sim|approx|propto|in|iff|equiv|Rightarrow|xrightarrow|rightarrow|Leftrightarrow)\b|->/;
function formulas(b) {
  if (b.type === 'math') return b.text ? [b.text] : [];
  const K = core(), f = (t) => K.collectInline(b.text || '', t).map(n => n.src && n.src.startsWith(K.TY) ? n.src : n.v).filter(x => String(x || '').trim());
  try { return f('dmath').concat(f('math')); } catch (e) { return []; }
}
const noStop = (f) => String(f || '').replace(/([^\\])\s*[.,;]\s*$/, '$1'); // the full stop of the sentence it stood in
function keyFormula(b, next) { return noStop(pickFormula(b, next)); }
function pickFormula(b, next) {
  if (b.type === 'math') return b.text || '';
  const K = core(); let d = []; try { d = K.collectInline(b.text || '', 'dmath'); } catch (e) {}
  if (d.length) return formulas(b)[0];
  if (next && next.type === 'math' && next.text && /[:,]\s*$/.test(b.text || '')) return next.text;
  const L = formulas(b).filter(x => REL.test(x) && x.length >= 6 && x.length < 180).sort((x, y) => y.length - x.length);
  return L[0] || '';
}
// a formula Claude wrote: no $ or \[ \] around it, and only if it can be typeset
function cleanTex(t) { t = String(t || '').trim().replace(/^(\$\$?|\\\[|\\\()\s*|\s*(\$\$?|\\\]|\\\))$/g, '').trim(); t = noStop(t); return t && N.eqOk(N.eqTex(t)) ? t : ''; }

// ---------------------------------------------------------------- what the notes themselves suggest (no AI)
const RESULT = { def: 3, thm: 3, prop: 2.6, lem: 2, cor: 2.2, conj: 2, claim: 2 };
function cueOf(b, head) {
  if (b.type === 'box' || b.title) {
    if (b.title) return bare(b.title);
    if (b.kind === 'def') { try { const K = core(); const n = K.collectInline(b.text || '', 'b').concat(K.collectInline(b.text || '', 'i'))[0]; const t = n && K.inlText(n.v).trim(); if (t && t.length < 60) return t; } catch (e) {} }
  }
  if (/^h[123]$/.test(b.type)) return bare(b.text);
  if (b.type === 'math' || b.type === 'image' || b.type === 'ink') return bare((b.img && b.img.cap) || (b.ink && b.ink.cap) || '') || head || 'Key formula';
  return clip(bare(b.text).replace(/^[-•]\s*/, '').replace(/(\$[^$]+\$)|[*_]/g, '$1'), 7) || head || 'Card';
}
function candidates(blocks, sheet) {
  const have = new Set(); for (const c of (sheet && sheet.cards) || []) for (const s of c.src || []) have.add(s.id);
  const out = []; const heads = []; let head = null, usedEq = null, loose = 0;
  const add = (b, score, o) => { if (head) head.n++; if (have.has(b.id)) return; out.push(Object.assign({ at: blocks.indexOf(b), score, cue: '', f: '', sug: '', src: [srcOf(b)], kind: '', rev: b.rev }, o)); };
  blocks.forEach((b, i) => {
    const next = blocks[i + 1], K = N.KINDS[b.kind] || {};
    if (/^h[123]$/.test(b.type)) { head = { b, i, n: 0, text: bare(b.text) }; heads.push(head); return; }
    if ((b.aside && b.aside.by === 'claude') || (b.type === 'box' && (b.kind === 'outline' || b.kind === 'sum' || b.kind === 'ask')) || b.type === 'page') return;
    const star = !!(b.marks && b.marks.star), h = head ? head.text : '';
    let hl = []; try { hl = b.type === 'p' || b.type === 'box' ? core().collectInline(b.text || '', 'hl') : []; } catch (e) {}
    if (b.type === 'box' && RESULT[b.kind]) { const f = keyFormula(b, next); if (next && f && f === noStop(next.text)) usedEq = next.id; add(b, RESULT[b.kind] + (star ? 2 : 0) + (hl.length ? 0.5 : 0), { cue: cueOf(b, h), f, kind: K.label }); }
    else if (star) add(b, 4, { cue: cueOf(b, h), f: keyFormula(b, next), kind: '★ ' + (K.label || 'Starred') });
    else if (hl.length) hl.slice(0, 2).forEach(n => { const t = core().inlText(n.v).trim(); if (t.length < 4) return; const short = wordsOf(t).length <= 5; add(b, 2.5, { cue: short ? t : h || clip(t, 6), sug: short ? '' : t, f: '', kind: 'Highlighted' }); });
    else if (b.type === 'box' && b.kind === 'warn') add(b, 1.5, { cue: bare(b.title) || 'Watch out: ' + clip(bare(b.text), 5), kind: K.label });
    else if (b.type === 'math' && b.id !== usedEq && b.text) { // the first one stands for its section; a later one is named by the words before it, and not ticked
      const n = head ? head.eq = (head.eq || 0) + 1 : ++loose, p = blocks[i - 1], w = n > 1 && p && p.type === 'p' ? wordsOf((sentences(bare(p.text)).pop() || '').replace(/(\$[^$]+\$)|[*_]/g, '$1').replace(/[\s:;,.]+$/, '')) : [];
      add(b, 1, { cue: n < 2 ? h || 'Key formula' : w.length > 2 ? (w.length > 9 ? '… ' : '') + w.slice(-9).join(' ') : (h || 'Key formula') + ' (' + n + ')', f: noStop(b.text), kind: 'Equation', again: n > 1 }); }
  });
  for (const h of heads) if (!h.n && !have.has(h.b.id) && h.text && blocks[h.i + 1] && !/^h[123]$/.test(blocks[h.i + 1].type)) out.push({ at: h.i, score: 1.2, cue: h.text, f: '', sug: '', src: [srcOf(h.b)], kind: 'Section' });
  out.sort((a, b) => a.at - b.at);
  const rank = out.slice().sort((a, b) => b.score - a.score); const strong = rank.filter(x => x.score >= 2).length;
  const on = new Set(rank.filter(x => !x.again).slice(0, strong >= 3 ? Math.min(9, strong) : 5));
  return out.map(x => Object.assign(x, { on: on.has(x) }));
}
function newCard(o) { const c = { id: N.uid('r'), cue: '', line: '', f: '', src: [], t: N.now() }; for (const k of ['id', 'cue', 'line', 'sug', 'f', 'src', 'ck', 'rev']) if (o && o[k]) c[k] = o[k]; return c; }
const revOf = (r) => r && r.s ? { s: r.s === 'got' ? 'got' : 'not', t: r.t, n: r.s === 'got' ? 1 : 0 } : undefined; // from the flashcards that came before Recall

// ---------------------------------------------------------------- storage
const blank = () => ({ v: 1, one: '', cards: [] });
// a spine (and the explain-it-back answers) made before Recall → a sheet. The student's own answers become their lines; Claude's sentences
// only suggest one. Card ids are fixed, so this gives the same sheet every time until something in it is changed and saved.
function fromSpine(sp, ans) {
  const s = blank(); ans = ans || {}; if (!sp || !Array.isArray(sp.claims)) return s;
  const real = (fn) => { core().setRealTex(true); try { return fn(); } catch (e) { return ''; } finally { core().setRealTex(false); } };
  const mk = (id, cue, sug, math, refs) => {
    const c = { id: 'rs' + id, cue, line: '', f: '', src: (refs || []).slice(0, 3).map(r => ({ id: r })), t: sp.at || '' };
    if (sug) c.sug = N.normClaude(sug);
    if (math) c.f = cleanTex(real(() => { const m = N.normClaude(math); const n = core().collectInline(m, 'dmath')[0] || core().collectInline(m, 'math').find(x => REL.test(x.v)); return n ? n.v : ''; }));
    const L = ans[id] || [], last = L[L.length - 1];
    if (last && last.a) { c.line = last.a; c.t = last.at || c.t; const say = last.missing || last.nudge || ''; if (last.v === 'right' || say) c.ck = { ok: last.v === 'right', say: last.v === 'right' ? '' : say, h: N.hash(last.a) }; }
    return c;
  };
  s.oneSug = N.normClaude(sp.lede || sp.remember || ''); s.at = sp.at || '';
  s.cards = sp.claims.map(c => mk(c.id, c.title, sentences((c.plain || []).join(' ')).slice(0, 2).join(' '), c.math, c.refs));
  if (sp.core && sp.core.q) s.cards.push(mk('core', sp.core.q, sp.core.ref, '', []));
  return s;
}
async function load(docId) {
  const r = await N.study.get(docId, 'recall'); if (r && Array.isArray(r.cards)) return r;
  const sp = await N.study.get(docId, 'spine'); return sp ? fromSpine(sp, await N.study.get(docId, 'explain')) : blank();
}
// edit = the student changed the sheet (the note counts as edited); reviews don't move a note in the list
function save(docId, sheet, edit) { sheet.at = N.now(); N.study.put(docId, 'recall', sheet); if (edit) N.touchDoc(docId); }
// put a whole earlier/later sheet back (undo, redo), keeping what was reviewed since
function putSheet(docId, snap) {
  const s = N.clone(snap); const cur = V.doc === docId ? V.sheet : null;
  if (cur) for (const c of s.cards) { const x = cur.cards.find(y => y.id === c.id); if (x && x.rev && (!c.rev || x.rev.t > c.rev.t)) c.rev = x.rev; }
  save(docId, s, true); if (V.doc === docId) { V.edit = null; V.sheet = s; draw(); }
}
function record(docId, label, before, after) { if (docId === N.state.docId) N.pushUndo(label, dir => putSheet(docId, dir < 0 ? before : after)); }
// every change to the open sheet goes through here: saved, undoable, redrawn
function change(label, fn) {
  endEdit(); const before = N.clone(V.sheet); fn(V.sheet); if (same(before, N.clone(V.sheet))) return false;
  save(V.doc, V.sheet, true); record(V.doc, label, before, N.clone(V.sheet)); draw(); return true;
}
// the same for any note, open in Recall or not; one at a time, so two quick additions both arrive
function mutate(docId, label, fn) {
  return (V.wait = V.wait.catch(() => {}).then(async () => {
    if (V.on && V.doc === docId && V.sheet && V.scope === 'lecture') { let r; change(label, s => { r = fn(s); }); return r; }
    const s = await load(docId), before = N.clone(s); const r = fn(s); save(docId, s, true); record(docId, label, before, N.clone(s)); if (V.doc === docId) V.sheet = s; return r;
  }));
}
function drop(s, id) { s.cards = s.cards.filter(c => c.id !== id); s.gone = Object.assign({}, s.gone, { [id]: N.now() }); }
// two copies of a sheet (two devices): card by card, the later edit and the later review win; a deleted card stays deleted unless edited after
function merge(a, b) {
  if (!a || !b) return a || b; if (same(a, b)) return a;
  const [hi, lo] = (b.at || '') > (a.at || '') ? [b, a] : [a, b]; const gone = Object.assign({}, lo.gone); for (const [k, t] of Object.entries(hi.gone || {})) if (!(gone[k] > t)) gone[k] = t;
  const out = JSON.parse(J(hi)); const L = new Map(lo.cards.map(c => [c.id, c]));
  out.cards = out.cards.map(c => { const o = L.get(c.id); if (!o) return c; const w = JSON.parse(J((o.t || '') > (c.t || '') ? o : c)); const rv = [c.rev, o.rev].filter(Boolean).sort((x, y) => (y.t || '').localeCompare(x.t || ''))[0]; if (rv) w.rev = rv; return w; });
  lo.cards.forEach((c, i) => { if (out.cards.some(x => x.id === c.id)) return; const prev = lo.cards.slice(0, i).reverse().find(x => out.cards.some(y => y.id === x.id)); out.cards.splice(prev ? out.cards.findIndex(y => y.id === prev.id) + 1 : 0, 0, JSON.parse(J(c))); });
  out.cards = out.cards.filter(c => !(gone[c.id] && gone[c.id] >= (c.t || '')));
  if (!out.one && lo.one) out.one = lo.one; if (Object.keys(gone).length) out.gone = gone;
  return out;
}

// ---------------------------------------------------------------- drawing
const text = (src, away) => N.textHtml(away ? String(src || '').replace(/@\[[^\]]+\]/g, '') : src);
const CUE = (c, away) => c.cue ? N.inlineHtml(away ? bare(c.cue) : c.cue) : '';
const eq = (f) => { try { return N.eqHtml(f); } catch (e) { return esc(f); } };
const ckOf = (c) => c.ck && c.line && c.ck.h === N.hash(c.line) ? c.ck : null;
const notYet = (c) => !!(c.rev && c.rev.s === 'not');
// ---------------------------------------------------------------- when a card comes back: "not yet" tomorrow, "knew it" later each time
// Worked out from rev ({ s, t, n }), so nothing new is stored. Local calendar days, so a card tested in the evening is back the next morning.
const GAPS = [1, 3, 7, 14, 30, 60];
const day0 = (d, add) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + (add || 0));
function dueDate(rev) { if (!rev) return null; const t = new Date(rev.t); if (isNaN(t)) return day0(new Date()); return day0(t, rev.s === 'got' ? GAPS[Math.min(Math.max(+rev.n || 1, 1), GAPS.length) - 1] : 1); }
function daysTo(rev, at) { const d = dueDate(rev); return d ? Math.round((d - day0(at || new Date())) / 864e5) : null; } // rounded: a day can have 23 or 25 hours
const isDue = (c) => !!c.rev && daysTo(c.rev) <= 0; // a card never tested is new, not due
function whenIs(rev, at) { const now = at || new Date(), n = daysTo(rev, now), d = dueDate(rev); return n <= 0 ? 'today' : n === 1 ? 'tomorrow' : n <= 7 ? 'in ' + n + ' days' : d.toLocaleDateString('en-US', Object.assign({ month: 'short', day: 'numeric' }, d.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' })); }
const nextHtml = (c) => c.rev ? '<span class="rc-next">next: ' + whenIs(c.rev) + '</span>' : '';
const card = (id) => V.sheet && V.sheet.cards.find(c => c.id === id);
// Theorem 2, Equation (1)…; '' for plain text
function labelOf(b) { const n = (N.state.nums || {})[b.id]; if (!n || !n.label || !/^(box|math|image|ink|h[123])$/.test(b.type)) return ''; return b.type === 'math' ? 'Equation ' + n.label : n.label.replace(/ \(.*\)$/, ''); }
function srcHtml(c) {
  const L = (c.src || []).map(findSrc); if (!L.length) return '';
  const ok = L.filter(x => x.b), seen = new Set();
  const links = ok.filter(x => !seen.has(x.b.id) && seen.add(x.b.id)).slice(0, 3).map(x => { const lab = labelOf(x.b) || 'Notes'; return '<a class="rc-src" data-src="' + esc(x.b.id) + '" href="#b-' + esc(x.b.id) + '" title="Open it in the notes">' + esc(lab) + '</a>'; }).join(' ');
  const mark = L.some(x => x.state === 'gone') ? 'gone' : L.some(x => x.state === 'changed') ? 'changed' : '';
  return links + (mark ? ' <button class="rc-mark" data-a="srcmenu" title="' + (mark === 'gone' ? 'The part of the notes this card came from was deleted' : 'The notes changed since you wrote this card') + '">' + (mark === 'gone' ? 'not in notes' : 'note changed') + '</button>' : '');
}
function lineHtml(c, away) {
  if (c.line) return '<div class="rc-line view" data-f="line" tabindex="0">' + text(c.line, away) + '</div>';
  if (c.sug) return '<div class="rc-line view sug" data-f="line" tabindex="0" title="Suggested wording, not yours yet">' + text(c.sug, away) + '</div>' + (away ? '' : '<div class="rc-act"><button class="lnk" data-a="use" title="Use this wording">Use</button><button class="lnk muted" data-a="own" title="Write my own">Write</button></div>');
  return away ? '' : '<div class="rc-line view none" data-f="line" tabindex="0">In your own words…</div>';
}
function ckHtml(c) {
  if (V.checking.has(c.id)) return '<div class="rc-ck">Checking…</div>'; if (V.err[c.id]) return '<div class="rc-ck fix">' + esc(V.err[c.id]) + '</div>';
  const k = ckOf(c); if (!k) return '';
  return k.ok ? '<div class="rc-ck ok"><b>Right.</b> ' + (k.say ? N.claudeHtml(k.say) : '') + '</div>' : '<div class="rc-ck fix"><b>Fix:</b> ' + N.claudeHtml(k.say) + '</div>';
}
function cardHtml(c) {
  const src = srcHtml(c);
  return '<li class="rc" data-c="' + esc(c.id) + '"><button class="rc-grip" data-grip="1" title="Drag to reorder" aria-label="Move this card"><svg viewBox="0 0 16 16" fill="currentColor"><circle cx="6" cy="3.5" r="1.2"/><circle cx="10" cy="3.5" r="1.2"/><circle cx="6" cy="8" r="1.2"/><circle cx="10" cy="8" r="1.2"/><circle cx="6" cy="12.5" r="1.2"/><circle cx="10" cy="12.5" r="1.2"/></svg></button>' +
    '<div class="rc-l"><div class="rc-cue view" data-f="cue" tabindex="0">' + (CUE(c) || '<span class="none">Cue</span>') + '</div>' + (src || c.rev ? '<div class="rc-meta">' + src + (notYet(c) ? '<span class="rc-not">Not yet</span>' : '') + nextHtml(c) + '</div>' : '') + '</div>' +
    '<div class="rc-r">' + lineHtml(c) + (c.f ? '<div class="rc-f" data-f="f" tabindex="0">' + eq(c.f) + '</div>' : '') + ckHtml(c) + '</div>' +
    '<button class="rc-more" data-a="menu" aria-label="Card options" title="Card options">⋯</button></li>';
}
function countLine(cards) { const w = cards.filter(c => !c.line).length; return plur(cards.length, 'card') + (w ? ' · ' + w + ' to write' : ''); }
function barHtml() {
  const m = N.state.docs.get(V.doc) || {}, many = m.course && N.courseDocs(m.course).filter(d => d.kind !== 'ink').length > 1; const co = V.scope === 'course';
  const cards = co ? V.course.flatMap(x => x.sheet.cards) : V.sheet.cards, due = cards.filter(isDue).length;
  return '<div class="rv-bar">' + (many ? '<div class="rv-scope" role="group" aria-label="Which cards"><button data-a="lecture" aria-pressed="' + !co + '">This lecture</button><button data-a="course" aria-pressed="' + co + '">All of ' + esc(m.course) + '</button></div>' : '') +
    '<span class="rv-n">' + (cards.length ? countLine(cards) : '') + '</span><span class="grow"></span>' + (due ? '<button class="lnk rv-due" data-a="due" title="Test just these">' + due + ' to review today</button>' : '') +
    (cards.length ? '<button class="btn go" data-a="test">Test me</button><button class="ib" data-a="more" aria-label="Print, copy and more" title="Print, copy and more">⋯</button>' : '') + '</div>';
}
function oneHtml(s, away) {
  if (away && !s.one) return '';
  return '<div class="rv-one"><div class="view' + (s.one ? '' : s.oneSug ? ' sug' : ' none') + '" data-f="one" tabindex="0" title="This lecture in one sentence">' + (s.one ? N.inlineHtml(s.one) : s.oneSug ? N.inlineHtml(s.oneSug) : 'What was it about?') + '</div>' + (!s.one && s.oneSug ? '<div class="rc-act"><button class="lnk" data-a="useone" title="Use this wording">Use</button></div>' : '') + '</div>';
}
function pickHtml() {
  const p = V.picks[V.doc]; const has = V.sheet.cards.length;
  if (p.busy) return '<div class="rv-pick busy" role="status"><span class="spin" aria-hidden="true"></span><span>Claude is reading the lecture…</span><span class="hint rv-prog">' + (p.n ? plur(p.n, 'card') + ' so far' : '') + '</span><span class="grow"></span><button class="btn" data-a="stop">Stop</button></div>';
  const on = p.items.filter(x => x.on).length;
  const err = p.err ? '<p class="rv-err" role="alert">' + esc(p.err) + '</p>' : '';
  if (!p.items.length) return '<div class="rv-pick"><p>' + (has ? 'Everything in these notes that stands out already has a card.' : 'Nothing in these notes stands out yet. Headings, definitions, theorems, starred blocks and highlights become suggestions here.') + '</p>' + err + '<div class="rv-act">' + (has ? '<button class="btn" data-a="nopick">Close</button>' : '<button class="btn go" data-a="add">Add a card</button>') + '<button class="btn" data-a="suggest">✦ Suggest with Claude</button></div></div>';
  return '<div class="rv-pick"><p>' + (p.from === 'ai' ? 'Claude picked these. Keep the ones that matter; you write the lines.' : has ? 'Also in your notes:' : 'Pick what you want to remember from this lecture. Then write one line for each, in your own words.') + '</p><ul>' +
    p.items.map((x, i) => '<li><label><input type="checkbox" data-pick="' + i + '"' + (x.on ? ' checked' : '') + '><span class="pk-c">' + (N.inlineHtml(x.cue) || 'Card') + '</span><span class="pk-k">' + esc(x.kind || '') + '</span>' + (x.f ? '<span class="pk-f">' + eq(x.f) + '</span>' : '') + '</label></li>').join('') + '</ul>' + err +
    '<div class="rv-act"><button class="btn go" data-a="addpicked"' + (on ? '' : ' disabled') + '>Add ' + plur(on, 'card') + '</button>' + (p.from === 'ai' ? '<button class="btn" data-a="fromnotes">Pick from my notes instead</button>' : '<button class="btn" data-a="suggest">✦ Suggest with Claude</button>') + (has ? '<button class="btn" data-a="nopick">Cancel</button>' : '<button class="lnk" data-a="add">Add a card myself</button>') + '</div></div>';
}
function sheetHtml() {
  const s = V.sheet, p = V.picks[V.doc];
  if (!s.cards.length) return barHtml() + pickHtml();
  return barHtml() + oneHtml(s) + '<ol class="rcs">' + s.cards.map(cardHtml).join('') + '</ol>' + (p ? pickHtml() : '<div class="rv-add"><button class="lnk" data-a="add">+ Add a card</button><button class="lnk muted" data-a="fromnotes">Add from my notes</button><button class="lnk muted" data-a="suggest">✦ Suggest more with Claude</button></div>');
}
const readCard = (c, d) => '<li class="rc ro" data-c="' + esc(c.id) + '" data-d="' + esc(d) + '"><div class="rc-l"><button class="rc-cue view" data-a="goto" title="Open this card in its lecture">' + (CUE(c, true) || 'Card') + '</button>' + (c.rev ? '<div class="rc-meta">' + (notYet(c) ? '<span class="rc-not">Not yet</span>' : '') + nextHtml(c) + '</div>' : '') + '</div><div class="rc-r">' + lineHtml(c, true) + (c.f ? '<div class="rc-f">' + eq(c.f) + '</div>' : '') + '</div></li>';
function courseList() {
  const q = V.q.trim().toLowerCase(); const hit = (x, c) => (!V.only || notYet(c)) && (!q || (x.meta.title + ' ' + N.plain(c.cue + ' ' + c.line + ' ' + (c.line ? '' : c.sug || '') + ' ' + c.f)).toLowerCase().includes(q));
  const L = V.course.map(x => ({ x, cards: x.sheet.cards.filter(c => hit(x, c)) })).filter(y => y.cards.length);
  const none = V.course.filter(x => !x.sheet.cards.length);
  return (L.map(({ x, cards }) => '<section class="rv-lec"><h2><button data-a="open" data-d="' + esc(x.meta.id) + '" title="Open this lecture’s sheet">' + esc(x.meta.title || 'Untitled') + '</button></h2>' + (x.sheet.one && !q && !V.only ? '<p class="rv-sum view">' + N.inlineHtml(bare(x.sheet.one)) + '</p>' : '') + '<ol class="rcs">' + cards.map(c => readCard(c, x.meta.id)).join('') + '</ol></section>').join('') ||
    '<p class="rv-nil">' + (V.only && !q ? 'No card is marked “not yet”.' : q ? 'No card matches.' : 'No lecture in this course has a Recall sheet yet.') + '</p>') +
    (none.length && !q && !V.only ? '<p class="rv-none">No sheet yet: ' + none.map(x => '<button class="lnk muted" data-a="open" data-d="' + esc(x.meta.id) + '">' + esc(x.meta.title || 'Untitled') + '</button>').join(', ') + '</p>' : '');
}
function courseHtml() {
  return barHtml() + '<h1 class="rv-title">' + esc((N.state.docs.get(V.doc) || {}).course || '') + '</h1><div class="rv-find"><input type="search" id="rvq" placeholder="Search this course’s cards" aria-label="Search cards" value="' + esc(V.q) + '"><label><input type="checkbox" id="rvonly"' + (V.only ? ' checked' : '') + '> Only “not yet”</label></div><div id="rvlist">' + courseList() + '</div>';
}
// a formula wider than its column: smaller, down to 70%, and past that it scrolls, with its cut side faded. Before the page is painted, so nothing jumps.
const FIT = 0.7, PRINT_W = 325; // px: a column of the printed sheet on the narrower paper (A4)
function fit() {
  const h = el(); if (!h || h.hidden) return; const L = [...h.querySelectorAll('.rc-f:not(.ed)')]; if (!L.length) return;
  L.forEach(x => { x.style.cssText = ''; x.classList.remove('wide', 'end'); });
  const M = L.map(x => ({ x, cw: x.clientWidth, sw: x.scrollWidth, fs: parseFloat(getComputedStyle(x).fontSize) })).filter(m => m.cw);
  M.forEach(m => { const pf = PRINT_W * m.fs / m.sw; if (m.sw > m.cw || m.sw > PRINT_W) m.x.style.setProperty('--pf', Math.min(pf, 11.33).toFixed(2) + 'px'); if (m.sw > m.cw) m.x.style.fontSize = (m.fs * Math.max(FIT, m.cw / m.sw * 0.985)).toFixed(2) + 'px'; });
  M.filter(m => m.sw > m.cw).map(m => [m.x, m.x.scrollWidth > m.cw + 1]).forEach(([x, w]) => { x.classList.toggle('wide', w); if (w) { x.tabIndex = 0; atEnd(x); } });
}
const atEnd = (x) => x.classList.toggle('end', x.scrollLeft + x.clientWidth >= x.scrollWidth - 2);
function list() { document.getElementById('rvlist').innerHTML = courseList(); fit(); }
function draw() {
  const h = el(); if (!h || !V.on || !V.sheet) return;
  if (!V.sheet.cards.length && V.scope === 'lecture' && !V.picks[V.doc]) V.picks[V.doc] = { from: 'notes', items: candidates(V.blocks, V.sheet) };
  h.style.minHeight = ''; h.className = V.test ? 'testing' : ''; h.innerHTML = V.test ? testHtml() : V.scope === 'course' ? courseHtml() : sheetHtml(); fit(); V.day = +day0(new Date());
}
function redrawCard(id) { const li = el() && el().querySelector('.rc[data-c="' + CSS.escape(id) + '"]'), c = card(id); if (!li || !c || V.test) return draw(); const t = document.createElement('ol'); t.innerHTML = cardHtml(c); li.replaceWith(t.firstChild); fit(); const n = el().querySelector('.rv-n'); if (n) n.textContent = countLine(V.sheet.cards); }

// ---------------------------------------------------------------- editing in place, with the notes' own editor (math as you type)
const PH = { cue: 'A question or a name', line: 'In your own words, one or two sentences', f: 'The one formula to know', one: 'What was it about?' };
function startEdit(id, f, pt) {
  // the card before this one gets shorter when it closes: this one stays where it was pressed, also at the end of the sheet
  const box = () => { const x = el() && el().querySelector(f === 'one' ? '.rv-one' : '.rc[data-c="' + CSS.escape(id) + '"]'); return x ? x.getBoundingClientRect().top : null; }, y0 = V.edit && el() ? box() : null, h0 = y0 == null ? 0 : el().offsetHeight;
  endEdit(); if (y0 != null) { el().style.minHeight = h0 + 'px'; const y1 = box(); if (y1 != null) document.getElementById('scroll').scrollTop += y1 - y0; }
  if (V.test || V.scope !== 'lecture') return; const c = f === 'one' ? null : card(id); if (f !== 'one' && !c) return;
  const root = f === 'one' ? el().querySelector('.rv-one') : el().querySelector('.rc[data-c="' + CSS.escape(id) + '"]');
  let cell = root && root.querySelector('[data-f="' + f + '"]'); if (f === 'f' && root && !cell) { cell = document.createElement('div'); cell.className = 'rc-f'; cell.dataset.f = 'f'; root.querySelector('.rc-line').after(cell); } if (!cell) return;
  root.style.minHeight = root.offsetHeight + 'px'; // what is under it stays where it is
  const src = f === 'one' ? V.sheet.one : f === 'f' ? N.eqToText(c.f) : c[f]; const faint = f === 'line' && c.sug && !c.line ? c.sug : f === 'one' && !V.sheet.one ? V.sheet.oneSug : '';
  const d = document.createElement('div'); d.className = 'rt'; d.contentEditable = 'true'; d.spellcheck = f !== 'f'; d.dataset.ph = PH[f]; d.setAttribute('role', 'textbox'); d.setAttribute('aria-label', f === 'one' ? 'This lecture in one sentence' : f === 'f' ? 'Formula' : f === 'cue' ? 'Cue' : 'My line');
  d.innerHTML = N.RT.html(src || ''); cell.innerHTML = ''; cell.style.cssText = ''; cell.className = cell.className.replace(/\b(sug|none|wide|end)\b/g, '') + ' ed'; cell.removeAttribute('tabindex'); cell.append(d); N.RT.attach(d);
  root.classList.add('editing'); root.querySelectorAll('.rc-act').forEach(x => x.remove());
  if (f === 'line' || f === 'one') { const a = document.createElement('div'); a.className = 'rc-act'; a.innerHTML = (faint ? '<div class="view sug">' + (f === 'one' ? N.inlineHtml(faint) : text(faint)) + '</div>' : '') + (f === 'line' ? '<button class="lnk" data-a="check">Check my line</button>' : '') + '<span class="hint">Enter for the next card</span>'; if (f === 'one') a.querySelector('.hint').remove(); if (a.firstChild) cell.append(a); }
  V.edit = { id, f, d, cell, before: N.clone(V.sheet) };
  d.focus({ preventScroll: true }); N.setField(d); d.addEventListener('input', () => { clearTimeout(V.edit && V.edit.t); if (V.edit) V.edit.t = setTimeout(() => { if (V.edit && V.edit.d === d) { V.edit.t = 0; take(); save(V.doc, V.sheet, true); } }, 300); });
  const r = pt && document.caretRangeFromPoint ? document.caretRangeFromPoint(pt.x, pt.y) : null;
  if (r && d.contains(r.startContainer) && !(r.startContainer.parentElement && r.startContainer.parentElement.closest('.matom'))) { const s = getSelection(); s.removeAllRanges(); s.addRange(r); } else d.setSelectionRange(d.value.length, d.value.length);
  if (!pt || isTouch()) root.scrollIntoView({ block: 'nearest' });
}
function take() { // what is typed → the sheet
  const E = V.edit; if (!E) return; const v = E.d.value.replace(/[\u200b\uFEFF]/g, '').trim();
  if (E.f === 'one') { V.sheet.one = v; return; } const c = card(E.id); if (!c) return;
  const nv = E.f === 'f' ? (v ? (v === N.eqToText(c.f) ? c.f : N.textToEq(v)) : '') : v; if ((c[E.f] || '') === nv) return;
  c[E.f] = nv; c.t = N.now(); if (E.f === 'line') delete V.err[c.id];
}
function endEdit() {
  const E = V.edit; if (!E) return; clearTimeout(E.t); N.RT.closeAllSrc(E.cell, null); take(); V.edit = null; N.setField(null);
  if (!same(E.before, N.clone(V.sheet))) { save(V.doc, V.sheet, true); if (!same(strip(E.before), strip(V.sheet))) record(V.doc, E.f === 'cue' ? 'edit cue' : E.f === 'f' ? 'edit formula' : 'edit line', E.before, N.clone(V.sheet)); }
  if (V.on && E.cell.isConnected) { if (E.f === 'one') draw(); else redrawCard(E.id); }
}
const strip = (s) => { const x = N.clone(s); delete x.at; return x; };
function nextAfter(E) { // Enter: cue → its line → the next card that still needs a line
  if (E.f === 'one') { const c = V.sheet.cards.find(x => !x.line); return c ? [c.id, 'line'] : null; }
  if (E.f !== 'line') return [E.id, 'line'];
  const i = V.sheet.cards.findIndex(c => c.id === E.id); const c = V.sheet.cards.slice(i + 1).find(x => !x.line); return c ? [c.id, 'line'] : null;
}
function addCard(at, o, focus) {
  const c = newCard(o); change('add card', s => { s.cards.splice(at == null ? s.cards.length : at, 0, c); if (!s.one) s.one = ''; });
  if (focus !== false) startEdit(c.id, c.cue ? 'line' : 'cue'); return c.id;
}

// ---------------------------------------------------------------- the actions
function cardMenu(id, a) {
  const c = card(id), i = V.sheet.cards.indexOf(c), n = V.sheet.cards.length; if (!c) return;
  const items = [];
  if (c.line) items.push({ html: 'Check my line<small>right, or the one thing to fix</small>', fn: () => check(id) });
  const fs = [...new Set((c.src || []).map(findSrc).filter(x => x.b).flatMap(x => { const k = V.blocks.indexOf(x.b), nx = V.blocks[k + 1]; return formulas(x.b).concat(nx && nx.type === 'math' ? formulas(nx) : []); }))].filter(f => f !== c.f && f.length > 3).slice(0, 8);
  if (fs.length) items.push({ html: (c.f ? 'Change' : 'Add') + ' the formula…<small>from the notes</small>', fn: () => { const m = N.openMenu(a, fs.map(f => ({ html: '<span class="rv-mf">' + N.inlineHtml('$' + (f.startsWith(core().TY) ? f : N.eqTex(f)) + '$') + '</span>', fn: () => change('formula', () => { c.f = f; c.t = N.now(); }) })).concat([{ html: 'Type one', fn: () => startEdit(id, 'f') }])); if (m) m.classList.add('rv-fmenu'); } });
  else items.push({ html: (c.f ? 'Edit' : 'Add') + ' the formula', fn: () => startEdit(id, 'f') });
  if (c.f) items.push({ html: 'Remove the formula', fn: () => change('remove formula', () => { c.f = ''; c.t = N.now(); }) });
  if (notYet(c)) items.push({ html: 'I know this now', fn: () => { mark(V.doc, id, 'got'); draw(); } });
  items.push({ sep: 1 });
  if (i > 0) items.push({ html: 'Merge into the card above', fn: () => join(i - 1) });
  if (i < n - 1) items.push({ html: 'Merge with the card below', fn: () => join(i) });
  items.push({ html: 'Split in two', fn: () => split(id) });
  if (i > 0) items.push({ html: 'Move up<small>' + '⌥↑</small>', fn: () => move(id, -1) }); if (i < n - 1) items.push({ html: 'Move down<small>⌥↓</small>', fn: () => move(id, 1) });
  items.push({ html: 'Add a card below', fn: () => addCard(i + 1) }, { sep: 1 }, { html: '<span style="color:var(--k-warn)">Delete</span>', fn: () => { change('delete card', s => drop(s, id)); N.toast('Card deleted', 'Undo', N.undo); } });
  N.openMenu(a, items);
}
function move(id, dir) { change('move card', s => { const i = s.cards.findIndex(c => c.id === id), j = i + dir; if (i < 0 || j < 0 || j >= s.cards.length) return; const [c] = s.cards.splice(i, 1); s.cards.splice(j, 0, c); }); const x = el().querySelector('.rc[data-c="' + CSS.escape(id) + '"] .rc-cue'); if (x) x.focus(); }
function join(i) {
  change('merge cards', s => {
    const a = s.cards[i], b = s.cards[i + 1]; if (!a || !b) return; const glue = (x, y) => !y || x === y ? x || '' : !x ? y : x.replace(/([^.!?;:$])$/, '$1.') + ' ' + y;
    if (b.cue && b.cue !== a.cue) a.cue = a.cue ? a.cue.replace(/[;,.]$/, '') + '; ' + b.cue : b.cue;
    // two formulas: the second one moves into the line, so nothing is lost
    if (a.f && b.f && a.f !== b.f) b.line = glue(b.line, N.eqToText(b.f).replace(/^\$\s+|\s+\$$/g, '$')); else a.f = a.f || b.f;
    a.line = glue(a.line, b.line); a.sug = glue(a.sug, b.sug); if (!a.sug) delete a.sug; delete a.ck;
    a.src = (a.src || []).concat((b.src || []).filter(x => !(a.src || []).some(y => y.id === x.id))); if (notYet(b)) a.rev = b.rev; a.t = N.now(); drop(s, b.id);
  });
}
function split(id) {
  const c = card(id), L = sentences(c.line || ''); const o = { cue: '', line: L.slice(Math.ceil(L.length / 2)).join(' '), src: N.clone(c.src || []) };
  const n = newCard(o); change('split card', s => { if (L.length > 1) { c.line = L.slice(0, Math.ceil(L.length / 2)).join(' '); c.t = N.now(); } s.cards.splice(s.cards.indexOf(c) + 1, 0, n); }); startEdit(n.id, 'cue');
}
function srcMenu(id, a) {
  const c = card(id); const L = (c.src || []).map(s => [s, findSrc(s)]); const ch = L.filter(([, x]) => x.state === 'changed' && x.b), gone = L.filter(([, x]) => x.state === 'gone');
  const items = ch.map(([, x]) => ({ html: 'See what it says now', fn: () => N.jumpTo(x.b.id) }));
  items.push({ html: ch.length ? 'My card is still right' : 'Keep the card without its source', fn: () => change('source', () => { c.src = L.filter(([, x]) => x.b).map(([, x]) => srcOf(x.b)); c.t = N.now(); if (!c.src.length) delete c.src; }) });
  if (gone.length) items.push({ html: '<span style="color:var(--k-warn)">Delete the card</span>', fn: () => change('delete card', s => drop(s, id)) });
  N.openMenu(a, items);
}
function moreMenu(a) {
  const co = V.scope === 'course';
  const items = [{ html: 'Print or save as PDF', fn: () => { endEdit(); window.print(); } }, { html: 'Copy as Markdown', fn: () => N.copyText(toMd(), 'Recall copied as Markdown') }, { html: 'Copy as LaTeX', fn: () => N.copyText(toTex(), 'LaTeX copied') }, { html: 'Download LaTeX (.tex)', fn: () => N.saveFile(fileName() + '.tex', toTex()) }];
  if (!co) { items.push({ sep: 1 }, { html: 'Add from my notes', fn: fromNotes }, { html: '✦ Suggest cards with Claude', fn: suggest }); if (V.old) items.push({ html: 'Earlier spine and answers', fn: oldSpine }); }
  N.openMenu(a, items);
}
function fromNotes() { endEdit(); V.picks[V.doc] = { from: 'notes', items: candidates(V.blocks, V.sheet) }; draw(); const p = el().querySelector('.rv-pick'); if (p) p.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
function addPicked() {
  const p = V.picks[V.doc]; if (!p) return; const cards = p.items.filter(x => x.on).map(x => newCard(Object.assign({}, x, { id: 0, rev: revOf(x.rev) }))); if (!cards.length) return; delete V.picks[V.doc];
  // in the notes' order when the sheet follows it: each new card goes after the last card whose source comes before its own
  const pos = (c) => Math.min(...(c.src || []).map(s => { const x = findSrc(s).b; return x ? V.blocks.indexOf(x) : 1e9; }), 1e9);
  change('add cards', s => { for (const c of cards) { const q = pos(c); let at = s.cards.length; if (q < 1e9) { at = 0; s.cards.forEach((x, i) => { if (pos(x) <= q) at = i + 1; }); } s.cards.splice(at, 0, c); } if (p.one && !s.one) s.oneSug = p.one; });
  const first = V.sheet.cards.find(c => !c.line); if (first && !isTouch()) startEdit(first.id, 'line');
}
function useSug(id) { const c = card(id); if (!c || !c.sug) return; change('use wording', () => { c.line = c.sug; delete c.sug; c.t = N.now(); }); }

// ---------------------------------------------------------------- Claude: pick the cards, check one line
function suggestPrompt(m, notes, have) {
  return 'From these lecture notes, pick the 5 to 9 ideas a student must be able to recall a month from now, in the order the lecture builds them. Skip examples, remarks and blocks tagged (extra).\n' +
    'For each: "cue": a question or name, at most 9 words, that does not give the answer away. "line": the idea in one plain sentence, at most 25 words. "formula": the one formula to know, copied from the notes as LaTeX without $, or "". "src": the ids of the 1 or 2 blocks it comes from.\n' +
    'Also "one": what the whole lecture shows, in one sentence of at most 25 words.\nUse only what is in the notes, in their notation. Inline math in $...$. This is JSON: double every LaTeX backslash.\n' +
    (have.length ? 'The student already has these cards; do not repeat them: ' + have.join(' | ') + '\n' : '') +
    'Reply with only {"one":"…","cards":[{"cue":"…","line":"…","formula":"…","src":["…"]}]}\n\nCourse: ' + (m.course || 'unknown') + '\nLecture: ' + (m.title || 'untitled') + '\n' + notes;
}
async function suggest() {
  await V.loading; const d = V.doc; if (!d || !V.sheet) return; endEdit(); if (V.scope !== 'lecture') { V.scope = 'lecture'; }
  if (V.picks[d] && V.picks[d].busy) return; const from = V.picks[d];
  const fail = (msg) => { V.picks[d] = Object.assign(from && from.from === 'notes' ? from : { from: 'notes', items: candidates(V.blocks, V.sheet) }, { err: msg }); if (V.doc === d) draw(); };
  const notes = N.notesForAI(V.blocks, true); if (notes.length < 150) return fail('There isn’t enough typed text in these notes to suggest cards from.');
  const ctl = new AbortController(), p = V.picks[d] = { busy: ctl, n: 0, from: 'ai', items: [] }; draw();
  const box = el().querySelector('.rv-pick'); if (box) box.scrollIntoView({ block: 'nearest' });
  const blocks = V.blocks, sheet = V.sheet; let list = [], one = '';
  try {
    const sample = await N.getSample(); if (!sample) throw { webMsg: 'Claude isn’t available here.' };
    const r = await sample(suggestPrompt(N.state.docs.get(d) || {}, notes, sheet.cards.map(c => N.plain(c.cue)).filter(Boolean)), { modelTier: 'default', cache: false, signal: ctl.signal, onText: u => { const n = (u.text.match(/"cue"\s*:/g) || []).length; if (n !== p.n) { p.n = n; const x = V.doc === d && el().querySelector('.rv-prog'); if (x) x.textContent = plur(n, 'card') + ' so far'; } } });
    let j; try { j = N.parseJSONReply(r.text); } catch (e) { throw { webMsg: 'Claude’s answer couldn’t be read. Try again.' }; }
    const by = new Map(blocks.map(b => [b.id, b])); const S = (x) => N.normClaude(typeof x === 'string' ? x : '').replace(/\s+/g, ' ').trim();
    one = clip(S(j.one), 40);
    list = (Array.isArray(j.cards) ? j.cards : []).filter(c => c && S(c.cue)).slice(0, 12).map(c => { const src = (Array.isArray(c.src) ? c.src : [c.src]).map(x => by.get(String(x || '').replace(/[[\]\s]/g, ''))).filter(Boolean).slice(0, 3); return { cue: clip(S(c.cue), 16), sug: clip(S(c.line), 45), f: cleanTex(c.formula), src: src.map(srcOf), kind: src[0] ? labelOf(src[0]) : '', on: true }; });
    if (!list.length) throw { webMsg: 'Claude didn’t find any cards to suggest. Try again, or pick from your notes.' };
  } catch (e) {
    if (V.picks[d] !== p) return; if (ctl.signal.aborted || (e && (e.code === 'aborted' || e.code === 'cancelled'))) { if (from) V.picks[d] = from; else delete V.picks[d]; if (V.doc === d) draw(); return; }
    return fail(N.aiErr(e));
  }
  if (V.picks[d] !== p) return; V.picks[d] = { from: 'ai', items: list, one };
  if (V.on && V.doc === d) draw(); else N.toast('Recall cards for “' + ((N.state.docs.get(d) || {}).title || 'Untitled') + '” are ready to pick', 'Show', () => { if (N.state.docId !== d) N.openDoc(d); N.setNoteView('recall'); });
}
async function check(id) {
  if (V.edit) { take(); } const c = card(id), d = V.doc; if (!c || V.checking.has(id)) return;
  const status = (h) => { const li = el() && el().querySelector('.rc[data-c="' + CSS.escape(id) + '"] .rc-r'); if (!li) return; li.querySelectorAll('.rc-ck').forEach(x => x.remove()); li.insertAdjacentHTML('beforeend', h); };
  if (N.plain(c.line).length < 8) { status('<div class="rc-ck">Write a sentence first.</div>'); return; }
  const line = c.line; V.checking.add(id); delete V.err[id]; delete c.ck; status(ckHtml(c));
  try {
    const sample = await N.getSample(); if (!sample) throw { webMsg: 'Claude isn’t available here.' };
    const bs = (c.src || []).map(s => findSrc(s).b).filter(Boolean); const near = [...new Set(bs.flatMap(b => { const i = V.blocks.indexOf(b); return [b, V.blocks[i + 1]]; }).filter(Boolean))];
    const r = await sample('Check one line from a student’s recall sheet against their lecture notes. Judge only whether the mathematics is right and no needed condition is missing. Ignore style, brevity and wording.\nReply with only JSON: {"ok": true or false, "say": "…"}. If it is right, say is "". If not, say is the one most important thing to fix, stated directly, at most 25 words, math in $...$ with doubled backslashes. No praise.\n\nCue: ' + c.cue + '\nTheir line: """' + line.slice(0, 1200) + '"""' + (c.f ? '\nFormula on the card: ' + N.eqTex(c.f) : '') + '\n\nThe notes:\n' + (near.length ? N.notesForAI(near, true, 5000) : N.notesForAI(V.blocks, true, 12000)), { modelTier: 'default', cache: false });
    let j; try { j = N.parseJSONReply(r.text); } catch (e) { throw { webMsg: 'Claude’s answer couldn’t be read. Try again.' }; }
    const say = clip(N.normClaude(typeof j.say === 'string' ? j.say : ''), 38); const ok = j.ok === true || (j.ok !== false && !say);
    if (!ok && !say) throw { webMsg: 'Claude’s answer couldn’t be read. Try again.' };
    const s = V.doc === d ? V.sheet : await load(d), x = s.cards.find(y => y.id === id); if (x && x.line === line) { x.ck = { ok, say: ok ? '' : say, h: N.hash(line) }; save(d, s, false); }
  } catch (e) { V.err[id] = N.aiErr(e); }
  V.checking.delete(id); const x = V.doc === d && card(id); if (x) { if (V.edit) status(ckHtml(x)); else redrawCard(id); }
}

// ---------------------------------------------------------------- testing yourself: "not yet" first, then never tested, then the longest ago
const sheetOf = (d) => d === V.doc ? V.sheet : (V.course.find(x => x.meta.id === d) || {}).sheet;
const dc = (k) => { const s = sheetOf(k.d); return s && s.cards.find(c => c.id === k.id); };
function backLine(revs) { // after a test: '2 come back tomorrow, 3 in 3 days'
  const m = new Map(); revs.filter(Boolean).sort((a, b) => dueDate(a) - dueDate(b)).forEach(r => { const w = whenIs(r); m.set(w, (m.get(w) || 0) + 1); });
  const L = [...m].map(([w, n], i) => m.size === 1 ? (revs.length === 1 ? 'It comes back ' : 'They come back ') + w : n + (i ? ' ' : n === 1 ? ' comes back ' : ' come back ') + w); return L.length ? L.join(', ') + '.' : '';
}
function startTest(only) {
  endEdit(); let L = allKeys();
  if (only) L = only; else if (V.scope === 'course' && V.only) L = L.filter(k => notYet(dc(k)));
  const rank = (k) => { const r = dc(k).rev; return !r ? '1' : r.s === 'not' ? '0' : '2' + r.t; };
  L = L.map((k, i) => [rank(k), i, k]).sort((a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] - b[1]).map(x => x[2]); if (!L.length) { N.toast('No cards to test'); return; }
  V.test = { deck: L, i: 0, shown: new Set(), res: {} }; draw(); if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
}
const allKeys = () => V.scope === 'course' ? V.course.flatMap(x => x.sheet.cards.map(c => ({ d: x.meta.id, id: c.id }))) : V.sheet.cards.map(c => ({ d: V.doc, id: c.id }));
const tk = (k) => k.d + '/' + k.id;
function testHtml() {
  const T = V.test, done = T.i >= T.deck.length, vals = Object.values(T.res), not = vals.filter(x => x === 'not').length;
  let lec = null;
  return '<div class="rv-bar" role="status"><b>' + (done ? (not ? (vals.length - not) + ' of ' + vals.length + ' known' : vals.length === 1 ? 'You knew it' : 'You knew all ' + vals.length) : 'Card ' + (T.i + 1) + ' of ' + T.deck.length) + '</b><span class="hint">' + (done ? backLine(T.deck.map(k => (dc(k) || {}).rev)) : isTouch() ? 'Say it, then tap to see' : 'Say it, then <kbd>Space</kbd> to see') + '</span><span class="grow"></span>' + (done && not ? '<button class="btn go" data-a="again">Test the ' + (not === 1 ? 'one' : not) + ' again</button>' : '') + '<button class="btn" data-a="endtest">' + (done ? 'Back to the sheet' : 'Stop') + '</button></div><ol class="rcs">' +
    T.deck.map((k, i) => { const c = dc(k); if (!c) return ''; const shown = T.shown.has(tk(k)), r = T.res[tk(k)], away = k.d !== V.doc; const m = N.state.docs.get(k.d) || {}; const show = V.scope === 'course' && k.d !== lec; lec = k.d;
      const s0 = !away && (c.src || []).map(findSrc).find(x => x.b);
      const body = !shown ? '<button class="rc-hid" data-a="show" aria-label="Show the answer"></button>'
        : (c.line || c.sug ? lineHtml(c, true) : '') + (c.f ? '<div class="rc-f">' + eq(c.f) + '</div>' : '') + (!c.line && !c.sug && s0 ? '<div class="view rc-note">' + N.viewHtml(s0.b) + '</div>' : '') + (!c.line && !c.sug && !c.f && !s0 ? '<div class="hint">You haven’t written a line for this card yet.</div>' : '') +
          (r && i !== T.i ? '<div class="rc-meta">' + (r === 'got' ? 'Knew it' : '<span class="rc-not">Not yet</span>') + nextHtml(c) + '</div>' : '<div class="rc-judge"><button class="btn" data-a="not">Not yet' + (isTouch() ? '' : ' <kbd>1</kbd>') + '</button><button class="btn" data-a="got">Knew it' + (isTouch() ? '' : ' <kbd>2</kbd>') + '</button></div>');
      return (show ? '<li class="rv-tl">' + esc(m.title || 'Untitled') + '</li>' : '') + '<li class="rc' + (i === T.i ? ' cur' : '') + (shown ? '' : ' hid') + '" data-c="' + esc(c.id) + '" data-d="' + esc(k.d) + '" data-i="' + i + '"><div class="rc-l"><div class="rc-cue view">' + (CUE(c, away) || 'Card') + '</div></div><div class="rc-r">' + body + '</div></li>'; }).join('') + '</ol>';
}
function toCur() { const x = el().querySelector('.rc.cur') || el().querySelector('.rv-bar'); if (x) x.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
function reveal(i) { const T = V.test, k = T.deck[i]; if (!k) return; T.shown.add(tk(k)); if (T.res[tk(k)] == null) T.i = i; draw(); toCur(); }
function mark(d, id, s) { const sh = sheetOf(d), c = sh && sh.cards.find(x => x.id === id); if (!c) return; const r = c.rev, got = r && r.s === 'got';
  // going over a card again before it is due starts the same wait again; only a card that was due waits longer
  c.rev = { s, t: N.now(), n: s !== 'got' ? 0 : got && !isDue(c) ? Math.max(+r.n || 1, 1) : ((got && Math.max(+r.n || 1, 1)) || 0) + 1 }; save(d, sh, false); }
function judge(s, i) {
  const T = V.test, k = T.deck[i]; if (!k || !T.shown.has(tk(k))) return; mark(k.d, k.id, s); T.res[tk(k)] = s;
  let n = T.deck.findIndex((x, j) => j > i && T.res[tk(x)] == null); if (n < 0) n = T.deck.findIndex(x => T.res[tk(x)] == null); T.i = n < 0 ? T.deck.length : n; draw(); toCur();
}

// ---------------------------------------------------------------- copy out: Markdown, LaTeX
function parts() { return V.scope === 'course' ? V.course.filter(x => x.sheet.cards.length).map(x => ({ title: x.meta.title || 'Untitled', s: x.sheet })) : [{ title: (N.state.docs.get(V.doc) || {}).title || 'Untitled', s: V.sheet }]; }
const fileName = () => { const m = N.state.docs.get(V.doc) || {}; return ('Recall ' + (V.scope === 'course' ? m.course : m.title || 'notes')).replace(/[^\p{L}\p{N}\- ]+/gu, ' ').replace(/\s+/g, ' ').trim(); };
function mdText(src) {
  const K = core(); const w = (a) => a.map(n => n.t === 'text' ? n.v : n.t === 'math' ? '$' + N.plainTex(n.v) + '$' : n.t === 'dmath' ? '$$' + N.plainTex(n.v) + '$$' : n.t === 'b' ? '**' + w(n.v) + '**' : n.t === 'i' ? '*' + w(n.v) + '*' : n.t === 'code' ? '`' + n.v + '`' : n.t === 'ref' ? '' : Array.isArray(n.v) ? w(n.v) : n.v || '').join('');
  return K.parseNote(src || '').map(b => b.type === 'p' ? b.lines.map(w).join(' ') : b.items.map(w).join('; ')).join(' ').replace(/\s+/g, ' ').trim();
}
const fTex = (f) => N.plainTex(N.eqTex(f));
function toMd() {
  const co = V.scope === 'course', m = N.state.docs.get(V.doc) || {}; endEdit();
  return (co ? '# ' + m.course + ': Recall\n\n' : '') + parts().map(p => (co ? '## ' : '# ') + p.title + '\n\n' + (p.s.one ? '*' + mdText(p.s.one) + '*\n\n' : '') + p.s.cards.map(c => '- **' + mdText(c.cue) + '**' + (c.line ? ': ' + mdText(c.line) : c.sug ? ': ' + mdText(c.sug) + ' (suggested)' : '') + (c.f ? '\n\n  $$' + fTex(c.f) + '$$\n' : '')).join('\n')).join('\n\n') + '\n';
}
function toTex() {
  const co = V.scope === 'course', m = N.state.docs.get(V.doc) || {}; endEdit();
  return N.texPre.replace(/\s*$/, '\n') + '\\begin{document}\n\n' + (co ? '{\\Large\\bfseries ' + N.noteTex(m.course) + '\\par}\\medskip\n\n' : '') + parts().map(p => '\\section*{' + N.noteTex(p.title) + '}\n' + (p.s.one ? '\\emph{' + N.noteTex(p.s.one) + '}\n' : '') + '\n' +
    p.s.cards.map(c => '\\noindent\\textbf{' + N.noteTex(c.cue) + '}' + (c.line ? '\\quad ' + N.noteTex(c.line) : c.sug ? '\\quad \\textit{' + N.noteTex(c.sug) + '} (suggested)' : '') + (c.f ? '\n\\[' + N.eqTex(c.f) + '\\]' : '\\par\\smallskip') + '\n').join('\n')).join('\n') + '\n\\end{document}\n';
}

// ---------------------------------------------------------------- what an earlier version called the spine, to read (nothing in it is lost)
async function oldSpine() {
  const d = V.doc, sp = await N.study.get(d, 'spine') || { claims: [] }, ans = await N.study.get(d, 'explain') || {}; const seen = new Set();
  const H = (s) => N.claudeHtml(s || ''), A = (id) => { seen.add(id); const L = ans[id] || []; return L.length ? '<details><summary>Your answers (' + L.length + ')</summary>' + L.slice().reverse().map(x => '<div class="os-a">' + text(x.a, true) + '<div class="hint">' + esc(x.v) + ' · ' + esc(N.fmtDate(x.at).split(',')[0]) + '</div></div>').join('') + '</details>' : ''; };
  const Q = (id, c) => c && c.q ? '<div class="os-q"><b>Question:</b> ' + N.inlineHtml(c.q) + '<details><summary>Model answer</summary>' + H(c.ref) + '</details>' + A(id) + '</div>' : A(id);
  const body = sp.claims.map(c => '<section><h3>' + esc(c.title) + '</h3><div class="view">' + H((c.plain || []).join(' ')) + H(c.tempting) + '</div><div class="os-v" data-v="' + esc(c.id) + '"></div>' + (c.math ? '<details><summary>The math</summary><div class="view">' + H(c.math) + '</div></details>' : '') + Q(c.id, c.check) + '</section>').join('') + (sp.remember ? '<p class="view"><b>Remember:</b> ' + N.inlineHtml(sp.remember) + '</p>' : '') + Q('core', sp.core);
  const rest = Object.keys(ans).filter(k => !seen.has(k)).map(A).join('');
  const m = N.modal('<div class="oldspine"><div class="rv-bar"><b>Earlier spine</b><span class="grow"></span><button class="btn" data-x="cancel">Close</button></div>' + (sp.lede ? '<p class="view">' + N.inlineHtml(sp.lede) + '</p>' : '') + body + (rest ? '<h3>Earlier answers</h3>' + rest : '') + '</div>');
  for (const c of sp.claims) if (await N.study.get(d, 'vis_c' + c.id)) { const h = m.querySelector('.os-v[data-v="' + CSS.escape(c.id) + '"]'); if (h) N.visual(h, { docId: d, key: 'c' + c.id, title: c.title, context: () => c.title + '. ' + (c.plain || []).join(' ') + '\n' + (c.math || '') }); }
}

// ---------------------------------------------------------------- show / hide
function show(docId) {
  N = window.NB; endEdit(); const h = el(); if (!h) return Promise.resolve(); const again = V.doc === docId && V.on;
  V.on = true; h.hidden = false; if (!again) { V.doc = docId; V.scope = 'lecture'; V.sheet = null; V.blocks = []; V.test = null; V.old = false; h.className = ''; h.innerHTML = '<div class="hint rv-wait">Opening…</div>'; }
  if (V.stopWatch) V.stopWatch();
  return (V.loading = (async () => {
    const [bs, s, old] = await Promise.all([N.ready(docId), load(docId), N.study.get(docId, 'spine')]); if (!bs || V.doc !== docId || !V.on) return;
    V.blocks = bs; V.sheet = s; V.old = !!old; const p = V.picks[docId]; if (p && p.from === 'notes' && !p.busy) delete V.picks[docId];
    if (V.scope === 'course') await loadCourse();
    if (V.doc !== docId || !V.on) return; draw();
    V.stopWatch = N.study.watch(docId, (k, v) => { if (k !== 'recall' || V.doc !== docId || !V.sheet || same(v, N.clone(V.sheet))) return; if (V.edit) { V.sheet = merge(V.sheet, v); return; } V.sheet = v; const x = V.course.find(y => y.meta.id === docId); if (x) x.sheet = v; draw(); });
  })());
}
async function loadCourse() {
  const m = N.state.docs.get(V.doc) || {}; const L = N.courseDocs(m.course); const S = await Promise.all(L.map(d => d.id === V.doc ? V.sheet : load(d.id)));
  V.course = L.map((meta, i) => ({ meta, sheet: S[i] })).filter(x => x.meta.kind !== 'ink' || x.sheet.cards.length); // (handwritten notes have no sheet of their own)
}
async function setScope(k) { endEdit(); if (k === 'course') await loadCourse(); V.scope = k; V.test = null; draw(); }
function hide() { if (!N || !V.on) return; endEdit(); V.on = false; V.test = null; if (V.stopWatch) V.stopWatch(); V.stopWatch = null; const h = el(); if (h) { h.hidden = true; h.innerHTML = ''; } }
async function goTo(d, id) { V.scope = 'lecture'; V.test = null; if (d !== V.doc) { N.openDoc(d); await V.loading; } else draw(); const x = id && el().querySelector('.rc[data-c="' + CSS.escape(id) + '"]'); if (x) { x.scrollIntoView({ block: 'center' }); x.classList.add('flash'); } }

// ---------------------------------------------------------------- from the notes: a line of text, or whole blocks, becomes a card
// text goes onto the block's card (or a new one). It is a suggestion until the student confirms it, unless { mine: true }.
async function addLine(docId, blockId, txt, o) {
  N = window.NB; o = o || {}; txt = N.normClaude(String(txt || '')).trim(); const short = o.mine ? txt : sentences(txt).reduce((a, x) => a && wordsOf(a + ' ' + x).length > 60 ? a : (a + ' ' + x).trim(), '');
  const bs = docId === N.state.docId ? N.ordered() : await N.blocksOf(docId); const b = bs.find(x => x.id === blockId), i = bs.indexOf(b); let head = ''; for (let k = i; k >= 0; k--) if (/^h[123]$/.test(bs[k].type)) { head = bare(bs[k].text); break; }
  const id = await mutate(docId, 'add to Recall', s => {
    let c = b && s.cards.find(x => (x.src || []).some(y => y.id === b.id)); const key = o.mine ? 'line' : 'sug';
    if (!c || (c.line || c.sug)) { const p = c; c = newCard({ cue: o.cue || (b ? cueOf(b, head) : clip(bare(txt), 6)), f: b && !p ? keyFormula(b, bs[i + 1]) : '', src: b ? [srcOf(b)] : [] }); s.cards.splice(p ? s.cards.indexOf(p) + 1 : s.cards.length, 0, c); }
    c[key] = short; c.t = N.now(); return c.id;
  });
  if (!(V.on && V.doc === docId)) N.toast('Added to Recall', 'Show', () => { V.scope = 'lecture'; if (N.state.docId !== docId) N.openDoc(docId); N.setNoteView('recall'); });
  return id;
}
async function addBlocks(ids) {
  N = window.NB; const d = N.state.docId, bs = N.ordered(); const got = ids.map(id => bs.find(b => b.id === id)).filter(Boolean); if (!got.length) return;
  const n = await mutate(d, 'add to Recall', s => { let n = 0; for (const b of got) { if (s.cards.some(c => (c.src || []).some(x => x.id === b.id))) continue; const i = bs.indexOf(b); let head = ''; for (let k = i - 1; k >= 0; k--) if (/^h[123]$/.test(bs[k].type)) { head = bare(bs[k].text); break; } s.cards.push(newCard({ cue: cueOf(b, head), f: keyFormula(b, bs[i + 1]), src: [srcOf(b)], rev: revOf(b.rev) })); n++; } return n; });
  N.toast(n ? 'Added to Recall' : 'Already on the Recall sheet', 'Show', () => { V.scope = 'lecture'; N.setNoteView('recall'); });
}

// ---------------------------------------------------------------- events
const ACT = {
  menu: (id, a) => cardMenu(id, a), srcmenu: (id, a) => srcMenu(id, a), use: (id) => useSug(id), own: (id) => startEdit(id, 'line'), check: (id) => check(id),
  useone: () => change('use wording', s => { s.one = s.oneSug; delete s.oneSug; }),
  add: () => { delete V.picks[V.doc]; addCard(); }, addpicked: addPicked, nopick: () => { delete V.picks[V.doc]; draw(); }, fromnotes: fromNotes, suggest: () => suggest(), stop: () => { const p = V.picks[V.doc]; if (p && p.busy) p.busy.abort(); },
  test: () => startTest(), due: () => startTest(allKeys().filter(k => isDue(dc(k)))), endtest: () => { V.test = null; draw(); }, again: () => { const T = V.test; startTest(T.deck.filter(k => T.res[tk(k)] === 'not')); },
  show: (id, a) => reveal(+a.closest('.rc').dataset.i), got: (id, a) => judge('got', +a.closest('.rc').dataset.i), not: (id, a) => judge('not', +a.closest('.rc').dataset.i),
  more: (id, a) => moreMenu(a), lecture: () => setScope('lecture'), course: () => setScope('course'), open: (id, a) => goTo(a.dataset.d), goto: (id, a) => goTo(a.closest('.rc').dataset.d, id)
};
function click(e) {
  const t = e.target; const a = t.closest('[data-a]'), li = t.closest('.rc'), id = li && li.dataset.c;
  if (a) { e.preventDefault(); ACT[a.dataset.a](id, a); return; }
  const s = t.closest('[data-src]'); if (s) { e.preventDefault(); N.hidePreview(); N.jumpTo(s.dataset.src); return; }
  const ref = t.closest('a.ref'); if (ref) { e.preventDefault(); if (ref.dataset.ref) N.jumpTo(ref.dataset.ref); return; }
  if (V.test) { if (li && li.classList.contains('hid')) reveal(+li.dataset.i); return; }
  const f = t.closest('[data-f]'); if (!f || t.closest('.rt,.rc-act') || V.scope !== 'lecture') return;
  const sel = getSelection(); if (sel && !sel.isCollapsed && f.contains(sel.anchorNode)) return; // selecting words, not editing
  startEdit(id, f.dataset.f, { x: e.clientX, y: e.clientY });
}
function keydown(e) {
  const E = V.edit; if (E && E.d.contains(e.target)) {
    if (e.defaultPrevented || e.isComposing) return; const mod = e.metaKey || e.ctrlKey;
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); e.stopPropagation(); if (mod) { endEdit(); addCard(E.f === 'one' ? 0 : V.sheet.cards.findIndex(c => c.id === E.id) + 1); return; } take(); const n = nextAfter(E); endEdit(); if (n) startEdit(n[0], n[1]); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); endEdit(); const x = el().querySelector((E.f === 'one' ? '.rv-one' : '.rc[data-c="' + CSS.escape(E.id) + '"]') + ' [data-f="' + E.f + '"]'); if (x) x.focus(); }
    else if (e.key === 'Tab' && !mod && !e.altKey) { const cs = V.sheet.cards, i = cs.findIndex(c => c.id === E.id); const order = [['', 'one']].concat(cs.flatMap(c => [[c.id, 'cue'], [c.id, 'line']])); let k = E.f === 'one' ? 0 : 1 + i * 2 + (E.f === 'cue' ? 0 : 1); k += e.shiftKey ? -1 : 1; if (order[k]) { e.preventDefault(); startEdit(order[k][0], order[k][1]); } }
    return;
  }
  const f = e.target.closest('[data-f]'), li = e.target.closest('.rc');
  if (f && e.target === f && e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); startEdit(li && li.dataset.c, f.dataset.f); }
  if (li && !V.test && V.scope === 'lecture' && e.altKey && /^Arrow(Up|Down)$/.test(e.key)) { e.preventDefault(); e.stopPropagation(); move(li.dataset.c, e.key === 'ArrowUp' ? -1 : 1); }
}
// keys while Recall is open and nothing is being typed: the notes underneath are hidden, so their shortcuts (select all, paste, Delete…) must not reach them
window.addEventListener('keydown', e => {
  if (!V.on || !document.body.classList.contains('recallmode') || document.querySelector('.modal,.menu')) return;
  const t = e.target; if (t.closest && t.closest('input,textarea,select,[contenteditable],math-field,#rpanel,#side')) return;
  const mod = e.metaKey || e.ctrlKey, k = e.key.toLowerCase();
  if (V.test && !mod && !e.altKey) {
    const T = V.test, cur = T.deck[T.i]; const shown = cur && T.shown.has(tk(cur));
    if (e.key === ' ' && !(t.closest && t.closest('button:not(.rc-hid)'))) { e.preventDefault(); e.stopImmediatePropagation(); if (cur && !shown) reveal(T.i); return; }
    if (shown && (e.key === '1' || e.key === '2')) { e.preventDefault(); e.stopImmediatePropagation(); judge(e.key === '2' ? 'got' : 'not', T.i); return; }
    if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); ACT.endtest(); return; }
  }
  if (mod && k === 'f' && V.scope === 'course' && !V.test) { e.preventDefault(); e.stopImmediatePropagation(); document.getElementById('rvq').focus(); return; }
  if (mod && k === 'a') { e.preventDefault(); e.stopImmediatePropagation(); getSelection().selectAllChildren(el()); return; }
  if ((mod && /^[fgvxd;.,]$/.test(k)) || e.key === 'Delete' || e.key === 'Backspace') e.stopImmediatePropagation(); // (the browser's own find, copy… still work)
}, true);
document.addEventListener('paste', e => { if (V.on && !(e.target.closest && e.target.closest('input,textarea,[contenteditable],math-field'))) e.stopImmediatePropagation(); }, true);
// the line being typed is saved now (the page is hidden or closing); nothing is written when it is saved already
function flush() { if (!V.edit) return; const was = J(strip(V.sheet)); take(); if (J(strip(V.sheet)) !== was || V.edit.t) save(V.doc, V.sheet, true); clearTimeout(V.edit.t); V.edit.t = 0; }
// drag a card by its handle
function drag(e) {
  const g = e.target.closest('[data-grip]'); if (!g || e.button > 0) return; e.preventDefault(); endEdit();
  const id = g.closest('.rc').dataset.c, ol = el().querySelector('.rcs'), li = ol && ol.querySelector('.rc[data-c="' + CSS.escape(id) + '"]'); if (!li) return; let on = false; const y0 = e.clientY; const order = () => [...ol.children].map(x => x.dataset.c); const was = order();
  const mv = (ev) => { if (!on && Math.abs(ev.clientY - y0) < 5) return; if (!on) { on = true; li.classList.add('drag'); document.body.classList.add('rv-drag'); } const sib = [...ol.children].find(x => x !== li && ev.clientY < x.getBoundingClientRect().top + x.offsetHeight / 2); if ((sib || null) !== li.nextElementSibling) ol.insertBefore(li, sib || null); };
  const end = (keep) => { document.removeEventListener('pointermove', mv, true); document.removeEventListener('pointerup', up, true); document.removeEventListener('pointercancel', no, true); document.removeEventListener('keydown', key, true); document.body.classList.remove('rv-drag'); li.classList.remove('drag'); if (!on) return; const L = order(); if (keep && L.join() !== was.join()) change('move card', s => { s.cards.sort((a, b) => L.indexOf(a.id) - L.indexOf(b.id)); }); else draw(); };
  const up = () => end(true), no = () => end(false), key = (ev) => { if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); end(false); } };
  document.addEventListener('pointermove', mv, true); document.addEventListener('pointerup', up, true); document.addEventListener('pointercancel', no, true); document.addEventListener('keydown', key, true);
}
{ const h = el();
  h.addEventListener('click', click); h.addEventListener('keydown', keydown); h.addEventListener('pointerdown', drag);
  h.addEventListener('mousedown', e => { if (V.edit && e.target.closest('.rc-act button')) e.preventDefault(); }); // keep typing while a line is checked
  h.addEventListener('mouseover', e => { const a = e.target.closest('[data-src],a.ref[data-ref]'); if (a) { if (a.dataset.src) a.dataset.ref = a.dataset.src; N.showPreview(a); } });
  h.addEventListener('mouseout', e => { const a = e.target.closest('[data-src],a.ref'); if (a && !a.contains(e.relatedTarget)) N.hidePreviewSoon(); });
  h.addEventListener('focusout', () => setTimeout(() => { const E = V.edit, a = document.activeElement; if (!E || !document.hasFocus() || E.d.contains(a) || (a && a.closest && a.closest('.pop,.menu,.modal,.bar,.selbub'))) return; endEdit(); }, 120));
  h.addEventListener('input', e => { if (e.target.id === 'rvq') { V.q = e.target.value; list(); } });
  h.addEventListener('change', e => { const t = e.target; if (t.id === 'rvonly') { V.only = t.checked; list(); }
    if (t.dataset.pick != null) { const p = V.picks[V.doc]; p.items[+t.dataset.pick].on = t.checked; const b = h.querySelector('[data-a="addpicked"]'), n = p.items.filter(x => x.on).length; b.textContent = 'Add ' + plur(n, 'card'); b.disabled = !n; } }); }

{ const h = el(); let w = 0; new ResizeObserver(() => { if (V.on && h.clientWidth !== w) { w = h.clientWidth; fit(); } }).observe(h);
  if (document.fonts) document.fonts.addEventListener('loadingdone', () => { if (V.on) fit(); }); // the math fonts can arrive after the sheet
  h.addEventListener('scroll', e => { if (e.target.classList && e.target.classList.contains('wide')) atEnd(e.target); }, true); }
// a sheet left open overnight: what is due has changed
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && V.on && V.sheet && !V.edit && !V.test && V.day !== +day0(new Date())) draw(); });
// how many cards are due today: in one note, or in all of them
async function due(docId) {
  N = window.NB; const ids = docId ? [docId] : [...N.state.docs.values()].filter(d => !d.trashed && !d.folder).map(d => d.id);
  const S = await Promise.all(ids.map(d => V.on && d === V.doc && V.sheet ? V.sheet : N.study.get(d, 'recall').catch(() => null)));
  return S.reduce((n, s) => n + ((s && s.cards) || []).filter(isDue).length, 0);
}

window.RecallView = { show, hide, flush, addLine, addBlocks, suggest, merge, due, _due: { dueDate, daysTo, whenIs } };
})();
