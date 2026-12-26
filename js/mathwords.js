/* Lecture Notebook: math said in plain English. "expected value of X given Y" → E[X | Y]
   read(text, opts)     the whole text as a formula in short forms, or null when any part of it is not understood (then it is left alone).
                        opts.sentence: stricter, for words in ordinary prose; opts.atom(token): is this token math? opts.known(word): does it already mean something in a formula?
   tail(text, opts)     the longest end of a sentence that reads as a formula → { from, src } or null
   find(query)          symbols by what they mean ("less than", "at most", "lamda") → rows of LIST, best first
   LIST                 one row for each symbol: [ what goes in, what people call it ]. Adding a row adds it to the palette search and to the list under a formula.
   REL, OP, POST        words between, and after, the parts of a formula. Adding a row teaches the reader a phrase.
   Pure functions, no DOM: window.MathWords (browser) or module.exports (node). ‸ marks where the caret goes. */
(function (root) {
'use strict';
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

// ---- the words. Longer phrases are tried first, whatever their order here
const REL = [
  ['>=', 'is greater than or equal to|greater than or equal to|is at least|at least'], ['<=', 'is less than or equal to|less than or equal to|is at most|at most'], ['!=', 'is not equal to|does not equal|not equal to|not equals'], ['>', 'is greater than|greater than'], ['<', 'is less than|less than'],
  ['~~', 'is approximately equal to|is approximately|approximately equal to|approximately|is about'], ['propto', 'is proportional to|proportional to'], ['equiv', 'is equivalent to|equivalent to'], ['=', 'is equal to|equal to|equals'], [':=', 'is defined as|defined as'],
  ['->^d', 'converges in distribution to'], ['->^P', 'converges in probability to'], ['->^{a.s.}', 'converges almost surely to'], ['->', 'converges to|goes to|tends to|approaches'],
  ['~', 'is distributed as|distributed as|follows'], ['indep', 'is independent of|independent of'], ['notin', 'is not in|not in|is not an element of'], ['in', 'is an element of|element of|belongs to|is in|in'], ['subseteq', 'is a subset of|subset of|is contained in'],
  ['=>', 'implies'], ['<=>', 'if and only if|iff'],
];
const OP = [['+-', 'plus or minus'], ['+', 'plus'], ['-', 'minus']];
const MUL = [['times', 'times|multiplied by'], ['/', 'divided by|over'], ['union', 'union'], ['inter', 'intersect|intersection'], ['dot', 'dot'], ['choose', 'choose']];
const POST = [['^2', 'squared'], ['^3', 'cubed'], ['^(-1)', 'inverse'], ['^T', 'transpose|transposed'], ['!', 'factorial'], ["'", 'prime'], ["''", 'double prime'], ['^*', 'star'], ['^c', 'complement'], ['hat', 'hat'], ['bar', 'bar'], ['tilde', 'tilde']];
const CALL = [['sqrt', 'square root of|root of|square root'], ['abs', 'absolute value of|magnitude of'], ['norm', 'norm of|length of'], ['Var', 'variance of'], ['SD', 'standard deviation of'], ['det', 'determinant of'], ['tr', 'trace of'], ['rank', 'rank of'], ['log', 'logarithm of|log of'], ['ln', 'natural log of|natural logarithm of|ln of'], ['exp', 'exponential of|exp of'], ['sin', 'sine of|sin of'], ['cos', 'cosine of|cos of'], ['tan', 'tangent of|tan of'], ['floor', 'floor of'], ['ceil', 'ceiling of'], ['max', 'max of|maximum of'], ['min', 'min of|minimum of']];
const BIG = [['sum', 'sum|summation'], ['prod', 'product'], ['int', 'integral'], ['bigunion', 'union'], ['biginter', 'intersection'], ['max', 'max|maximum'], ['min', 'min|minimum'], ['sup', 'sup|supremum'], ['inf', 'inf|infimum'], ['argmax', 'argmax|arg max'], ['argmin', 'argmin|arg min']];
const NUM = { zero: '0', one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', ten: '10' };
const NTH = { first: '1', second: '2', third: '3', fourth: '4', fifth: '5', sixth: '6', nth: 'n', kth: 'k', mth: 'm' };
const table = (rows) => rows.flatMap(([out, says]) => says.split('|').map(s => [s.split(' '), out])).sort((a, b) => b[0].length - a[0].length);
const T = { rel: table(REL), op: table(OP), mul: table(MUL), post: table(POST), call: table(CALL), big: table(BIG) };
const SREL = /^(?:<=>|<->|->|=>|<=|>=|!=|:=|~~|[=<>~≤≥≠≈∼→⇒∈⊂⊆]|->\^\S+)$/, SOP = /^(?:\+-|[-+−±])$/, SMUL = /^[*·×/∪∩]$/;
// a word that only makes sense as English: without one there is nothing to translate
const SAID = new Set((Object.values(T).flat().flatMap(r => r[0]).join(' ') + ' of from given that over by sub the respect derivative fraction limit probability expected expectation covariance correlation gradient matrix power there half for all every exists maps').split(' '));
for (const w of 'a an in union inter dot times max min sup inf sum prod iff log ln exp sin cos tan det rank star prime choose equiv hat bar tilde integral'.split(' ')) SAID.delete(w); // (these are short forms too)

// ---- text → tokens: split at spaces outside brackets and quotes; a comma, and an operator stuck to a word, stand alone
function tokens(s) {
  const out = []; let d = 0, q = false, a = -1; const end = (i) => { if (a >= 0) { out.push({ t: s.slice(a, i), a, b: i }); a = -1; } };
  for (let i = 0; i < s.length; i++) { const c = s[i];
    if (c === '"') q = !q; else if (!q) { if (c === '\\') { if (a < 0) a = i; i++; continue; } if ('([{'.includes(c)) d++; else if (')]}'.includes(c)) d--; if (d < 0) return null; }
    if (!q && !d && /\s/.test(c)) end(i); else if (!q && !d && c === ',') { end(i); out.push({ t: ',', a: i, b: i + 1 }); } else if (a < 0) a = i; }
  if (q || d) return null; end(s.length);
  return out.flatMap(k => { const m = k.t.match(/^([^=<>~!:-]+)(<=|>=|!=|:=|=)$/) || null; if (m) return [{ t: m[1], a: k.a, b: k.b - m[2].length }, { t: m[2], a: k.b - m[2].length, b: k.b }]; const l = k.t.match(/^(<=|>=|!=|:=|=)([^=<>].*)$/); return l ? [{ t: l[1], a: k.a, b: k.a + l[1].length }, { t: l[2], a: k.a + l[1].length, b: k.b }] : [k]; });
}
const loose = (x) => { let d = 0; for (const c of x) { if ('([{'.includes(c)) d++; else if (')]}'.includes(c)) d--; else if (!d && /[\s+*/=<>~-]/.test(c)) return true; } return false; };
const wrapped = (x) => { if (x[0] !== '(' || x.slice(-1) !== ')') return false; let d = 0; for (let i = 0; i < x.length; i++) { if (x[i] === '(') d++; else if (x[i] === ')' && !--d) return i === x.length - 1; } return false; };
const grp = (x) => loose(x) ? '(' + x + ')' : x, bare = (x) => wrapped(x) ? x.slice(1, -1) : x;

function parse(tk, o) {
  let p = 0; const n = tk.length, sent = !!o.sentence, low = tk.map(k => k.t.toLowerCase());
  const at = (...w) => { for (let i = 0; i < w.length; i++) if (low[p + i] !== w[i]) return false; return true; };
  const eat = (...w) => at(...w) && (p += w.length, true);
  const any = (rows) => { for (const [w, out] of rows) if (eat(...w)) return out; return null; };
  const tryit = (f) => { const p0 = p, r = f(); if (r == null) p = p0; return r; };
  const sym = (r) => p < n && r.test(tk[p].t) ? tk[p++].t : null;
  const isAtom = (t) => {
    if (own(NUM, t.toLowerCase())) return !sent && !(t === 'one' && p === 0 && n === 1);
    if (/^[([]/.test(t) && !sent) return true; if (/^infinity$/i.test(t)) return true; if (SREL.test(t) || SOP.test(t) || SMUL.test(t) || t === ',') return false; if (sent && t === 'a') return /^(squared|cubed|sub)$/.test(low[p + 1] || '') || low[p - 1] === 'fraction'; if (sent && / /.test(t) && said(t)) return inside(t) != null; return o.atom(t); };
  // f(…), (…), [ … ]: English inside the brackets is read on its own, piece by piece
  const inside = (t) => { const m = t.match(/^([A-Za-z\\]*)([([])([\s\S]*)([)\]])$/); if (!m || !(wrapped('(' + m[3] + ')'))) return null; let d = 0, x = '', any = 0; const out = [], put = () => { const e = said(x) ? read(x.trim(), Object.assign({}, o, { sentence: false })) : null; if (e) any = 1; out.push(e || x.trim()); x = ''; }; for (const c of m[3]) { if (!d && /[,|;]/.test(c)) { put(); out.push(c === '|' ? ' | ' : c + ' '); continue; } if ('([{'.includes(c)) d++; else if (')]}'.includes(c)) d--; x += c; } put(); return any ? m[1] + m[2] + out.join('') + m[4] : null; };
  const atom = () => { if (p >= n || !isAtom(tk[p].t)) return null; const t = tk[p].t; p++;
    if (/^infinity$/i.test(t)) return 'oo'; if (own(NUM, t.toLowerCase())) return NUM[t.toLowerCase()];
    if (/^\{.*\}$/.test(t) && (low[p] === 'over' || low[p - 2] === 'over')) return '(' + (read(t.slice(1, -1), o) || t.slice(1, -1)) + ')'; // {a + b} over {c + d}: the braces only group
    if (/ /.test(t)) { const e = inside(t); if (e) return e; }
    return t; };
  // the words after "of": one part, or several joined by + - / written as signs
  const arg = () => { let x = tryit(term1); if (x == null) return null; for (;;) { const r = tryit(() => { const s = p < n && (SOP.test(tk[p].t) || SMUL.test(tk[p].t) || SREL.test(tk[p].t)) ? tk[p++].t : null; if (!s) return null; const y = tryit(term1); return y == null ? null : ' ' + s + ' ' + y; }); if (!r) return x; x += r; } };
  const term1 = () => { let x = factor(); if (x == null) return null; if (!sent || /^\d+$/.test(x)) for (;;) { if (sent && !/^[A-Za-z]$/.test((tk[p] || {}).t || '')) break; const y = tryit(() => /^d[a-z]$/.test((tk[p] || {}).t || '') ? null : factor()); if (y == null) break; x += ' ' + y; } return x; };
  const script = () => { const neg = eat('minus') || eat('negative') || sym(/^[-−]$/); const x = eat('inf') ? 'oo' : atom(); return x == null ? null : (neg ? '-' : '') + x; };
  const upto = () => eat('to') || eat('up', 'to') || eat('until') || eat('through');
  const small = (x) => /^[\w]$/.test(x) || x === 'oo' ? x : '(' + bare(x) + ')';
  const dx = () => tryit(() => { if (eat('with', 'respect', 'to')) { const v = atom(); return v && 'd' + v; } if (p < n && /^d[a-zα-ω]$/.test(tk[p].t)) return tk[p++].t; return !sent && at('d') && /^[a-z]$/.test(low[p + 1] || '') ? (p += 2, 'd' + low[p - 1]) : null; });

  function prefixed() {
    let r;
    // sum from i = 1 to n of … · integral of … from a to b · max over x of …
    if ((r = tryit(() => { const op = any(T.big); if (!op) return null; const S = op === 'int'; let from = '', to = '', body = null, v = '';
      const range = () => tryit(() => { let w = eat('from') || eat('for') || eat('over') || eat('as'); if (!w) return null; let v0 = ''; if (/^[a-z]$/.test(low[p] || '') && (low[p + 1] === '=' || low[p + 1] === 'equals' || low[p + 1] === 'from' || (low[p + 1] === 'equal' && low[p + 2] === 'to'))) { v0 = tk[p].t; p += low[p + 1] === 'equal' ? 3 : 2; } const a = script(); if (a == null || !upto()) return null; const b = script(); if (b == null) return null; from = a; to = b; v = v0; return 1; });
      const over = () => tryit(() => { if (!eat('over')) return null; eat('all'); let x = atom(); if (x == null) return null; const rr = tryit(() => { const s = any(T.rel) || sym(SREL); if (!s) return null; const y = atom(); return y == null ? null : ' ' + s + ' ' + y; }); from = x + (rr || ''); return 1; });
      const lim = () => range() || over();
      const inner = () => { if (S) { const b = tryit(() => { const x = sum(); if (x == null) return null; const d = dx(); return d ? (/[+-]/.test(x) && loose(x) ? '(' + x + ')' : x) + ' ' + d : null; }); if (b != null) return b; } const x = arg(); if (x == null) return null; const d = S && dx(); return d ? x + ' ' + d : x; };
      if (lim()) { if (eat('of')) { body = inner(); if (body == null) return null; } else if (!sent && p < n) body = tryit(inner); if (!body && p < n && (sent || S)) { const d = S && dx(); if (d) body = d; } }
      else { if (!eat('of')) return null; body = inner(); if (body == null) return null; if (!lim() && !S) return null; if (S && !/ d\S+$/.test(body)) { const d = dx(); if (d) body += ' ' + d; } }
      if (from && to && !S && !v && !/[=<>]| in /.test(from)) { if (!/^-?\d+$/.test(from)) return null; const g = String(body || '').match(/_\(?([a-z])/); v = g ? g[1] : 'i'; }
      if (v) from = v + '=' + from; return op + (from ? '_' + small(from) : '') + (to ? '^' + small(to) : '') + (body ? ' ' + body : ''); })) != null) return r;
    // limit as x goes to 0 of …
    if ((r = tryit(() => { const op = eat('limit') || eat('lim') ? 'lim' : eat('limsup') || eat('lim', 'sup') ? 'limsup' : eat('liminf') || eat('lim', 'inf') ? 'liminf' : null; if (!op) return null; const early = eat('of') ? arg() : null; if (!eat('as') && early == null && sent) return null; const v = atom(); if (v == null || !(any(T.rel.filter(x => x[1] === '->')) || eat('to') || sym(/^(->|→)$/))) return null; const to = script(); if (to == null) return null; const b = early != null ? early : eat('of') || !sent ? tryit(arg) : null; return op + '_(' + v + ' -> ' + to + ')' + (b != null ? ' ' + b : ''); })) != null) return r;
    if ((r = tryit(() => { if (!((eat('expected', 'value') || eat('expectation') || eat('conditional', 'expectation') || eat('mean')) && eat('of'))) return null; const x = arg(); if (x == null) return null; const g = tryit(() => eat('given') ? cond() : null); return 'E[' + bare(x) + (g ? ' | ' + g : '') + ']'; })) != null) return r;
    if ((r = tryit(() => { if (!((eat('conditional', 'probability') || eat('probability') || eat('prob')) && (at('that') || at('of')))) return null; const that = eat('that') || !eat('of'), x = that ? rel() : event(); if (x == null) return null; const g = tryit(() => eat('given') ? cond() : null); return 'P(' + bare(x) + (g ? ' | ' + g : '') + ')'; })) != null) return r;
    if ((r = tryit(() => { const f = eat('covariance') ? 'Cov' : eat('correlation') ? 'Corr' : null; if (!f || !(eat('of') || eat('between'))) return null; const a = factor(); if (a == null || !(eat('and') || eat(',') || eat('with'))) return null; const b = factor(); return b == null ? null : f + '(' + a + ', ' + b + ')'; })) != null) return r;
    // derivative of f with respect to x
    if ((r = tryit(() => { let k = eat('second') ? 2 : eat('third') ? 3 : 1, D = 'd'; if (eat('partial')) D = 'partial '; if (!k || !(eat('derivative') && eat('of'))) return null; const f = arg(); if (f == null) return null; const v = eat('with', 'respect', 'to') || eat('wrt') ? atom() : null, e = k > 1 ? '^' + k : ''; if (v == null) { if (D !== 'd' || !/^[A-Za-z]$/.test(f)) return null; return f + "'".repeat(k); } const dv = D + v + e, up = (D + e).trim(); return /^\w+$/.test(f) ? '(' + up + (e || D !== 'd' ? ' ' : '') + f + ')/(' + dv + ')' : '(' + up + ')/(' + dv + ') ' + grp(f); })) != null) return r;
    if ((r = tryit(() => { if (!(eat('gradient') && eat('of'))) return null; const f = factor(); return f == null ? null : 'nabla ' + f; })) != null) return r;
    if ((r = tryit(() => { if (!eat('fraction')) return null; eat('of'); const a = sum(1); if (a == null || !(eat('over') || eat('divided', 'by'))) return null; const b = sent ? factor() : sum(1); return b == null ? null : '(' + bare(a) + ')/(' + bare(b) + ')'; })) != null) return r;
    if ((r = tryit(() => { const w = eat('cube') ? '3' : NTH[low[p]] && low[p + 1] === 'root' ? NTH[low[p++]] : null; if (!w || !eat('root', 'of')) return null; const a = arg(); return a == null ? null : grp(a) + '^(1/' + w + ')'; })) != null) return r;
    if ((r = tryit(() => { const f = [['transpose', '^T'], ['inverse', '^(-1)'], ['complement', '^c']].find(x => eat(x[0], 'of')); if (!f) return null; const a = factor(); return a == null ? null : grp(a) + f[1]; })) != null) return r;
    if ((r = tryit(() => { const c = any(T.call); if (!c) return null; const a = arg(); return a == null ? null : c + '(' + bare(a) + ')'; })) != null) return r;
    if ((r = tryit(() => { if (!eat('quantity')) return null; const a = sum(); return a == null ? null : '(' + bare(a) + ')'; })) != null) return r;
    if ((r = tryit(() => { if (!eat('vector')) return null; const a = atom(); return a == null || sent ? null : 'vec(' + a + ')'; })) != null) return r;
    if ((r = tryit(() => { if (!eat('identity', 'matrix')) return null; return 'I'; })) != null && !sent) return r;
    // 2 by 3 matrix [ a b c d e f ]
    if ((r = tryit(() => { const num = () => { const w = low[p] || ''; if (/^[1-6]$/.test(w)) { p++; return +w; } if (own(NUM, w) && +NUM[w] > 0 && +NUM[w] < 7) { p++; return +NUM[w]; } return 0; }; let a = 0, b = 0; const m = (low[p] || '').match(/^([1-6])x([1-6])$/); if (m) { p++; a = +m[1]; b = +m[2]; } else { a = num(); if (!a || !(eat('by') || eat('x'))) return null; b = num(); } if (!b || !eat('matrix')) return null; const c = []; if (!sent) { eat('of') || eat('with'); while (c.length < a * b) { const x = tryit(() => { eat(','); return atom(); }); if (x == null) break; c.push(x); } if (c.length && c.length < a * b) while (c.length < a * b) c.push(''); }
      return '[[' + Array.from({ length: a }, (_, i) => Array.from({ length: b }, (_, j) => c[i * b + j] || '').join(', ')).join('], [') + ']]'; })) != null) return r;
    return null;
  }
  function factor() {
    const p0 = p; eat('the'); let x = prefixed(), pre = x != null; if (x == null) { if (!sent && at('one', 'half')) { p += 2; x = '1/2'; } else x = atom(); } if (x == null) { p = p0; return null; } if (p - p0 === 2 && !pre && low[p0] === 'the' && sent) { p = p0; return null; }
    // f of x
    if (!pre && /^(?:[fghuvFGHLpq]|phi|psi|Phi|Psi)(?:'|_\w+)?$/.test(x)) { const r = tryit(() => { if (!eat('of')) return null; const y = atom(); return y == null ? null : x + '(' + bare(y) + ')'; }); if (r != null) x = r; }
    for (;;) {
      const w = tryit(() => any(T.post)); if (w != null) { x = /^[a-z]/.test(w) ? w + '(' + x + ')' : grp(x) + w; continue; }
      const r = tryit(() => { if (!sent && at('sup') && /^\d+$/.test(low[p + 1] || '')) { p++; return grp(x) + '^(' + atom() + ')'; } if (eat('sub') || eat('subscript')) { const s = atom(); return s == null ? null : x + '_' + (/^\w+$/.test(s) && s.length === 1 ? s : '(' + bare(s) + ')'); }
        if (!eat('to', 'the')) return null; const neg = eat('minus') || eat('negative'); if (eat('power')) eat('of'); let s = (tk[p] || {}).t || ''; const ord = /^(?:\d+|[a-z])(?:th|st|nd|rd)$/i.test(s); if (own(NTH, s.toLowerCase())) { s = NTH[s.toLowerCase()]; p++; } else if (ord) { s = s.slice(0, -2); p++; } else { s = script(); if (s == null) return null; } eat('power'); return grp(x) + '^(' + (neg ? '-' : '') + bare(s) + ')'; });
      if (r == null) return x; x = r; }
  }
  function term(noOver) {
    let x = factor(); if (x == null) return null;
    for (;;) { const r = tryit(() => { if (noOver && (at('over') || at('divided', 'by'))) return null; if (at('all', 'over')) return null; const op = any(T.mul) || sym(SMUL); if (!op) { if (sent && !(/^\d+$/.test(x) && p > 1 && /^[A-Za-z]$/.test((tk[p] || {}).t || ''))) return null; if (/^d[a-z]$/.test((tk[p] || {}).t || '')) return null; const y = factor(); return y == null ? null : x + ' ' + y; } const y = factor(); return y == null ? null : op === '/' ? grp(x) + '/' + grp(y) : op === 'choose' ? 'binom(' + x + ', ' + y + ')' : x + ' ' + op + ' ' + y; }); if (r == null) return x; x = r; }
  }
  function sum(noOver) {
    const neg = tryit(() => eat('minus') || eat('negative') || sym(/^[-−]$/) ? '-' : null); let x = term(noOver); if (x == null) return null; if (neg) x = '-' + x;
    for (;;) { const r = tryit(() => { if (eat('all', 'over') || eat('all', 'divided', 'by')) { const y = factor(); return y == null ? null : '(' + bare(x) + ')/' + grp(y); } const op = any(T.op) || sym(SOP); if (!op) return null; const y = term(noOver); return y == null ? null : x + ' ' + op + ' ' + y; }); if (r == null) return x; x = r; }
  }
  // what follows "given": X = x, or X and Y
  // ("given Y equals …" ends the condition, except in "given X equals x")
  const event = () => { const x = sum(); if (x == null) return null; const q = tryit(() => { if (!(eat('equals') || eat('is', 'equal', 'to'))) return null; const y = atom(); return y != null && x !== y && x.toLowerCase() === y ? 1 : null; }); if (q) return x + ' = ' + x.toLowerCase(); if (at('equals') || at('is', 'equal', 'to')) return x; const r = tryit(() => { const op = any(T.rel) || sym(SREL); if (!op) return null; const y = sum(); return y == null ? null : ' ' + op + ' ' + y; }); return x + (r || ''); };
  function cond() { let x = event(); if (x == null) return null; for (;;) { const r = tryit(() => { if (!(eat('and') || eat(','))) return null; const y = event(); return y; }); if (r == null) return x; x += ', ' + r; } }
  function rel() {
    let x = sum(); if (x == null) return null; let r = ''; if (eat('is', 'iid')) return x + ' iid';
    for (;;) { r = tryit(() => { const op = any(T.rel) || sym(SREL); if (!op) return null; if (op === 'in' && sent && !o.letter(x)) return null; const y = sum(); return y == null ? null : x + ' ' + op + ' ' + y; }); if (r == null) return x; x = r; }
  }
  function statement() {
    const map = tryit(() => { const f = atom(); if (f == null) return null; const from = eat('maps', 'from') || eat('maps') || eat('is', 'a', 'function', 'from') || eat('is', 'a', 'map', 'from'); if (!from) return null; const a = sum(); if (a == null || !(eat('to') || eat('into') || eat('onto'))) return null; const b = sum(); return b == null ? null : f + ' : ' + a + ' -> ' + b; }); if (map != null) return map;
    const q = tryit(() => { const f = eat('for', 'all') || eat('for', 'every') || eat('for', 'each') ? 'forall ' : eat('there', 'exists') || eat('there', 'exist') || eat('there', 'is') ? 'exists ' : null; if (!f) return null; if (f === 'exists ') eat('an') || (low[p + 1] && /^[a-z]$/.test(low[p + 1]) && low[p] === 'a' && p++); const x = rel(); return x == null ? null : f + x; });
    if (q != null) { if (p >= n) return q; const s = tryit(() => { const st = eat('such', 'that') ? ' : ' : eat(',') ? ', ' : sent ? null : ' '; if (!st) return null; const y = statement(); return y == null ? null : st + y; }); return s == null ? q : q + s; }
    const x = rel(); if (x == null) return null; const g = tryit(() => eat('given') ? cond() : null); return g == null ? x : x + ' | ' + g;
  }
  let lead = ''; if (!sent) lead = tryit(() => sym(SREL) || any(T.rel)) || '';
  let x = statement(); if (x == null) return null; if (lead) x = lead + ' ' + x;
  if (!sent) for (;;) { const r = tryit(() => { if (!eat(',')) return null; const y = statement(); return y == null ? null : ', ' + y; }); if (r == null) break; x += r; }
  return p === n ? x : null;
}

const okWord = (o) => (t) => /[^A-Za-z]/.test(t) ? !/[\s"]/.test(t) || /^[A-Za-z\\]*[([{"]/.test(t) || /^\\/.test(t) : t.length === 1 || (o.known ? !SAID.has(t.toLowerCase()) && o.known(t) : false) || /^d[a-z]$/.test(t);
function read(text, o) {
  text = String(text || ''); o = Object.assign({}, o); if (!o.sentence) { if (text.length > 400 || !/[A-Za-z]{2}/.test(text)) return null; o.atom = okWord(o); }
  const tk = tokens(text); if (!tk || !tk.length || tk.length > 60) return null;
  if (!tk.some(k => said(k.t)) && !/\S sup \d/.test(text)) return null;
  return parse(tk, o);
}
const said = (t) => (t.replace(/"[^"]*"|\\[A-Za-z]+(\{[^{}]*\})?/g, ' ').match(/[A-Za-z]+/g) || []).some(w => SAID.has(w.toLowerCase()) || POST.some(r => r[1] === w.toLowerCase()));
function tail(text, o) {
  o = Object.assign({}, o, { sentence: true }); const tk = tokens(text); if (!tk) return null;
  for (let i = Math.max(0, tk.length - 40); i < tk.length - 1; i++) {
    const w = tk[i].t, nx = tk[i + 1].t.toLowerCase(); if (/^(a|I)$/.test(w) && !/^(squared|cubed|sub)$/.test(nx)) continue;
    const part = tk.slice(i); if (!part.some(k => said(k.t) || /^(in|times|union|inter|choose|sum|max|min|integral|log|hat|bar|tilde|star|prime|matrix)$/i.test(k.t)) || !part.some(k => o.letter(k.t) || /^infinity$/i.test(k.t) || / /.test(k.t) || k.t === 'matrix')) continue;
    const src = parse(part, o); if (src) return { from: tk[i].a, src }; }
  return null;
}

// ---- the symbols, by what they mean
const LIST = [
  ['sum_(‸)^() ', 'sum, summation, add up, sigma sum'], ['prod_(‸)^() ', 'product, prod, multiply all'], ['int_(‸)^() ', 'integral, int, area under'], ['lim_(‸ -> oo) ', 'limit, lim, approaches'], ['max_(‸) ', 'maximum over, max, largest'], ['min_(‸) ', 'minimum over, min, smallest'], ['argmax_(‸) ', 'argmax, arg max'], ['argmin_(‸) ', 'argmin, arg min'],
  ['(‸)/()', 'fraction, frac, divided by, over, ratio'], ['sqrt(‸)', 'square root, sqrt, root, radical'], ['^2', 'squared, square'], ['^3', 'cubed'], ['^(‸)', 'power, exponent, superscript, to the'], ['_(‸)', 'subscript, index'], ['abs(‸)', 'absolute value, abs, magnitude'], ['norm(‸)', 'norm, length'], ['floor(‸)', 'floor, round down'], ['ceil(‸)', 'ceiling, ceil, round up'], ['binom(‸, )', 'binomial, choose, binom, combinations'], ['!', 'factorial'],
  ['hat(‸)', 'hat, estimate, estimator'], ['bar(‸)', 'bar, average, sample mean, conjugate'], ['tilde(‸)', 'tilde'], ['vec(‸)', 'vector, vec, arrow over'],
  ['[[‸, ], [, ]]', 'matrix'], ['[[‸], []]', 'column vector'], ['cases(‸ &"if" , & "otherwise")', 'cases, piecewise, brace'], ['underbrace(‸, "")', 'underbrace'], ['overbrace(‸, "")', 'overbrace'], ['"‸"', 'text, words'],
  ['E[‸]', 'expected value, expectation, average, mean'], ['E[‸ | ]', 'conditional expectation'], ['Var(‸)', 'variance, spread'], ['Cov(‸, )', 'covariance'], ['Corr(‸, )', 'correlation'], ['P(‸)', 'probability, chance'], ['P(‸ | )', 'conditional probability'], ['I(‸)', 'indicator'], ['N(‸, )', 'normal distribution, gaussian, bell curve'], ['~ ', 'distributed as, follows, similar to'], ['iid', 'iid, independent identically distributed'],
  ['->^d ', 'converges in distribution, weak convergence'], ['->^P ', 'converges in probability'], ['->^{a.s.} ', 'converges almost surely'], ['=^d ', 'equal in distribution'], ['indep ', 'independent'], ['prop ', 'proportional to'], ['~~ ', 'approximately equal, about, roughly'], ['equiv ', 'equivalent, identical, congruent'],
  ['<= ', 'less than or equal, at most, no more than'], ['>= ', 'greater than or equal, at least, no less than'], ['< ', 'less than, smaller than'], ['> ', 'greater than, more than, bigger than'], ['!= ', 'not equal, different, unequal'], [':= ', 'defined as, definition'], ['<< ', 'much less than'], ['>> ', 'much greater than'],
  ['(d‸)/(dx)', 'derivative, differentiate, rate of change'], ['(partial ‸)/(partial )', 'partial derivative'], ['partial ', 'partial, curly d'], ['nabla ', 'gradient, nabla, del'], ['^T', 'transpose'], ['^(-1)', 'inverse'], ['det(‸)', 'determinant'], ['tr(‸)', 'trace'], ['rank(‸)', 'rank'], ['log(‸)', 'logarithm, log'], ['exp(‸)', 'exponential, exp'], ['oo', 'infinity, infinite, forever'],
  ['RR', 'real numbers, reals'], ['NN', 'natural numbers, naturals'], ['ZZ', 'integers, whole numbers'], ['QQ', 'rationals, rational numbers, fractions'], ['CC', 'complex numbers'], ['emptyset', 'empty set, nothing'], ['forall ', 'for all, for every, for each, any'], ['exists ', 'there exists, there is, some'], ['in ', 'element of, member, belongs to, is in'], ['notin ', 'not in, not an element of'], ['subseteq ', 'subset of, contained in'], ['union ', 'union, or'], ['inter ', 'intersection, and, both'], ['setminus ', 'set minus, difference, without'], ['^c', 'complement, not'],
  ['therefore ', 'therefore, hence, so'], ['because ', 'because, since'], ['angle ', 'angle'], ['\\langle ‸ \\rangle', 'angle brackets, inner product, chevron'], ['parallel ', 'parallel'], ['divides ', 'divides, divisible'], ['|', 'given, such that, vertical bar'], ['integral.cont ', 'contour integral, closed integral'], ['integral.double ', 'double integral'], ['prec ', 'precedes, comes before'], ['succ ', 'succeeds, comes after'],
  ['=> ', 'implies, then'], ['<=> ', 'if and only if, iff'], ['-> ', 'arrow, goes to, tends to, maps to'], ['|-> ', 'maps to, mapsto'], ['times ', 'times, multiply, cross product'], ['dot ', 'dot, dot product, multiply'], ['+- ', 'plus or minus, plus minus, margin'], ['otimes ', 'tensor product, kronecker'], ['compose ', 'composed with, composition'], ['...', 'dots, ellipsis, and so on'], ['cal(‸)', 'calligraphic, script letter, curly'], ['bold(‸)', 'bold'], ['perp ', 'perpendicular, orthogonal'],
].map(([ins, says]) => { const all = says.split(', '); return { ins, name: all[0], says: all, words: says.replace(/,/g, '').split(' ') }; });
const GREEK = 'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi pi rho sigma tau upsilon phi chi psi omega'.split(' ');

// one slip apart: a letter missing, extra, wrong, or two swapped
function near(a, b) { if (a === b) return true; if (Math.abs(a.length - b.length) > 1) return false; let i = 0; while (i < a.length && a[i] === b[i]) i++; const x = a.slice(i), y = b.slice(i); return x.slice(1) === y || y.slice(1) === x || x.slice(1) === y.slice(1) || (x[0] === y[1] && x[1] === y[0] && x.slice(2) === y.slice(2)); }
function find(query) {
  const q = String(query || '').toLowerCase().replace(/\s+/g, ' ').trim(); if (q.length < 2) return []; const w = q.split(' ');
  const score = (r) => { let s = 9; r.says.forEach((x, i) => { const k = x.split(' '), v = x === q ? 0 : x.startsWith(q) ? 1 : w.every(a => k.some(b => b.startsWith(a))) ? 2 : 9; s = Math.min(s, v + (i ? .5 : 0)); }); return s; };
  let hit = LIST.map((r, i) => [score(r), i, r]).filter(x => x[0] < 9);
  if (!hit.length && q.length >= 4) { const g = GREEK.filter(x => near(q, x)).map(x => [0, 0, { ins: x, name: x, says: [x], words: [x] }]); hit = g.concat(LIST.map((r, i) => [1, i, r]).filter(x => w.every(a => x[2].words.some(b => b.startsWith(a) || (a.length >= 4 && near(a, b)))))); }
  return hit.sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(x => x[2]);
}
root.MathWords = { read, tail, find, near, LIST, REL, OP, POST, GREEK };
if (typeof module !== 'undefined' && module.exports) module.exports = root.MathWords;
})(typeof window !== 'undefined' ? window : globalThis);
