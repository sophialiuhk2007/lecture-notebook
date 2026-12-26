/* Lecture Notebook: formulas typed in a comment without $ … $.
   mark(text) puts $ … $ round the parts that can only be math: |X_n| <= c, P(X neq 0) = 0, a_n -> L, x \iff y.
   Only for showing: what was typed is never changed. Words stay words, code is left alone, and a piece the formula reader or KaTeX can't read is shown as typed.
   Pure function: window.LooseMath (browser) or module.exports (node). */
(function (root) {
'use strict';
const F = root.Formula || (typeof require === 'function' ? require('./formula.js') : null), FX = '\uE0A1';
const GREEK = new RegExp('^(?:' + F.GREEK + '|eps|epsilon|infty|infinity)$'), FN = /^(?:Var|Cov|Corr|Pr|log|ln|exp|sin|cos|tan|sqrt|max|min|sup|inf|limsup|liminf|det)$/;
const RELW = /^(?:geq|leq|neq)$/, KNOWN = /^(?:in|notin|given|cup|cap|union|inter|lim|sum|prod|int)$/, ACCENT = /^\\(?:vec|bar|hat|tilde|dot|mathbb|mathcal|mathbf|mathrm|operatorname|sqrt|overline)$/;
const CREL = /^\\(?:iff|implies|leq?|geq?|neq?|in|notin|to|sim|approx|equiv|subset|subseteq|supset|supseteq|Rightarrow|Leftrightarrow|rightarrow|propto|mid|perp)$/, COP = /^\\(?:cdot|times|cup|cap|pm|mp|setminus|circ|div)$/;
const TOK = /(\\[A-Za-z]+|\\[{}|,;])|([A-Za-z]+)|(\d+(?:\.\d+)?)|(<=>|<->|<=|>=|!=|=>|->|==+|:=|\+\+|--|\+=|-=|&&|\|\||[=<>≤≥≠≈∼→⇒⇔∈∉⊂⊆])|([-+*/−·×∪∩±])|(\s+)|([\s\S])/g;
const CODE = /;\s*$|\w\(\)|::|==|&&|\+\+|[+-]=|^\s*(?:#include|\/\/)|\w->\w+\(/;

function lex(s) { const T = []; s.replace(TOK, (m, cmd, word, num, rel, op, sp, ch, at) => { if (word && /^[A-Za-z]I$/.test(m) && s[at + 2] === '(') { T.push({ v: m[0], at, k: 'word' }, { v: 'I', at: at + 1, k: 'word' }); return m; } /* yI(X in A) is y times I( … ) */ T.push({ v: m, at, k: cmd ? 'cmd' : word ? 'word' : num ? 'num' : rel ? 'rel' : op ? 'op' : sp ? 'sp' : 'ch' }); return m; }); return T; }
function reader(T) {
  const v = i => T[i] ? T[i].v : '', k = i => T[i] ? T[i].k : '', sp = i => k(i) === 'sp' ? i + 1 : i;
  const CLOSE = { '(': ')', '[': ']', '{': '}' };
  let proof = 0; // signs seen that this is math and not prose
  // the bracket that closes the one at i
  function match(i) { const st = []; for (let j = i; j < T.length; j++) { if (CLOSE[v(j)]) st.push(CLOSE[v(j)]); else if (/^[)\]}]$/.test(v(j))) { if (st.pop() !== v(j)) return -1; if (!st.length) return j; } } return -1; }
  // what is inside the brackets of P( … ): formulas and words. Words come out quoted
  function inside(a, b) {
    let out = '', math = 0, words = [];
    const flush = () => { if (words.length) { out = out.replace(/\s+$/, '') + ' "' + (out.trim() ? ' ' : '') + words.join(' ') + ' " '; words = []; } };
    for (let i = a; i < b; i++) {
      const x = v(i);
      if (k(i) === 'sp') { if (!words.length) out += ' '; continue; }
      if (k(i) === 'word' && !(x.length === 1 || GREEK.test(x) || FN.test(x) || RELW.test(x) || KNOWN.test(x) || (/^[A-Z]{2,3}$/.test(x) && /^[([]$/.test(v(i + 1))))) { let w = x; while (/^[.'’-]$/.test(v(i + 1)) && (k(i + 2) === 'word' || v(i + 1) === '.')) { w += v(++i); if (k(i + 1) === 'word' && i + 1 < b) w += v(++i); } words.push(w); continue; }
      if (x === 'a' && k(i + 1) === 'sp' && k(i + 2) === 'word' && v(i + 2).length > 1 && !RELW.test(v(i + 2))) { words.push(x); continue; }
      flush(); if (/^(word|num|cmd)$/.test(k(i)) || x === '{') math++;
      if (x === '\\text' && v(i + 1) === '{') { const e = match(i + 1); if (e < 0 || e > b) return null; out += '" ' + T.slice(i + 2, e).map(t => t.v).join('').trim() + ' "'; i = e; continue; }
      if (x === '{' && !/[_^]\s*$|\\[A-Za-z]+$/.test(out)) { const e = match(i); if (e < 0 || e > b) return null; const q = set(i, e); if (q == null) return null; out += q; i = e; continue; }
      if (x === '{') { const e = match(i); if (e < 0 || e > b) return null; const q = inside(i + 1, e); if (!q) return null; out += '{' + q.s + '}'; i = e; continue; }
      out += /^[A-Z]{2,3}$/.test(x) ? x.split('').join(' ') : x === '∣' ? '|' : x;
    }
    flush(); return { s: out.replace(/\s+"\s*$/, '"'), math };
  }
  function set(i, e) { const q = inside(i + 1, e); return q && q.math ? '\\{' + q.s.replace(/^(\s*\(?[A-Za-z][\w,\s]*\)?)\s*[|:]\s*/, '$1 \\mid ') + '\\}' : null; }
  // one piece: a letter, a number, |x|, (x, y), P( … ), with what hangs on it (x_n^2). → { s, i } or null
  function atom(i, deep) {
    let s, x = v(i), call = false;
    if (k(i) === 'num') { s = x; i++; }
    else if (k(i) === 'word') {
      if (x === 'lim' && k(i + 1) === 'sp' && /^(sup|inf)$/.test(v(i + 2))) { s = 'lim' + v(i + 2); i += 3; }
      else if (x.length === 1 || GREEK.test(x) || FN.test(x)) { s = x; i++; call = true; } else return null;
      if (/^lim(sup|inf)$/.test(s)) { const n = atom(sp(i), deep); if (!n) return null; return { s: s + ' ' + n.s, i: n.i }; }
    } else if (k(i) === 'cmd') {
      if (CREL.test(x) || COP.test(x) || /^\\[^A-Za-z]/.test(x)) return null; s = x; i++; proof++; call = true;
      if (x === '\\text') { const e = v(i) === '{' ? match(i) : -1; if (e < 0) return null; s = '"' + T.slice(i + 1, e).map(t => t.v).join('') + '"'; i = e + 1; }
      else { while (v(i) === '{') { const e = match(i); if (e < 0) return null; s += T.slice(i, e + 1).map(t => t.v).join(''); i = e + 1; } if (ACCENT.test(x) && s === x) { const n = atom(sp(i), deep); if (!n) return null; return { s: s + ' ' + n.s, i: n.i }; } }
    } else if (x === '|') { const c = expr(sp(i + 1), true); if (!c || v(sp(c.i)) !== '|') return null; s = '|' + c.s + '|'; i = sp(c.i) + 1; proof++; }
    else if (x === '(') { const e = match(i); if (e < 0) return null; const c = list(i + 1, e); if (c == null) return null; s = '(' + c + ')'; i = e + 1; }
    else if (x === '{') { const e = match(i); if (e < 0 || list(i + 1, e) == null) return null; s = set(i, e); if (s == null) return null; i = e + 1; }
    else return null;
    for (;;) {
      x = v(i);
      if ((x === '_' || x === '^') && T[i + 1]) {
        if (v(i + 1) === '{') { const e = match(i + 1); if (e < 0) return null; s += x + T.slice(i + 1, e + 1).map(t => t.v).join(''); i = e + 1; }
        else { let j = i + 1, m = ''; if (/^[-+*]$/.test(v(j))) { m = v(j); j++; } if (m === '*' || (m && !/^(word|num|cmd)$/.test(k(j)))) { s += x + m; i = j; } else if (k(j) === 'num' || k(j) === 'cmd' || (k(j) === 'word' && (v(j).length <= 2 || GREEK.test(v(j))))) { s += x + '{' + m + v(j) + '}'; i = j + 1; } else return null; }
        proof++; continue;
      }
      if (/^['’]$/.test(x) && k(i + 1) !== 'word') { s += "'"; i++; continue; }
      if (call && (x === '(' || (x === '[' && /^(?:E|P|Var|Cov|\\\w+(?:\{\w+\})?)(?:[_^]|$)/.test(s)))) { const e = match(i), c = e < 0 ? null : inside(i + 1, e); if (!c || !c.math || !c.s.trim()) return null; s += x + c.s + v(e); i = e + 1; proof++; continue; }
      return { s, i };
    }
  }
  const list = (a, b) => { let s = '', i = sp(a); for (;;) { const c = expr(i, true); if (!c || c.i > b) return null; s += c.s; i = sp(c.i); if (i >= b) return s; if (v(i) !== ',') return null; s += ', '; i = sp(i + 1); } };
  const isRel = i => (k(i) === 'rel' && !/^(==+|\+\+|--|[+-]=|&&|\|\||:=)$/.test(v(i))) || (k(i) === 'cmd' && CREL.test(v(i))) || (k(i) === 'word' && RELW.test(v(i)));
  // pieces joined by signs. deep: inside brackets, where a space may also stand between two pieces
  function expr(i, deep) {
    let s = ''; if (/^[-−]$/.test(v(i))) { s = '-'; i++; }
    let a = atom(i, deep); if (!a) return null; s += a.s; i = a.i; let last = k(i - 1) === 'num' ? 'num' : '';
    for (;;) {
      const j = sp(i), p0 = proof; let n;
      if (isRel(j)) { n = expr1(sp(j + 1), deep); if (!n) { proof = p0; return { s, i }; } proof++; s += ' ' + v(j) + ' ' + n.s; last = k(n.i - 1); i = n.i; continue; }
      if ((k(j) === 'op' || (k(j) === 'cmd' && COP.test(v(j)))) && !(v(j) === '-' && j > i && k(j + 1) !== 'sp')) { n = atom(sp(j + 1), deep); if (!n) { proof = p0; return { s, i }; } s += ' ' + v(j) + ' ' + n.s; last = k(n.i - 1); i = n.i; continue; }
      if (j === i || deep || (last === 'num' && (v(j) === '(' || GREEK.test(v(j))))) { n = atom(j, deep); if (n) { s += ' ' + n.s; last = k(n.i - 1); i = n.i; continue; } proof = p0; }
      return { s, i };
    }
  }
  function expr1(i, deep) { let m = ''; if (/^[-−]$/.test(v(i))) { m = '-'; i++; } const a = atom(i, deep); return a && { s: m + a.s, i: a.i }; }
  return { run(i) { proof = 0; const r = expr(i, false); return r && proof && /[A-Za-z]/.test(r.s) ? r : null; } };
}
const ok = s => { const r = F.toTex(s); if (r.err || !r.tex) return false; if (!root.katex) return true; try { root.katex.renderToString(r.tex, { throwOnError: true, strict: false, macros: { '\\Var': 'Var', '\\Cov': 'Cov', '\\Corr': 'Corr', '\\indep': '\\perp', '\\iid': 'iid', '\\eqd': '=' } }); return true; } catch (e) { return false; } };
function piece(s) { // one line of plain text
  if (CODE.test(s) || !/[\\_^=<>≤≥≠∈|→(]|\b(?:neq|leq|geq)\b/.test(s)) return s;
  const T = lex(s), R = reader(T); let out = '';
  for (let i = 0; i < T.length;) {
    const prev = T[i - 1], edge = !prev || !/[\w\\.'’$@/&]$/.test(prev.v) || (prev.v === '/' && /[)\]]/.test((T[i - 2] || { v: '' }).v));
    const r = edge && T[i].k !== 'sp' ? R.run(i) : null;
    if (r && !/^[A-Za-z]/.test((T[r.i] || { v: '' }).v) && ok(r.s)) { out += '$' + FX + r.s.replace(/\s+/g, ' ').trim() + '$'; i = r.i; } else out += T[i++].v;
  }
  return out;
}
const memo = new Map();
function mark(text) {
  const t = String(text || ''); if (memo.has(t)) return memo.get(t);
  // $ … $, code, links and references stay as they are
  const out = t.split(/(```[\s\S]*?(?:```|$)|`[^`\n]*`|\$\$[\s\S]*?\$\$|\$[^$\n]*\$|https?:\/\/\S+|@\[[^\]]*\]|\[[^\]\n]*\]\([^)\n]*\))/).map((x, i) => i % 2 ? x : x.split('\n').map(piece).join('\n')).join('');
  if (memo.size > 500) memo.clear(); memo.set(t, out); return out;
}
root.LooseMath = { mark };
if (typeof module !== 'undefined' && module.exports) module.exports = root.LooseMath;
})(typeof window !== 'undefined' ? window : globalThis);
