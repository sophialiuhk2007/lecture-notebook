/* Tidy: puts results that were typed or pasted as plain text into their boxes. "Proof. …" becomes a proof section, "Theorem 2 (Name). …" a theorem box.
   It only follows a label that is written out (Theorem, Definition, Proof…); it never guesses what an unlabelled sentence is, and it changes no other words.
   NBTidy.plan(block) says what one block becomes; NBTidy(host) runs it when a note is opened and when a block is left. Tests: tests/tidy.test.js */
(function () {
'use strict';
const KIND = { theorem: 'thm', thm: 'thm', lemma: 'lem', proposition: 'prop', prop: 'prop', corollary: 'cor', cor: 'cor', definition: 'def', def: 'def', defn: 'def', claim: 'claim', conjecture: 'conj', example: 'ex', remark: 'rmk', proof: 'proof' };
const END = /(?:[□∎◻■]|\\(?:qed|square|blacksquare|Box)\b\s*\$?|\bQ\.?E\.?D\b\.?)[\s*_$]*$/;
const NAMES = Object.keys(KIND).join('|');
// label, number, name in brackets, "of …", then a stop: "*Theorem 2 (Adam’s law).* text", "Proof of the converse: text"
const LABEL = new RegExp('^\\s*([*_]{0,3})(' + NAMES + ')\\b\\.?((?:\\s+\\d+(?:\\.\\d+)*[a-z]?)?)\\s*(?:\\(((?:[^()\\n]|\\([^()\\n]*\\)){1,90})\\)|((?:of|that)\\b[^.:\\n]{1,80}))?\\s*(?:([*_]{1,3})\\s*[.:]|[.:]\\s*([*_]{0,3})|([*_]{1,3})(?=\\s))\\s*', 'i');
// { kind, title, rest } for a line of text that starts with a label
function label(t) {
  const m = LABEL.exec(t); if (!m) return null; const kind = KIND[m[2].toLowerCase()], open = m[1], shut = m[6] || m[7] || m[8] || '';
  if (/^[a-z]/.test(m[2]) && !open) return null; // ("proof. " in the middle of a thought)
  if (open && !shut) return null; // (the whole sentence is bold or slanted, not just the label)
  if (open !== [...shut].reverse().join('')) return null;
  const of = (m[5] || '').trim(), num = (m[3] || '').trim(), title = [num, (m[4] || of).trim()].filter(Boolean).join(' ');
  return { kind, title, rest: t.slice(m[0].length) };
}
const words = t => t.replace(/[*_$\s]/g, '').length;
// a paragraph → the paragraphs and boxes it holds, or null when it stays as it is
function plan(b) {
  if (!b || b.type !== 'p') return null; const out = []; let cur = { type: 'p', lines: [] }, fence = false, math = false;
  for (const l of String(b.text || '').split('\n')) {
    const h = !math && !fence ? label(l) : null, first = !out.length && !cur.lines.some(x => x.trim());
    if (h && (first || h.kind === 'proof') && !(cur.type === 'box' && cur.kind !== 'proof' && h.kind !== 'proof')) { if (cur.lines.some(x => x.trim())) out.push(cur); cur = { type: 'box', kind: h.kind, title: h.title, lines: [h.rest] }; }
    else if (cur.kind === 'proof' && cur.done && l.trim()) { out.push(cur); cur = { type: 'p', lines: [l] }; }
    else cur.lines.push(l);
    if (/^\s*```/.test(l)) fence = !fence; if ((l.replace(/\\\$/g, '').match(/\$/g) || []).length % 2) math = !math;
    if (cur.kind === 'proof' && !math && END.test(l)) cur.done = true;
  }
  out.push(cur); const L = out.map(x => { const r = { type: x.type, text: x.lines.join('\n').trim() }; if (x.type === 'box') { r.kind = x.kind; if (x.title) r.title = x.title; } return r; }).filter(x => x.text || x.type === 'box');
  if (!L.some(x => x.type === 'box') || L.some(x => x.type === 'box' && x.kind !== 'proof' && words(x.text) < 12) || L.some(x => x.kind === 'proof' && !words(x.text) && L.length > 1)) return null; // ("Example: n = 4." names what follows; it is not the example)
  return L;
}

// a proof in pieces: what belongs to it up to its end sign (or its last "continued" part), and what stands in the middle of it without being part of it.
// { proof, parts, aside, join } or null; join = the parts can become one text (equations with a number, figures and tables stay blocks of their own)
const HEAD = /^h[123]$|^page$|^divider$/, STATED = /^(def|thm|prop|lem|cor|claim|conj|sum|prob|sol|pencil|ex)$/, more = b => b.type === 'box' && b.kind === 'proof' && /^\(?continued\)?$/i.test((b.title || '').trim());
function pieces(list, i) {
  const p = list[i]; if (!p || p.type !== 'box' || p.kind !== 'proof' || more(p)) return null; let e = -1; const over = END.test(p.text || '');
  for (let j = i + 1; j < list.length && j <= i + 14; j++) { const b = list[j]; if (HEAD.test(b.type) || (b.type === 'box' && STATED.test(b.kind)) || (b.type === 'box' && b.kind === 'proof' && !more(b))) break; if (more(b)) e = j; else if (!over && e < 0 && (b.type === 'p' || b.type === 'math') && END.test(b.text || '')) { e = j; break; } if (more(b) && END.test(b.text || '')) break; }
  if (e < 0) return null; const R = list.slice(i + 1, e + 1), own = b => more(b) || (b.type !== 'box' && !b.aside), parts = R.filter(own);
  return { proof: p, parts, aside: R.filter(b => !own(b)), join: parts.every(b => (b.type === 'p' || more(b)) && !b.folds) };
}
const glue = (a, b) => !a ? b : a + (/(?:[,:;]|[a-z])$/.test(a.trim()) && /^\s*(\$|[a-z])/.test(b) ? '\n' : '\n\n') + b; // (a sentence that runs into its formula stays one paragraph)

window.NBTidy = function (H) {
  const { state, Store, change, renderAll, toast, undo, now, lsGet, lsSet, sortOrder } = H, KEY = 'nb.tidy';
  // what was looked at once is left alone, so an undo stays undone
  let seen = null; const load = () => { if (!seen) { try { seen = new Map(JSON.parse(lsGet(KEY) || '[]')); } catch (e) { seen = new Map(); } } return seen; };
  const hash = t => { let h = 0; for (let i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) | 0; return h; };
  const squash = t => String(t || '').replace(/\\[a-z]+\b|[^\p{L}\p{N}]/gu, '');
  function run(ids, live) {
    if (!state.docId || !state.loadedDoc) return 0; const S = load(), todo = [];
    for (const id of ids) { const b = state.blocks.get(id); if (!b || state.editing === id || b.type !== 'p' || (b.aside && b.aside.by === 'claude')) continue; const L = plan(b); if (!L) continue; const h = hash(b.text); if (S.get(id) === h) continue; S.set(id, h); todo.push([b, L]); }
    if (!todo.length) return live ? 0 : join(S); if (!live && Store.saveVersion) Store.saveVersion(state.docId, 'Before results were put into sections', H.ordered()).catch(() => {});
    lsSet(KEY, JSON.stringify([...S].slice(-600))); const kinds = [];
    const does = live ? change : (label, ids, fn) => fn(); // (on opening it is not your own step: Ctrl+Z is for what you did, and Versions has the note as it was)
    does('put into sections', todo.map(x => x[0].id), () => { const made = [];
      for (const [b, L] of todo) {
        const cs = b.comments || [], at = state.order.indexOf(b.id), nx = state.blocks.get(state.order[at + 1]), step = ((nx ? nx.pos : b.pos + 1024) - b.pos) / L.length, share = L.map(() => []);
        for (const c of cs) { const q = squash(c.quote).slice(0, 60), i = q ? L.findIndex(x => squash(x.text).includes(q)) : -1; share[Math.max(0, i)].push(c); } // each thread goes with the words it is about
        L.forEach((x, i) => { const t = i ? Object.assign({ id: b.id + 's' + i, created: b.created || now(), pos: b.pos + step * i }, b.aside ? { aside: b.aside } : {}, b.pg ? { pg: b.pg } : {}) : b;
          t.type = x.type; t.text = x.text; if (x.type === 'box') { t.kind = x.kind; if (x.title) t.title = x.title; kinds.push(x.kind); } if (share[i].length) t.comments = share[i]; else delete t.comments; t.updated = b.updated;
          if (i) { state.blocks.set(t.id, t); made.push(t.id); } Store.saveBlock(state.docId, t, 0); }); }
      sortOrder(); return made; });
    if (live) H.stayOpen(todo.map(x => x[0].id).concat([...state.order].filter(id => todo.some(x => id.startsWith(x[0].id + 's'))))); // just written: shut away the next time the note is opened
    const el = document.getElementById('blocks'); for (const [b] of todo) { const s = el.querySelector('#b-' + CSS.escape(b.id) + '>.slot'); if (s) s.innerHTML = ''; } renderAll();
    const n = kinds.length; if (live) toast(n === 1 ? 'Made a ' + H.KINDS[kinds[0]].label.toLowerCase() + ' section' : 'Put ' + n + ' results into their sections', 'Undo', undo); else join(S, true); return n; // (nothing is said when a note is opened: a version was saved, and the Undo of another message must stay)
  }
  // nothing stands in the middle of a proof: its pieces become one, and a remark or question that was in between comes right after it
  function join(S, quiet) {
    const L = H.ordered(), todo = []; for (let i = 0; i < L.length; i++) { const x = pieces(L, i); if (!x || (!x.aside.length && !(x.join && x.parts.some(more)))) continue; const key = 'j' + x.proof.id, h = hash([x.proof].concat(x.parts, x.aside).map(b => b.id + b.text).join()); if (S.get(key) === h) continue; S.set(key, h);
      if (x.join && x.parts.some(b => L.some(o => (o.text || '').includes('@[' + b.id)))) x.join = false; if (x.join || x.aside.length) todo.push(x); }
    if (!todo.length) return 0; lsSet(KEY, JSON.stringify([...S].slice(-600))); if (!quiet && Store.saveVersion) Store.saveVersion(state.docId, 'Before proofs were joined up', L).catch(() => {});
    for (const x of todo) { const p = x.proof;
      if (x.join) { for (const b of x.parts) { p.text = glue(String(p.text || '').trim(), String(b.text || '').trim()); if ((b.comments || []).length) p.comments = (p.comments || []).concat(b.comments); state.blocks.delete(b.id); Store.deleteBlock(state.docId, b.id); } p.updated = now(); Store.saveBlock(state.docId, p, 0); }
      else { const z = L[L.indexOf(x.parts[x.parts.length - 1]) + 1], a = x.parts[x.parts.length - 1].pos, step = ((z ? z.pos : a + 1024) - a) / (x.aside.length + 1); x.aside.forEach((b, i) => { b.pos = a + step * (i + 1); Store.saveBlock(state.docId, b, 0); }); } }
    sortOrder(); for (const x of todo) { const s = document.querySelector('#b-' + CSS.escape(x.proof.id) + '>.slot'); if (s) s.innerHTML = ''; } renderAll(); return todo.length;
  }
  return { run, left: id => run([id], true), all: () => run(state.order.slice()) };
};
Object.assign(window.NBTidy, { plan, label, END, pieces, glue });
})();
