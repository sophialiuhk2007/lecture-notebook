/* Lecture Notebook: typing math fast. What a key press turns into while a formula is open.
   expand(before, after, mine)    what was just typed (the last character of before) → { del, ins, cut, at } or null: delete del characters before the
                                  caret and cut after it, put ins there with the caret at place `at` of it.   ;a → α   // → ( )/( )   ( → ( )   mat23␣ → a 2 × 3 matrix
   next(text, caret)              Tab: the next empty place of a template, or just after the bracket or quote around the caret; -1 when there is neither
   complete(before, after, opts)  names that start with the word being typed, your own short names, and formulas this note already has
   wrap(key, part)                a key typed over a selected part keeps the part: / → a fraction, ^ a power, _ an index, ( [ { brackets
   sentence(line)                 ";a " typed in an ordinary sentence → { from, to, src }
   Pure functions, no DOM: window.MathKeys (browser) or module.exports (node). ‸ marks where the caret goes. */
(function (root) {
'use strict';
const W = root.MathWords || (typeof require === 'function' ? require('./mathwords.js') : null);
const F = root.Formula || (typeof require === 'function' ? require('./formula.js') : null);
const CARET = '\u2038';
const GREEK = { a: 'α', b: 'β', g: 'γ', G: 'Γ', d: 'δ', D: 'Δ', e: 'ε', z: 'ζ', h: 'η', q: 'θ', Q: 'Θ', i: 'ι', k: 'κ', l: 'λ', L: 'Λ', m: 'μ', n: 'ν', x: 'ξ', X: 'Ξ', p: 'π', P: 'Π', r: 'ρ', s: 'σ', S: 'Σ', t: 'τ', u: 'υ', f: 'φ', F: 'Φ', c: 'χ', y: 'ψ', Y: 'Ψ', w: 'ω', W: 'Ω', o: 'ω', O: 'Ω' };
const NAMES = { alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', zeta: 'ζ', eta: 'η', theta: 'θ', iota: 'ι', kappa: 'κ', lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ', pi: 'π', rho: 'ρ', sigma: 'σ', tau: 'τ', upsilon: 'υ', phi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω', Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Pi: 'Π', Sigma: 'Σ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω' };
const PAIR = { '(': ')', '[': ']', '{': '}' }, SHUT = ')]}';

// ---- where the caret is: inside "…" or \text{…}, words are words
function inWords(b) { if ((b.replace(/\\"/g, '').match(/"/g) || []).length % 2) return true; const m = /\\(?:text\w*|mbox|operatorname\*?|begin|end|label|tag|color)\{[^{}]*$/.exec(b); return !!m; }
function depth(b) { let d = 0; for (let i = 0; i < b.length; i++) { const c = b[i]; if (c === '\\') { i++; continue; } if (PAIR[c]) d++; else if (SHUT.includes(c)) d--; } return d; }
const put = (del, tpl, cut) => { const at = tpl.indexOf(CARET); return { del, ins: tpl.replace(CARET, ''), cut: cut || 0, at: at < 0 ? tpl.length : at }; };

function matrix(kind, r, c) { const row = (first) => Array.from({ length: c }, (_, i) => first && !i ? CARET : '').join(', '); const rows = Array.from({ length: r }, (_, i) => row(!i));
  return kind === 'pmat' ? 'mat(' + rows.join('; ') + ')' : '[[' + rows.join('], [') + ']]'; }

function expand(before, after, mine) {
  const c = before.slice(-1), b = before.slice(0, -1); after = after || ''; let m; if (!c || c === '"') return null;
  if ((c === '}' || !inWords(b)) && SHUT.includes(c) && !/\\$|\\(?:left|right|middle|[bB]igg?[lrm]?)$/.test(b) && (after[0] === c || (c !== '}' && /[)\]]/.test(after[0] || ''))) && depth(before) + depth(after) < 0) return put(0, '', 1); // the bracket is already there: step over it ( (a, b] too; the } of \text{…} as well )
  if (inWords(b)) return null;
  // ;a → α. Not in f(x;t), where the semicolon is one
  if (/[A-Za-z]/.test(c) && /;$/.test(b) && GREEK[c] && !(/[A-Za-z0-9)\]}α-ωΑ-Ω];$/.test(b) && depth(b) > 0)) return put(2, GREEK[c]);
  if ((m = before.match(/([α-ωΑ-Ω])(hat|bar|tilde)$/))) return put(m[0].length, m[2] + '(' + m[1] + ')'); // θhat
  // (a + b)rt → sqrt(a + b)
  if (c === 't' && /\)r$/.test(b)) { let d = 0, i = b.length - 2; for (; i >= 0; i--) { if (b[i] === ')') d++; else if (b[i] === '(' && !--d) break; } if (i >= 0 && !/[A-Za-z0-9_^}\])]$/.test(b.slice(0, i))) return put(b.length + 1 - i, 'sqrt' + b.slice(i, -1)); }
  if (c === '/' && /\/$/.test(b)) { const t = b.slice(0, -1); if (/[:/\\]$/.test(t)) return null; return /[A-Za-z0-9)\]}α-ωΑ-Ω'!]$/.test(t) ? put(1, '(' + CARET + ')') : put(2, '(' + CARET + ')/()'); }
  if (c === ' ') {
    if ((m = b.match(/(?:^|[^A-Za-z\\])((p?mat)([1-9])(?:x?([1-9]))?)$/))) return put(m[1].length + 1, matrix(m[2], +m[3], +(m[4] || (m[3] === '1' ? 1 : m[3]))));
    if (mine && (m = b.match(/(?:^|[^A-Za-z0-9\\])([A-Za-z][A-Za-z0-9]*)$/)) && Object.prototype.hasOwnProperty.call(mine, m[1])) return put(m[1].length + 1, mine[m[1]]);
    return null; }
  if (PAIR[c]) { if (/\\$/.test(b) || /\\(?:left|right|middle|[bB]igg?[lrm]?)$/.test(b)) return null; return !after || /^[\s)\]},;:=<>+*\/^_|$-]/.test(after) ? put(0, CARET + PAIR[c]) : null; }
  return null;
}
const loose = (x) => { let d = 0; for (const c of x.replace(/^[-−]/, '~')) { if ('([{'.includes(c)) d++; else if (')]}'.includes(c)) d--; else if (!d && /[\s+*/=<>~-]/.test(c)) return true; } return false; };
function wrap(key, part) {
  const x = part.trim(); if (!x || !/^[/^_([{]$/.test(key)) return null; let d = 0; for (const c of x) { if ('([{'.includes(c)) d++; else if (')]}'.includes(c) && --d < 0) return null; } if (d) return null; // (half a bracket)
  const g = loose(x) ? '(' + x + ')' : x, ins = key === '/' ? '(' + x + ')/(' + CARET + ')' : PAIR[key] ? key + x + PAIR[key] + CARET : g + key + '(' + CARET + ')';
  return { ins: ins.replace(CARET, ''), at: ins.indexOf(CARET) };
}
// Backspace between ( and ): both go
const emptyPair = (before, after) => !!PAIR[before.slice(-1)] && after[0] === PAIR[before.slice(-1)] && !/\\.$/.test(before);

function next(text, caret) {
  if ((text.slice(0, caret).match(/"/g) || []).length % 2) { const q = text.indexOf('"', caret); return q >= 0 ? q + 1 : -1; }
  const open = (k) => { let i = k - 1; while (i >= 0 && text[i] === ' ') i--; let j = k; while (text[j] === ' ') j++; return /[([{,;]/.test(text[i] || '') && /[)\]},;]/.test(text[j] || '') && text[i - 1] !== '\\' && text[j - 1] !== '\\'; };
  let from = caret; if (open(caret)) while (text[from] === ' ') from++; // (standing in an empty place: on to the one after it)
  let end = text.indexOf('\n', caret); if (end < 0) end = text.length;
  for (let k = from + 1; k <= end; k++) if (open(k) && text[k] !== ' ') return k;
  let d = 0; for (let i = caret; i < end; i++) { const c = text[i]; if (PAIR[c]) d++; else if (SHUT.includes(c)) { if (!d) return c === ']' && text[i + 1] === ']' && /\[\s*\[/.test(text.slice(0, i)) ? i + 2 : i + 1; d--; } } // (out of a [[…]] matrix in one go)
  return -1;
}

// ---- names, and what they put in the formula
const T = W.LIST.map(r => ({ names: r.words, says: r.says, name: r.name, ins: r.ins })); // (js/mathwords.js: one list for this, the palette's search and misspelled names)
const L = '\\frac{‸}{} \\sqrt{‸} \\sum_{‸}^{} \\prod_{‸}^{} \\int_{‸}^{} \\lim_{‸} \\hat{‸} \\bar{‸} \\tilde{‸} \\vec{‸} \\overline{‸} \\underline{‸} \\widehat{‸} \\mathbb{‸} \\mathcal{‸} \\mathbf{‸} \\mathrm{‸} \\boldsymbol{‸} \\operatorname{‸} \\text{‸} \\binom{‸}{} \\overset{‸}{} \\underset{‸}{} \\underbrace{‸}_{} \\overbrace{‸}^{} \\xrightarrow{‸} \\left(‸\\right) \\left[‸\\right] \\begin{pmatrix}‸\\end{pmatrix} \\begin{cases}‸\\end{cases} \\alpha \\beta \\gamma \\delta \\epsilon \\varepsilon \\zeta \\eta \\theta \\iota \\kappa \\lambda \\mu \\nu \\xi \\pi \\rho \\sigma \\tau \\upsilon \\phi \\varphi \\chi \\psi \\omega \\Gamma \\Delta \\Theta \\Lambda \\Xi \\Pi \\Sigma \\Phi \\Psi \\Omega \\infty \\partial \\nabla \\cdot \\cdots \\dots \\times \\otimes \\oplus \\leq \\geq \\neq \\approx \\equiv \\propto \\sim \\subset \\subseteq \\supset \\cup \\cap \\bigcup \\bigcap \\setminus \\emptyset \\forall \\exists \\notin \\rightarrow \\Rightarrow \\Leftrightarrow \\mapsto \\langle \\rangle \\perp \\mid \\quad \\log \\exp \\max \\min \\sup \\inf \\det \\dim \\ker'.split(' ');

function complete(before, after, o) {
  o = o || {}; const out = [], seen = new Set(), add = (x) => { if (!seen.has(x.ins)) { seen.add(x.ins); out.push(x); } }; if (inWords(before)) return out; let m; const mine = o.mine || {};
  if (/[A-Za-z0-9]/.test((after || '')[0] || '')) return out; // in the middle of a word
  if ((m = before.match(/\\([A-Za-z]+)$/))) { const w = m[0]; for (const t of L) if (t.startsWith(w) && t.replace(/[{(\[_^‸].*$/, '') !== w && (w.length > 2)) add({ ins: t, del: w.length, name: t.replace(/[{(_^‸].*$/, ''), show: t }); return out.slice(0, 5); }
  if ((m = before.match(/(?:^|[^A-Za-z0-9\\])([A-Za-z][A-Za-z0-9]*)$/))) for (const k of Object.keys(mine)) if (m[1].length > 1 && k.startsWith(m[1])) add({ ins: mine[k], del: m[1].length, name: k, show: mine[k], mine: 1 });
  let many = 0; for (const k of [3, 2]) { const ph = !many && before.match(new RegExp('(?:^|[^A-Za-z\\\\])((?:[A-Za-z]+ ){' + (k - 1) + '}[A-Za-z]+)$')), q = ph && ph[1].toLowerCase(); if (q && !W.read(before, { known: F.known })) for (const r of W.LIST) { const x = r.says.find(x => x.startsWith(q)); if (x) { many = 1; add({ ins: r.ins, del: q.length, name: x, show: r.ins }); } } } // less tha…
  if ((m = before.match(/(?:^|[^A-Za-z\\])([A-Za-z]{3,})$/))) { const w = m[1], lw = w.toLowerCase(), n = w.length, whole = F.known(w), read = !!W.read(before, { known: F.known });
    if (!whole) for (const k in NAMES) if (k.startsWith(w)) add({ ins: NAMES[k], del: n, name: k, show: k });
    if (!many) for (const first of [1, 0]) for (const t of T) { const hit = t.names.findIndex(x => x.startsWith(lw)); if (hit < 0 || (first ? hit > 0 : hit === 0) || (whole && !t.names.includes(lw)) || (read && t.names.includes(lw)) || (/\S\s+$/.test(before.slice(0, -n)) && /^(over|given|from|for|and|that|the|with|there|all|not|both|then|some|any)$/.test(lw)) || (w !== lw && whole)) continue; add({ ins: t.ins, del: n, name: t.says.find(x => x.split(' ').some(y => y.startsWith(lw))) || t.name, show: t.ins }); }
    if (!out.length && !whole && !read && n >= 4) for (const t of W.find(w).slice(0, 3)) add({ ins: t.ins, del: n, name: t.name, show: t.ins }); } // lamda
  { const h = F.suggest(before + ' '); if (h && !W.read(before, { known: F.known }) && h.to >= before.length && /\s/.test(before.slice(h.from).trim())) out.unshift({ ins: h.src, del: before.length - h.from, name: 'as a formula', show: h.src }); }
  const all = before.trim(); if (o.used && all.length > 2 && !(after || '').replace(/[)\]}\s]/g, '')) { let k = 0; for (const u of o.used) if (u.startsWith(all) && u.length > all.length + 2 && k < 2) { k++; add({ ins: u, del: before.length, cut: (after || '').length, name: 'used above', show: u, used: 1 }); } }
  return out.slice(0, 6);
}

// ";a " or ";xn " (one of your own) in an ordinary sentence
function sentence(line, mine) {
  const m = line.match(/(?:^|[\s(["“])(;([A-Za-z][A-Za-z0-9]*)([.,:!?)]?)) $/); if (!m) return null; const w = m[2], own = mine && Object.prototype.hasOwnProperty.call(mine, w), g = /^[A-Za-z](hat|bar)?$/.exec(w); let src = own ? mine[w].replace(CARET, '') : g && GREEK[w[0]] ? (g[1] ? g[1] + '(' + GREEK[w[0]] + ')' : GREEK[w[0]]) : '';
  if (!src) return null; const from = line.length - 1 - m[1].length; return { from, to: from + 1 + w.length, src };
}
root.MathKeys = { expand, wrap, emptyPair, next, complete, sentence, GREEK, NAMES, CARET };
if (typeof module !== 'undefined' && module.exports) module.exports = root.MathKeys;
})(typeof window !== 'undefined' ? window : globalThis);
