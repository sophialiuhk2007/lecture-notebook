/* Peek: rest the pointer on a term or a symbol the note defines, and its definition shows in the preview card that links use.
   app.js calls NBPeek(H) once. The index is read from the page when the pointer rests, so there is nothing to keep up to date.
   Terms:   titles of definitions, and bold words that a definition introduces.
   Symbols: a formula that starts "V = …" (or "Let $V$ be …") in a definition or a "Notation" paragraph. The same start anywhere else gives
            the symbol another meaning, so it hides the earlier one: a wrong preview is worse than none. */
window.NBPeek = function (H) {
  'use strict';
  const { root, scroller, state } = H; const REST = 400, GAP = 4;
  const FORMULA = '\uFFFC'; // stands for a formula in the running text
  const texOf = k => { const a = k.querySelector('annotation'); return a ? a.textContent : ''; };
  const norm = t => String(t).replace(/\\(?:[,;:!]|displaystyle|quad\b)/g, '').replace(/\\prime\b/g, "'").replace(/\^\{?'+\}?/g, m => m.replace(/[^']/g, '')).replace(/[{}\s]/g, '');

  // ---- symbols
  const LETTER = '(?:\\\\(?:vec|hat|bar|tilde|dot|mathbb|mathbf|mathcal|mathfrak|mathscr|mathsf|boldsymbol|bm|widehat|widetilde|overline|underline)\\s*(?:\\{\\s*(?:\\\\[a-zA-Z]+|[a-zA-Z])\\s*\\}|\\\\[a-zA-Z]+|[a-zA-Z])|\\\\(?:[Aa]lpha|[Bb]eta|[Gg]amma|[Dd]elta|(?:var)?epsilon|zeta|eta|(?:var)?[Tt]heta|iota|kappa|[Ll]ambda|mu|nu|[Xx]i|[Pp]i|rho|[Ss]igma|tau|[Uu]psilon|(?:var)?[Pp]hi|chi|[Pp]si|[Oo]mega|ell)(?![a-zA-Z])|[a-zA-Z])';
  const SUB = "(?:\\s*[_^]\\s*(?:\\{[^{}]{1,12}\\}|\\\\[a-zA-Z]+|[a-zA-Z0-9*]))*(?:\\s*'){0,2}", ARGS = '(?:\\s*\\([^()=<>]{1,24}\\))?';
  const ONLY = new RegExp('^\\s*' + LETTER + SUB + ARGS + '\\s*$'), START = new RegExp('^\\s*(' + LETTER + SUB + ARGS + ')\\s*(?::\\s*=|=|\\\\(?:coloneqq|triangleq|equiv|overset\\s*\\{[^{}]*\\}\\s*\\{?\\s*=))');
  const UNSURE = /\b(?:if|iff|when|whenever|since|because|as|that|then|so|thus|hence|suppose|unless|have|get|gives|show)[\s(]*$/i; // "is diagonalizable if A = QDQ⁻¹" says something about A, it doesn't name it

  const LOCAL = /\b(?:any|every|each|some|arbitrary|let|given|fix)\b[^.;:]*$/i; // "for any matrix V": its own V, for as long as that sentence matters

  const isHead = b => /^h\d$/.test(b.type);
  const para = k => k.closest('p,li,td') || k.closest('.view');
  // the words beside a formula, up to the formula next to it
  function beside(k, back) { let s = '', n = k.closest('.katex-display') || k; const P = para(k);
    while (n && n !== P && s.length < 90) { const x = back ? n.previousSibling : n.nextSibling; if (!x) { n = n.parentNode; continue; } n = x; if (n.nodeType === 1 && (n.matches('.katex') || n.querySelector('.katex'))) break; s = back ? n.textContent + s : s + n.textContent; }
    return s; }
  function symbols() { // key → its meanings, in reading order
    const out = new Map(); let sec = 0;
    state.order.forEach((id, at) => { const b = state.blocks.get(id), el = b && document.getElementById('b-' + id); if (!el) return; if (isHead(b)) sec++;
      const view = el.querySelector('.view:not(.cmt .view)'); if (!view) return;
      view.querySelectorAll('.katex').forEach(k => { const t = texOf(k), before = beside(k, true), m = t.match(START); let key = m && m[1];
        if (!key && ONLY.test(t)) { const after = beside(k, false); if (/^\s*:?=/.test(after) || /^\s*(?:denotes?|stands for)\b/i.test(after) || (/\b(?:let|write|call)\s*$/i.test(before) && /^\s*(?:be|for)\b/i.test(after))) key = t; }
        const loose = !key && ONLY.test(t) && LOCAL.test(before); if (loose) key = t;
        if (!key) return; key = norm(key); const full = norm(t).replace(/[.,;]+$/, ''); const P = para(k), note = /^\s*Notation\b/i.test(P.textContent);
        const ok = !loose && (b.kind === 'def' || note) && !UNSURE.test(before); if (!out.has(key)) out.set(key, []); const L = out.get(key);
        if (!ok && !loose && m && L.length && L[L.length - 1].full === full) return; // the same line again, in a theorem or a proof: not a new meaning
        L.push({ id, at, sec, k, full, el: note && b.kind !== 'def' ? P : null, ok }); }); });
    return out;
  }
  function symbolAt(k, here) {
    const t = texOf(k); if (!ONLY.test(t)) return null; const L = symbols().get(norm(t)); if (!L) return null;
    let sec = 0; for (let i = 0; i <= here; i++) if (isHead(state.blocks.get(state.order[i]) || {})) sec++;
    const above = L.filter(d => d.k === k || k.compareDocumentPosition(d.k) & Node.DOCUMENT_POSITION_PRECEDING), near = above.filter(d => d.sec === sec).pop();
    const d = near || (L.length === 1 ? above[0] : null); // from another section only when the note gives it one meaning
    return d && d.ok ? d : null;
  }

  // ---- terms
  const PLAIN = /^(?:not|if|and|or|always|never|all|every|any|some|both|only|same|different|note|remark|proof|case|step|important|example|notation|definition|warning|recall|reminder|here|this|that|must|cannot|one|two|unique|exactly)$/i;
  const words = t => String(t).replace(/[\u200b\ufeff]/g, '').replace(/\s+/g, ' ').trim();
  function terms() {
    const out = []; const add = (t, id, at) => { t = words(t).replace(/\s*\([^)]*\)\s*$/, '').replace(/[.,:;]+$/, ''); if (t.length < 3 || t.length > 60 || t.split(' ').length > 6 || !/^\p{L}[\p{L}\p{N}'’ -]*$/u.test(t) || PLAIN.test(t)) return; out.push({ t, id, at }); };
    state.order.forEach((id, at) => { const b = state.blocks.get(id); if (!b || b.kind !== 'def') return; const el = document.getElementById('b-' + id); if (!el) return;
      if (b.title && !/[$\\]/.test(b.title)) add(H.plain(b.title), id, at);
      el.querySelectorAll('.view b,.view strong').forEach(x => { if (x.closest('.cmt') || x.querySelector('.katex')) return; let before = ''; const p = x.previousSibling; if (p) before = p.textContent; if (!words(before) || /\b(?:a|an|the|its|is|are|called|be|by|said to be|as)\s*$/i.test(before)) add(x.textContent, id, at); }); });
    return out;
  }
  const rx = t => new RegExp('(?<![\\p{L}\\p{N}])' + t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/[ -]+/g, '[\\s-]+') + '(?:s|es)?(?![\\p{L}\\p{N}])', 'giu');
  function caret(x, y) {
    if (document.caretPositionFromPoint) { const p = document.caretPositionFromPoint(x, y); return p && [p.offsetNode, p.offset]; }
    const r = document.caretRangeFromPoint && document.caretRangeFromPoint(x, y); return r && [r.startContainer, r.startOffset];
  }
  const inside = (r, x, y, g) => x >= r.left - g && x <= r.right + g && y >= r.top - g && y <= r.bottom + g;
  function termAt(x, y, view, here) {
    const c = caret(x, y); if (!c || c[0].nodeType !== 3 || !view.contains(c[0])) return null; const host = c[0].parentElement.closest('p,li,td,.view');
    const parts = []; let s = ''; const w = document.createTreeWalker(host, NodeFilter.SHOW_ALL, n => n.nodeType === 1 ? (n.matches('.katex') ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP) : n.nodeType === 3 && !n.parentElement.closest('.katex') ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP);
    while (w.nextNode()) { const n = w.currentNode; if (n.nodeType === 1) { s += FORMULA; continue; } parts.push([n, s.length]); s += n.data; }
    const put = (i, end) => { for (const [n, a] of parts) if (i >= a && (end ? i <= a + n.length : i < a + n.length)) return [n, i - a]; return null; };
    const hits = [], all = terms();
    for (const d of all) { if (state.order[here] === d.id) continue; for (const m of s.matchAll(rx(d.t))) { const a = put(m.index), b = put(m.index + m[0].length, true); if (!a || !b) continue;
      const r = document.createRange(); r.setStart(...a); r.setEnd(...b); if ([...r.getClientRects()].some(q => inside(q, x, y, 0))) hits.push({ d, r, n: m[0].length }); } }
    if (!hits.length) return null; const n = Math.max(...hits.map(h => h.n)), L = hits.filter(h => h.n === n); // the longest: "covariance matrix", not "matrix"
    const same = t => t.toLowerCase().replace(/-/g, ' '); if (all.some(d => d.id === state.order[here] && same(d.t) === same(L[0].d.t))) return null; // its own definition
    const above = L.filter(h => h.d.at < here).pop(), h = above || L[0]; return { id: h.d.id, range: h.r };
  }

  // ---- the pointer
  let tm = 0, px = 0, py = 0, shown = null; // shown = where the word or symbol is, while its card is up
  const shut = now => { clearTimeout(tm); if (!shown) return; shown = null; H.clearArrows(); now ? H.hidePreview() : H.hidePreviewSoon(); };
  const quiet = () => { if (state.editing) return true; const s = getSelection(); return !!(s && !s.isCollapsed); };
  function find(x, y) {
    const e = document.elementFromPoint(x, y); if (!e || !root.contains(e) || e.closest('a,button,input,textarea,.cmt,.ai,[contenteditable=true]')) return null;
    const view = e.closest('.view'), blk = e.closest('.blk'); if (!view || !blk) return null; const here = state.order.indexOf(blk.dataset.id); if (here < 0) return null;
    const k = e.closest('.katex'); if (k) { const d = symbolAt(k, here); return d && d.id !== blk.dataset.id ? { id: d.id, at: k, el: d.el } : null; }
    const t = termAt(x, y, view, here); return t && { id: t.id, at: t.range };
  }
  function rest() {
    if (quiet()) return; const f = find(px, py); if (!f) return;
    const rects = () => [...f.at.getClientRects()], rect = rects().find(r => inside(r, px, py, GAP)) || f.at.getBoundingClientRect();
    H.showPreview({ dataset: { ref: f.id }, getBoundingClientRect: () => rect }, f.el ? f.el.innerHTML : ''); shown = rects();
  }
  document.addEventListener('pointermove', e => {
    if (e.pointerType !== 'mouse') return; const x = e.clientX, y = e.clientY;
    if (shown) { if (shown.some(r => inside(r, x, y, GAP))) return; if (e.target.closest && e.target.closest('.preview')) return; shut(); }
    if (Math.abs(x - px) + Math.abs(y - py) < 3 && tm) return; px = x; py = y; clearTimeout(tm); tm = 0;
    if (e.buttons || !root.contains(e.target) || state.editing) return; tm = setTimeout(rest, REST);
  }, { passive: true });
  document.addEventListener('pointerdown', e => { if (!(e.target.closest && e.target.closest('.preview'))) shut(true); clearTimeout(tm); }, true);
  document.addEventListener('keydown', () => shut(true), true);
  document.addEventListener('pointerleave', () => shut());
  scroller.addEventListener('scroll', () => shut(true), { passive: true });
  return { find };
};
