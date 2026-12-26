/* Lecture Notebook formulas.
   toTex(src): what you type between $ … $ → LaTeX. LaTeX and the short forms (x_ij, a/b, sum_(i=1)^n, sqrt(x), hat(theta), x in A, "words") are read
   token by token, so they mix freely in one formula. It never throws and never drops anything: what it can't read comes back in `err`.
   prose(line, opts): the formula you have just finished typing in an ordinary sentence, when it can't be anything but math (x_i, n >= 30, P(X > 3) = 1/2).
   suggest(line): the formula a phrase such as "sum from i=1 to n of x_i" would make; only offered, never applied by itself.
   Pure functions, no DOM: window.Formula (browser) or module.exports (node). */
(function (root) {
'use strict';
const W = root.MathWords || (typeof require === 'function' ? require('./mathwords.js') : null);
const G = {};
for (const g of 'alpha beta gamma delta zeta eta theta iota kappa lambda mu nu xi pi rho sigma tau upsilon chi psi omega Gamma Delta Theta Lambda Xi Pi Sigma Phi Psi Omega'.split(' ')) G[g] = '\\' + g;
G.epsilon = G.eps = '\\varepsilon'; G.phi = '\\varphi'; G.varepsilon = '\\varepsilon'; G.varphi = '\\varphi'; G.vartheta = '\\vartheta';
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

// ---------------------------------------------------------------- vocabulary (inside a formula)
const WORD = Object.assign({}, G, {
  oo: '\\infty', infinity: '\\infty', infty: '\\infty', ell: '\\ell', el: '\\ell', hbar: '\\hbar', nabla: '\\nabla', grad: '\\nabla', gradient: '\\nabla', partial: '\\partial',
  sum: '\\sum', prod: '\\prod', product: '\\prod', integral: '\\int', int: '\\int', iint: '\\iint', oint: '\\oint', bigunion: '\\bigcup', biginter: '\\bigcap',
  lim: '\\lim', limsup: '\\limsup', liminf: '\\liminf', max: '\\max', min: '\\min', sup: '\\sup', inf: '\\inf', argmax: '\\operatorname*{arg\\,max}', argmin: '\\operatorname*{arg\\,min}',
  log: '\\log', ln: '\\ln', exp: '\\exp', sin: '\\sin', cos: '\\cos', tan: '\\tan', sinh: '\\sinh', cosh: '\\cosh', tanh: '\\tanh', arcsin: '\\arcsin', arccos: '\\arccos', arctan: '\\arctan', det: '\\det', dim: '\\dim', ker: '\\ker', gcd: '\\gcd', deg: '\\deg',
  in: '\\in', notin: '\\notin', subset: '\\subset', subseteq: '\\subseteq', supset: '\\supset', supseteq: '\\supseteq', union: '\\cup', cup: '\\cup', inter: '\\cap', cap: '\\cap', setminus: '\\setminus',
  emptyset: '\\emptyset', nothing: '\\emptyset', forall: '\\forall', exists: '\\exists', dot: '\\cdot', cdot: '\\cdot', times: '\\times', div: '\\div', circ: '\\circ', compose: '\\circ', otimes: '\\otimes', oplus: '\\oplus',
  sim: '\\sim', approx: '\\approx', equiv: '\\equiv', cong: '\\cong', prop: '\\propto', propto: '\\propto', perp: '\\perp', indep: '\\indep', iid: '\\iid', eqd: '\\eqd', mapsto: '\\mapsto', to: '\\to', implies: '\\implies', iff: '\\iff',
  le: '\\le', ge: '\\ge', lt: '<', gt: '>', ne: '\\ne', neq: '\\ne', leq: '\\le', geq: '\\ge', mid: '\\mid', given: '\\mid', mod: '\\bmod', pm: '\\pm', mp: '\\mp',
  RR: '\\mathbb{R}', NN: '\\mathbb{N}', ZZ: '\\mathbb{Z}', QQ: '\\mathbb{Q}', CC: '\\mathbb{C}', EE: '\\mathbb{E}', PP: '\\mathbb{P}',
  Var: '\\Var', Cov: '\\Cov', Corr: '\\Corr', tr: '\\operatorname{tr}', rank: '\\operatorname{rank}', Pr: '\\Pr',
  quad: '\\quad', qquad: '\\qquad', qed: '\\square', square: '\\square', dots: '\\dots', ldots: '\\ldots', cdots: '\\cdots', vdots: '\\vdots', ddots: '\\ddots', star: '\\star', prime: "'", dif: '\\,\\mathrm{d}', top: '\\top', bot: '\\bot', thin: '\\,',
  'subset.eq': '\\subseteq', 'supset.eq': '\\supseteq', 'in.not': '\\notin', 'lt.eq': '\\le', 'gt.eq': '\\ge', 'eq.not': '\\ne', 'plus.minus': '\\pm', 'dots.h': '\\ldots', 'dots.c': '\\cdots', 'dots.v': '\\vdots', 'arrow.r': '\\to', 'arrow.l': '\\leftarrow', 'arrow.r.double': '\\Rightarrow', 'arrow.r.long': '\\longrightarrow',
  'union.big': '\\bigcup', 'sect.big': '\\bigcap', sect: '\\cap', 'times.circle': '\\otimes', 'plus.circle': '\\oplus', tilde: '\\sim', 'phi.alt': '\\phi', 'epsilon.alt': '\\epsilon',
});
// the rest of Typst's names for symbols, as pairs: name, LaTeX. (and, or and not stay words, unlike in Typst)
const TYP = `parallel \\parallel | parallel.not \\nparallel | divides \\mid | divides.not \\nmid | aleph \\aleph | beth \\beth | angle \\angle | angle.arc \\measuredangle | without \\setminus | diameter \\varnothing | checkmark \\checkmark | planck \\hbar | complement \\complement
prec \\prec | prec.eq \\preceq | succ \\succ | succ.eq \\succeq | models \\models | tack.r \\vdash | tack.l \\dashv | tack.t \\bot | tack.b \\top | asymp \\asymp | tilde.eq \\simeq | tilde.equiv \\cong | tilde.not \\nsim | tilde.op \\sim | approx.eq \\approxeq | equiv.not \\not\\equiv | eq.def \\coloneqq | eq.triple \\equiv | lt.double \\ll | gt.double \\gg | lt.not \\nless | gt.not \\ngtr
subset.not \\not\\subset | supset.not \\not\\supset | subset.neq \\subsetneq | supset.neq \\supsetneq | subset.eq.not \\nsubseteq | in.rev \\ni | exists.not \\nexists | union.sq \\sqcup | union.plus \\uplus | union.dot \\cupdot | inter.big \\bigcap | inter.sq \\sqcap | product.co \\coprod
plus.o \\oplus | minus.o \\ominus | times.o \\otimes | dot.o \\odot | slash.o \\oslash | plus.o.big \\bigoplus | times.o.big \\bigotimes | minus.plus \\mp | dot.op \\cdot | star.op \\star | ast \\ast | ast.op \\ast | or.big \\bigvee | and.big \\bigwedge | and.op \\land | or.op \\lor | not.op \\neg
arrow.b \\downarrow | arrow.t \\uparrow | arrow.t.b \\updownarrow | arrow.l.r \\leftrightarrow | arrow.r.bar \\mapsto | arrow.r.long.bar \\longmapsto | arrow.r.not \\nrightarrow | arrow.r.double.not \\nRightarrow | arrow.r.double.long \\Longrightarrow | arrow.l.double \\Leftarrow | arrow.l.long \\longleftarrow | arrow.l.r.double \\Leftrightarrow | arrow.l.r.double.long \\iff | arrow.r.hook \\hookrightarrow | arrow.r.twohead \\twoheadrightarrow | arrow.r.squiggly \\rightsquigarrow | arrow.squiggly \\rightsquigarrow | arrow.b.double \\Downarrow | arrow.tr \\nearrow | arrow.br \\searrow | harpoon.tr \\upharpoonright | harpoon.rt \\rightharpoonup
integral.double \\iint | integral.triple \\iiint | integral.cont \\oint | dots.h.c \\cdots | dots.down \\ddots | chevron.l \\langle | chevron.r \\rangle | angle.l \\langle | angle.r \\rangle | paren.l ( | paren.r ) | bracket.l [ | bracket.r ] | bar.v | | bar.v.double \\| | floor.l \\lfloor | floor.r \\rfloor | ceil.l \\lceil | ceil.r \\rceil
wide \\qquad | thick \\; | med \\: | omicron o | Upsilon \\Upsilon | theta.alt \\vartheta | pi.alt \\varpi | rho.alt \\varrho | sigma.alt \\varsigma | kappa.alt \\varkappa | slash / | tilde.nequiv \\ncong | eq.dot \\doteq | dotless.i \\imath | dotless.j \\jmath | prime.double '' | prime.triple ''' | Re \\operatorname{Re} | Im \\operatorname{Im} | therefore \\therefore | because \\because`;
for (const x of TYP.split(/ \| (?=[A-Za-z])|\n/)) { const i = x.indexOf(' '); WORD[x.slice(0, i)] = x.slice(i + 1); }
// words that keep a space around them: P(A) = 1 if A is certain
const GLUE = new Set('and or if for on then when where with is are as otherwise since hence so all else not such that the of an at by from we let has have exists be any every each some only it its this than between while but unless whenever'.split(' '));
const ACRO = new Set('MVN SVD MLE MAP PDF PMF CDF MGF IID CLT LLN SLLN WLLN MSE OLS GLS ANOVA MCMC LHS RHS RMS SNR PCA ICA SSE SST SSR RSS TSS AIC BIC ROC AUC FDR FWER GLM EM KL TV SE SD CI LRT UMP UMVUE'.split(' '));
const DIST = new Set('Expo Pois Bern Bin Unif Beta Geom NBin Cauchy Logistic Laplace Exp Normal Binomial Poisson Bernoulli Uniform Exponential Geometric Multinomial Dirichlet HGeom FS Mult LogNormal'.split(' '));
const SYM = {
  '<==>': '\\iff', '<=>': '\\iff', '==>': '\\implies', '-->': '\\longrightarrow', '<->': '\\leftrightarrow', '|->': '\\mapsto', '->': '\\to', '<-': '\\leftarrow', '=>': '\\Rightarrow', '<=': '\\le', '>=': '\\ge', '!=': '\\ne', '=<': '\\le', '~~': '\\approx', '~': '\\sim', '+-': '\\pm', '-+': '\\mp', '...': '\\dots', '<<': '\\ll', '>>': '\\gg', '||': '\\|', ':=': '\\coloneqq', '::': '::', '*': '\\cdot',
  '–': '-', '—': '-', '−': '-', '→': '\\to', '←': '\\leftarrow', '⇒': '\\Rightarrow', '⇔': '\\iff', '↦': '\\mapsto', '≤': '\\le', '≥': '\\ge', '≠': '\\ne', '≈': '\\approx', '∼': '\\sim', '±': '\\pm', '∓': '\\mp', '∞': '\\infty', '∈': '\\in', '∉': '\\notin', '⊂': '\\subset', '⊆': '\\subseteq', '⊃': '\\supset', '⊇': '\\supseteq', '∪': '\\cup', '∩': '\\cap', '⋃': '\\bigcup', '⋂': '\\bigcap', '∅': '\\emptyset', '∀': '\\forall', '∃': '\\exists', '∂': '\\partial', '∇': '\\nabla', '∑': '\\sum', '∏': '\\prod', '∫': '\\int', '·': '\\cdot', '×': '\\times', '÷': '\\div', '⊥': '\\perp', '⫫': '\\indep', '…': '\\dots', '⋯': '\\cdots', '≡': '\\equiv', '≪': '\\ll', '≫': '\\gg', '⟨': '\\langle', '⟩': '\\rangle', '∝': '\\propto', '′': "'", '’': "'", '∘': '\\circ', '∣': '\\mid', '∖': '\\setminus', '⊗': '\\otimes', '⊕': '\\oplus', '‖': '\\|', '⌊': '\\lfloor', '⌋': '\\rfloor', '⌈': '\\lceil', '⌉': '\\rceil', '∧': '\\wedge', '∨': '\\vee', '¬': '\\neg', '⊤': '\\top', '†': '\\dagger', '⋅': '\\cdot', '⟶': '\\longrightarrow',
  'ℝ': '\\mathbb{R}', 'ℕ': '\\mathbb{N}', 'ℤ': '\\mathbb{Z}', 'ℚ': '\\mathbb{Q}', 'ℂ': '\\mathbb{C}', '𝔼': '\\mathbb{E}', 'ℙ': '\\mathbb{P}', 'ℓ': '\\ell',
};
const GCH = { 'α': 'alpha', 'β': 'beta', 'γ': 'gamma', 'δ': 'delta', 'ε': 'varepsilon', 'ϵ': 'epsilon', 'ζ': 'zeta', 'η': 'eta', 'θ': 'theta', 'ι': 'iota', 'κ': 'kappa', 'λ': 'lambda', 'μ': 'mu', 'µ': 'mu', 'ν': 'nu', 'ξ': 'xi', 'π': 'pi', 'ρ': 'rho', 'σ': 'sigma', 'τ': 'tau', 'υ': 'upsilon', 'φ': 'varphi', 'ϕ': 'phi', 'χ': 'chi', 'ψ': 'psi', 'ω': 'omega', 'Γ': 'Gamma', 'Δ': 'Delta', 'Θ': 'Theta', 'Λ': 'Lambda', 'Ξ': 'Xi', 'Π': 'Pi', 'Σ': 'Sigma', 'Φ': 'Phi', 'Ψ': 'Psi', 'Ω': 'Omega' };
for (const k in GCH) SYM[k] = '\\' + GCH[k];
const SUPD = '⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻ⁿⁱ', SUPN = '0123456789+-ni', SUBD = '₀₁₂₃₄₅₆₇₈₉₊₋ᵢⱼₖₙₘ', SUBN = '0123456789+-ijknm';
const SYMS = Object.keys(SYM).sort((a, b) => b.length - a.length);
const SYM1 = {}; for (const k of SYMS) (SYM1[k[0]] = SYM1[k[0]] || []).push(k);
const REL = new Set(['\\iff', '\\implies', '\\longrightarrow', '\\leftrightarrow', '\\mapsto', '\\to', '\\leftarrow', '\\Rightarrow', '\\le', '\\ge', '\\ne', '\\approx', '\\sim', '\\ll', '\\gg', '\\coloneqq', '\\in', '\\notin', '\\subset', '\\subseteq', '\\supset', '\\supseteq', '\\equiv', '\\propto', '\\mid', '\\nmid', '\\parallel', '\\nparallel', '\\prec', '\\preceq', '\\succ', '\\succeq', '\\models', '\\vdash', '\\dashv', '\\asymp', '\\simeq', '\\cong', '\\approxeq', '\\subsetneq', '\\supsetneq', '\\nsubseteq', '\\ni', '\\longmapsto', '\\Leftrightarrow', '\\leftrightarrow', '\\Longrightarrow', '\\hookrightarrow', '\\therefore', '\\because', '=', '<', '>']);
const ACCENT = new Set(['hat', 'bar', 'tilde', 'vec', 'dot', 'ddot']);
const ACCW = new RegExp('^([A-Za-z]|' + Object.keys(G).join('|') + ')(hat|bar|tilde)$'), NOACC = /^(what|that|chat|ghat|khat|shat|hhat)$/i;
// name(…): how each one is written in LaTeX (a = its arguments)
const br = (l, x, r) => /\\(frac|sum|int|prod|begin)/.test(x) ? '\\left' + l + ' ' + x + '\\right' + r : l + (/^\\/.test(l) ? ' ' : '') + x + r;
const CALL = {
  sqrt: a => '\\sqrt{' + a[0] + '}', root: a => a.length > 1 ? '\\sqrt[' + a[0] + ']{' + a[1] + '}' : '\\sqrt{' + a[0] + '}', frac: a => '\\frac{' + a[0] + '}{' + (a[1] || '\\square') + '}', binom: a => '\\binom{' + a[0] + '}{' + (a[1] || '\\square') + '}',
  hat: a => '\\hat{' + a[0] + '}', bar: a => '\\bar{' + a[0] + '}', tilde: a => '\\tilde{' + a[0] + '}', dot: a => '\\dot{' + a[0] + '}', ddot: a => '\\ddot{' + a[0] + '}', vec: a => a.length > 1 ? '\\begin{pmatrix}' + a.join(' \\\\ ') + '\\end{pmatrix}' : '\\vec{' + a[0] + '}', arrow: a => '\\vec{' + a[0] + '}', macron: a => '\\bar{' + a[0] + '}',
  overline: a => '\\overline{' + a[0] + '}', underline: a => '\\underline{' + a[0] + '}', abs: a => '\\left|' + a[0] + '\\right|', norm: a => '\\left\\|' + a[0] + '\\right\\|', floor: a => br('\\lfloor', a[0], '\\rfloor'), ceil: a => br('\\lceil', a[0], '\\rceil'), round: a => br('\\lfloor', a[0], '\\rceil'),
  scr: a => '\\mathscr{' + a[0] + '}', diaer: a => '\\ddot{' + a[0] + '}', grave: a => '\\grave{' + a[0] + '}', acute: a => '\\acute{' + a[0] + '}', breve: a => '\\breve{' + a[0] + '}', caron: a => '\\check{' + a[0] + '}', overbracket: a => '\\overbracket{' + a[0] + '}', cal: a => '\\mathcal{' + a[0] + '}', bb: a => '\\mathbb{' + a[0] + '}', bold: a => '\\boldsymbol{' + a[0] + '}', upright: a => '\\mathrm{' + a[0] + '}', italic: a => '\\mathit{' + a[0] + '}', frak: a => '\\mathfrak{' + a[0] + '}', sans: a => '\\mathsf{' + a[0] + '}', mono: a => '\\mathtt{' + a[0] + '}',
  pmod: a => '\\pmod{' + a[0] + '}', ind: a => 'I(' + a[0] + ')', indicator: a => 'I(' + a[0] + ')', cancel: a => '\\cancel{' + a[0] + '}', lr: a => a.join(', '), display: a => '\\displaystyle ' + a[0], limits: a => a[0], scripts: a => a[0], stretch: a => a[0],
  underbrace: a => '\\underbrace{' + a[0] + '}' + (a[1] ? '_{' + a[1] + '}' : ''), overbrace: a => '\\overbrace{' + a[0] + '}' + (a[1] ? '^{' + a[1] + '}' : ''),
  cases: a => '\\begin{cases}' + a.join(' \\\\ ') + '\\end{cases}',
};
// LaTeX commands whose argument is not math: copied exactly as written (number of {…} groups)
const RAWARG = { text: 1, textbf: 1, textit: 1, textrm: 1, textsf: 1, texttt: 1, mbox: 1, mathrm: 1, operatorname: 1, 'operatorname*': 1, begin: 1, end: 1, color: 1, tag: 1, label: 1, ref: 1, eqref: 1, hspace: 1, 'hspace*': 1, mathbb: 1, mathcal: 1, mathscr: 1, mathfrak: 1, mathbf: 1, mathsf: 1, mathtt: 1, mathit: 1, dimn: 1, href: 2, url: 1, rule: 2 };
const MATHARG = { frac: 2, dfrac: 2, tfrac: 2, cfrac: 2, binom: 2, dbinom: 2, tbinom: 2, overset: 2, underset: 2, stackrel: 2, sqrt: 1, vec: 1, hat: 1, bar: 1, tilde: 1, dot: 1, ddot: 1, check: 1, breve: 1, acute: 1, grave: 1, overline: 1, underline: 1, widehat: 1, widetilde: 1, overrightarrow: 1, overleftarrow: 1, boldsymbol: 1, bm: 1, pmb: 1, underbrace: 1, overbrace: 1, boxed: 1, cancel: 1, bcancel: 1, xcancel: 1, xrightarrow: 1, xleftarrow: 1, phantom: 1, hphantom: 1, vphantom: 1, pmod: 1, textcolor: 2, colorbox: 2, mathop: 1, mathrel: 1, mathbin: 1, mathord: 1, substack: 1, not: 1 };
const DECL = /^\s*\\(?:bf|rm|it|sf|tt|cal|displaystyle|textstyle|scriptstyle|scriptscriptstyle|color|large|Large|small)\b/;

// ---------------------------------------------------------------- reader
function braceEnd(s, i) { let d = 0; for (let k = i; k < s.length; k++) { if (s[k] === '\\') { k++; continue; } if (s[k] === '{') d++; else if (s[k] === '}' && --d === 0) return k; } return -1; }
function toTex(src) { // a formula said in English ("x squared plus 1") is read as what it says; the note keeps your words
  if (W && !/^\s*\\begin/.test(String(src || ''))) { const e = W.read(String(src || '').replace(/[\u200b\uFEFF]/g, '').replace(/\u00a0/g, ' ').trim(), { known }); if (e) { const r = shortToTex(e); if (!r.err) return r; } }
  return shortToTex(src);
}
function shortToTex(src) {
  const s = String(src == null ? '' : src).replace(/[\u200b\uFEFF]/g, '').replace(/\u00a0/g, ' ').trim();
  let p = 0, err = '', script = 0; const n = s.length;
  const latex = /\\[A-Za-z]/.test(s), fail = (m) => { if (!err) err = m; };
  const ws = () => { const a = p; while (p < n && /\s/.test(s[p])) p++; return p > a; };
  // join two pieces so that a command never runs into the letter after it
  const glue = (a, b, sp) => !a ? b : !b ? a : (/\\[A-Za-z]+$/.test(a) && /^[A-Za-z]/.test(b)) || sp ? a + ' ' + b : a + b;
  const word = () => { let k = p; while (k < n && /[A-Za-z]/.test(s[k])) k++; let w = s.slice(p, k);
    if (s[k] === '.' && !latex) { const m = s.slice(p).match(/^[A-Za-z]+(?:\.[a-z]+)+/); if (m && own(WORD, m[0])) return m[0]; } return w; };
  // one {…} group of a LaTeX command
  const group = () => { const e = braceEnd(s, p); if (e < 0) fail('a { is not closed'); p++; const x = seq('}'); if (s[p] === '}') p++; return x; };
  const rawGroup = () => { const e = braceEnd(s, p); const end = e < 0 ? n : e; if (e < 0) fail('a { is not closed'); const x = s.slice(p + 1, end); p = e < 0 ? n : end + 1; return x; };
  // comma-separated arguments after name( … ) ; rows for mat(a, b; c, d)
  const args = () => { const rows = [[]]; const at = p; p++; for (;;) { rows[rows.length - 1].push(seq('ARG').trim()); if (p >= n) { fail('a ( is not closed'); break; } const c = s[p++]; if (c === ')') break; if (c === ';') rows.push([]); } if (p === at) p++; return rows; };
  const splitFlat = (a) => a.length === 1 && a[0].length === 1 && !a[0][0] ? [['\\square']] : a;

  function command() { // at a backslash
    let k = p + 1; if (k >= n) { p = n; fail('a \\ on its own'); return { t: '\\backslash', k: 'atom' }; }
    if (!/[A-Za-z]/.test(s[k])) { // \, \{ \\ \| \% …
      const c = s[k]; p = k + 1; if (c === '/') return { t: '/', k: 'op' };
      if (c === '(' || c === ')' || c === '[' || c === ']') return { t: '', k: 'ws' }; // \( … \) typed inside a formula
      if (c === '\\') { let t = '\\\\'; if (s[p] === '[') { const e = s.indexOf(']', p); if (e > 0 && /^\[-?[\d.]+(pt|em|ex|mm|cm)\]$/.test(s.slice(p, e + 1))) { t += s.slice(p, e + 1); p = e + 1; } } return { t: t + ' ', k: 'op' }; }
      if (/[~^'`"=.]/.test(c)) { const a = /[A-Za-z{\\]/.test(s[p] || '') ? argument() : null; if (a != null) return { t: '\\' + { '~': 'tilde', '^': 'hat', "'": 'acute', '`': 'grave', '"': 'ddot', '=': 'bar', '.': 'dot' }[c] + '{' + a + '}', k: 'atom' }; }
      return { t: '\\' + c, k: /[,;:! ]/.test(c) ? 'sp' : /[{}|]/.test(c) ? 'delim' : 'atom' };
    }
    while (k < n && /[A-Za-z]/.test(s[k])) k++; let name = s.slice(p + 1, k); if (s[k] === '*' && (name === 'operatorname' || name === 'hspace')) { name += '*'; k++; } p = k;
    if (/^(left|right|middle|[bB]igg?[lrm]?)$/.test(name)) { ws(); const m = s.slice(p).match(/^(?:\\[A-Za-z]+|\\[{}|]|[()[\]|.\/<>])/) || s.slice(p).match(/^\{\s*(\\[A-Za-z]+|\\[{}|]|[()[\]|])\s*\}/); if (!m) { fail('\\' + name + ' needs a bracket after it'); return { t: '', k: 'ws' }; } p += m[0].length; return { t: '\\' + name + (m[1] || m[0]) + ' ', k: 'delim' }; }
    if (own(RAWARG, name)) { let t = '\\' + name; for (let q = 0; q < RAWARG[name]; q++) { ws(); if (s[p] === '{') t += '{' + rawGroup() + '}'; else if (p < n && /[A-Za-z]/.test(s[p]) && name !== 'begin') t += '{' + s[p++] + '}'; else { fail('\\' + name + ' needs { … }'); t += '{}'; } }
      if (name === 'begin' && /\{(array|alignedat|alignat\*?)\}$/.test(t)) { if (s[p] === '[') { const e = s.indexOf(']', p); if (e > 0) { t += s.slice(p, e + 1); p = e + 1; } } if (s[p] === '{') t += '{' + rawGroup() + '}'; }
      return { t, k: name === 'begin' || name === 'end' ? 'op' : 'atom', text: /^(text|mbox)/.test(name) }; }
    if (own(MATHARG, name)) { let t = '\\' + name; if ((name === 'sqrt' || /^x(right|left)arrow$/.test(name)) && s[p] === '[') { const e = s.indexOf(']', p); if (e > 0) { const q = p + 1; p = e + 1; t += '[' + toTex(s.slice(q, e)).tex + ']'; } }
      if (name === 'textcolor' || name === 'colorbox') { if (s[p] === '{') t += '{' + rawGroup() + '}'; if (s[p] === '{') t += '{' + group() + '}'; return { t, k: 'atom' }; }
      for (let q = 0; q < MATHARG[name]; q++) { const a = argument(); if (a == null) { fail('\\' + name + ' needs ' + (MATHARG[name] > 1 ? 'two parts: \\' + name + '{ }{ }' : 'something after it')); t += '{\\square}'; } else t += '{' + a + '}'; }
      return { t, k: 'atom' }; }
    if (name === 'limits' || name === 'nolimits') return { t: '\\' + name, k: 'post' };
    if (name === 'el') return { t: '\\ell', k: 'atom' };
    return { t: '\\' + name, k: REL.has('\\' + name) ? 'op' : 'atom', name };
  }
  function argument() { // the argument of a LaTeX command: {…}, a command, or one character
    ws(); if (p >= n) return null; if (s[p] === '{') return group(); if (s[p] === '\\') { const c = command(); return c.t; }
    if (/[)}\]&_^]/.test(s[p])) return null; if (/[A-Za-z0-9]/.test(s[p])) return s[p++]; const a = atom(); return a ? a.t : null;
  }
  // after _ or ^ : {…}, (…), a number, a word, a command, + - * alone, or -x
  function scriptArg(kind, base) {
    const sp = ws(); if (p >= n || (sp && kind === '^' && /[=<>)\]}]/.test(s[p]))) { fail('something is missing after ' + kind); return '\\square'; }
    script++; try {
      const c = s[p];
      if (c === '{') { const shut = braceEnd(s, p) > 0, x = group(); return x.trim() ? x : shut ? '' : '\\square'; }
      if (c === '(') { { const m = s.slice(p).match(/^\(([A-Za-z]|\d+)\)/); if (m && (kind === '_' ? base : /^[fgh]$/.test(base))) { p += m[0].length; return m[0]; } } // X_(n), f^(k): one symbol in brackets keeps them
        p++; const x = seq('BR'); if (s[p] === ')') p++; else if (p < n) p++; else fail('a ( is not closed'); return x || '\\square'; }
      if (/[)\]},;&]/.test(c)) { fail('something is missing after ' + kind); return '\\square'; }
      if (c === '*' || c === '′') { p++; return '*'; }
      if (c === "'") { p++; return '\\prime'; }
      let neg = ''; if (/[-+−]/.test(c)) { p++; neg = c === '+' ? '+' : '-'; if (p >= n || /[\s)\]},;=]/.test(s[p]) || (/[_^]/.test(s[p]))) return neg; if (s[p] === '-' || s[p] === '+') return neg; }
      if (neg && base === 'e' && kind === '^') { let x = neg; while (p < n && !/[\s,;=<>)\]}&]/.test(s[p])) { const q = p; const it = item(); if (it) x = glue(x, it.t); if (p === q) p++; } return x; } // e^-x^2/2
      if (/[0-9]/.test(s[p])) { const m = s.slice(p).match(/^\d+(?:\.\d+)?/)[0]; p += m.length; let x = neg + m; if ((kind === '_' || base === 'e' || neg) && /^[A-Za-z](?![A-Za-z(])/.test(s.slice(p))) { x += s[p++]; } return x; }
      if (/[A-Za-z]/.test(s[p])) {
        const w = word();
        if (w === 'inf' && kind === '^') { p += 3; return neg + '\\infty'; }
        if (own(WORD, w) || w.length === 1) { p += w.length; let x = w.length === 1 ? w : WORD[w]; if (base === 'e' && s[p] === '(') { const a = seqParen(); x += a; } while (s[p] === "'") { x += "'"; p++; } return neg + x; }
        { const a = w.match(ACCW); if (a && !NOACC.test(w)) { p += w.length; return neg + '\\' + a[2] + '{' + (a[1].length > 1 ? G[a[1]] : a[1]) + '}'; } }
        if (kind === '^' && /^T[A-Za-z]/.test(w) && base !== 'e') { p++; return neg + 'T'; } // x^TAx
        if (s[p + w.length] === kind && w.length < 4) { p++; return neg + w[0]; } // s_is_j
        if (s[p + w.length] === '(' && own(CALL, w)) { const a = atom(); return neg + a.t; }
        p += w.length; return neg + (w.length <= 3 && !GLUE.has(w) ? w : '\\text{' + w + '}');
      }
      const a = atom(); if (!a) { fail('something is missing after ' + kind); return '\\square'; } return neg + a.t;
    } finally { script--; }
  }
  const seqParen = () => { const a = s[p] === '(' || s[p] === '[' ? bracket() : null; return a ? a.t : ''; };
  // ( … ) or [ … ], closed by either kind (half-open intervals)
  function bracket() {
    const p0 = p, o = s[p++]; const inner = seq('BR'); let c = ''; if (p < n) c = s[p++]; else fail('a ' + o + ' is not closed');
    let x = inner; { const top = bars(x); if (top.length === 1 && top[0] > 0 && x.slice(top[0] + 1).trim() && x.slice(0, top[0]).trim()) x = x.slice(0, top[0]).trimEnd() + ' \\mid ' + x.slice(top[0] + 1).trimStart(); } // P(A | B)
    if (o === '(' && c === ')' && /\bchoose\b/.test(s.slice(p0, p)) && !/[A-Za-z)]/.test(s[p0 - 1] || '') && /^\\binom\{/.test(x) && braceEnd(x, braceEnd(x, 6) + 1) === x.length - 1) return { t: x, k: 'atom', inner: null, paren: 1 }; // (n choose k): the binomial has its own brackets
    const big = !script && c && /\\(d?frac|sum|int|prod|big(?:cup|cap)|begin)/.test(x) && !/\\\\|&/.test(x.replace(/\\begin\{(\w+\*?)\}[\s\S]*?\\end\{\1\}/g, ''));
    return { t: big ? '\\left' + o + x + '\\right' + c : o + x + c, k: 'atom', inner: c === ')' && o === '(' ? x : null, paren: 1 };
  }
  // places of a single | at the top level of a piece of LaTeX
  function bars(x) { const out = []; let d = 0; for (let k = 0; k < x.length; k++) { const c = x[k]; if (c === '\\') { if (/^\\(left|right|[bB]igg?[lrm]?)\|/.test(x.slice(k))) return []; k++; continue; } if ('({['.includes(c)) d++; else if (')}]'.includes(c)) d--; else if (c === '|' && !d) out.push(k); } return out; }
  function atom() {
    if (p >= n) return null; const c = s[p];
    if (c === '\\') return command();
    if (c === '(' || c === '[') {
      if (c === '[' && /^\[\s*\[/.test(s.slice(p))) { const m = matrix(); if (m) return m; }
      return bracket(); }
    if (c === ')' || c === ']') { p++; return { t: c, k: 'delim' }; }
    if (c === '}') { p++; fail('an extra }'); return { t: '\\}', k: 'delim' }; }
    if (c === '{') { // a set, unless this is LaTeX using { } to group
      const e = braceEnd(s, p), body = s.slice(p + 1, e < 0 ? n : e);
      const grp = DECL.test(body) || !body.trim() || (latex && !(/[,:|]|\\mid|\.\.\.|\\[lc]?dots|(^|\s)in\s/.test(body.replace(/\{[^{}]*\}/g, '')))) || /\\over\b/.test(body) || (/^[_^]/.test(s.slice(e + 1)) && e > 0 && !/[,:|]/.test(body));
      const x = group(); return grp ? { t: '{' + x + '}', k: 'atom', inner: x } : { t: /\\(frac|sum|int|prod)/.test(x) && e > 0 && !script ? '\\left\\{' + x + '\\right\\}' : '\\{' + x + '\\}', k: 'atom' }; }
    if (c === '"') { let e = s.indexOf('"', p + 1); if (e < 0) { e = n; fail('a " is not closed'); } const v = s.slice(p + 1, e).replace(/([%&#$_{}])/g, '\\$1'); const L = p > 0 && /[A-Za-z0-9)\]}\s]/.test(s[p - 1]) && /^[A-Za-z]{2}/.test(v), R = e + 1 < n && /[\sA-Za-z0-9(]/.test(s[e + 1]) && /[A-Za-z,;:]$/.test(v); p = e + 1; return { t: '\\text{' + (L && !script ? ' ' : '') + v + (R && !script ? ' ' : '') + '}', k: 'atom', text: 1 }; }
    if (/[0-9]/.test(c)) { const m = s.slice(p).match(/^\d+(?:[.,]\d+)*/)[0]; const v = /,/.test(m) && !/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(m) ? m.match(/^\d+(?:\.\d+)?/)[0] : m; p += v.length; return { t: v.replace(/,/g, '{,}'), k: 'atom' }; }
    if (/[A-Za-z]/.test(c)) return ident();
    if (c === '$') { p++; return { t: '', k: 'ws' }; }
    if (c === '%' || c === '#') { p++; return { t: '\\' + c, k: 'atom' }; }
    if (c === '&') { p++; return { t: '&', k: 'op' }; }
    if (c === '√') { p++; ws(); const a = s[p] === '(' ? bracket() : atom(); if (!a) fail('something is missing after √'); return { t: '\\sqrt{' + (a ? a.inner != null ? a.inner : a.t : '\\square') + '}', k: 'atom' }; }
    { const i = SUPD.indexOf(c), j = SUBD.indexOf(c); if (i >= 0 || j >= 0) { const D = i >= 0 ? SUPD : SUBD, N = i >= 0 ? SUPN : SUBN; let v = ''; while (p < n && D.includes(s[p])) v += N[D.indexOf(s[p++])]; return { t: (i >= 0 ? '^{' : '_{') + v + '}', k: 'post' }; } }
    for (const y of SYM1[c] || []) if (s.startsWith(y, p)) { p += y.length; const t = SYM[y];
      if (REL.has(t) || y === '->') return arrow(t);
      if (y === '*' && (p >= n || /[)\],;}]/.test(s[p]) || (/\s/.test(s[p]) && !/\s/.test(s[p - 2] || ' ')))) return { t: '^{*}', k: 'post' }; // x* , β*
      return { t, k: /^\\(alpha|[a-zA-Z]*(?:eta|gamma|delta|psi|phi|chi|mu|nu|xi|pi|rho|sigma|tau|omega|Omega|Sigma|lambda|Lambda|kappa|epsilon|infty|emptyset|ell|mathbb\{.\}|partial|nabla|sum|prod|int|bigcup|bigcap))$/.test(t) ? 'atom' : t === '\\|' || t === '::' ? 'delim' : 'op' }; }
    if (c === '=' || c === '<' || c === '>') { p++; return arrow(c); }
    const cp = String.fromCodePoint(s.codePointAt(p)); p += cp.length;
    if (cp === '/') return { t: '/', k: 'op' };
    return { t: cp, k: /[-+,;:|]/.test(cp) ? 'op' : 'atom' };
  }
  // ->^d, ~^iid, =^d : the label goes above
  function arrow(t) {
    if (s[p] !== '^' || !/^(=|\\sim|\\to|\\leftarrow|\\longrightarrow|\\Rightarrow)$/.test(t)) return { t, k: 'op' };
    p++; let l; const m = s.slice(p).match(/^(?:\{|\(|")?\s*(a\.s\.|i\.i\.d\.|iid|as)\s*(?:\}|\)|")?/); if (m) { p += m[0].length; l = '\\text{' + (m[1] === 'as' ? 'a.s.' : m[1]) + '}'; } else l = scriptArg('^', '');
    let lo = ''; if (s[p] === '_') { p++; lo = scriptArg('_', ''); }
    return { t: t === '\\to' || t === '\\longrightarrow' ? '\\xrightarrow' + (lo ? '[' + lo + ']' : '') + '{' + l + '}' : t === '\\leftarrow' ? '\\xleftarrow{' + l + '}' : '\\overset{' + l + '}{' + t + '}', k: 'op' };
  }
  function matrix() { // [[1, 2], [3, 4]]
    let d = 0, e = -1; for (let k = p; k < n; k++) { if ('([{'.includes(s[k])) d++; else if (')]}'.includes(s[k]) && --d === 0) { e = k; break; } } if (e < 0) return null;
    const p0 = p; p++; const rows = []; while (p < e) { ws(); if (s[p] !== '[') { p = p0; return null; } p++; const row = []; for (;;) { row.push(seq('ROW').trim()); if (s[p] === ',') { p++; continue; } if (s[p] === ']') p++; break; } rows.push(row.join(' & ')); ws(); if (s[p] === ',') p++; else if (p < e) { p = p0; return null; } ws(); }
    p = e + 1; if (rows.length === 1 && !/&/.test(rows[0]) ) return { t: '[[' + rows[0] + ']]', k: 'atom' }; return { t: '\\begin{bmatrix}' + rows.join(' \\\\ ') + '\\end{bmatrix}', k: 'atom' };
  }
  function ident() {
    const w = word(), nx = s[p + w.length]; let m;
    if (w.length === 1) { p++; return { t: w, k: 'atom', base: w }; }
    const call = nx === '(' || (nx === ' ' && s[p + w.length + 1] === '(' && /^(sqrt|cases|mat|binom|frac|root|abs|norm)$/.test(w));
    if (call && (own(CALL, w) || w === 'mat' || w === 'op' || w === 'text' || w === 'attach' || w === 'accent')) {
      p += w.length; if (s[p] === ' ') p++;
      if (w === 'op' || w === 'text') { let d = 0, e = p; for (; e < n; e++) { if (s[e] === '(') d++; else if (s[e] === ')' && !--d) break; } const v = s.slice(p + 1, e).replace(/^"|"$/g, ''); if (e >= n) fail('a ( is not closed'); p = Math.min(n, e + 1); return { t: (w === 'op' ? '\\operatorname{' : '\\text{') + v + '}', k: 'atom' }; }
      const at = p, a = splitFlat(args());
      if (w === 'mat') return { t: '\\begin{pmatrix}' + a.map(r => r.join(' & ')).join(' \\\\ ') + '\\end{pmatrix}', k: 'atom' };
      if (w === 'accent') return { t: '\\' + (ACCENT.has(s.slice(at).match(/,\s*(\w+)\s*\)/) ? RegExp.$1 : '') ? RegExp.$1 : 'hat') + '{' + a[0][0] + '}', k: 'atom' };
      if (w === 'attach') { const kv = {}; for (const x of a[0].slice(1)) { const q = x.match(/^(t|b|tr|br|tl|bl)\s*:\s*([\s\S]*)$/) || x.match(/^\\?(t|b|tr|br|tl|bl|text\{t\}|text\{b\})\s*:\s*([\s\S]*)$/); if (q) kv[q[1]] = q[2]; } let t = a[0][0]; if (kv.t) t = '\\overset{' + kv.t + '}{' + t + '}'; if (kv.b) t = '\\underset{' + kv.b + '}{' + t + '}'; if (kv.bl || kv.tl) t = '{}' + (kv.bl ? '_{' + kv.bl + '}' : '') + (kv.tl ? '^{' + kv.tl + '}' : '') + t; if (kv.br) t += '_{' + kv.br + '}'; if (kv.tr) t += '^{' + kv.tr + '}'; return { t, k: 'atom' }; }
      return { t: CALL[w](a[0].map(x => x || '\\square')), k: 'atom', arrow: w === 'stretch' }; }
    if (own(CALL, w) && /^(sqrt|hat|bar|vec|cal|bb|bold|abs|norm)$/.test(w) && nx === ' ') { // sqrt n, hat theta, cal F
      const q = p; p += w.length; ws(); if (/[A-Za-z0-9\\(]/.test(s[p] || '')) { const a = atom(); return { t: CALL[w]([a.inner != null ? a.inner : a.t]), k: 'atom' }; } p = q; }
    if (w === 'Prob' && nx === '(') { p += 4; return { t: 'P', k: 'atom', base: 'P' }; }
    if (w === 'inf' && /(?:[-+=>^,(→]|\bto)\s*$/.test(s.slice(0, p)) && /^\s*(?:$|[)\]},])/.test(s.slice(p + 3))) { p += 3; return { t: '\\infty', k: 'atom' }; } // [0, inf), n -> inf; inf S stays the infimum
    if (/^degrees?$/.test(w) && /\d\s*$/.test(s.slice(0, p))) { p += w.length; return { t: '^{\\circ}', k: 'post' }; } // 45 degrees
    if ((w === 'EE' || w === 'AA') && /^ [a-z](?:_\w)?(?: in\b|$|[,:)])/.test(s.slice(p + 2))) { p += 2; return { t: w === 'EE' ? '\\exists' : '\\forall', k: 'atom', name: 'forall', wd: 'forall' }; } // EE x in A, as in AsciiMath
    if (w === 'var' && nx === '(') { p += 3; return { t: '\\Var', k: 'atom', base: 'Var' }; }
    if ((w === 'cup' || w === 'union' || w === 'cap' || w === 'inter') && nx === '_') { p += w.length; return { t: /^(cup|union)$/.test(w) ? '\\bigcup' : '\\bigcap', k: 'atom', name: 'sum' }; }
    if ((m = w.match(ACCW)) && !NOACC.test(w)) { p += w.length; return { t: '\\' + m[2] + '{' + (m[1].length > 1 ? G[m[1]] : m[1]) + '}', k: 'atom' }; }
    if (own(WORD, w)) { p += w.length; const t = WORD[w]; if (w === 'dot' || w === 'tilde') { /* postfix accents are read in seq() */ } return { t, k: REL.has(t) || /^\\(cup|cap|setminus|cdot|times|div|circ|otimes|oplus|ominus|odot|oslash|sqcup|sqcap|uplus|ast|star|land|lor|bmod|pm|mp|perp|indep|iid|eqd|mapsto)$/.test(t) ? 'op' : 'atom', name: w, wd: w }; }
    p += w.length;
    if (DIST.has(w) || ACRO.has(w)) return { t: '\\mathrm{' + w + '}', k: 'atom', base: w };
    if (/^d[A-Za-z]$/.test(w)) return { t: w, k: 'atom', dx: 1 };
    if (/^[A-Z]+$/.test(w)) return { t: w, k: 'atom', prodl: w.length > 1 }; // AB, X'X …: a product
    if (w === 'hat' || w === 'bar') return { t: '\\text{' + w + '}', k: 'words', wd: w }; // "theta hat" is put together in seq()
    if (GLUE.has(w)) return { t: '\\text{' + w + '}', k: 'words', wd: w };
    if (w.length <= 3) return { t: w, k: 'atom' };
    if (nx === '(') return { t: '\\operatorname{' + w + '}', k: 'atom' };
    return { t: '\\text{' + w + '}', k: 'words', wd: w };
  }
  const PRE = /^\\(partial|nabla)$/;
  // an atom with everything attached to it: scripts, primes, !, (…) right after it
  function item() {
    let a = atom(); if (!a) return null; if (a.k === 'op' || a.k === 'ws' || a.k === 'sp') return a;
    if (PRE.test(a.t)) { if (s[p] === '^') { p++; const x = scriptArg('^', ''); a = Object.assign({}, a, { t: a.t + '^{' + x + '}' }); } const q = p; ws(); if (p < n && /[A-Za-z0-9\\(α-ωΑ-Ω]/.test(s[p]) && !/^(in|to)\b/.test(s.slice(p))) { const b = item(); if (b && b.k === 'atom') { a = { t: glue(a.t, b.t), k: 'atom', base: '' }; } else { p = q; } } else p = q; }
    let sub = 0, sup = 0; const base = a.base || (a.t.length === 1 ? a.t : '');
    if (a.k === 'post') { a = { t: a.t, k: 'atom' }; }
    for (;;) {
      const c = s[p];
      if (c === '_' || c === '^') { p++; const x = scriptArg(c, base); if (!x) continue; if ((c === '_' && sub) || (c === '^' && sup)) { a = { t: '{' + a.t + '}', k: 'atom' }; sub = sup = 0; } if (c === '_') sub = 1; else sup = 1; a = Object.assign({}, a, { t: a.t + c + (x.length === 1 || /^\\[A-Za-z]+$/.test(x) ? (x.length === 1 ? x : '{' + x + '}') : '{' + x + '}'), inner: null, k: 'atom', words: 0 }); continue; }
      if (c === "'" || c === '’' || c === '′') { p++; if (sup) { a = { t: '{' + a.t + '}', k: 'atom' }; sup = 0; } a = Object.assign({}, a, { t: a.t + "'", inner: null }); continue; }
      if (c === '!' && s[p + 1] !== '=') { p++; a = Object.assign({}, a, { t: a.t + '!', inner: null }); continue; }
      if (SUPD.includes(c || '~') || SUBD.includes(c || '~')) { const x = atom(); a = Object.assign({}, a, { t: a.t + x.t, inner: null }); continue; }
      if (c === '*' && a.k === 'atom' && (p + 1 >= n || /[\s)\],;}=]/.test(s[p + 1])) && !sup && !(/\s/.test(s[p + 1] || '') && /\s/.test(s[p - 1] || ''))) { p++; sup = 1; a = Object.assign({}, a, { t: a.t + '^{*}', inner: null }); continue; }
      if ((c === '(' || c === '[') && a.k === 'atom' && !a.paren && !a.text && !/[0-9]$/.test(a.t.replace(/[_^](\{[^{}]*\}|.)/g, '')) && !/^\[\s*\[/.test(s.slice(p))) { // f(x), E[X], \Var(X)
        const isE = c === '[' && /^E[_^]?/.test(a.t) && base === 'E'; const b = bracket(); a = Object.assign({}, a, { t: (isE ? a.t.replace(/^E/, '\\mathbb{E}') : a.t) + b.t, inner: null, paren: 0, called: 1 }); sub = sup = 0; continue; }
      if (c === '\\' && /^\\(no)?limits(?![A-Za-z])/.test(s.slice(p))) { const x = command(); a = Object.assign({}, a, { t: a.t + x.t }); continue; }
      break;
    }
    return a;
  }
  // a run of items up to a closing bracket / separator
  function seq(stop) {
    const L = []; let sp = false;
    const last = () => { let k = L.length - 1; while (k >= 0 && L[k].k === 'ws') k--; return k; };
    while (p < n) {
      const c = s[p];
      if (stop === '}' ? c === '}' : stop === 'BR' ? c === ')' || c === ']' : stop === 'ARG' ? c === ')' || c === ',' || c === ';' : stop === 'ROW' ? c === ',' || c === ']' : false) break;
      if (stop === 'BR' && c === '}') break; if (stop === '}' && c === ']' ) { /* a lone ] inside { } */ }
      if (ws()) { if (L.length) L.push({ t: '', k: 'ws' }); continue; }
      if (c === '/' && !script) { // a/b → a fraction
        const k = last(); const it = L[k]; const p0 = p; p++;
        if (it && (it.k === 'atom' || it.k === 'words' || (it.t === '|' && k > 0))) {
          let from = k; if (it.t === '|') { from = k - 1; while (from >= 0 && L[from].t !== '|') from--; if (from < 0) from = k; }
          ws(); let den = p < n && !/[)\]},;&=]/.test(s[p]) ? item() : null; let neg = ''; if (den && (den.t === '-' || den.t === '+')) { neg = den.t; ws(); den = item(); }
          if (den && den.t === '|') { let x = '|'; for (;;) { ws(); if (p >= n) break; const y = item(); if (!y) break; x = glue(x, y.t); if (y.t === '|') break; } den = { t: x, k: 'atom' }; }
          if (!den) fail('something is missing after /');
          const un = (x) => x.inner != null ? x.inner : x.t; const num = from === k ? un(it) : L.slice(from, k + 1).map(x => x.t).join(''); L.length = from; L.push({ t: '\\frac{' + num.trim() + '}{' + neg + (den ? un(den).trim() : '\\square') + '}', k: 'atom', paren: 1, inner: null }); continue; }
        p = p0 + 1; L.push({ t: '/', k: 'op' }); if (!it) fail('something is missing before /'); continue; }
      const q = p; let it = item(); if (!it) break; if (p === q) { p++; continue; }
      if (it.wd && ACCENT.has(it.wd) && it.wd !== 'dot' && !latex) { const k = last(); if (k >= 0 && L[k].k === 'atom' && !L[k].paren && /^(?:[A-Za-z]|\\[A-Za-z]+)$/.test(L[k].t) && it.wd === 'tilde' ? (p >= n || /[\s)\],^_=]/.test(s[p])) && !/^\s*[A-Za-z]+\s*\(/.test(s.slice(p)) : k >= 0) { L.length = k + 1; L[k] = { t: '\\' + it.wd + '{' + L[k].t + '}', k: 'atom' }; continue; } } // theta hat
      if ((it.wd === 'hat' || it.wd === 'bar') && !own(WORD, it.wd)) it = { t: it.t, k: 'words', wd: it.wd };
      if (it.wd === 'choose') { const k = last(); ws(); const b = k >= 0 && p < n ? item() : null; if (b) { const a = L[k]; L.length = k; L.push({ t: '\\binom{' + (a.inner != null ? a.inner : a.t) + '}{' + (b.inner != null ? b.inner : b.t) + '}', k: 'atom', paren: 1 }); continue; } }
      if (it.dx && L.length && L[L.length - 1].k === 'ws' && L.some(x => /^\\i*int/.test(x.t))) it = { t: '\\,' + it.t, k: 'atom' };
      if (it.wd === 'prime') { const k = last(); if (k >= 0) { L.length = k + 1; L[k] = Object.assign({}, L[k], { t: L[k].t + "'", inner: null }); continue; } }
      L.push(it);
    }
    // words next to each other make one \text{…}, with spaces around it
    let out = ''; for (let k = 0; k < L.length; k++) { const it = L[k]; if (it.k === 'ws') { sp = true; continue; }
      if (it.k === 'words') { const ws_ = [it.wd]; let e = k; for (let j = k + 1; j < L.length; j++) { if (L[j].k === 'ws') continue; if (L[j].k === 'words') { ws_.push(L[j].wd); e = j; } else break; } let more = false; for (let j = e + 1; j < L.length; j++) if (L[j].k !== 'ws') more = L[j]; const nxt = L.slice(e + 1).find(x => x.k !== 'ws');
        const single = ws_.length === 1 && !GLUE.has(ws_[0]); out = glue(out, '\\text{' + (out && sp && !(single && /[(=[]$/.test(out)) ? ' ' : '') + ws_.join(' ') + (nxt && L[e + 1].k === 'ws' && !(single && /^[=<>]|^\\(le|ge)/.test(nxt.t)) ? ' ' : '') + '}'); k = e; sp = false; continue; }
      out = glue(out, it.t, sp && !/\s$/.test(out)); sp = false; }
    return out;
  }
  let tex = ''; for (let guard = 0; p < n && guard < 200; guard++) { const x = seq(''); tex = tex ? tex + ' ' + x : x; if (p < n) { tex += s[p] === '}' ? '\\}' : s[p]; if (s[p] === '}') fail('an extra }'); p++; } }
  if (/&/.test(tex.replace(/\\begin\{(\w+\*?)\}[\s\S]*\\end\{\1\}|\\&/g, ''))) tex = '\\begin{aligned}' + tex + '\\end{aligned}';
  { const o = (tex.match(/\\left(?![a-z])/g) || []).length, c = (tex.match(/\\right(?![a-z])/g) || []).length; if (o !== c) fail(o > c ? '\\left has no \\right' : '\\right has no \\left'); }
  return { tex: tex.trim(), err };
}

// ---------------------------------------------------------------- math typed in an ordinary sentence
// A deliberately small grammar: only notation nobody would write in English. Everything else stays the words you typed.
const FN = new Set('log ln exp sin cos tan sinh cosh tanh max min sup inf lim limsup liminf argmax argmin det tr rank sqrt abs norm hat bar tilde vec Var Cov Corr Pr SD binom frac floor ceil cal bb sum prod integral int bigunion biginter'.split(' '));
const CONST = new Set('oo infinity infty RR NN ZZ QQ CC emptyset'.split(' '));
const TWO = new Set('ab ad ah am an as at ax be by do dr eg em en ex go ha he hi ho id ie if in is it la lo ma me mr ms my no of oh ok on or ow ox pa pi re sh so st to tv uh um up us vs we ye yo'.split(' ')); // two letters that are words, not a product
const GREEKW = new RegExp('^(?:' + Object.keys(G).sort((a, b) => b.length - a.length).join('|') + ')(?![A-Za-z])');
const ACCWP = new RegExp('^(?:[A-Za-z]|' + Object.keys(G).join('|') + ')(?:hat|bar|tilde)(?![A-Za-z])');
const RELP = /^(?:<=>|<->|->|=>|<=|>=|!=|:=|~~|[=<>~≤≥≠≈∼→⇒∈⊂⊆])/, OPP = /^(?:\+-|[-+−*·×/±∪∩])/;
const ATOM0 = 0xE100, isAtomC = (c) => c != null && c.charCodeAt(0) >= ATOM0 && c.charCodeAt(0) < ATOM0 + 256; // a formula already in the sentence is one character
// reads all of t as one expression; null when any of it isn't math. ev = what makes it certain, maybe = a guess (x_train)
function readMath(t) {
  let p = 0, d = 0; const n = t.length; const f = { ev: 0, rel: 0, letter: 0, maybe: 0, atoms: 0, ops: 0, dots: 0, comma: 0, prod: 0, lastArticle: 0 };
  const sp = () => { const a = p; while (t[p] === ' ') p++; return p > a; };
  const list = (close) => { d++; for (;;) { sp(); if (t[p] === close || (close !== '}' && /[)\]]/.test(t[p] || ''))) { p++; d--; return true; } if (!expr(1)) return false; sp(); if (t[p] === ',' || t[p] === ';' || t[p] === '|' || t[p] === ':' || t[p] === '∣') { p++; continue; } if (close === '}' ? t[p] !== '}' : !/[)\]]/.test(t[p] || '')) return false; } };
  function base() {
    const c = t[p]; let m; f.lastArticle = 0; if (c == null) return 0;
    if (isAtomC(c)) { p++; f.atoms++; f.letter = 1; return 3; }
    if (c === '\\') { m = t.slice(p).match(/^\\[A-Za-z]+\*?/); if (!m) return 0; p += m[0].length; while (t[p] === '{' || (t[p] === '[' && /^\\(sqrt|xrightarrow)$/.test(m[0]))) { const e = t[p] === '[' ? t.indexOf(']', p) : braceEnd(t, p); if (e < 0) return 0; p = e + 1; } if (/^\\(hat|bar|tilde|vec|mathbb|mathcal|mathbf|frac|sqrt|dot)$/.test(m[0]) && t[p - 1] !== '}') { sp(); if (/^\\?[A-Za-z]/.test(t.slice(p))) { m = t.slice(p).match(/^\\?[A-Za-z]+/); p += m[0][0] === '\\' ? m[0].length : 1; } else return 0; } f.ev = 1; f.letter = 1; return 3; }
    if (c === '(' || c === '[') { p++; if (/^\s*[)\]]/.test(t.slice(p))) return 0; return list(')') ? 2 : 0; }
    if (c === '{') { p++; return list('}') ? 2 : 0; }
    if (c === '|' && d < 6) { const dd = t[p + 1] === '|' ? 2 : 1; p += dd; sp(); d++; const ok = expr(0); d--; sp(); if (!ok || t.slice(p, p + dd) !== '|'.repeat(dd)) return 0; p += dd; return 2; }
    if ((m = t.slice(p).match(/^(?:\.{3}|…)/))) { p += m[0].length; f.dots = 1; return 1; }
    if ((m = t.slice(p).match(/^(?:\d{1,3}(?:,\d{3})+|\d+)?(?:\.\d+)?%?/)) && m[0]) { p += m[0].length; return /^(?:st|nd|rd|th|s)(?![A-Za-z])/.test(t.slice(p)) ? 0 : 1; }
    if (/[α-ωΑ-Ωϕϵℝℕℤℚℂ𝔼ℙ∞∅ℓ∂∇]/u.test(c)) { p++; f.letter = 1; return 2; }
    if ((m = t.slice(p).match(GREEKW)) || ((m = t.slice(p).match(ACCWP)) && !NOACC.test(m[0]))) { p += m[0].length; f.letter = 1; return 2; }
    if ((m = t.slice(p).match(/^[A-Za-z]+/))) {
      const w = m[0];
      if (CONST.has(w)) { p += w.length; f.letter = 1; return 2; }
      if (FN.has(w) || DIST.has(w)) { const nx = t[p + w.length]; if (nx === '(' || nx === '[' || nx === '_' || nx === '^') { p += w.length; f.fn = 1; return 4; } if (nx === ' ' && /^(log|ln|exp|sin|cos|tan|det|tr)$/.test(w)) { p += w.length; sp(); f.letter = 1; return term() ? 2 : 0; } return 0; }
      if (w.length === 1) { p++; f.letter = 1; f.lastArticle = w === 'a' || (w === 'I' && !/[A-Z]/.test(t.slice(0, p - 1))) ? 1 : 0; return /^[aAI]$/.test(w) ? 5 : 2; }
      if (w.length === 2 && !TWO.has(w) && !/^[A-Z][a-z]$/.test(w)) { p += 2; f.letter = 1; f.prod = 1; return 2; } // mx + b
      return 0; }
    return 0;
  }
  function script(b, k) {
    const c = t[p]; let m; if (c == null || c === ' ') return 0;
    if (c === '{') { const e = braceEnd(t, p); if (e < 0) return 0; p = e + 1; return 1; }
    if (c === '(') { let q = 0, e = p; for (; e < n; e++) { if (t[e] === '(') q++; else if (t[e] === ')' && !--q) break; } if (e >= n || e === p + 1) return 0; p = e + 1; return 1; }
    if (c === '\\') { m = t.slice(p).match(/^\\[A-Za-z]+/); if (!m) return 0; p += m[0].length; return 1; }
    if (k === '^' && /^(?:st|nd|rd|th)(?![A-Za-z])/.test(t.slice(p))) return 0;
    if (k === '^' && /^[-−+*](?=[\s)\],}=]|$)/.test(t.slice(p))) { p++; return 1; }
    if ((m = t.slice(p).match(/^[-−]?(?:\d+[a-z]?(?![A-Za-z])|\d+)/))) { p += m[0].length; return 1; }
    if (/^[-−]/.test(t.slice(p))) p++;
    if (/^[α-ωΑ-Ω∞*]/.test(t[p] || '')) { p++; return 1; }
    if ((m = t.slice(p).match(GREEKW)) || (m = t.slice(p).match(/^(?:max|min|obs|new|old|inf|sup|MLE|MAP|OLS|oo|infty|infinity|true)(?![A-Za-z])/))) { p += m[0].length; return 1; }
    if ((m = t.slice(p).match(/^[A-Za-z]+/))) { const w = m[0]; if (t[p + w.length] === '_' && w.length > 2) return 0; p += w.length; if (w.length > 2 && !(k === '^' && b === 'e')) f.maybe = 1; return 1; }
    return 0;
  }
  function term() {
    sp(); if (/[-−+]/.test(t[p] || '') && /[^\s]/.test(t[p + 1] || '')) p++;
    const s0 = p; let b = base(); if (!b) return 0; let nt = 0;
    for (;;) {
      const c = t[p], pre = t.slice(s0, p); if (c == null) break;
      if (c === '_' || c === '^') { if (c === '_' && b === 1) return 0; if (!f.rel && /^[A-Za-z]{2}$/.test(pre) && !own(G, pre)) f.unit = 1; p++; if (!script(pre, c)) return 0; if (!f.unit) f.ev = 1; f.lastArticle = 0; nt++; if (b === 4) f.fn = 0; b = 2; continue; }
      if (c === "'" || c === '’') { if (/^['’](s|re|ll|ve|t|d|m)(?![A-Za-z])/.test(t.slice(p)) && !/^['’]t(?=[(_^])/.test(t.slice(p))) return 0; p++; continue; }
      if (c === '!' && t[p + 1] !== '=' && (p + 1 >= n || /[\s)\],*/+-]/.test(t[p + 1])) && !/^\d+$/.test(pre)) { p++; continue; }
      if (c === '(' || c === '[') { if (b === 1 || /^\s*[)\]]/.test(t.slice(p + 1))) return 0; const art = b === 5; if (/^[b-d]$/.test(pre) && /^\(\d+\)/.test(t.slice(p))) return 0; p++; if (!list(c === '(' ? ')' : ']')) return 0; if (!art && (b === 4 || (b === 2 && !/^[([{|]/.test(pre)))) { f.ev = 1; f.fn = 0; } f.lastArticle = 0; b = 2; nt++; continue; }
      if (/[A-Za-z0-9α-ωΑ-Ω\\{]/.test(c) || isAtomC(c)) { // 2x, x_iy_i
        if (!/^\d+(\.\d+)?$/.test(pre) && !nt) return 0; const q = base(); if (!q || q === 1) return 0; b = q === 4 ? 4 : 2; nt++; continue; }
      break;
    }
    if (b === 4 && f.fn) return 0; // "max", "log" on their own are words
    return 1;
  }
  function expr(inner) {
    if (!term()) return 0;
    for (;;) {
      const a = p, s1 = sp(); if (p >= n) return 1; const r = t.slice(p); let m = r.match(RELP); const rel = !!m; if (!m) m = r.match(OPP);
      if (!m) { if (!inner && t[p] === ',') { p++; f.comma = 1; sp(); if (p >= n || !term()) return 0; continue; } p = a; return 1; }
      if (!inner && /^[<>~]$/.test(m[0]) && s1 !== (r[1] === ' ')) return 0; // "I <3 you"
      p += m[0].length; const s2 = sp(); if (!inner && !rel && s1 !== s2) return 0; if (p >= n) return 0;
      if (rel) f.rel++; else f.ops++; if (!term()) return 0;
    }
  }
  if (!expr(0)) return null; sp(); if (p < n) return null;
  if (f.comma && !f.dots && (/ /.test(t) || !f.ev)) return null;
  if ((f.rel && f.letter) || (f.atoms && (f.ops || f.comma)) || (f.dots && f.comma && f.letter && /\d/.test(t))) f.ev = 1; // n >= 30 · $x_i$ + b · 1, 2, ..., n
  return f;
}
// the sentence before the caret with each $formula$ squeezed into one character, and the way back to the text
function squeeze(line) {
  const at = [], map = []; let out = ''; const re = /(\\\$)|\$\$([^$]+)\$\$|\$([^$]+)\$|\\([\^~])/g; let i = 0, m;
  const add = (x, from) => { for (let k = 0; k < x.length; k++) map.push(from + k); out += x; };
  while ((m = re.exec(line))) {
    if (m[1]) continue; if (m[4]) { add(line.slice(i, m.index), i); map.push(m.index); out += m[4]; i = re.lastIndex; continue; } // \^ : a plain ^ (see RT.units)
    const inner = m[2] || m[3], disp = m[2] || (/^\s/.test(inner) && /\s$/.test(inner)) || at.length > 200;
    add(line.slice(i, m.index), i); map.push(m.index); out += disp ? '\uE200' : String.fromCharCode(ATOM0 + at.length); if (!disp) at.push(inner.trim().replace(/^[\uE0A0\uE0A1]/, '')); i = re.lastIndex;
  }
  add(line.slice(i), i); map.push(line.length);
  return { t: out.replace(/[\u00a0\t]/g, ' '), map, src: (x) => x.replace(/[\uE100-\uE1FF]/g, c => at[c.charCodeAt(0) - ATOM0]) };
}
const inCode = (line) => /`/.test(line.replace(/`[^`]*`/g, ''));
// line = the sentence up to the caret (its last character is the space just typed) → { from, to, src } or null
function prose(line, ok) {
  if (inCode(line)) return null;
  const q = squeeze(line), t = q.t; if (/(^|[^\\])\$/.test(t)) return null; let end = t.length; while (end > 0 && t[end - 1] === ' ') end--;
  { const m = t.slice(0, end).match(/[.,;:!?"”’]+$/); if (m && !/^\.{3}$/.test(m[0])) { let c = m[0].length; if (m[0][0] === '!' && /(?:(?:^|[^A-Za-z])[a-z]|\))$/.test(t.slice(0, end - c))) c--; end -= c; } } // n! keeps its !
  const words = []; { const re = /\S+/g, head = t.slice(0, end); let m; while ((m = re.exec(head))) words.push(m.index); } if (!words.length) return null;
  const lw = words[words.length - 1], tail = t.slice(lw, end), ends = [end];
  for (let e = end; e > lw && /[)\]}"”]/.test(t[e - 1]);) ends.push(--e); // "(see x_i)": the ) belongs to the sentence
  { const m = tail.match(/(?:['’]s|-[A-Za-z]{2,}[A-Za-z-]*)$/); if (m) ends.push(end - m[0].length); } // x_i's, L^2-norm
  for (let w = Math.max(0, words.length - 24); w < words.length; w++) for (const e of ends) {
    const ld = (t.slice(words[w], e).match(/^["'“‘(\[{*_]+/) || [''])[0];
    for (let k = 0; k <= ld.length; k++) {
      const a = words[w] + k; if (a >= e) continue; const x = t.slice(a, e);
      if (isAtomC(x) && x.length === 1) return null; // nothing new after the last formula
      if (/^[\s*_=>/)\]},.;:]/.test(x) && !/^\.\d/.test(x)) continue; if (/^\(.*\)$/.test(x) && readMath(x.slice(1, -1))) continue; // (x_i): the brackets are the sentence's
      const f = readMath(x); if (!f || !f.ev || f.maybe || f.lastArticle) continue;
      const h = { from: q.map[a], to: q.map[e], src: q.src(x) }; if (!ok || ok(h)) return h;
    }
  }
  return null;
}

// ---------------------------------------------------------------- phrases that could be a formula (only offered; Tab takes it)
const PHR = [
  ['is greater than or equal to|greater than or equal to|is at least', '>='], ['is less than or equal to|less than or equal to|is at most', '<='], ['is not equal to|does not equal|not equal to', '!='], ['is greater than|greater than', '>'], ['is less than|less than', '<'],
  ['is approximately|approximately equal to|approx', '~~'], ['is proportional to|proportional to', 'propto'], ['converges in distribution to', '->^d'], ['converges in probability to', '->^P'], ['converges almost surely to', '->^{a.s.}'], ['converges to|goes to|tends to|approaches', '->'],
  ['is distributed as|distributed as', '~'], ['is independent of|independent of', 'indep'], ['iid|are iid', 'iid'], ['is not in|not in|notin', 'notin'], ['is an element of|element of|belongs to|is in|in', 'in'], ['is a subset of|subset of|is contained in|subseteq', 'subseteq'], ['subset', 'subset'],
  ['union|cup', 'union'], ['intersect|intersection|inter|cap', 'inter'], ['is equal to|equals', '='], ['implies', '=>'], ['if and only if|iff', '<=>'], ['is defined as|defined as', ':='], ['plus or minus', '+-'], ['plus', '+'], ['minus', '-'], ['times', 'times'], ['divided by|over', '/'], ['given', '|'], ['mod', 'mod'], ['choose', 'choose'],
];
const CONST2 = { infinity: 1, oo: 1, infty: 1 };
const BIG = { sum: 'sum', summation: 'sum', product: 'prod', integral: 'integral', union: 'bigunion', intersection: 'biginter' };
const EXPR = '(?:[^\\s,;]+(?: (?:[-+*/=<>]|<=|>=|->) [^\\s,;]+)*)';
const anyM = (x) => { const f = x && readMath(x); return !!f && !f.maybe && !f.lastArticle; };
const sure = (x) => anyM(x) && !!readMath(x).letter; // a symbol, not a number or a word
const grp = (x) => /[\s+*/=<>-]/.test(x) && !/^\([^()]*\)$/.test(x) ? '(' + x + ')' : x;
const rx = (() => { const c = new Map(); return (x) => { let r = c.get(x); if (!r) c.set(x, r = new RegExp('((?:^|[\\s(\\["“]))' + x + '$', 'i')); return r; }; })();
function suggest(line) {
  if (inCode(line)) return null;
  const q = squeeze(line), m0 = q.t.match(/^([\s\S]*?\S)([.,;:!?]*)( +)$/) || q.t.match(/^([\s\S]*?[^\s.,;:!?])([.,;:!?]+)()$/); if (!m0) return null;
  const t = m0[1]; let best = null, m; const S = (x) => q.src(x), bare = (x) => { const y = S(x); return /^\([^()]*\)$|^\[[^[\]]*\]$/.test(y) ? y.slice(1, -1) : y; };
  const put = (src, pri) => { const a = m.index + m[1].length; if (src && (!best || a < best.a || (a === best.a && pri > best.pri))) best = { a, src, pri }; };
  const lim = (op, v, lo, hi, body) => { lo = S(lo); if (v) lo = v + '=' + lo; else if (op !== 'integral' && !/[=∈<>]/.test(lo)) { if (!/^-?\d+$/.test(lo)) return null; const g = body && S(body).match(/_\(?([a-z])/); lo = (g ? g[1] : 'i') + '=' + lo; } return op + '_' + (/^\w$/.test(lo) ? lo : '(' + lo + ')') + '^' + (/^\w$/.test(S(hi)) || own(CONST2, S(hi)) ? S(hi).replace(/^infinity$/, 'oo') : '(' + S(hi) + ')') + (body ? ' ' + S(body) : ''); };
  if ((m = t.match(rx('(?:the )?(sum|summation|product|integral|union|intersection) (?:from |over |for )?(?:([a-z]) ?= ?|([a-z]) from )?(\\S+) (?:to|up to|until|through) (\\S+)(?: of(?: (' + EXPR + '))?)?'))) && anyM(m[5]) && anyM(m[6]) && (!m[7] || anyM(m[7]))) put(lim(BIG[m[2].toLowerCase()], m[3] || m[4], m[5], m[6], m[7]), 9);
  if ((m = t.match(rx('(?:the )?(sum|product|integral) of (' + EXPR + ') (?:from|for|over) (?:([a-z]) ?= ?)?(\\S+) to (\\S+)'))) && anyM(m[3]) && anyM(m[5]) && anyM(m[6])) put(lim(BIG[m[2].toLowerCase()], m[4], m[5], m[6], m[3]), 9);
  if ((m = t.match(rx('(sum|product|max|min|sup|inf|argmax|argmin|union|intersection) over (?:all )?(\\S+)(?: of(?: (' + EXPR + '))?)?'))) && sure(m[3]) && (!m[4] || anyM(m[4]))) put((BIG[m[2].toLowerCase()] || m[2].toLowerCase()) + '_(' + S(m[3]) + ')' + (m[4] ? ' ' + S(m[4]) : ''), 8);
  if ((m = t.match(rx('(?:the )?(lim|limit|limsup|liminf) (?:as )?(?:([A-Za-z]) (?:goes to|tends to|approaches|to) (\\S+)|([\\uE100-\\uE1FF]))(?: of(?: (' + EXPR + '))?)?'))) && (m[5] ? /->|→/.test(S(m[5])) : anyM(m[4])) && (!m[6] || anyM(m[6]))) put(m[2].toLowerCase().replace('limit', 'lim') + '_(' + (m[5] ? S(m[5]) : m[3] + ' -> ' + S(m[4]).replace(/^infinity$/, 'oo')) + ')' + (m[6] ? ' ' + S(m[6]) : ''), 9);
  if ((m = t.match(rx('(?:the )?(expected value|expectation|mean|variance|standard deviation) of (' + EXPR + ')'))) && sure(m[3])) put(/^(v|s)/i.test(m[2]) ? (/^v/i.test(m[2]) ? 'Var(' : 'SD(') + bare(m[3]) + ')' : 'E[' + bare(m[3]) + ']', 7);
  if ((m = t.match(rx('(?:the )?(covariance|correlation) (?:of|between) ([^\\s,]+)(?:,| and) (\\S+)'))) && sure(m[3]) && sure(m[4])) put((/^cov/i.test(m[2]) ? 'Cov' : 'Corr') + '(' + S(m[3]) + ', ' + S(m[4]) + ')', 7);
  if ((m = t.match(rx('(?:the )?(?:probability|prob) (?:of|that) (' + EXPR + ')(?: given (' + EXPR + '))?'))) && sure(m[2]) && (!m[3] || sure(m[3]))) put('P(' + bare(m[2]) + (m[3] ? ' | ' + bare(m[3]) : '') + ')', 7);
  if ((m = t.match(rx('(?:the )?(square root|absolute value|norm) of (' + EXPR + ')'))) && (/^s/i.test(m[2]) ? anyM : sure)(m[3])) put({ s: 'sqrt', a: 'abs', n: 'norm' }[m[2][0].toLowerCase()] + '(' + bare(m[3]) + ')', 7);
  if ((m = t.match(rx('(for all|for every|there exists?) (\\S+)'))) && sure(m[3])) put((/^for/i.test(m[2]) ? 'forall ' : 'exists ') + S(m[3]), 6);
  if ((m = t.match(rx('(\\S+) (squared|cubed|inverse|transpose|factorial|prime|star|hat|bar|tilde)'))) && sure(m[2])) { const x = S(m[2]), w = m[3].toLowerCase(); put(/^(hat|bar|tilde)$/.test(w) ? w + '(' + x + ')' : grp(x) + { squared: '^2', cubed: '^3', inverse: '^(-1)', transpose: '^T', factorial: '!', prime: "'", star: '^*' }[w], 6); }
  if ((m = t.match(rx('(\\S+) to the (?:power (?:of )?)?(\\S+?)(?:th|st|nd|rd)?'))) && sure(m[2]) && anyM(m[3])) put(grp(S(m[2])) + '^(' + S(m[3]) + ')', 6);
  for (const [ph, op] of PHR) {
    if (!(m = t.match(rx('(\\S+) (?:' + ph + ') (\\S+)'))) || !anyM(m[2]) || !anyM(m[3])) continue; const l = sure(m[2]), r = sure(m[3]);
    if (op === 'in' || op === 'notin' ? !l || !(r || /^[[({]/.test(m[3])) : op === '|' ? !(l && r) : op === 'mod' || op === '/' ? !l : !(l || r)) continue;
    const a = S(m[2]), b = S(m[3]); put(op === '/' ? grp(a) + '/' + grp(b) : a + ' ' + op + ' ' + b, 5); break; }
  if ((m = t.match(/(^|[\s(["“])(\S+)$/))) { const w = m[2], f = readMath(w); // one word: theta, infinity, xbar, n-1, x_train; an arrow between words
    if (own(G, w) || w === 'infinity' || (f && ACCWP.test(w) && !NOACC.test(w)) || (/^(->|=>|<=>|<->|<=|>=|!=|~~|\+-)$/.test(w) && m0[3] && !m0[2] && !anyM((t.slice(0, m.index).match(/\S+$/) || [''])[0])) || (f && f.maybe && /^[B-HJ-Zb-z]_[A-Za-z]+$/.test(w))
      || (f && !f.ev && f.ops && f.letter && !f.prod && /[a-zα-ω]/.test(w) && w.length <= 12 && !/^k?[mg]\/|^cm\//.test(w) && !/^[aI][-/]|[-/][aI]$/.test(w))) put(w, 1); }
  // the longest end of the line that reads as math in English: "x squared plus y squared", "expected value of X given Y"
  if (W) { const e = W.tail(t, { atom: anyM, letter: sure }); if (e && (!best || e.from < best.a) && !shortToTex(S(e.src)).err) best = { a: e.from, src: S(e.src) }; }
  return best && { from: q.map[best.a], to: q.map[t.length], src: best.src };
}
const known = (w) => own(WORD, w) || own(CALL, w) || DIST.has(w) || ACRO.has(w); // a name that means something inside a formula
root.Formula = { toTex, prose, suggest, known, GREEK: Object.keys(G).join('|') };
if (typeof module !== 'undefined' && module.exports) module.exports = root.Formula;
})(typeof window !== 'undefined' ? window : globalThis);
