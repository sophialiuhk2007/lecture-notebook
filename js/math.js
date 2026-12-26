/* Lecture Notebook math: everything between typing a formula and seeing it.
   Equation blocks, the in-place editor where formulas are typed and changed, copying and pasting math, and the symbol palette.
   js/formula.js reads what is typed; this file puts it on the page. app.js calls NBMath(host) once: host carries the helpers of
   app.js that are used here, and what is returned at the end is all that the rest of the app uses. */
window.NBMath = function (H) {
'use strict';
const C = window.AnnCore, F = window.Formula, K = window.MathKeys, $ = id => document.getElementById(id);
const { state, esc, lsGet, lsSet, MOD, KMAC, km, tidyTex, clipBlocks, closePops, computeNums, convertBlocks, dropBlock, insertAfter, insertBlocksAfter, oneStep, pasteBlocks, placePop, popRect, putImage, revertAuto, selIds, selSource, setSel, startEdit, stopEdit, toast, typeText, undoPast, ownLine } = H;

// an equation block's rows, one per line (a LaTeX environment may run over several lines), and how one row reads
function eqRows(src) {
  const out = []; let open = '';
  for (const l of bareTex(src).split('\n').map(l => l.trim()).filter(Boolean)) {
    const t = open ? open + ' ' + l : l; if ((t.match(/\\begin\{/g) || []).length > (t.match(/\\end\{/g) || []).length) { open = t; continue; } open = ''; out.push(t);
  }
  if (open) out.push(open); return out.length > 1 ? out.map(l => l.replace(/\s*\\\\$/, '')).filter(Boolean) : out;
}
function eqRowTex(src) {
  const mk = /^\s*([\uE0A0\uE0A1])/.exec(String(src || '')); if (mk && mk[1] === C.FX) return l => F.toTex(l).tex;
  if (mk) return l => { if (C.isTexLike(l)) return C.mathToLatex(l); try { return C.typstToTex(l); } catch (e) { return C.tyErrTex(l); } }; // typed in Typst, before short forms and LaTeX could be mixed
  return l => /\\[a-zA-Z]/.test(l) && !/[a-z]{4,}\s[a-z]{3,}/.test(l.replace(/\\[a-zA-Z]+/g, '')) ? C.mathToLatex(l) : C.mathToLatex(C.rewritePhrases(l));
}
function mathBlockTex(src) {
  const rows = eqRows(src), cv = eqRowTex(src); if (rows.length <= 1 && (!(rows[0] || '').includes('&') || /^\s*[\uE0A0\uE0A1]/.test(src))) return cv(rows[0] || '');
  const amp = rows.map(l => /(^|[^\\])&/.test(l.replace(/\\begin\{(\w+\*?)\}[\s\S]*?\\end\{\1\}|"[^"]*"|\b(?:cases|mat)\(.*\)/g, ''))), any = amp.some(Boolean);
  const tex = rows.map(l => unAligned(cv(l)));
  if (!any) return '\\begin{aligned}' + lineUp(tex).join('\\\\') + '\\end{aligned}';
  return '\\begin{aligned}' + tex.map((l, i) => (amp[i] || String(src).trim()[0] !== C.TY ? '' : '&') + l).join('\\\\') + '\\end{aligned}';
}
// rows typed without an & line up on their first = (≤, →, ~ …), the way they are written by hand; a row that goes on with "+ …" starts after it
const RELS = /^(?:=|<|>|:=|\\(?:leq?|geq?|neq?|sim|approx|equiv|cong|propto|to|rightarrow|longrightarrow|Rightarrow|implies|iff|Leftrightarrow|coloneqq|eqd|iid|ll|gg|xrightarrow|le|ge|overset)(?![A-Za-z]))/;
function lineUp(rows) {
  const at = rows.map(t => { let sp; try { sp = texTopSpans(t); } catch (e) { sp = null; } if (!sp) return -1; let d = 0; for (const [a, b] of sp) { const x = t.slice(a, b).trim(); if (/^[([]/.test(x)) d++; else if (/^[)\]]/.test(x)) d--; if (d > 0) continue; if (x === ':' && t[b] === '=') return a; if (RELS.test(x) && !(/^\\overset/.test(x) && !/\{(?:=|\\sim)\}/.test(x))) return a; } return -1; });
  const n = at.filter(a => a >= 0).length; if (!n || (n === 1 && at[0] >= 0 && rows.length > 1 && !rows.slice(1).every(r => /^\s*[-+]/.test(r)))) return rows.map(r => '&' + r);
  return rows.map((r, i) => at[i] >= 0 ? r.slice(0, at[i]) + '&' + r.slice(at[i]) : /^\s*[-+]/.test(r) ? '&\\quad ' + r : '&' + r);
}
// one row of a multi-line equation comes back wrapped in its own aligned when it has an &: unwrap it, so all the rows line up on their &
function unAligned(t) { const m = String(t).match(/^\s*\\begin\{aligned\}([\s\S]*)\\end\{aligned\}\s*$/); return m && !/\\begin\{aligned\}|\\\\/.test(m[1]) ? m[1] : t; }
// the equation block on the page, and open for editing: the equation stays exactly where it was, what you type sits in a small card under it
const eqBox = (b, label, live) => '<div class="eq' + (b.hl ? ' eqhl hl-' + esc(b.hl) : '') + '"><div class="eqb' + (live ? ' eqlive' : '') + '">' + (b.text ? km(mathBlockTex(b.text), true) : '') + '</div><div class="eqn">' + esc(label || '') + '</div></div>';
function eqView(b, label) { return b.text ? eqBox(b, label) : '<span class="ph">Empty equation</span>'; }
function eqEditor(b, label) {
  return '<div class="ed ip ip-math"><div class="view">' + eqBox(b, label, true) + '</div><div class="eqcard"><textarea data-field="text" data-eq="1" rows="1" spellcheck="false" autocapitalize="off" autocorrect="off" aria-label="Equation" placeholder="x bar = 1/n sum from i=1 to n of x_i" class="ip-text ip-mono">' + esc(eqSrcOf(b.text)) + '</textarea><div class="pverr eqerr" role="status"></div></div></div>';
}
// the box with the source: under the start of the formula, or of its second line when it goes over the end of one, and never outside the column of text or, when that is zoomed past the window, the page
function underFormula(lv, card, disp) {
  card.style.cssText = ''; const col = card.closest('.rt').getBoundingClientRect(), page = (card.closest('#scroll,.rbody') || document.body).getBoundingClientRect(), left = Math.max(col.left, page.left + 8), right = Math.min(col.right, page.right - 20), z = card.getBoundingClientRect().width / card.offsetWidth || 1; // (the page may be zoomed)
  card.style.maxWidth = Math.floor(Math.min(560, Math.max((right - left) / z, 200))) + 'px'; card.style.boxSizing = 'border-box';
  const h = card.offsetHeight, t = document.createRange(); t.selectNodeContents(card); const R = [...t.getClientRects()]; // over several lines: only as wide as its longest line
  if (R.length > 1) { const pad = card.offsetWidth - parseFloat(getComputedStyle(card).width) + 20, w = Math.ceil((Math.max(...R.map(r => r.right)) - Math.min(...R.map(r => r.left))) / z) + pad + 1; if (w < card.offsetWidth) { card.style.width = w + 'px'; if (card.offsetHeight > h) card.style.width = ''; } }
  if (disp) return; // never wider than the text; a displayed formula's box is centred under it
  const L = [...lv.querySelectorAll('.base')].map(x => x.getBoundingClientRect()).filter(r => r.width), c = card.getBoundingClientRect(); if (!L.length) L.push(lv.getBoundingClientRect());
  const end = L.reduce((a, r) => r.bottom > a.bottom ? r : a), low = end.bottom, last = L.filter(r => r.bottom > end.top + 4), x = Math.max(left, Math.min(...last.map(r => r.left).concat(right - c.width)));
  card.style.left = card.offsetLeft + (x - c.left) / z + 'px'; card.style.top = card.offsetTop + (low + 3 - c.top) / z + 'px';
}
// while you type, the last good drawing stays until there is a new one, and a complaint waits until you pause
function paintLive(el, tex, disp) { const h = tex ? km(tex, disp) : ''; if (h.includes(' fbad') && el.querySelector('.katex:not(.fbad)')) return; if (el._h !== h) { el.innerHTML = h; el._h = h; } }
function quietErr(el, msg, show) { clearTimeout(el._et); if (!msg) { show(''); return; } el._et = setTimeout(() => show(msg), 600); }
function eqRefresh(el, b) {
  const ev = el.querySelector('.eqlive'), er = el.querySelector('.eqerr'); if (!ev || !er) return; paintLive(ev, b.text ? mathBlockTex(b.text) : '', true);
  const bad = b.text && String(b.text).startsWith(C.FX) && eqRows(b.text).map(l => readFormula(l).err).find(Boolean); quietErr(er, bad && sayErr(bad), m => { er.textContent = m; });
}
// text → equation block: "$x$" in a paragraph becomes just the formula, and the words around it stay as words
function textToEq(text) {
  const t = String(text || '').trim(); if (!t) return '';
  const flat = []; const walk = (a) => { for (const n of a) { if (n.t === 'math' || n.t === 'dmath') flat.push({ m: formulaSrc(n.src, n.v) }); else if (n.t === 'text') flat.push({ v: n.v }); else if (Array.isArray(n.v)) walk(n.v); else if (n.v != null) flat.push({ v: String(n.v) }); } };
  try { walk(C.parseInline(t.replace(/\n+/g, ' '))); } catch (e) { return t; }
  if (!flat.some(x => x.m)) return eqStore(flat.map(x => x.v).join('')); // no $ … $: the text is the equation
  return eqStore(flat.map(x => x.m || (/[A-Za-z]/.test(x.v) ? '"' + x.v.replace(/"/g, '').replace(/\s+/g, ' ').trim() + '"' : x.v.trim())).filter(Boolean).join(' '));
}
// equation block → text: the equation comes back as a displayed formula ($ … $)
function eqToText(src) { const s = String(src || '').trim(); if (!s) return s; const rows = eqRows(s); return '$ ' + (rows.length === 1 && /^[\uE0A0\uE0A1]/.test(s) ? s[0] + rows[0] : mathBlockTex(s)) + ' $'; }
// ---- copying PART of a formula (Nov 10: "when I copy I just want the parts I selected")
// KaTeX draws a formula as pieces (.base) that break after each = + − … at the top level; split the LaTeX the same way so the selected
// pieces map back to their source. null when the split doesn't line up with the drawing (then the whole formula is copied).
function texParts(tex) { const t = texPieces(tex); return t ? t.parts.map(p => tex.slice(p.a, p.b)) : null; }
// the formula's top-level pieces (what KaTeX can break the line after) and, inside each, its top-level items with their place in the LaTeX
function texPieces(tex) {
  try {
    const nodes = katex.__parse(tex, { macros: Object.assign({}, KMAC), strict: false, throwOnError: true });
    const cls = (n) => !n ? 'mord' : n.type === 'atom' ? 'm' + n.family : (n.type === 'op' || n.type === 'operatorname') ? 'mop' : n.type === 'xArrow' ? 'mrel' : n.type === 'mclass' ? n.mclass : n.type === 'supsub' ? cls(n.base) : (n.type === 'kern' || n.type === 'spacing') ? 'sp' : 'mord';
    const K = nodes.map(cls); const ns = K.map((c, i) => i).filter(i => K[i] !== 'sp');
    for (let k = 0; k < ns.length; k++) { const i = ns[k]; if (K[i] !== 'mbin') continue; const p = k ? K[ns[k - 1]] : 'leftmost', nx = k < ns.length - 1 ? K[ns[k + 1]] : 'rightmost';
      if (['leftmost', 'mbin', 'mopen', 'mrel', 'mop', 'mpunct'].includes(p) || ['rightmost', 'mrel', 'mclose', 'mpunct'].includes(nx)) K[i] = 'mord'; }
    // where each top-level item sits in the LaTeX (KaTeX doesn't record it for every item): read the LaTeX the same way, item by item
    const sp = texTopSpans(tex); if (!sp || sp.length !== nodes.length) return null;
    const st = sp.map(x => x[0]), en = sp.map((x, i) => i < sp.length - 1 ? sp[i + 1][0] : tex.length);
    const parts = []; let cur = { a: 0, items: [] };
    for (let i = 0; i < nodes.length; i++) {
      if (K[i] !== 'sp') cur.items.push({ a: st[i], b: en[i] });
      if (K[i] !== 'mbin' && K[i] !== 'mrel') continue; let j = i; while (j + 1 < nodes.length && K[j + 1] === 'sp') j++;
      if (j >= nodes.length - 1) { i = j; continue; }
      const at = st[j + 1]; cur.b = at; parts.push(cur); cur = { a: at, items: [] }; i = j;
    }
    cur.b = tex.length; parts.push(cur);
    return { parts };
  } catch (e) { return null; }
}
// top-level items of a LaTeX formula as [start, end]: a command with its arguments, a {group}, \left…\right, \begin…\end or one character,
// each with its ^ _ ' scripts. Spacing commands (\, \; \quad …) are items of their own, as in KaTeX.
const TEX_ARGS = { frac: 2, dfrac: 2, tfrac: 2, cfrac: 2, binom: 2, dbinom: 2, tbinom: 2, genfrac: 6, overset: 2, underset: 2, stackrel: 2, textcolor: 2, colorbox: 2, href: 2,
  sqrt: 1, text: 1, textrm: 1, textbf: 1, textit: 1, mathrm: 1, mathbf: 1, mathit: 1, mathbb: 1, mathcal: 1, mathscr: 1, mathfrak: 1, mathsf: 1, mathtt: 1, boldsymbol: 1, bm: 1, operatorname: 1, 'operatorname*': 1,
  hat: 1, bar: 1, tilde: 1, vec: 1, dot: 1, ddot: 1, check: 1, breve: 1, acute: 1, grave: 1, widehat: 1, widetilde: 1, overline: 1, underline: 1, overbrace: 1, underbrace: 1, overrightarrow: 1, boxed: 1, phantom: 1, color: 1,
  xrightarrow: 1, xleftarrow: 1, xRightarrow: 1, xLeftarrow: 1, xleftrightarrow: 1, xmapsto: 1, pmod: 1, mbox: 1, dimn: 1, cancel: 1, not: 1 };
const TEX_SPACE = /^\\(,|;|:|!|quad|qquad| |enspace|thinspace|medspace|thickspace)$/;
function texTopSpans(t) {
  let i = 0; const n = t.length; const out = [];
  const ws = () => { while (i < n && /\s/.test(t[i])) i++; };
  const group = () => { let d = 0; for (; i < n; i++) { if (t[i] === '\\') { i++; continue; } if (t[i] === '{') d++; else if (t[i] === '}') { d--; if (!d) { i++; return true; } } } return false; };
  const cmd = () => { let j = i + 1; if (/[A-Za-z]/.test(t[j] || '')) { while (j < n && /[A-Za-z]/.test(t[j])) j++; if (t[j] === '*') j++; } else j++; const name = t.slice(i + 1, j); i = j; return name; };
  const arg = () => { ws(); if (i >= n) return; if (t[i] === '{') return group(); if (t[i] === '\\') { cmd(); return; } i++; };
  const one = () => { // one item, without scripts; returns false for spacing
    const c = t[i];
    if (c === '{') { group(); return true; }
    if (c === '\\') {
      const s0 = i; const name = cmd();
      if (TEX_SPACE.test('\\' + name)) return false;
      if (name === 'left') { let d = 1; while (i < n && d) { if (t.startsWith('\\left', i) && !/[A-Za-z]/.test(t[i + 5] || '')) { d++; i += 5; continue; } if (t.startsWith('\\right', i) && !/[A-Za-z]/.test(t[i + 6] || '')) { d--; i += 6; if (!d) { ws(); if (t[i] === '\\') cmd(); else i++; } continue; } i++; } return true; }
      if (name === 'begin') { const m = t.slice(i).match(/^\{([^}]*)\}/); if (!m) return true; const env = m[1]; const end = t.indexOf('\\end{' + env + '}', i); i = end < 0 ? n : end + 6 + env.length; return true; }
      if (name === 'sqrt' || /^x[A-Za-z]*arrow$|^xmapsto$/.test(name)) { ws(); if (t[i] === '[') { const e = t.indexOf(']', i); i = e < 0 ? n : e + 1; } }
      for (let k = 0; k < (TEX_ARGS[name] || 0); k++) arg();
      return s0 !== i;
    }
    i++; return true;
  };
  ws();
  while (i < n) {
    const s0 = i; const real = one(); if (!real) { out.push([s0, i]); ws(); continue; }
    for (;;) { const k = i; ws(); if (t[i] === '^' || t[i] === '_') { i++; arg(); continue; } if (t[i] === "'") { i++; continue; } i = k; break; }
    out.push([s0, i]); ws();
  }
  return out;
}
// the LaTeX of the selected part of a drawn formula (kEl = .katex or .katex-display), or null for "all of it":
// item by item when the drawing lines up with the LaTeX's items, else piece by piece (between = + − …)
function partialTex(kEl, range) {
  const k = kEl.classList.contains('katex') ? kEl : kEl.querySelector('.katex'); if (!k) return null;
  const a = k.querySelector('annotation'); if (!a) return null; const tex = a.textContent.trim();
  const bases = [...k.querySelectorAll(':scope > .katex-html > .base')]; const tp = texPieces(tex); if (!tp || tp.parts.length !== bases.length) return null;
  // part of el really selected (a selection that only touches its edge doesn't count)
  const hit = (el) => { try { const q = document.createRange(); q.selectNodeContents(el); const qe = q.cloneRange(); qe.collapse(false); const qs = q.cloneRange(); qs.collapse(true);
    return qe.comparePoint(range.startContainer, range.startOffset) < 0 && qs.comparePoint(range.endContainer, range.endOffset) > 0; } catch (e) { return false; } };
  const spans = []; let fine = true;
  bases.forEach((b, bi) => { const kids = [...b.children].filter(c => !c.classList.contains('strut') && !c.classList.contains('mspace')); const its = tp.parts[bi].items;
    if (kids.length === its.length) kids.forEach((c, i) => spans.push({ a: its[i].a, b: its[i].b, on: hit(c) })); else { fine = false; } });
  let on;
  if (fine && spans.length) on = spans; else on = tp.parts.map((p, i) => ({ a: p.a, b: p.b, on: hit(bases[i]) }));
  const i = on.findIndex(x => x.on); let j = -1; on.forEach((x, k2) => { if (x.on) j = k2; });
  if (i < 0 || (i === 0 && j === on.length - 1)) return null;
  return tex.slice(on[i].a, on[j].b).trim() || null;
}
// "Theorem 3", "Thm 3", "Def. 2", "eq (1)", "§2" in plain text -> stable @[id] references
const REFWORDS = { theorem: 'Theorem', thm: 'Theorem', definition: 'Definition', defn: 'Definition', def: 'Definition', proposition: 'Proposition', prop: 'Proposition', lemma: 'Lemma', lem: 'Lemma',
  corollary: 'Corollary', cor: 'Corollary', example: 'Example', ex: 'Example', exercise: 'Exercise', conjecture: 'Conjecture', conj: 'Conjecture', claim: 'Claim', problem: 'Problem', prob: 'Problem', figure: 'Figure', fig: 'Figure' };
function autoLink(text, selfId) {
  if (!text) return text;
  computeNums();
  const byLabel = {}; for (const [id, n] of Object.entries(state.nums)) if (id !== selfId) byLabel[n.label.toLowerCase()] = id;
  const ext = (state.noLink && state.noLink[selfId]) || new Set(); // numbers in text pasted from elsewhere (noAutoLink)
  let out = text.replace(/(^|[^@\w\[])(theorem|thm|definition|defn|def|proposition|prop|lemma|lem|corollary|cor|example|ex|exercise|conjecture|conj|claim|problem|prob|figure|fig)\.?\s?(\d+)\b/gi, (m, pre, w, n) => {
    const k = (REFWORDS[w.toLowerCase()] + ' ' + n).toLowerCase(); const id = !ext.has(k) && byLabel[k]; return id ? pre + '@[' + id + ']' : m; });
  out = out.replace(/(^|[^@\w\[])(?:eq\.?|eqn\.?|equation)\s?\((\d+)\)/gi, (m, pre, n) => { const id = !ext.has('(' + n + ')') && byLabel['(' + n + ')']; return id ? pre + '@[' + id + ']' : m; });
  out = out.replace(/(^|[^@\w\[])§\s?(\d+(?:\.\d+)*)/g, (m, pre, n) => { const id = byLabel['§' + n]; return id ? pre + '@[' + id + ']' : m; });
  return out;
}

// ---------------------------------------------------------------- in-place rich editing: you edit the rendered text. Math shows as math (click,
// arrow or Backspace into it to edit it), bold/italic/highlights show as formatting. The stored text stays the same simple syntax.
// Math is always a formula you can see: $ … $ in the stored text. While you type a sentence, only notation that can't be anything else (x_i, n >= 30)
// turns into one, once, and Backspace gives back what you typed; phrases ("sum from i=1 to n of x_i") are only offered (Tab). js/formula.js decides.
const ZW = '\uFEFF', SENT = '\uE001';
const SF_OP = '(?:[A-Za-z]|' + F.GREEK + ')', SF_WORD = new RegExp('(?:(?:^|[^A-Za-z\\\\])' + SF_OP + '|[)\\]}0-9])(sr|sq|cb|invs)$'), SF_NUM = new RegExp('(?:^|[^A-Za-z0-9_^.\\\\{])' + SF_OP + '\\d$');
const autoMathOn = () => lsGet('nb.automath') !== 'off';
const bareTex = (s) => String(s == null ? '' : s).replace(/^\s*[\uE0A0\uE0A1]/, '');
// same formula? (compares what KaTeX would draw, so spacing and brace style don't matter)
const mmlOf = t => { try { return katex.renderToString(tidyTex(t), { output: 'mathml', throwOnError: true, macros: Object.assign({}, KMAC), strict: false }).replace(/<annotation[\s\S]*?<\/annotation>/, '').replace(/\s+/g, '').replace(/ ?(stretchy|fence|lspace|rspace|separator)="[^"]*"/g, '').replace(/<mo>[|∣]<\/mo>/g, '|'); } catch (e) { return null; } };
// a formula as you type it → { tex, err }: err says what is missing or not understood (tex is still the best reading of the rest)
function readFormula(src) {
  const r = F.toTex(src); if (r.err || !r.tex) return r;
  try { katex.renderToString(tidyTex(r.tex), { displayMode: true, throwOnError: true, strict: false, macros: Object.assign({}, KMAC) }); return r; }
  catch (e) { const m = String((e && e.message) || '').match(/Undefined control sequence: (\\[A-Za-z]+|\\.)/); return { tex: r.tex, err: m ? m[1] + ' isn’t a command I know' : 'this can’t be read as a formula yet' }; }
}
const sayErr = (m) => m[0].toUpperCase() + m.slice(1) + '.';
function previewHtml(r, disp) { const h = km(r.tex, disp); return (h.includes(' fbad') ? '' : h) + (r.err ? '<div class="pverr">' + esc(sayErr(r.err)) + '</div>' : ''); }
// what is saved between the $ … $: plain LaTeX as it is; anything with short forms gets the marker (never starts with a bare digit: "$5" is money)
function storeFormula(txt) {
  const t = String(txt || '').trim(); if (!t) return '';
  if (!/^\d/.test(t)) { const a = mmlOf(t); if (a && a === mmlOf(F.toTex(t).tex) && a === mmlOf(C.wordsToTex(t))) return t; }
  return C.FX + t;
}
// a saved formula as the text you edit: what was typed, unless it was read by older rules and would now read differently (then its LaTeX)
function formulaSrc(src, tex) {
  const v = bareTex(src != null ? src : tex).replace(/\uE000/g, ' ').trim(); if (src == null || String(src).startsWith(C.FX)) return v;
  const a = mmlOf(tex); return a == null || /\\textcolor\{#B4462D\}/.test(tex) || a === mmlOf(F.toTex(v).tex) ? v : tex;
}
// plain text boxes (comments, captions, table cells) show and take $ … $ as you type it; the markers are put in when it is saved
const showMath = (v) => String(v || '').replace(/[\uE0A0\uE0A1]/g, '');
function markMath(v, old) {
  v = String(v || ''); const was = new Map(); String(old || '').replace(/[\uE0A0\uE0A1][^$]*/g, m => { was.set(m.slice(1).trim(), m.trim()); return m; });
  let out = '', p = 0; for (const m of C.mathRanges(v)) { const x = v.slice(m.a, m.b); out += v.slice(p, m.a) + (/^[\uE0A0\uE0A1]/.test(x) ? x : was.get(x) || storeFormula(x)); p = m.b; } return out + v.slice(p);
}
// an equation block's text as you edit it, and back
function eqSrcOf(text) {
  const t = String(text || ''), v = bareTex(t); if (!v.trim() || t.startsWith(C.FX)) return v;
  const tex = mathBlockTex(t), a = mmlOf(tex); if (a == null || /\\textcolor\{#B4462D\}/.test(tex) || a === mmlOf(mathBlockTex(C.FX + v))) return v;
  return eqRows(t).map(eqRowTex(t)).join('\n');
}
function eqStore(v) {
  v = String(v || ''); if (!v.trim()) return '';
  return !/^\s*\d/.test(v) && eqRows(v).every(l => { const a = mmlOf(l.replace(/&/g, '')); return a && a === mmlOf(F.toTex(l.replace(/&/g, '')).tex); }) && mmlOf(mathBlockTex(v)) === mmlOf(mathBlockTex(C.FX + v)) ? v : C.FX + v;
}
// formulas the selection runs over are shown selected as one piece; only a drag that stays inside one formula shows (and copies) a part of it
function markSel() {
  const s = getSelection(), on = new Set(); if (s.rangeCount && !s.isCollapsed) { const r = s.getRangeAt(0), of = n => { const e = n.nodeType === 1 ? n : n.parentElement; return e && e.closest('.katex'); }, a = of(r.startContainer); const root = r.commonAncestorContainer.nodeType === 1 ? r.commonAncestorContainer : r.commonAncestorContainer.parentElement;
    if (!(a && a === of(r.endContainer)) && root && !root.closest('.katex') && root.closest('#blocks,.cmt,.rpanel')) for (const k of root.querySelectorAll('.katex')) if (r.intersectsNode(k)) on.add(k); }
  document.querySelectorAll('.katex.msel').forEach(k => { if (!on.has(k)) k.classList.remove('msel'); }); on.forEach(k => k.classList.add('msel'));
}
document.addEventListener('selectionchange', () => {
  markSel(); { const f = document.activeElement; if (RT.is(f) && !xDrag) RT.offMark(f); }
  const cur = RT.curSrc();
  document.querySelectorAll('.rt .msrc').forEach(sp => { if (sp !== cur) RT.closeSrc(sp, null); });
  if (cur) RT.srcPrev(); else RT.srcPrev(true);
  Menu.check();
  if (RT._tip) { const s = getSelection(); if (!s.isCollapsed || !RT._tip.d.contains(s.focusNode) || RT.selOff(RT._tip.d)[0] !== RT._tip.c) RT.tip(null); }
});
document.addEventListener('scroll', () => { RT.tip(null); if (RT.curSrc()) RT.srcPrev(); }, true);
// your own short names: xn → \bar{X}_n. Kept on this device
const mine = () => { const t = lsGet('nb.mathkeys') || ''; if (mine._t !== t) { mine._t = t; try { mine._v = JSON.parse(t) || {}; } catch (e) { mine._v = {}; } } return mine._v; };
// the formulas already in this note, most used first: typing the start of one offers the rest
function usedFormulas() {
  const n = new Map(), add = t => { t = bareTex(t).trim(); if (t.length > 4 && t.length < 200) n.set(t, (n.get(t) || 0) + 1); };
  for (const id of state.order) { const b = state.blocks.get(id); if (!b || !b.text || b.type === 'code') continue; if (b.type === 'math') { if (!/\n/.test(b.text)) add(b.text); } else for (const m of C.mathRanges(String(b.text))) add(b.text.slice(m.a, m.b)); }
  return [...n].sort((a, b) => b[1] - a[1]).map(x => x[0]);
}
// what the word being typed could become, under the formula: Tab takes the first, ↓ and Enter any of them, Esc hides the list
const Menu = {
  el: null, x: null, items: [], i: -1,
  hide() { if (this.el) this.el.hidden = true; this.x = null; this.items = []; this.i = -1; },
  check() { const x = this.x; if (x && (x.tagName === 'TEXTAREA' ? document.activeElement !== x : RT.curSrc() !== x || RT.view(x).o !== this.o)) this.hide(); },
  show(x, typed) {
    if (!typed || x._quiet) { x._quiet = false; return this.hide(); } const v = RT.view(x); if (!x._used) x._used = usedFormulas();
    const items = K.complete(v.before, v.after, { mine: mine(), used: x._used }).filter(it => { it.tex = F.toTex(it.show.replace(/\u2038/g, '')).tex; return !km(it.tex, false).includes(' fbad'); }); if (!items.length) return this.hide();
    let el = this.el; if (!el) { el = this.el = document.createElement('div'); el.id = 'mathMenu'; el.className = 'mathmenu'; el.setAttribute('role', 'listbox'); document.body.appendChild(el); el.addEventListener('pointerdown', e => { e.preventDefault(); const b = e.target.closest('[data-i]'); if (b) this.take(+b.dataset.i); }); }
    this.x = x; this.items = items; this.i = -1; this.o = v.o; this.paint(); el.hidden = false;
    const c = (x.tagName === 'TEXTAREA' ? x.closest('.eqcard') || x : x.classList.contains('float') ? RT.inn(x) : x).getBoundingClientRect(), h = el.offsetHeight; el.style.left = Math.max(8, Math.min(innerWidth - el.offsetWidth - 8, c.left)) + 'px'; el.style.top = (c.bottom + 4 + h > innerHeight ? c.top - h - 4 : c.bottom + 4) + 'px';
  },
  paint() { const tab = this.i < 0 ? this.items.findIndex(x => !x.used) : -1; this.el.innerHTML = this.items.map((it, k) => '<button type="button" tabindex="-1" role="option" data-i="' + k + '" aria-selected="' + (k === this.i) + '"><span class="g">' + km(it.tex, false) + '</span><span class="w">' + esc(it.name) + '</span>' + (k === tab ? '<kbd>Tab</kbd>' : k === this.i ? '<kbd>↵</kbd>' : '') + '</button>').join(''); },
  take(k) { const x = this.x, it = this.items[k]; if (!x || !it) return; const at = it.ins.indexOf(K.CARET), ins = it.ins.replace(K.CARET, ''); this.hide(); const u = RT.edit(x, { del: it.del, ins, cut: it.cut, at: at < 0 ? ins.length : at }); x._undo = u;
    if (x.tagName !== 'TEXTAREA') { const d = x.closest('.rt'); x._hist.length = ++x._hi; x._hist.push({ t: RT.inn(x).textContent, o: u.c }); RT.fire(d); RT.srcPrev(); } },
  key(x, e) {
    if (this.x !== x || !this.items.length || e.metaKey || e.ctrlKey || e.altKey) return false; const k = e.key;
    if (k === 'ArrowDown' || k === 'ArrowUp') { if (k === 'ArrowUp' && this.i < 0) return false; this.i = Math.max(-1, Math.min(this.items.length - 1, this.i + (k === 'ArrowDown' ? 1 : -1))); this.paint(); return true; }
    if (k === 'Escape') { this.hide(); return true; }
    if ((k === 'Enter' || k === 'Tab') && this.i >= 0) { this.take(this.i); return true; }
    if (k === 'Tab' && !e.shiftKey) { const j = this.items.findIndex(y => !y.used); if (j >= 0) { this.take(j); return true; } }
    return false;
  }
};
const RT = {
  ready: false,
  is(f) { return !!(f && f.classList && f.classList.contains('rt')); },
  atomHtml(tex, disp, src) { return '<span class="matom' + (disp ? ' disp' : '') + '" contenteditable="false" data-tex="' + esc(tex) + '"' + (src != null && src !== tex ? ' data-src="' + esc(src) + '"' : '') + '>' + km(tex, !!disp) + '</span>' + ZW; },
  refLabel(id) { const n = state.nums[id]; return n ? n.label : (state.blocks.get(id) ? 'here' : '?? deleted'); },
  inl(a) {
    // a subscript and a superscript side by side are stacked (x~i~^2^, Σ~i=1~^n^), like in math
    const b = []; for (let k = 0; k < a.length; k++) { const n = a[k], nx = a[k + 1]; if ((n.t === 'sub' && nx && nx.t === 'sup') || (n.t === 'sup' && nx && nx.t === 'sub')) { b.push({ t: '_ss', sub: n.t === 'sub' ? n : nx, sup: n.t === 'sup' ? n : nx }); k++; } else b.push(n); }
    a = b;
    return a.map(n => n.t === '_ss' ? '<span class="sss"><sub>' + RT.inl(n.sub.v) + '</sub><sup>' + RT.inl(n.sup.v) + '</sup></span>' : n.t === 'sub' ? '<sub>' + RT.inl(n.v) + '</sub>' : n.t === 'sup' ? '<sup>' + RT.inl(n.v) + '</sup>' : n.t === 'text' ? esc(n.v) : n.t === 'math' ? RT.atomHtml(n.v, false, n.src) : n.t === 'dmath' ? RT.atomHtml(n.v, true, n.src)
      : n.t === 'b' ? '<b>' + RT.inl(n.v) + '</b>' : n.t === 'i' ? '<i>' + RT.inl(n.v) + '</i>' : n.t === 'u' ? '<u>' + RT.inl(n.v) + '</u>'
      : n.t === 'hl' ? '<mark class="hl hl-' + esc(n.c) + '" data-c="' + esc(n.c) + '">' + RT.inl(n.v) + '</mark>' : n.t === 'ask' ? '<span class="ask">' + RT.inl(n.v) + '</span>'
      : n.t === 'sty' ? '<span class="sty' + (n.c ? ' tc-' + esc(n.c) : '') + (n.s ? ' ts-' + esc(n.s) : '') + '"' + (n.c ? ' data-c="' + esc(n.c) + '"' : '') + (n.s ? ' data-s="' + esc(n.s) + '"' : '') + '>' + RT.inl(n.v) + '</span>'
      : n.t === 'code' ? '<code>' + esc(n.v) + '</code>' : n.t === 'ref' ? '<span class="refc" contenteditable="false" data-id="' + esc(n.id) + '">' + esc(RT.refLabel(n.id)) + '</span>' + ZW
      : n.t === 'cfx' ? esc(n.raw) : '').join(''); // a correction marker is edited as its source text
  },
  // paragraphs (blank-line separated) become blocks with the same spacing as the rendered notes, so nothing shifts when you click in
  html(src) {
    src = String(src || ''); if (!src) return '';
    // list lines are their own rows with the same hanging indent as the rendered list, so nothing shifts when you click in
    return src.split('\n\n').map(par => { if (!par) return '<div class="rtp"><br></div>';
      const ls = par.split('\n'); let h = ''; let prevDiv = false;
      const LI = /^[ \u00a0]*(?:[-•◦▪+☐☑]|\d+[.)])\s/; const isL = ls.map(l => LI.test(l));
      // nesting as the rendered note shows it: a list can only go one level deeper than the item above it (6 stray spaces on a first bullet is still level 0)
      // …and, like the rendered note, a top-level item that switches between numbered and bulleted starts a new list (with a gap before it)
      let depth = -1, ord = null; const brk = ls.map(() => false);
      const lvs = ls.map((l, i) => { if (!isL[i]) { depth = -1; ord = null; return 0; } const lv = Math.min(5, l.match(/^[ \u00a0]*/)[0].length >> 1); const o = /^[ \u00a0]*(\+|\d+[.)])\s/.test(l);
        if (ord === null) ord = o; else if (lv === 0 && o !== ord) { ord = o; depth = -1; brk[i] = true; }
        depth = Math.min(lv, depth + 1); return depth; });
      ls.forEach((l, i) => { const ind = l.match(/^[ \u00a0]*/)[0]; let rest = l.slice(ind.length); if (/^- /.test(rest)) rest = '• ' + rest.slice(2);
        const mm = rest.match(/^([•◦▪+☐☑]|\d+[.)])\s/);
        // text right before / after a list gets the same breathing room as in the rendered note (paragraph / list margins)
        if (mm) { const lv = lvs[i]; const task = /[☐☑]/.test(mm[1]); h += '<div class="rtl' + (task ? ' rtask' : '') + (i > 0 && (!isL[i - 1] || brk[i]) && !/^\s*(\$\$[^$]+\$\$|\$\s[^$]*\s\$)\s*$/.test(ls[i - 1]) ? ' gt' : '') + (i < ls.length - 1 && (!isL[i + 1] || brk[i + 1]) ? ' gb' : '') + '" data-ind="' + ind.length + '" style="--lv:' + lv + ';--mw:' + RT.mw(mm[0]) + 'em">' + (RT.inl(C.parseInline(rest)).replace(mm[0], '<span class="rtm">$&</span>') || '<br>') + '</div>'; prevDiv = true; }
        else { if (i > 0 && !prevDiv) h += '<br>'; h += '\u00a0'.repeat(ind.length) + RT.inl(C.parseInline(rest)); prevDiv = false; }
      });
      if (/\n$/.test(par)) h += '<br>'; if (!h) h = '<br>';
      return '<div class="rtp">' + h + '</div>'; }).join('');
  },
  // width of a list marker ("• ", "1. ", "☐ ") in em of the note font
  mw(mk) {
    const c = RT._mw || (RT._mw = {}); if (c[mk] != null) return c[mk];
    // measured against a 10em ruler in the same place, so page zoom and font loading can't skew it
    const host = document.getElementById('blocks') || document.body; const box = document.createElement('div'); box.className = 'view'; box.style.cssText = 'position:absolute;visibility:hidden;left:0;top:0;min-height:0;white-space:pre';
    box.innerHTML = '<span style="display:inline-block;width:10em;height:1px"></span><span></span>'; box.lastChild.textContent = mk; host.appendChild(box);
    const em = box.firstChild.getBoundingClientRect().width / 10; const w = em ? box.lastChild.getBoundingClientRect().width / em : 0.6; box.remove();
    if (!RT._mwHook && document.fonts) { RT._mwHook = true; const reset = () => { RT._mw = {}; }; document.fonts.ready.then(reset); try { document.fonts.addEventListener('loadingdone', reset); } catch (e) {} }
    return em ? (c[mk] = Math.round(w * 1e5) / 1e5) : w; // (the notes are hidden: a guess, not remembered)
  },
  // the selection as note source (*bold*, __underline__, $math$ …), keeping formatting that starts before the selection
  // formulas only partly in the selection: mark them with the LaTeX of the selected part (ser / selPlain use it)
  markPartial(r) { const out = []; for (const c of [r.startContainer, r.endContainer]) { const e = c.nodeType === 1 ? c : c.parentElement; const a = e && e.closest('.matom'); const k = a && a.querySelector('.katex'); if (a && k && !out.includes(a)) { const pt = partialTex(k, r); if (pt) { a.dataset.cpo = pt; out.push(a); } } } return () => out.forEach(a => delete a.dataset.cpo); },
  selMarkup(el, r) {
    const un = RT.markPartial(r); try {
    let n = r.commonAncestorContainer; if (n.nodeType === 3) n = n.parentNode;
    const at = n.closest && n.closest('.matom'); let frag;
    if (at && el.contains(at)) { frag = document.createDocumentFragment(); frag.appendChild(at.cloneNode(true)); n = at.parentNode; } else frag = r.cloneContents();
    while (n && n !== el && el.contains(n)) { if (!(n.tagName === 'DIV' && n.classList.contains('rtp'))) { const w = n.cloneNode(false); w.appendChild(frag); frag = document.createDocumentFragment(); frag.appendChild(w); } n = n.parentNode; }
    const tmp = document.createElement('div'); tmp.appendChild(frag); return RT.ser(tmp);
    } finally { un(); }
  },
  selPlain(r) {
    const un = RT.markPartial(r); const box = document.createElement('div');
    try { const e0 = r.commonAncestorContainer.nodeType === 1 ? r.commonAncestorContainer : r.commonAncestorContainer.parentElement; const at = e0 && e0.closest('.matom'); box.appendChild(at ? at.cloneNode(true) : r.cloneContents()); } finally { un(); }
    box.querySelectorAll('.matom').forEach(a => { const tex = (a.dataset.cpo || a.dataset.tex || '').trim(); a.replaceWith(document.createTextNode(tex ? '$' + tex + '$' : '')); });
    box.querySelectorAll('.katex').forEach(k => { const a = k.querySelector('annotation'); k.replaceWith(document.createTextNode(a ? '$' + a.textContent.trim() + '$' : k.textContent)); });
    box.querySelectorAll('br').forEach(b => b.replaceWith('\n')); box.querySelectorAll('.rtp').forEach((p, i) => { if (i) p.prepend('\n\n'); });
    return box.textContent.replace(/[\u200b\uFEFF]/g, '').replace(/\u00a0/g, ' ');
  },
  clipNorm(t) { return String(t || '').replace(/\r/g, '').replace(/[\u200b\uFEFF]/g, '').trim(); },
  // clipboard that came from these notes: its formatted source, or null
  clipMarkup(cd) {
    const html = cd.getData('text/html') || ''; const mm = html.match(/data-nbrt="([^"]*)"/); if (mm) { try { return decodeURIComponent(mm[1].replace(/&amp;/g, '&')); } catch (e) {} }
    const t = cd.getData('text/plain'); if (RT._clip && t && RT.clipNorm(t) === RT.clipNorm(RT._clip.plain)) return RT._clip.markup;
    return null;
  },
  isBlockClip(cd) { return !!clipBlocks(cd); },
  wrapOf(c) {
    const t = c.tagName;
    if (t === 'B' || t === 'STRONG') return ['*', '*']; if (t === 'I' || t === 'EM') return ['_', '_']; if (t === 'U') return ['__', '__'];
    if (t === 'MARK') { const col = c.dataset.c || 'yellow'; return [col === 'yellow' ? '==' : '=={' + col + '}', '==']; }
    if (t === 'SUB' || t === 'SUP') { const k = t === 'SUB' ? '~' : '^'; const x = c.textContent.replace(/[\u200b\uFEFF]/g, ''); if (!x) return ['', '']; return /[\s~^$]/.test(x) ? [k + '{', '}' + k] : [k, k]; }
    if (t === 'CODE') return ['`', '`']; if (t === 'SPAN' && c.classList.contains('ask')) return ['??', '??'];
    if (t === 'SPAN' && c.classList.contains('sty')) { const sp = [c.dataset.c ? 'c=' + c.dataset.c : '', c.dataset.s ? 's=' + c.dataset.s : ''].filter(Boolean).join(','); return sp ? ['%%{' + sp + '}', '%%'] : ['', '']; }
    if (t === 'SPAN' && /bold|[6-9]00/.test(c.style.fontWeight || '')) return ['*', '*']; if (t === 'SPAN' && c.style.fontStyle === 'italic') return ['_', '_'];
    return ['', ''];
  },
  // a text node's characters as they are stored: what is on the page as plain words must not come back as markup, so a literal $ is \$ and
  // a ^ or ~ that would read as a super/subscript ("x^2+y^2") gets a \ too (not inside `code`)
  units(n) {
    const d = n.data, u = [...Array(d.length)].map((_, i) => /[\u200b\uFEFF\uE001]/.test(d[i]) ? '' : /[\u00a0\uE000]/.test(d[i]) ? ' ' : d[i]);
    if (/[$^~]/.test(d) && !(n.parentElement && n.parentElement.closest('code'))) for (let i = 0; i < d.length; i++) if (d[i] === '$' || (/[\^~]/.test(d[i]) && d[i - 1] !== d[i] && RT.scr[d[i]].test(d.slice(i + 1)))) u[i] = '\\' + d[i];
    return u;
  },
  scr: { '^': /^(?:[^\s~^$]+\^|\{[^\n$]+?\}\^)/, '~': /^(?:[^\s~^$]+~|\{[^\n$]+?\}~)/ },
  // DOM -> source. With `stop` ({node, offset}) returns the source text before that DOM position.
  ser(root, stop) {
    const STOP = {}; let out = '';
    const walk = (n) => {
      for (let i = 0; i < n.childNodes.length; i++) {
        if (stop && stop.node === n && stop.offset === i) throw STOP;
        const c = n.childNodes[i];
        if (c.nodeType === 3) { const u = RT.units(c); if (stop && stop.node === c) { out += u.slice(0, stop.offset).join(''); throw STOP; } out += u.join(''); continue; }
        if (c.nodeType !== 1) continue;
        if (c.classList.contains('matom')) { const tex = (c.dataset.cpo ? c.dataset.cpo : c.dataset.src != null ? c.dataset.src : c.dataset.tex || '').replace(/\uE000/g, ' ').trim(); if (tex) out += c.classList.contains('disp') ? '$ ' + tex + ' $' : '$' + tex + '$'; if (stop && c.contains(stop.node)) throw STOP; continue; }
        if (c.classList.contains('refc')) { out += '@[' + c.dataset.id + ']'; if (stop && c.contains(stop.node)) throw STOP; continue; }
        if (c.classList.contains('msrc')) { // a formula being typed is saved as it stands
          const dp = c.classList.contains('disp') ? ' ' : '', t = RT.srcText(c), body = t.replace(/(^|[^\\])\$/g, '$1').trim(), same = c.dataset.orig != null && body === c.dataset.orig.trim();
          const v = same ? (c.dataset.src != null ? c.dataset.src : c.dataset.tex) : C.FX + body;
          if (stop && c.contains(stop.node)) { out += '$' + dp + v.slice(0, v.length - body.length) + RT.srcText(c, null, stop).trimStart(); throw STOP; }
          if (body) out += '$' + dp + v + dp + '$'; continue;
        }
        if (c.tagName === 'BR') { out += '\n'; continue; }
        if (c.tagName === 'DIV' && c.classList.contains('rtp')) {
          if (c.previousSibling) out += '\n\n';
          if (c.childNodes.length === 1 && c.firstChild.nodeName === 'BR') { if (stop && c.contains(stop.node) || (stop && stop.node === c)) throw STOP; continue; }
          walk(c);
          if (c.lastChild && c.lastChild.nodeName === 'BR' && out.endsWith('\n') && !(c.lastChild.previousSibling && c.lastChild.previousSibling.nodeName === 'DIV')) out = out.slice(0, -1);
          continue;
        }
        if (c.tagName === 'DIV' && c.classList.contains('rtl')) {
          if (out && !out.endsWith('\n')) out += '\n'; out += ' '.repeat(+c.dataset.ind || 0); walk(c);
          let nx = c.nextSibling; while (nx && nx.nodeType === 3 && !nx.data.replace(/[\u200b\uFEFF]/g, '')) nx = nx.nextSibling;
          if (nx && nx.nodeName !== 'BR' && nx.nodeName !== 'DIV') out += '\n';
          continue;
        }
        if (c.tagName === 'DIV' || c.tagName === 'P') { if (out && !out.endsWith('\n')) out += '\n'; walk(c); continue; }
        const w = RT.wrapOf(c);
        if (!w[0]) { walk(c); continue; }
        const save = out; out = '';
        try { walk(c); } catch (e) { if (e === STOP) out = save + (out ? w[0] : '') + out; throw e; }
        const inner = out; out = save;
        if (inner.trim()) { const lead = inner.match(/^\s*/)[0], trail = inner.match(/\s*$/)[0]; out += lead + w[0] + inner.trim() + w[1] + trail; } else out += inner;
      }
      if (stop && stop.node === n && stop.offset === n.childNodes.length) throw STOP;
    };
    try { walk(root); } catch (e) { if (e !== STOP) throw e; return out; }
    if (stop) return out;
    if (root.lastChild && root.lastChild.nodeName === 'BR' && out.endsWith('\n')) out = out.slice(0, -1);
    return out;
  },
  // source offset -> DOM position (by measuring the source up to candidate positions)
  pos(root, target) {
    let best = null;
    const tryAt = (node, off) => { const l = RT.ser(root, { node, offset: off }).length; return l; };
    const walk = (n) => {
      for (let i = 0; i < n.childNodes.length; i++) {
        const c = n.childNodes[i];
        if (c.nodeType === 3) {
          const u = RT.units(c), len = u.join('').length, L0 = len ? tryAt(c, c.data.length) - len : tryAt(c, 0); // (counted from the end: the opening mark of *bold* is only there once it has text)
          if (L0 > target) { if (!best || tryAt(best.node, best.offset) < target) best = { node: c, offset: 0 }; return true; } // inside a list row's indentation: start of the row
          if (L0 + len >= target) {
            let k = 0, acc = L0; while (k < c.data.length && (acc < target || c.data[k] === ZW)) { acc += u[k].length; k++; }
            best = { node: c, offset: k }; if (acc >= target && (k >= c.data.length ? true : c.data[k] !== ZW)) return true;
          }
          continue;
        }
        if (c.nodeType !== 1) continue;
        if (c.classList.contains('matom') || c.classList.contains('refc') || c.tagName === 'BR') {
          const L0 = tryAt(n, i); if (L0 >= target) { best = { node: n, offset: i }; return true; }
          best = { node: n, offset: i + 1 }; continue;
        }
        if (walk(c)) return true;
      }
      return false;
    };
    walk(root);
    if (!best) { let o = root.childNodes.length; if (root.lastChild && root.lastChild.nodeName === 'BR') o--; best = { node: root, offset: Math.max(0, o) }; }
    return best;
  },
  selOff(el) {
    const s = getSelection(); const len = () => RT.ser(el).length;
    if (!s || !s.rangeCount) return [len(), len()];
    const r = s.getRangeAt(0); if (!el.contains(r.startContainer)) return el._last || [len(), len()];
    const a = RT.ser(el, { node: r.startContainer, offset: r.startOffset }).length;
    const b = r.collapsed ? a : RT.ser(el, { node: r.endContainer, offset: r.endOffset }).length;
    el._last = [a, b]; return [a, b];
  },
  setSel(el, a, b) {
    if (!el.isConnected) return;
    const s = getSelection(); const r = document.createRange();
    const p = RT.pos(el, a); r.setStart(p.node, p.offset);
    if (b != null && b !== a) { const q = RT.pos(el, b); r.setEnd(q.node, q.offset); } else r.collapse(true);
    s.removeAllRanges(); s.addRange(r); el._last = [a, b == null ? a : b];
  },
  // a caret inside a formula's source (or between \ and its character) moves to after it
  outOfMath(src, c) {
    for (const m of C.mathRanges(src)) if (c > m.at && c < m.end) return m.end;
    return src[c - 1] === '\\' && /[$^~]/.test(src[c] || '') ? c + 1 : c;
  },
  // re-render keeping the caret: a marker char rides along through the parse
  render(el, src, caret) {
    if (caret == null) { el.innerHTML = RT.html(src); RT.upd(el); return; }
    caret = RT.outOfMath(src, caret);
    const marked = src.slice(0, caret) + SENT + src.slice(caret);
    el.innerHTML = RT.html(marked);
    let placed = false;
    const tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let n;
    while ((n = tw.nextNode())) { const k = n.data.indexOf(SENT); if (k < 0) continue; n.data = n.data.slice(0, k) + n.data.slice(k + 1); if (!n.data) n.data = ZW; if (!placed) { const s = getSelection(); const r = document.createRange(); let o = n.data === ZW ? 1 : k; while (o < n.data.length && n.data[o] === ZW) o++; r.setStart(n, o); r.collapse(true); s.removeAllRanges(); s.addRange(r); placed = true; } }
    if (!placed) RT.setSel(el, Math.min(caret, RT.ser(el).length));
    RT.upd(el);
  },
  upd(el) { if (el.dataset.field === 'title') el.classList.toggle('ofref', /^\s*of\s*$/.test([...el.querySelectorAll('.rtp')].map(p => [...p.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join('')).join('').replace(/[\u200b\uFEFF]/g, '')) && !!el.querySelector('.refc')); // ("Proof of Theorem 3", not "Proof (of Theorem 3)")
    el.classList.toggle('empty', !el.textContent.replace(/\uFEFF/g, '').trim() && !el.querySelector('.matom,.refc'));
    // a display formula that ends its paragraph (only the caret spot after it) shouldn't add an empty line the rendered note doesn't have
    el.querySelectorAll('.matom.disp,.msrc.disp').forEach(a => { let n = a.nextSibling; while (n && n.nodeType === 3 && !n.data.replace(/[\u200b\uFEFF]/g, '')) n = n.nextSibling; a.classList.toggle('dend', !n || (n.nodeType === 1 && n.tagName === 'DIV')); const nl = !!n && n.nodeName === 'BR' && !!n.nextSibling; a.classList.toggle('dnl', nl); a.classList.toggle('dnd', nl && n.nextSibling.nodeType === 1 && n.nextSibling.matches('.disp')); a.classList.toggle('dpar', !n && !!a.parentElement && a.parentElement.classList.contains('rtp') && !!a.parentElement.nextElementSibling); }); },
  insert(el, text) {
    const [a, b] = RT.selOff(el); const v = RT.ser(el); let t = text; if (el.dataset.single) t = t.replace(/\n+/g, ' ');
    if (/^[ \u00a0]*(?:[-•◦▪☐☑+]|\d+[.)])\s$/.test(v.slice(v.lastIndexOf('\n', a - 1) + 1, a))) t = t.replace(/^[ \u00a0]*(?:[-*•◦▪☐☑]|\d+[.)])[ \u00a0\t]+/, ''); // pasted on a new bullet: its own marker is there already
    RT.push(el); RT.render(el, v.slice(0, a) + t + v.slice(b), a + t.length); RT.fire(el, 'insertReplacementText');
  },
  // superscript / subscript at the caret (⌘. / ⌘,): the caret goes into a real <sup>/<sub> (a zero-width space holds it there, so you SEE it
  // move up / down); pressing the same again puts it back on the line, like Google Docs
  scriptEl() { const sl = getSelection(); if (!sl || !sl.rangeCount) return null; const n = sl.anchorNode; const el = n && (n.nodeType === 1 ? n : n.parentElement); return el && el.closest('sub,sup'); },
  caretAfter(node, text) { const t = document.createTextNode(text || '\u200b'); node.after(t); const r = document.createRange(); r.setStart(t, t.length); r.collapse(true); const sl = getSelection(); sl.removeAllRanges(); sl.addRange(r); return t; },
  script(d, tag) {
    RT.push(d); const cur = RT.scriptEl(); const sl = getSelection();
    if (cur && d.contains(cur)) { // already in one: same kind → back to the line; the other kind → leave it and start that one
      RT.scriptTidy(cur); if (cur.tagName === tag) { RT.caretAfter(cur); RT.push(d); RT.fire(d); return; }
      const nx = document.createElement(tag); cur.after(nx); nx.textContent = '\u200b';
      const r = document.createRange(); r.setStart(nx.firstChild, 1); r.collapse(true); sl.removeAllRanges(); sl.addRange(r); RT.push(d); RT.fire(d); return;
    }
    const r0 = sl.getRangeAt(0); const nx = document.createElement(tag); nx.textContent = '\u200b'; r0.insertNode(nx);
    { let pv = nx.previousSibling; while (pv && pv.nodeType === 3 && !pv.data.replace(/[\u200b\uFEFF]/g, '')) pv = pv.previousSibling; // right after a script of the same kind: carry on in it
      if (pv && pv.nodeType === 1 && pv.tagName === tag) { nx.remove(); const t = document.createTextNode('\u200b'); pv.appendChild(t); const r1 = document.createRange(); r1.setStart(t, 1); r1.collapse(true); sl.removeAllRanges(); sl.addRange(r1); RT.push(d); RT.fire(d); return; } }
    const r = document.createRange(); r.setStart(nx.firstChild, 1); r.collapse(true); sl.removeAllRanges(); sl.addRange(r); RT.push(d); RT.fire(d);
  },
  scriptTidy(el) { const t = el.textContent.replace(/[\u200b\uFEFF]/g, ''); if (!t) { el.remove(); return; } const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let x; const ns = []; while ((x = w.nextNode())) ns.push(x); ns.forEach(z => { if (/[\u200b\uFEFF]/.test(z.data)) z.data = z.data.replace(/[\u200b\uFEFF]/g, ''); }); },
  fire(el, type) { el._noHist = true; el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: type || 'insertReplacementText' })); el._noHist = false; },
  // own undo stack per field (the browser's can't undo our re-renders)
  push(el) { const H = el._h; if (!H) return; const v = RT.ser(el); if (H.st[H.i] && H.st[H.i].v === v) return; H.st.length = H.i + 1; H.st.push({ v, c: RT.selOff(el)[0] }); H.i++; H.t = 0; },
  hist(el, type, data) {
    if (el._noHist || !el._h) return; const H = el._h; const v = RT.ser(el); const c = RT.selOff(el)[0];
    if (H.st[H.i] && H.st[H.i].v === v) return;
    const coalesce = Date.now() - H.t < 900 && /^insertText|^deleteContent/.test(type || '') && !/\s/.test(data || '') && H.i > 0 && H.st[H.i].typing;
    if (coalesce) H.st[H.i] = { v, c, typing: true }; else { H.st.length = H.i + 1; H.st.push({ v, c, typing: /^insertText|^deleteContent/.test(type || '') }); H.i++; }
    H.t = Date.now(); if (H.st.length > 300) { H.st.shift(); H.i--; }
  },
  undo(el, dir) {
    const H = el._h; if (!H) return false; const cur = RT.ser(el);
    if (dir > 0) { if (H.i >= H.st.length - 1) return false; H.i++; } else { if (H.st[H.i].v !== cur) { H.st.length = H.i + 1; H.st.push({ v: cur, c: RT.selOff(el)[0] }); H.i++; } if (H.i <= 0) return false; H.i--; }
    const s = H.st[H.i]; let p = 0, q = 0; while (p < cur.length && p < s.v.length && cur[p] === s.v[p]) p++; while (q < cur.length - p && q < s.v.length - p && cur[cur.length - 1 - q] === s.v[s.v.length - 1 - q]) q++;
    let c = s.v.length - q; while (c > 0 && /[*_=?`$]/.test(s.v[c - 1]) && /[*_=?`$]/.test(s.v[c] || '')) c--; // (never between two marks: "*|*")
    RT.render(el, s.v, cur === s.v ? Math.min(s.c, s.v.length) : c); s.v = RT.ser(el); RT.fire(el, dir > 0 ? 'historyRedo' : 'historyUndo'); H.t = 0; return true; // the caret goes where the text changed
  },
  hasMarkup(el) {
    const re = /(^|[\s(])\*[^*\s][^*]*\*|==[^=\s][^=]*==|\?\?[^?\s][^?]*\?\?|`[^`]+`|@\[[^\]]+\]|__[^_\s][^_]*__/;
    const tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let n;
    while ((n = tw.nextNode())) { if (n.parentElement.closest('code,.matom,.refc,.msrc')) continue; if (re.test(n.data.replace(/\uFEFF/g, ''))) return true; }
    return false;
  },
  near(el, dir) { // atom right before (dir<0) / after (dir>0) the caret, skipping zero-width spaces
    const s = getSelection(); if (!s.rangeCount || !s.isCollapsed) return null; const a = RT.atEdge(s.focusNode, s.focusOffset, dir); return a && el.contains(a) ? a : null;
  },
  atEdge(n, o, dir) {
    if (n.nodeType === 3) { const d = n.data; if (dir < 0) { let k = o; while (k > 0 && d[k - 1] === ZW) k--; if (k > 0) return null; } else { let k = o; while (k < d.length && d[k] === ZW) k++; if (k < d.length) return null; } }
    else { const c = dir < 0 ? n.childNodes[o - 1] : n.childNodes[o]; if (c && c.nodeType === 1 && c.classList.contains('matom')) return c; if (c && c.nodeType === 3 && /^\uFEFF*$/.test(c.data)) { n = c; } else return null; }
    let sib = dir < 0 ? n.previousSibling : n.nextSibling;
    while (sib && sib.nodeType === 3 && /^\uFEFF*$/.test(sib.data)) sib = dir < 0 ? sib.previousSibling : sib.nextSibling;
    return sib && sib.nodeType === 1 && sib.classList.contains('matom') ? sib : null;
  },
  // ---- math while typing a sentence
  // the line up to the caret, or null (inside code, a formula, a sub/superscript, or with something selected)
  lineAt(d) {
    const s = getSelection(); if (!s.rangeCount || !s.isCollapsed || !d.contains(s.focusNode)) return null; const n = s.focusNode, h = n.nodeType === 1 ? n : n.parentElement;
    if (h.closest('code,.matom,.refc,.msrc,sub,sup')) return null; const pre = RT.ser(d, { node: n, offset: s.focusOffset }), ls = pre.lastIndexOf('\n') + 1; return { v: RT.ser(d), c: pre.length, ls, line: pre.slice(ls) };
  },
  lineOf(v, c) { const ls = v.lastIndexOf('\n', c - 1) + 1; return { v, c, ls, line: v.slice(ls, c) }; },
  // what you undid stays undone: the words, with what stood before them
  _no: [],
  reject(pre, raw) { if (raw) RT._no.push({ pre, raw }); if (RT._no.length > 200) RT._no.shift(); },
  rejected(line, h) { return RT._no.some(r => { const k = line.lastIndexOf(r.pre + r.raw); return k >= 0 && k + r.pre.length < h.to && k + r.pre.length + r.raw.length > h.from; }); },
  // the notation just finished before the caret becomes a formula
  auto(d, at) {
    { const q = at || RT.lineAt(d), h = q && K.sentence(q.line, mine()); if (h && !RT.rejected(q.line, h)) return RT.place(d, q.ls + h.from, q.ls + h.to, h.src); } // ";a " is α, on purpose: also when the switch is off
    if (!autoMathOn()) return false; at = at || RT.lineAt(d); if (!at || !/[_^\\=<>~|(+\-]/.test(at.line)) return false;
    const h = F.prose(at.line, x => !RT.rejected(at.line, x) && !readFormula(x.src).err); return !!h && RT.place(d, at.ls + h.from, at.ls + h.to, h.src);
  },
  // replace the source range a…b (plain words, maybe with formulas in them) by one formula; Backspace or ⌘Z right after puts it back
  place(d, a, b, src, disp) {
    const v0 = RT.ser(d), c0 = RT.selOff(d)[0], p = RT.pos(d, a), q = RT.pos(d, b), host = x => x.nodeType === 1 ? x : x.parentElement; { const m = host(p.node).closest('.rtm'); if (m && !m.contains(q.node)) { p.node = m.parentNode; p.offset = [...m.parentNode.childNodes].indexOf(m) + 1; } } // (after a list line's marker) if (host(p.node) !== host(q.node)) return false;
    RT.push(d); const live = document.activeElement === d; const r = document.createRange(); r.setStart(p.node, p.offset); r.setEnd(q.node, q.offset); const frag = r.extractContents();
    const st = storeFormula(src), tmp = document.createElement('span'); tmp.innerHTML = RT.atomHtml(C.wordsToTex(st), !!disp, st); const atom = tmp.firstChild, z = tmp.lastChild; r.insertNode(z); r.insertNode(atom); RT.dropEmpty(atom, z);
    const v1 = RT.ser(d), c1 = Math.max(0, c0 >= b ? c0 + v1.length - v0.length : a + v1.length - v0.length + (b - a)); if (live) RT.setSel(d, c1); RT.fire(d); RT.push(d);
    const ls = v0.lastIndexOf('\n', a - 1) + 1; d._conv = { atom, z, frag, v1, c1, c0, raw: v0.slice(a, b), pre: v0.slice(Math.max(ls, a - 12), a) }; return true;
  },
  dropEmpty(atom, z) { for (const n of [atom.previousSibling, z.nextSibling]) if (n && n.nodeType === 3 && !n.data) n.remove(); },
  unconv(d) {
    const k = d._conv; if (!k || !k.atom.isConnected || RT.selOff(d)[0] !== k.c1 || RT.ser(d) !== k.v1) return false; d._conv = null;
    k.atom.replaceWith(k.frag); if (k.z.data.startsWith(ZW)) k.z.data = k.z.data.slice(1); d.normalize(); const H = d._h; if (H && H.i > 0 && H.st[H.i].v === k.v1) { H.st.length = H.i; H.i--; }
    RT.reject(k.pre, k.raw); RT.setSel(d, k.c0); RT.fire(d); RT.push(d); RT.tip(null); return true;
  },
  // the formula a phrase would make, offered next to the caret: Tab (or a tap) takes it, typing on ignores it, Esc hides it
  tip(d) {
    let el = $('mathTip'); const off = () => { if (el) el.hidden = true; RT._tip = null; }; if (!d || !autoMathOn() || (state.ac && document.body.contains(state.ac.el))) return off();
    const at = RT.lineAt(d), h = at && F.suggest(at.line); if (!h || RT.rejected(at.line, h)) return off(); const r = readFormula(h.src); if (r.err) return off();
    if (!el) { el = document.createElement('button'); el.type = 'button'; el.id = 'mathTip'; el.className = 'mathtip'; el.tabIndex = -1; document.body.appendChild(el); el.addEventListener('pointerdown', e => { e.preventDefault(); RT.takeTip(); }); }
    el.innerHTML = km(r.tex, false) + '<kbd>Tab</kbd>'; el.setAttribute('aria-label', 'Turn “' + showMath(at.line.slice(h.from, h.to)).replace(/\$/g, '') + '” into a formula'); el.hidden = false;
    const s = getSelection().getRangeAt(0).cloneRange(); let b = s.getBoundingClientRect(); if (!b.height && s.startContainer.nodeType === 3 && s.startOffset) { s.setStart(s.startContainer, s.startOffset - 1); b = s.getBoundingClientRect(); b = { left: b.right, right: b.right, top: b.top, bottom: b.bottom, height: b.height }; } if (!b.height) return off();
    el.style.left = Math.max(8, Math.min(innerWidth - el.offsetWidth - 8, b.left + 4)) + 'px'; el.style.top = (b.bottom + 6 + el.offsetHeight > innerHeight ? b.top - el.offsetHeight - 6 : b.bottom + 6) + 'px';
    RT._tip = { d, v: at.v, c: at.c, from: at.ls + h.from, to: at.ls + h.to, src: h.src, line: at.line, h };
  },
  takeTip() { const t = RT._tip; RT.tip(null); return !!t && RT.ser(t.d) === t.v && RT.place(t.d, t.from, t.to, t.src); },
  // leaving the block: finish what was being typed
  leave(root) { if (!root) return; RT.closeAllSrc(root, null); RT.tip(null); root.querySelectorAll('.rt').forEach(d => { if (d._tv != null && d._tv === RT.ser(d)) RT.auto(d, RT.lineOf(d._tv, d._tc)); }); },
  // $ just typed in a sentence: closes the "$ …" before it if that reads as math, otherwise opens a formula
  dollar(d) {
    const s = getSelection(), n = s.focusNode, o = s.focusOffset; if (!n || n.nodeType !== 3 || n.data[o - 1] !== '$' || n.parentElement.closest('code,.matom,.refc,sub,sup')) return false;
    const drop = (from) => { n.deleteData(from, o - from); const r = document.createRange(); r.setStart(n, from); r.collapse(true); s.removeAllRanges(); s.addRange(r); };
    if (n.data[o - 2] === '\\') { n.deleteData(o - 2, 1); RT.push(d); RT.fire(d); return true; } // \$ is a dollar sign
    const at = RT.lineOf(RT.ser(d), RT.selOff(d)[0]), line = at.line.slice(0, -2), k = line.lastIndexOf('\\$');
    if (k >= 0) { const t = showMath(line.slice(k + 2)).replace(/\$/g, ''), sp0 = /^\s/.test(t), sp1 = /\s$/.test(t);
      if (t.trim() && sp0 === sp1 && !/[-+*\/=,(<>~]\s*$/.test(t) && !(/^\s*\d/.test(t) && (sp1 || (t.match(/[A-Za-z]{3,}/g) || []).some(w => !F.known(w)))) && RT.place(d, at.ls + k, at.c, t, sp0)) return true; }
    drop(o - 1); RT.openNew(d, '$'); return true;
  },
  // "mk" → a formula, "dm" → a displayed one (then a space or Tab; tail = 1 when the space is already typed)
  trigger(d, tail) {
    const s = getSelection(); if (!s.rangeCount || !s.isCollapsed) return false; const n = s.focusNode, o = s.focusOffset; if (!n || n.nodeType !== 3 || !d.contains(n) || n.parentElement.closest('code,.matom,.refc,.msrc,sub,sup')) return false;
    const m = n.data.slice(0, o).match(tail ? /(?:^|[^A-Za-z0-9\\$_])((mk|dm)[ \u00a0])$/ : /(?:^|[^A-Za-z0-9\\$_])((mk|dm))$/); if (!m) return false; const from = o - m[1].length;
    n.deleteData(from, m[1].length); const r = document.createRange(); r.setStart(n, from); r.collapse(true); s.removeAllRanges(); s.addRange(r); RT.openNew(d, m[1], m[2] === 'dm'); return true;
  },
  // ---- a formula open for editing: its source in the line, the finished math above it. typed = what opened it (null for an existing formula)
  // live: a formula that is already on the page (or a displayed one) keeps its place in the text and is redrawn there; its source is in a small card under it
  srcEl(text, disp, live) { const sp = document.createElement('span'); sp.className = 'msrc' + (disp ? ' disp' : '') + (live ? ' float' : '');
    if (live) sp.innerHTML = '<span class="mlive" contenteditable="false"></span><span class="mcard"></span>'; RT.inn(sp).textContent = '\uFEFF' + text; sp._hist = [{ t: '\uFEFF' + text, o: text.length }]; sp._hi = 0; return sp; }, // (the zero-width character keeps the caret inside at the very start; this one lets no line break after it, which left the first line of a long formula empty)
  inn(sp) { return sp.classList && sp.classList.contains('float') ? sp.lastChild : sp; },
  float(sp, h) { const t = RT.srcText(sp), o = sp.contains(getSelection().focusNode) ? RT.srcText(sp, null, { node: getSelection().focusNode, offset: getSelection().focusOffset }).length : t.length; sp.classList.add('float'); sp.innerHTML = '<span class="mlive" contenteditable="false"></span><span class="mcard"></span>'; RT.inn(sp).textContent = '\uFEFF' + t; RT.srcCaret(sp, o); },
  srcText(sp, a, b) { const r = document.createRange(), q = RT.inn(sp); r.selectNodeContents(q); if (a && q.contains(a.node)) r.setStart(a.node, a.offset); if (b && q.contains(b.node)) r.setEnd(b.node, b.offset); return r.toString().replace(/[\u200b\uFEFF\uE001]/g, '').replace(/\u00a0/g, ' '); },
  srcCaret(sp, pos) { const q = RT.inn(sp); q.normalize(); const t = q.firstChild || q.appendChild(document.createTextNode('\uFEFF')); const r = document.createRange(); r.setStart(t, Math.min(pos + 1, t.data.length)); r.collapse(true); const s = getSelection(); s.removeAllRanges(); s.addRange(r); },
  openNew(d, typed, disp, text) {
    let s = getSelection(); if (!s.rangeCount || !d.contains(s.anchorNode)) { RT.setSel(d, RT.ser(d).length); s = getSelection(); } if (document.activeElement !== d) d.focus({ preventScroll: true });
    RT.push(d); const r = getSelection().getRangeAt(0); r.deleteContents(); const at = (text || '').indexOf('\u2038'); const sp = RT.srcEl((text || '').replace('\u2038', ''), disp, disp); sp.dataset.typed = typed || ''; const z = document.createTextNode(ZW); r.insertNode(z); r.insertNode(sp); RT.dropEmpty(sp, z);
    RT.srcCaret(sp, at >= 0 ? at : (text || '').length); RT.fire(d); RT.srcPrev(); return sp;
  },
  openAtom(atom, how) {
    const el = atom.closest('.rt'); if (!el) return; how = how || {}; RT.push(el); RT.tip(null);
    const disp = atom.classList.contains('disp'), tex0 = atom.dataset.tex || '', src0 = atom.dataset.src, words = formulaSrc(src0, tex0), r0 = atom.getBoundingClientRect();
    const sp = RT.srcEl(words, disp, true); sp.firstChild.innerHTML = km(tex0, disp); sp.dataset.tex = tex0; if (src0 != null) sp.dataset.src = src0; sp.dataset.orig = words; atom.replaceWith(sp); if (disp) RT.upd(el); // (it takes the same room as the finished formula)
   
    let pos = how.at === 'start' ? 0 : words.length; if (how.x != null && r0.width > 0) pos = Math.max(0, Math.min(words.length, Math.round((how.x - r0.left) / r0.width * words.length))); // about where you clicked
    if (how.part != null) pos = Math.max(0, Math.min(words.length, Math.round(how.part * words.length)));
    el.focus({ preventScroll: true }); RT.srcCaret(sp, pos); RT.srcPrev();
  },
  curSrc() { const s = getSelection(); if (!s.rangeCount) return null; const n = s.focusNode, e = n && (n.nodeType === 1 ? n : n.parentElement); return e && e.closest('.rt .msrc'); },
  // back to finished math (nothing changed: exactly the formula it was). where: 'before' / 'after' puts the caret there, null leaves it alone
  closeSrc(sp, where, byDollar) {
    if (!sp || !sp.isConnected) return; const el = sp.closest('.rt'), disp = sp.classList.contains('disp'), txt = RT.srcText(sp).replace(/(^|[^\\])\$/g, '$1').trim(); const s = getSelection(), r = document.createRange();
    if (!txt) { r.setStartBefore(sp); sp.remove(); }
    else if (sp.dataset.typed === '$' && !byDollar && /^\d[\d.,]*(?:[kKmMbB%]|bn)?[.,;:!?)]*$/.test(txt)) { const t = document.createTextNode('$' + txt); sp.replaceWith(t); r.setStart(t, t.data.length); } // "$5" at the end of a line is money
    else {
      const same = sp.dataset.orig != null && txt === sp.dataset.orig.trim(), src = same ? sp.dataset.src : storeFormula(txt), tex = same ? sp.dataset.tex : C.wordsToTex(src);
      const tmp = document.createElement('span'); tmp.innerHTML = RT.atomHtml(tex, disp, src); const atom = tmp.firstChild; sp.replaceWith(atom); let z = atom.nextSibling; if (!(z && z.nodeType === 3 && z.data.startsWith(ZW))) { z = document.createTextNode(ZW); atom.after(z); }
      if (where === 'before') r.setStartBefore(atom); else r.setStart(z, 1);
    }
    r.collapse(true); if (where && el) { el.focus({ preventScroll: true }); s.removeAllRanges(); s.addRange(r); } RT.srcPrev(true);
    if (el) { RT.upd(el); RT.fire(el); RT.push(el); }
  },
  closeAllSrc(root, where) { (root || document).querySelectorAll('.rt .msrc').forEach(sp => RT.closeSrc(sp, where)); },
  // it wasn't math after all ("$5 ", "mk sounds good"): back to exactly what was typed
  literal(sp, text) { const el = sp.closest('.rt'), t = document.createTextNode(text), z = sp.nextSibling; sp.replaceWith(t); if (z && z.nodeType === 3 && z.data.startsWith(ZW)) z.data = z.data.slice(1); const r = document.createRange(); r.setStart(t, t.data.length); r.collapse(true); const s = getSelection(); s.removeAllRanges(); s.addRange(r); RT.srcPrev(true); RT.upd(el); RT.fire(el); RT.push(el); },
  notMath(typed, t) {
    if (typed === '$') return /^\s/.test(t) || /^\d[\d.,]*(?:\s?[-–\/]\s?\$?\d[\d.,]*)?(?:[kKmMbB%+]|bn)?(?:\/[a-z]+)?[.,;:!?)]*\s$/.test(t) || /^[A-Z][A-Z_]{2,}[\s\/]$/.test(t); // "$ ", "$5 ", "$HOME/"
    const m = typed && typed !== '$$' && t.match(/^([A-Za-z]{2,})[\s.,!?]$/); return !!m && (/^(me|is|it|on|at|of|we|so|my|he|do|go|be|by|as|or|an|up|us|no|am|ok|if|and|for|not|with|you|the|but|are|was|has|can)$/.test(m[1].toLowerCase()) || (m[1].length > 2 && !F.known(m[1])));
  },
  srcInput(sp, data) {
    const d = sp.closest('.rt'), s = getSelection(), n = s.focusNode, o = s.focusOffset, typed = sp.dataset.typed;
    if (data === '$' && n.nodeType === 3 && n.data[o - 1] === '$' && n.data[o - 2] !== '\\') { // $ closes the formula; right after the first one it makes it a displayed equation
      n.deleteData(o - 1, 1); const empty = !RT.srcText(sp).trim(), disp = sp.classList.contains('disp');
      if (empty) { if (typed === '$') { sp.classList.add('disp'); sp.dataset.typed = '$$'; RT.float(sp); } RT.srcCaret(sp, 0); return; }
      if (typed === '$' && /^\d[\d.,]*\s?[-–\/]$/.test(RT.srcText(sp).trim())) { RT.literal(sp, '$' + RT.srcText(sp).trim() + '$'); RT.dollar(d); return; } // "$5-$10"
      RT.closeSrc(sp, 'after', true); d._swallow = disp; return;
    }
    if (typed === '$$' && data === ' ' && !RT.srcText(sp).trim()) { const b = state.editing && state.blocks.get(state.editing); RT.inn(sp).textContent = '\uFEFF'; RT.srcCaret(sp, 0); if (b && b.type === 'p' && d.dataset.field === 'text') { if (!d.querySelector('.matom') && !RT.srcText(d).trim()) { b.text = ''; RT.srcPrev(true); convertBlocks([b.id], 'math'); }
        else { let x = sp.nextSibling; while (x && x.nodeType === 3 && !x.data.replace(/[\u200b\uFEFF]/g, '')) x = x.nextSibling; if ((!x || /^(BR|DIV)$/.test(x.nodeName)) && /(^|\n)$/.test(RT.ser(d, { node: sp.parentNode, offset: [...sp.parentNode.childNodes].indexOf(sp) }))) { const r = document.createRange(); r.setStartBefore(sp); sp.remove(); s.removeAllRanges(); s.addRange(r); RT.srcPrev(true); ownLine(b.id, d, 'math'); } } } return; } // "$$ " in an empty block: a numbered equation
    if (typed != null && data) { const t = RT.srcText(sp); if (RT.notMath(typed, t)) return RT.literal(sp, typed + RT.inn(sp).textContent.replace(/[\u200b\uFEFF]/g, '')); }
    sp._undo = null; if (data && n.nodeType === 3) RT.quick(sp, data);
    const t = RT.inn(sp).textContent, H = sp._hist; if (H[sp._hi].t !== t) { H.length = ++sp._hi + 0; H.push({ t, o: RT.srcText(sp, null, { node: getSelection().focusNode, offset: getSelection().focusOffset }).length }); }
  },
  // quick forms inside a formula, after one letter, a Greek name or a bracket: xsr → x^2, xcb → x^3, Ainvs → A^(-1), x1 → x_1. Backspace right after undoes it
  shortForm(B) {
    if ((B.match(/"/g) || []).length % 2 || /\\[A-Za-z]*$/.test(B)) return null;
    const m = B.match(SF_WORD); if (m) return { n: m[1].length, ins: { sr: '^2', sq: '^2', cb: '^3', invs: '^(-1)' }[m[1]] };
    { const r = B.match(/(?:^|[^A-Za-z0-9_^.\\])(\d+)rt$/); if (r) return { n: r[0].match(/\d+rt$/)[0].length, ins: 'sqrt(' + r[1] + ')' }; } // 3rt → √3
    return SF_NUM.test(B) && !/\\[A-Za-z]/.test(B) ? { n: 1, ins: '_' + B.slice(-1) } : null;
  },
  // the open formula, whether it is in a sentence (a .msrc) or an equation block's box: the text around the caret, and a change to it
  view(x) {
    if (x.tagName === 'TEXTAREA') { const a = x.selectionStart, ls = x.value.lastIndexOf('\n', a - 1) + 1; let le = x.value.indexOf('\n', a); if (le < 0) le = x.value.length; return { text: x.value, o: a, before: x.value.slice(ls, a), after: x.value.slice(a, le) }; }
    const s = getSelection(), t = RT.srcText(x), o = RT.srcText(x, null, { node: s.focusNode, offset: s.focusOffset }).length; return { text: t, o, before: t.slice(0, o), after: t.slice(o) };
  },
  edit(x, r) { // r = { del, ins, cut, at }; Backspace right after gives back what was typed
    const v = RT.view(x), a = v.o - r.del, now = v.text.slice(0, a) + r.ins + v.text.slice(v.o + (r.cut || 0)), c = a + r.at;
    if (x.tagName === 'TEXTAREA') { x._busy = true; x.setSelectionRange(a, v.o + (r.cut || 0)); if (!document.execCommand(r.ins ? 'insertText' : 'delete', false, r.ins)) { x.setRangeText(r.ins); x.dispatchEvent(new InputEvent('input', { bubbles: true })); } x._busy = false; x.setSelectionRange(c, c); }
    else { RT.inn(x).textContent = '\uFEFF' + now; RT.srcCaret(x, c); }
    return { old: v.text, o: v.o, now, c };
  },
  quick(x, data) {
    const v = RT.view(x); let r = K.expand(v.before, v.after, mine()); const pair = r && !r.del && !r.cut; // (a bracket and its other half)
    if (!r) { const q = data !== ' ' && RT.shortForm(v.before); if (q) r = { del: q.n, ins: q.ins, at: q.ins.length }; } if (!r) return;
    if (r.cut) { RT.edit(x, { del: 0, ins: '', cut: r.cut, at: 0 }); return; } const u = RT.edit(x, r); x._undo = pair ? null : u;
  },
  // Backspace: takes back a quick form, or both halves of an empty ( )
  quickBack(x) {
    const v = RT.view(x), u = x._undo; if (u && v.text === u.now && v.o === u.c) { RT.edit(x, { del: v.o, ins: u.old, cut: v.text.length - v.o, at: u.o }); x._undo = null; return true; }
    if (K.emptyPair(v.before, v.after)) { RT.edit(x, { del: 1, ins: '', cut: 1, at: 0 }); return true; } return false;
  },
  // a part of the formula is selected: / puts it over a new denominator, ^ raises it, ( puts brackets around it
  wrapKey(x, e) {
    if (e.metaKey || e.ctrlKey || e.altKey || e.key.length !== 1) return false; const T = x.tagName === 'TEXTAREA'; let a, b, t;
    if (T) { a = x.selectionStart; b = x.selectionEnd; t = x.value; } else { const s = getSelection(), n = RT.inn(x); if (s.isCollapsed || !n.contains(s.anchorNode) || !n.contains(s.focusNode)) return false; t = RT.srcText(x); const at = (node, offset) => RT.srcText(x, null, { node, offset }).length; a = at(s.anchorNode, s.anchorOffset); b = at(s.focusNode, s.focusOffset); if (a > b) [a, b] = [b, a]; }
    if (a === b) return false; const p = t.slice(a, b), r = /\n/.test(p) ? null : K.wrap(e.key, p); if (!r) return false; if (T) x.setSelectionRange(b, b); else RT.srcCaret(x, b); const u = RT.edit(x, { del: b - a, ins: r.ins, cut: 0, at: r.at }); x._undo = u; return true;
  },
  goTo(x, o) { if (x.tagName === 'TEXTAREA') x.setSelectionRange(o, o); else RT.srcCaret(x, o); },
  // the equation block's box: true when the key was used
  eqInput(x, e) { if (x._busy) return; if (e.inputType === 'insertText' && e.data) { x._undo = null; RT.quick(x, e.data); } Menu.show(x, e.inputType === 'insertText' && e.data); },
  eqKey(x, e) {
    if (e.isComposing) return false; if (Menu.key(x, e)) return true; if (RT.wrapKey(x, e)) return true; if (e.metaKey || e.ctrlKey || e.altKey || x.selectionStart !== x.selectionEnd) return false;
    if (e.key === 'Backspace' && RT.quickBack(x)) return true;
    if (e.key === 'Tab' && !e.shiftKey) { const to = K.next(x.value, x.selectionStart); if (to >= 0) { RT.goTo(x, to); return true; } }
    return false;
  },
  srcKey(d, sp, e) { // keys while a formula is open; true = handled
    const k = e.key, mod = MOD(e), s = getSelection(), n = s.focusNode, o = s.focusOffset; if (e.isComposing) return false; if (Menu.key(sp, e)) return true;
    if (RT.wrapKey(sp, e)) { sp._hist.length = ++sp._hi; sp._hist.push({ t: RT.inn(sp).textContent, o: RT.view(sp).o }); RT.fire(d); RT.srcPrev(); return true; }
    if (mod && !e.altKey && /^[zy]$/i.test(k)) { // undo inside the formula first, then in the sentence
      const H = sp._hist, i = sp._hi + (k.toLowerCase() === 'y' || e.shiftKey ? 1 : -1); if (i >= H.length) return true;
      if (i < 0) { RT.closeSrc(sp, 'after'); return true; } sp._hi = i; RT.inn(sp).textContent = H[i].t; RT.srcCaret(sp, H[i].o); sp._undo = null; RT.fire(d); RT.srcPrev(); return true; }
    if (mod) return /^[biu]$/i.test(k); if (e.altKey) return false;
    if (k === 'Tab' && !e.shiftKey && s.isCollapsed) { const v = RT.view(sp), to = K.next(v.text, v.o); if (to >= 0) { RT.srcCaret(sp, to); return true; } }
    if ((k === 'ArrowUp' || k === 'ArrowDown') && !e.shiftKey) { RT.closeSrc(sp, k === 'ArrowUp' ? 'before' : 'after'); return true; }
    if (k === 'Enter' || k === 'Escape' || k === 'Tab') { RT.closeSrc(sp, k === 'Tab' && e.shiftKey ? 'before' : 'after'); return true; }
    if (!e.shiftKey && (k === 'Home' || k === 'End')) { RT.srcCaret(sp, k === 'Home' ? 0 : RT.srcText(sp).length); return true; }
    if (e.shiftKey || !s.isCollapsed) return false; const at = { node: n, offset: o };
    if (k === 'Backspace') {
      if (RT.quickBack(sp)) { sp._hist.length = ++sp._hi; sp._hist.push({ t: RT.inn(sp).textContent, o: RT.view(sp).o }); RT.fire(d); RT.srcPrev(); return true; }
      if (!RT.srcText(sp)) { if (/^(mk|dm)/.test(sp.dataset.typed || '') && sp._hist.length === 1) RT.literal(sp, sp.dataset.typed); else RT.closeSrc(sp, 'after'); return true; } }
    if ((k === 'Backspace' || k === 'ArrowLeft') && !RT.srcText(sp, null, at)) { RT.closeSrc(sp, 'before'); return true; }
    if ((k === 'Delete' || k === 'ArrowRight') && !RT.srcText(sp, at)) { RT.closeSrc(sp, 'after'); return true; }
    return false;
  },
  // the finished math above the formula you are typing, with a quiet word about what is missing
  srcPrev(hide) {
    let pv = $('msrcPrev'); const off = () => { if (pv) pv.hidden = true; }, sp = hide ? null : RT.curSrc(); if (!sp) return off();
    const t = RT.srcText(sp).trim(), disp = sp.classList.contains('disp'), r = t ? readFormula(t) : { tex: '', err: '' };
    if (sp.classList.contains('float')) { off(); const lv = sp.firstChild, cd = RT.inn(sp); if (lv._t !== t) { lv._t = t; if (t !== (sp.dataset.orig || '').trim()) paintLive(lv, r.tex, disp); else lv.innerHTML = km(sp.dataset.tex, disp), lv._h = null; quietErr(cd, r.err && sayErr(r.err), m => { if (m) cd.dataset.err = m; else delete cd.dataset.err; underFormula(lv, cd, disp); }); }
      underFormula(lv, cd, disp); return; } // (the card stays inside the column)
    if (!t || (sp.dataset.typed === '$' && /^\d[\d.,]*$/.test(t))) return off();
    if (!pv) { pv = document.createElement('div'); pv.id = 'msrcPrev'; pv.className = 'msrcprev'; pv.innerHTML = '<div></div><div class="pverr"></div>'; document.body.appendChild(pv); }
    if (pv._sp !== sp) { pv._sp = sp; pv.firstChild.innerHTML = ''; pv.firstChild._h = null; pv.lastChild.textContent = ''; }
    const place = () => { if (!sp.isConnected || !(pv.firstChild.innerHTML || pv.lastChild.textContent)) { pv.hidden = true; return; } pv.hidden = false; const b = sp.getBoundingClientRect(), w = pv.offsetWidth, h = pv.offsetHeight; let top = b.top - h - 6; if (top < 8) top = b.bottom + 6;
      pv.style.left = Math.max(8, Math.min(innerWidth - w - 8, b.left)) + 'px'; pv.style.top = Math.max(8, top) + 'px'; };
    paintLive(pv.firstChild, r.tex, disp); if (pv.firstChild.querySelector('.fbad')) pv.firstChild.innerHTML = pv.firstChild._h = ''; quietErr(pv, r.err && sayErr(r.err), m => { pv.lastChild.textContent = m; place(); });
    place();
  },
  // from the symbols palette or a command: src goes in as a finished formula, or open with the caret at ‸
  insertMath(d, src, open) {
    const sp = RT.curSrc(); if (sp && d.contains(sp)) { const v = RT.view(sp), gap = /[A-Za-z0-9)\]]$/.test(v.before) && /^[A-Za-z]/.test(src) ? ' ' : '', c = (gap + src).indexOf(K.CARET), t = (gap + src).replace(K.CARET, ''), u = RT.edit(sp, { del: 0, ins: t, cut: 0, at: c < 0 ? t.length : c }); sp._undo = u; sp._hist.length = ++sp._hi; sp._hist.push({ t: RT.inn(sp).textContent, o: u.c }); RT.fire(d); RT.srcPrev(); return; }
    if (open || !src) { RT.openNew(d, '', false, src); return; }
    if (document.activeElement !== d) d.focus({ preventScroll: true }); const [a, b] = RT.selOff(d); RT.place(d, a, b, src);
  },
  // the selection cut at line ends: one range per line it touches, each without the line's bullet or number, so a mark never holds a line break
  // (Nov 26, user: "highlighting across bullet point is buggy" — one <mark> used to swallow whole bullet lines and split a bullet in two)
  lineRanges(el, r) {
    const groups = []; let cur = null, brk = 0;
    const lineOf = n => { let x = n.nodeType === 1 ? n : n.parentElement; while (x && x !== el && !/^(DIV|P|LI|H[1-6])$/.test(x.tagName)) x = x.parentElement; return x || el; };
    const wk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, { acceptNode: n => n.nodeType === 1
      ? (n.tagName === 'BR' || n.classList.contains('matom') ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP)
      : (n.parentElement && n.parentElement.closest('.matom') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
    let n;
    while ((n = wk.nextNode())) {
      if (n.nodeType === 1 && n.tagName === 'BR') { brk++; cur = null; continue; }
      if (!r.intersectsNode(n)) continue;
      const ln = lineOf(n); if (!cur || cur.ln !== ln || cur.brk !== brk) { cur = { ln, brk, first: n, last: n }; groups.push(cur); } else cur.last = n;
    }
    const MK = /^[ \u00a0]*(?:[-•◦▪☐☑]|\+|\d+[.)])\s+/;
    return groups.map(g => {
      const x = document.createRange();
      if (g.first.nodeType === 3) x.setStart(g.first, 0); else x.setStartBefore(g.first);
      if (g.last.nodeType === 3) x.setEnd(g.last, g.last.data.length); else x.setEndAfter(g.last);
      if (x.compareBoundaryPoints(Range.START_TO_START, r) < 0) x.setStart(r.startContainer, r.startOffset);
      if (x.compareBoundaryPoints(Range.END_TO_END, r) > 0) x.setEnd(r.endContainer, r.endOffset);
      if (g.ln.classList && g.ln.classList.contains('rtl')) { // leave the bullet / number out
        const t0 = document.createTreeWalker(g.ln, NodeFilter.SHOW_TEXT).nextNode(); const m = t0 && t0.data.match(MK);
        if (m) { const mp = document.createRange(); mp.setStart(t0, m[0].length); if (x.compareBoundaryPoints(Range.START_TO_START, mp) < 0 && x.comparePoint(t0, m[0].length) <= 0) x.setStart(t0, m[0].length); }
      }
      return x;
    }).filter(x => !x.collapsed && x.toString().replace(/[\s\u200b\uFEFF]/g, ''));
  },
  // a formula is one thing: a selection that ends inside one takes all of it (cutting it in two used to leave the formula there twice)
  snap(el, r) {
    const at = n => { const e = n.nodeType === 1 ? n : n.parentElement, a = e && e.closest('.matom,.refc'); return a && el.contains(a) ? a : null; }, a = at(r.startContainer), b = at(r.endContainer);
    if (a) r.setStartBefore(a); if (b) r.setEndAfter(b); return r;
  },
  // run fn with the selection kept on the same words, whatever fn does to the elements around them
  keepSel(el, r, fn) {
    const A = document.createComment(''), B = document.createComment(''), e = r.cloneRange(); e.collapse(false); e.insertNode(B); const st = r.cloneRange(); st.collapse(true); st.insertNode(A);
    const q = document.createRange(); q.setStartAfter(A); q.setEndBefore(B); try { fn(q); } finally { const s = getSelection(); if (A.isConnected && B.isConnected) { const k = document.createRange(); k.setStartAfter(A); k.setEndBefore(B); s.removeAllRanges(); s.addRange(k); } A.remove(); B.remove(); el.normalize(); }
  },
  wrapSel(el, make, matchSel, exact) {
    const s = getSelection(); if (!s.rangeCount) return; const r0 = s.getRangeAt(0); if (!el.contains(r0.commonAncestorContainer)) return; if (r0.collapsed) return RT.wrapSel0(el, r0, make, matchSel);
    const r = RT.snap(el, r0.cloneRange()); RT.keepSel(el, r, q => RT.wrapSel0(el, q, make, matchSel, exact)); RT.push(el);
  },
  wrapSel0(el, r, make, matchSel, exact) {
    const s = getSelection(); if (!el.contains(r.commonAncestorContainer)) return;
    RT.push(el);
    const ancOf = (x) => { const c = x.commonAncestorContainer; const a = (c.nodeType === 1 ? c : c.parentElement).closest(matchSel); return a && el.contains(a) ? a : null; };
    const unwrap = (a) => { const p = a.parentNode; while (a.firstChild) p.insertBefore(a.firstChild, a); a.remove(); };
    const anc = ancOf(r);
    if (anc && !r.collapsed && matchSel === 'mark') { const m = make(); if (m.dataset.c !== (anc.dataset.c || 'yellow')) { // another colour: recolour it
      anc.className = m.className; anc.dataset.c = m.dataset.c; RT.fire(el); return; } }
    if (anc && !r.collapsed && exact) { // bold off for the selected words only
      const end = document.createRange(); end.setStart(r.endContainer, r.endOffset); end.setEndAfter(anc.lastChild); const tail = anc.cloneNode(false); tail.appendChild(end.extractContents());
      const mid = document.createRange(); mid.setStart(r.startContainer, r.startOffset); mid.setEndAfter(anc.lastChild); const words = mid.extractContents(); const full = x => x.textContent.replace(/[\u200b\uFEFF]/g, '') || x.querySelector('.matom,.refc'); if (full(tail)) anc.after(tail); else anc.after(...tail.childNodes); anc.after(words); if (!full(anc)) anc.replaceWith(...anc.childNodes); RT.fire(el); return; }
    if (anc) { unwrap(anc); RT.fire(el); return; }
    if (r.collapsed) { const w = make(); w.textContent = ZW; r.insertNode(w); const r2 = document.createRange(); r2.setStart(w.firstChild, 1); r2.collapse(true); s.removeAllRanges(); s.addRange(r2); RT.fire(el); RT.push(el); return; }
    const parts = RT.lineRanges(el, r);
    // every word selected is already marked: take those marks off (as in the reading view)
    const markedIn = x => { const ms = new Set(); const wk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let n;
      while ((n = wk.nextNode())) { if (!x.intersectsNode(n)) continue; let t = n.data; if (n === x.endContainer) t = t.slice(0, x.endOffset); if (n === x.startContainer) t = t.slice(x.startOffset);
        if (!t.replace(/[\s\u200b\uFEFF]/g, '')) continue; const a = n.parentElement && n.parentElement.closest(matchSel); if (!a || !el.contains(a)) return null; ms.add(a); }
      return ms.size ? ms : null; };
    const sets = parts.map(markedIn);
    if (parts.length && sets.every(Boolean)) { for (const m of sets) for (const a of m) if (a.isConnected) unwrap(a); RT.fire(el); RT.push(el); return; }
    const list = parts.length ? parts : [r]; let last = null;
    for (let i = list.length - 1; i >= 0; i--) { // last line first, so the earlier ranges stay put
      const x = list[i], w = make(); const frag = x.extractContents(); frag.querySelectorAll(matchSel).forEach(unwrap); w.appendChild(frag); x.insertNode(w); if (!last) last = w;
    }
    RT.fire(el);
  },
  // colour / size for the selected words (selection stays, so you can pick a size after a colour)
  style(el, o) {
    el.focus(); const s = getSelection(); if (!s.rangeCount) return; const r = s.getRangeAt(0); if (!el.contains(r.commonAncestorContainer)) return;
    RT.push(el); if (!r.collapsed) RT.snap(el, r);
    const set = (sp) => { if (o.c !== undefined) { if (o.c) sp.dataset.c = o.c; else delete sp.dataset.c; } if (o.s !== undefined) { if (o.s) sp.dataset.s = o.s; else delete sp.dataset.s; }
      sp.className = 'sty' + (sp.dataset.c ? ' tc-' + sp.dataset.c : '') + (sp.dataset.s ? ' ts-' + sp.dataset.s : ''); if (!sp.dataset.c && !sp.dataset.s) { const p = sp.parentNode; while (sp.firstChild) p.insertBefore(sp.firstChild, sp); sp.remove(); return null; } return sp; };
    const node = r.commonAncestorContainer.nodeType === 1 ? r.commonAncestorContainer : r.commonAncestorContainer.parentElement;
    if (o.clear) { const list = [...el.querySelectorAll('span.sty')].filter(sp => r.intersectsNode(sp) || sp.contains(node)); for (const sp of list) { const p = sp.parentNode; while (sp.firstChild) p.insertBefore(sp.firstChild, sp); sp.remove(); } RT.fire(el); RT.push(el); return; }
    const anc = node.closest('span.sty'); const txt = (x) => x.replace(/[\u200b\uFEFF]/g, '');
    if (anc && el.contains(anc) && (r.collapsed || txt(r.toString()) === txt(anc.textContent))) { set(anc); RT.fire(el); RT.push(el); return; }
    const w = document.createElement('span'); w.className = 'sty';
    if (r.collapsed) { w.textContent = ZW; r.insertNode(w); set(w); const r2 = document.createRange(); r2.setStart(w.firstChild, 1); r2.collapse(true); s.removeAllRanges(); s.addRange(r2); }
    else { // one span per line, like highlights
      const parts = RT.lineRanges(el, r), list = parts.length ? parts : [r]; const made = [];
      for (let i = list.length - 1; i >= 0; i--) { const x = list[i]; const ww = i === list.length - 1 ? w : Object.assign(document.createElement('span'), { className: 'sty' });
        ww.appendChild(x.extractContents()); for (const inner of ww.querySelectorAll('span.sty')) { if (o.c !== undefined) delete inner.dataset.c; if (o.s !== undefined) delete inner.dataset.s; set(inner); } x.insertNode(ww); if (set(ww)) made.unshift(ww); }
      if (made.length) { const r2 = document.createRange(); r2.setStartBefore(made[0]); r2.setEndAfter(made[made.length - 1]); s.removeAllRanges(); s.addRange(r2); } }
    RT.fire(el); RT.push(el);
  },
  // bullets / numbers on the lines the selection touches (press again to remove)
  list(el, kind) {
    const v = RT.ser(el); let [a, b] = RT.selOff(el);
    const ls = v.lastIndexOf('\n', a - 1) + 1; let le = v.indexOf('\n', b); if (le < 0) le = v.length;
    const lines = v.slice(ls, le).split('\n'); const MK = /^([ \u00a0]*)(?:[-•◦▪☐☑]|\+|\d+[.)])\s+/;
    const re_ = kind === 'ul' ? /^[ \u00a0]*[-•◦▪]\s/ : kind === 'task' ? /^[ \u00a0]*[☐☑]\s/ : /^[ \u00a0]*\d+[.)]\s/; const ne_ = lines.filter(l => l.trim()); const all = ne_.length > 0 && ne_.every(l => re_.test(l));
    let n = 0; const out = lines.map(l => { if (!l.trim() && lines.length > 1) return l; const ind = (l.match(/^[ \u00a0]*/) || [''])[0]; const body = l.replace(MK, '').replace(/^[ \u00a0]*/, ''); if (all) return ind + body; n++; return ind + (kind === 'ul' ? '• ' : kind === 'task' ? '☐ ' : n + '. ') + body; });
    const nv = v.slice(0, ls) + out.join('\n') + v.slice(le); RT.push(el);
    const caret = Math.max(ls, Math.min(nv.length, b + (nv.length - v.length)));
    RT.render(el, nv, caret); RT.fire(el, 'insertReplacementText'); RT.push(el);
  },
  // the list line the caret is on, when it stands right after the bullet or number (or in front of it)
  atMark(el) {
    const s = getSelection(), n = s.rangeCount && s.isCollapsed && s.focusNode, e = n && (n.nodeType === 1 ? n : n.parentElement); if (!e || !el.contains(e) || !e.closest('.rtl')) return null;
    const v = RT.ser(el), c = RT.selOff(el)[0], ls = v.lastIndexOf('\n', c - 1) + 1, m = v.slice(ls).match(/^([ \u00a0]*)(?:[-•◦▪☐☑+]|\d+[.)])\s/); return m && c <= ls + m[0].length ? { v, c, ls, ind: m[1].length, len: m[0].length } : null;
  },
  // the caret never stands inside a bullet or number: on to the words after it
  offMark(el, ext) {
    const s = getSelection(), n = s.focusNode, e = n && (n.nodeType === 1 ? n : n.parentElement), row = e && e.closest('.rtl'), t = row && el.contains(row) && (row.querySelector('.rtm') || {}).firstChild; if (!t || t.nodeType !== 3 || (!ext && !s.isCollapsed)) return;
    const k = (t.data.match(/^(?:[-•◦▪☐☑+]|\d+[.)])\s/) || [''])[0].length, r = document.createRange(); r.setStart(t, k); if (k && r.comparePoint(n, s.focusOffset) < 0) { if (ext) s.extend(t, k); else s.collapse(t, k); }
  },
  // numbered lines count on from the one above, as the finished list does → { v, c }: the text, and where the caret at c is now
  renum(v, c) {
    let n = [], at = 0, k = c; if (!/^[ \u00a0]*\d+[.)]\s/m.test(v)) return { v, c };
    return { v: v.split('\n').map(l => { const s0 = at; at += l.length + 1; const m = l.match(/^([ \u00a0]*)(\d*)([-•◦▪☐☑+.)])\s/); if (!m || !m[2] !== !/[.)]/.test(m[3])) { n = []; return l; } const lv = m[1].length >> 1; n.length = lv + 1; if (!m[2]) { n[lv] = m[3] === '+' ? (n[lv] || 0) + 1 : null; return l; }
      const x = n[lv] = n[lv] ? n[lv] + 1 : +m[2], d = String(x).length - m[2].length; if (String(x) === m[2]) return l; if (s0 + m[1].length + m[2].length <= c) k += d; return m[1] + x + l.slice(m[1].length + m[2].length); }).join('\n'), c: k };
  },
  put(el, v, c) { const r = RT.renum(v, c); RT.push(el); RT.render(el, r.v, r.c); RT.fire(el, 'insertReplacementText'); RT.push(el); },
  // a list line one level in (dir > 0) or out; from the outermost level the bullet goes
  level(el, q, dir) {
    const c = q.c, rest = q.v.slice(q.ls + q.ind), k = dir > 0 ? 2 : -Math.min(2, q.ind); if (!k && q.drop) return RT.put(el, q.v.slice(0, q.ls) + rest.slice(q.len - q.ind), Math.max(q.ls, c - q.len)); if (!k) return;
    const line = dir > 0 ? rest.replace(/^\d+/, '1') : rest; RT.put(el, q.v.slice(0, q.ls) + ' '.repeat(q.ind + k) + line, Math.max(q.ls + q.len + k, c + k) + line.length - rest.length);
  },
  // "- " or "* " typed at the start of a line becomes a bullet
  bulletAuto(el) {
    const [a] = RT.selOff(el); const v = RT.ser(el); const ls = v.lastIndexOf('\n', a - 1) + 1; const pre = v.slice(ls, a);
    { const m = pre.match(/^([ \u00a0]*)([-•◦▪☐☑+]|\d+[.)])\s([-*]|\d+[.)])\s$/); if (m) { const mk = /\d/.test(m[2]) === /\d/.test(m[3]) ? m[2] : /\d/.test(m[3]) ? m[3] : '•', t = v.slice(0, ls) + m[1] + mk + ' '; RT.put(el, t + v.slice(a), t.length); return true; } } // the marker typed on a list line, which has one: not twice
    const m = pre.match(/^([ \u00a0]*)(?:[-*]|\[ ?\]|\[[xX]\]) $/); if (!m) return false; // "- " → bullet, "[] " → box, "[x] " → ticked box
    const mk = /x/i.test(pre) ? '☑ ' : /\[/.test(pre) ? '☐ ' : '• ';
    RT.push(el); RT.render(el, v.slice(0, ls) + m[1] + mk + v.slice(a), ls + m[1].length + 2); RT.fire(el, 'insertReplacementText'); return true;
  },
  // words selected to become math: the sentence's super/subscripts (^2^, ~2~) become the formula's; a phrase ("sum from i=1 to n of x_i") its formula
  selToMath(t) {
    const w = (k, x) => (k === '^' ? '^' : '_') + (x.length > 1 ? '(' + x + ')' : x);
    t = showMath(t).replace(/([\^~])\{([^{}]*)\}\1/g, (m, k, x) => w(k, x)).replace(/([\^~])([^\s~^$]+)\1/g, (m, k, x) => w(k, x)).replace(/\\([\^~])/g, '$1').replace(/\$/g, ' ').replace(/\s+/g, ' ').trim();
    const h = F.suggest(t + ' '); return h && !h.from && h.to >= t.length ? h.src : t;
  },
  format(el, kind) {
    el.focus();
    if (kind === 'sup' || kind === 'sub') { const sl = getSelection(); if (sl && sl.isCollapsed) { RT.script(el, kind === 'sup' ? 'SUP' : 'SUB'); return; } // no selection: the caret moves up / down so you can see it
      RT.push(el); document.execCommand(kind === 'sup' ? 'superscript' : 'subscript'); RT.push(el); RT.fire(el, 'insertReplacementText'); return; } // selected words: the browser's own toggle, like Google Docs
    if (kind === 'bold' || kind === 'italic' || kind === 'underline') {
      const sl = getSelection(), t = { bold: ['b', 'b,strong'], italic: ['i', 'i,em'], underline: ['u', 'u'] }[kind]; if (sl.rangeCount && !sl.isCollapsed) { RT.wrapSel(el, () => document.createElement(t[0]), t[1], true); return; } // line by line, so bullets stay bullets
      RT.push(el); document.execCommand(kind); RT.push(el); return; }
    if (kind === 'hl') { const c = state.hlColor; RT.wrapSel(el, () => { const m = document.createElement('mark'); m.className = 'hl hl-' + c; m.dataset.c = c; return m; }, 'mark'); return; }
    if (kind === 'code') { RT.wrapSel(el, () => document.createElement('code'), 'code'); return; }
    if (kind === 'ask') { RT.wrapSel(el, () => { const m = document.createElement('span'); m.className = 'ask'; return m; }, 'span.ask'); return; }
    if (kind === 'math' || kind === 'wrapmath') {
      const [a, b] = RT.selOff(el), v = RT.ser(el), txt = b > a ? RT.selToMath(v.slice(a, b)) : ''; if (!txt) { RT.openNew(el, ''); return; }
      if (!RT.place(el, a, b, txt)) { RT.push(el); const st = '$' + storeFormula(txt) + '$'; RT.render(el, v.slice(0, a) + st + v.slice(b), a + st.length); RT.fire(el); RT.push(el); }
      if (kind === 'math') { const at = RT.near(el, -1); if (at) RT.openAtom(at, { at: 'end' }); return; }
      if (kind === 'wrapmath') { const s = getSelection(); const z = s.focusNode; let at = z && z.previousSibling; while (at && at.nodeType === 3 && /^\uFEFF*$/.test(at.data)) at = at.previousSibling; el._wrapped = { atom: at && at.classList && at.classList.contains('matom') ? at : null, t: Date.now() }; }
      return;
    }
  },
  make(v, o) {
    o = o || {}; const d = document.createElement('div'); d.className = 'rt ' + (o.cls || ''); d.contentEditable = 'true'; d.spellcheck = true;
    if (o.ph) d.dataset.ph = o.ph; if (o.single) d.dataset.single = '1';
    d.innerHTML = RT.html(v); RT.attach(d); return d;
  },
  attach(d) {
    if (d._rt) return; d._rt = true;
    Object.defineProperty(d, 'value', { configurable: true, get() { return RT.ser(d); }, set(v) { RT.render(d, String(v || ''), String(v || '').length); } });
    Object.defineProperty(d, 'selectionStart', { configurable: true, get() { return RT.selOff(d)[0]; } });
    Object.defineProperty(d, 'selectionEnd', { configurable: true, get() { return RT.selOff(d)[1]; } });
    d.setSelectionRange = (a, b) => RT.setSel(d, a, b);
    d.setRangeText = (t, a, b) => { const v = RT.ser(d); RT.render(d, v.slice(0, a) + t + v.slice(b), a + t.length); };
    d._h = { st: [{ v: RT.ser(d), c: 0 }], i: 0, t: 0 };
    RT.upd(d);
    d.addEventListener('input', e => {
      RT.upd(d);
      if (e.isComposing || d._noHist) return;
      const t = e.inputType || '', data = t === 'insertText' ? e.data || '' : '', sp = RT.curSrc(), swallow = d._swallow; d._swallow = false; d._tv = null;
      if (sp) { RT.srcInput(sp, data); RT.srcPrev(); RT.tip(null); const q = RT.curSrc(); if (q) Menu.show(q, data); else Menu.hide(); return; }
      if (data) {
        const s = getSelection(), n = s.focusNode, o = s.focusOffset;
        if (data === '$' && swallow && n.nodeType === 3 && n.data[o - 1] === '$') { n.deleteData(o - 1, 1); RT.setSel(d, RT.selOff(d)[0]); } // the second $ of a closing $$
        else if (data === '$' && RT.dollar(d)) {}
        else if (/[*=?`\]]/.test(data) && RT.hasMarkup(d)) { RT.push(d); RT.render(d, RT.ser(d), RT.selOff(d)[0]); }
        else if (data === ' ' && (RT.bulletAuto(d) || RT.trigger(d, 1) || RT.auto(d))) {}
        if (!RT.curSrc()) { d._tv = RT.ser(d); d._tc = RT.selOff(d)[0]; }
      } else if (/^delete/.test(t)) { let v = RT.ser(d); const p = d._h.st[d._h.i].v, n = x => x.split('\n').length;
        if (n(v) > n(p)) for (const x of d.querySelectorAll('br+.matom,br+.refc')) { const z = document.createTextNode(ZW), r = document.createRange(); x.previousSibling.replaceWith(z); r.setStart(z, 1); getSelection().removeAllRanges(); getSelection().addRange(r); v = RT.ser(d); if (n(v) <= n(p)) break; } // (Chrome puts a line break where the words before a formula were, and the caret outside)
        if (n(p) !== n(v)) { const r = RT.renum(v, RT.selOff(d)[0]); if (r.v !== v) RT.render(d, r.v, r.c); } }
      if (!RT.curSrc()) RT.hist(d, t, data); RT.srcPrev(); RT.tip(data && !RT.curSrc() ? d : null);
    });
    d.addEventListener('keydown', e => {
      if (e.target !== d) return;
      const mod = MOD(e); const k = e.key;
      const eat = () => { e.preventDefault(); e.stopPropagation(); };
      { const sp = RT.curSrc(); if (sp && RT.srcKey(d, sp, e)) { eat(); return; } if (sp) return; }
      if (k === 'Tab' && !mod && !e.altKey && !e.shiftKey && !(state.ac && document.body.contains(state.ac.el)) && (RT.trigger(d, 0) || RT.takeTip())) { eat(); return; }
      if (k === 'Escape' && RT._tip && RT._tip.d === d) { const t = RT._tip; RT.reject(t.line.slice(Math.max(0, t.h.from - 12), t.h.from), t.line.slice(t.h.from, t.h.to)); RT.tip(null); eat(); return; }
      if (k === 'Enter' && !mod && !e.isComposing) { RT.auto(d); RT.tip(null); }
      if (k === 'Backspace' && !mod && !e.altKey && !e.shiftKey && RT.unconv(d)) { eat(); return; }
      if (k === 'Home' && !mod && !e.altKey && !/Mac/.test(navigator.platform)) { const s = getSelection(), n = s.focusNode, x = n && (n.nodeType === 1 ? n : n.parentElement); if (x && x.closest('.rtl')) { s.modify(e.shiftKey ? 'extend' : 'move', 'backward', 'lineboundary'); RT.offMark(d, e.shiftKey); eat(); return; } }
      if ((k === 'Backspace' || k === 'ArrowLeft') && !mod && !e.altKey && !e.shiftKey) { const q = RT.atMark(d); if (q && k === 'Backspace') { RT.level(d, Object.assign(q, { drop: 1 }), -1); eat(); return; } if (q && q.ls) { RT.setSel(d, q.ls - 1); eat(); return; } }
      if (mod && !e.altKey && (k.toLowerCase() === 'z' || k.toLowerCase() === 'y')) { e.preventDefault(); e.stopPropagation(); const dir = k.toLowerCase() === 'y' || e.shiftKey ? 1 : -1;
        if (dir < 0 && RT.unconv(d)) return; const blk = d.closest('#blocks .blk'); if (dir < 0 && blk && state.lastAuto && revertAuto(blk.dataset.id)) return;
        // past the start (end) of this block's own typing history: carry on with the notes' undo (redo), as one stack
        if (!RT.undo(d, dir) && blk && state.editing === blk.dataset.id) undoPast(dir);
        return; }
      if (mod && e.shiftKey && k.toLowerCase() === 'e') { e.preventDefault(); e.stopPropagation(); RT.format(d, 'math'); return; }
      if (mod && !e.shiftKey && !e.altKey && (k === '.' || k === ',')) { e.preventDefault(); e.stopPropagation(); RT.format(d, k === '.' ? 'sup' : 'sub'); return; } // ⌘. superscript, ⌘, subscript (Google Docs)
      // typing a wrapping character over a selection wraps it: $ → math ($$ → displayed), * bold, _ italic, ` code, = highlight
      if (!mod && !e.altKey) {
        const s = getSelection();
        if (k === '$' && s.isCollapsed && d._wrapped && d._wrapped.atom && Date.now() - d._wrapped.t < 2500 && RT.near(d, -1) === d._wrapped.atom) {
          e.preventDefault(); e.stopPropagation(); const at = d._wrapped.atom; d._wrapped = null; RT.push(d); at.classList.add('disp'); at.innerHTML = km(at.dataset.tex, true); RT.fire(d); return;
        }
        if (s.rangeCount && !s.isCollapsed && d.contains(s.anchorNode) && '$*_`='.includes(k)) {
          e.preventDefault(); e.stopPropagation();
          if (k === '$') RT.format(d, 'wrapmath'); else RT.format(d, { '*': 'bold', '_': 'italic', '`': 'code', '=': 'hl' }[k]);
          return;
        }
      }
      if (e.shiftKey && !mod && !e.altKey && (k === 'ArrowLeft' || k === 'ArrowRight')) { const s = getSelection(), a = RT.atEdge(s.focusNode, s.focusOffset, k === 'ArrowLeft' ? -1 : 1); // a formula is one step
        if (a && d.contains(a)) { e.preventDefault(); e.stopPropagation(); const p = a.parentNode; let i = [...p.childNodes].indexOf(a); if (k === 'ArrowRight') i++; s.extend(p, i); return; } }
      if (e.shiftKey || mod || e.altKey) return;
      if (k === 'Backspace' || k === 'ArrowLeft') { const a = RT.near(d, -1); if (a) { e.preventDefault(); e.stopPropagation(); RT.openAtom(a, { at: 'end' }); return; } }
      if (k === 'Delete' || k === 'ArrowRight') { const a = RT.near(d, 1); if (a) { e.preventDefault(); e.stopPropagation(); RT.openAtom(a, { at: 'start' }); return; } }
      if (k === 'Backspace') { const s = getSelection(), n = s.focusNode, nx = n.nextSibling, p = n.nodeType === 3 && (!nx || nx.nodeName === 'DIV') && !n.data.replace(/\uFEFF/g, '') && n.previousSibling; if (s.isCollapsed && p && p.nodeType === 1 && p.classList.contains('rtl')) { RT.put(d, RT.ser(d), RT.ser(d, { node: n, offset: 0 }).replace(/\n$/, '').length); eat(); return; } } // (the empty line under a list line)
      if (k === 'Backspace') { const s = getSelection(); if (s.isCollapsed && s.focusNode.nodeType === 3 && s.focusOffset > 0 && s.focusNode.data[s.focusOffset - 1] === ZW) { const n = s.focusNode; let o = s.focusOffset; while (o > 0 && n.data[o - 1] === ZW) { n.data = n.data.slice(0, o - 1) + n.data.slice(o); o--; } const r = document.createRange(); r.setStart(n, o); r.collapse(true); s.removeAllRanges(); s.addRange(r); } }
    });
    // a drag that starts in the words and ends inside a formula: the browser stops the selection at the formula's edge; carry it on to
    // the point under the mouse, so only the part of the formula you dragged over is selected (and copied)
    d.addEventListener('mousedown', e => {
      if (e.button !== 0 || (e.target.closest && e.target.closest('.matom'))) return;
      let last = null; const into = () => { if (!last) return; const cr = document.caretRangeFromPoint ? document.caretRangeFromPoint(last.x, last.y) : null; if (!cr) return; const el = cr.startContainer.nodeType === 1 ? cr.startContainer : cr.startContainer.parentElement; const at = el && el.closest('.matom'); if (!at || !d.contains(at)) return; const s = getSelection(); if (!s.rangeCount) return; try { s.extend(cr.startContainer, cr.startOffset); } catch (x) {} };
      const mv = (ev) => { if (!(ev.buttons & 1)) return; last = { x: ev.clientX, y: ev.clientY }; requestAnimationFrame(into); };
      const up = () => { removeEventListener('mousemove', mv, true); removeEventListener('mouseup', up, true); setTimeout(into, 0); };
      addEventListener('mousemove', mv, true); addEventListener('mouseup', up, true);
    });
    d.addEventListener('mousedown', e => {
      if (e.target.closest && e.target.closest('.mlive')) { e.preventDefault(); return; }
      const a = e.target.closest && e.target.closest('.matom'); if (!a || !d.contains(a)) return;
      e.preventDefault(); if (e.button !== 0) return;
      // Nov 10: a click opens the formula; a DRAG that starts on it selects (the whole formula plus whatever you drag over), so a
      // formula that wraps onto the next line can be copied with the text around it
      const x0 = e.clientX, y0 = e.clientY; let drag = false;
      const at = (x, y, fwd) => { const cr = document.caretRangeFromPoint ? document.caretRangeFromPoint(x, y) : null; if (!cr || !d.contains(cr.startContainer)) return null;
        const inA = cr.startContainer.nodeType === 1 ? cr.startContainer.closest('.matom') : cr.startContainer.parentElement && cr.startContainer.parentElement.closest('.matom');
        if (inA) { const r = document.createRange(); if (fwd) r.setStartAfter(inA); else r.setStartBefore(inA); return r; } return cr; };
      const mv = (ev) => {
        if (!drag && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 5) return;
        if (!drag) { drag = true; d.focus({ preventScroll: true }); }
        const p0 = document.caretRangeFromPoint ? document.caretRangeFromPoint(x0, y0) : null; const cr = document.caretRangeFromPoint ? document.caretRangeFromPoint(ev.clientX, ev.clientY) : null;
        if (!cr || !d.contains(cr.startContainer)) return;
        const an = p0 && a.contains(p0.startContainer) ? p0 : (() => { const q = document.createRange(); q.setStartBefore(a); return q; })(); // only what you drag over is selected
        try { getSelection().setBaseAndExtent(an.startContainer, an.startOffset, cr.startContainer, cr.startOffset); } catch (x) {}
      };
      const up = () => { removeEventListener('mousemove', mv, true); removeEventListener('mouseup', up, true); if (!drag) RT.openAtom(a, { x: x0, y: y0 }); };
      addEventListener('mousemove', mv, true); addEventListener('mouseup', up, true);
    });
    d.addEventListener('paste', e => {
      const cd = e.clipboardData; if (!cd) return; if ([...cd.items].some(i => i.type.startsWith('image/'))) return;
      const t = cd.getData('text/plain'); if (t == null) return; e.preventDefault(); e.stopPropagation();
      { const cbs = clipBlocks(cd); if (cbs && pasteBlocksInto(d, cbs)) return; } // copied blocks: paste them as blocks (one text block pastes inline, formatting kept)
      const mk = RT.clipMarkup(cd); RT.insert(d, mk != null ? mk : t.replace(/\r/g, ''));
    });
    const onCopy = (e, cut) => {
      const s = getSelection(); if (!s.rangeCount || s.isCollapsed || !e.clipboardData) return; const r = s.getRangeAt(0);
      if (!d.contains(r.commonAncestorContainer)) return;
      let mk = '', plain = ''; try { mk = RT.selMarkup(d, r); plain = kmacPlain(RT.selPlain(r)); } catch (err) { return; }
      const box = document.createElement('div'); box.appendChild(r.cloneContents());
      e.preventDefault(); e.clipboardData.setData('text/plain', plain); e.clipboardData.setData('text/html', '<span data-nbrt="' + encodeURIComponent(mk) + '"></span>' + box.innerHTML);
      RT._clip = { plain, markup: mk };
      if (cut) RT.insert(d, '');
    };
    d.addEventListener('copy', e => onCopy(e, false)); d.addEventListener('cut', e => onCopy(e, true));
    d.addEventListener('drop', e => { if (e.dataTransfer && [...e.dataTransfer.types].includes('text/plain')) { e.preventDefault(); } });
  }
};

// ---------------------------------------------------------------- math survives copy & paste
// copying rendered notes / comments / chat puts the LaTeX ($…$) on the clipboard instead of KaTeX's jumbled glyphs
document.addEventListener('copy', e => {
  const sel = getSelection(); if (!sel || sel.isCollapsed || !sel.rangeCount || !e.clipboardData) return;
  const t = e.target; if (t && t.closest && t.closest('textarea,input,.rt')) return;
  const r = sel.getRangeAt(0); const ca = r.commonAncestorContainer; const el = ca.nodeType === 1 ? ca : ca.parentElement;
  // text selected in the notes (one block or across several): keep formatting, math and the breaks between blocks
  // text selected in a comment, a Claude reply, an ✦ Explain result or the Ask Claude chat: its own text with line breaks and $math$, without the buttons
  if (el && el.closest(CLIP_SRC)) { const x = richSelText(r); if (x && x.plain.trim()) { e.preventDefault(); e.clipboardData.setData('text/plain', x.plain); e.clipboardData.setData('text/html', x.html); return; } }
  if (el && (el.closest('#blocks') || el.id === 'blocks')) { const x = viewSelCopy(r); if (x && x.plain.trim()) { const box = document.createElement('div'); box.appendChild(r.cloneContents()); e.preventDefault(); e.clipboardData.setData('text/plain', x.plain); e.clipboardData.setData('text/html', '<span data-nbrt="' + encodeURIComponent(x.markup) + '"></span>' + box.innerHTML); RT._clip = x; return; } }
  const box = document.createElement('div'); box.appendChild(r.cloneContents());
  if (!box.querySelector('.katex') && !(el && el.closest('.katex'))) return;
  e.preventDefault(); e.clipboardData.setData('text/plain', kmacPlain(selSource(r))); e.clipboardData.setData('text/html', box.innerHTML);
});
// copying in comments / Claude replies / ✦ Explain / Ask Claude (Nov 12, user: "there is an issue with copying things in comments or in the Ask Claude panel")
const CLIP_SRC = '.cmt, .ai, #msgs, .msg';
function richSelText(range) {
  const kOf = n => { const e = n && (n.nodeType === 1 ? n : n.parentElement); return e && (e.closest('.katex-display') || e.closest('.katex')); };
  const k0 = kOf(range.startContainer), k1 = kOf(range.endContainer);
  const marks = []; for (const k of new Set([k0, k1].filter(Boolean))) { let pt = null; try { pt = partialTex(k, range); } catch (e) {} if (pt) { k.dataset.cpo = pt; marks.push(k); } }
  if (k0 || k1) { range = range.cloneRange(); if (k0) range.setStartBefore(k0); if (k1) range.setEndAfter(k1); }
  let box;
  try { box = document.createElement('div'); box.appendChild(range.cloneContents()); } finally { marks.forEach(k => delete k.dataset.cpo); }
  const chrome = '.katex-mathml,button,.ract,.mrow,.cbtns,.ced,.cr,.cr2,.creply,.redited,.drawbox,svg,canvas,script,style,input,textarea,select,label';
  const hb = box.cloneNode(true); hb.querySelectorAll('button,.ract,.mrow,.cbtns,.ced,.cr,.cr2,.creply,input,textarea,select,label').forEach(k => k.remove());
  const cpo = k => k.dataset.cpo || (k.querySelector('[data-cpo]') || {}).dataset?.cpo;
  box.querySelectorAll('.katex-display').forEach(k => { const a = k.querySelector('annotation'); const o = cpo(k); k.replaceWith(document.createTextNode(o ? '$' + o + '$' : a ? '\n$ ' + a.textContent.trim() + ' $\n' : '')); });
  box.querySelectorAll('.katex').forEach(k => { const a = k.querySelector('annotation'); const o = cpo(k); k.replaceWith(document.createTextNode(o ? '$' + o + '$' : a ? '$' + a.textContent.trim() + '$' : k.textContent)); });
  box.querySelectorAll(chrome).forEach(k => k.remove());
  box.querySelectorAll('li').forEach(li => { const ol = li.parentElement && li.parentElement.tagName === 'OL'; li.prepend(ol ? ([...li.parentElement.children].indexOf(li) + 1) + '. ' : '- '); });
  box.querySelectorAll('br').forEach(b => b.replaceWith('\n'));
  box.querySelectorAll('div,p,li,h1,h2,h3,h4,h5,tr,pre,blockquote').forEach(d => d.prepend(d.tagName === 'P' && d.previousElementSibling ? '\n\n' : '\n')); // paragraphs keep their blank line
  box.querySelectorAll('td,th').forEach(d => { if (d.previousElementSibling) d.prepend('\t'); });
  const plain = kmacPlain(box.textContent.replace(/[\u200b\uFEFF]/g, '').replace(/\u00a0/g, ' ').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim());
  return { plain, html: hb.innerHTML };
}
// the notes' private shorthands (\E, \Var, \indep …) spelled out, for text that leaves the notebook (text/plain only; internal markup keeps them)
function kmacPlain(s) { return String(s || '').replace(/\\(?:dimn|coloneqq|E|R|N|Z|Q|PP|F|B|iid|indep|eqd|Var|Cov|Corr)(?![A-Za-z])/g, m => m === '\\dimn' ? '\\textcolor{gray}' : KMAC[m] || m);
}
// a selection over rendered blocks → note source ({markup}) and plain text ({plain}), one blank line between blocks
function viewSelCopy(range) {
  const kOf = n => { const e = n && (n.nodeType === 1 ? n : n.parentElement); return e && e.closest('.katex-display') || (e && e.closest('.katex')); };
  const k0 = kOf(range.startContainer), k1 = kOf(range.endContainer);
  // a formula only partly selected: copy just the selected pieces of it (marked on the element while the selection is cloned)
  const marks = []; for (const k of new Set([k0, k1].filter(Boolean))) { const pt = partialTex(k, range); if (pt) { k.dataset.cpo = pt; marks.push(k); } }
  if (k0 || k1) { range = range.cloneRange(); if (k0) range.setStartBefore(k0); if (k1) range.setEndAfter(k1); }
  try { return viewSelCopy0(range); } finally { marks.forEach(k => delete k.dataset.cpo); }
}
function viewSelCopy0(range) {
  const blks = [...document.querySelectorAll('#blocks > .blk')].filter(el => range.intersectsNode(el)); if (!blks.length) return null;
  const mk = [], pl = [];
  for (const el of blks) {
    const v = el.querySelector('.view'); if (!v || !range.intersectsNode(v)) continue;
    const r = document.createRange(); r.selectNodeContents(v);
    if (v.contains(range.startContainer)) r.setStart(range.startContainer, range.startOffset);
    if (v.contains(range.endContainer)) r.setEnd(range.endContainer, range.endOffset);
    if (r.collapsed) continue;
    let frag = r.cloneContents(); let n = r.commonAncestorContainer; if (n.nodeType === 3) n = n.parentNode;
    while (n && n !== v && v.contains(n)) { if (/^(B|STRONG|I|EM|U|MARK|CODE|SPAN)$/.test(n.tagName)) { const w = n.cloneNode(false); w.appendChild(frag); frag = document.createDocumentFragment(); frag.appendChild(w); } n = n.parentNode; }
    const box = document.createElement('div'); box.appendChild(frag);
    const bt = state.blocks.get(el.dataset.id) || {};
    if (bt.type === 'code') { box.querySelectorAll('.lang,button').forEach(k => k.remove()); const ct = box.textContent.replace(/[\u200b\uFEFF]/g, '').replace(/\n+$/, ''); if (ct.trim()) { mk.push('```' + (bt.lang || '') + '\n' + ct + '\n```'); pl.push(ct); } continue; } // multi-line code stays a code block
    box.querySelectorAll('.bh').forEach(h => [...h.children].forEach((c, i) => { if (i && c.textContent.trim()) c.prepend(' — '); })); // "Theorem 5 — Covariance", not "Theorem 5Covariance"
    const cpo = (k) => k.dataset.cpo || (k.querySelector('[data-cpo]') || {}).dataset?.cpo || (k.parentElement && k.parentElement.closest('[data-cpo]') || {}).dataset?.cpo;
    box.querySelectorAll('.katex-display').forEach(k => { const a = k.querySelector('annotation'); const o = cpo(k); k.replaceWith(document.createTextNode(o ? '$' + o + '$' : a ? '\n$ ' + a.textContent.trim() + ' $\n' : '')); });
    box.querySelectorAll('.katex').forEach(k => { const a = k.querySelector('annotation'); const o = cpo(k); k.replaceWith(document.createTextNode(o ? '$' + o + '$' : a ? '$' + a.textContent.trim() + '$' : k.textContent)); });
    box.querySelectorAll('.katex-mathml,button,.drawbox,svg,canvas,script,style,.mks,.cmtinline,input,textarea').forEach(k => k.remove());
    box.querySelectorAll('li').forEach(li => { const ol = li.parentElement && li.parentElement.tagName === 'OL'; const d = document.createElement('div'); d.append(li.classList.contains('task') ? (li.classList.contains('done') ? '☑ ' : '☐ ') : ol ? ([...li.parentElement.children].indexOf(li) + 1) + '. ' : '- '); while (li.firstChild) d.appendChild(li.firstChild); li.replaceWith(d); });
    box.querySelectorAll('ul,ol').forEach(u => { const d = document.createElement('div'); while (u.firstChild) d.appendChild(u.firstChild); u.replaceWith(d); });
    const pb = box.cloneNode(true); pb.querySelectorAll('td,th').forEach(d => { if (d.previousElementSibling) d.prepend('\t'); }); // table cells: tab-separated, one row per line
    box.querySelectorAll('table').forEach(tb => { const d = document.createElement('div'); tb.querySelectorAll('tr').forEach(tr => { const row = document.createElement('div'); row.append('| '); [...tr.children].forEach((c, i) => { if (i) row.append(' | '); while (c.firstChild) row.appendChild(c.firstChild); }); row.append(' |'); d.appendChild(row); }); tb.replaceWith(d); }); // markup: | a | b |
    let m = ''; try { m = RT.ser(box); } catch (e) { m = box.textContent; }
    pb.querySelectorAll('br').forEach(b => b.replaceWith('\n')); pb.querySelectorAll('div,p,h1,h2,h3,h4,tr').forEach(d => { d.prepend(d.tagName === 'P' && d.previousElementSibling ? '\n\n' : '\n'); }); // paragraphs keep their blank line
    m = m.replace(/[\u200b\uFEFF]/g, '').replace(/\n{3,}/g, '\n\n').trim(); const p = pb.textContent.replace(/[\u200b\uFEFF]/g, '').replace(/\u00a0/g, ' ').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    if (m) mk.push(m); if (p) pl.push(p);
  }
  return { markup: mk.join('\n\n'), plain: kmacPlain(pl.join('\n\n')) };
}
// drag out of the block you are typing in and the selection carries on across the other blocks (as in Notion)
let xDrag = null;
const caretAt = (x, y) => { if (document.caretRangeFromPoint) return document.caretRangeFromPoint(x, y); const p = document.caretPositionFromPoint && document.caretPositionFromPoint(x, y); if (!p) return null; const r = document.createRange(); r.setStart(p.offsetNode, p.offset); return r; };
document.addEventListener('mousedown', e => { xDrag = null; if (e.button !== 0 || e.detail > 1) return; const rt = e.target.closest && e.target.closest('.blk.editing .rt'); if (!rt || (e.target.closest && e.target.closest('.matom'))) return; xDrag = { x: e.clientX, y: e.clientY, id: state.editing, on: false }; }, true);
document.addEventListener('mousemove', e => {
  if (!xDrag) return; if (!(e.buttons & 1)) { xDrag = null; return; }
  if (!xDrag.on) {
    const over = document.elementFromPoint(e.clientX, e.clientY); const blk = over && over.closest && over.closest('#blocks > .blk');
    if (!blk || blk.dataset.id === xDrag.id || Math.abs(e.clientY - xDrag.y) < 6) return;
    xDrag.on = true; stopEdit(); xDrag.a = caretAt(xDrag.x, xDrag.y);
    if (!xDrag.a || !$('blocks').contains(xDrag.a.startContainer)) { const el = $('b-' + xDrag.id); const v = el && el.querySelector('.view'); if (v) { xDrag.a = document.createRange(); xDrag.a.setStart(v, e.clientY > xDrag.y ? 0 : v.childNodes.length); } }
  }
  const f = caretAt(e.clientX, e.clientY); if (!xDrag.a || !f || !$('blocks').contains(f.startContainer)) return;
  e.preventDefault(); try { getSelection().setBaseAndExtent(xDrag.a.startContainer, xDrag.a.startOffset, f.startContainer, f.startOffset); } catch (err) {}
}, true);
document.addEventListener('mouseup', e => { if (xDrag && xDrag.on) { e.stopPropagation(); xDrag.skipClick = true; setTimeout(() => { xDrag = null; }, 0); } else xDrag = null; const f = document.activeElement; if (!xDrag && RT.is(f)) RT.offMark(f); }, true);
document.addEventListener('click', e => { if (xDrag && xDrag.skipClick) { e.stopPropagation(); e.preventDefault(); } }, true);
// pasted HTML with rendered math (from these notes, Claude, Wikipedia, …) → plain text with $LaTeX$
function htmlToTexText(html) {
  const d = document.createElement('div'); d.innerHTML = html;
  d.querySelectorAll('script,style,button,.more,.mks,.tools,.cmtinline').forEach(x => x.remove()); // no "⋯" / Copy button text
  for (const k of [...d.querySelectorAll('.katex, math')]) {
    if (!d.contains(k)) continue;
    const a = k.querySelector('annotation[encoding="application/x-tex"]'); let tex = a ? a.textContent.trim() : (k.getAttribute('alttext') || '').trim();
    { const w = tex.match(/^\{\\(?:display|text)style\s*([\s\S]*)\}$/); if (w) tex = w[1].trim(); } // Wikipedia wraps every formula in {\displaystyle …}
    if (!tex) continue; const disp = !!k.closest('.katex-display') || k.getAttribute('display') === 'block';
    (k.closest('.katex-display') || k).replaceWith(document.createTextNode(disp ? '\n$ ' + tex + ' $\n' : '$' + tex + '$'));
  }
  d.querySelectorAll('.katex-mathml').forEach(x => x.remove());
  d.querySelectorAll('.bh').forEach(h => [...h.children].forEach((c, i) => { if (i) c.prepend(' — '); }));
  d.querySelectorAll('br').forEach(x => x.replaceWith('\n'));
  // bold / italic from other sites keep their look as *bold* / _italic_ (Google Docs wraps everything in a <b style="font-weight:normal">)
  const BLK = 'p,div,li,ul,ol,h1,h2,h3,h4,h5,h6,tr,table,blockquote,pre';
  [...d.querySelectorAll('b,strong,i,em,span[style]')].reverse().forEach(x => {
    const st = (x.getAttribute('style') || '').replace(/\s/g, ''); const bold = /^(B|STRONG)$/.test(x.tagName) ? !/font-weight:(normal|[1-5]00)/.test(st) && !/^docs-internal/.test(x.id) : /font-weight:(bold|[6-9]00)/.test(st);
    const ital = /^(I|EM)$/.test(x.tagName) ? !/font-style:normal/.test(st) : /font-style:italic/.test(st);
    const t = x.textContent; if ((!bold && !ital) || !t.trim() || x.querySelector(BLK) || x.closest('pre,code,h1,h2,h3,h4,h5,h6,th')) return;
    const mk = bold ? '*' : '_'; const lead = t.match(/^\s*/)[0], trail = t.match(/\s*$/)[0]; x.replaceWith(lead + mk + t.trim() + mk + trail);
  });
  // list items: "- item" / "1. item" on their own line (a <p> inside an <li> doesn't push the words onto a line of their own)
  d.querySelectorAll('li').forEach(li => { const f = li.firstElementChild; if (f && /^(P|DIV)$/.test(f.tagName) && !(li.firstChild.nodeType === 3 && li.firstChild.data.trim())) f.replaceWith(...f.childNodes); });
  d.querySelectorAll('li').forEach(li => { const ol = li.parentElement && li.parentElement.tagName === 'OL'; li.prepend('\n' + (ol ? ((+li.parentElement.getAttribute('start') || 1) + [...li.parentElement.children].filter(c => c.tagName === 'LI').indexOf(li)) + '. ' : '- ')); });
  d.querySelectorAll('p,div,ul,ol,h1,h2,h3,h4,h5,tr,blockquote,pre').forEach(x => { x.prepend('\n'); x.append('\n'); });
  d.querySelectorAll('td,th').forEach(x => { if (x.previousElementSibling) x.prepend(' | '); });
  return d.textContent.replace(/[​﻿]/g, '').split('\n').map(l => l.replace(/[ \t ]+/g, ' ').trim()).join('\n').replace(/\n{3,}/g, '\n\n').replace(/^\n+|\n+$/g, '').replace(/^(-|\d+\.)\n+(?=\S)/gm, '$1 ');
}
// a formula (or notes with formulas) pasted INTO a formula that is open for editing: only the math goes in, without its $ … $,
// so it joins that formula instead of being dropped into the sentence or breaking the formula in two
function clipFormulaParts(cd) {
  const mk = RT.clipMarkup(cd); let s = mk != null ? mk : (cd.getData('text/plain') || '');
  if (mk == null) { const html = cd.getData('text/html') || ''; if (html && /katex|<math[\s>]|annotation/i.test(html)) { const t = htmlToTexText(html); if (t) s = t; } }
  s = s.replace(/\r/g, '').replace(/[\u200b\uFEFF]/g, '').trim(); if (!s) return [];
  const parts = []; const re = /\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\)|\$([^$]+)\$/g; let i = 0, m;
  while ((m = re.exec(s))) { if (m.index > i) parts.push({ t: s.slice(i, m.index) }); parts.push({ m: (m[1] || m[2] || m[3] || m[4]).trim() }); i = re.lastIndex; }
  if (i < s.length) parts.push({ t: s.slice(i) });
  if (!parts.some(p => p.m != null)) return [{ m: s }]; // no delimiters: all of it is the formula
  return parts.filter(p => p.m != null ? p.m : p.t.trim());
}
function pasteIntoSrc(sp, cd) {
  const el = sp.closest('.rt'); const txt = clipFormulaParts(cd).filter(p => p.m != null).map(p => formulaSrc(p.m, C.wordsToTex(p.m))).join(' ').replace(/\s*\n\s*/g, ' ').trim(); // words around the copied formula stay out of the formula
  if (!txt) return;
  const s = getSelection(); if (!s.rangeCount) return; const r = s.getRangeAt(0); if (!RT.inn(sp).contains(r.startContainer) || !RT.inn(sp).contains(r.endContainer)) return;
  if (el) RT.push(el);
  const side = (a, b) => { const q = document.createRange(); q.selectNodeContents(RT.inn(sp)); if (a) q.setEnd(r.startContainer, r.startOffset); else q.setStart(r.endContainer, r.endOffset); return q.toString(); };
  const pre = side(true), post = side(false), wd = /[\w\\)\]}'*^.]$/, ws = /^[\w\\(\[{]/;
  let ins = txt; if (pre && !/\s$/.test(pre) && wd.test(pre) && /^[\w\\]/.test(ins)) ins = ' ' + ins; if (post && !/^\s/.test(post) && ws.test(post) && /[\w)\]}']$/.test(ins)) ins = ins + ' ';
  r.deleteContents(); const tn = document.createTextNode(ins); r.insertNode(tn);
  const c = document.createRange(); c.setStartAfter(tn); c.collapse(true); s.removeAllRanges(); s.addRange(c); RT.inn(sp).normalize();
  if (el) { RT.fire(el, 'insertFromPaste'); RT.push(el); } RT.srcPrev();
}
// …and into an equation block: the formulas without their dollar signs, one row for each; words between them become "words"
function clipToEq(cd) {
  const mk = RT.clipMarkup(cd), html = cd.getData('text/html') || ''; let s = mk != null ? mk : cd.getData('text/plain') || ''; if (mk == null && /katex|<math[\s>]|annotation/i.test(html)) s = htmlToTexText(html) || s;
  s = pasteDelims(s.replace(/\r/g, '')).trim(); if (!/\$/.test(s.replace(/\\\$/g, ''))) return s; const L = s.split('\n').filter(l => l.trim()).map(l => l.match(/^\s*(\$\$?)([^$]+)\1\s*[.,]?\s*$/));
  return L.every(Boolean) ? L.map(m => formulaSrc(m[2], C.wordsToTex(m[2]))).join('\n') : bareTex(textToEq(s));
}
document.addEventListener('paste', e => {
  const t = e.target, cd = e.clipboardData; if (!cd || !t || !t.closest) return;
  if ([...cd.items].some(i => i.type.startsWith('image/'))) return;
  { const sp = t.closest('.rt') && RT.curSrc(); if (sp && t.closest('.rt').contains(sp)) { e.preventDefault(); e.stopPropagation(); pasteIntoSrc(sp, cd); return; } }
  const field = t.closest('textarea,input'); const rt = !field && t.closest('.rt');
  if (!field && !rt) return;
  if (field && field.closest('.codeb')) return; // code is pasted exactly as copied
  if (field && field.dataset.eq) { const v = clipToEq(cd); if (v) { e.preventDefault(); e.stopPropagation(); field._busy = true; typeText(field, v); field._busy = false; } return; }
  if (field && RT.clipMarkup(cd) != null) return; // these notes pasted into a comment / the Ask box: their clean plain text, without button labels
  if (rt && (RT.clipMarkup(cd) != null || RT.isBlockClip(cd))) { // copied from these notes: the editor pastes it with its formatting
    const mk = RT.clipMarkup(cd); if (mk != null && /^```/m.test(mk) && pasteFenced(rt, mk)) { e.preventDefault(); e.stopPropagation(); }
    return; }
  { const bs = rt && !rt.dataset.single && t.closest('#blocks') && window.__nb && window.__nb.texPaste && window.__nb.texPaste(cd.getData('text/plain')); if (bs && pasteBlocksInto(rt, bs)) { e.preventDefault(); e.stopPropagation(); return; } } // LaTeX theorems, proofs and lists (js/import.js)
  // one copied formula arrives as $$…$$ (from the math editor, Claude, other sites): paste it inline as $…$
  { const pt = cd.getData('text/plain') || ''; const m = pt.match(/^\s*(?:\$\$([^$]+)\$\$|\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\))\s*$/);
    if (m && !(field && field.tagName === 'INPUT' && field.type && !/^(text|search)$/.test(field.type))) { e.preventDefault(); e.stopPropagation(); const v = '$' + (m[1] || m[2] || m[3]).trim().replace(/\s*\n\s*/g, ' ') + '$';
      if (rt) RT.insert(rt, v); else { field.setRangeText(v, field.selectionStart, field.selectionEnd, 'end'); field.dispatchEvent(new Event('input', { bubbles: true })); } return; } }
  const html = cd.getData('text/html');
  if (!html || !/katex|<math[\s>]|annotation/i.test(html)) { // plain text: a $$…$$ in the middle of a sentence was meant inline; \( … \) / \[ … \] become $ … $
    let pt = (cd.getData('text/plain') || '').replace(/\r/g, '');
    // bold / italic / lists from another site (not code) keep their look
    if (rt && html && /<(b|strong|em|i|li)[\s>]/i.test(html) && !/<pre|<code|white-space:\s*pre/i.test(html)) { const h = htmlToTexText(html); const L = x => x.replace(/[^\p{L}]/gu, ''); if (h && h !== pt && L(h) && L(h) === L(pt)) pt = h; } // same words, with their formatting
    noAutoLink(rt, pt);
    if (rt && /^(```|#{1,3}[ \t]+\S)/m.test(pt) && pasteFenced(rt, pt)) { e.preventDefault(); e.stopPropagation(); return; }
    const v = rt && !RT.curSrc() && rawTex(pt) || pasteDelims(pt);
    if (v === (cd.getData('text/plain') || '')) return; e.preventDefault(); e.stopPropagation();
    if (rt) RT.insert(rt, v); else { field.setRangeText(v, field.selectionStart, field.selectionEnd, 'end'); field.dispatchEvent(new Event('input', { bubbles: true })); } return;
  }
  if (field && field.type && !/^(text|search)$/.test(field.type) && field.tagName === 'INPUT') return;
  let txt = pasteDelims(htmlToTexText(html)); if (!txt) return; noAutoLink(rt, txt);
  { const one = txt.match(/^\s*\$\s+([^$]+?)\s+\$\s*$/); if (one) txt = '$' + one[1] + '$'; } // a single equation on its own pastes inline
  e.preventDefault(); e.stopPropagation();
  if (rt) { if (!(/^#{1,3}[ \t]+\S/m.test(txt) && pasteFenced(rt, txt))) RT.insert(rt, txt); return; }
  if (field.tagName === 'INPUT') txt = txt.replace(/\s*\n\s*/g, ' ');
  field.setRangeText(txt, field.selectionStart, field.selectionEnd, 'end'); field.dispatchEvent(new Event('input', { bubbles: true }));
}, true);
document.addEventListener('paste', e => {
  if (!state.docId) return;
  if (e.target && e.target.id === 'pasteCatcher' && window.__pastePend) { clearTimeout(window.__pastePend); window.__pastePend = 0; setTimeout(() => e.target.blur(), 0); }
  const items = e.clipboardData && [...e.clipboardData.items].filter(i => i.type.startsWith('image/'));
  if (items && items.length) {
    // a picture pasted into the Ask box, a comment / reply, the readings panel or a PDF card is not meant for the notes
    if (e.target.closest && e.target.closest('textarea,input,#rpanel,.cmt,.annpop')) { if (!(e.clipboardData.getData('text/plain') || '').trim()) { e.preventDefault(); toast('Images can’t be pasted here — paste them into the notes'); } return; }
    e.preventDefault();
    const ed = state.editing, after = ed || selIds().pop() || state.order[state.order.length - 1], file = items[0].getAsFile(); if (ed) stopEdit();
    const eb = ed && state.blocks.get(ed), nx = ed && state.blocks.get(state.order[state.order.indexOf(ed) + 1]); let to = nx && nx.type === 'p' && !(nx.text || '').trim() ? nx.id : null;
    const b = oneStep('paste', () => { const b = insertAfter(after, 'image', { img: { w: 75 } }, false); if (eb && eb.type === 'p' && !(eb.text || '').trim()) dropBlock(ed); if (ed && !to) to = insertAfter(b.id, 'p', {}, false).id; return b; });
    if (to) startEdit(to); putImage(b.id, file); return; // typing goes on under the picture
  }
  const inField = e.target.closest && e.target.closest('textarea,input');
  if (window.__pastePend) { clearTimeout(window.__pastePend); window.__pastePend = 0; }
  if (e.target.id === 'pasteCatcher') { setTimeout(() => e.target.blur(), 0); const cbs = clipBlocks(e.clipboardData); e.preventDefault(); if (cbs) pasteBlocks(selIds().pop(), cbs); return; }
  if (!inField && !(e.target.closest && e.target.closest('.rt'))) { const cbs = clipBlocks(e.clipboardData); const t = e.clipboardData && e.clipboardData.getData('text/plain'); if (cbs || (state.clip && !t)) { e.preventDefault(); pasteBlocks(selIds().pop(), cbs || state.clip.blocks); } }
});
// one line of LaTeX without its dollars ("\hat\theta = \frac{1}{n}"): a formula, as long as it reads as one and holds no sentence
function rawTex(t) {
  t = t.trim(); if (/[\n$`]|https?:/.test(t) || !/\\[A-Za-z]{2,}/.test(t) || /\\[\[(]/.test(t)) return ''; const words = t.replace(/\\(?:text\w*|mbox|operatorname\*?|mathrm|begin|end)\{[^{}]*\}/g, ' ').replace(/\\[A-Za-z]+/g, ' ').match(/[A-Za-z]{2,}/g) || [];
  return words.every(w => F.known(w) || /^[A-Z]{2}$/.test(w)) && !readFormula(t).err && mmlOf(t) ? '$' + t + '$' : '';
}
// pasted text: \( … \) → $…$; \[ … \], $$ … $$ and \begin{align} … \end{align} on their own lines → displayed $ … $; in a sentence → inline
function pasteDelims(pt) {
  const own = (s, off, x) => /(^|\n)[ \t]*$/.test(s.slice(0, off)) && /^[ \t]*(\n|$)/.test(s.slice(off + x.length)), one = a => a.trim().replace(/\s*\n\s*/g, ' '), put = (a, disp) => disp ? '$ ' + one(a) + ' $' : '$' + one(a) + '$';
  let v = String(pt || '').replace(/(^|\n)([ \t]*)\\begin\{(equation|align|gather|multline|eqnarray)(\*?)\}([\s\S]+?)\\end\{\3\4\}(?=[ \t]*(?:\n|$))/g, (x, p, ind, env, st, a, off, s) => (s.slice(0, off).match(/\$/g) || []).length % 2 ? x : p + put(/^(align|eqnarray)$/.test(env) ? '\\begin{aligned}' + a + '\\end{aligned}' : /^(gather|multline)$/.test(env) ? '\\begin{gathered}' + a + '\\end{gathered}' : a.replace(/\\label\{[^}]*\}/g, ''), true))
    .replace(/\$\$((?:(?!\n\s*\n)[^$])+?)\$\$/g, (x, a, off, s) => a.includes('\n') ? put(a, own(s, off, x)) : x)
    .replace(/\\\[([\s\S]+?)\\\]/g, (x, a, off, s) => put(a, own(s, off, x))).replace(/\\\(([\s\S]+?)\\\)/g, (x, a) => put(a));
  return v.split('\n').map(l => /^\s*\$\$[^$]+\$\$\s*$/.test(l) ? l : l.replace(/\$\$([^$\n]+)\$\$/g, (x, a) => '$' + a.trim() + '$')).join('\n');
}
// "Figure 1", "Theorem 3" … in text pasted from elsewhere are that source's numbering: don't turn them into links to these notes
function noAutoLink(rt, txt) {
  const id = state.editing; if (!rt || !id || !txt) return; const set = (state.noLink = state.noLink || {})[id] = (state.noLink[id] || new Set()); let m;
  const re = /(theorem|thm|definition|defn|def|proposition|prop|lemma|lem|corollary|cor|example|ex|exercise|conjecture|figure|fig)\.?\s?(\d+)\b/gi; while ((m = re.exec(txt))) set.add(((REFWORDS[m[1].toLowerCase()] || m[1]) + ' ' + m[2]).toLowerCase());
  const r2 = /(?:eq\.?|eqn\.?|equation)\s?\((\d+)\)/gi; while ((m = r2.exec(txt))) set.add('(' + m[1] + ')');
}
// text with ``` fences or # headings pasted while typing: the words go in here, each fenced piece or heading becomes a block of its own after this one
function pasteFenced(rt, text) {
  const id = state.editing; const b = id && state.blocks.get(id); const el = id && $('b-' + id);
  if (!b || !el || !el.contains(rt) || rt.dataset.single || b.type === 'code') return false;
  const re = b.type === 'p' ? /^```([\w+#.-]*)[ \t]*\n([\s\S]*?)\n?```[ \t]*$|^(#{1,3})[ \t]+(\S.*?)[ \t]*#*$/gm : /^```([\w+#.-]*)[ \t]*\n([\s\S]*?)\n?```[ \t]*$/gm; const parts = []; let i = 0, m;
  while ((m = re.exec(text))) { parts.push({ t: text.slice(i, m.index) }); parts.push(m[3] ? { h: m[3].length, title: m[4] } : { code: m[2], lang: m[1] }); i = re.lastIndex; }
  if (!parts.length) return false; parts.push({ t: text.slice(i) });
  const first = parts.shift().t.replace(/\s+$/, ''); if (first) RT.insert(rt, first);
  const specs = parts.map(p => p.code != null ? { type: 'code', text: p.code, lang: (p.lang || 'text').toLowerCase() } : p.h ? { type: 'h' + p.h, text: p.title.replace(/^\*+|\*+$/g, '') } : p.t.trim() ? { type: 'p', text: p.t.trim() } : null).filter(Boolean);
  const empty = !first && b.type === 'p' && !RT.clipNorm(RT.ser(rt));
  stopEdit(); const all = oneStep('paste', () => { const made = insertBlocksAfter(id, specs, 'paste'); if (empty) dropBlock(id); return made; }); setSel(all); editLast(all);
  return true;
}
// typing goes on at the end of what was pasted
function editLast(ids) { const b = state.blocks.get(ids[ids.length - 1]); if (b && /^(p|h[123]|box|math|code|table)$/.test(b.type)) startEdit(b.id, b.type === 'table' ? { field: (b.rows || [1]).length - 1 + ',0' } : {}); }
// copied blocks pasted while typing in a block: an empty block is replaced by them, otherwise they go right after it; a single paragraph pastes inline
function pasteBlocksInto(d, bs) {
  const id = state.editing; const b = id && state.blocks.get(id); bs = bs || (state.clip && state.clip.blocks); if (!b || !bs || !bs.length) return false;
  if (bs.length === 1 && bs[0].type === 'p') { RT.insert(d, String(bs[0].text || '').replace(/\s+$/, '')); return true; } // one text block pastes inline, into this block
  const empty = !RT.clipNorm(RT.ser(d)) && b.type === 'p';
  stopEdit(); oneStep('paste', () => { pasteBlocks(id, bs); if (empty) { const keep = selIds(); dropBlock(id); setSel(keep); } }); editLast(selIds());
  return true;
}

window.addEventListener('resize', () => setTimeout(() => { const c = document.querySelector('.msrc.float .mcard'); if (c) underFormula(c.parentNode.firstChild, c, c.parentNode.classList.contains('disp')); }, 80)); // (after the page has been fitted again)

// ---------------------------------------------------------------- symbol palette
// what goes in is what you would type inside a formula, so the palette also teaches the short forms. ‸ = where the caret goes in a template
// the symbols palette. One tab for each kind; six to a row, and each row is one family. [ how it is drawn, what goes in (‸ = the caret), what it is called, the quickest way to type it when that is not how it is drawn ]
// Keep a tab to three rows: everything else is a word away in the search (js/mathwords.js has the names)
// the quickest way to type a Greek letter: ;a for α
const key = (name) => { const k = Object.keys(K.GREEK).find(x => K.NAMES[name] === K.GREEK[x]); return k ? ';' + k : name; };
const PAL = {
  Statistics: ['bar(x)', [
    ['bar(x)', 'bar(‸)', 'mean', 'xbar'], ['hat(theta)', 'hat(‸)', 'hat, estimate', ';qhat'], ['mu', 'mu', 'mu', ';m'], ['sigma^2', 'sigma^2', 'variance', ';s^2'], ['s^2', 's^2', 'sample variance'], ['binom(n, k)', 'binom(‸, )', 'choose', 'binom(n,k)'],
    ['EE', 'E[‸]', 'expected value', 'E[X]'], ['Var', 'Var(‸)', 'variance of', 'Var(X)'], ['Cov', 'Cov(‸, )', 'covariance', 'Cov(X,Y)'], ['Corr', 'Corr(‸, )', 'correlation', 'Corr(X,Y)'], ['P', 'P(‸)', 'probability', 'P(A)'], ['A | B', 'P(‸ | )', 'given', 'P(A|B)'],
    ['~', '~ ', 'distributed as'], ['iid', 'iid ', 'iid'], ['indep', 'indep ', 'independent'], ['->^d', '->^d ', 'converges in distribution'], ['->^P', '->^P ', 'converges in probability'], ['->^as', '->^as ', 'converges almost surely']]],
  Distributions: ['cal(N)', [
    ['N', 'N(‸, )', 'normal', 'N(0,1)'], ['Unif', 'Unif(‸, )', 'uniform'], ['Expo', 'Expo(‸)', 'exponential'], ['"Gamma"', '"Gamma"(‸, )', 'gamma'], ['Beta', 'Beta(‸, )', 'beta'], ['chi^2_k', 'chi^2_(‸)', 'chi squared', ';c^2_k'],
    ['Bern', 'Bern(‸)', 'bernoulli'], ['Bin', 'Bin(‸, )', 'binomial'], ['Geom', 'Geom(‸)', 'geometric'], ['Pois', 'Pois(‸)', 'poisson'], ['t_n', 't_(‸)', 't distribution'], ['z_alpha', 'z_(‸)', 'z value', 'z_;a'],
    ['f_X', 'f_X(‸)', 'density'], ['F_X', 'F_X(‸)', 'distribution function'], ['Phi', 'Phi(‸)', 'normal distribution function', ';F'], ['I_A', 'I(‸)', 'indicator']]],
  Relations: ['<=', [
    ['<=', '<= ', 'less than or equal'], ['>=', '>= ', 'greater than or equal'], ['!=', '!= ', 'not equal'], ['~~', '~~ ', 'approximately'], ['equiv', 'equiv ', 'equivalent'], ['prop', 'prop ', 'proportional to'],
    ['->', '-> ', 'goes to'], ['=>', '=> ', 'implies'], ['<=>', '<=> ', 'if and only if'], ['|->', '|-> ', 'maps to'], ['<<', '<< ', 'much less than'], [':=', ':= ', 'defined as']]],
  Operations: ['sum', [
    ['sum', 'sum_(‸)^() ', 'sum'], ['prod', 'prod_(‸)^() ', 'product'], ['a/b', '(‸)/()', 'fraction', 'a/b'], ['x^a', '^(‸)', 'power'], ['x_i', '_(‸)', 'index'], ['sqrt(x)', 'sqrt(‸)', 'square root', 'sqrt x'],
    ['abs(x)', 'abs(‸)', 'absolute value', '|x|'], ['norm(x)', 'norm(‸)', 'norm', 'norm x'], ['floor(x)', 'floor(‸)', 'floor'], ['+-', '+- ', 'plus or minus'], ['times', 'times ', 'times'], ['dot', 'dot ', 'dot'],
    ['max', 'max_(‸) ', 'maximum'], ['min', 'min_(‸) ', 'minimum'], ['argmax', 'argmax_(‸) ', 'argmax'], ['argmin', 'argmin_(‸) ', 'argmin'], ['log', 'log(‸)', 'log'], ['exp', 'exp(‸)', 'exponential']]],
  Calculus: ['int', [
    ['int_a^b', 'int_(‸)^() ', 'integral'], ['lim', 'lim_(‸ -> oo) ', 'limit'], ['oo', 'oo', 'infinity'], ['dy/dx', '(d‸)/(dx)', 'derivative'], ['(partial f)/(partial x)', '(partial ‸)/(partial )', 'partial derivative', 'partial f/partial x'], ['nabla', 'nabla ', 'gradient', 'grad']]],
  Sets: ['in', [
    ['in', 'in ', 'in'], ['notin', 'notin ', 'not in'], ['subseteq', 'subseteq ', 'subset'], ['union', 'union ', 'union'], ['inter', 'inter ', 'intersection'], ['setminus', 'setminus ', 'without'],
    ['forall', 'forall ', 'for all'], ['exists', 'exists ', 'there exists'], ['emptyset', 'emptyset', 'empty set'], ['A^c', '^c', 'complement'], ['bigunion', 'bigunion_(‸)^() ', 'union of many'], ['biginter', 'biginter_(‸)^() ', 'intersection of many'],
    ['RR', 'RR', 'real numbers'], ['NN', 'NN', 'natural numbers'], ['ZZ', 'ZZ', 'integers'], ['QQ', 'QQ', 'rationals'], ['cal(F)', 'cal(‸)', 'script letter', 'cal F'], ['Omega', 'Omega', 'sample space', ';O']]],
  Matrices: ['[[a, b], [c, d]]', [
    ['[[a, b], [c, d]]', '[[‸, ], [, ]]', 'matrix', 'mat22␣'], ['[[a], [b]]', '[[‸], []]', 'column', 'mat21␣'], ['A^T', '^T', 'transpose'], ['A^(-1)', '^(-1)', 'inverse', 'A^-1'], ['vec(v)', 'vec(‸)', 'vector', 'vec v'], ['perp', 'perp ', 'perpendicular'],
    ['det', 'det(‸)', 'determinant'], ['tr', 'tr(‸)', 'trace'], ['rank', 'rank(‸)', 'rank'], ['\\langle x, y \\rangle', '\\langle ‸, \\rangle', 'inner product'], ['otimes', 'otimes ', 'tensor product'], ['I_n', 'I_n', 'identity']]],
  Greek: ['alpha', 'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi pi rho sigma tau phi chi psi omega Gamma Delta Theta Lambda Sigma Phi Psi Omega'.split(' ').map(g => [g, g, g, key(g)])]
};
// the ⚡ tab: every quick form there is, [ what you type, what comes of it ]. A new one in shortForm() or mathkeys.js gets a line here (tests/typing.test.js types them all)
const QUICK = [['xsq', 'x^2'], ['xcb', 'x^3'], ['Ainvs', 'A^(-1)'], ['x1', 'x_1'], ['3rt', 'sqrt(3)'], ['(a+b)rt', 'sqrt(a+b)'], ['xbar', 'bar(x)'], ['xhat', 'hat(x)'], ['xtilde', 'tilde(x)'], [';a', 'alpha'], [';qhat', 'hat(theta)'], ['->^d', '->^d'],
  ['//', '\\frac{\\square}{\\square}'], ['x//', '\\frac{x}{\\square}'], ['mat22␣', '\\left[\\begin{smallmatrix}\\square&\\square\\\\\\square&\\square\\end{smallmatrix}\\right]'], ['pmat22␣', '\\left(\\begin{smallmatrix}\\square&\\square\\\\\\square&\\square\\end{smallmatrix}\\right)']];
// the caret stays in the note while the palette is open: letters go to the search, arrows choose, Enter puts the symbol in, Esc closes
function openPalette() {
  closePops();
  const p = document.createElement('div'), YOURS = 'Your own', FAST = 'Shortcuts', tabs = Object.keys(PAL).concat(FAST, YOURS); p.className = 'pop pal';
  let cur = lsGet('nb.palTab'), q = '', at = -1, items = []; if (!tabs.includes(cur)) cur = tabs[0];
  const here = RT.is(state.field) && document.activeElement === state.field && !RT.curSrc() ? RT.selOff(state.field)[0] : null;
  const draw = (t) => km(F.toTex(t).tex, false), $p = (s) => p.querySelector(s), srch = () => $p('.psearch');
  const found = () => { const lq = q.toLowerCase(), out = [], seen = new Set(), put = it => { const k = it[1].replace(/[\s\u2038]/g, ''); if (!seen.has(k)) { seen.add(k); out.push(it); } }, all = Object.values(PAL).flatMap(t => t[1]);
    all.forEach(it => { if (it[2] === lq) put(it); }); window.MathWords.find(q).forEach(r => { const it = all.find(x => x[1].trim() === r.ins.trim()); put([it ? it[0] : r.ins.replace(K.CARET, 'x').replace(/\(\)/g, '(y)'), r.ins, r.says.find(x => x.startsWith(lq)) || r.name]); });
    all.forEach(it => { if (it[2].split(' ').some(w => w.startsWith(lq)) || it[0].toLowerCase().startsWith(lq)) put(it); }); return out.slice(0, 6); };
  const yours = () => { const m = mine(); return '<div class="mykeys">' + Object.keys(m).sort().map(k => '<div class="row"><b>' + esc(k) + '</b><span>' + draw(m[k]) + '</span><button type="button" class="ib" data-rmkey="' + esc(k) + '" aria-label="Remove ' + esc(k) + '">✕</button></div>').join('') + '<form><input name="k" placeholder="xn" aria-label="Short name" maxlength="12" autocapitalize="off" autocomplete="off"><input name="v" placeholder="\\bar{X}_n" aria-label="Formula" autocapitalize="off" autocomplete="off"><button class="btn go">Add</button></form><label title="In a sentence, x_i or n >= 30 becomes math when you type the space after it. Backspace undoes it."><input type="checkbox" data-automath' + (autoMathOn() ? ' checked' : '') + '><span>Turn <code>x_i</code> into ' + draw('x_i') + ' as I type</span></label></div>'; };
  const typed = (it) => it[3] || it[0]; // (shown at the bottom for the symbol pointed at, and tested: tests/typing.test.js types every one)
  const say = (k) => { const it = items[k], el = $p('.palsay'); el.innerHTML = q ? '' : it ? esc(it[2]) + ' <kbd>' + esc(typed(it)) + '</kbd>' : cur; el.hidden = !!q; };
  const pick = (k) => { at = k; p.querySelectorAll('[data-k]').forEach((b, i) => { b.setAttribute('aria-selected', i === k); if (i === k) b.scrollIntoView({ block: 'nearest' }); }); say(k); };
  const paint = () => {
    const g = $p('.grid'), own = !q && cur === YOURS, fast = !q && cur === FAST; items = own || fast ? [] : q ? found() : PAL[cur][1]; at = -1; g.className = 'grid' + (q ? ' hits' : own ? ' own' : fast ? ' fast' : cur === 'Greek' ? ' small' : '');
    g.innerHTML = own ? yours() : fast ? QUICK.map(([t, x]) => '<div><kbd>' + esc(t) + '</kbd>' + draw(x) + '</div>').join('') + '<div><kbd>mk␣</kbd><kbd>$…$</kbd></div><div><kbd>dm␣</kbd><kbd>$$…$$</kbd></div><div><kbd>⌫</kbd><span>' + draw('x_1') + ' → x1</span></div>' : items.map((it, k) => '<button data-k="' + k + '" data-type="' + esc(typed(it)) + '" role="option" aria-label="' + esc(it[2]) + '"><span class="g">' + draw(it[0]) + '</span>' + (q ? '<span class="w">' + esc(it[2]) + '</span><kbd>' + esc(typed(it)) + '</kbd>' : '') + '</button>').join('') || '<span class="none">–</span>';
    if (!q) g.querySelectorAll('.g').forEach(x => { const b = x.parentElement.getBoundingClientRect(), r = x.getBoundingClientRect(), f = Math.min(1, (b.width - 6) / r.width, (b.height - 4) / r.height); if (f < 1) x.style.fontSize = (14.5 * f).toFixed(1) + 'px'; });
    p.querySelectorAll('[data-t]').forEach(x => x.setAttribute('aria-selected', !q && x.dataset.t === cur)); pick(q && items.length ? 0 : -1);
  };
  const find = (v) => { q = v.trim(); if (srch().value !== v) srch().value = v; paint(); };
  const insert = (it) => {
    const fld = state.field && document.body.contains(state.field) ? state.field : null; if (!fld) { toast('Click into a block first'); return; } const ins = it[1], away = p.contains(document.activeElement); p.remove();
    if (RT.is(fld)) { if (away && here != null) { fld.focus({ preventScroll: true }); RT.setSel(fld, here); } RT.insertMath(fld, ins, /\s$|‸|^[\^_]/.test(ins)); return; }
    const v = fld.value, before = v.slice(0, fld.selectionStart), raw = fld.dataset.eq || fld.closest('.codeb') || (before.match(/(^|[^\\])\$/g) || []).length % 2, t = raw ? (/[A-Za-z0-9)\]]$/.test(before) && /^[A-Za-z]/.test(ins) ? ' ' : '') + ins : '$' + ins.trim() + '$', c = t.indexOf('‸');
    typeText(fld, t.replace('‸', '')); const o = before.length + (c >= 0 ? c : t.length); fld.setSelectionRange(o, o);
  };
  p.innerHTML = '<input class="psearch" type="search" placeholder="Search" aria-label="Search symbols by name" autocomplete="off" autocapitalize="off" spellcheck="false"><div class="ptabs" role="tablist">' + tabs.map(t => '<button role="tab" data-t="' + t + '" title="' + t + '" aria-label="' + t + '">' + (PAL[t] ? draw(PAL[t][0]) : t === FAST ? '⚡\uFE0E' : '★') + '</button>').join('') + '</div><div class="grid" role="listbox" aria-label="Symbols"></div><div class="palsay"></div>';
  document.body.appendChild(p); paint(); placePop(p, popRect(state.field && state.field.isConnected && state.field.dataset.eq ? state.field.closest('.eqcard') : null));
  const key = e => {
    if (!p.isConnected) return document.removeEventListener('keydown', key, true); const inp = p.contains(e.target) && e.target !== srch(), k = e.key; if (e.isComposing) return;
    if (k === 'Escape') { if (q) find(''); else p.remove(); } else if (inp && e.target.tagName === 'INPUT') return;
    else if (e.metaKey || e.ctrlKey || e.altKey) { if (/^[a-z;]$/i.test(k) && e.target !== srch()) p.remove(); return; }
    else if (k === 'Enter') { const it = items[at]; if (it) insert(it); else if (inp) return; }
    else if (/^Arrow/.test(k) && items.length) { const n = q ? 1 : cur === 'Greek' ? 8 : 6, d = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: n, ArrowUp: -n }[k]; if (q && /Left|Right/.test(k) && e.target === srch()) return; pick(at < 0 ? 0 : Math.max(0, Math.min(items.length - 1, at + d))); }
    else if (k === 'Tab' && !inp) { const i = tabs.indexOf(cur) + (e.shiftKey ? -1 : 1); cur = tabs[(i + tabs.length) % tabs.length]; lsSet('nb.palTab', cur); find(''); }
    else if (e.target === srch() || (inp && k === ' ')) return;
    else if (k === 'Backspace') { if (!q) { p.remove(); return; } find(srch().value.slice(0, -1)); }
    else if (k.length === 1) find(srch().value + k); else return;
    e.preventDefault(); e.stopImmediatePropagation();
  };
  document.addEventListener('keydown', key, true);
  srch().addEventListener('input', () => find(srch().value));
  p.addEventListener('pointermove', e => { const b = q && e.target.closest('[data-k]'); if (b && +b.dataset.k !== at) pick(+b.dataset.k); });
  p.addEventListener('pointerover', e => { const b = e.target.closest('[data-k]'), t = e.target.closest('[data-t]'); if (t && !q) $p('.palsay').textContent = t.dataset.t; else if (!q) say(b ? +b.dataset.k : at); });
  p.addEventListener('mousedown', e => { if (!e.target.closest('.mykeys input') && !(e.target === srch() && (!state.field || matchMedia('(pointer:coarse)').matches))) e.preventDefault(); }); // (the caret stays where it is; on a touch screen the search needs the focus for its keyboard)
  p.addEventListener('submit', e => { e.preventDefault(); const k = e.target.k.value.trim().replace(/^;/, ''), v = bareTex(e.target.v.value).replace(/^\$+|\$+$/g, '').trim(); if (!/^[A-Za-z][A-Za-z0-9]*$/.test(k)) { toast('A short name is letters and digits, such as xn'); return; } if (!v) return; lsSet('nb.mathkeys', JSON.stringify(Object.assign({}, mine(), { [k]: v }))); paint(); $p('.mykeys input').focus(); });
  p.addEventListener('change', e => { if (e.target.matches('[data-automath]')) { lsSet('nb.automath', e.target.checked ? 'on' : 'off'); RT.tip(null); } });
  p.addEventListener('click', e => {
    const rm = e.target.closest('[data-rmkey]'); if (rm) { const m = Object.assign({}, mine()); delete m[rm.dataset.rmkey]; lsSet('nb.mathkeys', JSON.stringify(m)); paint(); return; }
    const t = e.target.closest('[data-t]'); if (t) { cur = t.dataset.t; lsSet('nb.palTab', cur); find(''); return; }
    const b = e.target.closest('[data-k]'); if (b) insert(items[+b.dataset.k]);
  });
  setTimeout(() => document.addEventListener('mousedown', function off(ev) { if (!p.contains(ev.target)) { p.remove(); document.removeEventListener('mousedown', off); } }), 0);
  if (!state.field) srch().focus();
}

return { eqView, eqEditor, eqRefresh, mathBlockTex, eqRows, textToEq, eqToText, eqSrcOf, eqStore, texParts, texPieces, partialTex, autoLink, RT, autoMathOn, bareTex, formulaSrc, showMath, markMath, CLIP_SRC, richSelText, viewSelCopy, kmacPlain, openPalette, caretAt };
};
