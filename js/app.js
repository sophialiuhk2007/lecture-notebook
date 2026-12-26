(function () {
'use strict';
const C = window.AnnCore;
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const now = () => new Date().toISOString();
const uid = (p) => (p || 'b') + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
// the database hands out frozen objects; anything we may edit must be a plain deep copy
const plainData = (snap) => { const v = snap.data(); return v == null ? v : JSON.parse(JSON.stringify(v)); };
// stored pictures/PDFs: served by claude.ai at /_blob/<id>; the web edition hands out local object URLs instead
const BLOB = (id) => (window.__blobURL && window.__blobURL(id)) || '/_blob/' + id;
// coloured / resized text: %%{c=red,s=lg}…%%
const STY_HEX = { red: '#B3261E', orange: '#B86E00', green: '#2E7D32', blue: '#2F5D8A', purple: '#7A3E9D', gray: '#7A828C', pink: '#C2185B', teal: '#00796B' };
const STY_SZ = { sm: 0.85, lg: 1.2, xl: 1.45 };
const clone = (o) => o == null ? null : JSON.parse(JSON.stringify(o, (k, v) => k.startsWith('_') ? undefined : v));
const isMac = /Mac|iPhone|iPad/.test(navigator.platform || '');
// the shortcut key: ⌘ on a Mac (where Ctrl+F / B / A / E / K are the system's caret keys), Ctrl elsewhere
const MOD = e => isMac ? e.metaKey : e.ctrlKey;
// tooltips are written with ⌘ / ⌥: on Windows / Linux they read Ctrl+ / Alt+ (fixed the first time the mouse is over them)
document.addEventListener('mouseover', e => { const t = e.target && e.target.closest && e.target.closest('[title]'); if (!t || t._kt === t.title) return;
  t.title = isMac ? t.title.replace(/⌘\/Ctrl\+Shift\+/g, '⌘⇧').replace(/⌘\/Ctrl\+/g, '⌘') : t.title.replace(/⌘\/Ctrl\+/g, 'Ctrl+').replace(/⌘⇧/g, 'Ctrl+Shift+').replace(/⌘/g, 'Ctrl+').replace(/⌥/g, 'Alt+').replace(/⇧/g, 'Shift+'); t._kt = t.title; }, true);
function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
function lsSet(k, v) { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } }

const KMAC = { '\\E': '\\mathbb{E}', '\\R': '\\mathbb{R}', '\\N': '\\mathbb{N}', '\\Z': '\\mathbb{Z}', '\\Q': '\\mathbb{Q}', '\\PP': '\\mathbb{P}', '\\F': '\\mathcal{F}', '\\B': '\\mathcal{B}',
  '\\iid': '\\overset{\\text{iid}}{\\sim}', '\\indep': '\\perp\\!\\!\\!\\perp', '\\eqd': '\\overset{d}{=}', '\\Var': '\\mathrm{Var}', '\\Cov': '\\mathrm{Cov}', '\\Corr': '\\mathrm{Corr}', '\\coloneqq': ':=', '\\dimn': '\\textcolor{gray}{#1}' };
// leftovers from the visual editor that KaTeX rejects: empty scripts (a'^{}), a superscript right after another (a^{\prime}^{2})
function tidyTex(t) { return C.tidyTex(t); }
const F = window.Formula; // js/formula.js
const KMK = new Map(); // perf: the same formulas are drawn again on every redraw (comments, previews, exports)
// a formula that can't be drawn shows its source quietly, in the same wrapper as a drawn one (so copy, search and comments treat it alike)
function km(tex, display) {
  tex = tidyTex(tex); const kk = (display ? 'D' : 'I') + tex; let h = KMK.get(kk); if (h != null) return h;
  const o = { displayMode: !!display, throwOnError: true, macros: Object.assign({}, KMAC), strict: false, trust: false };
  try { h = katex.renderToString(tex, o); }
  catch (e) {
    try { if (/Undefined control sequence/.test(e && e.message)) h = katex.renderToString(tex, Object.assign(o, { throwOnError: false, errorColor: '#8a6d5b', macros: Object.assign({}, KMAC) })); } catch (e2) {}
    if (h == null || h.includes('katex-error')) { h = '<span class="katex fbad" title="This formula isn’t finished: click it to edit"><span class="katex-mathml"><math><semantics><annotation encoding="application/x-tex">' + esc(tex) + '</annotation></semantics></math></span><span class="katex-html" aria-hidden="true">' + esc(tex) + '</span></span>'; if (display) h = '<span class="katex-display">' + h + '</span>'; }
  }
  if (display) h = eqBreaks(h); if (KMK.size > 5000) KMK.clear(); KMK.set(kk, h); return h;
}
// where a long displayed formula may go on to the next line (<wbr>): between whole terms, never inside |…|, (…), […] or {…}
function eqBreaks(h) {
  const i = h.indexOf('<span class="katex-html"'), P = h.slice(i).split('<span class="base">'); if (i < 0 || P.length < 3 || h.includes('class="tag"')) return h;
  let depth = 0, bar = false; const ok = P.slice(1).map(x => { for (const ch of x.replace(/<[^>]*>/g, '')) { if ('([{⟨'.includes(ch)) depth++; else if (')]}⟩'.includes(ch)) depth = Math.max(0, depth - 1); else if (!depth && '|∣‖∥'.includes(ch)) bar = !bar; } return !depth && !bar; }), any = ok.slice(0, -1).some(Boolean);
  return h.slice(0, i) + P[0] + P.slice(1).map((x, k) => (k && (ok[k - 1] || !any) ? '<wbr>' : '') + '<span class="base">' + x).join('');
}
// Older versions could draw math by guessing it from plain words, when a device was set to "words" or "symbols". Blocks from then (no mv) are still
// read that way on that device, so they look as they did; editing one turns what was guessed into real $ … $ formulas.
const GUESS_OLD = (() => { let v = lsGet('nb.mathOld'); if (v == null) { const m = lsGet('nb.fmode'); v = m === 'symbols' || (m === 'words' && lsGet('nb.fmode.ty') === '1') ? 'guess' : 'plain'; lsSet('nb.mathOld', v); } return v === 'guess'; })();
function asWritten(b, fn) { if (!GUESS_OLD || !b || b.mv) return fn(); C.setAutoMath(true); try { return fn(); } finally { C.setAutoMath(false); } }
function frozen(b) { if (!GUESS_OLD || b.mv) return b; b = Object.assign({}, b); freezeMath(b); return b; }
function freezeMath(b) {
  if (!GUESS_OLD || b.mv) return; const fz = (t) => { if (!t || typeof t !== 'string') return t; const d = document.createElement('div'); d.innerHTML = asWritten({}, () => RT.html(t)); return RT.ser(d); };
  if (b.type !== 'math' && b.type !== 'code') for (const k of ['text', 'title']) if (b[k]) b[k] = fz(b[k]);
  if (b.rows) b.rows = b.rows.map(r => r.map(fz)); if (b.img && b.img.cap) b.img = Object.assign({}, b.img, { cap: fz(b.img.cap) }); if (b.replies) b.replies = b.replies.map(r => Object.assign({}, r, { text: fz(r.text) })); b.mv = 2;
}

// ---------------------------------------------------------------- kinds, marks, types
const KINDS = {
  def: { label: 'Definition', num: true }, thm: { label: 'Theorem', num: true }, prop: { label: 'Proposition', num: true }, lem: { label: 'Lemma', num: true },
  cor: { label: 'Corollary', num: true }, claim: { label: 'Claim', num: true }, conj: { label: 'Conjecture', num: true }, ex: { label: 'Example', num: true }, pencil: { label: 'Exercise', num: true },
  proof: { label: 'Proof' }, prob: { label: 'Problem', num: true, own: true }, sol: { label: 'Solution' }, rmk: { label: 'Remark' }, intu: { label: 'Intuition' }, motiv: { label: 'Motivation' }, warn: { label: 'Watch out' }, fix: { label: 'Correction' }, sum: { label: 'Summary' }, outline: { label: 'Outline' }, read: { label: 'From the reading' }, ask: { label: 'Question for my teacher' }
};
const RECALL = new Set(['def', 'thm', 'prop', 'lem', 'cor', 'conj']);
const PREFIX = { def: 'def', defn: 'def', definition: 'def', thm: 'thm', theorem: 'thm', prop: 'prop', proposition: 'prop', lem: 'lem', lemma: 'lem', cor: 'cor', corollary: 'cor', conj: 'conj',
  ex: 'ex', eg: 'ex', pf: 'proof', proof: 'proof', rmk: 'rmk', remark: 'rmk', intuition: 'intu', intu: 'intu', motivation: 'motiv', motiv: 'motiv', mot: 'motiv', warn: 'warn', warning: 'warn',
  exercise: 'pencil', pencil: 'pencil', prob: 'prob', sol: 'sol', soln: 'sol', solution: 'sol', claim: 'claim', ask: 'ask', fix: 'fix', err: 'fix', correction: 'fix', erratum: 'fix', summary: 'sum', tldr: 'sum' };
// "Note: …", "Example: …", "Idea: …", "Ex. 3 shows…" start ordinary sentences: only these short forms also work with a full stop ("Thm. ")
const PREFIX_DOT = new Set(['def', 'defn', 'thm', 'prop', 'lem', 'cor', 'conj', 'pf', 'rmk', 'soln']);
// boxes that start in their title (a name: "Def (Markov chain)"); every other box starts in its body
const TITLE_FIRST = new Set(['def', 'thm', 'prop', 'lem', 'cor']);
const MARKS = {
  todo: { icon: '☐', label: 'To-do', key: '1' }, check: { icon: '⚑', label: 'Double-check', key: '2' }, ask: { icon: '?', label: 'Ask teacher', key: '3' },
  pencil: { icon: '✎', label: 'Try it myself', key: '4' }, star: { icon: '★', label: 'Important / exam', key: '5' }, error: { icon: '✗', label: 'Possible error', key: '6' },
  redo: { icon: '↻', label: 'Redo', key: '7' }
};
const TYPES = [
  ['p', 'Text', 'type, or start with /'], ['h1', 'Heading 1', '#'], ['h2', 'Heading 2', '##'], ['h3', 'Heading 3', '###'], ['math', 'Equation', '$$'],
  ['box:def', 'Definition', 'def:'], ['box:thm', 'Theorem', 'thm:'], ['box:prop', 'Proposition', 'prop:'], ['box:lem', 'Lemma', 'lem:'], ['box:cor', 'Corollary', 'cor:'],
  ['box:proof', 'Proof', 'pf:'], ['box:prob', 'Problem', 'prob:'], ['box:sol', 'Solution', 'sol:'], ['box:claim', 'Claim', 'claim:'], ['box:ex', 'Example', 'ex:'], ['box:pencil', 'Exercise', 'exercise:'], ['box:rmk', 'Remark', 'rmk:'], ['box:intu', 'Intuition', 'intu:'], ['box:motiv', 'Motivation', 'motiv:'], ['box:warn', 'Watch out', 'warn:'],
  ['box:fix', 'Correction', 'fix:'], ['box:sum', 'Summary', 'summary:'], ['box:ask', 'Question for my teacher', 'q:'], ['ink', 'Drawing / diagram', 'draw: · pen, shapes, arrows'], ['table', 'Table', 'grid'], ['image', 'Image', 'paste or upload'],
  ['code', 'Code', '```'], ['divider', 'Divider', '---']
];

// ---------------------------------------------------------------- state
const state = {
  sideSel: new Set(), sideAnchor: null,
  docs: new Map(), docId: null, blocks: new Map(), order: [], editing: null, field: null, side: 'outline', view: 'all',
  hlColor: lsGet('nb.hl') || 'yellow', nums: {}, backlinks: {}, unsub: null, loadedDoc: false, back: [], editingCmt: null,
  sel: new Set(), selAnchor: null, undo: [], redo: [], editBefore: null, markFilter: 'all', showDone: false, closed: JSON.parse(lsGet('nb.closed') || '{}'),
  find: { q: '', hits: [], i: -1, cs: false }, clip: null
};
// ---------------------------------------------------------------- saving: js/saving.js
const {
  lsSafeSet, Store, touchDoc, setSave, PURGING, savePurging, Drive, openVersions, maybeDailyVersion, backupNotebookFile
} = window.NBSaving({
  // small helpers
  esc, now, uid, plainData, BLOB, clone, lsGet, lsSet, fmtAgo,
  // the open note, undo
  state, snap, record, undo,
  // messages, menus and dialogs
  toast, openMenu, modal,
  // the open note: text as shown, numbering
  ordered, sortOrder,
  // notes and blocks
  viewHtml, renderAll, openDoc, get hash() { return hash; }, get renderSide() { return renderSide; }, get fmtDate() { return fmtDate; },
  // drawing
  get INK_CHUNK() { return INK_CHUNK; }, get chunkSig() { return chunkSig; },
  // export
  get saveFile() { return saveFile; },
  // Claude
  get StudyDB() { return StudyDB; }
});

function toast(msg, action, fn) {
  document.querySelectorAll('.toast').forEach(t => t.remove());
  const t = document.createElement('div'); t.className = 'toast'; t.innerHTML = '<span>' + esc(msg) + '</span>' + (action ? '<button>' + esc(action) + '</button>' : '');
  if (action) t.querySelector('button').onclick = () => { t.remove(); fn(); };
  document.body.appendChild(t); setTimeout(() => t.remove(), action ? 6000 : 2600);
}

// ---------------------------------------------------------------- history (undo / redo for block-level changes)
// undo snapshots: drawings copy each stroke shallowly (points are an immutable string), not the whole page through JSON
function snapBlock(b) {
  if (!b || !b.ink || !Array.isArray(b.ink.strokes)) return clone(b);
  const { ink, ...rest } = b; const o = clone(rest);
  const strokes = ink.strokes.map(st => { const c = {}; for (const k in st) if (k[0] !== '_') c[k] = Array.isArray(st[k]) ? st[k].slice() : st[k]; return c; });
  const { strokes: _s, ...ir } = ink; o.ink = Object.assign(clone(ir), { strokes }); o._fast = 1; return o;
}
function snap(ids) { const m = {}; for (const id of ids) m[id] = snapBlock(state.blocks.get(id)); return m; }
function sameSnap(a, b) { // cheap test for drawings; JSON for everything else
  const ka = Object.keys(a), kb = Object.keys(b); if (ka.length !== kb.length) return false;
  for (const id of ka) { const x = a[id], y = b[id]; if (!x || !y) { if (x !== y) return false; continue; }
    if (x._fast || y._fast) { if (!x._fast || !y._fast || !x.ink || !y.ink) return false; const sx = x.ink.strokes || [], sy = y.ink.strokes || []; if (sx.length !== sy.length) return false; for (let i = 0; i < sx.length; i++) if (sx[i].z !== sy[i].z || sx[i].c !== sy[i].c || sx[i].w !== sy[i].w || (sx[i].p || []).length !== (sy[i].p || []).length) return false;
      const { ink: ix, ...rx } = x, { ink: iy, ...ry } = y; const { strokes: a1, ...ox } = ix, { strokes: b1, ...oy } = iy; if (snapJ(rx) !== snapJ(ry) || JSON.stringify(ox) !== JSON.stringify(oy)) return false; }
    else if (snapJ(x) !== snapJ(y)) return false; }
  return true;
}
function snapJ(o) { return JSON.stringify(o, (k, v) => k === 'updated' ? undefined : v); } // clicking in and out of a block only bumps its time: not an undo step
function record(label, before, ids) {
  const after = snap(ids || Object.keys(before));
  if (sameSnap(before, after)) return;
  state.undo.push({ label, before, after, doc: state.docId }); if (state.undo.length > 200) state.undo.shift();
  state.redo = [];
}
// changes made by fn count as one undo step
function oneStep(label, fn) {
  const n = state.undo.length, last = state.undo[n - 1], r = fn(), l = state.undo.slice(last ? state.undo.lastIndexOf(last) + 1 : 0); if (l.length < 2 || l.some(e => e.ink)) return r;
  state.undo.splice(-l.length, l.length, { label, doc: state.docId, before: Object.assign({}, ...l.slice().reverse().map(e => e.before)), after: Object.assign({}, ...l.map(e => e.after)) }); return r;
}
function change(label, ids, fn) {
  // a block being typed in: its typing so far is its own undo step, and the edit restarts from here (else undoing the typing later would also undo this change)
  const ed = state.editing && state.editBefore && !inkEditing(); if (ed) record('edit', state.editBefore, Object.keys(state.editBefore));
  const before = snap(ids); const r = fn(); const extra = Array.isArray(r) ? r : []; const all = [...new Set(ids.concat(extra))]; for (const id of extra) if (!(id in before)) before[id] = null; record(label, before, all);
  if (ed && state.editing && state.editBefore) state.editBefore = snap(Object.keys(state.editBefore));
  return r; }
// Comments and answers arrive while you type and are not part of an edit's undo step: putting back an old copy of a block keeps the threads it has now.
// Only what the undone change itself did to them (e.g. a block turned into a comment) is taken back. was = the other side of that change
function keepThreads(now, to, was, typing) {
  now = now || []; to = to || []; was = was || []; if (typing) return now; const J = JSON.stringify, by = (l, x) => l.find(y => y.id === x.id);
  return to.filter(x => by(now, x) || !by(was, x)).map(x => { const n = by(now, x), w = by(was, x); return n && (!w || J(n) !== J(w)) ? n : x; }).concat(now.filter(x => !by(to, x) && !by(was, x)));
}
function applySnap(m, was, typing) {
  const had = { comments: [], folds: [] }; for (const id of Object.keys(m)) { const b = state.blocks.get(id); if (b) for (const k in had) had[k].push(...(b[k] || [])); }
  for (const [id, b] of Object.entries(m)) {
    if (b) { const nb = clone(b), cur = state.blocks.get(id);
      for (const k in had) { const l = cur ? keepThreads(cur[k], b[k], (was[id] || {})[k], typing) : (b[k] || []).map(x => had[k].find(y => y.id === x.id) || x); if (l.length) nb[k] = clone(l); else delete nb[k]; }
      state.blocks.set(id, nb); Store.saveBlock(state.docId, nb, 0); }
    else if (state.blocks.has(id)) { state.blocks.delete(id); Store.deleteBlock(state.docId, id); }
    const el = $('b-' + id); if (el) { const s = el.querySelector('.slot'); if (s) s.dataset.sig = ''; }
  }
  sortOrder(); renderAll();
}
function undo() {
  if (state.editing && !inkEditing()) stopEdit();
  const e = state.undo.pop(); if (!e) { toast('Nothing to undo'); return; }
  if (e.doc !== state.docId) { toast('That change was in other notes'); return; }
  if (e.ink) { applyInkOp(e, -1); state.redo.push(e); return; }
  if (e.run) { e.run(-1); state.redo.push(e); toast('Undid: ' + e.label); return; } // a change outside the blocks (Recall)
  applySnap(e.before, e.after, e.label === 'edit'); state.redo.push(e); repaintInk(); toast('Undid: ' + e.label);
}
function redo() {
  if (state.editing && !inkEditing()) stopEdit();
  const e = state.redo.pop(); if (!e) { toast('Nothing to redo'); return; }
  if (e.doc !== state.docId) return;
  if (e.ink) { applyInkOp(e, 1); state.undo.push(e); return; }
  if (e.run) { e.run(1); state.undo.push(e); toast('Redid: ' + e.label); return; }
  applySnap(e.after, e.before, e.label === 'edit'); state.undo.push(e); repaintInk(); toast('Redid: ' + e.label);
}

// ---------------------------------------------------------------- numbering, labels, refs
function ordered() { return state.order.map(id => state.blocks.get(id)).filter(Boolean); }
function sortOrder() { state.order = [...state.blocks.values()].sort((a, b) => a.pos - b.pos).map(b => b.id); }
function computeNums() {
  const nums = {}; let n = 0, pn = 0, eq = 0, fig = 0, h1 = 0, h2 = 0, h3 = 0;
  const OWNH = /^\s*((?:\d+|[IVX]+|[A-Z])(?:\.\d+)*)\.?\s+\S/;
  const ownDoc = ordered().some(b => /^h[123]$/.test(b.type) && OWNH.test(b.text || '')); // the notes carry their own section numbers
  for (const b of ordered()) {
    const own = /^h[123]$/.test(b.type) && ((b.text || '').match(OWNH) || (ownDoc && [0, plain(b.text || '').slice(0, 24)]));
    if (own) { if (b.type === 'h1') { h1++; h2 = 0; h3 = 0; } else if (b.type === 'h2') { h2++; h3 = 0; } else h3++; nums[b.id] = { label: '§' + own[1], num: '' }; }
    else if (b.type === 'h1') { h1++; h2 = 0; h3 = 0; nums[b.id] = { label: '§' + h1, num: '' + h1 }; }
    else if (b.type === 'h2') { h2++; h3 = 0; nums[b.id] = { label: '§' + (h1 ? h1 + '.' : '') + h2, num: (h1 ? h1 + '.' : '') + h2 }; }
    else if (b.type === 'h3') { h3++; nums[b.id] = { label: '§' + (h1 ? h1 + '.' : '') + (h2 ? h2 + '.' : '') + h3, num: (h1 ? h1 + '.' : '') + (h2 ? h2 + '.' : '') + h3 }; }
    else if (b.type === 'math') { eq++; nums[b.id] = { label: '(' + eq + ')', num: '' + eq, eq: true }; }
    else if (b.type === 'image' || b.type === 'ink') { fig++; nums[b.id] = { label: 'Figure ' + fig, num: '' + fig }; }
    else if (b.type === 'box') {
      const K = KINDS[b.kind] || KINDS.rmk;
      if (K.own) { pn++; const no = b.no || '' + pn; nums[b.id] = { label: K.label + ' ' + no, num: no }; }
      else if (K.num) { n++; nums[b.id] = { label: K.label + ' ' + n, num: '' + n }; }
      else if (b.kind === 'proof') { const m = (b.title || '').match(/@\[([^\]]+)\]/); nums[b.id] = { label: 'Proof', of: m ? m[1] : null }; }
      else nums[b.id] = { label: K.label + (b.title ? ' (' + plain(b.title).slice(0, 30) + ')' : '') };
    } else if (b.type === 'p' || b.type === 'code' || b.type === 'table' || b.type === 'widget') nums[b.id] = { label: '“' + plain(b.text || b.ask || '').split(/\s+/).slice(0, 4).join(' ') + '…”' };
  }
  for (const id of Object.keys(nums)) if (nums[id].of && nums[nums[id].of]) nums[id].label = 'Proof of ' + nums[nums[id].of].label;
  state.nums = nums;
  const bl = {};
  for (const b of ordered()) { if (b.kind === 'outline') continue; for (const r of refsIn(b)) (bl[r] = bl[r] || []).includes(b.id) || bl[r].push(b.id); } // an outline links to everything; listing it under each block is clutter
  state.backlinks = bl;
}
function plain(src) { return String(src || '').replace(/@\[[^\]]+\]/g, '').replace(/\\\$/g, '\uE003').replace(/[$*_=?`\uE0A0\uE0A1]/g, '').replace(/\uE003/g, '$').replace(/\\([\^~])/g, '$1').replace(/\s+/g, ' ').trim(); }
function srcOf(b) { return (b.text || '') + ' ' + (b.title || '') + ' ' + ((b.img && b.img.cap) || '') + ' ' + (b.rows ? b.rows.flat().join(' ') : '') + ' ' + ((b.ink && b.ink.cap) || ''); }
function refsIn(b) { const out = []; srcOf(b).replace(/@\[([^\]]+)\]/g, (m, id) => { out.push(id); return m; }); return out; }
function refHtml(id) {
  const n = state.nums[id]; const t = state.blocks.get(id);
  if (!t) return '<a class="ref broken" title="This block was deleted">?? deleted</a>';
  const tip = t.title ? plain(t.title) : plain(t.text || '').slice(0, 80);
  return '<a class="ref" data-ref="' + esc(id) + '" href="#b-' + esc(id) + '" title="' + esc(tip) + '">' + esc(n ? n.label : 'here') + '</a>';
}
const ctxHtml = { ref: refHtml };
function textHtml(src) { return C.noteToHtml(src || '', km, ctxHtml); }
function claudeHtml(src) { C.setRealTex(true); try { return textHtml(src); } finally { C.setRealTex(false); } } // Claude's own words: its LaTeX is shown as written
function inlineHtml(src) { return textHtml(src).replace(/^<p>([\s\S]*)<\/p>$/, '$1'); }
// ---------------------------------------------------------------- math: js/math.js
const { eqView, eqEditor, eqRefresh, mathBlockTex, eqRows, textToEq, eqToText, eqSrcOf, eqStore, texParts, texPieces, partialTex, autoLink, RT, autoMathOn, bareTex, formulaSrc, showMath, markMath, CLIP_SRC, richSelText, viewSelCopy, kmacPlain, openPalette, caretAt } = window.NBMath({ state, esc, lsGet, lsSet, MOD, KMAC, km, tidyTex, clipBlocks, closePops, computeNums, convertBlocks, dropBlock, insertAfter, insertBlocksAfter, oneStep, pasteBlocks, placePop, popRect, putImage, redo, revertAuto, selIds, selSource, setSel, stopEdit, toast, typeText, undo });

// ---------------------------------------------------------------- rendering
function boxHead(b) {
  const K = KINDS[b.kind] || KINDS.rmk; const n = state.nums[b.id] || {};
  if (b.kind === 'proof') {
    const m = (b.title || '').match(/^\s*(?:of\s+)?@\[([^\]]+)\]\s*$/);
    const t = m ? 'Proof of ' + refHtml(m[1]) : 'Proof' + (b.title ? (/^of\b/i.test(b.title) ? ' ' + inlineHtml(b.title) : ' (' + inlineHtml(b.title) + ')') : '');
    return '<div class="bh"><span>' + t + '.</span></div>';
  }
  const lab = K.num && n.num != null ? K.label + ' ' + n.num : K.label;
    return '<div class="bh"><span>' + esc(lab) + (b.title ? '' : '.') + '</span>' + (b.title ? '<span class="bt">' + inlineHtml(b.title) + '</span>' : '') + '</div>';
}
function parseTable(src) { return String(src || '').split('\n').map(l => l.trim()).filter(l => l && !/^\|?\s*:?-{2,}/.test(l)).map(l => l.replace(/^\||\|$/g, '').split('|').map(c => c.trim())); }
function rowsOf(b) { if (b.rows && b.rows.length) return b.rows; const r = parseTable(b.text); return r.length ? r : [['', ''], ['', '']]; }
// the languages a code block offers, and what ```name means (user, Nov 14)
const CODE_LANGS = ['python', 'r', 'julia', 'c', 'cpp', 'csharp', 'java', 'kotlin', 'swift', 'go', 'rust', 'javascript', 'typescript', 'html', 'css', 'json', 'yaml', 'sql', 'bash', 'ruby', 'php', 'lua', 'matlab', 'latex', 'markdown', 'text'];
const CODE_ALIAS = { py: 'python', python3: 'python', 'c++': 'cpp', cc: 'cpp', cxx: 'cpp', hpp: 'cpp', h: 'c', 'c#': 'csharp', cs: 'csharp', js: 'javascript', jsx: 'javascript', node: 'javascript', ts: 'typescript', tsx: 'typescript', sh: 'bash', shell: 'bash', zsh: 'bash', console: 'bash', golang: 'go', rs: 'rust', kt: 'kotlin', rb: 'ruby', yml: 'yaml', md: 'markdown', tex: 'latex', jl: 'julia', m: 'matlab', txt: 'text', plain: 'text', plaintext: 'text', xml: 'html' };
function codeLang(x) { x = String(x || '').trim().toLowerCase(); if (!x) return 'python'; return CODE_ALIAS[x] || x; }
function codeHtml(code, lang) { try { if (window.hljs && lang && hljs.getLanguage(lang)) return hljs.highlight(code, { language: lang, ignoreIllegals: true }).value; } catch (e) {} return esc(code); }
function imgSrc(img) { return img.asset ? BLOB(img.asset) : img.data || ''; }
// sizes seen on this device (pictures: [w, h]; interactive boxes: height), so that their room is kept before they have loaded
const Sizes = {
  m: (() => { try { return JSON.parse(lsGet('nb.sizes') || '{}') || {}; } catch (e) { return {}; } })(), t: 0,
  key: img => img.asset ? 'i' + img.asset : img.data ? 'd' + img.data.length + img.data.slice(-24) : '',
  set(k, v) { if (!k || JSON.stringify(this.m[k]) === JSON.stringify(v)) return; delete this.m[k]; this.m[k] = v; clearTimeout(this.t); this.t = setTimeout(() => { const K = Object.keys(this.m); K.slice(0, Math.max(0, K.length - 600)).forEach(x => delete this.m[x]); lsSet('nb.sizes', JSON.stringify(this.m)); }, 500); },
  ratio(img) { const v = this.m[this.key(img)]; return Array.isArray(v) && v[0] > 0 && v[1] > 0 ? ';aspect-ratio:' + +v[0] + '/' + +v[1] : ''; }
};
function viewHtml(b) {
  b = frozen(b);
  const n = state.nums[b.id] || {};
  switch (b.type) {
    case 'h1': case 'h2': case 'h3': return (b.text ? '<span class="secn">' + esc(n.num || '') + '</span>' + inlineHtml(b.text) : '<span class="ph">Heading</span>');
    case 'math': return eqView(b, n.label);
    case 'box': {
      let h = '<div class="bx k-' + esc(b.kind) + (b.kind === 'ask' && b.marks && b.marks.ask && b.marks.ask.done ? ' answered' : '') + '">' + boxHead(b) +
        '<div class="bb">' + (b.text ? textHtml(b.text) : '<span class="ph">' + (b.kind === 'proof' ? 'Write the proof…' : b.kind === 'sol' ? 'Write your solution…' : b.kind === 'ask' ? 'Your question…' : b.kind === 'fix' ? 'What was wrong, and the fix…' : 'Write the statement…') + '</span>') + (b.kind === 'proof' && !window.NBTidy.END.test(b.text || '') ? '<span class="qed">∎</span>' : '') + '</div>';
      const ans = b.marks && b.marks.ask && b.marks.ask.note;
      if (b.kind === 'ask' && ans) h += '<div class="bb" style="border-top:1px dashed var(--line)"><b style="font:600 12px var(--f-ui);color:var(--k-ex)">Answer</b> ' + textHtml(ans) + '</div>';
      const cai = b.kind === 'ask' && b.marks && b.marks.ask && b.marks.ask.ai; if (cai) h += '<div class="bb" style="border-top:1px dashed var(--line)"><b style="font:600 12px var(--f-ui);color:var(--accent)">✦ Claude</b> ' + claudeHtml(cai) + '</div>';
      return h + '</div>';
    }
    case 'code': return '<div class="codeb"><div class="lang">' + esc(b.lang || 'text') + ' <button class="lnk muted" data-copycode="1">Copy</button></div><pre><code>' + (b.text ? markCode(codeHtml(b.text, b.lang), b.text, b.hls) : '<span class="ph">Code…</span>') + '</code></pre></div>';
    case 'table': {
      const rows = rowsOf(b);
      if (!rows.some(r => r.some(c => c))) return '<span class="ph">Empty table — click to fill it in</span>';
      return '<div class="tbl"><table><thead><tr>' + rows[0].map(c => '<th>' + (inlineHtml(c) || '\u200b') + '</th>').join('') + '</tr></thead><tbody>' + rows.slice(1).map(r => '<tr>' + r.map(c => '<td>' + (inlineHtml(c) || '\u200b') + '</td>').join('') + '</tr>').join('') + '</tbody></table></div>';
    }
    case 'image': {
      const img = b.img || {};
      if (!img.asset && !img.data) return '<div class="imgph">' + (img.uploading ? 'Uploading…' : 'No image yet — click to choose one, or paste / drop an image') + '</div>';
      return '<figure><img src="' + esc(imgSrc(img)) + '" alt="' + esc(plain(img.cap || 'Figure')) + '" style="width:' + (img.w || 100) + '%' + Sizes.ratio(img) + '">' + '<figcaption><b>' + esc(n.label || 'Figure') + '.</b> ' + (img.cap ? inlineHtml(img.cap) : '') + '</figcaption></figure>';
    }
    case 'ink': {
      const ink = b.ink || {};
      return '<figure class="inkfig"><div class="dwrap">' + Ink.boxHtml(b, 'view') + '<div class="dgrow" title="Drag to make the drawing taller or shorter"></div></div>' + 
        '<figcaption><b>' + esc(n.label || 'Figure') + '.</b> ' + (ink.cap ? inlineHtml(ink.cap) : '') + '</figcaption></figure>';
    }
    case 'page': return '';
    case 'widget': return '<div class="widget"><div class="wh">' + (b.vk === 'deckanim' ? '◇ Animated visual · ' : b.vk ? '◇ Visual · ' : '✦ Interactive · ') + esc((b.ask || '').slice(0, 80)) + '<span class="grow"></span>' + (b.vk ? '' : '<button class="lnk muted" data-wg="regen">Regenerate</button>') + '</div>' + (b.html ? '<iframe sandbox="allow-scripts" title="Interactive explanation" style="height:' + ((!b.hUser && Sizes.m['w' + b.id]) || b.h || 420) + 'px" data-wid="' + esc(b.id) + '"></iframe><div class="wsize" data-wsize="' + esc(b.id) + '" title="Drag to resize · double-click to fit the content again"><span></span></div>' : b.vk ? '' : '<div class="imgph">Building…</div>') + '</div>';
    case 'divider': return '<hr class="div">';
    default: return b.text ? textHtml(b.text) : '<span class="ph">&#8203;</span>';
  }
}
function backlinksHtml(b) {
  const bl = state.backlinks[b.id]; if (!bl || !bl.length || !['box', 'math', 'image', 'ink', 'h1', 'h2', 'h3'].includes(b.type)) return '';
  return '<div class="backl">↳ used in ' + bl.slice(0, 6).map(refHtml).join(' · ') + '</div>';
}
function marksHtml(b) {
  const m = b.marks || {}; const keys = Object.keys(MARKS).filter(k => m[k]);
  return keys.map(k => '<button class="mk m-' + k + (m[k].done ? ' done' : '') + '" data-mk="' + k + '" title="' + esc(MARKS[k].label + (m[k].note ? ': ' + m[k].note : '') + ' — click for options') + '"><i aria-hidden="true">' + esc(MARKS[k].icon) + '</i><span>' + esc(MARKS[k].label) + '</span></button>').join('');
}
function sigOf(b) {
  const refs = refsIn(b).map(r => (state.nums[r] || {}).label).join('|');
  return JSON.stringify([b.type, b.kind, b.text, b.title, b.lang, b.hls, b.img, b.rows, b.ink && b.ink.strokes && b.ink.strokes.length, b.ink && b.ink.shapes && JSON.stringify(b.ink.shapes), b.ink && b.ink.h, b.ink && b.ink.bg, b.ink && b.ink.cap, b.html && b.html.length, b.marks, (state.nums[b.id] || {}).label, refs, (state.backlinks[b.id] || []).map(x => (state.nums[x] || {}).label).join('|')]);
}
function blockEl(b) {
  let el = $('b-' + b.id);
  if (!el) {
    el = document.createElement('div'); el.id = 'b-' + b.id; el.dataset.id = b.id;
    el.innerHTML = '<div class="gut"><button data-g="add" title="Insert a block" aria-label="Insert a block"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M8 3v10M3 8h10"/></svg></button><button data-g="handle" title="Click for the block menu · drag to move" aria-label="Block menu, drag to move"><svg viewBox="0 0 16 16" fill="currentColor"><circle cx="6" cy="4" r="1.2"/><circle cx="10" cy="4" r="1.2"/><circle cx="6" cy="8" r="1.2"/><circle cx="10" cy="8" r="1.2"/><circle cx="6" cy="12" r="1.2"/><circle cx="10" cy="12" r="1.2"/></svg></button></div>' +
      '<div class="tools"><span class="mks"></span><button class="more" data-g="menu" aria-label="Block menu">⋯</button></div><div class="slot"></div><div class="cmtinline"></div><div class="aislot"></div><div class="xfolds"></div>';
  }
  const hasMarks = b.marks && Object.keys(b.marks).some(k => MARKS[k]);
  const shut0 = el.classList.contains('xf-shut'); el.className = 'blk blk-' + b.type + (state.editing === b.id ? ' editing' : '') + (state.sel.has(b.id) ? ' sel' : '') + (hasMarks ? ' has-marks' : '') + (b.aside ? ' aside' : '') + (viewHidden(b) ? ' hidden-by-view' : '') + Extras.cls(b); if (shut0 && !el.classList.contains('xf-shut')) el._cvw = false; // (its height isn't known yet)
  return el;
}
function viewHidden(b) {
  if (state.view === 'all' || state.editing === b.id) return false;
  if (state.view === 'main') return !!b.aside;
  if (state.view === 'results') return !(/^h[123]$/.test(b.type) || b.type === 'math' || (b.type === 'box' && (RECALL.has(b.kind) || b.kind === 'sum' || b.kind === 'outline' || b.kind === 'fix')));
  if (state.view === 'marked') return !(b.marks && Object.keys(b.marks).some(k => MARKS[k] && !b.marks[k].done)) && !(b.type === 'box' && b.kind === 'ask') && !/\?\?/.test(b.text || '');
  return false;
}
function renderBlock(b) {
  const el = blockEl(b);
  const slot = el.querySelector('.slot');
  el.querySelector('.mks').innerHTML = (b.aside ? '<span class="asidechip" title="Added while reviewing">' + (b.aside.by === 'claude' ? 'Claude aside' : 'Aside') + (b.aside.t ? ' · ' + esc(new Date(b.aside.t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })) : '') + '<button class="lnk" data-merge="1" title="Make this part of the main notes">Merge</button></span>' : '') + marksHtml(b);
  if (b.type === 'page') { renderPage(el, b); markRegions(el, b); return el; }
  if (state.editing === b.id) { if (!slot.querySelector('.ed')) { slot.innerHTML = editorHtml(b); wireEditor(el, b); } }
  else {
    const sig = sigOf(b);
    if (slot.dataset.sig !== sig || slot.querySelector('.ed')) { slot.innerHTML = '<div class="view">' + viewHtml(b) + '</div>' + backlinksHtml(b); slot.dataset.sig = sig; afterView(el, b); }
  }
  const ci = el.querySelector('.cmtinline'); if (cmtInlineOn()) setCmtHtml(ci, (b.comments || []).filter(c => !c.resolved || state.showResolved).map(c => cmtCardM(b, c)).join('')); else if (ci.firstChild) setCmtHtml(ci, ''); // perf: the in-text copies only exist while they're shown
  markAnchors(el, b);
  Extras.bar(el, b); Folds.render(el, b);
  return el;
}
function afterView(el, b) {
  if (b.type === 'ink') { const bx = el.querySelector('.drawbox'); if (bx) Ink.paint(bx, Ink.data(b)); }
  if (b.type === 'widget' && b.html) { const f = el.querySelector('iframe'); if (f) f.srcdoc = widgetDoc(b.html, b.id); VLB.mount(el, b); }
  else if (b.type === 'widget' && b.vk) VLB.mount(el, b);
}
const NBSTATS = { renderAll: 0 };
function renderAll() {
  NBSTATS.renderAll++;
  computeNums();
  const host = $('blocks');
  const list = ordered();
  if (!state.docId) { host.innerHTML = '<div class="empty">Choose notes on the left, or start new ones.</div>'; return; }
  if (state.loadedDoc && host.querySelector('.loading')) host.innerHTML = '';
  const want = new Set(list.map(b => 'b-' + b.id));
  for (const ch of [...host.children]) if (!want.has(ch.id)) ch.remove();
  let prev = null; Extras.compute(list); Extras.btn();
  for (const b of list) {
    const el = renderBlock(b);
    if (prev ? prev.nextSibling !== el : host.firstChild !== el) host.insertBefore(el, prev ? prev.nextSibling : host.firstChild);
    prev = el;
  }
  if (state.view !== 'all' && !list.some(b => !viewHidden(b))) { if (!$('viewEmpty')) { const d = document.createElement('div'); d.id = 'viewEmpty'; d.className = 'empty'; host.appendChild(d); } $('viewEmpty').textContent = state.view === 'results' ? 'No definitions, theorems or equations yet.' : 'Nothing is marked in this note.'; }
  else if ($('viewEmpty')) $('viewEmpty').remove();
  pageMarks(); renderSelbar(); renderCmts(); renderSide(); updateDocStat();
  if (state.find.q && !$('findbar').hidden) runFind(true);
  cvWarm();
}
// ---------------------------------------------------------------- the place on the page: what is being read stays where it is
// take() notes the paragraph at the reading line (a little under the top edge) and where on the screen it is; put() brings it back there after
// something above it changed size. Kept per note on this device (nb.places), so a reload, or a return to the note, opens where you left off.
const Place = {
  last: null, doc: null, set: -1, saveT: 0, raf: 0, moving: false, handT: 0, // moving, handT: you are scrolling right now
  rcp: new Map(),
  on() { return !!state.docId && state.loadedDoc && !isInkDoc() && !document.body.classList.contains('recallmode') && $('blocks').offsetHeight > 0; },
  take() {
    if (!this.on()) return null; const sc = $('scroll'), S = sc.getBoundingClientRect(); if (sc.scrollTop < 4) return { top: 1, at: [] };
    const line = S.top + Math.min(120, S.height / 5), at = [];
    for (const e of $('blocks').children) { if (!e.dataset.id) continue; const q = e.getBoundingClientRect(); if (!q.height || q.bottom <= line) continue; if (q.top >= S.bottom) break; at.push({ id: e.dataset.id, d: Math.round((q.top - S.top) * 10) / 10, f: q.top < line ? Math.round((line - q.top) / q.height * 1e4) / 1e4 : 0, h: q.height, x: e.classList.contains('xf') ? 1 : 0 }); }
    const ed = state.editing && at.find(a => a.id === state.editing), k = ed || at.find(a => !a.x); // a paragraph rather than a details row, which may be about to open or shut
    return at.length ? { at: k && k !== at[0] ? [k, ...at.filter(a => a !== k)] : at } : null;
  },
  put(p) {
    if (!p || !this.on()) return false; const sc = $('scroll'); if (p.top) { if (sc.scrollTop) { sc.scrollTop = 0; this.set = 0; } return true; }
    const a = p.at.find(a => { const e = $('b-' + a.id); return e && e.offsetHeight; }); if (!a) return false; const e = $('b-' + a.id); this.near(e);
    const S = sc.getBoundingClientRect(), q = e.getBoundingClientRect(), line = S.top + Math.min(120, S.height / 5);
    const by = a.f && Math.abs(q.height - a.h) > 1 ? q.top + a.f * q.height - line : q.top - S.top - a.d;
    if (Math.abs(by) >= 1) { sc.scrollTop += by; this.set = sc.scrollTop; } return true;
  },
  // blocks off screen have a guessed height until drawn: draw the ones around this spot now, so that it is found exactly
  near(e) {
    if (!CV) return; const L = []; for (const d of ['previousElementSibling', 'nextElementSibling']) { let x = e, n = 0; while (x && n++ < 14) { L.push(x); x = x[d]; } }
    const T = L.filter(x => x.classList.contains('blk') && !x.style.contentVisibility); if (!T.length) return; T.forEach(x => { x.style.contentVisibility = 'visible'; });
    requestAnimationFrame(() => requestAnimationFrame(() => T.forEach(x => { x.style.contentVisibility = ''; })));
  },
  // run fn, which changes the page, with the paragraph being read (or el, the control just pressed) kept where it is on the screen
  hold(fn, el) {
    const p = el ? null : this.take(), y = el && el().getBoundingClientRect().top; fn();
    const fix = () => { if (!el) return this.put(p); const x = el(); if (x && x.offsetHeight) { const by = x.getBoundingClientRect().top - y; if (Math.abs(by) >= 1) { $('scroll').scrollTop += by; this.set = $('scroll').scrollTop; } } };
    fix(); const st = $('scroll').scrollTop; requestAnimationFrame(() => { if (Math.abs($('scroll').scrollTop - st) < 60) fix(); this.note(); });
  },
  note() { if (this.busy || $('scroll').clientWidth !== this.w) return; /* the width has just changed: what counts is the place before that */ const p = this.take(); if (!p) return; this.last = p; this.doc = state.docId; clearTimeout(this.saveT); this.saveT = setTimeout(() => this.save(), 400); },
  soon() { clearTimeout(this.soonT); this.soonT = setTimeout(() => this.note(), 150); }, // again once the blocks just reached are drawn at their real size
  all() { try { return JSON.parse(lsGet('nb.places') || '{}') || {}; } catch (e) { return {}; } },
  save() {
    clearTimeout(this.saveT); this.saveT = 0; if (!this.last || !this.doc) return; const m = this.all(), a = this.last.at[0]; delete m[this.doc];
    if (!this.last.top && a) m[this.doc] = [a.id, a.d, a.f, Math.round(a.h)]; const k = Object.keys(m); k.slice(0, Math.max(0, k.length - 80)).forEach(x => delete m[x]); lsSet('nb.places', JSON.stringify(m));
  },
  // the note just opened: back to where it was left, or its top
  restore(id) { const v = this.all()[id]; this.doc = id; this.last = Array.isArray(v) ? { at: [{ id: v[0], d: v[1], f: v[2], h: v[3] }] } : { top: 1, at: [] }; if (!this.put(this.last)) $('scroll').scrollTop = 0; },
  // something changed size by itself (a late font or picture, the window, a side panel): hold what was being read before
  keep() { if (this.doc === state.docId && this.last && !this.busy && !this.moving && Date.now() - this.handT > 400) this.put(this.last); }
};
const CV = !!(window.CSS && CSS.supports('content-visibility', 'auto'));
$('scroll').addEventListener('scroll', () => { const y = $('scroll').scrollTop; if (Math.abs(y - Place.set) < 2) { Place.set = -1; return; } Place.set = -1; Place.moving = true; if (!Place.raf) Place.raf = requestAnimationFrame(() => { Place.raf = 0; Place.moving = false; Place.note(); Place.soon(); }); }, { passive: true });
['wheel', 'touchmove', 'keydown'].forEach(t => $('scroll').addEventListener(t, () => { Place.handT = Date.now(); }, { passive: true }));
['pointerup', 'keyup'].forEach(t => document.addEventListener(t, () => Place.soon(), true));
addEventListener('pagehide', () => { Place.note(); Place.save(); });
$('blocks').addEventListener('load', e => { const x = e.target; if (x.tagName !== 'IMG') return; const k = x.closest('.blk'), b = k && state.blocks.get(k.dataset.id); if (b && b.img && x.closest('figure') && x.naturalWidth) Sizes.set(Sizes.key(b.img), [x.naturalWidth, x.naturalHeight]); Place.keep(); }, true);
{ let t = 0; Place.w = $('scroll').clientWidth; if (window.ResizeObserver) new ResizeObserver(() => { const n = $('scroll').clientWidth; if (n === Place.w) return; Place.w = n; pagePlace(); if (!Place.on()) return;
  const p = Place.doc === state.docId && Place.last; if (!p) return; Place.busy = true; Place.put(p); clearTimeout(t); requestAnimationFrame(() => requestAnimationFrame(() => Place.put(p))); // (the comments re-lay out a frame later)
  t = setTimeout(() => { Place.busy = false; Place.put(p); Place.soon(); for (const e of $('blocks').children) e._cvw = false; cvWarm(); }, 160); }).observe($('scroll')); }
const calm = matchMedia('(prefers-reduced-motion:reduce)');
// how to move to a place: near ones glide, far ones (or with reduced motion) are shown at once instead of rushing the whole note past
const glide = by => calm.matches || Math.abs(by) > $('scroll').clientHeight * 1.5 ? 'auto' : 'smooth';
function showEl(el, pad) { // scroll only when el isn't comfortably in view already
  const S = $('scroll').getBoundingClientRect(), m = pad == null ? 60 : pad; let q = el.getBoundingClientRect(); if (q.top >= S.top + m && Math.min(q.bottom, q.top + 160) <= S.bottom - 40) return; const b = el.closest('.blk'); if (b) { Place.near(b); q = el.getBoundingClientRect(); }
  const by = q.top - S.top - Math.max(m, (S.height - Math.min(q.height, S.height * .6)) / 2); $('scroll').scrollBy({ top: by, behavior: glide(by) });
}
// perf: blocks off screen skip layout (content-visibility) with a guessed height until first drawn. While the page is idle, draw each
// block once, a few at a time, so every block's real height is known: jumps, scrolling and the comment column never shift afterwards
let cvWarmQ = null;
function cvWarm() {
  if (cvWarmQ || !CV) return; cvWarmQ = true;
  const idle = f => (window.requestIdleCallback ? requestIdleCallback(f, { timeout: 1500 }) : setTimeout(f, 50));
  const step = () => {
    const todo = [...$('blocks').children].filter(e => !e._cvw && e.classList.contains('blk') && e.offsetParent !== null).slice(0, 40); if (!todo.length) { cvWarmQ = null; return; }
    const p = Place.take(); todo.forEach(e => { e._cvw = true; e.style.contentVisibility = 'visible'; }); Place.put(p); // (not every browser keeps the page still by itself)
    requestAnimationFrame(() => requestAnimationFrame(() => { todo.forEach(e => { e.style.contentVisibility = ''; }); idle(step); }));
  };
  idle(step);
}
function updateDocStat() {
  const m = state.docs.get(state.docId) || {}, t = new Date(m.created || NaN), out = [];
  if (!isNaN(t)) out.push(new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: t.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' }).format(t));
  if (isInkDoc()) { const n = ordered().filter(b => b.type === 'page').length; out.push(n + (n === 1 ? ' page' : ' pages')); }
  $('dstat').textContent = out.join(' · ');
}
// the note a first visit opens with: one line over it that starts your own
function starterBar() {
  const m = state.docs.get(state.docId), el = $('starter'), on = !!(m && m.starter && !lsGet('nb.starterDone')); el.hidden = !on;
  if (on && !el.firstChild) { el.innerHTML = '<span>When you have had a look around, start your own.</span><button class="btn go" data-st="new">New note</button><button class="ib" data-st="x" aria-label="Dismiss" title="Dismiss">✕</button>'; el.onclick = e => { const k = e.target.closest('[data-st]'); if (!k) return; lsSet('nb.starterDone', '1'); starterBar(); if (k.dataset.st === 'new') newDoc(''); }; }
}
// a long title in parts, for showing only (the stored title never changes): "My notes · Lecture 34 — Fri 11/21/25 · Characters; …" is
// { name: 'Lecture 34', topic: 'Characters; …', date: 'Fri 11/21/25', lead: 'My notes', tag: '' }; null when there is nothing to split
const T_LEAD = /^(my (own )?(scribed )?notes|notes|review|lecture notes)$/i, T_NAME = /^(lecture|lec|class|section|recitation|week|chapter|ch|unit|session|seminar|discussion|pset|problem set|homework|hw)\b\.?\s*#?\w*\d/i,
  T_DATE = /^(?:(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*\.?,?\s*)?(?:\d{1,2}[\/.]\d{1,2}(?:[\/.]\d{2,4})?|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{1,2}(?:,?\s*\d{4})?|\d{1,2}\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?(?:,?\s*\d{4})?)$/i;
function splitTitle(title) {
  let t = String(title || '').trim(), tag = ''; const c = t.match(/\s*\(((?:test )?copy(?: \d+)?)\)$/i); if (c) { tag = c[1]; t = t.slice(0, c.index); }
  const parts = t.split(/\s+[·—–]\s+/).filter(Boolean); if (parts.length < 2) return tag && t ? { name: t, topic: '', date: '', lead: '', tag } : null;
  let lead = ''; if (T_LEAD.test(parts[0])) lead = parts.shift();
  if (!T_NAME.test(parts[0]) && t.length < 40) return null; // short enough to read whole
  const name = parts.shift(), at = parts.findIndex(x => T_DATE.test(x)), date = at < 0 ? '' : parts.splice(at, 1)[0];
  return { name, topic: parts.join(' · '), date, lead, tag };
}
// the page's own title: the name, and the topics in a quiet line under it. You type right in those two lines; nothing is swapped for a box, so nothing moves
let titleEd = null; // the title being typed: { id, t: the whole title before, sp, name, rest, out: the whole title now }
function titleShow() {
  const t = $('dtitle'), box = $('dtshow'), on = box.contains(document.activeElement); if (document.activeElement === t) return;
  if (on && titleEd && titleEd.id === state.docId && titleEd.out === t.value) return; // (your own typing)
  if (on) { titleEd = null; document.activeElement.blur(); return; } // (another note, or renamed elsewhere)
  const sp = splitTitle(t.value);
  box.hidden = !sp; t.classList.toggle('asleep', !!sp); t.tabIndex = sp ? -1 : 0; if (!sp) return;
  const b = box.querySelector('b'), s = box.querySelector('span'), rest = titleRest(sp);
  box.title = t.value; if (b.textContent !== sp.name) b.textContent = sp.name; if (s.textContent !== rest) s.textContent = rest; s.hidden = !rest;
}
function titleHides(sp) { // what the lines below say already: the date, if it is the same day, and the section
  const m = state.docs.get(state.docId) || {}, d = new Date(m.created || NaN), n = (sp.date.match(/\d+/g) || []).map(Number);
  return { date: !isNaN(d) && n.includes(d.getDate()), lead: !!sp.lead && sp.lead.toLowerCase() === (m.section || '').toLowerCase() };
}
function titleRest(sp) { const h = titleHides(sp); return [h.lead ? '' : sp.lead, h.date ? '' : sp.date, sp.topic, sp.tag].filter(Boolean).join(' · '); }
// the whole title again from its two lines; the parts that are not shown (the date) stay where they were
function titleJoin(E, name, rest) {
  const { t, sp } = E, h = titleHides(sp); if (name === E.name && rest === E.rest) return t;
  const at = t.indexOf(E.name), k = E.rest ? t.indexOf(E.rest, at + E.name.length) : -1;
  if (rest === E.rest || k >= 0) { const end = k < 0 ? t.length : k, mid = t.slice(at + E.name.length, end), tail = k < 0 ? '' : t.slice(k + E.rest.length); return (t.slice(0, at) + name + (rest ? mid + rest : mid.replace(/\s*[·—–]\s*$/, '')) + tail).replace(/^\s*[·—–]\s*/, '').trim(); }
  let lead = h.lead ? sp.lead : '', tag = '', r = rest;
  if (sp.lead && !h.lead && (r + ' · ').startsWith(sp.lead + ' · ')) { lead = sp.lead; r = r.slice(lead.length).replace(/^ · /, ''); }
  if (sp.tag && (' · ' + r).endsWith(' · ' + sp.tag)) { tag = sp.tag; r = r.slice(0, -tag.length).replace(/ · $/, ''); }
  return [lead, name + (h.date && sp.date ? ' — ' + sp.date : ''), r].filter(Boolean).join(' · ') + (tag ? ' (' + tag + ')' : '');
}
$('dtitle').addEventListener('focus', () => { if ($('dtitle').classList.contains('asleep')) $('dtshow').querySelector('b').focus({ preventScroll: true }); }); $('dtitle').addEventListener('blur', titleShow);
{ const box = $('dtshow'), b = box.querySelector('b'), s = box.querySelector('span'), line = el => el.textContent.replace(/\s+/g, ' ').trim();
  for (const el of [b, s]) {
    try { el.contentEditable = 'plaintext-only'; } catch (e) { el.contentEditable = 'true'; } el.setAttribute('role', 'textbox'); el.setAttribute('spellcheck', 'false'); el.setAttribute('aria-label', el === b ? 'Title' : 'Topics');
    el.addEventListener('focus', () => {
      const t = $('dtitle').value, sp = splitTitle(t); if (!titleEd && sp) titleEd = { id: state.docId, t, sp, name: sp.name, rest: titleRest(sp), out: t }; box.removeAttribute('title');
      if (el === s && s.scrollHeight > s.clientHeight + 2) { box.style.height = box.offsetHeight + 'px'; s.classList.add('all'); } }); // topics cut short are shown whole over the page, which stays where it is
    el.addEventListener('blur', e => { if (el === s) { s.classList.remove('all'); box.style.height = ''; s.scrollTop = 0; } if (box.contains(e.relatedTarget)) return; titleEd = null; setTimeout(titleShow, 0); });
    el.addEventListener('input', () => { const E = titleEd, t = $('dtitle'); if (!E || E.id !== state.docId) return; if (!el.textContent) el.textContent = ''; E.out = titleJoin(E, line(b), line(s)); t.value = E.out; t.dispatchEvent(new Event('input')); });
    el.addEventListener('paste', e => { e.preventDefault(); e.stopPropagation(); document.execCommand('insertText', false, ((e.clipboardData && e.clipboardData.getData('text/plain')) || '').replace(/\s+/g, ' ')); });
    for (const k of ['copy', 'cut', 'drop']) el.addEventListener(k, e => { e.stopPropagation(); if (k === 'drop') e.preventDefault(); });
    el.addEventListener('keydown', e => { if (e.isComposing) return; const mod = e.metaKey || e.ctrlKey, g = getSelection();
      if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); const f = state.order[0]; if (f) startEdit(f, { at: 'start' }); else insertAfter(null, 'p'); return; }
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); el.blur(); return; }
      const down = el === b && !s.hidden && !mod && !e.shiftKey && (e.key === 'ArrowDown' || (e.key === 'ArrowRight' && g.isCollapsed && caretEnd(el, 1))), up = el === s && !mod && !e.shiftKey && (e.key === 'ArrowUp' || (e.key === 'ArrowLeft' && g.isCollapsed && caretEnd(el, 0)));
      if ((down || up) && (/Left|Right/.test(e.key) || caretEdge(el, down))) { e.preventDefault(); const to = down ? s : b, r = document.createRange(); to.focus({ preventScroll: true }); r.selectNodeContents(to); r.collapse(down); g.removeAllRanges(); g.addRange(r); }
      if (mod && /^[biu]$/i.test(e.key)) e.preventDefault(); if (!mod || /^[zyacvxbiu]$/i.test(e.key)) e.stopPropagation(); }); // (typing here is not a shortcut of the notes)
  }
  function caretEnd(el, end) { const g = getSelection(); if (!g.rangeCount) return false; const r = g.getRangeAt(0).cloneRange(), a = document.createRange(); a.selectNodeContents(el); if (end) a.setStart(r.endContainer, r.endOffset); else a.setEnd(r.startContainer, r.startOffset); return !a.toString(); }
  function caretEdge(el, down) { const g = getSelection(), q = g.rangeCount && g.getRangeAt(0).getBoundingClientRect(), p = el.getBoundingClientRect(); return !q || !q.height || (down ? q.bottom > p.bottom - q.height * .7 : q.top < p.top + q.height * .7); }
}
// the top bar names the note only once the page's own title has scrolled away
if (window.IntersectionObserver) new IntersectionObserver(es => { const e = es[es.length - 1]; $('barTitle').classList.toggle('away', !e.isIntersecting); }, { root: $('scroll') }).observe($('dtop'));
// the open note's name in the top bar (the window's title too)
function barTitle() {
  const m = state.docs.get(state.docId), b = $('barTitle'); b.hidden = !m; if (!m) return; const t = m.title || 'Untitled';
  b.querySelector('span').textContent = m.course || ''; b._name = (splitTitle(t) || { name: t }).name; b.title = t; titleShow(); b.setAttribute('aria-label', t + ', go to the top'); document.title = t + ' · Lecture Notebook'; starterBar(); fitBarTitle();
}
// only as much of it as can be read: course and name, the name, its first words ("Lecture 10"), else nothing (never two words cut to a few letters)
function fitBarTitle() {
  const b = $('barTitle'), [course, name] = b.children, cut = x => x.scrollWidth > x.clientWidth + 1; b.classList.remove('short', 'tight'); name.textContent = b._name || '';
  if (cut(course) || cut(name)) b.classList.add('short'); if (cut(name)) name.textContent = (b._name || '').split(/\s*[:–—]\s/)[0]; if (cut(name) && name.clientWidth < 150) b.classList.add('tight');
}
if (window.ResizeObserver) { const o = new ResizeObserver(() => fitBarTitle()); [document.querySelector('header.bar'), $('topf'), $('saveState'), $('chatBtn')].forEach(x => o.observe(x)); }
$('barTitle').onclick = () => $('scroll').scrollTo({ top: 0, behavior: 'smooth' });
// ---------------------------------------------------------------- editors
function editorHtml(b) {
  b = frozen(b);
  const ta = (ph, cls) => '<textarea data-field="text" rows="1" spellcheck="' + (b.type === 'code' ? 'false' : 'true') + '" placeholder="' + esc(ph) + '" class="' + (cls || 'ip-text') + '">' + esc(b.text || '') + '</textarea>';
  const rt = (ph, cls, field) => '<div class="rt ' + (cls || 'ip-text') + '" contenteditable="true" spellcheck="true" data-field="' + (field || 'text') + '" data-ph="' + esc(ph) + '"' + (field === 'title' ? ' data-single="1"' : '') + '>' + RT.html(field === 'title' ? (b.kind === 'proof' ? String(b.title || '').replace(/^\s*(@\[[^\]]+\])\s*$/, 'of $1') : b.title) : b.text) + '</div>';
  const n = state.nums[b.id] || {};
  switch (b.type) {
    case 'h1': case 'h2': case 'h3': return '<div class="ed ip ip-' + b.type + '"><span class="secn">' + esc(n.num || '') + '</span>' + rt('Heading', 'ip-text ip-head') + '</div>';
    case 'math': return eqEditor(b, n.label);
    case 'box': {
      const K = KINDS[b.kind] || KINDS.rmk;
      const lab = b.kind === 'proof' ? 'Proof' : (K.num ? K.label + ' ' + (n.num || '') : K.label);
            return '<div class="ed ip"><div class="bx k-' + esc(b.kind) + '"><div class="bh"><span>' + esc(lab) + '</span>' + rt(b.kind === 'proof' ? 'of Theorem 3 (optional)' : b.kind === 'read' ? 'Source, page' : 'name (optional)', 'ip-title', 'title') + '</div>' +
        '<div class="bb">' + rt(b.kind === 'ask' ? 'What do you want to ask?' : b.kind === 'proof' ? 'Proof steps… write “by Lemma 2” or use @ to refer back' : b.kind === 'fix' ? 'What was wrong, and the correct version…' : 'Statement… $ starts a formula') + (b.kind === 'proof' && !window.NBTidy.END.test(b.text || '') ? '<span class="qed" contenteditable="false">∎</span>' : '') + '</div></div></div>';
    }
    case 'code': {
      const langs = CODE_LANGS.includes(b.lang || 'python') ? CODE_LANGS : CODE_LANGS.concat([b.lang]);
      return '<div class="ed ip"><div class="codeb"><div class="lang"><select data-field="lang" aria-label="Language">' + langs.map(l => '<option' + ((b.lang || 'python') === l ? ' selected' : '') + '>' + l + '</option>').join('') + '</select></div>' + '<div class="codeed"><pre class="codehl" aria-hidden="true"><code>' + markCode(codeHtml(b.text || '', b.lang || 'python'), b.text || '', b.hls) + '\n</code></pre>' + ta('# code', 'ip-text ip-code') + '</div>' + '</div></div>';
    }
    case 'table': {
      const rows = rowsOf(b); const nc = Math.max(...rows.map(r => r.length));
      let h = '<div class="ed ip tedit"><div class="tbl"><table>';
      rows.forEach((r, i) => { h += '<tr>' + Array.from({ length: nc }, (_, j) => '<' + (i === 0 ? 'th' : 'td') + '><div class="rt ip-cell" contenteditable="true" role="textbox" spellcheck="true" data-single="1" data-cell="' + i + ',' + j + '" data-ph="' + (i === 0 ? 'Header' : '') + '" aria-label="Row ' + (i + 1) + ' column ' + (j + 1) + '">' + RT.html(r[j]) + '</div></' + (i === 0 ? 'th' : 'td') + '>').join('') + '</tr>'; });
      return h + '</table></div><div class="tbar"><button class="btn" data-tb="addrow">+ Row</button><button class="btn" data-tb="addcol">+ Column</button><button class="btn" data-tb="delrow" title="Delete the row you’re in">− Row</button><button class="btn" data-tb="delcol" title="Delete the column you’re in">− Column</button></div></div>';
    }
    case 'image': {
      const img = b.img || {}; const has = img.asset || img.data;
      // laid out exactly like the rendered figure (image, then a centred "Figure n. caption" line); the caption is edited in place
      return '<div class="ed ip"><figure class="edfig"><div class="imgwrap">' + (has ? '<img src="' + esc(imgSrc(img)) + '" alt="" style="width:' + (img.w || 100) + '%">' : '<div class="imgph">' + (img.uploading ? 'Uploading…' : 'No image yet') + '</div>') +
        '<div class="imgbar"><button class="btn" data-img="pick">' + (has ? 'Replace' : 'Choose image') + '</button>' + (has ? '<button class="btn" data-img="crop">Crop</button>' + [35, 50, 75, 100].map(w => '<button class="btn' + ((img.w || 100) === w ? ' on' : '') + '" data-img="w" data-w="' + w + '">' + w + '%</button>').join('') + '<button class="btn" data-img="ocr" title="Claude types out what’s written">Transcribe</button><button class="btn" data-img="diagram" title="Claude redraws it as an editable diagram">Diagram</button>' : '') + '</div></div>' +
        '<figcaption><b>' + esc(n.label || 'Figure') + '.</b> <span class="rt ip-cap" contenteditable="true" spellcheck="true" data-field="cap" data-single="1" data-ph="Caption (math works)">' + RT.html(img.cap || '') + '</span></figcaption></figure></div>';
    }
    case 'ink': return Ink.editorHtml(b);
    case 'widget': return '<div class="ed"><div class="row"><input type="text" data-field="ask" value="' + esc(b.ask || '') + '" placeholder="What should the interactive show?" style="flex:1"><button class="btn go" data-wg="regen">Rebuild</button>' + [320, 420, 560].map(h => '<button class="btn" data-wg="h" data-h="' + h + '">' + h + '</button>').join('') + '</div>' + viewHtml(b) + '</div>';
    case 'divider': return '<div class="ed"><hr class="div"></div>';
    default: return '<div class="ed ip">' + rt(state.asideMode && b.aside && !b.text ? 'Aside — ' + (isMac ? '⌘' : 'Ctrl+') + '↵ for a new aside block' : COARSE.matches ? 'Write here' : 'Write here, or type / for a heading, box or equation') + '</div>';
  }
}
function autoSize(ta) { ta.style.height = 'auto'; ta.style.height = ta.scrollHeight + 'px'; }
function wireEditor(el, b) {
  el.querySelectorAll('textarea').forEach(autoSize);
  el.querySelectorAll('.rt').forEach(d => RT.attach(d));
  { const f = el.querySelector('[data-eq]'); if (f) f._was = { v: f.value, text: b.text || '' }; }
  if (b.type === 'ink') Ink.wire(el, b.id, 'block');
  if (b.type === 'widget' && b.html) { const f = el.querySelector('iframe'); if (f) f.srcdoc = widgetDoc(b.html, b.id); }
}
function refreshPreview(b) {
  const el = $('b-' + b.id); if (!el) return;
  if (b.type === 'math') eqRefresh(el, b);
}
// blank lines the rendered note doesn't show (at the start/end of a block, or more than one in a row) are dropped,
// so the editor never shows empty lines that make the block grow when you click into it
function tidyBlank(b) {
  if (!b || !['p', 'box'].includes(b.type) || typeof b.text !== 'string') return false;
  const t = b.text.replace(/\r/g, '').replace(/^[ \t\u00a0]+$/gm, '').replace(/\n{3,}/g, '\n\n').replace(/^\n+|\n+$/g, '');
  if (t === b.text) return false; b.text = t; return true;
}
function startEdit(id, opts) {
  opts = opts || {};
  if (state.editing === id) { focusField(id, opts); return; }
  // keep the spot you clicked exactly where it was on screen (switching to the editor changes heights above and inside the block)
  const sc = $('scroll'); const e0 = $('b-' + id); let anchor = null;
  if (e0 && opts.cy != null) { const r0 = e0.getBoundingClientRect(); anchor = { cy: opts.cy, f: r0.height ? Math.max(0, Math.min(1, (opts.cy - r0.top) / r0.height)) : 0 }; }
  if (state.editing) stopEdit();
  Extras.reveal(id);
  const b = state.blocks.get(id); if (!b) return;
  clearSel();
  if (tidyBlank(b) && !b.id.startsWith('~')) Store.saveBlock(state.docId, b, 0);
  state.editing = id; state.editBefore = snap([id]);
  const el = $('b-' + id); if (el) { const sl = el.querySelector('.slot');
    // the block's real size: not the 80px guess for one that was never drawn, nor the room kept for the block type it just was (both left a gap below it)
    sl.style.minHeight = sl.style.paddingTop = sl.style.paddingBottom = ''; el.style.contentVisibility = 'visible'; setTimeout(() => { el.style.contentVisibility = ''; }, 0);
    // sizes on screen include the page zoom (Aa −/+), CSS sizes don't: convert, or a zoomed page gets a gap below the block you click
    const zk = (el.offsetWidth ? el.getBoundingClientRect().width / el.offsetWidth : 1) || 1;
    const h0 = sl.getBoundingClientRect().height / zk; const er0 = el.getBoundingClientRect(), so0 = sl.getBoundingClientRect().top - er0.top; sl.innerHTML = ''; renderBlock(b);
    if (!['ink', 'image', 'widget'].includes(b.type) && h0) {
      // the editor is laid out by the same rules as the view (.view, .ip); should some block still differ, pad it, so nothing around it moves
      const dt = (so0 - (sl.getBoundingClientRect().top - el.getBoundingClientRect().top)) / zk; if (dt > 0.3) sl.style.paddingTop = dt + 'px';
      const dh = (er0.height - el.getBoundingClientRect().height) / zk; if (dh > 0.3) sl.style.paddingBottom = dh + 'px'; }
    else if (b.type === 'ink' && h0) { const dh = (er0.height - el.getBoundingClientRect().height) / zk; if (dh > 0.3 && dh < 12) sl.style.paddingBottom = dh + 'px'; } }
  if (el && anchor) {
    const r1 = el.getBoundingClientRect();
    const want = anchor.cy != null ? r1.top + anchor.f * r1.height - anchor.cy : r1.top - anchor.top;
    if (Math.abs(want) > 1) sc.scrollTop += want;
    opts = Object.assign({}, opts, { anchored: true });
  }
  focusField(id, opts);
  drawArrowsFor(id);
}
function focusField(id, opts) {
  const el = $('b-' + id); if (!el) return;
  const under = opts.cy != null && !opts.field && !opts.noAtom && document.elementFromPoint(opts.cx, opts.cy), hit = under && under.closest('.rt,textarea[data-field]'); // the part you clicked: the name, a cell, a caption or the text
  const f = hit && el.contains(hit) ? hit : el.querySelector(opts.field ? '[data-field="' + opts.field + '"],[data-cell="' + opts.field + '"]' : '.rt[data-field="text"],textarea[data-field="text"]') || el.querySelector('.rt, textarea, input[data-field]');
  const scr = $('scroll'), st0 = scr.scrollTop;
  if (f) {
    f.focus({ preventScroll: true });
    if (f.classList.contains('ip-code') && opts.cy != null) { // the field lies over the same words, drawn: the caret goes where they were clicked
      const pre = f.parentElement.querySelector('.codehl'); f.style.pointerEvents = 'none'; pre.style.pointerEvents = 'auto'; const cr = caretAt(opts.cx, opts.cy); f.style.pointerEvents = pre.style.pointerEvents = '';
      if (cr && pre.contains(cr.startContainer)) { const r = document.createRange(); r.setStart(pre, 0); r.setEnd(cr.startContainer, cr.startOffset); opts = Object.assign({}, opts, { caret: Math.min(f.value.length, r.toString().length) }); }
    }
    if (opts.anchored && scr.scrollTop !== st0) scr.scrollTop = st0; // some editors (the equation field) scroll themselves into view on focus
    if (opts.caret != null && f.setSelectionRange) { try { f.setSelectionRange(opts.caret, opts.caret); } catch (e) {} } // a given spot in the text (merging blocks)
    else if (f.setSelectionRange && f.value !== undefined && !(opts.cy != null && f.classList && f.classList.contains('rt'))) { const p = opts.at === 'start' ? 0 : f.value.length; try { f.setSelectionRange(p, p); } catch (e) {} }
    else if (opts.math && f.classList && f.classList.contains('rt') && f.querySelectorAll('.matom').length === opts.math.all) RT.openAtom(f.querySelectorAll('.matom')[opts.math.n], { part: opts.math.part });
    // put the cursor where you clicked (not at the very end of a long block)
    else if (opts.cy != null && f.classList && f.classList.contains('rt')) { try { const hit0 = opts.noAtom ? null : document.elementFromPoint(opts.cx, opts.cy), at0 = hit0 && hit0.closest && hit0.closest('.matom');
      if (at0 && f.contains(at0)) { const r = document.createRange(); r.setStartAfter(at0); r.collapse(true); const sl = getSelection(); sl.removeAllRanges(); sl.addRange(r); RT.openAtom(at0, { x: opts.cx, y: opts.cy }); } else { const cr = document.caretRangeFromPoint ? document.caretRangeFromPoint(opts.cx, opts.cy) : (document.caretPositionFromPoint ? (p => { if (!p) return null; const r = document.createRange(); r.setStart(p.offsetNode, p.offset); return r; })(document.caretPositionFromPoint(opts.cx, opts.cy)) : null); if (cr && f.contains(cr.startContainer) && !(cr.startContainer.parentElement && cr.startContainer.parentElement.closest('.matom'))) { cr.collapse(true); const sl = getSelection(); sl.removeAllRanges(); sl.addRange(cr); } else { const at = cr && cr.startContainer.parentElement && cr.startContainer.parentElement.closest('.matom'); const sl = getSelection(); if (at && f.contains(at)) { const r = document.createRange(); r.setStartAfter(at); r.collapse(true); sl.removeAllRanges(); sl.addRange(r); } else if (f.setSelectionRange) { const p = (f.value || '').length; f.setSelectionRange(p, p); } } } } catch (e) {} }
    state.field = f;
  }
  if (!(opts.anchored && under && under.tagName === 'IMG')) showCaret(f || el); // (a click on a tall picture doesn't go down to its caption)
  if (opts.anchored) { const st1 = scr.scrollTop; requestAnimationFrame(() => { if (Math.abs(scr.scrollTop - st1) > 2 && state.editing === id) scr.scrollTop = st1; }); }
}
// the page scrolls for the caret only when the caret is off screen, and then just far enough; from further off, it comes in near the top
function showCaret(f) {
  if (!f || !f.isConnected) return; const sc = $('scroll'), s = sc.getBoundingClientRect(), vv = window.visualViewport, fb = $('findbar');
  const top = s.top + (fb && !fb.hidden ? fb.offsetHeight : 0) + 16, bot = Math.min(s.bottom, vv ? vv.offsetTop + vv.height : s.bottom) - 24; let q = RT.is(f) && caretRect();
  if (!q) { q = f.getBoundingClientRect(); const card = f.closest('.eqsrc'); if (card) q = card.getBoundingClientRect();
    else if (f.classList.contains('ip-code')) { const c = getComputedStyle(f), lh = parseFloat(c.lineHeight) || 23, y = q.top + parseFloat(c.paddingTop) + lh * (f.value.slice(0, f.selectionEnd).split('\n').length - 1); q = { top: y, bottom: y + lh }; } }
  const d = q.bottom > bot ? Math.min(q.bottom - bot, q.top - top) : q.top < top ? q.top - top : 0; if (Math.abs(d) < 1) return;
  sc.scrollTop += Math.abs(d) > s.height / 2 ? q.top - s.top - 140 : d;
}
function stopEdit(keepSel) {
  const id = state.editing; if (!id) return;
  const ic = Ink.ctl[id]; if (ic && ic.commitLabel) ic.commitLabel();
  const ed = $('b-' + id); RT.leave(ed); // finish a formula still being typed before the block closes
  state.editing = null; state.field = null; state.lastAuto = null; closePops();
  const b = state.blocks.get(id);
  if (b) {
    if (b.type === 'box' && !b.text && b.kind !== 'proof' && /[^.]\.\s*$/.test(b.title || '')) { b.text = b.title.trim(); b.title = ''; } // a whole sentence written after "def:" is the statement, not a name
    tidyBlank(b);
    if (b.text && /\b(theorem|thm|definition|defn|def|proposition|prop|lemma|lem|corollary|cor|example|ex|exercise|conjecture|conj|claim|problem|prob|figure|fig|eq|eqn|equation)\.?\s?\(?\d/i.test(b.text)) b.text = autoLink(b.text, id);
    if (b.title && /\d/.test(b.title)) b.title = autoLink(b.title.replace(/^\s*of\s+/i, 'of '), id);
    Store.saveBlock(state.docId, b, 0);
    if (state.editBefore) record('edit', state.editBefore, [id]);
    const el = $('b-' + id); if (el) { el.querySelector('.slot').dataset.sig = ''; const sl = el.querySelector('.slot'); sl.style.minHeight = ''; sl.style.paddingTop = ''; sl.style.paddingBottom = ''; sl.style.marginBottom = ''; }
  }
  state.editBefore = null;
  clearArrows();
  if (keepSel && b) { state.sel = new Set([id]); state.selAnchor = id; }
  if (!(b && renderAfterEdit(b))) renderAll();
  Tidy.left(id);
}
// perf: leaving a block redraws just that block — unless numbering / cross-references changed (then everything, as before)
function renderAfterEdit(b) {
  const el = $('b-' + b.id); if (!el || !el.isConnected || !state.blocks.has(b.id) || state.view !== 'all' || $('viewEmpty') || (state.find.q && !$('findbar').hidden)) return false;
  const was = JSON.stringify([state.nums, state.backlinks]); computeNums();
  if (JSON.stringify([state.nums, state.backlinks]) !== was) return false;
  renderBlock(b); renderSelbar(); renderCmts(); renderSide(); updateDocStat();
  return true;
}

// ---------------------------------------------------------------- block ops
function newBlock(type, extra) {
  const b = Object.assign({ id: uid('b'), type: type, text: '', created: now(), mv: 2 }, extra || {});
  if (type.startsWith('box:')) { b.type = 'box'; b.kind = type.slice(4); }
  if (b.type === 'code' && !b.lang) b.lang = 'python';
  if (b.type === 'image' && !b.img) b.img = { w: 75 };
  if (b.type === 'table' && !b.rows) b.rows = [['', ''], ['', '']];
  if (b.type === 'ink' && !b.ink) b.ink = { w: 1000, h: 420, bg: lsGet('nb.inkbg') || 'plain', strokes: [], shapes: [] };
  return b;
}
function posAfter(id) {
  const i = id ? state.order.indexOf(id) : state.order.length - 1;
  const a = i >= 0 ? state.blocks.get(state.order[i]).pos : 0;
  const nx = state.order[i + 1] ? state.blocks.get(state.order[i + 1]).pos : a + 2048;
  if (nx - a < 1e-6) { renumber(); return posAfter(id); }
  return (a + nx) / 2;
}
function renumber() { ordered().forEach((b, k) => { b.pos = (k + 1) * 1024; Store.saveBlock(state.docId, b, 300); }); }
function insertAfter(id, type, extra, edit) {
  if (!state.docId) return null;
  const b = newBlock(type, extra); b.pos = posAfter(id);
  if (state.asideMode && !b.aside) b.aside = { t: now() };
  state.blocks.set(b.id, b); sortOrder();
  record('add block', { [b.id]: null }, [b.id]);
  Extras.fresh.add(b.id);
  Store.saveBlock(state.docId, b, 0);
  renderAll();
  if (edit !== false) {
    if (b.type === 'image' && !(b.img && (b.img.asset || b.img.data))) { state.imgTarget = b.id; $('fileIn').click(); startEdit(b.id); }
    else startEdit(b.id, b.type === 'box' && TITLE_FIRST.has(b.kind) && !b.title && !b.text ? { field: 'title' } : b.type === 'table' ? { field: '0,0' } : {});
  }
  return b;
}
// the empty line that pasted blocks take the place of
function dropBlock(id) { change('paste', [id], () => { state.blocks.delete(id); Store.deleteBlock(state.docId, id); }); sortOrder(); renderAll(); }
function deleteBlocks(ids, label) {
  if (!ids.length) return;
  if (state.editing && ids.includes(state.editing)) { state.editing = null; state.field = null; }
  const prevId = state.order[Math.max(0, state.order.indexOf(ids[0]) - 1)];
  change(label || (ids.length > 1 ? 'delete ' + ids.length + ' blocks' : 'delete block'), ids, () => { for (const id of ids) { state.blocks.delete(id); Store.deleteBlock(state.docId, id); } });
  sortOrder(); clearSel(); renderAll();
  if (label !== 'delete empty block') toast(ids.length > 1 ? ids.length + ' blocks deleted' : 'Block deleted', 'Undo', undo);
  return prevId !== ids[0] ? prevId : null;
}
function moveBlocks(ids, dir) {
  const sorted = state.order.filter(x => ids.includes(x)); if (!sorted.length) return;
  const first = state.order.indexOf(sorted[0]), last = state.order.indexOf(sorted[sorted.length - 1]);
  const j = dir < 0 ? first - 1 : last + 1; if (j < 0 || j >= state.order.length) return;
  const other = state.blocks.get(state.order[j]);
  change('move', sorted.concat([other.id]), () => {
    const sel = sorted.map(x => state.blocks.get(x));
    const ps = sel.map(b => b.pos).concat([other.pos]).sort((a, b) => a - b);
    const seq = dir < 0 ? sel.concat([other]) : [other].concat(sel);
    seq.forEach((b, k) => { b.pos = ps[k]; Store.saveBlock(state.docId, b, 0); });
  });
  sortOrder(); renderAll();
  if (state.editing) focusField(state.editing, {});
}
// ---------------------------------------------------------------- drag ⠿ to move blocks (v165)
let blkDrag = null, blkDragEnd = 0;
function blkDropTargets(d) { return [...$('blocks').children].filter(el => el.classList.contains('blk') && el.dataset.id && !d.set.has(el.dataset.id) && el.offsetParent && el.offsetHeight); }
function blkDragStart(d) {
  if (state.editing) stopEdit();
  d.ids = state.sel.has(d.id) && state.sel.size > 1 ? selIds() : [d.id]; d.set = new Set(d.ids); d.on = true;
  d.ids.forEach(id => { const el = $('b-' + id); if (el) el.classList.add('dragsrc'); });
  document.body.classList.add('blkdragging');
  d.line = document.createElement('div'); d.line.className = 'blkdrop'; d.line.hidden = true; document.body.appendChild(d.line);
  d.tag = document.createElement('div'); d.tag.className = 'blkdragtag'; d.tag.textContent = d.ids.length > 1 ? d.ids.length + ' blocks' : ((state.nums[d.id] || {}).label || 'Move block'); document.body.appendChild(d.tag);
  try { d.h.setPointerCapture(d.pid); } catch (e) {}
  // keep scrolling while the pointer rests near the top / bottom edge
  d.timer = setInterval(() => { const sc = $('scroll'); if (!sc || d.cy == null) return; const r = sc.getBoundingClientRect(), m = 56;
    const v = d.cy < r.top + m ? -Math.ceil((r.top + m - d.cy) / 4) : d.cy > r.bottom - m ? Math.ceil((d.cy - (r.bottom - m)) / 4) : 0;
    if (v) { sc.scrollTop += v; blkDragMove(d); } }, 16);
}
function blkDragMove(d, e) {
  if (e) { d.cx = e.clientX; d.cy = e.clientY; }
  d.tag.style.left = (d.cx + 14) + 'px'; d.tag.style.top = (d.cy + 10) + 'px';
  const els = blkDropTargets(d); if (!els.length) { d.line.hidden = true; d.before = undefined; return; }
  let before = null; for (const el of els) { const r = el.getBoundingClientRect(); if (d.cy < r.top + r.height / 2) { before = el; break; } }
  d.before = before ? before.dataset.id : null; // null = after the last block
  const ref = before || els[els.length - 1], r = ref.getBoundingClientRect(), br = $('blocks').getBoundingClientRect();
  d.line.hidden = false; d.line.style.left = br.left + 'px'; d.line.style.width = br.width + 'px';
  d.line.style.top = Math.round((before ? r.top - 3 : r.bottom + 1)) + 'px';
}
function blkDragFinish(d, commit) {
  clearInterval(d.timer); if (d.line) d.line.remove(); if (d.tag) d.tag.remove();
  document.body.classList.remove('blkdragging'); (d.ids || []).forEach(id => { const el = $('b-' + id); if (el) el.classList.remove('dragsrc'); });
  try { d.h.releasePointerCapture(d.pid); } catch (e) {}
  if (!commit || d.before === undefined) return;
  // the blocks go between the block before the drop point and d.before (in the full order, so hidden blocks keep their place)
  const rest = state.order.filter(id => !d.set.has(id));
  const at = d.before ? rest.indexOf(d.before) : rest.length; if (at < 0) return;
  const newOrder = rest.slice(0, at).concat(d.ids, rest.slice(at));
  if (newOrder.join() === state.order.join()) return; // dropped where they already were
  const prevId = rest[at - 1], nextId = rest[at];
  let a = prevId ? state.blocks.get(prevId).pos : null, b = nextId ? state.blocks.get(nextId).pos : null;
  if (a != null && b != null && (b - a) / (d.ids.length + 1) < 1e-6) { renumber(); a = state.blocks.get(prevId).pos; b = state.blocks.get(nextId).pos; }
  const k = d.ids.length;
  change(k > 1 ? 'move ' + k + ' blocks' : 'move block', d.ids, () => {
    d.ids.forEach((id, i) => { const bl = state.blocks.get(id); if (!bl) return;
      bl.pos = a != null && b != null ? a + (b - a) * (i + 1) / (k + 1) : a != null ? a + 1024 * (i + 1) : b != null ? b - 1024 * (k - i) : 1024 * (i + 1);
      Store.saveBlock(state.docId, bl, 0); });
  });
  sortOrder(); renderAll();
  if (k > 1) setSel(d.ids);
  d.ids.forEach(id => { const el = $('b-' + id); if (el) { el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 1400); } });
}
document.addEventListener('pointerdown', e => {
  const h = e.target.closest && e.target.closest('#blocks > .blk > .gut [data-g="handle"]'); if (!h || (e.pointerType === 'mouse' && e.button !== 0)) return;
  const id = h.closest('.blk').dataset.id; if (!state.blocks.has(id) || (typeof isInkDoc === 'function' && isInkDoc())) return;
  blkDrag = { id, h, x: e.clientX, y: e.clientY, cx: e.clientX, cy: e.clientY, pid: e.pointerId, on: false };
}, true);
document.addEventListener('pointermove', e => {
  const d = blkDrag; if (!d || e.pointerId !== d.pid) return;
  if (!d.on) { if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 5) return; blkDragStart(d); }
  e.preventDefault(); blkDragMove(d, e);
}, { capture: true, passive: false });
document.addEventListener('pointerup', e => { const d = blkDrag; if (!d || e.pointerId !== d.pid) return; blkDrag = null; if (d.on) { blkDragEnd = Date.now(); blkDragFinish(d, true); } }, true);
document.addEventListener('pointercancel', e => { const d = blkDrag; if (!d || e.pointerId !== d.pid) return; blkDrag = null; if (d.on) blkDragFinish(d, false); }, true);
document.addEventListener('keydown', e => { const d = blkDrag; if (d && d.on && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); blkDrag = null; blkDragEnd = Date.now(); blkDragFinish(d, false); } }, true);
// the click that ends a drag doesn't also select the block
document.addEventListener('click', e => { if (Date.now() - blkDragEnd < 400 && e.target.closest && e.target.closest('[data-g="handle"]')) { e.stopPropagation(); e.preventDefault(); } }, true);
function convertBlocks(ids, type) {
  change('turn into', ids, () => {
    for (const id of ids) {
      const b = state.blocks.get(id); if (!b) continue;
      const from = b.type;
      if (type === 'math' && from !== 'math' && b.text) b.text = textToEq(b.text);
      else if (from === 'math' && type !== 'math' && b.text) b.text = eqToText(b.text);
      if (type.startsWith('box:')) { b.type = 'box'; b.kind = type.slice(4); } else { b.type = type; }
      if (b.type === 'code' && !b.lang) b.lang = 'python';
      if (b.type === 'image' && !b.img) b.img = { w: 75 };
      if (b.type === 'table' && !b.rows) b.rows = b.text ? parseTable(b.text) : [['', ''], ['', '']];
      if (b.type === 'ink' && !b.ink) b.ink = { w: 1000, h: 420, bg: 'plain', strokes: [], shapes: [] };
      b.updated = now(); Store.saveBlock(state.docId, b, 0);
      const el = $('b-' + id); if (el) el.querySelector('.slot').innerHTML = '';
    }
  });
  const one = ids.length === 1 ? state.blocks.get(ids[0]) : null;
  if (one && state.editing === one.id) { renderAll(); state.editing = null; startEdit(one.id, one.type === 'box' && !one.title && TITLE_FIRST.has(one.kind) ? { field: 'title' } : {}); }
  else renderAll();
  if (one && one.type === 'image' && !(one.img.asset || one.img.data)) { state.imgTarget = one.id; $('fileIn').click(); }
}
// ---------------------------------------------------------------- 💬 a block becomes a comment, and back (v161)
// The block leaves the page and becomes a margin comment on the nearest block above it (or below, if it was first).
// The card keeps the colour and name of the type it was (Theorem, Equation, Code…); "↩ Block" puts it back as it was,
// with any edits made to the comment's text. One undo step either way.
const CMT_FROM_OK = new Set(['p', 'h1', 'h2', 'h3', 'math', 'box', 'code', 'table']);
function canBeComment(id) { const b = state.blocks.get(id); return !!(b && CMT_FROM_OK.has(b.type) && !b.pdf); }
function fromColor(f) {
  const k = f.kind || '';
  if (f.type === 'box') return k === 'def' ? 'var(--k-def)' : /^(thm|prop|lem|cor|conj|claim)$/.test(k) ? 'var(--k-thm)' : k === 'ex' ? 'var(--k-ex)' : k === 'pencil' ? 'var(--k-pencil)'
    : /^(warn|fix)$/.test(k) ? 'var(--k-warn)' : /^(rmk|intu)$/.test(k) ? 'var(--k-rmk)' : k === 'motiv' ? 'var(--k-motiv)' : k === 'ask' ? 'var(--ask)' : k === 'proof' ? 'var(--muted)' : 'var(--accent)';
  return /^h[123]$/.test(f.type) ? 'var(--accent)' : f.type === 'math' ? 'var(--tok-k)' : f.type === 'code' ? 'var(--tok-f)' : f.type === 'table' ? 'var(--tok-n)' : 'var(--muted)';
}
function fromName(f, full) {
  const t = f.type === 'box' ? ((KINDS[f.kind] || {}).label || 'Box') : ((TYPES.find(x => x[0] === f.type) || [])[1] || 'Text');
  if (!full) return t;
  const lab = f.type === 'box' ? (f.label || t) : f.type === 'math' && f.label ? 'Equation ' + f.label : t;
  return lab + (f.title && !lab.includes(f.title) ? ' (' + f.title + ')' : '');
}
const FENCE = '```';
function blockToCmtText(b) {
  if (b.type === 'math') return eqToText(b.text || '');
  if (b.type === 'code') return FENCE + (b.lang || '') + '\n' + (b.text || '') + '\n' + FENCE;
  if (b.type === 'table') return rowsOf(b).map(r => '| ' + r.join(' | ') + ' |').join('\n');
  return b.text || '';
}
function cmtTextToBlock(nb, t) {
  if (nb.type === 'math') nb.text = textToEq(t);
  else if (nb.type === 'code') nb.text = t.replace(/^\s*```[^\n]*\n?/, '').replace(/\n?```\s*$/, '');
  else if (nb.type === 'table') { const r = parseTable(t); if (r.length) { nb.rows = r; nb.text = ''; } }
  else nb.text = t;
}
function blocksToComments(ids) {
  ids = state.order.filter(x => ids.includes(x) && canBeComment(x));
  if (!ids.length) { toast('Text, headings, equations, boxes, code and tables can become comments'); return; }
  const gone = new Set(ids);
  // each block goes to the nearest block above that stays (else the nearest below)
  const plan = ids.map(id => { const i = state.order.indexOf(id); let host = null, below = false;
    for (let j = i - 1; j >= 0 && !host; j--) if (!gone.has(state.order[j])) host = state.order[j];
    if (!host) for (let j = i + 1; j < state.order.length && !host; j++) if (!gone.has(state.order[j])) { host = state.order[j]; below = true; }
    return { id, host, below }; });
  if (plan.some(x => !x.host)) { toast('A comment needs a block to sit next to — add another block first'); return; }
  if (state.editing) stopEdit();
  computeNums();
  const hosts = [...new Set(plan.map(x => x.host))]; const made = [];
  change(ids.length > 1 ? 'turn ' + ids.length + ' blocks into comments' : 'turn into comment', ids.concat(hosts), () => {
    for (const { id, host, below } of plan) {
      const b = state.blocks.get(id), hb = state.blocks.get(host); if (!b || !hb) continue;
      const keep = clone(b); delete keep.comments;
      const text = blockToCmtText(b);
      const c = { id: uid('c'), quote: '', text, who: 'me', created: now(),
        from: { id: b.id, type: b.type, kind: b.kind || null, title: b.title || '', label: (state.nums[id] || {}).label || '', below, text, block: keep } };
      made.push(c.id);
      hb.comments = (hb.comments || []).concat([c], b.comments || []); // the block's own comment threads move with it
      Store.saveBlock(state.docId, hb, 0);
      state.blocks.delete(id); Store.deleteBlock(state.docId, id);
    }
  });
  sortOrder(); clearSel();
  if (document.body.classList.contains('nocmts')) setCmtsHidden(false);
  state.activeCmt = made[0] || null; renderAll();
  toast(ids.length > 1 ? ids.length + ' blocks turned into comments' : 'Turned into a comment — ↩ Block on the card puts it back', 'Undo', undo);
}
function commentToBlock(hb, c) {
  const f = c.from; if (!f || !f.block || !state.blocks.has(hb.id)) return;
  if (state.editing) stopEdit();
  const nb = clone(f.block); nb.id = state.blocks.has(f.id) ? uid('b') : f.id;
  if ((c.text || '') !== (f.text || '')) cmtTextToBlock(nb, c.text || ''); // edited while it was a comment: keep the edits
  // back where it was, if that spot is still next to the same block; else right after (or before) it
  const i = state.order.indexOf(hb.id), prev = state.blocks.get(state.order[i - 1]), next = state.blocks.get(state.order[i + 1]);
  const p0 = f.block.pos;
  if (!f.below) nb.pos = p0 > hb.pos && (!next || p0 < next.pos) ? p0 : posAfter(hb.id);
  else nb.pos = p0 < hb.pos && (!prev || p0 > prev.pos) ? p0 : ((prev ? prev.pos : hb.pos - 2048) + hb.pos) / 2;
  const thread = (c.replies || []).filter(r => r && r.text && !r.pending);
  if (thread.length) nb.comments = [{ id: uid('c'), quote: '', text: '', who: 'me', created: c.created, replies: thread }]; // its replies stay with it
  change('comment back to block', [hb.id], () => {
    hb.comments = (hb.comments || []).filter(x => x.id !== c.id); Store.saveBlock(state.docId, hb, 0);
    state.blocks.set(nb.id, nb); Store.saveBlock(state.docId, nb, 0);
    return [nb.id];
  });
  if (state.activeCmt === c.id) state.activeCmt = null;
  sortOrder(); renderAll();
  const el = $('b-' + nb.id); if (el) { el.classList.add('flash'); el.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); setTimeout(() => el.classList.remove('flash'), 1500); }
  toast('Back in the notes as a ' + fromName(f), 'Undo', undo);
}
function duplicateBlocks(ids) {
  const sorted = state.order.filter(x => ids.includes(x)); let after = sorted[sorted.length - 1]; const made = [];
  for (const id of sorted) { const c = clone(state.blocks.get(id)); delete c.comments; c.id = uid('b'); c.pos = posAfter(after); state.blocks.set(c.id, c); sortOrder(); Store.saveBlock(state.docId, c, 0); made.push(c.id); after = c.id; }
  const before = {}; made.forEach(id => before[id] = null); record('duplicate', before, made);
  renderAll(); setSel(made);
}

// ---------------------------------------------------------------- block selection
function setSel(ids, anchor) { state.sel = new Set(ids); state.selAnchor = anchor || ids[0] || null; document.querySelectorAll('.blk').forEach(el => el.classList.toggle('sel', state.sel.has(el.dataset.id))); renderSelbar(); }
function clearSel() { if (!state.sel.size) return; state.sel = new Set(); document.querySelectorAll('.blk.sel').forEach(el => el.classList.remove('sel')); renderSelbar(); }
function selIds() { return state.order.filter(id => state.sel.has(id)); }
function renderSelbar() {
  TopBar.soon();
  const bar = $('selbar'); const n = state.sel.size;
  if (n < 2 || state.editing) { bar.hidden = true; document.body.classList.remove('hasSelbar'); return; } // one block: its own menu has everything
  bar.hidden = false; document.body.classList.add('hasSelbar');
  bar.innerHTML = '<span class="cnt">' + n + ' blocks</span><button data-s="ask">Ask</button><button data-s="mark">Mark</button><button data-s="turn">Turn into</button><button data-s="copy">Copy</button><button data-s="del">Delete</button><button data-s="more" aria-label="More actions" title="More">⋯</button><button data-s="x" aria-label="Clear selection" title="Clear selection (Esc)">✕</button>';
}
$('selbar').addEventListener('mousedown', e => e.preventDefault());
$('selbar').addEventListener('click', e => {
  const b = e.target.closest('[data-s]'); if (!b) return; const ids = selIds();
  switch (b.dataset.s) {
    case 'ask': askHere(); break;
    case 'turn': openMenu(b, turnItems(ids)); break;
    case 'mark': openMarkMenu(b, ids); break;
    case 'copy': copyBlocks(ids); break;
    case 'del': deleteBlocks(ids); break;
    case 'more': openBlockMenu(ids[0], b); break;
    case 'x': clearSel(); break;
  }
});
function copyBlocks(ids, cut) {
  const blocks = ids.map(id => clone(state.blocks.get(id))); computeNums();
  // the clipboard gets what you see — references as their labels, math as LaTeX, no ==highlight== markup — plus formatted HTML;
  // state.clip keeps the blocks themselves for pasting them back into the notes
  const lab = (v) => String(v || '').replace(/@\[([^\]]+)\]/g, (m, id) => (state.nums[id] || {}).label || m), pt = (v) => kmacPlain(lab(v).replace(/==(?:\{[a-z]+\})?([\s\S]*?)==/g, '$1'));
  const pl = [], hs = [];
  for (const b of blocks) {
    const v = $('b-' + b.id) && $('b-' + b.id).querySelector('.view'); let x = null;
    if (v && b.type !== 'code') { const r = document.createRange(); r.selectNodeContents(v); try { x = viewSelCopy(r); } catch (e) { x = null; } }
    if (x && x.plain.trim()) pl.push(x.plain);
    else if (b.type === 'box') pl.push((KINDS[b.kind] ? KINDS[b.kind].label : '') + (b.title ? ' (' + pt(b.title) + ')' : '') + ': ' + pt(b.text));
    else if (b.type === 'table') pl.push(rowsOf(b).map(r => r.map(pt).join('\t')).join('\n'));
    else if (b.type === 'code') pl.push(String(b.text || ''));
    else if (b.text) pl.push(pt(b.text));
    if (v) { const c = v.cloneNode(true); c.querySelectorAll('button,.lang,.mks,.cmtinline,.katex-mathml,input,textarea,canvas').forEach(k => k.remove()); hs.push(b.type === 'code' ? '<pre><code>' + esc(b.text || '') + '</code></pre>' : '<div>' + c.innerHTML + '</div>'); }
  }
  const text = pl.join('\n\n');
  state.clip = { text, blocks };
  // the blocks themselves ride along in the formatted copy, so they paste back as blocks anywhere in the notebook (other notes, tabs, after a reload)
  const tag = '<span data-nbblocks="' + encodeURIComponent(JSON.stringify({ v: 1, blocks: blocks.map(b => { const c = clone(b); delete c.comments; return c; }) })) + '"></span>';
  const msg = (cut ? 'Cut ' : 'Copied ') + ids.length + ' block' + (ids.length > 1 ? 's' : '');
  if (copyNow(text, tag + hs.join(''))) toast(msg); else copyText(text, msg, tag + hs.join(''));
  if (cut) deleteBlocks(ids, 'cut');
}
function pasteCatcher() {
  let pc = document.getElementById('pasteCatcher');
  if (!pc) { pc = document.createElement('div'); pc.id = 'pasteCatcher'; pc.contentEditable = 'true'; pc.tabIndex = -1; pc.setAttribute('aria-hidden', 'true'); pc.style.cssText = 'position:fixed;left:-9999px;top:0;width:1px;height:1px;overflow:hidden;opacity:0'; document.body.appendChild(pc);
    pc.addEventListener('blur', () => { pc.textContent = ''; }); pc.addEventListener('input', () => { pc.textContent = ''; }); }
  return pc;
}
// blocks copied in this notebook, from a paste's clipboard (or this page's last copy); null for anything else
function clipBlocks(cd) {
  if (!cd) return null;
  const html = cd.getData('text/html') || ''; const m = html.match(/data-nbblocks="([^"]*)"/);
  if (m) { try { const j = JSON.parse(decodeURIComponent(m[1].replace(/&amp;/g, '&'))); if (j && Array.isArray(j.blocks) && j.blocks.length) return j.blocks; } catch (e) {} }
  const t = cd.getData('text/plain'); if (state.clip && t && RT.clipNorm(t) === RT.clipNorm(state.clip.text)) return state.clip.blocks;
  return null;
}
function pasteBlocks(afterId, list) {
  list = list || (state.clip && state.clip.blocks); if (!list || !list.length) return false;
  let after = afterId || state.order[state.order.length - 1]; const made = [];
  // each block as it was copied (paragraphs are not joined)
  for (const src of list.map(clone)) { const c = clone(src); c.id = uid('b'); c.pos = posAfter(after); delete c.comments; state.blocks.set(c.id, c); sortOrder(); Store.saveBlock(state.docId, c, 0); made.push(c.id); after = c.id; }
  const before = {}; made.forEach(id => before[id] = null); record('paste', before, made); renderAll(); setSel(made); return true;
}

// ---------------------------------------------------------------- docs
function openDoc(id) {
  if (state.docId === id) return;
  if (state.courseDoc) commitCourse();
  Place.note(); Place.save(); Store.flushAll(); stopEdit(); clearSel();
  if (state.unsub) { state.unsub(); state.unsub = null; }
  state.docId = id; state.blocks = new Map(); state.order = []; state.loadedDoc = false; state.undo = []; state.redo = [];
  lsSet('nb.last', id);
  $('blocks').innerHTML = '<div class="loading">Opening…</div>';
  const m = state.docs.get(id) || {};
  $('dtitle').value = m.title || ''; $('dcourse').value = m.course || ''; inkDocBar(); $('dlink').innerHTML = docLinkHtml();
  $('side').classList.remove('open');
  state.unsub = Store.watchBlocks(id, (list, meta) => {
    if (state.docId !== id) return;
    let changed = false;
    for (const d of list) {
      if (!d || !d.id) continue;
      if (meta.changed && !meta.changed.has(d.id) && state.blocks.has(d.id)) continue; // same as the last delivery
      if (d.id === state.editing && meta.changed && state.loadedDoc && state.blocks.has(d.id) && !(d.rv && Store.mine.has(d.rv))) editConflict(d);
      if (Store.timers[id + '/' + d.id] || Store.pending[id + '/' + d.id]) continue; // our own unsaved / in-flight change wins
      if (d.id === state.editing && state.blocks.has(d.id)) { // keep the editor, but take comment changes made elsewhere
        const cur = state.blocks.get(d.id); if (JSON.stringify(cur.comments || []) !== JSON.stringify(d.comments || [])) { cur.comments = JSON.parse(JSON.stringify(d.comments || [])); const el = $('b-' + d.id); if (el) { el.querySelector('.cmtinline').innerHTML = (cur.comments || []).filter(x => !x.resolved || state.showResolved).map(x => cmtCard(cur, x)).join(''); markAnchors(el, cur); } renderCmts(); }
        continue;
      }
      const cur = state.blocks.get(d.id);
      if (!cur || JSON.stringify(clone(cur)) !== JSON.stringify(d)) { state.blocks.set(d.id, JSON.parse(JSON.stringify(d))); changed = true; }
    }
    if (!meta.hasPendingWrites && !meta.fromCache) {
      const ids = new Set(list.map(d => d.id));
      for (const k of [...state.blocks.keys()]) if (!ids.has(k) && !(meta.hold && meta.hold.has(k)) && k !== state.editing && !Store.timers[id + '/' + k] && !(Store.chains[id + '/' + k] && state.blocks.get(k)._fresh)) { state.blocks.delete(k); changed = true; }
    }
    const first = !state.loadedDoc; state.loadedDoc = true;
    if (changed || first) { sortOrder(); if (first) { if (!Tidy.all()) renderAll(); Place.restore(id); } else Place.hold(renderAll); }
    if (first && !state.blocks.size && !meta.fromCache && !Object.keys(Store.pending).concat(Object.keys(Store.timers)).some(k => k.startsWith(id + '/'))) { if (isInkDoc(id)) addPage(null, true); else insertAfter(null, 'p'); } // (not while the note's own blocks are still being saved, e.g. just loaded from Drive)
    if (first) { const hash = location.hash.match(/^#b-(.+)$/); if (hash) jumpTo(hash[1], true); maybeDailyVersion(id); }
  });
  renderSide(); Panel.onDocChange(); updateDocStat();
  if (document.body.classList.contains('recallmode')) setNoteView('recall'); // stays in Recall while you step through notes
  const cb0 = $('cflBar'); if (cb0) cb0.remove();
}
// Notes | Recall: the two views of a note (js/recall.js draws the second one)
function setNoteView(v) {
  const on = v === 'recall' && !!state.docId && !isInkDoc(), was = document.body.classList.contains('recallmode'), sc = $('scroll'), id = state.docId; if (state.editing) stopEdit(); clearSel();
  if (on && !was) { Place.note(); Place.save(); } else if (was && Place.rcd) Place.rcp.set(Place.rcd, sc.scrollTop); Place.rcd = on ? id : null; // each view keeps its own place
  state.noteView = on ? 'recall' : 'notes';
  document.body.classList.toggle('recallmode', on);
  document.querySelectorAll('#viewSeg [data-nv]').forEach(b => b.setAttribute('aria-pressed', String((b.dataset.nv === 'recall') === on)));
  if (window.RecallView) { if (on) { const y = Place.rcp.get(id) || 0; sc.scrollTop = 0; const p = window.RecallView.show(id); if (y && p) p.then(() => { if (Place.rcd === id && sc.scrollTop < 2) sc.scrollTop = y; }); } else window.RecallView.hide(); }
  if (!on) { layoutCmts(); if (was && Place.on()) { if (Place.doc === id) Place.put(Place.last); else Place.restore(id); } }
}
$('viewSeg').addEventListener('click', e => { const b = e.target.closest('[data-nv]'); if (b) setNoteView(b.dataset.nv); });
// the block you're typing in was changed in another tab / on another device: ask which version to keep (instead of silently overwriting theirs)
function editConflict(theirs) {
  const id = theirs.id, cur = state.blocks.get(id); if (!cur) return;
  const body = x => { const o = clone(x) || {}; delete o.comments; delete o.updated; delete o.rv; delete o.qa; return JSON.stringify(o); };
  const before = state.editBefore && state.editBefore[id];
  if (body(theirs) === body(cur) || (before && body(theirs) === body(before))) return;
  let bar = $('cflBar');
  if (!bar) { bar = document.createElement('div'); bar.id = 'cflBar'; bar.className = 'cflbar'; bar.setAttribute('role', 'alert'); document.body.appendChild(bar); bar.addEventListener('mousedown', e => e.preventDefault()); }
  bar._c = { id, doc: state.docId, theirs: JSON.parse(JSON.stringify(theirs)) };
  bar.innerHTML = '<span>This block was just changed on another device or tab.</span><button data-cf="mine">Keep mine</button><button data-cf="theirs">Take theirs</button>';
  bar.onclick = e => {
    const k = e.target.closest('[data-cf]'); if (!k) return; const c = bar._c; bar.remove(); if (c.doc !== state.docId) return;
    const b = state.blocks.get(c.id);
    if (k.dataset.cf === 'mine') { if (b) Store.saveBlock(state.docId, b, 0); return; }
    const key = state.docId + '/' + c.id; clearTimeout(Store.timers[key]); delete Store.timers[key];
    if (state.editing === c.id) { const el = $('b-' + c.id); if (el) RT.closeAllSrc(el, null); state.editing = null; state.field = null; state.editBefore = null; closePops(); clearArrows(); }
    const t = c.theirs; if (b) t.comments = b.comments; state.blocks.set(c.id, t); Store.saveBlock(state.docId, t, 0);
    const el = $('b-' + c.id); if (el) { const sl = el.querySelector('.slot'); if (sl) { sl.dataset.sig = ''; sl.innerHTML = ''; } }
    sortOrder(); renderAll(); toast('Took the other version');
  };
}
async function renameCourse(g, v) {
  const old = g === 'No course' ? '' : g; v = String(v || '').trim(); if (v === old) return;
  const list = [...state.docs.values()].filter(d => (d.course || '') === old);
  list.forEach(d => { d.course = v; }); Store.saveDocs(list);
  if (list.some(d => d.id === state.docId)) $('dcourse').value = v;
  const C = state.closed, nv = v || 'No course';
  for (const k of Object.keys(C)) { if (k === g) { C[nv] = C[k]; delete C[k]; } else if (k.startsWith('§' + g + '/')) { C['§' + nv + k.slice(g.length + 1)] = C[k]; delete C[k]; } }
  lsSet('nb.closed', JSON.stringify(C));
  const ok = Panel.slug(old), nk = Panel.slug(v);
  if (ok !== nk) {
    const merge = (a, b) => { const out = (a || []).slice(); for (const r of b || []) if (!out.some(x => x.id === r.id)) out.push(r); return out; };
    try {
      if (Store.mode === 'db') {
        const od = await Store.db.doc('courses/' + ok).get(); const o = od.exists ? plainData(od) : null;
        if (o) {
          const nd = await Store.db.doc('courses/' + nk).get(); const n = nd.exists ? plainData(nd) : {};
          await Store.db.doc('courses/' + nk).set(Object.assign({}, o, n, { name: v, readings: merge(n.readings, o.readings), updated: now() }));
          try { const a = await Store.db.collection('courses/' + ok + '/ann').get(); for (const x of a.docs) await Store.db.doc('courses/' + nk + '/ann/' + x.id).set(plainData(x)); } catch (e) {}
          await Store.db.doc('courses/' + ok).delete().catch(() => {});
        }
      } else {
        const o = JSON.parse(lsGet('nb.read.' + ok) || 'null');
        if (o) { if (lsSafeSet('nb.read.' + nk, JSON.stringify(merge(JSON.parse(lsGet('nb.read.' + nk) || '[]'), o)))) localStorage.removeItem('nb.read.' + ok); }
        const pre = 'nb.ann.' + ok + '.'; const ks = []; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.startsWith(pre)) ks.push(k); }
        for (const k of ks) { const nkk = 'nb.ann.' + nk + '.' + k.slice(pre.length); if (lsGet(nkk) == null && lsSafeSet(nkk, lsGet(k))) localStorage.removeItem(k); }
      }
    } catch (e) { toast('Renamed — but couldn’t move this course’s readings (' + ((e && e.code) || 'offline') + '). Try renaming again.'); }
  }
  SideReads.m.delete(ok); SideReads.m.delete(nk); if (Panel._loaded === ok || Panel._loaded === nk) Panel._loaded = null;
  if (Panel.course != null && Panel.slug(Panel.course) === ok) Panel.course = v;
  renderSide(); Panel.onDocChange();
}
function courseNames() { const s = new Set(); for (const d of state.docs.values()) if (!d.trashed && d.course) s.add(d.course); return [...s].sort(); }
function newDoc(course, opts) {
  opts = opts || {};
  const cur = state.docs.get(state.docId);
  course = course !== undefined ? course : ((cur && cur.course) || '');
  const same = [...state.docs.values()].filter(d => !d.trashed && !d.folder && !d.starter && (d.course || '') === course);
  const top = Math.max(0, ...same.map(d => { const k = /\blecture\s+(\d+)/i.exec(d.title || ''); return k ? +k[1] : 0; }));
  const n = top ? top + 1 : same.length + 1; // after the highest "Lecture N" in this course
  const title = opts.blank ? '' : 'Lecture ' + n;
  const m = { id: uid('d'), title, course, created: now(), updated: now() };
  const sec = opts.section !== undefined ? opts.section : (cur && !cur.trashed && (cur.course || '') === course ? cur.section : ''); if (sec) m.section = sec;
  if (opts.ink) { m.kind = 'ink'; m.bg = lsGet('nb.pagebg') || 'lines'; }
  state.docs.set(m.id, m); Store.saveDoc(m); openDoc(m.id);
  setTimeout(() => { if (opts.blank) $('dtitle').focus(); }, 60);
}
function trashDoc(id) { trashDocs([id]); }
function trashDocs(ids) {
  const ms = ids.map(id => state.docs.get(id)).filter(m => m && !m.trashed); if (!ms.length) return;
  const t = now(), set = new Set(ms.map(m => m.id)); const cur = state.docs.get(state.docId);
  ms.forEach(m => { m.trashed = t; }); Store.saveDocs(ms);
  for (const id of set) state.sideSel.delete(id);
  if (set.has(state.docId)) { const live = liveDocs(); const next = live.find(d => cur && (d.course || '') === (cur.course || '')) || live[0]; if (next) openDoc(next.id); else newDoc(cur ? cur.course || '' : ''); }
  renderSide();
  toast(ms.length > 1 ? 'Moved ' + ms.length + ' notes to Trash' : 'Moved “' + (ms[0].title || 'Untitled') + '” to Trash', 'Undo', () => {
    const back = [...set].map(id => state.docs.get(id)).filter(Boolean); back.forEach(m => { delete m.trashed; }); Store.saveDocs(back); renderSide();
  });
}
function restoreDoc(id) { const m = state.docs.get(id); if (!m) return; delete m.trashed; Store.saveDoc(m); renderSide(); toast('Restored “' + (m.title || 'Untitled') + '”'); }
async function purgeDoc(id, tries) {
  PURGING.add(id); savePurging(); if (state.docs.delete(id)) renderSide();
  try { await Store.purgeDoc(id); PURGING.delete(id); savePurging(); }
  catch (e) { if ((tries || 0) < 5) setTimeout(() => purgeDoc(id, (tries || 0) + 1), 15000 * ((tries || 0) + 1)); else setSave('warn', 'Couldn’t finish deleting a note (' + ((e && e.code) || 'offline') + ')'); }
}
// empty courses and sections (user, Nov 14: making a course or section shouldn't make a lecture): a hidden "folder" entry in the
// notes list (no blocks, never opened), so renaming a course or section, moving, backups and other devices carry it like a note
function folderDocs() { return [...state.docs.values()].filter(d => d.folder && !d.trashed); }
function sectionNames(course) { return [...new Set([...state.docs.values()].filter(d => !d.trashed && (d.course || '') === course && d.section).map(d => d.section))].sort((x, y) => x.localeCompare(y, undefined, { numeric: true })); }
function makeFolder(course, section) {
  course = String(course || '').trim(); section = String(section || '').trim(); const g = course || 'No course';
  const exists = section ? sectionNames(course).includes(section) : courseNames().includes(course);
  if (!exists) { const m = { id: uid('f'), folder: true, title: '', course, created: now(), updated: now() }; if (section) m.section = section; state.docs.set(m.id, m); Store.saveDoc(m); }
  state.closed[g] = false; if (section) state.closed['§' + g + '/' + section] = false; lsSet('nb.closed', JSON.stringify(state.closed));
  renderSide();
  if (exists) toast(section ? 'Section “' + section + '” is already there' : course + ' is already there'); const g1 = $('sideBody').querySelector('.folder[data-course="' + CSS.escape(g) + '"]'); if (g1) g1.scrollIntoView({ block: 'nearest' });
}
function dropFolders(course, section) { // section undefined: the whole course
  folderDocs().filter(d => (d.course || '') === course && (section === undefined || (d.section || '') === section)).forEach(d => purgeDoc(d.id));
}
// where a new note goes: the course and section of the note you're in
function newTarget() {
  const cur = state.docs.get(state.docId); return cur && !cur.trashed && !cur.folder ? { course: cur.course || '', section: cur.section || '' } : { course: '', section: '' };
}
function liveDocs() { return [...state.docs.values()].filter(d => !d.trashed && !d.folder).sort((a, b) => (b.updated || '').localeCompare(a.updated || '')); }
function moveDocToCourse(id, course, section) { const m = state.docs.get(id); if (!m) return; m.course = course; if (section) m.section = section; else delete m.section; Store.saveDoc(m); if (id === state.docId) $('dcourse').value = course; renderSide(); Panel.onDocChange(); }
async function duplicateDoc(id) {
  const m = state.docs.get(id); if (!m) return;
  const blocks = await Store.blocksOf(id);
  const n = Object.assign(clone(m), { id: uid('d'), title: 'Copy of ' + (m.title || 'Untitled'), created: now(), updated: now() }); delete n.trashed; delete n.example; delete n.starter; delete n.typed; delete n.from;
  state.docs.set(n.id, n); Store.saveDoc(n);
  if (Store.mode === 'db') for (const b of blocks) Store.saveBlock(n.id, b, 0); // (in this browser the whole set is written once, below)
  if (Store.mode !== 'db') { Store.local.docs[n.id].blocks = Object.fromEntries(blocks.map(b => [b.id, b])); Store.persist(); }
  else await Promise.all(blocks.map(b => Store.chains[n.id + '/' + b.id]).filter(Boolean)); // open it once its blocks are stored
  for (const [k, v] of Object.entries(await StudyDB.all(id))) StudyDB.put(n.id, k, v); // its Recall sheet and visuals come along
  openDoc(n.id); renderSide(); toast('Duplicated — you’re in the copy');
}
// the title wraps instead of being cut off: one-line textarea that grows (field-sizing:content; height fallback for browsers without it); never holds a newline
{ const t = $('dtitle'); const fit = CSS.supports('field-sizing', 'content') ? () => {} : () => { t.style.height = 'auto'; t.style.height = t.scrollHeight + 'px'; };
  const d = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value'); Object.defineProperty(t, 'value', { configurable: true, get() { return d.get.call(this); }, set(v) { d.set.call(this, String(v == null ? '' : v).replace(/\s*\n\s*/g, ' ')); fit(); titleShow(); } });
  t.addEventListener('input', () => { if (/\n/.test(t.value)) { const p = t.selectionStart; t.value = t.value; t.selectionStart = t.selectionEnd = Math.min(p, t.value.length); } fit(); });
  if (window.ResizeObserver) { let w = 0; new ResizeObserver(() => { if (t.clientWidth !== w) { w = t.clientWidth; fit(); } }).observe(t); } }
$('dtitle').addEventListener('input', () => { const m = state.docs.get(state.docId); if (!m) return; m.title = $('dtitle').value; m.updated = now(); clearTimeout(state.titleT); state.titleT = setTimeout(() => Store.saveDoc(m), 600); renderSide(); });
function commitCourse() {
  clearTimeout(state.courseT); const id = state.courseDoc; state.courseDoc = null; const m = id && state.docs.get(id); if (!m) return;
  const v = $('dcourse').value.trim(); if ((m.course || '') === v) return;
  m.course = v; Store.saveDoc(m); renderSide(); Panel.onDocChange();
}
$('dcourse').addEventListener('input', () => { state.courseDoc = state.docId; clearTimeout(state.courseT); state.courseT = setTimeout(() => { if (document.activeElement !== $('dcourse')) commitCourse(); else state.courseT = setTimeout(commitCourse, 2500); }, 1500); });
$('dcourse').addEventListener('change', commitCourse); $('dcourse').addEventListener('blur', commitCourse);
$('dcourse').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); commitCourse(); } });
$('dtitle').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); const f = state.order[0]; if (f) startEdit(f, { at: 'start' }); else insertAfter(null, 'p'); } });

// ---------------------------------------------------------------- the list of notes, outline, marks, search, support blocks: js/organize.js
const { hash, renderSide, SideReads, sideReadingMenu, fmtShort, fmtDate, markState, markItems, openMarkMenu, openMarkChip, Extras, Folds } = window.NBOrganize({
  esc, now, uid, plainData, isMac, lsGet, lsSet,
  C, KINDS, MARKS, state, ordered, plain, rowsOf, splitTitle, selSource, isInkDoc: (...a) => isInkDoc(...a),
  Store, setSave, change, undo,
  km, claudeHtml, inlineHtml, renderBlock, renderAll, viewHidden, barTitle, hlKeepText, wrapQuote,
  openDoc, newDoc, importTex: (...a) => importTex(...a), duplicateDoc, convertInkDoc: (...a) => convertInkDoc(...a), trashDoc, trashDocs, restoreDoc, purgeDoc, liveDocs, moveDocToCourse, courseNames, sectionNames, renameCourse, makeFolder, folderDocs, dropFolders, newTarget,
  jumpTo, openFind, openMenu, toast, stopEdit, insertAfter, selIds, setCmtsHidden, refreshCmtCards, askMark, Place,
  get SideNote() { return SideNote; }, get Panel() { return Panel; }, get Ask() { return Ask; }, convertReading: (r) => convertReading(r)
});

// a proof, theorem or definition written as plain text goes into its box (js/tidy.js)
const Tidy = window.NBTidy({ KINDS, state, Store, change, renderAll, toast, undo, now, lsGet, lsSet, sortOrder, ordered, stayOpen: ids => ids.forEach(id => Extras.core.add(id)) });

// ---------------------------------------------------------------- comments (with Claude replies)
const cmtDrafts = {}, pendingReps = {}; // unsent words / answers being written, by comment
const freshCmts = new Set(); // comments just made (not yet saved): only these are discarded by Cancel / Esc
// older notes stored a failed answer as the error text itself
const SAMPLE_ERRS = new Set(['Couldn’t reach Claude.', 'Claude wasn’t allowed to answer in this view.', 'Too many requests — try again in a moment.']);
// words still being written: what is there, minus an unfinished trailing $…$ (it would show as raw LaTeX, then jump)
function openMathCut(t) { t = String(t || ''); const ds = []; for (let i = 0; i < t.length; i++) { if (t[i] === '\\') { i++; continue; } if (t[i] === '$') ds.push(i); } return (ds.length % 2 ? t.slice(0, ds[ds.length - 1]) : t).replace(/\s+$/, ''); }
function repErr(r) { return r.err || (r.who === 'claude' && SAMPLE_ERRS.has(String(r.text || '').trim()) ? r.text : ''); }
function cmtCard(b, c) { return Ask.card(b, c); } // (js/ask.js)
// redraws keep your place: the box you were typing in, its words and caret
function keepFocus(fn) {
  const a = document.activeElement, card = a && a.matches && a.matches('.cmt textarea') ? a.closest('.cmt') : null; if (!card) { fn(); return; }
  const kind = ['data-creply', 'data-ctext', 'data-repedit', 'data-ktext'].find(k => a.hasAttribute(k)), s = a.selectionStart, e = a.selectionEnd; fn(); if (a.isConnected) return;
  const t = [...document.querySelectorAll('.cmt[data-cid="' + card.dataset.cid + '"] textarea[' + kind + ']')].find(x => x.offsetParent); if (t) { t.focus({ preventScroll: true }); try { t.setSelectionRange(s, e); } catch (er) {} }
}
// the cards under a block (narrow windows, or with a side panel open)
function inlineCmts(b) { const el = $('b-' + b.id); if (el && b.type !== 'page') setCmtHtml(el.querySelector('.cmtinline'), cmtInlineOn() ? (b.comments || []).filter(c => !c.resolved || state.showResolved).map(c => cmtCardM(b, c)).join('') : ''); return el; }
// perf: a card's HTML (Markdown + KaTeX) is rebuilt only when what it shows changes; threads being edited / answered are always drawn fresh
const CMC = new Map();
function cmtCardM(b, c) {
  if (state.editingCmt === c.id || (state.editingRep && state.editingRep.cid === c.id) || Ask.busy(c)) return cmtCard(b, c);
  const cj = JSON.stringify(c); let refs = ''; if (cj.indexOf('@[') >= 0) cj.replace(/@\[([^\]]+)\]/g, (m, id) => { refs += refHtml(id); return m; });
  const k = [b.id, b.ink && b.ink.src || '', b.text || '', Ask.uiKey(c), cmtDrafts[c.id] || '', new Date().toDateString(), refs, cj].join('\u0001');
  let h = CMC.get(k); if (h != null) return h;
  h = cmtCard(b, c); if (CMC.size > 3000) CMC.clear(); CMC.set(k, h); return h;
}
// the in-text copies of the cards are shown only on narrow screens or next to the side panel; not beside the Ask tab, which lists the threads itself
let cmtInl = null;
// is there room beside the text for an open thread? The page is placed once, by the width there is, so that opening one never moves the text
const CMW = 300, CMMIN = 250, CMX = 56;
function cmtRoom() {
  const sc = $('scroll'), pa = document.querySelector('.sheet .paper'); if (!sc || !pa || !pa.offsetWidth) return null; const w = sc.clientWidth, pw = pa.offsetWidth, pr = parseFloat(getComputedStyle(pa).paddingRight) || 0;
  const left = Math.max(0, (w - pw) / 2), x = left + pw - pr + CMX, need = Math.max(0, x + CMMIN + 10 - w), move = need <= left - 12 ? Math.ceil(need) : 0; return { x: x - move, move, width: Math.min(CMW, w - 10 - (x - move)) };
}
function pagePlace() {
  const pa = document.querySelector('.sheet .paper'), c = document.body.classList; if (!pa) return; const r = isInkDoc() || c.contains('inkfull') || document.querySelector('.body').classList.contains('withpanel') ? null : cmtRoom(), v = r && r.move && r.width >= CMMIN ? -r.move + 'px' : ''; if (pa.style.left !== v) pa.style.left = v;
}
function cmtInlineOn() { if (cmtInl === null) { const bd = document.querySelector('.body'); cmtInl = !document.body.classList.contains('asktab') && (!!(bd && bd.classList.contains('withpanel')) || (r => !!r && r.width < CMMIN)(document.body.classList.contains('inkfull') && innerWidth > 600 ? null : cmtRoom())); } return cmtInl; }
function cmtInlineSync() { const was = cmtInl; cmtInl = null; if (cmtInlineOn() === was || !state.docId) return; for (const b of ordered()) inlineCmts(b); if (cmtInl) { fitCmtUI(); paintCmtHl(); } }
try { let raf = 0; new ResizeObserver(() => { if (raf || !state.docId) return; raf = requestAnimationFrame(() => { raf = 0; layoutCmts(); }); }).observe($('scroll')); const bd = document.querySelector('.body'); if (bd) new MutationObserver(cmtInlineSync).observe(bd, { attributes: true, attributeFilter: ['class'] }); } catch (e) {}
// the replies shown in a thread (same order as their data-rk keys)
function repList(c) { return (c.replies || []).filter(r => !(r.pending && !pendingReps[c.id] && !r.text)); }
function repOf(c, rk) { const l = repList(c); return l.find(r => r.id === rk) || (/^i\d+$/.test(rk) ? l[+rk.slice(1)] : null); }
// the source text of the highlighted pieces (quotes as shown in box, rendered from src), in reading order, so line breaks, bullets, bold and math survive
function hlKeepText(src, box, qs) {
  src = String(src || ''); const norm = q => String(q || '').replace(/[\u200b\uFEFF]/g, '').replace(/\s+/g, ' ').trim();
  const spanOf = q => {
    if (!box) return null; const L = linearOf(box); const nq = norm(q); const a = L.s.indexOf(nq); if (a < 0 || !nq) return null;
    const A = L.map[a], B = L.map[a + nq.length - 1]; const ua = L.units[A[0]], ub = L.units[B[0]]; const r = document.createRange();
    try { if (ua.k) r.setStartBefore(ua.n); else r.setStart(ua.n, A[1]); if (ub.k) r.setEndAfter(ub.n); else r.setEnd(ub.n, B[1] + 1); } catch (e) { return null; }
    return srcSpanOfText(src, box, r);
  };
  const spans = [], loose = [];
  for (const q of qs) { const sp = spanOf(q); if (sp) spans.push({ s: sp.s, e: sp.e }); else loose.push(q); }
  for (const sp of spans) { const ls = src.lastIndexOf('\n', sp.s - 1) + 1; if (/^\s*(?:[-*•]|\d+[.)])?\s*$/.test(src.slice(ls, sp.s))) sp.s = ls; } // keep a bullet / number marker with its item
  spans.sort((x, y) => x.s - y.s); const m = [];
  for (const sp of spans) { const l = m[m.length - 1]; if (l && sp.s <= l.e) l.e = Math.max(l.e, sp.e); else m.push(Object.assign({}, sp)); }
  let out = ''; m.forEach((sp, i) => { if (i) { const gap = src.slice(m[i - 1].e, sp.s); out += /\n\s*\n/.test(gap) ? '\n\n' : /\n/.test(gap) ? '\n' : ' … '; } out += src.slice(sp.s, sp.e); });
  return (out + (loose.length ? (out ? '\n\n' : '') + loose.join('\n\n') : '')).replace(/^\n+|\s+$/g, '');
}
// ✂ Keep highlights: trim a comment thread down to the parts highlighted in it (in reading order); undoable
function keepHighlights(b, c) {
  const hl = c.hl || []; if (!hl.length) { toast('Highlight the parts to keep first (select words in the comment)'); return; }
  const card = (HlBub.card && HlBub.card.isConnected && HlBub.card.dataset.cid === c.id && HlBub.card) || document.querySelector('#cmtList .cmt[data-cid="' + c.id + '"]') || document.querySelector('.cmt[data-cid="' + c.id + '"]');
  const norm = q => String(q || '').replace(/[\u200b\uFEFF]/g, '').replace(/\s+/g, ' ').trim();
  const pieces = (r, box) => { const s = box ? linearOf(box).s : ''; return hl.filter(h => (h.r || '') === r).map(h => ({ q: h.q, col: h.col || 'yellow', at: s ? s.indexOf(norm(h.q)) : 0 })).sort((x, y) => x.at - y.at)
    .filter((x, i, a) => !a.some((o, j) => j !== i && o.q.length > x.q.length && o.q.includes(x.q))); };
  const before = { text: c.text, replies: JSON.parse(JSON.stringify(c.replies || [])), hl: JSON.parse(JSON.stringify(hl)) };
  const assemble = (src, ps, box) => hlKeepText(src, box, ps.map(p => p.q));
  const newHl = []; // the kept pieces stay highlighted in their colours
  const doIt = () => {
  const mb = card && card.querySelector('.cb'); const mp = pieces('', mb); if (mp.length) c.text = assemble(c.text || '', mp, mb); mp.forEach(x => newHl.push({ q: x.q, col: x.col, r: '' }));
  const keep = [];
  repList(c).forEach((r, ri) => { const rk = r.id || 'i' + ri;
    if (r.who !== 'claude') { const nid = r.id || uid('r'); keep.push(Object.assign({}, r, { id: nid })); hl.filter(h => (h.r || '') === rk).forEach(h => newHl.push({ q: h.q, col: h.col || 'yellow', r: nid })); return; } // their own replies stay whole
    const box = card && card.querySelector('.rep[data-rk="' + rk + '"] .rb'); const ps = pieces(rk, box);
    if (ps.length) { const nid = r.id || uid('r'); keep.push(Object.assign({}, r, { id: nid, text: assemble(r.text || '', ps, box), kept: true })); ps.forEach(x => newHl.push({ q: x.q, col: x.col, r: nid })); } });
  c.replies = keep; c.hl = newHl; };
  if (b.pdf || !state.blocks.has(b.id)) doIt(); else change('keep highlights', [b.id], doIt);
  saveCmtOwner(b); refreshCmtCards(b);
  toast('Kept only the highlighted parts', 'Undo', () => { const bb = b.pdf ? b : state.blocks.get(b.id); const cc = bb && (bb.comments || []).find(x => x.id === c.id); b = bb; if (!cc) return; cc.text = before.text; cc.replies = before.replies; cc.hl = before.hl; saveCmtOwner(b); refreshCmtCards(b); });
}
// hide / show all comments (cards, the column and the underlines); remembered
function setCmtsHidden(on) {
  document.body.classList.toggle('nocmts', !!on); lsSet('nb.hideCmts', on ? '1' : ''); updCmtTog();
  document.querySelectorAll('#inkdocbar [data-pa="cmts"]').forEach(x => x.setAttribute('aria-pressed', String(!on)));
  setTimeout(() => { if (typeof TZ !== 'undefined') TZ.refit(); if (typeof PZ !== 'undefined' && PZ.full) { PZ.layout(); PZ.repaint(); } layoutCmts(); }, 30);
}
// how many comments wait behind “Show comments”; the line under the title says so while they are hidden
function cmtCount(resolved) { let n = 0; for (const b of ordered()) for (const c of (b.comments || [])) if (!!c.resolved === !!resolved) n++; return n; }
function updCmtTog() {
  const n = document.body.classList.contains('nocmts') ? cmtCount() : 0, sb = $('showCmts'); sb.hidden = !n; sb.textContent = 'Show ' + n + (n === 1 ? ' comment' : ' comments');
}
$('showCmts').onclick = () => setCmtsHidden(false);
if (lsGet('nb.hideCmts') === '1') document.body.classList.add('nocmts');
// re-underline the other blocks a cross-block comment covers
function remarkSpan(c, host) { for (const x of (c && c.span) || []) { if (x.b === host) continue; const el = $('b-' + x.b), bb = state.blocks.get(x.b); if (el && bb) markAnchors(el, bb); } }
// ---- one small mark at the line of a commented block; its thread opens on a click, one at a time
const cmtOpen = () => state.activeCmt || state.editingCmt || null;
const CMK_SVG = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round" aria-hidden="true"><path d="M3.6 2.8h8.8a1.6 1.6 0 0 1 1.6 1.6v5a1.6 1.6 0 0 1-1.6 1.6H8.2L5 13.6V11H3.6A1.6 1.6 0 0 1 2 9.4v-5a1.6 1.6 0 0 1 1.6-1.6z"/></svg>';
const cmtWords = c => { const g = Ask.gist.line(c), t = String((g && g.q) || (c.who === 'claude' ? c.text : Ask.typed(c.text)) || (c.lost ? 'Lost here' : '') || c.quote || ((c.replies || []).find(r => r && r.text) || {}).text || 'Area of the drawing').replace(/\s+/g, ' ').trim(); if (t.length < 100) return t; let k = t.lastIndexOf(' ', 100); if ((t.slice(0, k).match(/\$/g) || []).length % 2) k = t.indexOf('$', k) + 1 || t.length; return t.slice(0, k) + '…'; };
function paintCmtMarks(items) {
  const per = new Map(); for (const { b, c } of items) { if (!per.has(b.id)) per.set(b.id, []); per.get(b.id).push(c); }
  document.querySelectorAll('#blocks .cmk').forEach(x => { if (!per.has(x.dataset.cb)) x.remove(); });
  for (const [id, cs] of per) { const el = $('b-' + id); if (!el) continue; let k = el.querySelector(':scope>.cmk');
    if (!k) { k = document.createElement('button'); k.type = 'button'; k.className = 'cmk'; k.dataset.cb = id; el.appendChild(k); }
    const n = cs.length, sig = [n, cs[0].id, cmtWords(cs[0]), cs.some(c => c.lost), cs.some(c => Ask.busy(c)), (Ask.gist.line(cs[0]) || {}).a].join('|'); if (k.dataset.sig === sig) continue; k.dataset.sig = sig; k.dataset.cid = cs[0].id;
    k.classList.toggle('lost', cs.some(c => c.lost)); k.classList.toggle('busy', cs.some(c => Ask.busy(c)));
    k.setAttribute('aria-label', (n > 1 ? n + ' comments: ' : 'Comment: ') + cmtWords(cs[0])); k.innerHTML = CMK_SVG + (n > 1 ? '<b>' + n + '</b>' : '') + '<span class="cmpv" aria-hidden="true"></span>'; }
}
const blockCmts = bid => { const b = state.blocks.get(bid); return ((b && b.comments) || []).filter(c => !c.resolved || state.showResolved); };
function cmkPreview(e) { const k = e.target.closest && e.target.closest('.cmk'); if (!k) return; const v = k.querySelector('.cmpv'); if (v && !v.firstChild) { const c = blockCmts(k.dataset.cb).find(x => x.id === k.dataset.cid); if (c) { const g = Ask.gist.peek(c); v.innerHTML = g ? Ask.gist.pair(g) : inlineHtml(cmtWords(c)); } }
  if (v) { v.classList.remove('up'); const r = v.getBoundingClientRect(), S = $('scroll').getBoundingClientRect(); if (r.height && r.bottom > S.bottom - 4 && k.getBoundingClientRect().top - r.height > S.top) v.classList.add('up'); } }
document.addEventListener('mouseover', cmkPreview); document.addEventListener('focusin', cmkPreview);
['pointerdown', 'mousedown'].forEach(t => document.addEventListener(t, e => { if (e.target.closest && e.target.closest('.cmk')) e.stopPropagation(); }, true));
const shownCmt = cid => [...document.querySelectorAll('.cmt[data-cid="' + CSS.escape(cid) + '"]')].find(x => x.offsetParent);
function openCmt(cid, kbd) { selectCmt(cid); const c = shownCmt(cid); if (!c) return; if (kbd) { c.tabIndex = -1; c.focus({ preventScroll: true }); } if (document.body.classList.contains('asktab')) c.scrollIntoView({ block: 'nearest' }); else if (c.closest('#blocks,#cmts')) peekCmt(c); }
// an opened thread starts where the text is; the page moves only when almost nothing of it can be seen, and never so far that its line leaves
function peekCmt(c) {
  const S = $('scroll').getBoundingClientRect(), q = c.getBoundingClientRect(), b = $('b-' + c.dataset.cb), a = b && (b.querySelector('.cmk') || b).getBoundingClientRect().top, see = Math.min(q.height, c.closest('.cmtinline') ? S.height - 24 : 200);
  const by = q.top < S.top + 8 ? q.top - S.top - 8 : q.top + see > S.bottom - 12 ? Math.min(q.top + see - S.bottom + 12, a != null && a > S.top ? a - S.top - 40 : 1e9) : 0; if (Math.abs(by) > 1) $('scroll').scrollTop += by;
}
function closeCmt(kbd) { const h = document.querySelector('.cmt.sel'), bid = h && h.dataset.cb; if (state.editingCmt && !state.activeCmt) return; selectCmt(null); if (kbd && bid) { const k = document.querySelector('#b-' + CSS.escape(bid) + '>.cmk'); if (k) k.focus({ preventScroll: true }); } }
document.addEventListener('keydown', e => { if (e.key !== 'Escape' || e.defaultPrevented || !state.activeCmt || state.editingCmt || state.editing || document.querySelector('.menu,.pop,.modal,.keepbox')) return; closeCmt(!!(e.target.closest && e.target.closest('.cmt,.cmk'))); });
// the head of an open card: which of the block's comments this is, the next one, and Close
function cmtNav(card) {
  const l = blockCmts(card.dataset.cb), i = l.findIndex(c => c.id === card.dataset.cid), sig = i + '/' + l.length; let n = card.querySelector(':scope>.cnav'); if (n && n.dataset.sig === sig) return;
  if (!n) { n = document.createElement('div'); n.className = 'cnav'; card.prepend(n); } n.dataset.sig = sig;
  n.innerHTML = (l.length > 1 && i >= 0 ? '<button data-cnav="' + esc(l[(i + l.length - 1) % l.length].id) + '" aria-label="Previous comment here">‹</button><span>' + (i + 1) + ' of ' + l.length + '</span><button data-cnav="' + esc(l[(i + 1) % l.length].id) + '" aria-label="Next comment here">›</button>' : '') + '<i></i><button data-cnav="" aria-label="Close comment" title="Close (Esc)">✕</button>';
}
function renderCmts() {
  const host = $('cmtList'); const items = [];
  for (const b of ordered()) for (const c of (b.comments || [])) if ((!c.resolved || state.showResolved) && !viewHidden(b) && !Extras.shut(b)) items.push({ b, c });
  let drawn; keepFocus(() => { drawn = setCmtHtml(host, items.map(({ b, c }) => cmtCardM(b, c)).join('')); Ask.paintTab(); });
  updCmtTog(); paintCmtMarks(items);
  layoutCmts();
  if (state.editingCmt) { const f = document.activeElement; if (!(f && f.matches && f.matches('.cmt textarea') && f.closest('.cmt').dataset.cid === state.editingCmt)) { const ta = [...document.querySelectorAll('.cmt.active textarea[data-ctext]')].find(x => x.offsetParent); if (ta && (drawn || !f || f === document.body)) ta.focus({ preventScroll: true }); } }
}
// a redraw that changes nothing leaves the cards alone while you select (or are about to select) words in them, so the selection survives
// (Nov 12: clicking out of a block you were typing in redraws everything 150 ms later, which used to wipe a selection being made in a comment)
let cmtPress = null;
document.addEventListener('pointerdown', e => { cmtPress = e.target.closest && !e.target.closest('textarea,input,button,select,label') ? e.target.closest('.cmt') : null; }, true);
['pointerup', 'pointercancel'].forEach(t => document.addEventListener(t, () => { setTimeout(() => { cmtPress = null; }, 0); }, true));
function setCmtHtml(host, html) {
  if (host._cmtHtml === html && host.firstChild && host._cmtFirst === host.firstChild) {
    if (cmtPress && host.contains(cmtPress)) return false;
    const s = getSelection(); if (s && !s.isCollapsed && s.rangeCount && host.contains(s.anchorNode) && host.contains(s.focusNode)) return false;
    return false; // perf: nothing changed — keep the cards (and their scroll, highlights, sizes) as they are
  }
  host.innerHTML = html; host._cmtHtml = html; host._cmtFirst = host.firstChild; if (host.matches('#cmtList,.cmtinline')) host.querySelectorAll('.cmt').forEach(x => { if (x.dataset.cid === cmtOpen()) { x.classList.add('sel'); cmtNav(x); } }); return true;
}
function fitCmtUI(root) {
  (root || document).querySelectorAll('.cmt textarea[data-ctext]').forEach(t => { if (!t._fit) { t._fit = 1; t.style.height = 'auto'; t.style.height = Math.min(320, Math.max(52, t.scrollHeight + 2)) + 'px'; } });
  (root || document).querySelectorAll('.cmt textarea[data-creply]').forEach(t => { if (t.value && !t._fit && t.offsetParent) { t._fit = 1; t.style.height = 'auto'; t.style.height = t.scrollHeight + 2 + 'px'; } });
}
let cmtLift = { id: null, by: 0 };
function layoutCmts() {
  cmtInlineSync();
  const open = cmtOpen(); document.querySelectorAll('.cmt').forEach(card => { const on = card.dataset.cid === open; card.classList.toggle('sel', on); if (on && card.closest('#cmtList,.cmtinline')) cmtNav(card); });
  const host = $('cmtList'), col = $('cmts'), pa = document.querySelector('.sheet .paper'); const full = document.body.classList.contains('inkfull');
  const cards = [...host.querySelectorAll('.cmt.sel')].filter(c => $('b-' + c.dataset.cb)); const beside = cards.length > 0 && !cmtInlineOn(); // only the open thread is laid out
  document.body.classList.toggle('cmtopen', beside); const room = beside && !full ? cmtRoom() : null; pagePlace();
  if (room) { col.style.left = room.x + 'px'; col.style.width = room.width + 'px'; } else col.style.left = col.style.width = '';
  fitCmtUI(); paintCmtHl(); keepThrScroll();
  const base = host.getBoundingClientRect().top; const top = [], hs = [];
  cards.forEach((card, i) => { const bel = $('b-' + card.dataset.cb), an = bel.querySelector('.cmta[data-cid="' + card.dataset.cid + '"]'); top[i] = Math.max(document.body.classList.contains('inkdoc') ? -1e9 : 0, (an || bel).getBoundingClientRect().top - base - 8); hs[i] = card.offsetHeight; });
  placeCmtMarks();
  if (cards[0] && !document.body.classList.contains('inkdoc')) { // a card opened low on the screen is raised enough to be read whole; it keeps that offset from its line
    if (cmtLift.id !== open) { const S = $('scroll').getBoundingClientRect(), y = top[0] + base; cmtLift = { id: open, by: Math.max(0, Math.min(y + Math.min(hs[0], 360) - S.bottom + 16, y - S.top - 12)) }; } top[0] = Math.max(0, top[0] - cmtLift.by); } else if (!open) cmtLift = { id: null, by: 0 };
  if (!open) cmtSide = { id: null, up: false };
  let end = 0; cards.forEach((c, i) => { c.style.top = top[i] + 'px'; end = Math.max(end, top[i] + hs[i] + 8); });
  if (document.body.classList.contains('inkdoc')) inkCmtRoom(host, base, end); else { host.style.height = end + 'px'; if ($('blocks').style.paddingBottom) $('blocks').style.paddingBottom = ''; }
  document.querySelectorAll('.cmta').forEach(x => x.classList.toggle('sel', x.dataset.cid === open));
}
// a whole conversation scrolls inside its box: it keeps its place when redrawn, and an answer being written is followed from its question on
const thrAt = new Map(); document.addEventListener('scroll', e => { const t = e.target; if (t.classList && t.classList.contains('cthr') && t._at) thrAt.set(t.closest('.cmt').dataset.cid, t.scrollTop); }, true);
function keepThrScroll() { document.querySelectorAll(':is(#cmtList,.cmtinline)>.cmt.sel>.cthr').forEach(t => { const c = t.parentNode.dataset.cid, w = t.querySelector('.astop'), rid = w && w.closest('.rep').dataset.rid; if (t._at && t._rid === rid) return; t._at = 1; t._rid = rid;
  if (w && thrAt.get('q' + c) !== rid) { thrAt.set('q' + c, rid); const r = w.closest('.rep'), q = r.previousElementSibling || r; t.scrollTop = q.getBoundingClientRect().top - t.getBoundingClientRect().top + t.scrollTop - 4; thrAt.set(c, t.scrollTop); } else if (thrAt.has(c)) t.scrollTop = thrAt.get(c); }); }
// without room beside the text, the open thread is a small box over the page at its mark: below it, or above it when there is no room below. It stays on the side it opened on
let cmtSide = { id: null, up: false };
function floatCmt(ci, card, k, at) {
  const S = $('scroll').getBoundingClientRect(), h = card.offsetHeight, y = k.parentNode.getBoundingClientRect().top + at;
  if (cmtSide.id !== card.dataset.cid) cmtSide = { id: card.dataset.cid, up: y + 28 + h > S.bottom - 8 && y - h - 6 > S.top + 8 };
  ci.style.top = (cmtSide.up ? at - h - 6 : at + 27) + 'px';
}
// each mark sits at the first commented line of its block (read every place first, then write)
function placeCmtMarks() {
  const ks = [...document.querySelectorAll('#blocks .cmk')], at = ks.map(k => { const bel = k.parentNode, br = bel.getBoundingClientRect(); let y = null; for (const a of bel.querySelectorAll('.cmta')) { if (a.dataset.cb && a.dataset.cb !== k.dataset.cb) continue; const r = a.getClientRects()[0]; if (r) { y = r.top - br.top + Math.min(r.height, 28) / 2 - 11; break; } }
    if (y == null) { const v = bel.querySelector('.view'); y = v ? v.getBoundingClientRect().top - br.top + 2 : 2; } if (y < 20 && bel.querySelector('.mk')) y = 22; return Math.max(0, Math.round(y)); });
  const open = cmtOpen(); ks.forEach((k, i) => { k.style.top = at[i] + 'px'; const ci = k.parentNode.querySelector(':scope>.cmtinline'), on = ci && ci.querySelector(':scope>.cmt.sel'); if (on) floatCmt(ci, on, k, at[i]); k.setAttribute('aria-expanded', String(!!open && blockCmts(k.dataset.cb).some(c => c.id === open))); });
}
// perf: a block drawn for the first time (content-visibility) gets its real height, moving the comments below it: re-place the cards once per frame
let cvRaf = 0; $('blocks').addEventListener('contentvisibilityautostatechange', () => { if (cvRaf || !$('cmtList').firstElementChild) return; cvRaf = requestAnimationFrame(() => { cvRaf = 0; layoutCmts(); }); }, true);
// handwritten notes scroll inside their own page viewport: the margin cards follow it and are clipped at its edge (not at a page),
// and the pages get extra room at the end so a long card next to the last page can still be scrolled fully into view
function inkCmtRoom(host, base, end) {
  host.style.height = ''; const bl = $('blocks'); const cur = parseFloat(bl.style.paddingBottom) || 0;
  const contentEnd = bl.getBoundingClientRect().top - base + bl.scrollHeight - cur - bl.scrollTop;
  const need = end > contentEnd ? Math.ceil(end - contentEnd) + 24 : 0;
  if (Math.abs(need - cur) > 2) bl.style.paddingBottom = need ? need + 'px' : '';
}
function selectCmt(cid, fromCard) {
  if (state.activeCmt === cid) return; state.activeCmt = cid || null; if (cid) { const h = Ask.find(cid); if (h) Ask.gist.opened(Ask.onBlock(h[0].id, cid)); } Ask.paintTab(); layoutCmts();
  const sel = getSelection(); const selecting = sel && !sel.isCollapsed; // don't yank the page while you're selecting text in a comment
  if (cid && fromCard && !selecting) { const an = document.querySelector('.blk .cmta[data-cid="' + cid + '"]'); if (an) an.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
}
document.addEventListener('click', e => {
  const t = e.target; if (!t.closest) return;
  const mk = t.closest('.cmk'), nv = t.closest('[data-cnav]'), kbd = e.detail === 0;
  if (mk) { e.preventDefault(); e.stopPropagation(); if (state.editing) stopEdit(true); if (document.querySelector('.menu,.pop')) closePops(); const l = blockCmts(mk.dataset.cb); Place.hold(() => { if (l.some(c => c.id === cmtOpen())) closeCmt(); else if (l[0]) selectCmt(l[0].id); }, () => mk); if (l[0] && cmtOpen() === l[0].id) openCmt(l[0].id, kbd); return; } // (the mark stays under the pointer when another thread above it shuts)
  if (nv) { e.preventDefault(); e.stopPropagation(); if (nv.dataset.cnav) openCmt(nv.dataset.cnav, true); else { if (state.editingCmt) { const x = nv.closest('.cmt').querySelector('[data-c="cancel"]'); if (x) x.click(); } closeCmt(kbd); } return; }
  const an = t.closest('.blk .cmta');
  if (an) { if (state.activeCmt !== an.dataset.cid && !(getSelection && !getSelection().isCollapsed)) { e.stopPropagation(); e.preventDefault(); selectCmt(an.dataset.cid); } return; }
  const card = t.closest('.cmt'); if (card) { selectCmt(card.dataset.cid, !t.closest('button,input,textarea,label,a')); return; }
  if (state.activeCmt && !t.closest('.menu,.pop,.modal,.fmtbar,.toast,.arow,.keepbox')) selectCmt(null);
}, true);
function addComment(bid, quote, text, who, span) {
  const b = state.blocks.get(bid); if (!b) return;
  if (document.body.classList.contains('nocmts')) setCmtsHidden(false);
  const c = { id: uid('c'), quote: (quote || '').slice(0, 4000), text: text || '', who: who || 'me', created: now() };
  if (span && span.length > 1) { c.span = span.map(x => ({ b: x.b, q: String(x.q).slice(0, 4000) })); setTimeout(() => remarkSpan(c, bid), 0); }
  b.comments = (b.comments || []).concat([c]); Store.saveBlock(state.docId, b, 0);
  if (!text) { state.editingCmt = c.id; freshCmts.add(c.id); }
  state.activeCmt = c.id;
  refreshCmtCards(b);
}
// a comment on a visual can change it: the visual is redrawn, and the thread says so
async function reviseVisual(b, c, words) {
  const el = $('b-' + b.id), v = el && el.querySelector('.vlslot') && el.querySelector('.vlslot')._vl, docId = state.docId; if (!v) { toast('Open the visual first'); return; }
  toast('Changing the visual…'); const r = await v.revise(false, words); const bb = r && state.docId === docId && state.blocks.get(b.id), cc = bb && (bb.comments || []).find(x => x.id === c.id); if (!cc) return;
  cc.replies = (cc.replies || []).concat([{ id: uid('r'), who: 'me', text: 'Changed the visual (version ' + r.from + ' to ' + r.n + '): ' + r.change, t: now() }]); Store.saveBlock(docId, bb, 0); refreshCmtCards(bb);
}
document.addEventListener('click', e => {
  const card = e.target.closest('.cmt'); if (!card) return;
  const act = e.target.closest('[data-c]'); if (!act) return;
  const b = state.blocks.get(card.dataset.cb); if (!b) return;
  const c = (b.comments || []).find(x => x.id === card.dataset.cid); if (!c) return;
  const k = act.dataset.c; if (/^(edit|redit|reply|revise|save|saveask)$/.test(k)) freezeMath(c); const T = Ask.onBlock(b.id, c.id);
  if (Ask.act(k, T, act, card)) return;
  if (k === 'keephl') { keepHighlights(b, c); return; }
  if (k === 'toblock') { commentToBlock(b, c); return; }
  if (k === 'edit') { state.editingCmt = c.id; state.editingRep = null; }
  if (k === 'redit' || k === 'rsave' || k === 'rcancel' || k === 'rdel') {
    const rk = act.dataset.rk; const r = repOf(c, rk); if (!r) return;
    if (k === 'redit') { state.editingRep = { cid: c.id, rk }; state.editingCmt = null; }
    if (k === 'rsave') { const ta = card.querySelector('.rep[data-rk="' + rk + '"] textarea[data-repedit]'); const v = ta ? markMath(ta.value.trim(), r.text) : r.text;
      if (v) { if (v !== r.text) { r.text = v; r.edited = now(); } } else c.replies = c.replies.filter(x => x !== r);
      state.editingRep = null; delete cmtDrafts['r:' + c.id + ':' + rk]; Store.saveBlock(state.docId, b, 0); }
    if (k === 'rcancel') { state.editingRep = null; delete cmtDrafts['r:' + c.id + ':' + rk]; }
    if (k === 'rdel') { const at = c.replies.indexOf(r); if (r.who === 'claude') delete (c.replies[at - 1] || c).ask; /* (the question no longer waits for an answer) */ c.replies = c.replies.filter(x => x !== r); if (state.editingRep && state.editingRep.cid === c.id) state.editingRep = null; Store.saveBlock(state.docId, b, 0);
      toast('Reply deleted', 'Undo', () => { const cc = (b.comments || []).find(x => x.id === c.id); if (!cc) return; cc.replies = (cc.replies || []).slice(); cc.replies.splice(Math.min(at, cc.replies.length), 0, r); Store.saveBlock(state.docId, b, 0); refreshCmtCards(b); }); }
    refreshCmtCards(b);
    if (k === 'redit') { const ta = [...document.querySelectorAll('.cmt[data-cid="' + c.id + '"] textarea[data-repedit]')].find(x => x.offsetParent); if (ta) { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); ta.style.height = Math.min(320, Math.max(52, ta.scrollHeight + 2)) + 'px'; } }
    return;
  }
  if (k === 'save' || k === 'saveask' || k === 'cancel' || k === 'edit') delete cmtDrafts['e:' + c.id];
  // a comment with nothing in it (no words, no quote, no area, no replies) is dropped; anything else is kept
  const empty = x => !x.text && !x.quote && !x.region && !x.ask && !x.lost && !(x.replies || []).length;
  if (k === 'save' || k === 'saveask') { const ta = card.querySelector('textarea[data-ctext]'); c.text = ta ? markMath(ta.value.trim(), c.text) : c.text; state.editingCmt = null; freshCmts.delete(c.id); if (k === 'save' && empty(c)) b.comments = b.comments.filter(x => x !== c); Store.saveBlock(state.docId, b, 0); if (k === 'saveask') { Ask.askIn(T, ''); return; } }
  // Cancel only throws away a comment you just started (never an existing thread, even one with no words of its own)
  if (k === 'cancel') { state.editingCmt = null; if (freshCmts.has(c.id) && !c.text && !c.lost && !(c.replies || []).length && !pendingReps[c.id]) { b.comments = b.comments.filter(x => x !== c); Store.saveBlock(state.docId, b, 0); } freshCmts.delete(c.id); }
  if (k === 'resolve') { const bid = b.id, cid = c.id, was = !!c.resolved; c.resolved = !was; Store.saveBlock(state.docId, b, 0);
    if (!was) toast(c.lost ? 'Done with that one' : 'Resolved', 'Undo', () => { const bb = state.blocks.get(bid); const cc = bb && (bb.comments || []).find(x => x.id === cid); if (!cc) return; cc.resolved = false; Store.saveBlock(state.docId, bb, 0); refreshCmtCards(bb); updCmtTog(); }); }
  if (k === 'del') { const bid = b.id, at = b.comments.indexOf(c); b.comments = b.comments.filter(x => x !== c); freshCmts.delete(c.id); if (state.editingCmt === c.id) state.editingCmt = null; Store.saveBlock(state.docId, b, 0);
    toast('Comment deleted', 'Undo', () => { const bb = state.blocks.get(bid); if (!bb || (bb.comments || []).some(x => x.id === c.id)) return; bb.comments = (bb.comments || []).slice(); bb.comments.splice(Math.min(at, bb.comments.length), 0, c); Store.saveBlock(state.docId, bb, 0); refreshCmtCards(bb); if (c.span) remarkSpan(c, bid); }); }
  if (k === 'reply' || k === 'revise') {
    const inp = card.querySelector('[data-creply]'); const v = markMath(inp.value.trim()); if (!v) { inp.focus(); return; }
    delete cmtDrafts[c.id]; document.querySelectorAll('.cmt[data-cid="' + c.id + '"] textarea[data-creply]').forEach(x => { x.value = ''; x.style.height = ''; });
    c.replies = (c.replies || []).concat([{ id: uid('r'), who: 'me', text: v, t: now() }]); Store.saveBlock(state.docId, b, 0); if (k === 'revise') reviseVisual(b, c, v);
  }
  refreshCmtCards(b);
  if (c.span) remarkSpan(c, b.id);
  renderCmts();
});
document.addEventListener('keydown', e => {
  const re = e.target.closest && e.target.closest('.cmt textarea[data-repedit]');
  if (re) { const rk = re.closest('.rep').dataset.rk, cardEl = re.closest('.cmt');
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); cardEl.querySelector('[data-c="rsave"][data-rk="' + rk + '"]').click(); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cardEl.querySelector('[data-c="rcancel"][data-rk="' + rk + '"]').click(); }
    return; }
  // the reply box and the comment editor are handled below (Enter sends: a reply, or a question in a thread with answers; ⌘/Ctrl+Enter always asks)
});

// ---------------------------------------------------------------- refs: jump, preview, arrows
function jumpTo(id, instant) {
  const el = $('b-' + id); if (!el) return;
  if (document.body.classList.contains('recallmode')) setNoteView('notes');
  Extras.reveal(id);
  if (el.classList.contains('hidden-by-view')) setView('all');
  const sc = $('scroll');
  const from = Place.take(); Place.near(el); const r = el.getBoundingClientRect(), s = sc.getBoundingClientRect(), by = r.top - s.top - s.height / 3;
  if (r.top < s.top + 20 || r.top > s.top + s.height * .6) { state.back.push(from || { top: 1, at: [] }); showBack(); sc.scrollTo({ top: sc.scrollTop + by, behavior: instant ? 'auto' : glide(by) }); } // (already in front of you: just the flash)
  el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash');
}
function showBack() {
  let b = document.querySelector('.backbtn');
  if (!state.back.length) { if (b) b.remove(); return; }
  if (!b) { b = document.createElement('button'); b.className = 'backbtn'; document.body.appendChild(b); b.onclick = () => { const p = state.back.pop(), sc = $('scroll'), y = sc.scrollTop; Place.put(p); const to = sc.scrollTop; if (glide(to - y) === 'smooth') { sc.scrollTop = y; sc.scrollTo({ top: to, behavior: 'smooth' }); } showBack(); }; }
  b.textContent = '↩ Back to where you were';
  clearTimeout(state.backT); state.backT = setTimeout(() => { state.back = []; showBack(); }, 20000);
}
let prevEl = null;
function showPreview(a, part) { // part: only this much of the block, already typeset
  hidePreview();
  const id = a.dataset.ref; const t = state.blocks.get(id); if (!t) return;
  const tel = $('b-' + id); const sc = $('scroll').getBoundingClientRect();
  if (tel && !tel.classList.contains('hidden-by-view')) { const r = tel.getBoundingClientRect(); if (r.bottom > sc.top + 20 && r.top < sc.bottom - 20) { drawArrow(a, tel); return; } }
  prevEl = document.createElement('div'); prevEl.className = 'preview';
  prevEl.innerHTML = '<div class="ptag">' + esc((state.nums[id] || {}).label || 'In your notes') + ' — click to jump</div><div class="view">' + (part || viewHtml(t)) + '</div>';
  document.body.appendChild(prevEl);
  const r = a.getBoundingClientRect();
  let y = r.bottom + 8; if (y + prevEl.offsetHeight > window.innerHeight - 10) y = r.top - prevEl.offsetHeight - 8;
  prevEl.style.left = Math.max(12, Math.min(window.innerWidth - prevEl.offsetWidth - 12, r.left - 40)) + 'px'; prevEl.style.top = Math.max(8, y) + 'px';
  const bx = prevEl.querySelector('.drawbox'); if (bx) Ink.paint(bx, t.ink || {});
  // you can move into the preview to scroll it; leaving it (or clicking it) closes it
  const pe = prevEl;
  pe.addEventListener('mouseenter', () => clearTimeout(prevHideT));
  pe.addEventListener('mouseleave', () => { if (prevEl === pe) hidePreview(); });
  pe.addEventListener('click', e => { if (e.target.closest('a,button,input')) return; hidePreview(); jumpTo(id); });
}
let prevHideT = 0, prevShowT = 0;
function hidePreviewSoon() { clearTimeout(prevHideT); prevHideT = setTimeout(hidePreview, 350); }
function hidePreview() { clearTimeout(prevHideT); if (prevEl) { prevEl.remove(); prevEl = null; } }
function clearArrows() { $('arrowg').innerHTML = ''; }
function drawArrow(chip, target, k, keep) {
  const g = $('arrowg'); if (!keep) g.innerHTML = '';
  const z = typeof TZ !== 'undefined' && !isInkDoc() ? TZ.z : 1; g.setAttribute('transform', z !== 1 ? 'scale(' + (1 / z) + ')' : ''); // page zoom: measure on screen, draw in page units
  const P = $('paper').getBoundingClientRect(), B = $('blocks').getBoundingClientRect();
  const a = chip.getBoundingClientRect(), t = target.getBoundingClientRect();
  const xL = B.left - P.left - 8; const y1 = a.top - P.top + a.height / 2, y2 = t.top - P.top + 14;
  const gx = xL - 22 - (k || 0) * 9; const NS = 'http://www.w3.org/2000/svg';
  const rect = document.createElementNS(NS, 'rect'); rect.setAttribute('class', 'tgt'); rect.setAttribute('x', t.left - P.left - 4); rect.setAttribute('y', t.top - P.top - 2); rect.setAttribute('width', t.width + 8); rect.setAttribute('height', Math.min(t.height + 4, 420)); rect.setAttribute('rx', 6);
  const u = document.createElementNS(NS, 'rect'); u.setAttribute('x', a.left - P.left - 2); u.setAttribute('y', a.top - P.top - 1); u.setAttribute('width', a.width + 4); u.setAttribute('height', a.height + 2); u.setAttribute('rx', 4); u.setAttribute('class', 'tgt');
  const path = document.createElementNS(NS, 'path'); const r = Math.min(14, Math.abs(y2 - y1) / 2); const dir = y2 < y1 ? -1 : 1;
  path.setAttribute('d', 'M' + xL + ',' + y1 + ' H' + (gx + r) + ' Q' + gx + ',' + y1 + ' ' + gx + ',' + (y1 + dir * r) + ' V' + (y2 - dir * r) + ' Q' + gx + ',' + y2 + ' ' + (gx + r) + ',' + y2 + ' H' + (xL + 2));
  path.setAttribute('marker-end', 'url(#ah)');
  const dot = document.createElementNS(NS, 'circle'); dot.setAttribute('cx', xL); dot.setAttribute('cy', y1); dot.setAttribute('r', 2.6); dot.setAttribute('style', 'fill:var(--accent)');
  g.appendChild(rect); g.appendChild(u); g.appendChild(path); g.appendChild(dot);
}
function drawArrowsFor(id) {
  clearArrows();
  const el = $('b-' + id); if (!el) return;
  const sc = $('scroll').getBoundingClientRect(); let k = 0;
  el.querySelectorAll('.view a.ref[data-ref]').forEach(a => {
    const t = $('b-' + a.dataset.ref); if (!t || t === el || t.classList.contains('hidden-by-view')) return;
    const r = t.getBoundingClientRect(); if (r.bottom < sc.top || r.top > sc.bottom) return;
    drawArrow(a, t, k++, true);
  });
}

// ---------------------------------------------------------------- comment anchors: underline the commented text in the view
// a quote taken while editing still has the note's markup (*bold*, _italic_, ==highlight==); drop it outside math so it matches the rendered text
function stripMarks(q) { return String(q || '').split(/(\$[^$]*\$)/).map((p, i) => i % 2 ? p : p.replace(/==\{[a-z]+\}|==/g, '').replace(/\*/g, '').replace(/(^|\s)_|_(?=\s|$|[.,;:!?)])/g, '$1')).join(''); }
function markAnchors(el, b) {
  if (el) paintCmtHl(el);
  if (el && b && b.ink) markRegions(el, b);
  const slot = el && el.querySelector('.slot'); if (!slot) return;
  const view = slot.querySelector('.view');
  slot.querySelectorAll('.cmta:not(.cbox)').forEach(s => s.replaceWith(...s.childNodes));
  if (!view || state.editing === b.id) return;
  // this block's own comments, plus comments made on another block whose selection ran into this one (c.span)
  const live = c => c.quote && (!c.resolved || state.showResolved);
  const part = (c, id) => { const p = (c.span || []).find(x => x.b === id); return p ? p.q : ''; };
  const cs = (b.comments || []).filter(live).map(c => c.span ? Object.assign(Object.create(c), { quote: part(c, b.id) }) : c).filter(c => c.quote);
  for (const hb of state.blocks.values()) if (hb.id !== b.id) for (const c of (hb.comments || [])) if (c.span && live(c)) { const q = part(c, b.id); if (q) cs.push(Object.assign(Object.create(c), { quote: q, __host: hb.id })); }
  if (!cs.length) return;
  view.normalize();
  // linear text: text nodes as-is, each KaTeX formula as $tex$ (same scheme as selSource)
  const units = []; const walk = n => {
    for (const ch of [...n.childNodes]) {
      if (ch.nodeType === 3) units.push({ n: ch, t: ch.nodeValue });
      else if (ch.nodeType === 1) {
        if (ch.classList.contains('katex')) { const a = ch.querySelector('annotation'); units.push({ n: ch, t: '$' + (a ? a.textContent.trim() : ch.textContent) + '$', k: 1 }); }
        else if (!ch.matches('button,.drawbox,svg,canvas,script,style,.katex-mathml')) walk(ch);
      }
    }
  };
  walk(view);
  let s = ''; const map = []; let sp = true;
  units.forEach((u, ui) => { for (let i = 0; i < u.t.length; i++) { const c = u.t[i]; if (c === '​' || c === '﻿') continue; if (/\s/.test(c)) { if (sp) continue; s += ' '; map.push([ui, i]); sp = true; } else { s += c; map.push([ui, i]); sp = false; } } });
  const norm = q => stripMarks(q).replace(/[\u200b\uFEFF]/g, '').replace(/\s+/g, ' ').trim();
  const jobs = [];
  for (const c of cs) {
    const q = norm(c.quote); let a = q ? s.indexOf(q) : -1, len = q.length;
    if (a < 0 && q.length >= 6) { // the quote runs past this block (or was edited): use its longest start or end that is still here
      const fits = (L, end) => (end ? s.lastIndexOf(q.slice(q.length - L)) : s.indexOf(q.slice(0, L))) >= 0;
      const best = end => { let lo = 0, hi = q.length; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (fits(m, end)) lo = m; else hi = m - 1; } return lo; };
      const L0 = best(false), L1 = best(true);
      if (Math.max(L0, L1) >= Math.min(12, q.length >> 1)) { if (L0 >= L1) { a = s.indexOf(q.slice(0, L0)); len = L0; } else { a = s.lastIndexOf(q.slice(q.length - L1)); len = L1; } }
    }
    if (a < 0) { // fall back to the longest plain-text piece of the quote
      const parts = q.split(/\$[^$]*\$?/).map(x => x.trim()).filter(x => x.length >= 3).sort((x, y) => y.length - x.length);
      for (const p of parts) { a = s.indexOf(p); if (a >= 0) { len = p.length; break; } }
    }
    if (a < 0) continue;
    jobs.push({ c, a: map[a], b: map[a + len - 1] });
  }
  const per = new Map(); // unit index -> [[start, end, comment]]
  for (const j of jobs) for (let ui = j.a[0]; ui <= j.b[0]; ui++) {
    const u = units[ui]; const st = ui === j.a[0] ? j.a[1] : 0, en = ui === j.b[0] ? j.b[1] + 1 : u.t.length;
    if (en > st) { if (!per.has(ui)) per.set(ui, []); per.get(ui).push([u.k ? 0 : st, u.k ? u.t.length : en, j.c]); }
  }
  const mk = (c, kid) => { const w = document.createElement('span'); w.className = 'cmta' + (c.lost ? ' lost' : Ask.isThread(c) ? ' cai' : '') + (c.resolved ? ' res' : ''); w.dataset.cid = c.id; w.dataset.cb = c.__host || b.id; w.appendChild(kid); return w; };
  per.forEach((rs, ui) => {
    const u = units[ui]; if (!u.n.parentNode) return;
    if (u.k) { const ph = document.createComment(''); u.n.replaceWith(ph); let x = u.n; for (const r of rs) x = mk(r[2], x); ph.replaceWith(x); return; }
    const txt = u.n.nodeValue; const cuts = new Set([0, txt.length]); rs.forEach(r => { cuts.add(r[0]); cuts.add(r[1]); });
    const pts = [...cuts].sort((x, y) => x - y); const frag = document.createDocumentFragment();
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[i], p1 = pts[i + 1]; let x = document.createTextNode(txt.slice(p0, p1));
      for (const r of rs) if (r[0] <= p0 && r[1] >= p1) x = mk(r[2], x);
      frag.appendChild(x);
    }
    u.n.replaceWith(frag);
  });
}
let hotCid = null;
document.addEventListener('mouseover', e => {
  const a = e.target.closest && e.target.closest('.cmta, .cmt, .cmk'); const hc = (a && a.dataset.cid) || null; if (hc === hotCid && (!hc || a.classList.contains(a.matches('.cmt') ? 'hot' : 'on'))) return; hotCid = hc; // perf: nothing to do while the pointer stays on the same comment (or on none)
  const prev = document.querySelectorAll('.cmta.on, .cmt.hot');
  const cid = a && a.dataset.cid;
  prev.forEach(x => { if (x.dataset.cid !== cid) x.classList.remove('on', 'hot'); });
  if (!cid) return;
  document.querySelectorAll('.cmta[data-cid="' + cid + '"]').forEach(x => x.classList.add('on'));
  document.querySelectorAll('.cmt[data-cid="' + cid + '"]').forEach(x => x.classList.add('hot'));
});

document.addEventListener('keydown', e => {
  const t = e.target; if (!t.matches) return;
  const card = t.closest && t.closest('.cmt'); if (!card) return;
  if (t.matches('textarea[data-creply]') && e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); const go = card.querySelector('.cr2 .btn.go'); const btn = e.metaKey || e.ctrlKey ? card.querySelector('[data-c="ask"]') : go; if (btn) btn.click(); }
  if (t.matches('textarea[data-ctext]') && e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); const btn = card.querySelector('[data-c="save"]'); if (btn) btn.click(); }
  if (t.matches('textarea[data-ctext],textarea[data-creply]') && e.key === 'Escape') { e.preventDefault(); e.stopPropagation();
    if (t.matches('[data-ctext]')) { const btn = card.querySelector('[data-c="cancel"]'); if (btn) btn.click(); }
    else { const cid = card.dataset.cid; if (Ask.escape(cid)) { const [cb] = cmtOfCard(card); if (cb) refreshCmtCards(cb); return; } delete cmtDrafts[cid]; document.querySelectorAll('.cmt[data-cid="' + cid + '"] textarea[data-creply]').forEach(x => { x.value = ''; x.style.height = ''; const cr = x.closest('.creply'); if (cr) cr.classList.remove('has'); }); t.blur(); layoutCmts(); } }
});
document.addEventListener('input', e => { const t = e.target; if (t.matches && t.matches('textarea[data-repedit]')) { cmtDrafts['r:' + t.closest('.cmt').dataset.cid + ':' + t.closest('.rep').dataset.rk] = t.value; return; } if (t.matches && t.matches('textarea[data-creply],textarea[data-ctext]')) { if (t.matches('[data-ctext]')) cmtDrafts['e:' + t.closest('.cmt').dataset.cid] = t.value; if (t.matches('[data-creply]')) { const cid = t.closest('.cmt').dataset.cid; if (t.value) cmtDrafts[cid] = t.value; else delete cmtDrafts[cid]; t.closest('.creply').classList.toggle('has', !!t.value); document.querySelectorAll('.cmt[data-cid="' + cid + '"] textarea[data-creply]').forEach(x => { if (x !== t) x.value = t.value; }); } t.style.height = 'auto'; t.style.height = t.scrollHeight + 'px'; layoutCmts(); } });

// ---------------------------------------------------------------- selected text → explain / comment
function selQuoteFor(id) {
  const f = state.field && document.body.contains(state.field) ? state.field : null;
  if (state.editing === id && f && (RT.is(f) || f.tagName === 'TEXTAREA') && f.selectionEnd > f.selectionStart) return f.value.slice(f.selectionStart, f.selectionEnd).trim();
  const sb = selBlock(window.getSelection()); if (!sb || sb.id !== id) return '';
  return selSource(sb.range).trim();
}
// the format bar: next to the words you select; on a touch screen it sits above the keyboard while you type
const COARSE = matchMedia('(pointer:coarse)');
const SelBub = {
  t: 0,
  soon(ms) { clearTimeout(this.t); this.t = setTimeout(() => this.check(), ms); },
  paint(dock) {
    const el = $('fmtbar'); if (dock === undefined) dock = el.classList.contains('dock');
    const B = (f, h, t, x) => '<button data-f="' + f + '" title="' + t + '" aria-label="' + t.replace(/ \(.*/, '') + '"' + (x || '') + '>' + h + '</button>', on = k => { try { return state.editing && document.queryCommandState(k) ? ' aria-pressed="true"' : ''; } catch (e) { return ''; } };
    const svg = d => '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round">' + d + '</svg>';
    const h = (dock ? B('insert', svg('<path d="M8 3v10M3 8h10"/>'), 'Insert a block') + '<i></i>' : '') +
      B('bold', '<b>B</b>', 'Bold (' + KEY + 'B)', on('bold')) + B('italic', '<em>I</em>', 'Italic (' + KEY + 'I)', on('italic')) + B('hl', '<span class="hlsw" style="background:var(--hl-' + state.hlColor + ')">a</span>', 'Highlight (' + KEY + SHIFT + 'H)') + B('math', '<em class="fx">fx</em>', 'Formula (' + KEY + SHIFT + 'E)') +
      (dock ? B('ul', svg('<path d="M6 4h8M6 8h8M6 12h8M2.5 4h.01M2.5 8h.01M2.5 12h.01"/>'), 'Bulleted list') : '') + '<i></i>' +
      B('comment', svg('<path d="M2.5 3h11v8H8l-3 2.5V11H2.5z"/>'), 'Comment (' + KEY + SHIFT + 'M)') + B('ask', 'Ask', 'Ask about this (' + KEY + 'J)', ' class="txt"') +
      (dock ? '<i></i>' + B('undo', svg('<path d="M5 4 2 7l3 3"/><path d="M2 7h7.5a3.5 3.5 0 0 1 0 7H7"/>'), 'Undo') + B('redo', svg('<path d="m11 4 3 3-3 3"/><path d="M14 7H6.5a3.5 3.5 0 0 0 0 7H9"/>'), 'Redo') : '') + B('more', '⋯', 'More formatting');
    if (el._h !== h) { const x = el.scrollLeft; el.innerHTML = h; el._h = h; el.scrollLeft = x; }
  },
  hide() { $('fmtbar').hidden = true; document.body.classList.remove('fmtdock'); },
  // remember which comment / reply and which words are selected
  capture() {
    const sel = window.getSelection(); if (!sel || sel.isCollapsed || !sel.rangeCount) return false;
    const rng = sel.getRangeAt(0); const ca = rng.commonAncestorContainer; const cae = ca.nodeType === 1 ? ca : ca.parentElement;
    const n = sel.anchorNode && (sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement);
    const box = (cae && cae.closest('.cmt .cb, .cmt .rb')) || (n && n.closest('.cmt .cb, .cmt .rb'));
    if (!box || !box.contains(sel.focusNode) || !box.contains(sel.anchorNode)) return false;
    const q = selSource(rng).trim(); if (!q) return false;
    this.cid = box.closest('.cmt').dataset.cid; this.rk = box.matches('.rb') ? box.closest('.rep').dataset.rk : ''; this.q = q; this.box = box;
    return true;
  },
  check() {
    const el = $('fmtbar'), f = state.field && document.body.contains(state.field) ? state.field : null, typing = !!(state.editing && f && RT.is(f) && f.contains(document.activeElement));
    if (document.body.classList.contains('pdfpage') || document.querySelector('.modal')) return this.hide();
    const sel = window.getSelection(), some = !!(sel && !sel.isCollapsed && sel.rangeCount);
    if (COARSE.matches && typing) { // docked: always there while you type
      this.paint(true); el.classList.add('dock'); el.hidden = false; document.body.classList.add('fmtdock');
      const vv = window.visualViewport; el.style.left = ''; el.style.top = ''; el.style.bottom = vv ? Math.max(0, innerHeight - vv.height - vv.offsetTop) + 'px' : ''; return;
    }
    if (!some) return this.hide();
    const n = sel.anchorNode && (sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement);
    if (!n || n.closest('.cmt,.ai,.drawbox,math-field')) return this.hide();
    const inside = typing && f.contains(sel.anchorNode) && f.contains(sel.focusNode);
    const list = inside ? [state.editing] : selBlocks(sel).filter(x => x.q && state.editing !== x.id);
    if (!list.length || !sel.toString().replace(/[\s\u200b\uFEFF]/g, '')) return this.hide();
    el.classList.remove('dock'); document.body.classList.remove('fmtdock'); this.paint(false); el.hidden = false; el.style.bottom = '';
    const r = sel.getRangeAt(0).getBoundingClientRect(), sc = $('scroll').getBoundingClientRect(), w = el.offsetWidth, h = el.offsetHeight;
    if (r.bottom < sc.top || r.top > sc.bottom) { el.hidden = true; return; } // scrolled away
    el.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2)) + 'px';
    const above = r.top - h - 8, below = r.bottom + 8; el.style.top = (COARSE.matches && below + h < innerHeight - 8 ? below : above >= sc.top + 4 ? above : below + h < innerHeight - 8 ? below : sc.top + 8) + 'px'; // (the phone's own copy menu sits above the words)
  }
};
if (window.visualViewport) ['resize', 'scroll'].forEach(k => visualViewport.addEventListener(k, () => { if (!$('fmtbar').hidden) SelBub.soon(30); }));
$('blocks').addEventListener('focusin', () => { if (COARSE.matches) SelBub.soon(30); });
$('blocks').addEventListener('focusout', () => { if (COARSE.matches) SelBub.soon(200); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !state.editing && !$('fmtbar').hidden && !document.querySelector('.menu,.pop,.modal')) { getSelection().removeAllRanges(); SelBub.hide(); } });
document.addEventListener('selectionchange', () => SelBub.soon(160));
document.addEventListener('scroll', e => { if (e.target !== $('fmtbar')) SelBub.soon(60); }, true);

document.addEventListener('mousedown', e => { if (e.target.closest && e.target.closest('.cmt button, .achips button')) e.preventDefault(); }); // (the box you type in keeps the focus, so the card doesn't shrink under the pointer between press and click)

// ---------------------------------------------------------------- your own highlights inside comments and Claude's replies
function linearOf(root) {
  const units = []; const walk = n => { for (const ch of [...n.childNodes]) { if (ch.nodeType === 3) units.push({ n: ch, t: ch.nodeValue }); else if (ch.nodeType === 1) { if (ch.classList.contains('katex')) { const a = ch.querySelector('annotation'); units.push({ n: ch, t: '$' + (a ? a.textContent.trim() : ch.textContent) + '$', k: 1 }); } else if (!ch.matches('button,svg,canvas,script,style,.katex-mathml')) walk(ch); } } };
  walk(root);
  let s = ''; const map = []; let sp = true;
  units.forEach((u, ui) => { for (let i = 0; i < u.t.length; i++) { const c = u.t[i]; if (c === '​' || c === '﻿') continue; if (/\s/.test(c)) { if (sp) continue; s += ' '; map.push([ui, i]); sp = true; } else { s += c; map.push([ui, i]); sp = false; } } });
  return { units, s, map };
}
function wrapQuote(root, quote, mk) {
  const L = linearOf(root); const q = String(quote || '').replace(/[​﻿]/g, '').replace(/\s+/g, ' ').trim(); if (!q) return false;
  const a = L.s.indexOf(q); if (a < 0) return false;
  const A = L.map[a], B = L.map[a + q.length - 1];
  for (let ui = A[0]; ui <= B[0]; ui++) {
    const u = L.units[ui]; if (!u || !u.n.parentNode) continue;
    if (u.k) { const w = mk(); u.n.replaceWith(w); w.appendChild(u.n); continue; }
    const st = ui === A[0] ? A[1] : 0, en = ui === B[0] ? B[1] + 1 : u.n.nodeValue.length; if (en <= st) continue;
    let node = u.n; if (st > 0) node = node.splitText(st); if (en - st < node.nodeValue.length) node.splitText(en - st);
    const w = mk(); node.replaceWith(w); w.appendChild(node);
  }
  return true;
}
function cmtOfCard(card) { if (card && /^pdf:/.test(card.dataset.cb || '')) return typeof Ann !== 'undefined' ? Ann.cmtOf(card.dataset.cid) : [null, null]; // a comment on a PDF reading
  const b = card && state.blocks.get(card.dataset.cb); const c = b && (b.comments || []).find(x => x.id === card.dataset.cid); return [b, c]; }
// save a comment's owner: a block of the notes, or (b.pdf) the reading's comments
function saveCmtOwner(b) { if (b && b.pdf) Ann.save(); else Store.saveBlock(state.docId, b, 0); }
function paintCmtHl(root) {
  (root || document).querySelectorAll('.cmt').forEach(card => {
    const [, c] = cmtOfCard(card); const hl = (c && c.hl) || []; const sig = JSON.stringify(hl);
    if (card._hlsig === sig) return; card._hlsig = sig;
    card.querySelectorAll('mark.chl').forEach(m => m.replaceWith(...m.childNodes));
    card.querySelectorAll('.cb,.rb').forEach(x => x.normalize());
    for (const h of hl) { const box = h.r ? card.querySelector('.rep[data-rk="' + h.r + '"] .rb') : card.querySelector('.cb'); if (box) wrapQuote(box, h.q, () => { const m = document.createElement('mark'); m.className = 'hl chl hl-' + (h.col || 'yellow'); return m; }); }
  });
}
function refreshCmtCards(b) {
  if (b && b.pdf) { Ann.renderCmts(); return; }
  keepFocus(() => { const el = inlineCmts(b); if (el) markAnchors(el, b); renderCmts(); });
}
const HlBub = {
  el: null,
  ensure() {
    if (this.el) return this.el; const d = document.createElement('div'); d.className = 'selbub hlbub'; d.hidden = true;
    d.innerHTML = ['yellow', 'green', 'pink', 'blue'].map(c => '<button data-hc="' + c + '" title="Highlight ' + c + '"><i class="dot hl-' + c + '"></i></button>').join('') + '<button data-hc="clear" title="Remove highlight">✕</button><button data-hc="keep" title="Keep only the highlighted parts of this thread; remove the rest" class="hlkeep">✂ Keep highlights</button>';
    // read the selection the moment the button is pressed (before anything can re-render or clear it)
    d.addEventListener('pointerdown', e => { e.preventDefault(); this.capture(); });
    d.addEventListener('mousedown', e => e.preventDefault());
    d.addEventListener('click', e => {
      const k = e.target.closest('[data-hc]'); if (!k) return;
      try {
        if (!this.cid || !this.q) { toast('Select some words in the comment first'); return this.hide(); }
        const card = (this.card && this.card.isConnected && this.card) || document.querySelector('.cmt[data-cid="' + this.cid + '"]'); const [b, c] = cmtOfCard(card);
        if (!b || !c) { toast('Couldn’t find that comment — try again'); return this.hide(); }
        if (k.dataset.hc === 'keep') { // the current selection counts as highlighted too
          const r = this.rk || ''; if (!(c.hl || []).some(h => (h.r || '') === r && h.q === this.q)) c.hl = (c.hl || []).concat([{ q: this.q, col: state.hlColor || 'yellow', r }]);
          try { getSelection().removeAllRanges(); } catch (er) {} this.hide(); keepHighlights(b, c); return; }
        const r = this.rk || '', q = this.q;
        if (k.dataset.hc === 'clear') c.hl = (c.hl || []).filter(h => !((h.r || '') === r && (h.q.includes(q) || q.includes(h.q))));
        else c.hl = (c.hl || []).filter(h => !((h.r || '') === r && h.q === q)).concat([{ q, col: k.dataset.hc, r }]);
        saveCmtOwner(b);
        try { getSelection().removeAllRanges(); } catch (er) {}
        this.hide(); refreshCmtCards(b);
        const shown = document.querySelector('.cmt[data-cid="' + this.cid + '"] mark.chl');
        if (k.dataset.hc !== 'clear' && !shown) toast('Saved the highlight, but couldn’t place it on the text');
      } catch (er) { toast('Highlight failed: ' + ((er && er.message) || er)); this.hide(); }
    });
    document.body.appendChild(d); return (this.el = d);
  },
  hide() { if (this.el) this.el.hidden = true; },
  // remember which comment / reply and which words are selected
  capture() {
    const sel = window.getSelection(); if (!sel || sel.isCollapsed || !sel.rangeCount) return false;
    const rng = sel.getRangeAt(0); const ca = rng.commonAncestorContainer; const cae = ca.nodeType === 1 ? ca : ca.parentElement;
    const n = sel.anchorNode && (sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement);
    const box = (cae && cae.closest('.cmt .cb, .cmt .rb')) || (n && n.closest('.cmt .cb, .cmt .rb'));
    if (!box || !box.contains(sel.focusNode) || !box.contains(sel.anchorNode)) return false;
    const q = selSource(rng).trim(); if (!q) return false;
    this.cid = box.closest('.cmt').dataset.cid; this.rk = box.matches('.rb') ? box.closest('.rep').dataset.rk : ''; this.q = q; this.box = box; this.card = box.closest('.cmt');
    return true;
  },
  check() {
    const sel = window.getSelection(); if (!sel || sel.isCollapsed || !sel.rangeCount) return this.hide();
    if (!this.capture()) return this.hide();
    const d = this.ensure(); d.hidden = false;
    const rr = sel.getRangeAt(0).getBoundingClientRect(); const w = d.offsetWidth, h = d.offsetHeight;
    d.style.left = Math.max(8, Math.min(innerWidth - w - 8, rr.left + rr.width / 2 - w / 2)) + 'px';
    d.style.top = (rr.top - h - 8 < 56 ? rr.bottom + 8 : rr.top - h - 8) + 'px';
  }
};
document.addEventListener('selectionchange', () => { clearTimeout(HlBub.t); HlBub.t = setTimeout(() => HlBub.check(), 160); });
document.addEventListener('scroll', () => { clearTimeout(HlBub.t); HlBub.t = setTimeout(() => HlBub.check(), 60); }, true);

// ---------------------------------------------------------------- block clicks
const blocksEl = $('blocks');
blocksEl.addEventListener('mouseover', e => {
  const a = e.target.closest('a.ref[data-ref]'); clearTimeout(prevShowT); if (a) { prevShowT = setTimeout(() => { if (a.isConnected && a.matches(':hover')) showPreview(a); }, 280); return; } // only when the pointer rests on it, not when it crosses the page
});
blocksEl.addEventListener('mouseout', e => {
  const a = e.target.closest('a.ref'); if (a && !a.contains(e.relatedTarget)) { if (e.relatedTarget && e.relatedTarget.closest && e.relatedTarget.closest('.preview')) clearTimeout(prevHideT); else hidePreviewSoon(); if (!state.editing) clearArrows(); }
  const blk = e.target.closest('.blk'); if (blk && !blk.contains(e.relatedTarget) && !state.editing) clearArrows();
});
window.NBPeek({ root: blocksEl, scroller: $('scroll'), state, plain, showPreview, hidePreview, hidePreviewSoon, clearArrows });
$('scroll').addEventListener('scroll', () => { clearTimeout(prevShowT); hidePreview(); if (state.editing) drawArrowsFor(state.editing); else clearArrows(); if (state.ac && state.ac.place) state.ac.place(); else closePops(true); }, { passive: true });
blocksEl.addEventListener('contextmenu', e => {
  const blk = e.target.closest('.blk'); if (!blk || e.target.closest('textarea,input,canvas.inkedit')) return;
  if (e.target.closest('.cmt,.ai')) return; // right-click in a comment or a Claude answer: the browser's own menu (Copy)
  e.preventDefault(); if (!state.sel.has(blk.dataset.id)) setSel([blk.dataset.id]); openBlockMenu(blk.dataset.id, { getBoundingClientRect: () => ({ left: e.clientX, right: e.clientX, top: e.clientY, bottom: e.clientY }) });
});
let downAt = [0, 0]; blocksEl.addEventListener('mousedown', e => { downAt = [e.clientX, e.clientY]; }, true);
blocksEl.addEventListener('click', e => {
  const a = e.target.closest('a.ref'); if (a) { e.preventDefault(); hidePreview(); if (a.dataset.ref) jumpTo(a.dataset.ref); return; }
  const blk = e.target.closest('.blk'); if (!blk) return;
  const id = blk.dataset.id; const b = state.blocks.get(id); if (!b || b.type === 'page') return;
  const tbx = e.target.closest('.tbox'); if (tbx && blk.contains(tbx) && !tbx.closest('.ed')) { // tick / untick a check-off box (the k-th box in the block is the k-th ☐/☑ line)
    const boxes = [...blk.querySelectorAll('.view .tbox')]; const k = boxes.indexOf(tbx); if (k < 0) return; let n = -1;
    const lines = String(b.text || '').split('\n'); const i = lines.findIndex(l => /^[ \t\u00a0]*[☐☑]\s/.test(l) && ++n === k); if (i < 0) return;
    change(lines[i].includes('☐') ? 'tick' : 'untick', [id], () => { lines[i] = lines[i].replace(/[☐☑]/, m => m === '☐' ? '☑' : '☐'); b.text = lines.join('\n'); Store.saveBlock(state.docId, b, 0); });
    renderBlock(b); return;
  }
  const g = e.target.closest('[data-g]');
  if (g) {
    if (g.dataset.g === 'add') { openInsertMenu(g, id); return; }
    if (g.dataset.g === 'menu') { if (state.editing && state.editing !== id) stopEdit(); /* (else leaving that block a moment later would close this menu) */ if (!state.sel.has(id) && state.editing !== id) setSel([id]); openBlockMenu(id, g); return; }
    if (g.dataset.g === 'handle') { if (state.editing) stopEdit(); if (e.shiftKey || e.metaKey || e.ctrlKey) { selectClick(id, e); return; } if (!state.sel.has(id)) setSel([id], id); openBlockMenu(id, g); return; }
  }
  const mk = e.target.closest('.mk[data-mk]'); if (mk && blk.contains(mk) && mk.closest('.tools')) { openMarkChip(mk, id); return; }
  if (e.target.closest('[data-merge]')) { mergeAside([id]); return; }
  const cc = e.target.closest('[data-copycode]'); if (cc) { e.stopPropagation(); copyText(b.text || '', 'Code copied'); return; }
  const im = e.target.closest('[data-img]');
  if (im) { const k = im.dataset.img; if (k === 'pick') { state.imgTarget = id; $('fileIn').click(); } else if (k === 'crop') openCrop(id); else if (k === 'ocr') photoAI(id, 'transcribe'); else if (k === 'diagram') photoAI(id, 'diagram'); else if (k === 'w') { change('resize image', [id], () => { b.img.w = +im.dataset.w; Store.saveBlock(state.docId, b, 0); }); blk.querySelector('.slot').innerHTML = ''; renderBlock(b); } return; }
  const tb = e.target.closest('[data-tb]'); if (tb) { tableAction(b, tb); return; }
  const wg = e.target.closest('[data-wg]'); if (wg) { if (wg.dataset.wg === 'regen') { if (b.vk) VLB.start(id); else buildWidget(id); } else if (wg.dataset.wg === 'h') { b.h = +wg.dataset.h; Store.saveBlock(state.docId, b, 0); blk.querySelector('.slot').innerHTML = ''; renderBlock(b); } return; }
  if (e.target.closest('.drawbox') && e.target.closest('.ed')) return;
  if (e.target.closest('.ed') || e.target.closest('.ai') || e.target.closest('.cmt') || e.target.closest('.tools,.cmk') || e.target.closest('.xfbar,.xfolds,.vlslot')) return;
  if (e.shiftKey || e.metaKey || e.ctrlKey) { if (state.editing) stopEdit(); selectClick(id, e); return; }
  if (!getSelection().isCollapsed && (blk.contains(getSelection().anchorNode) || Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 5)) return; // words were selected (the drag may have started just outside the block)
  if (b.type === 'image' && !(b.img && (b.img.asset || b.img.data))) { state.imgTarget = id; $('fileIn').click(); }
  // the formula you clicked, by its place in the text: the editor may lay the line out a little differently, so where you clicked isn't enough
  const kx = e.target.closest('.katex'), body = blk.querySelector('.slot .view > .bx > .bb') || blk.querySelector('.slot .view'), ks = kx && body && body.contains(kx) ? [...body.querySelectorAll('.katex')] : [];
  startEdit(id, { cx: e.clientX, cy: e.clientY, math: ks.length ? { n: ks.indexOf(kx), all: ks.length, part: (e.clientX - kx.getBoundingClientRect().left) / (kx.getBoundingClientRect().width || 1) } : null });
});
function selectClick(id, e) {
  if (e.shiftKey && state.selAnchor) { const a = state.order.indexOf(state.selAnchor), z = state.order.indexOf(id); const [i, j] = a < z ? [a, z] : [z, a]; setSel(state.order.slice(i, j + 1), state.selAnchor); }
  else if (e.metaKey || e.ctrlKey) { const s = new Set(state.sel); s.has(id) ? s.delete(id) : s.add(id); setSel([...s], id); }
  else setSel([id], id);
}
document.addEventListener('mousedown', e => {
  if (!state.sel.size) return;
  if (e.target.closest('.blk,.selbar,.fmtbar,.menu,.pop,.bar,.modal,.side,.rpanel,.toast')) return;
  clearSel();
});

// ---------------------------------------------------------------- typing in a block
blocksEl.addEventListener('focusin', e => { const f = e.target.closest('[data-field],[data-cell]'); if (f) state.field = f; });
blocksEl.addEventListener('focusout', e => {
  const blk = e.target.closest('.blk'); if (!blk || blk.dataset.id !== state.editing) return;
  setTimeout(() => {
    const ae = document.activeElement;
    if (state.editing !== blk.dataset.id) return;
    if (ae && (blk.contains(ae) || ae.closest('.pop,.menu,.modal,.bar,.cmt,.selbar,.fmtbar,.rpanel'))) return;
    if (document.querySelector('.modal') || state.inkActive) return;
    const eb = state.blocks.get(state.editing); if (eb && eb.type === 'ink') return; // sketches end on Done or a click elsewhere
    const keep = ae && ae.closest('#side') ? [...document.querySelectorAll('.menu[data-side]')] : []; // a ⋯ menu just opened in the notes list stays open
    stopEdit(); keep.forEach(m => { if (!m.isConnected) document.body.appendChild(m); });
  }, 150);
});
document.addEventListener('pointerdown', e => {
  const eb = state.editing && state.blocks.get(state.editing); if (!eb || eb.type !== 'ink') return;
  if (e.target.closest('#b-' + eb.id + ',.menu,.pop,.modal,.bar,.selbar,.rpanel,.toast')) return;
  stopEdit();
}, true);
blocksEl.addEventListener('input', e => {
  const cell = e.target.closest('[data-cell]');
  if (cell) {
    const b = state.blocks.get(cell.closest('.blk').dataset.id); freezeMath(b); const [i, j] = cell.dataset.cell.split(',').map(Number);
    b.rows = rowsOf(b).map(r => r.slice()); while (b.rows[i].length <= j) b.rows[i].push(''); b.rows[i][j] = cell.value; delete b.text;
    refreshPreview(b); Store.saveBlock(state.docId, b, 700); return;
  }
  const f = e.target.closest('[data-field]'); if (!f) return;
  const blk = f.closest('.blk'); const b = blk && state.blocks.get(blk.dataset.id); if (!b) return; freezeMath(b);
  const field = f.dataset.field;
  if (field === 'cap') { if (b.type === 'ink') b.ink = Object.assign({}, b.ink, { cap: f.value }); else b.img = Object.assign({}, b.img, { cap: f.value }); }
  else if (f.dataset.eq) { RT.eqInput(f, e); b[field] = f.value === f._was.v ? f._was.text : eqStore(f.value); }
  else b[field] = f.value;
  b.updated = now();
  if (f.tagName === 'TEXTAREA') autoSize(f);
  state.lastAuto = null;
  if (field === 'text' && maybeShortcut(b, f)) return;
  if (field === 'kind') { blk.querySelector('.slot').innerHTML = ''; renderBlock(b); focusField(b.id, {}); }
  else refreshPreview(b);
  Store.saveBlock(state.docId, b, 700);
  if (field === 'text' || field === 'title' || field === 'cap') { autoComplete(f); if (field === 'text') slashMenu(b, f); }
  clearTimeout(state.numT); state.numT = setTimeout(() => { computeNums(); renderSide(); updateDocStat(); layoutCmts(); }, 600);
});
function maybeShortcut(b, f) {
  if (b.type !== 'p' || f.selectionStart !== f.value.length) return false;
  const v = f.value; let m;
  if ((m = v.match(/^(#{1,3})\s$/))) { b.text = ''; convertBlocks([b.id], 'h' + m[1].length); return true; }
  if (/^eq:\s$/i.test(v)) { b.text = ''; convertBlocks([b.id], 'math'); return true; }
  if ((m = v.match(/^```([\w+#.-]*)\s$/))) { b.text = ''; b.lang = codeLang(m[1]); convertBlocks([b.id], 'code'); return true; }
  if (/^---$/.test(v)) { b.text = ''; convertBlocks([b.id], 'divider'); insertAfter(b.id, 'p'); return true; }
  if (/^\|\s$/.test(v)) { b.text = ''; convertBlocks([b.id], 'table'); return true; } // "| " (the space isn't left in the first cell; "|x| …" stays text)
  if (/^(draw|ink|sketch):\s$/i.test(v)) { b.text = ''; convertBlocks([b.id], 'ink'); return true; }
  if ((m = v.match(/^([A-Za-z]+)([:.])\s$/)) && PREFIX[m[1].toLowerCase()] && (m[2] === ':' || PREFIX_DOT.has(m[1].toLowerCase()))) { b.text = ''; convertBlocks([b.id], 'box:' + PREFIX[m[1].toLowerCase()]); state.lastAuto = { id: b.id, text: v }; return true; }
  if ((m = v.match(/^\[(todo|check|ask|try|star|!|error)\]\s$/i))) { b.text = ''; f.value = ''; const k = { todo: 'todo', check: 'check', ask: 'ask', try: 'pencil', star: 'star', '!': 'star', error: 'error' }[m[1].toLowerCase()]; b.marks = Object.assign({}, b.marks, { [k]: { t: now() } }); Store.saveBlock(state.docId, b, 0); renderBlock(b); return true; }
  return false;
}
// Backspace or ⌘Z right after "pf: " / "thm: " made a box: back to the words you typed, in a Text block (Notion)
function revertAuto(id) {
  const a = state.lastAuto; if (!a || a.id !== id || state.editing !== id) return false;
  const b = state.blocks.get(id); if (!b || b.type !== 'box' || (b.text || '').trim() || (b.title || '').trim()) { state.lastAuto = null; return false; }
  state.lastAuto = null; const top = state.undo[state.undo.length - 1];
  const prev = top && top.label === 'turn into' && top.before && top.before[id] && Object.keys(top.before).length === 1 ? top.before[id] : null;
  if (prev) state.undo.pop();
  const nb = Object.assign(prev ? clone(prev) : Object.assign({}, b, { type: 'p' }), { text: a.text }); if (!prev) { delete nb.kind; delete nb.title; }
  nb.updated = now(); state.blocks.set(id, nb); Store.saveBlock(state.docId, nb, 0);
  const el = $('b-' + id); if (el) el.querySelector('.slot').innerHTML = '';
  state.editing = null; state.field = null; renderAll(); startEdit(id, { caret: a.text.length });
  if (prev) state.editBefore = { [id]: snapBlock(prev) };
  return true;
}
blocksEl.addEventListener('keydown', e => {
  const cell = e.target.closest('[data-cell]');
  if (cell && e.key === 'Enter') {
    e.preventDefault(); const b = state.blocks.get(cell.closest('.blk').dataset.id); const [i, j] = cell.dataset.cell.split(',').map(Number);
    const rows = rowsOf(b); if (i === rows.length - 1) { tableAction(b, { dataset: { tb: 'addrow' } }); }
    setTimeout(() => focusField(b.id, { field: (i + 1) + ',' + j }), 0); return;
  }
  if (cell && e.key === 'Tab' && !e.shiftKey && !e.altKey && !MOD(e)) { // Tab in the last cell: a new row, in its first cell (Docs / Notion)
    const b = state.blocks.get(cell.closest('.blk').dataset.id); const [i, j] = cell.dataset.cell.split(',').map(Number); const rows = rowsOf(b);
    if (i === rows.length - 1 && j >= Math.max(...rows.map(r => r.length)) - 1) { e.preventDefault(); tableAction(b, { dataset: { tb: 'addrow' } }); setTimeout(() => focusField(b.id, { field: (i + 1) + ',0' }), 0); return; }
  }
  if (e.target.closest('.matom,.drawbox')) return;
  const f = e.target.closest('[data-field],[data-cell]'); if (!f) return;
  if (f.dataset.eq && RT.eqKey(f, e)) { e.preventDefault(); return; } // equation: suggestions, Tab to the next place, Backspace after a quick form
  if (popKey(e)) return;
  const blk = f.closest('.blk'); const id = blk.dataset.id; const b = state.blocks.get(id);
  const mod = MOD(e);
  if (mod && e.key === 'Enter') { e.preventDefault(); insertAfter(id, 'p'); return; }
  if (e.key === 'Escape') { e.preventDefault(); if (document.querySelector('.pop.ac,.pop.pal,.pop.ins,.menu')) { closePops(); return; } stopEdit(true); return; } // a menu open: Esc closes it first
  if (mod && !e.shiftKey && !e.altKey && ['b', 'i', 'u'].includes(e.key.toLowerCase())) { e.preventDefault(); format({ b: 'bold', i: 'italic', u: 'underline' }[e.key.toLowerCase()]); return; }
  if (mod && e.shiftKey && (e.code === 'Digit8' || e.code === 'Digit7' || e.code === 'Digit9')) { e.preventDefault(); format(e.code === 'Digit8' ? 'ul' : e.code === 'Digit7' ? 'ol' : 'task'); return; } // like Google Docs
  if (mod && e.shiftKey && e.key.toLowerCase() === 'h') { e.preventDefault(); format('hl'); return; }
  if (mod && e.shiftKey && e.key.toLowerCase() === 'm') { e.preventDefault(); format('comment'); return; }
  if (mod && e.shiftKey && e.key.toLowerCase() === 'k') { e.preventDefault(); openMarkMenu(null, [id]); return; }
  if (mod && e.key === ';') { e.preventDefault(); openPalette(); return; }
  if (mod && e.key.toLowerCase() === 'a' && isTA(f) && f.selectionStart === 0 && f.selectionEnd === f.value.length) { e.preventDefault(); stopEdit(); setSel(state.order.slice(), state.order[0]); return; }
  if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); moveBlocks([id], e.key === 'ArrowUp' ? -1 : 1); return; }
  if (isTA(f) && b.type === 'code' && mod && !e.altKey && (e.key === '/' || e.code === 'Slash')) { e.preventDefault(); codeCommentTA(f); return; }
  if (isTA(f) && b.type === 'code' && e.key === 'Tab') { e.preventDefault(); codeIndent(f, e.shiftKey); return; }
  if (isTA(f) && b.type === 'code' && !mod && !e.altKey && !e.isComposing && codeKey(f, e)) { e.preventDefault(); return; }
  if (isTA(f) && e.key === 'Tab') { // Tab / Shift+Tab on a list line: one level in / out
    const s = f.value.lastIndexOf('\n', f.selectionStart - 1) + 1; const rest = f.value.slice(s);
    if (/^[ \u00a0\t]*([-•◦▪☐☑+]|\d+[.)])\s/.test(rest)) { e.preventDefault(); const c0 = f.selectionStart;
      if (!e.shiftKey) { f.setSelectionRange(s, s); typeText(f, '  '); f.setSelectionRange(c0 + 2, c0 + 2); }
      else { const ind = rest.match(/^[ \u00a0]*/)[0].length; const k = Math.min(2, ind); if (k) { f.setRangeText('', s, s + k); f.setSelectionRange(Math.max(s, c0 - k), Math.max(s, c0 - k)); f.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertReplacementText' })); } }
      return; }
  }
  // ```python + Enter: a code block in that language (the space version is in maybeShortcut)
  if (e.key === 'Enter' && !e.shiftKey && !mod && b && b.type === 'p' && f.dataset.field === 'text') { const m = String(f.value || '').replace(/[\u200b\uFEFF]/g, '').match(/^\s*```([\w+#.-]*)\s*$/); if (m) { e.preventDefault(); b.text = ''; b.lang = codeLang(m[1]); convertBlocks([b.id], 'code'); return; } }
  if (isTA(f) && e.key === 'Enter' && !e.shiftKey && !mod) {
    const s = f.value.lastIndexOf('\n', f.selectionStart - 1) + 1; const line = f.value.slice(s, f.selectionStart);
    const lm = line.match(/^([ \u00a0\t]*)([-•◦▪☐☑+]|(\d+)([.)]))\s(.*)$/);
    if (lm) { e.preventDefault(); if (!lm[5].trim()) { f.setSelectionRange(s, f.selectionStart); typeText(f, ''); } else typeText(f, '\n' + lm[1] + (lm[3] ? (+lm[3] + 1) + lm[4] : lm[2] === '☑' ? '☐' : lm[2]) + ' '); return; }
  }
  const atStart = f.selectionStart === 0 && f.selectionEnd === 0, atEnd = f.selectionStart === (f.value || '').length;
  if (e.key === 'Backspace' && !mod && !e.altKey && state.lastAuto && !(f.value || '').length && revertAuto(id)) { e.preventDefault(); return; }
  if (e.key === 'Backspace' && !(f.value || '').length && f.dataset.field === 'text' && !(b.type === 'box' && b.title) && b.type !== 'table') {
    e.preventDefault(); const prev = Extras.step(id, -1); state.editing = null; deleteBlocks([id], 'delete empty block'); if (prev) startEdit(prev); return;
  }
  // Notion-style: the blocks behave like one page of text
  if (RT.is(f) && f.dataset.field === 'text' && !mod && !e.altKey && !cell) {
    if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && !e.shiftKey) { const dir = e.key === 'ArrowUp' ? -1 : 1; const edge = caretEdge(f, dir); if (edge) { const nid = Extras.step(id, dir); if (nid) { e.preventDefault(); gotoBlock(nid, dir, edge.x); } return; } }
    if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && e.shiftKey) { const dir = e.key === 'ArrowUp' ? -1 : 1; const edge = caretEdge(f, dir, true); if (edge && state.order[state.order.indexOf(id) + dir]) { e.preventDefault(); selectAcross(f, dir); } return; }
    if (e.key === 'ArrowLeft' && atStart && !e.shiftKey) { const nid = Extras.step(id, -1); if (nid) { e.preventDefault(); startEdit(nid); } return; }
    if (e.key === 'ArrowRight' && atEnd && !e.shiftKey) { const nid = Extras.step(id, 1); if (nid) { e.preventDefault(); startEdit(nid, { at: 'start' }); } return; }
    if (e.key === 'Backspace' && atStart && (f.value || '').length && !e.shiftKey) { if (mergeBlocks(id, -1)) e.preventDefault(); return; }
    if (e.key === 'Delete' && atEnd && !e.shiftKey) { if (mergeBlocks(id, 1)) e.preventDefault(); return; }
  }
  if (e.key === 'ArrowUp' && atStart && !e.shiftKey && !cell) { const nid = Extras.step(id, -1); if (nid) { e.preventDefault(); startEdit(nid); } }
  if (e.key === 'ArrowDown' && atEnd && !e.shiftKey && isTA(f) && !cell) { const nid = Extras.step(id, 1); if (nid) { e.preventDefault(); startEdit(nid, { at: 'start' }); } }
  if (f.dataset.field === 'title' && e.key === 'Enter') { e.preventDefault(); focusField(id, { field: 'text' }); return; }
  // Enter in a heading ends it (Notion): the words after the caret go on in a new Text block; Shift+Enter still breaks the line
  if (/^h[123]$/.test(b.type) && f.dataset.field === 'text' && isTA(f) && e.key === 'Enter' && !e.shiftKey && !mod && !e.altKey && !e.isComposing) {
    e.preventDefault(); const v = f.value || '', c0 = f.selectionStart, c1 = f.selectionEnd;
    if (c0 === 0 && c1 === 0 && v.trim()) { // at the very start: an empty Text line above, the heading stays where the caret is
      const i = state.order.indexOf(id); const pp = i > 0 ? state.blocks.get(state.order[i - 1]).pos : b.pos - 1024;
      const nb = newBlock('p'); nb.pos = (pp + b.pos) / 2; change('add block', [], () => { state.blocks.set(nb.id, nb); Store.saveBlock(state.docId, nb, 0); return [nb.id]; });
      sortOrder(); renderAll(); focusField(id, { caret: 0 }); return; }
    b.text = v.slice(0, c0).replace(/\s+$/, ''); const tail = v.slice(c1).replace(/^\s+/, ''); b.updated = now(); Store.saveBlock(state.docId, b, 0);
    stopEdit(); const nb = insertAfter(id, 'p', tail ? { text: tail } : {}, false); if (nb) startEdit(nb.id, { caret: 0 }); return;
  }
  if (RT.is(f) && e.key === 'Enter' && !mod && !e.defaultPrevented) { e.preventDefault(); typeText(f, '\n'); }
});
function isTA(f) { return !!f && (f.tagName === 'TEXTAREA' || RT.is(f)); }
// ---------------------------------------------------------------- moving and merging across blocks (Notion-style)
// where the caret is on screen; null unless it sits on the first (dir < 0) / last (dir > 0) line of the text
function caretRect() {
  const s = getSelection(); if (!s.rangeCount) return null; const r = s.getRangeAt(0).cloneRange(); r.collapse(!(s.focusNode === r.endContainer && s.focusOffset === r.endOffset));
  let q = [...r.getClientRects()].find(x => x.height); if (q) return q;
  const n = r.startContainer, o = r.startOffset;
  if (n.nodeType === 3 && n.data.length) { const r2 = document.createRange(); if (o > 0) { r2.setStart(n, o - 1); r2.setEnd(n, o); const x = r2.getBoundingClientRect(); if (x.height) return { left: x.right, right: x.right, top: x.top, bottom: x.bottom, height: x.height }; } if (o < n.data.length) { r2.setStart(n, o); r2.setEnd(n, o + 1); const x = r2.getBoundingClientRect(); if (x.height) return { left: x.left, right: x.left, top: x.top, bottom: x.bottom, height: x.height }; } }
  const el = n.nodeType === 1 ? (n.childNodes[o] && n.childNodes[o].nodeType === 1 ? n.childNodes[o] : n.childNodes[o - 1] && n.childNodes[o - 1].nodeType === 1 ? n.childNodes[o - 1] : n) : n.parentElement;
  const x = el && el.getBoundingClientRect && el.getBoundingClientRect(); return x && x.height ? x : null;
}
function caretEdge(f, dir, anySel) {
  const s = getSelection(); if (!s.rangeCount || (!anySel && !s.isCollapsed)) return null;
  const q = caretRect(); if (!q) return null;
  const all = document.createRange(); all.selectNodeContents(f); const rs = [...all.getClientRects()].filter(x => x.height && x.width >= 0);
  if (!rs.length) return { x: q.left };
  const lh = parseFloat(getComputedStyle(f).lineHeight) || 24;
  if (dir < 0) { const top = Math.min(...rs.map(x => x.top)); return q.top - top < lh * 0.7 ? { x: q.left } : null; }
  const bot = Math.max(...rs.map(x => x.bottom)); return bot - q.bottom < lh * 0.7 ? { x: q.left } : null;
}
// into the block above / below, the caret at the same horizontal spot on its nearest line
function gotoBlock(nid, dir, x) {
  const el = $('b-' + nid); const b = state.blocks.get(nid); if (!el || !b) return;
  const v = el.querySelector('.view'); let y = null;
  if (v && ['p', 'h1', 'h2', 'h3', 'box'].includes(b.type)) { const r = document.createRange(); r.selectNodeContents(v.querySelector('.bb') || v); const rs = [...r.getClientRects()].filter(q => q.height);
    if (rs.length) { const q = dir < 0 ? rs.reduce((a, c) => c.bottom > a.bottom ? c : a) : rs.reduce((a, c) => c.top < a.top ? c : a); y = q.top + Math.min(q.height / 2, 10); } }
  if (y == null) { startEdit(nid, dir < 0 ? {} : { at: 'start' }); return; }
  { const sc = $('scroll'), s = sc.getBoundingClientRect(), d = y > s.bottom - 40 ? y - s.bottom + 40 : y < s.top + 32 ? y - s.top - 32 : 0; if (d) { const t = sc.scrollTop; sc.scrollTop += d; y -= sc.scrollTop - t; } } // that line on screen first: the caret can only be put where it shows
  startEdit(nid, { cx: x, cy: y, noAtom: true });
}
// Backspace at the start of a block joins it to the one above; Delete at the end pulls the next one up (as in Notion)
function mergeBlocks(id, dir) {
  const i = state.order.indexOf(id); const oid = state.order[i + dir]; if (!oid) return false;
  if (Extras.shut(state.blocks.get(oid))) { stopEdit(); Extras.reveal(oid); setSel([oid], oid); return true; } // never join with a block that is shut: it opens, selected
  const TXT = ['p', 'h1', 'h2', 'h3'];
  const [aid, bid] = dir < 0 ? [oid, id] : [id, oid]; const A = state.blocks.get(aid), B = state.blocks.get(bid); if (!A || !B) return false;
  if (!(TXT.includes(A.type) || A.type === 'box') || !TXT.includes(B.type)) { if (dir < 0) { stopEdit(); setSel([oid], oid); } return true; } // a drawing, image, equation…: select it (Backspace again deletes it)
  const f = $('b-' + id) && $('b-' + id).querySelector('.rt[data-field="text"]'); if (f) state.blocks.get(id).text = f.value;
  stopEdit();
  const at = (A.text || '').length;
  change('merge blocks', [aid, bid], () => { A.text = (A.text || '') + (B.text || ''); A.updated = now(); for (const k of ['comments', 'folds']) if ((B[k] || []).length) A[k] = (A[k] || []).concat(B[k]); if (B.qa) A.qa = Object.assign({}, B.qa, A.qa || {}); if (B.marks) A.marks = Object.assign({}, B.marks, A.marks || {}); /* (its comments, answers and marks come along) */ Store.saveBlock(state.docId, A, 0); state.blocks.delete(bid); Store.deleteBlock(state.docId, bid); });
  sortOrder(); renderAll(); startEdit(aid, { caret: at });
  return true;
}
// Shift+↑/↓ past the first/last line: the selection carries on into the neighbouring blocks (then copy it)
function selectAcross(f, dir) {
  const s = getSelection(); if (!s.rangeCount) return;
  const ar = document.createRange(); ar.setStart(s.anchorNode, s.anchorOffset); let aq = [...ar.getClientRects()].find(x => x.height); if (!aq) { const t = s.anchorNode; aq = (t.nodeType === 1 ? t : t.parentElement).getBoundingClientRect(); }
  const fq = caretRect(); const ax = aq.left, ay = aq.top + aq.height / 2;
  stopEdit();
  const a = caretAt(ax, ay); if (!a) return;
  const sel = getSelection(); sel.setBaseAndExtent(a.startContainer, a.startOffset, a.startContainer, a.startOffset);
  lineStep(sel, fq ? fq.left : ax, fq ? (dir > 0 ? fq.bottom : fq.top) : ay, dir);
}
// move the selection's moving end one line up/down by position (skips the gaps and buttons between blocks)
function lineStep(sel, x, y, dir) {
  const okNode = n => { const e = n && (n.nodeType === 1 ? n : n.parentElement); return e && e.closest('#blocks .view') && !e.closest('button,.tools,.gut,.mks,.katex-mathml'); };
  for (let k = 1; k < 60; k++) { const yy = y + dir * (k * 6); const r = caretAt(x, yy); if (r && okNode(r.startContainer)) { const q = [...r.getClientRects()].find(z => z.height); if (q && (dir > 0 ? q.top < y - 1 : q.bottom > y + 1)) continue; try { sel.extend(r.startContainer, r.startOffset); } catch (e) {} return true; } }
  return false;
}
// …and keeps extending with Shift+arrows while the notes are selected as text
document.addEventListener('keydown', e => {
  if (!e.shiftKey || e.ctrlKey || e.metaKey || e.altKey || !/^Arrow(Up|Down|Left|Right)$/.test(e.key)) return;
  const t = e.target; if (t && t.closest && t.closest('input,textarea,[contenteditable="true"]')) return;
  const s = getSelection(); if (!s.rangeCount || s.isCollapsed) return; const n = s.focusNode; const el = n && (n.nodeType === 1 ? n : n.parentElement); if (!el || !el.closest('#blocks')) return;
  e.preventDefault();
  if (/Up|Down/.test(e.key)) { const r = document.createRange(); r.setStart(s.focusNode, s.focusOffset); let q = [...r.getClientRects()].find(z => z.height); if (!q) { const el2 = s.focusNode.nodeType === 1 ? s.focusNode : s.focusNode.parentElement; q = el2.getBoundingClientRect(); } const dir = e.key === 'ArrowUp' ? -1 : 1; lineStep(s, q.left, dir > 0 ? q.bottom : q.top, dir); return; }
  try { s.modify('extend', e.key === 'ArrowLeft' ? 'backward' : 'forward', 'character'); } catch (x) {}
}, true);
// insert text the way typing does, so the browser's own ⌘Z keeps working inside the box
// code block: Tab indents (several lines selected → all of them), Shift+Tab takes 4 spaces (or a tab) off each line — like any code editor.
// The change goes in with the browser's own insertText, so ⌘Z undoes it as one step.
// code colours while you type (Nov 11, user): the same highlight.js colouring as when reading, drawn under a see-through textarea
function codeHl(t) { const pre = t.previousElementSibling; if (!pre || !pre.classList.contains('codehl')) return; const sel = t.closest('.codeb') && t.closest('.codeb').querySelector('select[data-field="lang"]');
  const bk = t.closest('.blk'), cb = bk && state.blocks.get(bk.dataset.id);
  pre.firstChild.innerHTML = markCode(codeHtml(t.value, sel ? sel.value : 'python'), t.value, cb && cb.hls) + '\n'; }
document.addEventListener('input', e => { if (e.target.matches && e.target.matches('textarea.ip-code')) codeHl(e.target); }, true);
document.addEventListener('change', e => { if (e.target.matches && e.target.matches('select[data-field="lang"]')) { const c = e.target.closest('.codeb'); const t = c && c.querySelector('textarea.ip-code'); if (t) codeHl(t); } }, true);
function codeIndent(f, out) {
  const v = f.value, s0 = f.selectionStart, e0 = f.selectionEnd;
  if (!out && s0 === e0) { typeText(f, '    '); return; }
  if (!out && v.slice(s0, e0).indexOf('\n') < 0 && !(s0 === v.lastIndexOf('\n', s0 - 1) + 1 && (e0 === v.length || v[e0] === '\n') && e0 > s0)) { typeText(f, '    '); return; } // words within one line: replaced by the indent, as usual
  const ls = v.lastIndexOf('\n', s0 - 1) + 1; let le = e0 > s0 && v[e0 - 1] === '\n' ? e0 - 1 : e0; le = v.indexOf('\n', le); if (le < 0) le = v.length;
  const lines = v.slice(ls, le).split('\n'); let first = 0, total = 0;
  const next = lines.map((l, i) => { if (!out) { if (!l && lines.length > 1) return l; if (i === 0) first = 4; total += 4; return '    ' + l; } const m = l.match(/^( {1,4}|\t)/); const n = m ? m[0].length : 0; if (i === 0) first = -n; total -= n; return l.slice(n); }).join('\n');
  if (next === v.slice(ls, le)) return;
  f.setSelectionRange(ls, le); if (!document.execCommand('insertText', false, next)) { f.setRangeText(next, ls, le, 'end'); f.dispatchEvent(new Event('input', { bubbles: true })); }
  if (s0 === e0) { const c = Math.max(ls, s0 + first); f.setSelectionRange(c, c); } else f.setSelectionRange(s0 === ls ? ls : Math.max(ls, s0 + first), Math.max(ls, e0 + total));
}
// code block typing like a code editor (Nov 18, user): Enter keeps the line's indent (one level more after ( [ { or a colon,
// one less after return / pass / break…); brackets and quotes close themselves; typing the closer steps over it;
// a closer typed on an empty indented line moves back one level; Backspace between a pair removes both, and in leading spaces goes back to the last tab stop.
// Every change goes in through typeText, so ⌘Z undoes it as one step.
// ⌘/ / Ctrl+/ in code (Nov 18, user): comments out the caret's line, or every line the selection touches; again uncomments them.
// Also on code blocks selected as blocks, and on words highlighted in a code block you're reading (just those lines).
const CODE_CMT = { python: '#', r: '#', julia: '#', bash: '#', ruby: '#', yaml: '#', text: '#', c: '//', cpp: '//', csharp: '//', java: '//', kotlin: '//', swift: '//', go: '//', rust: '//', javascript: '//', typescript: '//', php: '//', json: '//', sql: '--', lua: '--', matlab: '%', latex: '%', html: ['<!--', '-->'], markdown: ['<!--', '-->'], css: ['/*', '*/'] };
// lines a..b of the text (by character offsets) commented / uncommented → { text, ls, len } (ls, len: where the changed lines now sit)
function codeToggleComment(v, a, b, lang) {
  const c = CODE_CMT[lang] || '#', wrap = Array.isArray(c), o = wrap ? c[0] : c, cl = wrap ? c[1] : '';
  const ls = v.lastIndexOf('\n', a - 1) + 1; let le = b > a && v[b - 1] === '\n' ? b - 1 : b; le = v.indexOf('\n', le); if (le < 0) le = v.length;
  const lines = v.slice(ls, le).split('\n'); const used = lines.filter(l => l.trim()); const lead = l => l.length - l.trimStart().length;
  const isC = l => l.trimStart().startsWith(o) && (!wrap || l.trimEnd().endsWith(cl));
  let out;
  if (used.length && used.every(isC)) out = lines.map(l => { if (!l.trim()) return l; const i = lead(l); let r = l.slice(i + o.length); if (r[0] === ' ') r = r.slice(1);
    if (wrap) { r = r.trimEnd(); r = r.slice(0, r.length - cl.length).replace(/ $/, ''); } return l.slice(0, i) + r; });
  else { const tg = used.length ? used : lines; const min = Math.min(...tg.map(lead)); // the marks line up at the least-indented line, like code editors
    out = lines.map(l => used.length && !l.trim() ? l : l.slice(0, min) + o + ' ' + l.slice(min) + (wrap ? ' ' + cl : '')); }
  const nx = out.join('\n'); return { text: v.slice(0, ls) + nx + v.slice(le), ls, len: nx.length, old: le - ls };
}
function codeCommentTA(f) {
  const v = f.value, s0 = f.selectionStart, e0 = f.selectionEnd; const sel = f.closest('.codeb') && f.closest('.codeb').querySelector('select[data-field="lang"]');
  const r = codeToggleComment(v, s0, e0, sel ? sel.value : 'python'); if (r.text === v) return;
  const le = r.ls + r.old; f.setSelectionRange(r.ls, le); const nx = r.text.slice(r.ls, r.ls + r.len);
  if (!document.execCommand('insertText', false, nx)) { f.setRangeText(nx, r.ls, le, 'end'); f.dispatchEvent(new Event('input', { bubbles: true })); }
  if (s0 === e0) { const fl = nx.split('\n')[0].length - v.slice(r.ls, le).split('\n')[0].length; const c = Math.max(r.ls, Math.min(r.ls + r.len, s0 + fl)); f.setSelectionRange(c, c); }
  else f.setSelectionRange(r.ls, r.ls + r.len); // the whole lines stay selected, so ⌘/ again undoes it
}
// not typing: the selected code blocks (all their lines), or the lines of code blocks under highlighted words
function commentCodeOutside() {
  const todo = []; // [id, a, b]
  if (state.sel.size) { for (const id of selIds()) { const b = state.blocks.get(id); if (b && b.type === 'code') todo.push([id, 0, (b.text || '').length]); } }
  else { const s = getSelection(); if (!s || s.isCollapsed || !s.rangeCount) return false; const rg = s.getRangeAt(0);
    document.querySelectorAll('#blocks .blk').forEach(el => { const b = state.blocks.get(el.dataset.id); const code = el.querySelector('.view pre code'); if (!b || b.type !== 'code' || !code || !rg.intersectsNode(code)) return;
      const at = (n, o) => { if (!code.contains(n)) return null; const r = document.createRange(); r.setStart(code, 0); r.setEnd(n, o); return r.toString().length; };
      const a = at(rg.startContainer, rg.startOffset), z = at(rg.endContainer, rg.endOffset); todo.push([b.id, a == null ? 0 : a, z == null ? (b.text || '').length : z]); }); }
  if (!todo.length) return false;
  const ids = todo.map(t => t[0]);
  change('comment code', ids, () => { for (const [id, a, z] of todo) { const b = state.blocks.get(id); const r = codeToggleComment(b.text || '', a, z, b.lang || 'python'); b.text = r.text; b.updated = now(); Store.saveBlock(state.docId, b, 0); } });
  const keep = selIds(), anc = state.selAnchor; renderAll(); if (keep.length) setSel(keep, anc);
  return true;
}
const CODE_PAIRS = { '(': ')', '[': ']', '{': '}', '"': '"', "'": "'", '`': '`' };
function codeKey(f, e) {
  const v = f.value, s = f.selectionStart, en = f.selectionEnd, k = e.key;
  const ls = v.lastIndexOf('\n', s - 1) + 1, before = v.slice(ls, s), next = v[en] || '', prev = v[s - 1] || '';
  const ind = before.match(/^[ \t]*/)[0], unit = ind.indexOf('\t') >= 0 && ind.indexOf(' ') < 0 ? '\t' : '    ';
  const sel = f.closest('.codeb') && f.closest('.codeb').querySelector('select[data-field="lang"]'); const lang = sel ? sel.value : 'python';
  const put = (text, c0, c1) => { typeText(f, text); if (c0 != null) f.setSelectionRange(c0, c1 == null ? c0 : c1); };
  const del = (a, b) => { f.setSelectionRange(a, b); let ok = false; try { ok = document.execCommand('delete'); } catch (x) {} if (!ok) { f.setRangeText('', a, b, 'start'); f.dispatchEvent(new Event('input', { bubbles: true })); } f.setSelectionRange(a, a); };
  const closer = c => c === ')' || c === ']' || c === '}';
  if (k === 'Enter' && !e.shiftKey) {
    const t = before.replace(/\s+$/, ''), last = t.slice(-1);
    const open = last === '(' || last === '[' || last === '{', colon = last === ':' && !/^\s*(#|\/\/)/.test(t);
    let ni = ind;
    if (open || colon) ni = ind + unit;
    else if (lang === 'python' && /^\s*(return|pass|break|continue|raise)\b/.test(before) && s === en && !v.slice(s, v.indexOf('\n', s) < 0 ? v.length : v.indexOf('\n', s)).trim()) ni = ind.endsWith(unit) ? ind.slice(0, -unit.length) : ind;
    if (open && s === en && next === CODE_PAIRS[last] && before.endsWith(last)) { put('\n' + ni + '\n' + ind, s + 1 + ni.length); return true; } // {|} → the caret on its own indented line, } below
    if (s === en) f.setSelectionRange(s, s + (v.slice(s).match(/^[ \t]*/)[0].length)); // spaces after the caret go
    put('\n' + ni); return true;
  }
  if (k === 'Backspace' && s === en && s > 0) {
    if (CODE_PAIRS[prev] && CODE_PAIRS[prev] === next && (closer(next) || prev === next)) { del(s - 1, s + 1); return true; }
    if (before.length && /^ +$/.test(before)) { const n = before.length % 4 || 4; del(s - Math.min(n, before.length), s); return true; }
    return false;
  }
  if (k.length !== 1) return false;
  if (closer(k)) {
    if (s === en && next === k) { f.setSelectionRange(s + 1, s + 1); return true; } // step over the one already there
    if (s === en && before.length && !before.trim() && ind.endsWith(unit)) { f.setSelectionRange(s - unit.length, s); put(k); return true; } // }, ] or ) on an empty line: one level back
    return false;
  }
  if (!CODE_PAIRS[k]) return false;
  const q = k === '"' || k === "'" || k === '`';
  if (s !== en) { const inner = v.slice(s, en); put(k + inner + CODE_PAIRS[k], s + 1, s + 1 + inner.length); return true; } // selected words: wrapped, still selected
  if (q && next === k) { f.setSelectionRange(s + 1, s + 1); return true; }
  if (q && k !== '`' && lang === 'python' && before.endsWith(k + k) && !before.endsWith(k + k + k) && (!next || /\s/.test(next))) { put(k + k + k + k, s + 1); return true; } // """ docstring: closed with """
  if (next && !/[\s)\]},;:]/.test(next)) return false; // in front of a word: just the one character
  if (q) {
    if (prev === '\\') return false;
    if (/[\w]/.test(prev) && !(/^[fFrRbBuU]{1,2}$/.test((before.match(/\w+$/) || [''])[0]) && lang === 'python')) return false; // don't, it's: an apostrophe (Python f' r' b' still pair)
    if (k === '`' && !/^(javascript|typescript|bash|go|markdown)$/.test(lang)) return false;
  }
  put(k + CODE_PAIRS[k], s + 1); return true;
}
function typeText(f, text) {
  if (RT.is(f)) { f.focus(); RT.insert(f, text); return; }
  f.focus();
  let ok = false; try { ok = document.execCommand('insertText', false, text); } catch (e) {}
  if (!ok) { const s = f.selectionStart, en = f.selectionEnd; f.setRangeText(text, s, en, 'end'); f.dispatchEvent(new Event('input', { bubbles: true })); }
}

// ---------------------------------------------------------------- global keys
document.addEventListener('keydown', e => {
  const mod = MOD(e); const k = e.key.toLowerCase();
  const inField = e.target.closest && e.target.closest('textarea,input,select,[contenteditable],.drawbox');
  if (e.target.closest && e.target.closest('embedpdf-container')) return; // the PDF reader handles its own keys
  if (mod && k === 'f') { e.preventDefault(); if (Panel.reader && Panel.tab === 'read' && (Panel._overReader || (e.target.closest && e.target.closest('#rpanel')))) Panel.openFind(); else openFind(); return; }
  if (mod && k === 'g' && !e.altKey && !(e.target.closest && e.target.closest('#rpanel'))) { e.preventDefault(); if ($('findbar').hidden || !state.find.q) openFind(); else stepFind(e.shiftKey ? -1 : 1); return; } // next / previous match
  if (mod && (k === '/' || e.code === 'Slash') && !e.altKey) { if (e.defaultPrevented) return; e.preventDefault(); if (!inField && !document.querySelector('.modal') && commentCodeOutside()) return; toggleHelp(); return; }
  if (e.key === 'Escape') { closePops(); hidePreview(); $('help').hidden = true; if (!document.querySelector('.modal') && !inField) clearSel(); }
  if (document.querySelector('.modal')) return;
  if (inField) return;
  if (e.key === '?' && !mod && !e.altKey) { e.preventDefault(); toggleHelp(); return; }
  if (mod && k === 'z' && !e.shiftKey) { e.preventDefault(); undo(); return; }
  if (mod && ((k === 'z' && e.shiftKey) || k === 'y')) { e.preventDefault(); redo(); return; }
  if (mod && k === ';') { e.preventDefault(); openPalette(); return; }
  if (mod && k === 'a') { e.preventDefault(); setSel(state.order.slice(), state.order[0]); return; }
  // Ctrl/⌘+V with nothing being edited: browsers send no paste event there, so a hidden paste target takes it (blocks copied in another tab /
  // the other notebook arrive through it); if still nothing arrives (Safari), paste this page's own last copy
  if (mod && k === 'v' && !e.shiftKey) { const pc = pasteCatcher(); pc.textContent = ''; pc.focus({ preventScroll: true });
    clearTimeout(window.__pastePend); window.__pastePend = setTimeout(() => { window.__pastePend = 0; pc.blur(); if (state.clip) pasteBlocks(selIds().pop()); }, 250); return; }
  if ((e.key === 'Delete' || e.key === 'Backspace') && !mod && !e.altKey) { const sel = getSelection(); if (sel && !sel.isCollapsed && sel.rangeCount && $('blocks').contains(sel.getRangeAt(0).commonAncestorContainer) && deleteSelText(sel)) { e.preventDefault(); return; } }
  if (mod && !e.shiftKey && !e.altKey && (k === '.' || k === ',')) { const sel = getSelection(); if (sel && !sel.isCollapsed) { e.preventDefault(); format(k === '.' ? 'sup' : 'sub'); return; } }
  if (!state.sel.size) {
    if (e.key === 'Enter' && state.order.length && document.activeElement === document.body) { e.preventDefault(); startEdit(state.order[state.order.length - 1]); }
    return;
  }
  const ids = selIds();
  // a toolbar / sidebar button or tab has the focus (you just clicked it): its keys are its own, not the selected blocks'
  if (!mod && /^(Enter| |Backspace|Delete|Arrow(Up|Down|Left|Right))$/.test(e.key) && e.target.closest && e.target.closest('button,a,[role="tab"],[role="menuitem"],summary') && !e.target.closest('#blocks')) return;
  if (mod && e.key === 'Enter') { e.preventDefault(); insertAfter(ids[ids.length - 1], 'p'); return; } // ⌘↵: a new block below, a Claude answer or the Ask Claude chat while blocks are still selected: ⌘C / Ctrl+C copies those words (the copy handler below), not the blocks
  if ((mod && (k === 'c' || k === 'x')) || ((e.key === 'Delete' || e.key === 'Backspace') && !mod)) { const s = getSelection(); const n = s && !s.isCollapsed && s.rangeCount && s.toString().trim() && s.anchorNode; const ne = n && (n.nodeType === 1 ? n : n.parentElement);
    if (ne && (ne.closest(CLIP_SRC) || !ne.closest('#blocks'))) { if (mod && k === 'x') e.preventDefault(); return; }
    if (ne && !mod) { const bl = ne.closest('#blocks .blk'); if (bl && state.blocks.get(bl.dataset.id)) { e.preventDefault(); s.removeAllRanges(); clearSel(); startEdit(bl.dataset.id); toast('Only part was highlighted, so the block is kept — delete that part here'); return; } } }
  if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); deleteBlocks(ids); return; }
  if (mod && k === 'c') { e.preventDefault(); copyBlocks(ids); return; }
  if (mod && k === 'x') { e.preventDefault(); copyBlocks(ids, true); return; }
  if (mod && k === 'd') { e.preventDefault(); duplicateBlocks(ids); return; }
  if (mod && e.shiftKey && k === 'k') { e.preventDefault(); openMarkMenu(null, ids); return; }
  if (e.key === 'Enter') { e.preventDefault(); startEdit(ids[0]); return; }
  if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); moveBlocks(ids, e.key === 'ArrowUp' ? -1 : 1); return; }
  if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
    e.preventDefault(); const cur = e.key === 'ArrowUp' ? ids[0] : ids[ids.length - 1]; const nid = Extras.step(cur, e.key === 'ArrowUp' ? -1 : 1); if (!nid) return; const i = state.order.indexOf(nid), j = state.order.indexOf(cur);
    if (e.shiftKey) setSel(ids.concat(state.order.slice(Math.min(i, j), Math.max(i, j) + 1).filter(x => !ids.includes(x))), state.selAnchor); /* (with the shut ones it passes) */ else setSel([nid], nid);
    $('b-' + nid).scrollIntoView({ block: 'nearest' });
  }
});
// ---------------------------------------------------------------- view filter + find & replace
const VIEWS = { all: 'Everything', main: 'Without asides', results: 'Results only', marked: 'Marked only' };
function setView(v) { state.view = v; if (state.editing) stopEdit(); renderAll(); $('viewNote').hidden = v === 'all'; $('viewNote').firstElementChild.textContent = 'Showing ' + VIEWS[v].toLowerCase(); }
$('viewNote').addEventListener('click', e => { if (e.target.closest('button')) setView('all'); });
document.querySelectorAll('[data-view]').forEach(b => b.onclick = () => setView(b.dataset.view));
function openFind(focusId) {
  // the words you selected become the search (read before the block closes: closing it re-renders and loses the selection)
  let sel = ''; const ae = document.activeElement;
  if (typeof focusId !== 'string') { try { if (ae && ae.setSelectionRange && typeof ae.value === 'string' && ae.selectionEnd > ae.selectionStart && ae.closest('#blocks')) sel = ae.value.slice(ae.selectionStart, ae.selectionEnd); else if (window.getSelection) sel = getSelection().toString(); } catch (e) {} }
  if ($('findbar').hidden || state.editing) state.find.ret = state.editing ? { id: state.editing, caret: state.field && RT.is(state.field) ? state.field.selectionStart : null } : (ae && ae !== document.body && !ae.closest('#findbar') ? { el: ae } : null);
  if (state.editing) stopEdit();
  const fb = $('findbar'); fb.hidden = false; fb.style.marginBottom = -fb.offsetHeight + 'px'; const f = $('findIn'); f.focus({ preventScroll: true }); // over the page: it doesn't push the text down
  if (sel && sel.trim() && sel.length < 60 && !/\n/.test(sel)) { f.value = sel.trim(); } f.select();
  runFind();
  // opened from a search result: start at the match in that block, not the first one in the notes
  if (typeof focusId === 'string') { const i = state.find.hits.findIndex(x => x.id === focusId); if (i >= 0) { state.find.i = i; $('fcount').textContent = (i + 1) + ' of ' + state.find.hits.length; showFindCur(); } }
}
function closeFind() {
  const ret = state.find.ret; state.find.ret = null; const ae = document.activeElement;
  if (ret && (!ae || ae === document.body || ae.closest('#findbar'))) setTimeout(() => { if (ret.id && state.blocks.has(ret.id) && !state.editing) startEdit(ret.id, ret.caret != null ? { caret: ret.caret } : {}); else if (ret.el && ret.el.isConnected) ret.el.focus({ preventScroll: true }); }, 0); // back where you were
  closeFind0();
}
function closeFind0() { $('findbar').hidden = true; state.find.q = ''; state.find.hits = []; document.querySelectorAll('.blk.found').forEach(b => b.classList.remove('found')); document.querySelectorAll('mark.findhit').forEach(m => m.replaceWith(document.createTextNode(m.textContent))); document.querySelectorAll('.katex.findmath').forEach(k => k.classList.remove('findmath', 'cur')); }
function fieldsOf(b) { const lab = (v) => v.replace(/@\[([^\]]+)\]/g, (m, id) => (state.nums[id] || {}).label || m); const f = [['text', lab(b.text || '')], ['title', lab(b.title || '')]]; if (b.img) f.push(['cap', b.img.cap || '']); if (b.ink) f.push(['inkcap', b.ink.cap || '']); if (b.rows) b.rows.forEach((r, i) => r.forEach((c, j) => f.push(['cell:' + i + ',' + j, c || '']))); return f; }
// the first match at or after what is on the screen, not the first one in the note
function findFrom(hits) { const t = $('scroll').getBoundingClientRect().top + 40, i = hits.findIndex(h => { const e = $('b-' + h.id), x = e && (e.offsetHeight ? e : null); return x && x.getBoundingClientRect().bottom > t; }); return Math.max(0, i); }
function runFind(keep) {
  const q = $('findIn').value; state.find.q = q; const cs = state.find.cs;
  document.querySelectorAll('.blk.found').forEach(b => b.classList.remove('found'));
  document.querySelectorAll('mark.findhit').forEach(m => m.replaceWith(document.createTextNode(m.textContent))); document.querySelectorAll('.katex.findmath').forEach(k => k.classList.remove('findmath', 'cur'));
  const hits = [];
  if (q) for (const b of ordered()) for (const [fld, val] of fieldsOf(b)) { const hay = cs ? val : val.toLowerCase(), nd = cs ? q : q.toLowerCase(); let i = hay.indexOf(nd); while (i >= 0) { hits.push({ id: b.id, fld, i }); i = hay.indexOf(nd, i + nd.length); } }
  state.find.hits = hits; if (!keep || state.find.i >= hits.length) state.find.i = hits.length ? findFrom(hits) : -1;
  const ids = new Set(hits.map(h => h.id));
  for (const id of ids) { const el = $('b-' + id); if (!el) continue; el.classList.add('found'); markText(el.querySelector('.view'), q, cs); markFoundMath(el, state.blocks.get(id), hits.filter(h => h.id === id), q); }
  $('fcount').textContent = q ? (hits.length ? (state.find.i + 1) + ' of ' + hits.length : 'No matches') : '';
  showFindCur();
}
// source ranges of the formulas in a text, in reading order (each one is one rendered formula)
function mathSpans(src) { return C.mathRanges(String(src || '')).map(m => [m.a, m.b]); }
// matches inside formulas: highlight the whole formula (the text inside rendered math can't be marked letter by letter)
function markFoundMath(el, b, hits, q) {
  if (!b || !el) return; const view = el.querySelector('.view'); if (!view) return;
  const tops = (root) => root ? [...root.querySelectorAll('.katex')].filter(k => !k.parentElement.closest('.katex')) : [];
  const tag = (k, h) => { k.classList.add('findmath'); h.mel = k; };
  if (b.type === 'math') { const ks = tops(view); hits.forEach(h => { if (ks[0]) tag(ks[0], h); }); return; }
  for (const [fld, root] of [['text', b.type === 'box' ? view.querySelector('.bb') : view], ['title', view.querySelector('.bt')]]) {
    const src = fld === 'text' ? (b.text || '') : (b.title || ''); const hs = hits.filter(h => h.fld === fld); if (!hs.length || !root) continue;
    let ks = tops(root); if (fld === 'text' && b.type === 'box') ks = ks.filter(k => !k.closest('.bh'));
    const sp = mathSpans(src);
    for (const h of hs) { const j = sp.findIndex(([a, e]) => h.i < e && h.i + q.length > a); if (j >= 0 && ks[j]) tag(ks[j], h); }
  }
}
function markText(root, q, cs) {
  if (!root || !q) return;
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: n => n.parentElement.closest('.katex,script,style') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT });
  const nodes = []; while (w.nextNode()) nodes.push(w.currentNode);
  for (const n of nodes) {
    const t = n.nodeValue; const hay = cs ? t : t.toLowerCase(); const nd = cs ? q : q.toLowerCase(); let i = hay.indexOf(nd); if (i < 0) continue;
    const frag = document.createDocumentFragment(); let last = 0;
    while (i >= 0) { frag.appendChild(document.createTextNode(t.slice(last, i))); const m = document.createElement('mark'); m.className = 'findhit'; m.textContent = t.slice(i, i + q.length); frag.appendChild(m); last = i + q.length; i = hay.indexOf(nd, last); }
    frag.appendChild(document.createTextNode(t.slice(last))); n.replaceWith(frag);
  }
}
function showFindCur() {
  document.querySelectorAll('mark.findhit.cur,.katex.findmath.cur').forEach(m => m.classList.remove('cur'));
  const h = state.find.hits[state.find.i]; if (!h) return;
  const el = $('b-' + h.id); if (!el) return;
  if (el.classList.contains('hidden-by-view')) { setView('all'); return; }
  if (Extras.reveal(h.id)) return; // (opening it draws the page and comes back here)
  if (h.mel && h.mel.isConnected) { h.mel.classList.add('cur'); showEl(h.mel); return; }
  const before = state.find.hits.slice(0, state.find.i).filter(x => x.id === h.id && !x.mel).length;
  const ms = el.querySelectorAll('mark.findhit'); const m = ms[Math.min(before, ms.length - 1)];
  if (m) m.classList.add('cur');
  showEl(m || el);
}
function stepFind(d) { const n = state.find.hits.length; if (!n) return; state.find.i = (state.find.i + d + n) % n; $('fcount').textContent = (state.find.i + 1) + ' of ' + n; showFindCur(); }
function replaceIn(b, fld, i, len, rep) {
  // i is where the match is in the text as find sees it — with each @[id] shown as its label ("Theorem 3"): map it back to the stored text
  // (a match inside a label is left alone); the replacement goes in literally ("$x$" stays "$x$")
  const set = (v) => { if ((fld === 'text' || fld === 'title') && v.includes('@[')) { let acc = 0, before = 0, bad = false; v.replace(/@\[([^\]]+)\]/g, (m, id, at) => { const lab = (state.nums[id] || {}).label || m; const a = at + acc; if (a < i + len && a + lab.length > i) bad = true; else if (a + lab.length <= i) before += lab.length - m.length; acc += lab.length - m.length; return m; });
      if (bad) return v; i = i - before; } return v.slice(0, i) + rep + v.slice(i + len); };
  if (fld === 'text' || fld === 'title') b[fld] = set(b[fld] || '');
  else if (fld === 'cap') b.img.cap = set(b.img.cap || '');
  else if (fld === 'inkcap') b.ink.cap = set(b.ink.cap || '');
  else if (fld.startsWith('cell:')) { const [r, c] = fld.slice(5).split(',').map(Number); b.rows[r][c] = set(b.rows[r][c] || ''); }
}
function doReplace(all) {
  const q = state.find.q; if (!q) return; const rep = $('replIn').value;
  const hits = all ? state.find.hits.slice() : [state.find.hits[state.find.i]].filter(Boolean);
  if (!hits.length) return;
  const ids = [...new Set(hits.map(h => h.id))];
  change(all ? 'replace all' : 'replace', ids, () => { for (const h of hits.slice().sort((a, b) => b.i - a.i)) { const b = state.blocks.get(h.id); replaceIn(b, h.fld, h.i, q.length, rep); } ids.forEach(id => Store.saveBlock(state.docId, state.blocks.get(id), 0)); });
  renderAll(); toast(all ? 'Replaced ' + hits.length : 'Replaced 1');
}
$('fClose').onclick = closeFind;
$('findIn').addEventListener('input', () => runFind());
$('findIn').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); stepFind(e.shiftKey ? -1 : 1); } if (e.key === 'Escape') closeFind(); });
$('replIn').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); doReplace(e.metaKey || e.ctrlKey); } if (e.key === 'Escape') closeFind(); });
$('findbar').addEventListener('keydown', e => { if (e.key === 'Escape' && !e.target.closest('#findIn,#replIn')) closeFind(); }); // Esc on its buttons too
$('fPrev').onclick = () => stepFind(-1); $('fNext').onclick = () => stepFind(1);
$('fCase').onclick = () => { state.find.cs = !state.find.cs; $('fCase').setAttribute('aria-pressed', state.find.cs); runFind(); };
$('fRepl').onclick = () => doReplace(false); $('fReplAll').onclick = () => doReplace(true);

// ---------------------------------------------------------------- formatting + toolbar
function format(kind) {
  const f = state.field && document.body.contains(state.field) ? state.field : null;
  if (kind === 'undo') { if (f && document.activeElement === f) { if (RT.is(f)) RT.undo(f, -1); else document.execCommand('undo'); } else undo(); return; }
  if (kind === 'redo') { if (f && document.activeElement === f) { if (RT.is(f)) RT.undo(f, 1); else document.execCommand('redo'); } else redo(); return; }
  if (kind === 'ul' || kind === 'ol' || kind === 'task') {
    if (f && RT.is(f)) { RT.list(f, kind); return; }
    const ids = selIds().filter(id => { const b = state.blocks.get(id); return b && (b.type === 'p' || b.type === 'box'); });
    if (!ids.length) { toast('Click into a text block (or select blocks) first'); return; }
    change(kind === 'ul' ? 'bullets' : kind === 'task' ? 'check-off list' : 'numbered list', ids, () => { for (const id of ids) { const b = state.blocks.get(id); const lines = String(b.text || '').split('\n'); const re = kind === 'ul' ? /^[ ]*[-•◦▪]\s/ : kind === 'task' ? /^[ ]*[☐☑]\s/ : /^[ ]*\d+[.)]\s/; const ne_ = lines.filter(l => l.trim()); const all = ne_.length > 0 && ne_.every(l => re.test(l)); let n = 0;
      b.text = lines.map(l => { if (!l.trim()) return l; const ind = l.match(/^ */)[0]; const body = l.replace(/^ *(?:[-•◦▪☐☑]|\+|\d+[.)])\s+/, '').replace(/^ */, ''); if (all) return ind + body; n++; return ind + (kind === 'ul' ? '• ' : kind === 'task' ? '☐ ' : n + '. ') + body; }).join('\n'); Store.saveBlock(state.docId, b, 0); } });
    renderAll(); return;
  }
  if (kind === 'comment') {
    const sel = window.getSelection(); let quote = '', bid = state.editing || selIds()[0];
    if (f && f.selectionEnd > f.selectionStart) quote = f.value.slice(f.selectionStart, f.selectionEnd);
    let span = null;
    if (!(f && f.selectionEnd > f.selectionStart) && sel && !sel.isCollapsed) { const list = selBlocks(sel); if (list.length) { quote = list.map(x => x.q).join(' … '); bid = list[0].id; if (list.length > 1) span = list.map(x => ({ b: x.id, q: x.q })); } }
    if (!bid) { toast('Click into a block (or select text in it) to comment'); return; }
    addComment(bid, quote.trim(), '', 'me', span); return;
  }
  if (!f || f.tagName === 'SELECT') {
    const sel = window.getSelection(); const sb = selBlock(sel); const blk = sb && sb.blk;
    const many = kind !== 'ref' && sel && !sel.isCollapsed ? selBlocks(sel) : [];
    const eqs = many.map(x => state.blocks.get(x.id)).filter(b => b && b.type === 'math'); // an equation block is highlighted as a whole (b.hl), beside its LaTeX
    const back = keepViewSel(sel); // the words stay selected, so the same button takes the format off again
    const isCode = x => { const b = state.blocks.get(x.id); return !!(b && b.type === 'code'); };
    if (many.length > 1 || eqs.length || (many.length === 1 && isCode(many[0]))) { // a selection over several blocks (or in a code block): apply it in each
      const jobs = many.map(x => ({ b: state.blocks.get(x.id), x })).filter(j => j.b);
      // code blocks keep their highlights beside the code (b.hls), never as marks typed into it (Nov 26, user: "highlighting ... is buggy ... when involving code blocks")
      const code = kind === 'hl' ? jobs.filter(j => j.b.type === 'code').map(j => ({ b: j.b, spans: codeSpans(j.x.blk, j.x.range) })).filter(j => j.spans.length) : [];
      const tx = jobs.filter(j => j.b.type !== 'code' && j.b.type !== 'math'), eq = kind === 'hl' ? eqs : []; tx.forEach(j => { j.sp = srcSpanOf(j.b, j.x.body, j.x.range); });
      const ok = tx.filter(j => j.sp && j.sp.e > j.sp.s);
      if (ok.length || code.length || eq.length) {
        const w = wrapFor(kind), c = state.hlColor;
        ok.forEach(j => { const mid = j.b.text.slice(j.sp.s, j.sp.e); j.mid = mid; j.bare = kind === 'hl' ? mid.replace(/==(\{[a-z]+\})?/g, '') : mid; j.out = wrapLines(kind, w, j.bare); });
        // the same highlight again over everything selected → it comes off; otherwise all of it gets the highlight
        const off = kind === 'hl' && ok.every(j => j.out === j.mid) && code.every(j => codeCovered(j.b, j.spans, c)) && eq.every(b => b.hl === c);
        change('format', ok.concat(code).map(j => j.b.id).concat(eq.map(b => b.id)), () => {
          for (const b of eq) { if (off) delete b.hl; else b.hl = c; Store.saveBlock(state.docId, b, 0); }
          for (const j of ok) { const out = off ? j.bare : j.out; if (out !== j.mid) { j.b.text = j.b.text.slice(0, j.sp.s) + out + j.b.text.slice(j.sp.e); Store.saveBlock(state.docId, j.b, 0); } }
          for (const j of code) { setCodeHl(j.b, j.spans, c, !off); Store.saveBlock(state.docId, j.b, 0); }
        }); sel.removeAllRanges(); renderAll(); back(); return;
      }
      if (eqs.length && !tx.length) { toast('An equation keeps its own look. You can highlight it'); return; }
      if (jobs.some(j => j.b.type === 'code')) { toast(kind === 'hl' ? 'Select some code to highlight' : 'Code keeps its own look — only highlighting works on code'); return; }
    }
    if (blk && !sel.isCollapsed) {
      const b = state.blocks.get(blk.dataset.id);
      if (b && b.type === 'code' && kind !== 'ref') { toast('Code keeps its own look — only highlighting works on code'); return; } // never type marks into code
      const sp = kind !== 'ref' && b && srcSpanOf(b, sb.body, sb.range);
      if (sp && sp.e > sp.s) {
        const w = wrapFor(kind); let mid = b.text.slice(sp.s, sp.e), out = wrapLines(kind, w, mid);
        if (kind === 'sup' || kind === 'sub') { // already a superscript / subscript → ⌘. again takes it back to normal text (Google Docs)
          const c = kind === 'sup' ? '^' : '~', pre = b.text.slice(0, sp.s), post = b.text.slice(sp.e);
          const m = (pre.endsWith(c + '{') && post.startsWith('}' + c)) ? 2 : (pre.endsWith(c) && post.startsWith(c) && pre.slice(-2, -1) !== c) ? 1 : 0;
          if (m) { change('format', [b.id], () => { b.text = pre.slice(0, -m) + mid + post.slice(m); Store.saveBlock(state.docId, b, 0); }); sel.removeAllRanges(); renderAll(); return; }
        }
        if (kind === 'hl' && sp.hl.length) {
          const bare = mid.replace(/==(\{[a-z]+\})?/g, '');
          // the same highlight again → remove it; otherwise recolour / merge into one highlight
          const again = wrapLines(kind, w, bare); out = again === mid ? bare : again;
        }
        change('format', [b.id], () => { b.text = b.text.slice(0, sp.s) + out + b.text.slice(sp.e); Store.saveBlock(state.docId, b, 0); }); sel.removeAllRanges(); renderAll(); back(); return;
      }
      const txt = sel.toString().trim();
      const k = (b.text || '').indexOf(txt);
      if (k >= 0 && txt && kind !== 'ref') { const w = wrapFor(kind); change('format', [b.id], () => { b.text = b.text.slice(0, k) + wrapLines(kind, w, txt) + b.text.slice(k + txt.length); Store.saveBlock(state.docId, b, 0); }); sel.removeAllRanges(); renderAll(); return; }
      toast('Click into the block, select the words, then format'); return;
    }
    toast('Click into a block first'); return;
  }
  if (kind === 'hl' && f.classList && f.classList.contains('ip-code')) {
    const b = state.blocks.get(state.editing); if (!b) return;
    const spans = codeLineSpans(f.value, f.selectionStart, f.selectionEnd); if (!spans.length) { toast('Select some code to highlight'); return; }
    const c = state.hlColor, tmp = { text: f.value, hls: b.hls }; setCodeHl(tmp, spans, c, !codeCovered(tmp, spans, c));
    change('highlight', [b.id], () => { if (tmp.hls) b.hls = tmp.hls; else delete b.hls; Store.saveBlock(state.docId, b, 0); }); codeHl(f); return;
  }
  if (RT.is(f) && kind !== 'ref') { RT.format(f, kind); return; }
  if (kind === 'ref') { typeText(f, (f.selectionStart > 0 && !/\s/.test(f.value[f.selectionStart - 1]) ? ' ' : '') + '@'); autoComplete(f); return; }
  const w = wrapFor(kind);
  const s = f.selectionStart, en = f.selectionEnd; const sel = f.value.slice(s, en);
  typeText(f, w[0] + sel + w[1]);
  if (!sel) f.setSelectionRange(s + w[0].length, s + w[0].length);
}
// remember which words of the notes are selected (counted in what is on the page, which a highlight doesn't change) → a function that selects them again
function keepViewSel(sel) {
  const nodes = v => { const w = document.createTreeWalker(v, NodeFilter.SHOW_TEXT, { acceptNode: n => n.parentElement.closest('.katex-mathml,button,.cmtinline') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT }), a = []; let n; while ((n = w.nextNode())) a.push(n); return a; };
  const spot = (node, off) => { const el = node.nodeType === 1 ? node : node.parentElement, blk = el && el.closest('.blk'), v = blk && blk.querySelector('.slot .view'); if (!v || !v.contains(node)) return null;
    const r = document.createRange(); let k = 0; for (const n of nodes(v)) { if (n === node) { k += off; break; } r.selectNodeContents(n); if (r.comparePoint(node, off) <= 0) break; k += n.data.length; } return { id: blk.dataset.id, k }; };
  let a = null, b = null; if (sel && sel.rangeCount && !sel.isCollapsed) { const r = sel.getRangeAt(0); a = spot(r.startContainer, r.startOffset); b = spot(r.endContainer, r.endOffset); }
  return () => { if (!a || !b) return; const at = (p, end) => { const el = $('b-' + p.id), v = el && el.querySelector('.slot .view'); if (!v) return null; let k = p.k, last = null; for (const n of nodes(v)) { if (end ? k <= n.data.length : k < n.data.length) return [n, k]; k -= n.data.length; last = [n, n.data.length]; } return last; };
    const x = at(a), y = at(b, true); if (x && y) { try { sel.setBaseAndExtent(x[0], x[1], y[0], y[1]); } catch (e) {} } };
}
// text colour / size: menu of swatches and sizes; works while typing in a block or on words selected in the notes
const STY_LIST = [['', 'Default'], ['red', 'Red'], ['orange', 'Orange'], ['green', 'Green'], ['teal', 'Teal'], ['blue', 'Blue'], ['purple', 'Purple'], ['pink', 'Pink'], ['gray', 'Gray']];
function styleItems() {
  return STY_LIST.map(([c, n]) => ({ html: '<span class="dot" style="background:' + (STY_HEX[c] || 'var(--ink)') + '"></span> ' + n, fn: () => applyStyle({ c }) }))
    .concat([{ sep: 1 }, { html: '<span style="font-size:12px">Small</span>', fn: () => applyStyle({ s: 'sm' }) }, { html: 'Normal', fn: () => applyStyle({ s: '' }) }, { html: '<span style="font-size:17px">Large</span>', fn: () => applyStyle({ s: 'lg' }) }, { html: '<span style="font-size:20px">Huge</span>', fn: () => applyStyle({ s: 'xl' }) },
      { sep: 1 }, { html: 'Clear colour and size', fn: () => applyStyle({ clear: true }) }]);
}
function applyStyle(o) {
  const f = state.field && document.body.contains(state.field) ? state.field : null;
  if (f && RT.is(f)) { RT.style(f, o); return; }
  const sel = window.getSelection(); const spec = [o.c ? 'c=' + o.c : '', o.s ? 's=' + o.s : ''].filter(Boolean).join(',');
  const jobs = sel && !sel.isCollapsed ? selBlocks(sel).map(x => ({ b: state.blocks.get(x.id), x })).filter(j => j.b) : [];
  jobs.forEach(j => { j.sp = srcSpanOf(j.b, j.x.body, j.x.range); }); const ok = jobs.filter(j => j.sp && j.sp.e > j.sp.s);
  if (!ok.length) { toast('Select some words first (or click into a block and select them)'); return; }
  const strip = (t) => { const opens = (t.match(/%%\{[^}]*\}/g) || []).length, closes = (t.replace(/%%\{[^}]*\}/g, '').match(/%%/g) || []).length; return opens === closes ? t.replace(/%%\{[^}]*\}|%%/g, '') : t; };
  change('text style', ok.map(j => j.b.id), () => { for (const { b, sp } of ok) { const mid = b.text.slice(sp.s, sp.e); b.text = b.text.slice(0, sp.s) + (o.clear || !spec ? strip(mid) : wrapLines('sty', ['%%{' + spec + '}', '%%'], mid)) + b.text.slice(sp.e); Store.saveBlock(state.docId, b, 0); } });
  sel.removeAllRanges(); renderAll();
}
// words selected in the notes while just reading (no block open): Backspace / Delete deletes them (Nov 10, user: "when I highlight I
// don't understand why I can't just delete"). A block selected completely, in a selection over several blocks, goes; the rest is trimmed.
function deleteSelText(sel) {
  const jobs = selBlocks(sel).map(x => ({ b: state.blocks.get(x.id), x })).filter(j => j.b && typeof j.b.text === 'string' && /^(p|h1|h2|h3|box)$/.test(j.b.type));
  jobs.forEach(j => { j.sp = srcSpanOf(j.b, j.x.body, j.x.range); }); const ok = jobs.filter(j => j.sp && j.sp.e > j.sp.s); if (!ok.length) return false;
  const rm = new Set(ok.length > 1 ? ok.filter(j => j.sp.s === 0 && j.sp.e >= j.b.text.replace(/\s+$/, '').length).map(j => j.b.id) : []);
  if (rm.size === state.order.length) rm.delete(ok[0].b.id);
  change('delete text', ok.map(j => j.b.id), () => { for (const j of ok) { if (rm.has(j.b.id)) { state.blocks.delete(j.b.id); Store.deleteBlock(state.docId, j.b.id); } else { j.b.text = j.b.text.slice(0, j.sp.s).replace(/[ \t]+$/, ' ') + j.b.text.slice(j.sp.e).replace(/^[ \t]+/, j.sp.s > 0 && /\S$/.test(j.b.text.slice(0, j.sp.s)) ? '' : ''); j.b.text = j.b.text.replace(/ {2,}/g, ' '); j.b.updated = now(); Store.saveBlock(state.docId, j.b, 0); } } });
  sortOrder(); sel.removeAllRanges(); renderAll(); toast('Deleted', 'Undo', undo); return true;
}
// ^x^ for a plain superscript, ^{a b}^ when it has spaces (or ~ ^ $) in it
function scriptWrap(kind, w, mid) { if ((kind === 'sup' || kind === 'sub') && !/[\s~^${}]/.test(mid)) { const c = kind === 'sup' ? '^' : '~'; return c + mid + c; } return w[0] + mid + w[1]; }
// formatting over several lines (bullets, numbered lines, line breaks): every line gets its own pair of marks, after its bullet or number,
// because a mark can't run from one line into the next (Nov 26, user: "highlighting across bullet point is buggy")
const LINE_MK = /^[ \t ]*(?:(?:[-*+•◦▪☐☑]|\d+[.)])[ \t ]+)?/;
function wrapLines(kind, w, mid) {
  if (mid.indexOf('\n') < 0) return scriptWrap(kind, w, mid);
  return mid.split('\n').map((l, i) => {
    const lead = (l.match(i ? LINE_MK : /^[ \t ]*/) || [''])[0], tail = (l.slice(lead.length).match(/[ \t ]*$/) || [''])[0];
    const body = l.slice(lead.length, l.length - tail.length);
    if (!body || /^(```|\$\$)/.test(body)) return l;
    return lead + scriptWrap(kind, w, body) + tail;
  }).join('\n');
}
// ---- highlights in code blocks: kept beside the code as {q: the highlighted text, at: where it was, c: colour}, found again by text,
// so they follow the code when lines are added above them
function codeMarks(t, hls) {
  t = String(t || ''); const out = [];
  for (const h of hls || []) {
    if (!h || !h.q) continue; let best = -1;
    for (let k = t.indexOf(h.q); k >= 0; k = t.indexOf(h.q, k + 1)) if (best < 0 || Math.abs(k - (h.at || 0)) < Math.abs(best - (h.at || 0))) best = k;
    if (best >= 0) out.push([best, best + h.q.length, /^[a-z]+$/.test(h.c || '') ? h.c : 'yellow']);
  }
  out.sort((a, b) => a[0] - b[0]); const M = [];
  for (const m of out) { const p = M[M.length - 1]; if (p && m[0] < p[1]) { if (m[1] > p[1]) M.push([p[1], m[1], m[2]]); } else M.push(m); } // never overlapping
  return M;
}
// one span per line, without the indent or trailing spaces (like a code editor's highlight)
function codeLineSpans(t, s, e) {
  t = String(t || ''); const out = []; let i = Math.max(0, s); e = Math.min(t.length, e);
  while (i < e) { let j = t.indexOf('\n', i); if (j < 0 || j > e) j = e; let a = i, z = j; while (a < z && /\s/.test(t[a])) a++; while (z > a && /\s/.test(t[z - 1])) z--; if (z > a) out.push([a, z]); i = j + 1; }
  return out;
}
// the selected part of a code block in the reading view, as character spans of its code
function codeSpans(blk, range) {
  const b = state.blocks.get(blk.dataset.id); const pre = blk.querySelector('.slot .view .codeb pre'); if (!b || !pre || !b.text) return [];
  const pr = document.createRange(); pr.selectNodeContents(pre);
  if (range.compareBoundaryPoints(Range.END_TO_START, pr) >= 0 || range.compareBoundaryPoints(Range.START_TO_END, pr) <= 0) return [];
  const r = range.cloneRange();
  if (r.compareBoundaryPoints(Range.START_TO_START, pr) < 0) r.setStart(pr.startContainer, pr.startOffset);
  if (r.compareBoundaryPoints(Range.END_TO_END, pr) > 0) r.setEnd(pr.endContainer, pr.endOffset);
  const off = (n, o) => { const x = document.createRange(); x.setStart(pre, 0); x.setEnd(n, o); return x.toString().length; };
  return codeLineSpans(b.text, off(r.startContainer, r.startOffset), off(r.endContainer, r.endOffset));
}
function codeCovered(b, spans, c) {
  const R = codeMarks(b.text, b.hls).filter(m => m[2] === c);
  return spans.every(([s, e]) => { let p = s; for (const m of R) if (m[0] <= p && m[1] > p) p = m[1]; return p >= e; });
}
// add (on) or take off the highlight over these spans; other highlights there are cut back
function setCodeHl(b, spans, c, on) {
  const t = String(b.text || ''); let R = codeMarks(t, b.hls);
  for (const [s, e] of spans) {
    const N = []; for (const m of R) { if (m[1] <= s || m[0] >= e) { N.push(m); continue; } if (m[0] < s) N.push([m[0], s, m[2]]); if (m[1] > e) N.push([e, m[1], m[2]]); }
    R = N; if (on) R.push([s, e, c]);
  }
  R.sort((a, b) => a[0] - b[0]); const M = [];
  for (const m of R) { const p = M[M.length - 1]; if (p && p[2] === m[2] && m[0] <= p[1]) p[1] = Math.max(p[1], m[1]); else M.push(m.slice()); }
  const hls = M.filter(m => t.slice(m[0], m[1]).trim()).map(([s, e, col]) => ({ q: t.slice(s, e), at: s, c: col }));
  if (hls.length) b.hls = hls; else delete b.hls;
}
// highlight.js's coloured code with the block's highlights drawn in as <mark>s
function markCode(html, t, hls) {
  const R = codeMarks(t, hls); if (!R.length) return html;
  const d = document.createElement('div'); d.innerHTML = html;
  const tn = []; const wk = document.createTreeWalker(d, NodeFilter.SHOW_TEXT); let n, p = 0;
  while ((n = wk.nextNode())) { tn.push([n, p]); p += n.data.length; }
  for (const [node, at] of tn) {
    const L = node.data.length, segs = R.filter(m => m[0] < at + L && m[1] > at); if (!segs.length) continue;
    const f = document.createDocumentFragment(); let q = 0;
    for (const [s, e, c] of segs) {
      const a = Math.max(0, s - at), z = Math.min(L, e - at);
      if (a > q) f.appendChild(document.createTextNode(node.data.slice(q, a)));
      const m = document.createElement('mark'); m.className = 'hl hl-' + c; m.textContent = node.data.slice(a, z); f.appendChild(m); q = z;
    }
    if (q < L) f.appendChild(document.createTextNode(node.data.slice(q)));
    node.parentNode.replaceChild(f, node);
  }
  return d.innerHTML;
}
function wrapFor(kind) {
  const c = state.hlColor;
  return { sup: ['^{', '}^'], sub: ['~{', '}~'], bold: ['*', '*'], italic: ['_', '_'], underline: ['__', '__'], hl: [c === 'yellow' ? '==' : '=={' + c + '}', '=='], math: ['$', '$'], code: ['`', '`'], ask: ['??', '??'] }[kind] || ['', ''];
}
function hlItems() { return ['yellow', 'green', 'pink', 'blue'].map(c => ({ html: '<span class="dot hl-' + c + '"></span> ' + c[0].toUpperCase() + c.slice(1), on: state.hlColor === c, fn: () => { state.hlColor = c; lsSet('nb.hl', c); SelBub.paint(); format('hl'); } })); }
$('fmtbar').addEventListener('mousedown', e => { if (e.target.closest('button')) e.preventDefault(); });
$('fmtbar').addEventListener('click', e => {
  const b = e.target.closest('[data-f]'); if (!b) return; const k = b.dataset.f;
  if (k === 'ask') { askHere(); return; }
  if (k === 'more') { openMenu(b, moreFormat()); return; }
  if (k === 'insert') { openInsertMenu(b, state.editing || state.order[state.order.length - 1]); return; }
  format(k); SelBub.soon(0);
});
// the top bar's own buttons: what you use most, without selecting or right-clicking first. The last one folds them away (remembered)
const TopBar = {
  t: 0, soon() { clearTimeout(this.t); this.t = setTimeout(() => this.paint(), 60); },
  ids() { return state.editing ? [state.editing] : selIds(); },
  paint() {
    const el = $('topf'), off = lsGet('nb.topf') === '0'; el.hidden = isInkDoc() || !state.docId; el.classList.toggle('shut', off);
    const svg = d => '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">' + d + '</svg>', on = k => { try { return state.editing && document.queryCommandState(k) ? ' aria-pressed="true"' : ''; } catch (e) { return ''; } };
    const B = (f, h, t, x) => '<button data-t="' + f + '" title="' + t + '" aria-label="' + t.replace(/ \(.*/, '') + '"' + (x || '') + '>' + h + '</button>', b = state.blocks.get(this.ids()[0]), T = b && TYPES.find(x => x[0] === (b.type === 'box' ? 'box:' + b.kind : b.type)), name = !T ? 'Text' : T[0] === 'box:ask' ? 'Question' : T[0] === 'ink' ? 'Drawing' : T[1];
    const h = off ? B('fold', 'Aa', 'Show the formatting buttons', ' aria-expanded="false"') :
      B('undo', svg('<path d="M5 4 2 7l3 3"/><path d="M2 7h7.5a3.5 3.5 0 0 1 0 7H7"/>'), 'Undo (' + KEY + 'Z)') + B('redo', svg('<path d="m11 4 3 3-3 3"/><path d="M14 7H6.5a3.5 3.5 0 0 0 0 7H9"/>'), 'Redo (' + KEY + SHIFT + 'Z)') + '<i></i>' +
      B('type', '<span>' + esc(name) + '</span>' + svg('<path d="m5 6.5 3 3 3-3"/>'), 'Kind of block', ' class="ty" aria-haspopup="true"') + '<i></i>' +
      B('bold', '<b>B</b>', 'Bold (' + KEY + 'B)', on('bold')) + B('italic', '<em>I</em>', 'Italic (' + KEY + 'I)', on('italic')) + B('underline', '<u>U</u>', 'Underline (' + KEY + 'U)', on('underline')) + B('hl', '<span class="hlsw" style="background:var(--hl-' + state.hlColor + ')">a</span>', 'Highlight (' + KEY + SHIFT + 'H)') + B('math', '<em class="fx">fx</em>', 'Formula (' + KEY + SHIFT + 'E)') + '<i></i>' +
      B('ul', svg('<path d="M6 4h8M6 8h8M6 12h8M2.5 4h.01M2.5 8h.01M2.5 12h.01"/>'), 'Bulleted list (' + KEY + SHIFT + '8)', ' class="wide"') + B('task', svg('<path d="m2 4.5 1.3 1.3L5.500 3M2 11l1.300 1.300 2.200-2.800M8.500 4.500H14M8.500 11H14"/>'), 'Checklist (' + KEY + SHIFT + '9)', ' class="wide"') +
      B('comment', svg('<path d="M2.5 3h11v8H8l-3 2.5V11H2.5z"/>'), 'Comment (' + KEY + SHIFT + 'M)', ' class="wide"') + B('insert', svg('<path d="M8 3v10M3 8h10"/>'), 'Insert a block', ' aria-haspopup="true"') + B('more', svg('<path d="M3.500 8h.01M8 8h.01M12.500 8h.01" stroke-width="2"/>'), 'More formatting', ' aria-haspopup="true"') + B('fold', svg('<path d="m10 4-4 4 4 4"/>'), 'Hide these buttons', ' class="fold" aria-expanded="true"');
    if (el._h !== h) { const k = el.contains(document.activeElement) && document.activeElement.dataset.t; el.innerHTML = h; el._h = h; if (k) { const x = el.querySelector('[data-t="' + k + '"]'); if (x) x.focus(); } }
  },
  press(k, b) {
    if (k === 'fold') { lsSet('nb.topf', lsGet('nb.topf') === '0' ? '1' : '0'); this.paint(); return; }
    if (k === 'more') { openMenu(b, moreFormat()); return; }
    if (k === 'insert') { openInsertMenu(b, this.ids().pop() || state.order[state.order.length - 1]); return; }
    if (k === 'type') { const ids = this.ids(); if (!ids.length) { toast('Click into a block first'); return; } openMenu(b, turnItems(ids)); return; }
    format(k); this.soon();
  }
};
$('topf').addEventListener('mousedown', e => e.preventDefault()); // (the words you selected, or the caret, stay)
$('topf').addEventListener('click', e => { const b = e.target.closest('[data-t]'); if (b) TopBar.press(b.dataset.t, b); });
document.addEventListener('selectionchange', () => TopBar.soon());
function moreFormat() {
  const f = (kind, html, key) => ({ html: html + (key ? '<small class="key">' + key + '</small>' : ''), fn: () => format(kind) });
  return [f('underline', 'Underline', KEY + 'U'), { html: 'Highlight colour', sub: hlItems }, { html: 'Text colour and size', sub: styleItems },
    f('sup', 'Superscript', KEY + '.'), f('sub', 'Subscript', KEY + ','), f('code', 'Code', '`code`'), { sep: 1 },
    f('ul', 'Bulleted list', KEY + SHIFT + '8'), f('ol', 'Numbered list', KEY + SHIFT + '7'), f('task', 'Checklist', KEY + SHIFT + '9'), { sep: 1 },
    { html: 'Symbols<small class="key">' + KEY + ';</small>', fn: openPalette }, f('ref', 'Link to a result', '@'), { html: 'Mark<small class="key">' + KEY + SHIFT + 'K</small>', sub: () => markItems() }];
}
// ---------------------------------------------------------------- menus / popups
function closePops(keepMenu) { document.querySelectorAll('.pop' + (keepMenu ? '.ac' : '')).forEach(p => p.remove()); if (!keepMenu) document.querySelectorAll('.menu').forEach(p => p.remove()); state.ac = null; }
// where a menu or popup hangs: the button it was opened from; else the selected words, the block you're in, or the ⋯ button
function popRect(anchor) {
  const ok = r => r && (r.width || r.height || !anchor || !anchor.nodeType) && r.bottom > 0 && r.top < innerHeight ? r : null;
  if (anchor) { const r = ok(anchor.getBoundingClientRect()); if (r && (!anchor.nodeType || anchor.isConnected)) return r; }
  const s = getSelection(); if (s && s.rangeCount && $('blocks').contains(s.anchorNode)) { const r = s.getRangeAt(0).getBoundingClientRect(); if ((r.width || r.height) && r.bottom > 0 && r.top < innerHeight) return r; }
  const el = $('b-' + (state.editing || selIds()[0])); if (el) { const r = el.getBoundingClientRect(), top = Math.max(60, r.top), bottom = Math.min(top + 30, innerHeight); if (r.bottom > 60 && r.top < innerHeight) return { left: r.left + 40, right: r.right, top, bottom, width: 1, height: 1 }; }
  return $('barMore').getBoundingClientRect();
}
// below the anchor when it fits, else above, else on the roomier side with its own scrolling; never past an edge of the window
function placePop(m, r, was) { // was: the side it was on just before ('over', 'under'), kept while it fits there
  m.style.maxHeight = ''; const vv = window.visualViewport, H = vv ? vv.offsetTop + vv.height : innerHeight, w = m.offsetWidth, h = m.offsetHeight, under = H - 8 - (r.bottom + 4), over = r.top - 4 - 8;
  m.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.left + w > innerWidth - 8 ? r.right - w : r.left)) + 'px';
  const up = was === 'over' && h <= over ? true : was === 'under' && under >= 140 ? false : h > under && under < over; m.dataset.at = up ? 'over' : 'under';
  if (!up) { m.style.top = Math.max(8, r.bottom + 4) + 'px'; if (h > under) m.style.maxHeight = Math.max(140, under) + 'px'; }
  else { m.style.top = Math.max(8, r.top - h - 4) + 'px'; if (h > over) m.style.maxHeight = Math.max(140, over) + 'px'; }
  const b = m.getBoundingClientRect(); if (b.bottom > H - 4) m.style.top = Math.max(8, H - 8 - b.height) + 'px';
}
// a run of items with the same `cell` stands in a grid: t = small words, c = kinds of box in three columns, i = pictures (named on hover)
const cellHtml = (it, k, attr) => '<button ' + (attr || '') + ' data-k="' + k + '" class="cell' + (it.danger ? ' danger' : '') + (it.sub ? ' msub" aria-haspopup="true" aria-expanded="false' : '') + '" title="' + esc(it.name + (it.hint ? '   ' + it.hint : '')) + '" aria-label="' + esc(it.name) + '">' + it.html + '</button>';
const cellRuns = (items, one) => items.map((it, k) => { const c = it.cell; return (c && (!k || items[k - 1].cell !== c) ? '<div class="cells c-' + c + '">' : '') + one(it, k) + (c && (!items[k + 1] || items[k + 1].cell !== c) ? '</div>' : ''); }).join('');
// the arrow keys in a list or a grid: the button to go to from the one at i, or -1 (nothing beside it)
function arrowTo(btns, i, key) {
  btns = [...btns]; const n = btns.length; if (!n) return -1; if (i < 0) return key === 'ArrowUp' ? n - 1 : key === 'ArrowDown' ? 0 : -1;
  const R = btns.map(b => b.getBoundingClientRect()), a = R[i], mid = r => (r.left + r.right) / 2, same = r => Math.abs((r.top + r.bottom) / 2 - (a.top + a.bottom) / 2) < 6;
  if (key === 'ArrowLeft' || key === 'ArrowRight') { const j = i + (key === 'ArrowRight' ? 1 : -1); return btns[j] && same(R[j]) ? j : -1; }
  const down = key === 'ArrowDown', y = r => down ? r.top : -r.bottom, all = R.map((_, j) => j).filter(j => !same(R[j])); if (!all.length) return i;
  const past = all.filter(j => y(R[j]) > y(a)), from = past.length ? past : all, near = Math.min(...from.map(j => y(R[j])));
  return from.filter(j => y(R[j]) - near < 6).sort((p, q) => Math.abs(mid(R[p]) - mid(a)) - Math.abs(mid(R[q]) - mid(a)))[0];
}
// items: { html, fn, key?, danger?, on? (a tick), sub? (() => items, opens in place) } | { cell, html, name, hint?, fn } | { head } | { sep } | { row: html, act: k => … } (buttons data-r that keep the menu open)
let menuShut = null; // the button whose menu a press on it just closed: the click that follows doesn't open it again
// a submenu opens beside its row and the menu under it stays where it is; with no room at either side (a phone) it covers that menu instead
function openMenu(anchor, items) {
  if (menuShut && menuShut.a === anchor && Date.now() - menuShut.t < 500) { menuShut = null; return null; }
  closePops();
  const P = []; let act = 0, timer = 0; // the open menus, outermost first: { el, items, btns, idx, row }; act: the one the keys move in
  const draw = p => {
    p.idx = -1;
    p.el.innerHTML = (p.name ? '<button role="menuitem" class="mback" data-back="1">' + esc(p.name) + '</button>' : '') + cellRuns(p.items, (it, k) => it.cell ? cellHtml(it, k, 'role="menuitem"') : it.head ? '<div class="mh">' + esc(it.head) + '</div>' : it.sep ? '<hr>' : it.row ? '<div class="mrowx" data-k="' + k + '">' + it.row() + '</div>' :
      '<button role="menuitem' + (it.on === undefined ? '' : 'checkbox" aria-checked="' + !!it.on) + '" data-k="' + k + '" class="' + (it.danger ? 'danger' : '') + (it.sub ? ' msub' : '') + (it.on ? ' ticked' : '') + '"' + (it.sub ? ' aria-haspopup="true" aria-expanded="false"' : '') + '>' + it.html + '</button>');
    { const IC = /^\s*((?:\p{Extended_Pictographic}|\p{So}|\p{Sm}|[@＋⧉•?])\uFE0F?)\s+/u, bs = [...p.el.querySelectorAll('button[data-k]:not(.cell)')], hit = bs.filter(b => b.firstChild && b.firstChild.nodeType === 3 && IC.test(b.firstChild.data));
      if (hit.length >= 2) bs.forEach(b => { const t = b.firstChild, g = t && t.nodeType === 3 && t.data.match(IC); if (!g && t && t.nodeType === 1) return; const i = document.createElement('i'); i.className = 'mic'; i.setAttribute('aria-hidden', 'true'); if (g) { i.textContent = g[1]; t.data = t.data.slice(g[0].length); } b.prepend(i); }); }
    p.btns = [...p.el.querySelectorAll('button')];
  };
  const add = (its, row, name) => {
    const el = document.createElement('div'), p = { el, items: its, row, name: '' }, n = P.length; el.className = 'menu'; el.setAttribute('role', 'menu'); if (anchor && anchor.closest && anchor.closest('#side')) el.dataset.side = '1';
    el.addEventListener('mousedown', e => e.preventDefault()); el.addEventListener('click', e => click(p, e)); el.addEventListener('pointerover', e => over(p, e));
    document.body.appendChild(el); draw(p); P.push(p);
    if (!row) { placePop(el, popRect(anchor)); return p; }
    row.classList.add('open'); row.setAttribute('aria-expanded', 'true'); const up = P[n - 1].el.getBoundingClientRect(), r = row.getBoundingClientRect(), w = el.offsetWidth, right = innerWidth - 8 - up.right, left = up.left - 8, vv = window.visualViewport, H = (vv ? vv.offsetTop + vv.height : innerHeight) - 8;
    let x, y; if (w <= right || w <= left) { x = w <= right ? up.right - 2 : up.left - w + 2; y = r.top - 5; }
    else { p.name = name; draw(p); el.style.minWidth = up.width + 'px'; el.style.minHeight = up.height + 'px'; x = Math.min(up.left, innerWidth - 8 - el.offsetWidth); y = up.top; }
    el.style.maxHeight = H - 8 + 'px'; el.style.left = Math.max(8, x) + 'px'; el.style.top = Math.max(8, Math.min(y, H - el.offsetHeight)) + 'px'; return p;
  };
  const cut = n => { clearTimeout(timer); while (P.length > n) { const p = P.pop(); p.el.remove(); if (p.row) { p.row.classList.remove('open'); p.row.setAttribute('aria-expanded', 'false'); } } act = Math.min(act, Math.max(0, P.length - 1)); };
  const shut = () => { cut(0); document.removeEventListener('keydown', keys, true); document.removeEventListener('pointerdown', off, true); document.removeEventListener('mousedown', off, true); };
  const into = (p, k) => { const n = P.indexOf(p) + 1, row = p.el.querySelector('button[data-k="' + k + '"]'); clearTimeout(timer); if (P[n] && P[n].row === row) return P[n]; cut(n);
    return add(p.items[k].sub(), row, p.items[k].name || new DOMParser().parseFromString(p.items[k].html.replace(/<small[^>]*>[\s\S]*?<\/small>/g, ''), 'text/html').body.textContent.trim()); };
  const on = (p, i) => { p.idx = i; p.btns.forEach((b, j) => b.classList.toggle('on', j === i)); if (p.btns[i]) p.btns[i].scrollIntoView({ block: 'nearest' }); };
  const pick = (p, k) => { const it = p.items[k]; if (it.sub) { act = P.indexOf(into(p, k)); return; } shut(); it.fn(); };
  const back = () => { const row = P[P.length - 1].row; cut(P.length - 1); act = P.length - 1; on(P[act], P[act].btns.indexOf(row)); };
  const click = (p, e) => {
    if (e.target.closest('[data-back]')) { back(); return; }
    const rb = e.target.closest('[data-r]'); if (rb) { const h = rb.closest('.mrowx'), it = p.items[+h.dataset.k]; it.act(rb.dataset.r); if (p.el.isConnected) { h.innerHTML = it.row(); p.btns = [...p.el.querySelectorAll('button')]; } return; }
    const b = e.target.closest('button[data-k]'); if (b) pick(p, +b.dataset.k);
  };
  // the mouse resting on a row opens its submenu, or shuts another row's; the wait lets the pointer cross other rows on its way there
  const over = (p, e) => { if (e.pointerType !== 'mouse') return; const n = P.indexOf(p) + 1, b = e.target.closest('button'); if (!b || !n) return; clearTimeout(timer); act = n - 1; if (p.idx >= 0) on(p, -1);
    if (P[n] && P[n].row === b) return; const sub = b.matches('.msub'); if (sub || P[n]) timer = setTimeout(() => { if (!p.el.isConnected) return; if (sub) into(p, +b.dataset.k); else cut(n); }, P[n] ? 260 : 130); };
  const keys = (e) => {
    if (!P.length || !P[0].el.isConnected) { shut(); return; }
    const p = P[act], b = p.btns[p.idx], stop = () => { e.preventDefault(); e.stopPropagation(); };
    const side = /^Arrow(Left|Right)$/.test(e.key) && b && b.matches('.cell') ? arrowTo(p.btns, p.idx, e.key) : -1;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || side >= 0) { stop(); if (P.length > act + 1) cut(act + 1); on(p, side >= 0 ? side : arrowTo(p.btns, p.idx, e.key)); }
    else if (e.key === 'ArrowRight' && b && b.matches('.msub') || e.key === 'Enter' && b) { stop(); b.click(); if (P[act] && P[act] !== p) on(P[act], P[act].name ? 1 : 0); }
    else if (e.key === 'ArrowLeft' && P.length > 1) { stop(); back(); }
    else if (e.key === 'Escape') { stop(); if (P.length > 1) back(); else shut(); } // (only the menu closes, not the block you're typing in)
    else if (e.key === 'Tab') { stop(); shut(); }
    else { const it = p.items.findIndex(x => x.key && x.key === e.key); if (it >= 0) { stop(); pick(p, it); } }
  };
  const off = (ev) => { if (!P.length || !P[0].el.isConnected) { shut(); return; } if (!P.some(p => p.el.contains(ev.target))) { shut(); if (anchor && anchor.nodeType && anchor.contains(ev.target)) menuShut = { a: anchor, t: Date.now() }; } };
  const m = add(items).el; document.addEventListener('keydown', keys, true);
  setTimeout(() => { if (m.isConnected) { document.addEventListener('pointerdown', off, true); document.addEventListener('mousedown', off, true); } }, 0);
  return m;
}
const KEY = isMac ? '⌘' : 'Ctrl+', SHIFT = isMac ? '⇧' : 'Shift+', ALT = isMac ? '⌥' : 'Alt+';
// every kind of block, the six you use most first; typing narrows it down, names that start with what you typed on top
const COMMON = ['p', 'h2', 'math', 'box:def', 'box:thm', 'box:ex'];
function typeList(q) {
  q = (q || '').trim().toLowerCase(); const often = COMMON.concat(['box:proof', 'h1', 'h3', 'box:sol', 'box:prob', 'box:lem']);
  const at = t => { const i = often.indexOf(t[0]); return i < 0 ? 50 + TYPES.indexOf(t) : i; }, starts = t => t[1].toLowerCase().startsWith(q) || t[2].toLowerCase().startsWith(q);
  return TYPES.filter(t => !q || t[1].toLowerCase().includes(q) || t[2].toLowerCase().includes(q) || t[0].includes(q)).sort((x, y) => (q ? starts(y) - starts(x) : 0) || at(x) - at(y));
}
// all of them at a glance: words for text, a coloured dot for each kind of box, pictures for the rest. `on(type)` is what a press does
const PICS = (d => ({ ink: d('<path d="m11.5 3 3.5 3.5L7 14.5H3.5V11z"/>'), table: d('<rect x="2.500" y="3.500" width="13" height="11" rx="1.500"/><path d="M2.500 7.500h13M7.500 3.500v11"/>'), image: d('<rect x="2.500" y="3.500" width="13" height="11" rx="1.500"/><circle cx="6.500" cy="7" r="1.200"/><path d="m3 13 4-3.500 2.500 2 2.500-2.500 3.500 3.500"/>'),
  code: d('<path d="m6 5.500-3.500 3.500L6 12.500M12 5.500 15.500 9 12 12.500"/>'), divider: d('<path d="M2.500 9h13"/>'), pdf: d('<path d="M4 2.500h7l3.500 3.500v9.500H4z"/><path d="M11 2.500V6h3.500M6.500 9.500h5M6.500 12h3"/>'), demo: d('<path d="M2.500 5.500h7M13 5.500h2.500M2.500 12.500h2.500M8.500 12.500h7"/><circle cx="11" cy="5.500" r="1.800"/><circle cx="6.500" cy="12.500" r="1.800"/>'),
  copy: d('<rect x="6.500" y="6.500" width="9" height="9" rx="1.500"/><path d="M4 11.500h-.500a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1h7a1 1 0 0 1 1 1V4"/>'), up: d('<path d="M9 15V3.500M4.500 8 9 3.500 13.500 8"/>'), down: d('<path d="M9 3v11.500M4.500 10 9 14.500l4.500-4.500"/>'), del: d('<path d="M3.500 5h11M7 5V3.500h4V5M5 5l.7 9.500h6.600L13 5"/>') }))(p => '<svg viewBox="0 0 18 18" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + p + '</svg>');
const DOT = { def: 'def', thm: 'thm', prop: 'thm', lem: 'thm', cor: 'thm', claim: 'thm', proof: 'thm', ex: 'ex', pencil: 'ex', prob: 'ex', sol: 'ex', warn: 'warn', fix: 'warn' };
function typeCells(on, skip) {
  const info = t => TYPES.find(x => x[0] === t), has = t => !(skip || []).includes(t), cell = (c, t, html, name) => ({ cell: c, t, html, name: name || info(t)[1], hint: /^(p|ink|table|image)$/.test(t) ? '' : info(t)[2], fn: () => on(t) });
  return [['p', 'Text'], ['h1', 'H1'], ['h2', 'H2'], ['h3', 'H3'], ['math', 'Equation']].map(([t, l]) => cell('t', t, l))
    .concat(['def', 'thm', 'ex', 'proof', 'lem', 'prop', 'cor', 'claim', 'rmk', 'prob', 'sol', 'pencil', 'intu', 'motiv', 'warn', 'sum', 'fix', 'ask'].map(k => { const l = k === 'ask' ? 'Question' : info('box:' + k)[1]; return cell('c', 'box:' + k, '<i style="--c:var(--k-' + (DOT[k] || 'rmk') + ')"></i>' + esc(l), k === 'ask' ? '' : l); }),
      ['ink', 'table', 'image', 'code', 'divider'].filter(has).map(t => cell('i', t, PICS[t])));
}
// put a new block after this one; an empty text block becomes the new block instead
function insertType(id, type) {
  const b = state.blocks.get(id); if (state.editing) stopEdit();
  const cur = state.blocks.get(id); if (cur && b.type === 'p' && !(cur.text || '').trim() && !(cur.comments || []).length) { if (type === 'p') startEdit(id); else convertBlocks([id], type); return; }
  insertAfter(id, type);
}
function openInsertMenu(anchor, afterId) {
  if (menuShut && menuShut.a === anchor && Date.now() - menuShut.t < 500) { menuShut = null; return; }
  closePops(); const rect = popRect(anchor), p = document.createElement('div'); p.className = 'pop ins'; p.setAttribute('role', 'dialog'); p.setAttribute('aria-label', 'Insert');
  p.innerHTML = '<div class="inshead"><input type="search" placeholder="Search" aria-label="Search kinds of block"><small aria-hidden="true"></small></div><div class="inslist" role="listbox"></div>'; document.body.appendChild(p);
  const inp = p.querySelector('input'), host = p.querySelector('.inslist'), tip = p.querySelector('.inshead small'); let list = [], idx = 0;
  const more = [['PDF pages', PICS.pdf, () => { if (state.editing) stopEdit(); pickPrintout(afterId); }], ['LaTeX', '<b>TeX</b>', () => { if (state.editing) stopEdit(); importTex(afterId); }], ['Interactive demo', PICS.demo, () => askWidget(afterId)]];
  const shut = () => { p.remove(); document.removeEventListener('pointerdown', off, true); };
  const draw = () => {
    const q = inp.value.trim().toLowerCase(); idx = 0;
    list = q ? typeList(q).map(t => ({ name: t[1], hint: t[0] === 'p' ? '' : t[2], fn: () => insertType(afterId, t[0]) })).concat(more.filter(x => x[0].toLowerCase().includes(q)).map(x => ({ name: x[0], hint: '', fn: x[2] })))
      : typeCells(t => insertType(afterId, t)).concat(more.map(x => ({ cell: 'i', html: x[1], name: x[0], fn: x[2] })));
    host.innerHTML = cellRuns(list, (it, k) => it.cell ? cellHtml(it, k, 'role="option"') : '<button role="option" data-k="' + k + '">' + esc(it.name) + '<small>' + esc(it.hint) + '</small></button>') || '<div class="hint">No match</div>'; show();
  };
  // the one the keys are on, and beside the search box what the one under the pointer is called and what to type for it
  const say = k => { const it = list[k]; tip.textContent = it && it.cell ? it.name + (it.hint ? '  ' + it.hint : '') : ''; };
  const show = () => { host.querySelectorAll('button').forEach((b, k) => b.classList.toggle('on', k === idx)); say(idx); };
  host.addEventListener('mouseover', e => { const b = e.target.closest('[data-k]'); say(b ? +b.dataset.k : idx); }); host.addEventListener('mouseleave', () => say(idx));
  const pick = k => { const it = list[k]; if (!it) return; shut(); it.fn(); };
  const off = ev => { if (!p.isConnected) { shut(); return; } if (!p.contains(ev.target)) { shut(); if (anchor && anchor.nodeType && anchor.contains(ev.target)) menuShut = { a: anchor, t: Date.now() }; } };
  inp.addEventListener('input', draw);
  inp.addEventListener('keydown', e => {
    e.stopPropagation();
    if (/^Arrow/.test(e.key)) { if (/Left|Right/.test(e.key) && inp.value) return; e.preventDefault(); const bs = host.querySelectorAll('button'), to = arrowTo(bs, idx, e.key); if (to < 0) return; idx = to; show(); bs[idx].scrollIntoView({ block: 'nearest' }); }
    else if (e.key === 'Enter') { e.preventDefault(); pick(idx); }
    else if (e.key === 'Escape') { e.preventDefault(); shut(); if (state.editing) startEdit(state.editing); }
  });
  host.addEventListener('click', e => { const b = e.target.closest('[data-k]'); if (b) pick(+b.dataset.k); });
  p.addEventListener('mousedown', e => { if (e.target !== inp) e.preventDefault(); });
  draw(); placePop(p, rect); setTimeout(() => document.addEventListener('pointerdown', off, true), 0);
  if (!COARSE.matches) inp.focus({ preventScroll: true }); // (on a phone the list matters more than the keyboard)
}
// Ask about the selected words, else the selected blocks or the block you're in, else the whole note
// the one way into Ask: about the selected words, else the block you are in, else the whole note (js/ask.js decides which)
function askHere() { SelBub.hide(); Ask.open(); }
function turnItems(ids) {
  const one = ids.length < 2;
  return (one ? [] : [{ html: 'Join into one box', sub: () => ['prob', 'sol', 'proof', 'thm', 'lem', 'claim', 'def', 'ex', 'rmk'].map(k => ({ cell: 'c', html: '<i style="--c:var(--k-' + (DOT[k] || 'rmk') + ')"></i>' + esc(KINDS[k].label), name: KINDS[k].label, fn: () => combineBlocks(ids, k) })) }, { sep: 1 }])
    .concat(typeCells(t => convertBlocks(ids, t), ['image', 'divider'].concat(one ? [] : ['ink'])), ids.some(canBeComment) ? [{ sep: 1 }, { html: ids.length > 1 ? 'Comments in the margin' : 'Comment in the margin', fn: () => blocksToComments(ids) }] : []);
}
function openBlockMenu(id, anchor) {
  const b = state.blocks.get(id); const ids = state.sel.has(id) && state.sel.size > 1 ? selIds() : [id];
  openMenu(anchor, [
    { html: 'Ask<small class="key">' + KEY + 'J</small>', fn: askHere },
    { html: 'Lost here', fn: () => Ask.lostHere() },
    { html: 'Comment<small class="key">' + KEY + SHIFT + 'M</small>', fn: () => addComment(id, '', '', 'me') },
    { html: 'Mark<small class="key">' + KEY + SHIFT + 'K</small>', sub: () => markItems(ids) }].concat(window.RecallView && window.RecallView.addBlocks ? [{ html: 'Add to Recall', fn: () => window.RecallView.addBlocks(ids) }] : [], [{ sep: 1 },
    { html: 'Turn into', sub: () => turnItems(ids) },
    { html: 'Copy', sub: () => [{ html: ids.length > 1 ? 'Blocks' : 'Block', fn: () => copyBlocks(ids) }, { html: 'LaTeX', fn: () => copyText(ids.map(x => blockLatex(state.blocks.get(x), {})).join('\n\n'), 'LaTeX copied') }].concat(ids.length > 1 ? [] : [{ html: 'A link to this block', fn: () => copyText('@[' + id + ']', 'Link copied. Paste it in another block.') }]) },
    { html: 'Claude tools', sub: () => claudeItems(id, ids) },
    { html: 'Set aside', sub: () => [b.aside ? { html: 'Merge into the main notes', fn: () => mergeAside(ids) } : { html: 'Make it an aside', fn: () => makeAside(ids) }, Extras.menuItem(ids), { html: 'Whiteboard photo as an aside', fn: () => photoAside({ ids, quote: '' }) }] }, { sep: 1 },
    { cell: 'i', html: PICS.copy, name: 'Duplicate', hint: KEY + 'D', fn: () => duplicateBlocks(ids) }, { cell: 'i', html: PICS.up, name: 'Move up', hint: ALT + '↑', fn: () => moveBlocks(ids, -1) }, { cell: 'i', html: PICS.down, name: 'Move down', hint: ALT + '↓', fn: () => moveBlocks(ids, 1) },
    { cell: 'i', html: PICS.del, name: 'Delete', hint: '⌫', danger: 1, fn: () => deleteBlocks(ids) }]));
}
// what the AI can do with a block (also in its ⋯ menu): ask about it, make something from it, tidy it
function claudeItems(id, ids) {
  const b = state.blocks.get(id); const items = []; const multi = ids && ids.length > 1; const sq = !multi ? selQuoteFor(id) : ''; const t = { bid: id, quote: sq, blocks: multi ? ids : null };
  const ask = mode => () => Ask.ask(t, '', mode);
  items.push({ html: 'Explain', fn: ask('explain') });
  if (!multi && isProofBlock(b)) items.push({ html: 'Check this proof', fn: ask('proof') });
  if (!multi && b && b.type === 'box' && RECALL.has(b.kind)) items.push({ html: 'Quiz me on this', fn: ask('quiz') });
  items.push({ html: 'Make a visual', sub: () => visualItems(multi ? ids : [id], sq) });
  if (multi || isProofBlock(b)) items.push({ html: 'Outline ' + (multi ? 'these blocks' : 'this proof'), fn: () => makeOutline(multi ? ids : [id]) });
  if (!multi && b && (b.type === 'ink' || b.type === 'image')) items.push({ html: 'Type it up', fn: () => photoAI(id, 'transcribe') }, { html: 'Redraw as a clean diagram', fn: () => photoAI(id, 'diagram') });
  items.push({ html: 'Clean up', fn: () => cleanUp(multi ? ids : [id]) });
  return items;
}
// a tile in a menu: a small picture of what you get, and a word or two under it
const TILE = (d => ({
  clean: d('<path class="q" d="M5 8c4-4 6 4 10 0M4 17c5 3 7-4 11-1M5 26c3-3 7 3 10-1"/><path class="q" d="m19 17h5m-2-2.500 2.500 2.500-2.500 2.500"/><path class="a" d="M29 8h14M29 17h14M29 26h9"/>'),
  sum: d('<path class="q" d="M6 5h36M6 10h36M6 15h28"/><rect class="f" x="5" y="20" width="38" height="11" rx="2.500"/><path class="a" d="M10 25.500h22"/>'),
  outline: d('<path class="a" d="M6 7h3M12 17h3M12 27h3"/><path d="M14 7h26M20 17h20M20 27h14"/>'),
  visual: d('<path class="q" d="M8 4v25h34"/><path class="f" d="M10 28c8 0 8-20 15-20s7 20 15 20z"/><path class="a" d="M10 28c8 0 8-20 15-20s7 20 15 20"/>'),
  cards: d('<rect class="q" x="15" y="4" width="26" height="18" rx="3"/><rect class="s" x="7" y="11" width="26" height="19" rx="3"/><path class="a" d="M17 18.500c0-4 6-4 6-.500 0 2.200-3 2.200-3 4.500M20 26v.100"/>'),
  write: d('<path class="q" d="M6 7h36M6 14h24"/><path d="M6 27h13"/><path class="a" d="m24 28 1.500-5.500L37 11l4 4-11.500 11.500z"/>'),
  still: d('<rect class="q" x="5" y="4" width="38" height="26" rx="3"/><path class="a" d="M10 25c7 0 8-15 14-15s7 15 14 15"/>'),
  anim: d('<path class="q" d="M6 28C14 4 32 4 42 28"/><circle class="q" cx="10" cy="20" r="2.500"/><circle class="q" cx="17" cy="12.500" r="3"/><circle class="g" cx="28" cy="11" r="4.500"/>'),
  play: d('<path class="q" d="M6 11h36M6 24h36"/><circle class="g" cx="30" cy="11" r="4.500"/><circle class="g" cx="16" cy="24" r="4.500"/>'),
  pdf: d('<path d="M13 3h15l8 8v20H13z"/><path class="q" d="M28 3v8h8"/><text class="t" x="24.500" y="24">PDF</text>'),
  tex: d('<path d="M13 3h15l8 8v20H13z"/><path class="q" d="M28 3v8h8"/><text class="t" x="24.500" y="24">TeX</text>'),
  copy: d('<path class="q" d="M12 24H9V4h20v3"/><rect x="16" y="9" width="22" height="22" rx="2"/><text class="t" x="27" y="24">TeX</text>') }))(p => '<svg viewBox="0 0 48 34" width="54" height="38" aria-hidden="true">' + p + '</svg>');
const tile = (pic, label, does, o) => Object.assign({ cell: 'p', html: TILE[pic] + '<span>' + esc(label) + '</span>', name: label, hint: does }, o);
function visualItems(ids, sq) {
  const items = [tile('still', 'Still', 'A picture', { fn: () => askVisual(ids, false, sq) }), tile('anim', 'Animated', 'A picture that moves', { fn: () => askVisual(ids, true, sq) })];
  if (ids.length === 1) items.push(tile('play', 'Interactive', 'Something to play with', { fn: () => askWidget(ids[0], true) }));
  return items;
}
// what Claude can do with the whole note
function noteToolItems() {
  return [tile('clean', 'Clean up', 'Tidy these notes', { fn: () => cleanUp(state.order.slice()) }), tile('sum', 'Summarize', '', { fn: summarizeDoc }), tile('outline', 'Outline', '', { fn: () => makeOutline() }),
    tile('visual', 'Visual', 'Draw an idea', { sub: () => visualItems([], '') }), tile('cards', 'Recall cards', 'Suggest cards from this note', { fn: () => { setNoteView('recall'); window.RecallView.suggest(); } }), tile('write', 'Write', 'Write a section', { fn: () => writeSection() })];
}
function slashMenu(b, f) {
  if (b.type !== 'p') return;
  const m = f.value.match(/^\/(\w*)$/);
  if (!m) { if (state.ac && state.ac.kind === 'slash') closePops(true); return; }
  const q = m[1];
  const go = t => { b.text = ''; f.value = ''; if (t === 'p') { refreshPreview(b); return; } convertBlocks([b.id], t); };
  showAc(f, q ? typeList(q).map(t => ({ label: t[1], meta: t[0] === 'p' ? '' : t[2], fn: () => go(t[0]) })) : typeCells(go), 'slash');
}
function autoComplete(f) {
  const pos = f.selectionStart; const before = f.value.slice(0, pos);
  const m = before.match(/(^|[\s(])@([^\s@\[\]]{0,24})$/);
  if (!m) { if (state.ac && state.ac.kind === 'ref') closePops(true); return; }
  const q = m[2].toLowerCase();
  const cur = f.closest('.blk').dataset.id;
  const ALIAS = { def: 'def defn definition', thm: 'thm theorem', prop: 'prop proposition', lem: 'lem lemma', cor: 'cor corollary', ex: 'ex eg example', pencil: 'exercise try', prob: 'prob problem', sol: 'sol solution', claim: 'claim', proof: 'pf proof', rmk: 'rmk remark', motiv: 'motiv motivation why', ask: 'q question', fix: 'fix correction', sum: 'summary' };
  const key = (b) => b.type === 'math' ? 'eq equation' : (b.type === 'image' || b.type === 'ink') ? 'fig figure' : /^h/.test(b.type) ? 'sec section' : b.type === 'box' ? (ALIAS[b.kind] || '') : '';
  const cands = ordered().filter(b => b.id !== cur && state.nums[b.id] && (b.type !== 'p' || q.length >= 2)).map(b => ({ b, lab: state.nums[b.id].label, t: plain(b.title || b.text || (b.img && b.img.cap) || (b.ink && b.ink.cap) || ''), k: key(b) }))
    .filter(x => !q || (x.lab + ' ' + x.k + ' ' + x.t).toLowerCase().includes(q) || (x.lab + ' ' + x.k).toLowerCase().split(/\s+/).some(w => w.startsWith(q))).reverse().slice(0, 12);
  if (!cands.length) { closePops(true); return; }
  showAc(f, cands.map(x => ({ label: x.t.slice(0, 50) || '—', meta: x.lab, fn: () => { f.setSelectionRange(pos - m[2].length - 1, pos); typeText(f, '@[' + x.b.id + '] '); } })), 'ref');
}
function showAc(f, items, kind) {
  const was = state.ac && state.ac.kind === kind && state.ac.el.isConnected ? state.ac.el.dataset.at : '';
  document.querySelectorAll('.pop.ac').forEach(p => p.remove());
  if (!items.length) return;
  const p = document.createElement('div'); p.className = 'pop ac';
  p.innerHTML = cellRuns(items, (it, k) => it.cell ? cellHtml(it, k) : '<button data-k="' + k + '"><span>' + esc(it.label) + '</span><em>' + esc(it.meta) + '</em></button>'); p.querySelector('button').classList.add('on');
  document.body.appendChild(p);
  // at the caret: a long block's own bottom can be far away. It follows the caret as the page scrolls under it, and closes once that is out of sight
  const place = () => { const r = f.getBoundingClientRect(), c = RT.is(f) && getSelection().rangeCount ? getSelection().getRangeAt(0).getClientRects()[0] : null, at = c ? { left: r.left, right: r.right, top: c.top, bottom: c.bottom } : r;
    if (at.bottom < 44 || at.top > innerHeight) { p.remove(); state.ac = null; } else placePop(p, at, p.dataset.at || was); };
  p.addEventListener('mousedown', e => e.preventDefault());
  p.addEventListener('click', e => { const b = e.target.closest('[data-k]'); if (!b) return; p.remove(); state.ac = null; items[+b.dataset.k].fn(); });
  state.ac = { el: p, items, idx: 0, kind, place }; place();
}
function popKey(e) {
  const ac = state.ac; if (!ac || !document.body.contains(ac.el)) return false;
  const btns = ac.el.querySelectorAll('button');
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || (/^Arrow(Left|Right)$/.test(e.key) && btns[ac.idx].matches('.cell'))) { e.preventDefault(); const to = arrowTo(btns, ac.idx, e.key); if (to < 0) return true; ac.idx = to; btns.forEach((b, k) => b.classList.toggle('on', k === ac.idx)); btns[ac.idx].scrollIntoView({ block: 'nearest' }); return true; }
  if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); const it = ac.items[ac.idx]; closePops(true); it.fn(); return true; }
  if (e.key === 'Escape') { e.preventDefault(); closePops(true); return true; }
  return false;
}

// ---------------------------------------------------------------- tables
function tableAction(b, btn) {
  const a = btn.dataset.tb;
  change('edit table', [b.id], () => {
    let rows = rowsOf(b).map(r => r.slice()); const nc = Math.max(...rows.map(r => r.length));
    if (a === 'addrow') rows.push(Array(nc).fill(''));
    if (a === 'addcol') rows = rows.map(r => r.concat(['']));
    const cur = (state.field && state.field.dataset && state.field.dataset.cell || '').split(',').map(Number); const ri = btn.dataset.i != null ? +btn.dataset.i : cur[0], cj = btn.dataset.j != null ? +btn.dataset.j : cur[1];
    if (a === 'delrow' && rows.length > 1 && ri >= 0) rows.splice(ri, 1);
    if (a === 'delcol' && nc > 1 && cj >= 0) rows = rows.map(r => { r.splice(cj, 1); return r; });
    b.rows = rows; delete b.text; Store.saveBlock(state.docId, b, 0);
  });
  const el = $('b-' + b.id); el.querySelector('.slot').innerHTML = ''; renderBlock(b);
  if (a === 'addcol') focusField(b.id, { field: '0,' + (rowsOf(b)[0].length - 1) });
}

// ---------------------------------------------------------------- images
$('fileIn').addEventListener('change', async () => {
  const file = $('fileIn').files[0]; $('fileIn').value = '';
  const id = state.imgTarget; state.imgTarget = null;
  if (!file || !id) return;
  await putImage(id, file, true);
});
// big phone photos are scaled to 2000px and saved as JPEG (≈0.3–0.6 MB instead of 3–5 MB) so storage lasts
async function normalizeImage(file) {
  let bmp = null; try { bmp = await createImageBitmap(file); } catch (e) { return file; }
  const M = Math.max(bmp.width, bmp.height); const big = M > 2000;
  if (!big && (file.type === 'image/png' || file.type === 'image/jpeg') && file.size < 1500000) return file;
  const k = big ? 2000 / M : 1; const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); ctx.drawImage(bmp, 0, 0, c.width, c.height);
  const photo = file.type === 'image/jpeg' || file.type === 'image/heic' || file.size > 1500000;
  return await new Promise(r => c.toBlob(r, photo ? 'image/jpeg' : 'image/png', 0.85));
}
async function storeImage(blob, inline) {
  if (Store.assets && !inline) { const r = await Store.assets.upload(blob, { type: blob.type || 'image/png' }); return { asset: r.id }; }
  const data = await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(blob); });
  return { data };
}
async function putImage(id, file, edit) {
  let b = state.blocks.get(id); if (!b) return;
  const before = snap([id]); const had = !!(b.img && (b.img.asset || b.img.data));
  b.img = Object.assign({ w: 75 }, b.img, { uploading: true }); renderAll();
  try {
    const blob = await normalizeImage(file);
    let stored; try { stored = await storeImage(blob); } catch (e) { if (!Store.assets || !blob || blob.size > 350000) throw e; stored = await storeImage(blob, true); } // upload failed: a small picture is kept inside the note instead
    b = state.blocks.get(id) || b; // (the block may have been refreshed from storage while uploading)
    b.img = Object.assign({}, b.img, stored, { orig: stored.asset || null, origData: stored.data || null, crop: null, uploading: false });
    if (b.img.origData && b.img.origData.length > 1500000) b.img.origData = null;
    Store.saveBlock(state.docId, b, 0); record('add image', before, [id]);
  } catch (e) {
    b = state.blocks.get(id) || b; b.img = Object.assign({}, b.img, { uploading: false });
    const why = e && (e.code === 'not_granted' || e.code === 'permission_denied') ? 'saving pictures isn’t allowed here' : e && (e.code === 'quota_exceeded' || e.code === 'too_large' || e.code === 'invalid_argument') ? 'it’s too large to save' : !navigator.onLine || (e && (e.name === 'TypeError' || e.code === 'unavailable' || e.code === 'network')) ? 'you seem to be offline' : 'something went wrong while saving it';
    toast('Couldn’t add the picture — ' + why + '. Try again in a moment.');
    if (!had && state.blocks.has(id) && !(b.img.asset || b.img.data) && !(b.img.cap || '').trim()) { // don't leave an empty "No image yet" block behind
      if (state.editing === id) { state.editing = null; state.field = null; state.editBefore = null; }
      state.blocks.delete(id); Store.deleteBlock(state.docId, id); state.undo = state.undo.filter(u => !(u.after && id in u.after && u.before && u.before[id] == null && Object.keys(u.after).length === 1));
      sortOrder(); renderAll(); return;
    }
  }
  const el = $('b-' + id); if (el) el.querySelector('.slot').innerHTML = '';
  renderAll();
  if (edit) startEdit(id, { field: 'cap' });
}
document.addEventListener('dragover', e => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) e.preventDefault(); });
document.addEventListener('drop', e => {
  if (e.target.closest && e.target.closest('.rpanel')) return;
  const f = e.dataTransfer && [...e.dataTransfer.files].find(x => x.type.startsWith('image/')); if (!f || !state.docId) return;
  e.preventDefault(); const blk = e.target.closest && e.target.closest('.blk');
  const b = insertAfter(blk ? blk.dataset.id : state.order[state.order.length - 1], 'image', { img: { w: 75 } }, false); putImage(b.id, f);
});
function openCrop(id) {
  const b = state.blocks.get(id); if (!b || !b.img) return;
  const src = b.img.orig ? BLOB(b.img.orig) : (b.img.origData || b.img.data);
  const m = document.createElement('div'); m.className = 'modal';
  m.innerHTML = '<div class="mbox"><div style="display:flex;align-items:center;gap:8px;margin-bottom:8px"><b>Crop image</b><span class="hint">Drag across the part you want to keep.</span></div><div class="cropwrap"><img alt="Image to crop"><div class="cropsel" hidden></div></div><div style="display:flex;gap:6px;margin-top:10px;justify-content:flex-end"><button class="btn" data-x="reset">Use whole image</button><button class="btn" data-x="cancel">Cancel</button><button class="btn go" data-x="apply" disabled>Crop</button></div></div>';
  document.body.appendChild(m);
  const img = m.querySelector('img'), sel = m.querySelector('.cropsel'), wrap = m.querySelector('.cropwrap'); img.src = src;
  let st = null, rect = null;
  const place = () => { if (!rect) return; sel.hidden = false; Object.assign(sel.style, { left: rect.x + 'px', top: rect.y + 'px', width: rect.w + 'px', height: rect.h + 'px' }); m.querySelector('[data-x="apply"]').disabled = rect.w < 6 || rect.h < 6; };
  if (b.img.crop) img.onload = () => { const k = img.clientWidth / img.naturalWidth; const c = b.img.crop; rect = { x: c[0] * k, y: c[1] * k, w: c[2] * k, h: c[3] * k }; place(); };
  const pt = (e) => { const r = img.getBoundingClientRect(); return { x: Math.max(0, Math.min(r.width, e.clientX - r.left)), y: Math.max(0, Math.min(r.height, e.clientY - r.top)) }; };
  wrap.addEventListener('pointerdown', e => { e.preventDefault(); wrap.setPointerCapture(e.pointerId); st = pt(e); rect = { x: st.x, y: st.y, w: 0, h: 0 }; place(); });
  wrap.addEventListener('pointermove', e => { if (!st) return; const p = pt(e); rect = { x: Math.min(st.x, p.x), y: Math.min(st.y, p.y), w: Math.abs(p.x - st.x), h: Math.abs(p.y - st.y) }; place(); });
  wrap.addEventListener('pointerup', () => { st = null; });
  m.addEventListener('click', async e => {
    const x = e.target.closest('[data-x]'); if (!x) return;
    if (x.dataset.x === 'cancel') { m.remove(); return; }
    const before = snap([id]);
    if (x.dataset.x === 'reset') { b.img = Object.assign({}, b.img, { asset: b.img.orig || b.img.asset, data: b.img.origData || b.img.data, crop: null }); Store.saveBlock(state.docId, b, 0); record('uncrop', before, [id]); m.remove(); $('b-' + id).querySelector('.slot').innerHTML = ''; renderAll(); return; }
    x.disabled = true; x.textContent = 'Cropping…';
    try {
      const k = img.naturalWidth / img.clientWidth; const cr = [rect.x * k, rect.y * k, rect.w * k, rect.h * k].map(Math.round);
      const cv = document.createElement('canvas'); cv.width = cr[2]; cv.height = cr[3]; cv.getContext('2d').drawImage(img, cr[0], cr[1], cr[2], cr[3], 0, 0, cr[2], cr[3]);
      const blob = await new Promise(r => cv.toBlob(r, 'image/png'));
      const stored = await storeImage(blob);
      b.img = Object.assign({}, b.img, { asset: stored.asset || null, data: stored.data || null, crop: cr });
      if (!b.img.orig && !b.img.origData) b.img.origData = src.startsWith('data:') ? src : null;
      Store.saveBlock(state.docId, b, 0); record('crop', before, [id]); m.remove(); $('b-' + id).querySelector('.slot').innerHTML = ''; renderAll();
    } catch (err) { x.disabled = false; x.textContent = 'Crop'; toast('Couldn’t crop this image'); }
  });
}
// ---------------------------------------------------------------- drawing: js/drawing.js
const {
  INK_CHUNK, chunkSig, applyInkOp, inkEditing, repaintInk, markRegions, regionImages, SHP, shpGeo, INK_COLORS, HL_COLORS, sPts, setPts, BOXY, LINEY, lblHtml, hexRgb,
  Ink, INK_CUR, cropInk, isInkDoc, addPage, renderPage, inkDocBar, convertInkDoc, PZ, Scratch
} = window.NBDrawing({
  // small helpers
  esc, now, uid, plainData, BLOB, clone, lsGet, lsSet,
  // the open note, undo
  state, snap, record, change, undo, redo,
  // saving
  Store,
  // messages, menus and dialogs
  toast, closePops, openMenu, modal,
  // the open note: text as shown, numbering
  ordered, sortOrder, plain, textHtml,
  // math
  RT,
  // notes and blocks
  renderBlock, NBSTATS, renderAll, stopEdit, newBlock, posAfter, clearSel, selIds, openDoc, renderSide, docLinkHtml, get TZ() { return TZ; },
  // comments and references
  cmtDrafts, setCmtsHidden, layoutCmts, jumpTo, refreshCmtCards, get Panel() { return Panel; },
  // Claude
  parseJSONReply, normClaude, inkFromDiagram, normBlocks, insertBlocksAfter, inkMode, setInkMode, cvErr, prevBlocksText, inkTranscribeRules, inkFixCount, photoAI,
  getSample, aiModelPref, aiModelOpts, aiModelPicker, aiModelRead, get BLOCK_SCHEMA() { return BLOCK_SCHEMA; }, get DIAGRAM_SCHEMA() { return DIAGRAM_SCHEMA; },
  get INK_MODES() { return INK_MODES; }, get SAMPLE_STOP() { return SAMPLE_STOP; }, get cap1() { return cap1; }, get INK_KINDS() { return INK_KINDS; },
  // PDFs and the right panel
  pickPrintout,
  // export
  get parseRange() { return parseRange; }, get exportInkPdf() { return exportInkPdf; }
});



// ---------------------------------------------------------------- photos & sketches → typed notes, clean diagrams, review asides
const BLOCK_SCHEMA = 'Blocks use: {"type":"p","text":"…"} paragraphs (plain words; math inside $...$ as LaTeX; "- " lines for lists; *bold*), {"type":"h2","text":"…"} section headings and {"type":"h3","text":"…"} subsections, {"type":"math","text":"<LaTeX of one displayed equation, no $; \\\\begin{aligned}…\\\\end{aligned} for a multi-line derivation>"}, {"type":"box","kind":"def|thm|prop|lem|cor|claim|proof|ex|pencil|prob|sol|rmk|intu|motiv|warn|fix|sum","title":"short name or empty","text":"…"} (pencil = exercise, prob/sol = problem and its solution, sum = summary, fix = correction), {"type":"table","rows":[["h1","h2"],["a","b"]]}. Matrices: \\\\begin{bmatrix}…\\\\end{bmatrix}. This is JSON: write every LaTeX backslash doubled ("$\\\\frac{a}{b}$", "\\\\theta"), and newlines inside text as \\n.';
const DIAGRAM_SCHEMA = 'A diagram is {"type":"diagram","height":H,"shapes":[…]} on a canvas 1000 units wide and H units tall (H ≤ 900). Shapes: {"id":"s1","type":"rect|ellipse|diamond|text","x":…,"y":…,"w":…,"h":…,"text":"label"}; connectors {"type":"arrow|line","from":"s1","to":"s2"} or with coordinates {"type":"arrow","x1":…,"y1":…,"x2":…,"y2":…}, optional "text" (label at the middle), "both":true for a double arrow, "dashed":true; curves / plots / axes as {"type":"path","points":[[x,y],…]}; optional "color" from #1B2430 #2F5D8A #B3261E #2E7D32 #7A3E9D #B86E00. Labels are plain words with math in $...$; text is about 22 units tall, so give boxes room (≈12 units per character, at least 50 tall).';
// LaTeX in JSON (T09): Claude often writes single backslashes ("\frac", "\theta"), which JSON reads as \f, \t … or rejects.
// jsonRepair doubles a backslash that starts a LaTeX command (inside $…$ any letter run of ≥ 2; elsewhere the known commands
// that begin with a JSON escape letter), doubles any other invalid escape, escapes raw newlines in strings, drops trailing commas,
// and, for a reply cut short, keeps every complete block (up to the last complete "}" in the blocks array) and closes the JSON.
const JSON_TEXCMD = new Set(('beta bar binom big bigl bigr bigg biggl biggr Big bmatrix begin bf boldsymbol bm bullet backslash bigcup bigcap bigvee bigwedge bot boxed bmod bigoplus bigotimes because breve bf ' +
  'frac forall flat frown fbox footnotesize ' +
  'nabla neq ne nu not notin ni neg nmid newline nleq ngeq nsubseteq nolimits natural nearrow nwarrow nparallel nexists nonumber ' +
  'right rho rangle rightarrow rightharpoonup rceil rfloor rbrace rvert rVert rm rbrack ' +
  'theta tau times to text textbf textit textrm textsf texttt textstyle tfrac tilde top triangle triangleq triangledown tanh tan therefore tag tt textnormal ' +
  'underline underbrace underset uparrow upsilon cup').split(' '));
function jsonRepair(t) {
  let o = '', inS = false, math = false; const stack = []; let cut = -1, cutStack = null;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (inS) {
      if (c === '\\') {
        const nx = t[i + 1] || ''; const run = (t.slice(i + 1).match(/^[A-Za-z]+/) || [''])[0];
        if (nx === '\\') { o += '\\\\'; i++; continue; }
        if (nx === '"') { // \" ends a LaTeX-free quote — but \"{o} is rare; keep
          o += '\\"'; i++; continue; }
        if (nx === 'u' && /^[0-9a-fA-F]{4}/.test(t.slice(i + 2, i + 6)) && !(math && run.length >= 2 && !/^u[0-9a-fA-F]{4}$/.test(run.slice(0, 5)))) { o += '\\u'; i++; continue; }
        const tex = run.length >= 2 && (math || JSON_TEXCMD.has(run));
        if (!tex && 'bfnrt/'.includes(nx) && nx) { o += '\\' + nx; i++; continue; }
        o += '\\\\'; continue; // LaTeX command or an invalid escape (\{ \, \; \| \$ …): keep the backslash itself
      }
      if (c === '"') { inS = false; o += c; continue; }
      if (c === '$') { if (t[i + 1] === '$') { o += '$$'; i++; } else o += c; math = !math; continue; }
      if (c === '\n') { o += '\\n'; continue; } if (c === '\r') continue; if (c === '\t') { o += '\\t'; continue; }
      o += c; continue;
    }
    if (c === '"') { inS = true; math = false; o += c; continue; }
    if (c === '{' || c === '[') { stack.push(c); o += c; continue; }
    if (c === '}' || c === ']') { o = o.replace(/,\s*$/, ''); stack.pop(); o += c; if (c === '}' && stack.length >= 1 && stack[stack.length - 1] === '[') { cut = o.length; cutStack = stack.slice(); } continue; }
    o += c;
  }
  if (!inS && !stack.length) return { text: o, partial: false };
  if (cut < 0) return { text: o, partial: true, broken: true };
  let s = o.slice(0, cut); for (let k = cutStack.length - 1; k >= 0; k--) s += cutStack[k] === '[' ? ']' : '}';
  return { text: s, partial: true };
}
function parseJSONReply(t) {
  t = String(t || '').replace(/^[\s\S]*?```(?:json)?\s*(?=[{\[])/, '').replace(/\s*```[\s\S]*$/, '');
  const a = t.indexOf('{'); if (a < 0) throw { message: 'no JSON in the reply', parse: 1 };
  const z = t.lastIndexOf('}'); const body = t.slice(a);
  const fx = jsonRepair(z > a ? t.slice(a, z + 1) : body); let v;
  try { v = JSON.parse(fx.text); } catch (e) { v = null; }
  if (!v || (fx.partial && z > a)) { const fx2 = jsonRepair(body); try { const v2 = JSON.parse(fx2.text); if (!v || (v2.blocks || []).length > (v.blocks || []).length) { v = v2; fx.partial = fx2.partial; } } catch (e) {} }
  if (!v || typeof v !== 'object') throw { message: 'the reply was not valid JSON', parse: 1 };
  if (fx.partial) Object.defineProperty(v, '_partial', { value: true });
  return v;
}
// Claude's chat-style markup → note syntax: \(…\) → $…$, \[…\] → $ … $ (displayed), "### Heading" lines → a bold line.
// (**bold** is read by parseInline itself.) Use it wherever a Claude reply is rendered or saved.
function normClaude(t) {
  t = String(t == null ? '' : t); if (!/\\[(\[]|^\s{0,3}#{1,6}\s/m.test(t)) return t;
  const parts = t.split(/(```[\s\S]*?```|`[^`\n]*`)/); // leave code alone
  return parts.map((x, k) => k % 2 ? x : x
    .replace(/(^|[^\\])\\\[([\s\S]+?)\\\]/g, (m, a, b) => a + '$ ' + b.replace(/\s*\n\s*/g, ' ').trim() + ' $')
    .replace(/(^|[^\\])\\\(([\s\S]+?)\\\)/g, (m, a, b) => a + '$' + b.replace(/\s*\n\s*/g, ' ').trim() + '$')
    .replace(/^[ \t]{0,3}#{1,6}[ \t]+(.+?)[ \t#]*$/gm, (m, h) => /^\*.*\*$/.test(h) ? h : '*' + h.replace(/\*\*/g, '') + '*')).join('');
}
window.normClaude = normClaude;
function inkFromDiagram(d) {
  const H = Math.max(160, Math.min(1200, +d.height || 420)); const ink = { w: 1000, h: H, bg: 'plain', strokes: [], shapes: [] }; const ids = {};
  const col = (c) => INK_COLORS.includes(c) ? c : '#1B2430'; const num = (v, dflt) => isFinite(+v) ? +v : dflt;
  for (const s of d.shapes || []) if (s && BOXY.has(s.type)) { const id = uid('s'); if (s.id) ids[s.id] = id; ink.shapes.push({ id, t: s.type, x: num(s.x, 40), y: num(s.y, 40), w: Math.max(30, num(s.w, 160)), h: s.type === 'text' ? 0 : Math.max(24, num(s.h, 70)), c: col(s.color), sw: 3, txt: s.text || '' }); }
  for (const s of d.shapes || []) {
    if (!s) continue;
    if (LINEY.has(s.type)) { const o = { id: uid('s'), t: s.type, c: col(s.color), sw: 3, x1: num(s.x1, 0), y1: num(s.y1, 0), x2: num(s.x2, 100), y2: num(s.y2, 0) }; if (s.from && ids[s.from]) o.a1 = ids[s.from]; if (s.to && ids[s.to]) o.a2 = ids[s.to]; if (s.text) o.txt = s.text; if (s.both) o.both = 1; if (s.dashed) o.dash = 1; ink.shapes.push(o); }
    if (s.type === 'path' && Array.isArray(s.points) && s.points.length > 1) { const p = []; for (const q of s.points) if (Array.isArray(q)) p.push(Math.round(num(q[0], 0)), Math.round(num(q[1], 0)), 50); const st = { t: 'pen', c: col(s.color), w: 2.6 }; setPts(st, p); ink.strokes.push(st); }
  }
  return ink;
}
function normBlocks(arr, extra) {
  const out = [];
  for (const x of arr || []) {
    if (!x || !x.type) continue;
    if (x.type === 'diagram') { out.push(Object.assign({ type: 'ink', ink: x.shapes ? inkFromDiagram(x) : null, bbox: x.bbox, cap: x.caption || '' }, extra || {})); continue; }
    if (x.type === 'code') { out.push(Object.assign({ type: 'code', text: String(x.text || '').replace(/^\n+|\s+$/g, ''), lang: String(x.lang || 'text').toLowerCase().replace(/[^a-z0-9+#]/g, '') || 'text' }, extra || {})); continue; }
    const t = ['p', 'h1', 'h2', 'h3', 'math', 'box', 'table'].includes(x.type) ? x.type : 'p'; const o = Object.assign({ type: t, text: t === 'math' ? String(x.text || '').trim().replace(/^\$\$?\s*([\s\S]*?)\s*\$\$?$/, '$1').replace(/^\\\[\s*([\s\S]*?)\s*\\\]$/, '$1') : normClaude(String(x.text || '')) }, extra || {});
    if (/^h[123]$/.test(t)) o.text = o.text.replace(/^\*+|\*+$/g, '');
    if (t === 'box') { o.kind = KINDS[x.kind] ? x.kind : ({ definition: 'def', theorem: 'thm', proposition: 'prop', lemma: 'lem', corollary: 'cor', example: 'ex', exercise: 'pencil', 'try it myself': 'pencil', try: 'pencil', question: 'ask', warning: 'warn', motivation: 'motiv', claim: 'claim', remark: 'rmk', problem: 'prob', solution: 'sol', summary: 'sum', correction: 'fix', intuition: 'intu' })[String(x.kind || '').toLowerCase()] || 'rmk'; if (x.title) o.title = normClaude(String(x.title)); }
    if (t === 'table') { o.rows = Array.isArray(x.rows) ? x.rows.map(r => (Array.isArray(r) ? r : [r]).map(String)) : [['']]; delete o.text; }
    // their margin notes from handwriting, typed up as comments on this block (with Claude's reply when there is one)
    if (Array.isArray(x.notes)) { const cs = x.notes.filter(n => n && (n.note || n.text)).map(n => { const c = { id: uid('c'), quote: normClaude(String(n.on || '')).slice(0, 4000), text: normClaude(String(n.note || n.text || '')), who: 'me', created: now() }; const ans = String(n.answer || '').trim(); if (ans) c.replies = [{ id: uid('r'), who: 'claude', text: normClaude(ans), t: now() }]; return c; }); if (cs.length) o.comments = cs; }
    out.push(o);
  }
  return joinSpecs(out);
}
// new blocks (Claude's notes, imports, pasted blocks): neighbouring plain paragraphs become one text block
function joinSpecs(list) {
  const out = [];
  for (const x of list || []) {
    const prev = out[out.length - 1];
    const plain = (y) => y && y.type === 'p' && !(y.marks && Object.keys(y.marks).length) && !y.texPre;
    if (plain(prev) && plain(x) && JSON.stringify(prev.aside || null) === JSON.stringify(x.aside || null)) {
      const t = String(x.text || '').trim(); if (t) prev.text = (String(prev.text || '').replace(/\s+$/, '') ? String(prev.text).replace(/\s+$/, '') + '\n\n' : '') + String(x.text).replace(/\s+$/, '');
      if (x.comments && x.comments.length) prev.comments = (prev.comments || []).concat(x.comments);
      delete prev.tex; delete prev.texPart; delete prev.texSig; continue;
    }
    out.push(Object.assign({}, x));
  }
  return out;
}
function protoHtml(list) { return list.map(x => { if (x.type === 'ink') return x.ink ? '<div class="cb view"><div class="drawbox prev" data-proto="1"><canvas></canvas><svg class="dsvg" xmlns="http://www.w3.org/2000/svg"></svg></div></div>' : x.crop ? '<div class="cb view"><img src="' + esc(x.crop) + '" style="max-width:100%"></div>' : '<div class="cb hint">[diagram]</div>'; return '<div class="cb view">' + viewHtml(Object.assign({ id: 'tmp' }, x)) + '</div>'; }).join(''); }
function paintProtos(host, list) { const boxes = host.querySelectorAll('.drawbox[data-proto]'); let k = 0; for (const x of list) if (x.type === 'ink' && x.ink) { const bx = boxes[k++]; if (bx) Ink.paint(bx, x.ink); } }
// several blocks after `afterId` as one undoable step
function insertBlocksAfter(afterId, list, label) {
  const made = []; let after = afterId; list = joinSpecs(list);
  for (const x of list) { const tp = x.type === 'box' ? 'box:' + x.kind : x.type; const nb = newBlock(tp, Object.assign({}, x)); delete nb.bbox; delete nb.crop; delete nb.cap; if (nb.type === 'ink') { nb.ink = Object.assign(nb.ink || {}, x.cap ? { cap: x.cap } : {}); } nb.pos = posAfter(after); state.blocks.set(nb.id, nb); sortOrder(); Store.saveBlock(state.docId, nb, 0); made.push(nb.id); after = nb.id; }
  const before = {}; made.forEach(id => before[id] = null); record(label || 'add', before, made); renderAll(); return made;
}
async function blobOfBlock(b) { return b.type === 'ink' || b.type === 'page' ? await Ink.png(Ink.data(b), 1.4) : await (await fetch(imgSrc(b.img))).blob(); }
async function cropBlob(blob, bb) {
  const bmp = await createImageBitmap(blob); const W = bmp.width, H = bmp.height;
  const x0 = Math.max(0, Math.min(1, bb[0])) * W, y0 = Math.max(0, Math.min(1, bb[1])) * H, x1 = Math.max(0, Math.min(1, bb[2])) * W, y1 = Math.max(0, Math.min(1, bb[3])) * H;
  const c = document.createElement('canvas'); c.width = Math.max(10, x1 - x0); c.height = Math.max(10, y1 - y0); c.getContext('2d').drawImage(bmp, x0, y0, x1 - x0, y1 - y0, 0, 0, c.width, c.height);
  return await new Promise(r => c.toBlob(r, 'image/jpeg', 0.88));
}
// image or sketch block: transcribe | diagram | explain
// handwriting → typed text: by default Claude works like a careful TA — transcribes faithfully, then fixes real mistakes and marks
// every change where it is; "Correct mistakes" off gives a word-for-word transcription (the choice is remembered)
// three ways (user, Nov 13: "clean up my notes and answer my questions and show me how to do the pencil problems", like the
// "organize my handwritten notes into an amazing PDF" chats): 'study' (default) = clean, organized, corrected notes with their questions
// answered and their try-it problems worked; 'fix' = faithful transcription with marked corrections; 'exact' = word for word
function inkMode() { const m = lsGet('nb.inkMode'); return m === 'study' || m === 'fix' || m === 'exact' ? m : (lsGet('nb.inkFix') === '0' ? 'exact' : 'study'); }
function setInkMode(m) { lsSet('nb.inkMode', m); lsSet('nb.inkFix', m === 'exact' ? '0' : '1'); }
function inkFixPref() { return inkMode() !== 'exact'; }
const INK_MODES = [['study', 'Clean up, fix & explain', 'organized study notes: fixes mistakes, fills gaps, answers your questions, works your ✎ problems'], ['fix', 'Type it out, mark fixes', 'keeps your wording; Claude fixes slips and marks each change'], ['exact', 'Word for word', 'exact transcription, no corrections']];
// sample() failures (runtime contract 0.2.96): pictures refused → `images_unavailable` / `image_rejected` (older hosts: `bad_request`);
// codes after which a long run must stop (asking again won't help now); viewer-facing words for each
const noImgErr = e => !!(e && /^(images_unavailable|image_rejected|bad_request)$/.test(e.code));
const SAMPLE_STOP = new Set(['not_granted', 'sampling_disabled', 'not_declared', 'capability_disabled', 'capability_removed', 'session_expired', 'rate_limited', 'prompt_too_large', 'invalid_request', 'transform_error', 'queue_overflow']);
function cvErr(e) {
  const c = e && e.code;
  return c === 'images_unavailable' || c === 'bad_request' ? 'this view can’t send pictures to Claude' : c === 'image_rejected' ? 'Claude couldn’t take the picture (too large or unreadable)'
    : c === 'session_expired' ? 'your session expired — sign in again' : c === 'sampling_disabled' ? 'Claude isn’t available for this account' : c === 'rate_limited' ? 'you’ve hit Claude’s usage limit for now — wait a bit'
    : c === 'refused' ? 'Claude declined this page' : c === 'empty_completion' ? 'Claude’s answer came back empty' : c === 'prompt_too_large' ? 'too much to send at once'
    : c ? sampleErr(e).replace(/\.$/, '').replace(/^(?!Claude)./, x => x.toLowerCase()) : 'Claude’s answer didn’t come back in a usable form';
}
const cap1 = t => t ? t[0].toUpperCase() + t.slice(1) : t;
// the 1–2 blocks just before `id`, as context for typing up a sketch (continuity of notation and of an unfinished derivation)
function prevBlocksText(id, n, incl) { // incl: start with `id` itself (text goes after it)
  const i = state.order.indexOf(id); const out = []; if (i < 0) return '';
  for (let k = incl ? i : i - 1; k >= 0 && out.length < (n || 2); k--) { const p = state.blocks.get(state.order[k]); if (!p || p.type === 'page' || p.type === 'ink' || p.type === 'image') continue; const t = blockPlain(p).trim(); if (t) out.unshift(t.slice(0, 1200)); }
  return out.length ? '\nThe notes just before it (for continuity of notation and of any unfinished sentence or derivation; don\'t repeat them):\n<<<\n' + out.join('\n') + '\n>>>' : '';
}
// the notebook's block types and box kinds (KINDS / TYPES), for typing up handwriting: which one to use for what
const INK_KINDS = 'Lay the notes out with the notebook\'s own block types, in reading order:\n' +
  '- {"type":"h1"} only for the title of a whole lecture or topic; {"type":"h2"} sections; {"type":"h3"} subsections.\n' +
  '- {"type":"p"} ordinary text. Lists live inside its text: "- " bullet lines, "1. " numbered steps, "☐ " to-do lines; indent a sub-item by two spaces.\n' +
  '- {"type":"math"} one displayed equation, or one multi-line derivation with \\begin{aligned}…\\end{aligned}.\n' +
  '- {"type":"table","rows":[[…],[…]]} anything written in rows and columns (first row = headers).\n' +
  '- {"type":"code","lang":"python|c|r|…","text":"…"} program code or pseudocode, verbatim, with its indentation (newlines as \\n).\n' +
  '- {"type":"box","kind":K,"title":"…","text":"…"} for these, with K:\n' +
  '  def = a definition ("Def", "we say … if", a term being introduced with :=); title = the term.\n' +
  '  thm / prop / lem / cor = a theorem / proposition / lemma / corollary, as the student labels it (an unlabelled main result → thm); title = its name, if any.\n' +
  '  claim = a claim stated inside an argument and then justified.\n' +
  '  proof = a proof ("Pf", ending in □ or QED); right after the statement it proves.\n' +
  '  ex = a worked example.\n' +
  '  pencil = "Try it myself": something the student marked to work out themselves (a ✎ / pencil sign, "pencil problem", "try", "exercise", "check this yourself", "do this"); the box holds the task (whether a worked solution follows depends on the rules above).\n' +
  '  prob / sol = a problem (homework, exam, practice question) and its solution.\n' +
  '  rmk = a remark that stands on its own; a short aside about one line belongs in that line\'s text instead.\n' +
  '  intu = intuition, a picture, "why it makes sense".\n' +
  '  motiv = why the next idea is needed.\n' +
  '  warn = a warning or common mistake ("careful", "!!", "don\'t confuse").\n' +
  '  ask = a question the student wrote for the teacher or to look up later ("??", "ask", "why?").\n' +
  '  sum = a summary or recap ("key points", "tl;dr").\n' +
  '  fix = only for explaining a correction (see the correction rules).\n' +
  'Use a box only for what the student wrote as that kind of thing; plain prose stays a "p".';
function inkTranscribeRules(fix, plain) {
  if (fix === 'study') return inkStudyRules(plain);
  if (fix === 'fix') fix = true; else if (fix === 'exact') fix = false;
  const ink = '\nSide notes are part of their notes, not separate items: writing in the margins, in a different colour, in a bubble or joined by an arrow goes into the main text where it belongs — into the sentence, step, list or box its arrow or position points at (as a clause, a sentence right after it, or the box kind that fits it). Never label anything "margin note", "side note", "aside" or "(in the margin)", and never write it as a "> " quote line.';
  if (!fix) return 'Transcribe exactly what is written: keep their wording, order, notation and any mistakes — do not correct, add, complete or solve anything. Unreadable bits: [?].' + ink;
  return 'Work like a careful TA, not just a transcriber:\n' +
    '1. Transcribe faithfully — keep the student\'s wording, order, notation, structure and level of detail.' + ink + '\n' +
    '2. Then check the content. Presume the lecture itself is right: a convention or notation that differs from the one you would use (a different parametrization, sign or normalization convention, index order) is NOT a mistake — at most flag it with ⟦check: …⟧. Wherever something is really wrong — a misread or mis-written symbol, a wrong sign, index, subscript, exponent, bound or constant, an algebra/arithmetic slip, a step that does not follow, or a false statement — write it right there as ⟦fix: what they wrote ⟶ the correct version⟧ (just the changed part; both sides may hold $…$ math). A marker never goes inside $…$: put the whole formula on both sides, e.g. ⟦fix: $\\sum_{i=0}^n x_i$ ⟶ $\\sum_{i=1}^n x_i$⟧' + (plain ? '' : ', and for a displayed equation use a "p" block holding ⟦fix: $$…$$ ⟶ $$…$$⟧') + '.' +
    (plain ? ' If a correction needs a reason, add one short line "Note: …" right after it.' : ' If a correction needs a reason, put right after that block a {"type":"box","kind":"fix","title":"Correction","text":"…"} box (one or two sentences: what was wrong and why).') + '\n' +
    '3. Fill in a skipped step only when the argument is wrong or can\'t be followed without it; write it as ⟦added: the step⟧.\n' +
    '4. Don\'t touch correct work, wording or notation, and don\'t add new material. If you can\'t tell a slip from hard-to-read handwriting, keep their version and put ⟦check: what is unclear⟧ right after it. Unreadable bits: [?].';
}
function inkStudyRules(plain) {
  // the style of the handout user liked (a lecture-notes handout organized from handwriting): the main text is already correct;
  // red Correction boxes say what the notes had wrong; blue boxes answer the questions the student wrote; green Pencil-problem boxes hold the task + worked solution
  const box = (k, t) => plain ? 'a paragraph starting "' + t + '"' : 'a {"type":"box","kind":"' + k + '"} box';
  return 'Make these into the clean, well-organized study handout the student would want to learn and revise from — NOT a word-for-word transcription. Work like an excellent TA rewriting a student\'s lecture notes into polished notes:\n' +
    '1. Organize and clean up. Keep all of their content and the lecture\'s notation and order of ideas, but write it as clear, complete sentences and well-structured blocks: proper headings, each definition/theorem/proof/example in its own box of the right kind, derivations as aligned math with one step per line, short bold lead-ins ("*Weibull:* …") for named examples. Turn their abbreviations, arrows and fragments ("⇒", "s.t.", "wts", half-finished lines) into readable statements. Never write the words "margin note", "side note" or "(in the margin)" in the main text.\n' +
    '   Their margin notes and side remarks (in the margins, another colour, bubbles, joined by arrows) go where they belong, in whichever way fits each one best:\n' +
    '   (a) it adds to the content (an extra condition, a step, a reminder) → weave it into the main text at the spot it points to;\n' +
    '   (b) it is a question or doubt → answer it in a box right there (see 4);\n' +
    '   (c) it is a small aside about one specific line → attach it to that block as a margin comment by adding to the block a field "notes":[{"on":"the few words of the block it refers to","note":"what the student wrote, cleaned up","answer":"your short reply (verdict first, ≤3 sentences) or \"\" if none is needed"}].\n' +
    '2. Fix it. Presume the lecture is right (a different convention is not a mistake). The main text must always be CORRECT: write the right statement there. For each real mathematical mistake in their notes (misread or wrong symbol, sign, index, bound or constant; algebra slip; a step that does not follow; a false or incomplete statement or definition, e.g. a missing hypothesis), put right after that block ' + (plain ? 'a paragraph starting "Correction."' : 'a {"type":"box","kind":"fix","title":"","text":"The notes wrote … . The correct statement is … , because … ."} box') + ' — one or two sentences saying what the notes had, what is right, and why (a counterexample when it helps). No correction boxes for wording or layout.\n' +
    '3. Fill gaps. Where a step is skipped, a proof is only sketched, or a statement is left unfinished, complete it in the main text (short, in the lecture\'s style).\n' +
    '4. Answer their questions. Every question the student wrote ("?", "??", "why?", "how?", "check …", a circled doubt) and every still-open question in the comment threads below: put ' + box('ask', 'Your question') + (plain ? '' : ' titled "Your question"') + ' right where it arose, whose text quotes their question briefly in quotes and then answers it directly and correctly — verdict or rule first, then the few steps that show it, in the notes\' notation.\n' +
    '5. Work their pencil problems. For every problem the student marked to do themselves (✎ / pencil sign, "pencil problem", "try", "exercise", "show that", "check this yourself"), write ONE ' + (plain ? 'paragraph starting "Pencil problem:"' : '{"type":"box","kind":"pencil"} box') + ' whose title is the task, stated precisely (e.g. "show $1/C \\sim C$"), and whose text is a complete, correct worked solution: the key idea first, then the steps, ending with the result (□ for a proof). Use their own partial attempt if the student started one, fixing it.\n' +
    '6. Don\'t pad: no introductions, no summaries of what you did, no new topics beyond what these notes need. Unreadable bits: [?].';
}
function inkFixCount(blocks) { let n = 0; for (const x of blocks || []) n += ((String((x && x.text) || '') + JSON.stringify((x && x.rows) || '')).match(/\u27E6\s*(?:fix|corrected)\s*:|\[corrected:/gi) || []).length; return n; }
// ✎ on a correction marker: keep Claude's version or go back to what was written (one undo step)
const CFX_RE = /\u27E6\s*(?:fix|corrected|added|add|check)\s*:[^\u27E7]*\u27E7|_\[(?:corrected|added|check)\b[\s\S]*?\]_/gi;
document.addEventListener('click', e => {
  const mk = e.target.closest && e.target.closest('.cfx .cfm'); if (!mk) return;
  const cf = mk.closest('.cfx'), blk = cf.closest('.blk[id^="b-"]'); if (!blk) return;
  const id = blk.id.slice(2), b = state.blocks.get(id); if (!b || typeof b.text !== 'string' || (state.editing === id)) return;
  e.preventDefault(); e.stopPropagation();
  const els = [...blk.querySelectorAll('.cfx')], toks = [...b.text.matchAll(CFX_RE)], k = els.indexOf(cf);
  if (toks.length !== els.length || !toks[k]) { toast('Edit the block to change this marker'); return; }
  const tk = toks[k], node = C.parseInline(tk[0])[0] || {};
  const put = (rep, label) => { change(label, [id], () => { b.text = b.text.slice(0, tk.index) + rep + b.text.slice(tk.index + tk[0].length); b.text = b.text.replace(/ {2,}/g, ' '); Store.saveBlock(state.docId, b, 0); }); const sl = blk.querySelector('.slot'); if (sl) { sl.dataset.sig = ''; sl.innerHTML = ''; } renderBlock(b); };
  const items = [];
  if (node.k === 'fix' && !node.legacy) { items.push({ html: '✓ Keep the correction', fn: () => put(node.nsrc || '', 'keep correction') }); if (node.old) items.push({ html: '↶ Use what I wrote<small>' + inlineHtml(node.old) + '</small>', fn: () => put(node.old, 'revert correction') }); }
  else if (node.k === 'add' && !node.legacy) { items.push({ html: '✓ Keep the added step', fn: () => put(node.nsrc || '', 'keep added step') }); items.push({ html: '✕ Remove it', fn: () => put('', 'remove added step') }); }
  else items.push({ html: '✓ Done — remove the marker', fn: () => put('', 'remove marker') });
  openMenu(mk, items);
}, true);
async function photoAI(id, mode) { // 'transcribe' or 'diagram'
  const b = state.blocks.get(id); if (!b) return;
  const sample = await getSample(); if (!sample) { toast('Asking Claude isn’t available in this view.'); return; }
  let blob; try { blob = await blobOfBlock(b); } catch (e) { toast('Couldn’t read the image'); return; }
  const el = $('b-' + id); const slot = el.querySelector('.aislot');
  const title = { transcribe: 'Typed version', diagram: 'Clean diagram' }[mode];
  slot.innerHTML = '<div class="ai"><div class="aih">✦ ' + title + '<span class="grow"></span><button class="lnk muted" data-ai="close">Close</button></div><div class="aib"><span class="ph">' + (mode === 'diagram' ? 'Redrawing it…' : 'Reading it…') + '</span></div></div>';
  const body = slot.querySelector('.aib'); const m = state.docs.get(state.docId) || {};
  const ctx = 'Course: ' + (m.course || 'math/statistics') + '. Notes: ' + (m.title || '') + '.\n' + blockContext(b) + (mode === 'transcribe' ? prevBlocksText(id, 2) : '');
  const P = {
    transcribe: 'Turn this ' + (b.type === 'image' ? 'photo of a whiteboard / notes' : 'handwritten sketch') + ' into a student\'s typed lecture notes. Put math in $...$ (LaTeX). For a drawing or graph include {"type":"diagram","bbox":[x0,y0,x1,y1]} with the region as fractions of the image (0–1) and a short "caption".\n' + inkTranscribeRules(inkMode()) + '\n' + ctx + '\n\n' + INK_KINDS + '\n' + BLOCK_SCHEMA + '\nReply with only JSON: {"blocks":[…]}',
    diagram: 'Redraw the diagram in this image as a clean, simple vector diagram for a student\'s notes (boxes, circles, arrows, labels, axes/curves). Keep the meaning and layout; drop smudges and stray marks.\n' + ctx + '\n\n' + DIAGRAM_SCHEMA + '\nReply with only JSON: {"type":"diagram","height":H,"caption":"one short caption","shapes":[…]}'
  };
  let out = null;
  try {
    const r = await sample(P[mode], mode === 'transcribe' ? aiModelOpts(aiModelPref(), { images: [blob] }) : { modelTier: 'default', images: [blob] });
    if (mode === 'diagram') { const d = parseJSONReply(r.text); out = normBlocks([Object.assign({ type: 'diagram' }, d)], b.aside ? { aside: { t: now(), by: 'claude' } } : {}); }
    else { out = normBlocks(parseJSONReply(r.text).blocks, b.aside ? { aside: { t: now() } } : {}); for (const x of out) if (x.type === 'ink' && x.bbox) { if (b.type === 'image') { try { const cb = await cropBlob(blob, x.bbox); x.crop = URL.createObjectURL(cb); x._blob = cb; } catch (e) {} } else x.ink = cropInk(Ink.data(b), x.bbox); } }
    if (!out.length) throw { code: 'empty' }; body.innerHTML = protoHtml(out); paintProtos(body, out); const nfix = mode === 'transcribe' ? inkFixCount(out) : 0; if (nfix) body.insertAdjacentHTML('afterbegin', '<p class="hint">' + nfix + ' correction' + (nfix > 1 ? 's' : '') + ', each marked ✎. Click one to keep it or go back to what you wrote.</p>');
  } catch (e) { body.textContent = e && e.code && e.code !== 'empty' ? cap1(cvErr(e)) + '.' : 'Claude’s answer didn’t come back in a usable form — try again.'; return; }
  const row = document.createElement('div'); row.className = 'row';
  row.innerHTML = '<button class="btn go" data-ai="ins">Insert below' + (b.aside ? ' (as aside)' : '') + '</button>' + (mode === 'transcribe' ? '<button class="btn" data-ai="copy">Copy text</button>' : '');
  slot.querySelector('.ai').appendChild(row);
  slot.onclick = async (ev) => {
    const a = ev.target.closest('[data-ai]'); if (!a) return;
    if (a.dataset.ai === 'close') { slot.innerHTML = ''; return; }
    if (a.dataset.ai === 'copy') { copyText(out.map(x => x.text || '').join('\n\n'), 'Copied'); return; }
    if (a.dataset.ai === 'ins') {
      a.disabled = true; if (state.editing) stopEdit();
      const list = [];
      for (const x of out) { if (x.type === 'ink' && !x.ink && x._blob) { try { const st = await storeImage(x._blob); list.push({ type: 'image', img: Object.assign({ w: 60, cap: x.cap || '' }, st, { orig: st.asset || null }), aside: x.aside }); } catch (e) {} continue; } if (x.type === 'ink' && !x.ink) continue; list.push(x); }
      insertBlocksAfter(id, list, mode === 'diagram' ? 'add diagram' : 'add typed version'); slot.innerHTML = ''; toast(mode === 'diagram' ? 'Added the clean diagram below — click it to edit shapes and labels' : 'Added the typed version below', 'Undo', undo);
    }
  };
}
// highlight part of the notes → add a whiteboard photo → Claude writes an aside with only what the board adds
function photoTarget() {
  let quote = '', ids = []; const sel = window.getSelection();
  const f = state.field && document.body.contains(state.field) ? state.field : null;
  if (state.editing) { ids = [state.editing]; if (f && (RT.is(f) || f.tagName === 'TEXTAREA') && f.selectionEnd > f.selectionStart) quote = f.value.slice(f.selectionStart, f.selectionEnd); }
  else if (sel && !sel.isCollapsed) { const n = sel.anchorNode && (sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement); const blk = n && n.closest('.blk'); if (blk) { ids = [blk.dataset.id]; quote = selSource(sel.getRangeAt(0)); } }
  if (!ids.length && state.sel.size) ids = selIds();
  if (!quote) { const hl = []; for (const id of ids) { const b = state.blocks.get(id); if (b) { for (const n of C.collectInline((b.text || '') + '\n' + (b.title || ''), 'hl')) hl.push(C.inlText(n.v)); if (b.type === 'code') for (const m of codeMarks(b.text, b.hls)) hl.push(b.text.slice(m[0], m[1])); } } if (hl.length) quote = hl.join(' … '); }
  return { ids, quote: quote.trim() };
}
function photoAside(target) {
  target = target || photoTarget();
  if (!target.ids.length) { toast('First highlight the part of your notes the photo is about (or click its block), then add the photo'); return; }
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*'; inp.multiple = true;
  inp.onchange = () => { const files = [...inp.files].filter(x => x.type.startsWith('image/')); if (files.length) photoAsideRun(target, files); };
  inp.click();
}
async function photoAsideRun(target, files) {
  if (state.editing) stopEdit();
  const sample = await getSample();
  const blocks = target.ids.map(id => state.blocks.get(id)).filter(Boolean); const lastId = target.ids[target.ids.length - 1];
  const urls = files.map(f => URL.createObjectURL(f));
  const m = modal('<div class="pa"><div style="display:flex;align-items:center;gap:8px;margin-bottom:8px"><b>Whiteboard → aside</b><span class="hint">' + (target.quote ? 'about “' + esc(target.quote.slice(0, 90)) + (target.quote.length > 90 ? '…' : '') + '”' : 'about ' + esc(blocks.map(b => (state.nums[b.id] || {}).label || 'this block').join(', '))) + '</span></div>' +
    '<div class="cmp"><div><h4>Photo' + (files.length > 1 ? 's' : '') + '</h4>' + urls.map(u => '<img src="' + u + '" class="pathumb">').join('') + '</div><div><h4>What the board adds</h4><div class="after ph">' + (sample ? 'Claude is reading the board and comparing it with your notes…' : 'Claude isn’t available here — the photo will be added as an aside on its own.') + '</div></div></div>' +
    '<div style="display:flex;gap:8px;align-items:center;justify-content:flex-end;margin-top:10px"><label class="hint" style="margin-right:auto"><input type="checkbox" data-x="keep" checked> keep the photo in the aside</label><button class="btn" data-x="cancel">Cancel</button><button class="btn go" data-x="ok"' + (sample ? ' disabled' : '') + '>Add aside</button></div></div>');
  const stored = Promise.all(files.map(async f => { const bl = await normalizeImage(f); return { bl, st: await storeImage(bl) }; }));
  let out = [];
  if (sample) {
    const docM = state.docs.get(state.docId) || {};
    const notes = blocks.map(b => blockLatex(b, { comments: false, marks: false })).join('\n\n').slice(0, 6000);
    const prompt = 'A student is reviewing their lecture notes for ' + (docM.course || 'a math/statistics course') + ' and worked on a whiteboard (photo' + (files.length > 1 ? 's' : '') + ' attached).\n' +
      (target.quote ? 'The part of the notes they highlighted:\n"' + target.quote.slice(0, 1500) + '"\n\n' : '') + 'The notes around it (LaTeX):\n' + notes + '\n\nOther notes in this lecture, for context:\n' + docContextNear(lastId, 5000) + '\n\n' +
      'Write an ASIDE containing only what the board adds that is NOT already in the highlighted notes — extra derivation steps, a worked example, a picture and what it shows, a correction. Don\'t repeat what the notes already say; keep the student\'s notation; be faithful to the board (don\'t invent steps). If a drawing on the board matters, add one diagram block.\n\n' + BLOCK_SCHEMA + '\n' + DIAGRAM_SCHEMA + '\n\nReply with only JSON: {"summary":"one line: what the board adds","blocks":[…]}. If it adds nothing new, reply {"summary":"Nothing new: …","blocks":[]}.';
    try {
      const blobs = (await stored).map(x => x.bl);
      const r = await sample(prompt, { modelTier: 'default', images: blobs });
      const j = parseJSONReply(r.text); out = normBlocks(j.blocks, {});
      const af = m.querySelector('.after'); af.classList.remove('ph');
      af.innerHTML = '<p class="hint" style="margin:0 0 6px">' + esc(j.summary || '') + '</p>' + protoHtml(out); paintProtos(af, out);
    } catch (e) { const af = m.querySelector('.after'); af.textContent = cap1(cvErr(e)) + ' — you can still add the photo as an aside.'; }
    m.querySelector('[data-x="ok"]').disabled = false;
  }
  m.querySelector('[data-x="ok"]').onclick = async () => {
    const ok = m.querySelector('[data-x="ok"]'); ok.disabled = true; ok.textContent = 'Adding…';
    const keep = m.querySelector('[data-x="keep"]').checked; const t = now(); const list = [];
    if (keep || !out.length) { try { for (const x of await stored) list.push({ type: 'image', img: Object.assign({ w: 55, cap: 'Whiteboard, ' + new Date().toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) }, x.st, { orig: x.st.asset || null }) }); } catch (e) { toast('Couldn’t save the photo'); } }
    for (const x of out) list.push(x);
    list.forEach(x => x.aside = { t, by: 'photo' });
    if (target.quote && list.length) list[0].comments = [{ id: uid('c'), quote: target.quote.slice(0, 160), text: 'Whiteboard work on this', who: 'me', created: t }];
    m.remove(); urls.forEach(u => URL.revokeObjectURL(u));
    if (!list.length) return;
    insertBlocksAfter(lastId, list, 'add whiteboard aside'); toast('Added as an aside — “Main” view hides it; Merge puts it into the notes', 'Undo', undo);
  };
}
function docLinkHtml() {
  const m = state.docs.get(state.docId) || {}; const o = m.typed ? state.docs.get(m.typed) : m.from ? state.docs.get(m.from) : null;
  if (!o || o.trashed) return '';
  return '<button class="lnk doclink" data-golink="' + esc(o.id) + '">↔ ' + (m.typed ? 'Typed version' : 'Handwritten original') + '</button>';
}
document.addEventListener('click', e => { const g = e.target.closest && e.target.closest('[data-golink]'); if (g) openDoc(g.dataset.golink); });
// readable text of a selection in rendered notes: formulas come back as $LaTeX$ instead of KaTeX's duplicate text
function selSource(range) {
  // a selection that starts or ends inside a formula takes the whole formula, so the quote keeps its $tex$ and can be found again
  const kOf = n => { const e = n && (n.nodeType === 1 ? n : n.parentElement); return e && e.closest('.katex'); };
  const k0 = kOf(range.startContainer), k1 = kOf(range.endContainer);
  if (k0 || k1) { range = range.cloneRange(); if (k0) range.setStartBefore(k0); if (k1) range.setEndAfter(k1); }
  const frag = range.cloneContents(); const box = document.createElement('div'); box.appendChild(frag);
  box.querySelectorAll('.katex').forEach(k => { const a = k.querySelector('annotation'); k.replaceWith(document.createTextNode(a ? '$' + a.textContent.trim() + '$' : k.textContent)); });
  box.querySelectorAll('.katex-mathml,button,.drawbox,svg,canvas,script,style').forEach(k => k.remove());
  return box.textContent.replace(/\u200b/g, '').replace(/\s+/g, ' ').trim();
}
// the block a selection is in, and the selection clipped to that block's text (a drag that runs past the end of a block still counts)
function selBlock(sel) {
  if (!sel || sel.isCollapsed || !sel.rangeCount) return null;
  const el = n => n && (n.nodeType === 1 ? n : n.parentElement);
  const r0 = sel.getRangeAt(0);
  let blk = el(r0.startContainer) && el(r0.startContainer).closest('.blk');
  if (!blk || !blk.querySelector('.slot .view')) { const a = el(sel.anchorNode); blk = a && a.closest('.blk'); }
  if (!blk) return null;
  const view = blk.querySelector('.slot .view'); if (!view) return null;
  const body = view.querySelector(':scope > .bx > .bb') || view;
  const br = document.createRange(); br.selectNodeContents(body);
  const r = r0.cloneRange();
  if (r.compareBoundaryPoints(Range.END_TO_START, br) >= 0 || r.compareBoundaryPoints(Range.START_TO_END, br) <= 0) return null; // no overlap with the text
  if (r.compareBoundaryPoints(Range.START_TO_START, br) < 0) r.setStart(br.startContainer, br.startOffset);
  if (r.compareBoundaryPoints(Range.END_TO_END, br) > 0) r.setEnd(br.endContainer, br.endOffset);
  if (r.collapsed) return null;
  return { blk, id: blk.dataset.id, body, range: r };
}
// every block a selection touches (in order), each with the selection clipped to its text and the quoted part
function selBlocks(sel) {
  if (!sel || sel.isCollapsed || !sel.rangeCount) return [];
  const r0 = sel.getRangeAt(0); const out = [];
  for (const blk of document.querySelectorAll('#blocks .blk')) {
    if (!r0.intersectsNode(blk)) continue;
    const view = blk.querySelector('.slot .view'); if (!view) continue;
    const body = view.querySelector(':scope > .bx > .bb') || view;
    const br = document.createRange(); br.selectNodeContents(body);
    if (r0.compareBoundaryPoints(Range.END_TO_START, br) >= 0 || r0.compareBoundaryPoints(Range.START_TO_END, br) <= 0) continue;
    const r = r0.cloneRange();
    if (r.compareBoundaryPoints(Range.START_TO_START, br) < 0) r.setStart(br.startContainer, br.startOffset);
    if (r.compareBoundaryPoints(Range.END_TO_END, br) > 0) r.setEnd(br.endContainer, br.endOffset);
    if (r.collapsed) continue; const q = selSource(r).trim(); if (!q) continue;
    out.push({ blk, id: blk.dataset.id, body, range: r, q });
  }
  return out;
}
// map a selection in the rendered block back to the characters of its source text (so formatting works across math and bold)
function srcSpanOf(b, body, range) { return srcSpanOfText(b.text || '', body, range); }
function srcSpanOfText(src, body, range) {
  src = String(src || ''); const flat = [];
  const walk = a => { for (const n of a) { if (n.t === 'text' || n.t === 'code' || n.t === 'math' || n.t === 'dmath' || n.t === 'ref') flat.push(n); else if (Array.isArray(n.v)) walk(n.v); } };
  for (const bl of C.parseNote(src)) { if (bl.type === 'p') bl.lines.forEach(walk); else bl.items.forEach(walk); }
  const su = [], math = []; let p = 0;
  for (const n of flat) {
    if (n.t === 'ref') { const t = '@[' + n.id + ']', k = src.indexOf(t, p); if (k < 0) return null; su.push([k, k + t.length]); p = k + t.length; continue; }
    if (n.t === 'math' || n.t === 'dmath') {
      const mv = n.src != null ? n.src : n.v; const k = src.indexOf(mv, p); if (k < 0) return null; let s = k, e = k + mv.length, t = s;
      while (t > 0 && src[t - 1] === ' ') t--; if (src[t - 1] === '$') { s = t; while (s > 0 && src[s - 1] === '$') s--; }
      t = e; while (t < src.length && src[t] === ' ') t++; if (src[t] === '$') { e = t; while (e < src.length && src[e] === '$') e++; }
      su.push([s, e]); math.push([s, e]); p = e; continue;
    }
    const v = String(n.v || ''); const k = src.indexOf(v, p);
    if (k >= 0) { for (let i = 0; i < v.length; i++) if (!/\s/.test(v[i])) su.push([k + i, k + i + 1]); p = k + v.length; }
    else for (const c of v) { if (/\s/.test(c)) continue; const j = src.indexOf(c, p); if (j < 0) return null; su.push([j, j + 1]); p = j + 1; }
  }
  const du = [];
  const walkD = n => { for (const ch of n.childNodes) {
    if (ch.nodeType === 3) { const t = ch.nodeValue; for (let i = 0; i < t.length; i++) if (!/\s/.test(t[i]) && t[i] !== '​' && t[i] !== '﻿') du.push({ n: ch, i }); }
    else if (ch.nodeType === 1) { if (ch.classList.contains('katex') || ch.matches('a.ref')) du.push({ n: ch, atom: 1 }); else if (!ch.matches('button,.drawbox,svg,canvas,script,style,.katex-mathml,.secn')) walkD(ch); } } };
  walkD(body);
  if (du.length !== su.length || !du.length) return null;
  const inR = u => u.atom ? range.intersectsNode(u.n) : (range.comparePoint(u.n, u.i) >= 0 && range.comparePoint(u.n, u.i + 1) <= 0);
  let a = -1, z = -1; du.forEach((u, k) => { if (inR(u)) { if (a < 0) a = k; z = k; } });
  if (a < 0) return null;
  let s = su[a][0], e = su[z][1];
  // keep *bold* / _italic_ / `code` / ==highlight== pairs whole, so the new markup nests cleanly
  const masked = src.split(''); for (const [ms, me] of math) for (let i = ms; i < me; i++) masked[i] = ' ';
  const M = masked.join('');
  // ==highlights== the selection touches: take them in whole (a new highlight replaces them; other formats wrap around them)
  const hp = []; { const re = /==(\{[a-z]+\})?/g; let m, open = null; while ((m = re.exec(M))) { if (!open) open = [m.index, m.index + m[0].length, m[1] ? m[1].slice(1, -1) : 'yellow']; else { hp.push([open[0], open[1], m.index, m.index + 2, open[2]]); open = null; } } }
  const touched = () => hp.filter(h => h[0] < e && h[3] > s);
  for (let g = 0; g < 3; g++) for (const mk of ['*', '_', '`']) {
    const cnt = (x, y) => { let c = 0, i = x; while ((i = M.indexOf(mk, i)) >= 0 && i < y) { c++; i += mk.length; } return c; };
    if (cnt(s, e) % 2) { if (cnt(0, s) % 2) { const j = M.lastIndexOf(mk, s - 1); if (j >= 0) s = j; } else { const j = M.indexOf(mk, e); if (j >= 0) e = j + mk.length; } }
  }
  for (const h of touched()) { s = Math.min(s, h[0]); e = Math.max(e, h[3]); }
  return { s, e, hl: touched() };
}
window.__nb = { condenseComments: () => Ask.condenseAll(), texParts: (t) => texParts(t), texPieces: (t) => texPieces(t), partialTex: (k, r) => partialTex(k, r), convertBlocks: (ids, t) => convertBlocks(ids, t), get Ink() { return Ink; }, get Store() { return Store; }, setPts: (s, a) => setPts(s, a), sPts: (s) => sPts(s), stats: NBSTATS, get state() { return state; }, get RT() { return RT; }, get Panel() { return Panel; }, get Books() { return Books; }, get renderCmts() { return renderCmts; }, selSource: (r) => selSource(r), selBlock: (x) => selBlock(x), srcSpanOf: (b, body, r) => srcSpanOf(b, body, r), srcSpanOfText: (s, body, r) => srcSpanOfText(s, body, r), linearOf: (x) => linearOf(x), markAnchors: (el, b) => markAnchors(el, b), exportZip: (o) => exportZip(o) };

// ---------------------------------------------------------------- PDF printout (like OneNote): each page becomes a picture you can write on
function pickPrintout(afterId) {
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'application/pdf,.pdf';
  inp.onchange = () => { const f = inp.files && inp.files[0]; if (f) insertPrintout(f, afterId); };
  inp.click();
}
async function insertPrintout(file, afterId) {
  if (!state.docId) return;
  try { await pdfjsReady(); } catch (e) { toast('The PDF reader didn’t load. Try again in a moment.'); return; }
  if (!Store.assets) { toast('Saving pictures isn’t available here.'); return; }
  if (state.editing) stopEdit();
  let pdf; try { pdf = await pdfjsLib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise; } catch (e) { toast('Couldn’t open that PDF.'); return; }
  const n = pdf.numPages; const MAX = 60;
  if (n > MAX) toast('That PDF has ' + n + ' pages — inserting the first ' + MAX + '.');
  const ink = isInkDoc(); const W = ink ? 850 : 1000; const name = (file.name || 'PDF').replace(/\.pdf$/i, '');
  let after = afterId || (ink ? (ordered().filter(x => x.type === 'page').pop() || {}).id : (state.editing || selIds().pop() || state.order[state.order.length - 1]));
  const made = [];
  for (let i = 1; i <= Math.min(n, MAX); i++) {
    toast('Inserting “' + name + '” — page ' + i + ' of ' + Math.min(n, MAX) + '…');
    try {
      const page = await pdf.getPage(i); const v1 = page.getViewport({ scale: 1 }); const sc = Math.min(2.2, 1500 / v1.width); const vp = page.getViewport({ scale: sc });
      const cv = document.createElement('canvas'); cv.width = Math.round(vp.width); cv.height = Math.round(vp.height);
      const ctx = cv.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height);
      await page.render({ canvasContext: ctx, viewport: vp }).promise;
      const blob = await new Promise(r => cv.toBlob(r, 'image/jpeg', 0.85)); cv.width = 0;
      let text = ''; try { const tc = await page.getTextContent(); text = tc.items.map(it => (it.str || '') + (it.hasEOL ? '\n' : '')).join('').replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim().slice(0, 8000); } catch (e) {}
      const up = await Store.assets.upload(blob, { type: 'image/jpeg' });
      const ph = Math.round(W * v1.height / v1.width); // on screen every page is as wide as the column (the PDF page's shape); Save as PDF uses its real size (pt)
      const data = { ink: { w: W, h: ph, ih: ph, bg: 'plain', img: up.id, src: name + ', p. ' + i, text, pt: [Math.round(v1.width * 100) / 100, Math.round(v1.height * 100) / 100], strokes: [], shapes: [] } };
      const b = newBlock(ink ? 'page' : 'ink', data); b.pos = posAfter(after); if (state.asideMode && !ink) b.aside = { t: now() };
      state.blocks.set(b.id, b); sortOrder(); Store.saveBlock(state.docId, b, 0); made.push(b.id); after = b.id;
      if (i === 1) { renderAll(); const el = $('b-' + b.id); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
    } catch (e) { toast('Stopped at page ' + i + ' (' + ((e && (e.code || e.message)) || 'error') + ').'); break; }
  }
  if (made.length) { record('insert printout', Object.fromEntries(made.map(id => [id, null])), made); renderAll(); toast('Inserted ' + made.length + ' page' + (made.length > 1 ? 's' : '') + ' of “' + name + '” — draw on them with the pen'); }
  try { pdf.destroy(); } catch (e) {}
}
// ---------------------------------------------------------------- export: js/export.js
const {
  parseRange, makePdf, exportInkPdf, inl, blockLatex, TEX_PRE, docLatex, saveFile, exportZip, copyNow, copyText, exportItems
} = window.NBExport({
  // small helpers
  esc, STY_HEX, STY_SZ, clone, lsGet, lsSet, km, frozen,
  // the open note, undo
  KINDS, MARKS, state,
  // messages, menus and dialogs
  toast, tile, modal,
  // the open note: text as shown, numbering
  ordered, computeNums, plain,
  // math
  mathBlockTex,
  // notes and blocks
  rowsOf, codeHtml, imgSrc, viewHidden, stopEdit,
  // drawing
  SHP, shpGeo, HL_COLORS, sPts, BOXY, LINEY, lblHtml, hexRgb, Ink, isInkDoc,
  // import
  get texSigOf() { return texSigOf; }
});

function fmtAgo(s) { const d = (Date.now() - new Date(s).getTime()) / 1000; return d < 60 ? 'just now' : d < 3600 ? Math.round(d / 60) + ' min ago' : d < 86400 ? Math.round(d / 3600) + ' h ago' : fmtDate(s); }
// ---------------------------------------------------------------- import: js/import.js
const {
  texSigOf, texToBlocks, importTex
} = window.NBImport({
  // small helpers
  now, uid, clone,
  // the open note, undo
  KINDS, state, undo,
  // saving
  Store,
  // messages, menus and dialogs
  toast, modal,
  // notes and blocks
  newBlock, openDoc, newTarget, renderSide,
  // Claude
  insertBlocksAfter,
  // drawing
  isInkDoc
});

// several selected blocks → one Problem / Solution / Proof / … box (e.g. after pasting a problem statement)
function combineBlocks(ids, kind) {
  const list = state.order.filter(x => ids.includes(x)).map(id => state.blocks.get(id)).filter(Boolean); if (!list.length) return;
  const parts = list.map(b => b.type === 'math' ? '$ ' + (String(b.text || '').includes('\n') ? '\\begin{aligned}' + String(b.text).split('\n').map(r => r.includes('&') ? r : '&' + r).join(' \\\\ ') + '\\end{aligned}' : b.text) + ' $' : /^h\d$/.test(b.type) ? '*' + (b.text || '') + '*' : b.type === 'box' ? (b.title && list.length > 1 ? '_' + b.title + '._ ' : '') + (b.text || '') : b.type === 'table' ? rowsOf(b).map(r => r.join(' | ')).join('\n') : (b.text || '')).filter(x => String(x).trim());
  const first = list[0]; const rest = list.slice(1).map(b => b.id);
  const title = list.length === 1 && first.type === 'box' ? first.title : (/^h\d$/.test(first.type) && list.length > 1 ? '' : '');
  change('combine into ' + KINDS[kind].label.toLowerCase(), list.map(b => b.id), () => {
    first.type = 'box'; first.kind = kind; first.text = parts.join('\n\n'); if (title) first.title = title; else if (/^h\d$/.test(list[0].type)) delete first.title; first.updated = now(); Store.saveBlock(state.docId, first, 0);
    for (const id of rest) { const b = state.blocks.get(id); if (b && b.comments && b.comments.length) { first.comments = (first.comments || []).concat(b.comments); } state.blocks.delete(id); Store.deleteBlock(state.docId, id); }
    const el = $('b-' + first.id); if (el) el.querySelector('.slot').innerHTML = '';
  });
  sortOrder(); clearSel(); renderAll(); setSel([first.id]); toast('Combined into one ' + KINDS[kind].label, 'Undo', undo);
}
Object.assign(window.__nb || (window.__nb = {}), { texToBlocks, combineBlocks, importTex, docLatex: (o) => docLatex(o) });

// ---------------------------------------------------------------- asides (things added while reviewing)
function toggleAsideMode() { state.asideMode = !state.asideMode; $('paper').classList.toggle('asidemode', state.asideMode); toast(state.asideMode ? 'New blocks are asides until you turn this off' : 'New blocks are part of the notes again', state.asideMode ? 'Turn off' : '', toggleAsideMode); }
function mergeAside(ids) { change('merge into notes', ids, () => { for (const id of ids) { const b = state.blocks.get(id); if (b) { delete b.aside; Store.saveBlock(state.docId, b, 0); } } }); renderAll(); toast('Merged into the main notes', 'Undo', undo); }
function makeAside(ids) { change('make aside', ids, () => { for (const id of ids) { const b = state.blocks.get(id); if (b) { b.aside = { t: now() }; Store.saveBlock(state.docId, b, 0); } } }); renderAll(); }

// ---------------------------------------------------------------- Claude helpers
async function getSample() { try { const s = window.claude && window.claude.use ? await window.claude.use('sample') : null; return s && !window.__web ? withChosenModel(s) : s; } catch (e) { return null; } }
// ---- the Claude model + effort for every request (✦ Claude menu → Claude model…); '' = automatic. A call that names its own
// model (the conversion dialogs' picker) keeps it.
const ALL_MODELS = [['', 'Automatic', 'claude.ai picks for each task'], ['claude-opus-5-5', 'Opus 5.5', 'most capable'], ['claude-sonnet-5-5', 'Sonnet 5.5', 'fast and capable'], ['claude-opus-5', 'Opus 5', ''], ['claude-haiku-5-5', 'Haiku 5.5', 'fastest']];
const ALL_EFFORTS = [['', 'Automatic', 'matched to the task'], ['low', 'Low', 'fastest'], ['medium', 'Medium', ''], ['high', 'High', 'most careful'], ['xhigh', 'Extra high', ''], ['max', 'Max', 'slowest']];
function chosenOpts(o) {
  o = Object.assign({}, o); const m = lsGet('nb.aiModelAll') || '', e = lsGet('nb.aiEffortAll') || '';
  if (m && !o.model) { o.model = m; if (!o.modelTier) o.modelTier = 'default'; }
  if (e && !o.effort) o.effort = e;
  return o;
}
window.__nbChosenOpts = chosenOpts;
function withChosenModel(s) {
  const w = function (input, o) { return s(C.explicitTex(input), chosenOpts(o)); };
  if (typeof s.json === 'function') w.json = (input, o) => s.json(C.explicitTex(input), chosenOpts(o));
  if (typeof s.limits === 'function') w.limits = (...a) => s.limits(...a);
  return w;
}
function chosenModelLabel() { const m = lsGet('nb.aiModelAll') || '', e = lsGet('nb.aiEffortAll') || ''; const ml = (ALL_MODELS.find(x => x[0] === m) || ALL_MODELS[0])[1], el = (ALL_EFFORTS.find(x => x[0] === e) || ALL_EFFORTS[0])[1]; return m || e ? ml + ' · ' + el + ' effort' : 'Automatic'; }
function openModelChoice() {
  const m = lsGet('nb.aiModelAll') || '', e = lsGet('nb.aiEffortAll') || '';
  const opts = (list, cur) => list.map(([v, l, h]) => '<option value="' + v + '"' + (v === cur ? ' selected' : '') + '>' + l + (h ? ' — ' + h : '') + '</option>').join('');
  const d = modal('<div style="width:min(420px,calc(100vw - 48px));font:13px var(--f-ui)"><b>✦ Claude model</b>' +
    '<label style="display:block;margin:6px 0">Model<select data-mc="model" style="display:block;width:100%;margin-top:3px">' + opts(ALL_MODELS, m) + '</select></label>' +
    '<label style="display:block;margin:6px 0">Effort <select data-mc="effort" style="display:block;width:100%;margin-top:3px">' + opts(ALL_EFFORTS, e) + '</select></label>' +
    '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px"><button class="btn" data-mc="cancel">Cancel</button><button class="btn go" data-mc="save">Save</button></div></div>');
  d.addEventListener('click', ev => { const b = ev.target.closest('[data-mc]'); if (!b || b.tagName === 'SELECT') return;
    if (b.dataset.mc === 'save') { lsSet('nb.aiModelAll', d.querySelector('[data-mc="model"]').value); lsSet('nb.aiEffortAll', d.querySelector('[data-mc="effort"]').value); toast('Claude: ' + chosenModelLabel()); }
    if (b.dataset.mc === 'save' || b.dataset.mc === 'cancel') d.remove(); });
}
// ---- which Claude model does the heavy jobs (converting handwriting / PDFs into notes). user, Nov 12: "default to Opus 5.5 high"
const AI_MODELS = (window.__web && window.__web.aiModels && window.__web.aiModels()) || [['claude-opus-5-5', 'Opus 5.5'], ['claude-sonnet-5-5', 'Sonnet 5.5'], ['claude-opus-5', 'Opus 5'], ['', 'Automatic (best available)']];
const AI_EFFORTS = [['high', 'High'], ['medium', 'Medium'], ['low', 'Low']];
function aiModelPref() { return { model: lsGet('nb.aiModel') ?? 'claude-opus-5-5', effort: lsGet('nb.aiEffort') || 'high' }; }
// options for a sample() call that should use the chosen model; falls back to the most capable tier if the model can't answer
function aiModelOpts(pref, extra) { pref = pref || aiModelPref(); const o = { modelTier: 'complex', effort: pref.effort || 'high' }; if (pref.model) o.model = pref.model; return Object.assign(o, extra || {}); }
// two <select>s (model + effort) for a dialog; read them back with aiModelRead(root)
function aiModelPicker() { const p = aiModelPref(); return '<span class="aimodel" style="display:inline-flex;gap:6px;align-items:center;font:12.5px var(--f-ui)"><label>Model <select data-aim="model">' + AI_MODELS.map(([v, l]) => '<option value="' + v + '"' + (v === p.model ? ' selected' : '') + '>' + l + '</option>').join('') + '</select></label><label>Effort <select data-aim="effort">' + AI_EFFORTS.map(([v, l]) => '<option value="' + v + '"' + (v === p.effort ? ' selected' : '') + '>' + l + '</option>').join('') + '</select></label></span>'; }
function aiModelRead(root) { const m = root && root.querySelector('[data-aim="model"]'), e = root && root.querySelector('[data-aim="effort"]'); const pref = { model: m ? m.value : aiModelPref().model, effort: e ? e.value : aiModelPref().effort }; lsSet('nb.aiModel', pref.model); lsSet('nb.aiEffort', pref.effort); return pref; }
function sampleErr(e) { if (e && e.webMsg) return e.webMsg; return e && e.code === 'not_granted' ? 'Claude wasn’t allowed to answer in this view.' : e && e.code === 'rate_limited' ? 'Too many requests — try again in a moment.' : 'Couldn’t reach Claude.'; }
function blockPlain(b) {
  if (!b) return '';
  const n = state.nums[b.id] || {};
  if (b.type === 'table') return rowsOf(b).map(r => '| ' + r.join(' | ') + ' |').join('\n');
  if (b.type === 'box') { const K = KINDS[b.kind] || {}; const lab = (K.num || K.own) && n.label ? n.label : (K.label || n.label || ''); /* unnumbered labels already end in "(title)" — don't repeat it */ return lab + (b.title ? ' (' + b.title + ')' : '') + ': ' + (b.text || ''); }
  if (b.type === 'math') return 'Equation ' + (n.label || '') + ': ' + mathBlockTex(b.text);
  if (b.type === 'ink' && !(b.ink && b.ink.img)) return '[drawing' + (b.ink && b.ink.cap ? ': ' + b.ink.cap : '') + ((b.ink && b.ink.shapes || []).filter(x => x.txt).length ? ' — labels: ' + b.ink.shapes.filter(x => x.txt).map(x => x.txt).join('; ') : '') + ']';
  if (b.ink && b.ink.img) return '[printed page' + (b.ink.src ? ' ' + b.ink.src : '') + ']' + (b.ink.text ? ':\n' + b.ink.text.slice(0, 1500) : '');
  if (b.type === 'page') return '[handwritten page]';
  if (b.type === 'image') return '[image' + (b.img && b.img.cap ? ': ' + b.img.cap : '') + ']';
  return b.text || '';
}
// context centred on a block (Nov 12 testing: docContext only sent the TOP of long notes, so Claude missed the part being asked about).
// Outline of every heading/result, then the blocks nearest `focusId`, growing outward until the budget is used. Skips Claude summaries/outlines.
function docContextNear(focusId, maxChars) {
  maxChars = maxChars || 12000; const m = state.docs.get(state.docId) || {};
  const all = ordered().filter(b => !(b.type === 'box' && (b.kind === 'sum' || b.kind === 'outline')));
  const txt = b => { const t = blockPlain(b).replace(/@\[([^\]]+)\]/g, (x, id) => (state.nums[id] || {}).label || 'ref'); return t.trim() ? (b.aside ? '[aside] ' : '') + t : ''; };
  const full = all.map(txt); const total = full.reduce((a, t) => a + t.length + 1, 0);
  let head = 'Course: ' + (m.course || 'unknown') + '\nNotes title: ' + (m.title || 'untitled') + '\n\n';
  if (total <= maxChars) return head + full.filter(Boolean).join('\n') + '\n';
  const outline = all.map((b, i) => (/^h[123]$/.test(b.type) || (b.type === 'box' && (state.nums[b.id] || {}).label)) ? '- ' + full[i].split('\n')[0].slice(0, 120) : '').filter(Boolean).join('\n');
  head += 'Outline of the whole notes:\n' + outline.slice(0, Math.floor(maxChars / 4)) + '\n\nThe part of the notes around the question:\n';
  let k = Math.max(0, all.findIndex(b => b.id === focusId)); let lo = k, hi = k, used = head.length + full[k].length;
  while (true) { let grew = false; if (lo > 0 && used + full[lo - 1].length < maxChars) { lo--; used += full[lo].length + 1; grew = true; } if (hi < all.length - 1 && used + full[hi + 1].length < maxChars) { hi++; used += full[hi].length + 1; grew = true; } if (!grew) break; }
  return head + (lo > 0 ? '…\n' : '') + full.slice(lo, hi + 1).filter(Boolean).join('\n') + (hi < all.length - 1 ? '\n…' : '') + '\n';
}
function docContext(maxChars) {
  const m = state.docs.get(state.docId) || {}; let s = 'Course: ' + (m.course || 'unknown') + '\nNotes title: ' + (m.title || 'untitled') + '\n\n';
  for (const b of ordered()) { const t = blockPlain(b).replace(/@\[([^\]]+)\]/g, (x, id) => (state.nums[id] || {}).label || 'ref'); if (t.trim()) s += (b.aside ? '[aside] ' : '') + t + '\n'; if (s.length > (maxChars || 12000)) { s += '…(truncated)\n'; break; } }
  return s;
}
function blockContext(b) {
  const lines = []; const i = state.order.indexOf(b.id);
  for (let k = i - 1; k >= 0; k--) { const p = state.blocks.get(state.order[k]); if (/^h[12]$/.test(p.type)) { lines.push('Section: ' + plain(p.text)); break; } }
  for (const r of refsIn(b).map(x => state.blocks.get(x)).filter(Boolean)) lines.push('Referenced ' + ((state.nums[r.id] || {}).label || '') + ': ' + blockLatex(r, {}).slice(0, 900));
  return lines.join('\n');
}
// context sent to Claude: no LaTeX anchors, margin marks or highlight markup (noise that also confuses the notation)
function ctxClean(t) { return String(t || '').replace(/\\phantomsection/g, '').replace(/\\label\{[^{}]*\}/g, '').replace(/\\marginpar\{(?:[^{}]|\{[^{}]*\})*\}/g, '').replace(/\\hlc(?:\[[a-z]+\])?\{/g, '{').replace(/(^|[\s(\[{"'“*_,;:])==(?:\{[a-z]+\})?(?=[^\s=])((?:(?!==)[\s\S]){0,3000}?[^\s=])==(?!=)/g, '$1$2').replace(/(^|[\s(\[{"'“*_,;:])==(?:\{[a-z]+\})?(?=[^\s=])/g, '$1').replace(/([^\s=!<>])==(?=[\s.,;:)\]]|$)/gm, '$1'); }
// a chat answer → note blocks: displayed equations become math blocks, the rest text (lists stay "- " lines)
function chatBlocks(text, extra) {
  const out = []; let cur = []; const flush = () => { const t = cur.join('\n').replace(/^\s+|\s+$/g, ''); if (t) out.push(Object.assign({ type: 'p', text: autoLink(t) }, extra || {})); cur = []; };
  for (const line of String(typeof normClaude === 'function' ? normClaude(text || '') : text || '').split('\n')) { const m = line.trim().match(/^(?:\$\$([\s\S]+)\$\$|\\\[([\s\S]+)\\\]|\$ ([^$]+) \$)$/);
    if (m) { flush(); out.push(Object.assign({ type: 'math', text: (m[1] || m[2] || m[3]).trim() }, extra || {})); } else cur.push(line); }
  flush(); return out;
}
// the block as Claude should read it: its own text only — no comment threads, margin marks or LaTeX anchors (Nov 12 testing: every thread was sent along)
function aiSrc(b) { return b ? blockLatex(b, { comments: false, marks: false }).replace(/\\phantomsection/g, '').replace(/\\label\{[^}]*\}/g, '').replace(/\\marginpar\{[^{}]*(?:\{[^{}]*\}[^{}]*)*\}/g, '').trim() : ''; }
// a proof box, or a paragraph that starts "*Proof.*" / "*Why …*"
function isProofBlock(b) { return !!b && ((b.type === 'box' && (b.kind === 'proof' || b.kind === 'sol')) || (b.type === 'p' && /^\s*[*_]+\s*(Proof|Why)\b/i.test(b.text || ''))); }
function printoutContext(b) {
  const ink = b.ink || {}; const out = [];
  if (ink.text) out.push('Text of this page (extracted from the PDF):\n"""\n' + ink.text.slice(0, 4000) + '\n"""');
  if (ink.src) {
    const base = ink.src.replace(/, p\. \d+$/, ''); const pages = ordered().filter(x => x.ink && x.ink.src && x.ink.src.replace(/, p\. \d+$/, '') === base);
    const i = pages.indexOf(b); const title = x => (x.ink.text || '').split('\n').map(t => t.trim()).find(t => t.length > 2) || '';
    const near = []; for (const j of [i - 2, i - 1, i + 1, i + 2]) { const x = pages[j]; if (x && title(x)) near.push((j < i ? 'earlier' : 'later') + ' page ' + x.ink.src.replace(/^.*, p\. /, 'p. ') + ': ' + title(x).slice(0, 120)); }
    if (near.length) out.push('Neighbouring pages of "' + base + '" (first line of each): ' + near.join(' | '));
  }
  return out.join('\n');
}
// every written answer comes from js/ask.js: one style, one way to gather the context, one way to show it
const Ask = window.NBAsk({ redrawCmts: () => { if (!state.docId) return; for (const b of ordered()) inlineCmts(b); renderCmts(); }, peekCmt: cid => { const c = shownCmt(cid); if (c && c.closest('#blocks,#cmts')) peekCmt(c); }, eqToText, showMath, markMath, state, Store, esc, uid, now, toast, plain, textHtml, claudeHtml, inlineHtml, normClaude, openMathCut, repErr, repList, repOf, fmtShort, fmtDate, fromColor, fromName, getSample, docContextNear, blockContext, blockPlain, aiSrc, ctxClean, printoutContext, regionImages, blobOfBlock, isProofBlock,
  pending: pendingReps, drafts: cmtDrafts, cmtCardM, keepFocus, refreshCmtCards, layoutCmts, paintCmtHl, fitCmtUI, selectCmt, remarkSpan, setCmtsHidden, ordered, selIds, selBlocks, insertAfter, undo, jumpTo, closePops, keyName: k => (isMac ? '⌘' : 'Ctrl+') + k, hideBubbles: () => { SelBub.hide(); HlBub.hide(); },
  get Panel() { return Panel; }, get Books() { return Books; } });
const FMT = Ask.FMT;
// a question, doubt or possible error marked in the notes: asked about in a thread beside it
function askMark(b, mi) {
  const inline = mi.dataset.inline === '1', kind = inline ? 'ask' : mi.dataset.mk, note = (markState(b, mi).note || '').trim(); $('side').classList.remove('open'); jumpTo(b.id);
  Ask.ask({ bid: b.id, quote: mi.dataset.q || '' }, note, kind === 'ask' ? 'answer' : 'verify');
}
function convertToText(id) { return photoAI(id, 'transcribe'); }

// ---------------------------------------------------------------- clean up (keeps a raw copy), summarize, versions
const TEXTY = new Set(['p', 'h1', 'h2', 'h3', 'math', 'box', 'table']);
async function cleanUp(ids) {
  if (state.editing) stopEdit();
  const sample = await getSample(); if (!sample) { toast('Asking Claude isn’t available in this view.'); return; }
  const blocks = ids.map(id => state.blocks.get(id)).filter(b => b && TEXTY.has(b.type));
  if (!blocks.length) { toast('Nothing to clean up here — select text blocks'); return; }
  const payload = blocks.map(b => ({ id: b.id, type: b.type, kind: b.kind, title: b.title, text: b.text, rows: b.type === 'table' ? rowsOf(b) : undefined, aside: b.aside ? true : undefined }));
  const json = JSON.stringify(payload);
  if (json.length > 30000) { toast('That’s a lot at once — select one section (a heading and what follows) and try again'); return; }
  const m = modal('<div style="display:flex;align-items:center;gap:8px;margin-bottom:8px"><b>✦ Clean up</b><span class="hint">Claude is tidying ' + blocks.length + ' block' + (blocks.length > 1 ? 's' : '') + '…</span></div><div class="cmp"><div><h4>Before</h4>' + blocks.map(b => '<div class="cb view">' + viewHtml(b) + '</div>').join('') + '</div><div><h4>After</h4><div class="after ph">Working…</div></div></div><div style="display:flex;gap:6px;justify-content:flex-end;margin-top:10px"><span class="hint" style="margin-right:auto">Accepting saves your raw version first (Claude ▸ Version history), and ⌘Z undoes it.</span><button class="btn" data-x="cancel">Cancel</button><button class="btn go" data-x="ok" disabled>Use cleaned version</button></div>');
  const docM = state.docs.get(state.docId) || {};
  const prompt = 'You clean up a student\'s rough lecture notes for ' + (docM.course || 'a math/statistics course') + ' ("' + (docM.title || '') + '"). The notes are blocks in a forgiving syntax: plain text with math either written in words ("sum from i=1 to n of x_i", "x geq 0") or inside $...$ (LaTeX), lists as "- " lines, *bold*, _italic_, ==highlight==, ??question?? markers, and references like @[id] to other blocks. Shorthand like "b/c" (because), "w/" (with), "w/o" (without) and "b/w" (between) is English, not math: keep it as text, never as a fraction.\n\n' +
    'Clean them up: fix typos and garbled math (put math in $...$ with correct LaTeX), keep ordinary paragraphs together in one p block (blank line between paragraphs; start a new block only for headings, boxes, numbered equations, tables), turn obvious definitions/theorems/proofs/examples into boxes (type "box" with kind def|thm|prop|lem|cor|proof|ex|rmk|intu|motiv|warn|fix|sum and a short title), use type "math" for standalone displayed equations (text = the equation only, LaTeX ok), keep headings (h1/h2/h3) and tables (type "table" with rows). Keep ALL content and the student\'s own wording and meaning — do not add new facts, do not drop anything. Keep every @[id] reference and every ??question?? marker exactly. When an output block corresponds to an input block, reuse its "id"; new blocks have no id. Keep "aside": true on blocks that had it. A block that is already clean must come back unchanged (same id, same text) — never shorten, summarize or merge away content.\n\n' +
    'Input blocks (JSON):\n' + json + '\n\nReply with only a JSON object: {"blocks": [{"id"?, "type", "kind"?, "title"?, "text"?, "rows"?, "aside"?}, ...]}';
  let out = null;
  try {
    const r = await sample(prompt, { modelTier: 'default' });
    const t = r.text.replace(/^```(?:json)?\s*|\s*```$/g, ''); out = JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1)).blocks;
    if (!Array.isArray(out) || !out.length) throw new Error('empty');
  } catch (e) { m.querySelector('.after').textContent = e && e.code ? sampleErr(e) : 'Claude’s answer didn’t come back in a usable form — try again, or select fewer blocks.'; return; }
  const valid = new Set(blocks.map(b => b.id));
  out = out.filter(x => x && x.type).map(x => { const t = ['p', 'h1', 'h2', 'h3', 'math', 'box', 'table'].includes(x.type) ? x.type : 'p'; const o = { type: t, text: x.text || '' }; if (t === 'box') { o.kind = KINDS[x.kind] ? x.kind : 'rmk'; if (x.title) o.title = x.title; } if (t === 'table') o.rows = Array.isArray(x.rows) ? x.rows.map(r => r.map(String)) : [['']]; if (x.id && valid.has(x.id)) o.id = x.id; if (x.aside) o.aside = { t: now() }; return o; });
  computeNums();
  m.querySelector('.after').classList.remove('ph');
  m.querySelector('.after').innerHTML = out.map(x => '<div class="cb view">' + viewHtml(Object.assign({ id: x.id || 'tmp' }, x)) + '</div>').join('');
  const ok = m.querySelector('[data-x="ok"]'); ok.disabled = false;
  // a short answer would silently drop their notes: check before offering it (Nov 12 testing)
  const lenOf = xs => xs.reduce((a, x) => a + plain(x.type === 'table' ? (x.rows || rowsOf(x)).map(r => r.join(' ')).join(' ') : x.text || '').replace(/\s+/g, '').length, 0);
  const inLen = lenOf(blocks), outLen = lenOf(out); const keptIds = new Set(out.filter(x => x.id).map(x => x.id));
  const lostCmts = blocks.filter(b => !keptIds.has(b.id) && (b.comments || []).length);
  const warn = [];
  if (inLen > 40 && outLen < 0.7 * inLen) warn.push('Claude’s version is ' + Math.round(100 - outLen / inLen * 100) + '% shorter than yours — some of your notes may be missing. Compare before using it.');
  if (lostCmts.length) warn.push(lostCmts.length + ' block' + (lostCmts.length > 1 ? 's' : '') + ' with comments would be replaced; their comments will move to the first cleaned block.');
  if (warn.length) { const w = document.createElement('div'); w.className = 'cuwarn'; w.style.cssText = 'margin-top:8px;padding:7px 10px;border:1px solid var(--k-warn);border-radius:8px;color:var(--k-warn);font:13px var(--f-ui)'; w.textContent = '⚠ ' + warn.join(' '); m.querySelector('.cmp').after(w); ok.textContent = 'Use it anyway'; ok.classList.remove('go'); }
  ok.onclick = async () => {
    ok.disabled = true; ok.textContent = 'Saving raw copy…';
    try { await Store.saveVersion(state.docId, 'Raw copy before clean-up', ordered()); } catch (e) { toast('Couldn’t save the raw copy, so nothing was changed'); ok.disabled = false; ok.textContent = 'Use cleaned version'; return; }
    const lo = Math.min(...blocks.map(b => b.pos)), hi = Math.max(...blocks.map(b => b.pos));
    const nextPos = (() => { const i = state.order.indexOf(blocks[blocks.length - 1].id); const nx = state.order.slice(i + 1).map(id => state.blocks.get(id)).find(b => !valid.has(b.id)); return nx ? nx.pos : hi + 1024; })();
    const before = snap(blocks.map(b => b.id)); const touched = [];
    const usedIds = new Set(out.filter(x => x.id).map(x => x.id));
    const carry = []; for (const b of blocks) if (!usedIds.has(b.id)) { carry.push(...(b.comments || [])); state.blocks.delete(b.id); Store.deleteBlock(state.docId, b.id); }
    out.forEach((x, k) => {
      const pos = lo + (Math.min(nextPos, hi + 1024) - lo) * (k / out.length);
      const old = x.id ? state.blocks.get(x.id) : null;
      const nb = old ? Object.assign(old, { type: x.type, kind: x.kind, title: x.title, text: x.text, rows: x.rows, pos, updated: now() }) : newBlock(x.type === 'box' ? 'box:' + x.kind : x.type, Object.assign({}, x, { pos }));
      if (!x.title) delete nb.title; if (x.type !== 'table') delete nb.rows; if (x.type !== 'box') delete nb.kind;
      if (x.aside) nb.aside = x.aside;
      state.blocks.set(nb.id, nb); Store.saveBlock(state.docId, nb, 0); touched.push(nb.id); if (!(nb.id in before)) before[nb.id] = null;
    });
    if (carry.length && touched.length) { const fb = state.blocks.get(touched[0]); fb.comments = (fb.comments || []).concat(carry); Store.saveBlock(state.docId, fb, 0); } // never drop their comment threads
    record('clean up', before, Object.keys(before));
    sortOrder(); renderAll(); m.remove(); clearSel();
    toast('Cleaned up — your raw version is in Version history', 'Undo', undo);
  };
}
async function summarizeDoc() {
  const sample = await getSample(); if (!sample) { toast('Asking Claude isn’t available in this view.'); return; }
  toast('Claude is summarizing…');
  // the WHOLE lecture (Nov 12 testing: only the top was sent), without Claude's own summary/outline or review asides
  const docM = state.docs.get(state.docId) || {};
  const src = ordered().filter(b => !b.aside && !(b.type === 'box' && (b.kind === 'sum' || b.kind === 'outline')) && !(b.type === 'ink' && b.ink && /^Outline map/.test(b.ink.cap || '')));
  const line = (b, cap) => { let t = blockPlain(b).replace(/@\[([^\]]+)\]/g, (x, id) => (state.nums[id] || {}).label || 'ref'); if (cap && t.length > cap) t = t.slice(0, cap) + '…'; return t.trim(); };
  let notes = src.map(b => line(b)).filter(Boolean).join('\n');
  if (notes.length > 40000) notes = src.map(b => line(b, /^h[123]$/.test(b.type) || (b.type === 'box' && RECALL.has(b.kind)) ? 1500 : 400)).filter(Boolean).join('\n').slice(0, 40000); // very long: results in full, the rest shortened
  const old = ordered().find(b => b.type === 'box' && b.kind === 'sum' && /^Lecture summary$/i.test(b.title || ''));
  try {
    const r = await sample('Summarize this lecture for review: list the key definitions and results (by their labels like "Theorem 3" when present), the main idea of each proof in one line, and the 2–3 things most worth remembering. Use the notes\' notation; never add results that are not in the notes. At most 8 bullets and 160 words, "- " bullets, each one a statement they can read on its own.\n\nCourse: ' + (docM.course || 'unknown') + '\nNotes title: ' + (docM.title || 'untitled') + '\n\n' + notes + '\n\n' + FMT, { modelTier: 'default' });
    const text = autoLink(r.text.trim());
    const cur = old && state.blocks.get(old.id);
    if (cur) { change('summary', [cur.id], () => { cur.text = text; cur.updated = now(); Store.saveBlock(state.docId, cur, 0); }); renderAll(); jumpTo(cur.id); toast('Summary updated', 'Undo', undo); return; } // summarize again: replace the old one (undoable)
    const first = state.order[0]; const b = newBlock('box:sum', { title: 'Lecture summary', text });
    b.pos = first ? state.blocks.get(first).pos - 512 : 1024; state.blocks.set(b.id, b); sortOrder(); Store.saveBlock(state.docId, b, 0); record('summary', { [b.id]: null }, [b.id]); renderAll(); jumpTo(b.id);
  } catch (e) { toast(sampleErr(e)); }
}
// ✦ Write a section…: new blocks from the student's request, grounded in the reading pages they have open
async function writeSection() {
  if (!state.docId) { toast('Open a note first'); return; }
  const sel = state.editing || selIds().pop();
  if (state.editing) stopEdit();
  const sample = await getSample(); if (!sample) { toast('Asking Claude isn’t available in this view.'); return; }
  const last = state.order[state.order.length - 1];
  const R = Panel.reader && Panel.reader.pdf ? Panel.reader : null; const np = R ? R.pdf.numPages : 0;
  const m = modal('<div class="pa ws"><div style="display:flex;align-items:center;gap:8px;margin-bottom:6px"><b>✦ Write a section</b></div>' +
    '' +
    '<label class="wsl">What should it cover?<textarea data-x="ask" rows="3" placeholder="e.g. Cholesky and spectral decompositions, using the matrix appendix"></textarea></label>' +
    (R ? '<label class="wsl row"><input type="checkbox" data-x="useR" checked> Base it on <b>' + esc(R.title) + '</b>, pages <input data-x="p0" type="number" min="1" max="' + np + '" value="' + R.page + '"> to <input data-x="p1" type="number" min="1" max="' + np + '" value="' + Math.min(np, R.page + 3) + '"></label>'
       : '<p class="hint wsl">Tip: to base it on the book, open it under Reading first and go to the pages you want (e.g. the appendix) — they’ll be offered here.</p>') +
    '<div class="wsl row">Put it <select data-x="where">' + (sel ? '<option value="after">after the selected block</option>' : '') + '<option value="end">at the end</option></select><label><input type="checkbox" data-x="aside"> as an aside</label></div>' +
    '<div class="after ph" hidden></div>' +
    '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:10px"><button class="btn" data-x="cancel">Cancel</button><button class="btn" data-x="go">Write it</button><button class="btn go" data-x="ok" hidden>Add to notes</button></div></div>', 'wsm');
  const q = k => m.querySelector('[data-x="' + k + '"]'); const af = m.querySelector('.after'); let out = [];
  setTimeout(() => q('ask').focus(), 30);
  q('ask').addEventListener('keydown', e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); q('go').click(); } });
  q('go').onclick = async () => {
    const ask = q('ask').value.trim(); if (!ask) { q('ask').focus(); return; }
    const go = q('go'); go.disabled = true; go.textContent = 'Writing…'; af.hidden = false; af.classList.add('ph'); af.textContent = 'Claude is reading' + (R && q('useR') && q('useR').checked ? ' the pages' : ' your notes') + ' and writing the section…';
    let reading = '', p0 = 0, p1 = 0;
    try {
      if (R && q('useR') && q('useR').checked) {
        p0 = Math.max(1, Math.min(np, +q('p0').value || R.page)); p1 = Math.max(p0, Math.min(np, +q('p1').value || p0, p0 + 14));
        for (let i = p0; i <= p1; i++) { const t = await Panel.pageText(i - 1); reading += '\n[page ' + i + ']\n' + (t.raw || ''); if (reading.length > 30000) break; }
      }
      const dm = state.docs.get(state.docId) || {};
      const bookCtx = !reading && Books.wants(ask) ? await Books.prompt(ask, '') : '';
      const prompt = 'You are writing a new section for a student’s lecture notes (' + (dm.course || 'a math/statistics course') + ', “' + (dm.title || '') + '”).\nThe student asks: "' + ask + '"\n\n' +
        bookCtx + (reading ? 'Base it on these pages of “' + R.title + '” (PDF pages ' + p0 + '–' + p1 + '). Be faithful to the book: keep its notation and statements, cite its section numbers like "(appendix A.10)" when it has them, and don’t invent results it doesn’t contain.\n<<<' + reading.slice(0, 30000) + '\n>>>\n\n' : bookCtx ? '\n\nBe faithful to the reading: keep its notation and statements and cite its section numbers.\n\n' : 'Use standard material at the level of the course.\n\n') +
        'Results already in the notes (cite them by these labels instead of restating them; don’t duplicate any): ' + (ordered().filter(x => x.type === 'box' && RECALL.has(x.kind)).map(x => (state.nums[x.id] || {}).label + (x.title ? ' (' + plain(x.title).slice(0, 50) + ')' : '')).join('; ') || 'none') + '\n\n' +
        'The lecture notes around where it goes (don’t repeat what is already there; you may refer to it in words):\n' + docContextNear(q('where').value === 'after' && sel ? sel : (state.order[state.order.length - 1] || last), 8000) + '\n\n' +
        'Write it the way these notes are written: start with one {"type":"h2"} heading; state definitions and theorems in boxes; give short proofs as "*Proof.* …" paragraphs when they are short; add one small worked example with actual numbers, an intuition box where it helps, and, if natural, one exercise as {"type":"box","kind":"pencil","title":"…","text":"the problem … *Solution.* …"}. A displayed equation inside a text can be its own line written "$ … $". Keep it focused: about 6–14 blocks.\n\n' +
        BLOCK_SCHEMA + ' Box kind "pencil" (an exercise with its solution) is also allowed.\n\nReply with only JSON: {"summary":"one sentence on what you wrote","blocks":[…]}';
      const r = await sample(prompt, { modelTier: 'default' });
      const j = parseJSONReply(r.text); out = normBlocks(j.blocks, {});
      if (!out.length) throw new Error('empty');
      af.classList.remove('ph'); af.innerHTML = '<p class="hint" style="margin:0 0 6px">' + esc(j.summary || '') + '</p>' + protoHtml(out); paintProtos(af, out);
      q('ok').hidden = false; go.textContent = 'Rewrite';
    } catch (e) { af.classList.remove('ph'); af.textContent = e && e.code ? sampleErr(e) : 'Claude’s answer didn’t come back in a usable form — try Write it again.'; go.textContent = 'Write it'; }
    go.disabled = false;
  };
  q('ok').onclick = () => {
    if (!out.length) return; const asAside = q('aside').checked; const t = now();
    const list = out.map(x => Object.assign({}, x, asAside ? { aside: { t, by: 'claude' } } : {}));
    const after = q('where').value === 'after' && sel ? sel : (state.order[state.order.length - 1] || last);
    m.remove(); const made = insertBlocksAfter(after, list, 'write section'); if (made[0]) jumpTo(made[0]);
    toast('Added the section', 'Undo', undo);
  };
}
// a wide, short map: numbered boxes left to right, wrapping to the next row (right to left) so every arrow is short and nothing overlaps
function outlineMap(steps) {
  const n = steps.length, perRow = n <= 4 ? n : Math.ceil(n / 2), rows = Math.ceil(n / perRow);
  const W = 1000, M = 16, GAP = 46, BH = 78, RG = 46; const bw = Math.floor((W - 2 * M - (perRow - 1) * GAP) / perRow);
  const shapes = [];
  steps.forEach((st, i) => {
    const r = Math.floor(i / perRow), c0 = i % perRow, c = r % 2 ? perRow - 1 - c0 : c0;
    let t = String(st.title || st.text || '').split(/(\$[^$]*\$)/).map((x, i) => i % 2 ? x : x.replace(/[*_]/g, '')).join('').trim(); /* keep _ inside $math$ (subscripts) */ if (t.length > 34) t = t.slice(0, 32).replace(/\s+\S*$/, '') + '…';
    shapes.push({ id: 'o' + i, type: 'rect', x: M + c * (bw + GAP), y: M + r * (BH + RG), w: bw, h: BH, text: (i + 1) + '. ' + t, color: '#2F5D8A' });
  });
  for (let i = 0; i + 1 < n; i++) shapes.push({ type: 'arrow', from: 'o' + i, to: 'o' + (i + 1), color: '#2F5D8A' });
  return inkFromDiagram({ height: M * 2 + rows * BH + (rows - 1) * RG, shapes });
}
// ✦ Make outline: a lecture outline (how one idea leads to the next) or a proof outline, as step cards + a box-and-arrow map
async function makeOutline(scopeIds) {
  const sample = await getSample(); if (!sample) { toast('Asking Claude isn’t available in this view.'); return; }
  const all = ordered().filter(b => b.kind !== 'outline' && !(b.type === 'ink' && b.ink && b.ink.cap && /^Outline map/.test(b.ink.cap)));
  const scope = scopeIds && scopeIds.length ? scopeIds.map(id => state.blocks.get(id)).filter(Boolean) : all;
  if (!scope.length) { toast('Nothing to outline yet.'); return; }
  const proof = scope.length <= 3 && scope.some(isProofBlock);
  const lecture = !scopeIds || !scopeIds.length;
  const m = state.docs.get(state.docId) || {};
  let ctx = 'Course: ' + (m.course || 'unknown') + '\nNotes title: ' + (m.title || 'untitled') + '\n\n'; const ids = new Set();
  for (const b of scope) {
    let t = blockPlain(b).replace(/@\[([^\]]+)\]/g, (x, id) => (state.nums[id] || {}).label || 'ref'); if (!t.trim()) continue;
    const lab = (state.nums[b.id] || {}).label || ''; if (t.length > 900) t = t.slice(0, 900) + '…';
    ctx += '[' + b.id + ']' + (lab && /^h|box|math/.test(b.type) ? ' (' + lab + ')' : '') + ' ' + t + '\n'; ids.add(b.id);
    if (ctx.length > 22000) { ctx += '…(truncated)\n'; break; }
  }
  if (proof) { const tgt = (() => { const p = scope.find(b => b.kind === 'proof'); const m2 = p && (p.title || '').match(/@\[([^\]]+)\]/); if (m2) return state.blocks.get(m2[1]); const pp = scope.find(isProofBlock); const k = pp ? state.order.indexOf(pp.id) : -1; const prev = k > 0 && state.blocks.get(state.order[k - 1]); return pp && pp.type === 'p' && prev && prev.type === 'box' && RECALL.has(prev.kind) && !scope.includes(prev) ? prev : null; })(); if (tgt) ctx = '[' + tgt.id + '] (' + ((state.nums[tgt.id] || {}).label || 'statement') + ') ' + blockPlain(tgt) + '\n' + ctx; }
  const task = proof
    ? 'Make a PROOF OUTLINE for the proof below, so the student can see its skeleton before reading the details: what is being proved, the overall strategy, then the key steps in order. Each step says what it establishes and WHY it follows from the previous steps or which earlier result it uses. Name the one key idea or trick.'
    : lecture
      ? 'Make a LECTURE OUTLINE for these notes, so the student never gets lost: the main storyline as 4–8 big ideas in order, and for each one how it leads to (motivates, is needed for, or is generalized by) the next. Group small blocks into ideas; skip logistics.'
      : 'Make an OUTLINE of the selected part of the notes: the 3–8 main ideas in order and how each leads to the next.';
  const prompt = 'You are helping a strong student study. ' + task + '\n\nThe notes are below; each line starts with its block id in brackets.\n\n' + ctx +
    '\n\nReply with only JSON: {"lede":"1–2 short sentences: the big picture and the thread that ties it together","steps":[{"title":"short name of the idea or step (at most 5 words)","text":"one short sentence (under 22 words): what it says or does, and how it follows from the previous step","refs":["block ids where this happens"]}],"keep":"one short question worth keeping in mind while reading, or empty"}. ' +
    'Use 3–8 steps. Only use block ids that appear above. Text fields: plain words, inline math only in $...$ (LaTeX), no displayed equations, no markdown headings.';
  toast(proof ? 'Claude is outlining the proof…' : 'Claude is making the outline…');
  let j; try { const r = await sample(prompt, { modelTier: 'default' }); j = parseJSONReply(r.text); } catch (e) { toast(e && e.code ? sampleErr(e) : 'Claude’s outline didn’t come back in a usable form — try again.'); return; }
  const steps = Array.isArray(j.steps) ? j.steps.filter(x => x && (x.title || x.text)) : [];
  if (!steps.length) { toast('Claude’s outline came back empty — try again.'); return; }
  const refOf = (r) => (Array.isArray(r) ? r : []).filter(id => state.blocks.has(id) && !/^“/.test((state.nums[id] || {}).label || '“')).slice(0, 2); // short labels only (Theorem 2, §3, (4)) — not quoted paragraphs
  const lines = steps.map(x => { const rs = refOf(x.refs); return '1. *' + String(x.title || '').replace(/\*/g, '') + '* — ' + String(x.text || '').trim() + (rs.length ? ' (' + rs.map(id => '@[' + id + ']').join(', ') + ')' : ''); });
  const text = (j.lede ? String(j.lede).trim() + '\n\n' : '') + lines.join('\n') + (j.keep ? '\n\n_Keep asking:_ ' + String(j.keep).trim() : '');
  const pf = proof && scope.find(isProofBlock); const ofm = pf && (pf.title || '').match(/@\[([^\]]+)\]/);
  const list = [{ type: 'box', kind: 'outline', title: proof ? (ofm ? 'proof of @[' + ofm[1] + ']' : 'the proof') : lecture ? 'the big picture' : '', text }];
  list.push({ type: 'ink', ink: outlineMap(steps), cap: 'Outline map — how the ideas connect' });
  // lecture outline goes at the very top; a proof / selection outline right before what it outlines
  const first = lecture ? state.order[0] : scope.map(b => b.id).sort((a, b) => state.order.indexOf(a) - state.order.indexOf(b))[0];
  const i = state.order.indexOf(first); const hi = first ? state.blocks.get(first).pos : 1024; const lo = i > 0 ? state.blocks.get(state.order[i - 1]).pos : hi - 1024 * (list.length + 1);
  const made = []; list.forEach((x, k) => {
    const nb = newBlock(x.type === 'box' ? 'box:' + x.kind : x.type, Object.assign({}, x)); delete nb.cap; delete nb.bbox;
    if (nb.type === 'ink') nb.ink = Object.assign(nb.ink || {}, { cap: x.cap || '' });
    nb.pos = lo + (hi - lo) * (k + 1) / (list.length + 1); state.blocks.set(nb.id, nb); made.push(nb.id);
  });
  sortOrder(); for (const id of made) Store.saveBlock(state.docId, state.blocks.get(id), 0);
  const before = {}; made.forEach(id => before[id] = null); record('outline', before, made); renderAll(); jumpTo(made[0]);
  if (Panel.tab === 'outline') Panel.render();
  toast((proof ? 'Proof outline' : 'Outline') + ' added — click a link to jump to that part; Ctrl+Z undoes it');
}
function modal(html, cls) {
  const m = document.createElement('div'); m.className = 'modal' + (cls ? ' ' + cls : '');
  m.innerHTML = '<div class="mbox" role="dialog" aria-modal="true" tabindex="-1">' + html + '</div>'; document.body.appendChild(m);
  const box = m.firstChild; const lab = box.querySelector('b'); if (lab) { lab.id = lab.id || uid('mt'); box.setAttribute('aria-labelledby', lab.id); }
  const back = document.activeElement;
  // a click on the dark backdrop closes a dialog — but not one that is working or holds a form (it has a Cancel button): that would lose the work
  const cancelBtn = () => [...m.querySelectorAll('[data-x="cancel"]')].find(x => /cancel/i.test(x.textContent)) || null;
  m.addEventListener('click', e => { if ((e.target === m && !cancelBtn()) || e.target.closest('[data-x="cancel"]')) m.remove(); });
  const focusable = () => [...box.querySelectorAll('input:not([type=hidden]):not([disabled]),textarea:not([disabled]),select:not([disabled]),button:not([disabled]),[href],[tabindex]:not([tabindex="-1"])')].filter(x => x.offsetParent !== null || x === document.activeElement);
  const keys = e => {
    if (!m.isConnected) { document.removeEventListener('keydown', keys, true); return; }
    const top = [...document.querySelectorAll('.modal')].pop(); if (top !== m) return; // the dialog in front handles the keys
    if (e.key === 'Escape' && !e.defaultPrevented && !(document.querySelector('.menu,.pop') && !m.contains(document.querySelector('.menu,.pop')))) { e.preventDefault(); e.stopPropagation(); const c = cancelBtn() || m.querySelector('[data-x="cancel"]'); if (c) c.click(); if (m.isConnected) m.remove(); return; }
    if (e.key === 'Tab') { const f = focusable(); if (!f.length) { e.preventDefault(); box.focus(); return; } const i = f.indexOf(document.activeElement);
      if (e.shiftKey && (i <= 0)) { e.preventDefault(); f[f.length - 1].focus(); } else if (!e.shiftKey && (i < 0 || i === f.length - 1)) { e.preventDefault(); f[0].focus(); } } // Tab stays inside the dialog
  };
  document.addEventListener('keydown', keys, true);
  new MutationObserver((ms, ob) => { if (m.isConnected) return; ob.disconnect(); document.removeEventListener('keydown', keys, true); if (back && back.isConnected && !document.querySelector('.modal') && (document.activeElement === document.body || !document.activeElement)) { try { back.focus({ preventScroll: true }); } catch (e) {} } }).observe(document.body, { childList: true });
  setTimeout(() => { if (!m.isConnected || box.contains(document.activeElement)) return; const fld = box.querySelector('input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=file]):not([disabled]),textarea:not([disabled])'); try { (fld || box).focus({ preventScroll: true }); } catch (e) {} }, 0);
  return m;
}

// ---------------------------------------------------------------- interactive explanations
function widgetDoc(html, id) {
  // the frame reports how tall its content is, so the box can grow to show all of it
  const fit = id ? '<script>(function(){var last=0,t=0;function send(){var d=document.documentElement,b=document.body;var h=Math.max(b?b.scrollHeight:0,b?b.offsetHeight:0,d.offsetHeight);if(Math.abs(h-last)>3){last=h;parent.postMessage({nbWidgetH:h,id:' + JSON.stringify(String(id)) + '},"*");}}function q(){clearTimeout(t);t=setTimeout(send,60);}addEventListener("load",function(){send();setTimeout(send,400);setTimeout(send,1500);});try{new ResizeObserver(q).observe(document.documentElement);}catch(e){}addEventListener("click",function(){setTimeout(send,120);},true);addEventListener("input",q,true);})();<\/script>' : '';
  const base = '<style>html,body{margin:0;font:14px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif;color:#1B2430;background:#fff}body{padding:12px}input[type=range]{width:100%}button{font:inherit}</style>' + fit + visInject(html);
  if (/<html[\s>]/i.test(html)) return /<head[\s>]/i.test(html) ? html.replace(/<head[^>]*>/i, m => m + base) : html.replace(/<html[^>]*>/i, m => m + '<head>' + base + '</head>');
  return '<!doctype html><html><head><meta charset="utf-8">' + base + '</head><body>' + html + '</body></html>';
}
// interactive boxes: fit to their content (unless you sized the box yourself), or drag the bar under them
const WFIT = {};
window.addEventListener('message', e => {
  const d = e.data; if (!d || typeof d.nbWidgetH !== 'number' || !d.id) return;
  const f = document.querySelector('iframe[data-wid="' + CSS.escape(String(d.id)) + '"]'); if (!f || e.source !== f.contentWindow) return;
  const b = state.blocks.get(d.id); if (!b || b.hUser) return;
  const w = WFIT[d.id] = WFIT[d.id] || { n: 0, t: Date.now() };
  if (Date.now() - w.t > 3000) { w.n = 0; w.t = Date.now(); }
  if (++w.n > 12) return; // content that grows with its own box (100vh layouts) would never settle
  const h = Math.max(140, Math.min(2400, Math.ceil(d.nbWidgetH) + 4));
  if (Math.abs(h - f.getBoundingClientRect().height) < 4) return;
  const p = Place.moving ? null : Place.take(); f.style.height = h + 'px'; if (p && !p.top && p.at[0].id !== b.id) Place.put(p); // it grows downwards; what you are reading stays
  Sizes.set('w' + b.id, h); // (kept on this device: looking at a note never changes it)
});
['click', 'mousedown'].forEach(n => window.addEventListener(n, e => { if (e.target.closest && e.target.closest('[data-wsize]')) e.stopPropagation(); }, true)); // the resize bar never selects or edits the block
window.addEventListener('pointerdown', e => {
  const bar = e.target.closest && e.target.closest('[data-wsize]'); if (!bar) return;
  e.stopPropagation();
  const id = bar.dataset.wsize; const f = bar.parentElement.querySelector('iframe'); const b = state.blocks.get(id); if (!f || !b) return;
  e.preventDefault();
  const w0 = WFIT['t' + id] || 0; if (Date.now() - w0 < 450) { WFIT['t' + id] = 0; fitWidget(b, f); return; } WFIT['t' + id] = Date.now(); /* double-click or double-tap fits the box to its content again */ const y0 = e.clientY, h0 = f.getBoundingClientRect().height; f.style.pointerEvents = 'none'; bar.setPointerCapture(e.pointerId); bar.classList.add('on');
  const mv = ev => { f.style.height = Math.max(120, Math.min(3000, h0 + ev.clientY - y0)) + 'px'; };
  const up = () => { bar.removeEventListener('pointermove', mv); bar.removeEventListener('pointerup', up); bar.removeEventListener('pointercancel', up); bar.classList.remove('on'); f.style.pointerEvents = '';
    const h = Math.round(f.getBoundingClientRect().height); if (Math.abs(h - h0) > 2) { b.h = h; b.hUser = true; Store.saveBlock(state.docId, b, 0); } };
  bar.addEventListener('pointermove', mv); bar.addEventListener('pointerup', up); bar.addEventListener('pointercancel', up);
}, true);
function fitWidget(b, f) { delete b.hUser; delete WFIT[b.id]; Store.saveBlock(state.docId, b, 0); f.srcdoc = widgetDoc(b.html, b.id); toast('Fitting the box to its content'); }
function askWidget(afterId, fromBlock) {
  const b = fromBlock ? state.blocks.get(afterId) : null;
  const m = modal('<div style="width:min(520px,calc(100vw - 48px))"><b>✦ Interactive explanation</b><textarea class="inlinein" rows="3" style="font:14px var(--f-ui)" placeholder="e.g. show how the Binomial(n, p) histogram approaches a Normal as n grows"></textarea><div style="display:flex;gap:6px;justify-content:flex-end;margin-top:10px"><button class="btn" data-x="cancel">Cancel</button><button class="btn go" data-x="go">Build it</button></div></div>');
  const ta = m.querySelector('textarea');
  // pre-fill only "Theorem 3 (title)"; the block's full source goes to Claude separately (buildWidget reads it via `from`)
  if (b) { const n = state.nums[b.id] || {}; const K = KINDS[b.kind] || {}; const lab = b.type === 'box' ? ((K.num || K.own) && n.label ? n.label : K.label || '') + (b.title ? ' (' + plain(b.title.replace(/@\[([^\]]+)\]/g, (x, id) => (state.nums[id] || {}).label || '')) + ')' : '') : b.type === 'math' ? 'Equation ' + (n.label || '') : /^h[123]$/.test(b.type) ? plain(b.text || '') : 'this part of my notes'; ta.value = 'Build intuition for ' + lab.trim(); }
  ta.focus();
  m.querySelector('[data-x="go"]').onclick = () => { const ask = ta.value.trim(); if (!ask) return; m.remove(); const w = insertAfter(afterId, 'widget', Object.assign({ ask, h: 420 }, b ? { from: b.id } : {}), false); buildWidget(w.id); };
}
// ✦ Create a visual / an animated visual: one figure in the style of her slides, about this block, these blocks or the selected words.
// It is an interactive block (b.vk = 'deck' or 'deckanim') with the visual loop: versions, pointing at what confuses her, Fix it.
function askVisual(ids, anim, quote) {
  ids = (ids || []).filter(x => state.blocks.get(x)); const b = ids.length === 1 ? state.blocks.get(ids[0]) : null; let lab = '';
  if (quote) lab = '“' + (quote.length > 90 ? quote.slice(0, 90) + '…' : quote) + '”';
  else if (b) { const n = state.nums[b.id] || {}; const K = KINDS[b.kind] || {};
    lab = b.type === 'box' ? ((K.num || K.own) && n.label ? n.label : K.label || '') + (b.title ? ' (' + plain(b.title.replace(/@\[([^\]]+)\]/g, (x, id) => (state.nums[id] || {}).label || '')) + ')' : '')
      : b.type === 'math' ? 'Equation ' + (n.label || '') : /^h[123]$/.test(b.type) ? plain(b.text || '') : ''; }
  else if (ids.length) lab = 'these ' + ids.length + ' blocks';
  const m = modal('<div style="width:min(540px,calc(100vw - 48px))"><b>✦ ' + (anim ? 'Animated visual' : 'Visual') + '</b><p class="hint">Claude Opus (high effort) draws one figure in the style of your Catch-Up Deck slides: numbered stages with a small worked example, short captions and one takeaway' + (anim ? ', built up step by step with a caption for each step' : '') + '. It takes three to six minutes; you can keep working meanwhile.</p><textarea class="inlinein" rows="3" style="font:14px var(--f-ui)" placeholder="What should it show? e.g. how the generator turns scores into odds and draws one code"></textarea><div style="display:flex;gap:6px;justify-content:flex-end;margin-top:10px"><button class="btn" data-x="cancel">Cancel</button><button class="btn go" data-x="go">Draw it</button></div></div>');
  const ta = m.querySelector('textarea'); if (lab.trim()) ta.value = 'The idea behind ' + lab.trim(); else if (b) ta.value = 'The idea in this part of my notes'; ta.focus();
  const go = () => { const ask = ta.value.trim(); if (!ask) { ta.focus(); return; } m.remove();
    const after = ids.length ? ids[ids.length - 1] : (state.editing || selIds().pop() || state.order[state.order.length - 1]);
    const w = insertAfter(after, 'widget', Object.assign({ ask, h: anim ? 600 : 520, vk: anim ? 'deckanim' : 'deck' }, ids.length ? { from: ids[0], fromIds: ids } : {}, quote ? { quote: String(quote).slice(0, 1500) } : {}), false);
    if (w) VLB.start(w.id); };
  m.querySelector('[data-x="go"]').onclick = go;
  ta.addEventListener('keydown', e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); go(); } });
}
async function buildWidget(id) {
  const b = state.blocks.get(id); if (!b) return;
  const sample = await getSample(); if (!sample) { toast('Asking Claude isn’t available in this view.'); return; }
  const el = $('b-' + id); b.html = ''; el.querySelector('.slot').innerHTML = ''; renderBlock(b);
  const m = state.docs.get(state.docId) || {};
  try {
    const fb = b.from && state.blocks.get(b.from);
    const r = await sample('Build a small, self-contained interactive explanation for a student in ' + (m.course || 'a math/statistics course') + '.\nRequest: ' + b.ask + '\n\n' + (fb ? 'The part of their notes it is about (LaTeX):\n' + aiSrc(fb).slice(0, 4000) + '\n\n' : '') + 'Their notes around it, for notation:\n' + docContextNear(fb ? fb.id : id, 3500) + '\n\nUse the notes\' own symbols and names. Write every label, caption and number in plain Unicode (e.g. μ, σ², Xₙ, ≤, ∑) — never LaTeX or $…$, since nothing renders it.\n\nRules: reply with ONE complete HTML document only (no prose, no markdown fences). Plain HTML + CSS + vanilla JavaScript in inline <script> and <style>; NO external scripts, fonts, images or network requests. Use <canvas> or inline <svg>. Include clearly labeled sliders/buttons, a one-sentence caption explaining what to notice, and live-updating numbers. Fit within 100% width and about ' + (b.h || 420) + 'px height. Light background, dark text. Keep the code under 9000 characters.', { modelTier: 'default' });
    let html = r.text.trim().replace(/^```(?:html)?\s*|\s*```$/g, ''); const i = html.search(/<!doctype|<html/i); if (i > 0) html = html.slice(i);
    if (html.length > 200000) html = html.slice(0, 200000);
    b.html = html; Store.saveBlock(state.docId, b, 0);
  } catch (e) { toast(sampleErr(e)); }
  el.querySelector('.slot').innerHTML = ''; el.querySelector('.slot').dataset.sig = ''; renderBlock(b);
}

// ---------------------------------------------------------------- typed notes: zoom the page in and out (handwritten notes have their own zoom)
var TZ = {
  z: Math.max(0.5, Math.min(2.5, +(lsGet('nb.tzoom') || 1) || 1)), steps: [0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5],
  pw: 0,
  apply() { const ink = isInkDoc(); document.body.style.setProperty('--tz', ink ? '1' : String(TZ.z)); if (TZ.z !== 1 && !ink && TZ.pw) { document.body.style.setProperty('--pw', TZ.pw + 'px'); document.body.classList.add('tzfix'); } else { document.body.classList.remove('tzfix'); document.body.style.removeProperty('--pw'); if (TZ.z === 1) TZ.pw = 0; } },
  set(z, cx, cy) {
    z = Math.max(0.5, Math.min(2.5, Math.round(z * 100) / 100)); if (z === TZ.z || isInkDoc()) return;
    const sc = $('scroll'), paper = $('paper'), r = sc.getBoundingClientRect();
    if (cx == null) { cx = r.left + r.width / 2; cy = r.top + r.height / 3; }
    const P0 = paper.getBoundingClientRect(); const k = z / TZ.z; const dx = cx - P0.left, dy = cy - P0.top;
    // keep the page's line width fixed while zoomed, so text never re-wraps and the spot under your pointer stays put
    if (!TZ.pw) TZ.pw = TZ.natural();
    TZ.z = z; lsSet('nb.tzoom', String(z)); TZ.apply();
    const P1 = paper.getBoundingClientRect();
    sc.scrollLeft += (P1.left + dx * k) - cx; sc.scrollTop += (P1.top + dy * k) - cy;
    hidePreview(); if (state.editing) drawArrowsFor(state.editing); else clearArrows();
    if (typeof layoutCmts === 'function') requestAnimationFrame(layoutCmts);
  },
  // the page's natural width (at 100%) for the current layout: measured with the zoom briefly switched off
  natural() { const b = document.body, had = b.classList.contains('tzfix'), tz = b.style.getPropertyValue('--tz');
    b.classList.remove('tzfix'); b.style.setProperty('--tz', '1'); const w = $('paper').getBoundingClientRect().width;
    if (had) b.classList.add('tzfix'); b.style.setProperty('--tz', tz); return w; },
  // the side panel, sidebar or window changed size: re-measure so the page uses the room it now has
  refit() { if (TZ.z === 1 || isInkDoc() || !TZ.pw) return; const w = TZ.natural(); if (w > 0 && Math.abs(w - TZ.pw) > 1) { TZ.pw = w; TZ.apply(); if (typeof layoutCmts === 'function') requestAnimationFrame(layoutCmts); } },
  step(d) { const s = TZ.steps; let i = s.findIndex(v => v >= TZ.z - 0.001); if (i < 0) i = s.length - 1; if (d > 0) i = s[i] > TZ.z + 0.001 ? i : i + 1; else i = i - 1; TZ.set(s[Math.max(0, Math.min(s.length - 1, i))]); }
};
TZ.apply();
// Ctrl/⌘ + scroll wheel, and trackpad pinch (which arrives as Ctrl + wheel)
$('scroll').addEventListener('wheel', e => { if (isInkDoc() || !(e.ctrlKey || e.metaKey) || e.target.closest('.rpanel,.modal')) return; e.preventDefault(); TZ.set(TZ.z * Math.exp(-Math.max(-20, Math.min(20, e.deltaY)) * 0.01), e.clientX, e.clientY); }, { passive: false });
// Ctrl/⌘ +, −, 0
document.addEventListener('keydown', e => {
  if (!(e.ctrlKey || e.metaKey) || e.altKey || isInkDoc()) return;
  if (e.key === '=' || e.key === '+') { e.preventDefault(); TZ.step(1); } else if (e.key === '-' || e.key === '_') { e.preventDefault(); TZ.step(-1); } else if (e.key === '0') { e.preventDefault(); TZ.set(1); }
});
// two-finger pinch on a touch screen
(function () {
  let p0 = null;
  const dist = t => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  $('scroll').addEventListener('touchstart', e => { if (isInkDoc() || e.touches.length !== 2) return; p0 = { d: dist(e.touches), z: TZ.z }; }, { passive: true });
  $('scroll').addEventListener('touchmove', e => { if (!p0 || e.touches.length !== 2 || isInkDoc()) return; e.preventDefault(); const cx = (e.touches[0].clientX + e.touches[1].clientX) / 2, cy = (e.touches[0].clientY + e.touches[1].clientY) / 2; TZ.set(p0.z * dist(e.touches) / p0.d, cx, cy); }, { passive: false });
  $('scroll').addEventListener('touchend', e => { if (e.touches.length < 2) p0 = null; }, { passive: true });
})();

(function () { let w = 0, raf = 0; const sc = $('scroll'); if (!sc || typeof ResizeObserver === 'undefined') return;
  new ResizeObserver(() => { if (Math.abs(sc.clientWidth - w) < 2) return; w = sc.clientWidth; cancelAnimationFrame(raf); raf = requestAnimationFrame(() => TZ.refit()); }).observe(sc); })();

// ---------------------------------------------------------------- side by side: read another note in the right panel
const SideNote = {
  id: null, blocks: null, unsub: null,
  show(id) {
    id = id || this.id || lsGet('nb.side') || ''; if (!state.docs.get(id) || id === state.docId) { const m = state.docs.get(state.docId) || {}; const same = liveDocs().filter(d => d.id !== state.docId && (d.course || '') === (m.course || '')).sort((a, b) => String(b.created || '').localeCompare(String(a.created || ''))); id = (same.find(d => String(d.created || '') < String(m.created || '')) || same[0] || liveDocs().find(d => d.id !== state.docId) || {}).id || ''; }
    if (id !== this.id) { this.stop(); this.id = id; if (id) lsSet('nb.side', id); }
    Panel.open('note');
  },
  stop() { if (this.unsub) { try { this.unsub(); } catch (e) {} this.unsub = null; } this.blocks = null; },
  load() { const id = this.id; this.blocks = null; this.unsub = Store.watchBlocks(id, list => { if (this.id !== id) return; this.blocks = new Map(list.filter(d => d && d.id).map(d => [d.id, d])); if (Panel.tab === 'note') this.render($('rbody')); }); },
  // render the other note read-only, numbered as in its own page
  html() {
    const S = { blocks: state.blocks, order: state.order, nums: state.nums, backlinks: state.backlinks, docId: state.docId, editing: state.editing, view: state.view, sel: state.sel };
    let out = '';
    try {
      state.blocks = this.blocks; state.docId = this.id; state.editing = null; state.view = 'all'; state.sel = new Set(); sortOrder(); computeNums();
      for (const b of ordered()) {
        if ((b.type === 'ink' || b.type === 'page') && b.ink) Ink.ext[b.id] = b;
        const body = b.type === 'page' ? Ink.boxHtml(b, 'view') : viewHtml(b);
        out += '<div class="blk blk-' + b.type + (b.aside ? ' aside' : '') + '" data-sn="' + esc(b.id) + '"><div class="slot"><div class="view">' + body + '</div></div></div>';
      }
    } catch (e) { console.error(e); out += '<p class="hint">Part of this note couldn’t be shown.</p>'; }
    finally { Object.assign(state, S); }
    return out;
  },
  render(host) {
    const docs = liveDocs().filter(d => d.id !== state.docId).sort((a, b) => String(a.course || '').localeCompare(String(b.course || '')) || String(a.created || '').localeCompare(String(b.created || '')));
    let opts = '', cur = null; for (const d of docs) { if ((d.course || '') !== cur) { if (cur !== null) opts += '</optgroup>'; cur = d.course || ''; opts += '<optgroup label="' + esc(cur || 'No course') + '">'; } opts += '<option value="' + esc(d.id) + '"' + (d.id === this.id ? ' selected' : '') + '>' + esc(d.title || 'Untitled') + '</option>'; } if (cur !== null) opts += '</optgroup>';
    const top = '<div class="snbar"><select class="snpick" aria-label="Note to show">' + (this.id ? '' : '<option value="">Choose a note…</option>') + opts + '</select><button class="btn" data-snx="swap" title="Swap: edit this one in the main view, and show the current note here">⇄ Swap</button></div>';
    if (!this.id) { host.innerHTML = top + '<p class="hint" style="padding:12px">Pick a note to read next to this one.</p>'; this.wire(host); return; }
    if (!this.blocks) { host.innerHTML = top + '<p class="hint" style="padding:12px">Opening…</p>'; this.wire(host); if (!this.unsub) this.load(); return; }
    const sc = host.querySelector('.snpage'); const keep = sc && sc.dataset.id === this.id ? sc.scrollTop : 0;
    const m = state.docs.get(this.id) || {};
    host.innerHTML = top + '<div class="snpage" data-id="' + esc(this.id) + '"><div class="paper sn"><h1 class="sntitle">' + esc(m.title || 'Untitled') + '</h1><div class="snblocks">' + this.html() + '</div></div></div>';
    host.querySelectorAll('.snblocks .drawbox[data-ink]').forEach(bx => { const b = this.blocks.get(bx.dataset.ink); if (b && b.ink) Ink.paint(bx, b.ink); });
    host.querySelectorAll('.snblocks iframe').forEach(f => { const blk = f.closest('[data-sn]'); const b = blk && this.blocks.get(blk.dataset.sn); if (b && b.type === 'widget' && b.html) f.srcdoc = widgetDoc(b.html, b.id); });
    const ns = host.querySelector('.snpage'); if (keep) ns.scrollTop = keep;
    this.wire(host);
  },
  wire(host) {
    const pick = host.querySelector('.snpick'); if (pick) pick.onchange = () => { this.stop(); this.id = pick.value; lsSet('nb.side', this.id); this.render(host); };
    const sw = host.querySelector('[data-snx="swap"]'); if (sw) sw.onclick = () => { const other = this.id, mine = state.docId; if (!other) return; this.stop(); this.id = mine; lsSet('nb.side', mine); openDoc(other); setTimeout(() => { if (Panel.tab === 'note') this.render($('rbody')); }, 50); };
    const pg = host.querySelector('.snpage'); if (pg) pg.onclick = e => { const a = e.target.closest('a.ref[data-ref]'); if (!a) return; e.preventDefault(); e.stopPropagation(); const t = pg.querySelector('[data-sn="' + CSS.escape(a.dataset.ref) + '"]'); if (t) { t.scrollIntoView({ block: 'center', behavior: 'smooth' }); t.classList.add('snflash'); setTimeout(() => t.classList.remove('snflash'), 1200); } };
  }
};

// ---------------------------------------------------------------- PDFs: js/pdf.js (reader, marks, comments, questions) and js/pdf-to-notes.js
const { Ann, pdfjsReady, Panel, pageMarks, Books } = window.NBPdf({
  esc, now, uid, plainData, isMac, lsGet, lsSet, cap1, fmtAgo,
  Store, BLOB, setSave,
  toast, openMenu, modal, copyText,
  state, ordered, sortOrder, insertBlocksAfter, storeImage, renderAll, stopEdit, clearSel, selIds, undo, jumpTo, openDoc, isInkDoc, courseNames, renderSide, SideReads, sideReadingMenu, convertReading: (r, again) => convertReading(r, again), makeOutline, makePdf,
  textHtml, inlineHtml, viewHtml, markMath, normClaude, richSelText,
  cmtDrafts, pendingReps, cmtCard, keepFocus, cmtInlineSync, repOf, keepHighlights, fitCmtUI, layoutCmts, paintCmtHl,
  Ask, getSample, blockPlain, docContextNear, ctxClean, chatBlocks,
  Ink, INK_CUR, Scratch, SideNote, get pdfTools() { return pdfTools; }
});
const pdfTools = window.NBPdfTools({ Panel, Ann, pdfjsReady, toast, esc });
const { convertReading } = window.NBPdfToNotes({
  esc, now, uid, lsGet, lsSet, cap1,
  Store, BLOB,
  toast, modal,
  state, openDoc, trashDoc, liveDocs, renderSide, newBlock, insertBlocksAfter, sortOrder, renderBlock, renderAll, change,
  getSample, aiModelOpts, aiModelPicker, aiModelRead, BLOCK_SCHEMA, parseJSONReply, normBlocks, joinSpecs, noImgErr, SAMPLE_STOP, cvErr,
  pdfjsReady, Panel
});
// what the page shows: a filter, comments, and whether new blocks are asides
function showItems() {
  const res = cmtCount(true), hid = document.body.classList.contains('nocmts');
  return Object.entries(VIEWS).map(([k, l]) => ({ html: l, on: state.view === k, fn: () => setView(k) }))
    .concat([{ sep: 1 }, { html: 'Comments', on: !hid, fn: () => setCmtsHidden(!hid) }], res || state.showResolved ? [{ html: 'Resolved comments' + (res ? '<small>' + res + '</small>' : ''), on: !!state.showResolved, fn: () => { state.showResolved = !state.showResolved; renderAll(); } }] : [],
      [{ sep: 1 }, { html: 'Write new blocks as asides', on: !!state.asideMode, fn: toggleAsideMode }]);
}
function moreItems() {
  const typed = !isInkDoc() && !document.body.classList.contains('pdfpage'), web = window.__web, drive = Drive.mcp && !(Drive.mcp.hidden && Drive.mcp.hidden());
  return (typed ? [{ row: () => '<button data-r="undo">Undo</button><button data-r="redo">Redo</button>', act: k => format(k) },
    { row: () => '<span>Zoom</span><button data-r="-" aria-label="Zoom out">−</button><button data-r="0" title="Back to 100%" class="zl">' + Math.round(TZ.z * 100) + '%</button><button data-r="+" aria-label="Zoom in">+</button>', act: k => { if (k === '0') TZ.set(1); else TZ.step(k === '+' ? 1 : -1); } },
    { html: 'Find and replace<small class="key">' + KEY + 'F</small>', fn: openFind }, { html: 'Show', sub: showItems }] : [])
    .concat([{ html: 'Open another note beside', on: Panel.tab === 'note' || undefined, fn: () => { if (Panel.tab === 'note') Panel.close(); else SideNote.show(); } }, { html: 'Scratch paper', on: Panel.scr ? true : undefined, fn: () => Panel.toggle('scratch') }, { sep: 1 }],
      typed ? [{ html: 'Claude tools', sub: noteToolItems }] : [], [{ html: 'Export', sub: exportItems }, { html: 'Version history', fn: openVersions }, { sep: 1 }],
      drive ? [{ html: 'Google Drive backup', fn: () => Drive.menu() }] : [],
      web ? [{ html: 'Settings', fn: () => web.settings() }] : [{ html: 'Back up everything<small>.zip</small>', fn: backupNotebookFile }, { html: 'Claude model<small>' + esc(chosenModelLabel()) + '</small>', fn: openModelChoice }],
      [{ html: 'Help<small class="key">?</small>', fn: () => toggleHelp(true) }]);
}
$('barMore').addEventListener('mousedown', e => e.preventDefault());
$('barMore').onclick = () => openMenu($('barMore'), moreItems());
// phone / small iPad: the notes drawer sits over a dim backdrop; a tap on it only closes the drawer (it doesn't reach the page underneath)
{ const side = $('side'), dim = document.createElement('div'); dim.className = 'sidedim'; dim.setAttribute('aria-hidden', 'true'); side.after(dim);
  const shut = e => { e.preventDefault(); e.stopPropagation(); if (!side.classList.contains('open') && !dim.classList.contains('hold')) return; side.classList.remove('open'); dim.classList.add('hold'); clearTimeout(dim._t); dim._t = setTimeout(() => dim.classList.remove('hold'), 450); };
  dim.addEventListener('pointerdown', shut); dim.addEventListener('touchstart', shut, { passive: false }); dim.addEventListener('mousedown', shut); dim.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); });
  side.addEventListener('click', e => { if (e.target.closest && e.target.closest('[data-sread]')) side.classList.remove('open'); }, true); }
// ---------------------------------------------------------------- help
function renderHelp() {
  const M = isMac ? '⌘' : 'Ctrl+';
  const ex = ['sum_(i=1)^n x_i', 'int_0^oo e^(-x) dx', 'lim_(n -> oo) a_n', 'x_i, x^(n+1), x_ij^2', '(a + b)/2, sqrt(n)', 'x >= 0, a != b', 'sqrt(n) (bar(X) - mu)/sigma', 'X ~ N(mu, sigma^2)', 'X_n ->^d Z', 'E[X | Y], Var(X), Cov(X, Y)', 'x in A, A union B, RR', '[[1, 2], [3, 4]]', 'cases(1 & x >= 0, 0 & x < 0)', '\\frac{a}{b} + hat(theta) "if" n > 1'];
  const T = (rows) => '<table>' + rows.map(r => '<tr><td>' + esc(r[0]) + '</td><td>' + r[1] + '</td></tr>').join('') + '</table>';
  $('help').innerHTML = '<div style="display:flex;align-items:center"><h2>Help</h2><span class="grow"></span>' + (starterNote() ? '<button class="lnk" id="helpStart">Open “Start here”</button>' : '') + '<a class="lnk" href="guide.html" target="_blank" rel="noopener" style="margin:0 14px">User guide</a><button class="ib" id="helpClose" aria-label="Close">✕</button></div>' +
    '<h3>Keys</h3>' + T([[M + 'J', 'ask about the selected words, the block you’re in, or the note'], [M + 'Z / ' + M + SHIFT + 'Z', 'undo / redo (text inside a block, or whole-block changes outside)'], [M + 'F', 'find & replace (' + M + 'G / ' + M + SHIFT + 'G next / previous)'], [M + '/', 'in code: comment / uncomment the line or the selected lines (also on selected code blocks); elsewhere this help'], ['? · ' + M + '/', 'this help'], [M + 'A', 'select all blocks (press twice inside a block)'], ['Shift-click / ' + M + 'click', 'select several blocks'], ['⌫ · ' + M + 'C · ' + M + 'X · ' + M + 'V · ' + M + 'D', 'delete · copy · cut · paste · duplicate selected blocks'], [M + '↵', 'new block below'], [M + 'B / I / U', 'bold / italic / underline'], [M + SHIFT + 'H', 'highlight'], [M + SHIFT + 'K', 'mark (to-do, double-check, ask, try it, important, possible error)'], [M + SHIFT + 'M', 'comment'], [M + ';', 'symbols & stats shortcuts'], [ALT + '↑ / ' + ALT + '↓', 'move block(s)'], [M + '\\', 'show or hide the notes list'], ['Right-click a block', 'block menu']].map(r => [r[0], esc(r[1])])) +
    '<h3>After the lecture</h3><p><b>Recall</b>, at the top, is a short sheet of the note in your own words. <b>After class</b>, on the left next to the outline, gathers what is left to sort out: where you were lost, what you asked, and the blocks you marked (' + M + SHIFT + 'K). Press <b>Got it</b> on one and say it in one line of your own; it goes to Recall. To keep what you add later apart from the lecture, turn on <b>⋯ › Show › Write new blocks as asides</b>; the same menu hides asides or shows only the results.</p>' +
    '<h3>Handwritten notes</h3><p>The arrow next to <b>New note</b> makes a note of paper pages for a pen. A new page appears as you reach the bottom. <b>Convert to typed notes</b> makes a typed copy and leaves the handwriting untouched.</p>' +
    '<h3>Readings</h3><p><b>Reading</b> keeps each course’s PDFs next to your notes. Select text to highlight it, comment on it, quote it into your notes or ask about it.</p>' +
    '<details><summary>Typing math and text, in detail</summary>' +
    '<h3>Editing</h3><p>Click any block and type right there — you always see the rendered version. Plain text — paragraphs with inline math, lists, $$ display math — is one block, so you can select and copy across paragraphs freely; <b>Enter</b> starts a new paragraph, ' + M + '↵ a new block, and headings, boxes, numbered equations, pictures and tables are their own blocks. Bold, italic, highlight, code: select words and type <b>*</b> <b>_</b> <b>=</b> <b>`</b>. <b>Ctrl/⌘ .</b> and <b>Ctrl/⌘ ,</b> turn superscript and subscript on and off. <b>Esc</b> leaves the block (it stays selected); <b>Enter</b> edits it again.</p>' +
    '<h3>Math</h3><p><b>$</b> starts a formula and <b>$</b>, <b>Esc</b>, <b>Enter</b> or an arrow key ends it; <b>$$</b> makes a displayed one. (<b>mk</b> and <b>dm</b> then Tab do the same.) Write LaTeX, the short forms below, or both in one formula; the finished math shows above as you type. Click a formula, or arrow into it, to edit it.</p>' +
    '<p>Your words stay words. Only notation such as <b>x_i</b>, <b>n >= 30</b> or <b>P(X > 3) = 1/2</b> becomes a formula by itself, and <b>Backspace</b> right after puts back what you typed. Phrases such as “sum from i=1 to n of x_i” are offered: <b>Tab</b> takes the offer, typing on ignores it. Switch both off at the bottom of the symbols palette (' + M + ';). Amounts like $5 stay as they are. Select words and type <b>$</b> to make them a formula.</p>' + T(ex.map(x => [x, inlineHtml('$' + C.FX + x + '$')])) +
    '<h3>Start a block with…</h3>' + T([['def:  thm:  prop:  lem:  cor:', 'Definition / Theorem / … box'], ['pf:', 'Proof (title “of Theorem 3” links it)'], ['ex:  rmk:  intu:  motiv:  warn:  exercise:', 'Example, Remark, Intuition, Motivation, Watch out, Exercise (thm. def. pf. work with a full stop too; Backspace right after undoes it)'], ['fix:', 'Correction (something in lecture was wrong)'], ['ask:', 'Question for your teacher'], ['#  ##  ###', 'Headings'], ['$$ and a space', 'Numbered equation'], ['|', 'Table'], ['draw:', 'Drawing: pen, boxes, circles, arrows, text boxes (double-click to type in a shape; hold the pen still to snap a stroke to a shape)'], ['```python', 'Code'], ['---', 'Divider'], ['[todo] [check] [ask] [try] [star] [error]', 'add a mark'], ['/', 'menu of every block type']].map(r => [r[0], esc(r[1])])) +
    '</details>' +
    '<h3>Referring back</h3><p>Just write <b>“by Theorem 3”</b>, <b>“Def 2”</b>, <b>“eq (1)”</b> or <b>“§2”</b> — when you leave the block it becomes a live link that follows renumbering. Or type <b>@</b> and pick. Hover a link to see an arrow to it.</p>' +
    '<h3>Inside text</h3>' + T([['*bold*  _italic_  __underline__', '<b>bold</b> <i>italic</i> <u>underline</u>'], ['==highlight==  =={g}green==', '<mark class="hl hl-yellow">highlight</mark> <mark class="hl hl-green">green</mark>'], ['??why??', '<span class="ask">why</span> question for teacher'], ['`code`', '<code>code</code>'], ['- item / 1. item', 'lists (Enter continues, Tab indents)']]);
  $('helpClose').onclick = () => { $('help').hidden = true; };
  if ($('helpStart')) $('helpStart').onclick = () => { const m = starterNote(); toggleHelp(false); if (m.trashed) restoreDoc(m.id); openDoc(m.id); };
}
function starterNote() { return [...state.docs.values()].find(d => d.starter); }
function toggleHelp(show) { const h = $('help'); if (show == null) show = h.hidden; if (show) renderHelp(); h.hidden = !show; }
// a click on “Keep writing”, or on the empty page under the last block, carries on writing there
function writeAtEnd() { const z = state.order[state.order.length - 1], b = z && state.blocks.get(z); if (b && b.type === 'p' && !(b.text || '').trim()) startEdit(z); else insertAfter(z || null, 'p'); }
// a click under the last block writes there
$('scroll').addEventListener('click', e => { if (e.target !== $('paper') && e.target !== $('blocks') && e.target !== $('sheet') && e.target !== $('scroll')) return; if (isInkDoc() || state.sel.size || !state.loadedDoc || state.view !== 'all' || document.body.matches('.recallmode,.pdfpage') || !getSelection().isCollapsed) return; const z = $('blocks').lastElementChild; if (!z || e.clientY > z.getBoundingClientRect().bottom) writeAtEnd(); });
// drag the left edge of the right panel to resize it (width remembered per browser)
(function () {
  const body = document.querySelector('.body'), g = $('rgrip'); if (!g || !body) return;
  const maxW = () => Math.max(320, window.innerWidth - (body.classList.contains('sidehidden') ? 0 : 260) - 380);
  const setW = (w, save) => { if (!w) { body.style.removeProperty('--rpw'); if (save) lsSet('nb.rpw', ''); }
    else { w = Math.round(Math.max(300, Math.min(maxW(), w))); body.style.setProperty('--rpw', w + 'px'); if (save) lsSet('nb.rpw', w); } };
  const saved = +(lsGet('nb.rpw') || 0); if (saved) setW(saved);
  let drag = null;
  g.addEventListener('pointerdown', e => { if (e.button) return; e.preventDefault(); g.setPointerCapture(e.pointerId);
    drag = { x: e.clientX, w: $('rpanel').getBoundingClientRect().width }; g.classList.add('on'); document.body.classList.add('rpdrag'); });
  g.addEventListener('pointermove', e => { if (!drag) return; setW(drag.w + (drag.x - e.clientX)); });
  const end = () => { if (!drag) return; drag = null; g.classList.remove('on'); document.body.classList.remove('rpdrag');
    const v = body.style.getPropertyValue('--rpw'); if (v) lsSet('nb.rpw', parseInt(v)); setTimeout(layoutCmts, 50); };
  g.addEventListener('pointerup', end); g.addEventListener('pointercancel', end);
  g.addEventListener('dblclick', () => { setW(0, true); setTimeout(layoutCmts, 50); });
  window.addEventListener('resize', () => { const v = parseInt(body.style.getPropertyValue('--rpw')); if (v && v > maxW()) setW(v); });
})();
// the Ask tab: drag the line between your threads and the chat (its height is remembered per browser; the arrow keys move it too)
(function () {
  const host = $('rpanel'), box = () => host.querySelector('.athr'); if (!host) return;
  const set = (h, save) => { if (!h) host.style.removeProperty('--athh'); else { const c = box().parentElement.getBoundingClientRect().height; h = Math.round(Math.max(40, Math.min(c - 190, h))); host.style.setProperty('--athh', h + 'px'); } if (save) lsSet('nb.athh', h || ''); };
  const saved = +(lsGet('nb.athh') || 0); if (saved) host.style.setProperty('--athh', saved + 'px');
  let drag = null;
  host.addEventListener('pointerdown', e => { const g = e.target.closest('.athgrip'); if (!g || e.button) return; e.preventDefault(); drag = { y: e.clientY, h: box().getBoundingClientRect().height, moved: false }; host.setPointerCapture(e.pointerId); host.classList.add('athdrag'); });
  host.addEventListener('pointermove', e => { if (!drag) return; if (Math.abs(e.clientY - drag.y) > 2) drag.moved = true; if (drag.moved) set(drag.h + e.clientY - drag.y); });
  const end = () => { if (!drag) return; if (drag.moved) lsSet('nb.athh', parseInt(host.style.getPropertyValue('--athh')) || ''); drag = null; host.classList.remove('athdrag'); };
  host.addEventListener('pointerup', end); host.addEventListener('pointercancel', end);
  host.addEventListener('dblclick', e => { if (e.target.closest('.athgrip')) set(0, true); });
  host.addEventListener('keydown', e => { if (!e.target.closest('.athgrip') || !/^Arrow(Up|Down)$/.test(e.key)) return; e.preventDefault(); set(box().getBoundingClientRect().height + (e.key === 'ArrowUp' ? -24 : 24), true); });
})();
let rzT; window.addEventListener('resize', () => { clearTimeout(rzT); rzT = setTimeout(layoutCmts, 120); });
window.addEventListener('hashchange', () => { const m = location.hash.match(/^#b-(.+)$/); if (m) jumpTo(m[1]); });
window.addEventListener('beforeunload', e => { Store.flushAll(); if (Store.mode === 'local' && !Store.full) { Store.persist(); Store.flush(); } if (Store.unsaved() && (Store.mode === 'db' || Store.full)) { e.preventDefault(); e.returnValue = ''; return ''; } });

// ================================================================ study tools (Nov 25): visuals with a confusion loop,
// extras folded away, Claude's comment answers as folds. From the Format Lab results: the plain spine and a visual that changes when she
// points at what confuses her worked best; long text answers and generated asides piling up in the reading flow did not.
const SC_END = '</scr' + 'ipt>';
const OPUS = (effort, extra) => Object.assign({ model: 'claude-opus-5-5', modelTier: 'complex', effort }, extra || {});
function madeByOf(r, asked) {
  const names = { 'claude-opus-5-5': 'Claude Opus 5.5', 'claude-sonnet-5-5': 'Claude Sonnet 5.5', 'claude-haiku-5-5': 'Claude Haiku 5.5', 'claude-opus-5': 'Claude Opus 5' };
  const tiers = { complex: 'the most capable model available', default: 'the standard model', quick: 'the fast model' };
  if (r && r.modelApplied) return (names[r.modelApplied] || r.modelApplied) + (asked && asked.effort ? ', ' + asked.effort + ' effort' : '');
  return tiers[(r && r.modelTierApplied) || (asked && asked.modelTier) || 'default'] || 'Claude';
}
const looksLikePage = (h) => /<(html|body|canvas|svg|script|div|main|section)\b/i.test(String(h || ''));
const cleanHTML = (t) => { let s = String(t || '').trim(); const m = s.match(/```(?:html)?\s*([\s\S]*?)```/i); if (m && looksLikePage(m[1])) s = m[1].trim(); const i = s.search(/<!doctype|<html/i); return i > 0 ? s.slice(i) : s; };
const looksCut = (h) => !/<\/html>\s*$/i.test(String(h || '').trim()) && !/<\/body>\s*$/i.test(String(h || '').trim());
const STUDY_ERR = {
  not_html: 'Claude answered with plain text instead of a web page.',
  not_granted: 'Claude isn’t allowed on this page. You can allow it from the artifact’s Permissions menu.',
  rate_limited: 'Too many requests for now. Try again in a little while.',
  refused: 'Claude declined this request. Try rewording it.',
  prompt_too_large: 'This is too long to send at once.',
  invalid_json: 'The answer came back in an unexpected shape. Try again.',
  empty_completion: 'Claude ran out of time before it finished writing. Try again; if it keeps happening, try a faster model.'
};
const studyErr = (e) => (e && e.webMsg) || (e && STUDY_ERR[e.code]) || (e && e.code ? sampleErr(e) : 'Something went wrong talking to Claude. Try again.');

// ---- storage: docs/<note>/study/<key> (the Recall sheet, visuals and their versions; 'spine' and 'explain' from before Recall)
const StudyDB = {
  mem: {}, cache: {},
  path(d, k) { return 'docs/' + d + '/study/' + k; },
  busy(d, k) { const w = 'study:' + d + ':' + k; return !!(Store.pending[w] || Store.failed[w]); },
  async get(d, k) {
    const c = d + '/' + k;
    if (Store.mode === 'db') { if (c in this.cache && this.busy(d, k)) return clone(this.cache[c]); // (a write still on its way is what counts)
      try { const x = await Store.db.doc(this.path(d, k)).get(); return x.exists ? plainData(x) : null; } catch (e) { return c in this.cache ? clone(this.cache[c]) : null; } }
    const L = Store.local && Store.local.docs[d]; if (L && L.study && L.study[k]) return clone(L.study[k]);
    return this.mem[c] ? clone(this.mem[c]) : null;
  },
  async all(d) { // every key of a note
    if (Store.mode !== 'db') { const L = Store.local && Store.local.docs[d]; return clone((L && L.study) || {}); }
    const out = {}; try { for (const x of (await Store.db.collection('docs/' + d + '/study').get()).docs) out[x.id] = plainData(x); } catch (e) {}
    for (const c of Object.keys(this.cache)) { const k = c.slice(d.length + 1); if (c.startsWith(d + '/') && this.busy(d, k)) out[k] = clone(this.cache[c]); }
    return out;
  },
  put(d, k, v) {
    this.cache[d + '/' + k] = clone(v);
    if (Store.mode === 'db') Store.write('study:' + d + ':' + k, () => Store.db.doc(this.path(d, k)).set(clone(v)));
    else { const L = Store.local && Store.local.docs[d]; if (L) { L.study = L.study || {}; L.study[k] = clone(v); Store.persist(); } else this.mem[d + '/' + k] = clone(v); }
    Drive.mark(d);
  },
  // changes made in another tab or on another device: cb(key, value)
  watch(d, cb) {
    if (Store.mode !== 'db') return () => {};
    return Store.db.collection('docs/' + d + '/study').onSnapshot(s => { for (const x of s.docs) if (!this.busy(d, x.id)) cb(x.id, plainData(x)); }, () => {});
  }
};

// ---- what every generated page gets: error/blank/height reports, a check that catches wrong numbers (console.assert),
// pointing at a spot, narration through this page's voice, and KaTeX when it writes \( … \)
const VIS_GUARD = '<script>(function(){var n=0;function send(m){if(n++<8)parent.postMessage({type:"frame-error",msg:String(m).slice(0,400)},"*");}' +
  'addEventListener("error",function(e){var t=e.target;if(t&&t!==window&&(t.src||t.href)){send("Could not load "+(t.src||t.href));return;}send((e.message||"Script error")+(e.lineno?" (line "+e.lineno+")":""));},true);' +
  'addEventListener("unhandledrejection",function(e){var r=e.reason;if(r&&/not spoken/.test(r.message||""))return;send("Unhandled promise rejection: "+((r&&r.message)||r));});' +
  'var ca=console.assert;console.assert=function(c){if(!c){send("A built-in check of a number failed: "+[].slice.call(arguments,1).join(" "));}try{ca.apply(console,arguments);}catch(e){}};' +
  'var lh=0;function sz(){var b=document.body,d=document.documentElement;var h=Math.max(b?b.scrollHeight:0,b?b.offsetHeight:0,d.offsetHeight);if(Math.abs(h-lh)>3){lh=h;parent.postMessage({type:"frame-size",h:Math.ceil(h)},"*");}}' +
  'addEventListener("load",function(){sz();setTimeout(sz,500);setTimeout(sz,1500);try{new ResizeObserver(function(){setTimeout(sz,40)}).observe(document.documentElement);}catch(e){}});' +
  'addEventListener("load",function(){setTimeout(function(){var b=document.body;var t=b?((b.innerText||"")+"").trim().length:0;var v=document.querySelectorAll("canvas,svg,img").length;parent.postMessage({type:"frame-loaded",textLen:t,visuals:v},"*");},1200);});})();' + SC_END;
const VIS_BRIDGE = '<script>(function(){var n=0,w={};addEventListener("message",function(e){var d=e.data;if(d&&d.type==="narrate-done"&&w[d.id]){w[d.id](d.ok);delete w[d.id];}});' +
  'function post(m){parent.postMessage(m,"*");}' +
  'window.claudeNarrate={speak:function(t){var id=++n;return new Promise(function(res,rej){w[id]=function(ok){ok?res():rej(new Error("not spoken"));};post({type:"narrate",op:"speak",id:id,text:String(t).slice(0,2000)});});},' +
  'stop:function(){post({type:"narrate",op:"stop"});},pause:function(){post({type:"narrate",op:"pause"});},resume:function(){post({type:"narrate",op:"resume"});}};})();' + SC_END;
const VIS_PICKER = '<script>(function(){var on=false,last=null;' +
  'function txt(el){return ((el.innerText||el.textContent||"")+"").trim().replace(/\\s+/g," ").slice(0,200);}' +
  'function off(){on=false;document.documentElement.style.cursor="";if(last){last.style.outline=last._o||"";last=null;}}' +
  'addEventListener("message",function(e){if(e.data&&e.data.type==="pick"){if(e.data.on){on=true;document.documentElement.style.cursor="crosshair";}else off();}});' +
  'addEventListener("keydown",function(e){if(on&&e.key==="Escape"){off();parent.postMessage({type:"pick-cancel"},"*");}},true);' +
  'document.addEventListener("mouseover",function(e){if(!on)return;if(last)last.style.outline=last._o||"";last=e.target;last._o=last.style.outline;last.style.outline="2px solid #C2410C";},true);' +
  'document.addEventListener("click",function(e){if(!on)return;e.preventDefault();e.stopPropagation();var el=e.target,r=el.getBoundingClientRect();' +
  'var d={tag:el.tagName.toLowerCase(),text:txt(el)};if(el.tagName==="CANVAS"||el.tagName==="svg"||(el.closest&&el.closest("svg"))){d.x=Math.round(100*(e.clientX-r.left)/Math.max(1,r.width));d.y=Math.round(100*(e.clientY-r.top)/Math.max(1,r.height));}' +
  'd.screen=((document.body.innerText||"")+"").replace(/\\s+/g," ").slice(0,1500);off();parent.postMessage({type:"picked",spot:d},"*");},true);})();' + SC_END;
// KaTeX's stylesheet as text, for pages drawn inside sandboxed frames (loaded once; font addresses made absolute)
let _katexCss = '';
fetch('css/katex.css').then(r => r.ok ? r.text() : '').then(t => { const i = t.indexOf('body{counter-reset:katexEqnNo'); _katexCss = (i > 0 ? t.slice(0, i) : t).replace(/url\(\.\.\/fonts\//g, 'url(' + new URL('fonts/', location.href).href); }).catch(() => {});
function frameKatexCss() { return _katexCss; }
function visInject(html) {
  const math = /\\\(|\\\[/.test(String(html || ''));
  return VIS_GUARD + VIS_BRIDGE + VIS_PICKER + (math ? '<style>' + frameKatexCss() + '</style><script src="https://cdnjs.cloudflare.com/ajax/libs/KaTeX/0.16.9/katex.min.js">' + SC_END +
    '<script src="https://cdnjs.cloudflare.com/ajax/libs/KaTeX/0.16.9/contrib/auto-render.min.js">' + SC_END +
    '<script>window.renderMath=function(el){try{renderMathInElement(el||document.body,{delimiters:[{left:"\\\\[",right:"\\\\]",display:true},{left:"\\\\(",right:"\\\\)",display:false}],throwOnError:false})}catch(e){}};document.addEventListener("DOMContentLoaded",function(){window.renderMath()});' + SC_END : '<script>window.renderMath=function(){};' + SC_END);
}
function frameOf(src) { for (const f of document.querySelectorAll('iframe')) if (f.contentWindow === src) return f; return null; }

// ---- narration: pages inside frames can't speak; they ask this page, which has the voice
let _ttsP = null, ttsWarned = false;
const getTTS = () => _ttsP || (_ttsP = (async () => { try { return window.claude && window.claude.use ? await window.claude.use('tts') : null; } catch (e) { return null; } })());
window.addEventListener('message', async (e) => {
  const d = e.data; if (!d || d.type !== 'narrate') return;
  if (!frameOf(e.source)) return;
  const reply = (id, ok) => { try { e.source.postMessage({ type: 'narrate-done', id, ok }, '*'); } catch (er) {} };
  const t = await getTTS();
  if (!t) { if (d.op === 'speak') { reply(d.id, false); if (!ttsWarned) { ttsWarned = true; toast('Narration isn’t available in this browser or app.'); } } return; }
  try {
    if (d.op === 'speak') t.speak(String(d.text || '').slice(0, 2000)).then(() => reply(d.id, true), () => reply(d.id, false));
    else if (d.op === 'stop') t.stop(); else if (d.op === 'pause') t.pause(); else if (d.op === 'resume') t.resume();
  } catch (er) { if (d.op === 'speak') reply(d.id, false); }
});
// reports from generated pages: problems (→ "Fix it"), height (frames grow to their content), and the spot she pointed at
window.addEventListener('message', (e) => {
  const d = e.data; if (!d || !/^(frame-error|frame-loaded|frame-size|picked|pick-cancel)$/.test(d.type)) return;
  const fr = frameOf(e.source); if (!fr) return;
  const v = fr._vis;
  if (d.type === 'frame-size') {
    if (fr.dataset.wid) return; // interactive blocks size themselves (nbWidgetH)
    const k = fr._szn = (fr._szn || 0) + 1; if (k > 14) return; // a page that grows with its own frame would never settle
    const h = Math.max(260, Math.min(2400, Number(d.h) || 0)); if (Math.abs((fr._h || 0) - h) > 4) { fr._h = h; fr.style.height = h + 'px'; }
    return;
  }
  if (!v) { if (d.type !== 'picked') (fr._early = fr._early || []).push(d); return; } // reports that came before the loop was ready
  if (d.type === 'frame-error') v.problem(d.msg);
  else if (d.type === 'frame-loaded') { if (d.textLen < 5 && !d.visuals) v.problem('The page rendered nothing visible.'); }
  else if (d.type === 'picked' && d.spot) v.picked(d.spot);
  else if (d.type === 'pick-cancel') v.setPick(false);
});

const VIS_RULES = '\n\nDesign rules (from what confused this student before):\n' +
  '- One new element per step.\n' +
  '- Every step visibly linked to the previous one: mark the same location in both, and show how one step leads to the next.\n' +
  '- Say what each curve or object is, with a label on the figure itself, before asking her to look at it. Axes have ticks and names.\n' +
  '- Short captions (one or two sentences). Put the reasoning on the figure as labels and numbers, not paragraphs.\n' +
  '- Animation: every step starts exactly where the last one ended, with no jumps. Show the caption first, hold still about a second, then move (ease in-out, 400 to 900 ms). A "Stop after each step" checkbox, on by default, pauses at the start of each step, and the play button then reads "Next step".\n' +
  '- Narration: a "Narrate" checkbox, off by default. Each step has a short spoken text played with window.claudeNarrate.speak(text), which returns a promise that resolves when it has been spoken; a step does not end until its narration has finished. Pause calls window.claudeNarrate.pause(), Play calls .resume(), moving to another step calls .stop(). If speak rejects, carry on silently.\n' +
  '- Controls: play/pause, previous/next step, numbered step buttons, Space and arrow keys; respect prefers-reduced-motion.\n' +
  '- Numbers: compute every number from the real formulas in the notes, never type it in. For each number a caption or label states, add console.assert(Math.abs(computed - stated) <= tolerance, "what is checked") so a wrong number is caught.\n' +
  '- Colour: 5 or 6 CSS custom properties on :root with a prefers-color-scheme dark override and an explicit body background. One accent for the correct object, a clearly different colour (also dashed) for the wrong or naive one, muted neutrals for context.\n' +
  '- Canvas: scale by devicePixelRatio, size it before drawing, redraw on resize.\n' +
  '- Before you answer, mentally run the code: every variable defined, nothing overlapping at 400px width.';
const VIS_FORMAT = '\n\nRules for your reply: ONE complete HTML document only, starting with <!doctype html>. No prose before or after it, no code fences. Inline CSS and vanilla JavaScript; scripts may load only from https://cdnjs.cloudflare.com, pinned to an exact version; no fonts or stylesheets from anywhere. Math in HTML text: LaTeX between \\( and \\) inline, \\[ and \\] for display (KaTeX renders it; after inserting new text with math, call window.renderMath(element)). On canvas write math in Unicode (∇, σ², xₜ, λ). Keep the whole document under about 25 KB: compute curves in a few small functions instead of writing out data. Fit 100% of the width; the frame grows to the page\'s height, so never use 100vh layouts, and keep it under about 720px tall. Never use alert, confirm or prompt. Use the notes\' own symbols and real formulas; no made-up data.';

// ---- the player every new visual runs in (the same one as the hand-built Lecture 16 visuals): Claude writes only the
// animation's own code between the NBVIS markers, so a high-effort call has a small page to write
const VIS_ENGINE = "// ---- shared player: steps with captions, stop after each step, narration that sets the pace, scrubber, keys\nconst $ = (id) => document.getElementById(id);\nconst css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();\nlet _tts = window.claudeNarrate || null;\nfunction fitCanvas(cv) {\n  const r = cv.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;\n  cv.width = Math.max(1, Math.round(r.width * dpr)); cv.height = Math.max(1, Math.round(r.height * dpr));\n  const ctx = cv.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); return { ctx, w: r.width, h: r.height };\n}\nconst npdf = (x, m, v) => Math.exp(-(x - m) * (x - m) / (2 * v)) / Math.sqrt(2 * Math.PI * v);\n// an axis box: X/Y maps, grid, ticks, a label in the corner\nfunction axes(ctx, box, o) {\n  const { x, y, w, h } = box, pl = o.pl || 34, pb = 22, pr = 10, pt = 10;\n  const X = (v) => x + pl + (v - o.x0) / (o.x1 - o.x0) * (w - pl - pr);\n  const Y = (v) => y + pt + (1 - (v - o.y0) / (o.y1 - o.y0)) * (h - pt - pb);\n  ctx.save(); ctx.globalAlpha = o.alpha == null ? 1 : o.alpha;\n  ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, monospace'; ctx.textBaseline = 'middle';\n  ctx.strokeStyle = css('--grid'); ctx.lineWidth = 1; ctx.fillStyle = css('--muted');\n  for (const xv of o.xticks || []) { ctx.beginPath(); ctx.moveTo(X(xv), Y(o.y0)); ctx.lineTo(X(xv), Y(o.y1)); ctx.stroke(); ctx.textAlign = 'center'; ctx.fillText(String(xv).replace('-', '−'), X(xv), Y(o.y0) + 12); }\n  for (const yv of o.yticks || []) { ctx.beginPath(); ctx.moveTo(X(o.x0), Y(yv)); ctx.lineTo(X(o.x1), Y(yv)); ctx.stroke(); ctx.textAlign = 'right'; ctx.fillText(String(yv).replace('-', '−'), X(o.x0) - 5, Y(yv)); }\n  ctx.strokeStyle = css('--axis'); const y0 = Math.max(o.y0, Math.min(o.y1, 0)); ctx.beginPath(); ctx.moveTo(X(o.x0), Y(y0)); ctx.lineTo(X(o.x1), Y(y0)); ctx.stroke();\n  if (o.label) { ctx.fillStyle = css('--ink'); ctx.textAlign = 'left'; ctx.font = '600 12px system-ui, -apple-system, sans-serif'; ctx.fillText(o.label, X(o.x0) + 6, y + pt + 6); }\n  if (o.xname) { ctx.fillStyle = css('--muted'); ctx.textAlign = 'right'; ctx.font = '12px system-ui, sans-serif'; ctx.fillText(o.xname, X(o.x1), Y(o.y0) - 9); }\n  ctx.restore();\n  return { X, Y, o };\n}\nfunction curve(ctx, P, f, st) {\n  const o = P.o, N = 300; ctx.save(); ctx.globalAlpha = st.alpha == null ? 1 : st.alpha;\n  const x0 = st.from == null ? o.x0 : st.from, x1 = st.to == null ? o.x1 : st.to;\n  const pts = []; for (let i = 0; i <= N; i++) { const xv = x0 + (x1 - x0) * i / N; pts.push([P.X(xv), P.Y(Math.max(o.y0, Math.min(o.y1, f(xv))))]); }\n  if (st.fill) { ctx.fillStyle = st.fill; ctx.beginPath(); ctx.moveTo(pts[0][0], P.Y(Math.max(o.y0, 0))); for (const p of pts) ctx.lineTo(p[0], p[1]); ctx.lineTo(pts[N][0], P.Y(Math.max(o.y0, 0))); ctx.closePath(); ctx.fill(); }\n  if (st.color) { ctx.strokeStyle = st.color; ctx.lineWidth = st.width || 2; ctx.setLineDash(st.dash || []); ctx.beginPath(); pts.forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])); ctx.stroke(); }\n  ctx.restore();\n}\nfunction tag(ctx, txt, x, y, color, align, alpha) { ctx.save(); ctx.globalAlpha = alpha == null ? 1 : alpha; ctx.font = '600 12.5px system-ui, -apple-system, sans-serif'; ctx.fillStyle = color; ctx.textAlign = align || 'center'; ctx.textBaseline = 'middle'; ctx.fillText(txt, x, y); ctx.restore(); }\nfunction dot(ctx, x, y, r, color, alpha) { ctx.save(); ctx.globalAlpha = alpha == null ? 1 : alpha; ctx.fillStyle = color; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); ctx.restore(); }\nfunction vguide(ctx, x, y0, y1, alpha) { ctx.save(); ctx.globalAlpha = alpha == null ? 1 : alpha; ctx.strokeStyle = css('--muted'); ctx.setLineDash([2, 4]); ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(x, y0); ctx.lineTo(x, y1); ctx.stroke(); ctx.restore(); }\nfunction line(ctx, x0, y0, x1, y1, color, width, dash, alpha) { ctx.save(); ctx.globalAlpha = alpha == null ? 1 : alpha; ctx.strokeStyle = color; ctx.lineWidth = width || 2; ctx.setLineDash(dash || []); ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke(); ctx.restore(); }\nfunction arrow(ctx, x0, y0, x1, y1, color, alpha) { line(ctx, x0, y0, x1, y1, color, 1.8, [], alpha); const a = Math.atan2(y1 - y0, x1 - x0); ctx.save(); ctx.globalAlpha = alpha == null ? 1 : alpha; ctx.fillStyle = color; ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x1 - 9 * Math.cos(a - 0.4), y1 - 9 * Math.sin(a - 0.4)); ctx.lineTo(x1 - 9 * Math.cos(a + 0.4), y1 - 9 * Math.sin(a + 0.4)); ctx.closePath(); ctx.fill(); ctx.restore(); }\nconst lerp = (a, b, u) => a + (b - a) * u;\n\nfunction player(SCENES, DRAW) {\n  const LEAD = 1.2, HOLD = 0.8;\n  const STARTS = []; { let a = 0; for (const s of SCENES) { STARTS.push(a); a += s.d; } }\n  const TOTAL = SCENES.reduce((a, s) => a + s.d, 0);\n  const A = {\n    t: 0, playing: false, raf: 0, last: 0, speed: 1, narrate: false, scene: -1, stopEach: true, sayTok: 0,\n    mount(el) {\n      el.innerHTML =\n        '<canvas id=\"anC\" class=\"cv an-cv\" aria-label=\"Animated explainer\"><\/canvas>' +\n        '<p class=\"cap\" id=\"anCap\" aria-live=\"polite\"><\/p>' +\n        '<div class=\"anctl\"><button type=\"button\" class=\"btn go\" id=\"anPlay\">Play<\/button>' +\n        '<button type=\"button\" class=\"btn sm\" id=\"anPrev\" aria-label=\"Previous step\">◀<\/button><button type=\"button\" class=\"btn sm\" id=\"anNext\" aria-label=\"Next step\">▶<\/button>' +\n        '<input type=\"range\" id=\"anScrub\" min=\"0\" max=\"' + TOTAL * 1000 + '\" step=\"10\" value=\"0\" aria-label=\"Position in the animation\">' +\n        '<select id=\"anSpeed\" aria-label=\"Speed\"><option value=\"0.5\">0.5×<\/option><option value=\"1\" selected>1×<\/option><option value=\"1.5\">1.5×<\/option><\/select><\/div>' +\n        '<div class=\"anctl\"><label class=\"chk\"><input type=\"checkbox\" id=\"anStop\" checked> Stop after each step<\/label><label class=\"chk\"><input type=\"checkbox\" id=\"anNar\"> Narrate<\/label><span class=\"hint\">Space plays and pauses; ← → move between steps.<\/span><\/div>' +\n        '<div class=\"dots\" id=\"anDots\">' + SCENES.map((s, i) => '<button type=\"button\" data-i=\"' + i + '\" aria-label=\"Step ' + (i + 1) + '\">' + (i + 1) + '<\/button>').join('') + '<\/div>';\n      $('anPlay').onclick = () => this.playing ? this.pause() : this.play();\n      $('anPrev').onclick = () => this.jump(Math.max(0, this.sceneAt(this.t).i - 1));\n      $('anNext').onclick = () => this.jump(Math.min(SCENES.length - 1, this.sceneAt(this.t).i + 1));\n      $('anScrub').oninput = (e) => { this.hush(); this.t = +e.target.value / 1000; this.pause(); this.draw(); };\n      $('anSpeed').onchange = (e) => { this.speed = +e.target.value; };\n      $('anStop').onchange = (e) => { this.stopEach = e.target.checked; };\n      $('anDots').onclick = (e) => { const b = e.target.closest('button'); if (b) this.jump(+b.dataset.i); };\n      $('anNar').onchange = (e) => { this.narrate = e.target.checked && !!_tts; if (this.narrate) this.say(this.sceneAt(this.t).i); else this.hush(); };\n      if (!_tts) $('anNar').closest('label').hidden = true;\n      document.addEventListener('keydown', (e) => {\n        if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName || '') && e.target.type !== 'range' && e.target.type !== 'checkbox') return;\n        if (e.key === ' ') { e.preventDefault(); this.playing ? this.pause() : this.play(); }\n        else if (e.key === 'ArrowRight') { e.preventDefault(); $('anNext').click(); }\n        else if (e.key === 'ArrowLeft') { e.preventDefault(); $('anPrev').click(); }\n      });\n      new ResizeObserver(() => this.draw()).observe(el);\n      if (window.matchMedia) window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => this.draw());\n      this.draw();\n    },\n    say(i) {\n      if (!this.narrate || !_tts) { this.speaking = false; return; }\n      const tok = ++this.sayTok; this.speaking = true; this.speechPaused = false; this.spokenScene = i;\n      const done = () => { if (tok === this.sayTok) this.speaking = false; };\n      _tts.speak(SCENES[i].say).then(done, done);\n    },\n    hush() { this.sayTok++; this.speaking = false; this.speechPaused = false; if (_tts && this.narrate) { try { _tts.stop(); } catch (e) {} } },\n    sceneAt(t) {\n      for (let i = SCENES.length - 1; i >= 0; i--) if (t >= STARTS[i] - 1e-9) { const s = SCENES[i], local = t - STARTS[i]; return { i, p: Math.min(1, Math.max(0, (local - LEAD) / Math.max(0.1, s.d - LEAD - HOLD))) }; }\n      return { i: 0, p: 0 };\n    },\n    jump(i) { this.hush(); if (this.playing) this.pause(); this.t = STARTS[i]; this.scene = -1; this.draw(); },\n    play() {\n      if (this.t >= TOTAL - 0.01) this.t = 0;\n      const startScene = this.sceneAt(this.t).i;\n      this.playing = true; $('anPlay').textContent = 'Pause'; this.last = performance.now();\n      if (this.narrate && _tts && this.speechPaused && this.spokenScene === startScene) { try { _tts.resume(); } catch (e) {} this.speechPaused = false; } else this.say(startScene);\n      const step = (now) => {\n        if (!this.playing) return;\n        const before = this.sceneAt(this.t).i;\n        let nt = Math.min(TOTAL, this.t + (now - this.last) / 1000 * this.speed); this.last = now;\n        const end = before + 1 < SCENES.length ? STARTS[before + 1] : TOTAL;\n        if (this.speaking && nt >= end - 0.02) nt = end - 0.02; // a step does not end until its narration has finished\n        this.t = nt;\n        const after = this.sceneAt(this.t).i;\n        if (after !== before && this.stopEach) { this.t = STARTS[after]; this.pause(true); this.draw(); return; }\n        this.draw();\n        if (this.t >= TOTAL - 0.021 && !this.speaking) { this.t = TOTAL; this.draw(); this.pause(); return; }\n        this.raf = requestAnimationFrame(step);\n      };\n      this.raf = requestAnimationFrame(step);\n    },\n    pause(atBoundary) {\n      if (!atBoundary && this.playing && this.speaking && _tts) { try { _tts.pause(); this.speechPaused = true; } catch (e) {} }\n      this.playing = false; cancelAnimationFrame(this.raf);\n      const b = $('anPlay'); if (b) b.textContent = atBoundary ? 'Next step' : (this.t >= TOTAL - 0.01 ? 'Replay' : 'Play');\n    },\n    draw() {\n      const cv = $('anC'); if (!cv) return;\n      const { i, p } = this.sceneAt(this.t);\n      if (i !== this.scene) {\n        this.scene = i; $('anCap').textContent = 'Step ' + (i + 1) + ' of ' + SCENES.length + ' · ' + SCENES[i].cap;\n        $('anDots').querySelectorAll('button').forEach((b, k) => b.setAttribute('aria-current', String(k === i)));\n        if (this.playing) this.say(i);\n      }\n      $('anScrub').value = Math.round(this.t * 1000);\n      const ease = (u) => u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;\n      const G = fitCanvas(cv); G.ctx.clearRect(0, 0, G.w, G.h);\n      DRAW(G.ctx, G, SCENES[i].at(ease(p)), i);\n    }\n  };\n  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) A.speed = 1.5;\n  return A;\n}\n";
const VIS_HEAD = "<!doctype html>\n<html lang=\"en\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">\n<title>{TITLE}<\/title>\n<style>\n:root { --paper:#FFFFFF; --ink:#1B2430; --muted:#5C6773; --line:#D9DEE4; --line-2:#E8ECF0; --accent:#2F5D8A; --accent-ink:#FFFFFF;\n  --target:#2F5D8A; --naive:#C2410C; --base-line:#9AA4AF; --base-fill:rgba(120,132,146,.16); --grid:#EEF1F4; --axis:#C9D0D8; --cand:#7A3E9D; }\n@media (prefers-color-scheme: dark) { :root { --paper:#171C23; --ink:#E4E9EF; --muted:#9AA6B2; --line:#2B333D; --line-2:#232A33; --accent:#86AEDB; --accent-ink:#0F1318;\n  --target:#86AEDB; --naive:#F08A5D; --base-line:#6B7683; --base-fill:rgba(140,152,166,.16); --grid:#20262E; --axis:#39424D; --cand:#C99BE6; color-scheme: dark; } }\n* { box-sizing: border-box; }\nbody { margin: 0; padding: 14px 16px 18px; background: var(--paper); color: var(--ink); font: 15px/1.5 system-ui, -apple-system, \"Segoe UI\", sans-serif; }\nh1 { font-size: 18px; margin: 0 0 2px; text-wrap: balance; }\n.sub { color: var(--muted); font-size: 13.5px; margin: 0 0 10px; }\n.cv { display: block; width: 100%; }\n.an-cv { height: min(78vw, 470px); border: 1px solid var(--line-2); border-radius: 8px; }\n.cap { min-height: 3em; margin: 10px 0 6px; font-size: 16px; font-family: Georgia, \"Iowan Old Style\", serif; }\n.anctl { display: flex; flex-wrap: wrap; gap: 8px 14px; align-items: center; margin-top: 6px; }\n.anctl input[type=\"range\"] { flex: 1 1 160px; min-width: 0; accent-color: var(--accent); }\n.anctl select { border: 1px solid var(--line); border-radius: 7px; padding: 4px 6px; background: var(--paper); color: var(--ink); }\n.btn { border: 1px solid var(--line); background: var(--paper); color: var(--ink); border-radius: 7px; padding: 7px 13px; cursor: pointer; font: inherit; font-weight: 500; }\n.btn.go { background: var(--accent); border-color: var(--accent); color: var(--accent-ink); }\n.btn.sm { padding: 4px 10px; font-size: 13px; }\nlabel.chk { display: inline-flex; gap: 6px; align-items: center; font-size: 14px; cursor: pointer; }\n.hint { color: var(--muted); font-size: 13px; }\n.dots { display: flex; gap: 6px; margin-top: 10px; flex-wrap: wrap; }\n.dots button { width: 30px; height: 30px; border-radius: 50%; border: 1px solid var(--line); background: var(--paper); color: var(--ink); cursor: pointer; font: 500 13px ui-monospace, monospace; }\n.dots button[aria-current=\"true\"] { background: var(--accent); color: var(--accent-ink); border-color: var(--accent); }\n:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }\n";
const escTxt = (s) => String(s == null ? '' : s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
const jsSafe = (s) => String(s || '').replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');
function visPage(title, sub, body) {
  return VIS_HEAD.replace('{TITLE}', escTxt(title)) + '</style></head><body>\n<h1>' + escTxt(title) + '</h1>\n<p class="sub">' + escTxt(sub) + (sub ? ' ' : '') + 'Press Play; it stops after each step.</p>\n<div id="root"></div>\n<script>\n(function(){\n\'use strict\';\n' + VIS_ENGINE + '\n/*NBVIS-BODY*/\n' + jsSafe(body) + '\n/*NBVIS-END*/\nplayer(SCENES, DRAW).mount($(\'root\'));\n})();\n</' + 'script>\n</body></html>\n';
}
function visBody(html) { const m = String(html || '').match(/\/\*NBVIS-BODY\*\/\n?([\s\S]*?)\n?\/\*NBVIS-END\*\//); return m ? m[1] : null; }
function visRewrap(html, body) { return String(html).replace(/(\/\*NBVIS-BODY\*\/\n?)[\s\S]*?(\n?\/\*NBVIS-END\*\/)/, (m, a, b) => a + jsSafe(body) + b); }
function cleanJS(t) { let s = String(t || '').trim(); const m = s.match(/```(?:js|javascript)?\s*([\s\S]*?)```/i); if (m) s = m[1].trim(); s = s.replace(/^\s*<script[^>]*>|<\/script>\s*$/gi, ''); return s.trim(); }
STUDY_ERR.not_js = 'Claude’s answer wasn’t the animation code.';
const VIS_API = '\n\nThe page around your code is already written: a canvas about 470px tall at full width, the caption line, the controls (play/pause, previous/next, scrubber, numbered steps, Space and arrow keys), "Stop after each step" (on by default) and narration (each step\'s "say" is spoken, and a step does not end until it has been). You write ONLY the JavaScript that defines the model, SCENES and DRAW.\n' +
  'Define: const SCENES = [{ d: seconds (5 to 8), cap: caption, 1 or 2 sentences, Unicode math (∇, σ², xₜ, q*), no LaTeX, no braces, say: the spoken text in plain words without symbols, at: (u) => state }]. u runs 0 → 1 (already eased) while the step plays; state is a plain object of numbers. Continuity: SCENES[i].at(0) must equal SCENES[i - 1].at(1) for every key; a new element fades in by letting its alpha go 0 → 1.\n' +
  'Define: function DRAW(ctx, G, S, i) draws state S on the canvas (already cleared; G.w × G.h CSS pixels; i = step index).\n' +
  'Helpers you can call: npdf(x, mean, variance); lerp(a, b, u); css(\'--name\') for colours: --target (the correct object, solid), --naive (the wrong or naive one, draw it dashed), --cand (a third object), --base-line and --base-fill (context), --ink and --muted (text), --grid, --axis; P = axes(ctx, {x, y, w, h}, {x0, x1, y0, y1, xticks, yticks, label, xname, alpha}) draws a grid with ticks and returns {X, Y} maps from data to pixels; curve(ctx, P, f, {color, width, dash, fill, alpha, from, to}); line(ctx, x0, y0, x1, y1, color, width, dash, alpha); arrow(ctx, x0, y0, x1, y1, color, alpha); dot(ctx, x, y, r, color, alpha); tag(ctx, text, x, y, color, align, alpha) for a label on the figure; vguide(ctx, x, y0, y1, alpha) for a dotted line linking the same place in two panels.\n' +
  'Label every curve and object on the figure, next to it; nothing may overlap at 400px width. For every number a caption or label states, compute it in code and add console.assert(Math.abs(computed - stated) <= tolerance, "what is checked"). Keep the code under about 10 KB.';
const VIS_PLAN_HEAD = 'You are planning ONE animated explainer, in the style of a 3Blue1Brown video, of a single core idea from a graduate student\'s lecture notes. A second step will write the code from your plan, so make the plan complete and exact. She will refine the result by pointing at what confuses her.\n' +
  'Choose the smallest concrete example from the notes (or the simplest one consistent with them) in which every quantity has a closed form or a cheap computation. Plan 4 to 7 steps: one new element per step, each starting exactly where the last ended. Decide the canvas layout (for example: top panel densities over x, bottom panel the score against m) and keep the same location marked in both panels.\n' +
  'Reply with only JSON: {"title": the question the animation answers, under 60 characters, "sub": one sentence giving the setting (distributions, parameters), "model": the formulas the code must compute, in Unicode, "layout": the panels, their axes and ranges, "steps": [{"adds": the one new element, "cap": the caption (1 or 2 sentences, Unicode math, no LaTeX), "say": the spoken text in plain words, "state": what is on screen at the end of the step and what moves during it, "numbers": [{"what": …, "value": number, "how": the formula}]}]}. Compute every value yourself and check it twice.';
const VIS_CODE_HEAD = 'Write the code for an animated explainer, in the style of a 3Blue1Brown video, of one core idea from a graduate student\'s lecture notes.' + VIS_API + '\nReply with ONLY the JavaScript: no HTML, no <script> tags, no code fences, no prose.';

const DECK_ENGINE = "// ---- deck-style figure: a layout check, and (for animated ones) a player that builds the figure up step by step\n(function () {\n  'use strict';\n  const svg = document.querySelector('#fig svg'); if (!svg) return;\n  const report = (m) => { try { parent.postMessage({ type: 'frame-error', msg: String(m).slice(0, 400) }, '*'); } catch (e) {} };\n  const hidden = (el) => { for (let x = el; x && x !== svg; x = x.parentNode) if (x.style && x.style.visibility === 'hidden') return true; return false; };\n  // labels that overlap each other or run off the figure are reported, so a new figure is fixed once automatically\n  function layoutCheck() {\n    const S = svg.getBoundingClientRect(); if (!S.width) return;\n    const T = [...svg.querySelectorAll('text')].filter(t => t.textContent.trim() && !t.closest('defs,[data-out],[data-flow]') && !hidden(t))\n      .map(t => ({ t, r: t.getBoundingClientRect(), s: t.textContent.trim().slice(0, 40) })).filter(x => x.r.width > 0);\n    const out = [], tol = 2;\n    for (const x of T) {\n      if (x.r.left < S.left - tol) out.push('“' + x.s + '” runs past the left edge of the figure');\n      else if (x.r.right > S.right + tol) out.push('“' + x.s + '” runs past the right edge of the figure');\n      if (x.r.top < S.top - tol || x.r.bottom > S.bottom + tol) out.push('“' + x.s + '” is cut off at the ' + (x.r.top < S.top - tol ? 'top' : 'bottom') + ' of the figure');\n    }\n    for (let i = 0; i < T.length; i++) for (let j = i + 1; j < T.length; j++) {\n      const a = T[i].r, b = T[j].r; const w = Math.min(a.right, b.right) - Math.max(a.left, b.left), h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);\n      if (w > 1 && h > 1 && w * h > 0.2 * Math.min(a.width * a.height, b.width * b.height)) out.push('labels “' + T[i].s + '” and “' + T[j].s + '” overlap');\n    }\n    if (out.length) report('Layout: ' + out.slice(0, 4).join('; ') + (out.length > 4 ? ' (and ' + (out.length - 4) + ' more)' : '') + '. Move or shorten those labels.');\n  }\n  const ready = (document.fonts && document.fonts.ready) ? document.fonts.ready : Promise.resolve();\n  const ctl = document.getElementById('ctl'), cap = document.getElementById('cap');\n  let STEPS = []; const se = document.getElementById('nbsteps');\n  if (se) { try { STEPS = JSON.parse(se.textContent); if (!Array.isArray(STEPS)) STEPS = []; } catch (e) { report('The list of steps (nbsteps) is not valid JSON: ' + e.message); } }\n  const stepOf = (e) => +e.getAttribute('data-step') || 0, outOf = (e) => +e.getAttribute('data-out') || 0;\n  const N = Math.max(STEPS.length, 0, ...[...svg.querySelectorAll('[data-step]')].map(stepOf));\n  if (!ctl || !N) { ready.then(() => setTimeout(layoutCheck, 250)); if (ctl) ctl.remove(); if (cap) cap.remove(); return; } // a still figure\n  if (STEPS.length && STEPS.length !== N) report('The figure has ' + N + ' steps (data-step) but nbsteps lists ' + STEPS.length + ' captions.');\n  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;\n  const tts = window.claudeNarrate || null;\n  let cur = N, fresh = true, playing = false, token = 0, stopEach = true, narrate = false;\n  const wait = (ms) => new Promise(r => setTimeout(r, ms));\n  const pathOf = (m) => { const id = m.getAttribute('data-flow'); let p = null; try { p = svg.querySelector('#' + CSS.escape(id)); } catch (e) {} return p && p.getTotalLength ? p : null; };\n  const baseOf = (m) => { if (m.dataset.base == null) m.dataset.base = m.getAttribute('transform') || ''; return m.dataset.base; };\n  for (const m of svg.querySelectorAll('[data-flow]')) if (!pathOf(m)) report('data-flow=\"' + m.getAttribute('data-flow') + '\" names no <path> with that id.');\n  for (const t of svg.querySelectorAll('[data-count]')) t.dataset.final = t.textContent;\n  function visibleAt(e, k) { const s = stepOf(e), o = outOf(e); return (!s || s <= k) && (!o || k < o); }\n  function paint(k) { // the figure as it stands at the end of step k, with nothing moving\n    for (const e of svg.querySelectorAll('[data-step],[data-out]')) e.style.visibility = visibleAt(e, k) ? '' : 'hidden';\n    for (const m of svg.querySelectorAll('[data-flow]')) {\n      const p = pathOf(m), base = baseOf(m); if (!p) continue;\n      if (stepOf(m) && stepOf(m) <= k) {\n        if (m.getAttribute('data-flow-end') === 'hide') m.style.visibility = 'hidden';\n        else { const a = p.getPointAtLength(0), z = p.getPointAtLength(p.getTotalLength()); m.setAttribute('transform', 'translate(' + (z.x - a.x).toFixed(2) + ' ' + (z.y - a.y).toFixed(2) + ') ' + base); }\n      } else m.setAttribute('transform', base);\n    }\n    for (const t of svg.querySelectorAll('[data-count]')) t.textContent = t.dataset.final;\n    for (const a of svg.getAnimations ? svg.getAnimations({ subtree: true }) : []) a.finish();\n  }\n  function countUp(t, delay, my) {\n    const v = parseFloat(t.getAttribute('data-count')); if (!isFinite(v)) return; const dp = +t.getAttribute('data-dp') || 0, fin = t.dataset.final;\n    const re = /[−-]?\\d+(?:[.,]\\d+)?/; if (!re.test(fin)) return; const t0 = performance.now() + delay;\n    const fr = (now) => { if (my !== token) { t.textContent = fin; return; } const u = Math.min(1, Math.max(0, (now - t0) / 700)); t.textContent = u >= 1 ? fin : fin.replace(re, (v * (1 - Math.pow(1 - u, 3))).toFixed(dp).replace('-', '−')); if (u < 1) requestAnimationFrame(fr); };\n    t.textContent = fin.replace(re, (0).toFixed(dp)); requestAnimationFrame(fr);\n  }\n  function flow(m, p, dur, delay, my) {\n    const L = p.getTotalLength(), a = p.getPointAtLength(0), base = baseOf(m), t0 = performance.now() + delay;\n    m.style.visibility = ''; m.setAttribute('transform', base);\n    const fr = (now) => {\n      if (my !== token) return; let u = Math.min(1, Math.max(0, (now - t0) / dur)); u = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;\n      const q = p.getPointAtLength(u * L); m.setAttribute('transform', 'translate(' + (q.x - a.x).toFixed(2) + ' ' + (q.y - a.y).toFixed(2) + ') ' + base);\n      if (now - t0 < dur) requestAnimationFrame(fr); else if (m.getAttribute('data-flow-end') === 'hide') m.style.visibility = 'hidden';\n    };\n    requestAnimationFrame(fr);\n  }\n  // step k arrives: its parts rise in one after another, values travel along their paths, numbers count up; returns how long that takes\n  function enter(k, my) {\n    const sel = '[data-step=\"' + k + '\"]';\n    const parts = [...svg.querySelectorAll(sel)].filter(e => !e.hasAttribute('data-flow') && !(e.parentElement && e.parentElement.closest(sel)));\n    parts.sort((x, y) => (+x.getAttribute('data-i') || 0) - (+y.getAttribute('data-i') || 0));\n    let end = 0;\n    parts.forEach((e, j) => {\n      const d = (e.hasAttribute('data-i') ? +e.getAttribute('data-i') : j) * 160; end = Math.max(end, d + 520);\n      try { e.animate([{ opacity: 0, translate: '0 8px' }, { opacity: 1, translate: '0 0' }], { duration: 520, delay: d, easing: 'cubic-bezier(.2,.7,.2,1)', fill: 'backwards' }); } catch (er) {}\n      for (const t of e.matches('[data-count]') ? [e] : e.querySelectorAll('[data-count]')) countUp(t, d + 150, my);\n    });\n    for (const m of svg.querySelectorAll('[data-flow]' + sel)) {\n      const p = pathOf(m); if (!p) continue; const dur = (+m.getAttribute('data-dur') || 1.4) * 1000, d = (+m.getAttribute('data-i') || 0) * 160 + 350;\n      flow(m, p, dur, d, my); end = Math.max(end, d + dur);\n    }\n    return end;\n  }\n  // ---- controls\n  ctl.innerHTML = '<button class=\"go\" data-k=\"play\"><\/button><button data-k=\"prev\" aria-label=\"Previous step\">‹<\/button><button data-k=\"next\" aria-label=\"Next step\">›<\/button>' +\n    '<span class=\"dots\">' + Array.from({ length: N }, (_, i) => '<button data-k=\"dot\" data-n=\"' + (i + 1) + '\" aria-label=\"Step ' + (i + 1) + '\">' + (i + 1) + '<\/button>').join('') + '<button data-k=\"all\" title=\"The whole figure\">All<\/button><\/span><span class=\"grow\"><\/span>' +\n    '<label><input type=\"checkbox\" data-k=\"stop\" checked> Stop after each step<\/label>' + (tts ? '<label><input type=\"checkbox\" data-k=\"narr\"> Narrate<\/label>' : '');\n  const btn = ctl.querySelector('[data-k=\"play\"]');\n  function upd() {\n    btn.textContent = playing ? '❚❚ Pause' : fresh ? '▶ Build it up' : cur >= N ? '↺ Play again' : stopEach ? 'Next step ▶' : '▶ Play';\n    ctl.querySelectorAll('[data-k=\"dot\"]').forEach(b => b.setAttribute('aria-current', String(!fresh && +b.dataset.n === cur)));\n    const all = ctl.querySelector('[data-k=\"all\"]'); if (all) all.setAttribute('aria-current', String(fresh));\n    const s = STEPS[cur - 1] || {};\n    cap.innerHTML = fresh ? '<b>The whole picture.<\/b> Press ▶ to build it up one step at a time.' : '<b>' + cur + ' / ' + N + '<\/b> ' + esc(s.cap || '');\n  }\n  function esc(s) { return String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c])); }\n  function hush() { if (tts) { try { tts.stop(); } catch (e) {} } }\n  function speak(k, my) { const s = STEPS[k - 1] || {}; if (!narrate || !tts || my !== token) return Promise.resolve(); return tts.speak(s.say || s.cap || '').catch(() => {}); }\n  function show(k, isFresh) { token++; playing = false; hush(); fresh = !!isFresh; cur = Math.max(1, Math.min(N, k)); paint(fresh ? N : cur); upd(); }\n  async function playStep(k) {\n    const my = ++token; fresh = false; cur = k; paint(k - 1); paint(k); upd();\n    const d = reduce ? 0 : enter(k, my); const s = STEPS[k - 1] || {};\n    await Promise.all([wait(Math.max(d + 700, (+s.d || 0) * 1000, reduce ? 0 : 1600)), speak(k, my)]);\n    return my === token;\n  }\n  async function play() {\n    if (playing) { playing = false; token++; hush(); paint(cur); upd(); return; }\n    playing = true; let k = fresh || cur >= N ? 1 : cur + 1; upd();\n    while (playing) {\n      const ok = await playStep(k); if (!ok) return;\n      if (k >= N || stopEach) { playing = false; upd(); return; }\n      k++;\n    }\n  }\n  ctl.addEventListener('click', (e) => {\n    const b = e.target.closest('button[data-k]'); if (!b) return; const k = b.dataset.k;\n    if (k === 'play') play();\n    else if (k === 'prev') show(fresh ? 1 : cur - 1);\n    else if (k === 'next') { if (fresh) { playing = false; playStep(1).then(() => upd()); } else if (cur < N) { playing = false; playStep(cur + 1).then(() => upd()); } }\n    else if (k === 'dot') show(+b.dataset.n);\n    else if (k === 'all') show(N, true);\n  });\n  ctl.addEventListener('change', (e) => { const k = e.target.dataset.k; if (k === 'stop') { stopEach = e.target.checked; upd(); } else if (k === 'narr') { narrate = e.target.checked; if (!narrate) hush(); } });\n  addEventListener('keydown', (e) => {\n    if (e.target.closest && e.target.closest('input,textarea')) return;\n    if (e.key === ' ') { e.preventDefault(); play(); } else if (e.key === 'ArrowRight') { e.preventDefault(); ctl.querySelector('[data-k=\"next\"]').click(); } else if (e.key === 'ArrowLeft') { e.preventDefault(); show(fresh ? 1 : cur - 1); }\n  });\n  paint(N); upd(); ready.then(() => setTimeout(layoutCheck, 250));\n})();\n";
// ---- visuals in the style of her own slide deck ("Rough-First Text: Catch-Up Deck"; Nov 26, user: "create animated visuals, or another one
// that is create visuals … the same level of quality as the ones in my catch up text rough draft slides"): numbered stages with a worked
// example drawn as cells, bars and numbers, short captions, one legend, one dark takeaway bar. Claude writes only the <svg> (and, for an
// animated one, which step each part arrives in); the notebook supplies the page, the player and a check for clipped or overlapping labels.
const DECK_STYLE = '\n\nThe look: copy it exactly. It is the look of her own slide deck, which she likes.\n' +
  '- One <svg viewBox="0 0 680 H" width="100%" font-family="Inter, \'Helvetica Neue\', Arial, sans-serif"> with H between 280 and 620. The page behind it is #F7F5F0; do not paint a full-size background. The page already shows the eyebrow and the title above the figure, so the figure does not repeat them.\n' +
  '- Colours (hex only): ink #15213A (stage heads, key text, dark boxes); muted #4A5568 (captions, arrows); rule #D5CFC3 (thin borders); panel #ECE7DD; blue #2F6DB0 with fill #DCE7F4 (the inputs and the main object); orange #D2601F with fill #FBE3D6, orange text #A8480F and light orange #F29A5C (what is new, the answer, the one thing to notice; use it sparingly); neutral #E2DCD0 and #C9C2B4; off-white #FBFAF7. Anything blank or not yet known is dashed (stroke #B5AE9F, stroke-dasharray 6 4) with a "?". For values with a sign, a blue-to-orange scale (#6B96C3 … #F3E6DB … #D97E49) with a one-line legend of small swatches.\n' +
  '- Grammar: the idea as 3 to 5 numbered stages, left to right (two rows when there are more than 4). Each stage: a head "1 · Verb phrase" (15px, weight 700, ink), a small drawing of the worked example (cells for vectors or tokens, little bars for odds or sizes, the actual numbers), and a caption of 1 to 3 short lines (13px, muted) under it. Arrows between stages: 2.5px #4A5568 with a small triangular arrowhead <marker>; label an arrow with what it does ("softmax", "take slot 1") in 12px weight 600. A result that feeds the next round goes back as a dashed orange line with a label. When the idea contrasts two procedures (the right one and the tempting or naive one, before and after), add two side-by-side panels below the stages: the neutral one fill #F7F5F0 with a #D5CFC3 border, the one to remember fill #FBEFE6 with a #D2601F border; each has a bold coloured heading (blue #2F6DB0 / orange #A8480F, 14px) and 2 or 3 short lines (13px ink). End with ONE takeaway bar: a rect rx 10 fill #15213A across the full width, one sentence in #F7F5F0 (14px) whose key phrase is a <tspan> in #F29A5C, weight 600.\n' +
  '- Concrete, not abstract: a tiny worked example with real values, computed from the notes\' formulas and checked twice. Show the quantities themselves, not boxes with names. Small multiples of the same drawing make change visible.\n' +
  '- Text sizes only 12 (minor labels), 13 (captions), 14 (panel text), 15 (stage heads) and 18 to 22 (a big number). Never smaller than 12. A line of text is about 0.56 × font-size wide per character: break captions into separate <text> lines (same x, y + 1.35 × size), keep every line inside its own column, and leave 12px between columns. Nothing overlaps and nothing runs past the edges; leave 6px of margin inside the viewBox.\n' +
  '- Math in Unicode (μ, σ², xₜ, ∇, ≤, ∑, ŷ, →), never LaTeX or $.\n' +
  '- Plain SVG only: rect, line, path, polyline, circle, text, tspan, g, defs and marker. Absolute coordinates, no transform attributes, no foreignObject, no images, no <style>, no CSS animation, no script inside the svg. Give the svg an aria-label that describes the whole figure.';
const DECK_ANIM = '\n\nIt is an animated figure: the notebook\'s player builds it up step by step (play, next, previous, "stop after each step", narration). You mark when each part arrives:\n' +
  '- data-step="k" (k = 1, 2, …) on the <g> of each stage, together with its incoming arrow and its labels, so step k adds stage k. The contrast panels and the takeaway bar arrive in the last step or two. Parts that are always visible get no data-step.\n' +
  '- Inside a step, data-i="0", "1", "2"… on the parts sets the order they rise in (about 160 ms apart).\n' +
  '- Motion where it explains something: a small marker (a circle, or a <g> of cells) with data-step="k" data-flow="ID" travels along the <path id="ID"> during step k, for example a value moving into the next stage; draw the marker at the path\'s start point; data-flow-end="hide" removes it when it arrives; data-dur="1.4" sets the seconds. Draw such a path invisible (stroke="none") or as the arrow itself.\n' +
  '- data-count="0.6" on a <text> whose content is that number makes it count up as it appears (data-dp="1" for one decimal).\n' +
  '- data-out="k" hides something from step k on: for example a dashed "?" slot (data-out="3") that step 3 replaces with its value (data-step="3").\n' +
  '- After the </svg>, write <script type="application/json" id="nbsteps">[{"cap": the caption for step 1, one or two sentences, Unicode math, "say": the same in plain spoken words}, …]<\/script> with exactly one entry per step, in order. The captions tell the story; the figure carries the numbers.';
const DECK_PLAN_HEAD = 'You are designing ONE figure that explains an idea from a graduate student\'s lecture notes, in the style of her own slide deck (described below). A second step will draw it from your plan, so make the plan complete and exact. She will refine it later by pointing at what confuses her.\n' +
  'Find the single mechanism or contrast that makes the idea click. Choose the smallest concrete example from the notes (or the simplest one consistent with them) and work it out completely: every value the figure shows, computed from the formulas and checked twice. Then decide 3 to 5 stages, what each draws (with its exact values), its caption, the arrows and their labels, the optional contrast panels, the optional legend, and the one-sentence takeaway.\n' +
  'Reply with only JSON: {"eyebrow": 2 to 5 words in capitals naming the topic, "title": the figure\'s message as a full sentence under 70 characters, "example": the setting and its numbers, "stages": [{"head": "1 · Verb phrase", "draws": what is drawn, with exact values and positions, "caption": [1 to 3 lines of at most 26 characters each]}], "arrows": [{"from", "to", "label"}], "loop": optional, "contrast": optional [{"head", "lines"}, {"head", "lines"}], "legend": optional, "takeaway": one sentence with its key phrase between *asterisks*, "layout": the positions in the 680-wide canvas and the height H';
const DECK_DRAW_HEAD = 'Draw ONE figure that explains an idea from a graduate student\'s lecture notes, in the style of her own slide deck (described below).';
function deckSteps(anim) { return anim ? ', "steps": [{"adds": what this step adds, "cap": its caption (1 or 2 sentences, Unicode math), "say": the spoken text in plain words, "motion": optional, what moves along which arrow}] with one step per stage, the panels and takeaway in the last one or two}' : '}'; }
const DECK_HEAD = "<!doctype html>\n<html lang=\"en\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">\n<title>{TITLE}<\/title>\n" +
  "<link rel=\"stylesheet\" href=\"https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700&family=Space+Grotesk:wght@500;600&display=swap\">\n<style>\n" +
  ":root { --paper:#F7F5F0; --ink:#15213A; --muted:#4A5568; --orange:#A8480F; --rule:#D5CFC3; color-scheme: light; }\n* { box-sizing: border-box; }\n" +
  "html, body { margin: 0; background: var(--paper); color: var(--ink); font: 14px/1.45 Inter, 'Helvetica Neue', Arial, sans-serif; }\nbody { padding: 16px 18px 14px; }\n" +
  ".eb { font: 600 11.5px/1.2 'Space Grotesk', Inter, Arial, sans-serif; letter-spacing: 1.5px; text-transform: uppercase; color: var(--orange); margin: 0 0 4px; }\n" +
  "h1 { font: 600 19px/1.25 'Space Grotesk', Inter, Arial, sans-serif; margin: 0 0 12px; color: var(--ink); }\n#fig { overflow-x: auto; }\n#fig svg { display: block; width: 100%; min-width: 520px; height: auto; }\n" +
  ".cap { min-height: 2.9em; margin: 10px 0 0; font-size: 14px; }\n.cap b { color: var(--orange); font-weight: 600; }\n" +
  ".ctl { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; margin-top: 8px; font: 12.5px Inter, Arial, sans-serif; color: var(--muted); }\n" +
  ".ctl button { border: 1px solid var(--rule); background: #FBFAF7; color: var(--ink); border-radius: 6px; padding: 3px 9px; cursor: pointer; font: inherit; }\n" +
  ".ctl button.go { background: var(--ink); border-color: var(--ink); color: var(--paper); }\n.ctl .dots { display: inline-flex; gap: 3px; }\n.ctl .dots button { min-width: 26px; padding: 3px 6px; }\n" +
  ".ctl button[aria-current=\"true\"] { border-color: #D2601F; color: var(--orange); font-weight: 600; }\n.ctl label { display: inline-flex; gap: 4px; align-items: center; }\n.grow { flex: 1; }\n" +
  "</style></head><body>\n";
function deckPage(eyebrow, title, body, anim) {
  return DECK_HEAD.replace('{TITLE}', escTxt(title)) + (eyebrow ? '<p class="eb">' + escTxt(eyebrow) + '</p>\n' : '') + '<h1>' + escTxt(title) + '</h1>\n<div id="fig">\n<!--NBDECK-BODY-->\n' + body + '\n<!--NBDECK-END-->\n</div>\n' +
    (anim ? '<p class="cap" id="cap"></p>\n<div class="ctl" id="ctl"></div>\n' : '') + '<script>\n' + DECK_ENGINE + '\n</' + 'script>\n</body></html>\n';
}
function deckBody(html) { const m = String(html || '').match(/<!--NBDECK-BODY-->\n?([\s\S]*?)\n?<!--NBDECK-END-->/); return m ? m[1] : null; }
function deckRewrap(html, body) { return String(html).replace(/(<!--NBDECK-BODY-->\n?)[\s\S]*?(\n?<!--NBDECK-END-->)/, (m, a, b) => a + body + b); }
// Claude's answer → the svg (and the step list), nothing else
function cleanDeck(t) {
  let s = String(t || '').replace(/<!--\s*CHANGE:[\s\S]*?-->/i, '').trim(); const f = s.match(/```(?:svg|html|xml)?\s*([\s\S]*?)```/i); if (f) s = f[1].trim();
  const i = s.search(/<svg[\s>]/i); if (i > 0) s = s.slice(i); const j = s.lastIndexOf('</svg>'); let out = j >= 0 ? s.slice(0, j + 6) : s;
  const st = s.match(/<script[^>]*id=["']nbsteps["'][^>]*>[\s\S]*?<\/script>/i); if (st && out.indexOf(st[0]) < 0) out += '\n' + st[0];
  return out.replace(/<script(?![^>]*nbsteps)[^>]*>[\s\S]*?<\/script>/gi, '').replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '').replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*')/gi, '');
}
STUDY_ERR.not_svg = 'Claude’s answer wasn’t the figure.';

// ---- one visual with versions and a confusion loop
// meta at study/vis_<key>: { cur, n, log: [{ n, from, confusion, spot, change, at }] }; bodies at study/visv_<key>_<n>: { html, madeBy, trunc, at }
// key 'c<claim id>' = a visual made in an old spine (Recall → ⋯ → Earlier spine); 'b<block id>' = an interactive block in the notes (its current version is also b.html)
class VisLoop {
  constructor(host, o) { this.host = host; this.o = o; this.docId = o.docId; this.key = o.key; this.meta = null; this.bodies = {}; this.probs = []; this.spot = null; this.busy = null; }
  get isBlock() { return !!this.o.blockId; }
  block() { return this.isBlock && this.docId === state.docId ? state.blocks.get(this.o.blockId) : null; }
  async load() {
    this.meta = await StudyDB.get(this.docId, 'vis_' + this.key);
    const b = this.block();
    if (!this.meta && b && b.html) this.meta = { cur: 1, n: 1, log: [], lazy: true }; // an older interactive: it becomes version 1 when first changed
    if (this.meta && !this.meta.lazy) { const v = await this.body(this.meta.cur); if (v) this.madeBy = v.madeBy || ''; }
    return this.meta;
  }
  async body(n) {
    if (this.bodies[n]) return this.bodies[n];
    const b = this.block(); if (b && this.meta && n === this.meta.cur && b.html && this.meta.lazy) return (this.bodies[n] = { html: b.html });
    const v = await StudyDB.get(this.docId, 'visv_' + this.key + '_' + n); if (v) this.bodies[n] = v;
    if (!v && b && n === this.meta.cur) return { html: b.html };
    return v;
  }
  saveMeta() { const m = clone(this.meta); delete m.lazy; StudyDB.put(this.docId, 'vis_' + this.key, m); }
  // ---------- UI
  async mount() {
    this.host.classList.add('vl'); this.host._vl = this;
    if (!this.meta) await this.load();
    this.render();
  }
  render() {
    const h = this.host, m = this.meta, blk = this.isBlock;
    if (!m) {
      h.innerHTML = '<div class="vlempty"><button class="btn go" data-vl="make">' + (this.deckKind() ? (this.deckKind() === 'deckanim' ? '◇ Make the animated visual' : '◇ Make the visual') : '◇ Make the animated visual for this idea') + '</button><span class="hint">1–3 minutes</span></div><div class="vlbusy"></div>';
      this.wire(); this.reBusy(); return;
    }
    const vs = Array.from({ length: m.n }, (_, i) => i + 1);
    const cur = (m.log || []).find(x => x.n === m.cur);
    h.innerHTML = '<div class="vlhead">' + (vs.length > 1 ? '<span class="vlvers">' + vs.map(n => '<button data-vln="' + n + '" aria-pressed="' + (n === m.cur) + '" title="Version ' + n + '">' + n + '</button>').join('') + '</span>' : '') +
      '<span class="vlchg">' + (cur && cur.from ? 'v' + cur.from + ' → v' + cur.n + ': ' + esc(cur.change || '') : (m.cur === 1 ? 'Version 1' : '')) + '</span>' +
      (this.madeBy ? '<span class="vlby">Made by ' + esc(this.madeBy) + '</span>' : '') + '<span class="grow"></span><button class="lnk muted" data-vl="remake" title="Claude Opus 5.5 at high effort draws a new first version; your versions so far stay">↻ New version from scratch</button><button class="lnk muted" data-vl="code">Copy code</button></div>' +
      '<div class="vlprob" hidden></div>' +
      (blk ? '' : '<div class="vlframe"><iframe sandbox="allow-scripts" title="' + esc(this.o.title || 'Visual') + '"></iframe></div>') +
      '<div class="vlbar"><div class="vlrow"><button class="btn go vlpoint" data-vl="pick" title="Then click the spot in the visual that confuses you">◎ Point at what’s confusing</button><span class="vlspot" hidden></span>' +
      '<textarea rows="1" class="vlin" placeholder="What doesn’t make sense? e.g. why does the dashed curve fall behind as t grows?"></textarea><button class="btn" data-vl="fix">Fix the visual</button></div>' +
      (lsGet('nb.vlhint') ? '' : '<div class="vlhint">Click <b>◎</b>, then the spot in the visual that confuses you, and say why. Claude changes the visual itself, not the text. <button class="lnk" data-vl="hintok">Got it</button></div>') +
      '<div class="vlbusy"></div></div><div class="vllog"></div>';
    if (!blk) { const fr = h.querySelector('iframe'); fr._vis = this; this.frame = fr; this.probs = []; this.body(m.cur).then(v => { if (!v) { this.problem('This version could not be loaded.'); return; } fr.srcdoc = widgetDoc(v.html, null); if (v.trunc || looksCut(v.html)) this.problem('Claude’s answer was cut off before the page was finished.'); if (!looksLikePage(v.html)) this.problem(STUDY_ERR.not_html); }); }
    else { const b = this.block(); const fr = b && $('b-' + b.id) && $('b-' + b.id).querySelector('iframe[data-wid]'); this.probs = []; if (fr) { fr._vis = this; this.frame = fr; for (const d of fr._early || []) { if (d.type === 'frame-error') this.problem(d.msg); else if (d.type === 'frame-loaded' && d.textLen < 5 && !d.visuals) this.problem('The page rendered nothing visible.'); } fr._early = []; } }
    this.renderLog(); this.wire(); this.reBusy();
  }
  reBusy() { if (this.busy && this.busyHtml) { const s = this.host.querySelector('.vlbusy'); if (s) s.innerHTML = this.busyHtml; const e0 = this.host.querySelector('.vlempty'); if (e0) e0.hidden = true; } }
  renderLog() {
    const L = (this.meta && this.meta.log || []).filter(x => x.confusion); const el = this.host.querySelector('.vllog'); if (!el) return;
    if (!L.length) { el.innerHTML = ''; return; }
    const show = this.allLog ? L : L.slice(-2);
    el.innerHTML = show.map(x => '<div class="vlline" title="' + esc('You: ' + x.confusion + '\nFix: ' + (x.change || '')) + '"><b>Confused:</b> ' + esc(x.confusion) + ' <span class="vlarr">→</span> <b>Fixed:</b> ' + esc(x.change || '') + ' <span class="hint">(v' + x.from + '→v' + x.n + ')</span></div>').join('') +
      (L.length > 2 ? '<button class="lnk muted" data-vl="alllog">' + (this.allLog ? 'Show fewer' : 'All ' + L.length + ' confusions') + '</button>' : '');
  }
  wire() { if (!this.host._wired) { this.host._wired = true; this.host.addEventListener('click', e => this.click(e)); this.host.addEventListener('keydown', e => { if (e.target.classList.contains('vlin') && e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); this.revise(); } }); this.host.addEventListener('input', e => { if (e.target.classList.contains('vlin')) { e.target.style.height = 'auto'; e.target.style.height = Math.min(160, e.target.scrollHeight) + 'px'; } }); } }
  click(e) {
    const n = e.target.closest('[data-vln]'); if (n) { this.switchTo(+n.dataset.vln); return; }
    const a = e.target.closest('[data-vl]'); if (!a) return; const k = a.dataset.vl;
    if (k === 'make') this.make();
    else if (k === 'remake') { const m = modal('<div style="width:min(440px,calc(100vw - 48px));font:13px var(--f-ui)"><b>Make a new version from scratch?</b><p class="hint">Claude Opus 5.5 at high effort plans and draws a new visual for this idea, without looking at the current one. It becomes the next version; the versions you have stay, and you can switch back. Usually three to six minutes.</p><div style="display:flex;gap:6px;justify-content:flex-end;margin-top:10px"><button class="btn" data-x="cancel">Cancel</button><button class="btn go" data-x="go">Make it</button></div></div>'); m.querySelector('[data-x="go"]').onclick = () => { m.remove(); this.make(); }; }
    else if (k === 'pick') this.setPick(!this.picking);
    else if (k === 'fix') this.revise();
    else if (k === 'repair') this.repair();
    else if (k === 'hintok') { lsSet('nb.vlhint', '1'); const x = this.host.querySelector('.vlhint'); if (x) x.remove(); }
    else if (k === 'alllog') { this.allLog = !this.allLog; this.renderLog(); }
    else if (k === 'clearspot') { this.spot = null; this.showSpot(); }
    else if (k === 'code') this.body(this.meta.cur).then(v => v && copyText(v.html, 'Copied the visual’s code'));
    else if (k === 'stop') { if (this.busy) this.busy.abort(); }
    else if (k === 'again') this.retry(false); else if (k === 'fast') this.retry(true);
  }
  async switchTo(n) {
    if (!this.meta || n === this.meta.cur) return;
    const v = await this.body(n); if (!v) { toast('That version could not be loaded'); return; }
    this.meta.cur = n; this.madeBy = v.madeBy || ''; delete this.meta.lazy; this.saveMeta();
    const b = this.block(); if (b) { b.html = v.html; Store.saveBlock(this.docId, b, 0); const el = $('b-' + b.id); if (el) { const sl = el.querySelector('.slot'); sl.dataset.sig = ''; renderBlock(b); } }
    this.render();
  }
  problem(msg) {
    if (!msg || this.probs.includes(msg)) return; this.probs.push(msg);
    const p = this.host.querySelector('.vlprob'); if (!p) return; p.hidden = false;
    if (this.autoFix && !this.busy) { // a brand-new visual that reports a problem is fixed once without asking
      p.innerHTML = '<div><b>This new visual reported a problem</b> <span class="hint">' + esc(this.probs.slice(0, 3).join(' · ')) + '</span> · Claude is fixing it…</div>';
      clearTimeout(this.afT); this.afT = setTimeout(() => { if (this.autoFix && !this.busy) { this.autoFix = false; this.repair(false, true); } }, 2500); return;
    }
    p.innerHTML = '<div><b>This visual didn’t work.</b> <span class="hint">' + esc(this.probs.slice(0, 3).join(' · ')) + '</span></div><button class="btn go" data-vl="repair">Fix it</button>';
  }
  setPick(on) {
    this.picking = on; const b = this.host.querySelector('[data-vl="pick"]');
    if (b) b.textContent = on ? 'Now click the spot in the visual… (Esc cancels)' : (this.spot ? '◎ Point somewhere else' : '◎ Point at what’s confusing');
    const wrap = this.frame && (this.frame.closest('.vlframe') || this.frame.closest('.widget')); if (wrap) wrap.classList.toggle('picking', !!on);
    try { this.frame.contentWindow.postMessage({ type: 'pick', on: !!on }, '*'); } catch (er) {}
    if (on && this.frame) this.frame.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
  picked(sp) {
    this.spot = { tag: String(sp.tag || '').slice(0, 20), text: String(sp.text || '').slice(0, 200), x: Number.isFinite(sp.x) ? sp.x : null, y: Number.isFinite(sp.y) ? sp.y : null, screen: String(sp.screen || '').slice(0, 1500) };
    this.setPick(false); this.showSpot(); const t = this.host.querySelector('.vlin'); if (t) t.focus();
  }
  showSpot() {
    const c = this.host.querySelector('.vlspot'); if (!c) return; const s = this.spot;
    if (!s) { c.hidden = true; return; } c.hidden = false;
    c.innerHTML = 'At ' + esc(s.text ? '“' + s.text.slice(0, 50) + (s.text.length > 50 ? '…' : '') + '”' : 'the ' + s.tag) + (s.x != null ? ' (' + s.x + '%, ' + s.y + '%)' : '') + ' <button class="lnk muted" data-vl="clearspot" aria-label="Clear the spot">×</button>';
    const b = this.host.querySelector('[data-vl="pick"]'); if (b && !this.picking) b.textContent = '◎ Point somewhere else';
  }
  // ---------- Claude
  context() { return typeof this.o.context === 'function' ? this.o.context() : String(this.o.context || ''); }
  async ask(prompt, label, model, kind, hint) {
    const sample = await getSample(); if (!sample) { toast('This needs Claude, which isn’t available in this view.'); return null; }
    if (this.busy) { toast('Claude is already working on this visual'); return null; }
    kind = kind || 'html';
    const ctl = new AbortController(); this.busy = ctl; const slot = this.host.querySelector('.vlbusy');
    this.busyHtml = '<div class="vlgen"><span class="spin" aria-hidden="true"></span><div><b>' + esc(label) + '</b><div class="hint vlprog">' + esc(hint || 'Claude Opus thinks first, then writes; usually one to three minutes.') + '</div></div><button class="btn" data-vl="stop">Stop</button></div>';
    if (slot) slot.innerHTML = this.busyHtml; { const e0 = this.host.querySelector('.vlempty'); if (e0) e0.hidden = true; }
    try {
      const r = await sample(prompt, Object.assign({ signal: ctl.signal, cache: false, onText: u => { const p = this.host.querySelector('.vlprog'); if (p) p.textContent = 'Written so far: ' + (u.text.length / 1000).toFixed(1) + ' KB'; } }, model));
      this.lastMadeBy = madeByOf(r, model); this.lastTrunc = !!r.truncated;
      if (kind === 'html' && !looksLikePage(r.text)) throw { code: 'not_html' };
      if (kind === 'js' && !(/\bSCENES\b/.test(r.text) && /\bDRAW\b/.test(r.text))) throw { code: 'not_js' };
      if (kind === 'svg' && !/<svg[\s>]/i.test(r.text)) throw { code: 'not_svg' };
      if (!String(r.text || '').trim()) throw { code: 'empty_completion' };
      return r.text;
    } catch (e) {
      if (!(e && e.code === 'cancelled') && slot) { slot.innerHTML = '<div class="vlerr" role="alert"><div><b>That didn’t work.</b> ' + esc(studyErr(e)) + ' <span class="hint">(' + esc((e && e.code) || 'unknown') + ')</span></div><div class="vlrow"><button class="btn" data-vl="again">Try again</button><button class="btn" data-vl="fast">Try a faster model</button></div></div>'; return null; }
      if (slot) slot.innerHTML = ''; return null;
    } finally { if (this.busy === ctl) { this.busy = null; this.busyHtml = null; } const s2 = this.host.querySelector('.vlbusy .vlgen'); if (s2) s2.remove(); const e1 = this.host.querySelector('.vlempty'); if (e1) e1.hidden = false; }
  }
  retry(fast) { const slot = this.host.querySelector('.vlbusy'); if (slot) slot.innerHTML = ''; return this.last === 'make' ? this.make(fast) : this.last === 'repair' ? this.repair(fast, this.lastAuto) : this.revise(fast, this.lastConf); }
  async addVersion(html, entry) {
    const m = this.meta || (this.meta = { cur: 0, n: 0, log: [] });
    if (m.lazy) { const b = this.block(); StudyDB.put(this.docId, 'visv_' + this.key + '_1', { html: b ? b.html : '', at: now(), madeBy: '' }); delete m.lazy; }
    const n = m.n + 1; const v = { html, madeBy: this.lastMadeBy || '', trunc: this.lastTrunc, at: now() };
    this.bodies[n] = v; StudyDB.put(this.docId, 'visv_' + this.key + '_' + n, v);
    m.n = n; m.cur = n; m.log = (m.log || []).concat([Object.assign({ n, at: now() }, entry)]).slice(-60); this.madeBy = v.madeBy; this.saveMeta();
    const b = this.block(); if (b) { b.html = html; Store.saveBlock(this.docId, b, 0); const el = $('b-' + b.id); if (el) { const sl = el.querySelector('.slot'); sl.dataset.sig = ''; renderBlock(b); return; } }
    this.render();
  }
  // First version, from scratch: Opus 5.5 at high effort, in two short calls so the thinking fits the time limit —
  // a storyboard (JSON: steps, captions, every number computed), then only the animation's own code (model, SCENES, DRAW),
  // which the notebook wraps in its tested player (steps, captions, stop after each step, narration, controls).
  async make(fast) {
    if (this.deckKind()) return this.makeDeck(fast);
    this.last = 'make'; const first = !this.meta || !this.meta.n;
    if (fast) { // the faster fallback: one call at the standard tier, same two-part shape
      const code = await this.ask(VIS_CODE_HEAD + '\n\nPlan the animation yourself first (4 to 7 steps), then write the code.\n\n' + this.context() + VIS_RULES, 'Claude is drawing the visual…', { modelTier: 'default' }, 'js');
      if (!code) return;
      await this.addVersion(visPage(this.o.title || 'Visual', '', cleanJS(code)), { from: first ? 0 : this.meta.cur, confusion: '', change: first ? 'First version (faster model).' : 'New version from scratch (faster model).' });
      return;
    }
    const plan = await this.ask(VIS_PLAN_HEAD + '\n\n' + this.context() + VIS_RULES, 'Claude Opus is planning the steps… (1 of 2)', OPUS('high'), 'json', 'Opus at high effort plans the example, the steps and every number first. Both parts together usually take three to six minutes.');
    if (!plan) return;
    let sb; try { sb = parseJSONReply(plan); } catch (e) { sb = null; }
    if (!sb || !Array.isArray(sb.steps) || !sb.steps.length) { const slot = this.host.querySelector('.vlbusy'); this.lastErrPlan = true; if (slot) slot.innerHTML = '<div class="vlerr" role="alert"><div><b>That didn’t work.</b> ' + esc(STUDY_ERR.invalid_json) + '</div><div class="vlrow"><button class="btn" data-vl="again">Try again</button><button class="btn" data-vl="fast">Try a faster model</button></div></div>'; return; }
    const code = await this.ask(VIS_CODE_HEAD + '\n\nThe plan (follow it; keep its captions, spoken texts and numbers):\n' + JSON.stringify(sb).slice(0, 20000) + '\n\nFor reference, the idea and the notes:\n' + this.context(), 'Claude Opus is writing the animation… (2 of 2)', OPUS('high'), 'js', 'Opus at high effort writes the animation’s own code; the notebook supplies the player around it.');
    if (!code) return;
    await this.addVersion(visPage(String(sb.title || this.o.title || 'Visual'), String(sb.sub || ''), cleanJS(code)), { from: first ? 0 : this.meta.cur, confusion: '', change: first ? 'First version.' : 'New version from scratch.' });
    this.autoFix = true; clearTimeout(this.afEnd); this.afEnd = setTimeout(() => { this.autoFix = false; }, 12000); // problems in the first seconds are fixed once, automatically
  }
  // ---- figures in the style of her slides: 'deck' (still) or 'deckanim' (built up step by step); the kind lives on the block (b.vk)
  deckKind() { const b = this.block(); return (b && b.vk) || this.o.kind || null; }
  // first version: Opus 5.5 at high effort in two calls, like the animated visuals — a plan (the worked example, every value,
  // the stages, captions and takeaway), then only the <svg>; the notebook wraps it in the page and, for an animated one, the player
  async makeDeck(fast) {
    const anim = this.deckKind() === 'deckanim', first = !this.meta || !this.meta.n; this.last = 'make';
    const ctx = '\n\nThe idea and her notes:\n' + this.context(); let plan = null;
    if (!fast) {
      const p = await this.ask(DECK_PLAN_HEAD + deckSteps(anim) + '.' + DECK_STYLE + (anim ? DECK_ANIM : '') + ctx, 'Claude Opus is planning the figure… (1 of 2)', OPUS('high'), 'json', 'Opus at high effort works out the example, the stages and every value first. Both parts together usually take three to six minutes.');
      if (!p) return;
      try { plan = parseJSONReply(p); } catch (e) { plan = null; }
      if (!plan || !Array.isArray(plan.stages) || !plan.stages.length) { const slot = this.host.querySelector('.vlbusy'); if (slot) slot.innerHTML = '<div class="vlerr" role="alert"><div><b>That didn’t work.</b> ' + esc(STUDY_ERR.invalid_json) + '</div><div class="vlrow"><button class="btn" data-vl="again">Try again</button><button class="btn" data-vl="fast">Try a faster model</button></div></div>'; return; }
    }
    const svg = await this.ask(DECK_DRAW_HEAD + (plan ? '\n\nThe plan (follow it; keep its values, captions' + (anim ? ', steps' : '') + ' and takeaway):\n' + JSON.stringify(plan).slice(0, 20000)
        : '\n\nPlan it first: the mechanism or contrast that makes the idea click, the smallest worked example (compute every value twice), 3 to 5 stages and a one-sentence takeaway.') +
      DECK_STYLE + (anim ? DECK_ANIM : '') + ctx + '\n\nReply with ONLY the <svg>…</svg>' + (anim ? ' followed by the nbsteps script' : '') + ': no HTML page around it, no code fences, no prose.',
      plan ? 'Claude Opus is drawing the figure… (2 of 2)' : 'Claude is drawing the figure…', fast ? { modelTier: 'default' } : OPUS('high'), 'svg', 'Opus at high effort draws the figure; the notebook supplies the page' + (anim ? ' and the player' : '') + ' around it.');
    if (!svg) return;
    const title = String((plan && plan.title) || this.o.title || 'Visual'), eyebrow = String((plan && plan.eyebrow) || (anim ? 'Animated visual' : 'Visual'));
    await this.addVersion(deckPage(eyebrow, title, cleanDeck(svg), anim), { from: first ? 0 : this.meta.cur, confusion: '', change: (first ? 'First version' : 'New version from scratch') + (fast ? ' (faster model).' : '.') });
    this.autoFix = true; clearTimeout(this.afEnd); this.afEnd = setTimeout(() => { this.autoFix = false; }, 12000); // clipped or overlapping labels in a new figure are fixed once, automatically
  }
  async reviseDeck(base, conf, spot, ta, fast, hist) {
    const anim = /id="ctl"/.test(base.html), from = this.meta.cur;
    const ask = 'You drew the figure below for a graduate student studying the lecture notes that follow. She is confused, and you will revise the figure to resolve exactly that confusion.\n\n' +
      'Her confusion, in her words: "' + conf.slice(0, 1500) + '"\n' +
      (spot ? 'She pointed at the ' + spot.tag + (spot.text ? ' reading "' + spot.text + '"' : '') + (spot.x != null ? ', at ' + spot.x + '% across and ' + spot.y + '% down the figure' : '') + '.\n' : '') +
      (hist ? 'Earlier confusions and how you fixed them:\n' + hist + '\n' : '') +
      '\nHow to revise: change the figure itself (a stage, a label, a highlighted cell, an arrow and its label, a small worked number, a side-by-side contrast panel) rather than adding paragraphs. If her words reveal a misconception, show in the figure why it is wrong. Keep everything that already works and keep the look. Recompute every value you add or change from the formulas.' + (anim ? ' Keep the steps in order; when you change a caption, change its spoken text too.' : '') + '\n';
    const text = await this.ask(ask + DECK_STYLE + (anim ? DECK_ANIM : '') + '\n\nStart your reply with an HTML comment <!--CHANGE: one sentence saying what you changed--> and then the complete revised <svg>…</svg>' + (anim ? ' followed by the nbsteps script' : '') + ', nothing else.\n\n' + this.context() + '\n\nThe current figure (version ' + from + '):\n' + deckBody(base.html).slice(0, 60000),
      'Claude is changing the figure for your question…', fast ? { modelTier: 'default' } : OPUS('medium'), 'svg');
    if (!text) return null;
    const m = text.match(/<!--\s*CHANGE:\s*([\s\S]*?)-->/i); const change = m ? m[1].trim().slice(0, 300) : 'Revised for your question.';
    await this.addVersion(deckRewrap(base.html, cleanDeck(text)), { from, confusion: conf.slice(0, 500), spot: spot ? { tag: spot.tag, text: spot.text, x: spot.x, y: spot.y } : null, change });
    this.spot = null; if (ta && ta.isConnected) ta.value = '';
    return { from, n: this.meta.n, change };
  }
  async repairDeck(base, probs, fast, auto) {
    const anim = /id="ctl"/.test(base.html); const model = fast ? { modelTier: 'default' } : OPUS(auto ? 'high' : 'medium');
    const text = await this.ask('The figure below was drawn for a graduate student. In the browser it has problems. What the page reported:\n' + probs + '\n\nFind the cause and return the complete corrected <svg>…</svg>' + (anim ? ' followed by the nbsteps script' : '') + ' and nothing else: no HTML page, no code fences. For labels that overlap or run past an edge, move them, break them into shorter lines or shorten the words, and make the viewBox taller if you need room. Keep everything else.' + DECK_STYLE + (anim ? DECK_ANIM : '') + '\n\n' + this.context() + '\n\nThe figure:\n' + deckBody(base.html).slice(0, 60000),
      auto ? 'Claude found a problem in the new figure and is fixing it…' : 'Claude is fixing the figure…', model, 'svg');
    if (!text) return;
    await this.addVersion(deckRewrap(base.html, cleanDeck(text)), { from: this.meta.cur, confusion: '', change: (auto ? 'Fixed automatically: ' : 'Fixed: ') + this.probs.slice(0, 2).join('; ').slice(0, 200) });
  }
  async revise(fast, again) {
    if (!this.meta) return this.make(fast);
    const ta = this.host.querySelector('.vlin'); const conf = again || (ta ? ta.value.trim() : '');
    if (!conf) { toast('Say what doesn’t make sense first'); if (ta) ta.focus(); return; }
    this.last = 'revise'; this.lastConf = conf;
    const base = await this.body(this.meta.cur); if (!base) { toast('The current version could not be loaded'); return; }
    const hist = (this.meta.log || []).filter(x => x.confusion).slice(-8).map(x => '- (v' + x.n + ') "' + x.confusion + '" → ' + x.change).join('\n');
    const spot = this.spot, js = visBody(base.html);
    if (deckBody(base.html) != null) return this.reviseDeck(base, conf, spot, ta, fast, hist);
    const ask = 'You built the explainer below for a graduate student studying the lecture notes that follow. She is confused, and you will revise it to resolve exactly that confusion.\n\n' +
      'Her confusion, in her words: "' + conf.slice(0, 1500) + '"\n' +
      (spot ? 'She pointed at the ' + spot.tag + (spot.text ? ' reading "' + spot.text + '"' : '') + (spot.x != null ? ', at ' + spot.x + '% across and ' + spot.y + '% down that figure' : '') + '.\nWhat was on her screen when she pointed: "' + spot.screen + '"\n' : '') +
      (hist ? 'Earlier confusions and how you fixed them:\n' + hist + '\n' : '') +
      '\nHow to revise: change the visual itself (a step, a label, an annotation, a highlighted element, an arrow, a small worked number, a side-by-side comparison) rather than adding paragraphs. If her words reveal a misconception, show directly in the figure why it is wrong. Keep everything that already works; if you add a step, put it where the confusion arises, and keep every step starting where the last one ended; when you change a caption, change its spoken text too. Do not make it longer than the fix needs. Redraws can introduce errors: recompute every number you add or change from the formulas, and keep or add a console.assert for each number a caption or label states.\n';
    const text = js
      ? await this.ask(ask + VIS_API + '\nStart your reply with a line "// CHANGE: one sentence saying what you changed", then the complete revised JavaScript (model, SCENES, DRAW) and nothing else: no HTML, no code fences.' + VIS_RULES + '\n\n' + this.context() + '\n\nThe current code (version ' + this.meta.cur + '):\n' + js.slice(0, 60000), 'Claude is changing the visual for your question…', fast ? { modelTier: 'default' } : OPUS('medium'), 'js')
      : await this.ask(ask + 'Start your reply with an HTML comment <!--CHANGE: one sentence saying what you changed--> and then the complete revised document.' + VIS_RULES + VIS_FORMAT + '\n\n' + this.context() + '\n\nThe current explainer (version ' + this.meta.cur + '):\n' + String(base.html).slice(0, 120000), 'Claude is changing the visual for your question…', fast ? { modelTier: 'default' } : OPUS('medium'));
    if (!text) return null;
    const m = js ? text.match(/\/\/\s*CHANGE:\s*(.+)/) : text.match(/<!--\s*CHANGE:\s*([\s\S]*?)-->/i);
    const change = m ? m[1].trim().slice(0, 300) : 'Revised for your question.';
    const from = this.meta.cur;
    const html = js ? visRewrap(base.html, cleanJS(text.replace(/^.*\/\/\s*CHANGE:.*$/m, ''))) : cleanHTML(text.replace(/<!--\s*CHANGE:[\s\S]*?-->/i, ''));
    await this.addVersion(html, { from, confusion: conf.slice(0, 500), spot: spot ? { tag: spot.tag, text: spot.text, x: spot.x, y: spot.y } : null, change });
    this.spot = null; if (ta && ta.isConnected) ta.value = '';
    return { from, n: this.meta.n, change };
  }
  async repair(fast, auto) {
    if (!this.meta) return; this.last = 'repair'; this.lastAuto = auto;
    const base = await this.body(this.meta.cur); if (!base) return;
    const js = visBody(base.html), probs = this.probs.slice(0, 6).join('\n');
    if (deckBody(base.html) != null) return this.repairDeck(base, probs, fast, auto);
    const model = fast ? { modelTier: 'default' } : OPUS(auto ? 'high' : 'medium');
    const text = js
      ? await this.ask('The animation code below was written for a graduate student. In the browser it does not work. What the page reported:\n' + probs + '\n\nFind the cause and return the complete corrected JavaScript (model, SCENES, DRAW) and nothing else: no HTML, no code fences. If a built-in check of a number failed, recompute that number from the formulas and fix whichever is wrong, the caption or the code. Keep everything else.' + VIS_API + '\n\n' + this.context() + '\n\nThe code:\n' + js.slice(0, 60000), auto ? 'Claude found a problem in the new visual and is fixing it…' : 'Claude is fixing the visual…', model, 'js')
      : await this.ask('The HTML explainer below was built for a graduate student. It does not work in the browser. What the page reported:\n' + probs + '\n\nFind the cause and return the complete, working document. If it was cut off before the end, do not continue it: rewrite it more compactly, under about 25 KB. If a library failed to load, remove the dependency and use plain canvas or SVG. If a built-in check of a number failed, recompute that number from the formulas and fix the caption or the code, whichever is wrong. Keep the content and design otherwise.' + VIS_FORMAT + '\n\n' + this.context() + '\n\nThe broken HTML:\n' + String(base.html).slice(0, 120000), 'Claude is fixing the visual…', model);
    if (!text) return;
    await this.addVersion(js ? visRewrap(base.html, cleanJS(text)) : cleanHTML(text), { from: this.meta.cur, confusion: '', change: (auto ? 'Fixed automatically: ' : 'Fixed: ') + this.probs.slice(0, 2).join('; ').slice(0, 200) });
  }
}

// interactive blocks in the notes get the same loop (versions, pointing, Fix it, one-line log of confusions under the block)
const VLB = {
  live: {},
  mount(el, b) {
    if (!b.html && !b.vk) return null; const w = el.querySelector('.widget'); if (!w) return null;
    let host = w.querySelector('.vlslot'); if (!host) { host = document.createElement('div'); host.className = 'vlslot'; w.appendChild(host); }
    if (host._vl && host._vl.docId === state.docId) { host._vl.render(); return host._vl.ready; }
    let v = VLB.live[b.id];
    if (v && v.docId === state.docId) { v.host = host; host._vl = v; host.classList.add('vl'); v.ready = Promise.resolve(v.ready).then(() => v.render()); return v.ready; } // the same loop, so work in progress keeps showing
    v = new VisLoop(host, { docId: state.docId, key: 'b' + b.id, blockId: b.id, title: b.ask, kind: b.vk || null, context: () => VLB.context(b.id) });
    VLB.live[b.id] = v; v.ready = v.mount(); return v.ready;
  },
  async start(id) { const b = state.blocks.get(id), el = $('b-' + id); if (!b || !el) return; await VLB.mount(el, b); const v = VLB.live[id]; if (v) v.make(); },
  context(id) {
    const b = state.blocks.get(id) || {}; const m = state.docs.get(state.docId) || {};
    const src = (b.fromIds && b.fromIds.length ? b.fromIds : b.from ? [b.from] : []).map(x => state.blocks.get(x)).filter(Boolean);
    return 'Course: ' + (m.course || '') + '. The ' + (b.vk ? 'figure' : 'interactive') + ' was asked for as: "' + (b.ask || '') + '".\n' + (b.quote ? 'She had selected these words in her notes: "' + b.quote + '"\n' : '') +
      (src.length ? 'The part of her notes it is about (LaTeX):\n' + src.map(x => aiSrc(x)).join('\n\n').slice(0, 6000) + '\n\n' : '') + 'Her notes around it, for notation:\n' + docContextNear(src.length ? src[0].id : id, 5000);
  }
};

document.addEventListener('click', e => { Extras.click(e); Folds.click(e); });

// ---------------------------------------------------------------- boot
async function boot() {
  // the page's own typefaces first (they are nearly always here already), so the text isn't drawn in one face and wrapped again in another
  const F = document.fonts, faces = ['400 17px "Source Serif 4"', '600 17px "Source Serif 4"', 'italic 400 17px "Source Serif 4"', '400 13px "IBM Plex Sans"', '500 13px "IBM Plex Sans"', '16px KaTeX_Main', 'bold 16px KaTeX_Main', 'italic 16px KaTeX_Math', '16px KaTeX_AMS', '16px KaTeX_Size1', '16px KaTeX_Size2'];
  const fonts = F && F.load ? Promise.race([Promise.all(faces.map(f => F.load(f).catch(() => {}))), new Promise(ok => setTimeout(ok, 900))]) : 0; if (F && F.addEventListener) F.addEventListener('loadingdone', () => Place.keep());
  await Store.init(); await fonts; setSave('ok'); Drive.init();
  let first = true;
  Store.watchDocs((list, meta) => {
    const cur = state.docs.get(state.docId);
    state.docs = new Map(list.filter(d => d && d.id && !PURGING.has(d.id)).map(d => [d.id, JSON.parse(JSON.stringify(d))]));
    if (cur && state.docs.has(cur.id) && (document.activeElement === $('dtitle') || titleEd)) state.docs.get(cur.id).title = cur.title;
    renderSide();
    if (first && !meta.fromCache) {
      first = false;
      const last = lsGet('nb.last'); const live = liveDocs();
      const pick = (last && state.docs.has(last) && !state.docs.get(last).trashed) ? last : (live[0] && live[0].id);
      if (pick) openDoc(pick); else newDoc('', { blank: true });
      for (const id of [...PURGING]) purgeDoc(id); // finish deletions cut short last time
      Panel.restorePage();
    }
  });
}
window.__nbScratch = () => Scratch; Object.assign(window.__nb, { newDoc, openDoc });

// ---------------------------------------------------------------- the notes as Claude reads them: "[block id] type: text", extras tagged
function notesForAI(list, open, max) {
  const parts = [], cap = max || 40000; let n = 0;
  for (const b of list) {
    if (b.type === 'page' || (b.type === 'ink' && !(b.ink && b.ink.text))) continue;
    let s; try { s = open ? aiSrc(b) : (b.title ? b.title + ': ' : '') + (b.text || b.ask || ''); } catch (e) { s = b.text || ''; }
    s = b.type === 'image' ? ((b.img && b.img.cap) || '') : String(s || '').replace(/\s+\n/g, '\n').trim(); if (!s) continue;
    parts.push('[' + b.id + '] ' + (b.type === 'box' ? b.kind : b.type === 'image' ? 'figure' : b.type) + (Extras.why(b) ? ' (extra)' : '') + ': ' + s.slice(0, 1600)); n += parts[parts.length - 1].length;
  }
  return (n > cap ? parts.map(p => p.slice(0, Math.max(200, Math.floor(1600 * cap / n)))) : parts).join('\n').slice(0, cap);
}
// ---------------------------------------------------------------- what other files (js/recall.js) may use of this one. Everything else here is private.
window.NB = Object.assign(window.NB || {}, {
  state, KINDS, RT,                      // state.docs: Map of note details; state.blocks: Map of the open note's blocks
  esc, uid, now, hash, plain, clone, fmtDate, lsGet, lsSet,
  toast, openMenu, modal, copyText, saveFile, hidePreview, hidePreviewSoon, showPreview, undo,
  textHtml, claudeHtml, inlineHtml, viewHtml, refsIn, normClaude,
  eqTex: mathBlockTex, textToEq, eqHtml: (src) => km(mathBlockTex(src), true), eqToText, // a formula as stored in an equation block → LaTeX / HTML / "$ … $"
  eqOk: (tex) => { try { katex.__parse(tex, { macros: Object.assign({}, KMAC), strict: false, throwOnError: true }); return true; } catch (e) { return false; } },
  noteTex: (src) => inl(String(src || '').replace(/@\[[^\]]+\]/g, ''), {}), texPre: TEX_PRE, plainTex: kmacPlain,
  ordered, blocksOf: async (id) => (await Store.blocksOf(id)).sort((a, b) => a.pos - b.pos), notesForAI,
  // the open note's blocks once they are loaded (null if another note was opened meanwhile)
  ready: (id) => new Promise(res => { const t = () => state.docId !== id ? res(null) : state.loadedDoc ? res(ordered()) : setTimeout(t, 40); t(); }),
  courseDocs: (course) => liveDocs().filter(d => (d.course || '') === (course || '')).sort((a, b) => (a.created || '').localeCompare(b.created || '')),
  openDoc, jumpTo, setNoteView: (v) => setNoteView(v), touchDoc,
  setField: (f) => { state.field = f; }, // the toolbar's B / I / highlight act on this field
  pushUndo: (label, run) => { state.undo.push({ label, doc: state.docId, run }); if (state.undo.length > 200) state.undo.shift(); state.redo = []; }, // run(-1) undoes, run(1) redoes
  study: StudyDB,                        // get / put / watch docs/<note>/study/<key>
  getSample, parseJSONReply, aiErr: studyErr,
  visual: (host, o) => new VisLoop(host, o).mount()
});
boot();
})();
